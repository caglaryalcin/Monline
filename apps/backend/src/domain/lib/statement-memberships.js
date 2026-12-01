const crypto = require("node:crypto");
const { DataRecord } = require("../../storage.cjs");
const paymentMatches = require("./statement-payment-matches.js");
const { YOUTUBE_MEMBERSHIP_GROUP, isYoutubeMembership } = require("./pure/youtube-memberships.mjs");

const sources = (payment) => Array.isArray(payment.get("statement_sources")) ? payment.get("statement_sources") : [];
const normalize = (value) => String(value || "").normalize("NFKD").replace(/ı/g, "i").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// A payment group is a summary of real charges, without a shared billing schedule.
function importMemberships({ tx, owner, statement, group, rows, currency, subscription,
  payments, paidPayments, decisions, linkedPayments, defaultPayer, reviews, indexPayment, result }) {
  const documentPrefix = `[monline-statement:${statement.getString("file_hash")}:`;
  const cardKey = statement.get("card_details")?.last_four || statement.getString("credit_card");
  const candidates = payments.filter((payment) => payment.getString("paid_at") &&
    (subscription ? payment.getString("subscription_id") === subscription.id :
      !payment.getString("subscription_id") && payment.getString("currency") === currency.id &&
      (sources(payment).includes(YOUTUBE_MEMBERSHIP_GROUP) || isYoutubeMembership(payment.getString("name")) || isYoutubeMembership(payment.getString("brand_name")))));
  const candidateIds = new Set(candidates.map((payment) => payment.id));
  const snapshots = paidPayments.filter((payment) => candidateIds.has(payment.id));
  const target = subscription || { id: "", getString: (field) => field === "currency" ? currency.id : "YouTube Member" };
  let requiresReview = false;
  for (const entry of rows) {
    const { row, values } = entry;
    const origin = `${documentPrefix}${row.id}]`;
    const fingerprint = "[monline-membership-charge:" + crypto.createHash("sha256").update(JSON.stringify([
      statement.getString("bank"), cardKey, row.date, row.currency, row.amount, normalize(row.merchant),
    ])).digest("hex") + "]";
    const byOrigin = payments.find((payment) => payment.getString("paid_at") && sources(payment).includes(origin));
    const byFingerprint = cardKey && payments.find((payment) => payment.getString("paid_at") &&
      sources(payment).includes(fingerprint) && !linkedPayments.has(payment.id) &&
      !sources(payment).some((source) => source.startsWith(documentPrefix)));
    if (byOrigin || byFingerprint) {
      if (!byOrigin) {
        byFingerprint.set("statement_sources", [...new Set([...sources(byFingerprint), origin])]);
        tx.save(byFingerprint);
        indexPayment(byFingerprint);
        linkedPayments.add(byFingerprint.id);
      }
      result.payments_skipped++;
      continue;
    }
    // Different channel memberships in one month are expected. Only an exact
    // date/amount match needs the user's duplicate-payment decision.
    const review = paymentMatches.paymentReview(statement, target, [entry], row.amount,
      snapshots.filter((payment) => payment.date === row.date && Math.round(payment.amount * 100) === Math.round(row.amount * 100)));
    const choice = decisions.get(paymentMatches.keyFor([row.id]));
    let payment;
    if (review) {
      reviews.push(review);
      if (!choice || choice.review_token !== review.review_token) {
        requiresReview = true;
        continue;
      }
      if (choice.payment_id !== null) {
        if (!review.candidates.some((candidate) => candidate.payment_id === choice.payment_id))
          throw new Error("statement_import_payment_changed");
        if (linkedPayments.has(choice.payment_id)) throw new Error("statement_import_payment_reused");
        payment = payments.find((item) => item.id === choice.payment_id);
        if (!payment) throw new Error("statement_import_payment_changed");
        const previousDate = payment.getString("due_date").slice(0, 10);
        if (previousDate !== row.date && !payment.getString("scheduled_date")) payment.set("scheduled_date", previousDate);
        payment.set("due_date", values.due_date);
        payment.set("paid_at", values.paid_at);
        payment.set("auto_paid", false);
        payment.set("statement_sources", [...new Set([...sources(payment), origin, fingerprint, YOUTUBE_MEMBERSHIP_GROUP])]);
        tx.save(payment);
        indexPayment(payment);
        linkedPayments.add(payment.id);
        result.payments_skipped++;
        continue;
      }
    } else if (choice?.payment_id) throw new Error("statement_import_payment_changed");
    payment = new DataRecord(tx.findCollectionByNameOrId("payment_records"));
    for (const [key, value] of Object.entries({
      ...values, user: owner, subscription_id: subscription?.id || "",
      name: "YouTube Member", brand_name: "YouTube Member", currency: currency.id,
      category: group.category ?? subscription?.getString("category") ?? "",
      payment_method: group.payment_method ?? subscription?.getString("payment_method") ?? "",
      payer: subscription?.getString("payer") || defaultPayer, auto_paid: false,
      notes: `${statement.getString("bank")} · ${row.merchant} · ${row.amount.toFixed(2)} ${row.currency}`,
      statement_sources: [origin, fingerprint, YOUTUBE_MEMBERSHIP_GROUP],
    })) payment.set(key, value);
    tx.save(payment);
    payments.push(payment);
    indexPayment(payment);
    result.payments_imported++;
  }
  return requiresReview;
}
module.exports = { importMemberships };
