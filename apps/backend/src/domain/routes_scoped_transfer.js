const {
  UnauthorizedError,
  BadRequestError,
  apiLimits,
  repository,
  routerAdd,
} = require("../runtime.cjs");
const transfer = require("./lib/scoped-transfer.js");
const { loadSpendingData } = require("./lib/spending-data.js");
const { spendingData } = require("./lib/pure/spending.js");
const { isStatementPayment } = require("./lib/pure/statement-tracking.js");
for (const scope of ["calendar", "subscriptions", "installments"]) {
  routerAdd("GET", `/api/transfer/${scope}/export`, (e) => {
    if (!e.auth || e.auth.collection().name !== "users")
      throw new UnauthorizedError();
    e.response.header().set("Cache-Control", "no-store");
    return e.json(200, transfer.exportScope(repository, e.auth.id, scope));
  });
  routerAdd(
    "POST",
    `/api/transfer/${scope}/import`,
    (e) => {
      if (!e.auth || e.auth.collection().name !== "users")
        throw new UnauthorizedError();
      try {
        return e.json(
          200,
          transfer.importScope(
            repository,
            e.auth.id,
            scope,
            e.requestInfo().body,
          ),
        );
      } catch (error) {
        return e.json(400, {
          error: ["transfer_invalid_backup", "transfer_too_large", "transfer_incompatible_backup"].includes(
            error.message,
          )
            ? error.message
            : "transfer_import_failed",
        });
      }
    },
    apiLimits.bodyLimit(100 * 1024 * 1024),
  );
}
routerAdd("POST", "/api/subscriptions/delete-all", (e) => {
  if (!e.auth || e.auth.collection().name !== "users")
    throw new UnauthorizedError();
  if (e.requestInfo().body.confirmed !== true)
    return e.json(400, { error: "confirmation_required" });
  const result = repository.runInTransaction((tx) => {
    const subscriptions = tx.findRecordsByFilter(
      "subscriptions",
      "user = {:owner}",
      "",
      0,
      0,
      { owner: e.auth.id },
    );
    const byId = new Map(subscriptions.map((sub) => [sub.id, sub]));
    let paymentsDeleted = 0,
      statementsHidden = 0;
    for (const payment of tx.findRecordsByFilter(
      "payment_records",
      "user = {:owner}",
      "",
      0,
      0,
      { owner: e.auth.id },
    )) {
      if (isStatementPayment(payment.publicExport())) {
        tx.delete(payment);
        paymentsDeleted++;
        continue;
      }
      const sub = byId.get(payment.getString("subscription_id"));
      if (!sub) continue;
      for (const key of [
        "name",
        "currency",
        "category",
        "payment_method",
        "payer",
      ])
        if (!payment.getString(key)) payment.set(key, sub.get(key));
      payment.set("subscription_id", "");
      tx.save(payment);
    }
    for (const sub of subscriptions) tx.delete(sub);
    for (const statement of tx.findRecordsByFilter(
      "bank_statements",
      "user = {:owner}",
      "",
      0,
      0,
      { owner: e.auth.id },
    )) {
      if (statement.getBool("tracking_hidden")) continue;
      statement.set("tracking_hidden", true);
      tx.save(statement);
      statementsHidden++;
    }
    return {
      deleted: subscriptions.length,
      payments_deleted: paymentsDeleted,
      statements_hidden: statementsHidden,
    };
  });
  return e.json(200, result);
});

routerAdd("POST", "/api/installments/delete-all", (e) => {
  if (e.auth?.collection().name !== "users") throw new UnauthorizedError();
  if (e.requestInfo().body.confirmed !== true) throw new BadRequestError("confirmation_required");
  const user = e.auth.id;
  const result = repository.runInTransaction((tx) => {
    const own = (collection) => tx.findRecordsByFilter(collection, "user = {:user}", "", 0, 0, { user });
    const plans = own("subscriptions").filter((record) => record.getString("record_type") !== "credit" && record.getFloat("payment_limit") > 1);
    const ids = new Set(plans.map((record) => record.id));
    const detachPayment = tx.connection.prepare("UPDATE finance_entries SET source_payment='' WHERE user=? AND source_payment=?");
    for (const payment of own("payment_records")) {
      if (!ids.has(payment.getString("subscription_id"))) continue;
      detachPayment.run(user, payment.id);
      tx.delete(payment);
    }
    const detachPlan = tx.connection.prepare("UPDATE finance_rows SET source_subscription='' WHERE user=? AND source_subscription=?");
    for (const plan of plans) {
      detachPlan.run(user, plan.id);
      tx.delete(plan);
    }
    const statementIds = new Set(spendingData(loadSpendingData(tx, user), { trackingOnly: true })
      .installments.map((plan) => plan.statement_id));
    for (const statement of own("bank_statements")) {
      if (!statementIds.has(statement.id)) continue;
      statement.set("installments_hidden", true);
      tx.save(statement);
    }
    return { deleted: plans.length, statements_hidden: statementIds.size };
  });
  return e.json(200, result);
}, apiLimits.bodyLimit(2048));
