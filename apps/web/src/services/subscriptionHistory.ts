import { api } from "@/lib/api";
import type { SubscriptionHistory } from "@/types";

export const subscriptionHistoryService = {
  get: (subscriptionId: string) =>
    api.get<SubscriptionHistory>(
      `/api/subscription/history?id=${encodeURIComponent(subscriptionId)}`,
    ),
};
