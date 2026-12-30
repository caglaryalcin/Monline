import { Lightbulb, Receipt } from "lucide-react";
import { useContext, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { MerchantLogosContext } from "@/contexts/MerchantLogosContext";
import { useLocalToday } from "@/hooks/useLocalToday";
import { type CreditCard, creditCardLabel } from "@/lib/creditCards";
import { installmentSchedule, type ManualInstallmentMonth } from "@/lib/installmentSchedule";
import { findLogoService } from "@/lib/logoServices";
import { type MerchantLogoTarget, resolveMerchantLogo } from "@/lib/merchantLogo";
import {
  currentSpendingMonth,
  estimatedInstallmentTotal,
  type InstallmentPlan,
  isBillRecord,
  normalizeSpendingText,
  type SpendingData,
  spendingTotals,
} from "@/lib/spending";
import { subscriptionPrice } from "@/lib/subscriptionTrial";
import { cn, formatCurrency, formatDate } from "@/lib/utils";
import type { CardDebt } from "@/services/cardDebts";
import type { Subscription } from "@/types";

import { BillCard } from "./BillCard";
import { InstallmentCard } from "./InstallmentCard";
import { MerchantProviderDialog } from "./MerchantProviderDialog";

export function StatementCommitments({
  data,
  section,
  search,
  month = currentSpendingMonth(),
  layout = "grid",
  year,
  manualPlans = [],
  cardDebts = [],
  creditCards = [],
  onEditPlan,
  onDeletePlan,
  onHistory,
  onEditDebt,
  onPayDebt,
  onDeleteDebt,
}: {
  data: SpendingData;
  section: "installments" | "bills";
  search: string;
  month?: string;
  layout?: "grid" | "list";
  year?: number;
  manualPlans?: ManualInstallmentMonth[];
  cardDebts?: CardDebt[];
  creditCards?: CreditCard[];
  onEditPlan?: (plan: Subscription) => void;
  onDeletePlan?: (id: string) => void;
  onHistory?: (plan: Subscription) => void;
  onEditDebt?: (debt: CardDebt) => void;
  onPayDebt?: (debt: CardDebt) => void;
  onDeleteDebt?: (debt: CardDebt) => void;
}) {
  const { t, i18n } = useTranslation();
  const today = useLocalToday();
  const currentMonth = today.slice(0, 7);
  const [limit, setLimit] = useState(20);
  const [providerFor, setProviderFor] = useState<({ name: string } & MerchantLogoTarget) | null>(
    null,
  );
  const { choices } = useContext(MerchantLogosContext);
  const choiceFor = (bill: SpendingData["events"][number]) =>
    resolveMerchantLogo(choices, bill.name, {
      month: bill.date.slice(0, 7),
      rowId: bill.provider_row_id,
    });
  const query = normalizeSpendingText(search.trim());
  const matches = (name: string) => !query || normalizeSpendingText(name).includes(query);
  const cardNames = new Map(creditCards.map((card) => [card.id, creditCardLabel(card)]));
  // The ledger row name can change by month. Use it only for unassigned statements.
  const installmentCardName = (plan: InstallmentPlan) =>
    plan.credit_card ? cardNames.get(plan.credit_card) ?? "" : plan.card_name;
  const plans =
    section === "installments"
      ? installmentSchedule(data, currentMonth).filter(
          (plan) => plan.period === month && matches(`${plan.name} ${installmentCardName(plan)}`),
        )
      : [];
  const recordedIds = new Set(data.events.map((event) => event.id));
  const billCandidates = [
    ...data.events,
    ...(data.pending_bills ?? []).filter((bill) => !recordedIds.has(bill.id)),
  ]
    .filter(
      (event) =>
        isBillRecord(event) &&
        event.date.startsWith(year ? `${year}-` : month) &&
        matches(event.name),
    )
    .sort((a, b) => b.date.localeCompare(a.date));
  const billIds = new Set(billCandidates.map((event) => event.id));
  const bills = billCandidates.filter(
    (event) => !event.duplicate_of || !billIds.has(event.duplicate_of),
  );
  const billGroups = new Map<string, typeof bills>();
  for (const bill of bills.slice(0, limit)) {
    const period = year ? bill.date.slice(0, 7) : "";
    const group = billGroups.get(period) ?? [];
    group.push(bill);
    billGroups.set(period, group);
  }
  const money = (amount: number, currency: string) => formatCurrency(amount, currency, {});
  const installmentDetails = (
    plan: Pick<InstallmentPlan, "current" | "total" | "remaining" | "amount" | "currency" | "total_amount" | "next_month">,
    recorded = false,
  ) => {
    const total = estimatedInstallmentTotal(plan);
    const format = (amount: number) => plan.currency ? money(amount, plan.currency) : amount;
    return [
      { label: t(recorded ? "spending_installment_progress" : "statement_installment"), value: `${plan.current}/${plan.total}`, highlight: true },
      { label: t("spending_remaining_count"), value: plan.remaining },
      { label: t("spending_installment_amount"), value: format(plan.amount) },
      { label: t("spending_purchase_total"), value: total == null ? "—" : format(total) },
      { label: t("spending_next_period"), value: plan.remaining ? plan.next_month || "—" : t("spending_completed") },
    ];
  };
  const manualSource = (id: string | undefined, label: string) =>
    [id && cardNames.get(id), label].filter(Boolean).join(" · ");
  const debts = cardDebts.filter((debt) => matches(`${debt.name} ${cardNames.get(debt.credit_card) ?? ""}`));
  const periodName = (period: string) =>
    new Intl.DateTimeFormat(i18n.language.replace("_", "-"), {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(`${period}-01T12:00:00Z`));
  const totals = spendingTotals(
    section === "installments" ? plans : bills.filter((bill) => !bill.amount_pending && !bill.bill_skipped),
  );
  const amountsPending = bills.filter((bill) => bill.amount_pending).length;

  return (
    <section className="space-y-4" aria-label={t(`spending_${section}_source`)}>
      {section === "installments" ? (
        plans.length === 0 && manualPlans.length === 0 && debts.length === 0 ? (
          <p className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">
            {t("spending_installment_month_empty")}
          </p>
        ) : (
          <div className={cn("grid auto-rows-fr grid-cols-1 gap-4", layout === "grid" && "lg:grid-cols-2")}>
            {manualPlans.map((installment) => {
              const { plan, date } = installment;
              return <InstallmentCard key={plan.id} name={plan.name} source={manualSource(plan.credit_card, t("spending_manual_installment"))}
                details={installmentDetails({ ...installment, amount: subscriptionPrice(plan, date), currency: plan.expand?.currency?.code ?? "" })} actions={<>
                  <Button size="sm" variant="outline" onClick={() => onEditPlan?.(plan)}>{t("edit")}</Button>
                  <Button size="sm" variant="ghost" onClick={() => onHistory?.(plan)}>{t("history")}</Button>
                  <Button size="sm" variant="ghost" className="text-destructive" onClick={() => onDeletePlan?.(plan.id)}>{t("delete")}</Button>
                </>} />;
            })}
            {debts.map((debt) => <InstallmentCard key={debt.id} name={debt.name} source={manualSource(debt.credit_card, t("card_debt_type"))}
              details={[
                { label: t("card_debt_original_amount"), value: money(debt.original_amount, debt.currency) },
                { label: t("card_debt_balance"), value: money(debt.balance, debt.currency), highlight: true },
                ...(debt.balance && debt.minimum ? [{ label: t("card_debt_minimum"), value: money(Math.min(debt.minimum, debt.balance), debt.currency) }] : []),
                { label: t("next_payment"), value: !debt.balance ? t("paid") : debt.next_date ? formatDate(debt.next_date) : "—" },
                ...(debt.last_paid_date ? [{ label: t("card_debt_last_payment"), value: `${money(debt.last_paid_amount, debt.currency)} · ${formatDate(debt.last_paid_date)}` }] : []),
              ]} actions={<>
                {debt.balance > 0 && <Button size="sm" onClick={() => onPayDebt?.(debt)}>{t("card_debt_record_payment")}</Button>}
                <Button size="sm" variant="outline" onClick={() => onEditDebt?.(debt)}>{t("edit")}</Button>
                <Button size="sm" variant="ghost" className="text-destructive" onClick={() => onDeleteDebt?.(debt)}>{t("delete")}</Button>
              </>} />)}
            {plans.map((plan) => (
              <InstallmentCard key={plan.id} name={plan.name} fromStatement
                source={[installmentCardName(plan), plan.projected
                  ? `${periodName(plan.period)} · ${t("spending_installment_estimated")}`
                  : t("spending_installment_statement", { period: periodName(plan.period) }),
                ].filter(Boolean).join(" · ")}
                details={installmentDetails(plan, !plan.projected)} />
            ))}
          </div>
        )
      ) : (
        <>
          {!bills.length && (
            <div className="rounded-2xl border border-dashed bg-card/30 p-12 text-center backdrop-blur-md">
              <span className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-muted">
                <Receipt className="h-8 w-8 text-muted-foreground/50" aria-hidden="true" />
              </span>
              <p className="text-lg font-medium text-foreground">{t("spending_no_bills")}</p>
            </div>
          )}
          <div className="space-y-4">
            {[...billGroups].map(([period, group], index) => (
              <div key={period || month} className="space-y-3">
                {index > 0 && <Separator className="w-60 max-w-full" />}
                {year && (
                  <h3 className="text-sm font-medium capitalize text-muted-foreground">
                    {periodName(period)}
                  </h3>
                )}
                <div
                  className={
                    layout === "list"
                      ? "space-y-2"
                      : "grid grid-cols-1 items-start gap-4 md:grid-cols-2 lg:grid-cols-3"
                  }
                >
                  {group.map((bill) => (
                    <BillCard
                      key={bill.id}
                      bill={bill}
                      layout={layout}
                      today={today}
                      providerName={choiceFor(bill)?.provider_name}
                      providerKnown={!!findLogoService(bill.name) || !!choiceFor(bill)}
                      onChooseProvider={() =>
                        setProviderFor({
                          name: bill.name,
                          month: bill.date.slice(0, 7),
                          rowId: bill.provider_row_id,
                        })
                      }
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
          {bills.length > limit && (
            <Button variant="outline" onClick={() => setLimit((value) => value + 20)}>
              {t("spending_show_more")}
            </Button>
          )}
        </>
      )}
      <footer className="flex items-start gap-2 border-t pt-2 text-xs">
        {section === "installments" ? (
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-start gap-2">
              <Lightbulb
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400"
                aria-hidden="true"
              />
              <p className="leading-relaxed text-muted-foreground">
                {t("spending_installments_info")}
              </p>
            </div>
            {totals.length > 0 && (
              <dl className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <dt className="text-muted-foreground">{t("spending_installments_month_total")}</dt>
                <dd className="flex flex-wrap gap-x-3 text-sm font-semibold tabular-nums">
                  {totals.map((total) => (
                    <span key={total.currency} className="amount-marker-highlight">
                      {money(total.amount, total.currency)}
                    </span>
                  ))}
                </dd>
              </dl>
            )}
          </div>
        ) : (
          <>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 shrink-0 text-amber-600 dark:text-amber-400"
                  aria-label={t("more_info")}
                  title={t("more_info")}
                >
                  <Lightbulb className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </PopoverTrigger>
              <PopoverContent
                side="top"
                align="start"
                className="max-w-[calc(100vw-2rem)] p-3 text-xs leading-relaxed text-muted-foreground"
              >
                {t("spending_bills_info")}
              </PopoverContent>
            </Popover>
            <div className="min-w-0 space-y-0.5 pt-0.5">
              {totals.length > 0 && (
                <dl className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <dt className="text-muted-foreground">
                    {t(year ? "spending_year_total" : "spending_month_total")}
                  </dt>
                  <dd className="flex flex-wrap gap-x-3 text-sm font-semibold tabular-nums">
                    {totals.map((total) => (
                      <span
                        key={total.currency}
                        className={!year ? "amount-marker-highlight" : undefined}
                      >
                        {total.currency === "TRY"
                          ? `${total.amount.toFixed(2)}TL`
                          : money(total.amount, total.currency)}
                      </span>
                    ))}
                  </dd>
                </dl>
              )}
              {amountsPending > 0 && (
                <p className="leading-relaxed text-muted-foreground">
                  {t("spending_bills_amounts_pending", { count: amountsPending })}
                </p>
              )}
            </div>
          </>
        )}
      </footer>
      {providerFor && (
        <MerchantProviderDialog
          key={`${providerFor.name}-${providerFor.month}-${providerFor.rowId}`}
          {...providerFor}
          onClose={() => setProviderFor(null)}
        />
      )}
    </section>
  );
}
