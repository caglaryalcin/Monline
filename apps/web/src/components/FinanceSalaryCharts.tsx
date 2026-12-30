import { useId, useLayoutEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Customized,
  ResponsiveContainer,
  Tooltip,
  type TooltipProps,
  XAxis,
  YAxis,
} from "recharts";

import { Button } from "@/components/ui/button";
import { useFinanceCurrencyValue } from "@/contexts/FinanceCurrencyContext";
import { type FinanceData, salaryAnalysis, type SalaryTag } from "@/lib/finance";
import { resolveLocale } from "@/lib/locale";
import { SALARY_TAG_STYLES } from "@/lib/salaryTagStyles";
import { cn, formatCurrency, formatMultiplier, getCurrencyFractionDigits } from "@/lib/utils";

type SalaryChartId = "rates" | "currency" | "minimum" | "multiple";
type ChartKey = "salary" | "usdSalary" | "eurSalary" | "minimumWage" | "multiple";
type ChartUnit = string;
type ChartSeries = { key: ChartKey; label: string; color: string; unit: ChartUnit };
type ChartPoint = { month: string; salaryTag?: SalaryTag | "" } & Record<ChartKey, number | null>;
type PlottedPoint = { x: number; y: number | null; payload: ChartPoint };
type Plot = { left: number; width: number };
type Bubble = { left: number; top: number; size: number };

const bubbleHeight = 21;
const bubblePadding = 7;
const taggedDotRadius = 5;

// A steep line can cross a bubble even when neither endpoint lies inside it.
function highestLine(series: PlottedPoint[][], left: number, right: number) {
  let highest = Infinity;
  for (const points of series) {
    for (const [index, { x, y }] of points.entries()) {
      if (y == null) continue;
      if (x >= left && x <= right) highest = Math.min(highest, y);
      const next = points[index + 1];
      if (next?.y == null || next.x <= left || x >= right || next.x <= x) continue;
      const peakX = next.y < y ? Math.min(next.x, right) : Math.max(x, left);
      const peakY = y + ((next.y - y) * (peakX - x)) / (next.x - x);
      highest = Math.min(highest, peakY);
    }
  }
  return highest;
}

function placeBubble(
  x: number,
  y: number,
  size: number,
  plot: Plot,
  series: PlottedPoint[][],
  occupied: Bubble[],
) {
  const inset = Math.max(8, size / 5);
  const starts = [x - size / 2, x - size + inset, x - inset, x - size + 8, x - 8].map((left) =>
    Math.max(plot.left - 6, Math.min(left, plot.left + plot.width + 6 - size)),
  );
  // Try the centered position first, then slide sideways or stack above earlier labels.
  let best: Bubble = { left: starts[0], top: -Infinity, size };
  for (const left of new Set(starts)) {
    const right = left + size;
    let bottom = Math.min(y - 13, highestLine(series, left - 6, right + 6) - 6);
    for (const box of occupied) {
      if (left >= box.left + box.size + 4 || right <= box.left - 4) continue;
      if (bottom > box.top - 4 && bottom - bubbleHeight < box.top + bubbleHeight + 4)
        bottom = box.top - 4;
    }
    const top = bottom - bubbleHeight;
    if (top > best.top) best = { left, top, size };
    if (bottom === y - 13) break;
  }
  // Check obstacles from bottom to top so pushing a bubble up can't introduce a new overlap.
  occupied.push(best);
  occupied.sort((a, b) => b.top - a.top);
  return best;
}

