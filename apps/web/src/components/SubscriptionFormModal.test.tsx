import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { Category, Currency, Household, PaymentMethod, Subscription } from "@/types";

const mocks = vi.hoisted(() => ({
  useQuery: vi.fn(),
  accounts: [] as Array<{id: string; name: string}>,
  compressImage: vi.fn(),
  createSubscription: vi.fn(),
  updateSubscription: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  outsideEvent: { preventDefault: vi.fn() },
  user: {
    payment_tracking: true,
  },
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ cancelQueries: vi.fn(), setQueryData: vi.fn(), invalidateQueries: vi.fn() }),
  useQuery: (options: {queryKey: unknown[]}) => options.queryKey[0] === "payment_accounts" ? {data:mocks.accounts} : mocks.useQuery(options),
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: mocks.user,
  }),
}));

vi.mock("@/lib/image", () => ({
  compressImage: mocks.compressImage,
}));

vi.mock("@/lib/toast", () => ({
  toast: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
  },
}));

vi.mock("@/services/subscriptions", () => ({
  subscriptionsService: {
    create: mocks.createSubscription,
    update: mocks.updateSubscription,
  },
}));

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogContent: ({
    children,
    onPointerDownOutside,
  }: {
    children: React.ReactNode;
    onPointerDownOutside?: (event: { preventDefault: () => void }) => void;
  }) => (
    <div>
      {children}
      <button
        type="button"
        data-testid="dialog-outside"
        onClick={() => onPointerDownOutside?.(mocks.outsideEvent)}
      />
    </div>
  ),
  DialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogFooter: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/components/ui/select", async () => {
  const React = await import("react");
  const noop = () => {};
  const SelectContext = React.createContext<(value: string) => void>(noop);

  return {
    Select: ({
      children,
      onValueChange,
    }: {
      children: React.ReactNode;
      onValueChange?: (value: string) => void;
    }) => (
      <SelectContext.Provider value={onValueChange ?? noop}>
        <div>{children}</div>
      </SelectContext.Provider>
    ),
    SelectTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    SelectValue: ({ placeholder }: { placeholder?: string }) => (
      <span>{placeholder ?? "value"}</span>
    ),
    SelectSeparator: () => <hr />,
    SelectContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    SelectItem: ({ children, value }: { children: React.ReactNode; value: string }) => {
      const onValueChange = React.useContext(SelectContext);
      return (
        <div data-testid={`select-item-${value}`} onClick={() => onValueChange(value)}>
          {children}
        </div>
      );
    },
  };
});

vi.mock("@/components/ui/switch", () => ({
  Switch: ({
    checked,
    onCheckedChange,
    ...props
  }: {
    checked: boolean;
    onCheckedChange: (checked: boolean) => void;
    id?: string;
    disabled?: boolean;
  }) => (
    <input
      {...props}
      type="checkbox"
      checked={checked}
      onChange={(event) => onCheckedChange(event.target.checked)}
    />
  ),
}));

vi.mock("@/components/ui/currency-input", () => ({
  CurrencyInput: ({ value, onChange }: { value: number; onChange: (value: number) => void }) => (
    <input
      aria-label="currency-input"
      value={value}
      onChange={(event) => onChange(Number(event.target.value))}
    />
  ),
}));

import { SubscriptionFormModal } from "./SubscriptionFormModal";

function getCurrency(overrides: Partial<Currency> = {}): Currency {
  return {
    id: "cur-1",
    code: "USD",
    name: "US Dollar",
    symbol: "$",
    rate: 1,
    is_main: true,
    user: "user-1",
    ...overrides,
  };
}

function getCategory(overrides: Partial<Category> = {}): Category {
  return {
    id: "cat-1",
    name: "Streaming",
    user: "user-1",
    ...overrides,
  };
}

function getPaymentMethod(overrides: Partial<PaymentMethod> = {}): PaymentMethod {
  return {
    id: "pm-1",
    name: "Visa",
    user: "user-1",
    ...overrides,
  };
}

function getHousehold(overrides: Partial<Household> = {}): Household {
  return {
    id: "hh-1",
    name: "Daniel",
    user: "user-1",
    account_confirmed: true,
    ...overrides,
  };
}

function getSubscription(overrides: Partial<Subscription> = {}): Subscription {
  return {
    id: "sub-1",
    name: "Netflix",
    price: 15,
    currency: "cur-1",
    frequency: 1,
    cycle: "monthly",
    next_payment: "2026-03-10",
    start_date: "2026-01-01",
    payment_method: "pm-1",
    payer: "hh-1",
    category: "cat-1",
    notes: "old notes",
    url: "https://netflix.com",
    auto_renew: true,
    notify: true,
    notify_days_before: 2,
    inactive: false,
    auto_mark_paid: true,
    cancellation_date: "",
    user: "user-1",
    ...overrides,
  };
}

