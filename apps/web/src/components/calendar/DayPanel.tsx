import "./payment-colors.css";

import { CircleAlert, Info, X } from "lucide-react";

import { StatementBankLogo } from "@/components/StatementBankLogo";
import { SubscriptionLogo } from "@/components/SubscriptionLogo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { formatBillingPeriod } from "@/lib/billingPeriods";
import { categoryLabel } from "@/lib/categoryLabel";
import { canMarkCardPayment, cardCalendarLabel, type CreditCardClosing, statementClosingBank } from "@/lib/creditCardCalendar";
import { creditCardLabel } from "@/lib/creditCards";
import { isCredit } from "@/lib/recordTypes";
import { cn, formatCurrency, formatDate, formatPrice } from "@/lib/utils";
import type { Currency, PaymentRecord } from "@/types";

import { paymentAppearance } from "./paymentAppearance";
import { type DayEntry, getPaymentRecord, PAYMENT_COLORS, toDateStr, toMain } from "./types";

interface DayPanelProps {
  cardClosings?: CreditCardClosing[];
  day: number;
  month: number;
  year: number;
  entries: DayEntry[];
  total: number;
  mainCurrency: Currency | undefined;
  currencies: Currency[];
  now: Date;
  t: (k: string) => string;
  paymentTracking: boolean;
  paymentRecords: PaymentRecord[];
  onSelectEntry: (entry: DayEntry) => void;
  onMarkCardPaid: (event: CreditCardClosing) => void;
  onClose: () => void;
}

