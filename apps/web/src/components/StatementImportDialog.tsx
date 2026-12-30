import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, Plus } from "lucide-react";
import { Fragment, useCallback, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { MembershipAmountReview } from "@/components/MembershipAmountReview";
import { SubscriptionLogo } from "@/components/SubscriptionLogo";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ThemedSelect } from "@/components/ui/themed-select";
import { api } from "@/lib/api";
import { type BackfillSelection, localToday } from "@/lib/backfillPayments";
import { CYCLE_NAME_KEYS } from "@/lib/billingPeriods";
import { categoryLabel } from "@/lib/categoryLabel";
import { displayDateInput } from "@/lib/dateInput";
import { dialogDismissHandler } from "@/lib/dialogDismiss";
import { membershipComparisons } from "@/lib/membershipReconciliation";
import { queryKeys } from "@/lib/queryKeys";
import {
  splitStatementGroup,
  type StatementImportGroup as Group,
} from "@/lib/statementImportGroups";
import { nextStatementPaymentDate } from "@/lib/statementPaymentDate";
import { type ReviewTransaction, validStatementDate } from "@/lib/statements";
import { isStatementOnlyTransaction } from "@/lib/statementSubscriptions";
import { statementSubscriptionSuggestions } from "@/lib/statementSubscriptionSuggestions";
import { statementTranslations } from "@/lib/statementTranslations";
import { cn, formatCurrency } from "@/lib/utils";
import { categoriesService } from "@/services/categories";
import { currenciesService } from "@/services/currencies";
import { cyclesService } from "@/services/cycles";
import { paymentMethodsService } from "@/services/paymentMethods";
import { priorPaymentsQuery } from "@/services/statementDuplicates";
import { subscriptionsService } from "@/services/subscriptions";
import type { Category, Currency, Cycle, PaymentMethod, Subscription } from "@/types";

import { isYoutubeMembershipRow } from "../../../backend/src/domain/lib/pure/youtube-memberships.mjs";
import { StatementHistory } from "./StatementHistory";
import {
  readStatementPaymentReviews,
  type StatementPaymentMatch,
  StatementPaymentReview,
  type StatementPaymentReviewItem,
} from "./StatementPaymentReview";
import { StatementPriorPayments } from "./StatementPriorPayments";

export interface StatementImportResult {
  subscriptions_created: number;
  payments_imported: number;
  payments_skipped: number;
  payments_matched?: number;
}
interface ImportConflict {
  transaction_id: string;
  date: string;
  subscription_name: string;
}
function readConflicts(error: unknown): ImportConflict[] {
  if (!error || typeof error !== "object" || !("response" in error)) return [];
  const response = error.response;
  if (!response || typeof response !== "object" || !("conflicts" in response)) return [];
  return Array.isArray(response.conflicts)
    ? response.conflicts.filter(
        (item): item is ImportConflict =>
          !!item &&
          typeof item.transaction_id === "string" &&
          typeof item.date === "string" &&
          typeof item.subscription_name === "string",
      )
    : [];
}
interface Props {
  statementId: string;
  userId: string;
  rows: ReviewTransaction[];
  onClose: () => void;
  onImported: (result: StatementImportResult) => void;
}
const selectClass =
  "h-10 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground";
