import { Trans, useTranslation } from "react-i18next";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  DefaultTooltipContent,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { StatisticsYearLegend } from "@/components/statistics/StatisticsYearLegend";
import { chartYearLine } from "@/lib/chartYear";
import { numberFormatter } from "@/lib/numberFormat";
import type { utilityBillTrends } from "@/lib/utilityBillStatistics";
import { cn, formatCurrency, getCurrencySymbol } from "@/lib/utils";
import { ELECTRICITY_TIERS } from "@/services/utilityBills";

const chartMargin = { top: 10, right: 12, bottom: 6, left: 4 };
const tick = { fontSize: 11, fill: "hsl(var(--muted-foreground))" };
const grid = "hsl(var(--border))";
const usageBar = "hsl(var(--muted-foreground))";
const headerColors = {
  electricity: "border-amber-400/25 bg-amber-400/20",
  gas: "border-blue-500/25 bg-blue-500/20",
  water: "border-teal-400/25 bg-teal-400/20",
};
const rateNumberOptions = {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  roundingMode: "trunc",
} as const;
const tooltipStyle = {
  background: "hsl(var(--card))",
  borderColor: grid,
  borderRadius: 12,
  color: "hsl(var(--foreground))",
  fontSize: "0.75rem",
  lineHeight: "1rem",
};
const comparisonTooltipClass =
  "monline-scroll max-h-60 space-y-2 overflow-y-auto overscroll-contain whitespace-normal rounded-xl border bg-card px-3 py-2 text-xs text-foreground shadow-sm [overflow-wrap:anywhere]";
function chartAxisMaximum(values: (number | null | undefined)[]) {
  const maximum = Math.max(0, ...values.map((value) => value ?? 0));
  if (!Number.isFinite(maximum) || maximum === 0) return 1;

  return Number((maximum * 1.1).toPrecision(2));
}

function SeriesDot({ color, diamond = false }: { color: string; diamond?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn("mt-1 size-2 shrink-0", diamond ? "rotate-45" : "rounded-full")}
      style={{ backgroundColor: color }}
    />
  );
}

function ChartMarker({
  cx,
  cy,
  color,
  diamond = false,
  radius = 3,
}: {
  cx?: number;
  cy?: number;
  color: string;
  diamond?: boolean;
  radius?: number;
}) {
  if (cx == null || cy == null || !Number.isFinite(cx) || !Number.isFinite(cy)) return null;

  return diamond ? (
    <path
      d={`M ${cx} ${cy - radius} L ${cx + radius} ${cy} L ${cx} ${cy + radius} L ${cx - radius} ${cy} Z`}
      fill={color}
    />
  ) : (
    <circle cx={cx} cy={cy} r={radius} fill={color} />
  );
}

