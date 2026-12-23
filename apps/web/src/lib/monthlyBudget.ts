import {
  getOccurrencesInMonth,
  getPaymentRecord,
  toDateOnly,
  toDateStr,
} from "@/components/calendar/types";
import { convertCurrencyAmount, getCurrencyFractionDigits } from "@/lib/currencyAmounts";
import { isCredit, isDateInMonth } from "@/lib/recordTypes";
import { isVisibleSubscriptionPayment, paymentOwnerId, withStandalonePayments } from "@/lib/standalonePayments";
import { subscriptionAmount } from "@/lib/subscriptionTrial";
import type { Currency, PaymentRecord, Subscription } from "@/types";

export interface MonthlyBudgetEntry {
  id: string;
  subscription: Subscription;
  date: string;
  amount: number;
  status: "paid" | "overdue" | "pending" | "scheduled";
}

export function buildMonthlyBudget(
  subscriptions: Subscription[],
  currencies: Currency[],
  records: PaymentRecord[],
  paymentTracking: boolean,
  now = new Date(),
) {
  const today = toDateStr(now);
  const main = currencies.find((currency) => currency.is_main);
  const precision = getCurrencyFractionDigits(main?.code);
  const currencyById = new Map(currencies.map((currency) => [currency.id, currency]));
  const recordsBySubscription = new Map<string, PaymentRecord[]>();
  for (const record of records) {
    if (!isDateInMonth(record.due_date, now)) continue;
    const group = recordsBySubscription.get(paymentOwnerId(record)) ?? [];
    group.push(record);
    recordsBySubscription.set(paymentOwnerId(record), group);
  }
  const entries: MonthlyBudgetEntry[] = [];
  for (const subscription of withStandalonePayments(subscriptions, records, currencies)) {
    if (isCredit(subscription)) continue;
    const subscriptionRecords = recordsBySubscription.get(subscription.id) ?? [];
    const dates = new Set(
      getOccurrencesInMonth(subscription, now.getFullYear(), now.getMonth() + 1, [], records).map(
        toDateStr,
      ),
    );
    for (const record of subscriptionRecords) {
      dates.add(toDateOnly(record.due_date));
    }
    for (const date of dates) {
      const record = getPaymentRecord(subscriptionRecords, subscription.id, date);
      if (!isVisibleSubscriptionPayment(subscription, record)) continue;
      const paid = !!record?.paid_at;
      const price = record?.amount ?? subscriptionAmount(subscription, date);
      const currency =
        currencyById.get(record?.currency || subscription.currency) ??
        record?.expand?.currency ??
        subscription.expand?.currency;
      const rate = currency?.rate || 1;
      entries.push({
        id: `${subscription.id}:${date}`,
        subscription,
        date,
        amount: convertCurrencyAmount(price, rate, main?.rate || 1, precision),
        status: paid
          ? "paid"
          : date < today
            ? "overdue"
            : !paymentTracking
              ? "scheduled"
              : "pending",
      });
    }
  }
  entries.sort(
    (a, b) =>
      a.date.localeCompare(b.date) || a.subscription.name.localeCompare(b.subscription.name),
  );
  return entries;
}
