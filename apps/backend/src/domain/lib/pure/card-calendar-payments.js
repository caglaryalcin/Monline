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

function cardCalendarPayments(data, events) {
  const resolveCard = ledgerCardResolver(data);

  const ledger = events.flatMap((event) => {
    if (event.source !== "ledger" || event.kind !== "card_payment") return [];
    const month = event.date.slice(0, 7);
    const card = resolveCard(event.row_id, month);
    if (!card) return [];
    const paid = event.status === "settled";
    return [{
      id: event.id,
      card_id: card,
      date: paid && validDate(event.settled_date) ? event.settled_date : event.date,
      payment_month: month,
      amount: event.amount,
      currency: event.currency,
      paid,
      statement_id: event.statement_id || "",
    }];
  });
  const paidStatementIds = new Set(ledger.filter((entry) => entry.paid).map((entry) => entry.statement_id));
  const paidOnDate = new Set(ledger.filter((entry) => entry.paid)
    .map((entry) => JSON.stringify([entry.card_id, entry.date, entry.currency, Math.round(entry.amount * 100)])));
  const seen = new Set();
  const imported = [];
  for (const statement of data.bank_statements) {
    if (!statement.credit_card || statement.tracking_hidden || paidStatementIds.has(statement.id)) continue;
    const copies = new Map();
    for (const row of statementSourceRows([...(statement.transactions || []), ...(statement.excluded_transactions || [])])) {
      if (row.kind !== "repayment" || !validDate(row.date) || !Number.isFinite(row.amount) ||
          row.amount <= 0 || !/^[A-Z]{3}$/.test(row.currency)) continue;
      const key = JSON.stringify([statement.credit_card, row.date, row.currency, Math.round(row.amount * 100)]);
      if (paidOnDate.has(key)) continue;
      const copy = (copies.get(key) || 0) + 1;
      copies.set(key, copy);
      const occurrence = `${key}:${copy}`;
      if (seen.has(occurrence)) continue;
      seen.add(occurrence);
      imported.push({
        id: `card-repayment:${statement.id}:${imported.length}`,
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
  const manual = (data.credit_card_payments || []).map((record) => ({
    id: `card-manual:${record.id}`,
    card_id: record.credit_card,
    date: record.paid_date,
    payment_month: record.paid_date.slice(0, 7),
    manual_cycle: record.cycle_month,
    paid: true,
    statement_id: "",
  }));
  return [...ledger, ...imported, ...manual];
}

module.exports = { cardCalendarPayments, ledgerCardResolver };
