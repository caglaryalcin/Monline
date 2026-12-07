const { apiLimits, repository, routerAdd, UnauthorizedError, BadRequestError, ForbiddenError } = require("../runtime.cjs");
const { passwordValid } = require("../auth.cjs");
const { resetAccount } = require("./lib/reset-account.js");

routerAdd("POST", "/api/account/clear-data", async (e) => {
  if (e.auth?.collection().name !== "users") throw new UnauthorizedError();
  const { password, confirmed } = e.requestInfo().body || {};
  if (confirmed !== true || typeof password !== "string" || !password || Buffer.byteLength(password) > 72)
    throw new BadRequestError("confirmation_required");

  const user = e.auth.id;
  const stored = repository.findRecordById("users", user).getString("password");
  if (!stored) throw new ForbiddenError("account_data_password_unavailable");
  if (!await passwordValid(password, stored)) throw new ForbiddenError("account_data_password_invalid");
  return e.json(200, resetAccount(repository, user, stored));
}, apiLimits.bodyLimit(2048));
