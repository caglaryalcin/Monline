const { createHash } = require("node:crypto");
const { BadRequestError, HttpError } = require("../../errors.cjs");
const { DataRecord } = require("../../storage.cjs");

const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const snapshot = (statement, payment) =>
  digest([statement.id, statement.getString("file_hash"), payment.publicExport()]);

// Only the importer can record creation. A source marker, an editable note or a
// matched payment can describe an existing payment and never authorizes deletion.
function recordCreatedPayment(tx, statement, payment) {
  tx.connection.prepare(`
    INSERT INTO monline_statement_payments (statement_id, payment_id, created_snapshot)
    VALUES (?, ?, ?)
  `).run(statement.id, payment.id, snapshot(statement, payment));
}

function recordLinkedPayment(tx, statement, payment) {
  tx.connection.prepare(`
    INSERT INTO monline_statement_payments (statement_id, payment_id)
    VALUES (?, ?) ON CONFLICT (statement_id, payment_id) DO NOTHING
  `).run(statement.id, payment.id);
}

function deletionPlan(tx, statement) {
  const owner = statement.getString("user");
  const prefix = `[monline-statement:${statement.getString("file_hash")}:`;
  const backfill = `[monline-statement-backfill:${statement.id}]`;
  const rows = tx.connection.prepare(`
    SELECT p.*, link.created_snapshot, s.name AS subscription_name, c.code AS currency_code
    FROM payment_records p
    LEFT JOIN monline_statement_payments link ON link.payment_id=p.id AND link.statement_id=?
    LEFT JOIN subscriptions s ON s.id=p.subscription_id AND s.user=p.user
    LEFT JOIN currencies c ON c.id=COALESCE(NULLIF(p.currency,''),s.currency) AND c.user=p.user
    WHERE p.user=? AND (link.payment_id IS NOT NULL OR instr(p.statement_sources,?)>0
      OR instr(p.notes,?)>0 OR instr(p.notes,?)>0)
    ORDER BY p.due_date, p.id
  `).all(statement.id, owner, prefix, prefix, backfill);

  // Keep the ledger and any other statement's reconciliation intact.
  const referenced = new Set(tx.connection.prepare(`
    SELECT source_payment AS id FROM finance_entries WHERE user=? AND source_payment!=''
    UNION SELECT target_id FROM budget_matches
      WHERE user=? AND target_type='payment_records' AND statement_id!=?
    UNION SELECT m.payment_id FROM monline_statement_payments m
      JOIN payment_records p ON p.id=m.payment_id WHERE p.user=? AND m.statement_id!=?
  `).all(owner, owner, statement.id, owner, statement.id).map((row) => row.id));

  const collection = tx.findCollectionByNameOrId("payment_records");
  const deletable = [];
  const unverified = [];
  const state = [];
  let kept = 0;
  for (const { created_snapshot, subscription_name, currency_code, ...row } of rows) {
    const payment = new DataRecord(collection, row);
    const current = snapshot(statement, payment);
    const sources = payment.get("statement_sources");
    const markers = [
      ...(Array.isArray(sources) ? sources.filter((value) => typeof value === "string") : []),
      ...(row.notes.match(/\[monline-statement:[a-f0-9]{64}:[\w-]{1,60}\]/g) || []),
    ];
    const linked = markers.some((marker) => marker.startsWith(prefix) && marker.endsWith("]"));
    const shared = markers.some((marker) => marker.startsWith("[monline-statement:") && !marker.startsWith(prefix));
    if (created_snapshot === null) {
      if (!linked && !row.notes.includes(backfill)) continue;
      unverified.push({
        id: row.id,
        name: subscription_name || row.name || row.brand_name,
        date: row.due_date.slice(0, 10),
        amount: row.amount,
        currency: currency_code || "",
        paid: !!row.paid_at,
      });
    } else if (created_snapshot === current && !shared && !referenced.has(row.id) &&
        !row.proof && !row.logo && (linked || row.notes === backfill)) {
      deletable.push(payment);
    } else {
      kept++;
    }
    state.push([row.id, current, created_snapshot, referenced.has(row.id)]);
  }
  return {
    payments: deletable,
    preview: {
      deletable: deletable.length,
      protected: kept,
      unverified: unverified.length,
      unverified_payments: unverified,
      token: digest([owner, statement.id, statement.getString("file_hash"), state]),
    },
  };
}

function previewStatementDeletion(tx, statement) {
  return deletionPlan(tx, statement).preview;
}

// Recompute inside the same transaction as the deletes. Never trust payment
// IDs or counts supplied by the browser.
function deleteStatement(tx, statement, body) {
  if (body?.confirmed !== true || typeof body.delete_payments !== "boolean" ||
      typeof body.token !== "string" || !body.token)
    throw new BadRequestError("confirmation_required");
  const { payments, preview } = deletionPlan(tx, statement);
  if (preview.token !== body.token) throw new HttpError(409, "statement_delete_changed");
  if (body.delete_payments) {
    for (const payment of payments) tx.delete(payment);
  }
  tx.delete(statement);
  return {
    deleted: 1,
    payments_deleted: body.delete_payments ? payments.length : 0,
    payments_kept: preview.protected + preview.unverified + (body.delete_payments ? 0 : payments.length),
  };
}

module.exports = { recordCreatedPayment, recordLinkedPayment, previewStatementDeletion, deleteStatement };
