import { createContext, useContext } from "react";

import { financeCurrencyQuote } from "@/lib/financeCurrency";

export const FinanceCurrencyContext = createContext(financeCurrencyQuote("TRY", 1));
export const useFinanceCurrencyValue = () => useContext(FinanceCurrencyContext);
