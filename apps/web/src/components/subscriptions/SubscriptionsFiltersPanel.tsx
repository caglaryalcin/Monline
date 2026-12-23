import { Filter } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { SubscriptionFiltersState } from "@/components/subscriptions/subscriptionsPage.types";
import { categoryLabel } from "@/lib/categoryLabel";
import { cn } from "@/lib/utils";
import type { Category } from "@/types";

interface FilterOption {
  id: string;
  name: string;
}

interface SubscriptionsFiltersPanelProps {
  categories: Category[];
  members?: FilterOption[];
  payments?: FilterOption[];
  paymentLabel?: string;
  filters: SubscriptionFiltersState;
  onChange: (filters: SubscriptionFiltersState) => void;
}

export function SubscriptionsFiltersPanel({
  categories,
  members = [],
  payments = [],
  paymentLabel,
  filters,
  onChange,
}: SubscriptionsFiltersPanelProps) {
  const { t } = useTranslation();

  const setStateFilter = (state: SubscriptionFiltersState["state"]) => {
    onChange({ ...filters, state });
  };

  const toggleFilter = (key: "categories" | "members" | "payments", id: string) => {
    const selected = filters[key];
    onChange({
      ...filters,
      [key]: selected.includes(id) ? selected.filter((value) => value !== id) : [...selected, id],
    });
  };

  const groups = [
    {
      key: "categories",
      label: t("category"),
      options: categories.map((category) => ({ ...category, name: categoryLabel(category, t) })),
    },
    { key: "members", label: t("payer"), options: members },
    { key: "payments", label: paymentLabel ?? t("payment_method"), options: payments },
  ] as const;

  return (
    <div className="animate-in slide-in-from-top-2 space-y-5 rounded-2xl border bg-card/40 p-5 shadow-sm fade-in backdrop-blur-md">
      <div className="space-y-3">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold uppercase tracking-wider text-foreground/80">
          <Filter className="h-3.5 w-3.5" />
          {t("state")}
        </h3>
        <div className="flex flex-wrap gap-2">
          {(["all", "active", "inactive"] as const).map((state) => (
            <button
              key={state}
              type="button"
              aria-pressed={filters.state === state}
              onClick={() => setStateFilter(state)}
              className={cn(
                "rounded-xl border px-4 py-1.5 text-sm font-medium transition-all duration-200",
                filters.state === state
                  ? "border-primary bg-primary text-primary-foreground shadow-sm ring-2 ring-primary/20"
                  : "border-transparent bg-background/50 text-muted-foreground",
              )}
            >
              {t(state === "all" ? "all" : state === "active" ? "active" : "inactive_label")}
            </button>
          ))}
        </div>
      </div>

      {groups.filter(({ options }) => options.length > 0).map(({ key, label, options }) => (
        <div key={key} role="group" aria-label={label} className="space-y-3 border-t border-border/50 pt-2">
          <h3 className="text-sm font-semibold uppercase tracking-wider text-foreground/80">
            {label}
          </h3>
          <div className="flex flex-wrap gap-2">
            {options.map(({ id, name }) => (
              <button
                key={id}
                type="button"
                aria-pressed={filters[key].includes(id)}
                onClick={() => toggleFilter(key, id)}
                className={cn(
                  "rounded-xl border px-4 py-1.5 text-sm font-medium transition-all duration-200",
                  filters[key].includes(id)
                    ? "border-primary bg-primary text-primary-foreground shadow-sm ring-2 ring-primary/20"
                    : "border-transparent bg-background/50 text-muted-foreground",
                )}
              >
                {name}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
