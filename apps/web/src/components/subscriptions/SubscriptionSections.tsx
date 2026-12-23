import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { QuickPaymentDialog } from "@/components/QuickPaymentDialog";
import { ScopedTransferActions } from "@/components/ScopedTransferActions";
import { SubscriptionFormModal } from "@/components/SubscriptionFormModal";
import { CardDebtDialog } from "@/components/subscriptions/CardDebtDialog";
import { LoansSection } from "@/components/subscriptions/LoansSection";
import { ManualBillDialog } from "@/components/subscriptions/ManualBillDialog";
import { ReactivateSubscriptionDialog } from "@/components/subscriptions/ReactivateSubscriptionDialog";
import { SharedSubscriptions } from "@/components/subscriptions/SharedSubscriptions";
import { SpendingMonthPicker } from "@/components/subscriptions/SpendingMonthPicker";
import { StatementCommitments } from "@/components/subscriptions/StatementCommitments";
import { SubscriptionHistoryDialog } from "@/components/subscriptions/SubscriptionHistoryDialog";
import { SubscriptionsFiltersPanel } from "@/components/subscriptions/SubscriptionsFiltersPanel";
import { SubscriptionsGrid } from "@/components/subscriptions/SubscriptionsGrid";
import { SubscriptionSharingDialog } from "@/components/subscriptions/SubscriptionSharingDialog";
import {
  INITIAL_SUBSCRIPTION_FILTERS,
  type SubscriptionAutomationSetting,
  type SubscriptionFiltersState,
} from "@/components/subscriptions/subscriptionsPage.types";
import { SubscriptionsPageHeader } from "@/components/subscriptions/SubscriptionsPageHeader";
import { SubscriptionsToolbar } from "@/components/subscriptions/SubscriptionsToolbar";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/contexts/AuthContext";
import { useFilteredSubscriptions } from "@/hooks/useFilteredSubscriptions";
import { useLocalToday } from "@/hooks/useLocalToday";
import { usePersistentDisclosure } from "@/hooks/usePersistentDisclosure";
import { useQuickPayments } from "@/hooks/useQuickPayments";
import { useSubscriptionSort } from "@/hooks/useSubscriptionSort";
import { creditCardLabel, creditCardsKey } from "@/lib/creditCards";
import { installmentSchedule, manualInstallmentSchedule } from "@/lib/installmentSchedule";
import { queryKeys } from "@/lib/queryKeys";
import { EMPTY_SPENDING, isBillRecord, spendingKey, subscriptionSection } from "@/lib/spending";
import { toast } from "@/lib/toast";
import { type CardDebt, cardDebtsKey, cardDebtsService } from "@/services/cardDebts";
import { categoriesService } from "@/services/categories";
import { creditCardsService } from "@/services/creditCards";
import { currenciesService } from "@/services/currencies";
import { fixerService } from "@/services/fixer";
import { householdService } from "@/services/household";
import { paymentMethodsService } from "@/services/paymentMethods";
import { spendingService } from "@/services/spending";
import { subscriptionsService } from "@/services/subscriptions";
import type { Subscription } from "@/types";

export type SubscriptionSection = "online" | "installments" | "bills" | "loans";

