const { createHash } = require("node:crypto");
const { validDate } = require("./backfill-schedule.js");
const { amount } = require("./finance.js");

function loanKey(name) {
  return String(name)
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("tr");
}

function isLoanRow(row, includeDeleted = false) {
  return Boolean(
    row &&
    (includeDeleted || !row.is_deleted) &&
    row.kind === "expense" &&
    row.expense_type !== "credit_card" &&
    row.is_loan,
  );
}

function loanScheduleRevision(entries) {
  const sorted = [...entries].sort((a, b) => a.id.localeCompare(b.id));
  return createHash("sha256").update(JSON.stringify(sorted)).digest("hex");
}

function loanSummaries(data) {
  const groups = new Map();
  for (const row of data.finance_rows || []) {
    if (!isLoanRow(row)) continue;
    const key = loanKey(row.name);
    const group = groups.get(key) || {
      row,
      rowIds: new Set(),
      principalRow: null,
    };
    group.rowIds.add(row.id);
    if ((row.year || 0) > (group.row.year || 0)) group.row = row;
    if (
      amount(row.loan_principal, false) &&
      (!group.principalRow || (row.year || 0) >= (group.principalRow.year || 0))
    )
      group.principalRow = row;
    groups.set(key, group);
  }
  return [...groups.values()]
    .filter(
      ({ row, rowIds }) =>
        row.year ||
        !(data.finance_rows || []).some((fork) => fork.origin_row === row.id) ||
        (data.finance_entries || []).some((entry) => rowIds.has(entry.row_id)),
    )
    .sort((a, b) => (a.row.row_order || 0) - (b.row.row_order || 0))
    .map(({ row, rowIds, principalRow }) => {
      const byMonth = new Map();
      const entries = (data.finance_entries || []).filter((entry) => rowIds.has(entry.row_id));
      for (const entry of entries) {
        if (
          !validDate(entry.date) ||
          !["planned", "settled"].includes(entry.status) ||
          typeof entry.amount !== "number" ||
          !Number.isFinite(entry.amount) ||
          entry.amount <= 0 ||
          entry.amount > 1e12 ||
          Math.abs(entry.amount * 100 - Math.round(entry.amount * 100)) >= 0.01
        )
          continue;
        const month = entry.date.slice(0, 7);
        const value = byMonth.get(month) || { paid: 0, remaining: 0, dates: new Set() };
        value.dates.add(entry.date);
        value[entry.status === "settled" ? "paid" : "remaining"] += Math.round(
          entry.amount * 100,
        );
        byMonth.set(month, value);
      }
      const months = [...byMonth.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, value]) => ({
          month,
          dates: [...value.dates].sort(),
          amount: (value.paid + value.remaining) / 100,
          paid_amount: value.paid / 100,
          remaining_amount: value.remaining / 100,
          status:
            value.remaining === 0
              ? "settled"
              : value.paid > 0
                ? "partial"
                : "planned",
        }));
      const paid = [...byMonth.values()].reduce(
        (sum, value) => sum + value.paid,
        0,
      );
      const remaining = [...byMonth.values()].reduce(
        (sum, value) => sum + value.remaining,
        0,
      );
      const paidCount = months.filter(
        (month) => month.status === "settled",
      ).length;
      return {
        row_id: row.id,
        provider_row_id: row.origin_row || row.id,
        name: row.name,
        principal_amount: principalRow?.loan_principal ?? null,
        payment_day: row.loan_payment_day || Number((row.loan_start_date || "").slice(8, 10)) || null,
        schedule_revision: loanScheduleRevision(entries),
        currency: "TRY",
        start_month: months[0]?.month || null,
        end_month: months.at(-1)?.month || null,
        total_installments: months.length,
        paid_installments: paidCount,
        remaining_installments: months.length - paidCount,
        total_amount: (paid + remaining) / 100,
        paid_amount: paid / 100,
        remaining_amount: remaining / 100,
        months,
      };
    });
}
module.exports = { loanSummaries, loanKey, isLoanRow, loanScheduleRevision };
