import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Banknote,
  ChevronDown,
  Coins,
  DollarSign,
  Euro,
  Pencil,
  PiggyBank,
  Plus,
  Trash2,
} from "lucide-react";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { CurrencyLabel } from "@/components/CurrencyLabel";
import { SummaryCard } from "@/components/dashboard/SummaryCard";
import { FinanceAnimationIcon } from "@/components/FinanceAnimationIcon";
import { PageLoading } from "@/components/PageLoading";
import { SavingsEditor } from "@/components/SavingsEditor";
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
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/contexts/AuthContext";
import { useFinanceCurrency } from "@/hooks/useFinanceCurrency";
import { useNumberLocale } from "@/hooks/useNumberLocale";
import { formatNumber } from "@/lib/numberFormat";
import {
  banknoteDenominations,
  isGoldSavingsAsset,
  isSavingsCurrency,
  type Saving,
  savingsPrecision,
  savingsUnitRate,
  savingsValue,
} from "@/lib/savings";
import { cn, formatCurrency, getCurrencyFractionDigits, getCurrencySymbol } from "@/lib/utils";
import { savingsRatesKey, savingsRatesRefetchInterval, savingsService } from "@/services/savings";

// The last row is reserved for the banknote breakdown when it is open.
const SAVING_CARD_ROWS = 4;

function SavingsBanknoteBreakdown({
  saving,
  denominations,
  locale,
  id,
  expanded,
  onResize,
}: {
  saving: Saving;
  denominations: number[];
  locale: string;
  id: string;
  expanded: boolean;
  onResize: (savingId: string, height: number) => void;
}) {
  const listRef = useRef<HTMLDListElement>(null);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!expanded || !list) return;
    const measure = () => onResize(saving.id, list.getBoundingClientRect().height);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
  }, [expanded, onResize, saving.id]);

  return (
    <dl ref={listRef} id={id} hidden={!expanded} className="space-y-1.5 px-3 pb-2 text-xs">
      {denominations.map((denomination) => (
        <div key={denomination} className="flex flex-wrap justify-between gap-2 tabular-nums">
          <dt>{formatCurrency(denomination, saving.asset, { locale, maximumFractionDigits: 0 })}</dt>
          <dd>× {formatNumber(saving.banknotes?.[denomination] ?? 0, { maximumFractionDigits: 0 }, locale)}</dd>
        </div>
      ))}
    </dl>
  );
}

