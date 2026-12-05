const { Record } = require("../../runtime.cjs");
var historyMath = require("./pure/subscription-history.js");
var historyDates = require("./date-helpers.js");
var historyLimits = require("./pure/subscription-limits.js");
const { subscriptionPrice } = require("./pure/subscription-prices.mjs");

function applyScheduledPrices(segments, changes) {
  const dates = [...new Set([...segments.map((segment) => segment.from), ...changes.map((change) => change.effective_date)])].sort();
  return dates.flatMap((date) => {
    const segment = segments.filter((item) => item.from <= date).at(-1);
    return segment ? [{ ...segment, from: date, price: subscriptionPrice({ price: segment.price, price_changes: changes }, date) }] : [];
  });
}


function relatedName(app, collection, id, field) {
  if (!id) return "";
  try {
    return String(app.findRecordById(collection, String(id)).get(field) || "");
  } catch (_) {
    return "";
  }
}

function snapshotFromRecord(app, record) {
  if (!record) return null;
  return {
    price: record.get("price"),
    cycleName: relatedName(app, "cycles", record.get("cycle"), "name"),
    frequency: record.get("frequency"),
    currency: relatedName(app, "currencies", record.get("currency"), "code"),
    inactive: !!record.get("inactive"),
  };
}
function today() {
  return historyDates.formatLocalDate(new Date());
}
function writeEvents(app, subscription, events) {
  var collection = app.findCollectionByNameOrId("subscription_history");
  for (var i = 0; i < events.length; i++) {
    var event = events[i];
    var record = new Record(collection);
    record.set("subscription_id", subscription.id);
    record.set("user", subscription.get("user"));
    record.set("event_type", event.event_type);
    record.set("effective_date", event.effective_date);
    record.set("old_price", event.old_price);
    record.set("new_price", event.new_price);
    record.set("old_cycle", event.old_cycle);
    record.set("new_cycle", event.new_cycle);
    record.set("old_frequency", event.old_frequency);
    record.set("new_frequency", event.new_frequency);
    record.set("old_currency", event.old_currency);
    record.set("new_currency", event.new_currency);
    app.save(record);
  }
}

function logCreated(app, record) {
  try {
    var startDate = historyLimits.dateOnly(record.get("start_date"));
    var nextPayment = historyLimits.dateOnly(record.get("next_payment"));
    var event = historyMath.createdEvent(
      snapshotFromRecord(app, record),
      startDate || nextPayment || today(),
    );
    writeEvents(app, record, [event]);
  } catch (error) {
    console.log(
      "[Monline] subscription history (create) failed for " + record.id + ":",
      error,
    );
  }
}

function logChanges(app, record, before) {
  try {
    var events = historyMath.diffSubscriptionSnapshot(
      before,
      snapshotFromRecord(app, record),
      today(),
    );
    if (events.length === 0) return;
    writeEvents(app, record, events);
  } catch (error) {
    console.log(
      "[Monline] subscription history (update) failed for " + record.id + ":",
      error,
    );
  }
}

function deleteForSubscription(app, subscriptionId) {
  try {
    var events = app.findRecordsByFilter(
      "subscription_history",
      "subscription_id = {:id}",
      "",
      0,
      0,
      {
        id: subscriptionId,
      },
    );
    for (var i = 0; i < events.length; i++) app.delete(events[i]);
  } catch (error) {
    console.log(
      "[Monline] subscription history (delete) failed for " +
        subscriptionId +
        ":",
      error,
    );
  }
}
function listForSubscription(app, subscriptionId) {
  var records = app.findRecordsByFilter(
    "subscription_history",
    "subscription_id = {:id}",
    "effective_date,created",
    0,
    0,
    {
      id: subscriptionId,
    },
  );
  var events = [];
  for (var i = 0; i < records.length; i++) {
    var record = records[i];
    events.push({
      id: record.id,
      event_type: record.get("event_type"),
      effective_date: historyLimits.dateOnly(record.get("effective_date")),
      old_price: record.get("old_price"),
      new_price: record.get("new_price"),
      old_cycle: record.get("old_cycle"),
      new_cycle: record.get("new_cycle"),
      old_frequency: record.get("old_frequency"),
      new_frequency: record.get("new_frequency"),
      old_currency: record.get("old_currency"),
      new_currency: record.get("new_currency"),
      note: record.get("note"),
      created: String(record.get("created") || ""),
    });
  }
  return events;
}
function paidRecordsFor(app, subscriptionId, userId) {
  try {
    var records = app.findRecordsByFilter(
      "payment_records",
      "subscription_id = {:id} && user = {:user}",
      "due_date",
      0,
      0,
      {
        id: subscriptionId,
        user: userId,
      },
    );
    var rows = [];
    for (var i = 0; i < records.length; i++) {
      rows.push({
        due_date: records[i].get("due_date"),
        paid_at: records[i].get("paid_at"),
        amount: records[i].get("amount"),
      });
    }
    return rows;
  } catch (_) {
    return [];
  }
}

