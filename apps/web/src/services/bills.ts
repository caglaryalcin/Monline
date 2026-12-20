import { api } from "@/lib/api";
import type { BillType } from "@/lib/finance";

export interface ManualBillInput {
  name: string;
  date: string;
  amount: number;
  currency: string;
  status: "planned" | "settled";
  notes: string;
  bill_type: BillType | "";
}
export const billsService = {
  setMonthSkipped: (source: "ledger" | "manual_bill", id: string, date: string, skipped: boolean) =>
    api.post("/api/bills/month-status", { source, id, date, skipped }),
  setContractRenewal: (source: "ledger" | "manual_bill", id: string, renewalDate: string) =>
    api.put(`/api/bills/${id}/contract-renewal`, { source, renewal_date: renewalDate }),
  save: (body: ManualBillInput, id?: string) =>
    id ? api.put(`/api/bills/${id}`, body) : api.post("/api/bills", body),
  remove: (id: string) => api.del(`/api/bills/${id}`),
};
