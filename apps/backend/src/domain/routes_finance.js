const { isDeepStrictEqual } = require("node:util");
const {
  repository,
  routerAdd,
  Record,
  UnauthorizedError,
  ForbiddenError,
  BadRequestError,
  HttpError,
  NotFoundError,
  onRecordCreate,
  onRecordUpdate,
  onRecordDelete,
} = require("../runtime.cjs");
const finance = require("./lib/pure/finance.js");
const { validMealCardLinks, mealCardPayments } = require("./lib/pure/meal-cards.js");
const { createMealCardYear } = require("./lib/meal-card-year.js");
const financeYears = require("./lib/pure/finance-years.js");
const { validDate } = require("./lib/pure/backfill-schedule.js");
const { isLoanRow, loanKey, loanScheduleRevision } = require("./lib/pure/loans.js");
const { compareCardPayment } = require("./lib/pure/finance-card-payments.js");
const references = require("./lib/finance-references.js");
const { loanPaymentDate, updateLoanPaymentDay } = require("./lib/loan-payment-day.js");
const fields = {
  finance_rows: [
    "name",
    "kind",
    "salary_basis",
    "salary_basis_months",
    "expense_type",
    "notes",
    "payment_card",
    "bill_type",
    "row_order",
    "is_loan",
    "is_rent",
    "is_meal_card",
    "meal_card_expense",
    "is_auto_carryover",
    "loan_id",
    "loan_principal",
    "loan_start_date",
    "loan_end_date",
    "loan_installment_amount",
    "loan_payment_day",
    "rent_start_date",
    "rent_end_date",
    "rent_amount",
    "year",
    "origin_row",
    "is_deleted",
  ],
  finance_statement_links: ["row_id", "month", "statement_id", "allow_month_boundary"],
  finance_card_transactions: [
    "row_id",
    "month",
    "date",
    "merchant",
    "amount",
    "notes",
  ],
  finance_entries: [
    "bill_skip",
    "row_id",
    "date",
    "amount",
    "status",
    "settled_date",
    "payment_tag",
    "notes",
  ],
  salary_history: ["effective_date", "amount", "notes"],
  finance_benchmarks: [
    "month",
    "salary_tag",
    "usd",
    "eur",
    "minimum_wage",
    "rate_date",
    "source",
    "updated_at",
  ],
};
function own(name, user) {
  const records = repository.findRecordsByFilter(
    name,
    "user = {:user}",
    "",
    0,
    0,
    {
      user,
    },
  );
  return name === "finance_rows"
    ? records.sort((a, b) => a.getFloat("row_order") - b.getFloat("row_order"))
    : records;
}
function user(e) {
  if (!e.auth || e.auth.collection().name !== "users")
    throw new UnauthorizedError();
  return e.auth.id;
}
function financeYearData(owner) {
  return Object.fromEntries(
    ["finance_rows", "finance_entries", "finance_statement_links", "finance_card_transactions"]
      .map((name) => [name, own(name, owner).map((record) => record.publicExport())]),
  );
}
function yearRows(owner, year) {
  const data = financeYearData(owner);
  return financeYears.rowsForYear(data.finance_rows, year, data);
}
function yearRow(owner, id, year, forNewPayment = false) {
  const data = financeYearData(owner);
  return financeYears.rowForYear(data.finance_rows, id, year, data, forNewPayment);
}
function owned(name, id, owner) {
  const record = repository.findRecordById(name, id);
  if (record.getString("user") !== owner) throw new NotFoundError();
  return record;
}
function check(record) {
  if (record.collection().name === "finance_rows" && record.getBool("is_loan"))
    record.set("payment_card", "");
  if (record.collection().name === "finance_entries") {
    const row = owned("finance_rows", record.getString("row_id"), record.getString("user"));
    if (row.getBool("is_loan")) record.set("payment_tag", "direct");
  }
  const values = Object.fromEntries(
    fields[record.collection().name].map((key) => [key, record.get(key)]),
  );
  if (record.collection().name === "finance_rows")
    values.contract_renewal_date = record.getString("contract_renewal_date");
  const reason = finance.validate(record.collection().name, values);
  if (reason) throw new BadRequestError(reason);
  if (
    record.collection().name === "finance_rows" &&
    (values.kind !== "expense" || values.expense_type === "credit_card") &&
    repository.connection
      .prepare(
        `SELECT 1 FROM budget_matches m JOIN finance_entries e ON e.id=m.target_id
      WHERE m.target_type='finance_entries' AND e.row_id=? LIMIT 1`,
      )
      .get(record.id)
  )
    throw new BadRequestError("budget_remove_proof_first");
  if (record.collection().name === "finance_rows" && values.payment_card) {
    const card = owned(
      "finance_rows",
      values.payment_card,
      record.getString("user"),
    );
    if (
      values.kind !== "expense" ||
      values.expense_type === "credit_card" ||
      card.getString("expense_type") !== "credit_card" ||
      card.id === record.id
    )
      throw new BadRequestError("budget_invalid_card");
  }
  if (
    record.collection().name === "finance_rows" &&
    (values.kind !== "expense" || values.expense_type !== "credit_card") &&
    ["finance_card_transactions", "finance_statement_links"].some(
      (name) =>
        repository.findRecordsByFilter(name, "row_id = {:row}", "", 1, 0, {
          row: record.id,
        }).length,
    )
  )
    throw new BadRequestError("finance_card_type_in_use");
  if (record.collection().name === "finance_entries") {
    const row = owned("finance_rows", values.row_id, record.getString("user"));
    if (values.bill_skip && (row.getString("kind") !== "expense" ||
        !row.getString("bill_type") || row.getString("expense_type") === "credit_card" ||
        record.getString("source_payment")))
      throw new BadRequestError("finance_invalid_entry");
    if (
      values.payment_tag &&
      (row.getString("kind") !== "expense" ||
        row.getString("expense_type") === "credit_card")
    )
      throw new BadRequestError("finance_invalid_payment_tag");
  }
  if (
    record.collection().name === "finance_rows" &&
    (values.kind !== "expense" || values.expense_type === "credit_card") &&
    own("finance_entries", record.getString("user")).some(
      (entry) =>
        entry.getString("row_id") === record.id &&
        entry.getString("payment_tag"),
    )
  )
    throw new BadRequestError("finance_payment_tag_in_use");
  if (record.collection().name === "finance_card_transactions") {
    const row = owned("finance_rows", values.row_id, record.getString("user"));
    if (
      row.getString("kind") !== "expense" ||
      row.getString("expense_type") !== "credit_card"
    )
      throw new BadRequestError("finance_invalid_card_transaction");
  }
  if (record.collection().name === "finance_statement_links") {
    const owner = record.getString("user");
    const row = owned("finance_rows", values.row_id, owner);
    const statement = owned("bank_statements", values.statement_id, owner);
    if (
      row.getString("kind") !== "expense" ||
      row.getString("expense_type") !== "credit_card"
    )
      throw new BadRequestError("finance_invalid_statement_link");
    if (values.allow_month_boundary && !compareCardPayment(
      financeYearData(owner), row.id, statement.publicExport(), values.month,
    ).month_boundary_eligible)
      throw new BadRequestError("finance_invalid_month_boundary");
    if (
      own("finance_statement_links", owner).some(
        (link) =>
          link.id !== record.id &&
          (link.getString("statement_id") === values.statement_id ||
            (link.getString("row_id") === values.row_id &&
              link.getString("month") === values.month)),
      )
    )
      throw new BadRequestError("finance_statement_link_conflict");
  }
  if (record.collection().name === "finance_rows" && values.origin_row) {
    const root = owned("finance_rows", values.origin_row, record.getString("user"));
    if (root.id === record.id || root.getString("origin_row")) throw new BadRequestError("finance_invalid_row");
  }
  if (["finance_entries", "finance_card_transactions", "finance_statement_links"].includes(record.collection().name)) {
    const row = owned("finance_rows", values.row_id, record.getString("user"));
    const year = Number((values.date || values.month || "").slice(0, 4));
    if (row.getBool("is_deleted") || (row.getFloat("year") && row.getFloat("year") !== year))
      throw new BadRequestError("finance_invalid_year");
  }
  const uniqueField =
    record.collection().name === "salary_history"
      ? "effective_date"
      : record.collection().name === "finance_benchmarks"
        ? "month"
        : null;
  if (
    uniqueField &&
    own(record.collection().name, record.getString("user")).some(
      (row) =>
        row.id !== record.id &&
        row.getString(uniqueField) === values[uniqueField],
    )
  )
    throw new BadRequestError("finance_duplicate_date");
}
const loanMetadataFields = [
  "loan_principal", "loan_payment_day", "loan_start_date", "loan_end_date", "loan_installment_amount",
];
function isLoanMetadataUpdate(record) {
  const previous = record.original();
  return (
    record.id === previous.id &&
    record.getBool("is_loan") &&
    record.getString("kind") === "expense" &&
    record.getString("expense_type") !== "credit_card" &&
    loanMetadataFields.some((field) => record.get(field) !== previous.get(field)) &&
    record.collection().fields.every(
      ({ name }) => loanMetadataFields.includes(name) || isDeepStrictEqual(record.get(name), previous.get(name)),
    )
  );
}
function isContractRenewalUpdate(record) {
  const previous = record.original();
  return record.id === previous.id &&
    record.getString("contract_renewal_date") !== previous.getString("contract_renewal_date") &&
    record.collection().fields.every(
      ({ name }) => name === "contract_renewal_date" ||
        isDeepStrictEqual(record.get(name), previous.get(name)),
    );
}
for (const event of [onRecordCreate, onRecordUpdate])
  event(
    (e) => {
      if (event === onRecordUpdate && e.record.collection().name === "finance_entries" &&
          e.record.getString("bill_skip") && !e.record.getBool("__monline_restore")) {
        const previous = e.record.original();
        if (e.record.getFloat("amount") !== 0 || e.record.getString("status") !== "planned" ||
            e.record.getString("date").slice(0, 7) !== previous.getString("date").slice(0, 7))
          e.record.set("bill_skip", "");
      }
      check(e.record);
      if (event === onRecordUpdate && e.record.collection().name === "finance_rows" &&
          !e.record.getBool("__monline_restore") && !e.record.getFloat("year") &&
        !finance.isCarryoverRow(e.record.publicExport()) && !isLoanMetadataUpdate(e.record) &&
        !isContractRenewalUpdate(e.record))
        throw new BadRequestError("finance_invalid_year");
      return e.next();
    },
    ...finance.COLLECTIONS,
  );
