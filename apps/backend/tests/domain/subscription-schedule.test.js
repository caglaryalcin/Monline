const { mkdtempSync, rmSync } = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Repository, DataRecord } = require("../../src/storage.cjs");
const {
  advanceSubscription,
  advanceDueSubscriptions,
} = require("../../src/domain/lib/subscription-schedule.js");
const {
  prepareBackfill,
  saveBackfill,
} = require("../../src/domain/lib/subscription-backfill.js");

let app, directory, user, cycle, sub;
function create(collection, values) {
  const record = new DataRecord(app.findCollectionByNameOrId(collection));
  for (const [key, value] of Object.entries(values)) record.set(key, value);
  app.save(record);
  return record;
}
function payments() {
  return app.findRecordsByFilter(
    "payment_records",
    "subscription_id = {:sub}",
    "due_date",
    0,
    0,
    { sub: sub.id },
  );
}

it("skips planned billing gaps, resumes automatically and does not consume installment limits", () => {
  sub.set("payment_limit", 3);
  sub.set("billing_pauses", [{ from: "2026-11-01", to: "2027-02-01" }]);
  app.save(sub);
  advanceDueSubscriptions(app, "2027-03-23");
  expect(payments().map(record => record.get("due_date"))).toEqual([
    "2026-10-23", "2027-02-23", "2027-03-23",
  ]);
  expect(app.findRecordById("subscriptions", sub.id).publicExport()).toMatchObject({
    payments_completed: 3, inactive: true,
  });
  advanceDueSubscriptions(app, "2027-04-23");
  expect(payments()).toHaveLength(3);
});

it("rejects overlapping pause plans without changing the saved schedule", () => {
  sub.set("billing_pauses", [{ from: "2026-11-01", to: "2027-02-01" }]);
  app.save(sub);
  sub.set("billing_pauses", [
    { from: "2026-11-01", to: "2027-02-01" },
    { from: "2027-01-01", to: "2027-03-01" },
  ]);
  expect(() => app.save(sub)).toThrow("billing_pauses_overlap");
  expect(app.findRecordById("subscriptions", sub.id).get("billing_pauses")).toEqual([
    { from: "2026-11-01", to: "2027-02-01" },
  ]);
});
beforeEach(() => {
  directory = mkdtempSync(path.join(os.tmpdir(), "monline-schedule-"));
  app = new Repository(directory);
  user = create("users", {
    email: "schedule@example.test",
    password: "test-hash",
    tokenKey: "test-key",
    payment_tracking: true,
  });
  cycle = create("cycles", { name: "Monthly" });
  const currency = create("currencies", {
    user: user.id,
    name: "Turkish Lira",
    code: "TRY",
    symbol: "₺",
    rate: 1,
  });
  sub = create("subscriptions", {
    currency: currency.id,
    user: user.id,
    name: "Amazon Prime",
    price: 69.9,
    frequency: 1,
    cycle: cycle.id,
    start_date: "2026-01-23",
    next_payment: "2026-10-23",
    auto_renew: true,
    auto_mark_paid: false,
  });
});
afterEach(() => {
  app.connection.close();
  rmSync(directory, { recursive: true, force: true });
});

it("retains an unconfirmed due date before advancing, independently of payment tracking", () => {
  user.set("payment_tracking", false);
  app.save(user);
  advanceDueSubscriptions(app, "2026-10-23");
  expect(payments()).toHaveLength(1);
  expect(payments()[0].publicExport()).toMatchObject({
    due_date: "2026-10-23",
    amount: 69.9,
    paid_at: "",
    auto_paid: false,
  });
  expect(app.findRecordById("subscriptions", sub.id).get("next_payment")).toBe(
    "2026-11-23",
  );
  sub = app.findRecordById("subscriptions", sub.id);
  sub.set("price", 99.9);
  app.save(sub);
  advanceDueSubscriptions(app, "2026-10-23");
  expect(payments()).toHaveLength(1);
  expect(payments()[0].get("amount")).toBe(69.9);
  app.delete(payments()[0]);
  advanceDueSubscriptions(app, "2026-10-24");
  expect(payments()).toEqual([]);
});

