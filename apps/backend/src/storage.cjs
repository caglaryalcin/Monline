const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { DatabaseSync, backup } = require("node:sqlite");
const schema = require("./schema.json");
const { compileFilter, compileSort } = require("./filter.cjs");
const { BadRequestError, NotFoundError } = require("./errors.cjs");
const bcrypt = require("bcryptjs");
const { formatLocalDate } = require("./domain/lib/date-helpers.js");
const { normalizeSubscriptionName } = require("./subscription-names.cjs");
const { LEGACY_EXPENSE_TYPES } = require("./domain/lib/pure/finance.js");

const identifier = (value) => '"' + String(value).replace(/"/g, '""') + '"';
const newId = () =>
  Array.from(
    { length: 15 },
    () => "abcdefghijklmnopqrstuvwxyz0123456789"[crypto.randomInt(36)],
  ).join("");
const stamp = () => new Date().toISOString().replace("T", " ");
const secretFields = new Set([
  "password",
  "tokenKey",
  "api_key",
  "two_factor_secret",
  "totp_secret",
  "totp_backup_codes",
  "totp_login_challenge_hash",
  "totp_login_challenge_expires",
  "oidc_subject",
]);

class DataRecord {
  constructor(collection, values = null) {
    this._collection = collection;
    this._values = values ? { ...values } : {};
    this._original = values ? { ...values } : null;
    this._hidden = new Set();
  }
  get id() {
    return this._values.id || "";
  }
  set id(value) {
    this._values.id = value;
  }
  collection() {
    return this._collection;
  }
  get(name) {
    if (name === "billing_calendar" && this._collection.name === "subscriptions") {
      if (!this._values.user) return {};
      const owner = this._collection.repository.findRecordById("users", this._values.user);
      return { country: owner.getString("country"), region: owner.getString("region") };
    }
    const value = this._values[name];
    const field = this._collection.fields.find((f) => f.name === name);
    if (field?.type === "json" && typeof value === "string") {
      try {
        return JSON.parse(value);
      } catch {
        return null;
      }
    }
    if (field?.type === "bool") return value === true || value === 1;
    if (value !== undefined) return value;
    if (["number"].includes(field?.type)) return 0;
    if (field?.type === "bool") return false;
    if (field?.type === "json") return null;
    return "";
  }
  getString(name) {
    const value = this.get(name);
    return typeof value === "string"
      ? value
      : value == null
        ? ""
        : String(value);
  }
  getBool(name) {
    const value = this.get(name);
    return value === true || value === 1 || value === "true";
  }
  getFloat(name) {
    return Number(this.get(name)) || 0;
  }
  set(name, value) {
    this._values[name] = value;
  }
  hide(name) {
    this._hidden.add(name);
  }
  original() {
    return new DataRecord(this._collection, this._original || {});
  }
  setPassword(password) {
    this.set("password", bcrypt.hashSync(password, 12));
  }
  newAuthToken(remember = false) {
    return this._collection.repository.issueSession(this, remember);
  }
  publicExport() {
    const result = {
      id: this.id,
      collectionId: this._collection.name,
      collectionName: this._collection.name,
    };
    for (const field of this._collection.fields) {
      if (
        field.hidden ||
        secretFields.has(field.name) ||
        this._hidden.has(field.name)
      )
        continue;
      result[field.name] = this.get(field.name);
    }
    if (this._collection.name === "subscriptions") result.billing_calendar = this.get("billing_calendar");
    return result;
  }
  toJSON() {
    return this.publicExport();
  }
}

class Repository {
  constructor(directory) {
    this.directory = path.resolve(directory);
    fs.mkdirSync(this.directory, { recursive: true, mode: 0o700 });
    this.connection = new DatabaseSync(path.join(this.directory, "monline.db"));
    this.connection.exec(
      "PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;",
    );
    this.collections = new Map();
    this.hooks = new Map();
    this.cache = new Map();
    this.depth = 0;
    for (const entry of schema) {
      this.connection.exec(
        entry.sql.replace(/^CREATE TABLE /, "CREATE TABLE IF NOT EXISTS "),
      );
      if (["subscriptions", "payment_records"].includes(entry.name) &&
          !this.connection.prepare("PRAGMA table_info(" + identifier(entry.name) + ")").all().some(column => column.name === "brand_name"))
        this.connection.exec("ALTER TABLE " + identifier(entry.name) + " ADD COLUMN brand_name TEXT NOT NULL DEFAULT ''");
      if (
        entry.name === "payment_records" &&
        !this.connection
          .prepare('PRAGMA table_info("payment_records")')
          .all()
          .some((column) => column.name === "statement_sources")
      ) {
        this.connection.exec(
          "ALTER TABLE payment_records ADD COLUMN statement_sources TEXT DEFAULT 'null'",
        );
      }
      const collection = {
        ...entry,
        id: entry.name,
        repository: this,
        names: new Set(entry.fields.map((f) => f.name)),
      };
      this.collections.set(entry.name, collection);
      this.collections.set(entry.legacyId, collection);
    }
    if (
      !this.connection
        .prepare('PRAGMA table_info("subscriptions")')
        .all()
        .some((column) => column.name === "notification_reminders")
    )
      this.connection.exec(
        "ALTER TABLE subscriptions ADD COLUMN notification_reminders JSON DEFAULT NULL",
      );
    if (
      !this.connection
        .prepare('PRAGMA table_info("subscriptions")')
        .all()
        .some((column) => column.name === "sharing")
    )
      this.connection.exec(
        "ALTER TABLE subscriptions ADD COLUMN sharing JSON DEFAULT NULL",
      );
    if (
      !this.connection
        .prepare('PRAGMA table_info("sharing_groups")')
        .all()
        .some((column) => column.name === "pending_members")
    )
      this.connection.exec(
        "ALTER TABLE sharing_groups ADD COLUMN pending_members JSON DEFAULT NULL",
      );
    const paymentColumns = new Set(
      this.connection
        .prepare('PRAGMA table_info("payment_records")')
        .all()
        .map((column) => column.name),
    );
    for (const field of ["disable_gifs", "loop_gifs"]) {
      if (!this.connection.prepare('PRAGMA table_info("users")').all().some(column => column.name === field))
        this.connection.exec("ALTER TABLE users ADD COLUMN " + identifier(field) + " INTEGER NOT NULL DEFAULT 0");
    }
    if (!this.connection.prepare('PRAGMA table_info("savings")').all().some(column => column.name === "banknotes"))
      this.connection.exec("ALTER TABLE savings ADD COLUMN banknotes JSON DEFAULT NULL");
    const utilityBillColumns = this.connection.prepare('PRAGMA table_info("utility_bills")').all();
    if (!utilityBillColumns.some(column => column.name === "electricity_tiers"))
      this.connection.exec("ALTER TABLE utility_bills ADD COLUMN electricity_tiers JSON DEFAULT NULL");
    if (!utilityBillColumns.some(column => column.name === "water_unit_price"))
      this.connection.exec("ALTER TABLE utility_bills ADD COLUMN water_unit_price JSON DEFAULT NULL");
    if (!utilityBillColumns.some(column => column.name === "gas_unit_price"))
      this.connection.exec("ALTER TABLE utility_bills ADD COLUMN gas_unit_price JSON DEFAULT NULL");
    if (!utilityBillColumns.some(column => column.name === "gas_energy_kwh"))
      this.connection.exec("ALTER TABLE utility_bills ADD COLUMN gas_energy_kwh JSON DEFAULT NULL");
    if (
      !this.connection
        .prepare('PRAGMA table_info("users")')
        .all()
        .some((column) => column.name === "show_currency_code")
    )
      this.connection.exec(
        "ALTER TABLE users ADD COLUMN show_currency_code INTEGER NOT NULL DEFAULT 0",
      );
    if (
      !this.connection
        .prepare('PRAGMA table_info("users")')
        .all()
        .some((column) => column.name === "disabled")
    )
      this.connection.exec(
        "ALTER TABLE users ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0",
      );
    if (!this.connection.prepare('PRAGMA table_info("users")').all().some(column => column.name === "number_locale"))
      this.connection.exec("ALTER TABLE users ADD COLUMN number_locale TEXT NOT NULL DEFAULT ''");
    for (const field of ["country", "region"])
      if (!this.connection.prepare('PRAGMA table_info("users")').all().some(column => column.name === field))
        this.connection.exec('ALTER TABLE users ADD COLUMN ' + identifier(field) + " TEXT NOT NULL DEFAULT ''");
    for (const name of [
      "name",
      "currency",
      "logo",
      "category",
      "payment_method",
      "payer",
    ])
      if (!paymentColumns.has(name))
        this.connection.exec(
          `ALTER TABLE payment_records ADD COLUMN ${identifier(name)} TEXT NOT NULL DEFAULT ''`,
        );
    if (
      !this.connection
        .prepare('PRAGMA table_info("finance_rows")')
        .all()
        .some((column) => column.name === "expense_type")
    )
      this.connection.exec(
        "ALTER TABLE finance_rows ADD COLUMN expense_type TEXT NOT NULL DEFAULT ''",
      );
    if (!this.connection.prepare('PRAGMA table_info("finance_statement_links")').all().some(column => column.name === "allow_month_boundary"))
      this.connection.exec("ALTER TABLE finance_statement_links ADD COLUMN allow_month_boundary INTEGER NOT NULL DEFAULT 0");
    for (const name of ["summary", "unresolved", "excluded_transactions", "card_details"])
      if (
        !this.connection
          .prepare('PRAGMA table_info("bank_statements")')
          .all()
          .some((column) => column.name === name)
      )
        this.connection.exec(
          `ALTER TABLE bank_statements ADD COLUMN ${identifier(name)} TEXT DEFAULT 'null'`,
        );
    if (!this.connection.prepare('PRAGMA table_info("bank_statements")').all().some(column => column.name === "credit_card"))
      this.connection.exec("ALTER TABLE bank_statements ADD COLUMN credit_card TEXT NOT NULL DEFAULT ''");
    if (!this.connection.prepare('PRAGMA table_info("subscriptions")').all().some(column => column.name === "credit_card"))
      this.connection.exec("ALTER TABLE subscriptions ADD COLUMN credit_card TEXT NOT NULL DEFAULT ''");
    for (const field of ["statement_day", "statement_weekend_adjust"])
      if (!this.connection.prepare('PRAGMA table_info("credit_cards")').all().some(column => column.name === field))
        this.connection.exec(`ALTER TABLE credit_cards ADD COLUMN ${identifier(field)} INTEGER NOT NULL DEFAULT 0`);
    if (!this.connection.prepare('PRAGMA table_info("credit_cards")').all().some(column => column.name === "network"))
      this.connection.exec("ALTER TABLE credit_cards ADD COLUMN network TEXT NOT NULL DEFAULT ''");
    if (!this.connection.prepare('PRAGMA table_info("credit_cards")').all().some(column => column.name === "calendar_rules"))
      this.connection.exec("ALTER TABLE credit_cards ADD COLUMN calendar_rules JSON DEFAULT NULL");
    for (const field of ["tracking_hidden", "installments_hidden"])
      if (!this.connection.prepare('PRAGMA table_info("bank_statements")').all().some((column) => column.name === field))
        this.connection.exec(`ALTER TABLE bank_statements ADD COLUMN ${identifier(field)} INTEGER NOT NULL DEFAULT 0`);
    if (
      !this.connection
        .prepare('PRAGMA table_info("subscriptions")')
        .all()
        .some((column) => column.name === "statement_imported")
    )
      this.connection.exec(
        "ALTER TABLE subscriptions ADD COLUMN statement_imported INTEGER NOT NULL DEFAULT 0",
      );
    if (
      !this.connection
        .prepare('PRAGMA table_info("payment_methods")')
        .all()
        .some((column) => column.name === "is_main")
    )
      this.connection.exec(
        "ALTER TABLE payment_methods ADD COLUMN is_main INTEGER NOT NULL DEFAULT 0",
      );
    if (
      !this.connection
        .prepare('PRAGMA table_info("subscriptions")')
        .all()
        .some((column) => column.name === "billing_anchor_day")
    ) {
      this.connection.exec(
        "ALTER TABLE subscriptions ADD COLUMN billing_anchor_day REAL NOT NULL DEFAULT 0",
      );
    }
    if (
      !this.connection
        .prepare('PRAGMA table_info("payment_records")')
        .all()
        .some((column) => column.name === "scheduled_date")
    )
      this.connection.exec(
        "ALTER TABLE payment_records ADD COLUMN scheduled_date TEXT NOT NULL DEFAULT ''",
      );
    this.repairBillingAnchorDays();
    this.connection
      .exec(`CREATE UNIQUE INDEX IF NOT EXISTS budget_match_target ON budget_matches(user,target_type,target_id) WHERE relation='same';
      CREATE UNIQUE INDEX IF NOT EXISTS budget_match_source ON budget_matches(user,statement_id,transaction_id) WHERE relation='same';`);
    for (const [table, field] of [
      ["finance_rows", "payment_card"],
      ["finance_rows", "bill_type"],
      ["finance_rows", "contract_renewal_date"],
      ["finance_entries", "payment_tag"],
      ["finance_entries", "bill_skip"],
      ["manual_bills", "bill_skip"],
      ["manual_bills", "bill_type"],
      ["manual_bills", "contract_renewal_date"],
      ["payment_methods", "finance_card"],
    ])
      if (
        !this.connection
          .prepare(`PRAGMA table_info(${identifier(table)})`)
          .all()
          .some((column) => column.name === field)
      )
        this.connection.exec(
          `ALTER TABLE ${identifier(table)} ADD COLUMN ${identifier(field)} TEXT NOT NULL DEFAULT ''`,
        );
    if (
      !this.connection
        .prepare('PRAGMA table_info("finance_rows")')
        .all()
        .some((column) => column.name === "row_order")
    )
      this.connection.exec(
        "ALTER TABLE finance_rows ADD COLUMN row_order REAL NOT NULL DEFAULT 0",
      );
    if (
      !this.connection
        .prepare('PRAGMA table_info("finance_rows")')
        .all()
        .some((column) => column.name === "is_loan")
    )
      this.connection.exec(
        "ALTER TABLE finance_rows ADD COLUMN is_loan INTEGER NOT NULL DEFAULT 0",
      );
    for (const [field, definition] of [
      ["salary_basis", "TEXT NOT NULL DEFAULT ''"],
      ["salary_basis_months", "JSON DEFAULT NULL"],
      ["is_meal_card", "INTEGER NOT NULL DEFAULT 0"],
      ["meal_card_expense", "TEXT NOT NULL DEFAULT ''"],
      ["is_rent", "INTEGER NOT NULL DEFAULT 0"],
      ["is_auto_carryover", "INTEGER NOT NULL DEFAULT 0"],
      ["year", "REAL NOT NULL DEFAULT 0"],
      ["origin_row", "TEXT NOT NULL DEFAULT ''"],
      ["loan_id", "TEXT NOT NULL DEFAULT ''"],
      ["loan_principal", "REAL NOT NULL DEFAULT 0"],
      ["loan_start_date", "TEXT NOT NULL DEFAULT ''"],
      ["loan_end_date", "TEXT NOT NULL DEFAULT ''"],
      ["loan_installment_amount", "REAL NOT NULL DEFAULT 0"],
      ["loan_payment_day", "INTEGER NOT NULL DEFAULT 0"],
      ["rent_start_date", "TEXT NOT NULL DEFAULT ''"],
      ["rent_end_date", "TEXT NOT NULL DEFAULT ''"],
      ["rent_amount", "REAL NOT NULL DEFAULT 0"],
      ["is_deleted", "INTEGER NOT NULL DEFAULT 0"],
    ]) {
      if (!this.connection.prepare('PRAGMA table_info("finance_rows")').all().some((column) => column.name === field))
        this.connection.exec(`ALTER TABLE finance_rows ADD COLUMN ${identifier(field)} ${definition}`);
    }
    if (
      !this.connection
        .prepare('PRAGMA table_info("subscriptions")')
        .all()
        .some((column) => column.name === "calendar_history_recovery_passes")
    )
      this.connection.exec(
        "ALTER TABLE subscriptions ADD COLUMN calendar_history_recovery_passes REAL NOT NULL DEFAULT 0",
      );
    if (
      !this.connection
        .prepare('PRAGMA table_info("subscriptions")')
        .all()
        .some((column) => column.name === "calendar_projection_hidden")
    )
      this.connection.exec(
        "ALTER TABLE subscriptions ADD COLUMN calendar_projection_hidden INTEGER NOT NULL DEFAULT 0",
      );
    if (!this.connection.prepare('PRAGMA table_info("subscriptions")').all()
      .some((column) => column.name === "calendar_projection_from"))
      this.connection.exec("ALTER TABLE subscriptions ADD COLUMN calendar_projection_from TEXT NOT NULL DEFAULT ''");
    for (const [field, definition] of [
      ["trial_months", "INTEGER NOT NULL DEFAULT 0"],
      ["price_changes", "JSON DEFAULT NULL"],
      ["billing_pauses", "JSON DEFAULT NULL"],
      ["trial_duration", "INTEGER NOT NULL DEFAULT 0"],
      ["trial_unit", "TEXT NOT NULL DEFAULT ''"],
      ["trial_start_date", "TEXT NOT NULL DEFAULT ''"],
    ]) {
      if (!this.connection.prepare('PRAGMA table_info("subscriptions")').all().some(column => column.name === field))
        this.connection.exec(`ALTER TABLE subscriptions ADD COLUMN ${identifier(field)} ${definition}`);
    }
    this.repairCalendarProjections();
    if (
      !this.connection
        .prepare('PRAGMA table_info("payment_records")')
        .all()
        .some((column) => column.name === "scheduled_date")
    )
      this.connection.exec(
        "ALTER TABLE payment_records ADD COLUMN scheduled_date TEXT NOT NULL DEFAULT ''",
      );
    const notificationColumns = new Set(
      this.connection
        .prepare('PRAGMA table_info("notifications_config")')
        .all()
        .map((column) => column.name),
    );
    for (const name of ["ntfy_username", "ntfy_password"])
      if (!notificationColumns.has(name))
        this.connection.exec(
          `ALTER TABLE notifications_config ADD COLUMN ${identifier(name)} TEXT NOT NULL DEFAULT ''`,
        );
    if (!notificationColumns.has("delivery_settings"))
      this.connection.exec("ALTER TABLE notifications_config ADD COLUMN delivery_settings JSON DEFAULT NULL");
    if (!this.connection.prepare('PRAGMA table_info("finance_benchmarks")').all().some((column) => column.name === "salary_tag"))
      this.connection.exec("ALTER TABLE finance_benchmarks ADD COLUMN salary_tag TEXT NOT NULL DEFAULT ''");
    for (const field of ["row_id", "start_month", "scope", "updated_at"])
      if (!this.connection.prepare('PRAGMA table_info("merchant_logos")').all().some((column) => column.name === field))
        this.connection.exec(`ALTER TABLE merchant_logos ADD COLUMN ${identifier(field)} TEXT NOT NULL DEFAULT ''`);
    this.repairFinanceRowTypes();
    this.repairStatementImportMarkers();
    this.repairMainPaymentMethods();
    if (
      !this.connection
        .prepare('PRAGMA table_info("household")')
        .all()
        .some((column) => column.name === "is_main")
    )
      this.connection.exec(
        "ALTER TABLE household ADD COLUMN is_main INTEGER NOT NULL DEFAULT 0",
      );
    if (
      !this.connection
        .prepare('PRAGMA table_info("household")')
        .all()
        .some((column) => column.name === "account")
    )
      this.connection.exec(
        "ALTER TABLE household ADD COLUMN account TEXT NOT NULL DEFAULT ''",
      );
    if (
      !this.connection
        .prepare('PRAGMA table_info("household")')
        .all()
        .some((column) => column.name === "account_approval")
    )
      this.connection.exec(
        "ALTER TABLE household ADD COLUMN account_approval JSON DEFAULT NULL",
      );
    this.connection.exec(
      "CREATE INDEX IF NOT EXISTS household_approval_token ON household(json_extract(account_approval,'$.token_hash'))",
    );
    this.repairSelfHousehold();
    this.repairMainHousehold();
    this.connection.exec(`
      CREATE TABLE IF NOT EXISTS monline_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS monline_sessions (hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires INTEGER NOT NULL, purpose TEXT NOT NULL DEFAULT 'session', remember INTEGER NOT NULL DEFAULT 0);
      CREATE INDEX IF NOT EXISTS sessions_user ON monline_sessions(user_id);
      CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users(email COLLATE NOCASE);
      CREATE INDEX IF NOT EXISTS payment_due ON payment_records(user,subscription_id,due_date);
      CREATE INDEX IF NOT EXISTS bank_hash ON bank_statements(user,file_hash);
      CREATE TABLE IF NOT EXISTS monline_statement_payments (
        statement_id TEXT NOT NULL REFERENCES bank_statements(id) ON DELETE CASCADE,
        payment_id TEXT NOT NULL REFERENCES payment_records(id) ON DELETE CASCADE,
        created_snapshot TEXT NOT NULL DEFAULT '',
        PRIMARY KEY (statement_id, payment_id)
      );
      CREATE INDEX IF NOT EXISTS statement_payment_links ON monline_statement_payments(payment_id);
      CREATE UNIQUE INDEX IF NOT EXISTS finance_statement_cell ON finance_statement_links(user,row_id,month);
      CREATE UNIQUE INDEX IF NOT EXISTS finance_statement_source ON finance_statement_links(user,statement_id);
      DROP INDEX IF EXISTS merchant_logo_name;
      CREATE UNIQUE INDEX IF NOT EXISTS merchant_logo_period ON merchant_logos(user,merchant_key,row_id,start_month,scope);
      CREATE INDEX IF NOT EXISTS manual_bills_user_date ON manual_bills(user,date);
      CREATE INDEX IF NOT EXISTS savings_user ON savings(user);
      CREATE INDEX IF NOT EXISTS sessions_expiry ON monline_sessions(expires);
    `);
    require("./category-defaults.cjs").addMissingDefaultCategories(this.connection);
    if (
      !this.connection
        .prepare("PRAGMA table_info(monline_sessions)")
        .all()
        .some((column) => column.name === "remember")
    )
      this.connection.exec(
        "ALTER TABLE monline_sessions ADD COLUMN remember INTEGER NOT NULL DEFAULT 0",
      );
    for (const entry of schema) {
      const field = entry.name === "notification_log" ? "user_id" : "user";
      if (entry.fields.some((f) => f.name === field))
        this.connection.exec(
          `CREATE INDEX IF NOT EXISTS ${identifier(entry.name + "_owner")} ON ${identifier(entry.name)}(${identifier(field)})`,
        );
    }
  }
  repairFinanceRowTypes() {
    this.connection
      .prepare(
        `UPDATE finance_rows SET expense_type='' WHERE expense_type IN (${LEGACY_EXPENSE_TYPES.map(() => "?").join(",")})`,
      )
      .run(...LEGACY_EXPENSE_TYPES);
  }
  repairStatementImportMarkers() {
    this.connection.exec(`UPDATE subscriptions SET statement_imported=1
      WHERE statement_imported=0 AND EXISTS (
        SELECT 1 FROM payment_records p WHERE p.subscription_id=subscriptions.id
        AND p.user=subscriptions.user AND instr(p.statement_sources, '[monline-statement:')>0
      )`);
  }
  repairBillingAnchorDays() {
    this.connection.exec(
      "UPDATE subscriptions SET billing_anchor_day = CAST(substr(next_payment, 9, 2) AS INTEGER) WHERE billing_anchor_day = 0 AND length(next_payment) >= 10",
    );
  }
  repairCalendarProjections() {
    this.connection.prepare(
      "UPDATE subscriptions SET calendar_projection_from = MAX(calendar_projection_from, ?), calendar_projection_hidden = 0, calendar_history_recovery_passes = 2 WHERE calendar_projection_hidden = 1",
    ).run(formatLocalDate(new Date()));
  }
  repairMainPaymentMethods() {
    const seen = new Set();
    const methods = this.connection
      .prepare(
        'SELECT id,user FROM payment_methods ORDER BY user,is_main DESC,"order",name,id',
      )
      .all();
    const update = this.connection.prepare(
      "UPDATE payment_methods SET is_main=CASE WHEN id=? THEN 1 ELSE 0 END WHERE user=?",
    );
    for (const method of methods) {
      if (seen.has(method.user)) continue;
      seen.add(method.user);
      update.run(method.id, method.user);
    }
  }
  dataDir() {
    return this.directory;
  }
  repairSelfHousehold() {
    this.runInTransaction(() => {
      const users = this.connection
        .prepare("SELECT id,name,email FROM users")
        .all();
      const findSelf = this.connection.prepare(
        "SELECT id,name FROM household WHERE user=? AND account=? ORDER BY is_main DESC,id LIMIT 1",
      );
      const findLegacy = this.connection.prepare(
        "SELECT id FROM household WHERE user=? AND account='' AND lower(trim(name))='me' ORDER BY is_main DESC,id LIMIT 1",
      );
      const link = this.connection.prepare(
        "UPDATE household SET account=?,name=? WHERE id=?",
      );
      const insert = this.connection.prepare(
        "INSERT INTO household (id,name,user,account,is_main) VALUES (?,?,?,?,?)",
      );
      const hasMain = this.connection.prepare(
        "SELECT id FROM household WHERE user=? AND is_main=1 LIMIT 1",
      );
      for (const user of users) {
        const name = user.name?.trim() || user.email;
        const self = findSelf.get(user.id, user.id);
        if (self) {
          if (self.name.trim().toLowerCase() === "me")
            link.run(user.id, name, self.id);
          continue;
        }
        const legacy = findLegacy.get(user.id);
        if (legacy) link.run(user.id, name, legacy.id);
        else
          insert.run(
            newId(),
            name,
            user.id,
            user.id,
            hasMain.get(user.id) ? 0 : 1,
          );
      }
    });
  }
  repairMainHousehold() {
    const seen = new Set();
    const members = this.connection
      .prepare(
        "SELECT id,user FROM household ORDER BY user,is_main DESC,name,id",
      )
      .all();
    const update = this.connection.prepare(
      "UPDATE household SET is_main=CASE WHEN id=? THEN 1 ELSE 0 END WHERE user=?",
    );
    for (const member of members) {
      if (seen.has(member.user)) continue;
      seen.add(member.user);
      update.run(member.id, member.user);
    }
  }
  store() {
    return this.cache;
  }
  findCollectionByNameOrId(name) {
    const value = this.collections.get(name);
    if (!value) throw new NotFoundError("Unknown collection");
    return value;
  }
  findRecordById(name, id) {
    const collection = this.findCollectionByNameOrId(name);
    const row = this.connection
      .prepare(`SELECT * FROM ${identifier(collection.name)} WHERE id=?`)
      .get(String(id));
    if (!row) throw new NotFoundError();
    return new DataRecord(collection, row);
  }
  findRecordsByFilter(
    name,
    filter = "",
    sort = "",
    limit = 0,
    offset = 0,
    params = {},
  ) {
    const collection = this.findCollectionByNameOrId(name);
    const where = compileFilter(filter, collection.names, params);
    let sql = `SELECT * FROM ${identifier(collection.name)} WHERE ${where.sql}${compileSort(sort, collection.names)}`;
    if (limit > 0) {
      sql += " LIMIT ? OFFSET ?";
      where.values.push(Math.trunc(limit), Math.max(0, Math.trunc(offset)));
    }
    return this.connection
      .prepare(sql)
      .all(...where.values)
      .map((row) => new DataRecord(collection, row));
  }
  countRecords(name, filter = "", params = {}) {
    const collection = this.findCollectionByNameOrId(name),
      where = compileFilter(filter, collection.names, params);
    return this.connection
      .prepare(
        `SELECT count(*) AS total FROM ${identifier(collection.name)} WHERE ${where.sql}`,
      )
      .get(...where.values).total;
  }
  on(event, callback, collections) {
    for (const name of collections) {
      const key = event + ":" + name;
      const list = this.hooks.get(key) || [];
      list.push(callback);
      this.hooks.set(key, list);
    }
  }
  emit(event, record, terminal = () => {}, auth = null) {
    const callbacks =
      this.hooks.get(event + ":" + record.collection().name) || [];
    let cursor = 0;
    const next = () =>
      cursor < callbacks.length
        ? callbacks[cursor++]({ record, auth, app: this, next })
        : terminal();
    return next();
  }
  runInTransaction(callback) {
    const name = "monline_" + this.depth++;
    this.connection.exec("SAVEPOINT " + name);
    try {
      const result = callback(this);
      if (result && typeof result.then === "function")
        throw new Error(
          "Network operations cannot run inside a database transaction",
        );
      this.connection.exec("RELEASE " + name);
      return result;
    } catch (error) {
      this.connection.exec("ROLLBACK TO " + name);
      this.connection.exec("RELEASE " + name);
      throw error;
    } finally {
      this.depth--;
    }
  }
  save(record) {
    if (!(record instanceof DataRecord)) {
      this.connection
        .prepare("INSERT OR REPLACE INTO monline_meta VALUES (?,?)")
        .run("settings", JSON.stringify(record));
      return;
    }
    return this.runInTransaction(() => {
      const collection = record.collection(),
        isNew = !record._original;
      if (collection.name === "users") {
        try {
          const calendar = require("./domain/lib/pure/business-calendar.mjs").normalizeBusinessCalendar({
            country: record.getString("country"), region: record.getString("region"),
          });
          record.set("country", calendar.country);
          record.set("region", calendar.region);
        } catch { throw new BadRequestError("holiday_calendar_invalid"); }
      }
      if (collection.name === "users" && record.getString("number_locale")) {
        try {
          const locale = Intl.getCanonicalLocales(record.getString("number_locale").replace(/_/g, "-"))[0];
          if (!locale || !Intl.NumberFormat.supportedLocalesOf([locale]).length) throw new Error();
          record.set("number_locale", locale);
        } catch { throw new BadRequestError("number_locale_invalid"); }
      }
      if (collection.name === "subscriptions") {
        record.set("name", normalizeSubscriptionName(record.get("name")));
        const { validatePriceChanges } = require("./domain/lib/pure/subscription-prices.mjs");
        let priceChanges;
        try { priceChanges = validatePriceChanges(record._values.price_changes); }
        catch { throw new BadRequestError("price_changes_invalid"); }
        if (priceChanges.length && record.getString("record_type") === "credit")
          throw new BadRequestError("price_changes_invalid");
        if (record.get("__monline_restore") !== true && record.get("__monline_import_prices") !== true) {
          const today = formatLocalDate(new Date());
          const previous = validatePriceChanges(record.original().get("price_changes"));
          const elapsed = (changes) => changes.filter((change) => change.effective_date <= today);
          if (JSON.stringify(elapsed(priceChanges)) !== JSON.stringify(elapsed(previous)))
            throw new BadRequestError("price_changes_future_only");
        }
        record.set("price_changes", priceChanges);
        try {
          const pauses = require("./domain/lib/pure/subscription-pauses.mjs").validateBillingPauses(record.get("billing_pauses"));
          if (pauses.length && (record.getString("record_type") === "credit" ||
              this.findRecordById("cycles", record.getString("cycle")).getString("name") === "One-Time"))
            throw new Error("billing_pauses_invalid");
          record.set("billing_pauses", pauses);
        } catch (error) { throw new BadRequestError(error.message === "billing_pauses_overlap" ? error.message : "billing_pauses_invalid"); }
        const months = Number(record.get("trial_months") || 0);
        if (!Number.isInteger(months) || months < 0 || months > 120 ||
            (months > 0 && record.getString("record_type") === "credit"))
          throw new BadRequestError("trial_months_invalid");
        record.set("trial_months", months);
        const duration = Number(record.get("trial_duration") || 0);
        const unit = record.getString("trial_unit");
        const { TRIAL_LIMITS } = require("./domain/lib/pure/subscription-trial.mjs");
        if (!Number.isInteger(duration) || duration < 0 ||
            (duration > 0 && (!Object.hasOwn(TRIAL_LIMITS, unit) || duration > TRIAL_LIMITS[unit] || record.getString("record_type") === "credit")))
          throw new BadRequestError("trial_duration_invalid");
        record.set("trial_duration", duration);
        record.set("trial_unit", duration ? unit : "");
        const hasTrial = duration > 0 || months > 0;
        const start = hasTrial ? record.getString("trial_start_date").slice(0, 10) || formatLocalDate(new Date()) : "";
        record.set("trial_start_date", start);
        if (isNew && hasTrial && !record.getString("start_date")) record.set("start_date", start);
        if (hasTrial && !require("./domain/lib/pure/subscription-trial.mjs").trialEndDate(record))
          throw new BadRequestError("trial_start_invalid");
        if (record.getBool("calendar_projection_hidden")) {
          const today = formatLocalDate(new Date());
          const previous = record.getString("calendar_projection_from");
          record.set("calendar_projection_from", previous > today ? previous : today);
          record.set("calendar_projection_hidden", false);
          record.set("calendar_history_recovery_passes", 2);
        }
      }
      if (!record.id) record.id = newId();
      if (!/^[a-z0-9]{15}$/.test(record.id))
        throw new BadRequestError("Invalid record ID");
      if (collection.names.has("updated")) record.set("updated", stamp());
      if (
        isNew &&
        collection.names.has("created") &&
        !record.getString("created")
      )
        record.set("created", stamp());
      this.emit(isNew ? "create" : "update", record, () => {
        this.validate(record);
        const fields = [],
          values = [];
        for (const field of collection.fields) {
          if (!Object.hasOwn(record._values, field.name)) continue;
          let value = record._values[field.name];
          if (field.type === "file" && value && typeof value === "object") {
            const bytes = Buffer.from(value.bytes || value.reader?.bytes || []);
            if (
              !bytes.length ||
              bytes.length >
                Math.min(field.maxSize || 12 * 1024 * 1024, 12 * 1024 * 1024)
            )
              throw new BadRequestError(
                "File is empty or exceeds the upload limit",
              );
            const filename =
              crypto.randomBytes(8).toString("hex") +
              "_" +
              path
                .basename(value.name || "file")
                .replace(/[^\p{L}\p{N}._-]/gu, "_")
                .slice(-120);
            const folder = path.join(
              this.directory,
              "storage",
              collection.name,
              record.id,
            );
            fs.mkdirSync(folder, { recursive: true });
            fs.writeFileSync(path.join(folder, filename), bytes, {
              mode: 0o600,
            });
            value = filename;
            record.set(field.name, filename);
          }
          if (field.type === "bool")
            value = value === true || value === 1 || value === "true" ? 1 : 0;
          if (field.type === "number") {
            value = Number(value ?? 0);
            if (!Number.isFinite(value))
              throw new BadRequestError("Invalid number: " + field.name);
          }
          if (field.type === "json")
            value =
              value == null
                ? null
                : typeof value === "string"
                  ? value
                  : JSON.stringify(value);
          if (value == null && field.type !== "json") value = "";
          fields.push(field.name);
          values.push(value);
        }
        if (isNew)
          this.connection
            .prepare(
              `INSERT INTO ${identifier(collection.name)} (${fields.map(identifier).join(",")}) VALUES (${fields.map(() => "?").join(",")})`,
            )
            .run(...values);
        else {
          const mutable = fields.filter((name) => name !== "id");
          this.connection
            .prepare(
              `UPDATE ${identifier(collection.name)} SET ${mutable.map((name) => identifier(name) + "=?").join(",")} WHERE id=?`,
            )
            .run(
              ...mutable.map((name) => values[fields.indexOf(name)]),
              record.id,
            );
        }
      });
      if (isNew) this.emit("afterCreate", record);
      if (!isNew && collection.name === "subscriptions" &&
          record.get("__monline_restore") !== true &&
          JSON.stringify(record.get("price_changes")) !== JSON.stringify(record.original().get("price_changes")))
        require("./domain/lib/subscription-prices.js").repriceUpcomingPayments(this, record, record.original());
      if (
        !isNew &&
        collection.name === "users" &&
        ["totp_enabled", "totp_secret"].some(
          (field) => record.get(field) !== record.original().get(field),
        )
      )
        this.connection
          .prepare(
            "DELETE FROM monline_sessions WHERE user_id=? AND purpose='device'",
          )
          .run(record.id);
      if (
        !isNew &&
        collection.name === "users" &&
        record.getString("password") !== record.original().getString("password")
      )
        this.connection
          .prepare("DELETE FROM monline_sessions WHERE user_id=?")
          .run(record.id);
      if (!isNew && collection.name === "users" && record.get("__monline_restore") !== true &&
          ["country", "region"].some(field => record.getString(field) !== record.original().getString(field)))
        require("./domain/lib/user-business-calendar.js").rescheduleBusinessCalendar(this, record, record.original());
      Object.assign(
        record._values,
        this.connection
          .prepare(`SELECT * FROM ${identifier(collection.name)} WHERE id=?`)
          .get(record.id),
      );
      record._original = { ...record._values };
      return record;
    });
  }
  validate(record) {
    const collection = record.collection(),
      owner = record.getString(
        collection.name === "notification_log" ? "user_id" : "user",
      );
    if (
      collection.name === "payment_records" &&
      !record.getString("subscription_id")
    ) {
      if (!record.getString("name").trim())
        throw new BadRequestError("historical_invalid_name");
      if (!record.getString("currency"))
        throw new BadRequestError("historical_invalid_currency");
    }
    if (["subscriptions", "payment_records"].includes(collection.name)) {
      const brand = record.get("brand_name");
      if (brand != null && (typeof brand !== "string" || brand.trim().length > 120))
        throw new BadRequestError("historical_invalid_brand");
      record.set("brand_name", String(brand || "").trim());
    }
    for (const field of collection.fields) {
      const value = record.get(field.name);
      if (
        field.required &&
        !["id", "number", "bool"].includes(field.type) &&
        field.name !== "id" &&
        !value
      )
        throw new BadRequestError("Required field: " + field.name, {
          [field.name]: { message: "Required" },
        });
      if (
        typeof value === "string" &&
        field.max > 0 &&
        value.length > field.max &&
        field.type !== "password"
      )
        throw new BadRequestError("Field is too long: " + field.name);
      if (field.type === "relation" && value) {
        const related = this.findRecordById(field.collectionId, value);
        if (
          owner &&
          related.collection().names.has("user") &&
          related.getString("user") !== owner
        )
          throw new BadRequestError(
            "Related record belongs to another account",
          );
        if (
          collection.name === "users" &&
          field.name === "main_currency" &&
          related.getString("user") !== record.id
        )
          throw new BadRequestError("Invalid main currency");
      }
      if (
        field.type === "select" &&
        value &&
        field.values?.length &&
        !field.values.includes(value)
      )
        throw new BadRequestError("Invalid choice: " + field.name);
      if (field.type === "date" && value && !Number.isFinite(Date.parse(value)))
        throw new BadRequestError("Invalid date: " + field.name);
    }
    if (collection.name === "subscriptions") {
      try {
        record.set(
          "notification_reminders",
          require("./domain/lib/pure/subscription-reminders.js").validateSubscriptionReminders(
            record._values.notification_reminders,
          ),
        );
      } catch {
        throw new BadRequestError("subscription_reminders_invalid");
      }
      if (
        record.getFloat("price") < 0 ||
        record.getFloat("frequency") < 1 ||
        !record.getString("currency") ||
        !record.getString("cycle") ||
        !record.getString("next_payment")
      )
        throw new BadRequestError(
          "Subscription amount, currency, billing cycle and next payment are required",
        );
      const cycle = this.findRecordById("cycles", record.getString("cycle"));
      const reason =
        require("./domain/lib/pure/record-types.js").validateRecordTypeCycle(
          record.getString("record_type"),
          cycle.getString("name"),
        );
      if (reason) throw new BadRequestError(reason);
    }
  }
  delete(record) {
    return this.runInTransaction(() =>
      this.emit("delete", record, () => {
        const name = record.collection().name;
        if (name === "household")
          require("./sharing-consent.cjs").removeContactAccess(this, record);
        if (name === "users") {
          for (const entry of schema) {
            const owner =
              entry.name === "notification_log" ? "user_id" : "user";
            if (entry.fields.some((field) => field.name === owner))
              for (const row of this.findRecordsByFilter(
                entry.name,
                `${owner} = {:id}`,
                "",
                0,
                0,
                { id: record.id },
              ))
                this.delete(row);
          }
          this.connection
            .prepare("UPDATE household SET account='' WHERE account=?")
            .run(record.id);
          this.connection
            .prepare("DELETE FROM monline_sessions WHERE user_id=?")
            .run(record.id);
        } else {
          for (const entry of schema)
            for (const field of entry.fields) {
              if (
                field.type !== "relation" ||
                this.collections.get(field.collectionId)?.name !== name ||
                field.name === "user"
              )
                continue;
              this.connection
                .prepare(
                  `UPDATE ${identifier(entry.name)} SET ${identifier(field.name)}='' WHERE ${identifier(field.name)}=?`,
                )
                .run(record.id);
            }
        }
        this.connection
          .prepare(`DELETE FROM ${identifier(name)} WHERE id=?`)
          .run(record.id);
      }),
    );
  }
  settings() {
    const row = this.connection
      .prepare("SELECT value FROM monline_meta WHERE key=?")
      .get("settings");
    return row
      ? JSON.parse(row.value)
      : {
          smtp: {
            enabled: false,
            host: "",
            port: 587,
            username: "",
            password: "",
            tls: true,
            authMethod: "PLAIN",
            localName: "",
          },
          meta: { senderAddress: "", senderName: "Monline" },
        };
  }
  cleanupFiles(onlyRecords) {
    let deleted = 0;
    for (const entry of schema) {
      const fields = entry.fields.filter((field) => field.type === "file");
      const selected = onlyRecords?.get(entry.name);
      if (!fields.length || (onlyRecords && !selected?.size)) continue;
      const root = path.join(this.directory, "storage", entry.name);
      if (!fs.existsSync(root)) continue;
      for (const folder of fs.readdirSync(root, { withFileTypes: true })) {
        if (!folder.isDirectory() || !/^[a-z0-9]{15}$/.test(folder.name))
          continue;
        if (selected && !selected.has(folder.name)) continue;
        let record = null;
        try {
          record = this.findRecordById(entry.name, folder.name);
        } catch {}
        const referenced = new Set(
          fields.map((field) => record?.getString(field.name)).filter(Boolean),
        );
        for (const file of fs.readdirSync(path.join(root, folder.name), {
          withFileTypes: true,
        })) {
          if (!file.isFile() || referenced.has(file.name)) continue;
          fs.unlinkSync(path.join(root, folder.name, file.name));
          deleted++;
        }
      }
    }
    return deleted;
  }
  newMailClient(smtpOverride) {
    return {
      send: async (message) => {
        const smtp = smtpOverride || this.settings().smtp;
        if (!smtp.enabled) throw new BadRequestError("SMTP is not configured");
        const transport = require("nodemailer").createTransport({
          host: smtp.host,
          port: smtp.port,
          secure: smtp.port === 465 && smtp.tls,
          requireTLS: smtp.tls && smtp.port !== 465,
          name: smtp.localName || undefined,
          connectionTimeout: 10000,
          greetingTimeout: 10000,
          socketTimeout: 20000,
          authMethod: smtp.authMethod || undefined,
          auth: smtp.username
            ? { user: smtp.username, pass: smtp.password }
            : undefined,
        });
        try {
          await transport.sendMail(message);
        } finally {
          transport.close();
        }
      },
    };
  }
  db() {
    return {
      newQuery: (query) => {
        let params = {};
        const sql = query
          .replace(/\{\{(\w+)\}\}|\[\[(\w+)\]\]/g, (_, a, b) =>
            identifier(a || b),
          )
          .replace(/\{:(\w+)\}/g, ":$1");
        const handle = {
          bind: (values) => {
            params = values;
            return handle;
          },
          execute: () => this.connection.prepare(sql).run(params),
        };
        return handle;
      },
    };
  }
  async backup(target) {
    await backup(this.connection, target);
  }
}
module.exports = { Repository, DataRecord, schema, newId, identifier };