const normalize = (value: string) =>
  value
    .normalize("NFKD")
    .replace(/ı/g, "i")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export function StatementImportDialog(props: Props) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const eligibleRows = props.rows.filter(
    (row) => row.kind === "charge" && !isStatementOnlyTransaction(row),
  );
  const previous = useQuery({
    ...priorPaymentsQuery(props.userId, props.statementId),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const priorPayments = previous.data?.payments ?? [];
  const priorIds = new Set(priorPayments.flatMap((payment) => payment.transaction_ids));
  const importRows = eligibleRows.filter((row) => !priorIds.has(row.id));
  const priorMemberships = eligibleRows.filter((row) => priorIds.has(row.id) && isYoutubeMembershipRow(row));
  const hasNewRows = previous.isSuccess && !previous.isFetching && importRows.length > 0;
  const subscriptions = useQuery({
    queryKey: queryKeys.subscriptions.all(props.userId),
    queryFn: () => subscriptionsService.list(props.userId),
    enabled: hasNewRows,
  });
  const currencies = useQuery({
    queryKey: queryKeys.currencies.all(props.userId),
    queryFn: () => currenciesService.list(props.userId),
    enabled: hasNewRows,
  });
  const cycles = useQuery({
    queryKey: queryKeys.cycles(),
    queryFn: cyclesService.list,
    enabled: hasNewRows,
  });
  const categories = useQuery({
    queryKey: queryKeys.categories.all(props.userId),
    queryFn: () => categoriesService.list(props.userId),
    enabled: hasNewRows,
  });
  const paymentMethods = useQuery({
    queryKey: queryKeys.paymentMethods.all(props.userId),
    queryFn: () => paymentMethodsService.listForForm(props.userId),
    enabled: hasNewRows,
  });
  const failed =
    subscriptions.isError ||
    currencies.isError ||
    cycles.isError ||
    categories.isError ||
    paymentMethods.isError;
  return (
    <Dialog open onOpenChange={dialogDismissHandler(() => props.onClose(), busy)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto rounded-3xl sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t("statement_import_title")}</DialogTitle>
          <DialogDescription>{t("statement_import_description")}</DialogDescription>
        </DialogHeader>
        {props.rows.length > eligibleRows.length && (
          <p className="rounded-xl border bg-muted/30 p-3 text-sm text-muted-foreground">
            {t("statement_import_one_off")}
          </p>
        )}
        {previous.isSuccess && !previous.isFetching && (
          <StatementPriorPayments payments={priorPayments} rows={props.rows} inDialog />
        )}
        {previous.isPending || previous.isFetching ? (
          <Loader2 aria-label={t("loading")} className="h-5 w-5 animate-spin" />
        ) : previous.isError || (hasNewRows && failed) ? (
          <div className="space-y-3">
            <p role="alert" className="text-sm text-destructive">
              {t("statement_import_load_failed")}
            </p>
            <Button
              variant="outline"
              onClick={() => {
                if (previous.isError) {
                  void previous.refetch();
                  return;
                }
                void subscriptions.refetch();
                void currencies.refetch();
                void cycles.refetch();
                void categories.refetch();
                void paymentMethods.refetch();
              }}
            >
              {t("statement_import_retry")}
            </Button>
          </div>
        ) : !importRows.length ? (
          <div className="space-y-3">
            {!!eligibleRows.length && <p className="text-sm">{t("statement_prior_all")}</p>}
            <Button className="w-full" onClick={props.onClose}>{t("statement_prior_close")}</Button>
          </div>
        ) : subscriptions.data &&
          currencies.data &&
          cycles.data &&
          categories.data &&
          paymentMethods.data ? (
          <ImportForm
            {...props}
            rows={importRows}
            priorMemberships={priorMemberships}
            subscriptions={subscriptions.data}
            currencies={currencies.data}
            cycles={cycles.data}
            categories={categories.data}
            paymentMethods={paymentMethods.data}
            busy={busy}
            setBusy={setBusy}
          />
        ) : (
          <Loader2 aria-label={t("loading")} className="h-5 w-5 animate-spin" />
        )}
      </DialogContent>
    </Dialog>
  );
}

function ImportForm({
  statementId,
  userId,
  rows,
  priorMemberships,
  onClose,
  onImported,
  subscriptions,
  currencies,
  cycles,
  categories,
  paymentMethods,
  busy,
  setBusy,
}: Props & {
  priorMemberships: ReviewTransaction[];
  subscriptions: Subscription[];
  currencies: Currency[];
  cycles: Cycle[];
  categories: Category[];
  paymentMethods: PaymentMethod[];
  busy: boolean;
  setBusy: (value: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const today = localToday();
  const eligible = (row: ReviewTransaction) => validStatementDate(row.date) && row.date <= today;
  const cycleOptions = cycles.filter((cycle) => cycle.name !== "One-Time");
  const [selected, setSelected] = useState(
    () =>
      new Set(
        rows
          .filter(
            (row) =>
              row.kind === "charge" &&
              !!row.subscription_service &&
              row.included &&
              !row.uncertain &&
              row.subscription_match !== "provider" &&
              row.subscription_match !== "account" &&
              eligible(row),
          )
          .map((row) => row.id),
      ),
  );
  const [groups, setGroups] = useState<Group[]>(() => {
    const map = new Map<string, ReviewTransaction[]>();
    for (const row of rows.filter((row) => row.kind === "charge")) {
      const key = `${normalize(row.subscription_service || row.merchant)}:${row.currency}`;
      map.set(key, [...(map.get(key) || []), row]);
    }
    return [...map].map(([key, items]) => {
      items.sort((a, b) => a.date.localeCompare(b.date));
      const name = (items[0].subscription_service || items[0].merchant).slice(0, 120);
      const currency = currencies.find((c) => c.code === items[0].currency);
      const matches = subscriptions.filter(
        (subscription) =>
          !!currency &&
          subscription.record_type !== "credit" &&
          subscription.currency === currency.id &&
          normalize(subscription.name) === normalize(name),
      );
      const cycle = cycles.find((c) => c.name === "Monthly") || cycleOptions[0];
      const membershipGroup = items.every(isYoutubeMembershipRow);
      const activeMatches = matches.filter((subscription) => !subscription.inactive);
      const existing = matches.length === 1 ? matches[0] : membershipGroup && activeMatches.length === 1 ? activeMatches[0] : undefined;
      const statementCategory = items[0].category || "digital";
      const categoryNames = Object.values(statementTranslations).map((dict) =>
        normalize(dict[`statement_category_${statementCategory}`]),
      );
      const detectedCategory = categories.find(
        (category) =>
          category.translation_key === `statement_${statementCategory}` ||
          categoryNames.includes(normalize(category.name)),
      );
      return {
        key,
        name: existing?.name ?? name,
        currency: items[0].currency,
        rows: items,
        target: existing?.id ?? (matches.length > 1 ? "" : "new"),
        membershipGroup,
        membershipAmounts: {},
        cycle: cycle?.id || "",
        combineDates: [],
        active: false,
        category: existing?.category ?? detectedCategory?.id ?? "",
        payment_method: existing
          ? (existing.payment_method ?? "")
          : (paymentMethods.find((method) => method.is_main)?.id ?? ""),
      };
    });
  });
  const [error, setError] = useState("");
  const [categoryEditor, setCategoryEditor] = useState<{
    groupKey: string;
    name: string;
    error: string;
  } | null>(null);
  const [history, setHistory] = useState<Record<string, BackfillSelection>>({});
  const onHistoryChange = useCallback((key: string, selection: BackfillSelection) => {
    setHistory((current) =>
      JSON.stringify(current[key]) === JSON.stringify(selection)
        ? current
        : { ...current, [key]: selection },
    );
  }, []);
  const [conflicts, setConflicts] = useState<ImportConflict[]>([]);
  const [paymentReviews, setPaymentReviews] = useState<StatementPaymentReviewItem[]>([]);
  const formRef = useRef<HTMLDivElement>(null);
  const groupRefs = useRef(new Map<string, HTMLElement>());
  const categoryFocusKey = useRef<string | null>(null);
  const importHintId = useId();
  useEffect(() => {
    if (!categoryEditor && !busy && categoryFocusKey.current) {
      const key = categoryFocusKey.current;
      categoryFocusKey.current = null;
      document
        .getElementById(`${importHintId}-category-${encodeURIComponent(key)}-select`)
        ?.focus({ preventScroll: true });
    }
  }, [categoryEditor, busy, importHintId]);
  useEffect(() => {
    if (conflicts.length)
      formRef.current
        ?.querySelector<HTMLElement>('[data-payment-conflict="true"]')
        ?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [conflicts]);
  const update = (key: string, patch: Partial<Group>) => {
    if (
      patch.target !== undefined ||
      patch.name !== undefined ||
      patch.combineDates !== undefined
    ) {
      const ids = new Set(groups.find((group) => group.key === key)?.rows.map((row) => row.id));
      setConflicts((current) => current.filter((conflict) => !ids.has(conflict.transaction_id)));
    }
    setGroups((current) =>
      current.map((group) => (group.key === key ? { ...group, ...patch } : group)),
    );
    setError("");
  };
  const activeGroups = groups.filter((group) => group.rows.some((row) => selected.has(row.id)));
  const renameFor = (group: Group) => {
    if (!group.splitFrom || !group.nameEdited) return;
    const current = subscriptions.find((item) => item.id === group.target);
    return current && current.name !== group.name.trim()
      ? group.name.trim()
      : undefined;
  };
  const duplicateTargets = new Set<string>();
  const duplicateNames = new Set<string>();
  const targets = new Map<string, Group>();
  const names = new Map<string, Group>();
  for (const group of activeGroups) {
    if (!group.target) continue;
    if (group.target !== "new") {
      const previous = targets.get(group.target);
      if (previous && (renameFor(previous) !== undefined || renameFor(group) !== undefined)) {
        duplicateTargets.add(previous.key);
        duplicateTargets.add(group.key);
      }
      targets.set(group.target, group);
    }
    if (group.target !== "new" && renameFor(group) === undefined) continue;
    const key = JSON.stringify([normalize(group.name), group.currency]);
    const previous = names.get(key);
    if (previous) {
      duplicateNames.add(previous.key);
      duplicateNames.add(group.key);
    }
    names.set(key, group);
  }
  const matchingSubscriptions = (group: Group) => {
    const currency = currencies.find((item) => item.code === group.currency);
    return subscriptions.filter(
      (subscription) =>
        !!currency &&
        subscription.record_type !== "credit" &&
        subscription.currency === currency.id &&
        normalize(subscription.name) === normalize(group.name),
    );
  };
  const needsSubscriptionChoice = (group: Group) => {
    if (duplicateTargets.has(group.key) || duplicateNames.has(group.key)) return true;
    if (group.target === "new" || renameFor(group) !== undefined) {
      if (matchingSubscriptions(group).some((item) => item.id !== group.target)) return true;
      if (group.target === "new") return false;
    }
    const currency = currencies.find((item) => item.code === group.currency);
    return !subscriptions.some(
      (subscription) =>
        !!currency &&
        subscription.id === group.target &&
        subscription.currency === currency.id &&
        subscription.record_type !== "credit",
    );
  };
  const subscriptionNeedsReview = activeGroups.filter(needsSubscriptionChoice);
  const selectSubscription = (group: Group, target: string) => {
    const subscription = subscriptions.find((item) => item.id === target);
    update(group.key, {
      target,
      name: subscription?.name ?? (group.rows[0].subscription_service || group.rows[0].merchant).slice(0, 120),
      nameEdited: false,
      ...(subscription
        ? {
            category: subscription.category ?? "",
            payment_method: subscription.payment_method ?? "",
          }
        : {}),
    });
    setHistory((current) => {
      const next = { ...current };
      delete next[group.key];
      return next;
    });
  };
  const changeGrouping = (group: Group, subscription?: Subscription) => {
    const original = group.splitFrom ?? group;
    const changed = new Set(groups.filter((item) => (item.splitFrom ?? item) === original).map((item) => item.key));
    const ids = new Set(original.rows.map((row) => row.id));
    const replacement = group.splitFrom
      ? [{ ...original, combineDates: [] }]
      : splitStatementGroup(group, subscription);
    const first = groups.find((item) => changed.has(item.key));
    setGroups(groups.flatMap((item) => item === first ? replacement : changed.has(item.key) ? [] : [item]));
    setHistory((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !changed.has(key))));
    if (categoryEditor && changed.has(categoryEditor.groupKey)) setCategoryEditor(null);
    setConflicts((current) => current.filter((conflict) => !ids.has(conflict.transaction_id)));
    setError("");
  };
  async function createCategory() {
    const draft = categoryEditor;
    const name = draft?.name.trim();
    if (!draft || !name || busy) return;
    const existing = categories.find((category) =>
      [category.name, categoryLabel(category, t)].some(
        (label) =>
          label
            .trim()
            .localeCompare(name, i18n.language.replace("_", "-"), { sensitivity: "accent" }) === 0,
      ),
    );
    if (existing) {
      update(draft.groupKey, { category: existing.id });
      categoryFocusKey.current = draft.groupKey;
      setCategoryEditor(null);
      return;
    }
    setBusy(true);
    setCategoryEditor({ ...draft, error: "" });
    try {
      const created = await categoriesService.create(userId, name);
      queryClient.setQueryData<Category[]>(queryKeys.categories.all(userId), (current) =>
        [...(current ?? categories).filter((category) => category.id !== created.id), created].sort(
          (a, b) => a.name.localeCompare(b.name),
        ),
      );
      update(draft.groupKey, { category: created.id });
      categoryFocusKey.current = draft.groupKey;
      setCategoryEditor(null);
    } catch {
      setCategoryEditor({ ...draft, error: t("failed_add_category") });
    } finally {
      setBusy(false);
    }
  }
  const historyNeedsReview = activeGroups.filter(
    (group) => history[group.key]?.enabled && !history[group.key].valid,
  );
  const categoryNeedsReview = activeGroups.filter(
    (group) => !categories.some((category) => category.id === group.category),
  );
  const selectedRowsFor = (group: Group) => {
    const charges = group.rows.filter((row) => selected.has(row.id));
    if (!group.membershipGroup || !priorMemberships.length) return charges;
    const months = new Set(charges.map((row) => row.date.slice(0, 7)));
    return charges.concat(priorMemberships.filter((row) =>
      row.currency === group.currency && months.has(row.date.slice(0, 7)),
    ));
  };
  const comparisonsFor = (group: Group) => {
    if (!group.membershipGroup) return [];
    const subscription = subscriptions.find((item) => item.id === group.target);
    const charges = selectedRowsFor(group);
    return membershipComparisons(charges, new Set(charges.map((row) => row.id)), group.target,
      subscription?.price ?? 0, !!subscription, group.membershipAmounts);
  };
  const membershipNeedsReview = activeGroups.filter((group) => !needsSubscriptionChoice(group) &&
    comparisonsFor(group).some((comparison) => comparison.required && !comparison.confirmed));
  const canImport =
    activeGroups.length > 0 &&
    !subscriptionNeedsReview.length &&
    !membershipNeedsReview.length &&
    !categoryNeedsReview.length &&
    !historyNeedsReview.length &&
    activeGroups.every((group) => {
      const currency = currencies.find((c) => c.code === group.currency);
      if (!currency) return false;
      if (
        group.payment_method &&
        !paymentMethods.some((method) => method.id === group.payment_method)
      )
        return false;
      return !!group.name.trim() && (group.target !== "new" || !!group.cycle);
    });
  const monthlyPayments = new Map<
    string,
    { platform: string; currency: string; month: string; count: number }
  >();
  for (const group of activeGroups) {
    if (group.membershipGroup) continue;
    const target = group.target && group.target !== "new" ? group.target : group.key;
    for (const row of group.rows) {
      if (!selected.has(row.id)) continue;
      const month = row.date.slice(0, 7);
      const key = JSON.stringify([target, group.currency, month]);
      const current = monthlyPayments.get(key);
      if (current) current.count++;
      else monthlyPayments.set(key, { platform: group.name, currency: group.currency, month, count: 1 });
    }
  }
  const monthlyWarnings = [...monthlyPayments].filter(([, item]) => item.count > 1);
  async function transfer(paymentMatches: StatementPaymentMatch[] = []) {
    if (!canImport || busy) return;
    setBusy(true);
    setError("");
    setConflicts([]);
    try {
      const result = await api.post<StatementImportResult>(
        `/api/statements/${statementId}/import`,
        {
          utc_offset_minutes: new Date().getTimezoneOffset(),
          payment_matches: paymentMatches,
          paid_offsets: Object.fromEntries(
            activeGroups.flatMap(selectedRowsFor)
              .map((row) => [row.id, new Date(`${row.date}T00:00:00`).getTimezoneOffset()]),
          ),
          groups: activeGroups.map((group) => {
            const rename = renameFor(group);
            return {
              transaction_ids: selectedRowsFor(group).map((row) => row.id),
              category: group.category,
              payment_method: group.payment_method,
              ...(group.membershipGroup ? { payment_group: "youtube_memberships" } : {}),
              ...(group.membershipGroup ? { membership_confirmations: comparisonsFor(group)
                .filter((comparison) => comparison.required)
                .map((comparison) => ({ period: comparison.period, expected_price: comparison.expectedPrice,
                  amount: Number(comparison.amount.replace(",", ".")), transaction_ids: comparison.transactionIds })) } : {}),
              combine_dates: group.combineDates.filter((date) =>
                group.rows.some((row) => row.date === date && selected.has(row.id)),
              ),
              ...(!group.membershipGroup && history[group.key]?.input
                ? { historical_payments: history[group.key].input }
                : {}),
              ...(group.target === "new"
                ? {
                    new_subscription: {
                      name: group.name.trim(),
                      ...(group.splitFrom ? { create_new: true } : {}),
                      cycle: group.cycle,
                      frequency: 1,
                      active: group.active,
                    },
                  }
                : { subscription_id: group.target,
                    ...(rename ? { subscription_update: { name: rename } } : {}) }),
            };
          }),
        },
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.subscriptions.all(userId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.paymentRecords.all(userId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all(userId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.yearlyCosts.all(userId) }),
        queryClient.invalidateQueries({ queryKey: ["spending", userId] }),
      ]);
      onImported(result);
      onClose();
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      if (code === "statement_import_ambiguous" || code === "statement_import_membership_amount") {
        await queryClient.invalidateQueries({ queryKey: queryKeys.subscriptions.all(userId) });
      }
      if (code === "statement_import_payment_review") {
        const reviews = readStatementPaymentReviews(err);
        if (reviews.length) {
          setPaymentReviews(reviews);
          return;
        }
      }
      setPaymentReviews([]);
      if (code === "statement_import_conflict") {
        setConflicts(
          readConflicts(err).filter((conflict) => selected.has(conflict.transaction_id)),
        );
      }
      const known = [
        "statement_import_category_required",
        "statement_import_invalid",
        "statement_import_currency",
        "statement_import_ambiguous",
        "statement_import_next_date",
        "statement_import_conflict",
        "statement_import_payment_changed",
        "statement_import_payment_reused",
        "statement_import_membership_amount",
        "statement_import_membership_merge",
        "historical_invalid_date",
        "historical_invalid_amount",
        "backfill_invalid_selection",
        "backfill_invalid_schedule",
        "backfill_too_many",
      ];
      setError(
        t(
          code === "historical_invalid_date"
            ? "statement_import_date_range"
            : known.includes(code)
              ? code
              : "statement_import_failed",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  if (paymentReviews.length)
    return (
      <StatementPaymentReview
        key={paymentReviews.map((review) => review.review_token).join(":")}
        reviews={paymentReviews}
        busy={busy}
        onBack={() => {
          setPaymentReviews([]);
          setError("");
        }}
        onConfirm={(matches) => void transfer(matches)}
      />
    );
  return (
    <div ref={formRef} className="space-y-4">
      {monthlyWarnings.map(([key, warning]) => (
        <p
          key={key}
          role="alert"
          className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-300"
        >
          {t("statement_payment_month_warning", warning)}
        </p>
      ))}
      <p className="flex items-start gap-2 rounded-xl border bg-muted/20 p-3 text-sm text-muted-foreground">
        <Check
          className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
          aria-hidden="true"
        />
        <span>{t("statement_import_schedule_note")}</span>
      </p>
      {groups.map((group) => {
        const currency = currencies.find((c) => c.code === group.currency);
        const nextDate = nextStatementPaymentDate(
          group.rows.filter((row) => selected.has(row.id)).at(-1)?.date || "",
        );
        const groupSelected = group.rows.some((row) => selected.has(row.id));
        const categoryMissing =
          groupSelected && !categories.some((category) => category.id === group.category);
        const categoryErrorId = `${importHintId}-category-${encodeURIComponent(group.key)}`;
        const categoryFieldId = `${categoryErrorId}-select`;
        const categoryNameId = `${categoryErrorId}-name`;
        const selectedSubscription = subscriptions.find((sub) => sub.id === group.target);
        const rename = renameFor(group);
        const nameMatches = matchingSubscriptions(group);
        const subscriptionMissing = groupSelected && needsSubscriptionChoice(group);
        const subscriptionFieldId = `${importHintId}-subscription-${encodeURIComponent(group.key)}`;
        const suggestions = statementSubscriptionSuggestions(
          group.rows[0].subscription_service || group.rows[0].merchant,
          subscriptions,
          currency?.id,
        );
        const subscriptionOptions = [
          ...nameMatches,
          ...suggestions,
          ...subscriptions.filter(
            (subscription) =>
              !!currency &&
              subscription.currency === currency.id &&
              subscription.record_type !== "credit",
          ),
        ].filter(
          (subscription, index, items) =>
            items.findIndex((item) => item.id === subscription.id) === index,
        );
        const optionLabel = (subscription: Subscription) => {
          const cycle =
            subscription.expand?.cycle ?? cycles.find((item) => item.id === subscription.cycle);
          const method = paymentMethods.find((item) => item.id === subscription.payment_method);
          return [
            subscription.name,
            formatCurrency(subscription.price, group.currency, {}),
            cycle && `${subscription.frequency > 1 ? `${subscription.frequency} × ` : ""}${t(CYCLE_NAME_KEYS[cycle.name] || cycle.name)}`,
            t(subscription.inactive ? "inactive" : "active"),
            subscription.next_payment && `${t("next_payment")}: ${displayDateInput(subscription.next_payment.slice(0, 10))}`,
            method?.name,
            subscription.expand?.payer?.name,
          ]
            .filter(Boolean)
            .join(" · ");
        };
        const groupLogo = selectedSubscription ?? { name: group.name, url: "" };
        const selectedByDate = new Map<string, ReviewTransaction[]>();
        for (const row of group.rows) {
          if (!selected.has(row.id)) continue;
          const day = selectedByDate.get(row.date) || [];
          day.push(row);
          selectedByDate.set(row.date, day);
        }
        const combinableDays = group.membershipGroup ? [] : [...selectedByDate].filter(([, items]) => items.length > 1);
        const membershipMonths = new Map(comparisonsFor(group).map((entry) => [entry.period, entry]));
        const formatAmount = (amount: number) => formatCurrency(amount, group.currency, {});
        return (
          <section
            key={group.key}
            ref={(node) => {
              if (node) groupRefs.current.set(group.key, node);
              else groupRefs.current.delete(group.key);
            }}
            className={cn("space-y-3 rounded-2xl border p-4", subscriptionMissing && "border-amber-500/60")}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex min-w-0 items-center gap-2 font-semibold">
                <span
                  aria-hidden="true"
                  className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-background"
                >
                  <SubscriptionLogo sub={groupLogo} className="h-full w-full object-contain p-1" />
                </span>
                <span className="break-words">{group.name.trim() || group.rows[0].subscription_service || group.rows[0].merchant}</span>
              </h3>
              {(group.rows.length > 1 || group.splitFrom) && !group.membershipGroup && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => changeGrouping(group, selectedSubscription)}
                >
                  {t(group.splitFrom ? "statement_import_regroup" : "statement_import_split")}
                </Button>
              )}
              <span className="text-xs text-muted-foreground">{group.currency}</span>
            </div>
            {group.membershipGroup && (
              <p className="text-xs text-muted-foreground">{t("statement_memberships_help")}</p>
            )}
            {group.membershipGroup && priorMemberships.some((row) =>
              row.currency === group.currency && membershipMonths.has(row.date.slice(0, 7)),
            ) && (
              <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
                {t("statement_prior_partial_membership")}
              </p>
            )}
            <div className={cn("space-y-2", group.membershipGroup && "max-h-96 overflow-y-auto pr-1")}>
              {group.rows.map((row, rowIndex) => {
                const conflict = conflicts.find((item) => item.transaction_id === row.id);
                const conflictHintId = `statement-conflict-${row.id}`;
                const month = row.date.slice(0, 7);
                const monthlyTotal = membershipMonths.get(month);
                return (
                  <Fragment key={row.id}>
                    {group.membershipGroup && (rowIndex === 0 || group.rows[rowIndex - 1].date.slice(0, 7) !== month) && (
                      <p className="sticky top-0 z-10 rounded-xl border bg-background p-3 text-sm font-semibold" aria-live="polite">
                        {t("statement_memberships_month", {
                          month,
                          count: monthlyTotal?.count ?? 0,
                          total: formatAmount(monthlyTotal?.total ?? 0),
                        })}
                      </p>
                    )}
                  <label
                    data-payment-conflict={!!conflict}
                    className={cn(
                      "flex items-start gap-3 rounded-xl border border-transparent p-2 text-sm",
                      conflict &&
                        "border-red-500/60 bg-red-50 dark:border-red-400/60 dark:bg-red-950/30",
                    )}
                  >
                    <span className="relative mt-1 h-4 w-4 shrink-0">
                      <input
                        type="checkbox"
                        className="peer block h-4 w-4 appearance-none rounded border border-muted-foreground bg-background checked:border-primary checked:bg-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-50"
                        checked={selected.has(row.id)}
                        disabled={busy || !eligible(row)}
                        aria-describedby={conflict ? conflictHintId : undefined}
                        onChange={(event) => {
                          setSelected((current) => {
                            const next = new Set(current);
                            if (event.target.checked) next.add(row.id);
                            else next.delete(row.id);
                            return next;
                          });
                          setConflicts((current) =>
                            current.filter((item) => item.transaction_id !== row.id),
                          );
                          setError("");
                        }}
                      />
                      <Check
                        aria-hidden="true"
                        strokeWidth={3}
                        className="pointer-events-none absolute inset-0 h-4 w-4 text-primary-foreground opacity-0 peer-checked:opacity-100 peer-disabled:text-primary-foreground/50"
                      />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block">
                        <span
                          className={cn(
                            conflict &&
                              "rounded bg-red-100 px-1 font-semibold text-red-800 dark:bg-red-500/20 dark:text-red-200",
                          )}
                        >
                          {displayDateInput(row.date)}
                        </span>{" "}
                        · {row.merchant}
                      </span>
                      {conflict && (
                        <span
                          id={conflictHintId}
                          className="mt-1 block text-xs font-medium text-red-700 dark:text-red-300"
                        >
                          {t("statement_import_conflict_row", {
                            subscription: conflict.subscription_name,
                            date: displayDateInput(conflict.date),
                          })}
                        </span>
                      )}
                      {!eligible(row) && (
                        <span className="text-xs text-muted-foreground">
                          {t("statement_import_date_range")}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {formatCurrency(row.amount, row.currency, {})}
                    </span>
                  </label>
                  </Fragment>
                );
              })}
            </div>
            {combinableDays.map(([date, items]) => {
              const combined = group.combineDates.includes(date);
              const total = items.reduce((sum, row) => sum + Math.round(row.amount * 100), 0) / 100;
              return (
                <div
                  key={date}
                  className={cn(
                    "flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/20 p-3",
                    combined && "border-primary/40 bg-primary/10",
                  )}
                >
                  <div className="min-w-0 space-y-1 text-sm">
                    <p className="font-medium">
                      {displayDateInput(date)} · {items.map((row) => formatAmount(row.amount)).join(" + ")} ={" "}
                      {formatAmount(total)}
                    </p>
                    <p aria-live="polite" className="text-xs text-muted-foreground">
                      {t(
                        combined
                          ? "statement_import_combine_enabled"
                          : "statement_import_combine_hint",
                        {
                          count: items.length,
                          total: formatAmount(total),
                        },
                      )}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant={combined ? "secondary" : "outline"}
                    size="sm"
                    disabled={busy}
                    aria-pressed={combined}
                    onClick={() =>
                      update(group.key, {
                        combineDates: combined
                          ? group.combineDates.filter((day) => day !== date)
                          : [...group.combineDates, date],
                      })
                    }
                  >
                    {t(combined ? "statement_import_uncombine" : "statement_import_combine")}
                  </Button>
                </div>
              );
            })}
            {groupSelected && (
              <fieldset disabled={busy} className="space-y-3 border-t pt-3">
                <div className="grid gap-2">
                  <Label htmlFor={subscriptionFieldId}>{t("statement_import_target")}</Label>
                  <ThemedSelect
                    id={subscriptionFieldId}
                    className={cn(selectClass, subscriptionMissing && "border-amber-500")}
                    value={group.target}
                    aria-invalid={subscriptionMissing}
                    aria-describedby={subscriptionMissing ? `${subscriptionFieldId}-warning` : undefined}
                    onChange={(event) => selectSubscription(group, event.target.value)}
                  >
                    <option value="" disabled>
                      {t("statement_import_choose_subscription")}
                    </option>
                    <option value="new">{t("statement_import_new")}</option>
                    {subscriptionOptions.map((subscription) => (
                      <option key={subscription.id} value={subscription.id}>
                        {optionLabel(subscription)}
                      </option>
                    ))}
                  </ThemedSelect>
                  {subscriptionMissing && (
                    <p id={`${subscriptionFieldId}-warning`} role="alert" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-300">
                      {t(
                        duplicateTargets.has(group.key)
                          ? "statement_import_target_duplicate"
                          : duplicateNames.has(group.key)
                          ? "statement_import_name_duplicate"
                          : nameMatches.length > 1
                          ? "statement_import_ambiguous_choice"
                          : nameMatches.length === 1
                            ? "statement_import_existing_choice"
                            : "statement_import_choose_subscription",
                        { name: group.name, currency: group.currency, count: nameMatches.length },
                      )}
                    </p>
                  )}
                </div>
                {!currency && (
                  <p role="alert" className="text-sm text-destructive">
                    {t("statement_import_currency")}
                  </p>
                )}
                {(group.target === "new" || (selectedSubscription && group.splitFrom)) && (
                    <div className={cn("grid gap-3", group.target === "new" && "sm:grid-cols-2")}>
                      <label className="grid content-start gap-1 text-sm">
                        <span>{t("statement_subscription_name")}</span>
                        <div className="relative">
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute left-1 top-1 flex h-8 w-8 items-center justify-center overflow-hidden rounded-lg border bg-background"
                          >
                            <SubscriptionLogo
                              sub={{ name: group.name, url: "" }}
                              className="h-full w-full object-contain p-1"
                            />
                          </span>
                          <Input
                            className="pl-12"
                            value={group.name}
                            required
                            aria-invalid={!group.name.trim() || subscriptionMissing}
                            maxLength={120}
                            onChange={(event) => update(group.key, { name: event.target.value, nameEdited: true })}
                          />
                        </div>
                      </label>
                      {group.target === "new" && <label className="grid content-start gap-1 text-sm">
                        <span>{t("statement_import_cycle")}</span>
                        <ThemedSelect
                          className={selectClass}
                          value={group.cycle}
                          onChange={(event) => update(group.key, { cycle: event.target.value })}
                        >
                          {cycleOptions.map((c) => (
                            <option key={c.id} value={c.id}>
                              {t(CYCLE_NAME_KEYS[c.name])}
                            </option>
                          ))}
                        </ThemedSelect>
                      </label>}
                    </div>
                )}
                {selectedSubscription && (
                  <p className="text-xs text-muted-foreground">
                    {!!rename && !subscriptionMissing ? <span className="mb-1 block font-medium text-foreground">
                      {t("statement_import_changes", { name: selectedSubscription.name, newName: rename })}
                    </span> : <span className="font-medium text-foreground">{selectedSubscription.name}.{" "}</span>}
                    {t(group.membershipGroup ? "statement_memberships_existing_note" : "statement_import_existing_note")}
                  </p>
                )}
                {group.membershipGroup && !subscriptionMissing && comparisonsFor(group).map((comparison) => (
                  <MembershipAmountReview key={comparison.period} comparison={comparison} currency={group.currency}
                    id={`${subscriptionFieldId}-amount-${comparison.period}`}
                    onChange={(draft) => update(group.key, { membershipAmounts: { ...group.membershipAmounts, [comparison.period]: draft } })} />
                ))}
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="grid content-start gap-1 text-sm">
                    <div className="flex min-h-6 items-center justify-between gap-2">
                      <Label htmlFor={categoryFieldId}>{t("category")} *</Label>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 gap-1 px-1 text-xs"
                        aria-expanded={categoryEditor?.groupKey === group.key}
                        onClick={() =>
                          setCategoryEditor({ groupKey: group.key, name: "", error: "" })
                        }
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        {t("statement_import_add_category")}
                      </Button>
                    </div>
                    <ThemedSelect
                      id={categoryFieldId}
                      aria-label={t("category")}
                      required
                      aria-invalid={categoryMissing}
                      aria-describedby={categoryMissing ? categoryErrorId : undefined}
                      className={cn(selectClass, categoryMissing && "border-destructive")}
                      value={group.category}
                      onChange={(event) => update(group.key, { category: event.target.value })}
                    >
                      <option value="" hidden disabled />
                      {categories.map((category) => (
                        <option key={category.id} value={category.id}>
                          {categoryLabel(category, t)}
                        </option>
                      ))}
                    </ThemedSelect>
                    {categoryMissing && (
                      <span id={categoryErrorId} className="text-xs text-destructive">
                        {t("category_required")}
                      </span>
                    )}
                    {categoryEditor?.groupKey === group.key && (
                      <form
                        className="mt-1 space-y-2 rounded-xl border bg-muted/20 p-3"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void createCategory();
                        }}
                      >
                        <Label htmlFor={categoryNameId}>
                          {t("statement_import_category_name")}
                        </Label>
                        <Input
                          id={categoryNameId}
                          autoFocus
                          maxLength={120}
                          value={categoryEditor.name}
                          placeholder={t("category_name_placeholder")}
                          aria-invalid={!!categoryEditor.error}
                          aria-describedby={
                            categoryEditor.error ? `${categoryNameId}-error` : undefined
                          }
                          onChange={(event) =>
                            setCategoryEditor({
                              ...categoryEditor,
                              name: event.target.value,
                              error: "",
                            })
                          }
                        />
                        {categoryEditor.error && (
                          <p
                            id={`${categoryNameId}-error`}
                            role="alert"
                            className="text-xs text-destructive"
                          >
                            {categoryEditor.error}
                          </p>
                        )}
                        <div className="flex flex-wrap justify-end gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              categoryFocusKey.current = group.key;
                              setCategoryEditor(null);
                            }}
                          >
                            {t("cancel")}
                          </Button>
                          <Button
                            type="submit"
                            size="sm"
                            disabled={!categoryEditor.name.trim() || busy}
                          >
                            {busy && (
                              <Loader2
                                className="mr-1 h-3.5 w-3.5 animate-spin"
                                aria-hidden="true"
                              />
                            )}
                            {t(busy ? "saving" : "add")}
                          </Button>
                        </div>
                      </form>
                    )}
                  </div>
                  <label className="grid content-start gap-1 text-sm">
                    <span className="flex min-h-6 items-center">{t("payment_method")}</span>
                    <ThemedSelect
                      aria-label={t("payment_method")}
                      className={selectClass}
                      value={group.payment_method}
                      onChange={(event) =>
                        update(group.key, { payment_method: event.target.value })
                      }
                    >
                      <option value="" hidden />
                      {paymentMethods.map((method) => (
                        <option key={method.id} value={method.id}>
                          {method.name}
                        </option>
                      ))}
                    </ThemedSelect>
                  </label>
                </div>
                {!!group.target && !group.membershipGroup && (
                  <StatementHistory
                    key={`${group.key}:${group.target}`}
                    group={group}
                    selected={selected}
                    subscription={selectedSubscription}
                    currency={currency}
                    cycles={cycles}
                    disabled={busy}
                    onChange={onHistoryChange}
                  />
                )}
                {group.target === "new" && (
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-primary"
                      checked={group.active}
                      onChange={(event) => update(group.key, { active: event.target.checked })}
                    />
                    {t("statement_import_active")}
                  </label>
                )}
                {!!group.target && (group.target === "new" ? group.active : !group.membershipGroup) && (
                  <>
                    <label className="grid max-w-xs gap-1 text-sm">
                      <span>{t("statement_import_next")}</span>
                      <output className="flex h-10 items-center rounded-xl border bg-muted/20 px-3">
                        {nextDate && (
                          <time dateTime={nextDate}>
                            {new Intl.DateTimeFormat(i18n.language.replace("_", "-"), {
                              day: "numeric",
                              month: "long",
                              year: "numeric",
                            }).format(new Date(`${nextDate}T12:00:00`))}
                          </time>
                        )}
                      </output>
                    </label>
                    <p className="text-xs text-muted-foreground">
                      {t("statement_import_next_month")}
                    </p>
                  </>
                )}
              </fieldset>
            )}
          </section>
        );
      })}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {!canImport && selected.size > 0 && (
        <div id={importHintId} role="status" className="space-y-2 text-sm text-destructive">
          {membershipNeedsReview.map((group) => (
            <button key={group.key} type="button" className="block text-left underline underline-offset-4" onClick={() => {
              const comparison = comparisonsFor(group).find((item) => item.required && !item.confirmed);
              const field = document.getElementById(`${importHintId}-subscription-${encodeURIComponent(group.key)}-amount-${comparison?.period}`);
              field?.scrollIntoView({ block: "center", behavior: "smooth" });
              field?.querySelector<HTMLElement>("input")?.focus({ preventScroll: true });
            }}>{group.name}: {t("statement_import_membership_amount")}</button>
          ))}
          {subscriptionNeedsReview.map((group) => (
            <button
              key={group.key}
              type="button"
              className="block rounded-sm text-left underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => {
                const field = document.getElementById(`${importHintId}-subscription-${encodeURIComponent(group.key)}`);
                field?.scrollIntoView({ block: "center", behavior: "smooth" });
                field?.focus({ preventScroll: true });
              }}
            >
              {group.name} ({group.currency}): {t("statement_import_choose_subscription")}
            </button>
          ))}
          {categoryNeedsReview.map((group) => (
            <p key={group.key}>
              {group.name}: {t("category_required")}
            </p>
          ))}
          {historyNeedsReview.length
            ? historyNeedsReview.map((group) => (
                <button
                  key={group.key}
                  type="button"
                  className="block text-left underline underline-offset-4 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => {
                    focusStatementHistory(groupRefs.current.get(group.key));
                  }}
                >
                  {group.name}: {t("backfill_confirm_required")}
                </button>
              ))
            : !categoryNeedsReview.length && !subscriptionNeedsReview.length && !membershipNeedsReview.length && <p>{t("statement_import_invalid")}</p>}
        </div>
      )}
      <div className="flex flex-wrap justify-end gap-2 border-t pt-4">
        <Button variant="outline" disabled={busy} onClick={onClose}>
          {t("cancel")}
        </Button>
        <Button
          disabled={busy || !canImport}
          className="disabled:bg-muted disabled:text-muted-foreground disabled:shadow-none"
          aria-describedby={!canImport && selected.size > 0 ? importHintId : undefined}
          onClick={() => void transfer()}
        >
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {t("statement_import_submit", { count: selected.size })}
        </Button>
      </div>
    </div>
  );
}

export function focusStatementHistory(section?: HTMLElement) {
  const target =
    section?.querySelector<HTMLElement>("[data-backfill-confirmation]:not(:disabled)") ??
    section?.querySelector<HTMLElement>('[role="switch"]');
  target?.scrollIntoView({ block: "center", behavior: "smooth" });
  target?.focus({ preventScroll: true });
}
