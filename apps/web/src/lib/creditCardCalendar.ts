import { findBillProvider } from "@/lib/billProviders";
import { cardBankName, type CreditCard, supportedCardBank } from "@/lib/creditCards";
import type { CardCalendarPayment } from "@/lib/spending";

export interface CreditCardClosing {
  kind: "closing" | "payment_due" | "payment";
  card: CreditCard;
  date: string;
  original_date: string;
  cycle_month: string;
  payment?: CardCalendarPayment;
  paymentStatus?: "paid" | "partial" | "unpaid" | "recorded" | "unknown";
  ledgerEntryId?: string;
}
function dateString(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
export function creditCardClosing(card: CreditCard, year: number, month: number): CreditCardClosing | null {
  const day = card.statement_day || 0;
  if (!Number.isInteger(day) || day < 1 || day > 31) return null;
  const lastDay = new Date(year, month, 0, 12).getDate();
  const date = new Date(year, month - 1, Math.min(day, lastDay), 12);
  const original = dateString(date);
  if (card.statement_weekend_adjust) {
    if (date.getDay() === 6) date.setDate(date.getDate() + 2);
    else if (date.getDay() === 0) date.setDate(date.getDate() + 1);
  }
  return { kind: "closing", card, date: dateString(date), original_date: original, cycle_month: `${year}-${String(month).padStart(2, "0")}` };
}
export function creditCardClosings(cards: CreditCard[], year: number, month: number, adjacent = false) {
  const from = dateString(new Date(year, month - 1, adjacent ? -5 : 1, 12));
  const to = dateString(new Date(year, month, adjacent ? 6 : 0, 12));
  return [-2, -1, 0, 1].flatMap(offset => {
    const cycle = new Date(year, month - 1 + offset, 1, 12);
    return cards.flatMap(card => {
      const event = creditCardClosing(card, cycle.getFullYear(), cycle.getMonth() + 1);
      if (!event) return [];
      const events = [event];
      if (supportedCardBank(card.bank) === "enpara") {
        const due = new Date(`${event.date}T12:00:00`);
        due.setDate(due.getDate() + 10);
        const date = dateString(due);
        events.push({ ...event, kind: "payment_due", date, original_date: date });
      }
      return events.filter(item => item.date >= from && item.date <= to);
    });
  }).sort((a, b) => a.date.localeCompare(b.date) || a.card.id.localeCompare(b.card.id));
}

export function cardPaymentSource(payment: CardCalendarPayment) {
  if (payment.match && !payment.match.separated) return "card_calendar_matched";
  if (payment.source === "manual") return "card_calendar_manual";
  return payment.source === "ledger" ? "spending_source_ledger" : "spending_source_statement";
}

export function coveredManualPayment(payment: CardCalendarPayment, payments: CardCalendarPayment[]) {
  return !!payment.manual_cycle && payments.some((entry) =>
    entry.paid && !entry.manual_cycle && entry.card_id === payment.card_id && entry.date === payment.date);
}

export function calendarCardEvents(cards: CreditCard[], payments: CardCalendarPayment[], year: number, month: number, adjacent = false) {
  const from = dateString(new Date(year, month - 1, adjacent ? -5 : 1, 12));
  const to = dateString(new Date(year, month, adjacent ? 6 : 0, 12));
  const cardById = new Map(cards.map((card) => [card.id, card]));
  const scheduled = creditCardClosings(cards, year, month, adjacent).map((event): CreditCardClosing => {
    if (event.kind !== "payment_due") return event;
    const [cycleYear, cycleMonth] = event.cycle_month.split("-").map(Number);
    const close = creditCardClosing(event.card, cycleYear, cycleMonth)?.date ?? event.date;
    const related = payments.filter((payment) => payment.card_id === event.card.id &&
      (payment.manual_cycle ? payment.manual_cycle === event.cycle_month :
        payment.payment_month === event.date.slice(0, 7) || (payment.paid && payment.date >= close && payment.date <= event.date)));
    const paid = related.some((payment) => payment.paid);
    const planned = related.filter((payment) => !payment.paid);
    const confirmed = related.some((payment) => payment.paid && (payment.manual_cycle || payment.id.startsWith("ledger:")));
    return { ...event, ledgerEntryId: planned.length === 1 ? planned[0].id.slice("ledger:".length) : undefined,
      paymentStatus: paid && planned.length ? "partial" : planned.length ? "unpaid" : confirmed ? "paid" : paid ? "recorded" : "unknown" };
  });
  for (const payment of payments) {
    const card = cardById.get(payment.card_id);
    if (!card || payment.date < from || payment.date > to) continue;
    // Visibility only affects the calendar row, never the payment status above.
    if (payment.hidden || coveredManualPayment(payment, payments)) continue;
    scheduled.push({ kind: "payment", card, date: payment.date, original_date: payment.date,
      cycle_month: payment.manual_cycle || payment.payment_month, payment, paymentStatus: payment.paid ? "paid" : "unpaid",
      ledgerEntryId: !payment.paid && payment.id.startsWith("ledger:") ? payment.id.slice("ledger:".length) : undefined });
  }
  return scheduled.sort((a, b) => a.date.localeCompare(b.date) || a.card.id.localeCompare(b.card.id));
}

export function canMarkCardPayment(event: CreditCardClosing) {
  return !!event.ledgerEntryId || (event.kind === "payment_due" &&
    (event.paymentStatus === "unknown" || event.paymentStatus === "recorded"));
}

export function cardCalendarLabel(event: CreditCardClosing) {
  if (event.kind === "closing") return "credit_cards_statement_day";
  if (event.kind === "payment_due") return "credit_cards_payment_due";
  return "card_calendar_payment";
}

export function statementClosingLogo(event: CreditCardClosing) {
  if (event.kind !== "closing") return undefined;
  const bank = findBillProvider(cardBankName(event.card.bank));
  return bank?.group === "banks" ? { name: bank.name, url: `https://${bank.domain}` } : undefined;
}
