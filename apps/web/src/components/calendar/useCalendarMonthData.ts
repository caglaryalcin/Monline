import { useMemo } from "react";

import { matchesCalendarSearch } from "@/components/calendar/calendarSearch";
import { calendarAmounts, calendarCarryover } from "@/components/calendar/calendarTotals";
import { paymentAppearance } from "@/components/calendar/paymentAppearance";
import {
  type DayEntry,
  getOccurrencesInMonth,
  getPaymentRecord,
  parseLocalDate,
  toDateOnly,
  toDateStr,
} from "@/components/calendar/types";
import { useLocalToday } from "@/hooks/useLocalToday";
import type { FinanceData } from "@/lib/finance";
import { type SpendingData, type SpendingEvent, uncoveredSpending } from "@/lib/spending";
import { isMembershipGroupPayment, isVisibleSubscriptionPayment, paymentOwnerId, withStandalonePayments } from "@/lib/standalonePayments";
import { isTrialDate } from "@/lib/subscriptionTrial";
import type { Currency, Cycle, PaymentRecord, Subscription } from "@/types";

import { statementCalendarDate } from "../../../../backend/src/domain/lib/pure/statement-calendar-date.mjs";

const NO_RECORDS: PaymentRecord[] = [];
const NO_SPENDING: SpendingEvent[] = [];
const NO_MOVES: NonNullable<SpendingData["calendar_moves"]> = [];

interface UseCalendarMonthDataParams {
  subscriptions: Subscription[];
  cycles: Cycle[];
  currencies: Currency[];
  year: number;
  month: number;
  selectedDay: number | null;
  paymentRecords?: PaymentRecord[];
  spendingEvents?: SpendingEvent[];
  financeData?: FinanceData;
  calendarMoves?: SpendingData["calendar_moves"];
  includeAdjacentDays?: boolean;
  searchTerm?: string;
  enabled?: boolean;
}

