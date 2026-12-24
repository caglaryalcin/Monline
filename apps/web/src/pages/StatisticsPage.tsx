import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { parseLocalDate } from "@/components/calendar/types";
import { FinancialStatistics } from "@/components/statistics/FinancialStatistics";
import { StatisticsDistributionCard } from "@/components/statistics/StatisticsDistributionCard";
import { StatisticsPaymentFilters } from "@/components/statistics/StatisticsPaymentFilters";
import { StatisticsPaymentsCard } from "@/components/statistics/StatisticsPaymentsCard";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/contexts/AuthContext";
import { useFinanceCurrency } from "@/hooks/useFinanceCurrency";
import { useLocalToday } from "@/hooks/useLocalToday";
import { type CategoryCostMode, categoryPeriodCosts } from "@/lib/categoryPeriodCosts";
import { historyMonth } from "@/lib/costHistory";
import { creditCardLabel, creditCardsKey } from "@/lib/creditCards";
import { buildFinancePaymentStatistics } from "@/lib/financePaymentStatistics";
import { resolveLocale } from "@/lib/locale";
import type { StatisticsPaymentMatcher } from "@/lib/paymentStatistics";
import { queryKeys } from "@/lib/queryKeys";
import { formatPrice } from "@/lib/utils";
import { creditCardsService } from "@/services/creditCards";
import { financeService } from "@/services/finance";
import { paymentMethodsService } from "@/services/paymentMethods";
import { paymentRecordsService } from "@/services/paymentRecords";
import { subscriptionsService } from "@/services/subscriptions";

