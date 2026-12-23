import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { QuickPaymentDialog } from "@/components/QuickPaymentDialog";
import { ScopedTransferActions } from "@/components/ScopedTransferActions";
import { SubscriptionFormModal } from "@/components/SubscriptionFormModal";
import { ReactivateSubscriptionDialog } from "@/components/subscriptions/ReactivateSubscriptionDialog";
import { SharedSubscriptions } from "@/components/subscriptions/SharedSubscriptions";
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
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useAuth } from "@/contexts/AuthContext";
import { useFilteredSubscriptions } from "@/hooks/useFilteredSubscriptions";
import { usePersistentDisclosure } from "@/hooks/usePersistentDisclosure";
import { useQuickPayments } from "@/hooks/useQuickPayments";
import { useSubscriptionSort } from "@/hooks/useSubscriptionSort";
import { queryKeys } from "@/lib/queryKeys";
import { toast } from "@/lib/toast";
import { categoriesService } from "@/services/categories";
import { currenciesService } from "@/services/currencies";
import { fixerService } from "@/services/fixer";
import { householdService } from "@/services/household";
import { paymentAccountsService } from "@/services/paymentAccounts";
import { paymentMethodsService } from "@/services/paymentMethods";
import { subscriptionsService } from "@/services/subscriptions";
import type { Subscription } from "@/types";

export function SubscriptionsPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const userId = user?.id ?? "";
  const quickPayments = useQuickPayments();

  const [searchTerm, setSearchTerm] = useState("");
  const { sort, sortDir, setSort, toggleSortDir, isSaving: sortSaving } = useSubscriptionSort();
  const [filters, setFilters] = useState<SubscriptionFiltersState>(INITIAL_SUBSCRIPTION_FILTERS);
  const [showForm, setShowForm] = useState(false);
  const [editSubscription, setEditSubscription] = useState<Subscription | null>(null);
  const [reactivateSubscription, setReactivateSubscription] = useState<Subscription | null>(null);
  const [historySubscription, setHistorySubscription] = useState<Subscription | null>(null);
  const [sharingSubscription, setSharingSubscription] = useState<Subscription | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleteAllOpen, setDeleteAllOpen] = useState(false);
  const deleteAllMutation = useMutation({
    mutationFn: () => subscriptionsService.deleteAll(),
    onSuccess: async () => {
      setDeleteAllOpen(false);
      await queryClient.invalidateQueries();
      toast.success(t("all_subscriptions_deleted"));
    },
    onError: () => toast.error(t("error_deleting_subscription")),
  });
  const [showFilters, setShowFilters] = usePersistentDisclosure(
    userId,
    "subscriptions.filters.online",
  );
  const [view, setView] = useState<"grid" | "list">("grid");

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

  const { data: paymentAccounts = [] } = useQuery({
    queryKey: ["payment_accounts", userId],
    queryFn: () => paymentAccountsService.list(userId),
    enabled: !!userId && showFilters,
  });

  const { data: household = [] } = useQuery({
    queryKey: queryKeys.household.all(userId),
    queryFn: () => householdService.list(userId),
    staleTime: 0,
    refetchOnWindowFocus: "always",
    enabled: !!userId,
  });

  const mainCurrency = currencies.find((currency) => currency.is_main);
  const paymentAccountNames = new Set(paymentAccounts.map((account) => account.name));
  const paymentOptions = [
    ...paymentAccounts.map(({ id, name }) => ({ id: `account:${id}`, name })),
    ...paymentMethods.map(({ id, name }) => ({
      id,
      name: paymentAccountNames.has(name) ? `${name} · ${t("payment_method")}` : name,
    })),
  ];
  const paymentFilterLabel = [
    paymentAccounts.length > 0 && t("payment_account"),
    paymentMethods.length > 0 && t("payment_method"),
  ].filter(Boolean).join(" / ");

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
    subscriptions,
    searchTerm,
    filters,
    sort,
    sortDir,
    disabledToBottom: user?.disabled_to_bottom,
    hideDisabled: user?.hide_disabled,
  });

  const handleCreate = () => {
    setEditSubscription(null);
    setShowForm(true);
  };

  const handleEdit = (subscription: Subscription) => {
    setEditSubscription(subscription);
    setShowForm(true);
  };

  return (
    <div className="animate-in slide-in-from-bottom-4 space-y-6 fade-in duration-500">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <SubscriptionsPageHeader onCreate={handleCreate} />
        <div className="min-w-0 flex-1">
          <SubscriptionsToolbar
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
            onDeleteAll={() => setDeleteAllOpen(true)}
            deleteAllDisabled={
              isLoading || deleteAllMutation.isPending || subscriptions.length === 0
            }
            transferActions={<ScopedTransferActions scope="subscriptions" compact />}
          />
        </div>
      </div>

      {showFilters ? (
        <SubscriptionsFiltersPanel
          categories={categories}
          members={household}
          payments={paymentOptions}
          paymentLabel={paymentFilterLabel}
          filters={filters}
          onChange={setFilters}
        />
      ) : null}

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

      <SharedSubscriptions
        userId={userId}
        searchTerm={searchTerm}
        layout={view}
        showCurrencyCode={user?.show_currency_code}
      />

      {sharingSubscription && (
        <SubscriptionSharingDialog
          sub={sharingSubscription}
          userId={userId}
          onClose={() => setSharingSubscription(null)}
        />
      )}

      {reactivateSubscription && <ReactivateSubscriptionDialog subscription={reactivateSubscription}
        onClose={() => setReactivateSubscription(null)} />}
      {showForm ? (
        <SubscriptionFormModal
          sub={editSubscription}
          userId={userId}
          currencies={currencies}
          categories={categories}
          paymentMethods={paymentMethods}
          household={household}
          onClose={() => setShowForm(false)}
          onSaved={() => {
            setShowForm(false);
            queryClient.invalidateQueries();
          }}
        />
      ) : null}

      {historySubscription ? (
        <SubscriptionHistoryDialog
          sub={historySubscription}
          currencyCode={
            currencies.find((currency) => currency.id === historySubscription.currency)?.code
          }
          userId={userId}
          onClose={() => setHistorySubscription(null)}
        />
      ) : null}

      <QuickPaymentDialog target={quickPayments.target} pending={quickPayments.pending} onClose={quickPayments.close} onConfirm={quickPayments.confirm} />
      <ConfirmDialog
        open={!!deleteId}
        confirmOnEnter
        onOpenChange={(nextOpen) => !nextOpen && setDeleteId(null)}
        title={t("delete_subscription")}
        description={t("confirm_delete_subscription")}
        onConfirm={() => deleteId && deleteMutation.mutate(deleteId)}
      />
      <ConfirmDialog
        open={deleteAllOpen}
        onOpenChange={setDeleteAllOpen}
        title={t("delete_all_subscriptions")}
        description={t("delete_all_subscriptions_confirm", { count: subscriptions.length })}
        onConfirm={() => {
          if (!deleteAllMutation.isPending) deleteAllMutation.mutate();
        }}
      />
    </div>
  );
}
