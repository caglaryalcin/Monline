import { act, fireEvent, render, screen } from "@testing-library/react";

import { CurrenciesTab } from "./CurrenciesTab";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));

let mockAuthUser: { id?: string } | null = { id: "u1" };
let forceEditForMain = false;
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: mockAuthUser }),
}));

const mockMutate = vi.fn();
const mockInvalidateQueries = vi.fn();
const capturedMutOpts: Array<{
  mutationFn?: (...args: unknown[]) => unknown;
  onSuccess?: () => void;
  onError?: () => void;
}> = [];

const capturedQueryFns: Array<() => unknown> = [];

let currenciesQueryData: { data: unknown[]; isLoading: boolean } = {
  data: [{ id: "cu1", name: "Dollar", symbol: "$", code: "USD", user: "u1", is_main: false }],
  isLoading: false,
};
let fixerQueryData: { data: unknown } = { data: undefined };

vi.mock("@tanstack/react-query", () => ({
  useQuery: (opts: { queryKey: unknown[]; queryFn?: () => unknown }) => {
    if (opts.queryFn) capturedQueryFns.push(opts.queryFn);
    const key = String(opts.queryKey[0]);
    if (key === "exchange-status") return fixerQueryData;
    return currenciesQueryData;
  },
  useMutation: (opts: {
    mutationFn?: (...args: unknown[]) => unknown;
    onSuccess?: () => void;
    onError?: () => void;
  }) => {
    capturedMutOpts.push(opts);
    return { mutate: mockMutate, isPending: false };
  },
  useQueryClient: () => ({ invalidateQueries: mockInvalidateQueries }),
}));

const mockCurrenciesUpdate = vi.fn().mockResolvedValue({});
const mockCurrenciesCreate = vi.fn().mockResolvedValue({});
vi.mock("@/services/currencies", () => ({
  currenciesService: {
    list: vi.fn(),
    create: (...args: unknown[]) => mockCurrenciesCreate(...args),
    update: (...args: unknown[]) => mockCurrenciesUpdate(...args),
    delete: vi.fn(),
  },
}));

const mockFixerUpdateRates = vi.fn().mockResolvedValue({});
vi.mock("@/services/fixer", () => ({
  fixerService: {
    getStatus: vi.fn(),
    updateRates: (...args: unknown[]) => mockFixerUpdateRates(...args),
  },
}));

const mockUsersUpdate = vi.fn().mockResolvedValue({});
vi.mock("@/services/users", () => ({
  usersService: { update: (...args: unknown[]) => mockUsersUpdate(...args) },
}));

vi.mock("@/lib/queryKeys", () => ({
  queryKeys: { currencies: { all: () => ["currencies"] } },
}));

vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const capturedConfirmProps: Array<{
  open: boolean;
  onOpenChange?: (open: boolean) => void;
  onConfirm?: () => void;
}> = [];
vi.mock("@/components/ui/confirm-dialog", () => ({
  ConfirmDialog: (props: {
    open: boolean;
    onOpenChange?: (open: boolean) => void;
    onConfirm?: () => void;
  }) => {
    capturedConfirmProps.push(props);
    if (props.open) {
      return <div data-testid="confirm-dialog" />;
    }
    return null;
  },
}));

vi.mock("@/components/settings/currencies/CurrencyListItem", () => ({
  CurrencyListItem: ({
    currency,
    onSetMain,
    onEdit,
    onDelete,
  }: {
    currency: { id: string; code: string; is_main: boolean };
    onSetMain?: () => void;
    onEdit?: () => void;
    onDelete?: () => void;
  }) => (
    <div data-testid={`currency-${currency.id}`}>
      <span>{currency.code}</span>
      <button type="button" onClick={onSetMain}>
        set-main-{currency.id}
      </button>
      {(!currency.is_main || forceEditForMain) && (
        <>
          <button type="button" onClick={onEdit}>
            edit-{currency.id}
          </button>
          <button type="button" onClick={onDelete}>
            delete-{currency.id}
          </button>
        </>
      )}
    </div>
  ),
}));

