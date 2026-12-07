import { Search } from "lucide-react";
import { Fragment, useState } from "react";
import { useTranslation } from "react-i18next";

import { SubscriptionCard } from "@/components/subscriptions/SubscriptionCard";
import type {
  SubscriptionAutomationSetting,
  SubscriptionPriceDisplay,
} from "@/components/subscriptions/subscriptionsPage.types";
import { Separator } from "@/components/ui/separator";
import { type CreditCard, creditCardLabel } from "@/lib/creditCards";
import type { QuickPaymentActions } from "@/lib/quickPayment";
import { cn } from "@/lib/utils";
import type { Currency, Subscription } from "@/types";

function SubscriptionGridFillers({ count }: { count: number }) {
  const tabletCount = (2 - (count % 2)) % 2;
  const desktopCount = (3 - (count % 3)) % 3;

  return Array.from({ length: Math.max(tabletCount, desktopCount) }, (_, index) => (
    <div
      key={index}
      aria-hidden="true"
      className={cn(
        "pointer-events-none hidden self-stretch rounded-2xl border border-border/70 bg-card/30",
        index < tabletCount && "md:block",
        index < desktopCount ? "lg:block" : "lg:hidden",
      )}
    />
  ));
}

function SubscriptionsLoadingGrid({ layout }: { layout: "grid" | "list" }) {
  if (layout === "list") {
    return (
      <div className="space-y-2">
        {[1, 2, 3, 4, 5, 6].map((item) => (
          <div
            key={item}
            className="h-[4.5rem] animate-pulse rounded-xl border bg-card/40 backdrop-blur-sm"
          />
        ))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
      {[1, 2, 3, 4, 5, 6].map((item) => (
        <div
          key={item}
          className="h-36 rounded-2xl border bg-card/40 animate-pulse backdrop-blur-sm"
        />
      ))}
    </div>
  );
}

function SubscriptionsEmptyState() {
  const { t } = useTranslation();

  return (
    <div className="rounded-2xl border border-dashed bg-card/30 p-12 text-center backdrop-blur-md">
      <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-muted">
        <Search className="h-8 w-8 text-muted-foreground/50" />
      </div>
      <p className="text-lg font-medium text-foreground">{t("no_subscriptions")}</p>
      <p className="mt-1 text-muted-foreground">{t("no_subscriptions_hint")}</p>
    </div>
  );
}

interface SubscriptionsGridProps {
  quickPayments?: QuickPaymentActions;
  onShare?: (subscription: Subscription) => void;
  isLoading: boolean;
  subscriptions: Subscription[];
  layout?: "grid" | "list";
  mainCurrency?: Currency;
  currencies?: Currency[];
  creditCards?: CreditCard[];
  convertCurrency?: boolean;
  showCurrencyCode?: boolean;
  showProgress?: boolean;
  onEdit: (subscription: Subscription) => void;
  onClone: (id: string) => void;
  onRenew: (id: string) => void;
  renewPending?: boolean;
  renewPendingId?: string;
  onHistory: (subscription: Subscription) => void;
  onDelete: (id: string) => void;
  onToggleActive?: (subscription: Subscription) => void;
  statusPendingId?: string | null;
  onToggleAutomation?: (subscription: Subscription, setting: SubscriptionAutomationSetting) => void;
  automationPending?: boolean;
  automationPendingId?: string;
  automationPendingSetting?: SubscriptionAutomationSetting;
  showAutoMarkPaid?: boolean;
}

export function SubscriptionsGrid({
  quickPayments,
  onShare,
  isLoading,
  subscriptions,
  layout = "grid",
  mainCurrency,
  currencies,
  creditCards,
  convertCurrency,
  showCurrencyCode,
  showProgress,
  onEdit,
  onClone,
  onRenew,
  renewPending,
  renewPendingId,
  onHistory,
  onDelete,
  onToggleActive,
  statusPendingId,
  onToggleAutomation,
  automationPending,
  automationPendingId,
  automationPendingSetting,
  showAutoMarkPaid,
}: SubscriptionsGridProps) {
  const [priceDisplays, setPriceDisplays] = useState<Record<string, SubscriptionPriceDisplay>>({});
  if (isLoading) {
    return <SubscriptionsLoadingGrid layout={layout} />;
  }

  if (subscriptions.length === 0) {
    return <SubscriptionsEmptyState />;
  }
  const creditCardNames = new Map(creditCards?.map((card) => [card.id, creditCardLabel(card)]));

  const renderCards = (items: Subscription[]) =>
    items.map((subscription, index) => (
      <Fragment key={subscription.id}>
        {layout === "list" &&
          index > 0 &&
          !!items[index - 1].inactive !== !!subscription.inactive && (
            <Separator className="!my-4 w-60 max-w-full" />
          )}
        <SubscriptionCard
          quickPayments={quickPayments}
          onShare={onShare ? () => onShare(subscription) : undefined}
          sub={subscription}
          layout={layout}
          mainCurrency={mainCurrency}
          currencies={currencies}
          creditCardName={subscription.credit_card ? creditCardNames.get(subscription.credit_card) : undefined}
          convertCurrency={convertCurrency}
          showCurrencyCode={showCurrencyCode}
          priceDisplay={priceDisplays[subscription.id] ?? "billing"}
          onPriceDisplayChange={(mode) =>
            setPriceDisplays((current) => ({ ...current, [subscription.id]: mode }))
          }
          showProgress={showProgress}
          onEdit={() => onEdit(subscription)}
          onClone={() => onClone(subscription.id)}
          onRenew={() => onRenew(subscription.id)}
          renewPending={renewPending && renewPendingId === subscription.id}
          renewDisabled={renewPending}
          onHistory={() => onHistory(subscription)}
          onDelete={() => onDelete(subscription.id)}
          onToggleActive={onToggleActive ? () => onToggleActive(subscription) : undefined}
          statusPending={statusPendingId === subscription.id}
          statusDisabled={!!statusPendingId || automationPending}
          onToggleAutomation={
            onToggleAutomation ? (setting) => onToggleAutomation(subscription, setting) : undefined
          }
          automationDisabled={automationPending || !!statusPendingId}
          automationPendingSetting={
            automationPending && automationPendingId === subscription.id
              ? automationPendingSetting
              : undefined
          }
          showAutoMarkPaid={showAutoMarkPaid}
        />
      </Fragment>
    ));

  if (layout === "list") {
    return <div className="space-y-2">{renderCards(subscriptions)}</div>;
  }

  const groups = [
    subscriptions.filter((subscription) => !subscription.inactive),
    subscriptions.filter((subscription) => subscription.inactive),
  ].filter((group) => group.length > 0);

  return (
    <div className="space-y-4">
      {groups.map((group, index) => (
        <Fragment key={group[0].inactive ? "inactive" : "active"}>
          {index > 0 && <Separator className="w-60 max-w-full" />}
          <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2 lg:grid-cols-3">
            {renderCards(group)}
            {!group[0].inactive && <SubscriptionGridFillers count={group.length} />}
          </div>
        </Fragment>
      ))}
    </div>
  );
}
