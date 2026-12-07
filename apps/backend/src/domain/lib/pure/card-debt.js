const { validDate } = require("./backfill-schedule.js");

const debtFields = ["name", "currency", "credit_card", "original_amount", "balance", "minimum", "next_date"];
const money = (value) => typeof value === "number" && value >= 0 && value <= 1e12 && value === Number(value.toFixed(2));
const date = (value) => validDate(value) && value >= "1970-01-01" && value <= "2200-12-31";

function validateCardDebt({ name, currency, credit_card = "", original_amount, balance, minimum, next_date = "", last_paid_date = "", last_paid_amount = 0 }) {
  return typeof name === "string" && !!name.trim() && name.length <= 250 &&
    typeof currency === "string" && /^[A-Z]{3}$/.test(currency) &&
    (credit_card === "" || (typeof credit_card === "string" && /^[a-z0-9]{15}$/.test(credit_card))) &&
    money(original_amount) && original_amount > 0 && money(balance) && money(minimum) &&
    (next_date === "" || date(next_date)) && (last_paid_date === "" || date(last_paid_date)) &&
    money(last_paid_amount) && (!!last_paid_date === (last_paid_amount > 0));
}

module.exports = { debtFields, validateCardDebt, money, date };
