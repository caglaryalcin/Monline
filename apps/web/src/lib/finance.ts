export type FinanceKind = "salary" | "income" | "expense";
export const BILL_TYPES = ["electricity", "water", "internet", "gas", "mobile"] as const;
export type BillType = (typeof BILL_TYPES)[number];
export const ROW_TAGS = ["", "credit_card", "loan", "rent", "meal_card", ...BILL_TYPES] as const;
export type ExpenseRowTag = (typeof ROW_TAGS)[number];
export const INCOME_ROW_TAGS = ["", "salary", "salary_gross", "meal_card"] as const;
export type FinanceRowTagValue = ExpenseRowTag | "salary" | "salary_gross";
export type SalaryBasis = "net" | "gross";
export interface FinanceRow {
  id: string;
  name: string;
  kind: FinanceKind;
  salary_basis?: "" | "net" | "gross";
  salary_basis_months?: Record<string, SalaryBasis> | null;
  expense_type?: "" | "credit_card";
  bill_type?: "" | BillType;
  is_loan?: boolean;
  is_rent?: boolean;
  is_meal_card?: boolean;
  meal_card_expense?: string;
  is_auto_carryover?: boolean;
  loan_id?: string;
  loan_principal?: number;
  loan_start_date?: string;
  loan_end_date?: string;
  loan_installment_amount?: number;
  loan_payment_day?: number;
  rent_start_date?: string;
  rent_end_date?: string;
  rent_amount?: number;
  payment_card?: string;
  notes: string;
  row_order?: number;
  source_subscription?: string;
  year?: number;
  origin_row?: string;
  is_deleted?: boolean;
}
export type FinanceRowSnapshot = FinanceRow & Required<Pick<FinanceRow, "expense_type" | "source_subscription">>;
const CONTINUATION_START_YEAR = 2026;
export function loanStartingRow(rows: FinanceRow[], row: FinanceRow) {
  if (!row.is_loan) return undefined;
  const rootId = row.origin_row || row.id;
  const root = rows.find((item) => item.id === rootId);
  const startYear = Number((row.loan_start_date || "").slice(0, 4)) || root?.year || 0;
  if (startYear < CONTINUATION_START_YEAR) return undefined;
  return rows.find((item) => item.is_loan && (item.origin_row || item.id) === rootId && item.year === startYear);
}
function continuesAcrossYears(row: FinanceRow, year: number) {
  if (row.kind === "salary" || row.is_meal_card) return true;
  return row.kind === "expense" && !row.is_auto_carryover &&
    (row.expense_type === "credit_card" || !!row.bill_type ||
      (row.is_rent && row.rent_start_date && row.rent_end_date &&
       row.rent_start_date <= `${year}-12-31` && row.rent_end_date >= `${year}-01-01`) ||
      (row.is_loan && row.loan_start_date && row.loan_end_date &&
       row.loan_start_date <= `${year}-12-31` && row.loan_end_date >= `${year}-01-01`));
}
export function financeRowsForYear(rows: FinanceRow[], year: number, data: Partial<FinanceData> = {}) {
  const active = new Set(rows.filter((row) => !row.is_deleted && row.year === year).map((row) => row.id));
  // Legacy salary rows have no year. Use their last recorded year for continuation.
  const salaryYears = new Map(rows.filter((row) => !row.year && row.kind === "salary").map((row) => [row.id, 0]));
  for (const record of data.finance_entries || []) {
    const recordYear = Number(record.date.slice(0, 4));
    if (recordYear === year) active.add(record.row_id);
    if (recordYear < year && recordYear >= CONTINUATION_START_YEAR && salaryYears.has(record.row_id))
      salaryYears.set(record.row_id, Math.max(recordYear, salaryYears.get(record.row_id)!));
  }
  for (const records of [data.finance_statement_links, data.finance_card_transactions])
    for (const record of records || [])
      if (Number(record.month.slice(0, 4)) === year) active.add(record.row_id);
  for (const row of rows)
    if (active.has(row.id) && row.payment_card) active.add(row.payment_card);
  const forks = new Set(rows.filter((row) => row.year === year && row.origin_row).map((row) => row.origin_row));
  const visible = rows.filter((row) => !row.is_deleted &&
    (row.year === year || (!row.year && !forks.has(row.id) && (row.is_auto_carryover || active.has(row.id)))));
  const rootId = (row: FinanceRow) => row.origin_row || row.id;
  const continuations = new Map<string, FinanceRow>();
  const sourceYear = (row: FinanceRow) => row.year || salaryYears.get(row.id) || 0;
  for (const row of rows) {
    const rowYear = sourceYear(row);
    const root = rootId(row);
    if (!rowYear || rowYear >= year || forks.has(root)) continue;
    if (rowYear < CONTINUATION_START_YEAR) continue;
    const previous = continuations.get(root);
    if (!previous || sourceYear(previous) < rowYear) continuations.set(root, row);
  }
  for (const row of continuations.values()) {
    if (!row.is_deleted && (continuesAcrossYears(row, year) || active.has(row.id)) &&
        !visible.some((item) => rootId(item) === rootId(row))) {
      visible.push(row);
    }
  }
  const all = new Map(rows.map((row) => [row.id, row]));
  const positions = new Map(rows.map((row, index) => [row.id, index]));
  const originalPosition = (row: FinanceRow) => positions.get(rootId(row)) ?? positions.get(row.id) ?? 0;
  const mealExpenses = new Set(visible.filter((row) => row.is_meal_card && row.kind === "expense").map((row) => row.id));
  const cards = new Map(visible.map((row) => [row.origin_row || row.id, row.id]));
  const loanPriority = (row: FinanceRow) => Number((loanStartingRow(rows, row)?.year || year) < year);
  return visible.map((row) => {
    const card = all.get(row.payment_card || "");
    return { ...row, row_order: loanStartingRow(rows, row)?.row_order ?? row.row_order,
      meal_card_expense: row.meal_card_expense && mealExpenses.has(row.meal_card_expense) ? row.meal_card_expense : "",
      payment_card: !row.is_loan && row.payment_card ? cards.get(card?.origin_row || card?.id || row.payment_card) || row.payment_card : "" };
  }).sort((a, b) => Number(!!a.is_auto_carryover) - Number(!!b.is_auto_carryover) ||
    (a.row_order || 0) - (b.row_order || 0) || loanPriority(b) - loanPriority(a) ||
    originalPosition(a) - originalPosition(b));
}
export function isFinanceCarryoverRow(row: Pick<FinanceRow, "kind" | "is_auto_carryover">) {
  return row.kind === "expense" && row.is_auto_carryover === true;
}
export function financeStartYear(data: FinanceData) {
  const rows = new Map(data.finance_rows.filter((row) => !row.is_deleted).map((row) => [row.id, row]));
  const years = data.finance_rows
    .filter((row) => !row.is_deleted && !isFinanceCarryoverRow(row) && row.year)
    .map((row) => row.year!);
  for (const entry of data.finance_entries)
    if (rows.has(entry.row_id)) years.push(Number(entry.date.slice(0, 4)));
  for (const records of [data.finance_statement_links, data.finance_card_transactions])
    for (const record of records || [])
      if (rows.has(record.row_id)) years.push(Number(record.month.slice(0, 4)));
  const valid = years.filter((year) => Number.isInteger(year) && year >= 1970 && year <= 2200);
  return valid.length ? Math.min(...valid) : null;
}
export function isFinanceDeficitRow(row: Pick<FinanceRow, "kind" | "name" | "is_auto_carryover">) {
  const name = row.name
    .normalize("NFD")
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ı/g, "i")
    .replace(/\s+/g, " ")
    .trim();
  return isFinanceCarryoverRow(row) || (row.kind === "expense" && name === "onceki ay eksi");
}
export function financeRowTag(row?: FinanceRow): FinanceRowTagValue {
  if (row?.is_meal_card) return "meal_card";
  if (row?.kind === "salary") return row.salary_basis === "gross" ? "salary_gross" : "salary";
  if (row?.kind !== "expense") return "";
  return row.expense_type === "credit_card"
    ? "credit_card"
    : row.is_loan
      ? "loan"
      : row.is_rent
        ? "rent"
        : row.bill_type || "";
}
export function readMealCardLink(form: FormData) {
  if (form.has("expected_meal_card_income"))
    return {
      meal_card_expense: "",
      meal_card_income_link: {
        expected: String(form.get("expected_meal_card_income") || ""),
        id: String(form.get("meal_card_income") || ""),
        ...(form.has("new_meal_card_income") ? { create: String(form.get("new_meal_card_income")).trim() } : {}),
        tag: form.has("tag_meal_card_income"),
      },
    };
  return {
    meal_card_expense: String(form.get("meal_card_expense") || ""),
    ...(form.has("new_meal_card_expense") ? { new_meal_card_expense: String(form.get("new_meal_card_expense")).trim() } : {}),
    ...(form.has("tag_meal_card_expense") ? { tag_meal_card_expense: true } : {}),
  };
}
export function financeRowTagLabel(tag: FinanceRowTagValue) {
  if (!tag) return "bill_none";
  if (tag === "salary") return "salary_net";
  return BILL_TYPES.includes(tag as BillType) ? `bill_${tag}` : tag;
}
export function financeRowTagValues(tag: FinanceRowTagValue) {
  return {
    expense_type: tag === "credit_card" ? ("credit_card" as const) : ("" as const),
    is_loan: tag === "loan",
    is_rent: tag === "rent",
    is_meal_card: tag === "meal_card",
    meal_card_expense: "",
    bill_type: BILL_TYPES.includes(tag as BillType) ? (tag as BillType) : ("" as const),
  };
}
export interface FinanceEntry {
  bill_skip?: string;
  id: string;
  row_id: string;
  date: string;
  amount: number;
  status: "planned" | "settled";
  settled_date: string;
  notes: string;
  source_payment?: string;
  payment_tag?: "" | "credit_card" | "direct";
}
export interface SalaryChange {
  id: string;
  effective_date: string;
  amount: number;
  notes: string;
}
export interface FinanceBenchmark {
  id: string;
  month: string;
  usd: number;
  eur: number;
  minimum_wage: number;
  rate_date: string;
  source: string;
  updated_at: string;
  salary_tag?: "" | SalaryTag;
}
export const SALARY_TAGS = ["job_change", "raise", "seniority_raise", "seniority_inflation_raise"] as const;
export type SalaryTag = (typeof SALARY_TAGS)[number];
export interface FinanceData {
  card_payment_checks?: Record<string, CardPaymentCheck>;
  entry_verifications?: Record<string, "verified" | "changed">;
  finance_rows: FinanceRow[];
  finance_entries: FinanceEntry[];
  salary_history: SalaryChange[];
  finance_benchmarks: FinanceBenchmark[];
  finance_card_transactions?: FinanceCardTransaction[];
  finance_statement_links?: FinanceStatementLink[];
}
export interface CardPaymentCheck {
  status: "matched" | "mismatch" | "payment_month_mismatch" | "missing_card" | "missing_ledger" | "unpaid_ledger" | "missing_statement_payments" | "multiple_payment_months" | "incomplete_statement";
  ledger_month: string;
  payment_months?: string[];
  statement_month: string;
  month_boundary_eligible?: boolean;
  month_boundary_accepted?: boolean;
  ledger_row_id: string;
  ledger_row_name: string;
  ledger_amount: number | null;
  statement_payments: number | null;
  statement_refunds?: number;
  statement_card_payments?: number | null;
  difference: number | null;
  pending_amount: number;
  pending_count: number;
}
export interface FinanceStatementLink {
  id: string;
  row_id: string;
  month: string;
  statement_id: string;
  allow_month_boundary?: boolean;
}
export interface FinanceCardTransaction {
  id: string;
  row_id: string;
  month: string;
  date: string;
  merchant: string;
  amount: number;
  notes: string;
}
export const cents = (amount: number) => Math.round(amount * 100);
export function sumEntries(entries: ReadonlyArray<Pick<FinanceEntry, "amount">>) {
  return entries.reduce((sum, entry) => sum + cents(entry.amount), 0) / 100;
}
export function canTagPayment(row: Pick<FinanceRow, "kind" | "expense_type" | "is_loan">) {
  return row.kind === "expense" && row.expense_type !== "credit_card" && !row.is_loan;
}
export function isCardPaid(entry: Pick<FinanceEntry, "payment_tag">, row: Pick<FinanceRow, "kind" | "expense_type" | "is_loan" | "payment_card">) {
  return (
    canTagPayment(row) &&
    (entry.payment_tag === "credit_card" || (entry.payment_tag !== "direct" && !!row.payment_card))
  );
}
export interface FinanceMonthData {
  finance_rows: Pick<FinanceRow, "id" | "kind" | "name" | "is_deleted" | "is_auto_carryover" | "expense_type" | "is_loan" | "payment_card">[];
  finance_entries: Pick<FinanceEntry, "row_id" | "date" | "amount" | "status" | "settled_date" | "payment_tag">[];
}
export function financeMonths(data: FinanceMonthData, year: number) {
  const activeRows = data.finance_rows.filter((row) => !row.is_deleted);
  const rows = new Map(activeRows.map((row) => [row.id, row]));
  const carryoverRows = new Set(activeRows.filter(isFinanceDeficitRow).map((row) => row.id));
  const entriesByMonth = new Map<string, FinanceMonthData["finance_entries"]>();
  for (const entry of data.finance_entries) {
    const month = entry.date.slice(0, 7);
    if (!rows.has(entry.row_id) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) continue;
    const entries = entriesByMonth.get(month) ?? [];
    entries.push(entry);
    entriesByMonth.set(month, entries);
  }
  const amountsForMonth = (month: string) => {
    const entries = entriesByMonth.get(month) ?? [];
    const income = entries.filter(
      (entry) => rows.get(entry.row_id)?.kind !== "expense" && rows.has(entry.row_id),
    );
    const expense = entries.filter((entry) => {
      const row = rows.get(entry.row_id);
      return row?.kind === "expense" && !carryoverRows.has(row.id) && !isCardPaid(entry, row);
    });
    const received = sumEntries(income.filter((entry) => entry.status === "settled"));
    const expected = sumEntries(income.filter((entry) => entry.status === "planned"));
    const paid = sumEntries(expense.filter((entry) => entry.status === "settled"));
    const pending = sumEntries(expense.filter((entry) => entry.status === "planned"));
    return { received, expected, paid, pending, expense_count: expense.length };
  };
  let previousRemaining = 0;
  const firstPeriod = [...entriesByMonth.entries()].sort(([left], [right]) => left.localeCompare(right))[0];
  const firstMonth = firstPeriod?.[0];
  const manualOpening = firstPeriod && carryoverRows.size
    ? Math.abs(sumEntries(firstPeriod[1].filter(
        (entry) => carryoverRows.has(entry.row_id),
      )))
    : 0;
  const carriedAmount = (month: string) => Math.max(
    0,
    -previousRemaining,
    month === firstMonth ? cents(manualOpening) : 0,
  );
  for (const month of [...entriesByMonth.keys()].filter((month) => month < `${year}-01`).sort()) {
    const amounts = amountsForMonth(month);
    previousRemaining = cents(amounts.received) - cents(amounts.paid) - carriedAmount(month);
  }
  return Array.from({ length: 12 }, (_, index) => {
    const month = `${year}-${String(index + 1).padStart(2, "0")}`;
    const amounts = amountsForMonth(month);
    const carryover = carriedAmount(month);
    previousRemaining = cents(amounts.received) - cents(amounts.paid) - carryover;
    return {
      month,
      ...amounts,
      carryover: carryover / 100,
      openingCarryover: index === 0 ? carryover / 100 : month === firstMonth ? manualOpening : 0,
      remaining: previousRemaining / 100,
      forecast:
        (previousRemaining + cents(amounts.expected) - cents(amounts.pending)) / 100,
    };
  });
}
export function salaryAt(changes: SalaryChange[], date: string) {
  return (
    [...changes]
      .filter((change) => change.effective_date <= date)
      .sort((a, b) => b.effective_date.localeCompare(a.effective_date))[0]?.amount ?? null
  );
}
export const percentChange = (value: number | null, previous: number | null) =>
  value != null && previous != null && previous > 0 ? (value / previous - 1) * 100 : null;
