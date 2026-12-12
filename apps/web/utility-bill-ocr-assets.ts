import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import type { Plugin } from "vite";

export function utilityBillOcrAssets(): Plugin {
  const require = createRequire(import.meta.url);
  const workerPackage = require.resolve("tesseract.js/package.json");
  const workerRoot = path.dirname(workerPackage);
  const workerRequire = createRequire(workerPackage);
  const coreRoot = path.dirname(workerRequire.resolve("tesseract.js-core/package.json"));
  const languageRoot = path.dirname(require.resolve("@tesseract.js-data/tur/package.json"));
  const files = new Map([
    ["worker.min.js", path.join(workerRoot, "dist", "worker.min.js")],
    ["tur.traineddata.gz", path.join(languageRoot, "4.0.0_best_int", "tur.traineddata.gz")],
    ["TESSERACT-LICENSE", path.join(workerRoot, "LICENSE.md")],
    ["TESSERACT-CORE-LICENSE", path.join(coreRoot, "LICENSE")],
  ]);
  for (const filename of fs.readdirSync(coreRoot)) {
    if (/^tesseract-core-(?:(?:simd|relaxedsimd)-)?lstm\.wasm(?:\.js)?$/.test(filename)) {
      files.set(filename, path.join(coreRoot, filename));
    }
  }

  return {
    name: "monline-utility-bill-ocr-assets",
    configureServer(server) {
      server.middlewares.use("/utility-bill-ocr/", (request, response, next) => {
        const name = (request.url ?? "").split("?")[0].replace(/^\//, "");
        const file = files.get(name);
        if (!file) return next();
        const contentType = name.endsWith(".js")
          ? "text/javascript"
          : name.endsWith(".wasm")
            ? "application/wasm"
            : "application/octet-stream";
        response.setHeader("Content-Type", contentType);
        response.setHeader("Cache-Control", "public, max-age=3600");
        fs.createReadStream(file).pipe(response);
      });
    },
    generateBundle() {
      for (const [name, file] of files) {
        this.emitFile({
          type: "asset",
          fileName: `utility-bill-ocr/${name}`,
          source: fs.readFileSync(file),
        });
      }
    },
  };
}
