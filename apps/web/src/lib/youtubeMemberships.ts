import { validStatementDate } from "@/lib/statements";
import type { Currency, PaymentRecord, Subscription } from "@/types";

import { isYoutubeMembership, YOUTUBE_MEMBERSHIP_GROUP } from "../../../backend/src/domain/lib/pure/youtube-memberships.mjs";

export interface MembershipPayment {
  id: string;
  date: string;
  amount: number;
  currency: string;
  name: string;
  notes: string;
}

export function youtubeMembershipPayments(
  records: PaymentRecord[], subscriptions: Subscription[], currencies: Currency[],
): MembershipPayment[] {
  const subscriptionById = new Map(subscriptions.map((subscription) => [subscription.id, subscription]));
  const currencyById = new Map(currencies.map((currency) => [currency.id, currency.code]));
  const result = new Map<string, MembershipPayment>();
  for (const record of records) {
    const subscription = subscriptionById.get(record.subscription_id);
    const date = record.due_date.slice(0, 10);
    const amount = record.amount;
    const currency = currencyById.get(record.currency || subscription?.currency || "");
    if (!record.paid_at || !validStatementDate(date) || !currency ||
        typeof amount !== "number" || !Number.isFinite(amount) || amount < 0 || subscription?.record_type === "credit") continue;
    if (!(record.statement_sources?.includes(YOUTUBE_MEMBERSHIP_GROUP) ||
        [record.name, record.brand_name, subscription?.name, subscription?.brand_name].some(isYoutubeMembership))) continue;
    result.set(record.id, { id: record.id, date, amount, currency,
      name: subscription?.name || record.name || "YouTube Member", notes: record.notes || "" });
  }
  return [...result.values()].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}