function SalaryChartLabels({
  formattedGraphicalItems,
  offset,
  onExtraSpace,
}: {
  formattedGraphicalItems?: { props: { points: PlottedPoint[] } }[];
  offset?: Plot;
  onExtraSpace: (height: number) => void;
}) {
  const { t } = useTranslation();
  const labels = useMemo(() => {
    if (!formattedGraphicalItems?.length || !offset || offset.width < 20) return [];
    const series = formattedGraphicalItems.map((item) => item.props.points);
    const context = document.createElement("canvas").getContext("2d");
    if (context) context.font = "600 11px Geist, Arial, sans-serif";
    const occupied: Bubble[] = [];

    // Give recent changes priority. Each month needs just one label above its highest dot.
    const events = series[0].flatMap(({ x, payload }, index) => {
      const tag = payload.salaryTag;
      if (!tag) return [];
      const y = Math.min(...series.map((points) => points[index].y ?? Infinity));
      return Number.isFinite(y) ? [{ month: payload.month, tag, x, y }] : [];
    });
    return events.reverse().map((event) => {
      const label = t(`finance_salary_tag_${event.tag}`);
      const textWidth = context?.measureText(label).width ?? label.length * 6;
      const size = Math.min(Math.ceil(textWidth) + 2 * bubblePadding, offset.width + 12);
      const box = placeBubble(event.x, event.y, size, offset, series, occupied);
      return { ...event, ...box, label, textWidth };
    });
  }, [formattedGraphicalItems, offset, t]);

  const extraSpace = Math.ceil(Math.max(0, ...labels.map((label) => 6 - label.top)));
  useLayoutEffect(() => onExtraSpace(extraSpace), [extraSpace, onExtraSpace]);

  return (
    <g pointerEvents="none" fontSize={11} fontWeight={600} textAnchor="middle">
      {labels.map(({ month, tag, x, y, top }) => (
        <line
          key={month}
          className={SALARY_TAG_STYLES[tag].text}
          x1={x}
          x2={x}
          y1={y - taggedDotRadius - 0.5}
          y2={top + bubbleHeight}
          stroke="currentColor"
          strokeOpacity={0.65}
        />
      ))}
      {labels.map(({ month, tag, label, left, top, size, textWidth }) => (
        <g key={month} className={SALARY_TAG_STYLES[tag].text}>
          <rect
            x={left}
            y={top}
            width={size}
            height={bubbleHeight}
            rx={8}
            fill="color-mix(in srgb, currentColor 12%, hsl(var(--card)))"
            stroke="currentColor"
            strokeOpacity={0.38}
          />
          <text
            x={left + size / 2}
            y={top + 14}
            fill="currentColor"
            textLength={textWidth > size - 2 * bubblePadding ? size - 2 * bubblePadding : undefined}
            lengthAdjust="spacingAndGlyphs"
          >
            {label}
          </text>
        </g>
      ))}
    </g>
  );
}

function SalaryChartDot({
  cx,
  cy,
  payload,
  seriesKey,
  color,
  active = false,
}: {
  cx?: number;
  cy?: number;
  payload?: ChartPoint;
  seriesKey: ChartKey;
  color: string;
  active?: boolean;
}) {
  const value = payload?.[seriesKey];
  if (cx == null || cy == null || typeof value !== "number" || !Number.isFinite(value))
    return <g />;
  const tag = payload?.salaryTag;
  const radius = tag ? taggedDotRadius : 3.5;
  return (
    <circle
      cx={cx}
      cy={cy}
      r={active ? radius + 2.5 : radius}
      className={tag ? SALARY_TAG_STYLES[tag].text : undefined}
      fill={tag ? "currentColor" : color}
      stroke="hsl(var(--card))"
      strokeWidth={active ? 2 : 1}
    />
  );
}

function SalaryChartTooltip({
  active,
  payload,
  label,
  series,
  salaryTag,
  formatValue,
  formatMonth,
}: TooltipProps<number, string> & {
  series: ChartSeries[];
  salaryTag?: SalaryTag | "";
  formatValue: (value: number, unit: ChartUnit) => string;
  formatMonth: (month: string) => string;
}) {
  const { t } = useTranslation();
  if (!active || !payload?.length) return null;
  const sortedValues = series
    .flatMap((item) => {
      const value = payload.find((entry) => entry.dataKey === item.key)?.value;
      return typeof value === "number" && Number.isFinite(value) ? [{ item, value }] : [];
    })
    .sort((a, b) => b.value - a.value);
  return (
    <div className="min-w-44 space-y-2.5 rounded-2xl border border-border/70 bg-card/95 px-4 py-3 text-xs shadow-[0_12px_36px_rgba(0,0,0,0.18)] backdrop-blur-md">
      <p className="border-b border-border/60 pb-2 font-semibold">{formatMonth(String(label))}</p>
      {salaryTag && (
        <p
          className={`inline-flex rounded px-2 py-1 font-medium ${SALARY_TAG_STYLES[salaryTag].text} ${SALARY_TAG_STYLES[salaryTag].background}`}
        >
          {t(`finance_salary_tag_${salaryTag}`)}
        </p>
      )}
      {sortedValues.map(({ item, value }) => (
        <div key={item.key} className="flex items-center justify-between gap-6">
          <span className="flex items-center gap-2 text-muted-foreground">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: item.color }} />
            {item.label}
          </span>
          <span className="font-semibold tabular-nums">{formatValue(value, item.unit)}</span>
        </div>
      ))}
    </div>
  );
}

