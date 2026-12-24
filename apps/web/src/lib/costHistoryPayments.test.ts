import { costHistoryPayments } from "@/lib/costHistoryPayments";
import { monthlyBudgetFixture } from "@/test/fixtures/monthlyBudget";
import type { Currency, PaymentRecord, Subscription } from "@/types";

const now = new Date(2026, 10, 3, 12);
const currencies: Currency[] = [
  { id: "usd", code: "USD", symbol: "$", name: "Dollar", rate: 1, is_main: true, user: "user" },
];
const subscription: Subscription = {
  ...monthlyBudgetFixture(now).entries[0].subscription,
  id: "plan",
  name: "Cloud plan",
  price: 40,
  currency: "usd",
  cycle: "monthly",
  next_payment: "2026-11-20",
  start_date: "2026-01-20",
  auto_renew: true,
  price_changes: [{ effective_date: "2026-12-01", price: 20 }],
  expand: { cycle: { id: "monthly", name: "Monthly" }, currency: currencies[0] },
};
const payment = (data: Partial<PaymentRecord>): PaymentRecord => ({
  id: "payment",
  user: "user",
  subscription_id: "plan",
  due_date: "2026-10-20",
  amount: 35,
  ...data,
});

it("lists actual paid amounts and applies future dated prices to both forecasts and hover details", () => {
  const result = costHistoryPayments(
    [subscription],
    currencies,
    [payment({ paid_at: "2026-10-20T12:00:00Z" })],
    2026,
    now,
  );
  expect(result.details["2026/10"].paid).toEqual([
    expect.objectContaining({ name: "Cloud plan", amount: 35 }),
  ]);
  expect(result.details["2026/11"].pending).toEqual([
    expect.objectContaining({ date: "2026-11-20", amount: 40, overdue: false }),
  ]);
  expect(result.details["2026/12"].pending).toEqual([expect.objectContaining({ amount: 20 })]);
  expect(result.forecasts).toContainEqual({ name: "2026/12", cost: 20 });
});

it("shows saved overdue charges without inventing unrecorded historical debt", () => {
  const result = costHistoryPayments(
    [subscription],
    currencies,
    [payment({ due_date: "2026-09-20", amount: 38 })],
    2026,
    now,
  );
  expect(result.details["2026/09"].pending).toEqual([
    expect.objectContaining({ amount: 38, overdue: true }),
  ]);
  expect(result.details["2026/10"].pending).toEqual([]);
});

it("preserves custom pending amounts and does not forecast an already paid occurrence", () => {
  const custom = costHistoryPayments(
    [subscription],
    currencies,
    [payment({ due_date: "2026-12-20", amount: 17 })],
    2026,
    now,
  );
  expect(custom.details["2026/12"].pending[0].amount).toBe(17);
  expect(custom.forecasts).toContainEqual({ name: "2026/12", cost: 17 });
  const paid = costHistoryPayments(
    [subscription],
    currencies,
    [payment({ due_date: "2026-12-20", paid_at: "2026-11-02T12:00:00Z", amount: 18 })],
    2026,
    now,
  );
  expect(paid.details["2026/11"].paid[0].amount).toBe(18);
  expect(paid.details["2026/12"].pending).toEqual([]);
  expect(paid.forecasts).toContainEqual({ name: "2026/12", cost: 0 });
});

it("deduplicates paid history and keeps inactive subscriptions in the paid list", () => {
  const result = costHistoryPayments(
    [{ ...subscription, inactive: true }],
    currencies,
    [
      payment({ id: "old", paid_at: "2026-10-20T12:00:00Z", amount: 32 }),
      payment({ id: "latest", paid_at: "2026-10-21T12:00:00Z", amount: 33 }),
    ],
    2026,
    now,
  );
  expect(result.details["2026/10"].paid).toHaveLength(1);
  expect(result.details["2026/10"].paid[0].amount).toBe(33);
  expect(result.details["2026/12"].pending).toEqual([]);
});

