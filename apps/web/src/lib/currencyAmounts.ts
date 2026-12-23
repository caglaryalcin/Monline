import Decimal from "decimal.js-light";

import { numberFormatter } from "@/lib/numberFormat";
import type { Currency } from "@/types";

export function getCurrencyFractionDigits(currencyCode?: string): number {
  if (!currencyCode) return 2;
  try {
    return numberFormatter({ style: "currency", currency: currencyCode.toUpperCase() }, "en-US")
      .resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

export function mainCurrencyPrecision(currencies: Currency[]) {
  return getCurrencyFractionDigits(currencies.find((currency) => currency.is_main)?.code);
}

export function convertCurrencyAmount(amount: number, sourceRate: number, targetRate: number, precision: number) {
  return new Decimal(amount).times(targetRate).div(sourceRate)
    .toDecimalPlaces(precision, Decimal.ROUND_HALF_UP).toNumber();
}
