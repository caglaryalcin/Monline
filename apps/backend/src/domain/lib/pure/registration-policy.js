
const LOGINS_DISABLED = "Logins are currently disabled on this instance";
const REGISTRATIONS_CLOSED = "Registrations are closed on this instance";
const USER_LIMIT_REACHED = "This instance has reached its user limit";
function toCount(value) {
  const count = Number(value);
  return isFinite(count) && count > 0 ? count : 0;
}
function isBootstrap(userCount) {
  return toCount(userCount) === 0;
}

function registrationRejection(policy, userCount) {
  if (isBootstrap(userCount)) return null;
  if (!policy) return REGISTRATIONS_CLOSED;
  if (policy.disableLogin) return LOGINS_DISABLED;
  if (!policy.openRegistrations) return REGISTRATIONS_CLOSED;
  const max = Number(policy.maxUsers);
  if (!isFinite(max) || max <= 0) return null;
  return toCount(userCount) < max ? null : USER_LIMIT_REACHED;
}
function isRegistrationOpen(policy, userCount) {
  return registrationRejection(policy, userCount) === null;
}
module.exports = {
  LOGINS_DISABLED,
  REGISTRATIONS_CLOSED,
  USER_LIMIT_REACHED,
  isBootstrap,
  isRegistrationOpen,
  registrationRejection,
};
