import {
  type FinanceData,
  financeMonths,
  isCardPaid,
  isFinanceDeficitRow,
} from "./finance";
import { installmentSchedule } from "./installmentSchedule";
import { type Saving, type SavingsRates, savingsUnitRate, savingsValue } from "./savings";
import type { SpendingData } from "./spending";
import type { SavedStatement } from "./statements";

export type FinanceOverviewStatement = Pick<SavedStatement, "id" | "period" | "summary" | "credit_card">;

type CardSpending = Pick<SpendingData, "events" | "installments">;

function totalTryCents(items: { amount: number; currency: string }[], rates?: SavingsRates) {
  let total = 0;
  for (const item of items) {
    if (item.amount === 0) continue;
    const rate = savingsUnitRate(item.currency, rates);
    if (rate === null || !Number.isFinite(item.amount)) return null;
    total += Math.round(item.amount * rate * 100);
  }
  return total;
}

function recordedDebts(
  ledger: FinanceData,
  statements: FinanceOverviewStatement[],
  month: string,
  spending?: CardSpending,
  rates?: SavingsRates,
) {
  const rows = new Map(ledger.finance_rows.map((row) => [row.id, row]));
  const cardRoot = (id: string) => rows.get(id)?.origin_row || id;
  const cards = ledger.finance_rows.filter((row) => !row.is_deleted && row.kind === "expense" && row.expense_type === "credit_card");
  const activeRoots = new Set(cards.map((row) => cardRoot(row.id)));
  const unpaidCards = new Map<string, { month: string; cents: number }[]>();
  let loans = 0;
  let cardDebt = 0;
  let other = 0;
  for (const entry of ledger.finance_entries) {
    const row = rows.get(entry.row_id);
    if (!row || row.is_deleted || row.kind !== "expense" || isFinanceDeficitRow(row) ||
      isCardPaid(entry, row) || entry.status !== "planned") continue;
    const amount = Math.round(entry.amount * 100);
    if (row.expense_type === "credit_card") {
      const root = cardRoot(row.id);
      activeRoots.add(root);
      const entries = unpaidCards.get(root) || [];
      entries.push({ month: entry.date.slice(0, 7), cents: amount });
      unpaidCards.set(root, entries);
    } else {
      if (row.is_loan) loans += amount;
      else other += amount;
    }
  }

  const sourceStatements = new Map(statements.map((statement) => [statement.id, statement]));
  const latest = new Map<string, FinanceOverviewStatement>();
  const rootsByCard = new Map<string, string>();
  for (const link of ledger.finance_statement_links || []) {
    const root = cardRoot(link.row_id);
    const statement = sourceStatements.get(link.statement_id);
    if (!activeRoots.has(root) || !statement || statement.period > month) continue;
    // A newer statement can replace a projection before its ledger link is set.
    // Only attribute its installments if the card has one known ledger account.
    if (statement.credit_card) {
      const existing = rootsByCard.get(statement.credit_card);
      rootsByCard.set(statement.credit_card, existing === undefined || existing === root ? root : "");
    }
    if (typeof statement.summary?.balance !== "number" || !Number.isFinite(statement.summary.balance) ||
      statement.summary.balance < 0) continue;
    const previous = latest.get(root);
    if (!previous || statement.period > previous.period) latest.set(root, statement);
  }

  if (activeRoots.size > 0 && !spending) return null;
  const previousMonth = new Date(`${month}-01T12:00:00Z`);
  previousMonth.setUTCMonth(previousMonth.getUTCMonth() - 1);
  const fallbackPeriod = previousMonth.toISOString().slice(0, 7);
  const firstPeriod = [...latest.values()].map((statement) => statement.period).sort()[0] || fallbackPeriod;
  const plans = spending ? installmentSchedule({
    events: spending.events,
    installments: spending.installments.filter((plan) => plan.period <= month)
      .map((plan) => plan.next_statement_period && plan.next_statement_period > month
        ? { ...plan, next_statement_period: "" } : plan),
  }, firstPeriod) : [];

  const payments = new Map<string, number>();
  for (const entry of ledger.finance_entries) {
    const row = rows.get(entry.row_id);
    if (!row || row.is_deleted || row.expense_type !== "credit_card" || entry.status !== "settled") continue;
    const root = cardRoot(row.id);
    const statement = latest.get(root);
    const paidMonth = (entry.settled_date || entry.date).slice(0, 7);
    if (paidMonth > (statement?.period || fallbackPeriod) && paidMonth <= month)
      payments.set(root, (payments.get(root) || 0) + Math.round(entry.amount * 100));
  }
  for (const root of activeRoots) {
    const statement = latest.get(root);
    const cutoff = statement?.period || fallbackPeriod;
    const installments = totalTryCents(plans.filter((plan) =>
      (plan.row_id ? cardRoot(plan.row_id) : rootsByCard.get(plan.credit_card || "")) === root && plan.period > cutoff,
    ), rates);
    const purchases = totalTryCents((spending?.events || []).filter((event) => {
      const period = event.source === "manual_card"
        ? event.statement_period || event.date.slice(0, 7) : event.date.slice(0, 7);
      return event.card_row_id && cardRoot(event.card_row_id) === root &&
        event.source !== "statement" && event.counts_as_expense && !event.duplicate_of &&
        !event.amount_pending && event.status !== "planned" &&
        (event.kind === "expense" || event.kind === "refund") && period > cutoff && period <= month;
    }), rates);
    if (installments === null || purchases === null) return null;
    const balance = statement ? Math.round(statement.summary!.balance! * 100) : 0;
    const remaining = Math.max(0, balance + installments + purchases - (payments.get(root) || 0));
    const unpaid = (unpaidCards.get(root) || [])
      .filter((entry) => !statement || entry.month === month)
      .reduce((sum, entry) => sum + entry.cents, 0);
    cardDebt += Math.max(unpaid, remaining);
  }
  return { loans: loans / 100, cards: cardDebt / 100, other: other / 100,
    total: (loans + cardDebt + other) / 100 };
}

