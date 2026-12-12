import { useTranslation } from "react-i18next";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { numberFormatter } from "@/lib/numberFormat";
import type { utilityBillTrends } from "@/lib/utilityBillStatistics";
import { cn, formatCurrency, getCurrencySymbol } from "@/lib/utils";
import { ELECTRICITY_TIERS } from "@/services/utilityBills";

const chartMargin = { top: 10, right: 12, bottom: 6, left: 4 };
const tick = { fontSize: 11, fill: "hsl(var(--muted-foreground))" };
const grid = "hsl(var(--border))";
const currencyLine = "var(--history-line)";
const usageBar = "hsl(var(--muted-foreground))";
const tierColors = { low: currencyLine, high: "#d97706" };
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
};

function chartAxisMaximum(values: (number | null | undefined)[]) {
  const maximum = Math.max(0, ...values.map((value) => value ?? 0));
  if (!Number.isFinite(maximum) || maximum === 0) return 1;

  const magnitude = 10 ** Math.floor(Math.log10(maximum));
  const step = maximum / magnitude < 2 ? magnitude / 2 : magnitude;
  return Math.ceil((maximum * 1.5) / step) * step;
}

export function UtilityBillTrendChart({
  series: { id, name, kind, currency, points, yearComparison },
  monthName,
  wide,
}: {
  series: ReturnType<typeof utilityBillTrends>[number];
  monthName: (month: string, short?: boolean) => string;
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
  const symbol = getCurrencySymbol(currency);
  const rateCurrency = currency === "TRY" || currency === "TL" ? "TL" : symbol;
  const shortNumber = numberFormatter({ notation: "compact", maximumFractionDigits: 2 });
  const rateNumber = numberFormatter(rateNumberOptions);
  const quantity = numberFormatter({ maximumFractionDigits: 6 });
  const percent = numberFormatter({
    style: "percent",
    maximumFractionDigits: 1,
    signDisplay: "exceptZero",
  });
  const money = (value: number) => formatCurrency(value, currency);
  const rateSuffix = kind === "gas" ? rateCurrency : `${rateCurrency}/${rateUnit}`;
  const rate = (value: number) => `${rateNumber.format(value)}${rateSuffix}`;
  const tiers = ELECTRICITY_TIERS.filter((key) => points.some((point) => point.tiers?.[key]));
  const sideBySide = wide && tiers.length > 0;
  const priceChange = (value: NonNullable<(typeof points)[number]["comparison"]>) => {
    const changePercent = value.percent === null ? "" : percent.format(value.percent);
    if (value.effect === null) {
      const difference = `${value.rateChange > 0 ? "+" : ""}${rate(value.rateChange)}`;
      return [changePercent, difference].filter(Boolean).join(" · ");
    }
    const effect = `${value.effect > 0 ? "+" : ""}${money(value.effect)}`;
    return [
      changePercent,
      t(
        kind === "water"
          ? "utility_bill_water_same_usage_effect"
          : "utility_bill_same_usage_effect",
        {
          amount: effect,
        },
      ),
    ]
      .filter(Boolean)
      .join(" · ");
  };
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
        <div
          className="h-56 min-w-0"
          role="group"
          aria-label={t("utility_bill_usage_amount", { name })}
        >
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={points} margin={chartMargin} accessibilityLayer syncId={id}>
              <CartesianGrid stroke={grid} strokeDasharray="3 3" />
              <XAxis {...monthAxis} />
              <YAxis
                yAxisId="amount"
                domain={[0, chartAxisMaximum(points.map((point) => point.amount))]}
                tick={tick}
                tickLine={false}
                axisLine={false}
                width={60}
                tickFormatter={(value: number) => `${shortNumber.format(value)}${symbol}`}
              />
              <YAxis
                yAxisId="usage"
                orientation="right"
                domain={[0, chartAxisMaximum(points.map((point) => point.usage))]}
                tick={tick}
                tickLine={false}
                axisLine={false}
                width={64}
                tickFormatter={(value: number) => `${shortNumber.format(value)} ${unit}`}
              />
              <Tooltip<number, string>
                contentStyle={tooltipStyle}
                itemStyle={{ color: "hsl(var(--foreground))" }}
                labelFormatter={(month) => monthName(String(month))}
                formatter={(value, label, item) => [
                  item.dataKey === "usage" ? `${quantity.format(value)} ${unit}` : money(value),
                  label,
                ]}
              />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar
                yAxisId="usage"
                dataKey="usage"
                name={`${t("utility_bill_usage")} (${unit})`}
                fill={usageBar}
                fillOpacity={0.45}
                maxBarSize={22}
                radius={[4, 4, 0, 0]}
                isAnimationActive={false}
              />
              <Line
                yAxisId="amount"
                dataKey="amount"
                name={t("amount")}
                stroke={currencyLine}
                strokeWidth={2}
                dot={{ r: 3 }}
                connectNulls
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>

        <div
          className={cn(
            sideBySide && "grid grid-cols-[repeat(auto-fit,minmax(min(100%,22rem),1fr))] gap-x-4",
          )}
        >
          <div className="mt-2 flex min-w-0 flex-col gap-2 border-t pt-3 sm:mt-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2 px-2 sm:px-0">
              <h5 className="text-sm font-medium">
                {rateTitle} ({rateCurrency}/{rateUnit})
              </h5>
              {yearComparison && (
                <p className="text-xs tabular-nums text-muted-foreground">
                  {monthName(yearComparison.month, true)} →{" "}
                  {monthName(yearComparison.throughMonth, true)}
                  {" · "}
                  <span
                    className={cn(
                      "font-medium",
                      yearComparison.rateChange > 0 && "text-rose-700 dark:text-rose-400",
                      yearComparison.rateChange < 0 && "text-emerald-700 dark:text-emerald-400",
                    )}
                  >
                    {priceChange(yearComparison)}
                  </span>
                </p>
              )}
            </div>
            {points.some((point) => point.rate !== null) ? (
              <div
                className={cn("min-w-0", sideBySide ? "mt-auto h-48" : "h-44")}
                role="group"
                aria-label={`${name} · ${rateTitle}`}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={points} margin={chartMargin} accessibilityLayer syncId={id}>
                    <CartesianGrid stroke={grid} strokeDasharray="3 3" />
                    <XAxis {...monthAxis} />
                    <YAxis
                      domain={[0, chartAxisMaximum(points.map((point) => point.rate))]}
                      tick={tick}
                      tickLine={false}
                      axisLine={false}
                      width={60}
                      tickFormatter={(value: number) => shortNumber.format(value)}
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
                      content={({ active, label }) => {
                        const point = points.find((entry) => entry.month === label);
                        if (!active || !point || point.rate === null) return null;
                        return (
                          <div className="space-y-1 rounded-xl border bg-card px-3 py-2 text-xs text-foreground shadow-sm">
                            <p className="font-medium">{monthName(point.month)}</p>
                            <p className="tabular-nums">{rate(point.rate)}</p>
                            {point.comparison && (
                              <p className="tabular-nums text-muted-foreground">
                                {monthName(point.comparison.month)} ·{" "}
                                {priceChange(point.comparison)}
                              </p>
                            )}
                          </div>
                        );
                      }}
                    />
                    <Line
                      dataKey="rate"
                      name={rateTitle}
                      stroke={currencyLine}
                      strokeWidth={2}
                      dot={{ r: 3 }}
                      connectNulls
                      isAnimationActive={false}
                    />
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
          {tiers.length > 0 && (
            <div
              className={cn(
                "flex min-w-0 flex-col gap-2 border-t pt-3",
                sideBySide ? "mt-2 sm:mt-3" : "mt-3",
              )}
            >
              <h5 className="px-2 text-sm font-medium sm:px-0">
                {t("utility_bill_tier_prices")} ({rateCurrency}/kWh)
              </h5>
              <div
                className="mt-auto h-48 min-w-0"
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
                          points.flatMap((point) => tiers.map((key) => point.tiers?.[key]?.rate)),
                        ),
                      ]}
                      tick={tick}
                      tickLine={false}
                      axisLine={false}
                      width={60}
                      tickFormatter={(value: number) => shortNumber.format(value)}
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
                      content={({ active, label }) => {
                        const point = points.find((entry) => entry.month === label);
                        if (!active || !point?.tiers || !tiers.some((key) => point.tiers?.[key]))
                          return null;
                        return (
                          <div className="space-y-2 rounded-xl border bg-card px-3 py-2 text-xs text-foreground shadow-sm">
                            <p className="font-medium">{monthName(point.month)}</p>
                            {tiers.map((key) => {
                              const tier = point.tiers?.[key];
                              if (!tier) return null;
                              return (
                                <div key={key} className="flex items-start gap-2 tabular-nums">
                                  <span
                                    aria-hidden="true"
                                    className="mt-1 size-2 shrink-0 rounded-full"
                                    style={{ backgroundColor: tierColors[key] }}
                                  />
                                  <div className="space-y-0.5">
                                    <p>
                                      {t(`utility_bill_tier_${key}`)} · {rate(tier.rate)}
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
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    {tiers.map((key) => (
                      <Line
                        key={key}
                        dataKey={`tiers.${key}.rate`}
                        name={t(`utility_bill_tier_${key}`)}
                        stroke={tierColors[key]}
                        strokeDasharray={key === "high" ? "5 4" : undefined}
                        strokeWidth={2}
                        dot={{ r: 3 }}
                        connectNulls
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
