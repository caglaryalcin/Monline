const { validDate } = require("./backfill-schedule.js");
const { validSkip } = require("./bill-skip.js");
const { validBillType, validContractRenewalDate } = require("./bill-types.js");
const FIELDS = ["name", "date", "amount", "currency", "status", "notes", "bill_skip", "bill_type", "contract_renewal_date"];
function validate(input) {
  if (!input || typeof input !== "object") throw new Error("bill_invalid");
  const { name, date, amount, currency, status } = input;
  const notes = input.notes ?? "";
  const billType = input.bill_type ?? "";
  const renewalDate = input.contract_renewal_date ?? "";
  if (
    typeof name !== "string" ||
    !name.trim() ||
    name.length > 250 ||
    !validDate(date) ||
    date < "1970-01-01" ||
    date > "2200-12-31" ||
    typeof amount !== "number" ||
    !Number.isFinite(amount) ||
    (input.bill_skip ? amount !== 0 : amount <= 0) ||
    amount > 1e12 ||
    amount !== Number(amount.toFixed(2)) ||
    typeof currency !== "string" ||
    !/^[A-Z]{3}$/.test(currency) ||
    !["planned", "settled"].includes(status) ||
    typeof notes !== "string" ||
    notes.length > 2000 ||
    !validBillType(billType) ||
    !validContractRenewalDate(renewalDate) ||
    (renewalDate && billType !== "mobile") ||
    !validSkip(input)
  )
    throw new Error("bill_invalid");
  return {
    name: name.trim(),
    date,
    amount,
    currency,
    status,
    notes: notes.trim(),
    bill_skip: input.bill_skip || "",
    bill_type: billType,
    contract_renewal_date: renewalDate,
  };
}
module.exports = { FIELDS, validate };
