import { useMutation } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/contexts/AuthContext";
import { api } from "@/lib/api";
import { LS_KEYS, SS_KEYS } from "@/lib/constants";
import { toast } from "@/lib/toast";

function clearBrowserPreferences(userId: string) {
  try {
    const keys = new Set<string>([LS_KEYS.financeYear(userId), LS_KEYS.totpTrusted(userId), LS_KEYS.dashboardPaymentSection(userId)]);
    const prefixes = [LS_KEYS.disclosure(userId, ""), LS_KEYS.notificationDisclosure(userId, ""),
      LS_KEYS.financeHiddenRows(userId)];
    for (let index = localStorage.length - 1; index >= 0; index--) {
      const key = localStorage.key(index);
      if (key && (keys.has(key) || prefixes.some((prefix) => key.startsWith(prefix)))) localStorage.removeItem(key);
    }
    sessionStorage.removeItem(SS_KEYS.TOTP_LOGIN_CHALLENGE);
  } catch {
    // Storage can be unavailable in some browsers.
  }
}

export function ClearAccountDataTab() {
  const { t } = useTranslation();
  const { user, logout } = useAuth();
  const [password, setPassword] = useState("");
  const [confirming, setConfirming] = useState(false);
  const passwordInput = useRef<HTMLInputElement>(null);
  const ready = !!user && !!password;
  const clear = useMutation({
    mutationFn: () => api.post<{ cleared: boolean; files_pending?: boolean }>("/api/account/clear-data", { password, confirmed: true }),
    onSuccess: (result) => {
      if (user) clearBrowserPreferences(user.id);
      if (result.files_pending) toast.warning(t("account_data_files_pending"));
      else toast.success(t("account_data_cleared"));
      logout();
    },
    onError: () => {
      setPassword("");
      setConfirming(false);
    },
  });
  const errorCode = clear.error?.message;
  const errorMessage = errorCode && ["account_data_password_invalid", "account_data_password_unavailable",
    "account_data_clear_limited", "account_data_clear_busy"].includes(errorCode) ? errorCode : "account_data_clear_failed";

  useEffect(() => {
    if (clear.isError) passwordInput.current?.focus();
  }, [clear.isError]);

  return (
    <section className="space-y-5 rounded-3xl border border-destructive/30 bg-destructive/5 p-6 md:p-8">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-1 h-6 w-6 shrink-0 text-destructive" aria-hidden="true" />
        <div className="space-y-2">
          <h2 className="text-xl font-semibold text-destructive">{t("account_data_clear")}</h2>
          <p className="text-sm">{t("account_data_clear_help")}</p>
        </div>
      </div>
      <div className="max-w-md space-y-2">
        <Label htmlFor="clear-data-password">{t("account_data_password")}</Label>
        <Input ref={passwordInput} id="clear-data-password" type="password" autoComplete="current-password" value={password}
          disabled={clear.isPending} onChange={(event) => {
            setPassword(event.target.value);
            setConfirming(false);
            if (clear.isError) clear.reset();
          }} />
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t("account_data_clear")}
        description={t("account_data_clear_confirm")}
        confirmLabel={t("account_data_clear")}
        confirmDisabled={!ready || clear.isPending}
        onConfirm={() => { if (confirming && ready && !clear.isPending) clear.mutate(); }}
        trigger={<Button type="button" variant="destructive" disabled={!ready || clear.isPending}>{t("account_data_clear")}</Button>}
      />
      {clear.isPending && <p role="status" className="text-sm text-muted-foreground">{t("deleting")}</p>}
      {clear.isError && <p role="alert" className="text-sm text-destructive">{t(errorMessage)}</p>}
    </section>
  );
}
