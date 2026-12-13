import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/contexts/AuthContext";
import { api } from "@/lib/api";
import { resolveLocale } from "@/lib/locale";
import { toast } from "@/lib/toast";
import {
  UTILITY_BILL_KINDS,
  type UtilityBillKind,
  utilityBillsService,
} from "@/services/utilityBills";

import { type UtilityPdfSmbConnection, UtilityPdfSmbSettings } from "./UtilityPdfSmbSettings";

type Source = { folder: string; name: string; kind: UtilityBillKind | "" };
type ImportConfig = { enabled: boolean; scan_time: string; sources: Source[] };
type ImportAction = "save" | "scan";
type ImportStatus = ImportConfig & {
  connection: UtilityPdfSmbConnection;
  time_zone: string;
  folder_suggestion: string;
  configured: boolean;
  running: boolean;
  progress: {
    folders_completed: number;
    folders_total: number;
    files_processed: number;
    files_total: number | null;
  } | null;
  next_run: string | null;
  last_run: string | null;
  last_error: string;
  result: {
    imported: number;
    skipped: number;
    reviewed: number;
    folders?: {
      share: string;
      folder: string;
      found: number;
      imported?: number;
      unchanged: number;
      skipped?: number;
      reviewed?: number;
    }[];
    issues: { file: string; name: string; code: string }[];
  } | null;
};

const endpoint = "/api/utility-pdf-import";
const emptySource: Source = { folder: "", name: "", kind: "" };

