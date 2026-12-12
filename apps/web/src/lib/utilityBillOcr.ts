import type { PDFDocumentProxy } from "pdfjs-dist";
import { createWorker, OEM, PSM, type Worker } from "tesseract.js";

import type { StatementLine } from "@/lib/statements";
import { utilityBillPdfFields } from "@/lib/utilityBillPdf";

export async function recognizeUtilityBillPages(
  pdf: PDFDocumentProxy,
  embeddedLines: StatementLine[],
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const assets = new URL(`${import.meta.env.BASE_URL}utility-bill-ocr/`, document.baseURI).href;
  const canvas = document.createElement("canvas");
  let worker: Worker | undefined;
  let finished = false;
  let interrupt: (reason: unknown) => void = () => {};
  const interrupted = new Promise<never>((_, reject) => {
    interrupt = reject;
  });
  const onAbort = () => interrupt(signal.reason);
  signal.addEventListener("abort", onAbort, { once: true });
  const deadline = window.setTimeout(
    () => interrupt(new Error("utility_bill_ocr_timeout")),
    45_000,
  );

  try {
    const engine = await Promise.race([
      createWorker("tur", OEM.LSTM_ONLY, {
        workerPath: `${assets}worker.min.js`,
        corePath: assets,
        langPath: assets,
        workerBlobURL: false,
        errorHandler: interrupt,
      }).then((ready) => {
        if (finished) void ready.terminate();
        else worker = ready;
        return ready;
      }),
      interrupted,
    ]);
    await Promise.race([
      engine.setParameters({
        tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
        preserve_interword_spaces: "1",
      }),
      interrupted,
    ]);

    const lines: StatementLine[] = [];
    const read = async (image: HTMLCanvasElement, page: number) => {
      const { data } = await Promise.race([engine.recognize(image), interrupted]);
      return data.text.split("\n").flatMap((text) => (text.trim() ? [{ text, page }] : []));
    };
    for (let pageNumber = 1; pageNumber <= Math.min(pdf.numPages, 4); pageNumber++) {
      signal.throwIfAborted();
      const page = await pdf.getPage(pageNumber);
      try {
        const size = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({
          scale: Math.min(3, 2600 / Math.max(size.width, size.height)),
        });
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const render = page.render({ canvas, viewport });
        try {
          await Promise.race([render.promise, interrupted]);
        } catch (error) {
          render.cancel();
          throw error;
        }
        const fullPage = await read(canvas, pageNumber);
        const fullFields = utilityBillPdfFields([...embeddedLines, ...fullPage]);
        if (fullFields.kind === "water") {
          // The printed İSKİ bill is on the left of the payment instructions and branch directory.
          const table = document.createElement("canvas");
          table.width = Math.round(canvas.width * 0.315);
          table.height = Math.round(canvas.height * 0.245);
          try {
            table
              .getContext("2d")
              ?.drawImage(
                canvas,
                Math.round(canvas.width * 0.049),
                Math.round(canvas.height * 0.45),
                table.width,
                table.height,
                0,
                0,
                table.width,
                table.height,
              );
            const focused = await read(table, pageNumber);
            const fields = utilityBillPdfFields([...embeddedLines, ...focused]);
            if (
              fields.kind === "water" &&
              fields.usage !== undefined &&
              fields.amount !== undefined
            ) {
              if (fields.month || !fullFields.month) return focused;
              if (fullFields.usage !== undefined && fullFields.amount !== undefined) return fullPage;
              return [...focused, ...fullPage];
            }
          } finally {
            table.width = table.height = 0;
          }
        }
        lines.push(...fullPage);
      } finally {
        page.cleanup();
      }
    }
    return lines;
  } finally {
    finished = true;
    window.clearTimeout(deadline);
    signal.removeEventListener("abort", onAbort);
    canvas.width = canvas.height = 0;
    await worker?.terminate();
  }
}
