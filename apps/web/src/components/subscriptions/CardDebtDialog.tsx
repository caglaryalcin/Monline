import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLocalToday } from "@/hooks/useLocalToday";
import { type CreditCard, creditCardLabel } from "@/lib/creditCards";
import { isValidISODate } from "@/lib/dateInput";
import { dialogDismissHandler } from "@/lib/dialogDismiss";
import { parseClipboardAmount } from "@/lib/financeClipboard";
import { nextPaymentDate } from "@/lib/subscriptionStartDate";
import { type CardDebt, cardDebtsService } from "@/services/cardDebts";
import type { Currency } from "@/types";

const selectClass = "h-10 w-full rounded-md border bg-background px-3 text-sm";
const validDate = (value: string) => isValidISODate(value) && value >= "1970-01-01" && value <= "2200-12-31";

function amountValue(value: string, currency: string) {
  try {
    const amount = parseClipboardAmount(value, currency);
    return amount !== null && amount === Number(amount.toFixed(2)) ? amount : null;
  } catch {
    return null;
  }
}

export function CardDebtDialog({ debt, payment, month, creditCards, currencies, onClose, onSaved }: {
  debt?: CardDebt;
  payment?: boolean;
  month: string;
  creditCards: CreditCard[];
  currencies: Currency[];
  onClose: () => void;
  onSaved: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const today = useLocalToday();
  const [name, setName] = useState(debt?.name ?? "");
  const [card, setCard] = useState(debt?.credit_card ?? "");
  const [chosenCurrency, setCurrency] = useState(debt?.currency ?? "");
  const currency = chosenCurrency || currencies.find((item) => item.is_main)?.code || "TRY";
  const codes = [...new Set([currency, ...currencies.map((item) => item.code)])];
  const [original, setOriginal] = useState(debt ? String(debt.original_amount) : "");
  const [balance, setBalance] = useState(debt ? String(debt.balance) : "");
  const [minimum, setMinimum] = useState(debt?.minimum ? String(debt.minimum) : "");
  const [paidAmount, setPaidAmount] = useState(debt?.minimum && debt.balance > 0 ? String(Math.min(debt.minimum, debt.balance)) : "");
  const [paidDate, setPaidDate] = useState(today);
  const [nextDateOverride, setNextDate] = useState<string | null>(null);
  const originalAmount = amountValue(original, currency);
  const remaining = amountValue(debt ? balance : balance || original, currency);
  const minimumAmount = minimum ? amountValue(minimum, currency) : 0;
  const paid = amountValue(paidAmount, currency);
  const due = debt?.next_date ?? `${month}-01`;
  const nextDate = nextDateOverride ?? (payment && debt && paid != null && paid > 0 && paid >= debt.minimum
    ? nextPaymentDate(due > paidDate ? due : paidDate, "Monthly")
    : due);
  const valid = (!nextDate || validDate(nextDate)) && (payment
    ? !!debt && paid != null && paid > 0 && paid <= debt.balance && validDate(paidDate) && paidDate <= today
    : !!name.trim() && originalAmount != null && originalAmount > 0 && remaining != null && minimumAmount != null);
  const mutation = useMutation({
    mutationFn: () => payment && debt
      ? cardDebtsService.pay(debt.id, { amount: paid!, paid_date: paidDate, next_date: nextDate, expected_balance: debt.balance })
      : cardDebtsService.save({ name: name.trim(), credit_card: card, currency, original_amount: originalAmount!,
        balance: remaining!, minimum: minimumAmount!, next_date: remaining ? nextDate : "" }, debt),
    onSuccess: async () => {
      await onSaved();
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={dialogDismissHandler(onClose, mutation.isPending)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t(payment ? "card_debt_record_payment" : debt ? "card_debt_edit" : "card_debt_add")}</DialogTitle>
          <DialogDescription>{payment ? debt?.name : t("card_debt_help")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => { event.preventDefault(); if (valid && !mutation.isPending) mutation.mutate(); }}>
          <fieldset disabled={mutation.isPending} className="grid gap-4 sm:grid-cols-2">
            {payment ? <>
              <div className="space-y-2"><Label htmlFor="card-debt-paid">{t("card_debt_payment_amount")}</Label>
                <Input id="card-debt-paid" inputMode="decimal" autoFocus value={paidAmount} onChange={(event) => setPaidAmount(event.target.value)} /></div>
              <div className="space-y-2"><Label htmlFor="card-debt-paid-date">{t("card_debt_paid_date")}</Label>
                <DatePicker id="card-debt-paid-date" label={t("card_debt_paid_date")} max={today} value={paidDate} onChange={setPaidDate} /></div>
            </> : <>
              <div className="space-y-2 sm:col-span-2"><Label htmlFor="card-debt-name">{t("spending_installment_name")}</Label>
                <Input id="card-debt-name" autoFocus maxLength={250} value={name} onChange={(event) => setName(event.target.value)} /></div>
              <div className="space-y-2"><Label htmlFor="card-debt-card">{t("finance_credit_card")}</Label>
                <select id="card-debt-card" className={selectClass} value={card} onChange={(event) => setCard(event.target.value)}>
                  <option value="">{t("spending_installment_no_card")}</option>
                  {creditCards.map((item) => <option key={item.id} value={item.id}>{creditCardLabel(item)}</option>)}
                </select></div>
              <div className="space-y-2"><Label htmlFor="card-debt-currency">{t("currency")}</Label>
                <select id="card-debt-currency" className={selectClass} disabled={!!debt} value={currency} onChange={(event) => setCurrency(event.target.value)}>
                  {codes.map((code) => <option key={code}>{code}</option>)}
                </select></div>
              <div className="space-y-2"><Label htmlFor="card-debt-original">{t("card_debt_original_amount")}</Label>
                <Input id="card-debt-original" inputMode="decimal" value={original} onChange={(event) => setOriginal(event.target.value)} /></div>
              <div className="space-y-2"><Label htmlFor="card-debt-balance">{t("card_debt_balance")}</Label>
                <Input id="card-debt-balance" inputMode="decimal" placeholder={original} value={balance} onChange={(event) => setBalance(event.target.value)} /></div>
              <div className="space-y-2"><Label htmlFor="card-debt-minimum">{t("card_debt_minimum")}</Label>
                <Input id="card-debt-minimum" inputMode="decimal" value={minimum} onChange={(event) => setMinimum(event.target.value)} /></div>
            </>}
            <div className="space-y-2"><Label htmlFor="card-debt-next-date">{t("next_payment")}</Label>
              <DatePicker id="card-debt-next-date" label={t("next_payment")} value={nextDate} onChange={setNextDate} />
              {nextDate && <Button type="button" variant="ghost" size="sm" onClick={() => setNextDate("")}>{t("card_debt_clear_due_date")}</Button>}
            </div>
          </fieldset>
          {mutation.isError && <p role="alert" className="mt-3 text-sm text-destructive">
            {t(mutation.error.message === "card_debt_changed" ? "card_debt_changed" : "card_debt_failed")}
          </p>}
          <div className="mt-4 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={mutation.isPending}>{t("cancel")}</Button>
            <Button type="submit" disabled={!valid || mutation.isPending}>{t("save")}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
