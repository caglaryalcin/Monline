var recordTypes = require("./pure/record-types.js");
function cycleNameById(app, cycleId) {
  if (!cycleId) return "";
  try {
    return app.findRecordById("cycles", String(cycleId)).get("name") || "";
  } catch (_) {
    return "";
  }
}
function findOneTimeCycleId(app) {
  try {
    var cycles = app.findRecordsByFilter("cycles", "name = {:name}", "", 1, 0, {
      name: recordTypes.ONE_TIME_CYCLE,
    });
    return cycles.length > 0 ? cycles[0].id : "";
  } catch (_) {
    return "";
  }
}

function resolveCycleForRecordType(app, recordType, cycleId, frequency) {
  if (recordTypes.isCredit(recordType)) {
    var oneTimeId = findOneTimeCycleId(app);
    if (!oneTimeId) {
      return {
        cycleId: "",
        frequency: 1,
        error: "The One-Time cycle is missing; run migration 0022",
      };
    }
    return {
      cycleId: oneTimeId,
      frequency: 1,
      error: "",
    };
  }
  var invalid = recordTypes.validateRecordTypeCycle(
    recordType,
    cycleNameById(app, cycleId),
  );
  if (invalid)
    return {
      cycleId: "",
      frequency: 1,
      error: invalid,
    };
  return {
    cycleId: cycleId,
    frequency: frequency,
    error: "",
  };
}

function applyRecordTypeToRecord(app, record, recordType) {
  var type = recordTypes.normalizeRecordType(recordType);
  var resolved = resolveCycleForRecordType(
    app,
    type,
    record.get("cycle"),
    record.get("frequency") || 1,
  );
  if (resolved.error) return resolved.error;
  record.set("record_type", type);
  record.set("cycle", resolved.cycleId);
  record.set("frequency", resolved.frequency);
  if (type === "credit") {
    record.set("auto_renew", false);
    record.set("notify", false);
    record.set("auto_mark_paid", false);
    record.set("end_date", "");
    record.set("payment_limit", 0);
    record.set("payments_completed", 0);
  }
  return "";
}
module.exports = {
  applyRecordTypeToRecord,
  cycleNameById,
  findOneTimeCycleId,
  resolveCycleForRecordType,
};
