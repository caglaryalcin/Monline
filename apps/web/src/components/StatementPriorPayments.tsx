import { Link } from "@tanstack/react-router";
import { ExternalLink } from "lucide-react";
import { useTranslation } from "react-i18next";

import { displayDateInput, isValidISODate } from "@/lib/dateInput";
import type { ReviewTransaction } from "@/lib/statements";
import { cn, formatCurrency } from "@/lib/utils";
import type { PriorStatementPayment } from "@/services/statementDuplicates";

export function StatementPriorPayments({
  payments,
  rows,
  inDialog = false,
}: {
  payments: PriorStatementPayment[];
  rows?: ReviewTransaction[];
  inDialog?: boolean;
}) {
  const { t } = useTranslation();
  if (!payments.length) return null;

  const rowsById = new Map(rows?.map((row) => [row.id, row]));
  const groups = new Map<
    string,
    { payment: PriorStatementPayment; charges: Map<string, ReviewTransaction> }
  >();
  for (const payment of payments) {
    const group = groups.get(payment.payment_id) ?? {
      payment,
      charges: new Map<string, ReviewTransaction>(),
    };
    for (const id of payment.transaction_ids) {
      const row = rowsById.get(id);
      if (row) group.charges.set(id, row);
    }
    groups.set(payment.payment_id, group);
  }

  return (
    <details
      open={inDialog}
      className={cn(
        "min-w-0 rounded-xl border border-amber-500/40 text-sm",
        inDialog ? "bg-amber-500/10 p-4" : "bg-amber-500/5 p-3",
      )}
    >
      <summary className="cursor-pointer rounded-md font-semibold text-amber-800 focus-visible:outline-ring dark:text-amber-300">
        <span role="status">{t("statement_prior_title", { count: groups.size })}</span>
        <span className="mt-1 block text-xs font-normal text-muted-foreground">
          {t("statement_prior_help")}
        </span>
      </summary>
      <ul className="mt-3 max-h-64 divide-y overflow-y-auto border-t">
        {[...groups.values()].map(({ payment, charges }) => (
          <li key={payment.payment_id} className="space-y-1.5 py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span className="min-w-0 break-words font-medium">{payment.name}</span>
              <span className="font-semibold tabular-nums">
                <span className="text-xs font-normal text-muted-foreground">{t("statement_saved_amount")} </span>
                {formatCurrency(payment.amount, payment.currency)}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {isValidISODate(payment.date) ? (
                <Link
                  to="/calendar"
                  search={{ date: payment.date }}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={t("statement_prior_calendar")}
                  className="inline-flex items-center gap-1 underline underline-offset-2"
                >
                  {displayDateInput(payment.date)}
                  <ExternalLink aria-hidden="true" className="h-3 w-3" />
                  <span className="sr-only">{t("statement_prior_calendar")}</span>
                </Link>
              ) : (
                payment.date
              )}
              <span className="text-muted-foreground">{t(payment.paid ? "paid" : "unpaid")}</span>
            </div>
            {[...charges.values()].map((row) => (
              <p key={row.id} className="break-words text-xs text-muted-foreground">
                PDF · {displayDateInput(row.date)} · {row.merchant}
                {Number.isFinite(row.amount) && ` · ${formatCurrency(row.amount, row.currency)}`}
              </p>
            ))}
          </li>
        ))}
      </ul>
    </details>
  );
}
