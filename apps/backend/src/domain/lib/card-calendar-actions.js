const { BadRequestError, HttpError } = require("../../errors.cjs");
const { loadSpendingData } = require("./spending-data.js");
const { spendingData } = require("./pure/spending.js");
const { cardCalendarPayments, calendarRuleKey, pairKey } = require("./pure/card-calendar-payments.js");
const { readCalendarRules } = require("./pure/card-calendar-rules.js");

function calendarPayments(tx, owner, { data = loadSpendingData(tx, owner),
  events = spendingData(data, { trackingOnly: true }).events, groups } = {}) {
  const cards = tx.findRecordsByFilter("credit_cards", "user = {:owner}", "", 0, 0, { owner })
    .map(card => ({ id: card.id, calendar_rules: card.get("calendar_rules") }));
  return cardCalendarPayments(data, events, cards, groups);
}

const actions = new Set(["hide", "show", "separate", "rematch", "delete", "undo"]);
const invalid = () => { throw new BadRequestError("card_calendar_payment_invalid"); };
const changed = () => { throw new HttpError(409, "card_calendar_payment_changed"); };

// Resolve every action from the current owner-scoped view in the same
// transaction as the write. A statement projection is never a deletable record.
function manageCardPayment(tx, card, input) {
  const { action, payment_id, token, confirmed } = input || {};
  if (!actions.has(action) || confirmed !== true || typeof payment_id !== "string" ||
      typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) invalid();
  const owner = card.getString("user");
  const groups = new Map();
  const payments = calendarPayments(tx, owner, { groups });
  const payment = payments.find(p => p.card_id === card.id && p.id === payment_id);
  if (!payment || payment.action_token !== token) changed();

  const rules = readCalendarRules(card.get("calendar_rules"));
  const hidden = new Set(rules.hidden);
  const separated = new Set(rules.separated);
  const key = calendarRuleKey(payment);
  const { match } = payment;
  if (action === "hide" || action === "show") {
    if (payment.hidden !== (action === "show")) invalid();
    if (action === "hide") hidden.add(key);
    else hidden.delete(key);
  } else if (action === "separate" || action === "rematch") {
    if (!match || match.separated !== (action === "rematch")) invalid();
    // Switching the presentation must not leave an invisible component.
    for (const part of groups.get(pairKey(match))) hidden.delete(part);
    if (action === "separate") separated.add(pairKey(match));
    else separated.delete(pairKey(match));
  } else if (action === "delete") {
    if (payment.source !== "manual") invalid();
    const record = tx.findRecordById("credit_card_payments", payment.id.slice("card-manual:".length));
    if (record.getString("user") !== owner || record.getString("credit_card") !== card.id) changed();
    tx.delete(record);
    hidden.delete(key);
  } else {
    if (payment.source !== "ledger" || !payment.paid) invalid();
    const entry = tx.findRecordById("finance_entries", payment.id.slice("ledger:".length));
    const row = tx.findRecordById("finance_rows", entry.getString("row_id"));
    if (entry.getString("user") !== owner || entry.getString("status") !== "settled" ||
        row.getString("user") !== owner || row.getString("kind") !== "expense" ||
        row.getString("expense_type") !== "credit_card" || row.getBool("is_deleted")) changed();
    entry.set("status", "planned");
    entry.set("settled_date", "");
    tx.save(entry);
    hidden.delete(payment.id);
    hidden.delete(key);
  }
  if ((action === "delete" || action === "undo") && hidden.size === rules.hidden.length) return;
  card.set("calendar_rules", { hidden: [...hidden], separated: [...separated] });
  tx.save(card);
}

module.exports = { calendarPayments, manageCardPayment };
