import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  refreshUser: vi.fn(),
  register: vi.fn(),
  loginWithPassword: vi.fn(),
  listCurrencies: vi.fn(),
  updateCurrency: vi.fn(),
  updateUser: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  isRegistrationOpen: vi.fn(),
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => (
    <a href={to}>{children}</a>
  ),
  useNavigate: () => mocks.navigate,
}));

vi.mock("@/components/AppLogo", () => ({
  LogoWithName: () => <div>logo</div>,
}));

vi.mock("@/services/setup", () => ({ setupService: { status: async () => ({ hasUsers: true }) } }));

vi.mock("@/services/registration", () => ({
  registrationService: {
    isOpen: mocks.isRegistrationOpen,
  },
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    refreshUser: mocks.refreshUser,
  }),
}));

vi.mock("@/lib/i18n", () => ({
  __esModule: true,
  default: {
    language: "",
  },
  SUPPORTED_LANGUAGES: [
    { code: "en", name: "English" },
    { code: "pt-BR", name: "Portuguese" },
  ],
}));

vi.mock("@/components/ui/select", () => ({
  Select: ({
    children,
    onValueChange,
    value,
  }: {
    children: React.ReactNode;
    onValueChange?: (value: string) => void;
    value?: string;
  }) => (
    <div
      data-testid="select"
      data-value={value}
      onClick={() => onValueChange && onValueChange("EUR")}
    >
      {children}
    </div>
  ),
  SelectTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectValue: () => <span>selected</span>,
  SelectContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectItem: ({ value, children }: { value: string; children: React.ReactNode }) => (
    <div data-value={value}>{children}</div>
  ),
}));

vi.mock("@/services/auth", () => ({
  authService: {
    register: mocks.register,
    loginWithPassword: mocks.loginWithPassword,
  },
}));

vi.mock("@/services/currencies", () => ({
  currenciesService: {
    list: mocks.listCurrencies,
    update: mocks.updateCurrency,
  },
}));

vi.mock("@/services/users", () => ({
  usersService: {
    update: mocks.updateUser,
  },
}));

vi.mock("@/lib/toast", () => ({
  toast: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
  },
}));

import { RegisterPage } from "./RegisterPage";

