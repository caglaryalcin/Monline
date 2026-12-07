import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useLocalToday } from "@/hooks/useLocalToday";
import type { CreditCardClosing } from "@/lib/creditCardCalendar";
import { creditCardLabel } from "@/lib/creditCards";
import { isValidISODate } from "@/lib/dateInput";
import { dialogDismissHandler } from "@/lib/dialogDismiss";
import { creditCardsService } from "@/services/creditCards";

export function CardPaymentDialog({ event, onClose }: { event: CreditCardClosing; onClose: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const today = useLocalToday();
  const [date, setDate] = useState(today);
  const valid = isValidISODate(date) && date >= "1970-01-01" && date <= today;
  const mark = useMutation({
    mutationFn: () => creditCardsService.markPaid(event.card.id, {
      paid_date: date,
      ...(event.ledgerEntryId ? { ledger_entry_id: event.ledgerEntryId } : { cycle_month: event.cycle_month }),
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries();
      onClose();
    },
  });

  return (
    <Dialog open onOpenChange={dialogDismissHandler(onClose, mark.isPending)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("card_calendar_mark_paid")}</DialogTitle>
          <DialogDescription>{creditCardLabel(event.card)}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (valid && !mark.isPending) mark.mutate(); }}>
          <div className="space-y-2">
            <Label htmlFor="card-payment-date">{t("card_debt_paid_date")}</Label>
            <DatePicker id="card-payment-date" label={t("card_debt_paid_date")} max={today}
              value={date} onChange={setDate} disabled={mark.isPending} />
          </div>
          {mark.isError && <p role="alert" className="text-sm text-destructive">{t("card_calendar_mark_failed")}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={mark.isPending}>{t("cancel")}</Button>
            <Button type="submit" disabled={!valid || mark.isPending}>{t("card_calendar_mark_paid")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
