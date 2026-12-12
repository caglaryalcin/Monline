const { execFile } = require("node:child_process");
const fs = require("node:fs/promises");
const path = require("node:path");
const { promisify } = require("node:util");
const {
  utilityBillPdfFields,
} = require("./domain/lib/pure/utility-bill-pdf.mts");

const exec = promisify(execFile);
const run = (file, args) =>
  exec(file, args, {
    timeout: 45000,
    maxBuffer: 2 * 1024 * 1024,
    windowsHide: true,
  });
const lines = (text) =>
  text
    .split("\f")
    .flatMap((page, index) =>
      page.split(/\r?\n/).map((text) => ({ text, page: index + 1 })),
    );
const complete = (fields) =>
  fields.kind &&
  fields.month &&
  fields.usage !== undefined &&
  fields.amount !== undefined;
const hasPrintedPrice = (fields) =>
  (fields.kind !== "water" || fields.water_unit_price !== undefined) &&
  (fields.kind !== "gas" || fields.gas_unit_price !== undefined);

async function developmentPdfText(bytes) {
  const { getDocument } =
    await import("../../web/node_modules/pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: new Uint8Array(bytes) });
  const result = [];
  try {
    const pdf = await task.promise;
    for (let number = 1; number <= Math.min(pdf.numPages, 4); number++) {
      const page = await pdf.getPage(number);
      const { items } = await page.getTextContent();
      const positions = items
        .filter((item) => "str" in item && item.str.trim())
        .sort((a, b) => b.transform[5] - a.transform[5]);
      const rows = [];
      for (const item of positions) {
        const last = rows.at(-1);
        if (last && last.y - item.transform[5] < 2.5) last.items.push(item);
        else rows.push({ y: item.transform[5], items: [item] });
      }
      for (const row of rows)
        result.push({
          page: number,
          text: row.items
            .sort((a, b) => a.transform[4] - b.transform[4])
            .map((item) => item.str)
            .join(" "),
        });
      page.cleanup();
    }
    return result;
  } finally {
    await task.destroy();
  }
}

async function developmentPdfOcr(filename, embedded, kind) {
  let recognized;
  try {
    const { stdout } = await run(process.execPath, [
      path.join(__dirname, "utility-pdf-ocr.cjs"),
      filename,
      kind ?? "",
    ]);
    recognized = JSON.parse(stdout.trim().split(/\r?\n/).at(-1));
  } catch (error) {
    throw new Error(
      error.stderr?.trimEnd().endsWith("utility_import_pdf_tools")
        ? "utility_import_pdf_tools"
        : "utility_import_needs_review",
    );
  }
  return resolveDevelopmentPdfOcr(embedded, recognized);
}

const normalizedOcr = (value) =>
  value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/ı/g, "i")
    .toLowerCase();

function supportedReading(readings) {
  const read = readings.filter((value) => value !== undefined);
  const counts = new Map();
  for (const value of read) counts.set(value, (counts.get(value) ?? 0) + 1);
  const supported = [...counts].filter(([, count]) => count > read.length / 2);
  return supported[0]?.[0];
}

function printedWaterAmount(source) {
  const amounts = new Set(
    source.flatMap(({ text }) => {
      const match =
        /\bdonem\s+tutar[i1l]?\s*[:=–—-]?\s*(\d+(?:[. ,]\d{3})*)[.,](\d{2})(?:\s*(?:t[l1]|7l)\b|\s*$)/.exec(
          normalizedOcr(text),
        );
      return match
        ? [Number(`${match[1].replace(/[. ,]/g, "")}.${match[2]}`)]
        : [];
    }),
  );
  return amounts.size === 1 ? [...amounts][0] : undefined;
}

function printedWaterPeriod(source) {
  const periods = new Set(
    source.flatMap(({ text }) => {
      const match =
        /\bdonem\s*[:=–—-]?\s*(20\d{2})\s*(0[1-9]|1[0-2])(?!\d)/.exec(
          normalizedOcr(text),
        );
      return match ? [`${match[1]}-${match[2]}`] : [];
    }),
  );
  return periods.size === 1 ? [...periods][0] : undefined;
}

function printedTaxUsage(source) {
  for (const { text } of source) {
    const match = /\bctv\s*m\s*[3?*']\s*[:=–—-]?\s*(\d+[.,]\d{2})(?!\d)/.exec(
      normalizedOcr(text),
    );
    if (match) return Number(match[1].replace(",", "."));
  }
}

