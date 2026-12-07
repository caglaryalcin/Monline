const {
  repository, Record, routerAdd, UnauthorizedError, BadRequestError, NotFoundError,
  onRecordCreate, onRecordUpdate, apiLimits,
} = require("../runtime.cjs");
const { debtFields, validateCardDebt, money, date } = require("./lib/pure/card-debt.js");

const COLLECTION = "manual_card_debts";

function owner(e) {
  if (e.auth?.collection().name !== "users") throw new UnauthorizedError();
  return e.auth.id;
}

function owned(tx, e, user) {
  const record = tx.findRecordById(COLLECTION, e.request.pathValue("id"));
  if (record.getString("user") !== user) throw new NotFoundError();
  return record;
}

for (const hook of [onRecordCreate, onRecordUpdate]) {
  hook((e) => {
    if (!validateCardDebt(e.record.publicExport())) throw new BadRequestError("card_debt_invalid");
    e.record.set("name", e.record.getString("name").trim());
    return e.next();
  }, COLLECTION);
}

function save(e, create) {
  const user = owner(e);
  const body = e.requestInfo().body || {};
  if (!validateCardDebt(body)) throw new BadRequestError("card_debt_invalid");
  const saved = repository.runInTransaction((tx) => {
    const record = create ? new Record(tx.findCollectionByNameOrId(COLLECTION)) : owned(tx, e, user);
    if (!create && (record.getFloat("balance") !== body.expected_balance ||
        record.getString("currency") !== body.currency)) throw new BadRequestError("card_debt_changed");
    record.set("user", user);
    for (const field of debtFields) record.set(field, body[field] ?? "");
    tx.save(record);
    return record;
  });
  return e.json(create ? 201 : 200, saved);
}

routerAdd("GET", "/api/card-debts", (e) => e.json(200,
  repository.findRecordsByFilter(COLLECTION, "user = {:user}", "name,id", 0, 0, { user: owner(e) })));
routerAdd("POST", "/api/card-debts", (e) => save(e, true), apiLimits.bodyLimit(4096));
routerAdd("PUT", "/api/card-debts/{id}", (e) => save(e, false), apiLimits.bodyLimit(4096));
routerAdd("POST", "/api/card-debts/{id}/payments", (e) => {
  const user = owner(e);
  const { amount, paid_date, next_date, expected_balance } = e.requestInfo().body || {};
  if (!money(amount) || amount <= 0 || !date(paid_date) || (next_date && !date(next_date)))
    throw new BadRequestError("card_debt_invalid");
  const saved = repository.runInTransaction((tx) => {
    const record = owned(tx, e, user);
    const balance = record.getFloat("balance");
    if (balance !== expected_balance) throw new BadRequestError("card_debt_changed");
    if (amount > balance) throw new BadRequestError("card_debt_invalid");
    const remaining = (Math.round(balance * 100) - Math.round(amount * 100)) / 100;
    record.set("balance", remaining);
    record.set("last_paid_amount", amount);
    record.set("last_paid_date", paid_date);
    if (!remaining || next_date !== undefined) record.set("next_date", remaining ? next_date ?? "" : "");
    tx.save(record);
    return record;
  });
  return e.json(200, saved);
}, apiLimits.bodyLimit(4096));
routerAdd("DELETE", "/api/card-debts/{id}", (e) => {
  const user = owner(e);
  repository.runInTransaction((tx) => tx.delete(owned(tx, e, user)));
  return e.json(200, { deleted: true });
});
