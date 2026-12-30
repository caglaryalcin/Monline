import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ExternalLink, Loader2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { displayDateInput, isValidISODate } from "@/lib/dateInput";
import { dialogDismissHandler } from "@/lib/dialogDismiss";
import { toast } from "@/lib/toast";
import { formatCurrency } from "@/lib/utils";

interface DeletionPreview {
  deletable: number;
  protected: number;
  unverified: number;
  token: string;
  unverified_payments: {
    id: string;
    name: string;
    date: string;
    amount: number;
    currency: string;
    paid: boolean;
  }[];
}

export function StatementDeleteDialog({
  userId,
  statementId,
  fileName,
  onClose,
  onDeleted,
}: {
  userId: string;
  statementId: string;
  fileName: string;
  onClose: () => void;
  onDeleted: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [paymentApproval, setPaymentApproval] = useState<string | null>(null);
  const path = `/api/statements/${statementId}`;
  const preview = useQuery({
    queryKey: ["statement-deletion-preview", userId, statementId],
    queryFn: ({ signal }) =>
      api.get<DeletionPreview>(`${path}/deletion-preview`, { signal, cache: "no-store" }),
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
  });
  const data = preview.isSuccess && !preview.isFetching ? preview.data : undefined;
  const deletePayments = !!data?.deletable && paymentApproval === data.token;
  const removal = useMutation({
    mutationFn: (token: string) =>
      api.post<{ deleted: number; payments_deleted: number; payments_kept: number }>(
        `${path}/delete`,
        { confirmed: true, delete_payments: deletePayments, token },
      ),
    onSuccess: async (result) => {
      await onDeleted();
      toast.success(
        t("statement_delete_result", {
          removed: result.payments_deleted,
          kept: result.payments_kept,
        }),
      );
    },
    onError: (error) => {
      if (error.message === "statement_delete_changed") {
        setPaymentApproval(null);
        void preview.refetch();
      }
    },
  });
  const busy = removal.isPending;
  return (
    <AlertDialog open onOpenChange={dialogDismissHandler(onClose, busy)}>
      <AlertDialogContent className="min-w-0 rounded-3xl border-border/50 shadow-2xl">
        <AlertDialogHeader className="min-w-0">
          <AlertDialogTitle className="text-xl font-bold">
            {t("statement_delete_title")}
          </AlertDialogTitle>
          <AlertDialogDescription>
            <span className="mb-2 block break-all font-medium text-foreground">{fileName}</span>
            {t("statement_delete_note")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {preview.isFetching || preview.isPending ? (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            {t("loading")}
          </p>
        ) : preview.isError ? (
          <div role="alert" className="space-y-2">
            <p className="text-sm text-destructive">{t("statement_delete_preview_failed")}</p>
            <Button variant="outline" onClick={() => void preview.refetch()}>
              {t("statement_import_retry")}
            </Button>
          </div>
        ) : (
          data && (
            <div className="min-w-0 space-y-3 text-sm">
              <fieldset disabled={busy} className="min-w-0 space-y-2">
                <legend className="sr-only">{t("statement_delete_title")}</legend>
                <label className="flex cursor-pointer items-start gap-3 rounded-xl border p-3 has-[:checked]:border-primary has-[:checked]:bg-primary/5">
                  <input
                    type="radio"
                    name="delete-scope"
                    className="mt-1 accent-primary"
                    checked={!deletePayments}
                    onChange={() => setPaymentApproval(null)}
                  />
                  <span>
                    <span className="block font-medium">{t("statement_delete_only")}</span>
                    <span className="text-xs text-muted-foreground">
                      {t("statement_delete_keep_payments")}
                    </span>
                  </span>
                </label>
                <label className="flex cursor-pointer items-start gap-3 rounded-xl border p-3 has-[:checked]:border-destructive has-[:checked]:bg-destructive/5 has-[:disabled]:cursor-default">
                  <input
                    type="radio"
                    name="delete-scope"
                    className="mt-1 accent-destructive"
                    disabled={!data.deletable}
                    checked={deletePayments}
                    onChange={() => setPaymentApproval(data.token)}
                  />
                  <span>
                    <span className="block font-medium">
                      {t("statement_delete_with_payments", { count: data.deletable })}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {t(
                        data.deletable
                          ? "statement_delete_payments_note"
                          : "statement_delete_no_payments",
                      )}
                    </span>
                  </span>
                </label>
              </fieldset>
              {data.protected > 0 && (
                <p className="text-xs text-muted-foreground">
                  {t("statement_delete_protected", { count: data.protected })}
                </p>
              )}
              {data.unverified > 0 && (
                <details className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-3">
                  <summary className="cursor-pointer font-medium">
                    {t("statement_delete_unverified", { count: data.unverified })}
                  </summary>
                  <p className="my-2 text-xs text-muted-foreground">
                    {t("statement_delete_unverified_note")}
                  </p>
                  <ul className="max-h-48 divide-y overflow-y-auto">
                    {data.unverified_payments.map((payment) => (
                      <li
                        key={payment.id}
                        className="flex flex-wrap items-center justify-between gap-2 py-2"
                      >
                        <div className="min-w-0">
                          <p className="break-words font-medium">{payment.name}</p>
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            {isValidISODate(payment.date) ? (
                              <Link
                                to="/calendar"
                                search={{ date: payment.date }}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={t("statement_delete_calendar")}
                                className="inline-flex items-center gap-1 underline underline-offset-2"
                              >
                                {displayDateInput(payment.date)}
                                <ExternalLink className="h-3 w-3" aria-hidden="true" />
                                <span className="sr-only">{t("statement_delete_calendar")}</span>
                              </Link>
                            ) : (
                              payment.date
                            )}
                            <span className="text-muted-foreground">
                              {t(payment.paid ? "paid" : "unpaid")}
                            </span>
                          </div>
                        </div>
                        <span className="tabular-nums">
                          {formatCurrency(payment.amount, payment.currency)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )
        )}
        {removal.isError && !preview.isError && (
          <p role="alert" className="text-sm text-destructive">
            {t(
              removal.error.message === "statement_delete_changed"
                ? "statement_delete_changed"
                : "statement_delete_failed",
            )}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel className="rounded-xl" disabled={busy}>
            {t("cancel")}
          </AlertDialogCancel>
          <AlertDialogAction
            className="h-auto gap-2 whitespace-normal rounded-xl bg-destructive text-destructive-foreground"
            disabled={busy || !data?.token}
            onClick={(event) => {
              event.preventDefault();
              if (!busy && data?.token) removal.mutate(data.token);
            }}
          >
            {busy && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
            {t(deletePayments ? "statement_delete_confirm_payments" : "statement_delete_confirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
