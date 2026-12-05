import type { SpreadsheetSnapshot } from "../services/spreadsheetExport";
import { buildSpreadsheet } from "./spreadsheetExport";
import { writeSpreadsheet } from "./spreadsheetFile";

export function renderSpreadsheet(snapshot: SpreadsheetSnapshot, language: string, theme: "dark" | "light") {
  return writeSpreadsheet(buildSpreadsheet(snapshot, language), theme);
}