export function DayPanel({
  cardClosings = [],
  day,
  month,
  year,
  entries,
  total,
  mainCurrency,
  currencies,
  now,
  t,
  paymentRecords,
  onSelectEntry,
  onMarkCardPaid,
  onClose,
}: DayPanelProps) {
  const dateLabel = formatDate(toDateStr(new Date(year, month - 1, day)));
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const thisDay = new Date(year, month - 1, day);
  const isToday = thisDay.getTime() === today.getTime();

  return (
    <Card className="animate-in slide-in-from-top-2 duration-200">
      <CardContent className="p-0">
        <div className="flex items-center justify-between px-4 py-3">
          <div>
            <p className="font-semibold">
              {dateLabel}
              {isToday && (
                <Badge className="ml-2 bg-primary text-primary-foreground text-[10px]">
                  {t("today")}
                </Badge>
              )}
            </p>
            {entries.length > 0 && mainCurrency ? (
              <p className="text-xs text-muted-foreground mt-0.5">
                {entries.length}{" "}
                {entries.some((entry) => entry.spending)
                  ? t("spending_entries")
                  : entries.length === 1
                    ? t("subscription")
                    : t("subscriptions")}{" "}
                ·{" "}
                <span className="font-medium text-foreground">
                  {formatPrice(total, mainCurrency.symbol, {
                    currencyCode: mainCurrency.code,
                  })}
                </span>
              </p>
            ) : cardClosings.length === 0 ? (
              <p className="text-xs text-muted-foreground mt-0.5">{t("no_subscriptions_due")}</p>
            ) : null}
          </div>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        {cardClosings.length > 0 && <section className="space-y-3 border-b p-4" aria-label={t("credit_cards_calendar_dates")}>
          <h3 className="text-sm font-semibold">{t("credit_cards_calendar_dates")}</h3>
          {cardClosings.map(event => {
            const bank = statementClosingBank(event);
            return (
              <div key={event.payment?.id ?? `${event.card.id}-${event.cycle_month}-${event.kind}`} className="space-y-1 text-sm">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span>{t(cardCalendarLabel(event))}</span>
                  {event.paymentStatus && <Badge variant="outline" className={cn(event.paymentStatus === "paid" && "text-emerald-600 dark:text-emerald-400", event.paymentStatus === "unpaid" && "text-destructive")}>
                    {t(`card_calendar_${event.paymentStatus}`)}
                  </Badge>}
                  {event.payment?.amount != null && event.payment.currency && <span className="font-medium tabular-nums">{formatCurrency(event.payment.amount, event.payment.currency, {})}</span>}
                </div>
                <a href="/statements" className="flex w-fit max-w-full items-center gap-2 font-medium text-primary underline underline-offset-2">
                  {bank && <StatementBankLogo bank={bank} className="h-6 w-12 rounded-md px-1 py-0.5" />}
                  <span>{creditCardLabel(event.card)}</span>
                </a>
                {event.date !== event.original_date && <p className="text-xs text-muted-foreground">{formatDate(event.original_date)} → {formatDate(event.date)}</p>}
                {canMarkCardPayment(event) && <div>
                  <Button type="button" size="sm" variant="outline" onClick={() => onMarkCardPaid(event)}>{t("card_calendar_mark_paid")}</Button>
                </div>}
              </div>
            );
          })}
        </section>}
        {entries.length > 0 && (
          <div className="divide-y">
            {entries.map((entry) => {
              const { sub, date, amount, spending } = entry;
              const credit = isCredit(sub);
              const cur = sub.expand?.currency ?? currencies.find((c) => c.id === sub.currency);
              const cycle = sub.expand?.cycle;
              const category = sub.expand?.category;
              const diffDays = Math.ceil((thisDay.getTime() - today.getTime()) / 86400000);
              const dateStr = toDateStr(date);
              const rec = !credit ? getPaymentRecord(paymentRecords, sub.id, dateStr) : undefined;
              const appearance = paymentAppearance(entry, rec);
              const isPaid = appearance.paid;
              const isAwaitingConfirmation =
                !credit &&
                !isPaid &&
                thisDay <= today;
              const colorClass = credit ? PAYMENT_COLORS.upcoming : appearance.className;

              return (
                <button
                  key={sub.id}
                  type="button"
                  title={credit ? undefined : t(appearance.labelKey)}
                  onClick={() => onSelectEntry(entry)}
                  className={cn(
                    "group flex w-full min-w-0 items-center gap-2 px-4 py-3 text-left transition-colors sm:gap-4",
                    colorClass,
                  )}
                >
                  <div className="relative h-11 w-11 shrink-0 overflow-visible">
                    <div className="h-full w-full overflow-hidden rounded-xl border bg-background p-1.5">
                      <SubscriptionLogo
                        sub={sub}
                        month={spending ? spending.date.slice(0, 7) : dateStr.slice(0, 7)}
                        rowId={spending?.provider_row_id}
                        className="h-full w-full object-contain"
                      />
                    </div>
                    {isAwaitingConfirmation && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute -bottom-1 -right-1 z-10 rounded-full bg-red-500 p-0.5 ring-2 ring-background"
                      >
                        <CircleAlert className="h-3 w-3 text-white" />
                      </span>
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-sm truncate">{sub.name}</p>
                    {spending && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {t(`spending_source_${spending.source}`)} ·{" "}
                        {t(`spending_kind_${spending.kind}`)}
                        {spending.card_name ? ` · ${spending.card_name}` : ""}
                        {spending.installment ? ` · ${spending.installment}` : ""}
                      </p>
                    )}
                    <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                      {category && (
                        <Badge variant="secondary" className="text-[10px] h-4 px-1.5 rounded-full">
                          {categoryLabel(category, t)}
                        </Badge>
                      )}
                      {credit && (
                        <Badge className="h-4 rounded-full bg-green-500/15 px-1.5 text-[10px] text-green-700 dark:text-green-400">
                          {t("credit_income")}
                        </Badge>
                      )}
                      {cycle && (
                        <span className="text-[11px] text-muted-foreground">
                          {formatBillingPeriod(t, cycle.name, sub.frequency)}
                        </span>
                      )}
                      {isPaid && (
                        <Badge className="text-[10px] h-4 px-1.5 rounded-full bg-green-500/15 text-green-700 dark:text-green-400">
                          {t("paid")}
                        </Badge>
                      )}
                      {isAwaitingConfirmation && (
                        <Badge
                          variant="outline"
                          className="text-[10px] h-4 px-1.5 rounded-full border-red-500/30 text-red-700 dark:text-red-400"
                        >
                          {t("payment_confirmation_pending")}
                        </Badge>
                      )}
                    </div>
                  </div>

                  <div className="shrink-0 text-right">
                    <p className="font-semibold text-sm">
                      {credit ? "+" : ""}
                      {formatPrice(amount ?? sub.price, cur?.symbol ?? "$", {
                        currencyCode: cur?.code,
                      })}
                    </p>
                    {cur && cur.rate > 0 && mainCurrency && cur.id !== mainCurrency.id && (
                      <p className="text-[11px] text-muted-foreground">
                        ≈{" "}
                        {formatPrice(toMain(amount ?? sub.price, cur), mainCurrency.symbol, {
                          currencyCode: mainCurrency.code,
                        })}
                      </p>
                    )}
                    {diffDays === 0 && (
                      <Badge className="mt-1 text-[10px] bg-amber-500 text-white">
                        {t("today")}
                      </Badge>
                    )}
                    {diffDays > 0 && diffDays <= 7 && (
                      <Badge
                        variant="outline"
                        className="mt-1 text-[10px] border-amber-400 text-amber-600"
                      >
                        {diffDays} {t("days_short")}
                      </Badge>
                    )}
                  </div>

                  <Info className="hidden h-4 w-4 text-muted-foreground shrink-0 opacity-100 transition-opacity sm:block" />
                </button>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
