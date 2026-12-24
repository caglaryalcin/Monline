import {
  getOccurrencesInMonth,
  getPaymentRecord,
  toDateOnly,
  toDateStr,
} from "@/components/calendar/types";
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
  sourceAmount?: { amount: number; currency: string };
  missingExchangeRate?: boolean;
}

export function buildMonthlyBudget(
  subscriptions: Subscription[],
  currencies: Currency[],
  records: PaymentRecord[],
  paymentTracking: boolean,
  now = new Date(),
) {
  const today = toDateStr(now);
  const mainCurrency = currencies.find((currency) => currency.is_main);
  const mainRate = mainCurrency?.rate || 1;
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
      const currencyId = record?.currency || subscription.currency;
      const source =
        currencyById.get(currencyId) ??
        [record?.expand?.currency, subscription.expand?.currency]
          .find((currency) => currency?.id === currencyId);
      const rate = (source ?? record?.expand?.currency ?? subscription.expand?.currency)?.rate || 1;
      const entry: MonthlyBudgetEntry = {
        id: `${subscription.id}:${date}`,
        subscription,
        date,
        amount: Number(((price / rate) * mainRate).toFixed(2)),
        status: paid
          ? "paid"
          : date < today
            ? "overdue"
            : !paymentTracking
              ? "scheduled"
              : "pending",
      };
      if (!paid && mainCurrency && currencyId !== mainCurrency.id && source?.code !== mainCurrency.code) {
        if (source && /^[A-Z]{3}$/.test(source.code) && Number.isFinite(source.rate) && source.rate > 0 &&
            Number.isFinite(mainCurrency.rate) && mainCurrency.rate > 0) {
          entry.sourceAmount = { amount: price, currency: source.code };
        } else {
          entry.missingExchangeRate = true;
        }
      }
      entries.push(entry);
    }
  }
  entries.sort(
    (a, b) =>
      a.date.localeCompare(b.date) || a.subscription.name.localeCompare(b.subscription.name),
  );
  return entries;
}
