const {
  BadRequestError,
  HttpError,
  NotFoundError,
  Record,
  UnauthorizedError,
  onRecordCreate,
  onRecordUpdate,
  repository,
  routerAdd,
} = require("../runtime.cjs");
const { FIELDS, validate } = require("./lib/pure/utility-bills.js");

const collection = "utility_bills";
const endpoint = "/api/bills/usage";
const maxBatchSize = 60;

function owner(e) {
  if (e.auth?.collection().name !== "users") throw new UnauthorizedError();
  return e.auth.id;
}

function owned(e) {
  const user = owner(e);
  const record = repository.findRecordById(
    collection,
    e.request.pathValue("id"),
  );
  if (record.getString("user") !== user) throw new NotFoundError();
  return record;
}

function validated(input) {
  try {
    return validate(input);
  } catch {
    throw new BadRequestError("utility_bill_invalid");
  }
}

function setFields(record, values) {
  for (const [key, value] of Object.entries(values)) record.set(key, value);
}

for (const hook of [onRecordCreate, onRecordUpdate]) {
  hook((e) => {
    setFields(
      e.record,
      validated(
        Object.fromEntries(FIELDS.map((key) => [key, e.record.get(key)])),
      ),
    );
    return e.next();
  }, collection);
}

routerAdd("GET", endpoint, (e) => {
  const user = owner(e);
  return e.json(
    200,
    repository.findRecordsByFilter(
      collection,
      "user = {:user}",
      "-month,id",
      0,
      0,
      { user },
    ),
  );
});

function createBills(user, entries) {
  return repository.runInTransaction((tx) => {
    const schema = tx.findCollectionByNameOrId(collection);
    return entries.map((values, index) => {
      if (
        tx.findRecordsByFilter(
          collection,
          "user = {:user} && file_hash = {:hash}",
          "",
          1,
          0,
          {
            user,
            hash: values.file_hash,
          },
        ).length
      )
        throw new HttpError(409, "utility_bill_duplicate", { index });
      const bill = new Record(schema);
      bill.set("user", user);
      setFields(bill, values);
      tx.save(bill);
      tx.rememberVerifiedUtilityPdf?.(bill);
      return bill;
    });
  });
}

routerAdd("POST", endpoint, (e) => {
  const user = owner(e);
  const [record] = createBills(user, [validated(e.requestInfo().body)]);
  return e.json(201, record);
});

routerAdd("POST", `${endpoint}/batch`, (e) => {
  const user = owner(e);
  const { name, kind, bills } = e.requestInfo().body || {};
  if (!Array.isArray(bills) || !bills.length || bills.length > maxBatchSize) {
    throw new BadRequestError("utility_bill_invalid");
  }
  return e.json(
    201,
    createBills(
      user,
      bills.map((bill) => validated({ ...bill, name, kind })),
    ),
  );
});

routerAdd("PUT", `${endpoint}/{id}`, (e) => {
  const record = owned(e);
  const body = e.requestInfo().body || {};
  const fileHash = record.getString("file_hash");
  if (body.file_hash !== undefined && body.file_hash !== fileHash) {
    throw new BadRequestError("utility_bill_pdf_mismatch");
  }
  const tiers =
    body.kind !== "electricity"
      ? null
      : Object.hasOwn(body, "electricity_tiers")
        ? body.electricity_tiers
        : record.get("electricity_tiers");
  setFields(
    record,
    validated({
      ...body,
      file_hash: fileHash,
      electricity_tiers: tiers,
      water_unit_price:
        body.kind !== "water"
          ? null
          : Object.hasOwn(body, "water_unit_price")
            ? body.water_unit_price
            : record.get("water_unit_price"),
      gas_unit_price:
        body.kind !== "gas"
          ? null
          : Object.hasOwn(body, "gas_unit_price")
            ? body.gas_unit_price
            : record.get("gas_unit_price"),
      gas_energy_kwh:
        body.kind !== "gas"
          ? null
          : Object.hasOwn(body, "gas_energy_kwh")
            ? body.gas_energy_kwh
            : record.get("gas_energy_kwh"),
    }),
  );
  repository.runInTransaction((tx) => {
    tx.save(record);
    tx.rememberVerifiedUtilityPdf?.(record);
  });
  return e.json(200, record);
});

routerAdd("DELETE", `${endpoint}/{id}`, (e) => {
  repository.delete(owned(e));
  return e.json(200, { deleted: true });
});

routerAdd("POST", `${endpoint}/batch-delete`, (e) => {
  const user = owner(e);
  const { ids } = e.requestInfo().body || {};
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.some((id) => typeof id !== "string" || !/^[a-z0-9]{15}$/.test(id))
  ) {
    throw new BadRequestError("utility_bill_invalid");
  }
  const selected = new Set(ids);
  const deleted = repository.runInTransaction((tx) => {
    const targets = tx
      .findRecordsByFilter(collection, "user = {:user}", "", 0, 0, { user })
      .filter((record) => selected.has(record.id));
    for (const record of targets) tx.delete(record);
    return targets.length;
  });
  return e.json(200, { deleted });
});
