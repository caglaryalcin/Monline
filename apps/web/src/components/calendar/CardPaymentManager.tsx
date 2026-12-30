import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, EyeOff } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cardPaymentSource, coveredManualPayment } from "@/lib/creditCardCalendar";
import { type CreditCard, creditCardLabel } from "@/lib/creditCards";
import { dialogDismissHandler } from "@/lib/dialogDismiss";
import { type CardCalendarPayment, spendingKey } from "@/lib/spending";
import { toast } from "@/lib/toast";
import { cn, formatCurrency, formatDate } from "@/lib/utils";
import { type CardPaymentAction, creditCardsService } from "@/services/creditCards";

import { MONTH_KEYS } from "./constants";

type PaymentChange = { action: CardPaymentAction; payment: CardCalendarPayment; card: CreditCard };
type ManagerProps = {
  payments: CardCalendarPayment[];
  cards: CreditCard[];
  month: string;
  userId: string;
  initialPaymentId?: string;
  onClose: () => void;
};

function paymentActions(payment: CardCalendarPayment): CardPaymentAction[] {
  const actions: CardPaymentAction[] = [payment.hidden ? "show" : "hide"];
  if (payment.match) actions.push(payment.match.separated ? "rematch" : "separate");
  if (payment.source === "ledger" && payment.paid) actions.push("undo");
  if (payment.source === "manual") actions.push("delete");
  return actions;
}

function amountLabel(payment: CardCalendarPayment) {
  return payment.amount != null && payment.currency ? formatCurrency(payment.amount, payment.currency) : "";
}

