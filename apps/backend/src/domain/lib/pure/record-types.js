var ONE_TIME_CYCLE = "One-Time";
function normalizeRecordType(value) {
  return value === "credit" ? "credit" : "expense";
}
function isCredit(value) {
  return normalizeRecordType(value) === "credit";
}
function isExpense(value) {
  return !isCredit(value);
}
function isOneTimeCycle(cycleName) {
  return String(cycleName || "") === ONE_TIME_CYCLE;
}

function validateRecordTypeCycle(recordType, cycleName) {
  if (isExpense(recordType) && isOneTimeCycle(cycleName)) {
    return "The One-Time cycle is reserved for credits";
  }
  return "";
}
module.exports = {
  isCredit,
  isExpense,
  isOneTimeCycle,
  normalizeRecordType,
  ONE_TIME_CYCLE,
  validateRecordTypeCycle,
};
