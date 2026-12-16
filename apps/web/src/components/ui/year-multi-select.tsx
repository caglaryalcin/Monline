import { ChevronDown } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function YearMultiSelect({
  years,
  selected,
  onChange,
}: {
  years: number[];
  selected: number[];
  onChange: (years: number[]) => void;
}) {
  const { t } = useTranslation();
  const selectedYears = years.filter((year) => selected.includes(year));
  const shownYears = selectedYears.slice(0, 3).join(", ");
  const more = selectedYears.length > 3 ? ` +${selectedYears.length - 3}` : "";
  const label = shownYears + more;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className="h-10 min-w-[7.5rem] justify-between gap-2 rounded-xl tabular-nums"
          aria-label={`${t("history_select_year")} · ${label}`}
        >
          {label}
          <ChevronDown className="size-4" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="monline-scroll">
        {years.map((year) => (
          <DropdownMenuCheckboxItem
            key={year}
            checked={selected.includes(year)}
            disabled={selectedYears.length === 1 && selectedYears[0] === year}
            onCheckedChange={(checked) =>
              onChange(years.filter((value) => value === year ? checked : selected.includes(value)))
            }
            onSelect={(event) => event.preventDefault()}
          >
            {year}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
