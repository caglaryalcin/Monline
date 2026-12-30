import { Fragment, type ReactNode } from "react";

import { SubscriptionLogo } from "@/components/SubscriptionLogo";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

import { SubscriptionSourceBadge } from "./SubscriptionSourceBadge";

export function InstallmentCard({ name, source, fromStatement, details, actions }: {
  name: string;
  source: string;
  fromStatement?: boolean;
  details: { label: string; value: ReactNode; highlight?: boolean }[];
  actions?: ReactNode;
}) {
  return (
    <article className="flex min-w-0 flex-col gap-4 rounded-2xl border p-4 [overflow-wrap:anywhere]">
      <div className="flex gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border bg-white p-1">
          <SubscriptionLogo sub={{ name, url: "" }} className="h-full w-full object-contain" />
        </span>
        <div className="min-w-0">
          <h3 className="line-clamp-2 font-semibold" title={name}>{name}</h3>
          {fromStatement ? <SubscriptionSourceBadge source="statement" label={source} /> :
            <Badge variant="outline" className="mt-1 max-w-full whitespace-normal text-xs">{source}</Badge>}
        </div>
      </div>
      <dl className="grid grid-cols-[minmax(0,1fr)_fit-content(58%)] gap-2 text-sm">
        {details.map(({ label, value, highlight }) => (
          <Fragment key={label}>
            <dt>{label}</dt>
            <dd className="text-right tabular-nums"><span className={cn(highlight && "amount-marker-highlight")}>{value}</span></dd>
          </Fragment>
        ))}
      </dl>
      {actions && <div className="mt-auto flex flex-wrap gap-2 border-t pt-3">{actions}</div>}
    </article>
  );
}
