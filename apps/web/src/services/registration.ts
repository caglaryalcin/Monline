export const registrationService = {
  isOpen: async (): Promise<boolean> => {
    const res = await fetch("/api/auth/registration-status", { cache: "no-store" });
    if (!res.ok) throw new Error("registration status unavailable");

    const data: unknown = await res.json();
    return !!(data as { open?: boolean })?.open;
  },
};