export function FinanceSalaryCharts({
  data,
  year,
  years,
  today,
  decimalPlaces,
}: {
  data: FinanceData;
  year: number;
  years: number[];
  today: string;
  decimalPlaces: number;
}) {
  const { t, i18n } = useTranslation();
  const currency = useFinanceCurrencyValue();
  const gradientId = `salary-${useId().replace(/:/g, "")}`;
  const [allYears, setAllYears] = useState(true);
  const [selectedChart, setSelectedChart] = useState<SalaryChartId>("rates");
  const [selectedSeries, setSelectedSeries] = useState<ChartKey | null>(null);
  const [labelSpace, setLabelSpace] = useState(0);
  const locale = resolveLocale(i18n, "tr");
  if (!years.length) return null;

  const firstYear = allYears ? Math.min(...years) : year;
  const currentMonth = today.slice(0, 7);
  const lastYear = Math.min(allYears ? Math.max(...years) : year, Number(today.slice(0, 4)));
  const months = Array.from({ length: Math.max(0, lastYear - firstYear + 1) }, (_, index) =>
    salaryAnalysis(data, firstYear + index),
  )
    .flat()
    .filter((month) => month.month <= currentMonth);
  const firstIndex = months.findIndex((month) => month.salary != null);
  const lastIndex = months.reduce(
    (last, month, index) => (month.salary != null ? index : last),
    -1,
  );
  const points: ChartPoint[] =
    firstIndex < 0
      ? []
      : months.slice(firstIndex, lastIndex + 1).map((month) => ({
          month: month.month,
          salaryTag: month.reference?.salary_tag,
          salary: month.salary == null ? null : currency.toDisplay(month.salary),
          usdSalary: month.usd,
          eurSalary: month.eur,
          minimumWage:
            month.salary != null &&
            month.reference?.minimum_wage &&
            month.reference.minimum_wage > 0
              ? currency.toDisplay(month.reference.minimum_wage)
              : null,
          multiple: month.minimum,
        }));
  const multiYear =
    points.length > 0 &&
    points[0].month.slice(0, 4) !== points[points.length - 1].month.slice(0, 4);
  const tickMonths = points
    .filter((point, index) => !multiYear || index === 0 || point.month.endsWith("-01"))
    .map((point) => point.month);
  const formatMonth = (month: string) =>
    new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(
      new Date(`${month}-01T12:00:00Z`),
    );
  const formatValue = (value: number, unit: ChartUnit) =>
    unit === "multiple"
      ? formatMultiplier(value)
      : formatCurrency(value, unit, {
          minimumFractionDigits: decimalPlaces === 0 ? 0 : getCurrencyFractionDigits(unit),
          maximumFractionDigits: decimalPlaces === 0 ? 0 : getCurrencyFractionDigits(unit),
        });
  const salary: ChartSeries = {
    key: "salary",
    label: t("finance_salary_chart_salary_tl"),
    color: "var(--salary-chart-tl)",
    unit: currency.currency,
  };
  const charts: Record<SalaryChartId, { id: SalaryChartId; title: string; series: ChartSeries[] }> =
    {
      rates: {
        id: "rates",
        title: t("finance_salary_chart_rates"),
        series: [
          salary,
          {
            key: "eurSalary",
            label: t("finance_salary_eur_value"),
            color: "var(--salary-chart-eur)",
            unit: "EUR",
          },
          {
            key: "usdSalary",
            label: t("finance_salary_usd_value"),
            color: "var(--salary-chart-usd)",
            unit: "USD",
          },
        ],
      },
      currency: {
        id: "currency",
        title: t("finance_salary_chart_currency"),
        series: [
          {
            key: "eurSalary",
            label: t("finance_salary_eur_value"),
            color: "var(--salary-chart-eur)",
            unit: "EUR",
          },
          {
            key: "usdSalary",
            label: t("finance_salary_usd_value"),
            color: "var(--salary-chart-usd)",
            unit: "USD",
          },
        ],
      },
      minimum: {
        id: "minimum",
        title: t("finance_salary_chart_minimum"),
        series: [
          {
            key: "minimumWage",
            label: t("finance_salary_chart_minimum_wage"),
            color: "var(--salary-chart-minimum)",
            unit: currency.currency,
          },
          salary,
        ],
      },
      multiple: {
        id: "multiple",
        title: t("finance_salary_minimum_multiple"),
        series: [
          {
            key: "multiple",
            label: t("finance_salary_chart_ratio"),
            color: "var(--salary-chart-multiple)",
            unit: "multiple",
          },
        ],
      },
    };
  const chart = charts[selectedChart];
  const visibleSeries = selectedSeries
    ? chart.series.filter((item) => item.key === selectedSeries)
    : chart.series;
  const hasValue = (point: ChartPoint) => visibleSeries.some((item) => point[item.key] != null);
  const hasData = points.some(hasValue);
  const hasTags = points.some((point) => point.salaryTag && hasValue(point));

  return (
    <section
      className="finance-salary-charts min-w-0 overflow-hidden rounded-2xl border bg-card/30"
      aria-label={t("finance_salary_charts")}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
        <div className="space-y-1">
          <h3 className="font-semibold">{t("finance_salary_charts")}</h3>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {t("finance_salary_charts_help")}
          </p>
        </div>
        <div
          className="flex gap-1 rounded-xl border bg-muted/20 p-1"
          role="group"
          aria-label={t("finance_salary_chart_period")}
        >
          <Button
            type="button"
            size="sm"
            variant={!allYears ? "default" : "ghost"}
            aria-pressed={!allYears}
            onClick={() => setAllYears(false)}
          >
            {year}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={allYears ? "default" : "ghost"}
            aria-pressed={allYears}
            onClick={() => setAllYears(true)}
          >
            {t("finance_salary_chart_all_years")}
          </Button>
        </div>
      </div>
      <figure className="min-w-0 p-3 sm:p-5">
        <figcaption className="mb-3 space-y-2 text-center">
          <div
            className="flex flex-wrap gap-1 rounded-xl bg-muted p-1 text-left sm:w-fit"
            role="group"
            aria-label={t("finance_salary_chart_select")}
          >
            {Object.values(charts).map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={selectedChart === item.id}
                onClick={() => {
                  setSelectedChart(item.id);
                  setSelectedSeries(null);
                }}
                className={cn(
                  "rounded-lg border border-transparent px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  selectedChart === item.id
                    ? "border-primary/60 bg-background text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t(`finance_salary_chart_tab_${item.id}`)}
              </button>
            ))}
          </div>
          <h4 className="sr-only">{chart.title}</h4>
          <div
            className="flex flex-wrap justify-center gap-1 py-1 text-xs"
            role="group"
            aria-label={chart.title}
          >
            {chart.series.map((item) => {
              const selected = selectedSeries === item.key;
              const label = (
                <>
                  <span
                    className={cn(
                      "h-0.5 w-4 rounded-full",
                      selectedSeries && !selected && "opacity-40",
                    )}
                    style={{ backgroundColor: item.color }}
                  />
                  {item.label}
                </>
              );
              if (chart.series.length === 1) {
                return (
                  <span
                    key={item.key}
                    className="inline-flex items-center gap-2 py-2 text-muted-foreground"
                  >
                    {label}
                  </span>
                );
              }
              return (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={selected}
                  title={
                    selected
                      ? t("finance_salary_chart_show_all")
                      : t("finance_salary_chart_show_only", { series: item.label })
                  }
                  onClick={() => setSelectedSeries(selected ? null : item.key)}
                  className={cn(
                    "inline-flex items-center gap-2 rounded-lg border px-2 py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    selected
                      ? "border-border bg-muted font-medium text-foreground"
                      : "border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                  )}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </figcaption>
        {hasData ? (
          <div
            className="box-content h-[278px] min-w-0 overflow-hidden rounded-xl border border-border/40 bg-muted/10 dark:bg-[#151a1c] sm:h-[338px] [&_.recharts-surface]:overflow-visible"
            style={{ paddingTop: hasTags ? labelSpace : 0 }}
          >
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                key={chart.id}
                data={points}
                margin={{ top: hasTags ? 42 : 18, right: 16, left: 16, bottom: 8 }}
                accessibilityLayer
              >
                <defs>
                  {visibleSeries.map((item) => (
                    <linearGradient
                      key={item.key}
                      id={`${gradientId}-${item.key}`}
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop offset="0%" stopColor={item.color} stopOpacity={0.17} />
                      <stop offset="70%" stopColor={item.color} stopOpacity={0.08} />
                      <stop offset="100%" stopColor={item.color} stopOpacity={0} />
                    </linearGradient>
                  ))}
                </defs>
                <CartesianGrid
                  stroke="hsl(var(--border))"
                  strokeOpacity={0.55}
                  strokeWidth={0.75}
                  verticalCoordinatesGenerator={({ xAxis }) =>
                    tickMonths.map((month) => xAxis.scale(month))
                  }
                />
                <XAxis
                  dataKey="month"
                  ticks={tickMonths}
                  tickFormatter={(month: string) =>
                    multiYear
                      ? month.slice(0, 4)
                      : new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" }).format(
                          new Date(`${month}-01T12:00:00Z`),
                        )
                  }
                  tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                  tickLine={false}
                  axisLine={false}
                  minTickGap={28}
                  interval="preserveStartEnd"
                  dy={6}
                />
                <YAxis
                  hide={chart.id !== "multiple"}
                  domain={[0, "auto"]}
                  tickCount={6}
                  width={56}
                  tickFormatter={formatMultiplier}
                  tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                  tickLine={false}
                  axisLine={false}
                  tickMargin={8}
                />
                <Tooltip<number, string>
                  filterNull
                  content={(props) => (
                    <SalaryChartTooltip
                      {...props}
                      series={visibleSeries}
                      salaryTag={points.find((point) => point.month === props.label)?.salaryTag}
                      formatValue={formatValue}
                      formatMonth={formatMonth}
                    />
                  )}
                  cursor={{
                    stroke: "hsl(var(--muted-foreground))",
                    strokeOpacity: 0.45,
                    strokeWidth: 1,
                    strokeDasharray: "3 4",
                  }}
                />
                {visibleSeries.map((item) => (
                  <Area
                    key={item.key}
                    type="linear"
                    dataKey={item.key}
                    name={item.label}
                    stroke={item.color}
                    fill={`url(#${gradientId}-${item.key})`}
                    fillOpacity={1}
                    strokeWidth={1.35}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    dot={<SalaryChartDot seriesKey={item.key} color={item.color} />}
                    activeDot={<SalaryChartDot seriesKey={item.key} color={item.color} active />}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                ))}
                {hasTags && (
                  <Customized component={<SalaryChartLabels onExtraSpace={setLabelSpace} />} />
                )}
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div
            className="flex h-[280px] items-center justify-center rounded-xl border border-border/40 bg-muted/10 text-sm text-muted-foreground dark:bg-[#151a1c] sm:h-[340px]"
            role="status"
          >
            {t(
              points.length
                ? "finance_salary_no_comparison_data"
                : "finance_salary_chart_no_past_data",
            )}
          </div>
        )}
      </figure>
    </section>
  );
}
