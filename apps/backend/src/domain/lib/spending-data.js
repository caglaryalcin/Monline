function loadSpendingData(tx, owner) {
  const data = Object.fromEntries(
    [
      "bank_statements",
      "finance_rows",
      "finance_entries",
      "finance_card_transactions",
      "finance_statement_links",
      "manual_bills",
      "budget_matches",
      "calendar_moves",
      "credit_card_payments",
      "subscriptions",
      "payment_records",
      "currencies",
      "payment_methods",
    ].map((name) => [
      name,
      tx
        .findRecordsByFilter(name, "user = {:owner}", "", 0, 0, { owner })
        .map((record) => record.publicExport()),
    ]),
  );
  // Imported records start with the exact statement amount. A later mismatch
  // on a record the importer created is an edit, not an old estimate.
  const created = tx.connection.prepare(`
    SELECT m.payment_id FROM monline_statement_payments m
    JOIN payment_records p ON p.id=m.payment_id
    WHERE p.user=? AND m.created_snapshot!=''
  `).all(owner);
  require("./statement-prior-payments.js").projectStatementSources(
    data, new Set(created.map((row) => row.payment_id)),
  );
  return data;
}
module.exports = { loadSpendingData };
