import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { CurrencyInput } from "@/components/ui/currency-input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { isValidISODate } from "@/lib/dateInput";
import { dialogDismissHandler } from "@/lib/dialogDismiss";
import { currentSpendingMonth, type LoanSummary } from "@/lib/spending";
import { toast } from "@/lib/toast";
import { formatCurrency } from "@/lib/utils";
import { type LoanRestructure, loansService } from "@/services/loans";

function shiftMonth(value: string, offset: number) {
  const [year, month] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1 + offset, 1)).toISOString().slice(0, 7);
}

const restructureErrors = [
  "loans_restructure_invalid",
  "loans_restructure_conflict",
  "loans_restructure_linked",
  "loans_restructure_year_unavailable",
];

export function LoanEditDialog({ loan, onClose }: { loan: LoanSummary; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const currentMonth = currentSpendingMonth();
  const nextPendingMonth = loan.months.find((item) =>
    item.remaining_amount > 0 && item.month >= currentMonth)?.month;
  const [day, setDay] = useState(loan.payment_day || 1);
  const [restructure, setRestructure] = useState(false);
  const [firstMonth, setFirstMonth] = useState(nextPendingMonth || currentMonth);
  const [count, setCount] = useState(loan.remaining_installments);
  const [amount, setAmount] = useState<number | null>(null);

  const mayRestructure = !!loan.schedule_revision && loan.remaining_amount > 0;
  const validCount = Number.isInteger(count) && count >= 1 && count <= 1200;
  const validMonth = isValidISODate(`${firstMonth}-01`) && firstMonth >= "1970-01" && firstMonth <= "2200-12";
  const lastMonth = validMonth && validCount ? shiftMonth(firstMonth, count - 1) : null;
  const cents = Math.round((amount ?? 0) * 100);
  const validAmount = amount !== null && amount >= 0.01 && amount <= 1e12 &&
    Math.abs(amount * 100 - cents) < 0.01 && Number.isSafeInteger(cents * count);
  const plan: LoanRestructure | null = mayRestructure && loan.schedule_revision &&
    lastMonth && lastMonth <= "2200-12" && validAmount && amount !== null
    ? { day, first_month: firstMonth, count, amount, schedule_revision: loan.schedule_revision }
    : null;

  const mutation = useMutation({
    mutationFn: async (schedule: LoanRestructure | null) => {
      if (schedule) await loansService.restructure(loan.row_id, schedule);
      else await loansService.savePaymentDay(loan.row_id, day);
    },
    onSuccess: async (_, schedule) => {
      await queryClient.invalidateQueries();
      if (schedule) toast.success(t("loans_restructure_saved"));
      onClose();
    },
    onError: async (error) => {
      if (error.message === "loans_restructure_conflict") await queryClient.invalidateQueries();
    },
  });
  const conflict = mutation.error?.message === "loans_restructure_conflict";
  const errorLabel = mutation.error && restructureErrors.includes(mutation.error.message)
    ? mutation.error.message
    : restructure ? "loans_restructure_failed" : "loans_payment_day_failed";
  const money = (value: number) => formatCurrency(value, loan.currency, {});
  const monthLabel = (month: string) => new Intl.DateTimeFormat(i18n.language.replace("_", "-"), {
    month: "long", year: "numeric", timeZone: "UTC",
  }).format(new Date(`${month}-01T00:00:00Z`));

  return (
    <Dialog open onOpenChange={dialogDismissHandler(onClose, mutation.isPending)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("loans_edit_title")}</DialogTitle>
          <DialogDescription className="break-words">{loan.name}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          aria-busy={mutation.isPending}
          onSubmit={(event) => {
            event.preventDefault();
            if (!mutation.isPending && (!restructure || (plan && !conflict)))
              mutation.mutate(restructure ? plan : null);
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="loan-edit-day">{t("finance_loan_payment_day")}</Label>
            <select
              id="loan-edit-day"
              disabled={mutation.isPending}
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              value={day}
              onChange={(event) => setDay(Number(event.target.value))}
            >
              {Array.from({ length: 31 }, (_, index) => index + 1).map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
            <p className="text-xs text-muted-foreground">
              {t(restructure ? "loans_restructure_short_month" : "loans_payment_day_help")}
            </p>
          </div>

          {mayRestructure && (
            <div className="space-y-4 rounded-xl border p-3 sm:p-4">
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="loan-edit-restructure">{t("loans_restructure_title")}</Label>
                <Switch
                  id="loan-edit-restructure"
                  checked={restructure}
                  disabled={mutation.isPending || conflict}
                  onCheckedChange={(checked) => { setRestructure(checked); mutation.reset(); }}
                />
              </div>
              {restructure && (
                <>
                  <p className="text-xs text-muted-foreground">{t("loans_restructure_help")}</p>
                  <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                    <div className="min-w-0 space-y-1.5">
                      <Label htmlFor="loan-edit-first-month">{t("loans_restructure_first_month")}</Label>
                      <Input
                        id="loan-edit-first-month"
                        type="month"
                        required
                        min="1970-01"
                        max="2200-12"
                        value={firstMonth}
                        disabled={mutation.isPending}
                        onChange={(event) => setFirstMonth(event.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="loan-edit-count">{t("loans_restructure_count")}</Label>
                      <Input
                        id="loan-edit-count"
                        type="number"
                        required
                        min={1}
                        max={1200}
                        value={count || ""}
                        disabled={mutation.isPending}
                        onChange={(event) => setCount(Number(event.target.value))}
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="loan-edit-amount">{t("loans_restructure_monthly_amount")}</Label>
                    <CurrencyInput
                      id="loan-edit-amount"
                      code={loan.currency}
                      value={amount}
                      onChange={setAmount}
                      onEmpty={() => setAmount(null)}
                      disabled={mutation.isPending}
                    />
                  </div>
                  <dl className="grid grid-cols-2 gap-3 rounded-lg bg-muted/40 p-3 text-sm">
                    <div>
                      <dt className="text-xs text-muted-foreground">{t("loans_remaining_amount")}</dt>
                      <dd className="break-words font-medium tabular-nums">{money(loan.remaining_amount)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">{t("loans_restructure_new_total")}</dt>
                      <dd className="break-words font-medium tabular-nums">{plan ? money(cents * count / 100) : "—"}</dd>
                    </div>
                    {plan && lastMonth && (
                      <div className="col-span-2 text-xs text-muted-foreground">
                        <dt className="sr-only">{t("finance_loan_period")}</dt>
                        <dd>{monthLabel(firstMonth)}{count > 1 && ` – ${monthLabel(lastMonth)}`}</dd>
                      </div>
                    )}
                  </dl>
                  {((firstMonth && !validMonth) || (lastMonth && lastMonth > "2200-12") ||
                    (amount !== null && !validAmount && validCount)) && (
                    <p role="alert" className="text-xs text-destructive">{t("loans_restructure_invalid")}</p>
                  )}
                </>
              )}
            </div>
          )}
          {mutation.isError && <p role="alert" className="text-sm text-destructive">{t(errorLabel)}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" disabled={mutation.isPending} onClick={onClose}>
              {t("cancel")}
            </Button>
            <Button type="submit" disabled={mutation.isPending || (restructure && (!plan || conflict))}>
              {t(restructure ? "loans_restructure_apply" : "save")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
