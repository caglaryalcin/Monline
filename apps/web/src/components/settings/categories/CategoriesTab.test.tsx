import { act, fireEvent, render, screen } from "@testing-library/react";

import { CategoriesTab } from "./CategoriesTab";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => k }),
  Trans: ({ count }: { count: number }) => <>{count} subscriptions</>,
}));

let mockAuthUser: { id?: string } | null = { id: "u1" };
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: mockAuthUser }),
}));

const mockMutate = vi.fn();
let mockUseQueryData: { data: unknown[]; isLoading: boolean } = {
  data: [{ id: "c1", name: "Streaming", user: "u1" }],
  isLoading: false,
};

const capturedMutOpts: Array<{
  mutationFn?: (...args: unknown[]) => unknown;
  onSuccess?: () => void;
  onError?: () => void;
}> = [];

let capturedQueryFn: (() => unknown) | undefined;

vi.mock("@tanstack/react-query", () => ({
  useQuery: (opts: { queryFn?: () => unknown }) => {
    const queryKey = (opts as { queryKey?: string[] }).queryKey;
    if (queryKey?.[0] === "subscriptions") {
      return { data: queryKey.includes("category-usage") ? 0 : [], isPending: false, isFetching: false };
    }
    capturedQueryFn = opts.queryFn;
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
  useQueryClient: () => ({ invalidateQueries: vi.fn(), setQueryData: vi.fn() }),
}));

vi.mock("@/services/categories", () => ({
  categoriesService: { list: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
}));

vi.mock("@/lib/queryKeys", () => ({
  queryKeys: {
    categories: { all: () => ["categories"] },
    subscriptions: { all: () => ["subscriptions"] },
  },
}));

const { mockToastSuccess, mockToastError } = vi.hoisted(() => ({
  mockToastSuccess: vi.fn(),
  mockToastError: vi.fn(),
}));
vi.mock("@/lib/toast", () => ({
  toast: { success: mockToastSuccess, error: mockToastError },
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

describe("CategoriesTab", () => {
  beforeEach(() => {
    mockAuthUser = { id: "u1" };
    mockUseQueryData = { data: [{ id: "c1", name: "Streaming", user: "u1" }], isLoading: false };
    mockMutate.mockClear();
    mockToastSuccess.mockClear();
    mockToastError.mockClear();
    capturedConfirmProps.length = 0;
    capturedMutOpts.length = 0;
    capturedQueryFn = undefined;
  });

  it("omits the page title", () => {
    render(<CategoriesTab />);
    expect(screen.queryByRole("heading", { name: "categories" })).not.toBeInTheDocument();
  });

  it("renders existing categories", () => {
    render(<CategoriesTab />);
    expect(screen.getByText("Streaming")).toBeInTheDocument();
  });

  it("renders loading skeletons when isLoading is true", () => {
    mockUseQueryData = { data: [], isLoading: true };
    render(<CategoriesTab />);
    const container = document.querySelector(".animate-pulse");
    expect(container).toBeInTheDocument();
  });

  it("renders empty state when no categories and not adding", () => {
    mockUseQueryData = { data: [], isLoading: false };
    render(<CategoriesTab />);
    expect(screen.getByText("no_categories")).toBeInTheDocument();
  });

  it("shows add form when add button clicked", () => {
    render(<CategoriesTab />);
    fireEvent.click(screen.getByText("add"));
    expect(screen.getByPlaceholderText("category_name_placeholder")).toBeInTheDocument();
  });

  it("hides add button when adding", () => {
    render(<CategoriesTab />);
    fireEvent.click(screen.getByText("add"));
    expect(screen.queryByText("add")).not.toBeInTheDocument();
  });

  it("cancels adding when cancel button clicked in form row", () => {
    render(<CategoriesTab />);
    fireEvent.click(screen.getByText("add"));
    const formButtons = screen.getAllByRole("button");
    fireEvent.click(formButtons[1]);
    expect(screen.getByText("add")).toBeInTheDocument();
  });

  it("calls mutate when add form submitted with valid name", () => {
    render(<CategoriesTab />);
    fireEvent.click(screen.getByText("add"));
    const input = screen.getByPlaceholderText("category_name_placeholder");
    fireEvent.change(input, { target: { value: "New Category" } });
    const formButtons = screen.getAllByRole("button");
    fireEvent.click(formButtons[0]);
    expect(mockMutate).toHaveBeenCalledWith("New Category");
  });

  it("does not call mutate when add name is empty", () => {
    render(<CategoriesTab />);
    fireEvent.click(screen.getByText("add"));
    const formButtons = screen.getAllByRole("button");
    fireEvent.click(formButtons[0]);
    expect(mockMutate).not.toHaveBeenCalled();
  });

  it("submits add form on Enter key press", () => {
    render(<CategoriesTab />);
    fireEvent.click(screen.getByText("add"));
    const input = screen.getByPlaceholderText("category_name_placeholder");
    fireEvent.change(input, { target: { value: "Keyboard Cat" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(mockMutate).toHaveBeenCalledWith("Keyboard Cat");
  });

  it("shows edit form when edit button clicked on category list item", () => {
    render(<CategoriesTab />);
    const buttons = screen.getAllByRole("button");
    fireEvent.click(buttons[1]);
    expect(screen.getByDisplayValue("Streaming")).toBeInTheDocument();
  });

  it("calls mutate with update args when edit form submitted via Enter key", () => {
    render(<CategoriesTab />);
    const buttons = screen.getAllByRole("button");
    fireEvent.click(buttons[1]);
    const input = screen.getByDisplayValue("Streaming");
    fireEvent.change(input, { target: { value: "Updated" } });
    fireEvent.keyDown(screen.getByDisplayValue("Updated"), { key: "Enter" });
    expect(mockMutate).toHaveBeenCalledWith({ id: "c1", name: "Updated" });
  });

  it("does not call mutate when edit name is empty", () => {
    render(<CategoriesTab />);
    const buttons = screen.getAllByRole("button");
    fireEvent.click(buttons[1]);
    const input = screen.getByDisplayValue("Streaming");
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(mockMutate).not.toHaveBeenCalled();
  });

  it("cancels edit when cancel button clicked", () => {
    render(<CategoriesTab />);
    const buttons = screen.getAllByRole("button");
    fireEvent.click(buttons[1]);
    expect(screen.getByDisplayValue("Streaming")).toBeInTheDocument();
    const formButtons = screen.getAllByRole("button");
    fireEvent.click(formButtons[2]);
    expect(screen.queryByDisplayValue("Streaming")).not.toBeInTheDocument();
  });

  it("opens confirm dialog when delete button clicked", () => {
    render(<CategoriesTab />);
    const buttons = screen.getAllByRole("button");
    fireEvent.click(buttons[2]);
    expect(screen.getByTestId("confirm-dialog")).toBeInTheDocument();
  });

  it("calls mutate with delete id when confirm dialog confirmed", () => {
    render(<CategoriesTab />);
    const buttons = screen.getAllByRole("button");
    fireEvent.click(buttons[2]);
    const lastProps = capturedConfirmProps[capturedConfirmProps.length - 1];
    lastProps.onConfirm?.();
    expect(mockMutate).toHaveBeenCalledWith("c1");
  });

  it("closes confirm dialog via onOpenChange(false)", () => {
    render(<CategoriesTab />);
    const buttons = screen.getAllByRole("button");
    fireEvent.click(buttons[2]);
    expect(screen.getByTestId("confirm-dialog")).toBeInTheDocument();
    const props = capturedConfirmProps[capturedConfirmProps.length - 1];
    act(() => {
      props.onOpenChange?.(false);
    });
    expect(screen.queryByTestId("confirm-dialog")).not.toBeInTheDocument();
  });


  it("createMut onSuccess calls toast.success with success_create", () => {
    render(<CategoriesTab />);
    act(() => {
      capturedMutOpts[0].onSuccess?.();
    });
    expect(mockToastSuccess).toHaveBeenCalledWith("success_create");
  });

  it("createMut onSuccess hides add form", () => {
    render(<CategoriesTab />);
    fireEvent.click(screen.getByText("add"));
    expect(screen.queryByText("add")).not.toBeInTheDocument();
    act(() => {
      capturedMutOpts[0].onSuccess?.();
    });
    expect(screen.getByText("add")).toBeInTheDocument();
  });

  it("createMut onError calls toast.error with error", () => {
    render(<CategoriesTab />);
    act(() => {
      capturedMutOpts[0].onError?.();
    });
    expect(mockToastError).toHaveBeenCalledWith("error");
  });

  it("updateMut onSuccess calls toast.success with success_update", () => {
    render(<CategoriesTab />);
    act(() => {
      capturedMutOpts[1].onSuccess?.();
    });
    expect(mockToastSuccess).toHaveBeenCalledWith("success_update");
  });

  it("updateMut onSuccess clears editingId", () => {
    render(<CategoriesTab />);
    const buttons = screen.getAllByRole("button");
    fireEvent.click(buttons[1]);
    expect(screen.getByDisplayValue("Streaming")).toBeInTheDocument();
    act(() => {
      capturedMutOpts[1].onSuccess?.();
    });
    expect(screen.queryByDisplayValue("Streaming")).not.toBeInTheDocument();
  });

  it("updateMut onError calls toast.error with error", () => {
    render(<CategoriesTab />);
    act(() => {
      capturedMutOpts[1].onError?.();
    });
    expect(mockToastError).toHaveBeenCalledWith("error");
  });

  it("deleteMut onSuccess calls toast.success with success_delete", () => {
    render(<CategoriesTab />);
    act(() => {
      capturedMutOpts[2].onSuccess?.();
    });
    expect(mockToastSuccess).toHaveBeenCalledWith("success_delete");
  });

  it("deleteMut onError calls toast.error with error", () => {
    render(<CategoriesTab />);
    act(() => {
      capturedMutOpts[2].onError?.();
    });
    expect(mockToastError).toHaveBeenCalledWith("error");
  });


  it("createMut mutationFn calls categoriesService.create with user id and name", async () => {
    const { categoriesService } = await import("@/services/categories");
    render(<CategoriesTab />);
    await capturedMutOpts[0].mutationFn?.("My Category");
    expect(vi.mocked(categoriesService.create)).toHaveBeenCalledWith("u1", "My Category");
  });

  it("updateMut mutationFn calls categoriesService.update with id and name", async () => {
    const { categoriesService } = await import("@/services/categories");
    render(<CategoriesTab />);
    await capturedMutOpts[1].mutationFn?.({ id: "c1", name: "Updated" });
    expect(vi.mocked(categoriesService.update)).toHaveBeenCalledWith("c1", "Updated");
  });

  it("deleteMut mutationFn calls categoriesService.delete with id", async () => {
    const { categoriesService } = await import("@/services/categories");
    render(<CategoriesTab />);
    await capturedMutOpts[2].mutationFn?.("c1");
    expect(vi.mocked(categoriesService.delete)).toHaveBeenCalledWith("c1");
  });


  it("queryFn calls categoriesService.list with user id", async () => {
    const { categoriesService } = await import("@/services/categories");
    render(<CategoriesTab />);
    await capturedQueryFn?.();
    expect(vi.mocked(categoriesService.list)).toHaveBeenCalledWith("u1");
  });


  it("renders without crashing when user.id is undefined (covers ?? '' fallback in queryKey)", () => {
    mockAuthUser = { id: undefined };
    render(<CategoriesTab />);
    expect(screen.queryByRole("heading", { name: "categories" })).not.toBeInTheDocument();
  });

  it("onSuccess queryKey uses '' when user is null (covers ?? '' inside callbacks)", () => {
    mockAuthUser = null;
    render(<CategoriesTab />);
    act(() => {
      capturedMutOpts[0].onSuccess?.();
    });
    act(() => {
      capturedMutOpts[1].onSuccess?.();
    });
    act(() => {
      capturedMutOpts[2].onSuccess?.();
    });
    expect(mockToastSuccess).toHaveBeenCalledTimes(3);
  });


  it("ConfirmDialog onOpenChange(true) does not clear pendingDeleteId", () => {
    render(<CategoriesTab />);
    const buttons = screen.getAllByRole("button");
    fireEvent.click(buttons[2]);
    expect(screen.getByTestId("confirm-dialog")).toBeInTheDocument();
    const props = capturedConfirmProps[capturedConfirmProps.length - 1];
    act(() => {
      props.onOpenChange?.(true);
    });
    expect(screen.getByTestId("confirm-dialog")).toBeInTheDocument();
  });


  it("ConfirmDialog onConfirm does nothing when pendingDeleteId is null", () => {
    render(<CategoriesTab />);
    const props = capturedConfirmProps[capturedConfirmProps.length - 1];
    props.onConfirm?.();
    expect(mockMutate).not.toHaveBeenCalled();
  });
});
