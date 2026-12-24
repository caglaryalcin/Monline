import { Filter } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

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

  const hasSelection = available.some(({ selected }) => selected.length > 0);

  return (
    <div className="flex justify-end">
      <Popover>
        <PopoverTrigger asChild>
          <Button
            type="button"
            size="icon"
            variant={hasSelection ? "default" : "outline"}
            className="rounded-xl data-[state=open]:ring-2 data-[state=open]:ring-ring/30"
            aria-label={t("filter")}
            title={t("filter")}
          >
            <Filter aria-hidden="true" className="h-4 w-4" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          sideOffset={8}
          collisionPadding={12}
          aria-label={t("filter")}
          className="w-96 max-w-[var(--radix-popover-content-available-width)] max-h-[var(--radix-popover-content-available-height)] space-y-4 overflow-y-auto p-4"
        >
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
        </PopoverContent>
      </Popover>
    </div>
  );
}
