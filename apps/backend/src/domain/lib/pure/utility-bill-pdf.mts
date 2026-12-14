export const UTILITY_BILL_KINDS = ["electricity", "gas", "water"] as const;
export const ELECTRICITY_TIERS = ["low", "high"] as const;
export type UtilityBillKind = (typeof UTILITY_BILL_KINDS)[number];
export type ElectricityTierKey = (typeof ELECTRICITY_TIERS)[number];
export interface ElectricityTier {
  usage: number;
  amount: number;
  rate: number;
}
export type ElectricityTiers = Partial<
  Record<ElectricityTierKey, ElectricityTier>
>;

type StatementLine = { text: string; page: number };

function isValidISODate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

const decimal = String.raw`(?:\d{1,3}(?:[ .]\d{3})+(?:,\d{1,6})?|\d+(?:[.,]\d{1,6})?)`;
const receiptDecimal = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,6})?`;
const currency = String.raw`(?:try|tl|₺|usd|\$|eur|€|gbp|£)`;
const dayFirstDate = String.raw`(\d{1,2})\s*[./-]\s*(\d{1,2})\s*[./-]\s*(\d{4})\b`;
const receiptInvoiceDate = /\bfatura tarihi\s*\/\s*donemi\b/;
const receiptEnergyTotal = /\bt\.\s*enerji bedeli\b/;
const electricityTierLabel =
  /\benerji\s+bedeli\s*[-–—]?\s*(dusuk|yuksek)\b|\b(dusuk|yuksek)\s+kademe\b/;

export function suggestedUtilityBillKind(
  kinds: readonly (UtilityBillKind | undefined)[],
) {
  const [kind] = kinds;
  return kind && kinds.every((candidate) => candidate === kind)
    ? kind
    : undefined;
}

function matchingField<T>(
  lines: StatementLine[],
  labels: RegExp[],
  parse: (value: string) => T | undefined,
) {
  for (const label of labels) {
    const matches = new Map<string, T>();
    for (const [index, line] of lines.entries()) {
      const match = label.exec(line.text);
      if (!match) continue;
      const rest = line.text
        .slice(match.index + match[0].length)
        .trim()
        .replace(/^[:=]\s*/, "");
      const next = lines[index + 1];
      const onlyUnit = new RegExp(
        `^\\(?(${currency}|kwh|s?m3)\\)?\\s*[:=]?$`,
      ).test(rest);
      const value = parse(
        next?.page === line.page && (!rest || onlyUnit)
          ? `${rest} ${next.text}`.trim()
          : rest,
      );
      if (value !== undefined) matches.set(JSON.stringify(value), value);
    }
    if (matches.size)
      return matches.size === 1 ? matches.values().next().value : undefined;
  }
}

function billNumber(value: string) {
  const plain = value.replace(/ /g, "");
  if (plain.includes(","))
    return Number(plain.replace(/\./g, "").replace(",", "."));
  if (/^[1-9]\d{0,2}(?:\.\d{3})+$/.test(plain))
    return Number(plain.replace(/\./g, ""));
  return Number(plain);
}

function receiptNumber(value: string) {
  return Number(value.replace(/,/g, ""));
}

function billDate(value: string) {
  const date = new RegExp(`^${dayFirstDate}`).exec(value);
  if (date) {
    const iso = `${date[3]}-${date[2].padStart(2, "0")}-${date[1].padStart(2, "0")}`;
    return isValidISODate(iso) ? iso : undefined;
  }
  const iso = /^(\d{4}-\d{2}-\d{2})\b/.exec(value)?.[1];
  return iso && isValidISODate(iso) ? iso : undefined;
}

function iskiBillDate(value: string) {
  const date = value
    .replace(/^[-–—]\s*/, "")
    .replace(/^(\d{2})(\d{2})\s*([./-])\s*(?=\d{4}\b)/, "$1$3$2$3");
  return billDate(date);
}

function electricityTierTable(lines: StatementLine[], isReceipt: boolean) {
  const header = lines.findIndex(({ text }) =>
    (isReceipt
      ? electricityTierLabel
      : /\btuketim\s*\(kwh\).*bedel\s*\(tl\)/
    ).test(text),
  );
  if (header < 0) return;
  const page = lines[header].page;
  const totalLabel = isReceipt
    ? receiptEnergyTotal
    : /\btoplam enerji bedeli\b/;
  const footer = lines.findIndex(
    ({ text, page: rowPage }, index) =>
      index > header && rowPage === page && totalLabel.test(text),
  );
  if (footer === -1) return;
  const total = new RegExp(
    `${totalLabel.source}\\s*[:=]?\\s*([\\d.,]+)\\b`,
  ).exec(lines[footer].text);
  if (!total) return;

  const parseNumber = isReceipt ? receiptNumber : billNumber;
  let activeTier: ElectricityTierKey | undefined;
  const rows: (ElectricityTier & { tier?: ElectricityTierKey })[] = [];
  for (const { text, page: rowPage } of lines.slice(
    isReceipt ? header : header + 1,
    footer,
  )) {
    if (rowPage !== page) continue;
    const label = electricityTierLabel.exec(text);
    if (label) activeTier = (label[1] || label[2]) === "dusuk" ? "low" : "high";
    const cells =
      /(?:^|\s)([\d.,]+)\s+(\d+[.,]\d{1,8})\s+([\d.,]+)(?:\s*(?:tl|₺))?$/.exec(
        text,
      );
    if (!cells) continue;
    rows.push({
      tier: activeTier,
      usage: parseNumber(cells[1]),
      rate: Number(cells[2].replace(",", ".")),
      amount: parseNumber(cells[3]),
    });
    activeTier = undefined;
  }
  const tierAmount = rows.reduce(
    (sum, row) => sum + Math.round(row.amount * 100),
    0,
  );
  if (!rows.length || tierAmount !== Math.round(parseNumber(total[1]) * 100))
    return;

  const usage = Number(
    rows.reduce((sum, row) => sum + row.usage, 0).toFixed(6),
  );
  const tiers: ElectricityTiers = {};
  for (const { tier, ...data } of rows) {
    if (!tier || tiers[tier]) return { usage };
    tiers[tier] = data;
  }
  return { usage, tiers };
}

export function utilityBillPdfFields(source: StatementLine[]) {
  const lines = source.flatMap(({ text, page }) =>
    text
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .replace(/ı/g, "i")
      .toLowerCase()
      .split("\n")
      .map((text) => ({ text: text.trim().replace(/\s+/g, " "), page })),
  );
  const text = lines.map((line) => line.text).join("\n");
  const isIski =
    /\besube\.iski\.(?:gov\.tr|istanbul)\b/.test(text) ||
    (/\btuketim bilgileri\b/.test(text) &&
      /\b(?:iski|su birim fiyati)\b/.test(text));
  const isReceipt =
    receiptInvoiceDate.test(text) && receiptEnergyTotal.test(text);
  const isCkBogazici = /\bck bogazici elektrik\b/.test(text);
  const numberPattern = isReceipt ? receiptDecimal : decimal;
  const parseNumber = isReceipt ? receiptNumber : billNumber;
  const kind: UtilityBillKind | undefined = isIski
    ? "water"
    : isCkBogazici || isReceipt
      ? "electricity"
      : /\b(?:dogal\s*gaz faturasi|sayactan olculen hacim\s*\(m3\)\s*\d+)\b/.test(
            text,
          )
        ? "gas"
        : /\b(?:su faturasi|su tuketimi|su ve kanalizasyon|atik\s*su)\b/.test(
              text,
            )
          ? "water"
          : /\b(?:elektrik|kwh)\b/.test(text) && !/\bm3\b/.test(text)
            ? "electricity"
            : undefined;
  const readUsage = (unit: string, labels: RegExp[] = []) =>
    matchingField(
      lines,
      [
        ...labels,
        /\b(?:duzeltilmis|toplam|bu donem|faturalanan|donem)\s+tuketim(?:i)?(?:\s+miktari)?\b/,
        /\b(?:su|gaz|elektrik|aktif|net)\s+tuketim(?:i)?(?:\s+miktari)?\b/,
        /\btuketim(?:i)?(?:\s+miktari)?\b/,
      ],
      (value) => {
        const leadingUnit = new RegExp(`^\\(?(${unit})\\)?\\s*[:=]?\\s*`);
        const withUnit = new RegExp(
          `^(${numberPattern})\\s*\\(?${unit}\\)?(?:\\b|$)`,
        );
        const matched =
          withUnit.exec(value)?.[1] ??
          (leadingUnit.test(value)
            ? new RegExp(`^(${numberPattern})(?![.,\\d])`).exec(
                value.replace(leadingUnit, ""),
              )?.[1]
            : undefined);
        if (matched !== undefined) return parseNumber(matched);
      },
    );
  const electricity =
    kind === "electricity" ? electricityTierTable(lines, isReceipt) : undefined;
  const usage =
    kind === "electricity"
      ? (electricity?.usage ?? readUsage("kwh"))
      : kind === "gas"
        ? readUsage("s?m3", [/\bsayactan olculen hacim\b/])
        : kind === "water"
          ? (matchingField(
              lines,
              [isIski ? /\btoplam\s+m\s*[3?*]/ : /\btoplam\s+m3\b/],
              (value) => {
                const match = new RegExp(`^(${decimal})(?![.,\\d])`).exec(
                  value,
                );
                if (match) return billNumber(match[1]);
              },
            ) ?? readUsage("m3"))
          : undefined;
  const waterUnitPrice =
    kind === "water"
      ? matchingField(
          lines,
          [/^(?:icme\s+)?su\s+birim\s+fiyati\b/],
          (value) => {
            const price = value
              .replace(/^[-–—]\s*/, "")
              .replace(/([.,]\d{2})\s*7l\b/, "$1 tl");
            const match = new RegExp(
              `^(${decimal})(?![.,\\d])(?:\\s*(?:tl|try|₺)(?!\\w)|\\s*$)`,
            ).exec(price);
            return match ? billNumber(match[1]) : undefined;
          },
        )
      : undefined;
  const gasUnitPrice =
    kind === "gas"
      ? matchingField(
          lines,
          [
            /\btuk\s*\.?\s*don\s*\.?\s*per\s*\.?\s*st\s*s\s*\.?\s*fiy\s*\.?\s*\(\s*tl\s*\/\s*kwh\s*\)/,
          ],
          (value) => {
            const match = /^(\d+(?:[.,]\d{1,8})?)(?=\s|$)/.exec(value);
            return match ? Number(match[1].replace(",", ".")) : undefined;
          },
        )
      : undefined;
  const gasEnergy =
    kind === "gas" ? readUsage("kwh", [/\btuketilen\s+enerji\s+miktari\b/]) : undefined;
  const cost = matchingField(
    lines,
    [
      ...(kind === "water" ? [/\bdonem tutari\b/] : []),
      /\b(?:bu donem|cari donem)\s+(?:fatura\s+)?tutari\b/,
      /^(?:toplam\s+)?fatura\s+(?:tutari|bedeli)\b/,
      /\b(?:toplam\s+)?fatura\s+(?:tutari|bedeli)\b/,
      /\b(?:odenecek(?:\s+toplam)?\s+tutar|genel toplam)\b/,
    ],
    (value) => {
      if (isIski)
        value = value
          .replace(/^[-–—]\s*/, "")
          .replace(/([.,]\d{2})\s*7l\b/, "$1 tl");
      const match = new RegExp(
        `^(?:\\(?(${currency})\\)?\\s*[:=]?\\s*)?(${numberPattern})(?![.,\\d])(?:\\s*(${currency}))?`,
      ).exec(value);
      if (!match || /^\s*%/.test(value.slice(match[0].length))) return;
      const marker = match[1] || match[3] || "";
      return {
        amount: parseNumber(match[2]),
        currency: /^(usd|\$)$/.test(marker)
          ? "USD"
          : /^(eur|€)$/.test(marker)
            ? "EUR"
            : /^(gbp|£)$/.test(marker)
              ? "GBP"
              : "TRY",
      };
    },
  );
  const invoiceDate =
    matchingField(
      lines,
      [
        /^fatura (?:kesim |duzenleme )?tarihi(?:\s*\/\s*donemi)?\b/,
        /^(?:duzenleme|tanzim|tahakkuk) tarihi\b/,
        ...(isCkBogazici ? [/^fatura donemi\b/] : []),
      ],
      billDate,
    ) ??
    (isIski
      ? matchingField(
          lines,
          [/\bfatura tarihi\b/, /^belge tarihi\b/],
          iskiBillDate,
        )
      : undefined);
  const provider = isIski
    ? "iski"
    : isCkBogazici
      ? "ck-bogazici"
      : kind === "gas" && /\bigdas\b/.test(text)
        ? "igdas"
        : undefined;
  const identifier = (value: string) =>
    /^([a-z0-9][a-z0-9./-]{3,})(?:\s|$)/.exec(value)?.[1];
  const invoiceNumber = matchingField(
    lines,
    [/^fatura (?:numarasi\b|no\b\.?)/],
    identifier,
  );
  const account = matchingField(
    lines,
    [
      /^(?:sozlesme hesap|sozlesme hesabi|sozlesme|abone|tesisat) (?:numarasi\b|no\b\.?)/,
    ],
    identifier,
  );
  return {
    kind,
    usage,
    ...(waterUnitPrice === undefined
      ? {}
      : { water_unit_price: waterUnitPrice }),
    ...(gasUnitPrice === undefined ? {} : { gas_unit_price: gasUnitPrice }),
    ...(gasEnergy === undefined ? {} : { gas_energy_kwh: gasEnergy }),
    month: invoiceDate?.slice(0, 7),
    invoiceIdentity:
      provider && account && invoiceNumber
        ? [provider, account, invoiceNumber].join(":")
        : undefined,
    tiers: electricity?.tiers,
    ...cost,
  };
}
