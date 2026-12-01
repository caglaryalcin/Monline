import { useState } from "react";
import { useTranslation } from "react-i18next";

import { SubscriptionLogo } from "@/components/SubscriptionLogo";
import { Button } from "@/components/ui/button";
import { ThemedSelect } from "@/components/ui/themed-select";
import { useLocalToday } from "@/hooks/useLocalToday";
import { formatCurrency } from "@/lib/utils";
import type { MembershipPayment } from "@/lib/youtubeMemberships";

export function YouTubeMembershipGroup({ payments, search }: { payments: MembershipPayment[]; search: string }) {
  const { t, i18n } = useTranslation();
  const today = useLocalToday();
  const [selectedMonth, setSelectedMonth] = useState("");
  const [limit, setLimit] = useState(50);
  const months = [...new Set(payments.map((payment) => payment.date.slice(0, 7)))].sort().reverse();
  if (!months.length || (search.trim() && !`YouTube Member ${payments.map((payment) => `${payment.name} ${payment.notes}`).join(" ")}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))) return null;
  const currentMonth = today.slice(0, 7);
  const month = months.includes(selectedMonth) ? selectedMonth : months.includes(currentMonth) ? currentMonth : months[0];
  const monthName = (value: string) => new Intl.DateTimeFormat(i18n.language.replace("_", "-"), {
    month: "long", year: "numeric", timeZone: "UTC",
  }).format(new Date(`${value}-01T12:00:00Z`));
  const monthly = payments.filter((payment) => payment.date.startsWith(month));
  const currencies = [...new Set(monthly.map((payment) => payment.currency))].sort();
  return (
    <section className="space-y-4 rounded-2xl border bg-card/30 p-4" aria-label={t("statement_memberships_title")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <span className="h-9 w-9 overflow-hidden rounded-lg border bg-background">
            <SubscriptionLogo sub={{ name: "YouTube Member", url: "" }} />
          </span>
          {t("statement_memberships_title")}
        </h2>
        <ThemedSelect className="h-10 rounded-xl border bg-transparent px-3 text-sm" value={month}
          aria-label={t("spending_month")} onChange={(event) => { setSelectedMonth(event.target.value); setLimit(50); }}>
          {months.map((value) => <option key={value} value={value}>{monthName(value)}</option>)}
        </ThemedSelect>
      </div>
      <p className="text-xs text-muted-foreground">{t("statement_memberships_help")}</p>
      {currencies.map((currency) => {
        const entries = monthly.filter((payment) => payment.currency === currency);
        const total = entries.reduce((sum, payment) => sum + Math.round(payment.amount * 100), 0) / 100;
        return (
          <details key={`${month}:${currency}`} className="rounded-xl border p-3">
            <summary className="cursor-pointer text-sm font-semibold">
              {t("statement_memberships_month", { month: monthName(month), count: entries.length, total: formatCurrency(total, currency, {}) })}
            </summary>
            <ul className="mt-3 max-h-96 divide-y overflow-y-auto text-sm">
              {entries.slice(0, limit).map((payment) => (
                <li key={payment.id} className="flex items-start justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <time dateTime={payment.date}>{payment.date}</time>
                    <p className="break-words font-medium">{payment.name}</p>
                    {payment.notes && <p className="break-words whitespace-pre-line text-xs text-muted-foreground">{payment.notes}</p>}
                  </div>
                  <span className="shrink-0 tabular-nums">{formatCurrency(payment.amount, currency, {})}</span>
                </li>
              ))}
            </ul>
            {entries.length > limit && <Button variant="outline" size="sm" onClick={() => setLimit((value) => value + 50)}>{t("spending_show_more")}</Button>}
          </details>
        );
      })}
    </section>
  );
}
