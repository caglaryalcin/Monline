import { type BusinessCalendar, lastWeekdayOfMonth } from "@/lib/lastWeekday";

export function paymentDateAtOffset(
  nextPayment: string,
  cycle: string,
  frequency: number,
  offset: number,
  calendar?: BusinessCalendar,
  billingAnchorDay?: number,
): string {
  const date = new Date(nextPayment + "T00:00:00.000Z");
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(nextPayment) ||
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== nextPayment ||
    !Number.isInteger(frequency) ||
    frequency < 1
  )
    return "";
  if (offset === 0) return nextPayment;
  const months: Record<string, number> = { Monthly: 1, "Last-Weekday": 1, Quarterly: 3, "Half-Yearly": 6, Yearly: 12 };
  if (months[cycle]) {
    const day = billingAnchorDay && Number.isInteger(billingAnchorDay) && billingAnchorDay >= 1 && billingAnchorDay <= 31
      ? billingAnchorDay : date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() + offset * frequency * months[cycle]);
    if (!Number.isFinite(date.getTime())) return "";
    const last = new Date(date.getTime());
    last.setUTCMonth(last.getUTCMonth() + 1);
    last.setUTCDate(0);
    date.setUTCDate(Math.min(day, last.getUTCDate()));
    if (cycle === "Last-Weekday") date.setUTCDate(Number(lastWeekdayOfMonth(date.toISOString().slice(0, 10), calendar).slice(8, 10)));
  } else if (cycle === "Daily" || cycle === "Weekly") {
    date.setUTCDate(date.getUTCDate() + offset * frequency * (cycle === "Weekly" ? 7 : 1));
  } else if (cycle !== "One-Time") return "";
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : "";
}

export function automaticStartDate(date: string, cycle: string, frequency = 1, calendar?: BusinessCalendar) {
  return paymentDateAtOffset(date, cycle, frequency, -1, calendar);
}

export function nextPaymentDate(date: string, cycle: string, frequency = 1, calendar?: BusinessCalendar) {
  return paymentDateAtOffset(date, cycle, frequency, 1, calendar);
}
