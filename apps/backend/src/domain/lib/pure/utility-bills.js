const { validDate } = require("./backfill-schedule.js");

const FIELDS = [
  "name",
  "kind",
  "month",
  "usage",
  "amount",
  "currency",
  "file_hash",
  "electricity_tiers",
  "water_unit_price",
  "gas_unit_price",
  "gas_energy_kwh",
];

function validNumber(value, limit, precision) {
  return (
    Number.isFinite(value) &&
    value >= 0 &&
    value <= limit &&
    value === Number(value.toFixed(precision))
  );
}

function validateTiers(tiers, kind) {
  if (tiers == null) return null;
  if (
    kind !== "electricity" ||
    typeof tiers !== "object" ||
    Array.isArray(tiers)
  ) {
    throw new Error("utility_bill_invalid");
  }
  const result = {};
  for (const [key, tier] of Object.entries(tiers)) {
    if (
      !["low", "high"].includes(key) ||
      !tier ||
      !validNumber(tier.usage, 1e9, 6) ||
      !validNumber(tier.rate, 1e9, 8) ||
      !validNumber(tier.amount, 1e12, 4)
    )
      throw new Error("utility_bill_invalid");
    result[key] = { usage: tier.usage, rate: tier.rate, amount: tier.amount };
  }
  return Object.keys(result).length ? result : null;
}

function validate(input) {
  const {
    name,
    kind,
    month,
    usage,
    amount,
    currency,
    file_hash,
    electricity_tiers,
    water_unit_price,
    gas_unit_price,
    gas_energy_kwh,
  } = input || {};
  if (
    typeof name !== "string" ||
    !name.trim() ||
    name.trim().length > 120 ||
    !["electricity", "gas", "water"].includes(kind) ||
    typeof month !== "string" ||
    !validDate(`${month}-01`) ||
    month < "1970-01" ||
    month > "2200-12" ||
    !validNumber(usage, 1e9, 6) ||
    !validNumber(amount, 1e12, 4) ||
    typeof currency !== "string" ||
    !/^[A-Z]{3}$/.test(currency) ||
    typeof file_hash !== "string" ||
    !/^[a-f0-9]{64}$/.test(file_hash) ||
    (water_unit_price != null &&
      (kind !== "water" || !validNumber(water_unit_price, 1e9, 8))) ||
    (gas_unit_price != null &&
      (kind !== "gas" || !validNumber(gas_unit_price, 1e9, 8))) ||
    (gas_energy_kwh != null &&
      (kind !== "gas" || !validNumber(gas_energy_kwh, 1e9, 6)))
  )
    throw new Error("utility_bill_invalid");
  return {
    name: name.trim(),
    kind,
    month,
    usage,
    amount,
    currency,
    file_hash,
    ...(electricity_tiers === undefined
      ? {}
      : { electricity_tiers: validateTiers(electricity_tiers, kind) }),
    ...(water_unit_price === undefined ? {} : { water_unit_price }),
    ...(gas_unit_price === undefined ? {} : { gas_unit_price }),
    ...(gas_energy_kwh === undefined ? {} : { gas_energy_kwh }),
  };
}

module.exports = { FIELDS, validate };
