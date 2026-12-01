import type { ReviewTransaction } from "@/lib/statements";

export interface MembershipAmountDraft {
  signature: string;
  amount: string;
  confirmed: boolean;
}
export interface MembershipMonthComparison {
  period: string;
  transactionIds: string[];
  count: number;
  total: number;
  expectedPrice: number;
  signature: string;
  amount: string;
  amountMatches: boolean;
  required: boolean;
  confirmed: boolean;
}
export function membershipComparisons(rows: ReviewTransaction[], selected: Set<string>, target: string,
  expectedPrice: number, existing: boolean, drafts: Record<string, MembershipAmountDraft>): MembershipMonthComparison[] {
  const months = new Map<string, ReviewTransaction[]>();
  for (const row of rows) {
    if (!selected.has(row.id)) continue;
    const period = row.date.slice(0, 7);
    months.set(period, [...(months.get(period) ?? []), row]);
  }
  return [...months].sort(([a], [b]) => a.localeCompare(b)).map(([period, entries]) => {
    const transactionIds = entries.map((row) => row.id).sort();
    const total = entries.reduce((sum, row) => sum + Math.round(row.amount * 100), 0) / 100;
    const signature = JSON.stringify([target, period, expectedPrice, total, transactionIds]);
    const draft = drafts[period]?.signature === signature ? drafts[period] : undefined;
    const amount = draft?.amount ?? String(expectedPrice);
    const amountMatches = /^\d+(?:[.,]\d{1,2})?$/.test(amount.trim()) &&
      Math.round(Number(amount.replace(",", ".")) * 100) === Math.round(total * 100);
    return { period, transactionIds, count: entries.length, total, expectedPrice, signature, amount, amountMatches,
      required: !existing || entries.length > 1 || Math.round(total * 100) !== Math.round(expectedPrice * 100),
      confirmed: !!draft?.confirmed && amountMatches };
  });
}
