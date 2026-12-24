import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";

interface FilterGroup {
  label: string;
  options: { id: string; name: string }[];
  selected: string[];
  onChange: (ids: string[]) => void;
}

export function StatisticsPaymentFilters({ groups }: { groups: FilterGroup[] }) {
  const { t } = useTranslation();
  const available = groups.filter(({ options }) => options.length > 0);
  if (!available.length) return null;

  return (
    <div className="space-y-3 rounded-2xl border bg-card p-4">
      {available.map(({ label, options, selected, onChange }) => (
        <div key={label} role="group" aria-label={label} className="space-y-2">
          <p className="text-sm font-medium text-foreground">{label}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant={selected.length ? "outline" : "default"}
              size="sm"
              aria-pressed={!selected.length}
              onClick={() => onChange([])}
            >
              {t("all")}
            </Button>
            {options.map(({ id, name }) => (
              <Button
                key={id}
                type="button"
                variant={selected.includes(id) ? "default" : "outline"}
                size="sm"
                aria-pressed={selected.includes(id)}
                onClick={() =>
                  onChange(
                    selected.includes(id) ? selected.filter((value) => value !== id) : [...selected, id],
                  )
                }
              >
                {name}
              </Button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