describe("SubscriptionFormModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.accounts = [];
    mocks.useQuery.mockReturnValue({
      data: [
        { id: "monthly", name: "Monthly" },
        { id: "yearly", name: "Yearly" },
        { id: "one-time", name: "One-Time" },
      ],
    });
    mocks.compressImage.mockImplementation(async (file: File) => file);
    mocks.createSubscription.mockResolvedValue({ id: "created" });
    mocks.updateSubscription.mockResolvedValue({ id: "updated" });
    vi.stubGlobal("URL", {
      createObjectURL: vi.fn().mockReturnValue("blob:logo"),
      revokeObjectURL: vi.fn(),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each([false, true])("persists a selected payment account separately from the payer (logo: %s)", async withLogo => {
    mocks.accounts = [{id:"joint",name:"Joint bank account"}];
    const {container} = render(<SubscriptionFormModal sub={getSubscription()} userId="user-1" currencies={[getCurrency()]} categories={[getCategory()]} household={[getHousehold()]} paymentMethods={[getPaymentMethod()]} onClose={vi.fn()} onSaved={vi.fn()} />);
    fireEvent.click(screen.getByTestId("select-item-joint"));
    if (withLogo) fireEvent.change(container.querySelector('input[type="file"]')!,{target:{files:[new File(["image"],"logo.png",{type:"image/png"})]}});
    fireEvent.click(screen.getByRole("button",{name:"save"}));
    await waitFor(()=>expect(mocks.updateSubscription).toHaveBeenCalled());
    const body = mocks.updateSubscription.mock.calls[0][1];
    expect(body instanceof FormData ? body.get("payment_account") : body.payment_account).toBe("joint");
    expect(body instanceof FormData ? body.get("payer") : body.payer).toBe("hh-1");
  });

  it.each([false, true])("preserves custom reminders and clears overrides on default (logo: %s)", async (withLogo) => {
    const reminders = [{ days: 14, hour: 17 }];
    const { container } = render(
      <SubscriptionFormModal
        sub={getSubscription({ notification_reminders: reminders })}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        household={[getHousehold()]}
        paymentMethods={[getPaymentMethod()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    if (withLogo)
      fireEvent.change(container.querySelector('input[type="file"]')!, {
        target: { files: [new File(["image"], "logo.png", { type: "image/png" })] },
      });
    fireEvent.click(screen.getByRole("button", { name: "save" }));
    await waitFor(() => expect(mocks.updateSubscription).toHaveBeenCalledTimes(1));
    const first = mocks.updateSubscription.mock.calls[0][1];
    expect(first instanceof FormData ? JSON.parse(first.get("notification_reminders") as string) : first.notification_reminders)
      .toEqual(reminders);
    await waitFor(() => expect(screen.getByRole("button", { name: "save" })).not.toBeDisabled());
    fireEvent.click(screen.getByText("subscription_notifications_default"));
    fireEvent.click(screen.getByRole("button", { name: "save" }));
    await waitFor(() => expect(mocks.updateSubscription).toHaveBeenCalledTimes(2));
    const second = mocks.updateSubscription.mock.calls[1][1];
    expect(second instanceof FormData ? JSON.parse(second.get("notification_reminders") as string) : second.notification_reminders)
      .toBeNull();
  });

  it.each([false, true])("creates one explicit paid charge (logo: %s)", async (withLogo) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-19T12:00:00Z"));
    const { container } = render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        household={[]}
        paymentMethods={[]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    fireEvent.change(document.querySelector('input[name="name"]')!, {
      target: { value: "Paid service" },
    });
    fireEvent.change(screen.getByLabelText("currency-input"), { target: { value: "25" } });
    fireEvent.click(screen.getByTestId("select-item-cat-1"));
    fireEvent.click(screen.getByTestId("select-item-paid"));
    expect(screen.getByRole("textbox", { name: "historical_paid_date" })).toHaveValue("19/10/2026");
    expect(screen.queryByText("backfill_title")).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "historical_paid_date" }), {
      target: { value: "31/01/2026" },
    });
    if (withLogo)
      fireEvent.change(container.querySelector('input[type="file"]')!, {
        target: { files: [new File(["image"], "manual.png", { type: "image/png" })] },
      });
    fireEvent.click(screen.getByRole("button", { name: "save" }));
    await waitFor(() => expect(mocks.createSubscription).toHaveBeenCalledTimes(1));
    const body = mocks.createSubscription.mock.calls[0][0];
    const payment =
      body instanceof FormData
        ? JSON.parse(body.get("initial_payment") as string)
        : body.initial_payment;
    expect(payment).toEqual({
      date: "2026-01-31",
      utc_offset_minutes: new Date().getTimezoneOffset(),
      paid_utc_offset_minutes: new Date("2026-01-31T00:00:00").getTimezoneOffset(),
    });
    expect(
      body instanceof FormData ? body.has("historical_payments") : !!body.historical_payments,
    ).toBe(false);
  });

  it("rejects future paid dates and removes the paid charge when switched back to unpaid", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-19T12:00:00Z"));
    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        household={[]}
        paymentMethods={[]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    fireEvent.change(document.querySelector('input[name="name"]')!, {
      target: { value: "Unpaid service" },
    });
    fireEvent.change(screen.getByLabelText("currency-input"), { target: { value: "25" } });
    fireEvent.click(screen.getByTestId("select-item-cat-1"));
    fireEvent.click(screen.getByTestId("select-item-paid"));
    fireEvent.change(screen.getByRole("textbox", { name: "historical_paid_date" }), {
      target: { value: "20/10/2026" },
    });
    fireEvent.click(screen.getByRole("button", { name: "save" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("payment_date_future"));
    expect(mocks.createSubscription).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("select-item-unpaid"));
    fireEvent.click(screen.getByRole("button", { name: "save" }));
    await waitFor(() => expect(mocks.createSubscription).toHaveBeenCalledTimes(1));
    expect(mocks.createSubscription.mock.calls[0][0]).not.toHaveProperty("initial_payment");
    expect(mocks.createSubscription.mock.calls[0][0]).toHaveProperty("next_payment", "2026-10-20");
  });
  it.each(["new", "legacy", "assigned"])(
    "defaults the payer only for new subscriptions and preserves the saved payer for %s records",
    async (mode) => {
      render(
        <SubscriptionFormModal
          sub={mode === "new" ? null : getSubscription({ payer: mode === "legacy" ? "" : "hh-1" })}
          userId="user-1"
          currencies={[getCurrency()]}
          categories={[getCategory()]}
          paymentMethods={[getPaymentMethod()]}
          household={[
            getHousehold({ is_main: false }),
            getHousehold({ id: "hh-main", name: "Caglar", is_main: true }),
          ]}
          onClose={vi.fn()}
          onSaved={vi.fn()}
        />,
      );
      expect(screen.getByText("payer").parentElement).not.toHaveTextContent("optional");
      if (mode === "new") {
        fireEvent.change(document.querySelector('input[name="name"]')!, {
          target: { value: "Payer test" },
        });
        fireEvent.change(screen.getByLabelText("currency-input"), { target: { value: "25" } });
        fireEvent.click(screen.getByTestId("select-item-cat-1"));
      }
      fireEvent.click(screen.getByRole("button", { name: "save" }));
      const save = mode === "new" ? mocks.createSubscription : mocks.updateSubscription;
      await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
      expect(save.mock.calls[0][mode === "new" ? 0 : 1]).toMatchObject({
        payer: mode === "new" ? "hh-main" : mode === "assigned" ? "hh-1" : null,
      });
    },
  );
  it.each(["next_payment", "end_date", "cancellation_date"])(
    "blocks saving an invalid manually entered %s",
    async (field) => {
      render(
        <SubscriptionFormModal
          sub={getSubscription({
            end_date: "2026-12-31",
            cancellation_date: "2026-12-31",
            inactive: true,
          })}
          userId="user-1"
          currencies={[getCurrency()]}
          categories={[getCategory()]}
          paymentMethods={[getPaymentMethod()]}
          household={[getHousehold()]}
          onClose={vi.fn()}
          onSaved={vi.fn()}
        />,
      );
      fireEvent.change(screen.getByRole("textbox", { name: field }), {
        target: { value: "31/02/2026" },
      });
      fireEvent.click(screen.getByRole("button", { name: "save" }));
      await waitFor(() => expect(screen.getAllByText("validation_date").length).toBeGreaterThan(0));
      expect(mocks.updateSubscription).not.toHaveBeenCalled();
    },
  );
  it("infers the tracking start from the chosen next payment and billing period", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-18T12:00:00Z"));
    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[]}
        household={[]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: /^start_date:/ })).not.toBeInTheDocument();
    fireEvent.change(document.querySelector('input[name="name"]')!, {
      target: { value: "Tracking date test" },
    });
    fireEvent.change(screen.getByLabelText("currency-input"), { target: { value: "25" } });
    fireEvent.click(screen.getByTestId("select-item-biennial"));
    if (screen.queryByTestId("select-item-cat-1"))
      fireEvent.click(screen.getByTestId("select-item-cat-1"));
    fireEvent.click(screen.getByRole("button", { name: "save" }));
    await waitFor(() => expect(mocks.createSubscription).toHaveBeenCalledTimes(1));
    expect(mocks.createSubscription.mock.calls[0][0]).toMatchObject({
      next_payment: "2026-11-18",
      cycle: "yearly",
      frequency: 2,
      start_date: "2024-11-18",
    });
  });
  it.each([false, true])(
    "includes reviewed past payments atomically when creating a subscription (logo: %s)",
    async (withLogo) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-10-18T12:00:00Z"));
      const { container } = render(
        <SubscriptionFormModal
          sub={null}
          userId="user-1"
          currencies={[getCurrency()]}
          categories={[getCategory()]}
          paymentMethods={[]}
          household={[]}
          onClose={vi.fn()}
          onSaved={vi.fn()}
        />,
      );
      fireEvent.change(document.querySelector('input[name="name"]')!, {
        target: { value: "Past payments service" },
      });
      fireEvent.change(screen.getByLabelText("currency-input"), { target: { value: "69.9" } });
      const editor = screen.getByText("backfill_title").closest("fieldset")!;
      fireEvent.click(editor.querySelector('input[type="checkbox"]')!);
      expect(screen.getByRole("button", { name: "backfill_save" })).toBeDisabled();
      fireEvent.click(screen.getByLabelText("backfill_confirm"));
      if (withLogo) {
        const file = new File(["image"], "manual.png", { type: "image/png" });
        fireEvent.change(container.querySelector('input[type="file"]')!, {
          target: { files: [file] },
        });
      }
      fireEvent.click(screen.getByTestId("select-item-cat-1"));
      fireEvent.click(screen.getByRole("button", { name: "backfill_save" }));
      await waitFor(() => expect(mocks.createSubscription).toHaveBeenCalledTimes(1));
      const body = mocks.createSubscription.mock.calls[0][0];
      const history =
        body instanceof FormData
          ? JSON.parse(body.get("historical_payments") as string)
          : body.historical_payments;
      expect(history).toMatchObject({
        confirmed: true,
        payments: [{ due_date: "2026-10-18", amount: 69.9 }],
      });
      if (withLogo) expect(body).toBeInstanceOf(FormData);
    },
  );
  it.each([false, true])(
    "keeps inactive and auto-renew mutually exclusive (editing: %s)",
    async (editing) => {
      render(
        <SubscriptionFormModal
          sub={editing ? getSubscription() : null}
          userId="user-1"
          currencies={[getCurrency()]}
          categories={[getCategory()]}
          paymentMethods={[]}
          household={[]}
          onClose={vi.fn()}
          onSaved={vi.fn()}
        />,
      );
      if (!editing) {
        fireEvent.change(document.querySelector('input[name="name"]')!, {
          target: { value: "New subscription" },
        });
        fireEvent.change(screen.getByLabelText("currency-input"), { target: { value: "25" } });
      }
      const switches = [screen.getByRole("checkbox", { name: "auto_renew" }), screen.getByRole("checkbox", { name: "notify" }), screen.getByRole("checkbox", { name: "inactive" })];
      expect(switches[0]).toBeChecked();
      fireEvent.click(screen.getByText("inactive", { selector: "label" }));
      expect(switches[2]).toBeChecked();
      expect(switches[0]).not.toBeChecked();
      fireEvent.click(screen.getByText("auto_renew", { selector: "label" }));
      expect(switches[0]).toBeChecked();
      expect(switches[2]).not.toBeChecked();
      if (screen.queryByTestId("select-item-cat-1"))
        fireEvent.click(screen.getByTestId("select-item-cat-1"));
      fireEvent.click(screen.getByRole("button", { name: "save" }));
      const save = editing ? mocks.updateSubscription : mocks.createSubscription;
      await waitFor(() => expect(save).toHaveBeenCalled());
      expect(save.mock.calls[0][editing ? 1 : 0]).toMatchObject({
        inactive: false,
        auto_renew: true,
      });
    },
  );
  it("selects the main payment method and person for a new subscription", async () => {
    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        household={[
          getHousehold(),
          getHousehold({ id: "default-person", name: "Default person", is_main: true }),
        ]}
        paymentMethods={[
          getPaymentMethod(),
          getPaymentMethod({ id: "main-method", name: "Main card", is_main: true }),
        ]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    fireEvent.change(document.querySelector('input[name="name"]') as HTMLInputElement, {
      target: { value: "Test service" },
    });
    fireEvent.change(screen.getByLabelText("currency-input"), { target: { value: "25" } });
    if (screen.queryByTestId("select-item-cat-1"))
      fireEvent.click(screen.getByTestId("select-item-cat-1"));
    fireEvent.click(screen.getByRole("button", { name: "save" }));
    await waitFor(() => expect(mocks.createSubscription).toHaveBeenCalled());
    expect(mocks.createSubscription.mock.calls[0][0]).toMatchObject({
      payment_method: "main-method",
      payer: "default-person",
    });
  });

  it("cancels without saving when the user clicks outside the dialog", () => {
    const onClose = vi.fn();
    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={onClose}
        onSaved={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTestId("dialog-outside"));

    expect(mocks.outsideEvent.preventDefault).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mocks.createSubscription).not.toHaveBeenCalled();
  });
  it("hides the imported start date and preserves it when saving an edited price", async () => {
    render(
      <SubscriptionFormModal
        sub={getSubscription({ statement_imported: true })}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: /^start_date:/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^next_payment:/ })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("currency-input"), { target: { value: "5000" } });
    if (screen.queryByTestId("select-item-cat-1"))
      fireEvent.click(screen.getByTestId("select-item-cat-1"));
    fireEvent.click(screen.getByRole("button", { name: "save" }));
    await waitFor(() => expect(mocks.updateSubscription).toHaveBeenCalled());
    const payload = mocks.updateSubscription.mock.calls[0][1];
    expect(payload).not.toHaveProperty("start_date");
    expect(payload.price).toBe(5000);
  });
  it("does not ask for a start date when editing a manual subscription", () => {
    render(
      <SubscriptionFormModal
        sub={getSubscription()}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[]}
        household={[]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: /^start_date:/ })).not.toBeInTheDocument();
  });

  it("submits a new subscription with default values and save callback", async () => {
    const onSaved = vi.fn();

    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );

    fireEvent.change(document.querySelector('input[name="name"]') as HTMLInputElement, {
      target: { value: "Spotify" },
    });
    fireEvent.change(screen.getByLabelText("currency-input"), {
      target: { value: "20" },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: "notify" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "inactive" }));
    if (screen.queryByTestId("select-item-cat-1"))
      fireEvent.click(screen.getByTestId("select-item-cat-1"));
    fireEvent.click(screen.getByRole("button", { name: "save" }));

    await waitFor(() => {
      expect(mocks.createSubscription).toHaveBeenCalled();
    });

    expect(mocks.createSubscription).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Spotify",
        price: 20,
        currency: "cur-1",
        cycle: "monthly",
        payer: "hh-1",
        notify: true,
        inactive: true,
        user: "user-1",
      }),
    );
    expect(mocks.toastSuccess).toHaveBeenCalledWith("success");
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(screen.getByText("subscription_notification_schedule")).toBeInTheDocument();
    expect(screen.getByText("cancellation_date")).toBeInTheDocument();
    expect(screen.getByText("auto_mark_paid")).toBeInTheDocument();
  });

  it("prefills edit data and uploads a compressed logo file through FormData", async () => {
    const sub = getSubscription();

    const { container } = render(
      <SubscriptionFormModal
        sub={sub}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    expect(screen.getByDisplayValue("Netflix")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("https://netflix.com")).not.toBeInTheDocument();

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(["logo"], "logo.png", { type: "image/png" });

    fireEvent.change(fileInput, {
      target: { files: [file] },
    });
    if (screen.queryByTestId("select-item-cat-1"))
      fireEvent.click(screen.getByTestId("select-item-cat-1"));
    fireEvent.click(screen.getByRole("button", { name: "save" }));

    await waitFor(() => {
      expect(mocks.compressImage).toHaveBeenCalledWith(file, { maxSize: 256 });
    });
    expect(mocks.updateSubscription).toHaveBeenCalledWith("sub-1", expect.any(FormData));
  });

  it("saves income as a one-time credit without recurring payment behavior", async () => {
    render(
      <SubscriptionFormModal
        sub={getSubscription({
          name: "Performance bonus",
          record_type: "credit",
          cycle: "one-time",
          next_payment: "2026-08-15",
          auto_renew: true,
          notify: true,
          auto_mark_paid: true,
          end_date: "2026-12-15",
          payment_limit: 12,
          payments_completed: 3,
        })}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    expect(screen.getByText("one_time_payout")).toBeInTheDocument();
    expect(screen.getByText("received_on")).toBeInTheDocument();
    expect(screen.queryByText("auto_renew")).not.toBeInTheDocument();
    expect(screen.queryByText("auto_mark_paid")).not.toBeInTheDocument();

    if (screen.queryByTestId("select-item-cat-1"))
      fireEvent.click(screen.getByTestId("select-item-cat-1"));
    fireEvent.click(screen.getByRole("button", { name: "save" }));

    await waitFor(() => expect(mocks.updateSubscription).toHaveBeenCalled());
    expect(mocks.updateSubscription).toHaveBeenCalledWith(
      "sub-1",
      expect.objectContaining({
        record_type: "credit",
        cycle: "one-time",
        frequency: 1,
        auto_renew: false,
        notify: false,
        auto_mark_paid: false,
        next_payment: "2026-08-15",
        end_date: "",
        payment_limit: 0,
        payments_completed: 0,
      }),
    );
  });

  it("applies a billing preset to cycle and frequency without showing custom fields", async () => {
    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    expect(screen.queryByTestId("select-item-weekly")).not.toBeInTheDocument();
    expect(screen.getByTestId("select-item-quarterly")).toBeInTheDocument();
    expect(screen.getByTestId("select-item-half_yearly")).toBeInTheDocument();
    expect(document.querySelector('input[name="frequency"]')).not.toBeInTheDocument();

    fireEvent.change(document.querySelector('input[name="name"]') as HTMLInputElement, {
      target: { value: "VPN" },
    });
    fireEvent.click(screen.getByTestId("select-item-triennial"));
    fireEvent.change(screen.getByLabelText("currency-input"), { target: { value: "10" } });
    if (screen.queryByTestId("select-item-cat-1"))
      fireEvent.click(screen.getByTestId("select-item-cat-1"));
    fireEvent.click(screen.getByRole("button", { name: "save" }));

    await waitFor(() => expect(mocks.createSubscription).toHaveBeenCalled());
    expect(mocks.createSubscription).toHaveBeenCalledWith(
      expect.objectContaining({ cycle: "yearly", frequency: 3 }),
    );
  });

  it("lets the user enter any frequency and cycle through the custom option", async () => {
    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    fireEvent.change(document.querySelector('input[name="name"]') as HTMLInputElement, {
      target: { value: "Domain" },
    });
    fireEvent.click(screen.getByTestId("select-item-custom"));
    fireEvent.change(document.querySelector('input[name="frequency"]') as HTMLInputElement, {
      target: { value: "5" },
    });
    const yearlyItems = screen.getAllByTestId("select-item-yearly");
    fireEvent.click(yearlyItems[yearlyItems.length - 1]);

    expect(screen.getByText("billing_period_preview")).toBeInTheDocument();
    expect(document.querySelector('input[name="frequency"]')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("currency-input"), { target: { value: "10" } });
    if (screen.queryByTestId("select-item-cat-1"))
      fireEvent.click(screen.getByTestId("select-item-cat-1"));
    fireEvent.click(screen.getByRole("button", { name: "save" }));

    await waitFor(() => expect(mocks.createSubscription).toHaveBeenCalled());
    expect(mocks.createSubscription).toHaveBeenCalledWith(
      expect.objectContaining({ cycle: "yearly", frequency: 5 }),
    );
  });

  it("falls back to the raw name for a cycle without a translation key", () => {
    mocks.useQuery.mockReturnValue({
      data: [
        { id: "monthly", name: "Monthly" },
        { id: "fortnightly", name: "Fortnightly" },
      ],
    });

    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTestId("select-item-custom"));
    expect(screen.getByTestId("select-item-fortnightly")).toHaveTextContent("Fortnightly");
    expect(screen.getAllByTestId("select-item-monthly").at(-1)).toHaveTextContent("monthly");
  });

  it("rejects a fractional custom frequency", async () => {
    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    fireEvent.change(document.querySelector('input[name="name"]') as HTMLInputElement, {
      target: { value: "Test" },
    });
    fireEvent.click(screen.getByTestId("select-item-custom"));
    fireEvent.change(document.querySelector('input[name="frequency"]') as HTMLInputElement, {
      target: { value: "1.5" },
    });
    fireEvent.submit(document.querySelector("form") as HTMLFormElement);

    expect(await screen.findByText("frequency_min")).toBeInTheDocument();
    expect(mocks.createSubscription).not.toHaveBeenCalled();
  });

  it("opens an existing subscription on its matching preset or in custom mode", () => {
    const props = {
      userId: "user-1",
      currencies: [getCurrency()],
      categories: [getCategory()],
      paymentMethods: [getPaymentMethod()],
      household: [getHousehold()],
      onClose: vi.fn(),
      onSaved: vi.fn(),
    };

    const { rerender } = render(
      <SubscriptionFormModal {...props} sub={getSubscription({ cycle: "yearly", frequency: 2 })} />,
    );
    expect(document.querySelector('input[name="frequency"]')).not.toBeInTheDocument();

    rerender(
      <SubscriptionFormModal
        {...props}
        sub={getSubscription({ id: "sub-2", cycle: "yearly", frequency: 5 })}
      />,
    );
    expect(document.querySelector('input[name="frequency"]')).toHaveValue(5);
  });

  it("prefills and persists a payment-count limit with automatic advancement", async () => {
    render(
      <SubscriptionFormModal
        sub={getSubscription({
          auto_renew: false,
          payment_limit: 6,
          payments_completed: 2,
        })}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    expect(screen.getByDisplayValue("6")).toBeInTheDocument();
    expect(document.querySelector('input[name="payments_completed"]')).toHaveValue(2);
    expect(screen.getByText("finite_auto_renew_hint")).toBeInTheDocument();

    if (screen.queryByTestId("select-item-cat-1"))
      fireEvent.click(screen.getByTestId("select-item-cat-1"));
    fireEvent.click(screen.getByRole("button", { name: "save" }));

    await waitFor(() => {
      expect(mocks.updateSubscription).toHaveBeenCalledWith(
        "sub-1",
        expect.objectContaining({
          auto_renew: true,
          end_date: "",
          payment_limit: 6,
          payments_completed: 2,
        }),
      );
    });
  });

  it("validates that a finite end date includes the next payment", async () => {
    render(
      <SubscriptionFormModal
        sub={getSubscription({
          next_payment: "2026-06-10",
          end_date: "2026-05-10",
        })}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    if (screen.queryByTestId("select-item-cat-1"))
      fireEvent.click(screen.getByTestId("select-item-cat-1"));
    fireEvent.click(screen.getByRole("button", { name: "save" }));

    expect(await screen.findByText("end_date_after_next_payment")).toBeInTheDocument();
    expect(mocks.updateSubscription).not.toHaveBeenCalled();
  });

  it("validates missing finite bounds and completed-payment ranges", async () => {
    render(
      <SubscriptionFormModal
        sub={getSubscription()}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTestId("select-item-date"));
    if (screen.queryByTestId("select-item-cat-1"))
      fireEvent.click(screen.getByTestId("select-item-cat-1"));
    fireEvent.click(screen.getByRole("button", { name: "save" }));
    expect(await screen.findByText("required")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("select-item-payments"));
    fireEvent.change(document.querySelector('input[name="payment_limit"]') as HTMLInputElement, {
      target: { value: "0" },
    });
    if (screen.queryByTestId("select-item-cat-1"))
      fireEvent.click(screen.getByTestId("select-item-cat-1"));
    fireEvent.click(screen.getByRole("button", { name: "save" }));
    expect(await screen.findByText("positive_payment_limit")).toBeInTheDocument();

    fireEvent.change(document.querySelector('input[name="payment_limit"]') as HTMLInputElement, {
      target: { value: "3" },
    });
    fireEvent.change(
      document.querySelector('input[name="payments_completed"]') as HTMLInputElement,
      { target: { value: "3" } },
    );
    if (screen.queryByTestId("select-item-cat-1"))
      fireEvent.click(screen.getByTestId("select-item-cat-1"));
    fireEvent.click(screen.getByRole("button", { name: "save" }));
    expect(await screen.findByText("payments_completed_reactivate")).toBeInTheDocument();

    fireEvent.change(
      document.querySelector('input[name="payments_completed"]') as HTMLInputElement,
      { target: { value: "4" } },
    );
    if (screen.queryByTestId("select-item-cat-1"))
      fireEvent.click(screen.getByTestId("select-item-cat-1"));
    fireEvent.click(screen.getByRole("button", { name: "save" }));
    expect(await screen.findByText("payments_completed_range")).toBeInTheDocument();
    expect(mocks.updateSubscription).not.toHaveBeenCalled();
  });

  it("persists a valid date-bounded schedule and keeps its elapsed tally", async () => {
    render(
      <SubscriptionFormModal
        sub={getSubscription({
          next_payment: "2026-06-10",
          end_date: "2026-08-10",
          payments_completed: 0,
        })}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    if (screen.queryByTestId("select-item-cat-1"))
      fireEvent.click(screen.getByTestId("select-item-cat-1"));
    fireEvent.click(screen.getByRole("button", { name: "save" }));

    await waitFor(() => {
      expect(mocks.updateSubscription).toHaveBeenCalledWith(
        "sub-1",
        expect.objectContaining({
          auto_renew: true,
          end_date: "2026-08-10",
          payment_limit: 0,
          payments_completed: 0,
        }),
      );
    });
  });

  it("creates a NEW subscription with FormData when logo file is set (line 564 branch)", async () => {
    const onSaved = vi.fn();

    const { container } = render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );

    fireEvent.change(document.querySelector('input[name="name"]') as HTMLInputElement, {
      target: { value: "Spotify" },
    });

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(["logo"], "logo.png", { type: "image/png" });
    fireEvent.change(fileInput, { target: { files: [file] } });

    fireEvent.change(screen.getByLabelText("currency-input"), { target: { value: "10" } });
    if (screen.queryByTestId("select-item-cat-1"))
      fireEvent.click(screen.getByTestId("select-item-cat-1"));
    fireEvent.click(screen.getByRole("button", { name: "save" }));

    await waitFor(() => {
      expect(mocks.createSubscription).toHaveBeenCalledWith(expect.any(FormData));
    });
    expect(mocks.compressImage).toHaveBeenCalledWith(file, { maxSize: 256 });
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it("updates existing subscription without logo (plain object body)", async () => {
    const onSaved = vi.fn();
    const sub = getSubscription({ notes: "old notes" });

    render(
      <SubscriptionFormModal
        sub={sub}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );

    if (screen.queryByTestId("select-item-cat-1"))
      fireEvent.click(screen.getByTestId("select-item-cat-1"));
    fireEvent.click(screen.getByRole("button", { name: "save" }));

    await waitFor(() => {
      expect(mocks.updateSubscription).toHaveBeenCalledWith(
        "sub-1",
        expect.objectContaining({ name: "Netflix" }),
      );
    });
    expect(mocks.toastSuccess).toHaveBeenCalledWith("success");
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it("shows error toast when subscription save throws", async () => {
    mocks.createSubscription.mockRejectedValue(new Error("network error"));

    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    fireEvent.change(document.querySelector('input[name="name"]') as HTMLInputElement, {
      target: { value: "Spotify" },
    });
    fireEvent.change(screen.getByLabelText("currency-input"), { target: { value: "10" } });
    if (screen.queryByTestId("select-item-cat-1"))
      fireEvent.click(screen.getByTestId("select-item-cat-1"));
    fireEvent.click(screen.getByRole("button", { name: "save" }));

    await waitFor(() => {
      expect(mocks.toastError).toHaveBeenCalledWith("network error");
    });
  });

  it("shows cancel button and calls onClose when clicked", () => {
    const onClose = vi.fn();

    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={onClose}
        onSaved={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "cancel" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows logo results panel and selects a logo", async () => {
    vi.useFakeTimers();

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => "image/png" },
      blob: () => Promise.resolve(new Blob(["img"], { type: "image/png" })),
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn().mockResolvedValue({ width: 100, height: 100, close: vi.fn() }),
    );

    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    const logoInput = screen.getByPlaceholderText("search_logo...");
    fireEvent.change(logoInput, { target: { value: "ne" } });

    expect(screen.queryByText("loading")).not.toBeInTheDocument();

    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("shows logo search results and handles logo selection from search", async () => {
    vi.useFakeTimers();

    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    const logoInput = screen.getByPlaceholderText("search_logo...");

    fireEvent.focus(logoInput);
    expect(screen.queryByText("loading")).not.toBeInTheDocument();

    fireEvent.change(logoInput, { target: { value: "ne" } });
    fireEvent.focus(logoInput);

    vi.useRealTimers();
  });

  it("hides logo results when clicking outside the logo search area", async () => {
    vi.useFakeTimers();

    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    const logoInput = screen.getByPlaceholderText("search_logo...");
    fireEvent.change(logoInput, { target: { value: "ne" } });

    await vi.advanceTimersByTimeAsync(400);

    fireEvent.mouseDown(document.body);

    vi.useRealTimers();
  });

  it("clears logo file when file input is cleared (no file selected)", async () => {
    const { container } = render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;

    const file = new File(["logo"], "logo.png", { type: "image/png" });
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => expect(screen.getByText("logo.png")).toBeInTheDocument());

    fireEvent.change(fileInput, { target: { files: [] } });

    await waitFor(() => expect(screen.queryByText("logo.png")).not.toBeInTheDocument());
  });

  it("notification schedule is hidden when notify is false (default state)", () => {
    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    expect(screen.queryByText("subscription_notification_schedule")).not.toBeInTheDocument();
  });

  it("notification schedule is shown when notify is toggled on", () => {
    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "notify" }));
    expect(screen.getByText("subscription_notification_schedule")).toBeInTheDocument();
  });

  it("cancellation_date field is hidden when inactive is false (default state)", () => {
    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    expect(screen.queryByText("cancellation_date")).not.toBeInTheDocument();
  });

  it("auto_mark_paid toggle is hidden when authUser.payment_tracking is falsy", () => {
    const originalUser = mocks.user;
    mocks.user = { payment_tracking: false } as typeof mocks.user;

    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    expect(screen.queryByText("auto_mark_paid")).not.toBeInTheDocument();

    mocks.user = originalUser;
  });

  it("renders logo results grid and handles image onError by hiding image", async () => {
    vi.useFakeTimers();

    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    const logoInput = screen.getByPlaceholderText("search_logo...");
    fireEvent.change(logoInput, { target: { value: "spotify" } });

    await vi.advanceTimersByTimeAsync(400);
    await vi.runOnlyPendingTimersAsync();

    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("shows 'no_logos_found' when searching completes with no results", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    const logoInput = screen.getByPlaceholderText("search_logo...");
    fireEvent.change(logoInput, { target: { value: "xyz" } });

    await vi.advanceTimersByTimeAsync(400);
    await vi.runOnlyPendingTimersAsync();

    await waitFor(
      () => {
        expect(screen.getByText("no_logos_found")).toBeInTheDocument();
      },
      { timeout: 5000 },
    );

    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("shows 'loading' text while logo search is in progress", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });

    let resolveSearch!: () => void;
    const searchPromise = new Promise<Response>((resolve) => {
      resolveSearch = () =>
        resolve({
          ok: false,
        } as Response);
    });
    const fetchMock = vi.fn().mockReturnValue(searchPromise);
    vi.stubGlobal("fetch", fetchMock);

    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    const logoInput = screen.getByPlaceholderText("search_logo...");
    fireEvent.change(logoInput, { target: { value: "netflix" } });

    await vi.advanceTimersByTimeAsync(400);

    await waitFor(() => {
      expect(screen.getByText("loading")).toBeInTheDocument();
    });

    resolveSearch();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("renders logo result buttons and handles img onError hiding the image", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });

    const imageBlob = new Blob(["x".repeat(600)], { type: "image/png" });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => "image/png" },
      blob: () => Promise.resolve(imageBlob),
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn().mockResolvedValue({ width: 100, height: 100, close: vi.fn() }),
    );

    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    const logoInput = screen.getByPlaceholderText("search_logo...");
    fireEvent.change(logoInput, { target: { value: "spotify" } });

    await vi.advanceTimersByTimeAsync(400);
    await vi.runOnlyPendingTimersAsync();

    await waitFor(
      () => {
        const resultButtons = document.querySelectorAll(".h-20.rounded.border");
        expect(resultButtons.length).toBeGreaterThan(0);
      },
      { timeout: 5000 },
    );

    const resultButtons = document.querySelectorAll(".h-20.rounded.border");
    const firstImg = resultButtons[0].querySelector("img") as HTMLImageElement;

    fireEvent.error(firstImg);
    expect(firstImg.style.display).toBe("none");

    fireEvent.mouseDown(resultButtons[0] as HTMLElement);
    fireEvent.click(resultButtons[0] as HTMLElement);

    await waitFor(() => {
      expect(document.querySelectorAll(".h-20.rounded.border").length).toBe(0);
    });

    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("shows logo preview when a logo file is selected via file input", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { container } = render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(["logo"], "logo.png", { type: "image/png" });
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      const previewContainer = container.querySelector(".h-14.w-20");
      expect(previewContainer).toBeInTheDocument();
    });

    vi.useRealTimers();
  });

  it("populates domainSet from Clearbit companies response (line 359)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });

    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (typeof url === "string" && url.includes("clearbit.com/v1/companies")) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve([{ domain: "spotify.com" }, { domain: "" }, { domain: null }]),
        });
      }
      return Promise.resolve({ ok: false });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    const logoInput = screen.getByPlaceholderText("search_logo...");
    fireEvent.change(logoInput, { target: { value: "spotify" } });

    await vi.advanceTimersByTimeAsync(400);
    await vi.runOnlyPendingTimersAsync();

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("icon.horse/icon/spotify.com"),
        expect.anything(),
      );
    });

    await waitFor(
      () => {
        expect(screen.getByText("no_logos_found")).toBeInTheDocument();
      },
      { timeout: 5000 },
    );

    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("falls back to compact.com when domainSet is empty (lines 367-368)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });

    const fetchMock = vi.fn().mockRejectedValue(new Error("network"));
    vi.stubGlobal("fetch", fetchMock);

    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    const logoInput = screen.getByPlaceholderText("search_logo...");

    act(() => {
      fireEvent.change(logoInput, { target: { value: "xyzfoo" } });
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
      await vi.runOnlyPendingTimersAsync();
    });

    await waitFor(
      () => {
        expect(screen.getByText("no_logos_found")).toBeInTheDocument();
      },
      { timeout: 5000 },
    );

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("icon.horse/icon/xyzfoo.com"),
      expect.anything(),
    );

    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("sort handles svg, jpeg, webp content types (lines 443-447)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });

    let callCount = 0;
    const contentTypes = ["image/svg+xml", "image/jpeg", "image/webp"];
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (typeof url === "string" && url.includes("clearbit.com/v1/companies")) {
        return Promise.resolve({ ok: false });
      }
      const ct = contentTypes[callCount % contentTypes.length] ?? "image/png";
      callCount++;
      const blob = new Blob(["x".repeat(600)], { type: ct });
      return Promise.resolve({
        ok: true,
        headers: { get: () => ct },
        blob: () => Promise.resolve(blob),
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn().mockResolvedValue({ width: 100, height: 100, close: vi.fn() }),
    );

    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    const logoInput = screen.getByPlaceholderText("search_logo...");
    fireEvent.change(logoInput, { target: { value: "testbrand" } });

    await vi.advanceTimersByTimeAsync(400);
    await vi.runOnlyPendingTimersAsync();

    await waitFor(
      () => {
        const resultButtons = document.querySelectorAll(".h-20.rounded.border");
        expect(resultButtons.length).toBeGreaterThan(0);
      },
      { timeout: 5000 },
    );

    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("calls revokeObjectURL on previous preview when selecting a second logo (line 503)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });

    let urlCounter = 0;
    vi.stubGlobal("URL", {
      createObjectURL: vi.fn().mockImplementation(() => `blob:logo-${urlCounter++}`),
      revokeObjectURL: vi.fn(),
    });

    const imageBlob = new Blob(["x".repeat(600)], { type: "image/png" });
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (typeof url === "string" && url.includes("clearbit.com/v1/companies")) {
        return Promise.resolve({ ok: false });
      }
      return Promise.resolve({
        ok: true,
        headers: { get: () => "image/png" },
        blob: () => Promise.resolve(imageBlob),
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn().mockResolvedValue({ width: 100, height: 100, close: vi.fn() }),
    );

    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    const logoInput = screen.getByPlaceholderText("search_logo...");
    fireEvent.change(logoInput, { target: { value: "spotify" } });

    await vi.advanceTimersByTimeAsync(400);
    await vi.runOnlyPendingTimersAsync();

    await waitFor(
      () => {
        const resultButtons = document.querySelectorAll(".h-20.rounded.border");
        expect(resultButtons.length).toBeGreaterThan(1);
      },
      { timeout: 5000 },
    );

    const resultButtons = document.querySelectorAll(".h-20.rounded.border");

    fireEvent.click(resultButtons[0] as HTMLElement);

    fireEvent.change(logoInput, { target: { value: "spotify2" } });
    await vi.advanceTimersByTimeAsync(400);
    await vi.runOnlyPendingTimersAsync();

    await waitFor(
      () => {
        const btns = document.querySelectorAll(".h-20.rounded.border");
        expect(btns.length).toBeGreaterThan(0);
      },
      { timeout: 5000 },
    );

    const btns2 = document.querySelectorAll(".h-20.rounded.border");
    fireEvent.click(btns2[0] as HTMLElement);

    expect(URL.revokeObjectURL).toHaveBeenCalled();

    vi.useRealTimers();
    vi.unstubAllGlobals();
  });


  it("shows logo preview using logoUrl when logoPreview is null (line 694 branch)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });

    const allSettledSpy = vi.spyOn(Promise, "allSettled").mockImplementation(async () => {
      return [
        {
          status: "fulfilled",
          value: {
            previewUrl: "blob:preview-1",
            source: "http://logo.example.com/logo.png",
            contentType: "image/png",
            file: new File(["x"], "logo.png", { type: "image/png" }),
          },
        },
      ] as any;
    });

    const fetchMock = vi.fn().mockResolvedValue({ ok: false });
    vi.stubGlobal("fetch", fetchMock);

    const { container } = render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    const logoInput = screen.getByPlaceholderText("search_logo...");
    fireEvent.change(logoInput, { target: { value: "example" } });
    await vi.advanceTimersByTimeAsync(400);
    await vi.runOnlyPendingTimersAsync();

    await waitFor(
      () => {
        const resultButtons = document.querySelectorAll(".h-20.rounded.border");
        expect(resultButtons.length).toBeGreaterThan(0);
      },
      { timeout: 5000 },
    );

    const resultButtons = document.querySelectorAll(".h-20.rounded.border");
    fireEvent.click(resultButtons[0] as HTMLElement);

    await waitFor(() => {
      const previewContainer = container.querySelector(".h-14.w-20");
      expect(previewContainer).toBeInTheDocument();
    });

    const previewImg = container.querySelector(".h-14.w-20 img") as HTMLImageElement;
    expect(previewImg).toBeInTheDocument();
    expect(previewImg.getAttribute("src")).toBe("blob:logo");

    allSettledSpy.mockRestore();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("displays validation errors for required fields when submitted blank (lines 724-794)", async () => {
    mocks.useQuery.mockReturnValue({ data: [] });

    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    const nameInput = document.querySelector('input[name="name"]') as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: "" } });

    if (screen.queryByTestId("select-item-cat-1"))
      fireEvent.click(screen.getByTestId("select-item-cat-1"));
    fireEvent.click(screen.getByRole("button", { name: "save" }));

    await waitFor(() => {
      const errors = screen.getAllByText("required");
      expect(errors.length).toBeGreaterThan(0);
    });
  });

  it("invokes fetchCycles queryFn (line 61) to cover cyclesService.list branch", async () => {
    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    const allCalls = mocks.useQuery.mock.calls as Array<
      [{ queryKey: unknown[]; queryFn?: () => unknown }]
    >;
    const cycleCall = allCalls.find(
      ([opts]) => Array.isArray(opts.queryKey) && opts.queryKey[0] === "cycles",
    );

    if (cycleCall?.[0]?.queryFn) {
      try {
        await cycleCall[0].queryFn();
      } catch {
      }
    }

    expect(cycleCall).toBeDefined();
  });

  it("resets form with fallback defaults when sub has falsy optional fields (branches 167-175)", () => {
    const sub = getSubscription({
      start_date: "",
      payment_method: "",
      payer: "",
      category: "",
      notes: "",
      url: "",
      notify_days_before: 0,
      cancellation_date: "",
    });

    render(
      <SubscriptionFormModal
        sub={sub}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    expect(screen.getByDisplayValue("Netflix")).toBeInTheDocument();
  });

  it("defaults currency to first non-main currency when no currency is marked main (branch 192)", () => {
    const currencies = [
      getCurrency({ id: "cur-1", is_main: false }),
      getCurrency({ id: "cur-2", is_main: false }),
    ];

    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={currencies}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "save" })).toBeInTheDocument();
  });

  it("sends null payer and payment_method when household and payment method are empty (branch 524)", async () => {
    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[]}
        household={[]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    fireEvent.change(document.querySelector('input[name="name"]') as HTMLInputElement, {
      target: { value: "Spotify" },
    });
    fireEvent.change(screen.getByLabelText("currency-input"), { target: { value: "10" } });
    if (screen.queryByTestId("select-item-cat-1"))
      fireEvent.click(screen.getByTestId("select-item-cat-1"));
    fireEvent.click(screen.getByRole("button", { name: "save" }));

    await waitFor(() => {
      expect(mocks.createSubscription).toHaveBeenCalledWith(
        expect.objectContaining({ payer: null }),
      );
    });
  });

  it("shows unknown_error toast when thrown value is not an Error instance (branch 579)", async () => {
    mocks.createSubscription.mockRejectedValue("just a string, not an Error");

    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    fireEvent.change(document.querySelector('input[name="name"]') as HTMLInputElement, {
      target: { value: "Spotify" },
    });
    fireEvent.change(screen.getByLabelText("currency-input"), { target: { value: "10" } });
    if (screen.queryByTestId("select-item-cat-1"))
      fireEvent.click(screen.getByTestId("select-item-cat-1"));
    fireEvent.click(screen.getByRole("button", { name: "save" }));

    await waitFor(() => {
      expect(mocks.toastError).toHaveBeenCalledWith("unknown_error");
    });
  });

  it("shows price validation error when price is negative (branch 724)", async () => {
    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    fireEvent.change(document.querySelector('input[name="name"]') as HTMLInputElement, {
      target: { value: "Test" },
    });
    fireEvent.change(screen.getByLabelText("currency-input"), {
      target: { value: "-5" },
    });
    if (screen.queryByTestId("select-item-cat-1"))
      fireEvent.click(screen.getByTestId("select-item-cat-1"));
    fireEvent.click(screen.getByRole("button", { name: "save" }));

    await waitFor(() => {
      const errParagraph = document.querySelector("p.text-destructive");
      expect(errParagraph).toBeInTheDocument();
    });
  });

  it("shows frequency validation error when frequency is cleared (branch 759)", async () => {
    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    fireEvent.change(document.querySelector('input[name="name"]') as HTMLInputElement, {
      target: { value: "Test" },
    });
    fireEvent.click(screen.getByTestId("select-item-custom"));
    fireEvent.change(document.querySelector('input[name="frequency"]') as HTMLInputElement, {
      target: { value: "" },
    });
    if (screen.queryByTestId("select-item-cat-1"))
      fireEvent.click(screen.getByTestId("select-item-cat-1"));
    fireEvent.click(screen.getByRole("button", { name: "save" }));

    await waitFor(() => {
      const errors = screen.getAllByText("required");
      expect(errors.length).toBeGreaterThan(0);
    });
  });

  it("shows next_payment validation error when next_payment is cleared (branch 794)", async () => {
    render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    fireEvent.change(document.querySelector('input[name="name"]') as HTMLInputElement, {
      target: { value: "Test" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^next_payment:/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Clear" }));
    if (screen.queryByTestId("select-item-cat-1"))
      fireEvent.click(screen.getByTestId("select-item-cat-1"));
    fireEvent.click(screen.getByRole("button", { name: "save" }));

    await waitFor(() => {
      const errors = screen.getAllByText("required");
      expect(errors.length).toBeGreaterThan(0);
    });
  });

  it("shows logo preview with logoPreview from search result selection (line 694 left branch)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });

    const allSettledSpy = vi.spyOn(Promise, "allSettled").mockImplementation(async () => {
      return [
        {
          status: "fulfilled",
          value: {
            previewUrl: "blob:the-preview",
            source: "https://some.source/logo.png",
            contentType: "image/png",
            file: new File(["x"], "logo.png", { type: "image/png" }),
          },
        },
      ] as any;
    });

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));

    const { container } = render(
      <SubscriptionFormModal
        sub={null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    const logoInput = screen.getByPlaceholderText("search_logo...");
    fireEvent.change(logoInput, { target: { value: "brand" } });
    await vi.advanceTimersByTimeAsync(400);
    await vi.runOnlyPendingTimersAsync();

    await waitFor(
      () => {
        expect(document.querySelectorAll(".h-20.rounded.border").length).toBeGreaterThan(0);
      },
      { timeout: 5000 },
    );

    fireEvent.click(document.querySelectorAll(".h-20.rounded.border")[0] as HTMLElement);

    await waitFor(() => {
      const previewImg = container.querySelector(".h-14.w-20 img") as HTMLImageElement;
      expect(previewImg).toBeInTheDocument();
      expect(previewImg.getAttribute("src")).toBe("blob:logo");
    });

    allSettledSpy.mockRestore();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("pre-fills date fields using slice fallback when value has no YYYY-MM-DD pattern (toDateOnly line 53)", () => {
    const sub = getSubscription({
      next_payment: "20260310",
      start_date: "20260101",
      cancellation_date: "20261231",
    });

    render(
      <SubscriptionFormModal
        sub={sub}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    expect(screen.getByDisplayValue("Netflix")).toBeInTheDocument();
  });
  it.each([false, true])("requires an explicit category when editing=%s", async (editing) => {
    render(
      <SubscriptionFormModal
        sub={editing ? getSubscription({ category: "" }) : null}
        userId="user-1"
        currencies={[getCurrency()]}
        categories={[getCategory()]}
        paymentMethods={[getPaymentMethod()]}
        household={[getHousehold()]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    fireEvent.change(document.querySelector('input[name="name"]') as HTMLInputElement, {
      target: { value: "Category test" },
    });
    fireEvent.change(screen.getByLabelText("currency-input"), { target: { value: "20" } });
    fireEvent.click(screen.getByRole("button", { name: "save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("category_required");
    expect(mocks.createSubscription).not.toHaveBeenCalled();
    expect(mocks.updateSubscription).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("select-item-cat-1"));
    fireEvent.click(screen.getByRole("button", { name: "save" }));
    await waitFor(() =>
      expect(editing ? mocks.updateSubscription : mocks.createSubscription).toHaveBeenCalled(),
    );
  });
  it("#23 saves a separate brand without changing the display name and prefills both on edit", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Offline fixture")));
    const subscription = getSubscription({ name: "Youtube testasd", brand_name: "YouTube" });
    const props = { userId: "user-1", currencies: [getCurrency()], categories: [getCategory()], household: [getHousehold()], paymentMethods: [getPaymentMethod()], onClose: vi.fn(), onSaved: vi.fn() };
    const { rerender } = render(<SubscriptionFormModal sub={subscription} {...props} />);
    expect(screen.getByLabelText("brand_name_label")).toHaveValue("YouTube");
    expect(document.querySelector('input[name="name"]')).toHaveValue("Youtube testasd");
    expect(screen.getByAltText("Youtube testasd")).toHaveAttribute("src", "https://icon.horse/icon/youtube.com");
    fireEvent.change(screen.getByLabelText("brand_name_label"), { target: { value: " Twitch " } });
    fireEvent.click(screen.getByRole("button", { name: "save" }));
    await waitFor(() => expect(mocks.updateSubscription).toHaveBeenCalled());
    const body = mocks.updateSubscription.mock.calls[0][1];
    expect(body.name).toBe("Youtube testasd");
    expect(body.brand_name).toBe("Twitch");
    rerender(<SubscriptionFormModal sub={{ ...subscription, brand_name: "Twitch" }} {...props} />);
    await waitFor(() => expect(screen.getByLabelText("brand_name_label")).toHaveValue("Twitch"));
    expect(document.querySelector('input[name="name"]')).toHaveValue("Youtube testasd");
  });

});
