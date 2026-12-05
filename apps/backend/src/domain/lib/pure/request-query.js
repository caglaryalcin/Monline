function getQueryParam(e, key) {
  let value = "";
  try {
    value = e.request.url.query().get(key) || "";
  } catch (_) {}
  if (!value) {
    try {
      value = e.requestInfo().query[key] || "";
    } catch (_) {}
  }
  return String(value || "").trim();
}
module.exports = {
  getQueryParam,
};
