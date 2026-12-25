// Both rows are year-specific. Never fall back to a similar name or another year's row.
function validMealCardLinks(rows) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const linked = new Set();
  for (const row of rows) {
    if (row.is_deleted || !row.meal_card_expense) continue;
    const expense = byId.get(row.meal_card_expense);
    if (!row.is_meal_card || row.kind !== "income" || !row.year ||
        !expense?.is_meal_card || expense.kind !== "expense" || expense.is_deleted ||
        expense.year !== row.year || linked.has(expense.id)) return false;
    linked.add(expense.id);
  }
  return true;
}

function mealCardPayments(rows, before, entries) {
  const links = new Map();
  for (const income of rows) {
    if (income.is_deleted || !income.is_meal_card || income.kind !== "income" || !income.meal_card_expense) continue;
    links.set(income.id, income);
    links.set(income.meal_card_expense, income);
  }
  const previous = new Map(before.map((entry) => [entry.id, entry]));
  const cells = Map.groupBy(entries, (entry) => entry.row_id + ":" + entry.date.slice(0, 7));
  const payments = [];
  const summary = { paid: 0, received: 0, reopened: 0, skipped: 0 };
  for (const entry of entries) {
    const income = links.get(entry.row_id);
    const old = previous.get(entry.id);
    if (!income || entry.status === (old?.status ?? "planned")) continue;
    const fromExpense = entry.row_id === income.meal_card_expense;
    const reverting = entry.status === "planned";

    const month = entry.date.slice(0, 7);
    const targetRow = fromExpense ? income.id : income.meal_card_expense;
    const targets = cells.get(targetRow + ":" + month) || [];
    const target = targets[0];
    if (targets.length === 1 && target.status === entry.status) continue;
    if (month.slice(0, 4) !== String(income.year) || cells.get(entry.row_id + ":" + month).length !== 1 ||
        targets.length !== 1 || entry.bill_skip || target.bill_skip || entry.source_payment || target.source_payment ||
        entry.amount <= 0 || Math.round(target.amount * 100) !== Math.round(entry.amount * 100) ||
        (reverting && (old.row_id !== entry.row_id || old.date.slice(0, 7) !== month))) {
      summary.skipped++;
      continue;
    }
    if (reverting) summary.reopened++;
    else if (fromExpense) summary.received++;
    else summary.paid++;
    payments.push({
      id: target.id,
      status: entry.status,
      settled_date: reverting ? "" : entry.settled_date,
    });
  }
  return { payments, summary };
}

module.exports = { validMealCardLinks, mealCardPayments };
