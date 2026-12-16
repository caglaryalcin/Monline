export const CHART_COLORS = Array.from(
  { length: 10 },
  (_, index) => `rgb(var(--chart-${index + 1}))`,
);

const COMPARISON_DASHES = ["5 4", "2 4", "9 4 2 4", "9 4"];

export function chartYearLine(year: number, baseYear: number) {
  if (year === baseYear) return { color: "var(--history-line)", dash: undefined };
  const index = Math.abs(baseYear - year) - 1;
  return {
    color: CHART_COLORS[index % CHART_COLORS.length],
    dash: COMPARISON_DASHES[Math.floor(index / CHART_COLORS.length) % COMPARISON_DASHES.length],
  };
}
