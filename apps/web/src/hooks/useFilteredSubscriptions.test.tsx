import { renderHook } from "@testing-library/react";

import type { SubscriptionSortKey } from "@/components/subscriptions/subscriptionsPage.types";
import { INITIAL_SUBSCRIPTION_FILTERS } from "@/components/subscriptions/subscriptionsPage.types";
import type { Subscription } from "@/types";

import { useFilteredSubscriptions } from "./useFilteredSubscriptions";

function getSubscription(overrides: Partial<Subscription> = {}): Subscription {
  return {
    id: "sub-1",
    name: "Netflix",
    price: 39.9,
    currency: "cur-1",
    frequency: 1,
    cycle: "cycle-1",
    next_payment: "2026-03-10",
    auto_renew: true,
    start_date: "2026-01-01",
    notify: true,
    notify_days_before: 3,
    inactive: false,
    user: "user-1",
    ...overrides,
  };
}

describe("useFilteredSubscriptions", () => {
  it("combines the payer with either a selected payment account or method", () => {
    const subscriptions = [
      getSubscription({ id: "by-account", payer: "person-1", payment_account: "shared-id" }),
      getSubscription({ id: "by-method", payer: "person-1", payment_method: "method-1" }),
      getSubscription({ id: "other-payer", payer: "person-2", payment_account: "shared-id" }),
      getSubscription({ id: "other-method", payer: "person-1", payment_method: "shared-id" }),
    ];

    const { result } = renderHook(() =>
      useFilteredSubscriptions({
        subscriptions,
        searchTerm: "",
        filters: {
          ...INITIAL_SUBSCRIPTION_FILTERS,
          members: ["person-1"],
          payments: ["account:shared-id", "method-1"],
        },
        sort: "name",
        sortDir: "asc",
      }),
    );

    expect(result.current.map((subscription) => subscription.id)).toEqual(["by-account", "by-method"]);
  });

  it("applies and removes the saved hide-inactive preference immediately", () => {
    const subscriptions = [
      getSubscription({ id: "active" }),
      getSubscription({ id: "inactive", inactive: true }),
    ];
    const { result, rerender } = renderHook(
      ({ hideDisabled }) =>
        useFilteredSubscriptions({
          subscriptions,
          searchTerm: "",
          filters: INITIAL_SUBSCRIPTION_FILTERS,
          sort: "name",
          sortDir: "asc",
          hideDisabled,
        }),
      { initialProps: { hideDisabled: true } },
    );
    expect(result.current.map((subscription) => subscription.id)).toEqual(["active"]);
    rerender({ hideDisabled: false });
    expect(result.current).toHaveLength(2);
  });

  it("filters by search term, state, category, member, and payment method", () => {
    const subscriptions = [
      getSubscription({
        id: "sub-1",
        name: "Netflix Premium",
        category: "streaming",
        payer: "daniel",
        payment_method: "visa",
      }),
      getSubscription({
        id: "sub-2",
        name: "Spotify",
        category: "music",
        payer: "maria",
        payment_method: "pix",
        inactive: true,
      }),
      getSubscription({
        id: "sub-3",
        name: "NetNews",
        category: "streaming",
        payer: "daniel",
        payment_method: "visa",
      }),
    ];

    const { result } = renderHook(() =>
      useFilteredSubscriptions({
        subscriptions,
        searchTerm: "net",
        filters: {
          state: "active",
          categories: ["streaming"],
          members: ["daniel"],
          payments: ["visa"],
        },
        sort: "name",
        sortDir: "asc",
      }),
    );

    expect(result.current.map((subscription) => subscription.id)).toEqual(["sub-1", "sub-3"]);
  });

  it("sorts subscriptions by each supported key and direction", () => {
    const subscriptions = [
      getSubscription({
        id: "sub-1",
        name: "Beta",
        price: 50,
        next_payment: "2026-03-15",
        inactive: false,
      }),
      getSubscription({
        id: "sub-2",
        name: "Alpha",
        price: 10,
        next_payment: "2026-03-01",
        inactive: true,
      }),
      getSubscription({
        id: "sub-3",
        name: "Gamma",
        price: 30,
        next_payment: "2026-03-30",
        inactive: false,
      }),
    ];

    const { result, rerender } = renderHook<
      ReturnType<typeof useFilteredSubscriptions>,
      {
        sort: SubscriptionSortKey;
        sortDir: "asc" | "desc";
      }
    >(
      ({ sort, sortDir }: { sort: SubscriptionSortKey; sortDir: "asc" | "desc" }) =>
        useFilteredSubscriptions({
          subscriptions,
          searchTerm: "",
          filters: INITIAL_SUBSCRIPTION_FILTERS,
          sort,
          sortDir,
        }),
      {
        initialProps: { sort: "name" as const, sortDir: "asc" as const },
      },
    );

    expect(result.current.map((subscription) => subscription.id)).toEqual([
      "sub-2",
      "sub-1",
      "sub-3",
    ]);

    rerender({ sort: "price", sortDir: "desc" });
    expect(result.current.map((subscription) => subscription.id)).toEqual([
      "sub-1",
      "sub-3",
      "sub-2",
    ]);

    rerender({ sort: "date", sortDir: "asc" });
    expect(result.current.map((subscription) => subscription.id)).toEqual([
      "sub-2",
      "sub-1",
      "sub-3",
    ]);

    rerender({ sort: "status", sortDir: "asc" });
    expect(result.current.map((subscription) => subscription.id)).toEqual([
      "sub-1",
      "sub-3",
      "sub-2",
    ]);
  });

  it("filters to only inactive subscriptions when state is inactive", () => {
    const subscriptions = [
      getSubscription({ id: "sub-1", name: "Netflix", inactive: false }),
      getSubscription({ id: "sub-2", name: "Spotify", inactive: true }),
      getSubscription({ id: "sub-3", name: "Hulu", inactive: true }),
    ];

    const { result } = renderHook(() =>
      useFilteredSubscriptions({
        subscriptions,
        searchTerm: "",
        filters: {
          state: "inactive",
          categories: [],
          members: [],
          payments: [],
        },
        sort: "name",
        sortDir: "asc",
      }),
    );

    expect(result.current.map((s) => s.id)).toEqual(["sub-3", "sub-2"]);
  });

  it("sorts by date with empty next_payment falling back to empty string", () => {
    const subscriptions = [
      getSubscription({ id: "sub-1", name: "Alpha", next_payment: "2026-04-01" }),
      getSubscription({ id: "sub-2", name: "Beta", next_payment: "" }),
      getSubscription({ id: "sub-3", name: "Gamma", next_payment: "2026-03-01" }),
    ];

    const { result } = renderHook(() =>
      useFilteredSubscriptions({
        subscriptions,
        searchTerm: "",
        filters: INITIAL_SUBSCRIPTION_FILTERS,
        sort: "date",
        sortDir: "asc",
      }),
    );

    expect(result.current.map((s) => s.id)).toEqual(["sub-2", "sub-3", "sub-1"]);
  });

  it("treats undefined category, payer, and payment_method as empty string when filtering", () => {
    const subscriptions = [
      getSubscription({
        id: "sub-1",
        name: "Netflix",
        category: undefined,
        payer: undefined,
        payment_method: undefined,
      }),
    ];

    const { result } = renderHook(() =>
      useFilteredSubscriptions({
        subscriptions,
        searchTerm: "",
        filters: {
          state: "active",
          categories: [],
          members: [],
          payments: [],
        },
        sort: "name",
        sortDir: "asc",
      }),
    );

    expect(result.current.map((s) => s.id)).toEqual(["sub-1"]);
  });

  it("excludes subscription when category filter is set and category is undefined", () => {
    const subscriptions = [
      getSubscription({
        id: "sub-1",
        name: "Netflix",
        category: undefined,
      }),
    ];

    const { result } = renderHook(() =>
      useFilteredSubscriptions({
        subscriptions,
        searchTerm: "",
        filters: {
          state: "active",
          categories: ["streaming"],
          members: [],
          payments: [],
        },
        sort: "name",
        sortDir: "asc",
      }),
    );

    expect(result.current).toHaveLength(0);
  });

  it("excludes subscription when member filter is set and payer is undefined", () => {
    const subscriptions = [
      getSubscription({
        id: "sub-1",
        name: "Netflix",
        payer: undefined,
      }),
    ];

    const { result } = renderHook(() =>
      useFilteredSubscriptions({
        subscriptions,
        searchTerm: "",
        filters: {
          state: "active",
          categories: [],
          members: ["daniel"],
          payments: [],
        },
        sort: "name",
        sortDir: "asc",
      }),
    );

    expect(result.current).toHaveLength(0);
  });

  it("excludes subscription when payment filter is set and payment method is undefined", () => {
    const subscriptions = [
      getSubscription({
        id: "sub-1",
        name: "Netflix",
        payment_method: undefined,
      }),
    ];

    const { result } = renderHook(() =>
      useFilteredSubscriptions({
        subscriptions,
        searchTerm: "",
        filters: {
          state: "active",
          categories: [],
          members: [],
          payments: ["visa"],
        },
        sort: "name",
        sortDir: "asc",
      }),
    );

    expect(result.current).toHaveLength(0);
  });

  it("leaves comparison at zero when sort key is unsupported at runtime", () => {
    const subscriptions = [
      getSubscription({ id: "sub-1", name: "Netflix" }),
      getSubscription({ id: "sub-2", name: "Spotify" }),
    ];

    const { result } = renderHook(() =>
      useFilteredSubscriptions({
        subscriptions,
        searchTerm: "",
        filters: INITIAL_SUBSCRIPTION_FILTERS,
        sort: "unsupported" as SubscriptionSortKey,
        sortDir: "asc",
      }),
    );

    expect(result.current.map((subscription) => subscription.id)).toEqual(["sub-1", "sub-2"]);
  });

  it("moves inactive subscriptions to the bottom after sorting", () => {
    const subscriptions = [
      getSubscription({ id: "sub-1", name: "Zulu", inactive: false }),
      getSubscription({ id: "sub-2", name: "Alpha", inactive: true }),
      getSubscription({ id: "sub-3", name: "Bravo", inactive: false }),
    ];

    const { result } = renderHook(() =>
      useFilteredSubscriptions({
        subscriptions,
        searchTerm: "",
        filters: INITIAL_SUBSCRIPTION_FILTERS,
        sort: "name",
        sortDir: "asc",
        disabledToBottom: true,
      }),
    );

    expect(result.current.map((subscription) => subscription.id)).toEqual([
      "sub-3",
      "sub-1",
      "sub-2",
    ]);
  });
});
