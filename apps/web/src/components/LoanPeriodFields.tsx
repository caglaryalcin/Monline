import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { type LoanPeriod, readLoanPeriod } from "@/lib/loanPeriod";
import { toast } from "@/lib/toast";

type LoanPeriodFieldsProps = { initial?: Partial<LoanPeriod>; year: number };

export function LoanPeriodFields({ initial, year }: LoanPeriodFieldsProps) {
  const { t } = useTranslation();
  const [start, setStart] = useState(initial?.loan_start_date || "");
  const [end, setEnd] = useState(initial?.loan_end_date || "");
  const defaultMonth = new Date(year, 0);
  return <div className="grid gap-3 sm:grid-cols-2">
    <div className="space-y-1.5">
      <Label htmlFor="loan-start-date">{t("finance_loan_start_date")}</Label>
      <DatePicker id="loan-start-date" name="loan_start_date" label={t("finance_loan_start_date")}
        required min="1970-01-01" max={end || "2200-12-31"} defaultMonth={defaultMonth} value={start} onChange={setStart} />
    </div>
    <div className="space-y-1.5">
      <Label htmlFor="loan-end-date">{t("finance_loan_end_date")}</Label>
      <DatePicker id="loan-end-date" name="loan_end_date" label={t("finance_loan_end_date")}
        required min={start || "1970-01-01"} max="2200-12-31" defaultMonth={defaultMonth} value={end} onChange={setEnd} />
    </div>
    <p className="text-xs text-muted-foreground sm:col-span-2">{t("finance_loan_period_help")}</p>
  </div>;
}

export function LoanPeriodDialog({ initial, year, pending, onClose, onSave }: LoanPeriodFieldsProps & {
  pending: boolean; onClose: () => void;
  onSave: (period: LoanPeriod) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  return <Dialog open onOpenChange={(open) => { if (!open && !pending) onClose(); }}>
    <DialogContent>
      <DialogHeader><DialogTitle>{t("finance_loan_period")}</DialogTitle></DialogHeader>
      <form className="space-y-4" onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        try { void onSave(readLoanPeriod(form)).catch(() => {}); }
        catch { toast.error(t("finance_loan_period_invalid")); }
      }}>
        <fieldset disabled={pending}><LoanPeriodFields initial={initial} year={year} /></fieldset>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={pending} onClick={onClose}>{t("cancel")}</Button>
          <Button type="submit" disabled={pending}>{t("save")}</Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>;
}
