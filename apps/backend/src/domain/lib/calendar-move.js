const { canProjectPayment, isTrialDate, nextTrialPaymentDate } = require("./pure/subscription-trial.mjs");
const { DataRecord } = require("../../storage.cjs");
const {
  BadRequestError,
  NotFoundError,
  HttpError,
} = require("../../errors.cjs");
const { validDate } = require("./pure/backfill-schedule.js");
const { advanceDate } = require("./date-helpers.js");
const { occurrenceIsAllowed } = require("./pure/subscription-limits.js");

function projectedOccurrence(app, sub, date) {
  if (
    sub.getBool("calendar_projection_hidden") ||
    sub.getBool("inactive") ||
    sub.getString("record_type") === "credit"
  )
    return false;
  if (require("./pure/subscription-pauses.mjs").isBillingPaused(sub, date)) return false;
  let cursor = sub.getString("next_payment").slice(0, 10);
  const start = sub.getString("start_date").slice(0, 10);
  const end = [sub.getString("end_date"), sub.getString("cancellation_date")]
    .filter(Boolean)
    .sort()[0];
  const projectionFrom = sub.getString("calendar_projection_from").slice(0, 10);
  if (!validDate(cursor) || date < cursor || (start && date < start) || (projectionFrom && date < projectionFrom))
    return false;
  const cycle = app
    .findRecordById("cycles", sub.getString("cycle"))
    .getString("name");
  if (!canProjectPayment(sub, date, cycle)) return false;
  const frequency = sub.getFloat("frequency");
  if (cycle === "Last-Weekday" && !isTrialDate(sub, date)) {
    const first = date.slice(0, 7) + "-01";
    const end = new Date(first + "T12:00:00Z");
    end.setUTCMonth(end.getUTCMonth() + 1);
    const saved = app.findRecordsByFilter("payment_records",
      "subscription_id = {:id} && ((due_date >= {:first} && due_date < {:end}) || (scheduled_date >= {:first} && scheduled_date < {:end}))",
      "", 0, 0, { id: sub.id, first, end: end.toISOString().slice(0, 10) });
    if (saved.some((record) => {
      const origin = record.getString("scheduled_date") || record.getString("due_date").slice(0, 10);
      return origin !== date && origin.slice(0, 7) === date.slice(0, 7) && !isTrialDate(sub, origin);
    })) return false;
  }
  if (cycle === "One-Time") return date === cursor;
  if (
    ![
      "Daily",
      "Weekly",
      "Monthly",
      "Last-Weekday",
      "Quarterly",
      "Half-Yearly",
      "Yearly",
    ].includes(cycle) ||
    !Number.isInteger(frequency) ||
    frequency < 1
  )
    return false;
  const anchor =
    sub.getFloat("billing_anchor_day") || Number(cursor.slice(8, 10));
  let index = sub.getFloat("payments_completed");
  for (let guard = 0; guard < 5000 && cursor <= date; guard++) {
    if (!occurrenceIsAllowed(cursor, end, index, sub.getFloat("payment_limit")))
      return false;
    if (cursor === date) return true;
    const trial = nextTrialPaymentDate(sub, cursor, anchor, cycle);
    const next = trial || advanceDate(
      new Date(cursor + "T12:00:00Z"),
      cycle,
      frequency,
      anchor,
      sub.get("billing_calendar"),
    )
      .toISOString()
      .slice(0, 10);
    if (next <= cursor) return false;
    if (!require("./pure/subscription-pauses.mjs").isBillingPaused(sub, cursor)) index++;
    cursor = next;
  }
  return false;
}

