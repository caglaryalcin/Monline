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
const hasTariffFields = (fields) =>
  (fields.kind !== "water" || fields.water_unit_price !== undefined) &&
  (fields.kind !== "gas" ||
    (fields.gas_unit_price !== undefined && fields.gas_energy_kwh !== undefined));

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

function printedWaterMoney(source, label, fractions) {
  const value = new RegExp(
    `^${label}\\s*[:=–—-]?\\s*(\\d+(?:[. ,]\\d{3})*)[., ](\\d{${fractions}})(?:\\s*(?:t[l1]|7l)\\b|\\s*$)`,
  );
  const amounts = new Set(
    source.flatMap(({ text }) => {
      const match = value.exec(normalizedOcr(text).trim());
      return match
        ? [Number(`${match[1].replace(/[. ,]/g, "")}.${match[2]}`)]
        : [];
    }),
  );
  return amounts.size === 1 ? [...amounts][0] : undefined;
}

const printedWaterAmount = (source) =>
  printedWaterMoney(source, String.raw`donem\s+tutar[i1l]?`, "2");
const printedWaterRate = (source) =>
  printedWaterMoney(source, String.raw`su\s+birim\s+fiyati`, "1,2");
const printedWaterCharge = (source) =>
  printedWaterMoney(source, String.raw`su\s+bedeli`, "1,2");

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

function printedIskiIssueMonth(source, period) {
  const header = source.map(({ text }) => normalizedOcr(text).trim()).join(" ");
  const date =
    /^belge\s+tarihi\s*[:=]?\s*(\d{2})([./1-])(\d{2})([./1-])(20\d{2})\b/.exec(
      header,
    );
  if (!date) return;
  const [, day, firstSeparator, month, secondSeparator, year] = date;
  const invoiceMonth = `${year}-${month}`;
  if (
    firstSeparator === "1" &&
    secondSeparator === "1" &&
    period !== invoiceMonth
  )
    return;
  const iso = `${invoiceMonth}-${day}`;
  const parsed = new Date(`${iso}T12:00:00Z`);
  if (Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === iso)
    return invoiceMonth;
}

function highContrastImage(gray, threshold) {
  const dimensions = /^P5\s+(\d+)\s+(\d+)\s+255\n/.exec(
    gray.toString("ascii", 0, 64),
  );
  if (!dimensions) return;
  const width = Number(dimensions[1]);
  const height = Number(dimensions[2]);
  const pixels = gray.subarray(dimensions[0].length);
  if (pixels.length !== width * height) return;
  const margin = 12;
  const stride = width + 2 * margin;
  const padded = Buffer.alloc(stride * (height + 2 * margin), 255);
  for (let row = 0; row < height; row++) {
    const start = (row + margin) * stride + margin;
    for (let column = 0; column < width; column++)
      padded[start + column] =
        pixels[row * width + column] < threshold ? 0 : 255;
  }
  const header = `P5\n${stride} ${height + 2 * margin}\n255\n`;
  return Buffer.concat([Buffer.from(header), padded]);
}

const isolatedPrice = (text) => {
  const value = text.trim();
  if (/^\d+[.,]\d{1,2}$/.test(value)) return Number(value.replace(",", "."));
};
const closePrintedAmount = (first, second) => {
  const left = first.toFixed(2);
  const right = second.toFixed(2);
  return (
    left.length === right.length &&
    [...left].filter((digit, index) => digit !== right[index]).length <= 1
  );
};

