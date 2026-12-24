import { render, screen, within } from "@testing-library/react";

import { CostHistoryTooltip } from "./CostHistoryTooltip";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

it("separates paid and pending items and totals and labels overdue payments", () => {
  render(
    <CostHistoryTooltip
      month="2026/11"
      language="en"
      formatValue={(value) => `$${value}`}
      details={{
        paid: [{ id: "paid", name: "Cloud Pro", date: "2026-11-01", amount: 40 }],
        pending: [{ id: "pending", name: "Music", date: "2026-11-02", amount: 20, overdue: true }],
      }}
    />,
  );
  const paid = within(screen.getByRole("region", { name: "budget_paid" }));
  const pending = within(screen.getByRole("region", { name: "budget_pending" }));
  expect(paid.getByText("Cloud Pro")).toBeInTheDocument();
  expect(paid.queryByText("Music")).not.toBeInTheDocument();
  expect(pending.getByText("Music")).toBeInTheDocument();
  expect(pending.getByText(/budget_status_overdue/)).toBeInTheDocument();
  expect(paid.getAllByText("$40")).toHaveLength(2);
  expect(pending.getAllByText("$20")).toHaveLength(2);
});

it("marks the converted payment and pending total as approximate and shows the source currency", () => {
  render(
    <CostHistoryTooltip
      month="2027/03"
      language="en"
      formatValue={(value) => `${value} TRY`}
      details={{
        paid: [{ id: "paid", name: "Cloud Pro", date: "2027-03-01", amount: 40 }],
        pending: [
          { id: "pending", name: "SimpleLogin", date: "2027-03-31", amount: 1449,
            sourceAmount: { amount: 36, currency: "USD" } },
          { id: "native", name: "Music", date: "2027-03-02", amount: 51 },
        ],
      }}
    />,
  );
  const paid = within(screen.getByRole("region", { name: "budget_paid" }));
  const pending = within(screen.getByRole("region", { name: "budget_pending" }));
  expect(paid.getAllByText("40 TRY")).toHaveLength(2);
  expect(pending.getByText("≈ 1500 TRY")).toBeInTheDocument();
  expect(pending.getByText("≈ 1449 TRY")).toBeInTheDocument();
  expect(pending.getByText(/USD.*36\.00/)).toBeInTheDocument();
  expect(pending.getByText("51 TRY")).toBeInTheDocument();
  expect(screen.getByText("history_fx_estimate")).toBeInTheDocument();
});
