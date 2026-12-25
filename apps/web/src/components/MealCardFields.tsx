import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { type FinanceRow, financeRowTag } from "@/lib/finance";

export function MealCardFields({
  row,
  rows,
  fromExpense = row?.kind === "expense",
}: {
  row?: FinanceRow;
  rows: FinanceRow[];
  fromExpense?: boolean;
}) {
  const { t } = useTranslation();
  const incomes = rows.filter((item) => !item.is_deleted && item.kind === "income");
  const linked = fromExpense
    ? row && incomes.find((item) => item.meal_card_expense === row.id)?.id
    : row?.meal_card_expense;
  const [enabled, setEnabled] = useState(!!linked);
  const kind = fromExpense ? "income" : "expense";
  const taken = new Set(incomes.map((item) => item.meal_card_expense).filter(Boolean));
  const candidates = rows
    .filter((item) => item.kind === kind && item.id !== row?.id && !item.is_deleted)
    .map((item, index) => ({ item, position: index + 1 }))
    .filter(({ item }) => !item.is_auto_carryover &&
      (item.id === linked || (fromExpense ? !item.meal_card_expense : !taken.has(item.id))));
  const tagged = candidates.filter(({ item }) => item.is_meal_card);
  const untagged = candidates.filter(
    ({ item }) => !financeRowTag(item) && !item.source_subscription && !item.payment_card,
  );
  const [selected, setSelected] = useState(
    linked || (tagged.length === 1 ? tagged[0].item.id : tagged.length || untagged.length ? "" : "new"),
  );
  const creating = selected === "new";
  const tagging = untagged.some(({ item }) => item.id === selected);
  const options = (items: typeof candidates) =>
    items.map(({ item, position }) => (
      <option key={item.id} value={item.id}>
        {position}. {item.name}
        {item.notes ? " · " + item.notes.slice(0, 50) : ""}
      </option>
    ));
  return (
    <div className="space-y-3 rounded-lg border p-3">
      {fromExpense && <input type="hidden" name="expected_meal_card_income" value={linked || ""} />}
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor="meal-card-auto" className="leading-5">
          {t("finance_meal_card_auto")}
        </Label>
        <Switch id="meal-card-auto" checked={enabled} onCheckedChange={setEnabled} />
      </div>
      {enabled && (
        <div className="space-y-2">
          <Label htmlFor={`meal-card-${kind}`}>
            {t(fromExpense ? "finance_meal_card_income" : "finance_meal_card_expense")}
          </Label>
          <select
            id={`meal-card-${kind}`}
            name={creating ? undefined : `meal_card_${kind}`}
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            required
            value={selected}
            onChange={(event) => setSelected(event.target.value)}
          >
            <option value="">{t(fromExpense ? "finance_meal_card_select_income" : "finance_meal_card_select")}</option>
            <option value="new">{t(fromExpense ? "finance_meal_card_new_income" : "finance_meal_card_new")}</option>
            {!!tagged.length && (
              <optgroup label={t("finance_meal_card")}>{options(tagged)}</optgroup>
            )}
            {!!untagged.length && (
              <optgroup label={t("finance_meal_card_untagged")}>{options(untagged)}</optgroup>
            )}
          </select>
          {creating && (
            <div className="space-y-1.5">
              <Label htmlFor="meal-card-name">{t(fromExpense ? "finance_income_name" : "finance_expense_name")}</Label>
              <Input
                id="meal-card-name"
                name={`new_meal_card_${kind}`}
                required
                pattern=".*\S.*"
                maxLength={160}
                defaultValue={row?.name || t("finance_meal_card")}
              />
            </div>
          )}
          {tagging && (
            <p className="text-xs text-muted-foreground">
              <input type="hidden" name={`tag_meal_card_${kind}`} value="1" />
              {t("finance_meal_card_tag_help")}
            </p>
          )}
        </div>
      )}
      <p className="text-xs leading-relaxed text-muted-foreground">
        {t(enabled ? "finance_meal_card_help" : "finance_meal_card_setup")}
      </p>
    </div>
  );
}
