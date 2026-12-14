import { utilityBillPdfFields } from "../../../backend/src/domain/lib/pure/utility-bill-pdf.mts";

export {
  suggestedUtilityBillKind,
  utilityBillPdfFields,
} from "../../../backend/src/domain/lib/pure/utility-bill-pdf.mts";

export async function readUtilityBillPdf(file: File, signal: AbortSignal) {
  const { readStatementPdf } = await import("@/lib/statementPdf");
  const { fileHash, lines, fallbackLines } = await readStatementPdf(file, "", () => {}, signal, {
    allowEmpty: true,
    recoverText: async (pdf, embeddedLines) => {
      const fields = utilityBillPdfFields(embeddedLines);
      if (
        fields.kind &&
        fields.month &&
        fields.usage !== undefined &&
        fields.amount !== undefined &&
        (fields.kind !== "water" || fields.water_unit_price !== undefined) &&
        (fields.kind !== "gas" ||
          (fields.gas_unit_price !== undefined && fields.gas_energy_kwh !== undefined))
      )
        return [];
      try {
        const { recognizeUtilityBillPages } = await import("@/lib/utilityBillOcr");
        return await recognizeUtilityBillPages(pdf, embeddedLines, signal);
      } catch {
        signal.throwIfAborted();
        return [];
      }
    },
  });
  const embedded = utilityBillPdfFields(lines);
  if (!fallbackLines.length) return { fileHash, ...embedded };
  const recovered = utilityBillPdfFields([...lines, ...fallbackLines]);
  return {
    fileHash,
    kind: embedded.kind ?? recovered.kind,
    month: embedded.month ?? recovered.month,
    usage: embedded.usage ?? recovered.usage,
    tiers: embedded.tiers ?? recovered.tiers,
    amount: embedded.amount ?? recovered.amount,
    currency: embedded.currency ?? recovered.currency,
    water_unit_price: embedded.water_unit_price ?? recovered.water_unit_price,
    gas_unit_price: embedded.gas_unit_price ?? recovered.gas_unit_price,
    gas_energy_kwh: embedded.gas_energy_kwh ?? recovered.gas_energy_kwh,
  };
}
