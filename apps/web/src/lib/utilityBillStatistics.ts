import Decimal from "decimal.js-light";

import { getCurrencyFractionDigits } from "@/lib/currencyAmounts";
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

interface MonthlyUtilityBill {
  month: string;
  usage: number;
  amount: number;
  rate: number | null;
  unitCost: number | null;
  tiers: ElectricityTiers;
}

interface AnnualUtilityUsage {
  total: number | null;
  incomplete: boolean;
}

export function utilityBillTrends(bills: UtilityBill[], year: number, comparisonYears: number[] = []) {
  const years = [year, ...comparisonYears];
  const selectedYears = new Set(years);
  const groups = new Map<
    string,
    {
      bill: UtilityBill;
      months: Map<string, MonthlyUtilityAmounts>;
      annualUsageByYear: Map<number, AnnualUtilityUsage>;
    }
  >();
  for (const bill of bills) {
    const billYear = Number(bill.month.slice(0, 4));
    if (!selectedYears.has(billYear)) continue;
    const id = JSON.stringify([bill.kind, bill.name.normalize("NFC").toLowerCase(), bill.currency]);
    const group = groups.get(id) ?? {
      bill,
      months: new Map<string, MonthlyUtilityAmounts>(),
      annualUsageByYear: new Map<number, AnnualUtilityUsage>(),
    };
    const annualUsage = group.annualUsageByYear.get(billYear) ?? { total: null, incomplete: false };
    const usage = bill.kind === "gas" ? bill.gas_energy_kwh : bill.usage;
    if (usage == null) annualUsage.incomplete = true;
    else annualUsage.total = (annualUsage.total ?? 0) + usage;
    group.annualUsageByYear.set(billYear, annualUsage);

    const total: MonthlyUtilityAmounts = group.months.get(bill.month) ?? {
      usage: 0,
      amount: 0,
      tiers: {},
    };
    total.usage += bill.usage;
    total.amount = new Decimal(total.amount).plus(bill.amount).toNumber();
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

  return Array.from(groups, ([id, { bill, months, annualUsageByYear }]) => {
    const { kind, name, currency } = bill;
    const precision = getCurrencyFractionDigits(currency);
    const compareBills = (baseline: MonthlyUtilityBill, current: MonthlyUtilityBill) => {
      const sameUsage = baseline.usage === current.usage;
      const baselineRate = kind === "gas" ? baseline.rate : baseline.unitCost;
      const currentRate = kind === "gas" ? current.rate : current.unitCost;
      let baselineAmount: Decimal | null = null;
      if (sameUsage) baselineAmount = new Decimal(baseline.amount);
      else if (baseline.usage > 0)
        baselineAmount = new Decimal(baseline.amount).times(current.usage).div(baseline.usage);
      return {
        month: baseline.month,
        throughMonth: current.month,
        percent:
          baselineRate !== null && baselineRate > 0 && currentRate !== null
            ? (currentRate - baselineRate) / baselineRate
            : null,
        effect:
          baselineAmount === null
            ? null
            : new Decimal(current.amount).minus(baselineAmount)
                .toDecimalPlaces(precision, Decimal.ROUND_HALF_UP).toNumber(),
        sameUsage,
      };
    };
    const summaries = new Map<string, MonthlyUtilityBill>(
      Array.from(months, ([month, total]) => {
        const usage = Number(total.usage.toFixed(6));
        const amount = total.amount;
        const unitCost = usage > 0 ? new Decimal(amount).div(usage).toNumber() : null;
        const rate = kind === "electricity" ? unitCost : (total.tariffPrice ?? null);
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
            amount: tierAmount,
            rate: Number(weightedRate.toFixed(8)),
          };
        }
        return [month, { month, usage, amount, rate, unitCost, tiers }] as const;
      }),
    );
    const currentBills: MonthlyUtilityBill[] = [];
    const points = Array.from({ length: 12 }, (_, index) => {
      const monthNumber = String(index + 1).padStart(2, "0");
      const month = `${year}-${monthNumber}`;
      const billsByYear = Object.fromEntries(
        years.map((value) => [value, summaries.get(`${value}-${monthNumber}`)] as const),
      );
      const summary = billsByYear[year];
      if (summary) currentBills.push(summary);
      const sameMonthComparisons = summary
        ? comparisonYears.flatMap((value) => {
            const baseline = billsByYear[value];
            if (!baseline) return [];
            return [{
              ...compareBills(baseline, summary),
              hasRate: baseline.rate !== null || summary.rate !== null,
            }];
          })
        : [];
      return { month, billsByYear, sameMonthComparisons };
    });
    const firstBill = currentBills[0];
    const lastBill = currentBills.at(-1);
    const yearComparison =
      firstBill && lastBill && firstBill !== lastBill ? compareBills(firstBill, lastBill) : null;
    return { id, kind, name, currency, year, years, points, yearComparison, annualUsageByYear };
  });
}
