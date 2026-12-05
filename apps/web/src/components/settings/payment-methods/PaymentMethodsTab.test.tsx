import { act, fireEvent, render, screen } from "@testing-library/react";
import { flushSync } from "react-dom";

import { PaymentMethodsTab } from "./PaymentMethodsTab";

vi.mock("@/components/settings/payment-methods/PaymentAccountsSection", () => ({ PaymentAccountsSection: () => null }));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));

const { useAuthMock } = vi.hoisted(() => ({
  useAuthMock: vi.fn(),
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: useAuthMock,
}));

type IconPickerProps = {
  currentSrc: string | null;
  hasUploadedIcon: boolean;
  onClear: () => void;
  onFileChange: (file: File, url: string) => void;
};
const capturedIconPickerProps: IconPickerProps[] = [];
vi.mock("@/components/settings/payment-methods/IconPicker", () => ({
  IconPicker: (props: IconPickerProps) => {
    capturedIconPickerProps.push(props);
    return (
      <div data-testid="icon-picker">
        <button
          data-testid="icon-picker-upload"
          onClick={() => {
            const fakeFile = new File(["img"], "icon.png", { type: "image/png" });
            props.onFileChange(fakeFile, "blob:fake-url");
          }}
        >
          upload
        </button>
        {props.hasUploadedIcon && (
          <button data-testid="icon-picker-clear" onClick={props.onClear}>
            clear
          </button>
        )}
      </div>
    );
  },
}));

vi.mock("@/components/settings/payment-methods/PaymentMethodIcon", () => ({
  PaymentMethodIcon: () => <div data-testid="payment-method-icon" />,
}));

const mockMutate = vi.fn();
const capturedMutOpts: Array<{
  mutationFn?: (...args: unknown[]) => unknown;
  onSuccess?: () => void;
  onError?: () => void;
}> = [];

let mockUseQueryData: { data: unknown[]; isLoading: boolean } = {
  data: [{ id: "pm1", name: "Visa", icon: "", user: "u1", order: 0 }],
  isLoading: false,
};
let capturedUseQueryOptions:
  | {
      queryKey?: unknown;
      queryFn?: () => unknown;
      enabled?: boolean;
    }
  | undefined;

const mockSetQueryData = vi.fn();
const mockInvalidateQueries = vi.fn();
const mockPaymentMethodsList = vi.fn();
const mockPaymentMethodsDelete = vi.fn().mockResolvedValue({});

vi.mock("@tanstack/react-query", () => ({
  useQuery: (opts: { queryKey?: unknown; queryFn?: () => unknown; enabled?: boolean }) => {
    capturedUseQueryOptions = opts;
    return mockUseQueryData;
  },
  useMutation: (opts: {
    mutationFn?: (...args: unknown[]) => unknown;
    onSuccess?: () => void;
    onError?: () => void;
  }) => {
    capturedMutOpts.push(opts);
    return { mutate: mockMutate, isPending: false };
  },
  useQueryClient: () => ({
    invalidateQueries: mockInvalidateQueries,
    setQueryData: mockSetQueryData,
  }),
}));

const mockPaymentMethodsUpdate = vi.fn().mockResolvedValue({});
const mockPaymentMethodsCreate = vi.fn().mockResolvedValue({});
const mockIconUrl = vi.fn((_method?: unknown) => null as string | null);
vi.mock("@/services/paymentMethods", () => ({
  paymentMethodsService: {
    list: (...args: unknown[]) => mockPaymentMethodsList(...args),
    create: (...args: unknown[]) => mockPaymentMethodsCreate(...args),
    update: (...args: unknown[]) => mockPaymentMethodsUpdate(...args),
    delete: (...args: unknown[]) => mockPaymentMethodsDelete(...args),
    iconUrl: (method: unknown) => mockIconUrl(method),
    getIconUrl: vi.fn(() => null),
  },
}));

