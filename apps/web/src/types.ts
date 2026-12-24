
export interface User {
  id: string;
  email: string;
  username: string;
  name: string;
  avatar?: string;
  language?: string;
  number_locale?: string;
  country?: string;
  region?: string;
  main_currency?: string;
  totp_enabled?: boolean;
  totp_configured?: boolean;
  color_theme?: string;
  custom_theme_colors?: Record<string, string>;
  custom_css?: string;
  dark_theme_mode?: number;
  monthly_price?: boolean;
  show_original_price?: boolean;
  show_currency_code?: boolean;
  disable_gifs?: boolean;
  loop_gifs?: boolean;
  hide_disabled?: boolean;
  disabled_to_bottom?: boolean;
  subscription_progress?: boolean;
  mobile_navigation?: boolean;
  remove_background?: boolean;
  convert_currency?: boolean;
  budget?: number;
  payment_tracking?: boolean;
  sort_order?:
    | "name"
    | "price"
    | "next_payment"
    | "status"
    | "date_added"
    | "category"
    | "payment_method"
    | "payer";
  sort_direction?: "asc" | "desc";
}

export interface PaymentRecord {
  id: string;
  subscription_id: string;
  name?: string;
  brand_name?: string;
  currency?: string;
  logo?: string;
  category?: string;
  payment_method?: string;
  payment_account?: string;
  payer?: string;
  expand?: {
    currency?: Currency;
    category?: Category;
    payment_method?: PaymentMethod;
    payment_account?: PaymentAccount;
    payer?: Household;
  };
  user: string;
  due_date: string;
  scheduled_date?: string;
  paid_at?: string;
  auto_paid?: boolean;
  amount?: number;
  notes?: string;
  proof?: string;
  statement_sources?: string[];
}

export type SubscriptionHistoryEventType =
  "created" | "price_changed" | "cycle_changed" | "currency_changed" | "paused" | "resumed";

export interface SubscriptionHistoryEvent {
  id: string;
  event_type: SubscriptionHistoryEventType;
  effective_date: string;
  old_price: number;
  new_price: number;
  old_cycle: string;
  new_cycle: string;
  old_frequency: number;
  new_frequency: number;
  old_currency: string;
  new_currency: string;
  note?: string;
  created?: string;
}

export interface SubscriptionHistoryTotals {
  since: string;
  until: string;
  estimated_total: number;
  estimated_payments: number;
  last_estimated_date: string;
  paid_total: number;
  paid_payments: number;
  last_paid_date: string;
}

export interface SubscriptionHistory {
  subscription: {
    id: string;
    name: string;
    record_type: "expense" | "credit";
    currency: string;
    currency_symbol: string;
    cycle: string;
    frequency: number;
    price: number;
  };
  events: SubscriptionHistoryEvent[];
  timeline: Array<{
    from: string;
    price: number;
    cycleName: string;
    frequency: number;
  }>;
  totals: SubscriptionHistoryTotals;
}

export interface Subscription {
  billing_calendar?: { country?: string; region?: string };
  is_shared?: boolean;
  calendar_projection_hidden?: boolean;
  calendar_projection_from?: string;
  billing_anchor_day?: number;
  id: string;
  standalone_payment_id?: string;
  name: string;
  brand_name?: string;
  logo?: string;
  price: number;
  trial_months?: number;
  price_changes?: { effective_date: string; price: number }[] | null;
  trial_duration?: number;
  trial_unit?: "day" | "week" | "month" | "year" | "";
  trial_start_date?: string;
  currency: string;
  frequency: number;
  cycle: string;
  next_payment: string;
  auto_renew: boolean;
  start_date: string;
  statement_imported?: boolean;
  payment_method?: string;
  payment_account?: string;
  payer?: string;
  category?: string;
  notes?: string;
  url?: string;
  notify: boolean;
  notify_days_before: number;
  notification_reminders?: NotificationReminder[] | null;
  billing_pauses?: { from: string; to: string }[] | null;
  inactive: boolean;
  auto_mark_paid?: boolean;
  cancellation_date?: string;
  end_date?: string;
  payment_limit?: number;
  payments_completed?: number;
  replacement_subscription?: string;
  user: string;
  record_type?: "expense" | "credit";
  expand?: {
    currency?: Currency;
    cycle?: Cycle;
    category?: Category;
    payment_method?: PaymentMethod;
    payment_account?: PaymentAccount;
    payer?: Household;
  };
}

export interface Currency {
  id: string;
  name: string;
  code: string;
  symbol: string;
  rate: number;
  is_main: boolean;
  user: string;
}

