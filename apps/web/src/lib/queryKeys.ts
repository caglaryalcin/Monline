
export const queryKeys = {
  user: () => ["user"] as const,
  mainCurrency: (userId: string) => ["main-currency", userId] as const,

  subscriptions: {
    all: (userId: string) => ["subscriptions", userId] as const,
    history: (userId: string, subscriptionId: string) =>
      ["subscription-history", userId, subscriptionId] as const,
  },

  currencies: {
    all: (userId: string) => ["currencies", userId] as const,
  },

  categories: {
    all: (userId: string) => ["categories", userId] as const,
  },

  paymentMethods: {
    all: (userId: string) => ["payment_methods", userId] as const,
  },

  household: {
    all: (userId: string) => ["household", userId] as const,
  },

  paymentRecords: {
    all: (userId: string) => ["payment_records", userId] as const,
    forMonth: (userId: string, year: number, month: number) =>
      ["payment_records", userId, year, month] as const,
  },

  cycles: () => ["cycles"] as const,

  dashboard: {
    all: (userId: string) => ["dashboard", userId] as const,
    forMonth: (userId: string, monthKey: string) =>
      ["dashboard", userId, monthKey] as const,
  },

  yearlyCosts: {
    all: (userId: string) => ["yearly-costs", userId] as const,
  },

  notificationsConfig: (userId: string) =>
    ["notifications_config", userId] as const,

  apiKeys: (userId: string) => ["api-keys", userId] as const,

  admin: {
    users: () => ["admin-users"] as const,
    settings: () => ["admin-settings"] as const,
    smtp: () => ["admin-smtp"] as const,
  },
} as const;
