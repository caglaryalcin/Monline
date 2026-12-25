const { DataRecord } = require("../../storage.cjs");
const { rootId } = require("./pure/finance-years.js");

// A future year initially shows the last year's rows. On the first write, give
// both sides their own IDs in the same transaction, without copying entries.
function createMealCardYear(tx, owner, year, visible, source, ids = new Map()) {
  const income = source.kind === "income" ? source :
    visible.find((row) => row.meal_card_expense === source.id);
  const expense = source.kind === "expense" ? source :
    visible.find((row) => row.id === source.meal_card_expense);
  function copy(row, expenseId = "") {
    const record = new DataRecord(tx.findCollectionByNameOrId("finance_rows"));
    for (const field of ["name", "kind", "notes", "row_order", "source_subscription", "payment_card"])
      record.set(field, row[field]);
    record.set("user", owner);
    record.set("origin_row", rootId(row));
    record.set("year", year);
    record.set("is_meal_card", true);
    record.set("meal_card_expense", expenseId);
    tx.save(record);
    ids.set(row.id, record.id);
    return record;
  }
  const debit = expense && copy(expense);
  const credit = income && copy(income, debit?.id);
  return source.kind === "income" ? credit : debit;
}

module.exports = { createMealCardYear };
