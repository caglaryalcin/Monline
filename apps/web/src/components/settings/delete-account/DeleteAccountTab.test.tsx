import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { DeleteAccountTab } from "./DeleteAccountTab";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));

const mockLogout = vi.fn();

let currentAuthUser: { id: string; email: string } | null = { id: "u1", email: "user@test.com" };

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: currentAuthUser, logout: mockLogout }),
}));

const mockDeleteUser = vi.fn();
vi.mock("@/services/users", () => ({
  usersService: { delete: (...args: unknown[]) => mockDeleteUser(...args) },
}));

const capturedMessageDialogProps: Array<{
  open: boolean;
  onClose?: () => void;
  type?: string;
}> = [];
vi.mock("@/components/ui/message-dialog", () => ({
  MessageDialog: (props: { open: boolean; onClose?: () => void; type?: string }) => {
    capturedMessageDialogProps.push(props);
    if (props.open) {
      return <div data-testid="message-dialog" data-type={props.type} />;
    }
    return null;
  },
}));

describe("DeleteAccountTab", () => {
  beforeEach(() => {
    mockLogout.mockClear();
    mockDeleteUser.mockClear().mockResolvedValue({});
    capturedMessageDialogProps.length = 0;
    currentAuthUser = { id: "u1", email: "user@test.com" };
  });

  it("omits the page title", () => {
    render(<DeleteAccountTab />);
    expect(screen.queryByRole("heading", { name: "delete_account" })).not.toBeInTheDocument();
  });

  it("renders warning text", () => {
    render(<DeleteAccountTab />);
    expect(screen.getByText("warning_permanent_action")).toBeInTheDocument();
  });

  it("renders delete button disabled by default", () => {
    render(<DeleteAccountTab />);
    expect(screen.getByText("permanently_delete_account")).toBeDisabled();
  });

  it("shows email confirmation input", () => {
    render(<DeleteAccountTab />);
    expect(screen.getByPlaceholderText("confirm_email_placeholder")).toBeInTheDocument();
  });

  it("enables delete button when correct email is typed", () => {
    render(<DeleteAccountTab />);
    const input = screen.getByPlaceholderText("confirm_email_placeholder");
    fireEvent.change(input, { target: { value: "user@test.com" } });
    expect(screen.getByText("permanently_delete_account")).not.toBeDisabled();
  });

  it("keeps delete button disabled when wrong email is typed", () => {
    render(<DeleteAccountTab />);
    const input = screen.getByPlaceholderText("confirm_email_placeholder");
    fireEvent.change(input, { target: { value: "wrong@email.com" } });
    expect(screen.getByText("permanently_delete_account")).toBeDisabled();
  });

  it("calls usersService.delete when correct email entered and button clicked", async () => {
    render(<DeleteAccountTab />);
    const input = screen.getByPlaceholderText("confirm_email_placeholder");
    fireEvent.change(input, { target: { value: "user@test.com" } });
    await act(async () => {
      fireEvent.click(screen.getByText("permanently_delete_account"));
    });
    expect(mockDeleteUser).toHaveBeenCalledWith("u1");
  });

  it("shows success dialog after account deleted", async () => {
    render(<DeleteAccountTab />);
    const input = screen.getByPlaceholderText("confirm_email_placeholder");
    fireEvent.change(input, { target: { value: "user@test.com" } });
    await act(async () => {
      fireEvent.click(screen.getByText("permanently_delete_account"));
    });
    expect(screen.getByTestId("message-dialog")).toBeInTheDocument();
    expect(screen.getByTestId("message-dialog")).toHaveAttribute("data-type", "success");
  });

  it("shows error dialog when deletion fails (line 89 catch block)", async () => {
    mockDeleteUser.mockRejectedValueOnce(new Error("fail"));
    render(<DeleteAccountTab />);
    const input = screen.getByPlaceholderText("confirm_email_placeholder");
    fireEvent.change(input, { target: { value: "user@test.com" } });
    await act(async () => {
      fireEvent.click(screen.getByText("permanently_delete_account"));
    });
    expect(screen.getByTestId("message-dialog")).toHaveAttribute("data-type", "error");
  });

  it("calls logout when success dialog is closed", async () => {
    render(<DeleteAccountTab />);
    const input = screen.getByPlaceholderText("confirm_email_placeholder");
    fireEvent.change(input, { target: { value: "user@test.com" } });
    await act(async () => {
      fireEvent.click(screen.getByText("permanently_delete_account"));
    });
    const props = capturedMessageDialogProps[capturedMessageDialogProps.length - 1];
    act(() => {
      props.onClose?.();
    });
    expect(mockLogout).toHaveBeenCalled();
  });

  it("does not call logout when error dialog is closed", async () => {
    mockDeleteUser.mockRejectedValueOnce(new Error("fail"));
    render(<DeleteAccountTab />);
    const input = screen.getByPlaceholderText("confirm_email_placeholder");
    fireEvent.change(input, { target: { value: "user@test.com" } });
    await act(async () => {
      fireEvent.click(screen.getByText("permanently_delete_account"));
    });
    const props = capturedMessageDialogProps[capturedMessageDialogProps.length - 1];
    act(() => {
      props.onClose?.();
    });
    expect(mockLogout).not.toHaveBeenCalled();
  });

  it("does not call usersService.delete when confirmText does not match email (lines 20 guard)", async () => {
    render(<DeleteAccountTab />);
    const input = screen.getByPlaceholderText("confirm_email_placeholder");
    fireEvent.change(input, { target: { value: "wrong@email.com" } });
    expect(screen.getByText("permanently_delete_account")).toBeDisabled();
    expect(mockDeleteUser).not.toHaveBeenCalled();
  });

  it("handleDelete early return: does not delete when email mismatches (direct guard test)", async () => {
    render(<DeleteAccountTab />);
    const input = screen.getByPlaceholderText("confirm_email_placeholder");
    fireEvent.change(input, { target: { value: "user@test.co" } });
    expect(screen.getByText("permanently_delete_account")).toBeDisabled();
    expect(mockDeleteUser).not.toHaveBeenCalled();
  });

  it("early-returns from handleDelete without deleting when confirm text differs from email", async () => {
    render(<DeleteAccountTab />);
    const input = screen.getByPlaceholderText("confirm_email_placeholder");

    fireEvent.change(input, { target: { value: "user@test.com" } });
    const button = screen.getByText("permanently_delete_account");
    expect(button).not.toBeDisabled();

    fireEvent.change(input, { target: { value: "different@email.com" } });
    (button as HTMLButtonElement).removeAttribute("disabled");

    await act(async () => {
      fireEvent.click(button);
    });

    expect(mockDeleteUser).not.toHaveBeenCalled();
  });

  it("early-returns when user is null so user?.email is undefined (line 20 user null branch)", async () => {
    currentAuthUser = null;
    render(<DeleteAccountTab />);

    expect(screen.getByText("permanently_delete_account")).toBeDisabled();

    const button = screen.getByText("permanently_delete_account");
    (button as HTMLButtonElement).removeAttribute("disabled");

    await act(async () => {
      fireEvent.click(button);
    });

    expect(mockDeleteUser).not.toHaveBeenCalled();
  });

  it("dismisses dialog and clears it when onClose called on success dialog", async () => {
    render(<DeleteAccountTab />);
    const input = screen.getByPlaceholderText("confirm_email_placeholder");
    fireEvent.change(input, { target: { value: "user@test.com" } });
    await act(async () => {
      fireEvent.click(screen.getByText("permanently_delete_account"));
    });
    expect(screen.getByTestId("message-dialog")).toBeInTheDocument();

    const props = capturedMessageDialogProps[capturedMessageDialogProps.length - 1];
    act(() => {
      props.onClose?.();
    });

    expect(mockLogout).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("message-dialog")).not.toBeInTheDocument();
  });

  it("does not call usersService.delete when user has no id (if (user?.id) false branch)", async () => {
    currentAuthUser = { id: "", email: "user@test.com" };

    render(<DeleteAccountTab />);
    const input = screen.getByPlaceholderText("confirm_email_placeholder");

    fireEvent.change(input, { target: { value: "user@test.com" } });

    expect(screen.getByText("permanently_delete_account")).not.toBeDisabled();

    await act(async () => {
      fireEvent.click(screen.getByText("permanently_delete_account"));
    });

    expect(mockDeleteUser).not.toHaveBeenCalled();
    expect(screen.queryByTestId("message-dialog")).not.toBeInTheDocument();
  });

  it("shows 'deleting' text while account deletion is in progress (line 89 isDeleting true branch)", async () => {
    let resolveDelete!: (val: unknown) => void;
    mockDeleteUser.mockImplementation(
      () =>
        new Promise((res) => {
          resolveDelete = res;
        }),
    );

    render(<DeleteAccountTab />);
    const input = screen.getByPlaceholderText("confirm_email_placeholder");
    fireEvent.change(input, { target: { value: "user@test.com" } });

    fireEvent.click(screen.getByText("permanently_delete_account"));

    await waitFor(() => expect(screen.getByText("deleting")).toBeInTheDocument());

    await act(async () => {
      resolveDelete({});
    });
  });

  it("MessageDialog type defaults to 'success' via ?? operator when dialog is null", () => {
    render(<DeleteAccountTab />);
    const lastProps = capturedMessageDialogProps[capturedMessageDialogProps.length - 1];
    expect(lastProps.type).toBe("success");
  });

  it("MessageDialog title and description default to empty string when dialog is null", () => {
    render(<DeleteAccountTab />);
    const lastProps = capturedMessageDialogProps[capturedMessageDialogProps.length - 1] as {
      title?: string;
      description?: string;
    };
    expect(lastProps.title).toBe("");
    expect(lastProps.description).toBe("");
  });

  it("onClose: does not call logout when dialog type is 'error' (dialog?.type === 'success' false branch)", async () => {
    mockDeleteUser.mockRejectedValueOnce(new Error("server error"));
    render(<DeleteAccountTab />);
    const input = screen.getByPlaceholderText("confirm_email_placeholder");
    fireEvent.change(input, { target: { value: "user@test.com" } });
    await act(async () => {
      fireEvent.click(screen.getByText("permanently_delete_account"));
    });
    expect(screen.getByTestId("message-dialog")).toHaveAttribute("data-type", "error");

    const props = capturedMessageDialogProps[capturedMessageDialogProps.length - 1];
    act(() => {
      props.onClose?.();
    });

    expect(mockLogout).not.toHaveBeenCalled();
    expect(screen.queryByTestId("message-dialog")).not.toBeInTheDocument();
  });
});