it("forecasts only the last charge of a non-renewing subscription in the current month", () => {
  const december = new Date(2026, 11, 8, 12);
  const weekly: Subscription = {
    ...subscription,
    auto_renew: false,
    next_payment: "2026-12-07",
    cycle: "weekly",
    expand: { ...subscription.expand, cycle: { id: "weekly", name: "Weekly" } },
  };

  const unpaid = costHistoryPayments([weekly], currencies, [], 2026, december);
  expect(unpaid.details["2026/12"].pending).toEqual([
    expect.objectContaining({ date: "2026-12-07", amount: 20 }),
  ]);
  expect(unpaid.forecasts).toEqual([{ name: "2026/12", cost: 20 }]);

  const paid = costHistoryPayments(
    [weekly],
    currencies,
    [payment({ due_date: "2026-12-07", paid_at: "2026-12-07T12:00:00", amount: 20 })],
    2026,
    december,
  );
  expect(paid.details["2026/12"].pending).toEqual([]);
  expect(paid.details["2026/12"].paid).toEqual([
    expect.objectContaining({ date: "2026-12-07", amount: 20 }),
  ]);
  expect(paid.forecasts).toEqual([]);
});

it("keeps historical years free of forecasts and limits details to the selected year", () => {
  expect(costHistoryPayments([subscription], currencies, [], 2025, now).forecasts).toEqual([]);
  const december = costHistoryPayments([subscription], currencies, [], 2026, new Date(2026, 11, 3));
  expect(december.details["2027/01"]).toBeUndefined();
  expect(december.forecasts).toEqual([{ name: "2026/12", cost: 20 }]);

  const january = costHistoryPayments([subscription], currencies, [], 2027, new Date(2027, 0, 3));
  expect(january.details["2027/01"].pending[0].amount).toBe(20);
  expect(january.forecasts).toContainEqual({ name: "2027/01", cost: 20 });
});

it("forecasts all of next year using dated prices and recorded pending amounts", () => {
  const result = costHistoryPayments(
    [{ ...subscription, price_changes: [{ effective_date: "2027-07-01", price: 50 }] }],
    currencies,
    [payment({ due_date: "2027-01-20", amount: 32 })],
    2027,
    now,
  );
  expect(result.forecasts).toHaveLength(12);
  expect(result.forecasts[0]).toEqual({ name: "2027/01", cost: 32 });
  expect(result.forecasts[5]).toEqual({ name: "2027/06", cost: 40 });
  expect(result.forecasts[6]).toEqual({ name: "2027/07", cost: 50 });
  expect(result.forecasts[11]).toEqual({ name: "2027/12", cost: 50 });
});

const tryCurrency: Currency = {
  id: "try", code: "TRY", symbol: "₺", name: "Lira", rate: 40.25, is_main: true, user: "user",
};

it("forecasts foreign payments in the main currency and retains the recorded source amount and currency", () => {
  const yearly: Subscription = {
    ...subscription,
    name: "SimpleLogin",
    price: 36,
    next_payment: "2027-03-31",
    cycle: "yearly",
    price_changes: [],
    expand: { ...subscription.expand, cycle: { id: "yearly", name: "Yearly" } },
  };
  const euro: Currency = { ...currencies[0], id: "eur", code: "EUR", rate: 0.8, is_main: false };
  const rates = [{ ...currencies[0], is_main: false }, tryCurrency, euro];
  const forecast = costHistoryPayments([yearly], rates, [], 2027, now);
  expect(forecast.details["2027/03"].pending).toEqual([
    expect.objectContaining({ name: "SimpleLogin", amount: 1449, sourceAmount: { amount: 36, currency: "USD" } }),
  ]);
  const result = costHistoryPayments(
    [yearly],
    rates,
    [payment({ due_date: "2027-03-31", amount: 32, currency: euro.id })],
    2027,
    now,
  );
  expect(result.details["2027/03"].pending).toEqual([
    expect.objectContaining({ name: "SimpleLogin", amount: 1610, sourceAmount: { amount: 32, currency: "EUR" } }),
  ]);
  expect(result.forecasts).toContainEqual({ name: "2027/03", cost: 1610 });
});

it("omits payments with no usable exchange rate from the main currency forecast", () => {
  const result = costHistoryPayments(
    [subscription], [tryCurrency, { ...currencies[0], rate: 0, is_main: false }], [], 2027, now,
  );
  expect(result.details["2027/03"]).toMatchObject({ pending: [], missingExchangeRate: true });
  expect(result.forecasts.find((point) => point.name === "2027/03")).toBeUndefined();
});
