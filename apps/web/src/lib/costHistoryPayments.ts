import { toDateOnly, toDateStr } from "@/components/calendar/types";
import { buildBudgetPeriod } from "@/lib/budgetPeriod";
import { buildMonthlyBudget, type MonthlyBudgetEntry } from "@/lib/monthlyBudget";
import { recordedPayments } from "@/lib/recordedPayments";
import { isCredit } from "@/lib/recordTypes";
import { paymentOwnerId } from "@/lib/standalonePayments";
import type { Currency, PaymentRecord, Subscription } from "@/types";

export interface CostHistoryPayment {
  id: string;
  name: string;
  date: string;
  amount: number;
  overdue?: boolean;
  sourceAmount?: MonthlyBudgetEntry["sourceAmount"];
}
export interface CostHistoryPaymentMonth {
  paid: CostHistoryPayment[];
  pending: CostHistoryPayment[];
  missingExchangeRate?: boolean;
}
export type CostHistoryPaymentDetails = Record<string, CostHistoryPaymentMonth>;

export function costHistoryPayments(
  subscriptions: Subscription[],
  currencies: Currency[],
  records: PaymentRecord[],
  year: number,
  now = new Date(),
) {
  const currentMonth = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, "0")}`;
  const today = toDateStr(now);
  const details: CostHistoryPaymentDetails = {};
  const savedPending = new Set(
    records
      .filter((record) => !record.paid_at)
      .map((record) => `${paymentOwnerId(record)}:${toDateOnly(record.due_date)}`),
  );
  const renewing = subscriptions.filter(
    (subscription) =>
      subscription.auto_renew &&
      !subscription.inactive &&
      !isCredit(subscription) &&
      subscription.expand?.cycle?.name !== "One-Time",
  );
  for (let index = 0; index < 12; index++) {
    const date = new Date(year, index, 1);
    const month = `${date.getFullYear()}/${String(date.getMonth() + 1).padStart(2, "0")}`;
    const group: CostHistoryPaymentMonth = { paid: [], pending: [] };
    details[month] = group;
    const upcoming = month > currentMonth;
    const entries =
      month === currentMonth
        ? buildBudgetPeriod(subscriptions, currencies, records, true, now, 1).entries
        : buildMonthlyBudget(upcoming ? renewing : subscriptions, currencies, records, true, date);
    for (const entry of entries) {
      if (entry.status === "paid") continue;
      if (month < currentMonth && !savedPending.has(entry.id)) continue;
      if (
        upcoming &&
        (!entry.subscription.next_payment ||
          entry.date < toDateOnly(entry.subscription.next_payment))
      )
        continue;
      if (month >= currentMonth && entry.missingExchangeRate) {
        group.missingExchangeRate = true;
        continue;
      }
      if (!Number.isFinite(entry.amount) || entry.amount < 0) continue;
      group.pending.push({
        id: entry.id,
        name: entry.subscription.name,
        date: entry.date,
        amount: entry.amount,
        overdue: entry.date < today,
        ...(entry.sourceAmount && { sourceAmount: entry.sourceAmount }),
      });
    }
  }
  recordedPayments(subscriptions, currencies, records, now).forEach((payment, index) => {
    if (payment.amount === null) return;
    const date = toDateStr(payment.paidAt);
    const group = details[date.slice(0, 7).replace("-", "/")];
    if (group)
      group.paid.push({
        id: `${payment.subscription.id}:${date}:${index}`,
        name: payment.subscription.name,
        date,
        amount: payment.amount,
      });
  });
  for (const group of Object.values(details)) {
    for (const items of [group.paid, group.pending])
      items.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  }
  const forecasts = Object.entries(details)
    .filter(
      ([month, group]) =>
        month >= currentMonth &&
        (group.pending.length > 0 || (month !== currentMonth && !group.missingExchangeRate)),
    )
    .map(([name, group]) => ({
      name,
      cost: group.pending.reduce((sum, payment) => sum + Math.round(payment.amount * 100), 0) / 100,
    }));
  return { details, forecasts };
}
