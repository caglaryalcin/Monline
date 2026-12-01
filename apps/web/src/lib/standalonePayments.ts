import { isBillingPaused } from "@/lib/subscriptionPauses";
import type { Currency, PaymentRecord, Subscription } from "@/types";

import { YOUTUBE_MEMBERSHIP_GROUP } from "../../../backend/src/domain/lib/pure/youtube-memberships.mjs";

export function isMembershipGroupPayment(record: PaymentRecord): boolean {
  return !!record.statement_sources?.includes(YOUTUBE_MEMBERSHIP_GROUP);
}

export function paymentOwnerId(record: PaymentRecord): string {
  return isMembershipGroupPayment(record) ? record.id : record.subscription_id || record.id;
}

/** Paused subscriptions retain confirmed history, but no unpaid expectations. */
export function isVisibleSubscriptionPayment(
  subscription: Pick<Subscription, "inactive" | "standalone_payment_id" | "billing_pauses">,
  record?: Pick<PaymentRecord, "paid_at"> & Partial<Pick<PaymentRecord, "due_date" | "scheduled_date">>,
): boolean {
  if (!record?.paid_at && isBillingPaused(subscription, record?.due_date || "")) return false;
  return !subscription.inactive || !!subscription.standalone_payment_id || !!record?.paid_at;
}

/** Display independent payments alongside subscription charges without creating subscriptions. */
export function withStandalonePayments(
  subscriptions: Subscription[],
  records: PaymentRecord[],
  currencies: Currency[],
): Subscription[] {
  const subscriptionById = new Map(subscriptions.map((subscription) => [subscription.id, subscription]));
  return [
    ...subscriptions,
    ...records
      .filter((record) => (!record.subscription_id && record.name) || isMembershipGroupPayment(record))
      .map((record): Subscription => {
        const parent = subscriptionById.get(record.subscription_id);
        const currency = record.currency || parent?.currency || "";
        return {
          id: record.id,
          standalone_payment_id: record.id,
          name: record.name || parent?.name || "YouTube Member",
          brand_name: record.brand_name || parent?.brand_name,
          logo: record.logo,
          category: record.category || parent?.category,
          payment_method: record.payment_method || parent?.payment_method,
          payer: record.payer || parent?.payer,
          price: record.amount ?? 0,
          currency,
          user: record.user,
          next_payment: record.due_date,
          start_date: "",
          frequency: 1,
          cycle: "",
          auto_renew: false,
          inactive: true,
          notify: false,
          notify_days_before: 0,
          notes: record.notes,
          expand: {
            ...parent?.expand,
            ...record.expand,
            currency:
              currencies.find((item) => item.id === currency) ?? record.expand?.currency,
          },
        };
      }),
  ];
}
