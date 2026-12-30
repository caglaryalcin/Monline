// Run with Node from the repository root. No server or user database is needed.
const assert = require("node:assert/strict");
const test = require("node:test");
const { cardCalendarPayments, pairKey, calendarRuleKey } =
  require("../apps/backend/src/domain/lib/pure/card-calendar-payments.js");
const { calendarPayments, manageCardPayment } = require("../apps/backend/src/domain/lib/card-calendar-actions.js");
const { statementCalendarDate } =
  require("../apps/backend/src/domain/lib/pure/statement-calendar-date.mjs");
const { projectStatementSources, chargeFingerprint } =
  require("../apps/backend/src/domain/lib/statement-prior-payments.js");
const { budgetData } = require("../apps/backend/src/domain/lib/pure/budget.js");

const day = "2026-02-11";
const card = { id: "card" };
const statement = {
  id: "pdf", file_hash: "a".repeat(64), credit_card: card.id, period: "2026-02", bank: "enpara",
};
const repayment = { id: "r1", kind: "repayment", currency: "TRY", amount: 120.75, date: day };
const entry = {
  id: "ledger:111111111111111", row_id: "row", source: "ledger", kind: "card_payment",
  status: "settled", currency: "TRY", amount: 120, date: day,
};
function calendar({ rows = [repayment], ledger = [entry], rules, doc = statement } = {}) {
  const data = {
    finance_rows: [{ id: entry.row_id }],
    finance_statement_links: [{ row_id: entry.row_id, statement_id: "prior", month: "2026-01" }],
    bank_statements: [{ id: "prior", credit_card: card.id }, { ...doc, transactions: rows }],
    credit_cards: [{ ...card, calendar_rules: rules }],
  };
  return cardCalendarPayments(data, ledger);
}

test("a unique whole-lira settlement uses the PDF amount without rewriting the ledger", () => {
  const payments = calendar();
  assert.equal(payments.length, 1);
  assert.equal(payments[0].amount, repayment.amount);
  assert.equal(payments[0].match.ledger_amount, 120);
  assert.equal(entry.amount, 120);
  for (const change of [
    { currency: "USD" }, { amount: 121.75 }, { amount: 120.74 },
    { date: "2026-02-10" }, { status: "planned" },
  ]) {
    assert.equal(calendar({ ledger: [{ ...entry, ...change }] }).length, 2);
  }
});

test("an exact match consumes one occurrence and ambiguous rounding consumes none", () => {
  const rows = [repayment, { ...repayment, id: "r2" }];
  assert.equal(calendar({ rows }).length, 3);
  const payments = calendar({ rows, ledger: [{ ...entry, amount: repayment.amount }] });
  assert.equal(payments.length, 2);
  assert.equal(payments.filter(p => p.source === "statement").length, 1);
});

test("separation and visibility survive the same PDF with new parser IDs", () => {
  const separated = [pairKey(calendar()[0].match)];
  const split = calendar({ rules: { separated } });
  assert.equal(split.length, 2);
  const pdf = split.find(p => p.source === "statement");
  const rules = { separated, hidden: [calendarRuleKey(pdf)] };
  const reimport = calendar({
    rules, rows: [{ ...repayment, id: "new-line" }], doc: { ...statement, id: "new-upload" },
  });
  assert.equal(reimport.find(p => p.source === "statement").hidden, true);
  assert.equal(reimport.find(p => p.source === "ledger").amount, entry.amount);
  assert.notEqual(reimport.find(p => p.source === "ledger").action_token,
    split.find(p => p.source === "ledger").action_token);
  assert.equal(calendar({ rules, doc: { ...statement, file_hash: "b".repeat(64) } }).length, 1);
});

test("an explicitly linked cycle can be split, but partial totals stay separate", () => {
  const rows = [repayment, { ...repayment, id: "r2", date: "2026-02-15", amount: 79.25 }];
  const ledger = [{ ...entry, amount: 200, statement_id: statement.id }];
  const [joined] = calendar({ rows, ledger });
  assert.equal(joined.match.statement_count, 2);
  assert.equal(joined.match.statement_amount, 200);
  const rules = { separated: [pairKey(joined.match)] };
  assert.equal(calendar({ rows: [...rows].reverse(), ledger, rules }).length, 3);
  assert.equal(calendar({ rows, ledger: [{ ...ledger[0], amount: 180 }] }).length, 3);
});

