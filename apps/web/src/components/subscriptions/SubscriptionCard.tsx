import { Portal as TooltipPortal } from "@radix-ui/react-tooltip";
import {
  ArrowLeftRight,
  Calendar,
  CalendarCheck,
  CheckCheck,
  Copy,
  Edit,
  ExternalLink,
  History,
  Hourglass,
  RefreshCw,
  Repeat2,
  Share2,
  Trash2,
} from "lucide-react";
import { type CSSProperties, useState } from "react";
import { useTranslation } from "react-i18next";

import { PaymentMethodIcon } from "@/components/PaymentMethodIcon";
import { SubscriptionLogo } from "@/components/SubscriptionLogo";
import { SubscriptionNotRenewedButton } from "@/components/subscriptions/SubscriptionNotRenewedButton";
import { SubscriptionSourceBadge } from "@/components/subscriptions/SubscriptionSourceBadge";
import type {
  SubscriptionAutomationSetting,
  SubscriptionPriceDisplay,
} from "@/components/subscriptions/subscriptionsPage.types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useLocalToday } from "@/hooks/useLocalToday";
import { localToday } from "@/lib/backfillPayments";
import { formatBillingPeriod } from "@/lib/billingPeriods";
import { categoryLabel } from "@/lib/categoryLabel";
import type { QuickPaymentActions } from "@/lib/quickPayment";
import { isCredit } from "@/lib/recordTypes";
import { billingPauseOn, nextUnpausedBillingDate } from "@/lib/subscriptionPauses";
import { automaticStartDate } from "@/lib/subscriptionStartDate";
import { isTrialDate, nonRenewingTrialEnd, subscriptionAmount } from "@/lib/subscriptionTrial";
import {
  cn,
  daysUntil,
  formatDate,
  formatPrice,
  subscriptionProgress,
  toMainCurrency,
  toMonthly,
} from "@/lib/utils";
import type { Currency, Subscription } from "@/types";

interface EditableSubscriptionActions {
  onEdit: () => void;
  onClone: () => void;
  onRenew: () => void;
  onHistory: () => void;
  onDelete: () => void;
}

interface SubscriptionActionsProps extends Partial<EditableSubscriptionActions> {
  quickPayments?: QuickPaymentActions;
  onSharedEdit?: () => void;
  readOnly?: boolean;
  onShare?: () => void;
  sub: Subscription;
  className?: string;
  priceDisplay: SubscriptionPriceDisplay;
  onPriceDisplayChange: (value: SubscriptionPriceDisplay) => void;
  renewPending?: boolean;
  renewDisabled?: boolean;
  onToggleAutomation?: (setting: SubscriptionAutomationSetting) => void;
  automationDisabled?: boolean;
  automationPendingSetting?: SubscriptionAutomationSetting;
  showAutoMarkPaid?: boolean;
}