export function SubscriptionSections({
  section,
  sections,
  onSectionChange,
}: {
  section: SubscriptionSection;
  sections?: SubscriptionSection[];
  onSectionChange?: (section: string) => void;
}) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const userId = user?.id ?? "";
  const quickPayments = useQuickPayments();
  const today = useLocalToday();
  const currentMonth = today.slice(0, 7);

  const [searchTerm, setSearchTerm] = useState("");
  const { sort, sortDir, setSort, toggleSortDir, isSaving: sortSaving } = useSubscriptionSort();
  const [filters, setFilters] = useState<SubscriptionFiltersState>(INITIAL_SUBSCRIPTION_FILTERS);
  const [showForm, setShowForm] = useState(false);
  const [showBillForm, setShowBillForm] = useState(false);
  const [debtForm, setDebtForm] = useState<{ debt?: CardDebt; payment?: boolean } | null>(null);
  const [debtToDelete, setDebtToDelete] = useState<CardDebt | null>(null);
  const [editSubscription, setEditSubscription] = useState<Subscription | null>(null);
  const [reactivateSubscription, setReactivateSubscription] = useState<Subscription | null>(null);
  const [historySubscription, setHistorySubscription] = useState<Subscription | null>(null);
  const [sharingSubscription, setSharingSubscription] = useState<Subscription | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const bulkScope = section === "installments" ? "installments" : "subscriptions";
  const [deleteAllScope, setDeleteAllScope] = useState<typeof bulkScope | null>(null);
  const deleteAllMutation = useMutation({
    mutationFn: (scope: typeof bulkScope) => scope === "installments" ? subscriptionsService.deleteAllInstallments() : subscriptionsService.deleteAll(),
    onSuccess: async (_result, scope) => {
      setDeleteAllScope(null);
      await queryClient.invalidateQueries();
      toast.success(t(scope === "installments" ? "all_installments_deleted" : "all_subscriptions_deleted"));
    },
    onError: (_error, scope) => toast.error(t(scope === "installments" ? "error_deleting_installments" : "error_deleting_subscription")),
  });
  const [showFilters, setShowFilters] = usePersistentDisclosure(
    userId,
    `subscriptions.filters.${section}`,
  );
  const [view, setView] = useState<"grid" | "list">("grid");
  const [month, setMonth] = useState(currentMonth);
  const currentBillYear = Number(currentMonth.slice(0, 4));
  const [billYear, setBillYear] = useState(currentBillYear);
  const [billMonth, setBillMonth] = useState<number | undefined>(Number(currentMonth.slice(5)));
  useEffect(() => {
    setMonth(currentMonth);
    setBillYear(Number(currentMonth.slice(0, 4)));
    setBillMonth(Number(currentMonth.slice(5)));
  }, [currentMonth, section, userId]);
  const spending = useQuery({
    queryKey: spendingKey(userId),
    queryFn: spendingService.get,
    enabled: !!userId,
    staleTime: 0,
  });

  const { data: subscriptions = [], isLoading } = useQuery({
    queryKey: queryKeys.subscriptions.all(userId),
    queryFn: () => subscriptionsService.list(userId),
    enabled: !!userId,
  });

  const { data: currencies = [] } = useQuery({
    queryKey: queryKeys.currencies.all(userId),
    queryFn: () => currenciesService.list(userId),
    enabled: !!userId,
  });

  const { data: categories = [] } = useQuery({
    queryKey: queryKeys.categories.all(userId),
    queryFn: () => categoriesService.list(userId),
    enabled: !!userId,
  });

  const { data: paymentMethods = [] } = useQuery({
    queryKey: queryKeys.paymentMethods.all(userId),
    queryFn: () => paymentMethodsService.listForForm(userId),
    enabled: !!userId,
  });

  const creditCards = useQuery({
    queryKey: creditCardsKey(userId),
    queryFn: creditCardsService.list,
    enabled: !!userId && section === "installments",
  }).data?.cards;
  const paymentOptions = [
    ...paymentMethods,
    ...(creditCards ?? []).map((card) => ({ id: `card:${card.id}`, name: creditCardLabel(card) })),
  ];
  const paymentFilterLabel = [
    paymentMethods.length > 0 && t("payment_method"),
    !!creditCards?.length && t("finance_credit_card"),
  ].filter(Boolean).join(" / ");

  const debts = useQuery({
    queryKey: cardDebtsKey(userId),
    queryFn: cardDebtsService.list,
    enabled: !!userId && section === "installments",
  });
  const refreshDebts = () => queryClient.invalidateQueries({ queryKey: cardDebtsKey(userId) });
  const deleteDebt = useMutation({
    mutationFn: cardDebtsService.remove,
    onSuccess: async () => { setDebtToDelete(null); await refreshDebts(); },
    onError: () => toast.error(t("card_debt_failed")),
  });

  const { data: household = [] } = useQuery({
    queryKey: queryKeys.household.all(userId),
    queryFn: () => householdService.list(userId),
    staleTime: 0,
    refetchOnWindowFocus: "always",
    enabled: !!userId,
  });

  const mainCurrency = currencies.find((currency) => currency.is_main);
  const billRecordedMonths = [
    ...new Set(
      [...(spending.data?.events ?? []), ...(spending.data?.pending_bills ?? [])]
        .filter(isBillRecord)
        .map((event) => event.date.slice(0, 7)),
    ),
  ]
    .filter(Boolean)
    .sort()
    .reverse();
  const selectedBillYear =
    billYear === currentBillYear ||
    billRecordedMonths.some((value) => value.startsWith(`${billYear}-`))
      ? billYear
      : currentBillYear;
  const installmentPayments =
    section === "installments"
      ? installmentSchedule(spending.data ?? EMPTY_SPENDING, today.slice(0, 7))
      : [];
  const billFilterMonth = `${selectedBillYear}-${String(billMonth ?? Number(month.slice(5))).padStart(2, "0")}`;

  const statusMutation = useMutation({
    mutationFn: ({ id, inactive }: { id: string; inactive: boolean }) =>
      subscriptionsService.update(id, { inactive }),
    onMutate: async ({ id, inactive }) => {
      const key = queryKeys.subscriptions.all(userId);
      await queryClient.cancelQueries({ queryKey: key });
      const previousInactive = queryClient
        .getQueryData<Subscription[]>(key)
        ?.find((subscription) => subscription.id === id)?.inactive;
      queryClient.setQueryData<Subscription[]>(key, (current) =>
        current?.map((subscription) =>
          subscription.id === id ? { ...subscription, inactive } : subscription,
        ),
      );
      return { previousInactive };
    },
    onSuccess: (updated) => {
      queryClient.setQueryData<Subscription[]>(queryKeys.subscriptions.all(userId), (current) =>
        current?.map((subscription) =>
          subscription.id === updated.id
            ? { ...subscription, inactive: updated.inactive, next_payment: updated.next_payment }
            : subscription,
        ),
      );
    },
    onError: (error, { id }, context) => {
      const previousInactive = context?.previousInactive;
      if (previousInactive !== undefined) {
        queryClient.setQueryData<Subscription[]>(queryKeys.subscriptions.all(userId), (current) =>
          current?.map((subscription) =>
            subscription.id === id ? { ...subscription, inactive: previousInactive } : subscription,
          ),
        );
      }
      toast.error(
        t(
          error.message === "category_required" ? "category_required" : "subscription_status_error",
        ),
      );
    },
    onSettled: (_data, _error, { id }) =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.subscriptions.all(userId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.subscriptions.history(userId, id) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.paymentRecords.all(userId) }),
      ]),
  });

  const automationMutation = useMutation({
    mutationFn: ({
      id,
      setting,
      enabled,
    }: {
      id: string;
      setting: SubscriptionAutomationSetting;
      enabled: boolean;
    }) => subscriptionsService.update(id, { [setting]: enabled }),
    onSuccess: (updated) => {
      queryClient.setQueryData<Subscription[]>(queryKeys.subscriptions.all(userId), (current) =>
        current?.map((subscription) =>
          subscription.id === updated.id
            ? {
                ...subscription,
                auto_renew: updated.auto_renew,
                auto_mark_paid: updated.auto_mark_paid,
              }
            : subscription,
        ),
      );
      return queryClient.invalidateQueries();
    },
    onError: (error: Error) =>
      toast.error(t(error.message === "category_required" ? "category_required" : "unknown_error")),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => subscriptionsService.delete(id),
    onSuccess: () => {
      toast.success(t("subscription_deleted"));
      queryClient.invalidateQueries({
        queryKey: queryKeys.subscriptions.all(userId),
      });
      setDeleteId(null);
    },
    onError: () => toast.error(t("error_deleting_subscription")),
  });

  const cloneMutation = useMutation({
    mutationFn: (id: string) => subscriptionsService.clone(id),
    onSuccess: () => {
      toast.success(t("success"));
      queryClient.invalidateQueries({
        queryKey: queryKeys.subscriptions.all(userId),
      });
    },
    onError: (error: Error) =>
      toast.error(t(error.message === "category_required" ? "category_required" : "unknown_error")),
  });

  const renewMutation = useMutation({
    mutationFn: async (id: string) => {
      await subscriptionsService.renew(id);
      const subscription = subscriptions.find((entry) => entry.id === id);
      const currencyId = subscription?.currency;
      const currency =
        currencies.find((entry) => entry.id === currencyId) ?? subscription?.expand?.currency;
      if (
        !currencyId ||
        currencyId === mainCurrency?.id ||
        currency?.is_main ||
        (mainCurrency && currency?.code === mainCurrency.code)
      ) {
        return "skipped" as const;
      }
      try {
        await fixerService.updateRates(currencyId);
        return "updated" as const;
      } catch (error) {
        return error instanceof Error && error.message === "No exchange rate API key configured."
          ? ("missing-key" as const)
          : ("failed" as const);
      }
    },
    onSuccess: (rates) => {
      if (rates === "updated") {
        toast.success(t("subscription_renewed_rates_updated"));
      } else if (rates === "skipped") {
        toast.success(t("success"));
      } else {
        toast.warning(
          t(
            rates === "missing-key"
              ? "subscription_renewed_rates_no_key"
              : "subscription_renewed_rates_failed",
          ),
        );
      }
      return queryClient.invalidateQueries();
    },
    onError: (error: Error) =>
      toast.error(t(error.message === "category_required" ? "category_required" : "unknown_error")),
  });

  const filteredSubscriptions = useFilteredSubscriptions({
    subscriptions: subscriptions.filter(
      (sub) =>
        subscriptionSection(sub) === section ||
        (section === "online" && subscriptionSection(sub) === "other"),
    ),
    searchTerm,
    filters,
    sort,
    sortDir,
    disabledToBottom: user?.disabled_to_bottom,
    hideDisabled: user?.hide_disabled,
  });
  const manualInstallments = section === "installments" ? filteredSubscriptions.flatMap(manualInstallmentSchedule) : [];

  const handleCreate = () => {
    if (section === "bills") {
      setShowBillForm(true);
      return;
    }
    setEditSubscription(null);
    setShowForm(true);
  };

  const handleEdit = (subscription: Subscription) => {
    setEditSubscription(subscription);
    setShowForm(true);
  };

  return (
    <div className="animate-in slide-in-from-bottom-4 space-y-6 fade-in duration-500">
      {section !== "loans" && (
        <SubscriptionsToolbar
          primaryAction={
            sections && onSectionChange ? (
              <Tabs value={section} onValueChange={onSectionChange} className="flex h-11 shrink-0">
                <TabsList className="h-11 justify-start gap-1 p-0">
                  {sections.map((name) => (
                    <TabsTrigger key={name} value={name} className="h-11 py-0">
                      {t(`spending_section_${name}`)}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            ) : undefined
          }
          createAction={
            <>
              <SubscriptionsPageHeader
                onCreate={handleCreate}
                createLabel={
                  section === "installments"
                    ? t("spending_add_installment")
                    : section === "bills"
                      ? t("spending_add_bill")
                      : undefined
                }
              />
              {section === "installments" && (
                <Button variant="outline" className="h-11 rounded-xl" onClick={() => setDebtForm({})}>
                  {t("card_debt_add")}
                </Button>
              )}
            </>
          }
          searchTerm={searchTerm}
          showFilters={showFilters}
          view={view}
          sort={sort}
          sortDir={sortDir}
          sortSaving={sortSaving}
          onSortChange={setSort}
          onSearchChange={setSearchTerm}
          onToggleFilters={() => setShowFilters((current) => !current)}
          onCycleSort={toggleSortDir}
          onViewChange={setView}
          onDeleteAll={section === "bills" ? undefined : () => setDeleteAllScope(bulkScope)}
          deleteAllLabel={section === "installments" ? t("delete_all_installments") : undefined}
          deleteAllDisabled={
            isLoading ||
            deleteAllMutation.isPending ||
            !(section === "installments" ? (
              subscriptions.some((sub) => subscriptionSection(sub) === "installments") ||
              spending.data?.installments.length || spending.data?.unmatched_installments.length
            ) : (
              subscriptions.length ||
              spending.data?.tracked_statements_count ||
              spending.data?.imported_payments_count ||
              spending.data?.events.some((event) => event.source === "statement") ||
              spending.data?.installments.length ||
              spending.data?.unmatched_installments.length
            ))
          }
          transferActions={
            <ScopedTransferActions
              key={section === "installments" ? "installments" : "subscriptions"}
              scope={section === "installments" ? "installments" : "subscriptions"}
              compact
            />
          }
        />
      )}

      {["installments", "bills"].includes(section) && (
        <SpendingMonthPicker
          month={month}
          onChange={setMonth}
          year={section === "bills" ? selectedBillYear : Number(month.slice(0, 4))}
          onYearChange={(value) => {
            if (section === "bills") setBillYear(value);
            else setMonth(`${value}-${month.slice(5)}`);
          }}
          selectedMonth={section === "bills" ? billMonth : Number(month.slice(5))}
          onMonthChange={(value) => {
            if (section === "bills") setBillMonth(value);
            else if (value) setMonth(`${month.slice(0, 4)}-${String(value).padStart(2, "0")}`);
          }}
          allowAllMonths={section === "bills"}
          calendarPicker={section === "installments"}
          monthsLabel={section === "installments" ? t("spending_installment_months") : undefined}
          recordedMonths={
            section === "installments"
              ? [
                  ...new Set([
                    ...(spending.data?.statement_months ?? []),
                    ...installmentPayments.map((plan) => plan.period),
                    ...manualInstallments.map((plan) => plan.period),
                    ...(debts.data ?? []).flatMap((debt) => debt.next_date ? [debt.next_date.slice(0, 7)] : []),
                  ]),
                ]
                  .sort()
                  .reverse()
              : billRecordedMonths
          }
        />
      )}
      {spending.isError && (
        <p role="alert" className="text-sm text-destructive">
          {t("spending_load_failed")}
        </p>
      )}
      {section === "installments" && debts.isError && <p role="alert" className="text-sm text-destructive">{t("card_debt_failed")}</p>}
      {spending.isPending && ["installments", "bills", "loans"].includes(section) && (
        <p role="status" className="text-sm text-muted-foreground">
          {t("loading")}
        </p>
      )}

      {showFilters && section !== "loans" ? (
        <SubscriptionsFiltersPanel
          categories={categories}
          members={household}
          payments={paymentOptions}
          paymentLabel={paymentFilterLabel}
          filters={filters}
          onChange={setFilters}
        />
      ) : null}

      {section !== "loans" && section !== "installments" &&
        (filteredSubscriptions.length > 0 ||
          section !== "bills") && (
          <div className="space-y-3">
            <SubscriptionsGrid
              quickPayments={quickPayments.actions}
              onShare={setSharingSubscription}
              isLoading={isLoading}
              subscriptions={filteredSubscriptions}
              layout={view}
              mainCurrency={mainCurrency}
              currencies={currencies}
              convertCurrency={user?.convert_currency}
              showCurrencyCode={user?.show_currency_code}
              showProgress={user?.subscription_progress}
              onEdit={handleEdit}
              onClone={(id) => cloneMutation.mutate(id)}
              onRenew={(id) => {
                if (!renewMutation.isPending) renewMutation.mutate(id);
              }}
              renewPending={renewMutation.isPending}
              renewPendingId={renewMutation.variables}
              onHistory={setHistorySubscription}
              onDelete={setDeleteId}
              onToggleActive={(subscription) => {
                if (!statusMutation.isPending && !automationMutation.isPending) {
                  if (subscription.inactive) setReactivateSubscription(subscription);
                  else statusMutation.mutate({ id: subscription.id, inactive: true });
                }
              }}
              statusPendingId={statusMutation.isPending ? statusMutation.variables?.id : null}
              showAutoMarkPaid={!!user?.payment_tracking}
              onToggleAutomation={(subscription, setting) => {
                if (!automationMutation.isPending && !statusMutation.isPending)
                  automationMutation.mutate({
                    id: subscription.id,
                    setting,
                    enabled: !subscription[setting],
                  });
              }}
              automationPending={automationMutation.isPending}
              automationPendingId={automationMutation.variables?.id}
              automationPendingSetting={automationMutation.variables?.setting}
            />
          </div>
        )}
      {(section === "installments" || section === "bills") && !spending.isPending && (
        <StatementCommitments
          key={`${section}:${section === "bills" ? `${selectedBillYear}:${billMonth ?? "all"}` : month}`}
          data={spending.data ?? EMPTY_SPENDING}
          section={section}
          search={searchTerm}
          month={section === "bills" ? billFilterMonth : month}
          year={section === "bills" && !billMonth ? selectedBillYear : undefined}
          layout={view}
          manualPlans={manualInstallments.filter((plan) => plan.period === month)}
          cardDebts={debts.data}
          creditCards={creditCards}
          onEditPlan={handleEdit}
          onDeletePlan={setDeleteId}
          onHistory={setHistorySubscription}
          onEditDebt={(debt) => setDebtForm({ debt })}
          onPayDebt={(debt) => setDebtForm({ debt, payment: true })}
          onDeleteDebt={setDebtToDelete}
        />
      )}

      {section === "loans" && !spending.isPending && !spending.isError && (
        <LoansSection
          userId={userId}
          loans={spending.data?.loans ?? []}
          month={today.slice(0, 7)}
          search=""
        />
      )}

      {section === "online" && (
        <SharedSubscriptions
          userId={userId}
          searchTerm={searchTerm}
          layout={view}
          showCurrencyCode={user?.show_currency_code}
        />
      )}
      {sharingSubscription && (
        <SubscriptionSharingDialog
          sub={sharingSubscription}
          userId={userId}
          onClose={() => setSharingSubscription(null)}
        />
      )}
      {showBillForm && (
        <ManualBillDialog month={billFilterMonth} onClose={() => setShowBillForm(false)} />
      )}
      {section === "installments" && debtForm && (
        <CardDebtDialog {...debtForm} month={month} creditCards={creditCards ?? []} currencies={currencies}
          onClose={() => setDebtForm(null)} onSaved={refreshDebts} />
      )}
      {reactivateSubscription && <ReactivateSubscriptionDialog subscription={reactivateSubscription}
        onClose={() => setReactivateSubscription(null)} />}
      {showForm ? (
        <SubscriptionFormModal
          sub={editSubscription}
          installment={section === "installments"}
          creditCards={creditCards}
          userId={userId}
          currencies={currencies}
          categories={categories}
          paymentMethods={paymentMethods}
          household={household}
          onClose={() => setShowForm(false)}
          onSaved={(saved) => {
            setShowForm(false);
            if (section === "installments" && saved) {
              const schedule = manualInstallmentSchedule({ ...saved, expand: saved.expand ?? editSubscription?.expand });
              if (!schedule.some((plan) => plan.period === month)) {
                const dueMonth = saved.next_payment.slice(0, 7);
                const next = schedule.find((plan) => plan.period >= dueMonth) ?? schedule.at(-1);
                if (next) setMonth(next.period);
              }
            }
            queryClient.invalidateQueries();
          }}
        />
      ) : null}

      {historySubscription ? (
        <SubscriptionHistoryDialog
          sub={historySubscription}
          userId={userId}
          onClose={() => setHistorySubscription(null)}
        />
      ) : null}

      <QuickPaymentDialog
        target={quickPayments.target}
        pending={quickPayments.pending}
        onClose={quickPayments.close}
        onConfirm={quickPayments.confirm}
      />
      <ConfirmDialog
        open={!!deleteId}
        confirmOnEnter
        onOpenChange={(nextOpen) => !nextOpen && setDeleteId(null)}
        title={t(section === "installments" ? "card_debt_delete_installment" : "delete_subscription")}
        description={t(section === "installments" ? "card_debt_delete_installment_help" : "confirm_delete_subscription")}
        onConfirm={() => deleteId && deleteMutation.mutate(deleteId)}
      />
      <ConfirmDialog open={!!debtToDelete} onOpenChange={(open) => !open && setDebtToDelete(null)}
        title={t("card_debt_delete")} description={t("card_debt_delete_help", { name: debtToDelete?.name ?? "" })}
        onConfirm={() => debtToDelete && !deleteDebt.isPending && deleteDebt.mutate(debtToDelete.id)} />
      <ConfirmDialog
        open={section !== "bills" && deleteAllScope === bulkScope}
        onOpenChange={(open) => { if (!open) setDeleteAllScope(null); }}
        title={t(bulkScope === "installments" ? "delete_all_installments" : "delete_all_subscriptions")}
        description={bulkScope === "installments" ? t("delete_all_installments_confirm") : t("delete_all_subscriptions_confirm", { count: subscriptions.length })}
        onConfirm={() => {
          if (deleteAllScope && deleteAllScope === bulkScope && !deleteAllMutation.isPending) deleteAllMutation.mutate(deleteAllScope);
        }}
      />
    </div>
  );
}
