import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { MembershipAmountDraft, MembershipMonthComparison } from "@/lib/membershipReconciliation";
import { formatCurrency } from "@/lib/utils";

export function MembershipAmountReview({ comparison, currency, id, onChange }: {
  comparison: MembershipMonthComparison;
  currency: string;
  id: string;
  onChange: (draft: MembershipAmountDraft) => void;
}) {
  const { t } = useTranslation();
  const money = (amount: number) => formatCurrency(amount, currency, {});
  const values = { period: comparison.period, count: comparison.count,
    price: money(comparison.expectedPrice), total: money(comparison.total) };
  return (
    <section id={id} className="space-y-3 rounded-xl border bg-muted/20 p-3 text-sm">
      <p className="font-medium">{t("statement_membership_comparison", values)}</p>
      {comparison.required ? (
        <>
          <p role="alert" className="text-amber-800 dark:text-amber-300">{t("statement_membership_amount_warning", values)}</p>
          <div className="flex flex-wrap items-end gap-2">
            <label className="grid gap-1">
              <span>{t("statement_membership_edit_price")}</span>
              <Input inputMode="decimal" className="max-w-48" value={comparison.amount}
                aria-invalid={!comparison.amountMatches}
                onChange={(event) => onChange({ signature: comparison.signature, amount: event.target.value, confirmed: false })} />
            </label>
            <Button type="button" variant="outline" onClick={() => onChange({ signature: comparison.signature,
              amount: comparison.total.toFixed(2), confirmed: false })}>{t("statement_membership_use_total")}</Button>
          </div>
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-primary" checked={comparison.confirmed}
              disabled={!comparison.amountMatches} onChange={(event) => onChange({ signature: comparison.signature,
                amount: comparison.amount, confirmed: event.target.checked })} />
            <span>{t("statement_membership_confirm_amount", values)}</span>
          </label>
        </>
      ) : <p className="text-xs text-muted-foreground">{t("statement_membership_amount_matches")}</p>}
    </section>
  );
}