it.each([
  { label: "day-before and payment-day", slots: [{ days: 1, hour: 8 }, { days: 0, hour: 8 }] },
  {
    label: "five",
    slots: [
      { days: 7, hour: 9 },
      { days: 3, hour: 18 },
      { days: 1, hour: 8 },
      { days: 0, hour: 8 },
      { days: 0, hour: 18 },
    ],
  },
  {
    label: "twelve",
    slots: [
      ...Array.from({ length: 10 }, (_, index) => ({ days: 10 - index, hour: 8 })),
      { days: 0, hour: 8 },
      { days: 0, hour: 18 },
    ],
  },
])("sends the $label reminders once each when the schedule advances at midnight", async ({ slots }) => {
  sub.set("notify", true);
  sub.set("auto_mark_paid", true);
  sub.set("notification_reminders", slots);
  app.save(sub);

  const { save } = require("../../src/server-config.cjs");
  const settings = app.settings();
  save(app, "settings", { ...settings, smtp: { ...settings.smtp, enabled: true } });
  save(app, "server_notification_channels", {
    localized_templates: {
      en: { email: { payment: { title: "{{days}} | {{date_iso}} | {{count}}" } } },
    },
  });
  require("../../src/personal-notifications.cjs").update(app, user.id, { email_enabled: true });
  const send = vi.fn().mockResolvedValue(undefined);
  const mailClient = vi.spyOn(app, "newMailClient").mockReturnValue({ send });

  const runtime = require("../../src/runtime.cjs");
  const originalRuntime = { cronAdd: runtime.cronAdd, repository: runtime.repository };
  const jobs = new Map();
  const cronModule = require.resolve("../../src/domain/cron_subscriptions.js");
  Object.assign(runtime, {
    cronAdd: (name, _expression, callback) => jobs.set(name, callback),
    repository: app,
  });
  vi.useFakeTimers({ toFake: ["Date"] });

  try {
    require(cronModule);
    const sendNotifications = jobs.get("sendNotifications");
    const firstPaymentDayReminder = slots.findIndex(({ days }) => days === 0);
    for (const [index, { days, hour }] of slots.entries()) {
      if (index === firstPaymentDayReminder) {
        vi.setSystemTime(new Date(2026, 9, 23));
        await jobs.get("updateNextPayment")();
        expect(app.findRecordById("subscriptions", sub.id).getString("next_payment")).toBe("2026-11-23");
      }

      vi.setSystemTime(new Date(2026, 9, 23 - days, hour));
      await sendNotifications();
      await sendNotifications();
      expect(send).toHaveBeenCalledTimes(index + 1);
      expect(send).toHaveBeenLastCalledWith(expect.objectContaining({
        to: [{ address: user.getString("email") }],
        subject: `${days} | 2026-10-23 | 1`,
        text: expect.stringContaining(sub.getString("name")),
      }));
    }

    vi.setSystemTime(new Date(2026, 9, 23, 23));
    await sendNotifications();
    expect(send).toHaveBeenCalledTimes(slots.length);
  } finally {
    vi.useRealTimers();
    mailClient.mockRestore();
    Object.assign(runtime, originalRuntime);
    delete require.cache[cronModule];
  }
});

it.each([true, false])(
  "only marks opted-in payments paid when tracking is enabled (%s)",
  (tracking) => {
    user.set("payment_tracking", tracking);
    app.save(user);
    sub.set("auto_mark_paid", true);
    app.save(sub);
    advanceDueSubscriptions(app, "2026-10-23");
    expect(!!payments()[0].get("paid_at")).toBe(tracking);
    expect(payments()[0].get("auto_paid")).toBe(tracking);
  },
);

