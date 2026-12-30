const { createHash } = require("node:crypto");
const { readCalendarRules } = require("./card-calendar-rules.js");
const { validDate } = require("./backfill-schedule.js");
const { statementSourceRows } = require("./statement-payments.mjs");

function ledgerCardResolver(data) {
  const statements = new Map(data.bank_statements.map((statement) => [statement.id, statement]));
  const rows = new Map(data.finance_rows.map((row) => [row.id, row]));
  const rowRoot = (id) => rows.get(id)?.origin_row || id;
  const rowCards = new Map();
  const byMonth = new Map();
  for (const link of data.finance_statement_links) {
    const card = statements.get(link.statement_id)?.credit_card;
    if (!card) continue;
    byMonth.set(`${link.row_id}:${link.month}`, card);
    const root = rowRoot(link.row_id);
    const cards = rowCards.get(root) || new Set();
    cards.add(card);
    rowCards.set(root, cards);
  }
  return (rowId, month) => {
    const candidates = rowCards.get(rowRoot(rowId));
    return byMonth.get(`${rowId}:${month}`) || (candidates?.size === 1 ? candidates.values().next().value : "");
  };
}

const digest = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const cents = payment => Math.round(payment.amount * 100);
const dayKey = p => JSON.stringify([p.card_id, p.date, p.currency]);
const sum = items => items.reduce((total, item) => total + cents(item), 0);
const wholeLiraMatch = (entry, row) => entry.currency === "TRY" && row.currency === "TRY" &&
  Number.isInteger(entry.amount) && entry.amount > 0 && Math.abs(cents(entry) - cents(row)) < 100;

function groupBy(values, keyFor) {
  const groups = new Map();
  for (const value of values) {
    const key = keyFor(value);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(value);
  }
  return groups;
}

function statementRepayments(statements) {
  const seen = new Set();
  const result = [];
  for (const statement of statements) {
    if (!statement.credit_card || statement.tracking_hidden) continue;
    const copies = new Map();
    const rows = statementSourceRows([...(statement.transactions || []), ...(statement.excluded_transactions || [])]);
    for (const row of rows) {
      if (row.kind !== "repayment" || !validDate(row.date) || !Number.isFinite(row.amount) ||
          row.amount <= 0 || !/^[A-Z]{3}$/.test(row.currency)) continue;
      const key = JSON.stringify([row.date, row.currency, cents(row)]);
      const copy = (copies.get(key) || 0) + 1;
      copies.set(key, copy);
      const occurrence = JSON.stringify([statement.credit_card, key, copy]);
      if (seen.has(occurrence)) continue;
      seen.add(occurrence);
      // The row index can change when a PDF is parsed again. Keep equal
      // repayments in the same file distinguishable without using that index.
      const fingerprint = digest([statement.file_hash || statement.id, key, copy]);
      result.push({
        id: `card-repayment:${fingerprint}`,
        source: "statement",
        card_id: statement.credit_card,
        date: row.date,
        payment_month: row.date.slice(0, 7),
        amount: row.amount,
        currency: row.currency,
        paid: true,
        statement_id: statement.id,
      });
    }
  }
  return result;
}

function reconcile(ledger, repayments) {
  const paired = new Map();
  const covered = new Set();
  const paid = ledger.filter(p => p.paid);
  const pair = (entry, rows) => {
    paired.set(entry, rows);
    for (const row of rows) covered.add(row);
  };

  // A finance link covers the cycle, sometimes with one lump sum paid for
  // multiple repayment lines. Do not hide a partial or unrelated payment.
  const byDocument = groupBy(repayments, row => row.statement_id);
  for (const [id, entries] of groupBy(paid.filter(p => p.statement_id), p => p.statement_id)) {
    const rows = byDocument.get(id);
    if (!rows || !rows.every(row => row.currency === entries[0].currency)) continue;
    if (entries.length === 1 && (cents(entries[0]) === sum(rows) ||
        (rows.length === 1 && wholeLiraMatch(entries[0], rows[0])))) {
      pair(entries[0], rows);
    } else if (sum(entries) === sum(rows)) {
      const byAmount = groupBy(rows, cents);
      for (const entry of entries) {
        const row = byAmount.get(cents(entry))?.shift();
        if (row) pair(entry, [row]);
      }
      // The explicit monthly link can cover several remaining ledger rows
      // without enough information to infer individual allocations.
      const remaining = entries.filter(entry => !paired.has(entry));
      const rest = rows.filter(row => !covered.has(row));
      if (remaining.length === 1) pair(remaining[0], rest);
      else if (remaining.length) {
        for (const row of rest) covered.add(row);
        for (const entry of remaining) paired.set(entry, null);
      }
    }
  }
  const byDay = groupBy(paid, dayKey);
  for (const [day, rows] of groupBy(repayments, dayKey)) {
    const entries = byDay.get(day);
    if (!entries) continue;
    const amounts = groupBy(entries.filter(e => !paired.has(e)), cents);
    for (const row of rows) {
      if (covered.has(row)) continue;
      // Each exact entry can account for only one repayment. Accept omitted
      // kuruş only if the entire day contains exactly one possible pair.
      const exact = amounts.get(cents(row));
      if (exact?.length) pair(exact.shift(), [row]);
      else if (entries.length === 1 && rows.length === 1 && !paired.has(entries[0]) &&
          !entries[0].statement_id && wholeLiraMatch(entries[0], row)) pair(entries[0], [row]);
    }
  }
  return { paired, covered };
}

