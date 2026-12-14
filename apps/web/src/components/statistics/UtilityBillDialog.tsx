import { useMutation } from "@tanstack/react-query";
import { FileUp, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  draftBillValues,
  readBillValues,
  UtilityBillAmountFields,
  type UtilityBillDraftValues,
} from "@/components/statistics/UtilityBillAmountFields";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ThemedSelect } from "@/components/ui/themed-select";
import { historyMonth } from "@/lib/costHistory";
import { dialogDismissHandler } from "@/lib/dialogDismiss";
import { resolveLocale } from "@/lib/locale";
import { readUtilityBillPdf, suggestedUtilityBillKind } from "@/lib/utilityBillPdf";
import { cn } from "@/lib/utils";
import {
  UTILITY_BILL_BATCH_LIMIT,
  UTILITY_BILL_KINDS,
  type UtilityBill,
  type UtilityBillDetails,
  type UtilityBillKind,
  utilityBillsService,
} from "@/services/utilityBills";

interface BillDraft {
  id: number;
  fileName: string;
  fileHash: string;
  values: UtilityBillDraftValues;
  detectedKind?: UtilityBillKind;
  error?: string;
}

type ReadyBill = { id: number; fileHash: string; details: UtilityBillDetails };

export function UtilityBillDialog({
  bill,
  names,
  onClose,
  onSaved,
}: {
  bill?: UtilityBill;
  names: string[];
  onClose: () => void;
  onSaved: (bills: UtilityBill[], hasRemainingDrafts: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const locale = resolveLocale(i18n);
  const [name, setName] = useState(bill?.name ?? "");
  const [selectedKind, setSelectedKind] = useState<UtilityBillKind>();
  const [drafts, setDrafts] = useState<BillDraft[]>(() =>
    bill ? [{ id: 0, fileName: "", fileHash: "", values: draftBillValues(bill) }] : [],
  );
  const kind =
    selectedKind ??
    bill?.kind ??
    suggestedUtilityBillKind(drafts.map((draft) => draft.detectedKind)) ??
    "";
  const [activeId, setActiveId] = useState<number>();
  const [readError, setReadError] = useState("");
  const [progress, setProgress] = useState<{ finished: number; total: number } | null>(null);
  const nextDraftId = useRef(1);
  const fileInput = useRef<HTMLInputElement>(null);
  const readController = useRef<AbortController | null>(null);
  useEffect(() => () => readController.current?.abort(), []);

  async function read(files: File[]) {
    if (!files.length) return;
    setReadError("");
    if (!bill && drafts.length + files.length > UTILITY_BILL_BATCH_LIMIT) {
      setReadError("utility_bill_batch_limit");
      return;
    }
    readController.current?.abort();
    const controller = new AbortController();
    readController.current = controller;
    setProgress({ finished: 0, total: files.length });
    const hashes = new Set(drafts.map((draft) => draft.fileHash));
    const added: BillDraft[] = [];

    try {
      for (const [index, file] of files.entries()) {
        if (controller.signal.aborted) return;
        const draft: BillDraft = {
          id: nextDraftId.current++,
          fileName: file.name,
          fileHash: "",
          values: draftBillValues(),
        };
        try {
          const parsed = await readUtilityBillPdf(file, controller.signal);
          if (controller.signal.aborted) return;
          if (bill) {
            let updated: Partial<UtilityBillDraftValues>;
            if (bill.kind === "gas") {
              if (parsed.gas_energy_kwh == null) {
                setReadError("utility_bill_gas_energy_unreadable");
                return;
              }
              updated = { gasEnergyKwh: String(parsed.gas_energy_kwh) };
            } else {
              if (!parsed.tiers) {
                setReadError("utility_bill_tiers_unreadable");
                return;
              }
              updated = { tiers: draftBillValues({ electricity_tiers: parsed.tiers }).tiers };
            }
            setDrafts((previous) =>
              previous.map((item) => ({
                ...item,
                fileName: file.name,
                fileHash: parsed.fileHash,
                values: { ...item.values, ...updated },
              })),
            );
            return;
          }
          draft.detectedKind = parsed.kind;
          if (hashes.has(parsed.fileHash)) {
            draft.error = "utility_bill_duplicate_selection";
          } else {
            hashes.add(parsed.fileHash);
            draft.fileHash = parsed.fileHash;
            draft.values = draftBillValues({ ...parsed, electricity_tiers: parsed.tiers });
          }
        } catch (error) {
          if (controller.signal.aborted) return;
          const message = error instanceof Error ? error.message : "";
          draft.error = [
            "statement_invalid_file",
            "statement_secure_context",
            "statement_too_many_pages",
          ].includes(message)
            ? message
            : "statement_read_failed";
          if (bill) {
            setReadError(draft.error);
            return;
          }
        }
        added.push(draft);
        setProgress({ finished: index + 1, total: files.length });
      }
      setDrafts((previous) => [...previous, ...added]);
      setActiveId(
        (previous) => previous ?? added.find((draft) => draft.fileHash)?.id ?? added[0]?.id,
      );
    } finally {
      if (!controller.signal.aborted) setProgress(null);
    }
  }

  const reviewed = drafts.map((draft) => {
    const { details, fields } = readBillValues(draft.values, kind);
    const issue =
      draft.error ??
      (drafts.length > 1 && kind && draft.detectedKind && kind !== draft.detectedKind
        ? "utility_bill_batch_kind"
        : undefined);
    return { draft, details, fields, issue };
  });
  const ready = reviewed.flatMap(({ draft, details, issue }) =>
    details && !issue && (bill || draft.fileHash)
      ? [{ id: draft.id, fileHash: draft.fileHash, details }]
      : [],
  );
  const readyIds = new Set(ready.map(({ id }) => id));
  const pending = reviewed.filter(({ draft }) => !readyIds.has(draft.id));
  const active = reviewed.find(({ draft }) => draft.id === activeId) ?? reviewed[0];
  const save = useMutation({
    mutationFn: async (files: ReadyBill[]) => {
      if (!kind || !name.trim()) throw new Error("utility_bill_invalid");
      const entries = files.map(({ details, fileHash }) => ({ ...details, file_hash: fileHash }));
      if (bill) {
        const { file_hash, ...details } = entries[0];
        return [
          await utilityBillsService.update(
            bill.id,
            { ...details, name: name.trim(), kind },
            file_hash,
          ),
        ];
      }
      return utilityBillsService.createBatch(name.trim(), kind, entries);
    },
    onError: (error, files) => {
      if (error.message !== "utility_bill_duplicate") return;
      const index = (error as Error & { response?: { data?: { index?: number } } }).response?.data
        ?.index;
      const duplicate = index === undefined ? undefined : files[index];
      if (duplicate) {
        setDrafts((previous) =>
          previous.map((draft) =>
            draft.id === duplicate.id ? { ...draft, error: "utility_bill_duplicate" } : draft,
          ),
        );
        setActiveId(duplicate.id);
      }
    },
    onSuccess: (saved, files) => {
      const savedIds = new Set(files.map(({ id }) => id));
      const remaining = drafts.filter(({ id }) => !savedIds.has(id));
      if (remaining.length) {
        setDrafts(remaining);
        setActiveId(remaining[0].id);
        if (remaining.some((draft) => draft.detectedKind && draft.detectedKind !== kind)) {
          setSelectedKind(undefined);
        }
      }
      onSaved(saved, remaining.length > 0);
    },
  });
  const valid = !!name.trim() && !!kind && ready.length > 0;
  const busy = !!progress || save.isPending;

  return (
    <Dialog open onOpenChange={dialogDismissHandler(onClose, save.isPending)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t(bill ? "utility_bill_edit" : "utility_bill_import")}</DialogTitle>
          <DialogDescription>
            {t(bill ? "utility_bill_review" : "utility_bill_batch_review")}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (valid && !busy) save.mutate(ready);
          }}
        >
          <fieldset
            disabled={save.isPending}
            className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(12rem,0.6fr)]"
          >
            <div className="space-y-2">
              <Label htmlFor="utility-bill-name">
                {t("utility_bill_name")}{" "}
                <span aria-hidden="true" className="text-destructive">
                  *
                </span>
              </Label>
              <div className="flex min-w-0 items-center gap-2">
                <Input
                  id="utility-bill-name"
                  className="flex-1"
                  required
                  list="utility-bill-names"
                  value={name}
                  maxLength={120}
                  onChange={(event) => setName(event.target.value)}
                />
                {!bill && names.length > 0 && (
                  <ThemedSelect
                    aria-label={t("utility_bill_saved_names")}
                    className="w-[46%] max-w-40 shrink-0"
                    value={names.includes(name) ? name : ""}
                    disabled={save.isPending}
                    onChange={(event) => setName(event.target.value)}
                  >
                    <option value="" disabled>
                      {t("utility_bill_saved_names")}
                    </option>
                    {names.map((savedName) => (
                      <option key={savedName} value={savedName}>
                        {savedName}
                      </option>
                    ))}
                  </ThemedSelect>
                )}
              </div>
              <datalist id="utility-bill-names">
                {names.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </div>
            {(bill || drafts.length > 0) && (
              <div className="space-y-2">
                <Label htmlFor="utility-bill-kind">
                  {t("utility_bill_type")}{" "}
                  <span aria-hidden="true" className="text-destructive">
                    *
                  </span>
                </Label>
                <ThemedSelect
                  id="utility-bill-kind"
                  className="w-full"
                  value={kind}
                  required
                  disabled={save.isPending}
                  onChange={(event) => setSelectedKind(event.target.value as UtilityBillKind)}
                >
                  <option value="" disabled>
                    {t("utility_bill_choose_kind")}
                  </option>
                  {UTILITY_BILL_KINDS.map((value) => (
                    <option key={value} value={value}>
                      {t(`utility_bill_type_${value}`)}
                    </option>
                  ))}
                </ThemedSelect>
              </div>
            )}
          </fieldset>

          {(!bill || bill.kind === "electricity" || bill.kind === "gas") && (
            <div className="space-y-2">
              <Label htmlFor="utility-bill-file-button">
                {t(
                  bill?.kind === "gas"
                    ? "utility_bill_gas_energy_pdf"
                    : bill
                      ? "utility_bill_tiers_pdf"
                      : "utility_bill_files",
                )}
              </Label>
              <input
                ref={fileInput}
                hidden
                type="file"
                multiple={!bill}
                accept=".pdf,application/pdf"
                disabled={busy}
                onChange={(event) => {
                  const files = Array.from(event.target.files ?? []);
                  if (files.length) void read(files);
                }}
              />
              <div className="flex min-w-0 items-center gap-3 rounded-xl border border-border bg-background p-2">
                <Button
                  id="utility-bill-file-button"
                  type="button"
                  variant="outline"
                  size="sm"
                  className="shrink-0 border-foreground/40 bg-muted hover:bg-muted/70"
                  disabled={busy}
                  onClick={() => {
                    if (!fileInput.current) return;
                    fileInput.current.value = "";
                    fileInput.current.click();
                  }}
                >
                  <FileUp className="mr-2 h-4 w-4" aria-hidden="true" />
                  {t(bill ? "utility_bill_choose_pdf" : "utility_bill_choose_pdfs")}
                </Button>
                <span
                  className="min-w-0 truncate text-sm text-muted-foreground"
                  title={bill ? active?.draft.fileName : undefined}
                >
                  {bill
                    ? active?.draft.fileName || t("utility_bill_no_pdf")
                    : drafts.length
                      ? t("utility_bill_file_count", { count: drafts.length })
                      : t("utility_bill_no_pdf")}
                </span>
              </div>
              {progress && (
                <p role="status" className="text-sm text-muted-foreground">
                  {t("utility_bill_reading_progress", progress)}
                </p>
              )}
              {readError && (
                <p role="alert" className="text-sm text-destructive">
                  {t(readError, { limit: UTILITY_BILL_BATCH_LIMIT })}
                </p>
              )}
            </div>
          )}

          {!bill && reviewed.length > 0 && (
            <ul
              className="max-h-52 divide-y overflow-y-auto rounded-xl border"
              aria-label={t("utility_bill_files")}
            >
              {reviewed.map(({ draft, details, fields, issue }) => (
                <li key={draft.id} className="flex min-w-0 items-center gap-1 px-2 py-1">
                  <button
                    id={`utility-bill-draft-${draft.id}`}
                    type="button"
                    aria-pressed={active?.draft.id === draft.id}
                    className={cn(
                      "min-w-0 flex-1 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring",
                      active?.draft.id === draft.id && "bg-muted/70",
                    )}
                    onClick={() => setActiveId(draft.id)}
                  >
                    <span className="block truncate font-medium" title={draft.fileName}>
                      {draft.fileName}
                    </span>
                    <span
                      className={cn(
                        "block text-xs",
                        issue || fields.length ? "text-destructive" : "text-muted-foreground",
                      )}
                    >
                      {issue
                        ? t(issue)
                        : details
                          ? historyMonth(details.month.replace("-", "/"), locale, true)
                          : [
                              t("utility_bill_finish_details"),
                              ...fields.map(({ label, tier }) =>
                                [tier ? t(`utility_bill_tier_${tier}`) : "", t(label)]
                                  .filter(Boolean)
                                  .join(" / "),
                              ),
                            ].join(" · ")}
                    </span>
                  </button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    disabled={busy}
                    className="h-8 w-8 shrink-0"
                    aria-label={t("utility_bill_remove_file", { name: draft.fileName })}
                    onClick={() => {
                      save.reset();
                      setReadError("");
                      setDrafts((previous) => previous.filter((item) => item.id !== draft.id));
                    }}
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
          )}

          {active && (bill || active.draft.fileHash) && (
            <fieldset disabled={busy} className="space-y-3">
              {!bill && (
                <legend
                  className="max-w-full truncate text-sm font-medium"
                  title={active.draft.fileName}
                >
                  {active.draft.fileName}
                </legend>
              )}
              {!active.details && !active.issue && !bill && (
                <p className="text-xs text-muted-foreground">{t("utility_bill_pdf_incomplete")}</p>
              )}
              <UtilityBillAmountFields
                values={active.draft.values}
                kind={kind}
                invalidFields={active.fields}
                onChange={(values) =>
                  setDrafts((previous) =>
                    previous.map((draft) =>
                      draft.id === active.draft.id ? { ...draft, values } : draft,
                    ),
                  )
                }
              />
            </fieldset>
          )}

          {save.isError && (
            <p role="alert" className="text-sm text-destructive">
              {t(
                save.error.message === "utility_bill_duplicate"
                  ? "utility_bill_batch_duplicate"
                  : save.error.message === "utility_bill_pdf_mismatch"
                    ? "utility_bill_pdf_mismatch"
                    : "spending_bill_failed",
              )}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            {!bill && pending.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  const { id } = pending[0].draft;
                  setActiveId(id);
                  document.getElementById(`utility-bill-draft-${id}`)?.focus();
                }}
              >
                {t("utility_bill_finish_details")} ({pending.length})
              </Button>
            )}
            <Button type="button" variant="ghost" onClick={onClose} disabled={save.isPending}>
              {t("cancel")}
            </Button>
            <Button type="submit" disabled={!valid || busy}>
              {bill || drafts.length <= 1
                ? t("finance_save")
                : t("utility_bill_save_batch", { count: ready.length || drafts.length })}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