export function SavingsPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const mainCurrency = useFinanceCurrency({ convert: false });
  const locale = useNumberLocale();
  const queryClient = useQueryClient();
  const key = ["savings", user?.id];
  const ratesKey = savingsRatesKey(user?.id);
  const [selection, setSelection] = useState<{ owner: string; currency: string } | null>(null);
  const currency =
    selection && selection.owner === user?.id ? selection.currency : mainCurrency.currency;
  const [editor, setEditor] = useState<{ saving?: Saving; editBanknotes?: boolean } | null>(null);
  const [editorPending, setEditorPending] = useState(false);
  const [deleting, setDeleting] = useState<Saving | null>(null);
  const [expandedBanknotes, setExpandedBanknotes] = useState<Partial<Record<string, number>>>({});
  const updateBreakdownHeight = useCallback((id: string, height: number) => {
    setExpandedBanknotes((current) =>
      current[id] === undefined || current[id] === height ? current : { ...current, [id]: height },
    );
  }, []);
  const holdings = useQuery({ queryKey: key, queryFn: savingsService.list, enabled: !!user?.id });
  const rates = useQuery({
    queryKey: ratesKey,
    queryFn: savingsService.rates,
    enabled: !!user?.id,
    staleTime: 15000,
    refetchInterval: savingsRatesRefetchInterval,
  });
  const remove = useMutation({
    mutationFn: savingsService.remove,
    onSuccess: () => {
      setDeleting(null);
      toast.success(t("savings_deleted"));
      void queryClient.invalidateQueries({ queryKey: key });
    },
    onError: () => toast.error(t("savings_delete_error")),
  });
  const records = holdings.data || [];
  const valued = records.map((saving) => ({
    saving,
    value: savingsValue(saving, rates.data, currency),
  }));
  const missing = valued.filter((item) => item.value === null).length;
  const scale = 10 ** getCurrencyFractionDigits(currency);
  const total =
    valued.reduce((sum, item) => sum + Math.round((item.value || 0) * scale), 0) / scale;
  const money = (value: number) => formatCurrency(value, currency, { locale });
  const currencyLabel = currency === "TRY" ? "TL" : currency;
  const currencyOptions = [
    ...new Set([
      "TRY",
      "USD",
      "EUR",
      "GBP",
      ...Object.keys(rates.data?.currency_rates || {})
        .filter(isSavingsCurrency)
        .sort(),
      currency,
    ]),
  ];
  const extraCurrencies = [
    ...new Set(
      records
        .map((saving) => saving.asset)
        .filter((asset) => isSavingsCurrency(asset) && asset !== "USD" && asset !== "EUR"),
    ),
  ].sort((a, b) => Number(b === "TRY") - Number(a === "TRY") || a.localeCompare(b));
  const groups = [
    { id: "gold", label: "savings_gold", icon: Coins, accent: "234 179 8" },
    { id: "EUR", label: "savings_asset_EUR", icon: Euro, accent: "59 130 246" },
    { id: "USD", label: "savings_asset_USD", icon: DollarSign, accent: "34 197 94" },
    ...extraCurrencies.map((code) => ({
      id: code,
      label: `savings_asset_${code}`,
      icon: Banknote,
      accent: "20 184 166",
    })),
  ].map((group) => ({
    ...group,
    items: valued.filter(({ saving }) =>
      group.id === "gold" ? isGoldSavingsAsset(saving.asset) : saving.asset === group.id,
    ),
  }));
  const columnRows = 1 + SAVING_CARD_ROWS * Math.max(...groups.map(({ items }) => items.length));

  const renderSavingCard = ({ saving, value }: (typeof valued)[number], index: number) => {
    const isCurrency = isSavingsCurrency(saving.asset);
    const unit = isCurrency
      ? saving.asset === "TRY"
        ? "TL"
        : saving.asset
      : t(saving.asset === "GRA" ? "savings_unit_gram" : "savings_unit_piece");
    const rate = savingsUnitRate(saving.asset, rates.data, currency);
    const denominations = banknoteDenominations(saving.asset);
    const banknotes = saving.banknotes ?? {};
    const breakdown = denominations.filter((denomination) => (banknotes[denomination] ?? 0) > 0);
    const expanded = breakdown.length > 0 && expandedBanknotes[saving.id] !== undefined;
    const breakdownHeight = expanded ? expandedBanknotes[saving.id] ?? 0 : 0;
    const breakdownId = `savings-banknotes-${saving.id}`;
    return (
      <article
        key={saving.id}
        className="group relative mt-4 grid min-w-0 grid-rows-subgrid overflow-hidden rounded-2xl bg-card/60 px-4 pt-4 ring-1 ring-inset ring-border backdrop-blur-sm transition-all duration-300"
        style={{
          gridRow: `${2 + index * SAVING_CARD_ROWS} / span ${expanded ? SAVING_CARD_ROWS : SAVING_CARD_ROWS - 1}`,
        }}
      >
        <div className="mb-3 flex flex-wrap content-start items-start justify-between gap-3">
          <div className="min-w-0 basis-24 flex-1">
            <h2 className="text-sm font-medium text-muted-foreground [overflow-wrap:anywhere]">
              {saving.name}
            </h2>
            <p className="mt-1 text-lg font-bold leading-tight [overflow-wrap:anywhere]">
              {t(`savings_asset_${saving.asset}`, { defaultValue: saving.asset })}
            </p>
          </div>
          <p className="ml-auto max-w-full text-right font-mono text-xl font-extrabold tracking-tight [overflow-wrap:anywhere]">
            {formatNumber(
              saving.quantity,
              { maximumFractionDigits: savingsPrecision(saving.asset) },
              locale,
            )}{" "}
            {unit}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl border bg-background/50 px-3 py-2">
          <p className="text-xs text-muted-foreground">
            {t("savings_value", { currency: currencyLabel })}
          </p>
          <p className="min-w-0 text-sm font-semibold tabular-nums [overflow-wrap:anywhere]">
            {value === null ? t("savings_rate_missing") : money(value)}
          </p>
        </div>

        <div className="flex min-w-0 flex-col gap-4 pb-4" style={{ marginBottom: -breakdownHeight }}>
          <div className="flex min-w-0 flex-col">
            {saving.notes && (
              <p className="mt-3 whitespace-pre-wrap break-words text-xs text-muted-foreground">
                {saving.notes}
              </p>
            )}
            {breakdown.length > 0 && (
              <div className="mt-3 rounded-xl border bg-background/30">
                <Button
                  type="button"
                  variant="ghost"
                  aria-expanded={expanded}
                  aria-controls={breakdownId}
                  className="h-auto w-full justify-between gap-2 whitespace-normal rounded-xl px-3 py-2 text-left text-xs"
                  onClick={() => setExpandedBanknotes((current) => ({
                    ...current,
                    [saving.id]: current[saving.id] === undefined ? 0 : undefined,
                  }))}
                >
                  {t("savings_banknotes")}
                  <ChevronDown className={cn("h-4 w-4 shrink-0", expanded && "rotate-180")} aria-hidden="true" />
                </Button>
                <SavingsBanknoteBreakdown
                  saving={saving}
                  denominations={breakdown}
                  locale={locale}
                  id={breakdownId}
                  expanded={expanded}
                  onResize={updateBreakdownHeight}
                />
              </div>
            )}
            {denominations.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="mt-3 h-auto whitespace-normal px-2 py-1.5 text-xs"
                onClick={() => setEditor({ saving, editBanknotes: true })}
              >
                {t("savings_banknotes_edit")}
              </Button>
            )}
          </div>
          <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t pt-4">
            {rate !== null && (
              <div className="min-w-0 basis-28 flex-1 text-xs">
                <p className="text-muted-foreground">{t("savings_rate")}</p>
                <p className="mt-1 font-medium tabular-nums text-foreground/80 [overflow-wrap:anywhere]">
                  {formatCurrency(rate, currency, {
                    locale,
                    maximumFractionDigits: 2,
                    minimumFractionDigits: 2,
                  })}
                </p>
              </div>
            )}
            <div className="ml-auto flex max-w-full shrink-0 items-center gap-1 rounded-full border bg-background/80 p-1 shadow-sm backdrop-blur">
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="h-7 w-7 rounded-full text-muted-foreground"
                onClick={() => setEditor({ saving })}
                aria-label={`${t("edit")}: ${saving.name}`}
                title={t("edit")}
              >
                <Pencil className="h-3.5 w-3.5" />
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="h-7 w-7 rounded-full text-muted-foreground"
                onClick={() => setDeleting(saving)}
                aria-label={`${t("delete")}: ${saving.name}`}
                title={t("delete")}
              >
                <Trash2 className="h-3.5 w-3.5 text-destructive" />
              </Button>
            </div>
          </div>
        </div>
        {/* Reserve expansion space without increasing the shared height of closed cards. */}
        {expanded && <div aria-hidden="true" style={{ height: breakdownHeight }} />}
      </article>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-end gap-4">
        <div className="flex flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Label htmlFor="savings-display-currency" className="text-xs text-muted-foreground">
              {t("savings_display_currency")}
            </Label>
            <Select
              value={currency}
              onValueChange={(code) =>
                setSelection({ owner: user?.id || "", currency: code })
              }
            >
              <SelectTrigger id="savings-display-currency" className="h-10 w-auto min-w-[10.5rem] gap-3 rounded-xl"><SelectValue /></SelectTrigger>
              <SelectContent>
              {currencyOptions.map((code) => {
                const symbol = getCurrencySymbol(code, locale);
                return (
                  <SelectItem key={code} value={code} textValue={`${code} ${symbol}`}><CurrencyLabel code={code} symbol={symbol} /></SelectItem>
                );
              })}
              </SelectContent>
            </Select>
          </div>
          <Button onClick={() => setEditor({})}>
            <Plus className="mr-2 h-4 w-4" />
            {t("savings_add")}
          </Button>
        </div>
      </div>

      {holdings.isPending || mainCurrency.currencies.isPending ? (
        <PageLoading />
      ) : holdings.isError || !mainCurrency.main ? (
        <div role="alert" className="rounded-xl border border-destructive/30 p-5 text-sm">
          <p>{t("savings_load_error")}</p>
          <Button
            className="mt-3"
            variant="outline"
            onClick={() =>
              void Promise.all([holdings.refetch(), mainCurrency.currencies.refetch()])
            }
          >
            {t("savings_retry")}
          </Button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,180px),1fr))] gap-x-4">
            {groups.map(({ id, label, icon: Icon, accent, items }) => {
              const unavailable = items.some((item) => item.value === null);
              const sum =
                items.reduce((value, item) => value + Math.round((item.value || 0) * scale), 0) /
                scale;
              const animation =
                id === "gold" ? "gold" : id === "USD" ? "dollar" : id === "EUR" ? "euro" : null;
              return (
                <section
                  key={id}
                  className="grid min-w-0 grid-rows-subgrid pb-4"
                  style={{ gridRow: `span ${columnRows}` }}
                  aria-label={t(label, { defaultValue: id })}
                >
                  <div className={animation ? "finance-animated-card" : undefined}>
                    <SummaryCard
                      title={t(label, { defaultValue: id })}
                      value={unavailable ? "—" : money(sum)}
                      icon={
                        animation ? (
                          <FinanceAnimationIcon
                            asset={animation}
                            fallback={<Icon aria-hidden="true" />}
                          />
                        ) : (
                          <Icon aria-hidden="true" />
                        )
                      }
                      accent={accent}
                      description={t("savings_entry_count", { count: items.length })}
                    />
                  </div>
                  {items.map(renderSavingCard)}
                </section>
              );
            })}
            <div
              className="grid min-w-0 grid-rows-subgrid pb-4 [grid-column-end:-1]"
              style={{ gridRow: `span ${columnRows}` }}
            >
              <div className="finance-animated-card">
                <SummaryCard
                  title={t(missing ? "savings_partial_total" : "savings_total")}
                  value={records.length > 0 && missing === records.length ? "—" : money(total)}
                  icon={
                    <FinanceAnimationIcon
                      asset="wallet"
                      fallback={
                        <span
                          aria-hidden="true"
                          className="inline-flex h-[22px] w-[22px] items-center justify-center text-xl leading-none"
                        >
                          💰
                        </span>
                      }
                    />
                  }
                  accent="139 92 246"
                  description={t("savings_entry_count", { count: records.length })}
                />
              </div>
            </div>
          </div>

          {records.length === 0 && (
            <div className="flex flex-col items-center rounded-2xl border border-dashed px-6 py-14 text-center">
              <PiggyBank className="mb-4 h-12 w-12 text-primary/70" />
              <h2 className="font-semibold">{t("savings_empty_title")}</h2>
              <p className="mt-2 max-w-md text-sm text-muted-foreground">
                {t("savings_empty_help")}
              </p>
              <Button className="mt-5" onClick={() => setEditor({})}>
                <Plus className="mr-2 h-4 w-4" />
                {t("savings_add")}
              </Button>
            </div>
          )}
        </>
      )}

      <Dialog
        open={editor !== null}
        onOpenChange={(open) => {
          if (!open && !editorPending) setEditor(null);
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          {editor && (
            <SavingsEditor
              key={editor.saving?.id || "new"}
              saving={editor.saving}
              rates={rates.data}
              currency={currency}
              editBanknotes={editor.editBanknotes}
              onPendingChange={setEditorPending}
              onCancel={() => setEditor(null)}
              onSaved={() => {
                setEditor(null);
                void queryClient.invalidateQueries({ queryKey: key });
              }}
            />
          )}
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open && !remove.isPending) setDeleting(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("savings_delete_title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("savings_delete_help", { name: deleting?.name })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={remove.isPending}
              className="bg-destructive text-destructive-foreground"
              onClick={(event) => {
                event.preventDefault();
                if (deleting) remove.mutate(deleting.id);
              }}
            >
              {t(remove.isPending ? "loading" : "delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
