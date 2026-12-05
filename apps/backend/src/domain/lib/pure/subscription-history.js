var trialHelpers = require("./subscription-trial.mjs");
var limits = require("./subscription-limits.js");


var MAX_OCCURRENCES = 20000;

var TIMELINE_EVENTS = ["created", "price_changed", "cycle_changed"];
function toNumber(value) {
  var parsed = Number(value);
  return isFinite(parsed) ? parsed : 0;
}
function roundMoney(value) {
  return Math.round(value * 100) / 100;
}
function normalizeSnapshot(input) {
  var source = input || {};
  var frequency = Math.floor(toNumber(source.frequency));
  return {
    price: toNumber(source.price),
    cycleName: String(source.cycleName || ""),
    frequency: frequency > 0 ? frequency : 1,
    currency: String(source.currency || ""),
    inactive: !!source.inactive,
  };
}
function changeEvent(type, from, to, effectiveDate) {
  return {
    event_type: type,
    effective_date: effectiveDate,
    old_price: from.price,
    new_price: to.price,
    old_cycle: from.cycleName,
    new_cycle: to.cycleName,
    old_frequency: from.frequency,
    new_frequency: to.frequency,
    old_currency: from.currency,
    new_currency: to.currency,
  };
}

function createdEvent(snapshot, effectiveDate) {
  var to = normalizeSnapshot(snapshot);
  var empty = {
    price: 0,
    cycleName: "",
    frequency: 0,
    currency: "",
    inactive: false,
  };
  var event = changeEvent("created", empty, to, limits.dateOnly(effectiveDate));
  event.old_frequency = 0;
  return event;
}

