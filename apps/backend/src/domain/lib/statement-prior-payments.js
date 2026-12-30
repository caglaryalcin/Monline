const { createHash } = require("node:crypto");

function chargeFingerprint(bank, row) {
  const merchant = String(row.merchant || "")
    .normalize("NFKD")
    .replace(/ı/g, "i")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  const hash = createHash("sha256")
    .update(JSON.stringify([bank, row.date, row.currency, row.amount, merchant]))
    .digest("hex");
  return `[monline-charge:${hash}]`;
}

const origin = /^\[monline-statement:([a-f0-9]{64}):([\w-]{1,60})\]$/;
const charge = /^\[monline-charge:[a-f0-9]{64}\]$/;
const noteOrigins = (payment) =>
  (payment.notes || "").match(/\[monline-statement:[a-f0-9]{64}:[\w-]{1,60}\]/g) || [];

function documentSources(payment, fileHash) {
  let sources;
  try {
    sources = typeof payment.statement_sources === "string"
      ? JSON.parse(payment.statement_sources)
      : payment.statement_sources;
  } catch {
    sources = null;
  }
  const markers = Array.isArray(sources) ? sources : [];
  const ids = new Map();
  let shared = false;
  // Ordinary imports append origin/charge pairs. A repeated charge can lose
  // its second hash to deduplication. Memberships and aliases can lack it too.
  for (const [index, marker] of markers.entries()) {
    const match = typeof marker === "string" && origin.exec(marker);
    if (!match) continue;
    if (match[1] !== fileHash) {
      shared = true;
      continue;
    }
    const next = markers[index + 1];
    ids.set(match[2], typeof next === "string" && charge.test(next) ? next : null);
  }
  for (const marker of noteOrigins(payment)) {
    const [, hash, id] = origin.exec(marker);
    if (hash !== fileHash) shared = true;
    else if (!ids.has(id)) ids.set(id, null);
  }
  // Never guess which document or source row an unpaired hash belongs to.
  return { ids, recoverable: !shared && ![...ids.values()].includes(null) };
}

function priorStatementPayments(tx, owner, fileHash, rows = null, bank = "") {
  if (!owner || !/^[a-f0-9]{64}$/.test(fileHash)) return [];
  const prefix = `[monline-statement:${fileHash}:`;
  const payments = tx.connection.prepare(`
    SELECT p.id, p.statement_sources, p.notes, p.due_date, p.amount, p.paid_at,
      p.name, p.brand_name, s.name AS subscription_name, c.code AS currency_code
    FROM payment_records p
    LEFT JOIN subscriptions s ON s.id=p.subscription_id AND s.user=p.user
    LEFT JOIN currencies c ON c.id=COALESCE(NULLIF(p.currency,''),s.currency) AND c.user=p.user
    WHERE p.user=? AND (instr(p.statement_sources,?)>0 OR instr(p.notes,?)>0)
    ORDER BY p.due_date, p.id
  `).all(owner, prefix, prefix);
  if (!payments.length) return [];
  return matchRows(payments, fileHash, rows, bank).map(({ payment, matches }) => ({
    payment_id: payment.id,
    transaction_ids: [...matches.keys()],
    name: payment.subscription_name || payment.name || payment.brand_name || "",
    date: payment.due_date.slice(0, 10),
    amount: payment.amount,
    currency: payment.currency_code || "",
    paid: !!payment.paid_at,
  }));
}

function matchRows(payments, fileHash, rows, bank) {
  const charges = Array.isArray(rows) ? rows.filter((row) => row.kind === "charge") : [];
  const byId = new Map(charges.map((row) => [row.id, row]));

  const results = [];
  const claimed = new Set();
  const recoveries = new Map();
  for (const payment of payments) {
    const { ids, recoverable } = documentSources(payment, fileHash);
    if (!ids.size) continue;
    const matches = new Map();
    for (const [id, key] of ids) {
      const exact = rows === null ||
        (byId.has(id) && (!key || !bank || key === chargeFingerprint(bank, byId.get(id))));
      if (exact) {
        matches.set(id, id);
        claimed.add(id);
      }
      if (key && bank) {
        recoveries.set(key, !exact && recoverable && !recoveries.has(key) ? { matches, id } : null);
      }
    }
    results.push({ payment, matches });
  }

  // Recover a shifted parser ID only for one unclaimed row and one original
  // source. Calendar amounts can be edited or combined, so never infer from them.
  const byCharge = new Map();
  if ([...recoveries.values()].some(Boolean)) {
    for (const row of charges) {
      const key = chargeFingerprint(bank, row);
      byCharge.set(key, byCharge.has(key) ? null : row.id);
    }
  }
  for (const [key, recovery] of recoveries) {
    const id = byCharge.get(key);
    if (recovery && id && !claimed.has(id)) recovery.matches.set(id, recovery.id);
  }
  return results.filter(({ matches }) => matches.size);
}

