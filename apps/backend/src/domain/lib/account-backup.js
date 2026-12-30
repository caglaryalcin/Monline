const fs = require("node:fs");
const path = require("node:path");
const { Record, security, files: fileHelpers } = require("../../runtime.cjs");
const { readCalendarRules } = require("./pure/card-calendar-rules.js");
const PROFILE = [
  "name",
  "language",
  "number_locale",
  "country",
  "region",
  "main_currency",
  "dark_theme_mode",
  "color_theme",
  "custom_css",
  "monthly_price",
  "show_original_price",
  "show_currency_code",
  "disable_gifs",
  "loop_gifs",
  "hide_disabled",
  "disabled_to_bottom",
  "subscription_progress",
  "mobile_navigation",
  "remove_background",
  "convert_currency",
  "budget",
  "payment_tracking",
  "global_currency_prefix",
  "display_currency",
  "monthly_budget",
  "show_logo_on_card",
  "show_price_on_card",
  "show_cycle_on_card",
  "show_payment_method_on_card",
  "show_category_on_card",
  "show_payer_on_card",
  "show_next_payment_on_card",
  "sort_order",
  "sort_direction",
  "calendar_view",
  "avatar",
];
const FIELDS = {
  credit_cards: ["bank", "name", "last_four", "expiry", "statement_day", "statement_weekend_adjust", "network", "calendar_rules", "created"],
  credit_card_payments: ["credit_card", "cycle_month", "paid_date"],
  manual_card_debts: ["credit_card", "name", "currency", "original_amount", "balance", "minimum", "next_date", "last_paid_date", "last_paid_amount"],
  savings: ["name", "asset", "quantity", "notes", "banknotes"],
  finance_rows: [
    "name",
    "kind",
    "salary_basis",
    "salary_basis_months",
    "expense_type",
    "notes",
    "source_subscription",
    "payment_card",
    "bill_type",
    "contract_renewal_date",
    "row_order",
    "is_loan",
    "is_meal_card",
    "meal_card_expense",
    "is_rent",
    "is_auto_carryover",
    "loan_id",
    "loan_principal",
    "loan_start_date",
    "loan_end_date",
    "loan_installment_amount",
    "loan_payment_day",
    "rent_start_date",
    "rent_end_date",
    "rent_amount",
    "year",
    "origin_row",
    "is_deleted",
  ],
  finance_entries: [
    "row_id",
    "date",
    "amount",
    "status",
    "settled_date",
    "notes",
    "source_payment",
    "payment_tag",
    "bill_skip",
  ],
  finance_card_transactions: [
    "row_id",
    "month",
    "date",
    "merchant",
    "amount",
    "notes",
  ],
  salary_history: ["effective_date", "amount", "notes"],
  finance_benchmarks: [
    "month",
    "salary_tag",
    "usd",
    "eur",
    "minimum_wage",
    "rate_date",
    "source",
    "updated_at",
  ],
  categories: ["name", "color", "order", "translation_key"],
  currencies: ["code", "name", "symbol", "rate", "is_main"],
  payment_methods: ["name", "icon", "order", "is_main", "finance_card"],
  household: ["name", "is_main"],
  subscriptions: [
    "name",
    "brand_name",
    "price",
    "price_changes",
    "billing_pauses",
    "trial_months",
    "trial_duration",
    "trial_unit",
    "trial_start_date",
    "currency",
    "cycle",
    "frequency",
    "billing_anchor_day",
    "calendar_history_recovery_passes",
    "calendar_projection_hidden",
    "calendar_projection_from",
    "category",
    "payment_method",
    "credit_card",
    "payer",
    "replacement_subscription",
    "next_payment",
    "start_date",
    "statement_imported",
    "cancellation_date",
    "end_date",
    "payment_limit",
    "payments_completed",
    "auto_renew",
    "inactive",
    "auto_mark_paid",
    "notify",
    "notify_days_before",
    "notification_reminders",
    "notes",
    "url",
    "record_type",
    "logo",
  ],
  payment_records: [
    "name",
    "brand_name",
    "currency",
    "logo",
    "category",
    "payment_method",
    "payer",
    "statement_sources",
    "subscription_id",
    "due_date",
    "scheduled_date",
    "paid_at",
    "auto_paid",
    "amount",
    "notes",
    "proof",
  ],
  subscription_history: [
    "subscription_id",
    "event_type",
    "effective_date",
    "old_price",
    "new_price",
    "old_cycle",
    "new_cycle",
    "old_frequency",
    "new_frequency",
    "old_currency",
    "new_currency",
    "note",
    "created",
  ],
  yearly_costs: ["year", "month", "total"],
  notifications_config: [
    "reminders",
    "email_enabled",
    "discord_enabled",
    "telegram_enabled",
    "gotify_enabled",
    "pushover_enabled",
    "ntfy_enabled",
    "pushplus_enabled",
    "mattermost_enabled",
    "webhook_enabled",
    "serverchan_enabled",
  ],
  notification_log: ["subscription_id", "sent_date", "reminder_key"],
  bank_statements: [
    "card_details",
    "credit_card",
    "tracking_hidden",
    "installments_hidden",
    "excluded_transactions",
    "summary",
    "unresolved",
    "bank",
    "file_name",
    "file_hash",
    "period",
    "page_count",
    "transactions",
    "created",
  ],
  finance_statement_links: [
    "row_id",
    "month",
    "statement_id",
    "allow_month_boundary",
  ],
  merchant_logos: [
    "merchant_name",
    "provider_name",
    "domain",
    "row_id",
    "start_month",
    "scope",
    "updated_at",
  ],
  manual_bills: require("./pure/manual-bills.js").FIELDS,
  utility_bills: require("./pure/utility-bills.js").FIELDS,
  budget_matches: [
    "target_type",
    "target_id",
    "statement_id",
    "transaction_id",
    "fingerprint",
    "relation",
  ],
  calendar_moves: ["source", "source_id", "source_date", "date"],
};
const FILE_FIELDS = {
  users: ["avatar"],
  subscriptions: ["logo"],
  payment_methods: ["icon"],
  payment_records: ["proof", "logo"],
};
const CALENDAR_PROJECTION_FIELDS = new Set([
  "calendar_history_recovery_passes",
  "calendar_projection_hidden",
  "calendar_projection_from",
]);
const DEFERRED_RELATIONS = {
  subscriptions: { replacement_subscription: "subscriptions" },
  finance_rows: { meal_card_expense: "finance_rows", origin_row: "finance_rows", payment_card: "finance_rows" },
  payment_methods: { finance_card: "finance_rows" },
};
const RELATIONS = {
  credit_card: "credit_cards",
  statement_id: "bank_statements",
  row_id: "finance_rows",
  currency: "currencies",
  category: "categories",
  payment_method: "payment_methods",
  payer: "household",
  subscription_id: "subscriptions",
  replacement_subscription: "subscriptions",
};
function ownerField(collection) {
  return collection === "notification_log" ? "user_id" : "user";
}
function own(app, name, userId) {
  return app.findRecordsByFilter(
    name,
    ownerField(name) + " = {:owner}",
    "id",
    0,
    0,
    {
      owner: userId,
    },
  );
}
function values(record, fields) {
  const result = {
    id: record.id,
  };
  for (const field of fields) result[field] = record.get(field);
  return result;
}
function fileKey(collection, id, field) {
  return JSON.stringify([collection, id, field]);
}
function hasSameFile(app, record, collection, field, bytes) {
  const name = record.getString(field);
  if (!name || name !== path.win32.basename(name) || name === "." || name === ".." || name.includes("\0")) {
    return false;
  }
  try {
    return fs.readFileSync(
      path.join(app.dataDir(), "storage", collection, record.id, name),
    ).equals(bytes);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return false;
  }
}
function exportAccount(app, userId) {
  let backup;
  app.runInTransaction((tx) => {
    const account = tx.findRecordById("users", userId);
    backup = {
      format: "monline-account-backup",
      version: 1,
      exportedAt: new Date().toISOString(),
      accountId: userId,
      profile: values(account, PROFILE),
      data: {},
      cycles: tx
        .findRecordsByFilter("cycles", "id != ''", "name", 0, 0)
        .map((row) => values(row, ["name"])),
      files: [],
    };
    function addFile(name, row) {
      for (const field of FILE_FIELDS[name] || []) {
        const filename = row.getString(field);
        if (filename)
          backup.files.push({
            collection: name,
            recordId: row.id,
            field,
            name: filename,
          });
      }
    }
    addFile("users", account);
    for (const name of Object.keys(FIELDS)) {
      const rows = own(tx, name, userId);
      backup.data[name] = rows.map((row) => values(row, FIELDS[name]));
      for (const row of rows) addFile(name, row);
    }
    backup.currencyBase =
      (
        backup.data.currencies.find(
          (row) => row.id === backup.profile.main_currency,
        ) || backup.data.currencies.find((row) => row.is_main)
      )?.code || "";
    backup.data.calendar_moves = backup.data.calendar_moves.filter((row) => {
      const ref = require("./calendar-placement.js").sourceReference(
        row.source,
        row.source_id,
      );
      return (
        ref &&
        backup.data[ref.collection]?.some(
          (source) => source.id === ref.recordId,
        )
      );
    });
  });
  return backup;
}
function fromBase64(value) {
  if (
    typeof value !== "string" ||
    value.length % 4 ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(value)
  )
    throw new Error("transfer_invalid_backup");
  return Buffer.from(value, "base64");
}
function validateBackup(backup) {
  if (
    !backup ||
    backup.format !== "monline-account-backup" ||
    backup.version !== 1 ||
    !backup.data ||
    typeof backup.data !== "object" ||
    !backup.profile ||
    !/^[a-z0-9]{15}$/.test(backup.accountId) ||
    !Array.isArray(backup.cycles) ||
    !Array.isArray(backup.files)
  )
    throw new Error("transfer_invalid_backup");
  if (
    Object.entries(backup.data).some(
      ([name, rows]) =>
        !Object.hasOwn(FIELDS, name) &&
        !(name === "fixer_settings" && Array.isArray(rows)) &&
        (!Array.isArray(rows) || rows.length),
    )
  )
    throw new Error("transfer_incompatible_backup");
  let count = 0;
  if (backup.data.credit_cards === undefined) backup.data.credit_cards = [];
  if (backup.data.credit_card_payments === undefined) backup.data.credit_card_payments = [];
  if (backup.data.manual_card_debts === undefined) backup.data.manual_card_debts = [];
  for (const name of require("./pure/finance.js").COLLECTIONS)
    if (backup.data[name] === undefined) backup.data[name] = [];
  if (backup.data.bank_statements === undefined)
    backup.data.bank_statements = [];
  if (backup.data.merchant_logos === undefined) backup.data.merchant_logos = [];
  if (backup.data.manual_bills === undefined) backup.data.manual_bills = [];
  if (backup.data.utility_bills === undefined) backup.data.utility_bills = [];
  if (backup.data.savings === undefined) backup.data.savings = [];
  if (backup.data.budget_matches === undefined) backup.data.budget_matches = [];
  if (backup.data.calendar_moves === undefined) backup.data.calendar_moves = [];
  for (const name of Object.keys(FIELDS)) {
    const rows = backup.data[name];
    if (!Array.isArray(rows)) throw new Error("transfer_invalid_backup");
    const ids = new Set();
    const utilityBillHashes = new Set();
    for (const row of rows) {
      if (!row || !/^[a-z0-9]{15}$/.test(row.id) || ids.has(row.id))
        throw new Error("transfer_invalid_backup");
      ids.add(row.id);
      if (name === "credit_cards") {
        try {
          const card = require("./pure/credit-cards.js").validate(row);
          for (const field of Object.keys(row))
            if (Object.hasOwn(card, field)) row[field] = card[field];
        } catch { throw new Error("transfer_invalid_backup"); }
      }
      if (name === "subscriptions") {
        try {
          if (Object.hasOwn(row, "billing_pauses"))
            row.billing_pauses = require("./pure/subscription-pauses.mjs").validateBillingPauses(row.billing_pauses);
          if (Object.hasOwn(row, "price_changes"))
            row.price_changes = require("./pure/subscription-prices.mjs").validatePriceChanges(row.price_changes);
          if (Object.hasOwn(row, "notification_reminders"))
            row.notification_reminders = require("./pure/subscription-reminders.js").validateSubscriptionReminders(row.notification_reminders);
        } catch {
          throw new Error("transfer_invalid_backup");
        }
      }
      if (name === "savings") {
        try {
          const savings = require("./pure/savings.js").validate(row);
          if (Object.hasOwn(row, "banknotes")) row.banknotes = savings.banknotes;
        } catch {
          throw new Error("transfer_invalid_backup");
        }
      }
      if (name === "manual_bills") {
        try {
          require("./pure/manual-bills.js").validate(row);
        } catch {
          throw new Error("transfer_invalid_backup");
        }
      }
      if (name === "utility_bills") {
        try {
          const bill = require("./pure/utility-bills.js").validate(row);
          if (utilityBillHashes.has(bill.file_hash)) throw new Error("utility_bill_duplicate");
          utilityBillHashes.add(bill.file_hash);
          Object.assign(row, bill);
        } catch {
          throw new Error("transfer_invalid_backup");
        }
      }
      if (name === "manual_card_debts" && !require("./pure/card-debt.js").validateCardDebt(row))
        throw new Error("transfer_invalid_backup");
      if (name === "credit_card_payments") {
        const { validDate } = require("./pure/backfill-schedule.js");
        if (!validDate(row.paid_date) || !validDate(`${row.cycle_month}-01`) ||
            !/^[a-z0-9]{15}$/.test(row.credit_card)) throw new Error("transfer_invalid_backup");
      }
      if (name === "merchant_logos") {
        try {
          require("./pure/merchant-logos.js").validate(row);
        } catch (_) {
          throw new Error("transfer_invalid_backup");
        }
      }
      if (name === "finance_rows" && row.kind === "expense" && Object.hasOwn(row, "expense_type"))
        row.expense_type = require("./pure/finance.js").normalizeExpenseType(
          row.expense_type,
        );
      if (
        require("./pure/finance.js").COLLECTIONS.includes(name) &&
        require("./pure/finance.js").validate(name, row)
      )
        throw new Error("transfer_invalid_backup");
      if (
        name === "subscriptions" &&
        row.billing_anchor_day != null &&
        (!Number.isInteger(row.billing_anchor_day) ||
          row.billing_anchor_day < 0 ||
          row.billing_anchor_day > 31)
      )
        throw new Error("transfer_invalid_backup");
      if (name === "bank_statements") {
        try {
          const statement = require("./bank-statements.js").validate(row, { legacy: true });
          for (const field of Object.keys(row))
            if (Object.hasOwn(statement, field)) row[field] = statement[field];
        } catch (_) {
          throw new Error("transfer_invalid_backup");
        }
      }
    }
    count += rows.length;
  }
  if (count > 50000 || backup.files.length > 2000 || backup.cycles.length > 100)
    throw new Error("transfer_too_large");
  const files = Object.create(null);
  let totalBytes = 0;
  for (const file of backup.files) {
    if (
      !file ||
      !Object.prototype.hasOwnProperty.call(FILE_FIELDS, file.collection) ||
      !FILE_FIELDS[file.collection].includes(file.field) ||
      typeof file.name !== "string" ||
      !file.name ||
      /[\/\\\x00-\x1f]/.test(file.name) ||
      typeof file.base64 !== "string"
    )
      throw new Error("transfer_invalid_backup");
    const row =
      file.collection === "users"
        ? file.recordId === backup.accountId && backup.profile
        : backup.data[file.collection].find(
            (entry) => entry.id === file.recordId,
          );
    const key = fileKey(file.collection, file.recordId, file.field);
    if (!row || row[file.field] !== file.name || files[key])
      throw new Error("transfer_invalid_backup");
    totalBytes += file.base64.length * 0.75;
    if (totalBytes > 64 * 1024 * 1024 || file.base64.length > 16 * 1024 * 1024)
      throw new Error("transfer_too_large");
    files[key] = {
      name: file.name,
      bytes: fromBase64(file.base64),
    };
  }
  for (const name of Object.keys(FILE_FIELDS)) {
    const rows =
      name === "users"
        ? [
            {
              ...backup.profile,
              id: backup.accountId,
            },
          ]
        : backup.data[name];
    for (const row of rows)
      for (const field of FILE_FIELDS[name])
        if (row[field] && !files[fileKey(name, row.id, field)])
          throw new Error("transfer_invalid_backup");
  }
  return files;
}
function importAccount(
  app,
  userId,
  backup,
  restoreSettings,
  { recoverHistory = true, scope = "account" } = {},
) {
  const files = validateBackup(backup);
  const result = {
    imported: 0,
    skipped: 0,
    updated: 0,
    collections: {},
  };
  app.runInTransaction((tx) => {
    const targetCurrencies = own(tx, "currencies", userId);
    const targetMainId = tx
      .findRecordById("users", userId)
      .getString("main_currency");
    const targetMain =
      targetCurrencies.find((row) => row.id === targetMainId) ||
      targetCurrencies.find((row) => row.getBool("is_main"));
    const sourceMain =
      backup.data.currencies.find(
        (row) => row.id === backup.profile.main_currency,
      ) || backup.data.currencies.find((row) => row.is_main);
    const sourceBase = backup.currencyBase || sourceMain?.code;
    const restoringBase =
      restoreSettings && !!backup.profile.main_currency && !!sourceMain;
    const positive = (value) =>
      typeof value === "number" && Number.isFinite(value) && value > 0
        ? value
        : 0;
    let rateFactor =
      !targetMain || sourceBase === targetMain.getString("code") ? 1 : 0;
    if (!rateFactor && sourceBase)
      rateFactor = positive(
        targetCurrencies
          .find((row) => row.getString("code") === sourceBase)
          ?.get("rate"),
      );
    if (!rateFactor)
      for (const source of backup.data.currencies) {
        const target = targetCurrencies.find(
          (row) => row.getString("code") === source.code,
        );
        const sourceRate = positive(source.rate);
        const targetRate = positive(target?.get("rate"));
        if (sourceRate && targetRate) {
          rateFactor = targetRate / sourceRate;
          break;
        }
      }
    rateFactor = positive(rateFactor);
    const maps = Object.create(null);
    const records = Object.create(null);
    const lookup = (name, id) => {
      try {
        return tx.findRecordById(name, id);
      } catch (_) {
        return null;
      }
    };
    const sameOwner = (name, record) =>
      record && record.getString(ownerField(name)) === userId;
    const importedId = (name, id) => backup.accountId === userId
      ? id
      : security.sha256(userId + ":" + name + ":" + id).slice(0, 15);
    maps.cycles = Object.create(null);
    for (const cycle of backup.cycles) {
      if (
        !cycle ||
        typeof cycle.id !== "string" ||
        typeof cycle.name !== "string"
      )
        throw new Error("transfer_invalid_backup");
      const found = tx.findRecordsByFilter(
        "cycles",
        "name = {:name}",
        "",
        1,
        0,
        {
          name: cycle.name,
        },
      )[0];
      if (!found) throw new Error("transfer_invalid_backup");
      maps.cycles[cycle.id] = found.id;
    }
    for (const name of Object.keys(FIELDS)) {
      maps[name] = Object.create(null);
      records[name] = Object.create(null);
      const rows = backup.data[name];
      if (!rows.length) continue;
      const existing = own(tx, name, userId);
      const existingById = new Map(existing.map((record) => [record.id, record]));
      const exact = new Map(rows.map((row) => [
        row.id,
        existingById.get(row.id) || existingById.get(importedId(name, row.id)),
      ]));
      // Reserve identity matches before using shared fields to find other records.
      const claimed = new Set([...exact.values()].filter(Boolean).map((record) => record.id));
      const assigned = new Set();
      const findAvailable = (matches) => existing.find((entry) => !claimed.has(entry.id) && matches(entry));
      for (const row of rows) {
        let record = exact.get(row.id);
        if (
          !record &&
          ["categories", "household", "payment_methods", "currencies"].includes(
            name,
          )
        ) {
          const field = name === "currencies" ? "code" : "name";
          record = findAvailable(
            (entry) =>
              entry.getString(field).toLowerCase() ===
              String(row[field]).toLowerCase(),
          );
        }
        if (!record && name === "notifications_config")
          record = findAvailable(() => true);
        if (!record && name === "credit_card_payments")
          record = findAvailable((entry) =>
            entry.getString("credit_card") === maps.credit_cards[row.credit_card] &&
            entry.getString("cycle_month") === row.cycle_month,
          );
        if (!record && name === "payment_records" && row.subscription_id)
          record = matchingPayment(row, claimed);
        if (!record && name === "notification_log" && row.subscription_id) {
          const subscription = subscriptionId(row.subscription_id);
          record = findAvailable((entry) => entry.getString("subscription_id") === subscription &&
            entry.getString("sent_date") === row.sent_date &&
            entry.getString("reminder_key") === (row.reminder_key || ""));
        }
        if (!record && name === "yearly_costs")
          record = findAvailable(
            (entry) =>
              entry.get("year") === row.year &&
              entry.get("month") === row.month,
          );
        if (!record && name === "salary_history")
          record = findAvailable(
            (entry) => entry.getString("effective_date") === row.effective_date,
          );
        if (!record && name === "finance_benchmarks")
          record = findAvailable(
            (entry) => entry.getString("month") === row.month,
          );
        if (!record && ["bank_statements", "utility_bills"].includes(name))
          record = findAvailable(
            (entry) => entry.getString("file_hash") === row.file_hash,
          );
        if (!record && name === "merchant_logos")
          record = findAvailable(
            (entry) =>
              entry.getString("merchant_key") ===
                require("./pure/merchant-logos.js").key(row.merchant_name) &&
              entry.getString("row_id") ===
                (row.row_id ? maps.finance_rows[row.row_id] : "") &&
              entry.getString("start_month") === (row.start_month || "") &&
              entry.getString("scope") === (row.scope || ""),
          );
        if (!record && name === "finance_statement_links")
          record = findAvailable((entry) =>
            entry.getString("statement_id") === maps.bank_statements[row.statement_id] ||
            (entry.getString("row_id") === maps.finance_rows[row.row_id] && entry.getString("month") === row.month),
          );
        if (!record && name === "budget_matches" && row.relation === "same")
          record = findAvailable((entry) => entry.getString("relation") === "same" && (
            (entry.getString("target_type") === row.target_type &&
              entry.getString("target_id") === maps[row.target_type]?.[row.target_id]) ||
            (entry.getString("statement_id") === maps.bank_statements[row.statement_id] &&
              entry.getString("transaction_id") === row.transaction_id)
          ));
        if (!record && name === "calendar_moves") {
          const sourceId = calendarMoveSourceId(row);
          record = findAvailable((entry) => entry.getString("source") === row.source &&
            entry.getString("source_id") === sourceId);
        }
        const targetId = record?.id ?? importedId(name, row.id);
        if (assigned.has(targetId) || (!record && lookup(name, targetId)))
          throw new Error("transfer_invalid_backup");
        assigned.add(targetId);
        claimed.add(targetId);
        maps[name][row.id] = targetId;
        records[name][row.id] = record;
      }
    }
    function relation(name, value) {
      if (!value) return "";
      const id = maps[name][value];
      if (!id) throw new Error("transfer_invalid_backup");
      return id;
    }
    function subscriptionId(value) {
      if (typeof value !== "string" || !/^[a-z0-9]{15}$/.test(value))
        throw new Error("transfer_invalid_backup");
      const mapped = maps.subscriptions[value];
      if (mapped) return mapped;
      return sameOwner("subscriptions", lookup("subscriptions", value))
        ? value
        : importedId("subscriptions", value);
    }
    function calendarMoveSourceId(row) {
      const ref = require("./calendar-placement.js").sourceReference(row.source, row.source_id);
      const { validDate } = require("./pure/backfill-schedule.js");
      if (!ref || !validDate(row.date) || !validDate(row.source_date))
        throw new Error("transfer_invalid_backup");
      return `${ref.prefix}:${relation(ref.collection, ref.recordId)}${ref.suffix}`;
    }
    function calendarRules(value) {
      // Statement digests survive re-import. Never apply a stale payment ID to
      // an unrelated record that happens to exist in the receiving account.
      const { hidden, separated } = readCalendarRules(value);
      function remap(key) {
        const [kind, id, digest] = key.split(":");
        if (kind === "statement") return key;
        const mapped = kind === "manual" ? maps.credit_card_payments[id] : maps.finance_entries[id];
        if (!mapped) return null;
        return kind === "pair" ? `pair:${mapped}:${digest}` : `${kind}:${mapped}`;
      }
      const rules = {
        hidden: hidden.map(remap).filter(Boolean),
        separated: separated.map(remap).filter(Boolean),
      };
      return rules.hidden.length || rules.separated.length ? rules : null;
    }
    function matchingPayment(row, claimed) {
      const day = String(row.due_date || "").slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
      return (
        tx.findRecordsByFilter(
          "payment_records",
          "user = {:owner} && subscription_id = {:subscription} && due_date >= {:day} && due_date < {:until}",
          "-paid_at,id",
          0,
          0,
          {
            owner: userId,
            subscription: subscriptionId(row.subscription_id),
            day,
            until: day + "~",
          },
        ).find((entry) => !claimed.has(entry.id)) || null
      );
    }
    function setFields(record, row, name, fields, existing) {
      for (const field of fields) {
        // Scoped exports reset these fields or leave their linked collection out.
        if (
          field === "id" ||
          (existing && scope !== "account" && name === "subscriptions" && CALENDAR_PROJECTION_FIELDS.has(field)) ||
          (existing && scope === "installments" && name === "bank_statements" && field === "credit_card") ||
          !Object.prototype.hasOwnProperty.call(row, field)
        )
          continue;
        const deferred = DEFERRED_RELATIONS[name]?.[field];
        if (deferred) {
          if (existing && record.getString(field) !== relation(deferred, row[field]))
            record.set(field, "");
        } else if (FILE_FIELDS[name]?.includes(field)) {
          const file = files[fileKey(name, row.id, field)];
          if (file && (!existing || !hasSameFile(tx, record, name, field, file.bytes))) {
            const fileName = existing
              ? file.name.replace(/^(?:[a-f0-9]{16}_)+/i, "") || field
              : file.name;
            record.set(field, fileHelpers.fileFromBytes(file.bytes, fileName));
          } else if (!file && existing) {
            record.set(field, "");
          }
        } else if (name === "calendar_moves" && field === "source_id") {
          record.set(field, calendarMoveSourceId(row));
        } else if (name === "credit_cards" && field === "calendar_rules") {
          if (scope === "account") record.set(field, calendarRules(row[field]));
        } else if (name === "budget_matches" && field === "target_id") {
          if (
            !Object.hasOwn(
              require("./pure/budget-matching.js").PREFIX,
              row.target_type,
            )
          )
            throw new Error("transfer_invalid_backup");
          record.set(field, relation(row.target_type, row[field]));
        } else if (field === "subscription_id")
          record.set(
            field,
            name === "payment_records" && !row[field]
              ? ""
              : subscriptionId(row[field]),
          );
        else if (field === "cycle")
          record.set(field, relation("cycles", row[field]));
        else if (field === "source_subscription")
          record.set(field, row[field] ? subscriptionId(row[field]) : "");
        else if (field === "source_payment")
          record.set(
            field,
            row[field]
              ? maps.payment_records[row[field]] || importedId("payment_records", row[field])
              : "",
          );
        else if (["manual_bills", "manual_card_debts", "utility_bills"].includes(name) && field === "currency")
          record.set(field, row[field]);
        else if (RELATIONS[field])
          record.set(field, relation(RELATIONS[field], row[field]));
        else if (field === "main_currency")
          record.set(field, relation("currencies", row[field]));
        else record.set(field, row[field]);
      }
    }
    for (const name of Object.keys(FIELDS)) {
      const summary = {
        imported: 0,
        skipped: 0,
        updated: 0,
      };
      result.collections[name] = summary;
      for (const row of backup.data[name]) {
        let record = records[name][row.id];
        if (name === "notifications_config" && !restoreSettings) {
          summary.skipped++;
          result.skipped++;
          continue;
        }
        const isNew = !record;
        if (isNew) {
          record = new Record(tx.findCollectionByNameOrId(name));
          record.id = maps[name][row.id];
        }
        record.set(ownerField(name), userId);
        if (!isNew && name === "savings" && !Object.hasOwn(row, "banknotes") &&
            (record.getString("asset") !== row.asset || record.getFloat("quantity") !== row.quantity))
          record.set("banknotes", null);
        setFields(record, row, name, FIELDS[name], !isNew);
        if (name === "currencies" && !restoringBase && Object.hasOwn(row, "rate"))
          record.set("rate", positive(positive(row.rate) * rateFactor));
        if (!restoreSettings && ["currencies", "payment_methods", "household"].includes(name)) {
          const main = own(tx, name, userId).find((entry) => entry.getBool("is_main"));
          if (main) record.set("is_main", main.id === record.id);
        }
        if (["subscriptions", "finance_rows", "finance_entries"].includes(name))
          record.set("__monline_restore", true);
        tx.save(record);
        if (
          ["subscription_history", "bank_statements"].includes(name) &&
          row.created
        ) {
          const timestamp = new Date(String(row.created).replace(" ", "T"));
          if (!Number.isFinite(timestamp.getTime()))
            throw new Error("transfer_invalid_backup");
          tx.db()
            .newQuery(
              "UPDATE {{" +
                name +
                "}} SET [[created]] = {:created} WHERE [[id]] = {:id} AND [[user]] = {:owner}",
            )
            .bind({
              created: timestamp.toISOString().replace("T", " "),
              id: record.id,
              owner: userId,
            })
            .execute();
        }
        records[name][row.id] = record;
        if (!isNew) {
          summary.updated++;
          result.updated++;
        } else {
          summary.imported++;
          result.imported++;
        }
      }
    }
    for (const [name, fields] of Object.entries(DEFERRED_RELATIONS)) {
      for (const [field, collection] of Object.entries(fields)) {
        for (const row of backup.data[name]) {
          if (!row[field]) continue;
          const record = records[name][row.id];
          const linked = relation(collection, row[field]);
          if (record.getString(field) === linked) continue;
          record.set(field, linked);
          tx.save(record);
        }
      }
    }
    if (!require("./pure/meal-cards.js").validMealCardLinks(own(tx, "finance_rows", userId).map((row) => row.publicExport())))
      throw new Error("transfer_invalid_backup");
    tx.repairStatementImportMarkers();
    tx.repairMainPaymentMethods();
    tx.repairMainHousehold();
    if (restoreSettings) {
      const account = tx.findRecordById("users", userId);
      setFields(
        account,
        {
          ...backup.profile,
          id: backup.accountId,
        },
        "users",
        PROFILE,
        true,
      );
      account.set("__monline_restore", true);
      tx.save(account);
      const mainId = account.getString("main_currency");
      if (restoringBase) {
        const restoredRates = new Map(
          backup.data.currencies.filter((row) => Object.hasOwn(row, "rate")).map((row) => [
            maps.currencies[row.id],
            positive(row.rate),
          ]),
        );
        for (const currency of own(tx, "currencies", userId)) {
          const old = targetCurrencies.find((row) => row.id === currency.id);
          const rate = restoredRates.has(currency.id)
            ? restoredRates.get(currency.id)
            : rateFactor
              ? positive(old?.get("rate")) / rateFactor
              : 0;
          currency.set("rate", currency.id === mainId ? 1 : positive(rate));
          tx.save(currency);
        }
      }
      if (mainId)
        for (const currency of own(tx, "currencies", userId)) {
          currency.set("is_main", currency.id === mainId);
          tx.save(currency);
        }
    }
    if (recoverHistory)
      require("./calendar-history-recovery.js").recoverCalendarHistory(
        tx,
        require("./date-helpers.js").formatLocalDate(new Date()),
        userId,
      );
  });
  return result;
}
module.exports = {
  exportAccount,
  importAccount,
};
