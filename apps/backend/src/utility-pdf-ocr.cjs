const fs = require("node:fs/promises");
const { createRequire } = require("node:module");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const {
  utilityBillPdfFields,
} = require("./domain/lib/pure/utility-bill-pdf.mts");

const webRequire = createRequire(
  path.resolve(__dirname, "../../web/package.json"),
);

async function recognizePdf(filename, embeddedKind) {
  const { getDocument } = await import(
    pathToFileURL(webRequire.resolve("pdfjs-dist/legacy/build/pdf.mjs")).href
  );
  const { createWorker, OEM, PSM } = webRequire("tesseract.js");
  const langPath = path.join(
    path.dirname(webRequire.resolve("@tesseract.js-data/tur/package.json")),
    "4.0.0_best_int",
  );
  await fs.access(path.join(langPath, "tur.traineddata.gz"));

  const data = new Uint8Array(await fs.readFile(filename));
  const task = getDocument({ data, isEvalSupported: false });
  let worker;
  try {
    const pdf = await task.promise;
    const page = await pdf.getPage(1);
    const original = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({
      scale: 2400 / Math.max(original.width, original.height),
    });
    const width = Math.ceil(viewport.width);
    const height = Math.ceil(viewport.height);
    const rendered = pdf.canvasFactory.create(width, height);
    let image;
    try {
      await page.render({ canvas: rendered.canvas, viewport }).promise;
      image = rendered.canvas.toBuffer("image/png");
    } finally {
      pdf.canvasFactory.destroy(rendered);
      page.cleanup();
    }

    let rejectWorkerError;
    const workerError = new Promise((_, reject) => {
      rejectWorkerError = reject;
    });
    worker = await Promise.race([
      createWorker("tur", OEM.LSTM_ONLY, {
        langPath,
        cacheMethod: "none",
        errorHandler: rejectWorkerError,
      }),
      workerError,
    ]);
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
      preserve_interword_spaces: "1",
    });
    const read = async (options) => {
      const { data } = await worker.recognize(image, options);
      return data.text;
    };
    const full = await read();
    const fields = utilityBillPdfFields(
      full.split(/\r?\n/).map((text) => ({ text, page: 1 })),
    );
    if (embeddedKind !== "water" && fields.kind !== "water") return { full };
    const focused = await read({
      rectangle: {
        left: Math.round(width * 0.049),
        top: Math.round(height * 0.45),
        width: Math.round(width * 0.315),
        height: Math.round(height * 0.245),
      },
    });
    const issueDate = await read({
      rectangle: {
        left: Math.round(width * 0.26),
        top: Math.round(height * 0.29),
        width: Math.round(width * 0.095),
        height: Math.round(height * 0.045),
      },
    });
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE });
    const amount = await read({
      rectangle: {
        left: Math.round(width * 0.052),
        top: Math.round(height * 0.651),
        width: Math.round(width * 0.171),
        height: Math.round(height * 0.02),
      },
    });
    return { full, focused, issueDate, amount };
  } finally {
    await worker?.terminate();
    await task.destroy();
  }
}

recognizePdf(process.argv[2], process.argv[3]).then(
  (result) => console.log(JSON.stringify(result)),
  (error) => {
    const missing = [
      "ENOENT",
      "MODULE_NOT_FOUND",
      "ERR_MODULE_NOT_FOUND",
    ].includes(error.code);
    console.error(
      missing ? "utility_import_pdf_tools" : "utility_import_needs_review",
    );
    process.exit(1);
  },
);