it("catches up each missed month, preserves month ends, and stops at the final finite payment", () => {
  sub.set("next_payment", "2026-01-31");
  sub.set("billing_anchor_day", 31);
  sub.set("payment_limit", 3);
  app.save(sub);
  advanceDueSubscriptions(app, "2026-05-01");
  expect(payments().map((record) => record.get("due_date"))).toEqual([
    "2026-01-31",
    "2026-02-28",
    "2026-03-31",
  ]);
  expect(
    app.findRecordById("subscriptions", sub.id).publicExport(),
  ).toMatchObject({
    next_payment: "2026-03-31",
    payments_completed: 3,
    inactive: true,
  });
  advanceDueSubscriptions(app, "2026-05-02");
  expect(payments()).toHaveLength(3);
});

it("rolls back every catch-up record and the schedule when any payment cannot be saved", () => {
  app.connection.exec(
    "CREATE TRIGGER fail_payment BEFORE INSERT ON payment_records WHEN NEW.due_date = '2026-11-23' BEGIN SELECT RAISE(ABORT, 'test failure'); END",
  );
  expect(() => advanceSubscription(app, sub.id, "2026-12-23")).toThrow();
  expect(payments()).toEqual([]);
  expect(app.findRecordById("subscriptions", sub.id).get("next_payment")).toBe(
    "2026-10-23",
  );
  app.connection.exec("DROP TRIGGER fail_payment");
  advanceSubscription(app, sub.id, "2026-12-23");
  expect(payments()).toHaveLength(3);
});

it("preserves an existing paid timestamp and zero amount without duplicates", () => {
  create("payment_records", {
    subscription_id: sub.id,
    user: user.id,
    due_date: "2026-10-23T00:00:00.000Z",
    paid_at: "2026-10-23T08:00:00Z",
    amount: 0,
  });
  advanceDueSubscriptions(app, "2026-10-23");
  expect(payments()).toHaveLength(1);
  expect(payments()[0].get("amount")).toBe(0);
  expect(payments()[0].get("paid_at")).toBe("2026-10-23T08:00:00Z");
});

it("saves a non-renewing due date without advancing and does not recreate cleared history later", () => {
  sub.set("auto_renew", false);
  app.save(sub);
  advanceDueSubscriptions(app, "2026-10-23");
  expect(payments()).toHaveLength(1);
  expect(app.findRecordById("subscriptions", sub.id).get("next_payment")).toBe(
    "2026-10-23",
  );
  app.delete(payments()[0]);
  advanceDueSubscriptions(app, "2026-10-24");
  expect(payments()).toEqual([]);
});

it("recovers reviewed history as pending, keeps existing records, and lets paid backfill confirm it later", () => {
  const input = {
    confirmed: true,
    mark_as_paid: false,
    utc_offset_minutes: 0,
    payments: [
      { due_date: "2026-09-23", amount: 49.9, paid_utc_offset_minutes: 0 },
    ],
  };
  const now = new Date("2026-10-24T12:00:00Z");
  app.runInTransaction((tx) =>
    saveBackfill(tx, sub, prepareBackfill(tx, sub, input, now)),
  );
  expect(payments()[0].get("paid_at")).toBe("");
  input.payments[0].amount = 99.9;
  app.runInTransaction((tx) =>
    saveBackfill(tx, sub, prepareBackfill(tx, sub, input, now)),
  );
  expect(payments()[0].get("amount")).toBe(49.9);
  input.mark_as_paid = true;
  app.runInTransaction((tx) =>
    saveBackfill(tx, sub, prepareBackfill(tx, sub, input, now)),
  );
  expect(payments()).toHaveLength(1);
  expect(payments()[0].get("paid_at")).toBeTruthy();
});

