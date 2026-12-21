import { CostHistoryCard } from "@/components/dashboard/CostHistoryCard";
import type { StatisticsHistoryPoint } from "@/components/statistics/statistics.types";
import { usePriceFormatter } from "@/contexts/CurrencyDisplayContext";

interface StatisticsHistoryCardProps {
  data: StatisticsHistoryPoint[];
  mainCode?: string;
  mainSymbol: string;
}

export function StatisticsHistoryCard({ data, mainCode, mainSymbol }: StatisticsHistoryCardProps) {
  const formatPrice = usePriceFormatter();
  return (
    <CostHistoryCard
      data={data}
      className=""
      currencySymbol={mainSymbol}
      currencyCode={mainCode}
      formatValue={(value) => formatPrice(value, mainSymbol, { currencyCode: mainCode })}
    />
  );
}
