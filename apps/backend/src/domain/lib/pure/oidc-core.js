
const DEFAULT_SCOPES = "openid email profile";
const STATE_TTL_MS = 10 * 60 * 1000;
const DISCOVERY_PATH = "/.well-known/openid-configuration";
const ID_TOKEN_LEEWAY_MS = 60 * 1000;
function trimString(value) {
  return String(value === undefined || value === null ? "" : value).trim();
}

function normalizeIssuerUrl(issuerUrl) {
  return trimString(issuerUrl).replace(/\/+$/, "");
}

function buildDiscoveryUrl(issuerUrl) {
  const issuer = normalizeIssuerUrl(issuerUrl);
  if (!issuer) return "";
  if (issuer.slice(-DISCOVERY_PATH.length) === DISCOVERY_PATH) return issuer;
  return issuer + DISCOVERY_PATH;
}

function normalizeScopes(rawScopes) {
  const scopes = trimString(rawScopes).split(/\s+/).filter(Boolean);
  if (scopes.length === 0) return DEFAULT_SCOPES;
  if (scopes.indexOf("openid") === -1) scopes.unshift("openid");
  return scopes.join(" ");
}

function isOidcConfigured(settings) {
  if (!settings || !settings.enabled) return false;
  return (
    trimString(settings.clientId) !== "" &&
    trimString(settings.clientSecret) !== "" &&
    trimString(settings.issuerUrl) !== "" &&
    trimString(settings.redirectUrl) !== ""
  );
}

function encodeFormBody(params) {
  const pairs = [];
  for (const key of Object.keys(params || {})) {
    const value = trimString(params[key]);
    if (value === "") continue;
    pairs.push(encodeURIComponent(key) + "=" + encodeURIComponent(value));
  }
  return pairs.join("&");
}

function extractDiscoveryEndpoints(document) {
  const doc = document || {};
  return {
    issuer: normalizeIssuerUrl(doc.issuer),
    authorizationEndpoint: trimString(doc.authorization_endpoint),
    tokenEndpoint: trimString(doc.token_endpoint),
    userInfoEndpoint: trimString(doc.userinfo_endpoint),
  };
}
function hasRequiredEndpoints(endpoints) {
  return (
    !!endpoints &&
    endpoints.issuer !== "" &&
    endpoints.authorizationEndpoint !== "" &&
    endpoints.tokenEndpoint !== "" &&
    endpoints.userInfoEndpoint !== ""
  );
}
function buildAuthorizationUrl(params) {
  const query = [
    "response_type=code",
    "client_id=" + encodeURIComponent(trimString(params.clientId)),
    "redirect_uri=" + encodeURIComponent(trimString(params.redirectUrl)),
    "scope=" + encodeURIComponent(normalizeScopes(params.scopes)),
    "state=" + encodeURIComponent(trimString(params.state)),
    "nonce=" + encodeURIComponent(trimString(params.nonce)),
  ].join("&");
  const endpoint = trimString(params.authorizationEndpoint);
  const separator = endpoint.indexOf("?") === -1 ? "?" : "&";
  return endpoint + separator + query;
}

function readEmailVerified(source) {
  const raw = source.email_verified;
  if (raw === undefined || raw === null || raw === "") return null;
  if (typeof raw === "boolean") return raw;
  const normalized = trimString(raw).toLowerCase();
  if (normalized === "true" || normalized === "1") return true;
  if (normalized === "false" || normalized === "0") return false;
  return null;
}

function extractOidcProfile(claims) {
  const source = claims || {};
  const email = trimString(source.email).toLowerCase();
  const name =
    trimString(source.name) ||
    trimString(source.preferred_username) ||
    (email ? email.split("@")[0] : "");
  return {
    subject: trimString(source.sub),
    email: email,
    emailVerified: readEmailVerified(source),
    name: name,
  };
}

function canClaimExistingAccount(profile) {
  return !!profile && profile.emailVerified === true;
}

function validateIdTokenClaims(params) {
  const options = params || {};
  const claims = options.claims;
  if (!claims) return "id_token is missing";
  const expectedIssuer = normalizeIssuerUrl(options.expectedIssuer);
  if (
    expectedIssuer === "" ||
    normalizeIssuerUrl(claims.iss) !== expectedIssuer
  ) {
    return "id_token issuer mismatch";
  }
  const clientId = trimString(options.clientId);
  const audiences = (Array.isArray(claims.aud) ? claims.aud : [claims.aud]).map(
    trimString,
  );
  if (clientId === "" || audiences.indexOf(clientId) === -1) {
    return "id_token audience mismatch";
  }

  if (audiences.length > 1 && trimString(claims.azp) !== clientId) {
    return "id_token authorized party mismatch";
  }
  const expiresAt = Number(claims.exp);
  if (!isFinite(expiresAt) || expiresAt <= 0) return "id_token has no expiry";
  const leeway =
    options.leewayMs === undefined ? ID_TOKEN_LEEWAY_MS : options.leewayMs;
  if (expiresAt * 1000 + leeway < Number(options.now))
    return "id_token expired";
  if (trimString(claims.nonce) !== trimString(options.nonce)) {
    return "id_token nonce mismatch";
  }
  return null;
}

function createStateToken(nonce, issuedAt, sign) {
  const payload = trimString(nonce) + "." + String(issuedAt);
  return payload + "." + sign(payload);
}
function verifyStateToken(token, sign, now, ttlMs, equals) {
  const value = trimString(token);
  const nonceEnd = value.indexOf(".");
  const issuedAtEnd = nonceEnd === -1 ? -1 : value.indexOf(".", nonceEnd + 1);
  if (nonceEnd <= 0 || issuedAtEnd === -1) return false;
  const payload = value.slice(0, issuedAtEnd);
  const signature = value.slice(issuedAtEnd + 1);
  const issuedAt = Number(value.slice(nonceEnd + 1, issuedAtEnd));
  if (!isFinite(issuedAt) || issuedAt <= 0) return false;
  const ttl = ttlMs || STATE_TTL_MS;
  if (now - issuedAt > ttl || issuedAt > now) return false;
  if (signature === "") return false;
  const compare = equals || ((a, b) => a === b);
  return compare(sign(payload), signature);
}

function readStateNonce(token) {
  const value = trimString(token);
  const nonceEnd = value.indexOf(".");
  return nonceEnd <= 0 ? "" : value.slice(0, nonceEnd);
}
module.exports = {
  DEFAULT_SCOPES: DEFAULT_SCOPES,
  STATE_TTL_MS: STATE_TTL_MS,
  ID_TOKEN_LEEWAY_MS: ID_TOKEN_LEEWAY_MS,
  normalizeIssuerUrl: normalizeIssuerUrl,
  buildDiscoveryUrl: buildDiscoveryUrl,
  normalizeScopes: normalizeScopes,
  isOidcConfigured: isOidcConfigured,
  encodeFormBody: encodeFormBody,
  extractDiscoveryEndpoints: extractDiscoveryEndpoints,
  hasRequiredEndpoints: hasRequiredEndpoints,
  buildAuthorizationUrl: buildAuthorizationUrl,
  extractOidcProfile: extractOidcProfile,
  canClaimExistingAccount: canClaimExistingAccount,
  validateIdTokenClaims: validateIdTokenClaims,
  createStateToken: createStateToken,
  verifyStateToken: verifyStateToken,
  readStateNonce: readStateNonce,
};