describe("RegisterPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.register.mockResolvedValue(undefined);
    mocks.loginWithPassword.mockResolvedValue({
      record: { id: "user-1" },
    });
    mocks.listCurrencies.mockResolvedValue([
      { id: "cur-eur", code: "EUR" },
      { id: "cur-usd", code: "USD" },
    ]);
    mocks.updateCurrency.mockResolvedValue(undefined);
    mocks.updateUser.mockResolvedValue(undefined);
    mocks.refreshUser.mockResolvedValue(undefined);
    mocks.isRegistrationOpen.mockResolvedValue(true);
  });

  it("registers the user, applies the preferred currency, refreshes auth, and redirects", async () => {
    render(<RegisterPage />);

    fireEvent.change(screen.getByLabelText("username"), {
      target: { value: "daniel" },
    });
    fireEvent.change(screen.getByLabelText("email"), {
      target: { value: "daniel@example.com" },
    });
    fireEvent.change(screen.getByLabelText("password"), {
      target: { value: "password123" },
    });
    fireEvent.change(screen.getByLabelText("confirm_password"), {
      target: { value: "password123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "create_account" }));

    await waitFor(() => {
      expect(mocks.register).toHaveBeenCalledWith({
        username: "daniel",
        name: "daniel",
        email: "daniel@example.com",
        password: "password123",
        passwordConfirm: "password123",
        language: "en",
      });
    });

    expect(mocks.loginWithPassword).toHaveBeenCalledWith("daniel@example.com", "password123");
    expect(mocks.listCurrencies).toHaveBeenCalledWith("user-1");
    expect(mocks.updateCurrency).toHaveBeenCalledWith("cur-eur", {
      is_main: false,
    });
    expect(mocks.updateCurrency).toHaveBeenCalledWith("cur-usd", {
      is_main: true,
    });
    expect(mocks.updateUser).toHaveBeenCalledWith("user-1", {
      main_currency: "cur-usd",
    });
    expect(mocks.refreshUser).toHaveBeenCalledTimes(1);
    expect(mocks.toastSuccess).toHaveBeenCalledWith("success");
    expect(mocks.navigate).toHaveBeenCalledWith({
      to: "/dashboard",
      replace: true,
    });
  });

  it("shows unknown_error translation when a non-Error is thrown during registration", async () => {
    mocks.register.mockRejectedValue("unexpected-string-error");

    render(<RegisterPage />);

    fireEvent.change(screen.getByLabelText("username"), {
      target: { value: "daniel" },
    });
    fireEvent.change(screen.getByLabelText("email"), {
      target: { value: "daniel@example.com" },
    });
    fireEvent.change(screen.getByLabelText("password"), {
      target: { value: "password123" },
    });
    fireEvent.change(screen.getByLabelText("confirm_password"), {
      target: { value: "password123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "create_account" }));

    await waitFor(() => {
      expect(mocks.toastError).toHaveBeenCalledWith("unknown_error");
    });
  });

  it("shows the error message when an Error instance is thrown during registration", async () => {
    mocks.register.mockRejectedValue(new Error("email already in use"));

    render(<RegisterPage />);

    fireEvent.change(screen.getByLabelText("username"), {
      target: { value: "daniel" },
    });
    fireEvent.change(screen.getByLabelText("email"), {
      target: { value: "daniel@example.com" },
    });
    fireEvent.change(screen.getByLabelText("password"), {
      target: { value: "password123" },
    });
    fireEvent.change(screen.getByLabelText("confirm_password"), {
      target: { value: "password123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "create_account" }));

    await waitFor(() => {
      expect(mocks.toastError).toHaveBeenCalledWith("email already in use");
    });
  });

  it("skips currency update when user selects EUR (default onboarding currency)", async () => {

    mocks.listCurrencies.mockResolvedValue([{ id: "cur-eur", code: "EUR" }]);

    mocks.listCurrencies.mockResolvedValue([
      { id: "cur-eur", code: "EUR" },
    ]);

    render(<RegisterPage />);

    fireEvent.change(screen.getByLabelText("username"), {
      target: { value: "daniel" },
    });
    fireEvent.change(screen.getByLabelText("email"), {
      target: { value: "daniel@example.com" },
    });
    fireEvent.change(screen.getByLabelText("password"), {
      target: { value: "password123" },
    });
    fireEvent.change(screen.getByLabelText("confirm_password"), {
      target: { value: "password123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "create_account" }));

    await waitFor(() => {
      expect(mocks.register).toHaveBeenCalled();
      expect(mocks.toastSuccess).toHaveBeenCalledWith("success");
    });
    expect(mocks.updateCurrency).not.toHaveBeenCalled();
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });

  it("applies currency when EUR is found but USD is not (no EUR deactivation needed)", async () => {
    mocks.listCurrencies.mockResolvedValue([
      { id: "cur-usd", code: "USD" },
    ]);

    render(<RegisterPage />);

    fireEvent.change(screen.getByLabelText("username"), {
      target: { value: "daniel" },
    });
    fireEvent.change(screen.getByLabelText("email"), {
      target: { value: "daniel@example.com" },
    });
    fireEvent.change(screen.getByLabelText("password"), {
      target: { value: "password123" },
    });
    fireEvent.change(screen.getByLabelText("confirm_password"), {
      target: { value: "password123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "create_account" }));

    await waitFor(() => {
      expect(mocks.toastSuccess).toHaveBeenCalledWith("success");
    });
    expect(mocks.updateCurrency).toHaveBeenCalledWith("cur-usd", { is_main: true });
    expect(mocks.updateCurrency).not.toHaveBeenCalledWith(expect.any(String), { is_main: false });
    expect(mocks.updateUser).toHaveBeenCalledWith("user-1", { main_currency: "cur-usd" });
  });

  it("shows validation errors when required fields are empty", async () => {
    render(<RegisterPage />);

    fireEvent.click(screen.getByRole("button", { name: "create_account" }));

    await waitFor(() => {
      const errors = document.querySelectorAll(".text-destructive");
      expect(errors.length).toBeGreaterThan(0);
    });
  });

  it("skips currency update when EUR is selected as preferred currency", async () => {
    render(<RegisterPage />);

    const selects = document.querySelectorAll('[data-testid="select"]');
    fireEvent.click(selects[0]);

    fireEvent.change(screen.getByLabelText("username"), {
      target: { value: "daniel" },
    });
    fireEvent.change(screen.getByLabelText("email"), {
      target: { value: "daniel@example.com" },
    });
    fireEvent.change(screen.getByLabelText("password"), {
      target: { value: "password123" },
    });
    fireEvent.change(screen.getByLabelText("confirm_password"), {
      target: { value: "password123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "create_account" }));

    await waitFor(() => {
      expect(mocks.register).toHaveBeenCalled();
      expect(mocks.toastSuccess).toHaveBeenCalledWith("success");
    });
    expect(mocks.listCurrencies).not.toHaveBeenCalled();
    expect(mocks.updateCurrency).not.toHaveBeenCalled();
  });

  it("turns visitors away when the instance is not accepting registrations", async () => {
    mocks.isRegistrationOpen.mockResolvedValue(false);
    render(<RegisterPage />);

    await waitFor(() =>
      expect(mocks.navigate).toHaveBeenCalledWith({ to: "/login", replace: true }),
    );
    expect(mocks.toastError).toHaveBeenCalledWith("registrations_closed");
  });

  it("stays put while the instance is open", async () => {
    render(<RegisterPage />);

    await waitFor(() => expect(mocks.isRegistrationOpen).toHaveBeenCalled());
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it("lets the form render when the check is unreachable, leaving the refusal to the server", async () => {
    mocks.isRegistrationOpen.mockRejectedValue(new Error("offline"));
    render(<RegisterPage />);

    await waitFor(() => expect(mocks.isRegistrationOpen).toHaveBeenCalled());
    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(screen.getByLabelText("username")).toBeInTheDocument();
  });
});
