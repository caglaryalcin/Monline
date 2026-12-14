const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const { BadRequestError, ForbiddenError, HttpError } = require("./errors.cjs");
const { DataRecord } = require("./storage.cjs");
const { cronAdd, onRecordDelete } = require("./runtime.cjs");
const { probeSmb, validateSmbConfig } = require("./smb-export.cjs");
const { transferSecrets } = require("./transfer-secrets.cjs");
const { withSmbPdfs } = require("./smb-pdf-source.cjs");
const { extractPdf } = require("./utility-pdf-reader.cjs");
const { validate } = require("./domain/lib/pure/utility-bills.js");

const prefix = "utility-pdf-schedule:";
const historyRoot = "utility-pdf-history:";
const endpoint = "/api/utility-pdf-import";
const day = 24 * 60 * 60 * 1000;
const defaultScanTime = "09:00";
const scanTimeZone = process.env.TZ || "Europe/Istanbul";
const scanClock = new Intl.DateTimeFormat("en", {
  timeZone: scanTimeZone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const digest = (value) =>
  crypto.createHash("sha256").update(value).digest("hex");
const validScanTime = (value) =>
  typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);

function scanWallTime(instant) {
  const { year, month, day, hour, minute } = Object.fromEntries(
    scanClock
      .formatToParts(instant)
      .map(({ type, value }) => [type, Number(value)]),
  );
  return Date.UTC(year, month - 1, day, hour, minute);
}

function nextDailyScan(scanTime, now = Date.now()) {
  const [hour, minute] = scanTime.split(":").map(Number);
  const target = new Date(scanWallTime(now));
  target.setUTCHours(hour, minute, 0, 0);
  const toInstant = (wallTime) => {
    const candidates = [wallTime - day, wallTime + day].map(
      (nearby) => wallTime - (scanWallTime(nearby) - nearby),
    );
    const matches = candidates.filter(
      (instant) => scanWallTime(instant) === wallTime,
    );
    // Run once when a clock time repeats, and use the later time if the clock skips it.
    return matches.length ? Math.min(...matches) : Math.max(...candidates);
  };
  const today = toInstant(target.getTime());
  return new Date(
    today > now ? today : toInstant(target.getTime() + day),
  ).toISOString();
}

const defaultJob = () => ({
  enabled: false,
  scan_time: defaultScanTime,
  sources: [],
  next_run: null,
  last_run: null,
  last_error: "",
  result: null,
});
const validKinds = new Set(["electricity", "gas", "water"]);

function registerUtilityPdfImports(app, repository, auth) {
  const active = new Map();
  const testing = new Set();
  const { seal, unseal, migrateSecret } = transferSecrets(
    repository,
    "utility-pdf-smb-key",
  );
  repository.utilityPdfImportsActive = active;
  const read = (key) => {
    const row = repository.connection
      .prepare("SELECT value FROM monline_meta WHERE key=?")
      .get(key);
    return row ? JSON.parse(row.value) : null;
  };
  const write = (key, value) =>
    repository.connection
      .prepare(
        "INSERT INTO monline_meta (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      )
      .run(key, JSON.stringify(value));
  const stateKey = (owner) => prefix + owner;
  const historyPrefix = (owner) => `${historyRoot}${owner}:`;
  const connectionKey = (owner) => `${historyPrefix(owner)}smb`;
  function migrateConnection(owner, value) {
    const key = connectionKey(owner);
    const connection = migrateSecret(
      key,
      value,
      "username",
      "username_encrypted",
    );
    if (!Object.hasOwn(connection, "folder")) return connection;

    return repository.runInTransaction(() => {
      const { folder, ...updated } = connection;
      const saved = read(stateKey(owner));
      if (folder && saved?.sources?.length) {
        const sources = saved.sources.map((source) => ({
          ...source,
          folder: [folder, source.folder].filter(Boolean).join("/"),
        }));
        write(stateKey(owner), { ...saved, sources });
      } else if (folder) {
        updated.folder_suggestion = folder;
      }
      write(key, updated);
      return updated;
    });
  }
  for (const { key, value } of repository.connection
    .prepare("SELECT key,value FROM monline_meta WHERE key LIKE ?")
    .all(`${historyRoot}%:smb`)) {
    migrateConnection(
      key.slice(historyRoot.length, -":smb".length),
      JSON.parse(value),
    );
  }
  const savedConnection = (owner) => {
    const key = connectionKey(owner);
    const value = read(key);
    return value
      ? migrateConnection(owner, value)
      : {
          host: "",
          share: "",
          username_encrypted: "",
          domain: "",
          password: "",
        };
  };
  const smbConfigured = (owner) => {
    const { password, username_encrypted } = savedConnection(owner);
    return !!(password && username_encrypted);
  };
  const smbConfig = (owner, folder = "") => {
    const { host, share, domain, username_encrypted, password } =
      savedConnection(owner);
    return {
      host,
      share,
      domain,
      folder,
      username: username_encrypted ? unseal(username_encrypted) : "",
      password: password ? unseal(password) : "",
    };
  };
  const invoiceKey = (owner, identity) =>
    identity && `${historyPrefix(owner)}invoice:${digest(identity)}`;
  const job = (owner, saved = read(stateKey(owner))) => {
    if (!saved) return defaultJob();
    if (validScanTime(saved.scan_time)) return saved;
    const migrated = {
      ...saved,
      scan_time: defaultScanTime,
      next_run:
        saved.enabled && smbConfigured(owner)
          ? nextDailyScan(defaultScanTime)
          : null,
    };
    write(stateKey(owner), migrated);
    return migrated;
  };
  const status = (owner) => {
    const { password, username_encrypted, folder_suggestion, ...connection } =
      savedConnection(owner);
    const value = job(owner);
    const configured = !!(password && username_encrypted);
    return {
      ...value,
      time_zone: scanTimeZone,
      folder_suggestion: folder_suggestion ?? "",
      next_run: configured ? value.next_run : null,
      connection: {
        ...connection,
        username_configured: !!username_encrypted,
        password_configured: !!password,
      },
      configured,
      running: active.has(owner),
      progress: active.get(owner) ?? null,
    };
  };
  const unavailable = (owner) => {
    if (active.has(owner) || testing.has(owner) || repository.databaseOperation)
      throw new HttpError(409, "utility_import_busy");
  };
  const available = () => {
    if (repository.databaseOperation) throw new Error("utility_import_busy");
  };

  function sourcesFrom(input) {
    if (!Array.isArray(input) || input.length > 60)
      throw new BadRequestError("utility_import_config_invalid");
    const names = new Set();
    return input.map((source) => {
      if (
        typeof source?.folder !== "string" ||
        typeof source.name !== "string" ||
        !source.name.trim() ||
        source.name.trim().length > 120 ||
        !validKinds.has(source.kind)
      )
        throw new BadRequestError("utility_import_config_invalid");
      const folder = source.folder
        .trim()
        .replace(/\\/g, "/")
        .split("/")
        .filter(Boolean)
        .join("/");
      if (
        folder.length > 1024 ||
        folder
          .split("/")
          .some(
            (part) =>
              part === "." ||
              part === ".." ||
              /[\\/:*?"<>|;\x00-\x1f]|[. ]$/.test(part),
          ) ||
        names.has(folder.toLowerCase())
      )
        throw new BadRequestError("utility_import_config_invalid");
      names.add(folder.toLowerCase());
      return { folder, name: source.name.trim(), kind: source.kind };
    });
  }

  const findBill = (db, owner, hash) =>
    db.findRecordsByFilter(
      "utility_bills",
      "user = {:user} && file_hash = {:hash}",
      "",
      1,
      0,
      { user: owner, hash },
    )[0];

  const hashKey = (owner, hash) => `${historyPrefix(owner)}hash:${hash}`;
  const verifiedKey = (owner, hash) =>
    `${historyPrefix(owner)}verified:${hash}`;
  const findImportedBill = (db, owner, hash, entry) =>
    findBill(db, owner, hash) ||
    (entry?.file_hash && entry.file_hash !== hash
      ? findBill(db, owner, entry.file_hash)
      : undefined);
  const existingOutcome = (bill, hash) =>
    bill.getString("file_hash") === hash ? "unchanged" : "skipped";
  const needsGasEnergy = (source, bill, hash) =>
    source.kind === "gas" &&
    bill?.getString("kind") === "gas" &&
    bill.getString("file_hash") === hash &&
    bill.get("gas_energy_kwh") == null;

  function saveBill(owner, hash, source, fields) {
    let values;
    if (fields.kind && fields.kind !== source.kind)
      throw new Error("utility_import_kind_mismatch");
    if (!fields.kind) throw new Error("utility_import_needs_review");
    try {
      values = validate({
        ...fields,
        name: source.name,
        kind: source.kind,
        file_hash: hash,
        electricity_tiers: fields.tiers,
      });
    } catch {
      throw new Error("utility_import_needs_review");
    }
    available();
    return repository.runInTransaction((tx) => {
      const key = hashKey(owner, hash);
      const entry = read(key);
      const duplicate = findImportedBill(tx, owner, hash, entry);
      const identityKey = invoiceKey(owner, fields.invoiceIdentity);
      const seen = identityKey && read(identityKey);
      const previous = seen?.file_hash && findBill(tx, owner, seen.file_hash);
      if (
        !duplicate &&
        previous &&
        (seen.amount !== values.amount ||
          seen.usage !== values.usage ||
          seen.month !== values.month ||
          seen.currency !== values.currency)
      )
        throw new Error("utility_import_invoice_changed");
      const existing = duplicate || previous;
      if (!existing) {
        const record = new DataRecord(
          tx.findCollectionByNameOrId("utility_bills"),
        );
        record.set("user", owner);
        for (const [field, value] of Object.entries(values))
          record.set(field, value);
        tx.save(record);
      }
      const savedHash = existing ? existing.getString("file_hash") : hash;
      if (identityKey && !previous)
        write(identityKey, {
          file_hash: savedHash,
          month: values.month,
          usage: values.usage,
          amount: values.amount,
          currency: values.currency,
        });
      write(key, { file_hash: savedHash });
      return existing ? "skipped" : "imported";
    });
  }

  const errorCode = (error) =>
    /^(utility_import_|spreadsheet_schedule_smb_)/.test(error.message ?? "")
      ? error.message
      : "utility_import_failed";

  function configuredJob(owner) {
    unavailable(owner);
    if (!smbConfigured(owner))
      throw new BadRequestError("utility_import_smb_missing");
    const value = job(owner);
    if (!value.sources.length)
      throw new BadRequestError("utility_import_config_invalid");
    return value;
  }

  async function run(user, value = configuredJob(user.id)) {
    const owner = user.id;
    const progress = {
      folders_completed: 0,
      folders_total: value.sources.length,
      files_processed: 0,
      files_total: null,
    };
    active.set(owner, progress);
    value.last_run = new Date().toISOString();
    const result = {
      imported: 0,
      skipped: 0,
      reviewed: 0,
      folders: [],
      issues: [],
    };
    const history = historyPrefix(owner);
    const report = (source, file, error) => {
      result.reviewed++;
      if (result.issues.length < 30)
        result.issues.push({ file, name: source.name, code: errorCode(error) });
    };
    try {
      const base = validateSmbConfig(smbConfig(owner));
      for (const source of value.sources) {
        progress.files_processed = 0;
        progress.files_total = null;
        try {
          const config = validateSmbConfig({
            ...base,
            folder: source.folder,
          });
          const folderKey = `${history}folder:${digest(JSON.stringify([base.host.toLowerCase(), base.share.toLowerCase(), config.folder.toLowerCase()]))}`;
          await withSmbPdfs(config, async (files, fetch) => {
            progress.files_total = files.length;
            const summary = {
              share: config.share,
              folder: config.folder,
              found: files.length,
              imported: 0,
              unchanged: 0,
              skipped: 0,
              reviewed: 0,
            };
            const countOutcome = (outcome) => {
              summary[outcome]++;
              if (outcome !== "unchanged") result[outcome]++;
            };
            result.folders.push(summary);
            for (const [index, file] of files.entries()) {
              progress.files_processed = index;
              const fingerprint = `${history}file:${digest(JSON.stringify([folderKey, file.name, file.size, file.modified]))}`;
              const cached = read(fingerprint);
              const cachedBill =
                cached?.hash &&
                findImportedBill(
                  repository,
                  owner,
                  cached.hash,
                  read(hashKey(owner, cached.hash)),
                );
              if (
                cachedBill &&
                (cached.gasEnergyChecked || !needsGasEnergy(source, cachedBill, cached.hash))
              ) {
                countOutcome(existingOutcome(cachedBill, cached.hash));
                continue;
              }
              try {
                await fetch(file, async (filename, directory) => {
                  const bytes = await fs.readFile(filename);
                  const hash = digest(bytes);
                  const key = hashKey(owner, hash);
                  available();
                  let existing = findImportedBill(repository, owner, hash, read(key));
                  let verified = read(verifiedKey(owner, hash));
                  let extracted;
                  let gasEnergyChecked = cached?.hash === hash && cached.gasEnergyChecked === true;
                  if (
                    !gasEnergyChecked &&
                    (needsGasEnergy(source, existing, hash) ||
                      (source.kind === "gas" &&
                        !existing &&
                        verified?.kind === "gas" &&
                        verified.gas_energy_kwh == null))
                  ) {
                    extracted = await extractPdf(filename, directory, bytes).catch(() => undefined);
                    available();
                    gasEnergyChecked = !!extracted;
                    // Saved bills can change while the PDF is being read.
                    existing = findImportedBill(repository, owner, hash, read(key));
                    verified = read(verifiedKey(owner, hash));
                    if (extracted?.kind === "gas" && extracted.gas_energy_kwh !== undefined) {
                      if (needsGasEnergy(source, existing, hash)) {
                        existing.set("gas_energy_kwh", extracted.gas_energy_kwh);
                        repository.save(existing);
                      }
                      if (verified?.kind === "gas" && verified.gas_energy_kwh == null) {
                        verified = { ...verified, gas_energy_kwh: extracted.gas_energy_kwh };
                        write(verifiedKey(owner, hash), verified);
                      }
                    }
                  }
                  let outcome;
                  if (existing) {
                    outcome = existingOutcome(existing, hash);
                    write(key, { file_hash: existing.getString("file_hash") });
                  } else {
                    const reviewed = verified?.kind === source.kind;
                    const fields = reviewed
                      ? verified
                      : extracted ?? (await extractPdf(filename, directory, bytes));
                    if (!reviewed && source.kind === "gas") gasEnergyChecked = true;
                    outcome = saveBill(owner, hash, source, fields);
                  }
                  write(fingerprint, { hash, ...(gasEnergyChecked ? { gasEnergyChecked } : {}) });
                  countOutcome(outcome);
                });
              } catch (error) {
                if (repository.databaseOperation) throw error;
                summary.reviewed++;
                report(source, file.name, error);
              }
            }
            progress.files_processed = files.length;
          });
        } catch (error) {
          if (repository.databaseOperation) throw error;
          report(source, "", error);
        } finally {
          progress.folders_completed++;
        }
      }
      value.last_error = "";
    } catch (error) {
      value.last_error = errorCode(error);
    } finally {
      value.result = result;
      value.next_run = value.enabled ? nextDailyScan(value.scan_time) : null;
      try {
        if (!repository.databaseOperation) write(stateKey(owner), value);
      } finally {
        active.delete(owner);
      }
    }
    return status(owner);
  }

  const route = (method, url, handler) =>
    app[method](url, async (req, res, next) => {
      try {
        const user = auth.requireUser(req);
        if (!auth.isAdmin(user) || user.getBool("disabled"))
          throw new ForbiddenError("admin_config_required");
        res.json(await handler(user, req.body));
      } catch (error) {
        next(error);
      }
    });
  route("get", endpoint, (user) => status(user.id));
  route("put", `${endpoint}/connection`, (user, input) => {
    const owner = user.id;
    unavailable(owner);
    const fields = ["host", "share", "username", "domain"];
    if (
      fields.some((field) => typeof input?.[field] !== "string") ||
      typeof input?.password !== "string"
    )
      throw new BadRequestError("spreadsheet_schedule_smb_invalid");

    let connection;
    const previous = savedConnection(owner);
    try {
      const values = Object.fromEntries(
        fields.map((field) => [field, input[field].trim()]),
      );
      const password =
        input.password || (previous.password ? unseal(previous.password) : "");
      const username =
        values.username ||
        (previous.username_encrypted
          ? unseal(previous.username_encrypted)
          : "");
      connection = validateSmbConfig({
        ...values,
        folder: "",
        username,
        password,
      });
    } catch {
      throw new BadRequestError("spreadsheet_schedule_smb_invalid");
    }

    repository.runInTransaction(() => {
      const { host, share, domain, username, password } = connection;
      write(connectionKey(owner), {
        host,
        share,
        domain,
        ...(previous.folder_suggestion &&
        previous.host.toLowerCase() === host.toLowerCase() &&
        previous.share.toLowerCase() === share.toLowerCase()
          ? { folder_suggestion: previous.folder_suggestion }
          : {}),
        username_encrypted: seal(username),
        password: seal(password),
      });
      const value = job(owner);
      if (value.enabled || value.last_error) {
        write(stateKey(owner), {
          ...value,
          last_error: "",
          next_run: value.enabled ? nextDailyScan(value.scan_time) : null,
        });
      }
    });
    return status(owner);
  });
  route("post", `${endpoint}/connection/probe`, async (user) => {
    const owner = user.id;
    unavailable(owner);
    if (!smbConfigured(owner))
      throw new BadRequestError("utility_import_smb_missing");
    testing.add(owner);
    try {
      const folder =
        job(owner).sources[0]?.folder ??
        savedConnection(owner).folder_suggestion;
      await probeSmb(smbConfig(owner, folder));
      return { ok: true };
    } catch (error) {
      throw new BadRequestError(errorCode(error));
    } finally {
      testing.delete(owner);
    }
  });
  function saveSettings(owner, input, requireSource = false) {
    unavailable(owner);
    if (typeof input?.enabled !== "boolean")
      throw new BadRequestError("utility_import_config_invalid");
    const sources = sourcesFrom(input.sources);
    if ((requireSource || input.enabled) && !sources.length)
      throw new BadRequestError("utility_import_config_invalid");
    const configured = smbConfigured(owner);
    const previous = job(owner);
    const scan_time =
      input.scan_time === undefined ? previous.scan_time : input.scan_time;
    if (!validScanTime(scan_time))
      throw new BadRequestError("utility_import_time_invalid");
    const next_run =
      input.enabled && configured
        ? previous.enabled &&
          previous.scan_time === scan_time &&
          previous.next_run
          ? previous.next_run
          : nextDailyScan(scan_time)
        : null;
    const value = {
      ...previous,
      enabled: input.enabled,
      scan_time,
      sources,
      next_run,
    };
    write(stateKey(owner), value);
    return value;
  }

  route("put", endpoint, (user, input) => {
    saveSettings(user.id, input);
    return status(user.id);
  });
  route("post", `${endpoint}/run`, (user, input) => {
    if (!smbConfigured(user.id))
      throw new BadRequestError("utility_import_smb_missing");
    const value =
      input?.settings === undefined
        ? configuredJob(user.id)
        : saveSettings(user.id, input.settings, true);
    void run(user, value).catch(() =>
      console.error("[Monline] Could not finish the PDF import job"),
    );
    return status(user.id);
  });

  repository.clearUtilityPdfImports = (owner) => {
    unavailable(owner);
    repository.connection
      .prepare("DELETE FROM monline_meta WHERE key = ? OR instr(key, ?) = 1")
      .run(stateKey(owner), historyPrefix(owner));
  };
  repository.rememberVerifiedUtilityPdf = (record) => {
    write(
      verifiedKey(record.getString("user"), record.getString("file_hash")),
      {
        kind: record.getString("kind"),
        month: record.getString("month"),
        usage: record.get("usage"),
        amount: record.get("amount"),
        currency: record.getString("currency"),
        tiers: record.get("electricity_tiers"),
        water_unit_price: record.get("water_unit_price"),
        gas_unit_price: record.get("gas_unit_price"),
        gas_energy_kwh: record.get("gas_energy_kwh"),
      },
    );
  };
  onRecordDelete((event) => {
    unavailable(event.record.id);
    event.next();
    repository.clearUtilityPdfImports(event.record.id);
  }, "users");

  cronAdd("utilityPdfImports", "* * * * *", async () => {
    if (repository.databaseOperation) return;
    const due = repository.connection
      .prepare("SELECT key,value FROM monline_meta WHERE key LIKE ?")
      .all(prefix + "%");
    for (const { key, value } of due) {
      const owner = key.slice(prefix.length);
      const saved = job(owner, JSON.parse(value));
      if (
        !saved.enabled ||
        !saved.next_run ||
        new Date(saved.next_run).getTime() > Date.now() ||
        active.has(owner) ||
        testing.has(owner) ||
        !smbConfigured(owner)
      )
        continue;
      try {
        const user = repository.findRecordById("users", owner);
        if (auth.isAdmin(user) && !user.getBool("disabled")) await run(user);
      } catch (error) {
        if (!repository.databaseOperation && !active.has(owner))
          write(key, {
            ...saved,
            last_error: errorCode(error),
            next_run: nextDailyScan(saved.scan_time),
          });
      }
    }
  });
}

module.exports = { registerUtilityPdfImports };
