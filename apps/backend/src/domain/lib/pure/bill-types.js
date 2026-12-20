const { validDate } = require("./backfill-schedule.js");

const BILL_TYPES = ["electricity", "water", "internet", "gas", "mobile"];
function validBillType(value) {
  return value == null || value === "" || BILL_TYPES.includes(value);
}
function validContractRenewalDate(value) {
  return value === "" || (validDate(value) && value >= "1970-01-01" && value <= "2200-12-31");
}
module.exports = { BILL_TYPES, validBillType, validContractRenewalDate };
