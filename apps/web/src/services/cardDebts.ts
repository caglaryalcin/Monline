import { api } from "@/lib/api";

export type CardDebtInput = {
  name: string;
  credit_card: string;
  currency: string;
  original_amount: number;
  balance: number;
  minimum: number;
  next_date: string;
};

export type CardDebt = CardDebtInput & {
  id: string;
  last_paid_amount: number;
  last_paid_date: string;
};

export const cardDebtsKey = (userId: string) => ["card-debts", userId] as const;
export const cardDebtsService = {
  list: () => api.get<CardDebt[]>("/api/card-debts"),
  save: (value: CardDebtInput, current?: CardDebt) => current
    ? api.put<CardDebt>(`/api/card-debts/${current.id}`, { ...value, expected_balance: current.balance })
    : api.post<CardDebt>("/api/card-debts", value),
  pay: (id: string, value: { amount: number; paid_date: string; next_date?: string; expected_balance: number }) =>
    api.post<CardDebt>(`/api/card-debts/${id}/payments`, value),
  remove: (id: string) => api.del(`/api/card-debts/${id}`),
};
