import { Portal as TooltipPortal } from "@radix-ui/react-tooltip";
import { useTranslation } from "react-i18next";

import { STATISTICS_COLORS } from "@/components/statistics/constants";
import type { StatisticsAmountTrend } from "@/components/statistics/statistics.types";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export function StatisticsMonthlyAmounts({
  year,
  months,
  period,
  trends,
  formatValue,
  monthName,
  onMonthChange,
}: {
  year: number;
  months: string[];
  period: string;
  trends: StatisticsAmountTrend[];
  formatValue: (amount: number) => string;
  monthName: (month: string, short?: boolean) => string;
  onMonthChange: (month: string) => void;
}) {
  const { t } = useTranslation();
  const series = trends
    .filter((trend) => trend.points.some((point) => point.hasRecordedAmount))
    .map((trend, index) => ({
      ...trend,
      color: STATISTICS_COLORS[index % STATISTICS_COLORS.length],
    }));
  const maxAmount = series.reduce(
    (largest, item) => Math.max(largest, ...item.points.map((point) => point.amount)),
    1,
  );
  const barsByMonth = months.map((month, index) => ({
    month,
    bars: series.flatMap(({ id, name, color, points }) => {
      const { amount, hasRecordedAmount } = points[index];
      return hasRecordedAmount ? [{ id, name, color, amount }] : [];
    }),
  }));
  const maxBars = Math.max(0, ...barsByMonth.map(({ bars }) => bars.length));

  return (
    <div className="space-y-4 overflow-hidden rounded-3xl border bg-card p-4 sm:p-5">
      <h3 className="text-sm font-semibold">{t("finance_stats_monthly", { year })}</h3>
      {series.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("finance_stats_empty")}</p>
      ) : (
        <>
          <ul className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted-foreground">
            {series.map((item) => (
              <li key={item.id} className="flex min-w-0 items-center gap-1.5">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: item.color }}
                  aria-hidden="true"
                />
                <span className="break-words">{item.name}</span>
              </li>
            ))}
          </ul>
          <TooltipProvider delayDuration={100}>
            <div className="overflow-x-auto p-1">
              <div
                className="grid grid-cols-12 gap-2"
                style={{ minWidth: Math.max(660, months.length * (24 + maxBars * 16)) }}
                role="group"
                aria-label={t("finance_stats_select_month")}
              >
                {barsByMonth.map(({ month, bars }) => {
                  const label = monthName(month);
                  return (
                    <Tooltip key={month}>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          aria-pressed={period === month}
                          aria-label={label}
                          onClick={() => onMonthChange(month)}
                          className={cn(
                            "min-w-0 rounded-xl px-2 py-3 text-center transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                            period === month && "bg-muted/50 ring-1 ring-inset ring-primary/50",
                          )}
                        >
                          <span
                            className="flex h-36 items-end justify-center gap-0.5 border-b border-border"
                            aria-hidden="true"
                          >
                            {bars.map((bar) => (
                              <span
                                key={bar.id}
                                className="w-3 shrink-0 rounded-t-sm hover:brightness-125"
                                style={{
                                  backgroundColor: bar.color,
                                  height: `max(2px, ${(bar.amount / maxAmount) * 100}%)`,
                                }}
                              />
                            ))}
                          </span>
                          <span className="mt-3 block text-xs font-medium">
                            {monthName(month, true)}
                          </span>
                        </button>
                      </TooltipTrigger>
                      {bars.length > 0 && (
                        <TooltipPortal>
                          <TooltipContent
                            side="top"
                            sideOffset={8}
                            collisionPadding={8}
                            className="max-h-[var(--radix-tooltip-content-available-height)] max-w-[min(24rem,calc(100vw_-_1rem))] overflow-y-auto rounded-xl bg-card px-4 py-3 text-xs text-card-foreground"
                          >
                            <p className="mb-2 font-semibold">{label}</p>
                            <ul className="space-y-1.5">
                              {bars.map((bar) => (
                                <li key={bar.id} className="flex items-baseline gap-4">
                                  <span className="flex min-w-0 flex-1 items-baseline gap-2">
                                    <span
                                      className="h-2 w-2 shrink-0 rounded-full"
                                      style={{ backgroundColor: bar.color }}
                                      aria-hidden="true"
                                    />
                                    <span className="min-w-0 break-words">{bar.name}</span>
                                  </span>
                                  <span className="shrink-0 font-semibold tabular-nums text-primary">
                                    {formatValue(bar.amount)}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </TooltipContent>
                        </TooltipPortal>
                      )}
                    </Tooltip>
                  );
                })}
              </div>
            </div>
          </TooltipProvider>
          <p className="text-xs text-muted-foreground">{t("finance_stats_click_month")}</p>
        </>
      )}
    </div>
  );
}
