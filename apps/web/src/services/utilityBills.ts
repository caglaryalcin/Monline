import { api } from "@/lib/api";

import type {
  ElectricityTiers,
  UtilityBillKind,
} from "../../../backend/src/domain/lib/pure/utility-bill-pdf.mts";

export type {
  ElectricityTier,
  ElectricityTierKey,
  ElectricityTiers,
  UtilityBillKind,
} from "../../../backend/src/domain/lib/pure/utility-bill-pdf.mts";
export {
  ELECTRICITY_TIERS,
  UTILITY_BILL_KINDS,
} from "../../../backend/src/domain/lib/pure/utility-bill-pdf.mts";

export const UTILITY_BILL_BATCH_LIMIT = 60;

export interface UtilityBillInput {
  name: string;
  kind: UtilityBillKind;
  month: string;
  usage: number;
  amount: number;
  currency: string;
  electricity_tiers?: ElectricityTiers | null;
  water_unit_price?: number | null;
  gas_unit_price?: number | null;
  gas_energy_kwh?: number | null;
}

export interface UtilityBill extends UtilityBillInput {
  id: string;
}

export type UtilityBillDetails = Omit<UtilityBillInput, "name" | "kind">;

const path = "/api/bills/usage";

export const utilityBillsService = {
  list: () => api.get<UtilityBill[]>(path),
  createBatch: (
    name: string,
    kind: UtilityBillKind,
    bills: (UtilityBillDetails & { file_hash: string })[],
  ) => api.post<UtilityBill[]>(`${path}/batch`, { name, kind, bills }),
  update: (id: string, input: UtilityBillInput, fileHash?: string) =>
    api.put<UtilityBill>(`${path}/${id}`, fileHash ? { ...input, file_hash: fileHash } : input),
  remove: (id: string) => api.del(`${path}/${id}`),
  removeBatch: (ids: string[]) => api.post<{ deleted: number }>(`${path}/batch-delete`, { ids }),
};
