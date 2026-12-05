const { ForbiddenError, httpClient, routerAdd } = require("../runtime.cjs");
const domainPath = __dirname;
routerAdd("GET", "/api/payments/search", async (e) => {
  if (!e.auth) throw new ForbiddenError("Authentication required");
  const search = e.request.url.query().get("search");
  if (!search) {
    return e.json(400, {
      error: "Missing 'search' parameter",
    });
  }

  const icons = [];
  const query = search.toLowerCase().replace(/\s+/g, "");

  try {
    const url = "https://cdn.simpleicons.org/" + query;
    const res = await httpClient.send({
      url: url,
      method: "HEAD",
    });
    if (res.statusCode === 200) {
      icons.push(url);
    }
  } catch (_) {}
  return e.json(200, {
    icons: icons,
  });
});
