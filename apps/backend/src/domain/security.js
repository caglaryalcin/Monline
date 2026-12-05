const {
  onRecordCreateRequest,
  onRecordEnrich,
  onRecordUpdateRequest,
} = require("../runtime.cjs");
const domainPath = __dirname;

const PROTECTED_COLLECTIONS = ["fixer_settings"];

onRecordEnrich(
  (e) => {
    e.next();
    e.record.hide("api_key");
  },
  ...PROTECTED_COLLECTIONS,
);

onRecordCreateRequest(
  (e) => {
    e.record.set(
      "api_key_configured",
      String(e.record.get("api_key") || "").trim() !== "",
    );
    e.next();
  },
  ...PROTECTED_COLLECTIONS,
);
onRecordUpdateRequest(
  (e) => {
    e.record.set(
      "api_key_configured",
      String(e.record.get("api_key") || "").trim() !== "",
    );
    e.next();
  },
  ...PROTECTED_COLLECTIONS,
);
