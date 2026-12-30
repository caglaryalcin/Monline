import type { MembershipAmountDraft } from "@/lib/membershipReconciliation";
import type { ReviewTransaction } from "@/lib/statements";
import type { Subscription } from "@/types";

export interface StatementImportGroup {
  key: string;
  name: string;
  nameEdited?: boolean;
  currency: string;
  rows: ReviewTransaction[];
  target: string;
  cycle: string;
  combineDates: string[];
  active: boolean;
  category: string;
  payment_method: string;
  membershipGroup: boolean;
  membershipAmounts: Record<string, MembershipAmountDraft>;
  splitFrom?: StatementImportGroup;
}

export function splitStatementGroup(group: StatementImportGroup, subscription?: Subscription) {
  const matching = subscription
    ? group.rows.filter(
        (row) => Math.round(row.amount * 100) === Math.round(subscription.price * 100),
      )
    : [];
  return group.rows.map((row): StatementImportGroup => {
    const existing = matching.length === 1 && matching[0] === row ? subscription : undefined;
    return {
      ...group,
      key: `${group.key}:${row.id}`,
      rows: [row],
      target: existing?.id ?? "new",
      name: existing?.name ?? (row.subscription_service || row.merchant).slice(0, 120),
      nameEdited: false,
      combineDates: [],
      splitFrom: group,
    };
  });
}
