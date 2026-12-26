import { renderHook } from "@testing-library/react";

import { buildMonthlyBudget } from "@/lib/monthlyBudget";
import { quickPaymentTarget } from "@/lib/quickPayment";
import type { Currency, PaymentRecord, Subscription } from "@/types";

import { getOccurrencesInMonth, toDateStr } from "./types";
import { useCalendarMonthData } from "./useCalendarMonthData";

function getCurrency(overrides: Partial<Currency> = {}): Currency {
  return {
    id: "cur-1",
    code: "USD",
    name: "US Dollar",
    symbol: "$",
    rate: 1,
    is_main: false,
    user: "user-1",
    ...overrides,
  };
}

function getSubscription(overrides: Partial<Subscription> = {}): Subscription {
  return {
    id: "sub-1",
    name: "Netflix",
    price: 10,
    currency: "cur-1",
    frequency: 1,
    cycle: "cycle-monthly",
    next_payment: "2026-04-05",
    auto_renew: true,
    start_date: "2026-01-01",
    notify: true,
    notify_days_before: 3,
    inactive: false,
    user: "user-1",
    ...overrides,
  };
}

describe("useCalendarMonthData", () => {
  it.each(["2026-12-26", "2026-12-10"])(
    "removes the January 10 payment after disabling renewal for a trial starting %s",
    (start) => {
      const date = "2027-01-10";
      const currencies = [getCurrency({ is_main: true })];
      const base = getSubscription({
        trial_start_date: start, trial_duration: 1, trial_unit: "month", next_payment: date,
      });
      const pending: PaymentRecord = {
        id: "pending", subscription_id: base.id, user: base.user, due_date: date, amount: 0,
      };
      const { result, rerender } = renderHook(
        ({ renew, records }: { renew: boolean; records: PaymentRecord[] }) =>
          useCalendarMonthData({
            subscriptions: [{ ...base, auto_renew: renew }], currencies, cycles: [],
            year: 2027, month: 1, selectedDay: 10, paymentRecords: records,
          }),
        { initialProps: { renew: false, records: [pending] } },
      );
      for (const records of [[], [pending], [{ ...pending, amount: 10 }]]) {
        for (const renew of [false, true, false]) {
          rerender({ renew, records });
          expect(result.current.selectedEntries).toHaveLength(renew ? 1 : 0);
          if (renew) continue;
          expect(result.current.entriesByDate[date]).toBeUndefined();
          expect(result.current.stats.count).toBe(0);
          const manual = { ...base, auto_renew: false };
          expect(buildMonthlyBudget([manual], currencies, records, true, new Date(2027, 0, 1))).toEqual([]);
          expect(quickPaymentTarget(manual, records, base.user, date)).toBeNull();
        }
      }
      rerender({ renew: false, records: [{ ...pending, paid_at: date + "T10:00:00Z" }] });
      expect(result.current.selectedEntries).toHaveLength(1);
    },
  );

  it.each([false, true])("projects the first paid month only when renewal is enabled (%s)", (renew) => {
    const sub = getSubscription({
      auto_renew: renew, trial_duration: 1, trial_unit: "month",
      trial_start_date: "2026-03-05", next_payment: "2026-04-05",
    });
    const currencies = [getCurrency({ is_main: true })];
    const { result } = renderHook(() => useCalendarMonthData({
      subscriptions: [sub], cycles: [], currencies, year: 2026,
      month: 4, selectedDay: 5, paymentRecords: [],
    }));
    expect(result.current.selectedEntries).toHaveLength(renew ? 1 : 0);
    expect(result.current.selectedDayTotal).toBe(renew ? 10 : 0);
    for (const month of [4, 5, 6]) {
      const entries = buildMonthlyBudget([sub], currencies, [], true, new Date(2026, month - 1, 1));
      expect(entries.map(entry => entry.amount)).toEqual(renew ? [10] : []);
    }
    expect(quickPaymentTarget(sub, [], sub.user, "2026-04-04") !== null).toBe(renew);
  });

  it("shows the free occurrence and keeps saved history after a manual trial expires", () => {
    const sub = getSubscription({
      auto_renew: false, trial_duration: 1, trial_unit: "month", trial_start_date: "2026-04-05",
    });
    const currencies = [getCurrency({ is_main: true })];
    expect(buildMonthlyBudget([sub], currencies, [], true, new Date(2026, 3, 1)))
      .toMatchObject([{ amount: 0, date: "2026-04-05" }]);
    expect(buildMonthlyBudget([sub], currencies, [], true, new Date(2026, 4, 1))).toEqual([]);
    const records = [{
      id: "paid", subscription_id: sub.id, user: sub.user, currency: sub.currency,
      due_date: "2026-04-05", amount: 0, paid_at: "2026-04-05T12:00:00Z",
    }];
    expect(buildMonthlyBudget([{ ...sub, inactive: true }], currencies, records, true, new Date(2026, 3, 1)))
      .toMatchObject([{ amount: 0, status: "paid" }]);
  });

  it("keeps only the current manual payment even for multiple due dates in one month", () => {
    const sub = getSubscription({
      auto_renew: false, expand: { cycle: { id: "week", name: "Weekly" } },
    });
    const dates = getOccurrencesInMonth(sub, 2026, 4, []).map(toDateStr);
    expect(dates).toEqual(["2026-04-05"]);
    expect(getOccurrencesInMonth(sub, 2026, 5, [])).toEqual([]);
  });

  it("keeps upcoming payments visible after clearing history without deleting subscriptions", () => {
    const subscription = getSubscription({ calendar_projection_from: "2026-04-01" });
    const { result } = renderHook(() =>
      useCalendarMonthData({
        subscriptions: [subscription],
        cycles: [{ id: "cycle-monthly", name: "Monthly" }],
        currencies: [getCurrency()],
        year: 2026,
        month: 4,
        selectedDay: 5,
        paymentRecords: [],
      }),
    );
    expect(result.current.stats.count).toBe(1);
    expect(result.current.selectedEntries).toHaveLength(1);
    expect(subscription.inactive).toBe(false);
  });
  it("keeps a standalone payment visible after its paid status is reversed", () => {
    const { result } = renderHook(() =>
      useCalendarMonthData({
        subscriptions: [],
        cycles: [],
        currencies: [getCurrency({ is_main: true })],
        year: 2026,
        month: 4,
        selectedDay: 5,
        paymentRecords: [
          {
            id: "standalone-1",
            subscription_id: "",
            user: "user-1",
            name: "One-off payment",
            currency: "cur-1",
            due_date: "2026-04-05",
            paid_at: "",
            amount: 25,
          },
        ],
      }),
    );
    expect(result.current.selectedEntries).toHaveLength(1);
    expect(result.current.selectedEntries[0].sub.standalone_payment_id).toBe("standalone-1");
    expect(result.current.selectedDayTotal).toBe(25);
    expect(result.current.stats.total).toBe(25);
  });

  it("scopes awaiting confirmation and upcoming totals to the selected month and excludes paid occurrences", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 9, 23, 12));
    try {
      const sub = getSubscription({ next_payment: "2026-11-22", price: 99.9 });
      const records = [
        {
          id: "september",
          user: sub.user,
          subscription_id: sub.id,
          due_date: "2026-09-22",
          paid_at: "",
          amount: 49.9,
        },
        {
          id: "october",
          user: sub.user,
          subscription_id: sub.id,
          due_date: "2026-10-22",
          paid_at: "",
          amount: 69.9,
        },
        {
          id: "today",
          user: sub.user,
          subscription_id: sub.id,
          due_date: "2026-10-23",
          paid_at: "",
          amount: 10,
        },
        {
          id: "future",
          user: sub.user,
          subscription_id: sub.id,
          due_date: "2026-10-30",
          paid_at: "",
          amount: 15,
        },
      ];
      const { result, rerender } = renderHook(
        ({ month, paymentRecords }) =>
          useCalendarMonthData({
            subscriptions: [sub],
            cycles: [{ id: "cycle-monthly", name: "Monthly" }],
            currencies: [getCurrency({ is_main: true })],
            year: 2026,
            month,
            selectedDay: null,
            paymentRecords,
          }),
        { initialProps: { month: 10, paymentRecords: records } },
      );
      expect(result.current.stats.awaitingConfirmation).toBeCloseTo(79.9);
      expect(result.current.stats.due).toBe(15);
      rerender({ month: 9, paymentRecords: records });
      expect(result.current.stats.awaitingConfirmation).toBe(49.9);
      expect(result.current.stats.due).toBe(0);
      rerender({ month: 11, paymentRecords: records });
      expect(result.current.stats.awaitingConfirmation).toBe(0);
      expect(result.current.stats.due).toBe(99.9);
      rerender({
        month: 10,
        paymentRecords: records.map((record) => ({
          ...record,
          paid_at: ["october", "future"].includes(record.id) ? "2026-10-23T08:00:00Z" : "",
        })),
      });
      expect(result.current.stats.awaitingConfirmation).toBe(10);
      expect(result.current.stats.due).toBe(0);
      rerender({ month: 10, paymentRecords: records });
      expect(result.current.entriesByDay[22]).toHaveLength(1);
      expect(result.current.entriesByDay[22][0].amount).toBe(69.9);
      expect(result.current.stats.awaitingConfirmation).toBeCloseTo(79.9);
      expect(result.current.stats.due).toBe(15);
    } finally {
      vi.useRealTimers();
    }
  });
  it("keeps unconfirmed history visible at its recorded price after the next payment advances", () => {
    const sub = getSubscription({
      name: "Amazon Prime",
      next_payment: "2026-11-23",
      price: 99.9,
      auto_mark_paid: false,
    });
    const { result } = renderHook(() =>
      useCalendarMonthData({
        subscriptions: [sub],
        cycles: [{ id: "cycle-monthly", name: "Monthly" }],
        currencies: [getCurrency({ is_main: true })],
        year: 2026,
        month: 10,
        selectedDay: 23,
        paymentRecords: [
          {
            id: "pending-october",
            user: sub.user,
            subscription_id: sub.id,
            due_date: "2026-10-23",
            paid_at: "",
            amount: 69.9,
          },
        ],
      }),
    );
    expect(result.current.selectedEntries).toHaveLength(1);
    expect(result.current.selectedEntries[0].amount).toBe(69.9);
    expect(result.current.stats.total).toBe(69.9);
  });
  it.each([false, true])(
    "does not recreate cleared history for Amazon Prime (imported: %s)",
    (imported) => {
      const sub = getSubscription({
        name: "Amazon Prime",
        statement_imported: imported,
        start_date: "2026-01-23",
        next_payment: "2026-10-23",
        price: 69.9,
      });
      const records = [
        {
          id: "september-charge",
          user: sub.user,
          subscription_id: sub.id,
          due_date: "2026-09-23",
          paid_at: "2026-09-23T12:00:00Z",
          amount: 49.9,
        },
      ];
      const { result, rerender } = renderHook(
        ({ month, paymentRecords }) =>
          useCalendarMonthData({
            subscriptions: [sub],
            cycles: [{ id: "cycle-monthly", name: "Monthly" }],
            currencies: [getCurrency({ is_main: true })],
            year: 2026,
            month,
            selectedDay: 23,
            paymentRecords,
          }),
        { initialProps: { month: 9, paymentRecords: records } },
      );
      expect(result.current.selectedEntries).toHaveLength(1);
      expect(result.current.stats.total).toBe(49.9);
      rerender({ month: 9, paymentRecords: [] });
      expect(result.current.selectedEntries).toEqual([]);
      expect(result.current.stats.total).toBe(0);
      rerender({ month: 10, paymentRecords: [] });
      expect(result.current.selectedEntries).toHaveLength(1);
      expect(result.current.stats.total).toBe(69.9);
      rerender({ month: 11, paymentRecords: [] });
      expect(result.current.selectedEntries).toHaveLength(1);
    },
  );

  it.each([
    { month: 1, total: 15 },
    { month: 2, total: 17 },
    ...Array.from({ length: 8 }, (_, index) => ({ month: index + 3, total: 0 })),
    { month: 11, total: 20 },
    { month: 12, total: 20 },
  ])("does not invent imported payments for month $month", ({ month, total }) => {
    const sub = getSubscription({
      name: "YouTube Member",
      statement_imported: true,
      price: 20,
      start_date: "2026-01-26",
      next_payment: "2026-11-26",
    });
    const { result } = renderHook(() =>
      useCalendarMonthData({
        subscriptions: [sub],
        cycles: [{ id: "cycle-monthly", name: "Monthly" }],
        currencies: [getCurrency({ is_main: true })],
        year: 2026,
        month,
        selectedDay: 26,
        paymentRecords: [
          {
            id: "january-import",
            user: sub.user,
            subscription_id: sub.id,
            due_date: "2026-01-26",
            paid_at: "2026-01-26T12:00:00Z",
            amount: 15,
          },
          {
            id: "february-import",
            user: sub.user,
            subscription_id: sub.id,
            due_date: "2026-02-26",
            paid_at: "2026-02-26T12:00:00Z",
            amount: 17,
          },
        ],
      }),
    );
    expect(result.current.stats.total).toBe(total);
    expect(result.current.selectedEntries).toHaveLength(total === 0 ? 0 : 1);
    if (month <= 2) expect(result.current.selectedEntries[0].amount).toBe(total);
  });

  it("keeps historical charges before the current schedule and uses the recorded amount without duplicates", () => {
    const sub = getSubscription({
      inactive: true,
      start_date: "2026-05-01",
      next_payment: "2026-05-05",
    });
    const { result } = renderHook(() =>
      useCalendarMonthData({
        subscriptions: [sub],
        cycles: [{ id: "cycle-monthly", name: "Monthly" }],
        currencies: [getCurrency({ is_main: true })],
        year: 2026,
        month: 4,
        selectedDay: 5,
        paymentRecords: [
          {
            id: "past-1",
            user: "user-1",
            subscription_id: sub.id,
            due_date: "2026-04-05",
            paid_at: "2026-04-07T12:00:00Z",
            amount: 0,
          },
          {
            id: "past-2",
            user: "user-1",
            subscription_id: sub.id,
            due_date: "2026-04-05",
            paid_at: "2026-04-06T12:00:00Z",
            amount: 19,
          },
          {
            id: "past-3",
            user: "user-1",
            subscription_id: sub.id,
            due_date: "2026-03-05",
            paid_at: "2026-03-07T12:00:00Z",
            amount: 99,
          },
        ],
      }),
    );
    expect(result.current.selectedEntries).toHaveLength(1);
    expect(result.current.selectedEntries[0].amount).toBe(0);
    expect(result.current.selectedDayTotal).toBe(0);
    expect(result.current.stats.count).toBe(1);
    expect(result.current.stats.total).toBe(0);
    expect(sub.price).toBe(10);
  });
  it("builds month cells, aggregates day entries, and computes selected-day totals", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-04-10T12:00:00Z"));

    const currencies = [
      getCurrency({ id: "cur-1", is_main: true }),
      getCurrency({ id: "cur-2", code: "BRL", symbol: "R$", rate: 5 }),
    ];
    const subscriptions = [
      getSubscription({
        id: "sub-1",
        price: 10,
        next_payment: "2026-04-05",
      }),
      getSubscription({
        id: "sub-2",
        price: 5,
        currency: "cur-2",
        next_payment: "2026-04-12",
      }),
      getSubscription({
        id: "sub-3",
        price: 20,
        next_payment: "2026-04-20",
      }),
    ];

    const { result } = renderHook(() =>
      useCalendarMonthData({
        subscriptions,
        cycles: [{ id: "cycle-monthly", name: "Monthly" }],
        currencies,
        year: 2026,
        month: 4,
        selectedDay: 20,
      }),
    );

    expect(result.current.mainCurrency).toEqual(currencies[0]);
    expect(result.current.daysInMonth).toBe(30);
    expect(result.current.allCells.slice(0, 3)).toEqual([
      { day: 29, type: "prev" },
      { day: 30, type: "prev" },
      { day: 31, type: "prev" },
    ]);
    expect(result.current.allCells.at(-1)).toEqual({ day: 2, type: "next" });
    expect(result.current.entriesByDay[5]).toHaveLength(1);
    expect(result.current.entriesByDay[12]).toHaveLength(1);
    expect(result.current.entriesByDay[20]).toHaveLength(1);
    expect(result.current.selectedEntries).toEqual([
      {
        sub: expect.objectContaining({ id: "sub-3" }),
        date: new Date(2026, 3, 20),
      },
    ]);
    expect(result.current.selectedDayTotal).toBe(20);
    expect(result.current.stats).toEqual({
      count: 3,
      total: 31,
      due: 21,
      awaitingConfirmation: 10,
    });

    vi.useRealTimers();
  });

  it("does not show subscriptions in months before their start date", () => {
    const subscription = getSubscription({
      start_date: "2026-01-01",
      next_payment: "2026-01-05",
    });

    const { result } = renderHook(() =>
      useCalendarMonthData({
        subscriptions: [subscription],
        cycles: [{ id: "cycle-monthly", name: "Monthly" }],
        currencies: [getCurrency({ is_main: true })],
        year: 2025,
        month: 12,
        selectedDay: 5,
      }),
    );

    expect(result.current.entriesByDay).toEqual({});
    expect(result.current.selectedEntries).toEqual([]);
    expect(result.current.stats).toEqual({ count: 0, total: 0, due: 0, awaitingConfirmation: 0 });
  });

  it("shows one-time credits on the calendar without adding them to expense totals", () => {
    const expense = getSubscription({
      id: "expense",
      price: 40,
      next_payment: "2026-04-15",
    });
    const credit = getSubscription({
      id: "credit",
      record_type: "credit",
      price: 200,
      cycle: "one-time",
      next_payment: "2026-04-15",
    });

    const { result } = renderHook(() =>
      useCalendarMonthData({
        subscriptions: [expense, credit],
        cycles: [
          { id: "cycle-monthly", name: "Monthly" },
          { id: "one-time", name: "One-Time" },
        ],
        currencies: [getCurrency({ is_main: true })],
        year: 2026,
        month: 4,
        selectedDay: 15,
      }),
    );

    expect(result.current.entriesByDay[15]).toHaveLength(2);
    expect(result.current.stats.count).toBe(2);
    expect(result.current.stats.total).toBe(40);
    expect(result.current.selectedDayTotal).toBe(40);
  });

  it("falls back to the first currency and returns empty selected data when no day is selected", () => {
    const firstCurrency = getCurrency({ id: "cur-a", is_main: false });

    const { result } = renderHook(() =>
      useCalendarMonthData({
        subscriptions: [getSubscription({ next_payment: "2026-04-05" })],
        cycles: [{ id: "cycle-monthly", name: "Monthly" }],
        currencies: [firstCurrency],
        year: 2026,
        month: 4,
        selectedDay: null,
      }),
    );

    expect(result.current.mainCurrency).toEqual(firstCurrency);
    expect(result.current.selectedEntries).toEqual([]);
    expect(result.current.selectedDayTotal).toBe(0);
  });

  it("produces no trailing next-month cells when totalCells is already divisible by 7", () => {
    const { result } = renderHook(() =>
      useCalendarMonthData({
        subscriptions: [],
        cycles: [],
        currencies: [getCurrency({ is_main: true })],
        year: 2015,
        month: 2,
        selectedDay: null,
      }),
    );

    expect(result.current.allCells.every((cell) => cell.type !== "next")).toBe(true);
    expect(result.current.allCells).toHaveLength(28);
  });

  it("returns empty selectedEntries when selectedDay has no entries and uses currencyById for total", () => {
    const mainCur = getCurrency({ id: "cur-main", is_main: true, rate: 1 });
    const otherCur = getCurrency({ id: "cur-other", is_main: false, rate: 2 });

    const sub = getSubscription({
      id: "sub-x",
      price: 10,
      currency: "cur-other",
      next_payment: "2026-04-15",
    });

    const { result } = renderHook(() =>
      useCalendarMonthData({
        subscriptions: [sub],
        cycles: [{ id: "cycle-monthly", name: "Monthly" }],
        currencies: [mainCur, otherCur],
        year: 2026,
        month: 4,
        selectedDay: 15,
      }),
    );

    expect(result.current.selectedEntries).toHaveLength(1);
    expect(result.current.selectedDayTotal).toBeGreaterThan(0);

    const { result: result2 } = renderHook(() =>
      useCalendarMonthData({
        subscriptions: [sub],
        cycles: [{ id: "cycle-monthly", name: "Monthly" }],
        currencies: [mainCur, otherCur],
        year: 2026,
        month: 4,
        selectedDay: 1,
      }),
    );

    expect(result2.current.selectedEntries).toEqual([]);
    expect(result2.current.selectedDayTotal).toBe(0);
  });
});
