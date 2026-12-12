const { DataRecord, schema } = require("../../storage.cjs");
const { ForbiddenError, HttpError } = require("../../errors.cjs");

const identity = new Set([
  "id", "email", "password", "name", "created", "verified", "disabled", "oidc_subject",
  "totp_secret", "totp_enabled", "totp_configured", "totp_backup_codes",
]);
const first = ["payment_records", "subscriptions", "finance_statement_links", "payment_methods"];
const ownerField = (name) => name === "notification_log" ? "user_id" : "user";
const collections = [
  ...first.map((name) => schema.find((entry) => entry.name === name)),
  ...schema.filter((entry) => !first.includes(entry.name) && entry.fields.some((field) => field.name === ownerField(entry.name))),
];

function detachSharing(tx, user, email) {
  const hasUser = (ids) => Array.isArray(ids) && ids.includes(user);
  const withoutUser = (ids) => Array.isArray(ids) ? ids.filter((id) => id !== user) : [];
  const updateSharing = tx.connection.prepare("UPDATE subscriptions SET sharing=? WHERE id=?");
  for (const sub of tx.findRecordsByFilter("subscriptions", "sharing != null")) {
    const sharing = sub.get("sharing");
    if (!sharing || typeof sharing !== "object") continue;
    if (!hasUser(sharing.users) && !hasUser(sharing.pendingUsers) &&
        !Object.hasOwn(sharing.userPermissions || {}, user)) continue;
    const userPermissions = { ...sharing.userPermissions };
    delete userPermissions[user];
    updateSharing.run(JSON.stringify({ ...sharing, userPermissions, users: withoutUser(sharing.users),
      pendingUsers: withoutUser(sharing.pendingUsers) }), sub.id);
  }
  const updateGroup = tx.connection.prepare("UPDATE sharing_groups SET members=?, pending_members=? WHERE id=?");
  for (const group of tx.findRecordsByFilter("sharing_groups")) {
    const members = group.get("members");
    const pending = group.get("pending_members");
    if (hasUser(members) || hasUser(pending))
      updateGroup.run(JSON.stringify(withoutUser(members)), JSON.stringify(withoutUser(pending)), group.id);
  }
  const updateContact = tx.connection.prepare("UPDATE household SET account='', account_approval=NULL WHERE id=?");
  const normalizedEmail = email.trim().toLowerCase();
  for (const contact of tx.findRecordsByFilter("household")) {
    const approval = contact.get("account_approval");
    if (contact.getString("account") === user || approval?.account_id === user ||
        (typeof approval?.email === "string" && approval.email.toLowerCase() === normalizedEmail))
      updateContact.run(contact.id);
  }
}

function resetAccount(repository, user, verifiedPassword) {
  const cleanupKey = `account-reset-files:${user}`;
  const files = repository.runInTransaction((tx) => {
    const account = tx.findRecordById("users", user);
    if (account.getString("password") !== verifiedPassword)
      throw new ForbiddenError("account_data_password_invalid");
    if (tx.databaseOperation) throw new HttpError(409, "account_data_clear_busy");
    try {
      tx.clearSpreadsheetExports?.(user);
      tx.clearUtilityPdfImports?.(user);
    }
    catch (error) {
      if (["spreadsheet_schedule_busy", "utility_import_busy"].includes(error.message))
        throw new HttpError(409, "account_data_clear_busy");
      throw error;
    }

    const previous = tx.connection.prepare("SELECT value FROM monline_meta WHERE key=?").get(cleanupKey);
    const fileOwners = new Map((previous ? JSON.parse(previous.value) : []).map(([name, ids]) => [name, new Set(ids)]));
    fileOwners.set("users", new Set([user]));
    // A card row cannot be deleted while other ledger rows still point to it.
    tx.connection.prepare("UPDATE finance_rows SET payment_card='' WHERE user=?").run(user);
    for (const { name, fields } of collections) {
      const owned = tx.findRecordsByFilter(name, `${ownerField(name)} = {:user}`, "", 0, 0, { user });
      if (owned.length && fields.some((field) => field.type === "file")) {
        const ids = fileOwners.get(name) || new Set();
        for (const record of owned) ids.add(record.id);
        fileOwners.set(name, ids);
      }
      for (const record of owned) tx.delete(record);
    }
    detachSharing(tx, user, account.getString("email"));

    const defaults = new DataRecord(account.collection());
    for (const field of account.collection().fields) {
      if (!identity.has(field.name) && field.type !== "autodate") account.set(field.name, defaults.get(field.name));
    }
    tx.save(account);
    tx.connection.prepare("DELETE FROM monline_sessions WHERE user_id=?").run(user);
    tx.connection.prepare("INSERT OR REPLACE INTO monline_meta (key,value) VALUES (?,?)")
      .run(cleanupKey, JSON.stringify([...fileOwners].map(([name, ids]) => [name, [...ids]])));
    return fileOwners;
  });

  try {
    repository.cleanupFiles(files);
    repository.connection.prepare("DELETE FROM monline_meta WHERE key=?").run(cleanupKey);
    return { cleared: true, files_pending: false };
  } catch (error) {
    console.error("[Monline] Account reset file cleanup failed:", error.code || "unknown");
    return { cleared: true, files_pending: true };
  }
}

module.exports = { resetAccount };