export function UtilityBillTrendChart({
  series: { id, name, kind, currency, year, years, points, yearComparison, annualUsageByYear },
  monthName,
  wide,
}: {
  series: ReturnType<typeof utilityBillTrends>[number];
  monthName: (month: string, short?: boolean, includeYear?: boolean) => string;
  wide: boolean;
}) {
  const { t } = useTranslation();
  const unit = kind === "electricity" ? "kWh" : "m³";
  const rateUnit = kind === "gas" ? "kWh" : unit;
  const rateTitle = t(
    kind === "gas"
      ? "utility_bill_gas_unit_price"
      : kind === "water"
        ? "utility_bill_water_unit_price"
        : "utility_bill_unit_cost",
  );
  const comparisonRateTitle = t(
    kind === "gas" ? "utility_bill_retail_price" : "utility_bill_unit_cost",
  );
  const symbol = getCurrencySymbol(currency);
  const rateCurrency = currency === "TRY" || currency === "TL" ? "TL" : symbol;
  const shortNumber = numberFormatter({ notation: "compact", maximumFractionDigits: 2 });
  const formatRateTick = (value: number) => `${shortNumber.format(value)} ${rateCurrency}`;
  const rateNumber = numberFormatter(rateNumberOptions);
  const quantity = numberFormatter({ maximumFractionDigits: 6 });
  const annualQuantity = rateUnit === "kWh"
    ? numberFormatter({ maximumFractionDigits: 0 })
    : quantity;
  const percent = numberFormatter({
    style: "percent",
    maximumFractionDigits: 1,
    signDisplay: "exceptZero",
  });
  const money = (value: number) => formatCurrency(value, currency);
  const rateSuffix = kind === "gas" ? rateCurrency : `${rateCurrency}/${rateUnit}`;
  const rate = (value: number) => `${rateNumber.format(value)}${rateSuffix}`;
  const comparing = years.length > 1;
  const billedYears = years
    .flatMap((value) => {
      const annualUsage = annualUsageByYear.get(value);
      if (!annualUsage) return [];
      return [{
        year: value,
        prefix: `billsByYear.${value}.`,
        annualUsage,
        ...chartYearLine(value, year),
      }];
    })
    .sort((a, b) => a.year - b.year);
  const ratedYears = billedYears.filter(({ year }) =>
    points.some((point) => point.billsByYear[year]?.rate != null),
  );
  const tierSeries = billedYears.flatMap(({ year, prefix, color, dash }) =>
    ELECTRICITY_TIERS.filter((key) =>
      points.some((point) => point.billsByYear[year]?.tiers[key]),
    ).map((key) => ({
      year,
      key,
      dataKey: `${prefix}tiers.${key}.rate`,
      color,
      dash: key === "high" ? (dash ? `2 4 ${dash}` : "5 4") : dash,
    })),
  );
  const sideBySide = wide && tierSeries.length > 0;
  const tierChartHeight = comparing ? "h-56" : "h-48";
  const seriesLabel = (label: string, seriesYear: number) =>
    comparing ? `${seriesYear} · ${label}` : label;
  const tooltipMonth = (month: string) => monthName(month, false, !comparing);
  type BillComparison = NonNullable<typeof yearComparison>;
  const billDifference = ({ effect, sameUsage }: BillComparison) =>
    effect === null ? (
      t("utility_bill_missing_baseline_usage")
    ) : (
      <Trans
        i18nKey={sameUsage ? "utility_bill_difference" : "utility_bill_estimated_difference"}
        values={{ amount: `${effect > 0 ? "+" : ""}${money(effect).replace(/₺$/, "TL")}` }}
        components={{ strong: <strong className="font-bold" /> }}
      />
    );
  const rateChange = (value: number) => (
    <>
      {comparisonRateTitle} <strong className="font-bold">{percent.format(value)}</strong>
    </>
  );
  const comparisonDetails = (comparison: BillComparison) => (
    <div key={comparison.month} className="space-y-1 tabular-nums text-muted-foreground">
      <p>
        {monthName(comparison.month, false, comparing)} → {monthName(comparison.throughMonth)}
      </p>
      {comparison.percent !== null && <p>{rateChange(comparison.percent)}</p>}
      <p>{billDifference(comparison)}</p>
    </div>
  );
  const monthAxis = {
    dataKey: "month",
    tick,
    tickLine: false,
    axisLine: false,
    interval: "preserveStartEnd" as const,
    minTickGap: 10,
    tickFormatter: (month: string) => monthName(month, true),
  };

  return (
    <article className="min-w-0 overflow-hidden rounded-2xl border bg-muted/10">
      <header
        className={cn(
          "flex flex-wrap items-baseline justify-between gap-2 border-b px-4 py-3",
          headerColors[kind],
        )}
      >
        <h4 className="break-words text-sm font-semibold">{name}</h4>
        <p className="text-xs text-muted-foreground">
          {t(`utility_bill_type_${kind}`)} · {currency}
        </p>
      </header>
      <div className="p-2 sm:p-4">
        {comparing && (
          <div className={cn("px-2 sm:px-0", kind !== "electricity" && "mb-[15px]")}>
            <StatisticsYearLegend baseYear={year} years={billedYears.map((item) => item.year)} />
          </div>
        )}
        <div
          className={cn("min-w-0", comparing ? "h-64" : "h-56")}
          role="group"
          aria-label={t("utility_bill_usage_amount", { name })}
        >
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={points} margin={chartMargin} accessibilityLayer syncId={id}>
              <CartesianGrid stroke={grid} strokeDasharray="3 3" />
              <XAxis {...monthAxis} />
              <YAxis
                yAxisId="amount"
                domain={[
                  0,
                  chartAxisMaximum(
                    points.flatMap((point) =>
                      billedYears.map(({ year }) => point.billsByYear[year]?.amount),
                    ),
                  ),
                ]}
                tick={tick}
                tickLine={false}
                axisLine={false}
                width={60}
                tickFormatter={(value: number) => `${shortNumber.format(value)}${symbol}`}
              />
              <YAxis
                yAxisId="usage"
                orientation="right"
                domain={[
                  0,
                  chartAxisMaximum(
                    points.flatMap((point) =>
                      billedYears.map(({ year }) => point.billsByYear[year]?.usage),
                    ),
                  ),
                ]}
                tick={tick}
                tickLine={false}
                axisLine={false}
                width={64}
                tickFormatter={(value: number) => `${shortNumber.format(value)} ${unit}`}
              />
              <Tooltip<number, string>
                contentStyle={tooltipStyle}
                itemStyle={{ color: "hsl(var(--foreground))" }}
                separator=""
                wrapperStyle={comparing ? { pointerEvents: "auto" } : undefined}
                labelFormatter={(month) => tooltipMonth(String(month))}
                formatter={(value, label, item) => {
                  const formatted = String(item.dataKey).endsWith(".usage")
                    ? `${quantity.format(value)} ${unit}`
                    : money(value);
                  return [
                    <span className="inline-flex items-start gap-2 tabular-nums">
                      {item.color && <SeriesDot color={item.color} />}
                      <span>{label}: {formatted}</span>
                    </span>,
                    "",
                  ];
                }}
                content={
                  comparing
                    ? (props) => {
                        if (!props.active || !props.payload?.length) return null;
                        const point = points.find((entry) => entry.month === props.label);
                        const comparisons = point?.sameMonthComparisons.filter((item) => !item.hasRate);
                        return (
                          <div
                            className={cn(comparisonTooltipClass, "max-w-[min(18rem,80vw)]")}
                            onMouseMove={(event) => event.stopPropagation()}
                          >
                            <DefaultTooltipContent<number, string>
                              {...props}
                              contentStyle={{
                                border: 0, padding: 0, background: "transparent", whiteSpace: "normal",
                              }}
                            />
                            {comparisons?.map(comparisonDetails)}
                          </div>
                        );
                      }
                    : undefined
                }
              />
              {!comparing && <Legend iconType="plainline" iconSize={18} wrapperStyle={{ fontSize: 11 }} />}
              {billedYears.map(({ year, prefix, color }) => (
                <Bar
                  key={`${year}-usage`}
                  yAxisId="usage"
                  dataKey={`${prefix}usage`}
                  name={seriesLabel(`${t("utility_bill_usage")} (${unit})`, year)}
                  fill={comparing ? color : usageBar}
                  fillOpacity={0.45}
                  maxBarSize={22}
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                />
              ))}
              {billedYears.map(({ year, prefix, color, dash }) => (
                <Line
                  key={`${year}-amount`}
                  yAxisId="amount"
                  dataKey={`${prefix}amount`}
                  name={seriesLabel(t("amount"), year)}
                  stroke={color}
                  strokeDasharray={dash}
                  strokeWidth={2}
                  dot={<ChartMarker color={color} />}
                  activeDot={<ChartMarker color={color} radius={4} />}
                  connectNulls={!comparing}
                  isAnimationActive={false}
                />
              ))}
            </ComposedChart>
          </ResponsiveContainer>
        </div>

        <div
          className={cn(
            sideBySide && "grid grid-cols-[repeat(auto-fit,minmax(min(100%,22rem),1fr))] gap-x-4 gap-y-2",
          )}
        >
          <div className={cn(
            "mt-2 min-w-0 gap-2 border-t pt-3 sm:mt-3",
            sideBySide ? "row-span-3 grid grid-rows-subgrid" : "flex flex-col",
          )}>
            <div className="flex flex-wrap items-baseline justify-between gap-2 px-2 sm:px-0">
              <h5 className="text-sm font-medium">
                {rateTitle} ({rateCurrency}/{rateUnit})
              </h5>
              {yearComparison && (
                <p className="text-xs tabular-nums text-muted-foreground">
                  {comparing && `${year} · `}
                  {monthName(yearComparison.month, true)} →{" "}
                  {monthName(yearComparison.throughMonth, true)}
                  {" · "}
                  <span className="font-medium">
                    {yearComparison.percent !== null && (
                      <>{rateChange(yearComparison.percent)} · </>
                    )}
                    {billDifference(yearComparison)}
                  </span>
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-2 text-xs text-muted-foreground sm:px-0">
              <p>{t("utility_bill_annual_usage")}</p>
              <ul className="flex flex-wrap gap-x-4 gap-y-1">
                {billedYears.map(({ year, color, annualUsage }) => (
                  <li key={year} className="inline-flex items-start gap-2 tabular-nums">
                    {comparing && <SeriesDot color={color} />}
                    <span>
                      {year} · {annualUsage.total === null
                        ? t("utility_bill_annual_usage_unavailable")
                        : `${annualQuantity.format(annualUsage.total)} ${rateUnit}`}
                      {annualUsage.total !== null && annualUsage.incomplete && (
                        <> ({t("utility_bill_annual_usage_incomplete")})</>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            {ratedYears.length > 0 ? (
              <div
                className={cn(
                  "min-w-0",
                  sideBySide ? tierChartHeight : comparing ? "h-48" : "h-44",
                )}
                role="group"
                aria-label={`${name} · ${rateTitle}`}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={points} margin={chartMargin} accessibilityLayer syncId={id}>
                    <CartesianGrid stroke={grid} strokeDasharray="3 3" />
                    <XAxis {...monthAxis} />
                    <YAxis
                      domain={[
                        0,
                        chartAxisMaximum(
                          points.flatMap((point) =>
                            ratedYears.map(({ year }) => point.billsByYear[year]?.rate),
                          ),
                        ),
                      ]}
                      tick={tick}
                      tickLine={false}
                      axisLine={false}
                      width={60}
                      tickFormatter={formatRateTick}
                    />
                    {!sideBySide && (
                      <YAxis
                        yAxisId="spacing"
                        orientation="right"
                        width={64}
                        axisLine={false}
                        tickLine={false}
                        tick={false}
                      />
                    )}
                    <Tooltip<number, string>
                      wrapperStyle={{ pointerEvents: "auto" }}
                      content={({ active, label, viewBox }) => {
                        const point = points.find((entry) => entry.month === label);
                        if (
                          !active ||
                          !point ||
                          !ratedYears.some(({ year }) => point.billsByYear[year]?.rate != null)
                        )
                          return null;
                        const comparisons = comparing
                          ? point.sameMonthComparisons.filter((item) => item.hasRate)
                          : yearComparison ? [yearComparison] : [];
                        return (
                          <div
                            className={comparisonTooltipClass}
                            style={{ maxWidth: viewBox ? `min(18rem, ${viewBox.width}px)` : "18rem" }}
                            onMouseMove={(event) => event.stopPropagation()}
                          >
                            <p className="font-medium">{tooltipMonth(point.month)}</p>
                            {ratedYears.map(({ year, color }) => {
                              const unitPrice = point.billsByYear[year]?.rate;
                              if (unitPrice == null) return null;
                              return (
                                <div key={year} className="flex items-start gap-2 tabular-nums">
                                  {comparing && <SeriesDot color={color} />}
                                  {comparing ? `${year} · ${rate(unitPrice)}` : rate(unitPrice)}
                                </div>
                              );
                            })}
                            {comparisons.map(comparisonDetails)}
                            {comparing && !point.sameMonthComparisons.length && (
                              <p className="text-muted-foreground">
                                {t("utility_bill_missing_comparison_month")}
                              </p>
                            )}
                          </div>
                        );
                      }}
                    />
                    {ratedYears.map(({ year, prefix, color, dash }) => (
                      <Line
                        key={year}
                        dataKey={`${prefix}rate`}
                        name={comparing ? String(year) : rateTitle}
                        stroke={color}
                        strokeDasharray={dash}
                        strokeWidth={2}
                        dot={<ChartMarker color={color} />}
                        activeDot={<ChartMarker color={color} radius={4} />}
                        connectNulls={!comparing}
                        isAnimationActive={false}
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <p className="px-2 py-4 text-xs text-muted-foreground">
                {t(
                  kind === "gas"
                    ? "utility_bill_gas_no_rate"
                    : kind === "water"
                      ? "utility_bill_water_no_rate"
                      : "utility_bill_no_rate",
                )}
              </p>
            )}
          </div>
          {tierSeries.length > 0 && (
            <div
              className={cn(
                "min-w-0 gap-2 border-t pt-3",
                sideBySide ? "mt-2 row-span-3 grid grid-rows-subgrid sm:mt-3" : "mt-3 flex flex-col",
              )}
            >
              <h5 className="px-2 text-sm font-medium sm:px-0">
                {t("utility_bill_tier_prices")} ({rateCurrency}/kWh)
              </h5>
              <ul className="flex flex-wrap content-start gap-x-3 gap-y-1 px-2 text-xs text-muted-foreground sm:px-0">
                {ELECTRICITY_TIERS.map((key) => {
                  const tier = tierSeries.find((item) => item.key === key);
                  if (!tier) return null;
                  return (
                    <li key={key} className="inline-flex items-start gap-1.5">
                      <SeriesDot color={comparing ? usageBar : tier.color} diamond={key === "high"} />
                      {t(`utility_bill_tier_${key}`)}
                    </li>
                  );
                })}
              </ul>
              <div
                className={cn("min-w-0", tierChartHeight)}
                role="group"
                aria-label={`${name} · ${t("utility_bill_tier_prices")}`}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={points} margin={chartMargin} accessibilityLayer syncId={id}>
                    <CartesianGrid stroke={grid} strokeDasharray="3 3" />
                    <XAxis {...monthAxis} />
                    <YAxis
                      domain={[
                        0,
                        chartAxisMaximum(
                          points.flatMap((point) =>
                            tierSeries.map(
                              ({ key, year }) => point.billsByYear[year]?.tiers[key]?.rate,
                            ),
                          ),
                        ),
                      ]}
                      tick={tick}
                      tickLine={false}
                      axisLine={false}
                      width={60}
                      tickFormatter={formatRateTick}
                    />
                    {!sideBySide && (
                      <YAxis
                        yAxisId="spacing"
                        orientation="right"
                        width={64}
                        axisLine={false}
                        tickLine={false}
                        tick={false}
                      />
                    )}
                    <Tooltip<number, string>
                      wrapperStyle={{ pointerEvents: "auto" }}
                      content={({ active, label }) => {
                        const point = points.find((entry) => entry.month === label);
                        if (
                          !active ||
                          !point ||
                          !tierSeries.some(
                            ({ key, year }) => point.billsByYear[year]?.tiers[key],
                          )
                        )
                          return null;
                        return (
                          <div
                            className={cn(comparisonTooltipClass, "max-w-[min(18rem,80vw)]")}
                            onMouseMove={(event) => event.stopPropagation()}
                          >
                            <p className="font-medium">{tooltipMonth(point.month)}</p>
                            {tierSeries.map(({ key, year, color, dataKey }) => {
                              const tier = point.billsByYear[year]?.tiers[key];
                              if (!tier) return null;
                              return (
                                <div key={dataKey} className="flex items-start gap-2 tabular-nums">
                                  <SeriesDot color={color} diamond={key === "high"} />
                                  <div className="space-y-0.5">
                                    <p>
                                      {seriesLabel(t(`utility_bill_tier_${key}`), year)} ·{" "}
                                      {rate(tier.rate)}
                                    </p>
                                    <p className="text-muted-foreground">
                                      {quantity.format(tier.usage)} kWh · {money(tier.amount)}
                                    </p>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        );
                      }}
                    />
                    {tierSeries.map(({ key, year, color, dash, dataKey }) => (
                      <Line
                        key={dataKey}
                        dataKey={dataKey}
                        name={seriesLabel(t(`utility_bill_tier_${key}`), year)}
                        stroke={color}
                        strokeDasharray={dash}
                        strokeWidth={2}
                        dot={<ChartMarker color={color} diamond={key === "high"} />}
                        activeDot={
                          <ChartMarker
                            color={color}
                            diamond={key === "high"}
                            radius={comparing ? 5 : 4}
                          />
                        }
                        connectNulls={!comparing}
                        isAnimationActive={false}
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
