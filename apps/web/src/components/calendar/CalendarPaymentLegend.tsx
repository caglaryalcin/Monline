import { useTranslation } from "react-i18next";

import { CALENDAR_PAYMENT_TONES, paymentTone } from "./paymentAppearance";

export type CalendarLegendTone = "closing" | "payment_due" | (typeof CALENDAR_PAYMENT_TONES)[number];

interface CalendarPaymentLegendProps {
  hasStatementDays: boolean;
  hasDueDays: boolean;
  onToneHover: (tone: CalendarLegendTone | null) => void;
}

export function CalendarPaymentLegend({ hasStatementDays, hasDueDays, onToneHover }: CalendarPaymentLegendProps) {
  const { t } = useTranslation();
  const items: { tone: CalendarLegendTone; labelKey: string; className: string; swatch?: string }[] = [];
  if (hasStatementDays) {
    items.push({
      tone: "closing",
      labelKey: "credit_cards_statement_day",
      className: "border-amber-400/40 bg-amber-100 text-amber-950 dark:border-amber-400/30 dark:bg-amber-400/15 dark:text-amber-200",
      swatch: "bg-amber-300",
    });
  }
  if (hasDueDays) {
    items.push({
      tone: "payment_due",
      labelKey: "credit_cards_payment_due",
      className: "calendar-payment-due",
      swatch: "calendar-payment-due-swatch",
    });
  }
  items.push(...CALENDAR_PAYMENT_TONES.map(paymentTone));

  return (
    <div className="shrink-0 border-t px-3 py-2 sm:px-4">
      <div
        role="group"
        aria-label={t("calendar_color_legend")}
        className="grid grid-cols-2 gap-1.5 lg:grid-cols-4"
      >
        {items.map(({ tone, labelKey, className, swatch }) => (
          <div
            key={tone}
            className={`${className} flex min-h-7 items-center gap-2 rounded-md border px-2 py-1 text-[11px] leading-tight hover:ring-1 hover:ring-inset hover:ring-ring/40`}
            onMouseEnter={() => onToneHover(tone)}
            onMouseLeave={() => onToneHover(null)}
          >
            {swatch && <span aria-hidden="true" className={`${swatch} h-2.5 w-2.5 shrink-0 rounded-sm`} />}
            <span>{t(labelKey)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
