import { type ReactNode, useId } from "react";
import { useTranslation } from "react-i18next";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ComposedChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import type { StatisticsAmountTrend } from "@/components/statistics/statistics.types";
import { StatisticsYearLegend } from "@/components/statistics/StatisticsYearLegend";
import { chartYearLine } from "@/lib/chartYear";
import { historyMonth } from "@/lib/costHistory";
import { resolveLocale } from "@/lib/locale";
import { numberFormatter } from "@/lib/numberFormat";
import { cn } from "@/lib/utils";

const areaOpacity = 0.12;

export function StatisticsAmountTrends({
  title,
  source,
  controls,
  trends,
  trendYears,
  formatValue,
  currencySymbol,
}: {
  title: string;
  source?: string;
  controls?: ReactNode;
  trends: StatisticsAmountTrend[];
  trendYears?: number[];
  formatValue: (amount: number) => string;
  currencySymbol: string;
}) {
  const { t, i18n } = useTranslation();
  const headingId = useId();
  const locale = resolveLocale(i18n);
  const color = "var(--history-line)";
  const tick = { fontSize: 11, fill: "hsl(var(--muted-foreground))" };
  const axisNumber = numberFormatter({ notation: "compact", maximumFractionDigits: 2 });
  const baseYear = trendYears?.[0];
  const Chart = baseYear === undefined ? AreaChart : ComposedChart;
  const monthName = (month: string, short = false) =>
    historyMonth(month, locale, !short, !short && baseYear === undefined);

  return (
    <section
      aria-labelledby={headingId}
      className="history-chart-card space-y-4 rounded-3xl border bg-card p-4 sm:p-5"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 id={headingId} className="text-sm font-semibold">
            {title}
          </h3>
          {source && <p className="text-xs text-muted-foreground">{source}</p>}
          {trends.length > 0 && (
            <p className="text-xs text-muted-foreground">{t("statistics_amount_trends_zero")}</p>
          )}
        </div>
        {controls}
      </header>
      {trends.length === 0 ? (
        <p className="py-4 text-sm text-muted-foreground">{t("finance_stats_empty")}</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {trends.map(({ id, name, points }) => {
            const basePoints = baseYear === undefined
              ? points
              : points.filter((point) => point.month.startsWith(`${baseYear}/`));
            const recorded = basePoints.filter((point) => point.hasRecordedAmount);
            const first = recorded[0];
            const last = recorded.at(-1);
            const change =
              first && last && first !== last
                ? Number((last.amount - first.amount).toFixed(2))
                : null;
            const chartYears = (trendYears ?? []).filter((year) =>
              points.some((point) => point.hasRecordedAmount && point.month.startsWith(`${year}/`)),
            );
            const amounts = new Map(points.map((point) => [point.month, point.amount]));
            const chartPoints = baseYear === undefined
              ? points
              : basePoints.map(({ month }) => ({
                  month,
                  amounts: Object.fromEntries(chartYears.map((year) => [
                    year, amounts.get(`${year}${month.slice(4)}`),
                  ])),
                }));

            return (
              <figure key={id} className="min-w-0 overflow-hidden rounded-2xl border bg-muted/10">
                <figcaption className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b px-4 py-3">
                  <h4 className="min-w-0 break-words text-sm font-medium">{name}</h4>
                  {change !== null && first && last && (
                    <p className="text-xs tabular-nums text-muted-foreground">
                      <span
                        className={cn(
                          "font-medium",
                          change > 0 && "text-rose-700 dark:text-rose-400",
                          change < 0 && "text-emerald-700 dark:text-emerald-400",
                        )}
                      >
                        {`${change > 0 ? "+" : ""}${formatValue(change)}`}
                      </span>{" "}
                      ({monthName(first.month, true)} – {monthName(last.month, true)})
                    </p>
                  )}
                </figcaption>
                {baseYear !== undefined && (
                  <div className="px-4 pt-2">
                    <StatisticsYearLegend baseYear={baseYear} years={chartYears} />
                  </div>
                )}
                <div className="h-56 w-full min-w-0 bg-background/50">
                  <ResponsiveContainer width="100%" height="100%">
                    <Chart
                      data={chartPoints}
                      margin={{ top: 14, right: 18, bottom: 4 }}
                      accessibilityLayer
                    >
                      <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 3" />
                      <XAxis
                        dataKey="month"
                        tickFormatter={(month: string) => monthName(month, true)}
                        tick={tick}
                        axisLine={false}
                        tickLine={false}
                        interval="preserveStartEnd"
                        minTickGap={10}
                      />
                      <YAxis
                        tickFormatter={(value: number) =>
                          `${axisNumber.format(value)}${currencySymbol}`
                        }
                        tick={tick}
                        axisLine={false}
                        tickLine={false}
                        tickCount={5}
                        width={68}
                      />
                      <Tooltip<number, string>
                        labelFormatter={(month) => monthName(String(month))}
                        formatter={(value, name) => [
                          formatValue(value), baseYear === undefined ? t("amount") : name,
                        ]}
                        wrapperStyle={baseYear === undefined ? undefined : { pointerEvents: "auto" }}
                        contentStyle={{
                          background: "hsl(var(--card))",
                          borderColor: "hsl(var(--border))",
                          borderRadius: 12,
                          ...(baseYear !== undefined && { maxHeight: 180, overflowY: "auto" }),
                        }}
                        itemStyle={{ color: "hsl(var(--foreground))" }}
                        cursor={{ stroke: "hsl(var(--muted-foreground))", strokeDasharray: "3 4" }}
                      />
                      {baseYear === undefined ? (
                        <Area
                          type="linear"
                          dataKey="amount"
                          stroke={color}
                          strokeWidth={2}
                          fill={color}
                          fillOpacity={areaOpacity}
                          dot={{ r: 3, fill: color, strokeWidth: 0 }}
                          activeDot={{ r: 4, fill: color, strokeWidth: 0 }}
                          isAnimationActive={false}
                        />
                      ) : chartYears.map((year) => {
                        const { color, dash } = chartYearLine(year, baseYear);
                        return (
                          <Area
                            key={year}
                            type="linear"
                            dataKey={`amounts.${year}`}
                            name={String(year)}
                            stroke={color}
                            strokeDasharray={dash}
                            strokeWidth={2}
                            fill={color}
                            fillOpacity={areaOpacity}
                            dot={{ r: 3, fill: color, strokeWidth: 0 }}
                            activeDot={{ r: 4, fill: color, strokeWidth: 0 }}
                            isAnimationActive={false}
                          />
                        );
                      })}
                    </Chart>
                  </ResponsiveContainer>
                </div>
              </figure>
            );
          })}
        </div>
      )}
    </section>
  );
}
