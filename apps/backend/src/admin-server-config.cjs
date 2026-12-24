const { BadRequestError, ForbiddenError } = require("./errors.cjs");
const config = require("./server-config.cjs");
const { parseTelegramThreadId } = require("./telegram-topic.cjs");
function registerServerConfigApi(app, repository, auth) {
  const admin = (req) => {
    auth.requireUser(req);
    if (!auth.isAdmin(req.user))
      throw new ForbiddenError("admin_config_required");
  };
  const channelOutput = () => ({
    id: "global",
    ...config.channels(repository),
    enabled_channels: config.enabledChannels(repository),
    available_channels: config.availability(repository),
    template_defaults: require("./notification-templates.cjs").defaults(),
  });
  app.get("/api/admin/channels", (req, res) => {
    admin(req);
    res.json(channelOutput());
  });
  app.post("/api/admin/channels/template-preview", (req, res) => {
    admin(req);
    const templates = require("./notification-templates.cjs");
    const {
      provider,
      event,
      templates: input,
      localized_templates,
    } = req.body || {};
    if (
      !templates.CHANNELS.includes(provider) ||
      !templates.EVENTS.includes(event)
    )
      throw new BadRequestError("notification_template_invalid");
    const validated =
      localized_templates === undefined
        ? templates.validateTemplates(input)
        : require("./notification-language.cjs").templatesForLanguage(
            {
              localized_templates:
                templates.validateLocalizedTemplates(localized_templates),
            },
            req.user.getString("language"),
          );
    res.json(
      templates.renderNotification(
        validated,
        provider,
        templates.sampleContext(repository, req.user, event),
      ),
    );
  });
  app.patch("/api/admin/channels", (req, res) => {
    admin(req);
    const data = { ...config.channels(repository) };
    for (const [key, value] of Object.entries(req.body || {})) {
      if (key === "enabled_channels") {
        if (!value || typeof value !== "object" || Array.isArray(value) ||
            Object.entries(value).some(([id, enabled]) => id === "email" ||
              !Object.hasOwn(config.channelFields, id) || typeof enabled !== "boolean"))
          throw new BadRequestError("Invalid channel configuration");
        data.enabled_channels = { ...data.enabled_channels, ...value };
      } else if (key === "localized_templates") {
        const localized =
          require("./notification-templates.cjs").validateLocalizedTemplates(
            value,
          );
        data.localized_templates = { ...data.localized_templates };
        for (const [language, templates] of Object.entries(localized)) {
          data.localized_templates[language] =
            require("./notification-language.cjs").mergeTemplates(
              data.localized_templates[language] || {},
              templates,
            );
        }
      } else if (key === "templates") {
        const templates =
          require("./notification-templates.cjs").validateTemplates(value);
        data.templates = { ...(data.templates || {}), ...templates };
        data.template_language ||=
          require("./notification-language.cjs").resolveLanguage(
            req.user.getString("language"),
          );
      } else if (key === "telegram_thread_id") {
        data.telegram_thread_id = String(parseTelegramThreadId(value) ?? "");
      } else {
        if (
          !config.credentialFields.includes(key) ||
          typeof value !== "string" ||
          value.length > 8192
        )
          throw new BadRequestError("Invalid channel configuration");
        data[key] = value.trim();
      }
    }
    config.save(repository, "server_notification_channels", data);
    res.json(channelOutput());
  });
  const exchangeOutput = () => {
    const { api_key, ...data } = config.exchange(repository);
    return {
      ...data,
      id: "global",
      api_key_configured: !!String(api_key || "").trim(),
    };
  };
  app.get("/api/admin/exchange", (req, res) => {
    admin(req);
    res.json(exchangeOutput());
  });
  app.get("/api/exchange/status", (req, res) => {
    auth.requireUser(req);
    const data = exchangeOutput();
    res.json({
      enabled: data.enabled,
      api_key_configured: data.api_key_configured,
    });
  });
  app.patch("/api/admin/exchange", (req, res) => {
    admin(req);
    const data = { ...config.exchange(repository) };
    for (const [key, value] of Object.entries(req.body || {})) {
      if (
        key === "api_key" &&
        typeof value === "string" &&
        value.length <= 8192
      )
        data.api_key = value.trim();
      else if (key === "provider" && ["fixer", "apilayer"].includes(value))
        data.provider = value;
      else if (key === "enabled" && typeof value === "boolean")
        data.enabled = value;
      else throw new BadRequestError("Invalid exchange configuration");
    }
    config.save(repository, "server_exchange", data);
    res.json(exchangeOutput());
  });
  app.post("/api/admin/exchange/update", async (req, res) => {
    admin(req);
    res.json(
      await require("./exchange-service.cjs").updateRates(
        repository,
        require("./runtime.cjs").httpClient,
      ),
    );
  });
  app.get("/api/notifications/preferences", (req, res) => {
    auth.requireUser(req);
    res.json(require("./personal-notifications.cjs").output(repository, req.user.id));
  });
}
module.exports = { registerServerConfigApi };
