const { BadRequestError } = require("./errors.cjs");

function parseTelegramThreadId(value = "") {
  if (typeof value === "string" && value.length <= 8192) {
    const text = value.trim();
    if (!text) return undefined;
    const id = Number(text);
    if (/^[0-9]+$/.test(text) && Number.isSafeInteger(id) && id > 0) return id;
  }
  throw new BadRequestError("telegram_thread_id_invalid");
}

module.exports = { parseTelegramThreadId };
