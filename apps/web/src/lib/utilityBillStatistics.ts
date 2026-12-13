import { getCurrencyFractionDigits } from "@/lib/utils";
import {
  ELECTRICITY_TIERS,
  type ElectricityTier,
  type ElectricityTierKey,
  type ElectricityTiers,
  type UtilityBill,
} from "@/services/utilityBills";

interface MonthlyUtilityAmounts {
  usage: number;
  amount: number;
  tariffPrice?: number | null;
  tiers: Partial<Record<ElectricityTierKey, ElectricityTier[]>>;
}

export function utilityBillTrends(bills: UtilityBill[], year: number, includePreviousYear = false) {
  const comparisonYear = includePreviousYear ? year - 1 : null;
  const groups = new Map<
    string,
    { bill: UtilityBill; months: Map<string, MonthlyUtilityAmounts> }
  >();
  for (const bill of bills) {
    const id = JSON.stringify([bill.kind, bill.name.normalize("NFC").toLowerCase(), bill.currency]);
    const group = groups.get(id) ?? { bill, months: new Map<string, MonthlyUtilityAmounts>() };
    const total: MonthlyUtilityAmounts = group.months.get(bill.month) ?? {
      usage: 0,
      amount: 0,
      tiers: {},
    };
    total.usage += bill.usage;
    total.amount += bill.amount;
    const tariffPrice = bill.kind === "water" ? bill.water_unit_price : bill.gas_unit_price;
    if (tariffPrice != null) {
      if (total.tariffPrice === undefined) total.tariffPrice = tariffPrice;
      else if (total.tariffPrice !== tariffPrice) total.tariffPrice = null;
    }
    if (bill.electricity_tiers) {
      for (const key of ELECTRICITY_TIERS) {
        const tier = bill.electricity_tiers[key];
        if (tier) (total.tiers[key] ??= []).push(tier);
      }
    }
    group.months.set(bill.month, total);
    groups.set(id, group);
  }

  return Array.from(groups, ([id, { bill, months }]) => {
    const { kind, name, currency } = bill;
    let previous: { month: string; rate: number } | undefined;
    const precision = getCurrencyFractionDigits(currency);
    const compareRate = (
      baseline: { month: string; rate: number },
      rate: number,
      usage: number,
    ) => {
      const rateChange = rate - baseline.rate;
      return {
        month: baseline.month,
        percent: baseline.rate > 0 ? rateChange / baseline.rate : null,
        rateChange,
        effect: kind === "gas" ? null : Number((rateChange * usage).toFixed(precision)),
      };
    };
    const summaries = new Map(
      [...months]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, total]) => {
          const usage = Number(total.usage.toFixed(6));
          const amount = Number(total.amount.toFixed(precision));
          const rate =
            kind === "electricity"
              ? usage > 0
                ? amount / usage
                : null
              : (total.tariffPrice ?? null);
          const comparison = rate !== null && previous ? compareRate(previous, rate, usage) : null;
          if (rate !== null) previous = { month, rate };
          const tiers: ElectricityTiers = {};
          for (const key of ELECTRICITY_TIERS) {
            const entries = total.tiers[key];
            if (!entries?.length) continue;
            const tierUsage = entries.reduce((sum, entry) => sum + entry.usage, 0);
            const tierAmount = entries.reduce((sum, entry) => sum + entry.amount, 0);
            const weightedRate = tierUsage
              ? entries.reduce((sum, entry) => sum + entry.rate * entry.usage, 0) / tierUsage
              : entries[0].rate;
            tiers[key] = {
              usage: Number(tierUsage.toFixed(6)),
              amount: Number(tierAmount.toFixed(precision)),
              rate: Number(weightedRate.toFixed(8)),
            };
          }
          return [month, { usage, amount, rate, comparison, tiers }] as const;
        }),
    );
    const points = Array.from({ length: 12 }, (_, index) => {
      const monthNumber = String(index + 1).padStart(2, "0");
      const month = `${year}-${monthNumber}`;
      const summary = summaries.get(month);
      return {
        month,
        usage: summary?.usage ?? null,
        amount: summary?.amount ?? null,
        rate: summary?.rate ?? null,
        comparison: summary?.comparison ?? null,
        tiers: summary?.tiers,
        previousYear:
          comparisonYear === null ? undefined : summaries.get(`${comparisonYear}-${monthNumber}`),
      };
    });
    const firstRatedBill = points.find((point) => point.rate !== null);
    const lastBill = points.filter((point) => point.amount !== null).at(-1);
    const yearComparison =
      firstRatedBill?.rate != null &&
      lastBill?.rate != null &&
      lastBill.usage !== null &&
      firstRatedBill.month !== lastBill.month
        ? {
            ...compareRate(
              { month: firstRatedBill.month, rate: firstRatedBill.rate },
              lastBill.rate,
              lastBill.usage,
            ),
            throughMonth: lastBill.month,
          }
        : null;
    return { id, kind, name, currency, year, comparisonYear, points, yearComparison };
  }).filter((group) => group.points.some((point) => point.amount !== null || point.previousYear));
}