it.each(["2026-10-23", "2026-11-23"])(
  "expires a non-renewing trial without billing its first paid date (anchor %s)",
  (next) => {
    sub.set("auto_renew", false);
    sub.set("auto_mark_paid", true);
    sub.set("trial_start_date", "2026-10-23");
    sub.set("trial_duration", 1);
    sub.set("trial_unit", "month");
    sub.set("next_payment", next);
    app.save(sub);
    const { calendarNextPayment, projectedOccurrence } = require("../../src/domain/lib/calendar-move.js");
    expect(projectedOccurrence(app, sub, "2026-11-23")).toBe(false);
    expect(calendarNextPayment(app, sub)).toBe(next === "2026-10-23" ? next : "");
    advanceDueSubscriptions(app, "2026-10-23");
    advanceDueSubscriptions(app, "2026-11-22");
    expect(app.findRecordById("subscriptions", sub.id).getBool("inactive")).toBe(false);
    advanceDueSubscriptions(app, "2026-11-23");
    advanceDueSubscriptions(app, "2026-12-23");
    expect(app.findRecordById("subscriptions", sub.id).getBool("inactive")).toBe(true);
    expect(payments().map(record => [record.get("due_date"), record.get("amount")]))
      .toEqual(next === "2026-10-23" ? [[next, 0]] : []);
  },
);

it("expires a missed manual trial on startup and leaves its paid history intact", () => {
  sub.set("auto_renew", false);
  sub.set("trial_start_date", "2026-10-23");
  sub.set("trial_months", 1);
  app.save(sub);
  create("payment_records", {
    user: user.id, subscription_id: sub.id, amount: 0,
    due_date: "2026-10-23", paid_at: "2026-10-23T08:00:00Z",
  });
  advanceDueSubscriptions(app, "2027-01-01");
  expect(app.findRecordById("subscriptions", sub.id).getBool("inactive")).toBe(true);
  expect(payments()).toHaveLength(1);
  expect(payments()[0].get("paid_at")).toBe("2026-10-23T08:00:00Z");
});

it("skips an old payment date inside a non-renewing trial and expires it on the actual end date", () => {
  const { calendarNextPayment, projectedOccurrence } = require("../../src/domain/lib/calendar-move.js");
  const { nextUnpausedBillingDate } = require("../../src/domain/lib/pure/subscription-pauses.mjs");
  const due = "2027-01-10";
  sub.set("start_date", "2026-12-10");
  sub.set("trial_start_date", "2026-12-26");
  sub.set("trial_duration", 1);
  sub.set("trial_unit", "month");
  sub.set("next_payment", due);
  for (const renew of [false, true, false]) {
    sub.set("auto_renew", renew);
    app.save(sub);
    sub = app.findRecordById("subscriptions", sub.id);
    expect(projectedOccurrence(app, sub, due)).toBe(renew);
    expect(calendarNextPayment(app, sub)).toBe(renew ? due : "");
    expect(nextUnpausedBillingDate(sub, "Monthly")).toBe(renew ? due : "");
  }
  advanceDueSubscriptions(app, due);
  advanceDueSubscriptions(app, "2027-01-25");
  expect(app.findRecordById("subscriptions", sub.id).getBool("inactive")).toBe(false);
  expect(payments()).toHaveLength(0);
  advanceDueSubscriptions(app, "2027-01-26");
  expect(app.findRecordById("subscriptions", sub.id).getBool("inactive")).toBe(true);
  expect(payments()).toHaveLength(0);
});

it("keeps a manual subscription that already continued beyond its old trial", () => {
  sub.set("auto_renew", false);
  sub.set("trial_start_date", "2026-08-23");
  sub.set("trial_duration", 1);
  sub.set("trial_unit", "month");
  app.save(sub);
  advanceDueSubscriptions(app, "2026-10-23");
  advanceDueSubscriptions(app, "2026-11-23");
  expect(app.findRecordById("subscriptions", sub.id).getBool("inactive")).toBe(false);
  expect(payments().map(record => record.get("amount"))).toEqual([69.9]);
});