function diffSubscriptionSnapshot(before, after, effectiveDate) {
  var from = normalizeSnapshot(before);
  var to = normalizeSnapshot(after);
  var date = limits.dateOnly(effectiveDate);
  var events = [];
  if (from.price !== to.price) {
    events.push(changeEvent("price_changed", from, to, date));
  }
  if (from.cycleName !== to.cycleName || from.frequency !== to.frequency) {
    events.push(changeEvent("cycle_changed", from, to, date));
  }
  if (from.currency !== to.currency) {
    events.push(changeEvent("currency_changed", from, to, date));
  }
  if (from.inactive !== to.inactive) {
    events.push(
      changeEvent(to.inactive ? "paused" : "resumed", from, to, date),
    );
  }
  return events;
}
function isTimelineEvent(event) {
  return TIMELINE_EVENTS.indexOf(String(event && event.event_type)) !== -1;
}
function byEffectiveDate(a, b) {
  var left = limits.dateOnly(a.effective_date);
  var right = limits.dateOnly(b.effective_date);
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function buildPriceTimeline(events, fallback) {
  var current = normalizeSnapshot(fallback);
  var relevant = (events || [])
    .filter(isTimelineEvent)
    .slice()
    .sort(byEffectiveDate);
  var segments = [];
  for (var i = 0; i < relevant.length; i++) {
    var event = relevant[i];
    var from = limits.dateOnly(event.effective_date);
    if (!from) continue;
    var frequency = Math.floor(toNumber(event.new_frequency));
    current = {
      price: toNumber(event.new_price),
      cycleName: String(event.new_cycle || current.cycleName),
      frequency: frequency > 0 ? frequency : current.frequency,
      currency: String(event.new_currency || current.currency),
      inactive: current.inactive,
    };
    var previous = segments[segments.length - 1];
    if (previous && previous.from === from) {
      segments[segments.length - 1] = {
        from: from,
        price: current.price,
        cycleName: current.cycleName,
        frequency: current.frequency,
      };
      continue;
    }
    segments.push({
      from: from,
      price: current.price,
      cycleName: current.cycleName,
      frequency: current.frequency,
    });
  }
  if (segments.length === 0) {
    var since = limits.dateOnly(fallback && fallback.since);
    if (!since) return [];
    return [
      {
        from: since,
        price: current.price,
        cycleName: current.cycleName,
        frequency: current.frequency,
      },
    ];
  }
  return segments;
}

function segmentAt(segments, date) {
  var day = limits.dateOnly(date);
  var found = null;
  for (var i = 0; i < (segments || []).length; i++) {
    if (segments[i].from <= day) found = segments[i];
  }
  return found;
}

function buildPausedRanges(events) {
  var relevant = (events || [])
    .filter(function (event) {
      return event.event_type === "paused" || event.event_type === "resumed";
    })
    .slice()
    .sort(byEffectiveDate);
  var ranges = [];
  var open = "";
  for (var i = 0; i < relevant.length; i++) {
    var date = limits.dateOnly(relevant[i].effective_date);
    if (!date) continue;
    if (relevant[i].event_type === "paused") {
      if (!open) open = date;
      continue;
    }
    if (open) {
      ranges.push({
        from: open,
        to: date,
      });
      open = "";
    }
  }
  return open
    ? ranges.concat([
        {
          from: open,
          to: "",
        },
      ])
    : ranges;
}
function isPausedOn(ranges, date) {
  for (var i = 0; i < ranges.length; i++) {
    if (ranges[i].from > date) continue;
    if (!ranges[i].to || date < ranges[i].to) return true;
  }
  return false;
}

function computeSpendTotal(options) {
  var config = options || {};
  var segments = config.segments || [];
  var until = limits.dateOnly(config.until);
  var endDate = limits.dateOnly(config.endDate);
  var paymentLimit = limits.nonNegativeInteger(config.paymentLimit);
  var pausedRanges = config.pausedRanges || [];
  var advanceDate = config.advanceDate;
  var result = {
    total: 0,
    payments: 0,
    firstDate: "",
    lastDate: "",
  };
  if (segments.length === 0 || !until || !advanceDate) return result;
  var date = segments[0].from;
  var since = limits.dateOnly(config.since);
  if (since && since > date) date = since;
  var trialEnd = Number(config.trial?.trial_duration) > 0 ? trialHelpers.trialEndDate(config.trial) : "";
  var anchorDay = Number((trialEnd || date).slice(8, 10));
  var steps = 0;
  while (date <= until && steps < MAX_OCCURRENCES) {
    steps += 1;
    if (endDate && date > endDate) break;
    if (paymentLimit && result.payments >= paymentLimit) break;

    var segment = segmentAt(segments, date);
    if (!isPausedOn(pausedRanges, date)) {
      result.total += trialHelpers.subscriptionAmount({ ...config.trial, price: segment.price }, date);
      result.payments += 1;
      if (!result.firstDate) result.firstDate = date;
      result.lastDate = date;
    }
    var advanced = advanceDate(
      new Date(date + "T00:00:00.000Z"),
      segment.cycleName,
      segment.frequency,
      anchorDay,
    );
    var next = trialHelpers.nextTrialPaymentDate(config.trial, date, anchorDay, segment.cycleName) || limits.dateOnly(advanced && advanced.toISOString());
    if (!next || next <= date) break;
    if (segment.cycleName === "Daily" || segment.cycleName === "Weekly")
      anchorDay = Number(next.slice(8, 10));
    date = next;
  }
  result.total = roundMoney(result.total);
  return result;
}

function summarizePaidRecords(records, segments, trial) {
  var result = {
    total: 0,
    payments: 0,
    lastPaidDate: "",
  };
  for (var i = 0; i < (records || []).length; i++) {
    var record = records[i] || {};
    var paidAt = limits.dateOnly(record.paid_at);
    if (!String(record.paid_at || "")) continue;
    var amount = Number(record.amount);
    if (record.amount == null || record.amount === "" || !isFinite(amount)) {
      var segment = segmentAt(segments, record.due_date);
      amount = segment ? trialHelpers.subscriptionAmount({ ...trial, price: segment.price }, record.due_date) : 0;
    }
    result.total += amount;
    result.payments += 1;
    if (paidAt > result.lastPaidDate) result.lastPaidDate = paidAt;
  }
  result.total = roundMoney(result.total);
  return result;
}
module.exports = {
  MAX_OCCURRENCES,
  TIMELINE_EVENTS,
  buildPausedRanges,
  buildPriceTimeline,
  computeSpendTotal,
  createdEvent,
  diffSubscriptionSnapshot,
  normalizeSnapshot,
  roundMoney,
  segmentAt,
  summarizePaidRecords,
};
