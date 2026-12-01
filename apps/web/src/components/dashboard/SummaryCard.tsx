import { TrendingUp } from "lucide-react";
import type { CSSProperties } from "react";

import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export function SummaryCard({
  title,
  year,
  value,
  icon,
  loading,
  trend,
  trendUp,
  accent,
  description,
  comparison,
  valueLabel,
  details,
}: {
  title: string;
  year?: number;
  value: string;
  icon: React.ReactNode;
  loading?: boolean;
  trend?: string;
  trendUp?: boolean;
  accent: string;
  description?: string;
  comparison?: { value: string; label: string; title?: string };
  valueLabel?: string;
  details?: { label: string; value: string }[];
}) {
  return (
    <Card
      className={cn("summary-card relative min-w-0 overflow-hidden rounded-3xl border bg-card shadow-sm [container-type:inline-size]",
        details ? "h-full min-h-[130px]" : "h-[130px]")}
      style={{ "--summary-accent": accent, containerName: "summary-card" } as CSSProperties}
    >
      <CardContent className={cn("summary-card__content relative grid h-full gap-1 px-4 py-3",
        details ? "grid-rows-[2.75rem_auto_1fr]" : "grid-rows-[2.75rem_1fr_1rem]")}>
        <div className="summary-card__header flex items-center gap-3">
          <div className="summary-card-icon shrink-0 rounded-xl p-2.5 [&>svg]:h-[22px] [&>svg]:w-[22px]">
            {icon}
          </div>
          <div className="min-w-0 flex-1">
            {year !== undefined && (
              <p className="summary-card__year mb-0.5 text-xs font-semibold leading-tight text-muted-foreground dark:text-[hsl(240_5%_65%)]">
                {year}
              </p>
            )}
            <p className="summary-card__title text-xs font-medium leading-snug text-muted-foreground dark:text-[hsl(240_5%_65%)] sm:text-sm" title={title}>
              {title}
            </p>
          </div>
          {trend && (
            <span
              className={`text-sm font-bold px-2.5 py-1 flex shrink-0 items-center gap-1 rounded-full ${
                trendUp !== false ? "bg-green-500/20 text-green-600" : "bg-red-500/20 text-red-600"
              }`}
            >
              <TrendingUp className={`w-3 h-3 ${trendUp === false && "rotate-180"}`} />
              {trend}
            </span>
          )}
        </div>
        <div className="flex min-w-0 items-end">
          {loading ? (
            <div className="h-9 w-28 animate-pulse rounded-lg bg-background/60" />
          ) : comparison ? (
            <div className="grid w-full grid-cols-2 items-center gap-2">
              <p className="truncate text-[length:calc(clamp(0.875rem,8cqi,1.5rem)_+_2px)] font-extrabold leading-7 tracking-tight tabular-nums" title={comparison.title || comparison.value}>{comparison.value}</p>
              <p className="truncate text-[length:calc(clamp(0.875rem,8cqi,1.5rem)_+_2px)] font-extrabold leading-7 tracking-tight tabular-nums" title={value}>{value}</p>
            </div>
          ) : (
            <p className="truncate text-[length:calc(clamp(1rem,10cqi,1.75rem)_+_2px)] font-extrabold leading-7 tracking-tight tabular-nums" title={value}>
              {value}
            </p>
          )}
        </div>
        <div className="text-[13px] leading-4 text-muted-foreground">
          {!loading && comparison && <div className="grid grid-cols-2 gap-2">
            <p className="truncate" title={comparison.title}>{comparison.label}</p>
            <p className="truncate">{valueLabel}</p>
          </div>}
          {description && <p className="truncate" title={description}>{!loading ? description : null}</p>}
          {!loading && details && <dl className="mt-2 space-y-1.5">
            {details.map((detail) => <div key={detail.label} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
              <dt className="min-w-0 break-words">{detail.label}:</dt>
              <dd className="ml-auto max-w-full break-words text-right font-medium tabular-nums text-foreground">{detail.value}</dd>
            </div>)}
          </dl>}
        </div>
      </CardContent>
    </Card>
  );
}