export function StatisticsPage() {
  const { t, i18n } = useTranslation();
  const language = resolveLocale(i18n);
  const [year, month, day] = useLocalToday().split("-").map(Number);
  const [activeTab, setActiveTab] = useState("overview");
  const [categoryYear, setCategoryYear] = useState(year);
  const [paymentYear, setPaymentYear] = useState(year);
  const [categoryMode, setCategoryMode] = useState<CategoryCostMode>("paid");
  const [selectedMethods, setSelectedMethods] = useState<string[]>([]);
  const [selectedAccounts, setSelectedAccounts] = useState<string[]>([]);
  const { user } = useAuth();
  const userId = user?.id ?? "";
  const financeCurrency = useFinanceCurrency();
  useEffect(() => {
    setCategoryYear(year);
    setPaymentYear(year);
  }, [year, month, userId]);
  useEffect(() => {
    setSelectedMethods([]);
    setSelectedAccounts([]);
  }, [userId]);

  const subscriptionsQuery = useQuery({
    queryKey: queryKeys.subscriptions.all(userId),
    queryFn: () => subscriptionsService.list(userId),
    enabled: !!userId,
  });

  const currenciesQuery = financeCurrency.currencies;
  const ledgerQuery = useQuery({
    queryKey: ["finance", userId],
    queryFn: financeService.get,
    enabled: !!userId,
  });

  const recordsQuery = useQuery({
    queryKey: queryKeys.paymentRecords.all(userId),
    queryFn: () => paymentRecordsService.listForUser(userId),
    enabled: !!userId,
  });

  const methodsQuery = useQuery({
    queryKey: queryKeys.paymentMethods.all(userId),
    queryFn: () => paymentMethodsService.listForForm(userId),
    enabled: !!userId,
  });
  const cardsQuery = useQuery({
    queryKey: creditCardsKey(userId),
    queryFn: creditCardsService.list,
    enabled: !!userId,
  });
  const ledgerCards = new Map<string, string>();
  for (const row of ledgerQuery.data?.finance_rows ?? []) {
    if (row.expense_type === "credit_card" && !row.is_deleted)
      ledgerCards.set(row.origin_row || row.id, row.name);
  }
  const accounts = [
    ...(cardsQuery.data?.cards ?? []).map((card) => ({
      id: `card:${card.id}`,
      name: creditCardLabel(card),
    })),
    ...Array.from(ledgerCards, ([id, name]) => ({ id: `ledger:${id}`, name })),
  ];

  const matchesPayment = useMemo<StatisticsPaymentMatcher | undefined>(() => {
    if (!selectedMethods.length && !selectedAccounts.length) return undefined;
    return (subscription, record, ledgerAccount) => {
      const method = record?.payment_method || subscription?.payment_method || "";
      const accountMatches =
        !selectedAccounts.length ||
        (!!subscription?.credit_card && selectedAccounts.includes(`card:${subscription.credit_card}`)) ||
        (!!ledgerAccount && selectedAccounts.includes(`ledger:${ledgerAccount}`));
      return (!selectedMethods.length || selectedMethods.includes(method)) && accountMatches;
    };
  }, [selectedMethods, selectedAccounts]);

  const years = [
    ...new Set([
      year,
      ...(recordsQuery.data ?? []).flatMap((record) => {
        const paidYear = record.paid_at
          ? new Date(record.paid_at.replace(" ", "T")).getFullYear()
          : NaN;
        return Number.isInteger(paidYear) && paidYear <= year ? [paidYear] : [];
      }),
    ]),
  ].sort((left, right) => right - left);
  const ledgerYears = [
    ...new Set(
      (ledgerQuery.data?.finance_entries ?? [])
        .map((entry) => Number(entry.date.slice(0, 4)))
        .filter((value) => Number.isInteger(value) && value >= 1970 && value <= 2200),
    ),
  ];
  const paymentYears = [
    ...new Set([...years, ...ledgerYears.filter((value) => value <= year)]),
  ].sort((left, right) => right - left);
  const upcomingYears = [
    ...new Set([
      ...ledgerYears,
      ...(recordsQuery.data ?? []).flatMap((record) => {
        const dueYear = !record.paid_at ? parseLocalDate(record.due_date)?.getFullYear() : undefined;
        return dueYear !== undefined && dueYear >= year && dueYear <= 2200 ? [dueYear] : [];
      }),
    ]),
  ];
  const payments = useMemo(() => {
    const now = new Date();
    now.setFullYear(year, month - 1, day);
    return buildFinancePaymentStatistics({
      subscriptions: subscriptionsQuery.data ?? [],
      currencies: currenciesQuery.data ?? [],
      records: recordsQuery.data ?? [],
      ledger: ledgerQuery.data,
      ledgerRate: financeCurrency.rate,
      matchesPayment,
      now,
      year: paymentYear,
    });
  }, [
    subscriptionsQuery.data,
    currenciesQuery.data,
    recordsQuery.data,
    matchesPayment,
    ledgerQuery.data,
    financeCurrency.rate,
    year,
    month,
    day,
    paymentYear,
  ]);
  const categories = useMemo(() => {
    const now = new Date();
    now.setFullYear(year, month - 1, day);
    return categoryPeriodCosts(
      subscriptionsQuery.data ?? [],
      currenciesQuery.data ?? [],
      12,
      t,
      now,
      {
        mode: categoryMode,
        records: recordsQuery.data ?? [],
        year: categoryYear,
        matchesPayment,
        upcoming:
          categoryMode === "upcoming"
            ? buildFinancePaymentStatistics({
                subscriptions: subscriptionsQuery.data ?? [],
                currencies: currenciesQuery.data ?? [],
                records: recordsQuery.data ?? [],
                ledger: ledgerQuery.data,
                ledgerRate: financeCurrency.rate,
                matchesPayment,
                now,
                year: categoryYear,
              }).upcoming
            : undefined,
      },
    );
  }, [
    subscriptionsQuery.data,
    currenciesQuery.data,
    recordsQuery.data,
    matchesPayment,
    categoryYear,
    categoryMode,
    ledgerQuery.data,
    financeCurrency.rate,
    t,
    year,
    month,
    day,
  ]);
  const mainCurrency = financeCurrency.main;
  const mainCode = mainCurrency?.code,
    mainSymbol = mainCurrency?.symbol ?? "$";
  const periodLabel = `${historyMonth(categories.from, language)} - ${historyMonth(categories.to, language)}`;

  const loading = subscriptionsQuery.isPending || currenciesQuery.isPending;
  const error = subscriptionsQuery.isError || currenciesQuery.isError;

  return (
    <div className="space-y-8">
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
        <div className="flex items-start gap-2">
          <TabsList className="h-auto min-w-0 flex-wrap justify-start gap-1">
            <TabsTrigger value="overview">{t("statistics_overview")}</TabsTrigger>
            <TabsTrigger value="loans">{t("spending_section_loans")}</TabsTrigger>
            <TabsTrigger value="installments">{t("spending_section_installments")}</TabsTrigger>
            <TabsTrigger value="bills">{t("spending_section_bills")}</TabsTrigger>
          </TabsList>
          <div className="w-10 shrink-0">
            {activeTab === "overview" && (
              <StatisticsPaymentFilters
                groups={[
                  {
                    label: t("payment_method"),
                    options: methodsQuery.data ?? [],
                    selected: selectedMethods,
                    onChange: setSelectedMethods,
                  },
                  {
                    label: t("finance_credit_card"),
                    options: accounts,
                    selected: selectedAccounts,
                    onChange: setSelectedAccounts,
                  },
                ]}
              />
            )}
          </div>
        </div>
        <TabsContent value="overview">
          <div className="space-y-6">
            <div>
              <StatisticsPaymentsCard
                data={payments}
                year={paymentYear}
                years={paymentYears}
                upcomingYears={upcomingYears}
                onYearChange={setPaymentYear}
                formatValue={(value) => formatPrice(value, mainSymbol, { currencyCode: mainCode })}
                isLoading={
                  loading ||
                  recordsQuery.isPending ||
                  ledgerQuery.isPending ||
                  financeCurrency.pending
                }
                hasError={
                  error || recordsQuery.isError || ledgerQuery.isError || financeCurrency.failed
                }
              />
            </div>
            <div>
              {error ? (
                <p role="alert" className="text-sm text-destructive">
                  {t("payments_load_error")}
                </p>
              ) : loading ? (
                <div
                  role="status"
                  aria-label={t("loading")}
                  className="h-96 animate-pulse rounded-3xl bg-muted"
                />
              ) : (
                <StatisticsDistributionCard
                  userId={userId}
                  data={categories.data}
                  trends={categories.trends}
                  mainCode={mainCode}
                  mainSymbol={mainSymbol}
                  title={t("cost_by_category")}
                  year={categoryYear}
                  years={
                    categoryMode === "upcoming"
                      ? [...new Set([...paymentYears, year + 1, ...upcomingYears])].sort(
                          (left, right) => right - left,
                        )
                      : years
                  }
                  onYearChange={setCategoryYear}
                  periodLabel={periodLabel}
                  mode={categoryMode}
                  onModeChange={(mode) => {
                    setCategoryMode(mode);
                    if (mode === "paid" && categoryYear > year) setCategoryYear(year);
                  }}
                  sourceNote={
                    categoryMode === "upcoming" ? t("statistics_ledger_category_note") : undefined
                  }
                  paymentCount={categories.paymentCount}
                  unpricedCount={categories.unpricedCount}
                  categoryDetails={categories.categoryDetails}
                  uncategorizedCount={categories.uncategorizedCount}
                  isLoading={
                    recordsQuery.isPending ||
                    (categoryMode === "upcoming" &&
                      (ledgerQuery.isPending || financeCurrency.pending))
                  }
                  hasError={
                    recordsQuery.isError ||
                    (categoryMode === "upcoming" && (ledgerQuery.isError || financeCurrency.failed))
                  }
                />
              )}
            </div>
          </div>
        </TabsContent>
        {(["loans", "installments", "bills"] as const).map((section) => (
          <TabsContent key={section} value={section}>
            <FinancialStatistics section={section} />
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}
