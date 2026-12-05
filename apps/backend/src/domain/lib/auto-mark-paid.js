function markDuePaymentsPaid(app, todayStr) {
  return require("./subscription-schedule.js").advanceDueSubscriptions(
    app,
    todayStr,
  );
}
module.exports = { markDuePaymentsPaid };
