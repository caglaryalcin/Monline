
export const LS_KEYS = {
  FINANCE_DECIMALS: "monline_finance_decimals",
  financeYear: (userId: string) => `monline_finance_year_${userId}`,
  financeHiddenRows: (userId: string, year?: number) =>
    `monline_finance_hidden_rows_${userId}_${year ?? ""}`,
  dashboardPaymentSection: (userId: string) => `monline-dashboard-payment-section:${userId}`,
  LANGUAGE: "monline_language",
  COLOR_THEME: "monline_color_theme",
  SIDEBAR_WIDTH: "monline_sidebar_width",
  disclosure: (userId: string, section: string) =>
    `monline_disclosure_${userId}_${section}`,
  notificationDisclosure: (userId: string, providerId: string) =>
    `monline_notification_disclosure_${userId}_${providerId}`,
  totpTrusted: (userId: string) => `totp_trusted_${userId}`,
} as const;

export const SS_KEYS = {
  TOTP_LOGIN_CHALLENGE: "monline_totp_login_challenge",
  OIDC_LOGIN_STATE: "monline_oidc_login_state",
} as const;