function SubscriptionActions({
  quickPayments,
  onSharedEdit,
  readOnly,
  onShare,
  sub,
  className,
  priceDisplay,
  onPriceDisplayChange,
  onEdit,
  onClone,
  onRenew,
  renewPending,
  renewDisabled,
  onHistory,
  onDelete,
  onToggleAutomation,
  automationDisabled,
  automationPendingSetting,
  showAutoMarkPaid,
}: SubscriptionActionsProps) {
  const { t } = useTranslation();
  const credit = isCredit(sub);
  const cycleName = sub.expand?.cycle?.name ?? "Monthly";
  const savedPeriod =
    (sub.frequency || 1) === 1
      ? cycleName === "Monthly"
        ? "monthly"
        : cycleName === "Yearly"
          ? "yearly"
          : null
      : null;
  const displayedPeriod = priceDisplay === "billing" ? savedPeriod : priceDisplay;
  const nextPeriod =
    savedPeriod === null && priceDisplay === "yearly"
      ? "billing"
      : displayedPeriod === "monthly"
        ? "yearly"
        : "monthly";
  const priceActionLabel = t(
    nextPeriod === "billing"
      ? "show_billing_period"
      : nextPeriod === "monthly"
        ? "show_monthly"
        : "show_yearly",
  );
  const changePeriod = (period: SubscriptionPriceDisplay) =>
    onPriceDisplayChange(period === savedPeriod ? "billing" : period);
  const finiteSchedule = (sub.payment_limit ?? 0) > 0 || !!sub.end_date;
  const automationButton = (setting: SubscriptionAutomationSetting) => {
    const enabled =
      setting === "auto_renew" ? !sub.inactive && sub.auto_renew : !!sub.auto_mark_paid;
    const fixedRenewal = setting === "auto_renew" && finiteSchedule && !sub.inactive;
    const disabled =
      sub.inactive || automationDisabled || (setting === "auto_renew" && fixedRenewal);
    const Icon = setting === "auto_renew" ? Repeat2 : CalendarCheck;
    const pending = automationPendingSetting === setting;
    return (
      <TooltipProvider delayDuration={250} key={setting}>
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className={cn(
                  "h-7 w-7 rounded-full text-muted-foreground",
                  automationDisabled && !pending && !sub.inactive && "disabled:opacity-100",
                  enabled &&
                    "bg-green-500/15 text-green-700 hover:bg-green-500/25 hover:text-green-700 dark:text-green-400 dark:hover:text-green-400",
                )}
                aria-label={t(setting)}
                aria-pressed={enabled}
                aria-busy={pending}
                disabled={disabled}
                onClick={() => onToggleAutomation?.(setting)}
              >
                <Icon className="h-3.5 w-3.5" />
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipPortal>
            <TooltipContent side="top" sideOffset={8} className="max-w-60 text-center text-xs">
              {t(setting)}
              {fixedRenewal && <p className="mt-1">{t("finite_auto_renew_hint")}</p>}
            </TooltipContent>
          </TooltipPortal>
        </Tooltip>
      </TooltipProvider>
    );
  };

  if (readOnly)
    return (
      <div className="flex items-center gap-2">
        <Badge variant="secondary">
          {t(onSharedEdit ? "sharing_can_edit" : "sharing_read_only")}
        </Badge>
        {onSharedEdit && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7 rounded-full text-muted-foreground"
            onClick={onSharedEdit}
            aria-label={t("edit")}
            title={t("edit")}
          >
            <Edit className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>
    );

  return (
    <div
      className={cn(
        "flex max-w-full flex-wrap items-center justify-end gap-1 rounded-2xl border bg-background/80 p-1 shadow-sm backdrop-blur transition-opacity sm:rounded-full",
        className,
      )}
    >
      {quickPayments?.canPay(sub) && (
        <Button type="button" variant="ghost" size="icon" className="h-7 w-7 rounded-full text-green-700 dark:text-green-400"
          aria-label={t("quick_payment_button", { name: sub.name })} title={t("mark_as_paid")}
          onClick={() => quickPayments.select(sub)}>
          <CheckCheck className="h-3.5 w-3.5" />
        </Button>
      )}
      <SubscriptionNotRenewedButton subscription={sub} actions={quickPayments?.notRenewed} compact />
      {!credit && onToggleAutomation && (
        <>
          {cycleName !== "One-Time" && automationButton("auto_renew")}
          {showAutoMarkPaid && automationButton("auto_mark_paid")}
          {(cycleName !== "One-Time" || showAutoMarkPaid) && (
            <Separator orientation="vertical" className="mx-1 h-4" aria-hidden="true" />
          )}
        </>
      )}
      {!credit && sub.expand?.cycle?.name !== "One-Time" && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={cn(
            "h-7 w-7 rounded-full text-muted-foreground",
            priceDisplay !== "billing" && "bg-primary/10 text-primary",
          )}
          aria-label={priceActionLabel}
          title={priceActionLabel}
          disabled={sub.inactive}
          onClick={() => changePeriod(nextPeriod)}
        >
          <ArrowLeftRight className="h-3.5 w-3.5" />
        </Button>
      )}
      {sub.url && (
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 rounded-full text-muted-foreground"
          onClick={() => window.open(sub.url, "_blank")}
          title={t("open_url")}
          disabled={sub.inactive}
        >
          <ExternalLink className="h-3.5 w-3.5" />
        </Button>
      )}
      {onShare && (
        <Button
          variant="ghost"
          size="icon"
          className={cn(
            "h-7 w-7 rounded-full text-muted-foreground",
            sub.is_shared &&
              "bg-green-500/15 text-green-700 hover:bg-green-500/25 hover:text-green-700 dark:text-green-400 dark:hover:text-green-400",
          )}
          onClick={onShare}
          title={t("sharing_share")}
          aria-label={t("sharing_share")}
          aria-pressed={!!sub.is_shared}
        >
          <Share2 className="h-3.5 w-3.5" />
        </Button>
      )}
      <Button
        variant="ghost"
        size="icon"
        className="h-7 w-7 rounded-full text-muted-foreground"
        onClick={onEdit}
        title={t("edit")}
      >
        <Edit className="h-3.5 w-3.5" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="h-7 w-7 rounded-full text-muted-foreground"
        onClick={onClone}
        title={t("clone")}
        disabled={sub.inactive}
      >
        <Copy className="h-3.5 w-3.5" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="h-7 w-7 rounded-full text-muted-foreground"
        onClick={onHistory}
        title={t("history")}
        disabled={sub.inactive}
      >
        <History className="h-3.5 w-3.5" />
      </Button>
      {!sub.inactive && !credit && (
        <TooltipProvider delayDuration={250}>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className={cn(
                  "h-7 w-7 rounded-full text-muted-foreground",
                  !renewPending && "disabled:opacity-100",
                )}
                onClick={onRenew}
                disabled={renewDisabled || renewPending}
                aria-label={t("renew")}
                aria-busy={!!renewPending}
              >
                <RefreshCw className={cn("h-3.5 w-3.5", renewPending && "animate-spin")} />
              </Button>
            </TooltipTrigger>
            <TooltipPortal>
              <TooltipContent side="top" sideOffset={8} className="max-w-60 text-center text-xs">
                {t("renew_tooltip")}
              </TooltipContent>
            </TooltipPortal>
          </Tooltip>
        </TooltipProvider>
      )}
      <Button
        variant="ghost"
        size="icon"
        className="h-7 w-7 rounded-full text-muted-foreground"
        onClick={onDelete}
        title={t("delete")}
      >
        <Trash2 className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}


export function SubscriptionCard({
  quickPayments,
  onSharedEdit,
  readOnly,
  onShare,
  sub,
  mainCurrency,
  currencies,
  convertCurrency,
  showCurrencyCode = false,
  priceDisplay: controlledPriceDisplay,
  onPriceDisplayChange,
  showProgress,
  onEdit,
  onClone,
  onRenew,
  renewPending,
  renewDisabled,
  onHistory,
  onDelete,
  layout = "grid",
  onToggleActive,
  statusPending = false,
  statusDisabled = false,
  onToggleAutomation,
  automationDisabled = false,
  automationPendingSetting,
  showAutoMarkPaid = true,
}: {
  quickPayments?: QuickPaymentActions;
  onSharedEdit?: () => void;
  readOnly?: boolean;
  onShare?: () => void;
  sub: Subscription;
  mainCurrency?: Currency;
  convertCurrency?: boolean;
  showCurrencyCode?: boolean;
  currencies?: Currency[];
  priceDisplay?: SubscriptionPriceDisplay;
  onPriceDisplayChange?: (value: SubscriptionPriceDisplay) => void;
  showProgress?: boolean;
  renewPending?: boolean;
  renewDisabled?: boolean;
  layout?: "grid" | "list";
  onToggleActive?: () => void;
  statusPending?: boolean;
  statusDisabled?: boolean;
  onToggleAutomation?: (setting: SubscriptionAutomationSetting) => void;
  automationDisabled?: boolean;
  automationPendingSetting?: SubscriptionAutomationSetting;
  showAutoMarkPaid?: boolean;
} & (({ readOnly: true } & Partial<EditableSubscriptionActions>) | ({ readOnly?: false } & EditableSubscriptionActions))) {
  const { t } = useTranslation();
  const [localPriceDisplay, setLocalPriceDisplay] = useState<SubscriptionPriceDisplay>("billing");
  const priceDisplay = controlledPriceDisplay ?? localPriceDisplay;
  const changePriceDisplay = onPriceDisplayChange ?? setLocalPriceDisplay;
  const currency = currencies?.find((entry) => entry.id === sub.currency) ?? sub.expand?.currency;
  const cycleName = sub.expand?.cycle?.name ?? "Monthly";
  const periodLabel = formatBillingPeriod(t, cycleName, sub.frequency || 1);
  const category = sub.expand?.category;
  const payer = sub.expand?.payer;
  const payerLabel = payer?.name.trim().replace(/\s+(\S)\S*$/u, " $1.");
  const paymentMethod = sub.inactive ? undefined : sub.expand?.payment_method;
  const credit = isCredit(sub);

  const shouldConvert = !!(
    convertCurrency &&
    mainCurrency &&
    currency &&
    !currency.is_main &&
    Number.isFinite(currency.rate) &&
    currency.rate > 0
  );
  const recurring = !credit && cycleName !== "One-Time";
  const normalizePeriod = recurring && priceDisplay !== "billing";
  const currentPrice = subscriptionAmount(sub);
  const nextPriceChange = sub.price_changes?.filter((change) => change.effective_date > localToday())
    .sort((a, b) => a.effective_date.localeCompare(b.effective_date))[0];
  const scheduledPriceDetails = nextPriceChange
    ? t("price_changes_upcoming", {
        amount: formatPrice(nextPriceChange.price, currency?.symbol || "", {
          currencyCode: currency?.code,
          showCurrencyCode,
        }),
        date: formatDate(nextPriceChange.effective_date),
      })
    : null;
  const rawPrice = normalizePeriod
    ? toMonthly(currentPrice, cycleName, sub.frequency || 1) * (priceDisplay === "yearly" ? 12 : 1)
    : currentPrice;
  const displayPeriod = !recurring
    ? t("one_time")
    : normalizePeriod
      ? t(priceDisplay === "yearly" ? "yearly" : "monthly")
      : periodLabel;
  const price = shouldConvert ? toMainCurrency(rawPrice, currency) : rawPrice;
  const displayCurrency = shouldConvert ? mainCurrency : currency;
  const symbol = displayCurrency?.symbol ?? "$";
  const formattedPrice = `${credit ? "+" : ""}${formatPrice(price, symbol, {
    currencyCode: displayCurrency?.code,
    showCurrencyCode,
  })}`;
  const priceInfo = [
    {
      key: "subscription_ends",
      icon: Hourglass,
      detail: !credit && sub.end_date
        ? t(sub.inactive ? "ended_on" : "ends_on", { date: formatDate(sub.end_date) })
        : null,
    },
    { key: "price_changes_title", icon: RefreshCw, detail: scheduledPriceDetails },
  ].map(({ key, icon: Icon, detail }) => {
    if (!detail) return null;
    const label = t(key);
    return (
      <Popover key={key}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="relative inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground before:absolute before:-inset-0.5 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            title={label}
            aria-label={label}
          >
            <Icon aria-hidden="true" className="h-3.5 w-3.5" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          aria-label={label}
          className="max-w-60 px-3 py-2 text-sm [overflow-wrap:anywhere]"
        >
          {detail}
        </PopoverContent>
      </Popover>
    );
  });
  const today = useLocalToday();
  const inTrial = isTrialDate(sub, today);
  const periodRow = (
    <p className={cn(
      "flex flex-wrap items-center gap-1.5 font-medium uppercase tracking-wider text-muted-foreground",
      layout === "list" ? "text-[10px] sm:justify-end" : "justify-end text-xs",
    )}>
      {inTrial && (
        <Badge variant="secondary" className="min-h-4 px-1.5 py-0 text-[10px] normal-case leading-none tracking-normal">
          {t("trial_period")}
        </Badge>
      )}
      {displayPeriod}
    </p>
  );
  const showOriginalPrice =
    shouldConvert ||
    (normalizePeriod &&
      (cycleName !== (priceDisplay === "yearly" ? "Yearly" : "Monthly") ||
        (sub.frequency || 1) !== 1));
  const originalPriceDetails = showOriginalPrice ? (
    <p className="mt-1 truncate text-xs tabular-nums text-muted-foreground">
      {formatPrice(currentPrice, currency?.symbol ?? symbol, {
        currencyCode: currency?.code,
        showCurrencyCode,
      })}
      {" / "}
      {credit ? t("one_time") : periodLabel}
    </p>
  ) : null;
  const currentPause = billingPauseOn(sub, today);
  const pauseBadge = currentPause && !sub.inactive ? <Badge variant="secondary">{t("billing_pauses_until", { date: formatDate(currentPause.to) })}</Badge> : null;
  const trialEnd = inTrial && !sub.inactive ? nonRenewingTrialEnd(sub, cycleName) : "";
  const periodEnd = trialEnd || nextUnpausedBillingDate(sub, cycleName);
  const dateLabel = t(trialEnd ? "trial_end_date" : credit ? "received_on" : "next_payment");
  const progressLabel = t(trialEnd ? "trial_period" : "billing_cycle");
  const days = periodEnd ? daysUntil(periodEnd) : 0;
  const periodStart = trialEnd
    ? sub.trial_start_date?.slice(0, 10) ?? ""
    : automaticStartDate(periodEnd, cycleName, sub.frequency || 1, sub.billing_calendar);
  const progress = showProgress ? subscriptionProgress(periodStart, periodEnd) : 0;
  const remainingLabel =
    days > 0
      ? t("billing_days_remaining", { count: days })
      : days === 0
        ? t("today")
        : t("billing_days_overdue", { count: Math.abs(days) });
  const statusToggle =
    onToggleActive && !readOnly ? (
      <Switch
        type="button"
        className={cn("shadow-sm", !statusPending && "disabled:opacity-100")}
        checked={!sub.inactive && !currentPause}
        onCheckedChange={onToggleActive}
        disabled={statusDisabled || statusPending || !!currentPause}
        aria-label={`${sub.name}: ${t("active")}`}
        aria-busy={statusPending}
        title={currentPause ? t("billing_pauses_until", { date: formatDate(currentPause.to) }) : t(sub.inactive ? "subscription_activate" : "subscription_deactivate")}
      />
    ) : null;

  if (layout === "list") {
    return (
      <div
        className={cn(
          "group relative flex min-w-0 flex-col gap-3 rounded-xl border bg-card/60 p-3 backdrop-blur-sm transition-colors xl:flex-row xl:items-center",
          sub.inactive && "bg-muted/40 text-muted-foreground",
        )}
      >
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-background font-bold shadow-sm">
            <SubscriptionLogo
              sub={sub}
              className={cn(
                "h-full w-full object-contain p-1 transition-[filter,opacity] duration-200",
                sub.inactive && "grayscale opacity-60",
              )}
            />
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="truncate font-semibold" title={sub.name}>{sub.name}</h3>
              {credit ? (
                <Badge className="shrink-0 bg-green-500/15 text-green-700 dark:text-green-400">
                  {t("credit_income")}
                </Badge>
              ) : null}
              {pauseBadge}
              {sub.inactive ? (
                <span className="shrink-0 rounded-md border bg-muted px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  {t("inactive_label")}
                </span>
              ) : null}
            </div>
            <p className="truncate text-xs text-muted-foreground">
              {category ? categoryLabel(category, t) : t("category")}
            </p>
            {sub.statement_imported && sub.inactive && (
              <div className="mt-1">
                <SubscriptionSourceBadge source="statement" />
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 xl:contents">
          <div className="flex shrink-0 items-start gap-5">
            <div className="min-w-[7rem] text-left sm:text-right">
              <p
                className={cn(
                  "flex items-center gap-1 whitespace-nowrap font-mono font-bold tracking-tight sm:justify-end",
                  sub.inactive
                    ? "text-muted-foreground"
                    : credit && "text-green-600 dark:text-green-400",
                )}
              >
                {priceInfo}
                {formattedPrice}
              </p>
              {periodRow}
              {originalPriceDetails}
            </div>
            {statusToggle && <div className="shrink-0 pt-0.5">{statusToggle}</div>}
          </div>

          <div className="hidden min-w-[8.5rem] text-sm md:block">
            {periodEnd && !sub.inactive ? (
              <>
                <p className="text-xs text-muted-foreground">{dateLabel}</p>
                <p className="font-medium">{formatDate(periodEnd)}</p>
              </>
            ) : null}
          </div>

          <div className="hidden min-w-[7rem] items-center gap-2 text-xs text-muted-foreground lg:flex">
            {paymentMethod ? <PaymentMethodIcon method={paymentMethod} /> : null}
            {payer ? (
              <span
                className="truncate font-medium text-foreground/80"
                title={payer.name}
                aria-label={payer.name}
              >
                {payerLabel}
              </span>
            ) : null}
          </div>

          <SubscriptionActions

            quickPayments={quickPayments}
            onSharedEdit={onSharedEdit}
            readOnly={readOnly}
            onShare={onShare}
            onToggleAutomation={onToggleAutomation}
            automationDisabled={automationDisabled}
            automationPendingSetting={automationPendingSetting}
            showAutoMarkPaid={showAutoMarkPaid}
            sub={sub}
            priceDisplay={priceDisplay}
            onPriceDisplayChange={changePriceDisplay}
            className="shrink-0"
            onEdit={onEdit}
            onClone={onClone}
            onRenew={onRenew}
            renewPending={renewPending}
            renewDisabled={renewDisabled}
            onHistory={onHistory}
            onDelete={onDelete}
          />
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "group relative rounded-2xl border bg-card/60 backdrop-blur-sm p-4 transition-all duration-300 flex flex-col justify-between overflow-hidden",
        sub.inactive && "bg-muted/40 text-muted-foreground",
      )}
    >
      <div className="mb-3 flex flex-wrap items-start gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-1 basis-32 items-center gap-2.5">
          <div className="h-10 w-10 shrink-0 rounded-xl overflow-hidden bg-background shadow-sm border flex items-center justify-center text-xl font-bold">
            <SubscriptionLogo
              sub={sub}
              className={cn(
                "h-full w-full object-contain p-1 transition-[filter,opacity] duration-200",
                sub.inactive && "grayscale opacity-60",
              )}
            />
          </div>
          <div className="min-w-0 flex-1">
            <h3
              title={sub.name}
              className={cn(
                "line-clamp-2 font-bold text-lg leading-tight [overflow-wrap:anywhere] transition-colors",
                sub.inactive ? "text-muted-foreground" : "",
              )}
            >
              {sub.name}
            </h3>
            {sub.statement_imported && sub.inactive && (
              <div className="my-1">
                <SubscriptionSourceBadge source="statement" />
              </div>
            )}
            {credit && (
              <Badge className="mr-2 mt-1 bg-green-500/15 text-green-700 dark:text-green-400">
                {t("credit_income")}
              </Badge>
            )}
            {category && (
              <span className="text-xs font-medium text-muted-foreground mr-2">
                {categoryLabel(category, t)}
              </span>
            )}
            {pauseBadge}
            {sub.inactive && (
              <span className="text-[10px] uppercase font-bold tracking-wider rounded-md border bg-muted text-muted-foreground px-1.5 py-0.5">
                {t("inactive_label")}
              </span>
            )}
          </div>
        </div>

        <div className="ml-auto flex max-w-full items-start gap-5">
          <div className="min-w-0 text-right">
            <p
              className={cn(
                "flex flex-wrap items-center justify-end gap-1 font-mono text-xl font-extrabold tracking-tight [overflow-wrap:anywhere]",
                sub.inactive
                  ? "text-muted-foreground"
                  : credit
                    ? "text-green-600 dark:text-green-400"
                    : "text-foreground",
              )}
            >
              {priceInfo}
              {formattedPrice}
            </p>
            {periodRow}
          </div>
          {statusToggle && <div className="shrink-0 pt-0.5">{statusToggle}</div>}
        </div>
      </div>

      <div className="space-y-3">
        {periodEnd && !sub.inactive && (
          <div className="flex items-center justify-between text-sm bg-background/50 border rounded-xl px-3 py-2">
            <span className="text-muted-foreground flex items-center gap-1.5">
              <Calendar className="w-4 h-4" /> {dateLabel}
            </span>
            <div className="font-medium text-foreground">{formatDate(periodEnd)}</div>
          </div>
        )}

        {!credit && (sub.payment_limit ?? 0) > 0 && (
          <div className="flex items-center gap-1.5 px-1 text-xs font-medium text-muted-foreground">
            <Hourglass className="h-3.5 w-3.5" />
            {t("payments_progress", {
              completed: sub.payments_completed ?? 0,
              total: sub.payment_limit,
            })}
          </div>
        )}

        {showProgress && !credit && !!periodStart && !sub.inactive && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[10px] font-medium text-muted-foreground uppercase tracking-wider px-1">
              <span>
                {progressLabel} <span aria-hidden="true">→</span>
              </span>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5",
                  days <= 3
                    ? "bg-orange-500/10 text-orange-600 font-bold"
                    : "bg-primary/10 text-primary font-semibold",
                )}
              >
                {remainingLabel}
              </span>
            </div>
            <Progress
              value={progress}
              aria-label={progressLabel}
              aria-valuetext={remainingLabel}
              title={trialEnd ? t("ends_on", { date: formatDate(trialEnd) }) : t("billing_progress_hint")}
              className="subscription-billing-progress h-2 rounded-full bg-accent"
              style={{ "--billing-progress": `${progress}%` } as CSSProperties}
            />
          </div>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-5">
        <div className="flex min-w-0 basis-24 flex-1 items-center gap-2 text-xs text-muted-foreground">
          {paymentMethod && <PaymentMethodIcon method={paymentMethod} />}
          <div className="min-w-0">
            {payer && (
              <span
                className="block truncate font-medium text-foreground/80"
                title={payer.name}
                aria-label={payer.name}
              >
                {payerLabel}
              </span>
            )}
            {originalPriceDetails}
          </div>
        </div>

        <SubscriptionActions

          quickPayments={quickPayments}
          onSharedEdit={onSharedEdit}
          readOnly={readOnly}
          onShare={onShare}
          onToggleAutomation={onToggleAutomation}
          automationDisabled={automationDisabled}
          automationPendingSetting={automationPendingSetting}
          showAutoMarkPaid={showAutoMarkPaid}
          sub={sub}
          priceDisplay={priceDisplay}
          onPriceDisplayChange={changePriceDisplay}
          className="ml-auto shrink-0"
          onEdit={onEdit}
          onClone={onClone}
          onRenew={onRenew}
          renewPending={renewPending}
          renewDisabled={renewDisabled}
          onHistory={onHistory}
          onDelete={onDelete}
        />
      </div>
    </div>
  );
}