export function UtilityPdfImportSettings() {
  const { t, i18n } = useTranslation();
  const { user, isAdmin } = useAuth();
  const cache = useQueryClient();
  const queryKey = ["utility-pdf-import", user?.id] as const;
  const billUserId = user?.id ?? "";
  const billsQuery = useQuery({
    queryKey: ["utility-bills", billUserId],
    queryFn: utilityBillsService.list,
    enabled: !!billUserId && isAdmin,
  });
  const query = useQuery({
    queryKey,
    queryFn: () => api.get<ImportStatus>(endpoint),
    enabled: !!user && isAdmin,
    refetchInterval: (query) => (query.state.data?.running ? 1000 : 10000),
  });
  const [draft, setDraft] = useState<ImportConfig | null>(null);
  const [formError, setFormError] = useState("");
  const mutation = useMutation({
    mutationFn: ({ action, settings }: { action: ImportAction; settings: ImportConfig }) =>
      action === "save"
        ? api.put<ImportStatus>(endpoint, settings)
        : api.post<ImportStatus>(`${endpoint}/run`, { settings }),
    onSuccess: (status, { action }) => {
      cache.setQueryData(queryKey, status);
      setDraft(null);
      if (action === "save") toast.success(t("spreadsheet_schedule_saved"));
    },
  });
  const completedRun =
    query.data?.running || !query.data?.result ? null : query.data.last_run;
  useEffect(() => {
    if (completedRun) void cache.invalidateQueries({ queryKey: ["utility-bills", billUserId] });
  }, [cache, completedRun, billUserId]);

  if (!isAdmin)
    return <p className="text-sm text-muted-foreground">{t("spreadsheet_schedule_ask_admin")}</p>;
  if (query.isPending)
    return (
      <div
        role="status"
        aria-label={t("loading")}
        className="h-16 animate-pulse rounded-xl bg-muted"
      />
    );
  if (query.isError && !query.data)
    return (
      <div className="flex items-center gap-3" role="alert">
        <p className="text-sm text-destructive">{t("utility_import_failed")}</p>
        <Button type="button" variant="outline" onClick={() => void query.refetch()}>
          {t("finance_retry")}
        </Button>
      </div>
    );
  const status = query.data;
  if (!status) return null;
  const config = draft ?? {
    enabled: status.enabled,
    scan_time: status.scan_time ?? "09:00",
    sources: status.sources.length
      ? status.sources
      : [{ ...emptySource, folder: status.folder_suggestion ?? "" }],
  };
  const savedMeters = [...(billsQuery.data ?? []), ...status.sources];
  const busy = mutation.isPending || status.running;
  const updateDraft = (settings: ImportConfig) => {
    setDraft(settings);
    setFormError("");
    mutation.reset();
  };
  const changeSource = (index: number, patch: Partial<Source>) =>
    updateDraft({
      ...config,
      sources: config.sources.map((source, position) =>
        position === index ? { ...source, ...patch } : source,
      ),
    });
  function submit(action: ImportAction) {
    if (busy) return;
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(config.scan_time)) {
      setFormError("utility_import_time_invalid");
      return;
    }
    const valid = config.sources.every((source) => source.kind && source.name.trim());
    if (!valid || ((action === "scan" || config.enabled) && config.sources.length === 0)) {
      setFormError("utility_import_config_invalid");
      return;
    }
    if (action === "scan" && !status?.configured) {
      setFormError("utility_import_smb_missing");
      return;
    }
    setFormError("");
    mutation.mutate({ action, settings: config });
  }
  const locale = resolveLocale(i18n);
  const timeZone = status.time_zone ?? "Europe/Istanbul";
  const time = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  });
  const message = formError || mutation.error?.message;
  const result = status.result;
  const found = result?.folders?.reduce((total, folder) => total + folder.found, 0);
  const processed = result?.folders?.reduce(
    (total, folder) => total + folder.found - folder.unchanged,
    0,
  );
  const allProcessedWereImported = result != null && result.imported === processed;
  const planChanged =
    config.enabled !== status.enabled || config.scan_time !== (status.scan_time ?? "09:00");
  const saving = mutation.isPending && mutation.variables?.action === "save";
  const progress = status.progress;
  const filesTotal = progress?.files_total ?? null;
  const progressValue =
    progress && (progress.folders_completed > 0 || filesTotal !== null)
      ? (100 *
          (progress.folders_completed + (filesTotal ? progress.files_processed / filesTotal : 0))) /
        progress.folders_total
      : null;
  const progressDetail = progress
    ? [
        progress.folders_total > 1 &&
          t("utility_import_folder_progress", {
            current: progress.folders_completed + 1,
            total: progress.folders_total,
          }),
        filesTotal !== null &&
          t("utility_import_file_progress", {
            current: progress.files_processed,
            total: filesTotal,
          }),
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  return (
    <div className="space-y-6">
      <UtilityPdfSmbSettings
        connection={status.connection}
        disabled={busy}
        save={async (values) => {
          const updated = await api.put<ImportStatus>(`${endpoint}/connection`, values);
          cache.setQueryData(queryKey, updated);
          setFormError("");
        }}
        probe={() => api.post(`${endpoint}/connection/probe`, undefined, { timeoutMs: 150000 })}
      />
      <form
        className="space-y-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit("save");
        }}
      >
        <fieldset disabled={busy} className="space-y-5">
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold">{t("utility_import_folders_title")}</h4>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={config.sources.length >= 60}
                onClick={() =>
                  updateDraft({ ...config, sources: [emptySource, ...config.sources] })
                }
              >
                <Plus className="mr-2 h-4 w-4" />
                {t("utility_import_add_source")}
              </Button>
            </div>
            {status.sources.length === 0 && (
              <p className="text-sm text-muted-foreground">{t("utility_import_mapping_help")}</p>
            )}
            {config.sources.map((source, index) => {
              const names = [
                ...new Set(
                  savedMeters
                    .filter((meter) => !source.kind || meter.kind === source.kind)
                    .map((meter) => meter.name)
                    .filter(Boolean),
                ),
              ].sort((a, b) => a.localeCompare(b, locale));
              return (
                <div
                  key={index}
                  className="grid gap-3 rounded-xl border bg-muted/10 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(9rem,0.6fr)]"
                >
                  <div className="flex items-end gap-2 sm:col-span-2">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <Label htmlFor={`utility-import-folder-${index}`}>
                        {t("utility_import_folder")}
                      </Label>
                      <Input
                        id={`utility-import-folder-${index}`}
                        maxLength={1024}
                        value={source.folder}
                        placeholder={t("utility_import_root")}
                        onChange={(event) => changeSource(index, { folder: event.target.value })}
                      />
                    </div>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="shrink-0"
                      aria-label={t("delete")}
                      onClick={() =>
                        updateDraft({
                          ...config,
                          sources: config.sources.filter((_, position) => position !== index),
                        })
                      }
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor={`utility-import-name-${index}`}>{t("utility_bill_name")}</Label>
                    <div className="flex min-w-0 items-center gap-2">
                      <Input
                        id={`utility-import-name-${index}`}
                        className="min-w-0 flex-1"
                        required
                        maxLength={120}
                        value={source.name}
                        onChange={(event) => changeSource(index, { name: event.target.value })}
                      />
                      {names.length > 0 && (
                        <Select
                          value=""
                          disabled={busy}
                          onValueChange={(name) => changeSource(index, { name })}
                        >
                          <SelectTrigger
                            aria-label={t("utility_bill_saved_names")}
                            className="w-auto max-w-[46%] shrink-0"
                          >
                            <SelectValue placeholder={t("utility_bill_saved_names")} />
                          </SelectTrigger>
                          <SelectContent>
                            {names.map((name) => (
                              <SelectItem key={name} value={name}>
                                {name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor={`utility-import-kind-${index}`}>{t("utility_bill_type")}</Label>
                    <Select
                      required
                      disabled={busy}
                      value={source.kind}
                      onValueChange={(kind) =>
                        changeSource(index, { kind: kind as UtilityBillKind })
                      }
                    >
                      <SelectTrigger id={`utility-import-kind-${index}`}>
                        <SelectValue placeholder={t("utility_bill_choose_kind")} />
                      </SelectTrigger>
                      <SelectContent>
                        {UTILITY_BILL_KINDS.map((kind) => (
                          <SelectItem key={kind} value={kind}>
                            {t(`utility_bill_type_${kind}`)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              );
            })}
          </section>
          <section className="space-y-3 border-t pt-4">
            <h4 className="text-sm font-semibold">{t("utility_import_schedule_title")}</h4>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              <div className="flex items-center gap-2">
                <Switch
                  id="utility-import-enabled"
                  checked={config.enabled}
                  disabled={busy}
                  onCheckedChange={(enabled) => updateDraft({ ...config, enabled })}
                />
                <Label htmlFor="utility-import-enabled">{t("utility_import_daily")}</Label>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Label htmlFor="utility-import-time">{t("utility_import_time")}</Label>
                <Input
                  id="utility-import-time"
                  type="time"
                  step={60}
                  required
                  className="w-32 tabular-nums"
                  value={config.scan_time}
                  aria-describedby="utility-import-time-zone"
                  onChange={(event) => updateDraft({ ...config, scan_time: event.target.value })}
                />
                <span id="utility-import-time-zone" className="text-xs text-muted-foreground">
                  {timeZone === "Europe/Istanbul" ? t("utility_import_istanbul_time") : timeZone}
                </span>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              {t("utility_import_next_scan")} ·{" "}
              {planChanged
                ? t("utility_import_schedule_unsaved")
                : status.next_run
                  ? time.format(new Date(status.next_run))
                  : t("spreadsheet_schedule_paused")}
            </p>
          </section>
          <div className="flex flex-wrap gap-2">
            <Button type="submit">{t("save_settings")}</Button>
            <Button type="button" variant="outline" onClick={() => submit("scan")}>
              {t("utility_import_run")}
            </Button>
          </div>
        </fieldset>
      </form>
      {busy && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted-foreground">
          <p role="status" className="flex items-center gap-2">
            <Loader2 aria-hidden="true" className="h-4 w-4 motion-safe:animate-spin" />
            {t(saving ? "transfer_preparing" : "utility_import_running")}
          </p>
          {!saving && (
            <Progress
              aria-label={t("utility_import_running")}
              aria-valuetext={progressDetail || undefined}
              value={progressValue}
              className="h-2 min-w-16 max-w-44 flex-1 data-[state=indeterminate]:bg-primary/25 motion-safe:data-[state=indeterminate]:animate-pulse"
            />
          )}
          {!saving && progressDetail && (
            <span aria-hidden="true" className="whitespace-nowrap text-xs tabular-nums">
              {progressDetail}
            </span>
          )}
        </div>
      )}
      {message && (
        <p role="alert" className="text-sm text-destructive">
          {t(message)}
        </p>
      )}
      <section className="space-y-3 border-t pt-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h4 className="text-sm font-semibold">{t("utility_import_last")}</h4>
          <span className="text-xs text-muted-foreground">
            {status.last_run
              ? time.format(new Date(status.last_run))
              : t("spreadsheet_schedule_never")}
          </span>
        </div>
        {status.last_error && (
          <p role="alert" className="text-sm text-destructive">
            {t(status.last_error)}
          </p>
        )}
        {!status.last_run && (
          <p className="text-sm text-muted-foreground">{t("utility_import_description")}</p>
        )}
        {result && (
          <div aria-live="polite" className="space-y-2 text-sm">
            <dl
              className="grid grid-cols-2 gap-2 sm:grid-cols-3"
              aria-label={t("utility_import_last")}
            >
              {found !== undefined && (
                <div className="rounded-lg bg-muted/30 p-3">
                  <dt className="text-xs text-muted-foreground">{t("utility_import_found")}</dt>
                  <dd className="mt-1 text-lg font-semibold tabular-nums">{found}</dd>
                </div>
              )}
              <div className="rounded-lg bg-muted/30 p-3">
                <dt className="text-xs text-muted-foreground">{t("utility_import_imported")}</dt>
                <dd className="mt-1 text-lg font-semibold tabular-nums">{result.imported}</dd>
              </div>
              <div className="rounded-lg bg-muted/30 p-3">
                <dt className="text-xs text-muted-foreground">{t("utility_import_reviewed")}</dt>
                <dd className="mt-1 text-lg font-semibold tabular-nums">{result.reviewed}</dd>
              </div>
            </dl>
            {result.skipped > 0 && (
              <p className="text-xs text-muted-foreground">
                {t("utility_import_duplicates", { count: result.skipped })}
              </p>
            )}
            {result.folders?.length ? (
              <ul className="divide-y rounded-lg border">
                {result.folders.map((summary) => {
                  const { share, folder, found, imported, unchanged, skipped = 0, reviewed = 0 } =
                    summary;
                  const importedCount =
                    imported ?? (allProcessedWereImported ? found - unchanged : 0);
                  return (
                    <li key={JSON.stringify([share, folder])} className="px-3 py-2">
                      <span className="block break-all font-medium">
                        {[share, folder].filter(Boolean).join("/")}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {t("utility_import_folder_result", { found })}
                        {importedCount > 0 &&
                          ` · ${t("utility_import_folder_imported", { count: importedCount })}`}
                        {unchanged > 0 &&
                          ` · ${t("utility_import_folder_unchanged", { count: unchanged })}`}
                        {skipped > 0 &&
                          ` · ${t("utility_import_folder_skipped", { count: skipped })}`}
                        {reviewed > 0 &&
                          ` · ${t("utility_import_folder_reviewed", { count: reviewed })}`}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : null}
            {result.issues.length > 0 && (
              <ul className="max-h-48 divide-y overflow-y-auto rounded-lg border">
                {result.issues.map(({ name, file, code }, index) => (
                  <li key={index} className="px-3 py-2">
                    <span className="break-all font-medium">
                      {file ? `${name} · ${file}` : name}
                    </span>
                    <p className="text-xs text-muted-foreground">{t(code)}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
