import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, ArrowUpDown, FileUp, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { SelectionCheckbox } from "@/components/settings/shared/BulkSettingsActions";
import { UtilityBillDialog } from "@/components/statistics/UtilityBillDialog";
import { UtilityBillTrendChart } from "@/components/statistics/UtilityBillTrendChart";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Switch } from "@/components/ui/switch";
import { ThemedSelect } from "@/components/ui/themed-select";
import { useAuth } from "@/contexts/AuthContext";
import { historyMonth } from "@/lib/costHistory";
import { resolveLocale } from "@/lib/locale";
import { numberFormatter } from "@/lib/numberFormat";
import { utilityBillTrends } from "@/lib/utilityBillStatistics";
import { cn, formatCurrency } from "@/lib/utils";
import {
  UTILITY_BILL_KINDS,
  type UtilityBill,
  type UtilityBillKind,
  utilityBillsService,
} from "@/services/utilityBills";

type BillSortKey = "name" | "kind" | "usage" | "amount";
type BillSort = { key: BillSortKey; direction: "ascending" | "descending" };

export function UtilityBillStatistics({ currentYear }: { currentYear: number }) {
  const { user } = useAuth();
  const { t, i18n } = useTranslation();
  const locale = resolveLocale(i18n);
  const queryClient = useQueryClient();
  const queryKey = ["utility-bills", user?.id ?? ""] as const;
  const query = useQuery({
    queryKey,
    queryFn: utilityBillsService.list,
    enabled: !!user,
    staleTime: 0,
  });
  const [selectedYear, setYear] = useState<number | null>(null);
  const [kind, setKind] = useState<UtilityBillKind | "">("");
  const [comparePreviousYear, setComparePreviousYear] = useState(true);
  const [sort, setSort] = useState<BillSort | null>(null);
  const [dialog, setDialog] = useState<UtilityBill | "new" | null>(null);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [deleting, setDeleting] = useState<string[] | null>(null);
  const bills = query.data ?? [];
  const billYears = [...new Set(bills.map((bill) => Number(bill.month.slice(0, 4))))].sort(
    (a, b) => b - a,
  );
  const year =
    selectedYear ?? (billYears.includes(currentYear) ? currentYear : (billYears[0] ?? currentYear));
  const years = [...new Set([currentYear, year, ...billYears])].sort((a, b) => b - a);
  const matchingBills = kind ? bills.filter((bill) => bill.kind === kind) : bills;
  const yearBills = matchingBills.filter((bill) => bill.month.startsWith(`${year}-`));
  const kindLabel = (kind: UtilityBillKind) => t(`utility_bill_type_${kind}`);
  if (sort) {
    const { key, direction } = sort;
    const collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
    yearBills.sort((a, b) => {
      const order =
        key === "name"
          ? collator.compare(a.name, b.name)
          : key === "kind"
            ? collator.compare(kindLabel(a.kind), kindLabel(b.kind))
            : a[key] - b[key];
      return direction === "ascending" ? order : -order;
    });
  }
  const hasPreviousYear = matchingBills.some((bill) => bill.month.startsWith(`${year - 1}-`));
  const selectedIds = bills.filter((bill) => selected.has(bill.id)).map((bill) => bill.id);
  const allSelected = selectedIds.length === bills.length;
  const visibleIds = new Set(yearBills.map((bill) => bill.id));
  const deletingAcrossFilters = deleting?.some((id) => !visibleIds.has(id));
  const trends = utilityBillTrends(matchingBills, year, comparePreviousYear && hasPreviousYear).sort(
    (a, b) => a.name.localeCompare(b.name, locale),
  );
  const chartGroups = (["water", "gas", "electricity"] as const)
    .map((kind) => ({ kind, series: trends.filter((trend) => trend.kind === kind) }))
    .filter((group) => group.series.length > 0);
  const showTwoColumns = chartGroups.filter((group) => group.kind !== "electricity").length > 1;
  const monthName = (month: string, short = false, includeYear = !short) =>
    historyMonth(month.replace("-", "/"), locale, !short, includeYear);
  const quantity = numberFormatter({ maximumFractionDigits: 6 });

  function sortableHeader(key: BillSortKey, label: string) {
    const direction = sort?.key === key ? sort.direction : undefined;
    const SortIcon =
      direction === "ascending" ? ArrowUp : direction === "descending" ? ArrowDown : ArrowUpDown;
    return (
      <th
        scope="col"
        aria-sort={direction}
        className={cn("px-4 py-2 font-medium", (key === "usage" || key === "amount") && "text-right")}
      >
        <button
          type="button"
          className={cn(
            "inline-flex cursor-pointer items-center gap-1.5 rounded-sm hover:text-foreground focus-visible:outline focus-visible:outline-ring",
            direction && "text-foreground",
          )}
          onClick={() =>
            setSort((previous) => ({
              key,
              direction:
                previous?.key === key && previous.direction === "ascending"
                  ? "descending"
                  : "ascending",
            }))
          }
        >
          {label}
          <SortIcon aria-hidden="true" className="size-3 shrink-0" />
        </button>
      </th>
    );
  }

  const remove = useMutation({
    mutationFn: async (ids: string[]) => {
      if (ids.length === 1) await utilityBillsService.remove(ids[0]);
      else await utilityBillsService.removeBatch(ids);
    },
    onSuccess: async (_, ids) => {
      const deleted = new Set(ids);
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData<UtilityBill[]>(queryKey, (previous) =>
        previous?.filter((bill) => !deleted.has(bill.id)),
      );
      setSelected((previous) => new Set([...previous].filter((id) => !deleted.has(id))));
      await queryClient.invalidateQueries({ queryKey });
    },
  });
  function onSaved(saved: UtilityBill[], hasRemainingDrafts: boolean) {
    const ids = new Set(saved.map((bill) => bill.id));
    queryClient.setQueryData<UtilityBill[]>(queryKey, (previous = []) =>
      [...saved, ...previous.filter((bill) => !ids.has(bill.id))].sort((a, b) =>
        b.month.localeCompare(a.month),
      ),
    );
    void queryClient.invalidateQueries({ queryKey });
    setYear(Math.max(...saved.map((bill) => Number(bill.month.slice(0, 4)))));
    setSelected(new Set());
    if (!hasRemainingDrafts) setDialog(null);
  }

  return (
    <section
      className="history-chart-card space-y-4 rounded-3xl border bg-card p-4 sm:p-5"
      aria-label={t("utility_bill_tracking")}
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold">{t("utility_bill_tracking")}</h3>
          <p className="text-xs text-muted-foreground">{t("utility_bill_tracking_source")}</p>
          <p className="max-w-xl text-xs leading-relaxed text-muted-foreground">
            {t("utility_bill_calculation")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ThemedSelect
            value={year}
            aria-label={t("history_select_year")}
            onChange={(event) => setYear(Number(event.target.value))}
          >
            {years.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </ThemedSelect>
          <ThemedSelect
            value={kind}
            aria-label={t("utility_bill_type")}
            onChange={(event) => setKind(event.target.value as UtilityBillKind | "")}
          >
            <option value="">{t("utility_bill_all_types")}</option>
            {UTILITY_BILL_KINDS.map((value) => (
              <option key={value} value={value}>
                {t(`utility_bill_type_${value}`)}
              </option>
            ))}
          </ThemedSelect>
          {hasPreviousYear && (
            <label className="flex cursor-pointer items-center gap-2 px-1 text-xs">
              <Switch checked={comparePreviousYear} onCheckedChange={setComparePreviousYear} />
              {t("utility_bill_compare_previous_year", { year: year - 1 })}
            </label>
          )}
          <Button type="button" variant="outline" onClick={() => setDialog("new")}>
            <FileUp className="mr-2 h-4 w-4" aria-hidden="true" />
            {t("utility_bill_import")}
          </Button>
        </div>
      </header>

      {query.isPending ? (
        <div
          role="status"
          aria-label={t("loading")}
          className="h-32 animate-pulse rounded-xl bg-muted motion-reduce:animate-none"
        />
      ) : query.isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-destructive">
          {t("finance_stats_error")}
          <Button type="button" variant="outline" size="sm" onClick={() => void query.refetch()}>
            {t("finance_retry")}
          </Button>
        </div>
      ) : trends.length ? (
        <div className={cn("grid grid-cols-1 items-start gap-4", showTwoColumns && "xl:grid-cols-2")}>
          {chartGroups.map((group) => (
            <div
              key={group.kind}
              className={cn(
                "grid min-w-0 gap-4",
                showTwoColumns && group.kind === "electricity" && "xl:col-span-2",
              )}
            >
              {group.series.map((series) => (
                <UtilityBillTrendChart
                  key={series.id}
                  series={series}
                  monthName={monthName}
                  wide={group.kind === "electricity"}
                />
              ))}
            </div>
          ))}
        </div>
      ) : (
        <p className="rounded-xl border border-dashed p-5 text-sm text-muted-foreground">
          {t(bills.length ? "finance_stats_empty" : "utility_bill_empty")}
        </p>
      )}

      {bills.length > 0 && (
        <div className="rounded-xl border">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/20 px-4 py-3">
            <h4 className="text-xs font-medium">{t("utility_bill_imported")}</h4>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-primary"
                  checked={allSelected}
                  ref={(element) => {
                    if (element) element.indeterminate = selectedIds.length > 0 && !allSelected;
                  }}
                  disabled={remove.isPending}
                  onChange={() =>
                    setSelected(new Set(allSelected ? [] : bills.map((bill) => bill.id)))
                  }
                />
                {t("select_all")}
              </label>
              {selectedIds.length > 0 && (
                <>
                  <span className="text-xs text-muted-foreground">
                    {t("selected_items", { count: selectedIds.length })}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="text-destructive"
                    disabled={remove.isPending}
                    onClick={() => setDeleting(selectedIds)}
                  >
                    <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
                    {t("delete_selected")}
                  </Button>
                </>
              )}
            </div>
          </div>
          <div className="overflow-x-auto" hidden={yearBills.length === 0}>
            <div
              aria-label={t("utility_bill_imported")}
              role="region"
              tabIndex={0}
              className="monline-scroll max-h-[14.5rem] min-w-max overflow-y-auto scroll-pt-8"
            >
              <table
                className="w-full border-separate border-spacing-0 whitespace-nowrap text-left text-xs"
                aria-label={t("utility_bill_imported")}
              >
                <thead className="sticky top-0 z-10 bg-card text-muted-foreground [&_th]:border-b">
                  <tr className="h-8 [&>th]:py-1">
                    <th scope="col" className="w-10 pl-4">
                      <span className="sr-only">{t("select_all")}</span>
                    </th>
                    {sortableHeader("name", t("utility_bill_name"))}
                    {sortableHeader("kind", t("utility_bill_type"))}
                    <th
                      scope="col"
                      aria-sort={sort ? undefined : "descending"}
                      className="px-4 py-2 font-medium"
                    >
                      {t("utility_bill_invoice_month")}
                    </th>
                    {sortableHeader("usage", t("utility_bill_usage"))}
                    {sortableHeader("amount", t("amount"))}
                    <th scope="col" className="px-4 py-2">
                      <span className="sr-only">{t("edit")}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {yearBills.map((bill) => (
                    <tr key={bill.id} className="h-10 [&:not(:last-child)>*]:border-b">
                      <td className="pl-4">
                        <SelectionCheckbox
                          name={`${bill.name} · ${monthName(bill.month)}`}
                          checked={selected.has(bill.id)}
                          disabled={remove.isPending}
                          onChange={() =>
                            setSelected((previous) => {
                              const next = new Set(previous);
                              if (next.has(bill.id)) next.delete(bill.id);
                              else next.add(bill.id);
                              return next;
                            })
                          }
                        />
                      </td>
                      <th
                        scope="row"
                        title={bill.name}
                        className="max-w-72 truncate px-4 py-2 font-medium"
                      >
                        {bill.name}
                      </th>
                      <td className="px-4 py-2">{kindLabel(bill.kind)}</td>
                      <td className="px-4 py-2">{monthName(bill.month)}</td>
                      <td className="px-4 py-2 text-right tabular-nums">
                        {quantity.format(bill.usage)} {bill.kind === "electricity" ? "kWh" : "m³"}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums">
                        {formatCurrency(bill.amount, bill.currency)}
                      </td>
                      <td className="px-2 text-right">
                        <Button
                          size="icon"
                          type="button"
                          variant="ghost"
                          className="h-8 w-8"
                          aria-label={`${t("edit")} · ${bill.name}`}
                          onClick={() => setDialog(bill)}
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </Button>
                        <Button
                          size="icon"
                          type="button"
                          variant="ghost"
                          className="h-8 w-8 hover:text-destructive"
                          aria-label={`${t("delete")} · ${bill.name}`}
                          disabled={remove.isPending}
                          onClick={() => setDeleting([bill.id])}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
      {remove.isError && (
        <p role="alert" className="text-sm text-destructive">
          {t("spending_bill_failed")}
        </p>
      )}
      {dialog && (
        <UtilityBillDialog
          bill={dialog === "new" ? undefined : dialog}
          names={[...new Set(bills.map((bill) => bill.name))].sort((a, b) =>
            a.localeCompare(b, locale),
          )}
          onClose={() => setDialog(null)}
          onSaved={onSaved}
        />
      )}
      <ConfirmDialog
        confirmOnEnter
        confirmDisabled={remove.isPending}
        open={!!deleting}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={t(deleting && deleting.length > 1 ? "delete_selected" : "utility_bill_delete")}
        description={
          deleting && deleting.length > 1
            ? t(
                deletingAcrossFilters
                  ? "utility_bill_delete_across_filters"
                  : "confirm_delete_selected",
                { count: deleting.length },
              )
            : t("utility_bill_delete_help")
        }
        onConfirm={() => {
          if (deleting && !remove.isPending) remove.mutate(deleting);
        }}
      />
    </section>
  );
}
