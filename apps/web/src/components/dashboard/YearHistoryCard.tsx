import { TrendingUp } from "lucide-react";
import { type ReactNode, useId } from "react";
import { useTranslation } from "react-i18next";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Dot,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { chartYearLine } from "@/lib/chartYear";
import type { SalaryTag } from "@/lib/finance";
import { resolveLocale } from "@/lib/locale";
import { numberFormatter } from "@/lib/numberFormat";
import { SALARY_TAG_STYLES } from "@/lib/salaryTagStyles";
import { cn } from "@/lib/utils";

const PREVIOUS_YEAR_COLOR = "#0891b2";

interface YearHistoryPayment {
  name?: string;
  labelKey?: string;
  amount: number;
  estimatedAmount?: number;
  convertedFrom?: { amount: number; currency: string };
}

export interface DashboardYearPoint {
  month: string;
  value: number | null;
  forecast?: number | null;
  isForecast?: boolean;
  paidTotal?: number | null;
  completedTotal?: number | null;
  upcomingTotal?: number | null;
  salaryTag?: SalaryTag | "";
  payments?: YearHistoryPayment[];
  upcomingPayments?: YearHistoryPayment[];
  comparisons?: Partial<Record<number, {
    value: number | null;
    completedTotal?: number | null;
    payments?: YearHistoryPayment[];
  }>>;
}
type YearHistorySeries = {
  name: string;
  color: string;
  dash?: string;
} & (
  | { key: "value" | "forecast"; comparisonYear?: never }
  | { key: `comparisons.${number}.value`; comparisonYear: number }
);

function seriesValue(point: DashboardYearPoint, item: YearHistorySeries) {
  if (item.comparisonYear !== undefined)
    return point.comparisons?.[item.comparisonYear]?.value;
  return item.key === "forecast" ? point.forecast : point.value;
}