function cardCalendarPayments(data, events, cards = data.credit_cards || [], groups) {
  const resolveCard = ledgerCardResolver(data);
  const rules = new Map(cards.map(card => {
    const { hidden, separated } = readCalendarRules(card.calendar_rules);
    return [card.id, { hidden: new Set(hidden), separated: new Set(separated) }];
  }));
  const ledger = events.flatMap((event) => {
    if (event.source !== "ledger" || event.kind !== "card_payment") return [];
    const month = event.date.slice(0, 7);
    const card = resolveCard(event.row_id, month);
    if (!card) return [];
    const paid = event.status === "settled";
    return [{
      id: event.id,
      source: "ledger",
      card_id: card,
      date: paid && validDate(event.settled_date) ? event.settled_date : event.date,
      payment_month: month,
      amount: event.amount,
      currency: event.currency,
      paid,
      statement_id: event.statement_id || "",
    }];
  });
  const repayments = statementRepayments(data.bank_statements);
  const { paired, covered } = reconcile(ledger, repayments);
  const output = [];
  const add = (payment, groupState) => {
    payment.hidden = rules.get(payment.card_id)?.hidden.has(calendarRuleKey(payment)) || false;
    payment.action_token = digest([payment, groupState]);
    output.push(payment);
  };
  for (const entry of ledger) {
    const rows = paired.get(entry);
    if (!rows) {
      add(entry);
      continue;
    }
    const match = {
      ledger_id: entry.id.slice("ledger:".length),
      repayment_id: rows.length === 1 ? rows[0].id.slice("card-repayment:".length)
        : digest(rows.map(row => row.id).sort()),
      statement_id: rows[0].statement_id,
      statement_amount: sum(rows) / 100,
      statement_count: rows.length,
      statement_date: rows.length === 1 ? rows[0].date : "",
      ledger_amount: entry.amount,
      ledger_date: entry.date,
      separated: false,
    };
    const preferences = rules.get(entry.card_id);
    const key = pairKey(match);
    match.separated = preferences?.separated.has(key) || false;
    const components = [key, entry.id, ...rows.map(calendarRuleKey)];
    groups?.set(key, components);
    // Rematching affects the visibility of the entire group. A stale
    // confirmation must not undo a newer decision on a different component.
    const groupState = digest(components.filter(id => preferences?.hidden.has(id)).sort());
    if (match.separated) {
      for (const row of rows) add({ ...row, match }, groupState);
    }
    add({ ...entry, amount: match.separated ? entry.amount : match.statement_amount, match }, groupState);
  }
  for (const payment of repayments) if (!covered.has(payment)) add(payment);
  for (const record of data.credit_card_payments || []) {
    add({
      id: `card-manual:${record.id}`,
      source: "manual",
      card_id: record.credit_card,
      date: record.paid_date,
      payment_month: record.paid_date.slice(0, 7),
      manual_cycle: record.cycle_month,
      paid: true,
      statement_id: "",
    });
  }
  return output;
}

function pairKey(match) {
  return `pair:${match.ledger_id}:${match.repayment_id}`;
}

function calendarRuleKey(payment) {
  if (payment.match && !payment.match.separated) return pairKey(payment.match);
  return `${payment.source}:${payment.id.split(":")[1]}`;
}

module.exports = { cardCalendarPayments, ledgerCardResolver, calendarRuleKey, pairKey };
