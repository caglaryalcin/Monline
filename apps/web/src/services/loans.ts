import { api } from "@/lib/api";

export type LoanRestructure = {
  day: number;
  first_month: string;
  count: number;
  amount: number;
  schedule_revision: string;
};

export const loansService = {
  savePaymentDay: (rowId: string, day: number) =>
    api.put<{ payment_day: number; updated: number }>(
      `/api/loans/${encodeURIComponent(rowId)}/payment-day`,
      { day },
    ),
  restructure: (rowId: string, schedule: LoanRestructure) =>
    api.put<{ removed: number; created: number }>(
      `/api/loans/${encodeURIComponent(rowId)}/restructure`,
      schedule,
    ),
  savePrincipal: (rowId: string, amount: number | null) =>
    api.put<{ principal_amount: number | null }>(
      `/api/loans/${encodeURIComponent(rowId)}/principal`,
      { amount },
    ),
};
