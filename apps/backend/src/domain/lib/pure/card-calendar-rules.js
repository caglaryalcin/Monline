const paymentKey = /^(?:(?:manual|ledger):[a-z0-9]{15}|statement:[a-f0-9]{64})$/;
const pairKey = /^pair:[a-z0-9]{15}:[a-f0-9]{64}$/;

function readCalendarRules(value) {
  if (typeof value === "string") {
    try { value = JSON.parse(value); } catch { value = null; }
  }
  function keys(items, allowPayments) {
    if (!Array.isArray(items)) return [];
    return [...new Set(items.filter((key) => typeof key === "string" &&
      (pairKey.test(key) || (allowPayments && paymentKey.test(key)))))];
  }
  return {
    hidden: keys(value?.hidden, true),
    separated: keys(value?.separated, false),
  };
}

module.exports = { readCalendarRules };
