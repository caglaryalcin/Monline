import { isValidISODate } from "@/lib/dateInput";
import type { InstallmentPlan, SpendingData, SpendingEvent } from "@/lib/spending";
import { isBillingPaused } from "@/lib/subscriptionPauses";
import { paymentDateAtOffset } from "@/lib/subscriptionStartDate";
import type { Subscription } from "@/types";

export interface ScheduledInstallment extends InstallmentPlan {
  source_period: string;
  projected: boolean;
}

export interface ManualInstallmentMonth {
  plan: Subscription;
  date: string;
  period: string;
  current: number;
  total: number;
  remaining: number;
  next_month: string;
}

const monthIndex = (month: string) =>
  /^\d{4}-(0[1-9]|1[0-2])$/.test(month)
    ? Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1
    : null;
const monthName = (index: number) =>
  `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
const normalize = (name: string) =>
  name.normalize("NFKC").trim().toLocaleLowerCase("tr").replace(/\s+/g, " ");

export function manualInstallmentSchedule(plan: Subscription): ManualInstallmentMonth[] {
  const total = plan.payment_limit ?? 0;
  const anchor = plan.next_payment.slice(0, 10);
  const cycle = plan.expand?.cycle?.name ?? "Monthly";
  const dateAt = (offset: number) => paymentDateAtOffset(anchor, cycle, plan.frequency || 1, offset,
    plan.billing_calendar, plan.billing_anchor_day);
  if (!Number.isSafeInteger(total) || total < 2 || !dateAt(0) || anchor < "1970-01-01" || anchor > "2200-12-31") return [];

  const completed = Math.min(total, Math.max(0, Math.floor(plan.payments_completed || 0)));
  const anchorNumber = Math.min(completed + 1, total);
  const savedStart = plan.start_date?.slice(0, 10) ?? "";
  const start = isValidISODate(savedStart) && savedStart >= "1970-01-01" ? savedStart : anchor;
  // Manual card plans can store the next unpaid installment as their start date.
  // The completed count still places the installments that precede it.
  const historyStart = plan.credit_card ? "1970-01-01" : start;
  const end = [plan.end_date, plan.cancellation_date]
    .map((date) => date?.slice(0, 10) ?? "")
    .filter(isValidISODate)
    .sort()[0] ?? "2200-12-31";
  const past: { date: string; current: number }[] = [];
  let previous = anchor;
  for (let current = anchorNumber - 1, offset = -1; current > 0; offset--) {
    const date = dateAt(offset);
    if (!date || date >= previous || date < historyStart) break;
    previous = date;
    if (isBillingPaused(plan, date)) continue;
    if (date <= end) past.push({ date, current });
    current--;
  }

  const occurrences = past.reverse();
  if (plan.inactive) {
    if (completed === total && anchor >= start && anchor <= end && !isBillingPaused(plan, anchor)) {
      occurrences.push({ date: anchor, current: anchorNumber });
    }
  } else {
    previous = "";
    for (let current = anchorNumber, offset = 0; current <= total; offset++) {
      const date = dateAt(offset);
      if (!date || date <= previous || date > end || date > "2200-12-31") break;
      previous = date;
      if (date < start || isBillingPaused(plan, date)) continue;
      occurrences.push({ date, current });
      current++;
    }
  }

  const months = new Map<string, ManualInstallmentMonth>();
  for (const [index, { date, current }] of occurrences.entries()) {
    const period = date.slice(0, 7);
    months.set(period, { plan, date, period, current, total, remaining: total - current,
      next_month: occurrences[index + 1]?.date.slice(0, 7) ?? "" });
  }
  return [...months.values()];
}

export function installmentSchedule(
  data: Pick<SpendingData, "installments"> & { events: Pick<SpendingEvent, "statement_id" | "bank">[] },
  currentMonth: string,
) {
  const sourceBanks = new Map(
    data.events
      .filter((event) => event.statement_id && event.bank)
      .map((event) => [event.statement_id!, event.bank!]),
  );
  const cohorts = new Map<string, Map<string, InstallmentPlan[]>>();
  const seen = new Set<string>();
  const result: ScheduledInstallment[] = [];
  for (const plan of data.installments) {
    const index = monthIndex(plan.period);
    if (
      seen.has(plan.id) ||
      index == null ||
      !Number.isInteger(plan.current) ||
      !Number.isInteger(plan.total) ||
      plan.current < 1 ||
      plan.current > plan.total ||
      plan.total > 999 ||
      !Number.isFinite(plan.amount) ||
      plan.amount < 0
    )
      continue;
    seen.add(plan.id);
    result.push({ ...plan, source_period: plan.period, projected: false });
    const bank = sourceBanks.get(plan.statement_id) || "";
    const card = plan.credit_card ? `card:${plan.credit_card}`
      : plan.row_id ? `ledger:${plan.row_id}`
      : plan.card_name ? `${bank}:${normalize(plan.card_name)}`
      : bank || plan.statement_id;
    const key = JSON.stringify([
      card,
      normalize(plan.name),
      plan.currency,
      plan.total,
      index - plan.current + 1,
    ]);
    const months = cohorts.get(key) ?? new Map<string, InstallmentPlan[]>();
    const plans = months.get(plan.period) ?? [];
    if (!plans.length || plans[0].statement_id === plan.statement_id) plans.push(plan);
    months.set(plan.period, plans);
    cohorts.set(key, months);
  }
  for (const months of cohorts.values()) {
    const snapshots = new Map<number, InstallmentPlan[]>();
    for (const [, plans] of [...months].sort(([a], [b]) => a.localeCompare(b)))
      [...plans]
        .sort((a, b) => a.amount - b.amount || a.id.localeCompare(b.id))
        .forEach((plan, slot) => snapshots.set(slot, [...(snapshots.get(slot) ?? []), plan]));
    for (const plans of snapshots.values()) {
      for (const [snapshot, plan] of plans.entries()) {
        const sourceIndex = monthIndex(plan.period)!;
        for (let offset = 1; offset <= plan.total - plan.current; offset++) {
          const period = monthName(sourceIndex + offset);
          if (plan.next_statement_period && period >= plan.next_statement_period) break;
          if (plans[snapshot + 1] && period >= plans[snapshot + 1].period) break;
          if (period < currentMonth || period.length !== 7) continue;
          const remaining = plan.total - plan.current - offset;
          result.push({
            ...plan,
            id: `${plan.id}:forecast:${period}`,
            source_period: plan.period,
            projected: true,
            period,
            date: `${period}-01`,
            current: plan.current + offset,
            remaining,
            remaining_amount: (Math.round(plan.amount * 100) * remaining) / 100,
            next_month: remaining ? monthName(sourceIndex + offset + 1) : "",
          });
        }
      }
    }
  }
  return result.sort(
    (a, b) =>
      a.period.localeCompare(b.period) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );
}
