const { advanceDate } = require("./date-helpers.js");
const { isExpense } = require("./pure/record-types.js");
const {
  advanceFiniteSchedule,
  dateOnly,
} = require("./pure/subscription-limits.js");
const { saveScheduledPayment } = require("./scheduled-payments.js");
const { canProjectPayment, nonRenewingTrialEnd } = require("./pure/subscription-trial.mjs");

const DUE_FILTER =
  "inactive = false && next_payment != '' && (" +
  "((auto_renew = true || next_payment >= {:today}) && " +
  "(next_payment < {:tomorrow} || (end_date != '' && end_date < {:today}))) || " +
  "(auto_renew = false && trial_start_date < {:tomorrow} && (trial_duration > 0 || trial_months > 0)))";

function advanceSubscription(app, subscriptionId, today, advance = true) {
  return app.runInTransaction((tx) => {
    const sub = tx.findRecordById("subscriptions", subscriptionId);
    if (!isExpense(sub.get("record_type")) || sub.get("inactive")) return null;
    const cycle = tx.findRecordById("cycles", sub.get("cycle"));
    const anchor = dateOnly(sub.get("next_payment"));
    // A manual renewal is explicit. Only the scheduled job expires a free trial.
    if (!advance) {
      const trialEnd = nonRenewingTrialEnd(sub, cycle.get("name"));
      if (trialEnd && today >= trialEnd) {
        sub.set("inactive", true);
        tx.save(sub);
        return { nextPayment: anchor, paymentsCompleted: sub.get("payments_completed"), inactive: true, processed: 0 };
      }
      // The extra expiry scan must not recreate old, cleared payments.
      if (anchor !== today || !canProjectPayment(sub, anchor, cycle.get("name"))) return null;
    }
    const user = tx.findRecordById("users", sub.get("user"));
    const markPaid =
      !!sub.get("auto_mark_paid") && !!user.get("payment_tracking");
    const start = dateOnly(sub.get("start_date"));
    const end =
      [sub.get("end_date"), sub.get("cancellation_date")]
        .map(dateOnly)
        .filter(Boolean)
        .sort()[0] || "";
    const result = advanceFiniteSchedule({
      nextPayment: anchor,
      today,
      cycleName: cycle.get("name"),
      frequency: sub.get("frequency"),
      billingAnchorDay: sub.get("billing_anchor_day"),
      endDate: end,
      paymentLimit: sub.get("payment_limit"),
      paymentsCompleted: sub.get("payments_completed"),
      inactive: sub.get("inactive"),
      advanceDate: (date, cycle, frequency, day) => {
        const trial = require("./pure/subscription-trial.mjs").nextTrialPaymentDate(sub, date.toISOString().slice(0, 10), day, cycle);
        return trial ? new Date(trial + "T00:00:00Z") : advanceDate(date, cycle, frequency, day, sub.get("billing_calendar"));
      },
      isPaused: (date) => require("./pure/subscription-pauses.mjs").isBillingPaused(sub, date),
      onOccurrence: (date) => {
        if (!start || date >= start)
          saveScheduledPayment(tx, sub, date, markPaid);
      },
    });
    if (advance) {
      sub.set("__monline_schedule_advance", true);
      sub.set("next_payment", result.nextPayment);
      sub.set("payments_completed", result.paymentsCompleted);
      sub.set("inactive", result.inactive);
      tx.save(sub);
    }
    return result;
  });
}

function advanceDueSubscriptions(app, today) {
  const tomorrow = advanceDate(new Date(today + "T00:00:00.000Z"), "Daily", 1)
    .toISOString()
    .slice(0, 10);
  const subs = app.findRecordsByFilter("subscriptions", DUE_FILTER, "", 0, 0, {
    today,
    tomorrow,
  });
  let processed = 0;
  for (const sub of subs) {
    if (!isExpense(sub.get("record_type"))) continue;
    try {
      if (advanceSubscription(app, sub.id, today, !!sub.get("auto_renew"))) processed++;
    } catch (error) {
      console.error(
        "[Monline] Schedule failed for subscription " + sub.id,
        error.message,
      );
    }
  }
  return processed;
}

module.exports = { DUE_FILTER, advanceSubscription, advanceDueSubscriptions };
