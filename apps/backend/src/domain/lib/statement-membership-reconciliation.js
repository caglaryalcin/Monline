const { createHash } = require("node:crypto");
const { DataRecord } = require("../../storage.cjs");
const { nextStatementPayment } = require("./pure/statement-payment-date.js");
const { YOUTUBE_MEMBERSHIP_GROUP, isYoutubeMembership } = require("./pure/youtube-memberships.mjs");
const { keyFor } = require("./statement-payment-matches.js");

const cents = (amount) => Math.round(amount * 100);
const sources = (payment) => Array.isArray(payment.get("statement_sources")) ? payment.get("statement_sources") : [];
const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const fail = (message) => { throw new Error(message); };

// Statement charges verify one subscription payment per month. A subscription's
// expected price is compared with the statement total, never added to that total.
function reconcileMemberships({ tx, owner, statement, group, rows, currency, subscription, cycle, config,
  payments, decisions, linkedPayments, defaultPayer, reviews, indexPayment, result, today }) {
  const months = new Map();
  for (const entry of rows) {
    const period = entry.row.date.slice(0, 7);
    const month = months.get(period) || [];
    month.push(entry);
    months.set(period, month);
  }
  const expectedPrice = subscription?.getFloat("price") || 0;
  const confirmations = group.membership_confirmations ?? [];
  if (!Array.isArray(confirmations) || confirmations.length > months.size) fail("statement_import_invalid");
  const confirmed = new Map();
  for (const confirmation of confirmations) {
    if (!confirmation || typeof confirmation.period !== "string" || !months.has(confirmation.period) ||
        confirmed.has(confirmation.period) || typeof confirmation.amount !== "number" || !Number.isFinite(confirmation.amount) ||
        typeof confirmation.expected_price !== "number" || !Number.isFinite(confirmation.expected_price) ||
        !Array.isArray(confirmation.transaction_ids)) fail("statement_import_invalid");
    confirmed.set(confirmation.period, confirmation);
  }
  const plans = [];
  for (const [period, entries] of [...months].sort(([a], [b]) => a.localeCompare(b))) {
    const total = entries.reduce((sum, entry) => sum + cents(entry.row.amount), 0) / 100;
    const ids = entries.map((entry) => entry.row.id);
    const origins = ids.map((id) => `[monline-statement:${statement.getString("file_hash")}:${id}]`);
    const confirmation = confirmed.get(period);
    if (confirmation && (cents(confirmation.expected_price) !== cents(expectedPrice) ||
        cents(confirmation.amount) !== cents(total) ||
        keyFor(confirmation.transaction_ids) !== keyFor(ids))) fail("statement_import_membership_amount");
    if ((!subscription || entries.length > 1 || cents(total) !== cents(expectedPrice)) && !confirmation)
      fail("statement_import_membership_amount");

    // Include saved pending occurrences and differently dated/amounted payments:
    // either can be the subscription payment that this statement verifies.
    const candidates = payments.filter((payment) => {
      if (payment.getString("due_date").slice(0, 7) !== period) return false;
      const paymentCurrency = payment.getString("currency") || (payment.getString("subscription_id") === subscription?.id ? currency.id : "");
      if (paymentCurrency !== currency.id) return false;
      return (subscription && payment.getString("subscription_id") === subscription.id) ||
        sources(payment).some((source) => origins.includes(source)) ||
        (!payment.getString("subscription_id") && (sources(payment).includes(YOUTUBE_MEMBERSHIP_GROUP) ||
          isYoutubeMembership(payment.getString("name")) || isYoutubeMembership(payment.getString("brand_name"))));
    });
    const choice = decisions.get(keyFor(ids));
    const needsReview = candidates.length > 1 || (candidates.length === 1 && cents(candidates[0].getFloat("amount")) !== cents(total));
    const review = {
      transaction_ids: [...ids].sort(),
      membership_period: period,
      subscription_name: subscription?.getString("name") || config.name,
      date: entries.at(-1).row.date,
      amount: total,
      currency: currency.getString("code"),
      review_token: digest([statement.id, subscription?.id || "new", period, ids, total, expectedPrice,
        candidates.map((payment) => payment.publicExport())]),
      candidates: candidates.map((payment) => ({ payment_id: payment.id,
        date: payment.getString("due_date").slice(0, 10), amount: payment.getFloat("amount"), currency: currency.getString("code"),
        has_attachments: !!(payment.getString("proof") || payment.getString("logo")) })),
    };
    let target = candidates[0];
    if (needsReview) {
      reviews.push(review);
      if (!choice || choice.review_token !== review.review_token) {
        plans.push({ needsReview: true });
        continue;
      }
      target = candidates.find((payment) => payment.id === choice.payment_id);
      if (!target) fail("statement_import_payment_changed");
      const others = candidates.filter((payment) => payment.id !== target.id).map((payment) => payment.id);
      if (keyFor(choice.merge_payment_ids || []) !== keyFor(others)) fail("statement_import_membership_merge");
      if (candidates.some((payment) => payment.id !== target.id && (payment.getString("proof") || payment.getString("logo"))))
        fail("statement_import_membership_merge");
    } else if (choice) fail("statement_import_payment_changed");
    if (candidates.some((payment) => linkedPayments.has(payment.id))) fail("statement_import_payment_reused");
    plans.push({ period, entries, total, origins, candidates, target });
  }
  if (plans.some((plan) => plan.needsReview)) return true;

  if (!subscription) {
    const latest = plans.at(-1);
    subscription = new DataRecord(tx.findCollectionByNameOrId("subscriptions"));
    for (const [key, value] of Object.entries({ user: owner, name: config.name.trim(), record_type: "expense",
      currency: currency.id, price: latest.total, cycle: cycle.id, frequency: config.frequency,
      start_date: rows[0].row.date, next_payment: nextStatementPayment(rows.at(-1).row.date, today),
      inactive: !config.active, auto_renew: config.active, auto_mark_paid: false, notify: false,
      statement_imported: true, category: group.category, payment_method: group.payment_method || "", payer: defaultPayer }))
      subscription.set(key, value);
    tx.save(subscription);
    result.subscriptions_created++;
  }
  for (const plan of plans) {
    const { entries, total, origins, candidates } = plan;
    const target = plan.target || new DataRecord(tx.findCollectionByNameOrId("payment_records"));
    const last = entries.at(-1);
    const oldDate = target.getString("due_date").slice(0, 10);
    const allSources = [...new Set([...candidates.flatMap(sources), ...origins, YOUTUBE_MEMBERSHIP_GROUP])];
    const notes = [...new Set([...candidates.flatMap((payment) => payment.getString("notes").split("\n")),
      ...entries.map(({ row }) => `${row.date} · ${statement.getString("bank")} · ${row.merchant} · ${row.amount.toFixed(2)} ${row.currency}`)])].filter(Boolean).join("\n");
    if (oldDate && oldDate !== last.row.date && !target.getString("scheduled_date")) target.set("scheduled_date", oldDate);
    for (const [key, value] of Object.entries({ ...last.values, amount: total, user: owner,
      subscription_id: subscription.id, name: "YouTube Member", brand_name: "YouTube Member", currency: currency.id,
      category: group.category || subscription.getString("category"),
      payment_method: group.payment_method ?? subscription.getString("payment_method"),
      payer: subscription.getString("payer") || defaultPayer, notes, auto_paid: false, statement_sources: allSources }))
      target.set(key, value);
    tx.save(target);
    for (const candidate of candidates) {
      linkedPayments.add(candidate.id);
      if (candidate.id === target.id) continue;
      // Explicit monthly reconciliation keeps the selected record, merges its
      // provenance and notes, and redirects existing ledger references to it.
      for (const ledger of tx.findRecordsByFilter("finance_entries", "user = {:owner} && source_payment = {:id}", "", 0, 0, { owner, id: candidate.id })) {
        ledger.set("source_payment", target.id);
        tx.save(ledger);
      }
      for (const match of tx.findRecordsByFilter("budget_matches", "user = {:owner} && target_type = 'payment_records' && target_id = {:id}", "", 0, 0, { owner, id: candidate.id })) {
        const duplicate = tx.findRecordsByFilter("budget_matches", "user = {:owner} && target_type = 'payment_records' && target_id = {:target} && statement_id = {:statement} && transaction_id = {:transaction}", "", 1, 0,
          { owner, target: target.id, statement: match.getString("statement_id"), transaction: match.getString("transaction_id") });
        if (duplicate.length) tx.delete(match);
        else { match.set("target_id", target.id); tx.save(match); }
      }
      tx.delete(candidate);
      const index = payments.findIndex((payment) => payment.id === candidate.id);
      if (index >= 0) payments.splice(index, 1);
    }
    if (!plan.target) payments.push(target);
    linkedPayments.add(target.id);
    indexPayment(target);
    if (plan.target) result.payments_matched = (result.payments_matched || 0) + 1;
    else result.payments_imported++;
  }
  // The latest selected month determines the edited subscription price. Actual
  // payment totals for earlier months remain on their own monthly records.
  subscription.set("price", plans.at(-1).total);
  subscription.set("statement_imported", true);
  for (const field of ["category", "payment_method"])
    if (group[field] !== undefined) subscription.set(field, group[field]);
  tx.save(subscription);
  return false;
}
module.exports = { reconcileMemberships };
