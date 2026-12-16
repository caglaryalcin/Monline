import { Building2, Check, CheckCircle2, ChevronRight, Clock3, Landmark, Pencil } from "lucide-react";
import { useContext, useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { SubscriptionLogo } from "@/components/SubscriptionLogo";
import { Button } from "@/components/ui/button";
import { MerchantLogosContext } from "@/contexts/MerchantLogosContext";
import { usePersistentExpandedItems } from "@/hooks/usePersistentDisclosure";
import { findBillProvider } from "@/lib/billProviders";
import { displayDateInput } from "@/lib/dateInput";
import { type MerchantProviderTarget, resolveMerchantLogo } from "@/lib/merchantLogo";
import type { LoanSummary } from "@/lib/spending";
import { cn, formatCurrency } from "@/lib/utils";

import { LoanPaymentDayDialog } from "./LoanPaymentDayDialog";
import { LoanPrincipalDialog } from "./LoanPrincipalDialog";
import { MerchantProviderDialog } from "./MerchantProviderDialog";
import { SubscriptionSourceBadge } from "./SubscriptionSourceBadge";

function isCompleted(loan: LoanSummary) {
  return (
    loan.total_installments > 0 &&
    loan.remaining_installments === 0 &&
    Math.round(loan.remaining_amount * 100) === 0
  );
}

export function LoansSection({
  userId,
  loans,
  month,
  search,
}: {
  userId?: string;
  loans: LoanSummary[];
  month: string;
  search: string;
}) {
  const { t, i18n } = useTranslation();
  const { choices } = useContext(MerchantLogosContext);
  const [providerFor, setProviderFor] = useState<MerchantProviderTarget | null>(null);
  const [principalFor, setPrincipalFor] = useState<LoanSummary | null>(null);
  const [paymentDayFor, setPaymentDayFor] = useState<LoanSummary | null>(null);
  const [expandedCompleted, toggleCompleted] = usePersistentExpandedItems(
    userId,
    "loans.completed",
  );
  const locale = i18n.language.replace("_", "-");
  const money = (amount: number) => formatCurrency(amount, "TRY", {});
  const monthName = (value: string) =>
    new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(
      new Date(`${value}-01T12:00:00Z`),
    );
  const visible = loans.filter((loan) =>
    loan.name.toLocaleLowerCase(locale).includes(search.trim().toLocaleLowerCase(locale)),
  );
  const active = visible.filter((loan) => !isCompleted(loan));
  const completed = visible.filter(isCompleted);
  const annual = new Map<
    string,
    {
      total: number;
      paid: number;
      remaining: number;
      installments: number;
      paidInstallments: number;
      remainingInstallments: number;
      loanIds: Set<string>;
      paidLoanIds: Set<string>;
    }
  >();
  for (const loan of visible) {
    for (const payment of loan.months) {
      const year = payment.month.slice(0, 4);
      const summary = annual.get(year) ?? {
        total: 0,
        paid: 0,
        remaining: 0,
        installments: 0,
        paidInstallments: 0,
        remainingInstallments: 0,
        loanIds: new Set<string>(),
        paidLoanIds: new Set<string>(),
      };
      summary.total += Math.round(payment.amount * 100);
      summary.paid += Math.round(payment.paid_amount * 100);
      if (payment.paid_amount > 0) summary.paidLoanIds.add(loan.row_id);
      summary.remaining += Math.round(payment.remaining_amount * 100);
      summary.installments++;
      if (payment.status === "settled") summary.paidInstallments++;
      else summary.remainingInstallments++;
      summary.loanIds.add(loan.row_id);
      annual.set(year, summary);
    }
  }
  const yearlyTotals = [...annual.entries()].sort(([a], [b]) => a.localeCompare(b));
  const status = (value: "settled" | "partial" | "planned") => t(`loans_status_${value}`);
  const statusClass = (value: "settled" | "partial" | "planned") =>
    value === "settled"
      ? "text-emerald-700 dark:text-emerald-400"
      : value === "partial"
        ? "text-amber-700 dark:text-amber-400"
        : "text-rose-700 dark:text-rose-400";

  const renderLoan = (loan: LoanSummary, finished: boolean) => {
    const principalAmount = loan.principal_amount ?? null;
    const monthsExpanded = !finished || expandedCompleted.has(loan.row_id);
    const start = loan.start_month ?? loan.months[0]?.month;
    const end = loan.end_month ?? loan.months.at(-1)?.month;
    const providerMonth = finished && end && end < month ? end : month;
    const providerRowId = loan.provider_row_id || loan.row_id;
    const providerChoice = resolveMerchantLogo(choices, loan.name, {
      month: providerMonth,
      rowId: providerRowId,
    });
    const matchedProvider = findBillProvider(loan.name);
    const automaticProvider = matchedProvider?.group === "banks" ? matchedProvider : undefined;
    const providerName = providerChoice?.provider_name || automaticProvider?.name;
    const showLogo = !!providerChoice || !!automaticProvider;
    return (
      <article
        key={loan.row_id}
        className={cn(
          "min-w-0 overflow-hidden rounded-2xl border bg-card",
          finished && "bg-muted/40 text-muted-foreground",
        )}
      >
        <div className="space-y-5 p-4 sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border bg-muted/40 text-muted-foreground">
                {showLogo ? (
                  <SubscriptionLogo
                    sub={{ name: loan.name, url: "" }}
                    month={providerMonth}
                    rowId={providerRowId}
                  />
                ) : (
                  <Landmark className="h-4 w-4" aria-hidden="true" />
                )}
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <h4 className="break-words font-semibold leading-snug">{loan.name}</h4>
                  <span
                    className="rounded-md bg-muted/50 px-2 py-1 text-[11px] font-medium tabular-nums text-muted-foreground"
                    title={t("loans_paid_progress", {
                      paid: loan.paid_installments,
                      total: loan.total_installments,
                    })}
                  >
                    {t("loans_month_summary", {
                      total: loan.total_installments,
                      remaining: loan.remaining_installments,
                    })}
                    <span className="sr-only">
                      {" · "}
                      {t("loans_paid_progress", {
                        paid: loan.paid_installments,
                        total: loan.total_installments,
                      })}
                    </span>
                  </span>
                </div>
                <div className="mt-1">
                  <SubscriptionSourceBadge source="ledger" label={t("loans_source")} />
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="mt-1 h-7 max-w-full gap-1.5 px-1 text-xs text-muted-foreground"
                  aria-label={`${t(providerName ? "spending_provider_change" : "spending_provider_choose")} · ${loan.name}`}
                  onClick={() =>
                    setProviderFor({
                      name: loan.name,
                      rowId: providerRowId,
                      month: providerMonth,
                      providerKind: "loan",
                    })
                  }
                >
                  <Building2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{providerName || t("spending_provider_choose")}</span>
                </Button>
              </div>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-2">
              <span
                className={cn(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-muted/30 px-2.5 py-1 text-[11px] font-medium text-muted-foreground",
                  !finished && loan.total_installments > 0 && "border-emerald-500/50",
                )}
              >
                {finished ? (
                  <Check className="h-3 w-3" aria-hidden="true" />
                ) : (
                  <span
                    className={cn(
                      "h-1.5 w-1.5 rounded-full",
                      loan.total_installments > 0 ? "bg-emerald-500" : "bg-amber-500",
                    )}
                    aria-hidden="true"
                  />
                )}
                {t(
                  finished
                    ? "loans_completed_status"
                    : loan.total_installments
                      ? "loans_in_progress"
                      : "loans_unplanned",
                )}
              </span>
              {!finished && <Button type="button" variant="ghost" size="sm"
                className="h-7 gap-1.5 px-2 text-xs text-muted-foreground"
                aria-label={`${t("loans_payment_day_edit")} · ${loan.name}`}
                onClick={() => setPaymentDayFor(loan)}>
                <Pencil className="h-3 w-3" aria-hidden="true" />
                <span>
                  {loan.payment_day ? (
                    <Trans
                      i18nKey="loans_payment_day_value"
                      values={{ day: loan.payment_day }}
                      components={{ strong: <strong className="font-bold" /> }}
                    />
                  ) : t("loans_payment_day_set")}
                </span>
              </Button>}
            </div>
          </div>

          <p className="text-left text-xs font-medium">
            <span aria-label={t("loans_start")}>{start ? monthName(start) : "-"}</span>
            {" / "}
            <span aria-label={t("loans_end")}>{end ? monthName(end) : "-"}</span>
          </p>
        </div>

        {finished && (
          <button
            type="button"
            className="flex w-full items-center justify-between gap-3 border-t px-4 py-3 text-left text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-5"
            aria-expanded={monthsExpanded}
            aria-controls={`loan-months-${loan.row_id}`}
            onClick={() => toggleCompleted(loan.row_id)}
          >
            {t("loans_month_details")}
            <ChevronRight
              className={cn("h-4 w-4 shrink-0 transition-transform", monthsExpanded && "rotate-90")}
              aria-hidden="true"
            />
          </button>
        )}
        <div className="overflow-x-auto border-t">
          <table className="w-full whitespace-nowrap text-left text-xs">
            <caption className="sr-only">{t("loans_months_for", { name: loan.name })}</caption>
            <thead hidden={!monthsExpanded} className="bg-muted/30 text-muted-foreground">
              <tr>
                {["month", "installment_date", "amount", "status"].map((key) => (
                  <th key={key} scope="col" className="px-4 py-2.5 font-medium">
                    {t(`loans_${key}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody id={`loan-months-${loan.row_id}`} hidden={!monthsExpanded}>
              {loan.months.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-4 text-muted-foreground">
                    {t("loans_unplanned")}
                  </td>
                </tr>
              )}
              {loan.months.map((item) => (
                <tr
                  key={item.month}
                  className={cn("border-t", item.month === month && "bg-muted/35")}
                >
                  <th scope="row" className="px-4 py-3 font-medium">
                    {monthName(item.month)}
                  </th>
                  <td className="px-4 py-3 tabular-nums">
                    {item.dates?.map(displayDateInput).join(", ") || "—"}
                  </td>
                  <td className="px-4 py-3 tabular-nums">
                    <span
                      className={cn(
                        item.status === "settled" && statusClass("settled"),
                        item.status === "planned" && !finished && statusClass("planned"),
                      )}
                    >
                      {money(item.amount)}
                    </span>
                    {item.status === "partial" && (
                      <span className={cn("mt-1 block text-[11px]", statusClass("settled"))}>
                        {t("loans_paid")}: {money(item.paid_amount)}
                      </span>
                    )}
                  </td>
                  <td className={cn("px-4 py-3", !finished && statusClass(item.status))}>
                    {status(item.status)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t bg-muted/30">
              <tr>
                <td colSpan={4} className="whitespace-normal p-4 sm:p-5">
                  <h5 className="mb-3 text-xs font-semibold">{t("loans_summary")}</h5>
                  {loan.total_installments > 0 && (
                    <div className="mb-4 space-y-2">
                      <p className="text-sm font-medium tabular-nums">
                        {t("loans_paid_progress", { paid: loan.paid_installments, total: loan.total_installments })}
                      </p>
                      <div
                        role="progressbar"
                        aria-label={t("loans_progress", { name: loan.name })}
                        aria-valuemin={0}
                        aria-valuemax={loan.total_installments}
                        aria-valuenow={loan.paid_installments}
                        aria-valuetext={t("loans_paid_progress", { paid: loan.paid_installments, total: loan.total_installments })}
                        className="h-2 overflow-hidden rounded-full bg-muted"
                      >
                        <div className="h-full rounded-full bg-emerald-500"
                          style={{ width: `${Math.min(100, loan.paid_installments / loan.total_installments * 100)}%` }} />
                      </div>
                    </div>
                  )}
                  <dl className="grid grid-cols-2 gap-3">
                    <div className="min-w-0 space-y-1 rounded-xl border bg-background/40 p-3">
                      <dt className="flex min-h-5 items-center justify-between gap-2 text-xs text-muted-foreground">
                        {t("loans_principal_amount")}
                        {principalAmount !== null && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-5 w-5 shrink-0"
                            aria-label={`${t("loans_principal_edit")} · ${loan.name}`}
                            title={t("loans_principal_edit")}
                            onClick={() => setPrincipalFor(loan)}
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                        )}
                      </dt>
                      <dd className="break-words text-base font-semibold tabular-nums">
                        {principalAmount === null ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 px-2 text-xs"
                            aria-label={`${t("loans_principal_enter")} · ${loan.name}`}
                            onClick={() => setPrincipalFor(loan)}
                          >
                            {t("loans_principal_enter")}
                          </Button>
                        ) : (
                          money(principalAmount)
                        )}
                      </dd>
                      <dd className="text-[11px] text-muted-foreground">
                        {t(
                          principalAmount === null
                            ? "loans_principal_missing"
                            : "loans_principal_note",
                        )}
                      </dd>
                    </div>
                    <div className="min-w-0 space-y-1 rounded-xl border bg-background/40 p-3">
                      <dt className="text-xs text-muted-foreground">
                        {t("loans_repayment_total")}
                      </dt>
                      <dd className="break-words text-base font-semibold tabular-nums">
                        {money(loan.total_amount)}
                      </dd>
                      <dd className="text-[11px] text-muted-foreground">
                        {t("loans_installment_count", { count: loan.total_installments })}
                      </dd>
                    </div>
                    <div className="min-w-0 space-y-1 rounded-xl border border-emerald-500/25 bg-emerald-500/5 px-3 py-2">
                      <dt className={cn("flex items-center gap-2 text-sm font-medium", statusClass("settled"))}>
                        <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                        {t("loans_paid_installments_label")}
                      </dt>
                      <dd className={cn("break-words text-lg font-semibold tabular-nums", statusClass("settled"))}>
                        {t("loans_installment_count", { count: loan.paid_installments })}
                      </dd>
                      <dt className="border-t border-emerald-500/20 pt-1.5 text-xs text-muted-foreground">
                        {t("loans_paid_amount")}
                      </dt>
                      <dd
                        className={cn(
                          "break-words text-base font-semibold tabular-nums",
                          statusClass("settled"),
                        )}
                      >
                        {money(loan.paid_amount)}
                      </dd>
                      {loan.months.some((item) => item.status === "partial") && (
                        <dd className="text-[11px] text-muted-foreground">
                          {t("loans_partial_included")}
                        </dd>
                      )}
                    </div>
                    <div className={cn("min-w-0 space-y-1 rounded-xl border px-3 py-2",
                      loan.remaining_installments > 0 ? "border-rose-500/25 bg-rose-500/5" : "bg-background/40")}>
                      <dt className={cn("flex items-center gap-2 text-sm font-medium",
                        loan.remaining_installments > 0 ? statusClass("planned") : "text-muted-foreground")}>
                        <Clock3 className="h-4 w-4 shrink-0" aria-hidden="true" />
                        {t("loans_remaining_installments_label")}
                      </dt>
                      <dd className={cn("break-words text-lg font-semibold tabular-nums",
                        loan.remaining_installments > 0 ? statusClass("planned") : "text-muted-foreground")}>
                        {t("loans_installment_count", { count: loan.remaining_installments })}
                      </dd>
                      <dt className="border-t border-border/60 pt-1.5 text-xs text-muted-foreground">
                        {t("loans_remaining_amount")}
                      </dt>
                      <dd
                        className={cn(
                          "break-words text-base font-semibold tabular-nums",
                          loan.remaining_amount > 0
                            ? statusClass("planned")
                            : "text-muted-foreground",
                        )}
                      >
                        {money(loan.remaining_amount)}
                      </dd>
                    </div>
                  </dl>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </article>
    );
  };

  return (
    <section className="space-y-6" aria-label={t("spending_section_loans")}>
      {paymentDayFor && <LoanPaymentDayDialog loan={paymentDayFor}
        onClose={() => setPaymentDayFor(null)} />}
      {visible.length === 0 ? (
        <p className="rounded-2xl border bg-muted/10 p-6 text-sm text-muted-foreground">
          {t(loans.length ? "loans_no_results" : "loans_empty")}
        </p>
      ) : (
        <>
          {[
            { key: "active", items: active, finished: false },
            { key: "completed", items: completed, finished: true },
          ]
            .filter((group) => group.items.length > 0)
            .map((group) => (
              <section
                key={group.key}
                aria-label={t(`loans_${group.key}`)}
                className={cn("space-y-3", group.finished && "border-t pt-6")}
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className={cn(
                      "h-2 w-2 rounded-full",
                      group.finished ? "bg-muted-foreground/50" : "bg-amber-500",
                    )}
                    aria-hidden="true"
                  />
                  <h3 className="text-sm font-semibold">{t(`loans_${group.key}`)}</h3>
                  <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">
                    {group.items.length}
                  </span>
                </div>
                <div className="grid items-start gap-4 xl:grid-cols-2">
                  {group.items.map((loan) => renderLoan(loan, group.finished))}
                </div>
              </section>
            ))}
          {yearlyTotals.length > 0 && (
            <section className="space-y-3 border-t pt-6" aria-label={t("loans_yearly_summary")}>
              <h3 className="text-sm font-semibold">{t("loans_yearly_summary")}</h3>
              <div className="overflow-x-auto rounded-2xl border bg-card">
                <table className="w-full whitespace-nowrap text-left text-sm">
                  <caption className="sr-only">{t("loans_yearly_summary")}</caption>
                  <thead className="bg-muted/30 text-xs text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-5 py-3 font-medium">
                        {t("loans_year")}
                      </th>
                      {["paid", "remaining", "total"].map((key) => (
                        <th key={key} scope="col" className="px-5 py-3 font-medium">
                          {t(`loans_${key}`)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {yearlyTotals.map(([year, summary]) => (
                      <tr
                        key={year}
                        className={cn("border-t", year === month.slice(0, 4) && "bg-muted/20")}
                      >
                        <th scope="row" className="px-5 py-4 font-semibold tabular-nums">
                          {year}
                        </th>
                        <td className="px-5 py-4">
                          <span
                            className={cn("font-semibold tabular-nums", statusClass("settled"))}
                          >
                            {money(summary.paid / 100)}
                          </span>
                          <span className="mt-1 block text-xs text-muted-foreground">
                            <Trans
                              i18nKey="loans_credit_installment_summary"
                              values={{
                                loans: summary.paidLoanIds.size,
                                installments: summary.paidInstallments,
                              }}
                              components={{ strong: <strong className="font-bold" /> }}
                            />
                          </span>
                        </td>
                        <td className="px-5 py-4">
                          <span
                            className={cn(
                              "font-semibold tabular-nums",
                              summary.remaining > 0
                                ? statusClass("planned")
                                : "text-muted-foreground",
                            )}
                          >
                            {money(summary.remaining / 100)}
                          </span>
                          <span className="mt-1 block text-xs text-muted-foreground">
                            {t("loans_installment_count", { count: summary.remainingInstallments })}
                          </span>
                        </td>
                        <td className="px-5 py-4">
                          <span className="font-semibold tabular-nums">
                            {money(summary.total / 100)}
                          </span>
                          <span className="mt-1 block text-xs text-muted-foreground">
                            {t("loans_count", { count: summary.loanIds.size })}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
      {providerFor && (
        <MerchantProviderDialog {...providerFor} onClose={() => setProviderFor(null)} />
      )}
      {principalFor && (
        <LoanPrincipalDialog
          key={principalFor.row_id}
          loan={principalFor}
          onClose={() => setPrincipalFor(null)}
        />
      )}
    </section>
  );
}
