import type {
  StatisticsAmountTrend,
  StatisticsSubscriptionDetail,
} from "@/components/statistics/statistics.types";
import { categoryLabel } from "@/lib/categoryLabel";
import { mainCurrencyPrecision } from "@/lib/currencyAmounts";
import { financeRowTag } from "@/lib/finance";
import type { StatisticsPaymentMonth } from "@/lib/financePaymentStatistics";
import { buildPaymentStatistics, type StatisticsPaymentMatcher } from "@/lib/paymentStatistics";
import { recordedPayments } from "@/lib/recordedPayments";
import type { Currency, PaymentRecord, Subscription } from "@/types";

export type CategoryPeriod = 1 | 3 | 6 | 12;
export type CategoryCostMode = "upcoming" | "paid";

const monthKey = (date: Date) =>
  `${date.getFullYear()}/${String(date.getMonth() + 1).padStart(2, "0")}`;

export function categoryPeriodCosts(
  subscriptions: Subscription[],
  currencies: Currency[],
  months: CategoryPeriod,
  t: (key: string, options?: { defaultValue: string }) => string,
  now = new Date(),
  options: {
    mode?: CategoryCostMode;
    records?: PaymentRecord[];
    year?: number;
    upcoming?: StatisticsPaymentMonth[];
    matchesPayment?: StatisticsPaymentMatcher;
  } = {},
) {
  const totals = new Map<
    string,
    { value: number; count: number; monthlyAmounts: Map<string, number> }
  >();
  const details = new Map<string, Map<string, StatisticsSubscriptionDetail & { count: number }>>();
  const uncategorized = new Set<string>();
  const mode = options.mode ?? "paid";
  let paymentCount = 0;
  let unpricedCount = 0;
  const dates = Array.from({ length: options.year === undefined ? months : 12 }, (_, index) =>
    options.year === undefined
      ? new Date(now.getFullYear(), now.getMonth() + (mode === "paid" ? 1 - months : 0) + index, 1)
      : new Date(options.year, index, 1),
  );
  const addItem = (
    month: string,
    name: string,
    id: string,
    title: string,
    amount: number,
    count = 1,
  ) => {
    const total = totals.get(name) ?? {
      value: 0,
      count: 0,
      monthlyAmounts: new Map<string, number>(),
    };
    total.value += amount;
    total.count += count;
    total.monthlyAmounts.set(month, (total.monthlyAmounts.get(month) ?? 0) + amount);
    totals.set(name, total);
    const categoryDetails =
      details.get(name) ?? new Map<string, StatisticsSubscriptionDetail & { count: number }>();
    const detail = categoryDetails.get(id) ?? {
      id,
      name: title,
      value: 0,
      count: 0,
    };
    detail.value += amount;
    detail.count += count;
    categoryDetails.set(id, detail);
    details.set(name, categoryDetails);
    paymentCount += count;
  };
  const add = (month: string, subscription: Subscription, amount: number, count = 1) => {
    const name = subscription.expand?.category
      ? categoryLabel(subscription.expand.category, t)
      : t("statistics_category_uncategorized");
    if (!subscription.expand?.category) uncategorized.add(subscription.id);
    addItem(month, name, subscription.id, subscription.name, amount, count);
  };
  if (mode === "paid") {
    const last = dates.at(-1)!;
    const end = new Date(last.getFullYear(), last.getMonth() + 1, 1);
    for (const payment of recordedPayments(subscriptions, currencies, options.records ?? [], now)) {
      if (payment.paidAt < dates[0] || payment.paidAt >= end) continue;
      if (options.matchesPayment && !options.matchesPayment(payment.subscription, payment.record)) continue;
      if (payment.amount === null) {
        unpricedCount++;
        continue;
      }
      add(monthKey(payment.paidAt), payment.subscription, payment.amount);
    }
  } else {
    const upcoming: StatisticsPaymentMonth[] =
      options.upcoming ??
      buildPaymentStatistics(
        subscriptions,
        currencies,
        options.records ?? [],
        now,
        months,
        months,
        options.year,
        undefined,
        options.matchesPayment,
      ).upcoming;
    for (const month of upcoming) {
      unpricedCount += month.unpricedCount;
      for (const entry of month.subscriptions) {
        add(month.name, entry.subscription, entry.amount, entry.count);
      }
      for (const entry of month.ledger ?? []) {
        const source = subscriptions.find(
          (subscription) => subscription.id === entry.row.source_subscription,
        );
        const tag = financeRowTag(entry.row);
        const name = source?.expand?.category
          ? categoryLabel(source.expand.category, t)
          : t(
              tag === "credit_card"
                ? "finance_credit_card"
                : tag === "loan"
                  ? "finance_loan"
                  : tag === "rent"
                    ? "finance_rent"
                    : tag
                      ? `finance_bill_${tag}`
                      : "statistics_other_ledger_expenses",
            );
        addItem(month.name, name, `finance:${entry.row.id}`, entry.row.name, entry.amount, entry.count);
      }
    }
  }
  const periodMonths = dates.map(monthKey);
  const currentMonth = monthKey(now);
  const trendMonths =
    mode === "upcoming" ? periodMonths.filter((month) => month >= currentMonth) : periodMonths;
  const precision = mainCurrencyPrecision(currencies);
  const sortedCategories = Array.from(totals, ([name, { value, count, monthlyAmounts }]) => ({
    name,
    value: Number(value.toFixed(precision)),
    count,
    monthlyAmounts,
  })).sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
  const trends: StatisticsAmountTrend[] = sortedCategories.map(({ name, monthlyAmounts }) => ({
    id: name,
    name,
    points: trendMonths.map((month) => {
      const amount = monthlyAmounts.get(month);
      return {
        month,
        amount: Number((amount ?? 0).toFixed(precision)),
        hasRecordedAmount: amount !== undefined,
      };
    }),
  }));
  return {
    data: sortedCategories.map(({ name, value, count }) => ({ name, value, count })),
    trends,
    from: periodMonths[0],
    to: periodMonths.at(-1)!,
    paymentCount,
    unpricedCount,
    uncategorizedCount: uncategorized.size,
    categoryDetails: Object.fromEntries(
      [...details].map(([name, subscriptions]) => [
        name,
        [...subscriptions.values()]
          .map((detail) => ({ ...detail, value: Number(detail.value.toFixed(precision)) }))
          .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name)),
      ]),
    ),
  };
}
