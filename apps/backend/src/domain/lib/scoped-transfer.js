const account = require("./account-backup.js");
const { security } = require("../../runtime.cjs");
const LOOKUPS = ["categories", "currencies", "payment_methods", "household"];
const SCOPES = {
  calendar: ["payment_records"],
  subscriptions: ["subscriptions", "subscription_history", "credit_cards"],
  installments: ["subscriptions", "subscription_history", "bank_statements", "credit_cards", "manual_card_debts"],
};
function collections(app, scope) {
  if (!Object.hasOwn(SCOPES, scope)) throw new Error("transfer_invalid_backup");
  const allowed = [...LOOKUPS, ...SCOPES[scope]];
  try { app.findCollectionByNameOrId("payment_accounts"); allowed.push("payment_accounts"); } catch (_) {}
  return allowed;
}
function exportScope(app, userId, scope) {
  const allowed = collections(app, scope);
  const backup = account.exportAccount(app, userId);
  const subscriptions = new Map(backup.data.subscriptions.map((sub) => [sub.id, sub]));
  if (scope === "installments") {
    const statementIds = new Set(require("./pure/spending.js").spendingData(backup.data, { trackingOnly: true }).installments.map((plan) => plan.statement_id));
    backup.data.bank_statements = backup.data.bank_statements.filter((statement) => statementIds.has(statement.id));
    for (const statement of backup.data.bank_statements) statement.credit_card = "";
    const selected = new Set(backup.data.subscriptions.filter((sub) => sub.record_type !== "credit" && sub.payment_limit > 1).map((sub) => sub.id));
    for (const id of selected) {
      const replacement = subscriptions.get(id)?.replacement_subscription;
      if (replacement && subscriptions.has(replacement)) selected.add(replacement);
    }
    backup.data.subscriptions = backup.data.subscriptions.filter((sub) => selected.has(sub.id));
    backup.data.subscription_history = backup.data.subscription_history.filter((event) => selected.has(event.subscription_id));
  }
  if (scope === "calendar") {
    const originalFiles = [...backup.files];
    for (const payment of backup.data.payment_records) {
      const sub = subscriptions.get(payment.subscription_id);
      for (const key of ["name", "brand_name", "currency", "category", "payment_method", "payment_account", "payer"])
        if (!payment[key] && sub?.[key]) payment[key] = sub[key];
      if (!payment.logo && sub?.logo) {
        const logo = originalFiles.find((file) => file.collection === "subscriptions" && file.recordId === sub.id && file.field === "logo");
        if (logo) {
          payment.logo = sub.logo;
          backup.files.push({ collection: "payment_records", recordId: payment.id, field: "logo", name: sub.logo,
            sourceCollection: "subscriptions", sourceRecordId: sub.id });
        }
      }
      payment.name ||= "Payment";
      payment.currency ||= backup.profile.main_currency || backup.data.currencies[0]?.id;
    }
  }
  if (scope !== "calendar")
    for (const sub of backup.data.subscriptions) {
      sub.calendar_history_recovery_passes = 2;
      sub.calendar_projection_hidden = false;
      sub.calendar_projection_from = "";
    }
  const source = scope === "calendar" ? backup.data.payment_records : backup.data.subscriptions;
  for (const [collection, field] of Object.entries({ categories: "category", currencies: "currency", payment_methods: "payment_method", payment_accounts: "payment_account", household: "payer", credit_cards: "credit_card" })) {
    if (!backup.data[collection]) continue;
    const ids = new Set(source.map((row) => row[field]).filter(Boolean));
    if (scope === "installments" && collection === "credit_cards")
      for (const debt of backup.data.manual_card_debts) if (debt.credit_card) ids.add(debt.credit_card);
    backup.data[collection] = backup.data[collection].filter((row) => ids.has(row.id));
  }
  const cycleIds = new Set(scope !== "calendar" ? source.map((row) => row.cycle) : []);
  backup.cycles = backup.cycles.filter((cycle) => cycleIds.has(cycle.id));
  for (const name of Object.keys(backup.data)) if (!allowed.includes(name)) backup.data[name] = [];
  for (const method of backup.data.payment_methods) delete method.finance_card;
  for (const card of backup.data.credit_cards) delete card.calendar_rules;
  backup.files = backup.files.filter((file) => allowed.includes(file.collection) && backup.data[file.collection].some((row) => row.id === file.recordId));
  backup.profile = { id: userId };
  return { format: "monline-scoped-backup", version: 1, scope, backup };
}
function importScope(app, userId, scope, input) {
  const allowed = collections(app, scope);
  if (!input || input.format !== "monline-scoped-backup" || input.version !== 1 || input.scope !== scope || !input.backup)
    throw new Error("transfer_invalid_backup");
  const backup = structuredClone(input.backup);
  if (!backup.data || typeof backup.data !== "object" || Array.isArray(backup.data) || !Array.isArray(backup.files) ||
      Object.entries(backup.data).some(([name, rows]) => !Array.isArray(rows) || (!allowed.includes(name) && rows.length)) ||
      backup.files.some((file) => !file || !allowed.includes(file.collection)))
    throw new Error("transfer_invalid_backup");
  return app.runInTransaction((tx) => {
    if (scope === "calendar") {
      for (const payment of backup.data.payment_records || []) {
        let linked;
        const sourceId = payment.subscription_id;
        if (sourceId) {
          const mappedId = security.sha256(userId + ":subscriptions:" + sourceId).slice(0, 15);
          for (const id of backup.accountId === userId ? [sourceId] : [sourceId, mappedId]) {
            try { linked = tx.findRecordById("subscriptions", id); } catch (_) {}
            if (linked?.getString("user") === userId) break;
          }
        }
        if (linked?.getString("user") !== userId) payment.subscription_id = "";
        if (!payment.subscription_id && (!payment.name || !payment.currency)) throw new Error("transfer_invalid_backup");
      }
    }
    if (scope !== "calendar")
      for (const sub of backup.data.subscriptions || []) {
        sub.calendar_history_recovery_passes = 2;
        sub.calendar_projection_hidden = false;
        sub.calendar_projection_from = "";
      }
    return account.importAccount(tx, userId, backup, false, {
      recoverHistory: false,
      scope,
    });
  });
}
module.exports = { exportScope, importScope };
