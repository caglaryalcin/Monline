import { chartYearLine } from "@/lib/chartYear";

export function StatisticsYearLegend({ baseYear, years }: { baseYear: number; years: number[] }) {
  const orderedYears = [...years].sort((a, b) => a - b);
  return (
    <ul className="monline-scroll flex max-h-20 flex-wrap items-center gap-x-4 gap-y-1 overflow-y-auto text-xs text-muted-foreground">
      {orderedYears.map((year) => {
        const { color, dash } = chartYearLine(year, baseYear);
        return (
          <li key={year} className="inline-flex items-center gap-1.5 tabular-nums">
            <span
              aria-hidden="true"
              className="w-5 border-t-2"
              style={{ borderColor: color, borderTopStyle: dash ? "dashed" : "solid" }}
            />
            {year}
          </li>
        );
      })}
    </ul>
  );
}
