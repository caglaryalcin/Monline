function advanceDate(
  date,
  cycleName,
  frequency,
  anchorDay = date.getUTCDate(),
  calendar,
) {
  const result = new Date(date.getTime());
  const months = { Monthly: 1, "Last-Weekday": 1, Quarterly: 3, "Half-Yearly": 6, Yearly: 12 };
  if (typeof months[cycleName] === "number") {
    result.setUTCDate(1);
    result.setUTCMonth(result.getUTCMonth() + frequency * months[cycleName]);
    const lastDay = new Date(result.getTime());
    lastDay.setUTCMonth(lastDay.getUTCMonth() + 1);
    lastDay.setUTCDate(0);
    result.setUTCDate(Math.min(anchorDay, lastDay.getUTCDate()));
    if (cycleName === "Last-Weekday")
      result.setUTCDate(Number(require("./pure/last-weekday.mjs").lastWeekdayOfMonth(result.toISOString().slice(0, 10), calendar).slice(8, 10)));
    return result;
  }
  switch (cycleName) {
    case "Daily":
      result.setUTCDate(result.getUTCDate() + frequency);
      break;
    case "Weekly":
      result.setUTCDate(result.getUTCDate() + frequency * 7);
      break;
  }
  return result;
}

function formatLocalDate(date) {
  const month = date.getMonth() + 1;
  const day = date.getDate();
  return (
    date.getFullYear() +
    "-" +
    (month < 10 ? "0" + month : month) +
    "-" +
    (day < 10 ? "0" + day : day)
  );
}

function getPricePerMonth(price, cycleName, frequency, exchangeRate) {
  const converted = price / (exchangeRate || 1);
  const f = frequency || 1;
  switch (cycleName) {
    case "Daily":
      return (converted / f) * 30.44;
    case "Weekly":
      return (converted / f) * (52 / 12);
    case "Monthly":
    case "Last-Weekday":
      return converted / f;
    case "Quarterly":
      return converted / (f * 3);
    case "Half-Yearly":
      return converted / (f * 6);
    case "Yearly":
      return converted / (f * 12);
    case "One-Time":
      return 0;
    default:
      return converted;
  }
}
module.exports = {
  advanceDate,
  formatLocalDate,
  getPricePerMonth,
};