// Keep the command handler and the read projection on the same synthetic records.
function paymentFixture() {
  const owner = "owner";
  const ledger = { id: entry.id.slice(7), row_id: entry.row_id, amount: 120, status: "settled",
    date: day, settled_date: day };
  const collections = {
    credit_cards: [{ ...card }],
    finance_rows: [{ id: entry.row_id, kind: "expense", expense_type: "credit_card" }],
    finance_entries: [ledger],
    finance_statement_links: [{ row_id: entry.row_id, month: statement.period, statement_id: statement.id }],
    bank_statements: [{ ...statement, transactions: [{ ...repayment, merchant: "Card payment" }] }],
    credit_card_payments: [{ id: "222222222222222", credit_card: card.id, paid_date: day, cycle_month: "2026-01" }],
  };
  function wrap(name, data) {
    return {
      id: data.id, name, get: key => data[key], set: (key, value) => { data[key] = value; },
      getBool: key => !!data[key], getString: key => key === "user" ? owner : data[key] || "",
      publicExport: () => ({ ...data }),
    };
  }
  const tx = {
    connection: { prepare: () => ({ all: () => [] }) },
    findRecordsByFilter: name => (collections[name] || []).map(row => wrap(name, row)),
    findRecordById: (name, id) => wrap(name, collections[name].find(row => row.id === id)),
    delete: record => {
      assert.equal(record.name, "credit_card_payments");
      collections[record.name] = collections[record.name].filter(row => row.id !== record.id);
    },
    save: record => assert.ok(["credit_cards", "finance_entries"].includes(record.name)),
  };
  return {
    ledger,
    rows: () => calendarPayments(tx, owner),
    change: (payment, action, confirmed = true) => manageCardPayment(tx, tx.findRecordById("credit_cards", card.id),
      { payment_id: payment.id, token: payment.action_token, action, confirmed }),
  };
}

test("only a confirmed manual mark can be deleted, undo restores the ledger plan", () => {
  const { rows, change, ledger } = paymentFixture();
  const manual = rows().find(p => p.source === "manual");
  const matched = rows().find(p => p.source === "ledger");
  assert.ok(matched.match);
  assert.throws(() => change(manual, "delete", false), { status: 400 });
  assert.throws(() => change(matched, "delete"), { status: 400 });
  change(manual, "delete");
  assert.throws(() => change(manual, "delete"), { status: 409 });
  assert.equal(rows().length, 1);
  change(matched, "undo");
  assert.equal(ledger.status, "planned");
  assert.equal(ledger.settled_date, "");
  assert.equal(ledger.amount, 120);
  const source = rows().find(p => p.source === "statement");
  assert.equal(source.amount, repayment.amount);
  assert.throws(() => change(source, "delete"), { status: 400 });
});

test("an out-of-date confirmation cannot change a newer visibility decision", () => {
  const { rows, change } = paymentFixture();
  const getLedger = () => rows().find(p => p.source === "ledger");
  change(getLedger(), "separate");
  const before = getLedger();
  change(rows().find(p => p.source === "statement"), "hide");
  assert.throws(() => change(before, "rematch"), { status: 409 });
  assert.equal(rows().filter(p => p.hidden).length, 1);
  change(getLedger(), "rematch");
  assert.equal(getLedger().match.separated, false);
  change(getLedger(), "separate");
  assert.equal(rows().filter(p => p.hidden).length, 0);
});

test("installments and refunds use the statement month and clamp to its last day", () => {
  const event = { source: "statement", date: "2024-01-31", installment: "2/3",
    kind: "expense", statement_period: "2024-02" };
  assert.equal(statementCalendarDate(event), "2024-02-29");
  assert.equal(statementCalendarDate({ ...event, kind: "refund", statement_period: "2025-02" }), "2025-02-28");
  assert.equal(statementCalendarDate({ ...event, installment: "" }), event.date);
  assert.equal(statementCalendarDate({ ...event, source: "ledger" }), event.date);
});

test("a linked estimate and an actual charge count once without changing the subscription", () => {
  const charge = { ...repayment, kind: "charge", merchant: "Music" };
  const payment = {
    id: "paid", subscription_id: "sub", due_date: day, paid_at: day, amount: 110,
    statement_sources: [`[monline-statement:${statement.file_hash}:${charge.id}]`,
      chargeFingerprint(statement.bank, charge)],
  };
  const data = {
    bank_statements: [{ ...statement, transactions: [charge] }],
    subscriptions: [{ id: "sub", name: "Music", price: 100, currency: "lira" }],
    payment_records: [payment], currencies: [{ id: "lira", code: "TRY" }],
    finance_rows: [], finance_entries: [], finance_statement_links: [], finance_card_transactions: [],
  };
  projectStatementSources(data);
  const budget = budgetData(data, statement.period, day);
  assert.deepEqual(budget.expenses, [{ currency: "TRY", amount: charge.amount }]);
  assert.equal(budget.conflicts.length, 0);
  assert.equal(payment.amount, 110);
  assert.equal(data.subscriptions[0].price, 100);
  projectStatementSources(data, new Set([payment.id]));
  assert.equal(data.bank_statements[0].paymentLinks.get(charge.id).linked_payment_amount, undefined);
});