function moveCalendarPayment(app, userId, input) {
  const {
    from_date: from,
    to_date: to,
    payment_id: paymentId,
    subscription_id: subscriptionId,
  } = input;
  if (
    !validDate(from) ||
    !validDate(to) ||
    from === to ||
    (!paymentId && !subscriptionId)
  )
    throw new BadRequestError("calendar_move_invalid");
  return app.runInTransaction((tx) => {
    let record, sub;
    if (paymentId) {
      record = tx.findRecordById("payment_records", String(paymentId));
      if (record.getString("user") !== userId) throw new NotFoundError();
      if (record.getString("due_date").slice(0, 10) !== from)
        throw new HttpError(409, "calendar_move_changed");
    }
    const subId = record
      ? record.getString("subscription_id")
      : String(subscriptionId);
    if (subId) {
      sub = tx.findRecordById("subscriptions", subId);
      if (sub.getString("user") !== userId) throw new NotFoundError();
      if (sub.getString("record_type") === "credit")
        throw new BadRequestError("calendar_move_invalid");
    }
    const related = sub
      ? tx.findRecordsByFilter(
          "payment_records",
          "user = {:owner} && subscription_id = {:sub}",
          "",
          0,
          0,
          { owner: userId, sub: sub.id },
        )
      : [record];
    let moving = related.filter(
      (item) => item.getString("due_date").slice(0, 10) === from,
    );
    if (!moving.length) {
      if (!sub || !projectedOccurrence(tx, sub, from))
        throw new HttpError(409, "calendar_move_changed");
      if (related.some((item) => item.getString("scheduled_date") === from))
        throw new HttpError(409, "calendar_move_changed");
      record = new DataRecord(tx.findCollectionByNameOrId("payment_records"));
      for (const key of [
        "name",
        "currency",
        "category",
        "payment_method",
        "payer",
      ])
        record.set(key, sub.get(key));
      record.set("subscription_id", sub.id);
      record.set("user", userId);
      record.set("amount", require("./pure/subscription-trial.mjs").subscriptionAmount(sub, from));
      record.set("paid_at", "");
      record.set("auto_paid", false);
      moving = [record];
    }
    const origin = moving[0].getString("scheduled_date") || from;
    if (
      sub &&
      (related.some(
        (item) =>
          !moving.includes(item) &&
          item.getString("due_date").slice(0, 10) === to,
      ) ||
        (to !== origin && projectedOccurrence(tx, sub, to)))
    )
      throw new HttpError(409, "calendar_move_conflict");
    for (const item of moving) {
      item.set("scheduled_date", item.getString("scheduled_date") || from);
      item.set("due_date", to);
      tx.save(item);
    }
    return { updated: moving.length, payment: moving[0].publicExport() };
  });
}
function calendarNextPayment(app, sub) {
  let date = sub.getString("next_payment").slice(0, 10);
  if (!validDate(date)) return "";
  if (!sub.getBool("auto_renew") && sub.getString("trial_start_date")) {
    const cycle = app.findRecordById("cycles", sub.getString("cycle")).getString("name");
    if (!canProjectPayment(sub, date, cycle)) return "";
  }
  const projectionFrom = sub.getString("calendar_projection_from").slice(0, 10);
  if (projectionFrom && date < projectionFrom) {
    if (!sub.getBool("auto_renew")) return "";
    const cycle = app.findRecordById("cycles", sub.getString("cycle")).getString("name");
    const frequency = sub.getFloat("frequency");
    if (sub.getString("record_type") === "credit" || cycle === "One-Time" ||
        !Number.isInteger(frequency) || frequency < 1) return "";
    const anchor = sub.getFloat("billing_anchor_day") || Number(date.slice(8, 10));
    for (let guard = 0; date < projectionFrom && guard < 5000; guard++) {
      const next = nextTrialPaymentDate(sub, date, anchor, cycle) || advanceDate(new Date(date + "T12:00:00Z"), cycle, frequency, anchor, sub.get("billing_calendar")).toISOString().slice(0, 10);
      if (next <= date) return "";
      date = next;
    }
    if (date < projectionFrom || !projectedOccurrence(app, sub, date)) return "";
  }
  const moved = app.findRecordsByFilter(
    "payment_records",
    "user = {:owner} && subscription_id = {:sub} && scheduled_date = {:date}",
    "",
    1,
    0,
    { owner: sub.getString("user"), sub: sub.id, date },
  );
  return moved[0]?.getString("due_date").slice(0, 10) || date;
}
module.exports = {
  moveCalendarPayment,
  projectedOccurrence,
  calendarNextPayment,
};