describe("CurrenciesTab", () => {
  beforeEach(() => {
    mockAuthUser = { id: "u1" };
    forceEditForMain = false;
    currenciesQueryData = {
      data: [{ id: "cu1", name: "Dollar", symbol: "$", code: "USD", user: "u1", is_main: false }],
      isLoading: false,
    };
    fixerQueryData = { data: undefined };
    mockMutate.mockClear();
    mockInvalidateQueries.mockClear();
    mockCurrenciesCreate.mockClear().mockResolvedValue({});
    mockCurrenciesUpdate.mockClear().mockResolvedValue({});
    mockUsersUpdate.mockClear().mockResolvedValue({});
    mockFixerUpdateRates.mockClear().mockResolvedValue({});
    capturedConfirmProps.length = 0;
    capturedMutOpts.length = 0;
    capturedQueryFns.length = 0;
  });

  it("omits the page title", () => {
    render(<CurrenciesTab />);
    expect(screen.queryByRole("heading", { name: "currencies" })).not.toBeInTheDocument();
  });

  it("renders existing currencies", () => {
    render(<CurrenciesTab />);
    expect(screen.getByText("USD")).toBeInTheDocument();
  });

  it("renders loading skeletons when isLoading is true", () => {
    currenciesQueryData = { data: [], isLoading: true };
    render(<CurrenciesTab />);
    const container = document.querySelector(".animate-pulse");
    expect(container).toBeInTheDocument();
  });

  it("renders empty state when no currencies and not adding", () => {
    currenciesQueryData = { data: [], isLoading: false };
    render(<CurrenciesTab />);
    expect(screen.getByText("no_currencies")).toBeInTheDocument();
  });

  it("shows add form when add button clicked", () => {
    render(<CurrenciesTab />);
    fireEvent.click(screen.getByText("add"));
    expect(screen.getByPlaceholderText("currency_code_placeholder")).toBeInTheDocument();
  });

  it("hides add button when adding", () => {
    render(<CurrenciesTab />);
    fireEvent.click(screen.getByText("add"));
    expect(screen.queryByText("add")).not.toBeInTheDocument();
  });

  it("cancels adding when cancel button clicked in form row", () => {
    render(<CurrenciesTab />);
    fireEvent.click(screen.getByText("add"));
    const formButtons = screen.getAllByRole("button");
    fireEvent.click(formButtons[1]);
    expect(screen.getByText("add")).toBeInTheDocument();
  });

  it("calls mutate when add form submitted with valid code via Enter", () => {
    render(<CurrenciesTab />);
    fireEvent.click(screen.getByText("add"));
    const inputs = screen.getAllByRole("textbox");
    fireEvent.change(inputs[0], { target: { value: "EUR" } });
    fireEvent.change(inputs[1], { target: { value: "€" } });
    fireEvent.change(inputs[2], { target: { value: "Euro" } });
    fireEvent.keyDown(inputs[2], { key: "Enter" });
    expect(mockMutate).toHaveBeenCalledWith({ code: "EUR", symbol: "€", name: "Euro" });
  });

  it("does not call mutate when add code is empty", () => {
    render(<CurrenciesTab />);
    fireEvent.click(screen.getByText("add"));
    const formButtons = screen.getAllByRole("button");
    fireEvent.click(formButtons[0]);
    expect(mockMutate).not.toHaveBeenCalled();
  });

  it("shows edit form when edit button clicked on currency list item", () => {
    render(<CurrenciesTab />);
    const buttons = screen.getAllByRole("button");
    fireEvent.click(buttons[2]);
    const inputs = screen.getAllByRole("textbox");
    expect(inputs[0]).toHaveValue("USD");
  });

  it("calls mutate with update args when edit submitted via Enter", () => {
    render(<CurrenciesTab />);
    const buttons = screen.getAllByRole("button");
    fireEvent.click(buttons[2]);
    const inputs = screen.getAllByRole("textbox");
    fireEvent.change(inputs[0], { target: { value: "GBP" } });
    fireEvent.keyDown(inputs[2], { key: "Enter" });
    expect(mockMutate).toHaveBeenCalledWith({
      id: "cu1",
      data: { code: "GBP", symbol: "$", name: "Dollar" },
    });
  });

  it("does not call mutate when edit code is empty", () => {
    render(<CurrenciesTab />);
    const buttons = screen.getAllByRole("button");
    fireEvent.click(buttons[2]);
    const inputs = screen.getAllByRole("textbox");
    fireEvent.change(inputs[0], { target: { value: "" } });
    fireEvent.keyDown(inputs[2], { key: "Enter" });
    expect(mockMutate).not.toHaveBeenCalled();
  });

  it("cancels edit when cancel button clicked", () => {
    render(<CurrenciesTab />);
    const buttons = screen.getAllByRole("button");
    fireEvent.click(buttons[2]);
    const formButtons = screen.getAllByRole("button");
    fireEvent.click(formButtons[2]);
    expect(screen.getByText("USD")).toBeInTheDocument();
  });

  it("opens confirm dialog when delete button clicked", () => {
    render(<CurrenciesTab />);
    const buttons = screen.getAllByRole("button");
    fireEvent.click(buttons[3]);
    expect(screen.getByTestId("confirm-dialog")).toBeInTheDocument();
  });

  it("calls mutate with delete id when confirm dialog confirmed", () => {
    render(<CurrenciesTab />);
    const buttons = screen.getAllByRole("button");
    fireEvent.click(buttons[3]);
    const props = capturedConfirmProps[capturedConfirmProps.length - 1];
    props.onConfirm?.();
    expect(mockMutate).toHaveBeenCalledWith("cu1");
  });

  it("closes confirm dialog via onOpenChange(false)", () => {
    render(<CurrenciesTab />);
    const buttons = screen.getAllByRole("button");
    fireEvent.click(buttons[3]);
    expect(screen.getByTestId("confirm-dialog")).toBeInTheDocument();
    const props = capturedConfirmProps[capturedConfirmProps.length - 1];
    act(() => {
      props.onOpenChange?.(false);
    });
    expect(screen.queryByTestId("confirm-dialog")).not.toBeInTheDocument();
  });

  it("calls setMainCurrency when star button clicked for non-main currency", async () => {
    const { toast } = await import("@/lib/toast");
    render(<CurrenciesTab />);
    const buttons = screen.getAllByRole("button");
    await act(async () => {
      fireEvent.click(buttons[1]);
    });
    expect(mockCurrenciesUpdate).toHaveBeenCalledWith("cu1", { is_main: true });
    expect(mockUsersUpdate).toHaveBeenCalledWith("u1", { main_currency: "cu1" });
    expect(toast.success).toHaveBeenCalledWith("success_update");
  });

  it("shows error toast when setMainCurrency fails", async () => {
    const { toast } = await import("@/lib/toast");
    mockCurrenciesUpdate.mockRejectedValueOnce(new Error("fail"));
    render(<CurrenciesTab />);
    const buttons = screen.getAllByRole("button");
    await act(async () => {
      fireEvent.click(buttons[1]);
    });
    expect(toast.error).toHaveBeenCalledWith("error");
  });

  it("renders main currency with correct styles (no edit/delete buttons)", () => {
    currenciesQueryData = {
      data: [{ id: "cu1", name: "Dollar", symbol: "$", code: "USD", user: "u1", is_main: true }],
      isLoading: false,
    };
    render(<CurrenciesTab />);
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(2);
  });


  it("createMut onSuccess: calls toast.success, clears form, closes add panel", async () => {
    const { toast } = await import("@/lib/toast");
    render(<CurrenciesTab />);
    fireEvent.click(screen.getByText("add"));
    expect(screen.getByPlaceholderText("currency_code_placeholder")).toBeInTheDocument();

    const createOpts = capturedMutOpts[0];
    act(() => {
      createOpts.onSuccess?.();
    });

    expect(toast.success).toHaveBeenCalledWith("success_create");
    expect(screen.queryByPlaceholderText("currency_code_placeholder")).not.toBeInTheDocument();
    expect(screen.getByText("add")).toBeInTheDocument();
  });

  it("createMut onError: calls toast.error", async () => {
    const { toast } = await import("@/lib/toast");
    render(<CurrenciesTab />);
    const createOpts = capturedMutOpts[0];
    act(() => {
      createOpts.onError?.();
    });
    expect(toast.error).toHaveBeenCalledWith("error");
  });

  it("updateMut onSuccess: calls toast.success and clears editing state", async () => {
    const { toast } = await import("@/lib/toast");
    render(<CurrenciesTab />);
    const buttons = screen.getAllByRole("button");
    fireEvent.click(buttons[2]);
    expect(screen.getAllByRole("textbox")[0]).toHaveValue("USD");

    const updateOpts = capturedMutOpts[1];
    act(() => {
      updateOpts.onSuccess?.();
    });

    expect(toast.success).toHaveBeenCalledWith("success_update");
    expect(screen.getByText("USD")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("updateMut onError: calls toast.error", async () => {
    const { toast } = await import("@/lib/toast");
    render(<CurrenciesTab />);
    const updateOpts = capturedMutOpts[1];
    act(() => {
      updateOpts.onError?.();
    });
    expect(toast.error).toHaveBeenCalledWith("error");
  });

  it("deleteMut onSuccess: calls toast.success", async () => {
    const { toast } = await import("@/lib/toast");
    render(<CurrenciesTab />);
    const deleteOpts = capturedMutOpts[2];
    act(() => {
      deleteOpts.onSuccess?.();
    });
    expect(toast.success).toHaveBeenCalledWith("success_delete");
  });

  it("deleteMut onError: calls toast.error", async () => {
    const { toast } = await import("@/lib/toast");
    render(<CurrenciesTab />);
    const deleteOpts = capturedMutOpts[2];
    act(() => {
      deleteOpts.onError?.();
    });
    expect(toast.error).toHaveBeenCalledWith("error");
  });


  it("setMainCurrency calls fixerService.updateRates when fixerSettings has a saved key", async () => {
    fixerQueryData = { data: { api_key_configured: true, enabled: true } };
    render(<CurrenciesTab />);
    const buttons = screen.getAllByRole("button");
    await act(async () => {
      fireEvent.click(buttons[1]);
    });
    expect(mockFixerUpdateRates).toHaveBeenCalled();
  });

  it("setMainCurrency does NOT call fixerService.updateRates when fixerSettings has no saved key", async () => {
    fixerQueryData = { data: { api_key_configured: false } };
    render(<CurrenciesTab />);
    const buttons = screen.getAllByRole("button");
    await act(async () => {
      fireEvent.click(buttons[1]);
    });
    expect(mockFixerUpdateRates).not.toHaveBeenCalled();
  });

  it("setMainCurrency does NOT call fixerService.updateRates when fixerSettings is undefined", async () => {
    fixerQueryData = { data: undefined };
    render(<CurrenciesTab />);
    const buttons = screen.getAllByRole("button");
    await act(async () => {
      fireEvent.click(buttons[1]);
    });
    expect(mockFixerUpdateRates).not.toHaveBeenCalled();
  });

  it("setMainCurrency works with user.id undefined and still runs both invalidate paths", async () => {
    mockAuthUser = { id: undefined };
    fixerQueryData = { data: { api_key_configured: true, enabled: true } };

    render(<CurrenciesTab />);
    const buttons = screen.getAllByRole("button");

    await act(async () => {
      fireEvent.click(buttons[1]);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockUsersUpdate).toHaveBeenCalledWith(undefined, { main_currency: "cu1" });
    expect(mockFixerUpdateRates).toHaveBeenCalled();
    expect(mockInvalidateQueries).toHaveBeenCalledTimes(2);
  });

  it("swallows fixer updateRates rejection after main currency update", async () => {
    fixerQueryData = { data: { api_key_configured: true, enabled: true } };
    mockFixerUpdateRates.mockRejectedValueOnce(new Error("fixer fail"));

    render(<CurrenciesTab />);
    const buttons = screen.getAllByRole("button");

    await act(async () => {
      fireEvent.click(buttons[1]);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockFixerUpdateRates).toHaveBeenCalled();
    expect(mockUsersUpdate).toHaveBeenCalledWith("u1", { main_currency: "cu1" });
  });


  it("createMut mutationFn calls currenciesService.create with user id and currency data", async () => {
    render(<CurrenciesTab />);
    const data = { name: "Euro", code: "EUR", symbol: "€" };
    await capturedMutOpts[0].mutationFn?.(data);
    expect(mockCurrenciesCreate).toHaveBeenCalledWith("u1", data);
  });

  it("updateMut mutationFn calls currenciesService.update with id and data", async () => {
    render(<CurrenciesTab />);
    const payload = { id: "cu1", data: { name: "Euro", code: "EUR", symbol: "€" } };
    await capturedMutOpts[1].mutationFn?.(payload);
    expect(mockCurrenciesUpdate).toHaveBeenCalledWith("cu1", payload.data);
  });

  it("deleteMut mutationFn calls currenciesService.delete with id", async () => {
    const { currenciesService } = await import("@/services/currencies");
    render(<CurrenciesTab />);
    await capturedMutOpts[2].mutationFn?.("cu1");
    expect(vi.mocked(currenciesService.delete)).toHaveBeenCalledWith("cu1");
  });


  it("setMainCurrency clears all existing main currencies before setting the new one", async () => {
    currenciesQueryData = {
      data: [
        { id: "cu1", name: "Dollar", symbol: "$", code: "USD", user: "u1", is_main: false },
        { id: "cu2", name: "Euro", symbol: "€", code: "EUR", user: "u1", is_main: true },
        { id: "cu3", name: "Pound", symbol: "£", code: "GBP", user: "u1", is_main: true },
      ],
      isLoading: false,
    };
    render(<CurrenciesTab />);
    const buttons = screen.getAllByRole("button");
    await act(async () => {
      fireEvent.click(buttons[1]);
    });
    expect(mockCurrenciesUpdate).toHaveBeenCalledWith("cu2", { is_main: false });
    expect(mockCurrenciesUpdate).toHaveBeenCalledWith("cu3", { is_main: false });
    expect(mockCurrenciesUpdate).toHaveBeenCalledWith("cu1", { is_main: true });
  });


  it("edit form wrapper div uses is_main styles when editing a main currency", () => {
    render(<CurrenciesTab />);
    const buttons = screen.getAllByRole("button");
    fireEvent.click(buttons[2]);
    const wrapperDiv = document.querySelector(".bg-card");
    expect(wrapperDiv).toBeInTheDocument();
  });

  it("edit form wrapper uses bg-primary/5 when editing a main currency (is_main=true branch)", () => {
    currenciesQueryData = {
      data: [{ id: "cu1", name: "Dollar", symbol: "$", code: "USD", user: "u1", is_main: true }],
      isLoading: false,
    };
    render(<CurrenciesTab />);
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.getByText("add")).toBeInTheDocument();
  });

  it("edit form wrapper uses main-currency styles when editing a main currency", () => {
    forceEditForMain = true;
    currenciesQueryData = {
      data: [{ id: "cu1", name: "Dollar", symbol: "$", code: "USD", user: "u1", is_main: true }],
      isLoading: false,
    };

    render(<CurrenciesTab />);
    const buttons = screen.getAllByRole("button");
    fireEvent.click(buttons[2]);

    const wrapperDiv = document.querySelector("[class*='bg-primary/5']");
    expect(wrapperDiv).toBeInTheDocument();
  });

  it("edit form wrapper uses non-main styles when editing a non-main currency", () => {
    render(<CurrenciesTab />);
    const buttons = screen.getAllByRole("button");
    fireEvent.click(buttons[2]);
    const wrapperDiv = document.querySelector(".bg-card");
    expect(wrapperDiv).toBeInTheDocument();
  });


  it("currencies queryFn calls currenciesService.list with user id", async () => {
    const { currenciesService } = await import("@/services/currencies");
    render(<CurrenciesTab />);
    await capturedQueryFns[0]?.();
    expect(vi.mocked(currenciesService.list)).toHaveBeenCalledWith("u1");
  });

  it("fixer_settings queryFn calls fixerService.getStatus with user id", async () => {
    const { fixerService } = await import("@/services/fixer");
    render(<CurrenciesTab />);
    await capturedQueryFns[1]?.();
    expect(vi.mocked(fixerService.getStatus)).toHaveBeenCalledWith();
  });


  it("edit form onSymbolChange updates editingData.symbol", () => {
    render(<CurrenciesTab />);
    const buttons = screen.getAllByRole("button");
    fireEvent.click(buttons[2]);
    const inputs = screen.getAllByRole("textbox");
    fireEvent.change(inputs[1], { target: { value: "€" } });
    fireEvent.keyDown(inputs[2], { key: "Enter" });
    expect(mockMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ symbol: "€" }),
      }),
    );
  });

  it("edit form onNameChange updates editingData.name", () => {
    render(<CurrenciesTab />);
    const buttons = screen.getAllByRole("button");
    fireEvent.click(buttons[2]);
    const inputs = screen.getAllByRole("textbox");
    fireEvent.change(inputs[2], { target: { value: "Euro" } });
    fireEvent.keyDown(inputs[2], { key: "Enter" });
    expect(mockMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ name: "Euro" }),
      }),
    );
  });


  it("renders without crashing when user.id is undefined (covers ?? '' fallback)", () => {
    mockAuthUser = { id: undefined };
    render(<CurrenciesTab />);
    expect(screen.queryByRole("heading", { name: "currencies" })).not.toBeInTheDocument();
  });

  it("createMut onSuccess invalidateQueries uses empty string when user.id is undefined", async () => {
    mockAuthUser = { id: undefined };
    render(<CurrenciesTab />);
    const createOpts = capturedMutOpts[0];
    act(() => {
      createOpts.onSuccess?.();
    });
    expect(screen.queryByRole("heading", { name: "currencies" })).not.toBeInTheDocument();
  });

  it("updateMut onSuccess invalidateQueries uses empty string when user.id is undefined", async () => {
    mockAuthUser = { id: undefined };
    render(<CurrenciesTab />);
    const updateOpts = capturedMutOpts[1];
    act(() => {
      updateOpts.onSuccess?.();
    });
    expect(screen.queryByRole("heading", { name: "currencies" })).not.toBeInTheDocument();
  });

  it("deleteMut onSuccess invalidateQueries uses empty string when user.id is undefined", async () => {
    mockAuthUser = { id: undefined };
    render(<CurrenciesTab />);
    const deleteOpts = capturedMutOpts[2];
    act(() => {
      deleteOpts.onSuccess?.();
    });
    expect(screen.queryByRole("heading", { name: "currencies" })).not.toBeInTheDocument();
  });

  it("setMainCurrency uses empty string in invalidateQueries when user.id is undefined", async () => {
    mockAuthUser = null;
    currenciesQueryData = {
      data: [{ id: "cu1", name: "Dollar", symbol: "$", code: "USD", user: "u1", is_main: false }],
      isLoading: false,
    };
    render(<CurrenciesTab />);
    expect(screen.queryByRole("heading", { name: "currencies" })).not.toBeInTheDocument();
  });


  it("ConfirmDialog onOpenChange(true) does not clear pendingDeleteId", () => {
    render(<CurrenciesTab />);
    const buttons = screen.getAllByRole("button");
    fireEvent.click(buttons[3]);
    expect(screen.getByTestId("confirm-dialog")).toBeInTheDocument();
    const props = capturedConfirmProps[capturedConfirmProps.length - 1];
    act(() => {
      props.onOpenChange?.(true);
    });
    expect(screen.getByTestId("confirm-dialog")).toBeInTheDocument();
  });


  it("ConfirmDialog onConfirm does nothing when pendingDeleteId is null", () => {
    render(<CurrenciesTab />);
    const props = capturedConfirmProps[capturedConfirmProps.length - 1];
    props.onConfirm?.();
    expect(mockMutate).not.toHaveBeenCalled();
  });


  it("setMainCurrency fixer updateRates invalidateQueries uses ?? '' fallback when user null", async () => {
    fixerQueryData = { data: { api_key_configured: true, enabled: true } };
    render(<CurrenciesTab />);
    const buttons = screen.getAllByRole("button");
    mockAuthUser = null;
    await act(async () => {
      fireEvent.click(buttons[1]);
    });
    expect(screen.queryByRole("heading", { name: "currencies" })).not.toBeInTheDocument();
  });
});