vi.mock("@/lib/queryKeys", () => ({
  queryKeys: { paymentMethods: { all: () => ["paymentMethods"] } },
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

const mockRevokeObjectURL = vi.fn();
Object.defineProperty(globalThis.URL, "revokeObjectURL", {
  value: mockRevokeObjectURL,
  writable: true,
});

describe("PaymentMethodsTab", () => {
  beforeEach(() => {
    useAuthMock.mockReturnValue({ user: { id: "u1" } });
    mockUseQueryData = {
      data: [{ id: "pm1", name: "Visa", icon: "", user: "u1", order: 0 }],
      isLoading: false,
    };
    capturedUseQueryOptions = undefined;
    mockMutate.mockClear();
    mockPaymentMethodsUpdate.mockClear().mockResolvedValue({});
    mockPaymentMethodsCreate.mockClear().mockResolvedValue({});
    mockPaymentMethodsList.mockClear();
    mockPaymentMethodsDelete.mockClear().mockResolvedValue({});
    mockSetQueryData.mockClear();
    mockInvalidateQueries.mockClear();
    mockRevokeObjectURL.mockClear();
    capturedConfirmProps.length = 0;
    capturedMutOpts.length = 0;
    capturedIconPickerProps.length = 0;
  });

  it("omits the page title", () => {
    render(<PaymentMethodsTab />);
    expect(screen.queryByRole("heading", { name: "payment_methods" })).not.toBeInTheDocument();
  });

  it("uses user id in queryFn and disables query when user is null", async () => {
    render(<PaymentMethodsTab />);
    await capturedUseQueryOptions?.queryFn?.();
    expect(capturedUseQueryOptions?.queryKey).toEqual(["paymentMethods"]);
    expect(capturedUseQueryOptions?.enabled).toBe(true);
    expect(mockPaymentMethodsList).toHaveBeenCalledWith("u1");
  });

  it("renders existing payment method names", () => {
    render(<PaymentMethodsTab />);
    expect(screen.getByText("Visa")).toBeInTheDocument();
  });

  it("renders loading skeletons when isLoading is true", () => {
    mockUseQueryData = { data: [], isLoading: true };
    render(<PaymentMethodsTab />);
    const container = document.querySelector(".animate-pulse");
    expect(container).toBeInTheDocument();
  });

  it("renders empty state when no payment methods and not adding", () => {
    mockUseQueryData = { data: [], isLoading: false };
    render(<PaymentMethodsTab />);
    expect(screen.getByText("no_payment_methods")).toBeInTheDocument();
  });

  it("shows add form when add button clicked", () => {
    render(<PaymentMethodsTab />);
    fireEvent.click(screen.getByText("add"));
    expect(screen.getByPlaceholderText("payment_method_name_placeholder")).toBeInTheDocument();
  });

  it("hides add button when isAdding is true", () => {
    render(<PaymentMethodsTab />);
    fireEvent.click(screen.getByText("add"));
    expect(screen.queryByText("add")).not.toBeInTheDocument();
  });

  it("cancels adding when cancel button clicked in form", () => {
    render(<PaymentMethodsTab />);
    fireEvent.click(screen.getByText("add"));
    const formButtons = screen.getAllByRole("button");
    fireEvent.click(formButtons[1]);
    expect(screen.getByText("add")).toBeInTheDocument();
  });

  it("calls mutate when add form submitted with valid name via Enter key", () => {
    render(<PaymentMethodsTab />);
    fireEvent.click(screen.getByText("add"));
    const input = screen.getByPlaceholderText("payment_method_name_placeholder");
    fireEvent.change(input, { target: { value: "Mastercard" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(mockMutate).toHaveBeenCalled();
    expect((mockMutate.mock.calls[0][0] as { name: string; file: null }).name).toBe("Mastercard");
  });

  it("calls mutate when add check button clicked with valid name", () => {
    render(<PaymentMethodsTab />);
    fireEvent.click(screen.getByText("add"));
    const input = screen.getByPlaceholderText("payment_method_name_placeholder");
    fireEvent.change(input, { target: { value: "Mastercard" } });
    const formButtons = screen.getAllByRole("button");
    fireEvent.click(formButtons[0]);
    expect(mockMutate).toHaveBeenCalled();
    expect((mockMutate.mock.calls[0][0] as { name: string; file: null }).name).toBe("Mastercard");
  });

  it("does not call mutate when add name is empty", () => {
    render(<PaymentMethodsTab />);
    fireEvent.click(screen.getByText("add"));
    const formButtons = screen.getAllByRole("button");
    fireEvent.click(formButtons[0]);
    expect(mockMutate).not.toHaveBeenCalled();
  });

  it("shows edit form when edit button clicked on method list item", () => {
    render(<PaymentMethodsTab />);

    fireEvent.click(screen.getByRole("button", { name: "edit" }));
    expect(screen.getByDisplayValue("Visa")).toBeInTheDocument();
  });

  it("calls mutate with update args when edit submitted via Enter", () => {
    render(<PaymentMethodsTab />);

    fireEvent.click(screen.getByRole("button", { name: "edit" }));
    const input = screen.getByDisplayValue("Visa");
    fireEvent.change(input, { target: { value: "Mastercard" } });
    fireEvent.keyDown(screen.getByDisplayValue("Mastercard"), { key: "Enter" });
    expect(mockMutate).toHaveBeenCalled();
  });

  it("calls mutate with update args when edit check button clicked", () => {
    render(<PaymentMethodsTab />);

    fireEvent.click(screen.getByRole("button", { name: "edit" }));
    const input = screen.getByDisplayValue("Visa");
    fireEvent.change(input, { target: { value: "Amex" } });
    const formButtons = screen.getAllByRole("button");
    fireEvent.click(formButtons[1]);
    expect(mockMutate).toHaveBeenCalled();
    const callArg = mockMutate.mock.calls[0][0] as { id: string; data: { name: string } };
    expect(callArg.id).toBe("pm1");
    expect(callArg.data.name).toBe("Amex");
  });

  it("does not call mutate when edit name is empty", () => {
    render(<PaymentMethodsTab />);

    fireEvent.click(screen.getByRole("button", { name: "edit" }));
    const input = screen.getByDisplayValue("Visa");
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(mockMutate).not.toHaveBeenCalled();
  });

  it("cancels edit when cancel button clicked", () => {
    render(<PaymentMethodsTab />);

    fireEvent.click(screen.getByRole("button", { name: "edit" }));
    expect(screen.getByDisplayValue("Visa")).toBeInTheDocument();
    const formButtons = screen.getAllByRole("button");
    fireEvent.click(formButtons[2]);
    expect(screen.queryByDisplayValue("Visa")).not.toBeInTheDocument();
  });

  it("opens confirm dialog when delete button clicked", () => {
    render(<PaymentMethodsTab />);

    fireEvent.click(screen.getByRole("button", { name: "delete" }));
    expect(screen.getByTestId("confirm-dialog")).toBeInTheDocument();
  });

  it("calls mutate with delete id when confirm dialog confirmed", () => {
    render(<PaymentMethodsTab />);

    fireEvent.click(screen.getByRole("button", { name: "delete" }));
    const props = capturedConfirmProps[capturedConfirmProps.length - 1];
    props.onConfirm?.();
    expect(mockMutate).toHaveBeenCalledWith("pm1");
  });

  it("closes confirm dialog via onOpenChange(false)", () => {
    render(<PaymentMethodsTab />);

    fireEvent.click(screen.getByRole("button", { name: "delete" }));
    expect(screen.getByTestId("confirm-dialog")).toBeInTheDocument();
    const props = capturedConfirmProps[capturedConfirmProps.length - 1];
    act(() => {
      props.onOpenChange?.(false);
    });
    expect(screen.queryByTestId("confirm-dialog")).not.toBeInTheDocument();
  });


  it("createMut onSuccess: calls toast.success and resets add form", async () => {
    const { toast } = await import("@/lib/toast");
    render(<PaymentMethodsTab />);
    fireEvent.click(screen.getByText("add"));
    expect(screen.getByPlaceholderText("payment_method_name_placeholder")).toBeInTheDocument();

    const createOpts = capturedMutOpts[0];
    act(() => {
      createOpts.onSuccess?.();
    });

    expect(toast.success).toHaveBeenCalledWith("success_create");
    expect(
      screen.queryByPlaceholderText("payment_method_name_placeholder"),
    ).not.toBeInTheDocument();
    expect(screen.getByText("add")).toBeInTheDocument();
  });

  it("createMut onError: calls toast.error", async () => {
    const { toast } = await import("@/lib/toast");
    render(<PaymentMethodsTab />);
    const createOpts = capturedMutOpts[0];
    act(() => {
      createOpts.onError?.();
    });
    expect(toast.error).toHaveBeenCalledWith("error");
  });

  it("updateMut onSuccess: calls toast.success and clears editing state", async () => {
    const { toast } = await import("@/lib/toast");
    render(<PaymentMethodsTab />);

    fireEvent.click(screen.getByRole("button", { name: "edit" }));
    expect(screen.getByDisplayValue("Visa")).toBeInTheDocument();

    const updateOpts = capturedMutOpts[1];
    act(() => {
      updateOpts.onSuccess?.();
    });

    expect(toast.success).toHaveBeenCalledWith("success_update");
    expect(screen.queryByDisplayValue("Visa")).not.toBeInTheDocument();
    expect(screen.getByText("Visa")).toBeInTheDocument();
  });

  it("updateMut onError: calls toast.error", async () => {
    const { toast } = await import("@/lib/toast");
    render(<PaymentMethodsTab />);
    const updateOpts = capturedMutOpts[1];
    act(() => {
      updateOpts.onError?.();
    });
    expect(toast.error).toHaveBeenCalledWith("error");
  });

  it("deleteMut onSuccess: calls toast.success", async () => {
    const { toast } = await import("@/lib/toast");
    render(<PaymentMethodsTab />);
    const deleteOpts = capturedMutOpts[2];
    act(() => {
      deleteOpts.onSuccess?.();
    });
    expect(toast.success).toHaveBeenCalledWith("success_delete");
  });

  it("deleteMut onError: calls toast.error", async () => {
    const { toast } = await import("@/lib/toast");
    render(<PaymentMethodsTab />);
    const deleteOpts = capturedMutOpts[2];
    act(() => {
      deleteOpts.onError?.();
    });
    expect(toast.error).toHaveBeenCalledWith("error");
  });

  it("deleteMut mutationFn calls paymentMethodsService.delete", async () => {
    render(<PaymentMethodsTab />);
    await capturedMutOpts[2].mutationFn?.("pm1");
    expect(mockPaymentMethodsDelete).toHaveBeenCalledWith("pm1");
  });

  it("mutation success callbacks still invalidate queries when user is null", () => {
    useAuthMock.mockReturnValue({ user: null });
    render(<PaymentMethodsTab />);

    act(() => {
      capturedMutOpts[0].onSuccess?.();
      capturedMutOpts[1].onSuccess?.();
      capturedMutOpts[2].onSuccess?.();
    });

    expect(mockInvalidateQueries).toHaveBeenCalledTimes(3);
  });


  it("add form: uploading icon sets file and preview via IconPicker onFileChange", () => {
    render(<PaymentMethodsTab />);
    fireEvent.click(screen.getByText("add"));

    const uploadButtons = screen.getAllByTestId("icon-picker-upload");
    fireEvent.click(uploadButtons[0]);

    expect(screen.getByTestId("icon-picker-clear")).toBeInTheDocument();
  });

  it("add form: clearing icon resets file and preview via IconPicker onClear", () => {
    render(<PaymentMethodsTab />);
    fireEvent.click(screen.getByText("add"));

    const uploadButton = screen.getByTestId("icon-picker-upload");
    fireEvent.click(uploadButton);
    expect(screen.getByTestId("icon-picker-clear")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("icon-picker-clear"));
    expect(screen.queryByTestId("icon-picker-clear")).not.toBeInTheDocument();
  });

  it("add form: mutate receives the uploaded file when submitting", () => {
    render(<PaymentMethodsTab />);
    fireEvent.click(screen.getByText("add"));

    const input = screen.getByPlaceholderText("payment_method_name_placeholder");
    fireEvent.change(input, { target: { value: "PayPal" } });

    fireEvent.click(screen.getByTestId("icon-picker-upload"));

    fireEvent.keyDown(input, { key: "Enter" });
    expect(mockMutate).toHaveBeenCalled();
    const callArg = mockMutate.mock.calls[0][0] as { name: string; file: File | null };
    expect(callArg.name).toBe("PayPal");
    expect(callArg.file).toBeInstanceOf(File);
  });


  it("edit form: uploading icon via IconPicker updates editIconFile", () => {
    render(<PaymentMethodsTab />);

    fireEvent.click(screen.getByRole("button", { name: "edit" }));

    const uploadButton = screen.getByTestId("icon-picker-upload");
    fireEvent.click(uploadButton);

    expect(screen.getByTestId("icon-picker-clear")).toBeInTheDocument();
  });

  it("edit form: clearing icon sets editClearIcon=true (clear button disappears)", () => {
    mockUseQueryData = {
      data: [{ id: "pm1", name: "Visa", icon: "visa.png", user: "u1", order: 0 }],
      isLoading: false,
    };
    render(<PaymentMethodsTab />);

    fireEvent.click(screen.getByRole("button", { name: "edit" }));

    expect(screen.getByTestId("icon-picker-clear")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("icon-picker-clear"));

    expect(screen.queryByTestId("icon-picker-clear")).not.toBeInTheDocument();
  });

  it("edit form: mutate receives _clearIcon=true when icon cleared before submit", () => {
    mockUseQueryData = {
      data: [{ id: "pm1", name: "Visa", icon: "visa.png", user: "u1", order: 0 }],
      isLoading: false,
    };
    render(<PaymentMethodsTab />);

    fireEvent.click(screen.getByRole("button", { name: "edit" }));

    fireEvent.click(screen.getByTestId("icon-picker-clear"));

    const editInput = screen.getByDisplayValue("Visa");
    fireEvent.keyDown(editInput, { key: "Enter" });

    expect(mockMutate).toHaveBeenCalled();
    const callArg = mockMutate.mock.calls[0][0] as {
      id: string;
      data: { name: string; _clearIcon: boolean; _file: File | null };
    };
    expect(callArg.id).toBe("pm1");
    expect(callArg.data._clearIcon).toBe(true);
    expect(callArg.data._file).toBeNull();
  });

  it("edit form: mutate receives _file when icon uploaded before submit", () => {
    render(<PaymentMethodsTab />);

    fireEvent.click(screen.getByRole("button", { name: "edit" }));

    fireEvent.click(screen.getByTestId("icon-picker-upload"));

    const editInput = screen.getByDisplayValue("Visa");
    fireEvent.keyDown(editInput, { key: "Enter" });

    expect(mockMutate).toHaveBeenCalled();
    const callArg = mockMutate.mock.calls[0][0] as {
      id: string;
      data: { _file: File | null; _clearIcon: boolean };
    };
    expect(callArg.data._file).toBeInstanceOf(File);
    expect(callArg.data._clearIcon).toBe(false);
  });

  it("edit form: currentSrc falls back to iconUrl when no preview and editClearIcon is false", () => {
    mockIconUrl.mockReturnValue("https://cdn.example.com/visa.png");
    render(<PaymentMethodsTab />);

    fireEvent.click(screen.getByRole("button", { name: "edit" }));

    const lastProps = capturedIconPickerProps[capturedIconPickerProps.length - 1];
    expect(lastProps.currentSrc).toBe("https://cdn.example.com/visa.png");
  });

  it("edit form: hasUploadedIcon is false when method has no icon and editClearIcon is false", () => {
    render(<PaymentMethodsTab />);

    fireEvent.click(screen.getByRole("button", { name: "edit" }));

    const lastProps = capturedIconPickerProps[capturedIconPickerProps.length - 1];
    expect(lastProps.hasUploadedIcon).toBe(false);
  });


  it("updateMut mutationFn: uses FormData when _file is provided (line 103 true branch via _file)", async () => {
    render(<PaymentMethodsTab />);
    const fakeFile = new File(["img"], "icon.png", { type: "image/png" });
    const payload = {
      id: "pm1",
      data: { name: "Visa", _file: fakeFile, _clearIcon: false },
    };
    await capturedMutOpts[1].mutationFn?.(payload);
    expect(mockPaymentMethodsUpdate).toHaveBeenCalledWith("pm1", expect.any(FormData));
    const fd = mockPaymentMethodsUpdate.mock.calls[0][1] as FormData;
    expect(fd.get("icon")).toBe(fakeFile);
    expect(fd.get("name")).toBe("Visa");
  });

  it("updateMut mutationFn: uses FormData with icon- field when _clearIcon=true (line 109)", async () => {
    render(<PaymentMethodsTab />);
    const payload = {
      id: "pm1",
      data: { name: "Visa", _file: null, _clearIcon: true },
    };
    await capturedMutOpts[1].mutationFn?.(payload);
    expect(mockPaymentMethodsUpdate).toHaveBeenCalledWith("pm1", expect.any(FormData));
    const fd = mockPaymentMethodsUpdate.mock.calls[0][1] as FormData;
    expect(fd.get("icon-")).toBe("icon");
  });

  it("updateMut mutationFn: passes plain object when neither _file nor _clearIcon (line 112 false branch)", async () => {
    render(<PaymentMethodsTab />);
    const payload = {
      id: "pm1",
      data: { name: "Visa", _file: null, _clearIcon: false },
    };
    await capturedMutOpts[1].mutationFn?.(payload);
    expect(mockPaymentMethodsUpdate).toHaveBeenCalledWith("pm1", { name: "Visa" });
  });

  it("updateMut mutationFn: uses FormData when only _clearIcon=true and _file=null (line 103 via _clearIcon)", async () => {
    render(<PaymentMethodsTab />);
    const payload = {
      id: "pm1",
      data: { name: "Amex", _file: null, _clearIcon: true },
    };
    await capturedMutOpts[1].mutationFn?.(payload);
    expect(mockPaymentMethodsUpdate).toHaveBeenCalledWith("pm1", expect.any(FormData));
  });

  it("updateMut mutationFn: FormData skips undefined values in Object.entries loop", async () => {
    render(<PaymentMethodsTab />);
    const fakeFile = new File(["img"], "icon.png", { type: "image/png" });
    const payload = {
      id: "pm1",
      data: { name: "Visa", order: undefined, _file: fakeFile, _clearIcon: false },
    };
    await capturedMutOpts[1].mutationFn?.(payload);
    const fd = mockPaymentMethodsUpdate.mock.calls[0][1] as FormData;
    expect(fd.get("name")).toBe("Visa");
    expect(fd.get("order")).toBeNull();
  });


  it("createMut mutationFn: appends icon to FormData when file is provided (line 78 true branch)", async () => {
    render(<PaymentMethodsTab />);
    const fakeFile = new File(["img"], "icon.png", { type: "image/png" });
    const payload = { name: "PayPal", file: fakeFile };
    await capturedMutOpts[0].mutationFn?.(payload);
    expect(mockPaymentMethodsCreate).toHaveBeenCalledWith(expect.any(FormData));
    const fd = mockPaymentMethodsCreate.mock.calls[0][0] as FormData;
    expect(fd.get("icon")).toBe(fakeFile);
    expect(fd.get("name")).toBe("PayPal");
    expect(fd.get("user")).toBe("u1");
  });

  it("createMut mutationFn: does NOT append icon when file is null (line 78 false branch)", async () => {
    render(<PaymentMethodsTab />);
    const payload = { name: "Cash", file: null };
    await capturedMutOpts[0].mutationFn?.(payload);
    expect(mockPaymentMethodsCreate).toHaveBeenCalledWith(expect.any(FormData));
    const fd = mockPaymentMethodsCreate.mock.calls[0][0] as FormData;
    expect(fd.get("icon")).toBeNull();
    expect(fd.get("name")).toBe("Cash");
  });


  it("edit form onFileChange: revokes existing editIconPreview before setting new one (line 340)", () => {
    render(<PaymentMethodsTab />);

    fireEvent.click(screen.getByRole("button", { name: "edit" }));

    const uploadBtn = screen.getByTestId("icon-picker-upload");
    fireEvent.click(uploadBtn);

    fireEvent.click(uploadBtn);

    expect(mockRevokeObjectURL).toHaveBeenCalledWith("blob:fake-url");
  });


  it("edit form onClear: revokes existing editIconPreview when clearing after upload (line 347)", () => {
    render(<PaymentMethodsTab />);

    fireEvent.click(screen.getByRole("button", { name: "edit" }));

    const uploadBtn = screen.getByTestId("icon-picker-upload");
    fireEvent.click(uploadBtn);

    const clearBtn = screen.getByTestId("icon-picker-clear");
    fireEvent.click(clearBtn);

    expect(mockRevokeObjectURL).toHaveBeenCalledWith("blob:fake-url");
  });

  it("edit form onClear: does NOT revoke when editIconPreview is null (line 347 false branch)", () => {
    mockUseQueryData = {
      data: [{ id: "pm1", name: "Visa", icon: "visa.png", user: "u1", order: 0 }],
      isLoading: false,
    };
    render(<PaymentMethodsTab />);

    fireEvent.click(screen.getByRole("button", { name: "edit" }));

    const clearBtn = screen.getByTestId("icon-picker-clear");
    fireEvent.click(clearBtn);

    expect(mockRevokeObjectURL).not.toHaveBeenCalled();
  });


  it("resetAddForm revokes newIconPreview when it is set (line 57 true branch)", () => {
    render(<PaymentMethodsTab />);
    fireEvent.click(screen.getByText("add"));

    fireEvent.click(screen.getByTestId("icon-picker-upload"));

    const formButtons = screen.getAllByRole("button");
    fireEvent.click(formButtons[1]);

    expect(mockRevokeObjectURL).toHaveBeenCalledWith("blob:fake-url");
  });

  it("resetAddForm does NOT revoke when newIconPreview is null (line 57 false branch)", () => {
    render(<PaymentMethodsTab />);
    fireEvent.click(screen.getByText("add"));

    const formButtons = screen.getAllByRole("button");
    fireEvent.click(formButtons[1]);

    expect(mockRevokeObjectURL).not.toHaveBeenCalled();
  });


  it("resetEditState revokes editIconPreview when it is set (cancel after upload)", () => {
    render(<PaymentMethodsTab />);

    fireEvent.click(screen.getByRole("button", { name: "edit" }));

    fireEvent.click(screen.getByTestId("icon-picker-upload"));

    const formButtons = screen.getAllByRole("button");
    fireEvent.click(formButtons[2]);

    expect(mockRevokeObjectURL).toHaveBeenCalledWith("blob:fake-url");
  });

  it("resetEditState does NOT revoke when editIconPreview is null (cancel without upload)", () => {
    render(<PaymentMethodsTab />);

    fireEvent.click(screen.getByRole("button", { name: "edit" }));

    const formButtons = screen.getAllByRole("button");
    fireEvent.click(formButtons[2]);

    expect(mockRevokeObjectURL).not.toHaveBeenCalled();
  });


  it("add form onFileChange: revokes existing newIconPreview before setting new one (line 242)", () => {
    render(<PaymentMethodsTab />);
    fireEvent.click(screen.getByText("add"));

    fireEvent.click(screen.getByTestId("icon-picker-upload"));

    fireEvent.click(screen.getByTestId("icon-picker-upload"));

    expect(mockRevokeObjectURL).toHaveBeenCalledWith("blob:fake-url");
  });


  it("add form onClear: revokes newIconPreview when set (line 247 true branch)", () => {
    render(<PaymentMethodsTab />);
    fireEvent.click(screen.getByText("add"));

    fireEvent.click(screen.getByTestId("icon-picker-upload"));

    fireEvent.click(screen.getByTestId("icon-picker-clear"));

    expect(mockRevokeObjectURL).toHaveBeenCalledWith("blob:fake-url");
  });

  it("add form onClear: does not revoke when preview is null", () => {
    render(<PaymentMethodsTab />);
    fireEvent.click(screen.getByText("add"));

    const addPickerProps = capturedIconPickerProps[capturedIconPickerProps.length - 1];
    act(() => {
      addPickerProps.onClear();
    });

    expect(mockRevokeObjectURL).not.toHaveBeenCalled();
  });


  it("handleDragEnd: no-ops when destination is null", () => {
    render(<PaymentMethodsTab />);
    expect(document.querySelector('button[draggable="true"]')).not.toBeNull();
    act(() => {
      dragPaymentMethod({ source: { index: 0 }, destination: null });
    });
    expect(mockSetQueryData).not.toHaveBeenCalled();
  });

  it("handleDragEnd: no-ops when source and destination index are the same", () => {
    render(<PaymentMethodsTab />);
    act(() => {
      dragPaymentMethod({ source: { index: 0 }, destination: { index: 0 } });
    });
    expect(mockSetQueryData).not.toHaveBeenCalled();
  });

  it("handleDragEnd: reorders items and calls setQueryData when indices differ", () => {
    mockUseQueryData = {
      data: [
        { id: "pm1", name: "Visa", icon: "", user: "u1", order: 0 },
        { id: "pm2", name: "Mastercard", icon: "", user: "u1", order: 1 },
      ],
      isLoading: false,
    };
    render(<PaymentMethodsTab />);
    act(() => {
      dragPaymentMethod({ source: { index: 0 }, destination: { index: 1 } });
    });
    expect(mockSetQueryData).toHaveBeenCalledWith(
      ["paymentMethods"],
      [
        { id: "pm2", name: "Mastercard", icon: "", user: "u1", order: 0 },
        { id: "pm1", name: "Visa", icon: "", user: "u1", order: 1 },
      ],
    );
  });

  it("handleDragEnd: calls paymentMethodsService.update for items whose order changed", async () => {
    mockUseQueryData = {
      data: [
        { id: "pm1", name: "Visa", icon: "", user: "u1", order: 0 },
        { id: "pm2", name: "Mastercard", icon: "", user: "u1", order: 1 },
      ],
      isLoading: false,
    };
    render(<PaymentMethodsTab />);
    await act(async () => {
      dragPaymentMethod({ source: { index: 0 }, destination: { index: 1 } });
    });
    expect(mockPaymentMethodsUpdate).toHaveBeenCalledWith("pm2", { order: 0 });
    expect(mockPaymentMethodsUpdate).toHaveBeenCalledWith("pm1", { order: 1 });
  });

  it("handleDragEnd: skips unchanged items and still uses fallback user key when user is null", async () => {
    mockUseQueryData = {
      data: [
        { id: "pm1", name: "Visa", icon: "", user: "u1", order: 0 },
        { id: "pm2", name: "Mastercard", icon: "", user: "u1", order: 1 },
        { id: "pm3", name: "Cash", icon: "", user: "u1", order: 2 },
      ],
      isLoading: false,
    };
    useAuthMock.mockReturnValue({ user: null });
    render(<PaymentMethodsTab />);
    await act(async () => {
      dragPaymentMethod({ source: { index: 0 }, destination: { index: 1 } });
    });

    expect(mockSetQueryData).toHaveBeenCalled();
    expect(mockPaymentMethodsUpdate).toHaveBeenCalledWith("pm2", { order: 0 });
    expect(mockPaymentMethodsUpdate).toHaveBeenCalledWith("pm1", { order: 1 });
    expect(mockPaymentMethodsUpdate).not.toHaveBeenCalledWith("pm3", { order: 2 });
  });

  it("handleDragEnd: calls invalidateQueries when update fails", async () => {
    mockUseQueryData = {
      data: [
        { id: "pm1", name: "Visa", icon: "", user: "u1", order: 0 },
        { id: "pm2", name: "Mastercard", icon: "", user: "u1", order: 1 },
      ],
      isLoading: false,
    };
    mockPaymentMethodsUpdate.mockRejectedValue(new Error("network fail"));
    render(<PaymentMethodsTab />);
    await act(async () => {
      dragPaymentMethod({ source: { index: 0 }, destination: { index: 1 } });
    });
    expect(mockInvalidateQueries).toHaveBeenCalled();
  });

  it("handleDragEnd: invalidates queries on failed reorder update when user is null", async () => {
    mockUseQueryData = {
      data: [
        { id: "pm1", name: "Visa", icon: "", user: "u1", order: 0 },
        { id: "pm2", name: "Mastercard", icon: "", user: "u1", order: 1 },
      ],
      isLoading: false,
    };
    useAuthMock.mockReturnValue({ user: null });
    mockPaymentMethodsUpdate.mockRejectedValue(new Error("network fail"));
    render(<PaymentMethodsTab />);
    await act(async () => {
      dragPaymentMethod({ source: { index: 0 }, destination: { index: 1 } });
    });

    expect(mockInvalidateQueries).toHaveBeenCalled();
  });


  it("ConfirmDialog onConfirm does nothing when pendingDeleteId is null", () => {
    render(<PaymentMethodsTab />);
    const props = capturedConfirmProps[capturedConfirmProps.length - 1];
    props.onConfirm?.();
    expect(mockMutate).not.toHaveBeenCalled();
  });

  it("ConfirmDialog onOpenChange(true) does not clear pendingDeleteId", () => {
    render(<PaymentMethodsTab />);

    fireEvent.click(screen.getByRole("button", { name: "delete" }));
    expect(screen.getByTestId("confirm-dialog")).toBeInTheDocument();
    const props = capturedConfirmProps[capturedConfirmProps.length - 1];
    act(() => {
      props.onOpenChange?.(true);
    });
    expect(screen.getByTestId("confirm-dialog")).toBeInTheDocument();
  });

  it("captures empty query key and disabled query when user is null", () => {
    useAuthMock.mockReturnValue({ user: null });
    render(<PaymentMethodsTab />);
    expect(capturedUseQueryOptions?.queryKey).toEqual(["paymentMethods"]);
    expect(capturedUseQueryOptions?.enabled).toBe(false);
  });

  it("renders dragging styles when draggable snapshot is active", () => {
    render(<PaymentMethodsTab />);
    fireEvent.dragStart(document.querySelector('button[draggable="true"]')!, {
      dataTransfer: { setData: vi.fn() },
    });
    expect(screen.getByText("Visa").closest("div.rounded-2xl")).toHaveClass("shadow-lg");
  });
});

function dragPaymentMethod({
  source,
  destination,
}: {
  source: { index: number };
  destination: { index: number } | null;
}) {
  const handles = document.querySelectorAll<HTMLButtonElement>('button[draggable="true"]');
  const from = handles[source.index];
  const transfer = { setData: vi.fn(), dropEffect: "move", effectAllowed: "move" };
  flushSync(() => fireEvent.dragStart(from, { dataTransfer: transfer }));
  if (destination) {
    const target = handles[destination.index].closest("div.group")!;
    fireEvent.dragOver(target, { dataTransfer: transfer });
    fireEvent.drop(target, { dataTransfer: transfer });
  }
  fireEvent.dragEnd(from);
}
