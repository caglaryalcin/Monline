import {
  Banknote,
  CalendarDays,
  CheckCircle2,
  CircleAlert,
  Clock,
  CreditCard,
  ExternalLink,
  Eye,
  FileText,
  Pencil,
  Tag,
  Trash2,
  Undo2,
  Users,
} from "lucide-react";
import { useState } from "react";

import { SubscriptionLogo } from "@/components/SubscriptionLogo";
import { SubscriptionNotRenewedButton } from "@/components/subscriptions/SubscriptionNotRenewedButton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { formatBillingPeriod } from "@/lib/billingPeriods";
import { categoryLabel } from "@/lib/categoryLabel";
import { formatDisplayDate } from "@/lib/dateInput";
import { editablePaymentNotes, isRecoveredPaymentNote } from "@/lib/paymentNotes";
import { isCredit } from "@/lib/recordTypes";
import type { SubscriptionNotRenewedActions } from "@/lib/subscriptionNotRenewed";
import { subscriptionAmount } from "@/lib/subscriptionTrial";
import { daysUntil, formatDate, formatPrice, sanitizeHref } from "@/lib/utils";
import { cn } from "@/lib/utils";
import { paymentRecordsService } from "@/services/paymentRecords";
import type { Currency, PaymentRecord, Subscription } from "@/types";

import { InfoRow } from "./InfoRow";
import { getLogoUrl, toDateStr, toMain } from "./types";

interface SubDetailDialogProps {
  sub: Subscription;
  date: Date;
  currencies: Currency[];
  mainCurrency: Currency | undefined;
  paymentTracking: boolean;
  paymentRecord: PaymentRecord | undefined;
  calendarAmount?: number;
  notRenewed?: SubscriptionNotRenewedActions;
  onClose: () => void;
  onEdit: (s: Subscription) => void;
  onMarkAsPaid: () => void;
  onMarkAsUnpaid?: () => void;
  markingUnpaid?: boolean;
  onDeletePayment?: () => void;
  deletingPayment?: boolean;
  onMoveDate?: (date: string) => void;
  movingPayment?: boolean;
  t: (k: string) => string;
}

