const crypto = require("node:crypto");

function transferSecrets(repository, keyName) {
  const encryptionKey = () => {
    const saved = repository.connection
      .prepare("SELECT value FROM monline_meta WHERE key=?")
      .get(keyName);
    if (saved) return Buffer.from(JSON.parse(saved.value), "base64");
    const generated = crypto.randomBytes(32);
    repository.connection
      .prepare("INSERT INTO monline_meta (key,value) VALUES (?,?)")
      .run(keyName, JSON.stringify(generated.toString("base64")));
    return generated;
  };
  function seal(secret) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
    const encrypted = Buffer.concat([
      cipher.update(secret, "utf8"),
      cipher.final(),
    ]);
    return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString(
      "base64",
    );
  }
  function unseal(secret) {
    const data = Buffer.from(secret, "base64");
    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      encryptionKey(),
      data.subarray(0, 12),
    );
    decipher.setAuthTag(data.subarray(12, 28));
    return Buffer.concat([
      decipher.update(data.subarray(28)),
      decipher.final(),
    ]).toString("utf8");
  }
  function migrateSecret(key, value, field, encryptedField) {
    if (!Object.hasOwn(value, field)) return value;
    return repository.runInTransaction(() => {
      const { [field]: secret, ...updated } = value;
      if (!updated[encryptedField] && typeof secret === "string" && secret) {
        updated[encryptedField] = seal(secret);
      }
      repository.connection
        .prepare("UPDATE monline_meta SET value=? WHERE key=?")
        .run(JSON.stringify(updated), key);
      return updated;
    });
  }
  return { seal, unseal, migrateSecret };
}

module.exports = { transferSecrets };
