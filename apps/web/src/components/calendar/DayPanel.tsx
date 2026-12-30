import "./payment-colors.css";

import { CircleAlert, EyeOff, Info, X } from "lucide-react";

import { SubscriptionLogo } from "@/components/SubscriptionLogo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { formatBillingPeriod } from "@/lib/billingPeriods";
import { categoryLabel } from "@/lib/categoryLabel";
import { canMarkCardPayment, cardCalendarLabel, cardPaymentSource, type CreditCardClosing, statementClosingLogo } from "@/lib/creditCardCalendar";
import { creditCardLabel } from "@/lib/creditCards";
import { isCredit } from "@/lib/recordTypes";
import type { CardCalendarPayment } from "@/lib/spending";
import { createSubscriptionMatcher } from "@/lib/statementSubscriptions";
import { cn, formatCurrency, formatDate, formatPrice } from "@/lib/utils";
import type { Currency, PaymentRecord } from "@/types";

import { paymentAppearance } from "./paymentAppearance";
import { type DayEntry, getPaymentRecord, PAYMENT_COLORS, toDateStr, toMain } from "./types";

const matchService = createSubscriptionMatcher([]);

// A statement and an independent paid subscription may represent different
// accounts. Point out the pair for review without dropping either payment.
function possibleDuplicates(entries: DayEntry[], records: PaymentRecord[]) {
  type Pair = { statement: DayEntry[]; manual: DayEntry[] };
  const groups = new Map<string, Pair>();
  for (const entry of entries) {
    const { sub, spending, amount } = entry;
    if (isCredit(sub) || !amount || amount < 0 ||
        (spending && (spending.source !== "statement" || spending.kind !== "expense" ||
          spending.installment || spending.date !== toDateStr(entry.date)))) continue;
    const record = !spending ? getPaymentRecord(records, sub.id, toDateStr(entry.date)) : undefined;
    const { paid, source } = paymentAppearance(entry, record);
    if (!paid || source === "ledger") continue;
    const match = matchService(sub.name);
    if (match?.source !== "catalog") continue;
    // Keep country- or account-specific subscription names distinct.
    const name = spending ? match.service : sub.name.trim();
    const key = JSON.stringify([name.toLowerCase(), sub.currency, Math.round(amount * 100)]);
    const group: Pair = groups.get(key) ?? { statement: [], manual: [] };
    group[source].push(entry);
    groups.set(key, group);
  }
  const flagged = new Set<DayEntry>();
  for (const { statement, manual } of groups.values()) {
    if (statement.length !== 1 || manual.length !== 1) continue;
    const separated = statement[0].spending?.separate_payment_ids;
    if (separated?.length) {
      const payment = getPaymentRecord(records, manual[0].sub.id, toDateStr(manual[0].date));
      if (payment && separated.includes(payment.id)) continue;
    }
    flagged.add(statement[0]);
    flagged.add(manual[0]);
  }
  return flagged;
}

interface DayPanelProps {
  cardClosings?: CreditCardClosing[];
  hiddenCardPayment?: CardCalendarPayment;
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
  onManageCardPayment: (payment: CardCalendarPayment) => void;
  onClose: () => void;
}

export function DayPanel({
  cardClosings = [],
  hiddenCardPayment,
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
  onManageCardPayment,
  onClose,
}: DayPanelProps) {
  const dateLabel = formatDate(toDateStr(new Date(year, month - 1, day)));
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const thisDay = new Date(year, month - 1, day);
  const isToday = thisDay.getTime() === today.getTime();
  const duplicates = possibleDuplicates(entries, paymentRecords);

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
            ) : cardClosings.length === 0 && !hiddenCardPayment ? (
              <p className="text-xs text-muted-foreground mt-0.5">{t("no_subscriptions_due")}</p>
            ) : null}
          </div>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        {(cardClosings.length > 0 || hiddenCardPayment) && <section className="space-y-3 border-b p-4" aria-label={t("credit_cards_calendar_dates")}>
          <h3 className="text-sm font-semibold">{t("credit_cards_calendar_dates")}</h3>
          {cardClosings.map(event => {
            const logo = statementClosingLogo(event);
            const payment = event.payment;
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
                  {logo && <span aria-hidden="true" className="shrink-0"><SubscriptionLogo sub={logo} className="h-6 w-6 rounded-md object-contain text-xs" /></span>}
                  <span className="min-w-0 break-words">{creditCardLabel(event.card)}</span>
                </a>
                {event.date !== event.original_date && <p className="text-xs text-muted-foreground">{formatDate(event.original_date)} → {formatDate(event.date)}</p>}
                {payment && <p className="text-xs text-muted-foreground">{t(cardPaymentSource(payment))}</p>}
                {(payment || canMarkCardPayment(event)) && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {payment && (
                      <Button type="button" size="sm" variant="outline" onClick={() => onManageCardPayment(payment)}>
                        {t("card_calendar_manage_one")}
                      </Button>
                    )}
                    {canMarkCardPayment(event) && (
                      <Button type="button" size="sm" variant="outline" onClick={() => onMarkCardPaid(event)}>{t("card_calendar_mark_paid")}</Button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          {hiddenCardPayment && (
            <Button type="button" variant="link" size="sm" className="px-0 text-muted-foreground"
              onClick={() => onManageCardPayment(hiddenCardPayment)}>
              <EyeOff aria-hidden="true" className="mr-1.5 h-3.5 w-3.5" />
              {t("card_calendar_hidden_payments")}
            </Button>
          )}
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
                    {duplicates.has(entry) && (
                      <p className="mt-1 text-xs font-medium text-amber-800 dark:text-amber-300">
                        {t("statement_duplicates_possible_duplicate")} ·{" "}
                        {t(appearance.source === "statement" ? "spending_source_statement" : "statement_unlinked_payment")}
                      </p>
                    )}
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