onRecordDelete((e) => {
  if (
    repository.findRecordsByFilter(
      "finance_statement_links",
      "row_id = {:row}",
      "",
      1,
      0,
      { row: e.record.id },
    ).length
  )
    throw new BadRequestError("finance_statement_row_in_use");
  for (const transaction of repository.findRecordsByFilter(
    "finance_card_transactions",
    "row_id = {:row}",
    "",
    0,
    0,
    { row: e.record.id },
  ))
    repository.delete(transaction);
  for (const entry of repository.findRecordsByFilter(
    "finance_entries",
    "row_id = {:row}",
    "",
    0,
    0,
    { row: e.record.id },
  ))
    repository.delete(entry);
  return e.next();
}, "finance_rows");
onRecordDelete((e) => {
  for (const link of repository.findRecordsByFilter(
    "finance_statement_links",
    "statement_id = {:statement}",
    "",
    0,
    0,
    { statement: e.record.id },
  ))
    repository.delete(link);
  return e.next();
}, "bank_statements");
onRecordDelete((e) => {
  for (const link of own("finance_statement_links", e.record.id))
    repository.delete(link);
  return e.next();
}, "users");
// Store the link on the income even when the user edits the expense.
function mealCardPartner(owner, row, kind, { id, create, tag }) {
  const year = requestedYear(row.getFloat("year"));
  const invalid = () => new BadRequestError("finance_meal_card_link_invalid");
  if (row.getString("kind") !== (kind === "income" ? "expense" : "income") ||
      !row.getBool("is_meal_card") || row.getBool("is_deleted")) throw invalid();
  if (create !== undefined) {
    if (typeof create !== "string" || !create.trim() || create.trim().length > 160 || id || tag)
      throw invalid();
    return save("finance_rows", owner, { name: create.trim(), kind, year, is_meal_card: true });
  }
  if (typeof id !== "string" || !/^[a-z0-9]{15}$/.test(id) || id === row.id) throw invalid();
  const partner = yearRow(owner, id, year);
  if (!partner || partner.id !== id || partner.kind !== kind || partner.meal_card_expense) throw invalid();
  if (tag === true) {
    if (finance.rowTag(partner) || partner.is_auto_carryover || partner.source_subscription || partner.payment_card)
      throw invalid();
    return save("finance_rows", owner, { year, is_meal_card: true }, id);
  }
  if (!partner.is_meal_card) throw invalid();
  return scopedRow(owner, owned("finance_rows", id, owner), year);
}
function setMealCardIncome(owner, expense, link) {
  if (!link || expense.getString("kind") !== "expense" || !expense.getBool("is_meal_card") ||
      expense.getBool("is_deleted") || typeof link.id !== "string")
    throw new BadRequestError("finance_meal_card_link_invalid");
  const current = own("finance_rows", owner).find((row) =>
    !row.getBool("is_deleted") && row.getString("meal_card_expense") === expense.id);
  if (link.expected !== (current?.id || "")) throw new BadRequestError("finance_history_conflict");
  if (link.id === link.expected && link.create === undefined && !link.tag) return;
  if (current) {
    current.set("meal_card_expense", "");
    repository.save(current);
  }
  if (link.id || link.create !== undefined || link.tag) {
    const income = mealCardPartner(owner, expense, "income", link);
    income.set("meal_card_expense", expense.id);
    repository.save(income);
  }
}
function save(name, owner, body, id) {
  let record = id
    ? owned(name, id, owner)
    : new Record(repository.findCollectionByNameOrId(name));
  if (name === "finance_rows" && id && body.year != null) {
    const ids = new Map();
    record = scopedRow(owner, record, body.year, ids);
    // The form still refers to the rows shown before this year's first edit.
    if (ids.has(body.meal_card_expense))
      body = { ...body, meal_card_expense: ids.get(body.meal_card_expense) };
    const link = body.meal_card_income_link;
    if (link && ids.has(link.expected))
      body = { ...body, meal_card_income_link: { ...link, expected: ids.get(link.expected), id: ids.get(link.id) ?? link.id } };
  }
  if (["finance_entries", "finance_card_transactions", "finance_statement_links"].includes(name)) {
    const rowId = body.row_id || record.getString("row_id");
    const period = body.date || body.month || record.getString("date") || record.getString("month");
    if (rowId && period) {
      const year = Number(period.slice(0, 4));
      let row = yearRow(owner, rowId, year, true);
      if (!row) throw new BadRequestError("finance_invalid_row");
      if (Number(row.year || 0) && Number(row.year) !== year)
        row = scopedRow(owner, owned("finance_rows", row.id, owner), year).publicExport();
      body = { ...body, row_id: row.id };
    }
  }
  record.set("user", owner);
  if (name === "finance_rows" && !id && body.row_order == null) {
    const expense = body.kind === "expense";
    const peers = (body.year ? yearRows(owner, body.year).map((row) => owned(name, row.id, owner)) : own(name, owner)).filter(
      (row) => (row.getString("kind") === "expense") === expense,
    );
    const last = peers.at(-1);
    let carryover = expense && last && finance.isCarryoverRow(last.publicExport()) && !finance.isCarryoverRow(body) ? last : undefined;
    if (carryover && body.year) carryover = scopedRow(owner, carryover, body.year);
    const order = Math.max(
      0,
      ...peers.filter((row) => row.id !== carryover?.id).map((row) => row.getFloat("row_order")),
    ) + 1;
    if (carryover && carryover.getFloat("row_order") <= order) {
      carryover.set("row_order", order + 1);
      repository.save(carryover);
    }
    record.set("row_order", order);
  }
  const previousName = record.getString("name");
  if (name === "finance_rows" && body.is_rent === true && !record.getBool("is_rent") &&
      (!body.rent_start_date || !body.rent_end_date || !finance.amount(body.rent_amount, false)))
    throw new BadRequestError("finance_rent_period_invalid");
  const wasLoan = name === "finance_rows" && record.getBool("is_loan");
  if (name === "finance_rows" && body.is_loan === true && !wasLoan &&
      (!body.loan_start_date || !body.loan_end_date))
    throw new BadRequestError("finance_loan_period_invalid");
  const hasFixedInstallment = Object.hasOwn(body, "loan_installment_amount");
  const hasPaymentDay = Object.hasOwn(body, "loan_payment_day");
  const derivePaymentDay = name === "finance_rows" && !hasFixedInstallment && !hasPaymentDay &&
    typeof body.loan_start_date === "string" && body.loan_start_date !== "" &&
    (!wasLoan || body.loan_start_date !== record.getString("loan_start_date"));
  const previousPaymentDay = wasLoan ? record.getFloat("loan_payment_day") : 0;
  for (const key of fields[name])
    if (Object.hasOwn(body, key)) record.set(key, body[key]);
  if (name === "finance_rows" && (body.meal_card_expense || body.new_meal_card_expense !== undefined || body.tag_meal_card_expense === true))
    record.set("meal_card_expense", mealCardPartner(owner, record, "expense", {
      id: body.meal_card_expense, create: body.new_meal_card_expense, tag: body.tag_meal_card_expense,
    }).id);
  if (name === "finance_rows" && (body.is_loan === false ||
      (id && body.name != null && body.name !== previousName)))
    record.set("loan_id", "");
  if (derivePaymentDay && record.getBool("is_loan"))
    record.set("loan_payment_day", Number(body.loan_start_date.slice(8, 10)));
  repository.save(record);
  if (name === "finance_rows" && body.meal_card_income_link !== undefined)
    setMealCardIncome(owner, record, body.meal_card_income_link);
  if (name === "finance_rows" && record.getBool("is_loan")) {
    const day = record.getFloat("loan_payment_day") || Number(record.getString("loan_start_date").slice(8, 10));
    if (day && (hasPaymentDay || (derivePaymentDay && day !== previousPaymentDay))) {
      const root = financeYears.rootId(record.publicExport());
      updateLoanPaymentDay(repository, owner, own("finance_rows", owner).filter((row) =>
        row.getBool("is_loan") && !row.getBool("is_deleted") && financeYears.rootId(row.publicExport()) === root), day);
    }
    if (hasFixedInstallment) fillMonthlySchedule(owner, record, "loan");
  }
  if (name === "finance_rows" && record.getBool("is_rent") && Object.hasOwn(body, "rent_amount"))
    fillMonthlySchedule(owner, record, "rent");
  return record;
}
function fillMonthlySchedule(owner, row, type) {
  const start = row.getString(type + "_start_date"), end = row.getString(type + "_end_date");
  const amount = row.getFloat(type === "loan" ? "loan_installment_amount" : "rent_amount");
  const error = type === "loan" ? "finance_loan_period_invalid" : "finance_rent_period_invalid";
  if (!validDate(start) || !validDate(end) || start > end ||
      !finance.amount(amount, false))
    throw new BadRequestError(error);
  const [startYear, startMonth, startDay] = start.split("-").map(Number);
  const day = type === "loan" ? row.getFloat("loan_payment_day") || startDay : startDay;
  const months = (Number(end.slice(0, 4)) - startYear) * 12 + Number(end.slice(5, 7)) - startMonth;
  if (months > 1200) throw new BadRequestError(error);
  const root = financeYears.rootId(row.publicExport());
  const familyRows = own("finance_rows", owner).filter((item) => financeYears.rootId(item.publicExport()) === root);
  const family = new Set(familyRows.map((item) => item.id));
  const entries = own("finance_entries", owner).filter((entry) => family.has(entry.getString("row_id")));
  const existing = new Set(entries.map((entry) => entry.getString("date").slice(0, 7)));
  for (let index = 0; index <= months; index++) {
    const first = new Date(Date.UTC(startYear, startMonth - 1 + index, 1));
    const year = first.getUTCFullYear(), month = first.getUTCMonth() + 1;
    const prefix = first.toISOString().slice(0, 7);
    const date = prefix + "-" + String(Math.min(day, new Date(Date.UTC(year, month, 0)).getUTCDate())).padStart(2, "0");
    if (date < "2026-01-01" || date < start || date > end ||
        (type === "loan" && year < row.getFloat("year"))) continue;
    if (existing.has(prefix)) continue;
    save("finance_entries", owner, { row_id: row.id, date, amount,
      status: "planned", settled_date: "", notes: "" });
    existing.add(prefix);
  }
}
function requestedYear(value) {
  if (!Number.isInteger(value) || value < 1970 || value > 2200)
    throw new BadRequestError("finance_invalid_year");
  return value;
}
function scopedRow(owner, original, year, ids) {
  requestedYear(year);
  if (original.getFloat("year") === year) return original;
  const root = original.getString("origin_row") || original.id;
  let scoped = own("finance_rows", owner).find((row) => row.getFloat("year") === year && row.getString("origin_row") === root);
  if (!scoped && original.getBool("is_meal_card") && original.getFloat("year") && original.getFloat("year") < year) {
    const visible = yearRows(owner, year);
    const source = visible.find((row) => financeYears.rootId(row) === root);
    if (!source?.is_meal_card) throw new BadRequestError("finance_invalid_year");
    scoped = createMealCardYear(repository, owner, year, visible, source, ids);
  }
  if (!scoped) {
    if (original.getFloat("year")) {
      const rootRow = owned("finance_rows", root, owner);
      if (rootRow.getString("origin_row")) throw new BadRequestError("finance_invalid_year");
    }
    scoped = new Record(repository.findCollectionByNameOrId("finance_rows"));
    scoped.set("user", owner);
    for (const field of fields.finance_rows) scoped.set(field, original.get(field));
    scoped.set("meal_card_expense", "");
    scoped.set("source_subscription", original.getString("source_subscription"));
    scoped.set("year", year);
    scoped.set("origin_row", root);
    scoped.set("is_deleted", false);
    repository.save(scoped);
  }
  if (scoped.getBool("is_deleted")) throw new BadRequestError("finance_invalid_row");
  for (const [name, period] of [["finance_entries", "date"], ["finance_card_transactions", "month"], ["finance_statement_links", "month"]]) {
    for (const record of own(name, owner)) {
      if (record.getString("row_id") === root && record.getString(period).startsWith(year + "-")) {
        record.set("row_id", scoped.id);
        repository.save(record);
      }
    }
  }
  return scoped;
}
function deleteFinanceRows(owner, rowIds, year) {
  const selected = rowIds.map((id) => {
    const original = owned("finance_rows", id, owner);
    const row = yearRow(owner, original.id, year);
    if (!row || finance.isCarryoverRow(row)) throw new BadRequestError("finance_invalid_row");
    return row;
  });
  if (new Set(selected.map((row) => row.id)).size !== selected.length)
    throw new BadRequestError("finance_invalid_row");
  let rows = selected.map((row) => scopedRow(owner, owned("finance_rows", row.id, owner), year));
  const allRows = own("finance_rows", owner);
  const values = allRows.map((row) => row.publicExport());
  const cascadingLoans = new Set(rows.filter((row) =>
    financeYears.loanStartingRow(values, row.publicExport())?.id === row.id).map((row) => financeYears.rootId(row.publicExport())));
  const affected = new Map(rows.map((row) => [row.id, row]));
  for (const row of allRows)
    if (row.getBool("is_loan") && !row.getBool("is_deleted") && row.getFloat("year") >= year &&
        cascadingLoans.has(financeYears.rootId(row.publicExport()))) affected.set(row.id, row);
  rows = [...affected.values()];
  const cascadingIds = new Set(allRows.filter((row) => row.getBool("is_loan") &&
    cascadingLoans.has(financeYears.rootId(row.publicExport()))).map((row) => row.id));
  const ids = new Set(rows.map((row) => row.id));
  const visible = yearRows(owner, year);
  for (const row of rows)
    if (row.getString("expense_type") === "credit_card" && visible.some((item) => item.payment_card === row.id && !ids.has(item.id)))
      throw new BadRequestError("finance_card_type_in_use");
  for (const [collection, field] of [["finance_statement_links", "month"], ["finance_card_transactions", "month"], ["finance_entries", "date"]])
    for (const item of own(collection, owner))
      if ((ids.has(item.getString("row_id")) && item.getString(field).startsWith(year + "-")) ||
          (cascadingIds.has(item.getString("row_id")) && Number(item.getString(field).slice(0, 4)) >= year)) {
        if (collection === "finance_entries")
          for (const move of own("calendar_moves", owner))
            if (move.getString("source") === "ledger" && move.getString("source_id") === "ledger:" + item.id)
              repository.delete(move);
        repository.delete(item);
      }
  for (const row of rows) {
    row.set("is_deleted", true);
    repository.save(row);
  }
  return { deleted_rows: rows.length };
}
function ensureDefaultCarryoverRow(owner) {
  repository.runInTransaction(() => {
    const rows = own("finance_rows", owner);
    const exists = rows.some((row) => !row.getFloat("year") && !row.getBool("is_deleted") && finance.isCarryoverRow(row.publicExport()));
    if (exists) return;
    const legacy = rows.find((row) => !row.getFloat("year") && !row.getString("origin_row") && !row.getBool("is_deleted") &&
      row.getString("kind") === "expense" && !row.getString("expense_type") && !row.getString("bill_type") &&
      !row.getBool("is_loan") && !row.getBool("is_rent") && !row.getBool("is_meal_card") && !row.getString("payment_card") &&
      row.getString("name").normalize("NFD").toLowerCase().replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").replace(/\s+/g, " ").trim() === "onceki ay eksi");
    if (legacy) {
      for (const row of rows.filter((row) => row.id === legacy.id || row.getString("origin_row") === legacy.id)) {
        row.set("is_auto_carryover", true);
        repository.save(row);
      }
      return;
    }
    save("finance_rows", owner, { name: "Önceki ay eksi", kind: "expense", notes: "", is_auto_carryover: true });
  });
}
const historyFields = ["id", ...fields.finance_entries, "source_payment"];
const rowHistoryFields = ["id", ...fields.finance_rows, "source_subscription"];
const transactionHistoryFields = ["id", ...fields.finance_card_transactions];
const historySpecs = [
  { name: "finance_entries", key: null, fields: historyFields },
  { name: "finance_rows", key: "rows", fields: rowHistoryFields },
  {
    name: "finance_card_transactions",
    key: "transactions",
    fields: transactionHistoryFields,
  },
  { name: "finance_statement_links", key: "links", fields: ["id", ...fields.finance_statement_links] },
  { name: "budget_matches", key: "matches", fields: ["id", "target_type", "target_id", "statement_id", "transaction_id", "fingerprint", "relation"] },
  { name: "calendar_moves", key: "moves", fields: ["id", "source", "source_id", "source_date", "date"] },
];
function snapshot(spec, owner) {
  return own(spec.name, owner).map((record) =>
    Object.fromEntries(spec.fields.map((key) => [key, record.get(key)])),
  );
}
function entryChange(owner, action, syncMealCards = false) {
  let result, history, meal_card;
  repository.runInTransaction(() => {
    const before = historySpecs.map((spec) => snapshot(spec, owner));
    result = action();
    // Status edits use the restore endpoint too. Undo/redo must replay only the stored changes.
    if (syncMealCards && before[1].some((row) => row.meal_card_expense)) {
      const rows = snapshot(historySpecs[1], owner);
      if (!validMealCardLinks(rows)) throw new BadRequestError("finance_meal_card_link_invalid");
      const { payments, summary } = mealCardPayments(rows, before[0], snapshot(historySpecs[0], owner));
      for (const payment of payments) {
        const target = owned("finance_entries", payment.id, owner);
        target.set("status", payment.status);
        target.set("settled_date", payment.settled_date);
        repository.save(target);
      }
      if (payments.length || summary.skipped) meal_card = summary;
    }
    history = { before: [], after: [] };
    for (const [index, spec] of historySpecs.entries()) {
      const after = snapshot(spec, owner);
      const previous = new Map(
        before[index].map((row) => [row.id, JSON.stringify(row)]),
      );
      const next = new Map(after.map((row) => [row.id, JSON.stringify(row)]));
      const changed = new Set(
        [...previous.keys(), ...next.keys()].filter(
          (id) => previous.get(id) !== next.get(id),
        ),
      );
      if (spec.key === "rows" && changed.size && !validMealCardLinks(after))
        throw new BadRequestError("finance_meal_card_link_invalid");
      const change = {
        before: before[index].filter((row) => changed.has(row.id)),
        after: after.filter((row) => changed.has(row.id)),
      };
      if (change.before.length > 1200 || change.after.length > 1200)
        throw new BadRequestError("finance_history_invalid");
      if (spec.key && changed.size) history[spec.key] = change;
      else if (!spec.key) Object.assign(history, change);
    }
  });
  return { result, history, meal_card };
}
routerAdd("POST", "/api/finance/restore", (e) => {
  const owner = user(e),
    body = e.requestInfo().body;
  const changes = historySpecs.map((spec) =>
    spec.key ? (body[spec.key] ?? { before: [], after: [] }) : body,
  );
  if (
    changes.some(
      (change) =>
        !change ||
        ![change.before, change.after].every(
          (side) => Array.isArray(side) && side.length <= 1200,
        ),
    ) ||
    changes.every((change) => !change.before.length && !change.after.length)
  )
    throw new BadRequestError("finance_history_invalid");
  for (const side of [changes[0].before, changes[0].after])
    for (const entry of side)
      if (entry) {
        if (entry.payment_tag === undefined) entry.payment_tag = "";
        if (entry.bill_skip === undefined) entry.bill_skip = "";
      }
  for (const side of [changes[3].before, changes[3].after])
    for (const link of side)
      if (link && link.allow_month_boundary === undefined) link.allow_month_boundary = false;
  const currentPrincipals = new Map(
    own("finance_rows", owner).map((row) => [row.id, row.getFloat("loan_principal")]),
  );
  for (const side of [changes[1].before, changes[1].after])
    for (const row of side)
      if (row) {
        if (row.expense_type === undefined) row.expense_type = "";
        if (row.salary_basis === undefined) row.salary_basis = "";
        if (row.salary_basis_months === undefined) row.salary_basis_months = null;
        if (row.payment_card === undefined) row.payment_card = "";
        if (row.bill_type === undefined) row.bill_type = "";
        if (row.row_order === undefined) row.row_order = 0;
        if (row.is_loan === undefined) row.is_loan = false;
        if (row.is_meal_card === undefined) row.is_meal_card = false;
        if (row.meal_card_expense === undefined) row.meal_card_expense = "";
        if (row.is_rent === undefined) row.is_rent = false;
        if (row.is_auto_carryover === undefined) row.is_auto_carryover = false;
        if (row.loan_id === undefined) row.loan_id = "";
        if (row.loan_principal === undefined) row.loan_principal = currentPrincipals.get(row.id) ?? 0;
        if (row.loan_start_date === undefined) row.loan_start_date = "";
        if (row.loan_end_date === undefined) row.loan_end_date = "";
        if (row.loan_installment_amount === undefined) row.loan_installment_amount = 0;
        if (row.loan_payment_day === undefined) row.loan_payment_day = 0;
        if (row.rent_start_date === undefined) row.rent_start_date = "";
        if (row.rent_end_date === undefined) row.rent_end_date = "";
        if (row.rent_amount === undefined) row.rent_amount = 0;
        if (row.year === undefined) row.year = 0;
        if (row.origin_row === undefined) row.origin_row = "";
        if (row.is_deleted === undefined) row.is_deleted = false;
      }
  for (const [index, spec] of historySpecs.entries()) {
    for (const side of [changes[index].before, changes[index].after]) {
      const ids = new Set();
      for (const record of side) {
        if (
          !record ||
          spec.fields.some(
            (key) =>
              !["salary_basis_months", "amount", "row_order", "loan_principal", "loan_installment_amount", "loan_payment_day", "rent_amount", "is_loan", "is_rent", "is_meal_card", "is_auto_carryover", "year", "is_deleted"].includes(key) &&
              typeof record[key] !== "string",
          ) ||
          !/^[a-z0-9]{15}$/.test(record.id) ||
          ids.has(record.id) ||
          finance.validate(spec.name, record) ||
          (record.source_subscription?.length || 0) > 200 ||
          (record.source_payment?.length || 0) > 200
        )
          throw new BadRequestError("finance_history_invalid");
        ids.add(record.id);
        if (spec.key === "matches") {
          const targetIndex = record.target_type === "finance_entries" ? 0 : record.target_type === "finance_card_transactions" ? 2 : -1;
          if (targetIndex < 0) throw new BadRequestError("finance_history_invalid");
          if (!changes[targetIndex].before.some((target) => target.id === record.target_id))
            owned(record.target_type, record.target_id, owner);
          owned("bank_statements", record.statement_id, owner);
        } else if (spec.key === "moves") {
          if (record.source !== "ledger" || !/^ledger:[a-z0-9]{15}$/.test(record.source_id) ||
              !/^\d{4}-\d{2}-\d{2}$/.test(record.source_date) || !/^\d{4}-\d{2}-\d{2}$/.test(record.date))
            throw new BadRequestError("finance_history_invalid");
          const entryId = record.source_id.slice(7);
          if ([record.source_date, record.date].some((date) => finance.validate("finance_entries", {
            row_id: entryId, date, amount: 0, status: "planned", settled_date: "",
          }))) throw new BadRequestError("finance_history_invalid");
          if (!changes[0].before.some((entry) => entry.id === entryId)) owned("finance_entries", entryId, owner);
        } else if (
          spec.key !== "rows" &&
          !changes[1].before.some((row) => row.id === record.row_id)
        )
          owned("finance_rows", record.row_id, owner);
      }
    }
  }
  const { history, meal_card } = entryChange(owner, () => {
    const current = historySpecs.map(
      (spec) =>
        new Map(own(spec.name, owner).map((record) => [record.id, record])),
    );
    const expected = changes.map(
      (change) => new Map(change.after.map((record) => [record.id, record])),
    );
    for (const [index, spec] of historySpecs.entries()) {
      for (const id of new Set(
        [...changes[index].before, ...changes[index].after].map(
          (record) => record.id,
        ),
      )) {
        const actual = current[index].get(id),
          wanted = expected[index].get(id);
        if (
          !!actual !== !!wanted ||
          (actual && spec.fields.some((key) => key === "salary_basis_months"
            ? JSON.stringify(Object.entries(actual.get(key) || {}).sort()) !== JSON.stringify(Object.entries(wanted[key] || {}).sort())
            : actual.get(key) !== wanted[key]))
        )
          throw new BadRequestError("finance_history_conflict");
        if (
          !actual &&
          repository.findRecordsByFilter(spec.name, "id = {:id}", "", 1, 0, {
            id,
          }).length
        )
          throw new NotFoundError();
      }
    }
    const keepRows = new Set(changes[1].before.map((row) => row.id));
    const removedRows = new Set(
      changes[1].after
        .filter((row) => !keepRows.has(row.id))
        .map((row) => row.id),
    );
    for (const index of [0, 2]) {
      if (
        changes[index].before.some((record) => removedRows.has(record.row_id))
      )
        throw new BadRequestError("finance_history_invalid");
      for (const record of current[index].values()) {
        if (
          removedRows.has(record.getString("row_id")) &&
          (!expected[index].has(record.id) ||
            changes[index].before.some(
              (before) =>
                before.id === record.id &&
                before.row_id === record.getString("row_id"),
            ))
        )
          throw new BadRequestError("finance_history_conflict");
      }
    }
    for (const index of [1, 0, 2, 3, 4, 5]) {
      const spec = historySpecs[index],
        restored = new Set(changes[index].before.map((record) => record.id));
      if (index !== 1)
        for (const record of changes[index].after)
          if ((!restored.has(record.id) || index === 3) && repository.findRecordsByFilter(spec.name, "id = {:id}", "", 1, 0, { id: record.id }).length) {
            repository.delete(current[index].get(record.id));
            if (index === 3) current[index].delete(record.id);
          }
      for (const value of changes[index].before) {
        const record =
          current[index].get(value.id) ||
          new Record(repository.findCollectionByNameOrId(spec.name));
        record.id = value.id;
        record.set("user", owner);
        for (const key of spec.fields.slice(1)) record.set(key, value[key]);
        repository.save(record);
      }
    }
    for (const id of removedRows) repository.delete(current[1].get(id));
  }, body.sync_meal_cards === true || body.mark_received === true);
  return e.json(200, { history, meal_card });
});
routerAdd("POST", "/api/finance/cells/action", (e) => {
  const owner = user(e), body = e.requestInfo().body;
  if (!body || !["clear", "move"].includes(body.action) || !Array.isArray(body.cells) ||
      !body.cells.length || body.cells.length > 1200 ||
      (body.action === "move" && (!Array.isArray(body.targets) || body.targets.length !== body.cells.length)))
    throw new BadRequestError("finance_clipboard_invalid");
  const { result, history } = entryChange(owner, () => {
    const entries = own("finance_entries", owner), links = own("finance_statement_links", owner);
    const readCells = (snapshots) => {
      const seen = new Set();
      let count = 0;
      return snapshots.map((cell) => {
        if (!cell || typeof cell.row_id !== "string" ||
            !/^(19[7-9]\d|20\d{2}|21\d{2}|2200)-(0[1-9]|1[0-2])$/.test(cell.month) ||
            !Array.isArray(cell.entries) || (count += cell.entries.length) > 1200)
          throw new BadRequestError("finance_clipboard_invalid");
        const row = owned("finance_rows", cell.row_id, owner), key = `${cell.row_id}:${cell.month}`;
        if (seen.has(key) || finance.isCarryoverRow(row.publicExport()))
          throw new BadRequestError("finance_clipboard_invalid");
        seen.add(key);
        const current = entries.filter((entry) => entry.getString("row_id") === cell.row_id && entry.getString("date").startsWith(cell.month + "-"));
        const expected = new Map(cell.entries.map((entry) => [entry?.id, entry]));
        if (expected.size !== cell.entries.length || current.length !== expected.size ||
            current.some((entry) => !expected.has(entry.id) || historyFields.some((field) =>
              entry.get(field) !== (["payment_tag", "source_payment", "bill_skip"].includes(field) ? expected.get(entry.id)[field] || "" : expected.get(entry.id)[field]))))
          throw new BadRequestError("finance_clipboard_conflict");
        const link = links.find((link) => link.getString("row_id") === cell.row_id && link.getString("month") === cell.month);
        if ((link?.id || null) !== (cell.statement_link?.id || null) ||
            (link && (link.getString("statement_id") !== cell.statement_link?.statement_id ||
              link.getBool("allow_month_boundary") !== !!cell.statement_link?.allow_month_boundary)))
          throw new BadRequestError("finance_clipboard_conflict");
        return { row, month: cell.month, entries: current, link };
      });
    };
    const sources = readCells(body.cells);
    const targets = body.action === "move" ? readCells(body.targets) : [];
    if (body.action === "move" && sources.every((source, index) =>
      source.row.id === targets[index].row.id && source.month === targets[index].month))
      return { updated: 0 };
    const sourceIds = new Set(sources.flatMap((cell) => cell.entries.map((entry) => entry.id)));
    const affectedIds = new Set([...sourceIds, ...targets.flatMap((cell) => cell.entries.map((entry) => entry.id))]);
    for (const move of own("calendar_moves", owner)) {
      if (move.getString("source") === "ledger" && affectedIds.has(move.getString("source_id").replace(/^ledger:/, "")))
        repository.delete(move);
    }
    const keptLinks = new Map();
    if (body.action === "move") sources.forEach((source, index) => {
      const target = targets[index];
      if (source.link && source.month === target.month && target.row.getString("expense_type") === "credit_card")
        keptLinks.set(source.link.id, target);
    });
    const affectedLinks = new Map([...sources, ...targets].filter((cell) => cell.link).map((cell) => [cell.link.id, cell.link]));
    for (const link of affectedLinks.values()) repository.delete(link);
    if (body.action === "clear") {
      for (const cell of sources) for (const entry of cell.entries) repository.delete(entry);
    } else {
      for (const target of targets) for (const entry of target.entries)
        if (!sourceIds.has(entry.id)) repository.delete(entry);
      sources.forEach((source, index) => {
        const target = targets[index], [year, month] = target.month.split("-").map(Number);
        const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
        for (const entry of source.entries) {
          const day = Math.min(Number(entry.getString("date").slice(8, 10)), lastDay);
          save("finance_entries", owner, {
            row_id: target.row.id,
            date: `${target.month}-${String(day).padStart(2, "0")}`,
          }, entry.id);
        }
      });
      for (const [id, target] of keptLinks) {
        const original = affectedLinks.get(id);
        const restored = new Record(repository.findCollectionByNameOrId("finance_statement_links"));
        restored.id = id;
        restored.set("user", owner);
        restored.set("row_id", target.row.id);
        restored.set("month", target.month);
        restored.set("statement_id", original.getString("statement_id"));
        restored.set("allow_month_boundary", original.getBool("allow_month_boundary") &&
          original.getString("month") === target.month && original.getString("row_id") === target.row.id);
        repository.save(restored);
      }
    }
    return { updated: sources.length };
  });
  return e.json(200, { ...result, history });
});
routerAdd("POST", "/api/finance/rows/delete", (e) => {
  const owner = user(e), body = e.requestInfo().body;
  if (!body || !Array.isArray(body.row_ids) || !body.row_ids.length || body.row_ids.length > 1200 ||
      body.row_ids.some((id) => typeof id !== "string" || !/^[a-z0-9]{15}$/.test(id)) ||
      new Set(body.row_ids).size !== body.row_ids.length)
    throw new BadRequestError("finance_invalid_row");
  const year = requestedYear(body.year);
  const { result, history } = entryChange(owner, () => deleteFinanceRows(owner, body.row_ids, year));
  return e.json(200, { ...result, history });
});
routerAdd("POST", "/api/finance/rows/tag", (e) => {
  const owner = user(e), body = e.requestInfo().body;
  if (!body || !finance.ROW_TAGS.includes(body.tag) || !Array.isArray(body.rows) ||
      !body.rows.length || body.rows.length > 1200 ||
      body.rows.some((row) => !row || !/^[a-z0-9]{15}$/.test(row.id) || !finance.ROW_TAGS.includes(row.tag)) ||
      new Set(body.rows.map((row) => row.id)).size !== body.rows.length)
    throw new BadRequestError("finance_invalid_row");
  const year = requestedYear(body.year);
  const { result, history } = entryChange(owner, () => {
    const targets = body.rows.map((expected) => {
      const original = owned("finance_rows", expected.id, owner);
      const row = yearRow(owner, original.id, year);
      if (!row || finance.isCarryoverRow(row) ||
          (row.kind === "expense" ? ["salary", "salary_gross"].includes(body.tag) : !["", "salary", "salary_gross", "meal_card"].includes(body.tag)))
        throw new BadRequestError("finance_invalid_row");
      if (finance.rowTag(row) !== expected.tag) throw new BadRequestError("finance_history_conflict");
      return row;
    });
    if (new Set(targets.map((row) => row.id)).size !== targets.length)
      throw new BadRequestError("finance_invalid_row");
    if (body.tag === "meal_card" && targets.length > 1 &&
        (body.meal_card_income_link !== undefined || targets.some((row) => row.kind !== "expense")))
      throw new BadRequestError("finance_meal_card_link_invalid");
    let tagged_rows = 0;
    for (const row of targets) {
      if (finance.rowTag(row) === body.tag && !["loan", "rent", "meal_card"].includes(body.tag) && !(body.tag === "credit_card" && row.payment_card)) continue;
      save("finance_rows", owner, {
        ...finance.rowTagValues(body.tag),
        ...(body.tag === "meal_card" ? {
          meal_card_expense: body.meal_card_expense || "",
          meal_card_income_link: body.meal_card_income_link,
          new_meal_card_expense: body.new_meal_card_expense,
          tag_meal_card_expense: body.tag_meal_card_expense,
        } : {}),
        ...(body.tag === "rent" ? { rent_start_date: body.rent_start_date || row.rent_start_date || "",
          rent_end_date: body.rent_end_date || row.rent_end_date || "",
          rent_amount: body.rent_amount ?? row.rent_amount ?? 0 } : {}),
        ...(body.tag === "loan" ? { loan_start_date: body.loan_start_date || row.loan_start_date || "",
          loan_end_date: body.loan_end_date || row.loan_end_date || "",
          ...(body.loan_payment_day != null ? { loan_payment_day: body.loan_payment_day } : {}),
          ...(body.loan_installment_amount != null ? { loan_installment_amount: body.loan_installment_amount } : {}) } : {}),
        ...(row.kind !== "expense" ? { kind: ["salary", "salary_gross"].includes(body.tag) ? "salary" : "income" } : {}),
        year,
      }, row.id);
      tagged_rows++;
    }
    return { tagged_rows };
  });
  return e.json(200, { ...result, history });
});
routerAdd("POST", "/api/finance/rows/action", (e) => {
  const owner = user(e),
    body = e.requestInfo().body;
  if (
    !body ||
    !["insert_above", "insert_below", "move_up", "move_down"].includes(
      body.action,
    ) ||
    !/^[a-z0-9]{15}$/.test(body.row_id) ||
    !Array.isArray(body.expected_order) ||
    body.expected_order.length > 1200
  )
    throw new BadRequestError("finance_invalid_row");
  const { result, history } = entryChange(owner, () => {
    const year = requestedYear(body.year);
    const anchor = owned("finance_rows", body.row_id, owner);
    const expense = anchor.getString("kind") === "expense";
    let rows = yearRows(owner, year).map((row) => owned("finance_rows", row.id, owner)).filter(
      (row) => (row.getString("kind") === "expense") === expense,
    );
    if (
      rows.length !== body.expected_order.length ||
      rows.some((row, index) => row.id !== body.expected_order[index])
    )
      throw new BadRequestError("finance_history_conflict");
    const index = rows.findIndex((row) => row.id === anchor.id);
    if (index < 0) throw new BadRequestError("finance_history_conflict");
    rows = rows.map((row) => scopedRow(owner, row, year));
    const previousOrder = rows.map((row) => row.id);
    let created;
    if (body.action.startsWith("insert_")) {
      if (
        !body.values ||
        (body.values.kind != null &&
          (!["salary", "income", "expense"].includes(body.values.kind) ||
            (body.values.kind === "expense") !== expense))
      )
        throw new BadRequestError("finance_invalid_row");
      created = save("finance_rows", owner, {
        ...body.values,
        kind: body.values.kind ?? anchor.getString("kind"),
        row_order: 0,
        year,
      });
      rows.splice(index + (body.action === "insert_below" ? 1 : 0), 0, created);
    } else {
      const next = index + (body.action === "move_up" ? -1 : 1);
      if (next < 0 || next >= rows.length) return { changed: false };
      [rows[index], rows[next]] = [rows[next], rows[index]];
    }
    rows.forEach((row, index) => {
      if (row.getFloat("row_order") !== index + 1) {
        row.set("row_order", index + 1);
        repository.save(row);
      }
    });
    const allRows = own("finance_rows", owner);
    const values = allRows.map((row) => row.publicExport());
    for (const [position, row] of rows.entries()) {
      const source = row.publicExport();
      const loan = financeYears.loanStartingRow(values, source)?.id === row.id;
      const moved = previousOrder[position] !== row.id;
      if (!loan && !(moved && (source.kind === "salary" || source.is_meal_card))) continue;
      // Future rows with entries already have their own IDs and stored order.
      const root = financeYears.rootId(source);
      for (const counterpart of allRows) {
        if (counterpart.getBool("is_deleted") || counterpart.getFloat("year") <= year ||
            (counterpart.getString("origin_row") || counterpart.id) !== root ||
            counterpart.getFloat("row_order") === source.row_order) continue;
        const matches = loan ? counterpart.getBool("is_loan") :
          counterpart.getString("kind") === source.kind && counterpart.getBool("is_meal_card") === !!source.is_meal_card;
        if (!matches) continue;
        counterpart.set("row_order", source.row_order);
        repository.save(counterpart);
      }
    }
    return {
      changed: true,
      ...(created ? { row: created.publicExport() } : {}),
    };
  });
  return e.json(200, { ...result, history });
});
routerAdd("GET", "/api/finance", (e) => {
  const owner = user(e);
  ensureDefaultCarryoverRow(owner);
  const projected = require("./lib/pure/spending.js").spendingData(
    require("./lib/spending-data.js").loadSpendingData(repository, owner),
  );
  const comparisonData = financeYearData(owner);
  const statements = new Map(own("bank_statements", owner).map((statement) => [statement.id, statement.publicExport()]));
  return e.json(200, {
    ...Object.fromEntries(
      finance.COLLECTIONS.map((name) => [name, own(name, owner)]),
    ),
    entry_verifications: Object.fromEntries(
      projected.events
        .filter((event) => event.source === "ledger" && event.verification)
        .map((event) => [event.id.slice(7), event.verification]),
    ),
    card_payment_checks: Object.fromEntries(comparisonData.finance_statement_links.flatMap((link) => {
      const statement = statements.get(link.statement_id);
      return statement ? [[link.id, compareCardPayment(comparisonData, link.row_id, statement, link.month, !!link.allow_month_boundary)]] : [];
    })),
  });
});
routerAdd("POST", "/api/finance/card-payment-check", (e) => {
  const owner = user(e), body = e.requestInfo().body;
  if (!body || typeof body.row_id !== "string" || typeof body.statement_id !== "string" ||
    typeof body.month !== "string" || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(body.month) ||
    (body.allow_month_boundary !== undefined && typeof body.allow_month_boundary !== "boolean"))
    throw new BadRequestError("finance_invalid_statement_link");
  const row = owned("finance_rows", body.row_id, owner);
  const statement = owned("bank_statements", body.statement_id, owner);
  if (row.getString("kind") !== "expense" || row.getString("expense_type") !== "credit_card")
    throw new BadRequestError("finance_invalid_statement_link");
  return e.json(200, compareCardPayment(financeYearData(owner), row.id, statement.publicExport(), body.month, body.allow_month_boundary === true));
});
routerAdd("POST", "/api/finance/opening-deficit", (e) => {
  const owner = user(e), body = e.requestInfo().body;
  const year = requestedYear(body?.year);
  if ((body.amount !== null && !finance.amount(body.amount)) || !finance.amount(body.expected_amount))
    throw new BadRequestError("finance_invalid_entry");
  const { history } = entryChange(owner, () => {
    const data = financeYearData(owner);
    const currentYear = Number(new Intl.DateTimeFormat("en", { year: "numeric", timeZone: "Europe/Istanbul" }).format(new Date()));
    if (year !== (financeYears.firstYear(data) ?? currentYear))
      throw new BadRequestError("finance_opening_deficit_locked");
    const row = financeYears.rowsForYear(data.finance_rows, year, data).find(finance.isCarryoverRow);
    if (!row) throw new BadRequestError("finance_invalid_row");
    const month = `${year}-01`;
    const opening = data.finance_entries.filter((entry) =>
      data.finance_rows.some((item) => item.id === entry.row_id && finance.isCarryoverRow(item)) && entry.date.startsWith(month));
    const total = opening.reduce((sum, entry) => sum + Math.round(entry.amount * 100), 0);
    if (total !== Math.round(body.expected_amount * 100))
      throw new BadRequestError("finance_history_conflict");
    if (body.amount === null) {
      for (const entry of opening) repository.delete(owned("finance_entries", entry.id, owner));
      return;
    }
    const scoped = scopedRow(owner, owned("finance_rows", row.id, owner), year);
    for (const entry of opening.slice(1)) repository.delete(owned("finance_entries", entry.id, owner));
    save("finance_entries", owner, {
      row_id: scoped.id, date: `${month}-01`, amount: body.amount,
      status: "settled", settled_date: `${month}-01`, payment_tag: "", notes: opening[0]?.notes || "",
    }, opening[0]?.id);
  });
  return e.json(200, { history });
});
routerAdd("POST", "/api/finance/salary-basis", (e) => {
  const owner = user(e), body = e.requestInfo().body;
  if (!body || typeof body.row_id !== "string" || !/^[a-z0-9]{15}$/.test(body.row_id) ||
      typeof body.month !== "string" || !/^(19[7-9]\d|20\d{2}|21\d{2}|2200)-(0[1-9]|1[0-2])$/.test(body.month) ||
      !["", "net", "gross"].includes(body.basis))
    throw new BadRequestError("finance_invalid_row");
  const year = Number(body.month.slice(0, 4));
  const { result, history } = entryChange(owner, () => {
    const original = owned("finance_rows", body.row_id, owner);
    const row = yearRow(owner, original.id, year);
    if (!row || row.kind !== "salary") throw new BadRequestError("finance_invalid_row");
    const months = { ...(row.salary_basis_months || {}) };
    if (body.basis) months[body.month] = body.basis;
    else delete months[body.month];
    return save("finance_rows", owner, {
      salary_basis_months: Object.keys(months).length ? months : null,
      year,
    }, row.id).publicExport();
  });
  return e.json(200, { row: result, history });
});
routerAdd("POST", "/api/finance/salary-tag", (e) => {
  const owner = user(e), body = e.requestInfo().body;
  if (!body || typeof body.month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(body.month) || !finance.SALARY_TAGS.includes(body.tag))
    throw new BadRequestError("finance_invalid_benchmark");
  let result;
  repository.runInTransaction(() => {
    const existing = own("finance_benchmarks", owner).find((row) => row.getString("month") === body.month);
    if (!existing && body.tag === "") { result = { month: body.month, salary_tag: "" }; return; }
    result = save("finance_benchmarks", owner, { month: body.month, salary_tag: body.tag }, existing?.id).publicExport();
  });
  return e.json(200, result);
});
routerAdd("POST", "/api/finance/bill-month-status", (e) => {
  const owner = user(e), body = e.requestInfo().body;
  if (!body || !/^[a-z0-9]{15}$/.test(body.row_id) || typeof body.month !== "string" ||
      !/^(19[7-9]\d|20\d{2}|21\d{2}|2200)-(0[1-9]|1[0-2])$/.test(body.month) ||
      typeof body.skipped !== "boolean" || !Array.isArray(body.entries) || body.entries.length > 1200)
    throw new BadRequestError("finance_invalid_entry");
  const { result, history } = entryChange(owner, () => {
    const original = owned("finance_rows", body.row_id, owner);
    const row = yearRow(owner, original.id, Number(body.month.slice(0, 4)));
    if (!row || row.kind !== "expense" || !row.bill_type || row.is_deleted ||
        row.expense_type === "credit_card" || finance.isCarryoverRow(row))
      throw new BadRequestError("finance_invalid_row");
    const entries = own("finance_entries", owner).filter((entry) =>
      entry.getString("row_id") === row.id && entry.getString("date").startsWith(body.month + "-"));
    const expected = new Map(body.entries.map((entry) => [entry?.id, entry]));
    if (expected.size !== body.entries.length || entries.length !== expected.size || entries.some((entry) =>
      !expected.has(entry.id) || historyFields.some((field) => entry.get(field) !==
        (["bill_skip", "payment_tag", "source_payment"].includes(field)
          ? expected.get(entry.id)[field] || "" : expected.get(entry.id)[field]))))
      throw new BadRequestError("finance_history_conflict");
    if (entries.some((entry) => entry.getString("status") !== "planned" || entry.getString("source_payment") ||
      (body.skipped && entry.getFloat("amount") !== 0) ||
      repository.findRecordsByFilter("budget_matches", "user = {:owner} && target_type = 'finance_entries' && target_id = {:id}", "", 1, 0, { owner, id: entry.id }).length))
      throw new BadRequestError("finance_invalid_entry");
    if (!entries.length && !body.skipped) return { updated: 0 };
    const scoped = scopedRow(owner, owned("finance_rows", row.id, owner), Number(body.month.slice(0, 4)));
    if (!entries.length) {
      save("finance_entries", owner, { row_id: scoped.id, date: body.month + "-01", amount: 0, status: "planned", settled_date: "", notes: "",
        bill_skip: JSON.stringify({ amount: 0, month: body.month }) });
      return { updated: 1 };
    }
    let updated = 0;
    for (const previous of entries) {
      const entry = owned("finance_entries", previous.id, owner);
      const saved = require("./lib/pure/bill-skip.js").skippedAmount(entry.getString("bill_skip"), entry.getString("date"));
      if (body.skipped === (saved !== null)) continue;
      entry.set("bill_skip", body.skipped ? JSON.stringify({ amount: entry.getFloat("amount"), month: body.month }) : "");
      entry.set("amount", body.skipped ? 0 : saved);
      repository.save(entry);
      updated++;
    }
    return { updated };
  });
  return e.json(200, { ...result, history });
});

for (const name of finance.COLLECTIONS) {
  routerAdd("POST", `/api/finance/${name}`, (e) => {
    const owner = user(e),
      body = e.requestInfo().body;
    if (name === "finance_rows") requestedYear(body.year);
    if (name === "finance_benchmarks") {
      const found = own(name, owner).find(
        (row) => row.getString("month") === body.month,
      );
      return e.json(
        200,
        save(
          name,
          owner,
          { ...body, source: "manual", updated_at: new Date().toISOString() },
          found?.id,
        ),
      );
    }
    if (
      name === "finance_entries" ||
      name === "finance_rows" ||
      name === "finance_card_transactions"
    ) {
      const { result, history, meal_card } = entryChange(owner, () => save(name, owner, body),
        name === "finance_entries" && body.status === "settled");
      return e.json(201, { ...result.publicExport(), history, meal_card });
    }
    return e.json(201, save(name, owner, body));
  });
  routerAdd("PUT", `/api/finance/${name}/{id}`, (e) => {
    if (name === "finance_rows") requestedYear(e.requestInfo().body.year);
    const owner = user(e),
      action = () =>
        save(name, owner, e.requestInfo().body, e.request.pathValue("id"));
    if (
      name === "finance_entries" ||
      name === "finance_rows" ||
      name === "finance_card_transactions"
    ) {
      const { result, history, meal_card } = entryChange(owner, action,
        name === "finance_entries" && Object.hasOwn(e.requestInfo().body, "status"));
      return e.json(200, { ...result.publicExport(), history, meal_card });
    }
    return e.json(200, action());
  });
  routerAdd("DELETE", `/api/finance/${name}/{id}`, (e) => {
    if (name === "finance_rows") {
      const owner = user(e), year = requestedYear(Number(e.request.url.query().get("year")));
      const { history } = entryChange(owner, () => deleteFinanceRows(owner, [e.request.pathValue("id")], year));
      return e.json(200, { deleted: true, history });
    }
    if (
      name === "finance_entries" ||
      name === "finance_rows" ||
      name === "finance_card_transactions"
    ) {
      const owner = user(e);
      const { history } = entryChange(owner, () =>
        repository.delete(owned(name, e.request.pathValue("id"), owner)),
      );
      return e.json(200, { deleted: true, history });
    }
    repository.delete(owned(name, e.request.pathValue("id"), user(e)));
    return e.json(200, { deleted: true });
  });
}
routerAdd("POST", "/api/finance/cells", (e) => {
  const owner = user(e),
    { year, cells, rows = [] } = e.requestInfo().body;
  if (
    !Number.isInteger(year) ||
    year < 1970 ||
    year > 2200 ||
    !Array.isArray(cells) ||
    !Array.isArray(rows) ||
    rows.length > 1200 ||
    (!cells.length && !rows.length) ||
    cells.length + rows.length > 1200
  )
    throw new BadRequestError("finance_clipboard_invalid");
  const { history } = entryChange(owner, () => {
    const rowIds = new Map();
    for (const row of rows) {
      if (
        !row ||
        typeof row.row_id !== "string" ||
        rowIds.has(row.row_id) ||
        finance.validate("finance_rows", {
          name: row.name,
          kind: row.kind,
          notes: "",
        })
      )
        throw new BadRequestError("finance_clipboard_invalid");
      if (/^new:\d+$/.test(row.row_id)) {
        rowIds.set(
          row.row_id,
          save("finance_rows", owner, {
            name: row.name,
            kind: row.kind,
            notes: "",
            year,
          }).id,
        );
      } else {
        const existing = owned("finance_rows", row.row_id, owner);
        const view = yearRow(owner, existing.id, year);
        const rowValue = (value, key) => key === "salary_basis_months"
          ? JSON.stringify(Object.entries(value[key] || {}).sort())
          : ["row_order", "year", "loan_principal", "loan_installment_amount", "loan_payment_day", "rent_amount"].includes(key)
          ? value[key] ?? 0
          : ["is_loan", "is_rent", "is_meal_card", "is_auto_carryover", "is_deleted"].includes(key) ? value[key] ?? false : value[key] || "";
        if (
          !view || view.id !== existing.id || !row.expected ||
          rowHistoryFields.some(
            (key) =>
              rowValue(view, key) !== rowValue(row.expected, key),
          ) ||
          existing.getString("kind") !== row.kind
        )
          throw new BadRequestError("finance_clipboard_conflict");
        const scoped = save("finance_rows", owner, { name: row.name, year }, existing.id);
        rowIds.set(row.row_id, scoped.id);
      }
    }
    const entries = own("finance_entries", owner),
      seen = new Set();
    let recordCount = 0;
    for (const sourceCell of cells) {
      const cell = sourceCell && {
        ...sourceCell,
        row_id: rowIds.get(sourceCell.row_id) || sourceCell.row_id,
      };
      if (
        !cell ||
        typeof cell.row_id !== "string" ||
        !Number.isInteger(cell.month) ||
        cell.month < 1 ||
        cell.month > 12
      )
        throw new BadRequestError("finance_clipboard_invalid");
      owned("finance_rows", cell.row_id, owner);
      const date = `${year}-${String(cell.month).padStart(2, "0")}-01`,
        key = cell.row_id + ":" + cell.month;
      if (
        seen.has(key) ||
        finance.validate("finance_entries", {
          row_id: cell.row_id,
          date,
          amount: cell.amount,
          status: "planned",
          settled_date: "",
        })
      )
        throw new BadRequestError("finance_clipboard_invalid");
      seen.add(key);
      const matches = entries.filter(
        (entry) =>
          entry.getString("row_id") === cell.row_id &&
          entry.getString("date").startsWith(date.slice(0, 7)),
      );
      if (matches.length > 1)
        throw new BadRequestError("finance_clipboard_multiple");
      const existing = matches[0];
      if (
        (existing?.id ?? null) !== cell.entry_id ||
        (existing && existing.getFloat("amount") !== cell.expected_amount)
      )
        throw new BadRequestError("finance_clipboard_conflict");
      if (Object.hasOwn(cell, "records")) {
        if (
          !Array.isArray(cell.records) ||
          !cell.records.length ||
          (recordCount += cell.records.length) > 1200
        )
          throw new BadRequestError("finance_clipboard_invalid");
        let total = 0;
        for (const record of cell.records) {
          if (
            !record ||
            finance.validate("finance_entries", {
              ...record,
              date,
              row_id: cell.row_id,
            })
          )
            throw new BadRequestError("finance_clipboard_invalid");
          total += Math.round(record.amount * 100);
        }
        if (total !== Math.round(cell.amount * 100))
          throw new BadRequestError("finance_clipboard_invalid");
        cell.records.forEach((record, index) => {
          const values = {
            amount: record.amount,
            status: record.status,
            settled_date: record.settled_date,
            payment_tag: record.payment_tag || "",
          };
          if (index === 0 && existing)
            save("finance_entries", owner, values, existing.id);
          else
            save("finance_entries", owner, {
              ...values,
              row_id: cell.row_id,
              date,
              notes: "",
            });
        });
      } else if (existing)
        save("finance_entries", owner, { amount: cell.amount }, existing.id);
      else
        save("finance_entries", owner, {
          row_id: cell.row_id,
          date,
          amount: cell.amount,
          status: "planned",
          settled_date: "",
          notes: "",
        });
    }
  });
  return e.json(200, { updated: cells.length + rows.length, history });
});
routerAdd("PUT", "/api/loans/{id}/restructure", (e) => {
  const owner = user(e);
  const { first_month: firstMonth, day, count, amount, schedule_revision: revision } = e.requestInfo().body || {};
  if (typeof firstMonth !== "string" || !validDate(`${firstMonth}-01`) ||
      firstMonth < "1970-01" || firstMonth > "2200-12" ||
      !Number.isInteger(day) || day < 1 || day > 31 ||
      !Number.isInteger(count) || count < 1 || count > 1200 ||
      !finance.amount(amount, false) || !Number.isSafeInteger(Math.round(amount * 100) * count) ||
      typeof revision !== "string")
    throw new BadRequestError("loans_restructure_invalid");
  const [firstYear, firstMonthNumber] = firstMonth.split("-").map(Number);
  const dates = Array.from({ length: count }, (_, index) => {
    const month = new Date(Date.UTC(firstYear, firstMonthNumber - 1 + index, 1)).toISOString().slice(0, 7);
    return loanPaymentDate(month, day);
  });
  const lastDate = dates.at(-1);
  if (lastDate > "2200-12-31") throw new BadRequestError("loans_restructure_invalid");

  const updated = repository.runInTransaction(() => {
    const allRows = own("finance_rows", owner);
    const loan = allRows.find((row) => row.id === e.request.pathValue("id"));
    if (!loan || !isLoanRow(loan.publicExport())) throw new NotFoundError();
    const key = loanKey(loan.getString("name"));
    const rows = allRows.filter((row) =>
      isLoanRow(row.publicExport()) && loanKey(row.getString("name")) === key);
    const rowIds = new Set(rows.map((row) => row.id));
    const entries = own("finance_entries", owner).filter((entry) => rowIds.has(entry.getString("row_id")));
    if (revision !== loanScheduleRevision(entries.map((entry) => entry.publicExport())))
      throw new HttpError(409, "loans_restructure_conflict");

    const installments = entries.filter((entry) =>
      validDate(entry.getString("date")) && finance.amount(entry.getFloat("amount"), false));
    const pending = installments.filter((entry) => entry.getString("status") === "planned");
    const paid = installments.filter((entry) => entry.getString("status") === "settled");
    const paidDates = paid.map((entry) => entry.getString("date")).sort();
    if (!pending.length) throw new BadRequestError("loans_restructure_invalid");
    const pendingIds = new Set(pending.map((entry) => entry.id));
    if (pending.some((entry) => entry.getString("source_payment") || entry.getString("settled_date")) ||
        own("budget_matches", owner).some((match) => match.getString("target_type") === "finance_entries" &&
          pendingIds.has(match.getString("target_id"))))
      throw new BadRequestError("loans_restructure_linked");

    for (const move of own("calendar_moves", owner)) {
      const sourceId = move.getString("source_id");
      if (move.getString("source") === "ledger" && sourceId.startsWith("ledger:") && pendingIds.has(sourceId.slice(7)))
        repository.delete(move);
    }
    for (const entry of pending) repository.delete(entry);

    const startDate = paidDates.length && paidDates[0] < dates[0] ? paidDates[0] : dates[0];
    const endDate = paidDates.length && paidDates.at(-1) > lastDate ? paidDates.at(-1) : lastDate;
    for (const row of rows) {
      const previousStart = row.getString("loan_start_date");
      const settings = {
        loan_payment_day: day,
        loan_start_date: previousStart && previousStart < startDate ? previousStart : startDate,
        loan_end_date: endDate,
        loan_installment_amount: amount,
      };
      const changes = Object.entries(settings).filter(([field, value]) => row.get(field) !== value);
      for (const [field, value] of changes) row.set(field, value);
      if (changes.length) repository.save(row);
    }

    const scopedRows = new Map();
    const loanRoot = financeYears.rootId(loan.publicExport());
    const familyByYear = new Map(allRows.filter((row) => financeYears.rootId(row.publicExport()) === loanRoot)
      .map((row) => [row.getFloat("year"), row]));
    const legacy = familyByYear.get(0);
    const entryCollection = repository.findCollectionByNameOrId("finance_entries");
    for (const date of dates) {
      const year = Number(date.slice(0, 4));
      let target = scopedRows.get(year);
      if (!target) {
        target = familyByYear.get(year) || rows.find((row) => row.getFloat("year") === year);
        if (!target && legacy && paid.some((entry) => entry.getString("row_id") === legacy.id &&
            entry.getString("date").startsWith(`${year}-`))) target = legacy;
        if (!target) target = scopedRow(owner, loan, year);
        if (!isLoanRow(target.publicExport()) || loanKey(target.getString("name")) !== key)
          throw new BadRequestError("loans_restructure_year_unavailable");
        scopedRows.set(year, target);
      }
      const entry = new Record(entryCollection);
      entry.set("user", owner);
      entry.set("row_id", target.id);
      entry.set("date", date);
      entry.set("amount", amount);
      entry.set("status", "planned");
      repository.save(entry);
    }
    return { removed: pending.length, created: dates.length };
  });
  return e.json(200, updated);
});
routerAdd("POST", "/api/finance/plan", (e) => {
  const owner = user(e),
    body = e.requestInfo().body;
  let row = owned("finance_rows", body.row_id, owner);
  const { year, from_month, to_month, day, amount } = body;
  if (
    ![year, from_month, to_month, day].every(Number.isInteger) ||
    year < 1970 ||
    year > 2200 ||
    from_month < 1 ||
    to_month > 12 ||
    from_month > to_month ||
    day < 1 ||
    day > 31
  )
    throw new BadRequestError("finance_invalid_plan");
  let created = 0;
  repository.runInTransaction(() => {
    const planned = yearRow(owner, row.id, year, true);
    if (!planned) throw new BadRequestError("finance_invalid_row");
    if (Number(planned.year || 0) && Number(planned.year) !== year)
      row = scopedRow(owner, owned("finance_rows", planned.id, owner), year);
    else row = owned("finance_rows", planned.id, owner);
    const entries = own("finance_entries", owner);
    for (let month = from_month; month <= to_month; month++) {
      const prefix = `${year}-${String(month).padStart(2, "0")}`;
      if (
        entries.some(
          (entry) =>
            entry.getString("row_id") === row.id &&
            entry.getString("date").startsWith(prefix),
        )
      )
        continue;
      const date = `${prefix}-${String(Math.min(day, new Date(Date.UTC(year, month, 0)).getUTCDate())).padStart(2, "0")}`;
      save("finance_entries", owner, {
        row_id: row.id,
        date,
        amount,
        status: "planned",
        settled_date: "",
        notes: body.notes || "",
      });
      created++;
    }
  });
  return e.json(200, { created });
});
routerAdd("POST", "/api/finance/salary-plan", (e) => {
  const owner = user(e),
    { year, row_id, name } = e.requestInfo().body;
  if (!Number.isInteger(year) || year < 1970 || year > 2200)
    throw new BadRequestError("finance_invalid_plan");
  const history = own("salary_history", owner).sort((a, b) =>
    b.getString("effective_date").localeCompare(a.getString("effective_date")),
  );
  if (!history.length) throw new BadRequestError("finance_invalid_salary");
  let created = 0;
  repository.runInTransaction(() => {
    const row = row_id
      ? owned("finance_rows", row_id, owner)
      : yearRows(owner, year).map((item) => owned("finance_rows", item.id, owner)).find(
          (row) =>
            row.getString("kind") === "salary" &&
            row.getString("name") === name,
        ) || save("finance_rows", owner, { name, kind: "salary", notes: "", year });
    if (row.getString("kind") !== "salary")
      throw new BadRequestError("finance_invalid_row");
    const entries = own("finance_entries", owner);
    for (let month = 1; month <= 12; month++) {
      const prefix = `${year}-${String(month).padStart(2, "0")}`,
        date = `${prefix}-${new Date(Date.UTC(year, month, 0)).getUTCDate()}`;
      const salary = history.find(
        (item) => item.getString("effective_date") <= date,
      );
      if (
        !salary ||
        entries.some(
          (item) =>
            item.getString("row_id") === row.id &&
            item.getString("date").startsWith(prefix),
        )
      )
        continue;
      save("finance_entries", owner, {
        row_id: row.id,
        date,
        amount: salary.getFloat("amount"),
        status: "planned",
        settled_date: "",
        notes: "",
      });
      created++;
    }
  });
  return e.json(200, { created });
});
routerAdd("POST", "/api/finance/import-payments", (e) => {
  user(e);
  throw new ForbiddenError("finance_manual_only");
});
async function updateReference(owner, month) {
  const today = references.today();
  if (!finance.rateDates(month, today).length) throw new BadRequestError("finance_invalid_month");
  const existing = own("finance_benchmarks", owner).find((row) => row.getString("month") === month);
  const minimum = existing?.getFloat("minimum_wage") || 0;
  const [rates, fetchedMinimum] = await Promise.all([
    references.fetchRates(month, today),
    minimum > 0 ? Promise.resolve(null) : references.fetchMinimumWage(month, today),
  ]);
  if (!rates && !fetchedMinimum) throw new BadRequestError("finance_rates_unavailable");
  const current = own("finance_benchmarks", owner).find((row) => row.getString("month") === month);
  const newMinimum = current?.getFloat("minimum_wage") > 0 ? null : fetchedMinimum;
  const sources = [...new Set([current?.getString("source") || "", rates ? "TCMB" : "", newMinimum ? "CSGB" : ""]
    .flatMap((value) => value.split("/").map((item) => item.trim()).filter(Boolean)))];
  const record = save("finance_benchmarks", owner, {
    month,
    ...(rates || {}),
    ...(newMinimum ? { minimum_wage: newMinimum } : {}),
    source: sources.join(" / "),
    updated_at: rates ? new Date().toISOString() : current?.getString("updated_at") || "",
  }, current?.id);
  const missing = [];
  if (!rates) missing.push("rates");
  if (!(record.getFloat("minimum_wage") > 0)) missing.push("minimum_wage");
  return { ...record.publicExport(), missing };
}
routerAdd("POST", "/api/finance/rates", async (e) => {
  return e.json(
    200,
    await updateReference(user(e), e.requestInfo().body.month),
  );
});
routerAdd("POST", "/api/finance/rates-year", async (e) => {
  const owner = user(e),
    { year } = e.requestInfo().body;
  if (!Number.isInteger(year) || year < 1970 || year > 2200)
    throw new BadRequestError("finance_invalid_plan");
  const today = references.today();
  const months = Array.from(
    { length: 12 },
    (_, index) => `${year}-${String(index + 1).padStart(2, "0")}`,
  ).filter((month) => month <= today.slice(0, 7));
  const existing = own("finance_benchmarks", owner);
  const pending = months.filter(
    (month) =>
      !existing.some(
        (row) =>
          row.getString("month") === month &&
          row.getFloat("usd") > 0 &&
          row.getFloat("eur") > 0 &&
          row.getFloat("minimum_wage") > 0 &&
          (month < today.slice(0, 7) ||
            row.getString("updated_at").startsWith(today)),
      ),
  );
  let updated = 0,
    partial = 0,
    failed = 0;
  for (let i = 0; i < pending.length; i += 3) {
    const results = await Promise.allSettled(
      pending.slice(i, i + 3).map((month) => updateReference(owner, month)),
    );
    updated += results.filter((result) => result.status === "fulfilled").length;
    partial += results.filter((result) => result.status === "fulfilled" && result.value.missing.length).length;
    failed += results.filter((result) => result.status === "rejected").length;
  }
  return e.json(200, { updated, failed, partial, unchanged: pending.length === 0 });
});
