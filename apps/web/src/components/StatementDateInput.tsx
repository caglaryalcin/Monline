import { useId } from "react";
import { useTranslation } from "react-i18next";

import { DatePicker } from "@/components/ui/date-picker";
import { resolveLocale } from "@/lib/locale";
import { validStatementDate } from "@/lib/statements";

interface Props {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
  "aria-describedby"?: string;
  title?: string;
}

/** Statement dates always use day/month/year, independent of the browser locale. */
export function StatementDateInput({ value, onChange, disabled, className, ...props }: Props) {
  const { t, i18n } = useTranslation();
  const hintId = useId();
  const valid = validStatementDate(value);
  const fullDate = valid
    ? new Intl.DateTimeFormat(resolveLocale(i18n), {
        day: "numeric",
        month: "long",
        year: "numeric",
      }).format(new Date(`${value}T12:00:00`))
    : "";

  return (
    <div className="w-44 space-y-1">
      <DatePicker value={value} onChange={onChange} disabled={disabled} className={className}
        label={t("statement_date")} calendarLabel={t("statement_choose_date")}
        aria-describedby={[hintId, props["aria-describedby"]].filter(Boolean).join(" ")}
        aria-invalid={!!value && !valid} title={props.title} />
      <p id={hintId} className="text-xs text-muted-foreground">
        {fullDate || t("statement_date_format")}
      </p>
    </div>
  );
}