export interface Category {
  id: string;
  name: string;
  translation_key?: string;
  user: string;
}

export interface PaymentMethod {
  id: string;
  name: string;
  icon?: string;
  order?: number;
  is_main?: boolean;
  user: string;
}

export interface Household {
  account_id?: string;
  account_email?: string;
  account_name?: string;
  account_confirmed?: boolean;
  invitation_status?: "confirmed" | "pending" | "expired" | "delivery_failed" | "not_requested";
  id: string;
  name: string;
  user: string;
  is_main?: boolean;
}

export interface Cycle {
  id: string;
  name: "Daily" | "Weekly" | "Monthly" | "Last-Weekday" | "Quarterly" | "Half-Yearly" | "Yearly" | "One-Time";
}

export interface Frequency {
  id: string;
  name: string;
  cycle: string;
  value: number;
}

export interface NotificationReminder {
  days: number;
  hour: number;
}

export type NotificationEvent = "payment" | "cancellation";
export interface NotificationTemplate {
  title?: string;
  message?: string;
  html?: string;
}
export type NotificationTemplates = Record<
  string,
  Partial<Record<NotificationEvent, NotificationTemplate>>
>;

export interface NotificationsConfig {
  template_language?: string;
  localized_templates?: Record<string, NotificationTemplates>;
  templates?: NotificationTemplates;
  template_defaults?: Record<NotificationEvent, NotificationTemplate>;
  available_channels?: Record<string, boolean>;
  enabled_channels?: Record<string, boolean>;
  id: string;
  user: string;
  reminders?: NotificationReminder[];
  email_enabled?: boolean;
  email_to?: string;
  discord_enabled?: boolean;
  discord_webhook_url?: string;
  telegram_enabled?: boolean;
  telegram_bot_token?: string;
  telegram_chat_id?: string;
  telegram_thread_id?: string;
  gotify_enabled?: boolean;
  gotify_url?: string;
  gotify_token?: string;
  pushover_enabled?: boolean;
  pushover_user_key?: string;
  pushover_api_token?: string;
  ntfy_enabled?: boolean;
  ntfy_url?: string;
  ntfy_topic?: string;
  ntfy_username?: string;
  ntfy_password?: string;
  ntfy_auth_token?: string;
  pushplus_enabled?: boolean;
  pushplus_token?: string;
  mattermost_enabled?: boolean;
  mattermost_webhook_url?: string;
  webhook_enabled?: boolean;
  webhook_url?: string;
  serverchan_enabled?: boolean;
  serverchan_send_key?: string;
}

export interface FixerSettings {
  id: string;
  user: string;
  enabled: boolean;
  api_key?: string;
  api_key_configured?: boolean;
  provider: "fixer" | "apilayer";
  base_currency?: string;
}

export interface AdminSettings {
  id: string;
  open_registrations: boolean;
  max_users?: number;
  require_email_validation?: boolean;
  server_url?: string;
  disable_login: boolean;
  update_notification: boolean;
  oidc_enabled?: boolean;
  oidc_provider_name?: string;
  oidc_display_name?: string;
  oidc_client_id?: string;
  oidc_client_secret?: string;
  oidc_client_secret_configured?: boolean;
  oidc_issuer_url?: string;
  oidc_redirect_url?: string;
  oidc_redirect_uri?: string;
  oidc_scopes?: string;
  smtp_host?: string;
  smtp_port?: number;
  smtp_user?: string;
  smtp_pass?: string;
  smtp_email?: string;
  smtp_from_name?: string;
  smtp_encryption?: string;
  smtp_enabled?: boolean;
}

export interface YearlyCost {
  id: string;
  user: string;
  year: number;
  month: number;
  total: number;
}


export type ApiKeyPermission =
  | "subscriptions:read"
  | "subscriptions:write"
  | "calendar:read"
  | "statistics:read"
  | "categories:read"
  | "categories:write"
  | "payment_methods:read"
  | "payment_methods:write"
  | "household:read"
  | "household:write"
  | "currencies:read"
  | "currencies:write";

export interface ApiKey {
  id: string;
  name: string;
  key_prefix: string;
  permissions: ApiKeyPermission[];
  last_used_at: string | null;
  created: string;
}

export interface ApiKeyCreated extends ApiKey {
  key: string;
}

export type SortOption = "name" | "price" | "date" | "status";
export type FilterState = {
  category: string[];
  member: string[];
  payment: string[];
  state: "all" | "active" | "inactive";
};

export type SettingsSearch = { tab?: string };

export interface PaymentAccount { id: string; name: string; user: string; }