export function useCalendarMonthData({
  subscriptions,
  cycles,
  currencies,
  year,
  month,
  selectedDay,
  paymentRecords = NO_RECORDS,
  spendingEvents = NO_SPENDING,
  financeData,
  calendarMoves = NO_MOVES,
  includeAdjacentDays = false,
  searchTerm = "",
  enabled = true,
}: UseCalendarMonthDataParams) {
  const localToday = useLocalToday();
  const mainCurrency = useMemo(
    () => currencies.find((currency) => currency.is_main) ?? currencies[0],
    [currencies],
  );

  const currencyById = useMemo(
    () => new Map(currencies.map((currency) => [currency.id, currency])),
    [currencies],
  );

  const recordsByOwner = useMemo(() => {
    const grouped = new Map<string, PaymentRecord[]>();
    if (!enabled) return grouped;
    for (const record of paymentRecords) {
      const owner = paymentOwnerId(record);
      const records = grouped.get(owner) ?? [];
      records.push(record);
      grouped.set(owner, records);
      if (isMembershipGroupPayment(record) && record.subscription_id) {
        const parentRecords = grouped.get(record.subscription_id) ?? [];
        parentRecords.push(record);
        grouped.set(record.subscription_id, parentRecords);
      }
    }
    return grouped;
  }, [paymentRecords, enabled]);

  const allEntriesByDate = useMemo<Record<string, DayEntry[]>>(() => {
    const entries: Record<string, DayEntry[]> = {};
    if (!enabled) return entries;
    const first = new Date(year, month - 1, 1);
    const last = new Date(year, month, 0);
    if (includeAdjacentDays) {
      first.setDate(first.getDate() - first.getDay());
      last.setDate(last.getDate() + 6 - last.getDay());
    }
    const visible = (date: Date) => date >= first && date <= last;
    const months = (includeAdjacentDays ? [-1, 0, 1] : [0]).map(
      (offset) => new Date(year, month - 1 + offset, 1),
    );
    const recordsBySubscription = new Map<string, PaymentRecord[]>();
    const statementCharges = new Map<string, SpendingEvent>();
    for (const event of spendingEvents) {
      if (event.source === "statement" && event.payment_record_id &&
          event.linked_payment_amount != null && !event.duplicate_of)
        statementCharges.set(event.payment_record_id, event);
    }
    const visibleRecords: PaymentRecord[] = [];
    for (const record of paymentRecords) {
      const date = parseLocalDate(record.due_date);
      if (!date || !visible(date)) continue;
      visibleRecords.push(record);
      const group = recordsBySubscription.get(paymentOwnerId(record)) ?? [];
      group.push(record);
      recordsBySubscription.set(paymentOwnerId(record), group);
    }

    for (const subscription of withStandalonePayments(subscriptions, visibleRecords, currencies)) {
      const subscriptionRecords = recordsBySubscription.get(subscription.id) ?? [];
      const dates = new Set(
        months
          .flatMap((date) =>
            getOccurrencesInMonth(
              subscription,
              date.getFullYear(),
              date.getMonth() + 1,
              cycles,
              recordsByOwner.get(subscription.id) ?? NO_RECORDS,
            ),
          )
          .map(toDateStr),
      );
      for (const record of subscriptionRecords) {
        dates.add(toDateOnly(record.due_date));
      }
      for (const key of [...dates].sort()) {
        const date = parseLocalDate(key)!;
        if (!visible(date)) continue;
        const record = getPaymentRecord(subscriptionRecords, subscription.id, key);
        if (!isVisibleSubscriptionPayment(subscription, record)) continue;
        const charge = record?.paid_at ? statementCharges.get(record.id) : undefined;
        // The payment list and spending feed can refresh independently.
        const amount = charge && charge.date === key && charge.linked_payment_amount === record?.amount &&
          charge.source_key && record?.statement_sources?.includes(charge.source_key)
          ? charge.amount : record?.amount;
        (entries[key] ??= []).push({
          sub:
            record?.currency && record.currency !== subscription.currency
              ? {
                  ...subscription,
                  currency: record.currency,
                  expand: {
                    ...subscription.expand,
                    currency: currencyById.get(record.currency) ?? record.expand?.currency,
                  },
                }
              : subscription,
          date,
          ...(amount != null
            ? { amount }
            : isTrialDate(subscription, key)
              ? { amount: 0 }
              : {}),
        });
      }
    }

    for (const event of uncoveredSpending(spendingEvents, paymentRecords, subscriptions)) {
      if (event.source === "ledger" && event.card_paid) continue;
      const move = calendarMoves.find(
        (move) =>
          move.source === event.source &&
          move.source_id === event.id &&
          move.source_date === event.date,
      );
      const actualCardDate = event.kind === "card_payment" && event.status === "settled" ? event.settled_date : undefined;
      const date = parseLocalDate(move?.date || actualCardDate || statementCalendarDate(event));
      if (!date || !visible(date)) continue;
      const currency = currencies.find((item) => item.code === event.currency) || {
        id: `spending:${event.currency}`,
        code: event.currency,
        name: event.currency,
        symbol: event.currency,
        rate: 0,
        is_main: false,
        user: "",
      };
      const sub: Subscription = {
        id: event.id,
        name: event.name,
        price: event.amount,
        currency: currency.id,
        frequency: 1,
        cycle: "",
        next_payment: event.date,
        start_date: event.date,
        auto_renew: false,
        inactive: true,
        notify: false,
        notify_days_before: 0,
        user: "",
        expand: { currency },
      };
      (entries[toDateStr(date)] ??= []).push({ sub, date, amount: event.amount, spending: event });
    }
    return entries;
  }, [
    subscriptions,
    cycles,
    year,
    month,
    paymentRecords,
    spendingEvents,
    currencies,
    calendarMoves,
    includeAdjacentDays,
    enabled,
    recordsByOwner,
    currencyById,
  ]);

  const entriesByDate = useMemo<Record<string, DayEntry[]>>(() => {
    if (!searchTerm.trim()) return allEntriesByDate;
    return Object.fromEntries(
      Object.entries(allEntriesByDate)
        .map(
          ([date, entries]) =>
            [
              date,
              entries.filter((entry) => matchesCalendarSearch(entry.sub.name, searchTerm)),
            ] as const,
        )
        .filter(([, entries]) => entries.length > 0),
    );
  }, [allEntriesByDate, searchTerm]);

  const entriesByDay = useMemo<Record<number, DayEntry[]>>(
    () =>
      Object.fromEntries(
        Object.entries(entriesByDate)
          .filter(([date]) => date.startsWith(`${year}-${String(month).padStart(2, "0")}-`))
          .map(([date, entries]) => [Number(date.slice(8, 10)), entries]),
      ),
    [entriesByDate, year, month],
  );

  const amounts = useMemo(
    () => calendarAmounts(spendingEvents, currencies, financeData),
    [spendingEvents, currencies, financeData],
  );
  const carryover = useMemo(
    () => enabled ? calendarCarryover(financeData, currencies, year, month) : 0,
    [financeData, currencies, year, month, enabled],
  );
  const undatedEvents = useMemo(
    () =>
      uncoveredSpending(spendingEvents, paymentRecords, subscriptions).filter(
        (item) =>
          item.undated && item.statement_period === `${year}-${String(month).padStart(2, "0")}`,
      ),
    [spendingEvents, paymentRecords, subscriptions, year, month],
  );

  const stats = useMemo(() => {
    if (!enabled) return { count: 0, subscriptionTotal: 0, total: 0, due: 0, awaitingConfirmation: 0, unpaidTotal: 0 };
    const today = new Date(localToday + "T00:00:00");

    let count = 0;
    let subscriptionTotal = 0;
    let total = Math.round((carryover ?? 0) * 100);
    let due = 0;
    let awaitingConfirmation = 0;

    for (const entries of Object.values(entriesByDay)) {
      for (const entry of entries) {
        const { sub, date } = entry;
        count += 1;
        subscriptionTotal += amounts.subscriptionCents(entry) ?? 0;
        const amount = amounts.overviewCents(entry);
        if (amount === null) continue;
        total += amount;

        const record = getPaymentRecord(
          recordsByOwner.get(sub.id) ?? NO_RECORDS,
          sub.id,
          toDateStr(date),
        );
        const { paid } = paymentAppearance(entry, record);
        if (!paid) {
          if (date > today) due += amount;
          else awaitingConfirmation += amount;
        }
      }
    }
    for (const event of undatedEvents) {
      if (matchesCalendarSearch(event.name, searchTerm)) total += amounts.spendingCents(event) ?? 0;
    }

    return {
      count,
      subscriptionTotal: subscriptionTotal / 100,
      total: total / 100,
      due: due / 100,
      awaitingConfirmation: awaitingConfirmation / 100,
      unpaidTotal: (due + awaitingConfirmation) / 100,
    };
  }, [entriesByDay, amounts, undatedEvents, recordsByOwner, localToday, searchTerm, enabled, carryover]);

  const monthTotal = useMemo(() => {
    if (!enabled) return 0;
    const prefix = `${year}-${String(month).padStart(2, "0")}-`;
    const dated = Object.entries(allEntriesByDate)
      .filter(([date]) => date.startsWith(prefix))
      .flatMap(([, entries]) => entries)
      .reduce((sum, entry) => sum + (amounts.overviewCents(entry) ?? 0), 0);
    return (
      (dated + Math.round((carryover ?? 0) * 100) + undatedEvents.reduce((sum, event) => sum + (amounts.spendingCents(event) ?? 0), 0)) /
      100
    );
  }, [allEntriesByDate, amounts, undatedEvents, year, month, enabled, carryover]);

  const subscriptionMonthTotal = useMemo(() => {
    if (!enabled) return 0;
    const prefix = `${year}-${String(month).padStart(2, "0")}-`;
    return Object.entries(allEntriesByDate)
      .filter(([date]) => date.startsWith(prefix))
      .flatMap(([, entries]) => entries)
      .reduce((sum, entry) => sum + (amounts.subscriptionCents(entry) ?? 0), 0) / 100;
  }, [allEntriesByDate, amounts, year, month, enabled]);

  const daysInMonth = useMemo(() => new Date(year, month, 0).getDate(), [year, month]);

  const allCells = useMemo(() => {
    const firstDayOfWeek = new Date(year, month - 1, 1).getDay();
    const currentMonthDays = new Date(year, month, 0).getDate();
    const previousMonthDays = new Date(year, month - 1, 0).getDate();

    const previousCells = Array.from({ length: firstDayOfWeek }, (_, index) => ({
      day: previousMonthDays - firstDayOfWeek + 1 + index,
      type: "prev" as const,
    }));

    const currentCells = Array.from({ length: currentMonthDays }, (_, index) => ({
      day: index + 1,
      type: "current" as const,
    }));

    const totalCells = previousCells.length + currentCells.length;
    const remainingCells = totalCells % 7 === 0 ? 0 : 7 - (totalCells % 7);

    const nextCells = Array.from({ length: remainingCells }, (_, index) => ({
      day: index + 1,
      type: "next" as const,
    }));

    return [...previousCells, ...currentCells, ...nextCells];
  }, [year, month]);

  const selectedEntries = useMemo(
    () => (selectedDay ? (entriesByDay[selectedDay] ?? []) : []),
    [selectedDay, entriesByDay],
  );

  const selectedDayTotal = useMemo(
    () => selectedEntries.reduce((sum, entry) => sum + (amounts.entryCents(entry) ?? 0), 0) / 100,
    [selectedEntries, amounts],
  );

  return {
    allCells,
    currencyById,
    daysInMonth,
    entriesByDay,
    entriesByDate,
    mainCurrency,
    carryover,
    monthTotal,
    subscriptionMonthTotal,
    selectedDayTotal,
    selectedEntries,
    stats,
  };
}