function resolveDevelopmentPdfOcr(embedded, recognized) {
  const combined = [...embedded, ...lines(recognized.full)];
  const recovered = utilityBillPdfFields(combined);
  if (!recognized.focused) return recovered;
  const focusedLines = [...embedded, ...lines(recognized.focused)];
  const provider = combined.filter(({ text }) => /\besube\.iski\./i.test(text));
  const focused = utilityBillPdfFields([...provider, ...focusedLines]);
  if (focused.kind !== "water" && recovered.kind !== "water") return recovered;
  if (!provider.length) {
    return {
      ...focused,
      kind: "water",
      usage: focused.usage ?? recovered.usage,
      amount: supportedReading([focused.amount, recovered.amount]),
      currency: focused.currency ?? recovered.currency,
      month: supportedReading([focused.month, recovered.month]),
      water_unit_price: supportedReading([
        focused.water_unit_price,
        recovered.water_unit_price,
      ]),
    };
  }
  const header = utilityBillPdfFields([
    ...provider,
    ...lines(recognized.issueDate),
  ]);
  const dates = [header.month, focused.month, recovered.month];
  const period = printedWaterPeriod([...combined, ...focusedLines]);
  const matchingPeriod = period && dates.includes(period) ? period : undefined;
  const taxUsage = printedTaxUsage(focusedLines);
  const usageReadings = [focused.usage, recovered.usage];
  const usage =
    taxUsage !== undefined && usageReadings.includes(taxUsage)
      ? taxUsage
      : taxUsage === undefined
        ? supportedReading(usageReadings)
        : undefined;
  const amount = supportedReading([
    printedWaterAmount(focusedLines),
    printedWaterAmount(combined),
    printedWaterAmount(lines(recognized.amount)),
  ]);
  const confirmedDate = supportedReading(dates);
  const conflictingYears = new Set(
    dates.filter(Boolean).map((month) => month.slice(0, 4)),
  );
  const hasDateSupport =
    conflictingYears.size <= 1 &&
    (!period ||
      dates.filter((month) => month && month === confirmedDate).length >= 2);
  return {
    kind: "water",
    usage,
    amount,
    currency: focused.currency ?? recovered.currency ?? "TRY",
    water_unit_price: supportedReading([
      focused.water_unit_price,
      recovered.water_unit_price,
    ]),
    month: matchingPeriod ?? (hasDateSupport ? confirmedDate : undefined),
    invoiceIdentity: focused.invoiceIdentity ?? recovered.invoiceIdentity,
  };
}

async function extractPdf(filename, directory, bytes) {
  if (!bytes.subarray(0, 1024).includes("%PDF-"))
    throw new Error("utility_import_invalid_pdf");

  let embedded;
  try {
    const { stdout } = await run("pdftotext", [
      "-layout",
      "-enc",
      "UTF-8",
      "-f",
      "1",
      "-l",
      "4",
      filename,
      "-",
    ]);
    embedded = lines(stdout);
  } catch (error) {
    if (error.code !== "ENOENT") throw new Error("utility_import_invalid_pdf");
    try {
      embedded = await developmentPdfText(bytes);
    } catch (fallbackError) {
      throw new Error(
        fallbackError.code === "ERR_MODULE_NOT_FOUND"
          ? "utility_import_pdf_tools"
          : "utility_import_invalid_pdf",
      );
    }
  }
  const extracted = utilityBillPdfFields(embedded);
  if (complete(extracted) && hasPrintedPrice(extracted)) return extracted;
  const combinePrice = (recovered) => {
    const fields = complete(extracted) ? extracted : recovered;
    if (fields.kind === "water")
      return {
        ...fields,
        water_unit_price:
          extracted.water_unit_price ?? recovered.water_unit_price,
      };
    if (fields.kind === "gas")
      return {
        ...fields,
        gas_unit_price: extracted.gas_unit_price ?? recovered.gas_unit_price,
      };
    return fields;
  };

  const image = path.join(directory, "invoice-page");
  const render = [
    "-png",
    "-f",
    "1",
    "-l",
    "1",
    "-scale-to",
    "2400",
    "-singlefile",
  ];
  const readImage = async () =>
    lines(
      (
        await run("tesseract", [
          `${image}.png`,
          "stdout",
          "-l",
          "tur",
          "--psm",
          "6",
        ])
      ).stdout,
    );
  try {
    await run("pdftoppm", [...render, filename, image]);
    const recovered = utilityBillPdfFields([
      ...embedded,
      ...(await readImage()),
    ]);
    if (complete(recovered) && hasPrintedPrice(recovered))
      return combinePrice(recovered);
    if (recovered.kind === "water") {
      const header = (await fs.readFile(`${image}.png`)).subarray(0, 24);
      const width = header.readUInt32BE(16),
        height = header.readUInt32BE(20);
      await run("pdftoppm", [
        ...render,
        "-x",
        String(Math.round(width * 0.049)),
        "-y",
        String(Math.round(height * 0.45)),
        "-W",
        String(Math.round(width * 0.315)),
        "-H",
        String(Math.round(height * 0.245)),
        filename,
        image,
      ]);
      const focused = utilityBillPdfFields([
        ...embedded,
        ...(await readImage()),
      ]);
      if (
        focused.kind === "water" &&
        focused.usage !== undefined &&
        focused.amount !== undefined
      )
        return combinePrice({
          ...focused,
          month: focused.month ?? recovered.month,
          invoiceIdentity: focused.invoiceIdentity ?? recovered.invoiceIdentity,
          water_unit_price: supportedReading([
            focused.water_unit_price,
            recovered.water_unit_price,
          ]),
        });
    }
    return combinePrice(recovered);
  } catch (error) {
    if (error.code === "ENOENT") {
      try {
        return combinePrice(
          await developmentPdfOcr(filename, embedded, extracted.kind),
        );
      } catch (fallbackError) {
        if (complete(extracted)) return extracted;
        throw fallbackError;
      }
    }
    if (complete(extracted)) return extracted;
    throw new Error("utility_import_needs_review");
  } finally {
    await fs.rm(`${image}.png`, { force: true });
  }
}

module.exports = { extractPdf, resolveDevelopmentPdfOcr };