// A paid subscription can retain an estimate when matched to a later bill.
// Only use the charge as the displayed amount for a verified one-to-one match.
function linkedAmountResolver(data, created) {
  const currencies = new Map((data.currencies || []).map((item) => [item.id, item.code]));
  const subscriptions = new Map((data.subscriptions || []).map((item) => [item.id, item]));
  const referenced = new Set(created);
  for (const entry of data.finance_entries || []) {
    if (entry.source_payment) referenced.add(entry.source_payment);
  }
  const reviewed = new Set();
  for (const match of data.budget_matches || []) {
    if (match.target_type === "payment_records") referenced.add(match.target_id);
    reviewed.add(`${match.statement_id}:${match.transaction_id}`);
  }
  return (statement, row, payment, key) => {
    if (!row || !payment.paid_at || payment.proof || referenced.has(payment.id) ||
        !Number.isFinite(payment.amount) || payment.amount <= 0 || !(row.amount > 0) ||
        Math.round(payment.amount * 100) === Math.round(row.amount * 100) ||
        row.date !== payment.due_date?.slice(0, 10) || reviewed.has(`${statement.id}:${row.id}`))
      return false;
    const sub = subscriptions.get(payment.subscription_id);
    const markers = payment.statement_sources;
    return sub && sub.record_type !== "credit" &&
      currencies.get(payment.currency || sub.currency) === row.currency &&
      markers?.length === 2 && markers[0] === key &&
      markers[1] === chargeFingerprint(statement.bank, row);
  };
}

// Resolve the original source key for calendar and budget views as well as the
// import dialog. These are owner-scoped exports, never persisted payment edits.
function projectStatementSources(data, created = new Set()) {
  const documents = new Map(data.bank_statements.map((statement) => [
    statement.file_hash, { statement, payments: new Set(), links: new Map() },
  ]));
  const useStatementAmount = linkedAmountResolver(data, created);
  for (const payment of data.payment_records) {
    const sources = Array.isArray(payment.statement_sources) ? payment.statement_sources : [];
    const legacy = noteOrigins(payment);
    if (legacy.length) payment.statement_sources = [...new Set([...sources, ...legacy])];
    for (const marker of legacy.length ? payment.statement_sources : sources) {
      const match = typeof marker === "string" && origin.exec(marker);
      const doc = match && documents.get(match[1]);
      if (!doc) continue;
      doc.payments.add(payment);
      // A reused line number must not hide a different charge in the calendar.
      doc.links.set(match[2], { source_key: "" });
    }
  }
  for (const { statement, payments, links } of documents.values()) {
    if (!payments.size) continue;
    const hash = statement.file_hash;
    const matches = matchRows(payments, hash, statement.transactions, statement.bank);
    const rows = new Map((Array.isArray(statement.transactions) ? statement.transactions : [])
      .map((row) => [row.id, row]));
    for (const { payment, matches: ids } of matches) {
      for (const [current, original] of ids) {
        const link = {
          source_key: `[monline-statement:${hash}:${original}]`,
          payment_record_id: payment.id,
        };
        if (!links.get(current)?.payment_record_id &&
            useStatementAmount(statement, rows.get(current), payment, link.source_key)) {
          link.linked_payment_amount = payment.amount;
        }
        links.set(current, link);
      }
    }
    statement.paymentLinks = links;
  }
}

module.exports = { priorStatementPayments, chargeFingerprint, projectStatementSources };
