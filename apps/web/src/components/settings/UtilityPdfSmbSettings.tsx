import { Loader2, Settings2 } from "lucide-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/lib/toast";

export type UtilityPdfSmbConnection = {
  host: string;
  share: string;
  username_configured: boolean;
  domain: string;
  password_configured: boolean;
};

type ConnectionInput = Omit<
  UtilityPdfSmbConnection,
  "password_configured" | "username_configured"
> & {
  username: string;
  password: string;
};

const fields = [
  { name: "host", required: true, maxLength: 253, placeholder: "192.168.1.100" },
  { name: "share", required: true, maxLength: 255, placeholder: "documents" },
  { name: "username", required: true, maxLength: 256 },
  { name: "password", required: true, maxLength: 4096 },
  { name: "domain", required: false, maxLength: 256 },
] as const;

export function UtilityPdfSmbSettings({
  connection,
  disabled,
  save,
  probe,
}: {
  connection: UtilityPdfSmbConnection;
  disabled: boolean;
  save: (values: ConnectionInput) => Promise<void>;
  probe: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [values, setValues] = useState<ConnectionInput | null>(null);
  const [pending, setPending] = useState<"save" | "probe" | null>(null);
  const [error, setError] = useState("");
  const {
    username_configured: usernameSaved,
    password_configured: passwordSaved,
    ...saved
  } = connection;
  const configured = usernameSaved && passwordSaved;

  async function perform(action: "save" | "probe") {
    if (pending || disabled) return;
    setPending(action);
    setError("");
    try {
      if (action === "save" && values) {
        await save(values);
        setValues(null);
        toast.success(t("spreadsheet_schedule_config_saved"));
      } else if (action === "probe") {
        await probe();
        toast.success(t("spreadsheet_schedule_smb_connected"));
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      setError(
        /^(utility_import_|spreadsheet_schedule_)/.test(message)
          ? message
          : "utility_import_failed",
      );
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="space-y-2 rounded-xl border bg-muted/10 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="min-w-0 space-y-1">
          <h4 className="text-sm font-semibold">{t("utility_import_smb_title")}</h4>
          {configured && (
            <p className="break-all text-xs text-muted-foreground">
              {[saved.host, saved.share].filter(Boolean).join("/")}
            </p>
          )}
          {!configured && (
            <p role="status" className="text-sm text-muted-foreground">
              {t("utility_import_smb_missing")}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled || !!pending}
            onClick={() => {
              setError("");
              setValues({ ...saved, username: "", password: "" });
            }}
          >
            <Settings2 className="mr-2 h-4 w-4" />
            {t("spreadsheet_schedule_configure")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!configured || disabled || !!pending}
            onClick={() => void perform("probe")}
          >
            {pending === "probe" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t("spreadsheet_schedule_test_connection")}
          </Button>
        </div>
      </div>
      {!values && error && (
        <p role="alert" className="text-sm text-destructive">
          {t(error)}
        </p>
      )}
      <Dialog
        open={!!values}
        onOpenChange={(open) => {
          if (!open && pending !== "save") {
            setValues(null);
            setError("");
          }
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("utility_import_smb_title")}</DialogTitle>
            <DialogDescription>{t("utility_import_smb_description")}</DialogDescription>
          </DialogHeader>
          {values && (
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                void perform("save");
              }}
            >
              <fieldset
                disabled={pending === "save" || disabled}
                className="grid gap-3 sm:grid-cols-2"
              >
                {fields.map((field) => {
                  const isSaved =
                    field.name === "username"
                      ? usernameSaved
                      : field.name === "password" && passwordSaved;
                  return (
                    <div key={field.name} className="grid min-w-0 gap-2">
                      <Label htmlFor={`${id}-${field.name}`}>
                        {t(`spreadsheet_schedule_smb_${field.name}`)}
                      </Label>
                      <Input
                        id={`${id}-${field.name}`}
                        value={values[field.name]}
                        type={field.name === "password" ? "password" : "text"}
                        required={field.required && !isSaved}
                        maxLength={field.maxLength}
                        autoComplete={field.name === "password" ? "new-password" : "off"}
                        placeholder={
                          isSaved
                            ? t("spreadsheet_schedule_secret_saved")
                            : "placeholder" in field
                              ? field.placeholder
                              : undefined
                        }
                        onChange={(event) =>
                          setValues({ ...values, [field.name]: event.target.value })
                        }
                      />
                    </div>
                  );
                })}
              </fieldset>
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {t(error)}
                </p>
              )}
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={pending === "save"}
                  onClick={() => {
                    setValues(null);
                    setError("");
                  }}
                >
                  {t("cancel")}
                </Button>
                <Button type="submit" disabled={pending === "save" || disabled}>
                  {pending === "save" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {t("save_settings")}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