export function CardPaymentManager({ cards, payments, month, userId, initialPaymentId, onClose }: ManagerProps) {
  const { t } = useTranslation();
  const monthLabel = (period: string) => `${t(MONTH_KEYS[Number(period.slice(5)) - 1])} ${period.slice(0, 4)}`;
  const manualCycleLabel = (payment: CardCalendarPayment) => payment.manual_cycle && (
    <span className="block text-xs">{t("statement_period")} · {monthLabel(payment.manual_cycle)}</span>
  );
  const queryClient = useQueryClient();
  const byCard = new Map(cards.map((card) => [card.id, card]));
  const rows = payments.filter((payment) => payment.date.startsWith(month) && byCard.has(payment.card_id))
    .sort((a, b) => Number(b.id === initialPaymentId) - Number(a.id === initialPaymentId) ||
      a.date.localeCompare(b.date) || a.card_id.localeCompare(b.card_id));
  const [expanded, setExpanded] = useState(initialPaymentId ?? (rows.length === 1 ? rows[0].id : null));
  // Keep the original token during confirmation even when a background refresh changes a row.
  const [change, setChange] = useState<PaymentChange | null>(null);
  const mutation = useMutation({
    mutationFn: ({ payment, action }: PaymentChange) => creditCardsService.managePayment(payment, action),
    onSuccess: async (_, { action }) => {
      await queryClient.invalidateQueries(action === "undo" ? {} : { queryKey: spendingKey(userId) });
      toast.success(t("card_calendar_updated"));
    },
    onError: async () => {
      await queryClient.invalidateQueries();
    },
    onSettled: () => setChange(null),
  });
  const busy = mutation.isPending;
  const stale = mutation.error && (("status" in mutation.error && mutation.error.status === 409) ||
    mutation.error.message === "card_calendar_payment_changed");
  return (
    <Dialog open onOpenChange={dialogDismissHandler(onClose, busy)}>
      <DialogContent className="monline-scroll max-h-[90dvh] max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("card_calendar_manage")}</DialogTitle>
          <DialogDescription>
            {monthLabel(month)} · {t("card_calendar_manage_help")}
          </DialogDescription>
        </DialogHeader>
        {mutation.isError && (
          <p role="alert" className="sticky top-0 z-10 rounded-md border border-destructive/40 bg-background p-2 text-sm text-destructive">
            {t(stale ? "card_calendar_payment_changed" : "card_calendar_action_failed")}
          </p>
        )}
        {!rows.length && <p className="text-sm text-muted-foreground">{t("card_calendar_empty")}</p>}
        <div className="min-w-0 space-y-2">
          {rows.map((payment) => {
            const card = byCard.get(payment.card_id)!;
            const open = expanded === payment.id;
            const match = payment.match;
            const group = (match?.statement_count ?? 0) > 1;
            const statementId = match?.statement_id || payment.statement_id;
            return (
              <div key={payment.id} className="overflow-hidden rounded-xl border">
                <button
                  type="button"
                  aria-expanded={open}
                  className="flex w-full items-center gap-2 p-3 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  onClick={() => setExpanded(open ? null : payment.id)}
                >
                  <span className="min-w-0 flex-1 space-y-1.5">
                    <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 font-semibold">
                      <span className="min-w-0 max-w-full break-words">{creditCardLabel(card)}</span>
                      <span className="tabular-nums">{amountLabel(payment)}</span>
                    </span>
                    <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      {formatDate(payment.date)} · {t(cardPaymentSource(payment))}
                      <Badge variant="outline">{t(payment.paid ? "card_calendar_paid" : "card_calendar_unpaid")}</Badge>
                      {payment.hidden && (
                        <Badge variant="secondary">
                          <EyeOff aria-hidden="true" className="mr-1 h-3 w-3" />{t("card_calendar_hidden")}
                        </Badge>
                      )}
                    </span>
                    {manualCycleLabel(payment)}
                  </span>
                  <ChevronDown aria-hidden="true" className={cn("h-4 w-4 shrink-0", open && "rotate-180")} />
                </button>
                {open && (
                  <div className="space-y-3 border-t bg-muted/20 p-3 text-sm">
                    {match && payment.currency && (
                      <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-xs">
                        <dt>{t("spending_source_ledger")}{(group || match.statement_date !== match.ledger_date) && ` · ${formatDate(match.ledger_date)}`}</dt>
                        <dd className="text-right tabular-nums">{formatCurrency(match.ledger_amount, payment.currency)}</dd>
                        <dt>
                          {group ? t("card_calendar_statement_total", { count: match.statement_count }) : t("spending_source_statement")}
                          {!group && match.statement_date !== match.ledger_date && ` · ${formatDate(match.statement_date)}`}
                        </dt>
                        <dd className="text-right tabular-nums">{formatCurrency(match.statement_amount, payment.currency)}</dd>
                      </dl>
                    )}
                    {coveredManualPayment(payment, rows) && (
                      <p className="text-xs text-muted-foreground">{t("card_calendar_covered_manual")}</p>
                    )}
                    {payment.source === "ledger" && (
                      <p className="text-xs text-muted-foreground">{t("card_calendar_ledger_help")}</p>
                    )}
                    {(statementId || payment.source === "ledger") && (
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-medium text-primary underline underline-offset-4">
                        {payment.source === "ledger" && <a href="/finance">{t("card_calendar_open_ledger")}</a>}
                        {statementId && <a href={`/statements/${encodeURIComponent(statementId)}`}>{t("statement_duplicates_view_statement")}</a>}
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2">
                      {paymentActions(payment).map((action) => (
                        <Button key={action} type="button" size="sm" variant="outline"
                          className={cn("h-auto min-h-9 whitespace-normal py-2", action === "delete" && "text-destructive")}
                          disabled={busy || !payment.action_token}
                          onClick={() => setChange({ payment, action, card })}>
                          {t(`card_calendar_action_${action}`)}
                        </Button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {change && (
          <AlertDialog open onOpenChange={dialogDismissHandler(() => setChange(null), busy)}>
            <AlertDialogContent className="grid-cols-1">
              <AlertDialogHeader>
                <AlertDialogTitle>{t(`card_calendar_action_${change.action}`)}</AlertDialogTitle>
                <AlertDialogDescription>
                  <span className="mb-3 block break-words font-medium text-foreground">
                    {creditCardLabel(change.card)} · {formatDate(change.payment.date)} · {t(cardPaymentSource(change.payment))}
                    {change.payment.amount != null && ` · ${amountLabel(change.payment)}`}
                    {manualCycleLabel(change.payment)}
                  </span>
                  {(change.payment.match?.statement_count ?? 0) > 1 && (change.action === "separate" || change.action === "rematch")
                    ? t(`card_calendar_group_${change.action}_help`, { count: change.payment.match?.statement_count })
                    : t(`card_calendar_action_${change.action}_help`)}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={busy}>{t("cancel")}</AlertDialogCancel>
                <AlertDialogAction
                  className={cn("h-auto min-h-10 whitespace-normal", change.action === "delete" && "bg-destructive text-destructive-foreground")}
                  disabled={busy}
                  onClick={(event) => {
                    event.preventDefault();
                    if (!busy) mutation.mutate(change);
                  }}
                >
                  {t(busy ? "saving" : `card_calendar_action_${change.action}`)}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </DialogContent>
    </Dialog>
  );
}
