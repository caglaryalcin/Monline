import { recordedPayments } from "@/lib/recordedPayments";
import type { Currency, PaymentRecord, Subscription } from "@/types";

export function paidTotals(
  subscriptions: Subscription[],
  currencies: Currency[],
  records: PaymentRecord[],
  now = new Date(),
  selectedYear = now.getFullYear(),
) {
  if (!Number.isInteger(selectedYear) || selectedYear < 1 || selectedYear > now.getFullYear()) {
    return { averageWeekly: 0, averageMonthly: 0, totalYearly: 0 };
  }
  const lastDay = selectedYear === now.getFullYear() ? now : new Date(selectedYear, 11, 31);
  const days =
    Math.round(
      (Date.UTC(lastDay.getFullYear(), lastDay.getMonth(), lastDay.getDate()) -
        Date.UTC(selectedYear, 0, 1)) /
        86400000,
    ) + 1;
  const weeks = Math.ceil(days / 7);
  const months = lastDay.getMonth() + 1;
  let yearly = 0;

  for (const payment of recordedPayments(subscriptions, currencies, records, now)) {
    if (payment.amount === null || payment.paidAt.getFullYear() !== selectedYear) continue;
    const cents = Math.round(payment.amount * 100);
    yearly += cents;
  }

  const totalYearly = yearly / 100;
  return {
    averageWeekly: Number((totalYearly / weeks).toFixed(2)),
    averageMonthly: Number((totalYearly / months).toFixed(2)),
    totalYearly,
  };
}
