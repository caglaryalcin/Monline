export const YOUTUBE_MEMBERSHIP_GROUP = "[monline-membership-group:youtube]";

export function isYoutubeMembership(value) {
  return typeof value === "string" && /\byoutube\s*member(?:s|ship|ships)?\b/i.test(value);
}

export function isYoutubeMembershipRow(row) {
  return isYoutubeMembership(row.subscription_service) || isYoutubeMembership(row.merchant);
}
