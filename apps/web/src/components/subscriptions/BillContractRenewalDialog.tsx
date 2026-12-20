import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/contexts/AuthContext";
import { isValidISODate } from "@/lib/dateInput";
import { dialogDismissHandler } from "@/lib/dialogDismiss";
import { spendingKey } from "@/lib/spending";
import { billsService } from "@/services/bills";

const MIN_DATE = "1970-01-01";
const MAX_DATE = "2200-12-31";

export function BillContractRenewalDialog({
  id,
  source,
  name,
  renewalDate,
  onClose,
}: {
  id: string;
  source: "ledger" | "manual_bill";
  name: string;
  renewalDate: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [date, setDate] = useState(renewalDate);
  const valid = !date || (isValidISODate(date) && date >= MIN_DATE && date <= MAX_DATE);
  const canSave = valid && date !== renewalDate;
  const mutation = useMutation({
    mutationFn: () => billsService.setContractRenewal(source, id, date),
    onSuccess: async () => {
      if (user) await queryClient.invalidateQueries({ queryKey: spendingKey(user.id) });
      onClose();
    },
  });

  return (
    <Dialog open onOpenChange={dialogDismissHandler(onClose, mutation.isPending)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("spending_contract_renewal")}</DialogTitle>
          <DialogDescription>{name}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (canSave && !mutation.isPending) mutation.mutate();
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="contract-renewal-date">{t("spending_contract_renewal_date")}</Label>
            <DatePicker
              id="contract-renewal-date"
              label={t("spending_contract_renewal_date")}
              nativeValidation
              min={MIN_DATE}
              max={MAX_DATE}
              value={date}
              disabled={mutation.isPending}
              onChange={setDate}
            />
          </div>
          {mutation.isError && (
            <p role="alert" className="text-sm text-destructive">
              {t("spending_contract_save_failed")}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={mutation.isPending} onClick={onClose}>
              {t("cancel")}
            </Button>
            <Button type="submit" disabled={!canSave || mutation.isPending}>
              {t("finance_save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