export function SubDetailDialog({
  sub,
  date,
  currencies,
  mainCurrency,
  paymentRecord,
  calendarAmount,
  notRenewed,
  onClose,
  onEdit,
  onMarkAsPaid,
  onMarkAsUnpaid,
  markingUnpaid,
  onDeletePayment,
  deletingPayment,
  onMoveDate,
  movingPayment,
  t,
}: SubDetailDialogProps) {
  const [moveDate, setMoveDate] = useState(toDateStr(date));
  const cur =
    paymentRecord?.expand?.currency ??
    currencies.find((c) => c.id === paymentRecord?.currency) ??
    sub.expand?.currency ??
    currencies.find((c) => c.id === sub.currency);
  const cycle = sub.expand?.cycle;
  const category = paymentRecord?.expand?.category ?? sub.expand?.category;
  const paymentMethod = paymentRecord?.expand?.payment_method ?? sub.expand?.payment_method;
  const payer = paymentRecord?.expand?.payer ?? sub.expand?.payer;
  const logo = getLogoUrl(sub);
  const credit = isCredit(sub);

  const cycleLabel = credit
    ? t("one_time")
    : cycle
      ? formatBillingPeriod(t, cycle.name, sub.frequency)
      : "";

  const dLeft = daysUntil(sub.next_payment);
  const isPaid = !!paymentRecord?.paid_at;
  const amount = calendarAmount ?? paymentRecord?.amount ?? subscriptionAmount(sub, toDateStr(date));
  const originalAmount = paymentRecord?.amount;
  const notes = editablePaymentNotes(paymentRecord ? paymentRecord.notes : sub.notes);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const isAwaitingConfirmation = !isPaid && date <= today;

  const proofUrl = paymentRecord ? paymentRecordsService.proofUrl(paymentRecord) : null;

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="w-[96vw] max-w-3xl max-h-[90dvh] overflow-y-auto p-0">
        <DialogHeader className="border-b bg-card/70 backdrop-blur px-4 py-5 pr-10 sm:px-6 sm:pr-10">
          <DialogTitle className="flex flex-wrap items-center gap-3 sm:gap-4">
            {logo ? (
              <div className="h-14 w-14 shrink-0 rounded-2xl overflow-hidden border bg-background p-2">
                <SubscriptionLogo sub={sub} className="h-full w-full object-contain" />
              </div>
            ) : (
              <div className="h-14 w-14 shrink-0 rounded-2xl bg-primary/10 flex items-center justify-center text-xl font-bold text-primary">
                {sub.name[0]?.toUpperCase()}
              </div>
            )}

            <div className="min-w-0 flex-1 basis-[calc(100%-5rem)] sm:basis-0">
              <p className="text-xl font-bold leading-tight truncate">{sub.name}</p>
              <div className="mt-1.5 flex items-center gap-2 flex-wrap">
                {sub.standalone_payment_id ? (
                  <Badge variant="secondary" className="text-xs">
                    {t("historical_standalone")}
                  </Badge>
                ) : sub.inactive ? (
                  <Badge variant="secondary" className="text-xs">
                    {t("inactive")}
                  </Badge>
                ) : (
                  <Badge className="bg-green-500/15 text-green-700 dark:text-green-400 text-xs">
                    {t("active")}
                  </Badge>
                )}
                {cycle && (
                  <Badge variant="outline" className="text-xs">
                    {cycleLabel}
                  </Badge>
                )}
                {credit && (
                  <Badge className="bg-green-500/15 text-xs text-green-700 dark:text-green-400">
                    {t("credit_income")}
                  </Badge>
                )}
              </div>
            </div>

            <div className="ml-auto text-right shrink-0">
              <p className="text-2xl font-extrabold leading-none">
                {credit ? "+" : ""}
                {formatPrice(amount, cur?.symbol ?? "$", { currencyCode: cur?.code })}
              </p>
              {cur && mainCurrency && cur.id !== mainCurrency.id && (
                <p className="text-xs text-muted-foreground mt-1">
                  ≈{" "}
                  {formatPrice(toMain(amount, cur), mainCurrency.symbol, {
                    currencyCode: mainCurrency.code,
                  })}
                </p>
              )}
            </div>
          </DialogTitle>
        </DialogHeader>

        <div className="p-4 space-y-5 sm:p-6">
          {!credit && (
            <div
              className={cn(
                "flex items-center gap-3 rounded-2xl border px-4 py-3.5",
                isPaid
                  ? "bg-green-500/10 border-green-500/20"
                  : isAwaitingConfirmation
                    ? "bg-red-500/10 border-red-500/20"
                    : "bg-muted/50 border-border",
              )}
            >
              {isPaid ? (
                <>
                  <CheckCircle2 className="h-5 w-5 text-green-500 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-green-700 dark:text-green-400">{t("paid")}</p>
                    {paymentRecord?.paid_at && (
                      <p className="text-xs text-muted-foreground mt-0.5 truncate">
                        {formatDisplayDate(paymentRecord.paid_at)}
                        {originalAmount != null &&
                          ` · ${formatPrice(amount, cur?.symbol ?? "$", {
                            currencyCode: cur?.code,
                          })}`}
                      </p>
                    )}
                    {originalAmount != null && amount !== originalAmount && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {t("statement_linked_amount_hint")}{" "}
                        {formatPrice(originalAmount, cur?.symbol ?? "$", { currencyCode: cur?.code })}
                      </p>
                    )}
                  </div>
                  {proofUrl && (
                    <a href={proofUrl} target="_blank" rel="noopener noreferrer">
                      <Button variant="outline" size="sm" className="gap-1.5">
                        <Eye className="h-3.5 w-3.5" />
                        {t("proof")}
                      </Button>
                    </a>
                  )}
                </>
              ) : isAwaitingConfirmation ? (
                <>
                  <CircleAlert className="h-5 w-5 text-red-500 shrink-0" />
                  <p className="font-semibold text-red-700 dark:text-red-400">
                    {t("payment_confirmation_pending")}
                  </p>
                </>
              ) : (
                <>
                  <Clock className="h-5 w-5 text-muted-foreground shrink-0" />
                  <p className="font-medium text-muted-foreground">{t("pending_payment")}</p>
                </>
              )}
            </div>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border bg-card p-4">
              <p className="text-sm font-semibold mb-3">{t("details")}</p>
              <div className="space-y-3">
                <InfoRow
                  icon={<CalendarDays className="h-4 w-4" />}
                  label={t(
                    paymentRecord || sub.standalone_payment_id
                      ? "historical_due_date"
                      : credit
                        ? "received_on"
                        : "next_payment",
                  )}
                >
                  <span className="flex items-center gap-1.5 flex-wrap">
                    <span>{formatDate(paymentRecord?.due_date ?? sub.next_payment)}</span>
                    {!paymentRecord && dLeft === 0 && (
                      <Badge className="text-[10px] bg-amber-500 text-white">{t("today")}</Badge>
                    )}
                    {!paymentRecord && dLeft > 0 && (
                      <Badge variant="secondary" className="text-[10px]">
                        {dLeft} {t("days_short")}
                      </Badge>
                    )}
                    {!paymentRecord && dLeft < 0 && !credit && !sub.standalone_payment_id && (
                      <Badge variant="destructive" className="text-[10px]">
                        {t("overdue")}
                      </Badge>
                    )}
                  </span>
                </InfoRow>

                {category && (
                  <InfoRow icon={<Tag className="h-4 w-4" />} label={t("category")}>
                    {categoryLabel(category, t)}
                  </InfoRow>
                )}

                {paymentMethod && (
                  <InfoRow icon={<CreditCard className="h-4 w-4" />} label={t("payment_method")}>
                    {paymentMethod.name}
                  </InfoRow>
                )}

                {payer && (
                  <InfoRow icon={<Users className="h-4 w-4" />} label={t("payer")}>
                    {payer.name}
                  </InfoRow>
                )}
              </div>
            </div>

            <div className="rounded-2xl border bg-card p-4">
              <p className="text-sm font-semibold mb-3">{t("more_info")}</p>
              <div className="space-y-3">
                {sub.start_date && (
                  <InfoRow icon={<Clock className="h-4 w-4" />} label={t("start_date")}>
                    {formatDate(sub.start_date)}
                  </InfoRow>
                )}

                {sub.url &&
                  (() => {
                    const safeUrl = sanitizeHref(sub.url);
                    return (
                      <InfoRow icon={<ExternalLink className="h-4 w-4" />} label={t("url")}>
                        {safeUrl ? (
                          <a
                            href={safeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-primary underline-offset-2"
                          >
                            {safeUrl.replace(/^https?:\/\//, "").split("/")[0]}
                          </a>
                        ) : (
                          <span className="text-muted-foreground text-xs">
                            {sub.url.split("/")[0]}
                          </span>
                        )}
                      </InfoRow>
                    );
                  })()}

                {!credit && !paymentRecord && (
                  <InfoRow icon={<Banknote className="h-4 w-4" />} label={t("auto_renew")}>
                    {sub.auto_renew ? t("yes") : t("no")}
                  </InfoRow>
                )}
              </div>
            </div>
          </div>

          {paymentRecord && isRecoveredPaymentNote(paymentRecord.notes) && (
            <p className="rounded-xl border bg-muted/30 p-3 text-sm text-muted-foreground">
              {t("payment_estimated_hint")}
            </p>
          )}
          {notes && (
            <div className="rounded-2xl border bg-muted/30 p-4">
              <p className="text-sm font-semibold mb-2">{t("notes")}</p>
              <p className="text-sm text-muted-foreground whitespace-pre-wrap leading-relaxed">
                {notes}
              </p>
            </div>
          )}

          {!credit && onMoveDate && (
            <form
              className="space-y-2 rounded-xl border p-3"
              onSubmit={(event) => {
                event.preventDefault();
                if (moveDate && moveDate !== toDateStr(date) && !movingPayment)
                  onMoveDate(moveDate);
              }}
            >
              <Label htmlFor="calendar-move-date">{t("calendar_move_date")}</Label>
              <DatePicker
                id="calendar-move-date"
                label={t("calendar_move_date")}
                required
                value={moveDate}
                onChange={setMoveDate}
                disabled={movingPayment}
              />
              <p className="text-xs text-muted-foreground">{t("calendar_move_help")}</p>
              <Button
                type="submit"
                variant="outline"
                disabled={movingPayment || !moveDate || moveDate === toDateStr(date)}
              >
                {t(movingPayment ? "saving" : "calendar_move_payment")}
              </Button>
            </form>
          )}
          <div className="grid grid-cols-1 gap-2 border-t pt-4 sm:grid-cols-2 [&>button]:w-full">
            <SubscriptionNotRenewedButton subscription={sub} date={toDateStr(date)} paid={isPaid} actions={notRenewed} />
            {!credit && isPaid && onMarkAsUnpaid && (
              <Button
                variant="outline"
                onClick={onMarkAsUnpaid}
                disabled={markingUnpaid || deletingPayment}
              >
                <Undo2 className="mr-2 h-4 w-4" />
                {markingUnpaid ? t("saving") : t("mark_as_unpaid")}
              </Button>
            )}
            {!credit && paymentRecord && onDeletePayment && (
              <Button
                variant="destructive"
                className={!isPaid ? "sm:col-span-2" : undefined}
                disabled={deletingPayment || markingUnpaid}
                onClick={onDeletePayment}
              >
                <Trash2 className="mr-2 h-4 w-4" />
                {t("calendar_delete_payment")}
              </Button>
            )}
            {!credit && isPaid && (
              <Button
                variant="ghost"
                className="text-muted-foreground"
                onClick={onMarkAsPaid}
                disabled={movingPayment}
              >
                <FileText className="h-4 w-4 mr-2" />
                {t("view_payment")}
              </Button>
            )}
            {!credit && (
              <Button variant="outline" onClick={() => onEdit(sub)} disabled={movingPayment}>
                <Pencil className="h-4 w-4 mr-2" />
                {t("edit_payment")}
              </Button>
            )}
            {!credit && !isPaid && (
              <Button onClick={onMarkAsPaid} disabled={movingPayment}>
                <CheckCircle2 className="h-4 w-4 mr-2" />
                {t("mark_as_paid")}
              </Button>
            )}
            <Button variant="outline" className="sm:col-span-2" onClick={onClose}>
              {t("close")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