export function YearHistoryCard({
  title,
  year,
  data,
  color,
  forecastColor,
  currencySymbol = "₺",
  formatValue,
  comparing,
  comparisonYears,
  isLoading,
  hasError,
  emptyText,
  children,
  yearControl,
}: {
  title: string;
  year: number;
  data: DashboardYearPoint[];
  color: string;
  forecastColor?: string;
  currencySymbol?: string;
  formatValue: (value: number) => string;
  comparing: boolean;
  comparisonYears: number[];
  isLoading?: boolean;
  hasError?: boolean;
  emptyText: string;
  children?: ReactNode;
  yearControl?: ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const locale = resolveLocale(i18n, "tr");
  const fillId = `year-history-${useId().replace(/:/g, "")}`;
  const comparisonSeries = comparisonYears.map((comparisonYear) => ({
    key: `comparisons.${comparisonYear}.value` as const,
    comparisonYear,
    name: String(comparisonYear),
    ...(comparisonYear === year - 1
      ? { color: PREVIOUS_YEAR_COLOR, dash: "1 6" }
      : chartYearLine(comparisonYear, year)),
  }));
  const chartSeries: YearHistorySeries[] = [];
  if (!comparing || data.some((point) => point.value != null))
    chartSeries.push({ key: "value", name: comparing ? String(year) : t("paid"), color });
  if (data.some((point) => point.isForecast && point.forecast != null))
    chartSeries.push({
      key: "forecast",
      name: comparing ? `${year} · ${t("history_upcoming_payment")}` : t("history_upcoming_payment"),
      color: forecastColor ?? "hsl(var(--muted-foreground))",
      dash: "6 5",
    });
  chartSeries.push(...comparisonSeries);
  const axisNumber = numberFormatter({
    useGrouping: false,
    maximumFractionDigits: 0,
  });
  const groupedAxisNumber = numberFormatter({
    useGrouping: true,
    maximumFractionDigits: 0,
  });
  const formatAxisValue = (value: number) =>
    `${(Math.abs(Math.round(value)) >= 10000 ? groupedAxisNumber : axisNumber).format(value)}\u00a0${currencySymbol}`;
  const maximum = Math.max(
    0,
    ...data.flatMap((point) => chartSeries.map((item) => seriesValue(point, item) ?? 0)),
  );
  const axisWidth = Math.max(64, formatAxisValue(Math.ceil(maximum * 1.25)).length * 7 + 12);
  const monthName = (month: string, short = false, includeYear = !short) =>
    new Intl.DateTimeFormat(locale, {
      month: short ? "short" : "long",
      ...(includeYear ? { year: "numeric" as const } : {}),
      timeZone: "UTC",
    }).format(new Date(`${month}-01T12:00:00Z`));
  const dot = (
    { cx, cy, payload }: { cx?: number; cy?: number; payload?: DashboardYearPoint },
    item: YearHistorySeries,
    active = false,
  ) => {
    if (cx == null || cy == null || !payload || seriesValue(payload, item) == null) return <g />;
    if (item.key === "forecast" && !payload.isForecast) return <g />;
    const comparison = item.comparisonYear !== undefined;
    const tag = comparison ? undefined : payload.salaryTag;
    return (
      <Dot
        cx={cx}
        cy={cy}
        r={comparison ? (active ? 5 : 2.5) : active ? (item.key === "forecast" ? 5 : 6) : tag ? 4 : 3}
        className={tag ? SALARY_TAG_STYLES[tag].text : undefined}
        style={tag ? undefined : { color: item.color }}
        fill="currentColor"
        stroke={active || tag ? "hsl(var(--card))" : "none"}
        strokeWidth={active ? (item.key === "forecast" ? 2 : 3) : tag ? 1.5 : 0}
      />
    );
  };
  const legendSeries = comparing || chartSeries.length > 1 ? chartSeries : [];
  const isComparisonLegendItem = ({ key }: YearHistorySeries) =>
    comparing && key !== "forecast";
  const yearLegend = legendSeries.filter(isComparisonLegendItem)
    .sort((a, b) => (a.comparisonYear ?? year) - (b.comparisonYear ?? year));
  const renderLegend = (items: YearHistorySeries[], className?: string) =>
    items.length > 0 && (
      <div className={cn(
        "monline-scroll flex min-w-0 max-h-20 flex-wrap items-center gap-x-3 gap-y-1 overflow-y-auto text-xs text-muted-foreground",
        className,
      )}>
        {items.map((item) => (
          <span key={item.key} className="inline-flex items-center gap-1.5">
            {item.comparisonYear !== undefined ? (
              <span
                className="w-5 border-t-2"
                style={{ borderColor: item.color, borderTopStyle: item.dash === "1 6" ? "dotted" : "dashed" }}
              />
            ) : (
              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: item.color }} />
            )}
            {item.name}
          </span>
        ))}
      </div>
    );
  return (
    <Card className="h-full overflow-hidden rounded-3xl border shadow-sm">
      <CardHeader className="gap-3 space-y-0 border-b bg-muted/30 pb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="sr-only">{title}</CardTitle>
            <TrendingUp aria-hidden="true" className="h-5 w-5 shrink-0" style={{ color }} />
            {yearControl ?? (
              <span className="text-sm font-semibold text-muted-foreground">{year}</span>
            )}
          </div>
          {children}
        </div>
        {legendSeries.length > 0 && (
          <div className="flex min-w-0 flex-wrap items-start gap-x-4 gap-y-2">
            {renderLegend(yearLegend, "ml-7")}
            {renderLegend(
              legendSeries.filter((item) => !isComparisonLegendItem(item)),
              yearLegend.length ? "ml-auto" : undefined,
            )}
          </div>
        )}
      </CardHeader>
      <CardContent className="pt-6">
        {isLoading ? (
          <div
            role="status"
            aria-label={t("loading")}
            className="h-[280px] animate-pulse rounded-2xl bg-muted motion-reduce:animate-none"
          />
        ) : hasError ? (
          <p
            role="alert"
            className="flex h-[280px] items-center justify-center text-sm text-destructive"
          >
            {t("dashboard_year_load_error")}
          </p>
        ) : !data.some((point) => chartSeries.some((item) => seriesValue(point, item) != null)) ? (
          <p className="flex h-[280px] items-center justify-center px-4 text-center text-sm text-muted-foreground">
            {emptyText}
          </p>
        ) : (
          <div className="h-[280px] w-full min-w-0" role="img"
            aria-label={`${title} · ${[year, ...comparisonYears].join(", ")}`}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={data}
                margin={{ top: 20, right: 12, left: 0, bottom: 8 }}
                accessibilityLayer
              >
                <defs>
                  {!comparing && chartSeries.map((item) => (
                    <linearGradient
                      key={item.key}
                      id={`${fillId}-${item.key}`}
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop
                        offset="0%"
                        stopColor={item.color}
                        stopOpacity={item.key === "forecast" ? 0.2 : 0.3}
                      />
                      <stop
                        offset="100%"
                        stopColor={item.color}
                        stopOpacity={item.key === "forecast" ? 0.01 : 0}
                      />
                    </linearGradient>
                  ))}
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="hsl(var(--muted-foreground))"
                  opacity={0.2}
                />
                <XAxis
                  dataKey="month"
                  tickFormatter={(month: string) => monthName(month, true)}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                  interval={0}
                  dy={8}
                />
                <YAxis
                  width={axisWidth}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }}
                  tickFormatter={formatAxisValue}
                  allowDecimals={false}
                  tickCount={6}
                  domain={[0, "auto"]}
                />
                <Tooltip<number, string>
                  filterNull
                  wrapperStyle={{ pointerEvents: "auto" }}
                  cursor={{ stroke: color, strokeOpacity: 0.3, strokeDasharray: "3 4" }}
                  content={({ active, payload, label }) => {
                    if (!active || !payload?.length) return null;
                    const point = data.find((point) => point.month === label);
                    const values = chartSeries
                      .flatMap((item) => {
                        if (item.comparisonYear !== undefined) return [];
                        if (item.key === "forecast" && !point?.isForecast) return [];
                        const value = payload.find((entry) => entry.dataKey === item.key)?.value;
                        return typeof value === "number" && Number.isFinite(value)
                          ? [{ item, value }]
                          : [];
                      })
                      .sort((a, b) => b.value - a.value);
                    const tag = point?.salaryTag;
                    const payments: YearHistoryPayment[] = point?.payments?.length
                      ? point.payments
                      : point?.paidTotal != null
                        ? [{ labelKey: "paid", amount: point.paidTotal }]
                        : [];
                    const upcomingPayments: YearHistoryPayment[] = !point?.isForecast
                      ? []
                      : point.upcomingPayments?.length
                        ? point.upcomingPayments
                        : point.upcomingTotal != null
                          ? [{ labelKey: "history_upcoming_payment", amount: point.upcomingTotal }]
                          : [];
                    const upcomingTotalEstimated = upcomingPayments.some((payment) => payment.convertedFrom);
                    const paymentGroups = [
                      {
                        key: "paid",
                        label: comparing ? String(year) : t("paid"),
                        color,
                        items: payments,
                        total: point?.completedTotal,
                        totalEstimated: false,
                      },
                      {
                        key: "upcoming",
                        label: comparing
                          ? `${year} · ${t("history_upcoming_payment")}`
                          : t("history_upcoming_payment"),
                        color: forecastColor ?? "hsl(var(--muted-foreground))",
                        items: upcomingPayments,
                        total: upcomingTotalEstimated ? point?.upcomingTotal : null,
                        totalEstimated: upcomingTotalEstimated,
                      },
                      ...comparisonSeries.map((item) => ({
                        key: item.key,
                        label: item.name,
                        color: item.color,
                        items: point?.comparisons?.[item.comparisonYear]?.payments ?? [],
                        total: point?.comparisons?.[item.comparisonYear]?.completedTotal,
                        totalEstimated: false,
                      })),
                    ].filter((group) => group.items.length > 0);
                    return (
                      <div
                        role="tooltip"
                        className="monline-scroll max-h-60 max-w-[min(22rem,80vw)] space-y-2 overflow-y-auto overscroll-contain rounded-xl border bg-card px-4 py-3 text-xs shadow-lg"
                        onMouseMove={(event) => event.stopPropagation()}
                      >
                        <p className="font-semibold">{monthName(String(label), false, !comparing)}</p>
                        {tag && (
                          <p
                            className={`rounded px-2 py-1 ${SALARY_TAG_STYLES[tag].text} ${SALARY_TAG_STYLES[tag].background}`}
                          >
                            {t(`finance_salary_tag_${tag}`)}
                          </p>
                        )}
                        {paymentGroups.map((group) => (
                              <div key={group.key} className="space-y-2">
                                {(comparing || paymentGroups.length > 1 || group.key !== "paid") && (
                                  <p className="text-muted-foreground">{group.label}</p>
                                )}
                                <ul className="space-y-2">
                                  {group.items.map((payment, index) => (
                                    <li
                                      key={`${payment.name}-${index}`}
                                      className="flex items-start justify-between gap-6"
                                    >
                                      <span className="inline-flex min-w-0 items-start gap-1.5">
                                        <span
                                          className="mt-1 h-2 w-2 shrink-0 rounded-full"
                                          style={{ backgroundColor: group.color }}
                                        />
                                        <span className="break-words">
                                          {payment.name ||
                                            t(payment.labelKey || "history_upcoming_payment")}
                                          {payment.name && payment.labelKey && (
                                            <span className="mt-0.5 block text-[10px] text-muted-foreground">
                                              {t(payment.labelKey)}
                                            </span>
                                          )}
                                        </span>
                                      </span>
                                      <span className="shrink-0 text-right">
                                        <span
                                          className="font-semibold tabular-nums"
                                          style={{ color: group.color }}
                                        >
                                          {payment.convertedFrom ? "≈ " : ""}{formatValue(payment.amount)}
                                        </span>
                                        {payment.convertedFrom && (
                                          <span className="mt-0.5 block text-[10px] tabular-nums text-muted-foreground">
                                            {numberFormatter({
                                              style: "currency",
                                              currency: payment.convertedFrom.currency,
                                              currencyDisplay: "code",
                                            }).format(payment.convertedFrom.amount)}
                                          </span>
                                        )}
                                        {payment.estimatedAmount != null && (
                                          <span className="mt-0.5 block text-[10px] tabular-nums text-muted-foreground">
                                            {formatValue(payment.estimatedAmount)}
                                          </span>
                                        )}
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                                {group.total != null && (
                                  <div className="flex items-center justify-between gap-6 border-t pt-2 font-semibold">
                                    <span>{t("total")}</span>
                                    <span className="shrink-0 tabular-nums">
                                      {group.totalEstimated ? "≈ " : ""}{formatValue(group.total)}
                                    </span>
                                  </div>
                                )}
                              </div>
                            ))}
                        {!paymentGroups.length && values.map(({ item, value }) => (
                              <div
                                key={item.key}
                                className="flex items-center justify-between gap-6"
                              >
                                {chartSeries.length > 1 && (
                                  <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                                    <span
                                      className="h-2 w-2 rounded-full"
                                      style={{ backgroundColor: item.color }}
                                    />
                                    {item.name}
                                  </span>
                                )}
                                <span
                                  className="font-semibold tabular-nums"
                                  style={{ color: item.color }}
                                >
                                  {formatValue(value)}
                                </span>
                              </div>
                            ))}
                      </div>
                    );
                  }}
                />
                {chartSeries.map((item) => (
                  <Area
                    key={item.key}
                    type={item.key === "forecast" ? "linear" : "monotone"}
                    dataKey={item.key}
                    name={item.name}
                    stroke={item.color}
                    strokeWidth={item.key === "forecast" ? 2 : 3}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    fill={comparing ? "none" : `url(#${fillId}-${item.key})`}
                    strokeDasharray={item.dash}
                    dot={(props) => dot(props, item)}
                    activeDot={(props) => dot(props, item, true)}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                ))}
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