export function salaryBasisForMonth(row: FinanceRow, month: string): SalaryBasis {
  return row.salary_basis_months?.[month] ?? (row.salary_basis === "gross" ? "gross" : "net");
}

export function salaryBasisForYear(row: FinanceRow, year: number): SalaryBasis | "mixed" {
  const bases = new Set(Array.from({ length: 12 }, (_, index) =>
    salaryBasisForMonth(row, `${year}-${String(index + 1).padStart(2, "0")}`),
  ));
  if (bases.size > 1) return "mixed";
  return bases.has("gross") ? "gross" : "net";
}

export function salaryAnalysis(data: FinanceData, year: number) {
  const salaryRows = new Map(financeRowsForYear(data.finance_rows, year, data).filter((row) => row.kind === "salary").map((row) => [row.id, row]));
  const monthlyEntries = new Map<string, FinanceEntry[]>();
  for (const entry of data.finance_entries) {
    if (!salaryRows.has(entry.row_id) || !entry.date.startsWith(`${year}-`)) continue;
    const month = entry.date.slice(0, 7);
    const records = monthlyEntries.get(month) || [];
    records.push(entry);
    monthlyEntries.set(month, records);
  }
  return Array.from({ length: 12 }, (_, index) => {
    const month = `${year}-${String(index + 1).padStart(2, "0")}`;
    const records = monthlyEntries.get(month) || [];
    const salary = records.length ? sumEntries(records) : null;
    const reference = data.finance_benchmarks.find((item) => item.month === month);
    const bases = new Set(records.map((entry) => salaryBasisForMonth(salaryRows.get(entry.row_id)!, month)));
    return {
      month,
      salary,
      basis: bases.has("gross") ? bases.has("net") ? "mixed" as const : "gross" as const : "net" as const,
      received: sumEntries(records.filter((entry) => entry.status === "settled")),
      status: !records.length ? null : records.every((entry) => entry.status === "settled") ? "settled" as const
        : records.every((entry) => entry.status === "planned") ? "planned" as const : "partial" as const,
      usd: salary != null && reference?.usd ? salary / reference.usd : null,
      eur: salary != null && reference?.eur ? salary / reference.eur : null,
      minimum: salary != null && reference?.minimum_wage ? salary / reference.minimum_wage : null,
      reference,
    };
  });
}

export function annualSalarySummary(data: FinanceData, year: number) {
  const recorded = salaryAnalysis(data, year).filter((month) => month.salary != null);
  const total = recorded.length
    ? sumEntries(recorded.map((month) => ({ amount: month.salary! })))
    : null;
  const hasGross = recorded.some((month) => month.basis !== "net");
  const basis = hasGross
    ? recorded.every((month) => month.basis === "gross") ? "gross" as const : "mixed" as const
    : "net" as const;
  return {
    year,
    months: recorded.length,
    complete: recorded.length === 12,
    total,
    average: total == null ? null : total / 12,
    basis,
    comparisonSalary: hasGross ? total! / 12 : recorded.at(-1)?.salary ?? null,
    comparisonComplete: recorded.length > 0 && (!hasGross || recorded.length === 12),
    comparisonMonths: recorded.length,
  };
}