export function financeOverview({
  month, ledger, savings, statements, spending, rates,
}: {
  month: string;
  ledger?: FinanceData;
  savings?: Saving[];
  statements?: FinanceOverviewStatement[];
  spending?: CardSpending;
  rates?: SavingsRates;
}) {
  const period = ledger ? financeMonths(ledger, Number(month.slice(0, 4))).find((value) => value.month === month) : undefined;
  const income = period?.received ?? null;
  const expenses = period ? Math.round((period.paid + period.carryover) * 100) / 100 : null;
  const remaining = period?.remaining ?? null;
  let assets: number | null = null;
  let assetBreakdown: { asset: string; amount: number | null }[] | null = null;
  if (savings) {
    const values = savings.map((saving) => savingsValue(saving, rates));
    const groups = new Map<string, number | null>();
    savings.forEach((saving, index) => {
      const previous = groups.get(saving.asset) ?? 0;
      const value = values[index];
      groups.set(saving.asset, groups.get(saving.asset) === null || value === null
        ? null : previous + Math.round(value * 100));
    });
    assetBreakdown = [...groups].map(([asset, cents]) => ({ asset, amount: cents === null ? null : cents / 100 }));
    if (values.every((value) => value !== null))
      assets = values.reduce<number>((sum, value) => sum + Math.round(value! * 100), 0) / 100;
  }
  const debtBreakdown = ledger && statements ? recordedDebts(ledger, statements, month, spending, rates) : null;
  const debts = debtBreakdown?.total ?? null;
  const net = assets !== null && debts !== null ? Math.round((assets - debts) * 100) / 100 : null;
  return { income, expenses, remaining, assets, debts, net, assetBreakdown, debtBreakdown };
}
