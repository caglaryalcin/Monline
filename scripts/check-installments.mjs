// Run with Bun so the checks use the same TypeScript schedule as the web app.
import assert from "node:assert/strict";
import { spendingData } from "../apps/backend/src/domain/lib/pure/spending.js";
import { installmentSchedule } from "../apps/web/src/lib/installmentSchedule.ts";

const row = (id, installment, amount, merchant = "Store") => ({
  id, installment, amount, merchant, date: "2026-11-02", currency: "TRY", kind: "charge",
});
const november = {
  id: "nov", period: "2026-11", bank: "enpara", credit_card: "card-1",
  transactions: [row("first", "1/3", 120)],
  summary: { balance: 0 },
};
const december = {
  ...november, id: "dec", period: "2026-12", transactions: [row("second", "2/3", 119.99)],
};
const ledger = {
  finance_rows: [{ id: "linked", kind: "expense", expense_type: "credit_card", name: "My card" }],
  finance_entries: [],
  finance_card_transactions: [],
  finance_statement_links: [{ row_id: "linked", month: november.period, statement_id: november.id }],
};
function spending(statements) {
  return spendingData({ ...ledger, bank_statements: statements }, { trackingOnly: true });
}
function schedule(statements, month = december.period) {
  return installmentSchedule(spending(statements), december.period).filter(plan => plan.period === month)
    .map(plan => [plan.current, plan.amount, plan.projected]);
}

// A link on November alone must not turn its forecast into a second purchase.
assert.deepEqual(schedule([november, december]), [[2, 119.99, false]]);
assert.deepEqual(schedule([december, november], "2027-01"), [[3, 119.99, true]]);
assert.deepEqual(schedule([november]), [[2, 120, true]]);
assert.deepEqual(schedule([november, { ...december, period: "2027-01" }]), [[2, 120, true]]);
for (const change of [{ transactions: [] }, { installments_hidden: true }, { tracking_hidden: true }]) {
  const statements = [november, { ...december, ...change }];
  assert.deepEqual(schedule(statements), []);
  assert.deepEqual(schedule(statements, "2027-01"), []);
}
const otherCard = schedule([november, { ...december, credit_card: "card-2" }]);
assert.equal(otherCard.length, 2);
assert.equal(otherCard.filter(([, , projected]) => projected).length, 1);
const repeated = { ...december, transactions: [row("p1", "2/3", 110, "New name"), row("p2", "2/3", 110, "New name")] };
assert.deepEqual(schedule([november, repeated]), [[2, 110, false], [2, 110, false]]);
assert.deepEqual(schedule([november, repeated], "2027-01"), [[3, 110, true], [3, 110, true]]);

// The overview still needs the unlinked statement's actual amount and its
// remaining installments under the one known ledger account for this card.
globalThis.window = { addEventListener() {}, location: { origin: "http://localhost" } };
const { financeOverview } = await import("../apps/web/src/lib/financeOverview.ts");
const statements = [november, december];
const overview = (month) => financeOverview({ month, ledger, statements, spending: spending(statements) });
assert.equal(overview("2026-11").debtBreakdown.cards, 240);
assert.equal(overview("2026-12").debtBreakdown.cards, 239.98);
console.log("Installment calendar and card debt checks passed.");
