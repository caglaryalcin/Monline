export interface CostHistoryPoint {
  name: string;
  cost: number;
  isCurrent?: boolean;
}

export interface CostHistoryChartPoint extends Omit<CostHistoryPoint, "cost"> {
  cost: number | null;
  forecast?: number;
  isForecast?: boolean;
  paidCost?: number | null;
  upcomingCost?: number;
}

export function buildCostHistory(
  snapshots: { year: number; month: number; total: number }[],
  currentMonthly?: number,
  now = new Date(),
  payments: { year: number; month: number; total: number }[] = [],
): CostHistoryPoint[] {
  const currentKey = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, "0")}`;
  const byMonth = new Map<string, CostHistoryPoint>();
  for (const point of snapshots) {
    const key = `${point.year}/${String(point.month).padStart(2, "0")}`;
    if (point.month < 1 || point.month > 12 || key > currentKey || !Number.isFinite(point.total))
      continue;
    byMonth.set(key, { name: key, cost: Number(point.total.toFixed(2)) });
  }
  if (currentMonthly !== undefined && Number.isFinite(currentMonthly)) {
    byMonth.set(currentKey, {
      name: currentKey,
      cost: Number(currentMonthly.toFixed(2)),
      isCurrent: true,
    });
  }
  for (const point of payments) {
    const key = `${point.year}/${String(point.month).padStart(2, "0")}`;
    if (point.month < 1 || point.month > 12 || key > currentKey || !Number.isFinite(point.total))
      continue;
    byMonth.set(key, {
      name: key,
      cost: Number(point.total.toFixed(2)),
      ...(key === currentKey ? { isCurrent: true } : {}),
    });
  }
  return [...byMonth.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function historyDelta(current: CostHistoryPoint, previous?: CostHistoryPoint) {
  if (!previous) return null;
  const currentDate = /^(\d{4})\/(\d{2})$/.exec(current.name);
  const previousDate = /^(\d{4})\/(\d{2})$/.exec(previous.name);
  if (
    !currentDate ||
    !previousDate ||
    +currentDate[1] * 12 + +currentDate[2] - (+previousDate[1] * 12 + +previousDate[2]) !== 1
  )
    return null;
  const amount = Number((current.cost - previous.cost).toFixed(2));
  return { amount, percent: previous.cost === 0 ? null : (amount / previous.cost) * 100 };
}

export function yearMonths(
  data: CostHistoryPoint[],
  year: number,
  forecasts: CostHistoryPoint[] = [],
  now = new Date(),
): CostHistoryChartPoint[] {
  const byMonth = new Map(
    data.filter((point) => Number.isFinite(point.cost)).map((point) => [point.name, point]),
  );
  const points: CostHistoryChartPoint[] = Array.from({ length: 12 }, (_, index) => {
    const name = `${year}/${String(index + 1).padStart(2, "0")}`;
    return { name, cost: null as number | null, ...byMonth.get(name) };
  });
  if (year < now.getFullYear()) return points;
  const currentName = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, "0")}`;
  const upcomingByMonth = new Map(
    forecasts
      .filter((point) => Number.isFinite(point.cost) && point.cost >= 0)
      .map(({ name, cost }) => [name, cost]),
  );
  for (const point of points) {
    const upcomingCost = upcomingByMonth.get(point.name);
    if (upcomingCost === undefined || point.name < currentName) continue;
    if (point.name === currentName) {
      point.paidCost = point.cost;
      point.upcomingCost = upcomingCost;
      point.forecast =
        (Math.round((point.cost ?? 0) * 100) + Math.round(upcomingCost * 100)) / 100;
    } else point.forecast = upcomingCost;
    point.cost = null;
    point.isForecast = true;
  }
  for (let index = 1; index < points.length; index++) {
    const point = points[index];
    const previous = points[index - 1];
    if (point.isForecast && previous.forecast == null && previous.cost !== null)
      previous.forecast = previous.cost;
  }
  return points;
}

export function historyMonth(name: string, language: string, full = false, includeYear = true) {
  const match = /^(\d{4})\/(\d{2})$/.exec(name);
  if (!match) return name;
  return new Intl.DateTimeFormat(language.replace("_", "-"), {
    month: full ? "long" : "short",
    year: includeYear ? "numeric" : undefined,
  }).format(new Date(+match[1], +match[2] - 1, 1));
}
