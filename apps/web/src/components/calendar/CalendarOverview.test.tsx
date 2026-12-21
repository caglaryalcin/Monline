import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ShowCurrencyCodeContext } from "@/contexts/CurrencyDisplayContext";

import { CalendarOverview } from "./CalendarOverview";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));
vi.mock("@/hooks/useAnimationPreferences", () => ({
  useAnimationPreferences: () => ({ gifsEnabled: true, loopAnimations: false }),
}));

vi.mock("@/components/calendar/StatCard", () => ({
  StatCard: ({ label, value, loading }: any) => (
    <div data-testid={`stat-${label}`}>{loading ? "loading" : value}</div>
  ),
}));

describe("CalendarOverview", () => {
  const defaultProps = {
    count: 10,
    total: 100,
    due: 50,
    awaitingConfirmation: 25,
    loading: false,
  };

  it("renders with default props and no main currency", () => {
    render(<CalendarOverview {...defaultProps} />);

    expect(screen.getByTestId("stat-subscriptions")).toHaveTextContent("10");
    expect(screen.getByTestId("stat-total")).toHaveTextContent("100.00$");
    expect(screen.getByTestId("stat-due")).toHaveTextContent("50.00$");
    expect(screen.getByTestId("stat-subscription_payments_awaiting")).toHaveTextContent("25.00$");
    expect(screen.getByTestId("stat-budget_overrun")).toHaveTextContent("0.00$");
    expect(screen.getAllByTestId(/^stat-/)).toHaveLength(5);
    expect(screen.queryByText("over_budget_warning")).not.toBeInTheDocument();
  });

  it.each([
    [false, "200.00€"],
    [true, "€200.00 EUR"],
  ] as const)("formats the main currency with show codes set to %s", (showCurrencyCode, expected) => {
    render(
      <ShowCurrencyCodeContext.Provider value={showCurrencyCode}>
        <CalendarOverview
          {...defaultProps}
          total={200}
          mainCurrency={{
            id: "eur",
            name: "Euro",
            symbol: "€",
            code: "EUR",
            rate: 1,
            is_main: true,
            user: "user-1",
          }}
        />
      </ShowCurrencyCodeContext.Provider>,
    );

    expect(screen.getByTestId("stat-total")).toHaveTextContent(expected);
    expect(screen.queryByText("over_budget_warning")).not.toBeInTheDocument();
  });

  it("renders loading state", () => {
    render(<CalendarOverview {...defaultProps} loading={true} />);

    expect(screen.getByTestId("stat-subscriptions")).toHaveTextContent("loading");
    expect(screen.getByTestId("stat-total")).toHaveTextContent("loading");
    expect(screen.getByTestId("stat-budget_overrun")).toHaveTextContent("loading");
  });
  it("shows the budget overrun alongside subscription count and total", () => {
    render(<CalendarOverview {...defaultProps} budgetOverrun={25} />);
    expect(screen.getByTestId("stat-budget_overrun")).toHaveTextContent("25.00$");
    expect(screen.getAllByTestId(/^stat-/)).toHaveLength(5);
  });
});
