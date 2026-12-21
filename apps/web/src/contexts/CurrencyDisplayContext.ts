import { createContext, useContext } from "react";

import { formatPrice, type PriceFormatOptions } from "@/lib/utils";

export const ShowCurrencyCodeContext = createContext(false);

export function usePriceFormatter() {
  const showCurrencyCode = useContext(ShowCurrencyCodeContext);

  return (
    value: number,
    symbol: string | undefined,
    options?: Omit<PriceFormatOptions, "showCurrencyCode">,
  ) =>
    formatPrice(value, symbol, showCurrencyCode ? { ...options, showCurrencyCode } : options);
}