async function readIskiPdf(renderArea, recovered, provider, fullLines) {
  const readArea = async (area, scale, options) =>
    lines(await renderArea(area, scale, options));
  const header = await readArea([0.26, 0.29, 0.095, 0.045], 1);
  const table = await readArea([0.049, 0.45, 0.315, 0.245], 1);
  const chargesArea = [0.066, 0.568, 0.158, 0.105];
  const charges = await readArea(chargesArea, 2);
  const meter = await readArea([0.222, 0.567, 0.138, 0.088], 1);
  // The e-Şube printout has the charge and meter tables in adjacent columns.
  // Require the labels from those columns before using their cropped readings.
  const billedAmount = printedWaterAmount(charges);
  const meterUsage = utilityBillPdfFields([...provider, ...meter]).usage;
  if (billedAmount === undefined && meterUsage === undefined) return;

  const focused = utilityBillPdfFields([...provider, ...table]);
  const period = printedWaterPeriod(meter) ?? printedWaterPeriod(table);
  const meterMonth = utilityBillPdfFields([...provider, ...meter]).month;
  const month =
    printedIskiIssueMonth(header, period) ??
    (period && [meterMonth, focused.month].includes(period)
      ? period
      : undefined) ??
    supportedReading([meterMonth, focused.month, recovered.month]);
  const taxUsage = printedTaxUsage([...meter, ...table]);
  const usages = [meterUsage, focused.usage, recovered.usage];
  const usage =
    taxUsage !== undefined && usages.includes(taxUsage)
      ? taxUsage
      : supportedReading(usages);

  const printedAmounts = [
    billedAmount,
    printedWaterAmount(table),
    printedWaterAmount(fullLines),
  ];
  let amount = supportedReading(printedAmounts);
  if (printedAmounts.some((value) => value !== undefined)) {
    // The blue security pattern can obscure a digit in the printed total.
    const amountArea = [0.1623, 0.65625, 0.0442, 0.00958];
    const first = isolatedPrice(
      await renderArea(amountArea, 1, { contrast: 165 }),
    );
    const second = isolatedPrice(
      await renderArea(amountArea, 1.5, { contrast: 165 }),
    );
    if (
      first !== undefined &&
      first === second &&
      amount !== first &&
      printedAmounts.some(
        (value) => value !== undefined && closePrintedAmount(value, first),
      )
    ) {
      const adaptiveAmount = printedWaterAmount(
        await readArea(chargesArea, 2, { adaptive: true }),
      );
      amount =
        adaptiveAmount !== undefined && adaptiveAmount === billedAmount
          ? adaptiveAmount
          : first;
    }
  }
  let rates = [
    printedWaterRate(charges),
    printedWaterRate(table),
    printedWaterRate(fullLines),
  ];
  const waterCharges = [printedWaterCharge(charges), printedWaterCharge(table)];
  if (amount === undefined || supportedReading(rates) === undefined) {
    const largerTable = await readArea([0.044, 0.445, 0.325, 0.255], 2);
    const chargesAlternate = await readArea(chargesArea, 1.5);
    amount ??= supportedReading([
      billedAmount,
      printedWaterAmount(largerTable),
      printedWaterAmount(chargesAlternate),
    ]);
    rates = [
      ...rates,
      printedWaterRate(largerTable),
      printedWaterRate(chargesAlternate),
    ];
    waterCharges.push(
      printedWaterCharge(largerTable),
      printedWaterCharge(chargesAlternate),
    );
  }
  const matchesCharge = (rate) =>
    usage > 0 &&
    waterCharges.some((charge) => Math.abs(rate * usage - charge) < 0.015);
  const matchedRate = supportedReading(rates.filter(matchesCharge));
  const recordedRate = supportedReading(rates);
  let waterUnitPrice = matchedRate ?? recordedRate;
  if (
    matchedRate === undefined &&
    waterCharges.some((charge) => charge !== undefined)
  ) {
    const focusedRate = isolatedPrice(
      await renderArea([0.172, 0.57417, 0.034, 0.01], 1, { contrast: 165 }),
    );
    if (matchesCharge(focusedRate)) waterUnitPrice = focusedRate;
    else {
      const largerRate = isolatedPrice(
        await renderArea([0.16873, 0.57375, 0.03827, 0.01042], 2, {
          contrast: 145,
        }),
      );
      if (matchesCharge(largerRate)) waterUnitPrice = largerRate;
    }
  }
  return {
    kind: "water",
    month,
    usage,
    amount,
    currency: "TRY",
    water_unit_price: waterUnitPrice,
    invoiceIdentity: focused.invoiceIdentity ?? recovered.invoiceIdentity,
  };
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
  if (complete(extracted) && hasTariffFields(extracted)) return extracted;
  const combineTariffFields = (recovered) => {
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
        gas_energy_kwh: extracted.gas_energy_kwh ?? recovered.gas_energy_kwh,
      };
    return fields;
  };

  const image = path.join(directory, "invoice-page");
  const grayImage = `${image}.pgm`;
  const render = ["-f", "1", "-l", "1", "-singlefile"];
  const readImage = async (imagePath, psm, variables) =>
    (
      await run("tesseract", [
        imagePath,
        "stdout",
        "-l",
        "tur",
        "--psm",
        psm,
        ...variables.flatMap((value) => ["-c", value]),
      ])
    ).stdout;
  try {
    await run("pdftoppm", [
      "-png",
      ...render,
      "-scale-to",
      "2400",
      filename,
      image,
    ]);
    const readPage = (adaptive) =>
      readImage(`${image}.png`, "6", [
        "preserve_interword_spaces=1",
        ...(adaptive ? ["thresholding_method=1"] : []),
      ]);
    const fullLines = [...embedded, ...lines(await readPage())];
    const recovered = utilityBillPdfFields(fullLines);
    if (recovered.kind === "water") {
      const header = (await fs.readFile(`${image}.png`)).subarray(0, 24);
      const width = header.readUInt32BE(16);
      const height = header.readUInt32BE(20);
      const renderArea = async (
        [left, top, w, h],
        scale,
        { contrast, adaptive } = {},
      ) => {
        const pixels = (size) => Math.round(size * scale);
        const cropWidth = pixels(width * w);
        const cropHeight = pixels(height * h);
        await run("pdftoppm", [
          contrast === undefined ? "-png" : "-gray",
          ...render,
          "-scale-to",
          String(pixels(2400)),
          "-x",
          String(pixels(width * left)),
          "-y",
          String(pixels(height * top)),
          "-W",
          String(cropWidth),
          "-H",
          String(cropHeight),
          filename,
          image,
        ]);
        if (contrast === undefined) return readPage(adaptive);
        const gray = highContrastImage(await fs.readFile(grayImage), contrast);
        if (!gray) return "";
        await fs.writeFile(grayImage, gray);
        return readImage(grayImage, "7", [
          "tessedit_char_whitelist=0123456789.,",
        ]);
      };
      const provider = fullLines.filter(({ text }) =>
        /\besube\.iski\./i.test(text),
      );
      if (provider.length) {
        const fields = await readIskiPdf(
          renderArea,
          recovered,
          provider,
          fullLines,
        );
        if (fields) return combineTariffFields(fields);
      }
      if (complete(recovered) && hasTariffFields(recovered))
        return combineTariffFields(recovered);
      const focused = utilityBillPdfFields([
        ...embedded,
        ...lines(await renderArea([0.049, 0.45, 0.315, 0.245], 1)),
      ]);
      if (
        focused.kind === "water" &&
        focused.usage !== undefined &&
        focused.amount !== undefined
      )
        return combineTariffFields({
          ...focused,
          month: focused.month ?? recovered.month,
          invoiceIdentity: focused.invoiceIdentity ?? recovered.invoiceIdentity,
          water_unit_price: supportedReading([
            focused.water_unit_price,
            recovered.water_unit_price,
          ]),
        });
    }
    return combineTariffFields(recovered);
  } catch (error) {
    if (error.code === "ENOENT") {
      try {
        return combineTariffFields(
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
    await Promise.all([
      fs.rm(`${image}.png`, { force: true }),
      fs.rm(grayImage, { force: true }),
    ]);
  }
}

module.exports = { extractPdf, resolveDevelopmentPdfOcr };