function buildHistoryResponse(app, subscription) {
  var events = listForSubscription(app, subscription.id);
  var snapshot = snapshotFromRecord(app, subscription);
  var startDate = historyLimits.dateOnly(subscription.get("start_date"));
  var cancellationDate = historyLimits.dateOnly(
    subscription.get("cancellation_date"),
  );
  var endDate = historyLimits.dateOnly(subscription.get("end_date"));
  var todayStr = today();
  var segments = historyMath.buildPriceTimeline(events, {
    price: snapshot.price,
    cycleName: snapshot.cycleName,
    frequency: snapshot.frequency,
    currency: snapshot.currency,
    since:
      startDate || historyLimits.dateOnly(subscription.get("next_payment")),
  });
  const changes = subscription.get("price_changes") || [];
  const baseSegments = segments;
  segments = applyScheduledPrices(baseSegments, changes);
  for (const change of changes) {
    if (change.effective_date > todayStr) continue;
    const previous = new Date(change.effective_date + "T12:00:00Z");
    previous.setUTCDate(previous.getUTCDate() - 1);
    const date = previous.toISOString().slice(0, 10);
    const segment = baseSegments.filter((item) => item.from <= date).at(-1);
    events.push({
      id: `scheduled-price-${change.effective_date}`,
      event_type: "price_changed",
      effective_date: change.effective_date,
      old_price: subscriptionPrice({ price: segment?.price ?? snapshot.price, price_changes: changes }, date),
      new_price: change.price,
      old_cycle: "", new_cycle: "", old_frequency: 0, new_frequency: 0,
      old_currency: snapshot.currency, new_currency: snapshot.currency,
      note: "scheduled", created: "",
    });
  }

  var until =
    cancellationDate && cancellationDate < todayStr
      ? cancellationDate
      : todayStr;
  var estimated = historyMath.computeSpendTotal({
    trial: { billing_calendar: subscription.get("billing_calendar"), trial_months: subscription.get("trial_months"), trial_duration: subscription.get("trial_duration"), trial_unit: subscription.get("trial_unit"), trial_start_date: subscription.get("trial_start_date") },
    segments: segments,
    until: until,
    endDate: endDate,
    paymentLimit: subscription.get("payment_limit"),
    pausedRanges: [...historyMath.buildPausedRanges(events), ...(subscription.get("billing_pauses") || [])],
    advanceDate: (date, cycle, frequency, anchor) => historyDates.advanceDate(date, cycle, frequency, anchor, subscription.get("billing_calendar")),
  });
  var paid = historyMath.summarizePaidRecords(
    paidRecordsFor(app, subscription.id, subscription.get("user")),
    segments,
    { trial_months: subscription.get("trial_months"), trial_duration: subscription.get("trial_duration"), trial_unit: subscription.get("trial_unit"), trial_start_date: subscription.get("trial_start_date") },
  );
  return {
    subscription: {
      id: subscription.id,
      name: subscription.get("name"),
      record_type: subscription.get("record_type") || "expense",
      currency: snapshot.currency,
      currency_symbol: relatedName(
        app,
        "currencies",
        subscription.get("currency"),
        "symbol",
      ),
      cycle: snapshot.cycleName,
      frequency: snapshot.frequency,
      price: subscriptionPrice(subscription, todayStr),
    },
    events: events,
    timeline: segments,
    totals: {
      since: segments.length > 0 ? segments[0].from : "",
      until: until,
      estimated_total: estimated.total,
      estimated_payments: estimated.payments,
      last_estimated_date: estimated.lastDate,
      paid_total: paid.total,
      paid_payments: paid.payments,
      last_paid_date: paid.lastPaidDate,
    },
  };
}
module.exports = {
  buildHistoryResponse,
  deleteForSubscription,
  listForSubscription,
  logChanges,
  logCreated,
  snapshotFromRecord,
  writeEvents,
};
