import { useId } from "react";
import { useTranslation } from "react-i18next";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { isValidISODate } from "@/lib/dateInput";
import {
  ELECTRICITY_TIERS,
  type ElectricityTier,
  type ElectricityTierKey,
  type ElectricityTiers,
  type UtilityBillDetails,
  type UtilityBillKind,
} from "@/services/utilityBills";

const tierFields = [
  { field: "usage", label: "utility_bill_usage", decimals: 6, max: 1e9 },
  { field: "rate", label: "utility_bill_tier_price", decimals: 8, max: 1e9 },
  { field: "amount", label: "utility_bill_tier_amount", decimals: 4, max: 1e12 },
] as const;

export interface UtilityBillDraftValues {
  month: string;
  usage: string;
  amount: string;
  currency: string;
  waterUnitPrice: string;
  gasUnitPrice: string;
  gasEnergyKwh: string;
  tiers: Record<ElectricityTierKey, Record<keyof ElectricityTier, string>>;
}

interface BillFieldIssue {
  field:
    | "month"
    | "usage"
    | "amount"
    | "currency"
    | "rate"
    | "waterUnitPrice"
    | "gasUnitPrice"
    | "gasEnergyKwh";
  label: string;
  tier?: ElectricityTierKey;
}

export function draftBillValues(values: Partial<UtilityBillDetails> = {}): UtilityBillDraftValues {
  const tierDraft = (tier?: ElectricityTier) => ({
    usage: tier ? String(tier.usage) : "",
    rate: tier ? String(tier.rate) : "",
    amount: tier ? String(tier.amount) : "",
  });
  return {
    month: values.month ?? "",
    usage: values.usage === undefined ? "" : String(values.usage),
    amount: values.amount === undefined ? "" : String(values.amount),
    currency: values.currency ?? "TRY",
    waterUnitPrice: values.water_unit_price == null ? "" : String(values.water_unit_price),
    gasUnitPrice: values.gas_unit_price == null ? "" : String(values.gas_unit_price),
    gasEnergyKwh: values.gas_energy_kwh == null ? "" : String(values.gas_energy_kwh),
    tiers: {
      low: tierDraft(values.electricity_tiers?.low),
      high: tierDraft(values.electricity_tiers?.high),
    },
  };
}

function validNumber(raw: string, max: number, decimals: number) {
  const value = Number(raw);
  return (
    !!raw &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= max &&
    value === Number(value.toFixed(decimals))
  );
}

export function readBillValues(
  draft: UtilityBillDraftValues,
  kind: UtilityBillKind | "",
): { details?: UtilityBillDetails; fields: BillFieldIssue[] } {
  const { month, usage, amount, currency, waterUnitPrice, gasUnitPrice, gasEnergyKwh } = draft;
  const fields: BillFieldIssue[] = [];
  if (!isValidISODate(`${month}-01`) || month < "1970-01" || month > "2200-12") {
    fields.push({ field: "month", label: "utility_bill_invoice_month" });
  }
  if (!validNumber(usage, 1e9, 6)) fields.push({ field: "usage", label: "utility_bill_usage" });
  if (!validNumber(amount, 1e12, 4)) {
    fields.push({ field: "amount", label: "utility_bill_period_amount" });
  }
  if (!/^[A-Z]{3}$/.test(currency)) fields.push({ field: "currency", label: "currency" });
  if (kind === "water" && waterUnitPrice && !validNumber(waterUnitPrice, 1e9, 8)) {
    fields.push({ field: "waterUnitPrice", label: "utility_bill_water_unit_price" });
  }
  if (kind === "gas" && gasUnitPrice && !validNumber(gasUnitPrice, 1e9, 8)) {
    fields.push({ field: "gasUnitPrice", label: "utility_bill_gas_unit_price" });
  }
  if (kind === "gas" && gasEnergyKwh && !validNumber(gasEnergyKwh, 1e9, 6)) {
    fields.push({ field: "gasEnergyKwh", label: "utility_bill_gas_energy" });
  }

  const tiers: ElectricityTiers = {};
  if (kind === "electricity") {
    for (const key of ELECTRICITY_TIERS) {
      const tier = draft.tiers[key];
      if (!Object.values(tier).some(Boolean)) continue;
      for (const { field, label, max, decimals } of tierFields) {
        if (!validNumber(tier[field], max, decimals)) fields.push({ field, label, tier: key });
      }
      tiers[key] = {
        usage: Number(tier.usage),
        rate: Number(tier.rate),
        amount: Number(tier.amount),
      };
    }
  }

  if (fields.length) return { fields };
  return {
    fields,
    details: {
      month,
      usage: Number(usage),
      amount: Number(amount),
      currency,
      water_unit_price: kind === "water" && waterUnitPrice ? Number(waterUnitPrice) : null,
      gas_unit_price: kind === "gas" && gasUnitPrice ? Number(gasUnitPrice) : null,
      gas_energy_kwh: kind === "gas" && gasEnergyKwh ? Number(gasEnergyKwh) : null,
      electricity_tiers: Object.keys(tiers).length ? tiers : null,
    },
  };
}

export function UtilityBillAmountFields({
  values,
  kind,
  invalidFields,
  onChange,
}: {
  values: UtilityBillDraftValues;
  kind: UtilityBillKind | "";
  invalidFields: BillFieldIssue[];
  onChange: (values: UtilityBillDraftValues) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const unit = kind === "electricity" ? "kWh" : kind ? "m³" : "";
  const tariffField = kind === "water" ? "waterUnitPrice" : kind === "gas" ? "gasUnitPrice" : null;
  const invalid = (field: BillFieldIssue["field"], tier?: ElectricityTierKey) =>
    invalidFields.some((issue) => issue.field === field && issue.tier === tier);
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-2">
        <Label htmlFor={`${id}-month`}>{t("utility_bill_invoice_month")}</Label>
        <Input
          id={`${id}-month`}
          required
          aria-invalid={invalid("month")}
          type="month"
          min="1970-01"
          max="2200-12"
          value={values.month}
          onChange={(event) => onChange({ ...values, month: event.target.value })}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${id}-usage`}>
          {t("utility_bill_usage")}
          {unit ? ` (${unit})` : ""}
        </Label>
        <Input
          id={`${id}-usage`}
          required
          aria-invalid={invalid("usage")}
          type="number"
          min="0"
          max="1000000000"
          step="0.000001"
          value={values.usage}
          onChange={(event) => onChange({ ...values, usage: event.target.value })}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${id}-amount`}>{t("utility_bill_period_amount")}</Label>
        <Input
          id={`${id}-amount`}
          required
          aria-invalid={invalid("amount")}
          type="number"
          min="0"
          max="1000000000000"
          step="0.0001"
          value={values.amount}
          onChange={(event) => onChange({ ...values, amount: event.target.value })}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${id}-currency`}>{t("currency")}</Label>
        <Input
          id={`${id}-currency`}
          required
          aria-invalid={invalid("currency")}
          value={values.currency}
          maxLength={3}
          onChange={(event) => onChange({ ...values, currency: event.target.value.toUpperCase() })}
        />
      </div>
      {tariffField && (
        <div className="space-y-2">
          <Label htmlFor={`${id}-${tariffField}`}>
            {t(kind === "water" ? "utility_bill_water_unit_price" : "utility_bill_gas_unit_price")}{" "}
            ({values.currency}/{kind === "gas" ? "kWh" : "m³"})
          </Label>
          <Input
            id={`${id}-${tariffField}`}
            type="number"
            aria-invalid={invalid(tariffField)}
            min="0"
            max="1000000000"
            step="0.00000001"
            value={values[tariffField]}
            onChange={(event) => onChange({ ...values, [tariffField]: event.target.value })}
          />
        </div>
      )}
      {kind === "gas" && (
        <div className="space-y-2">
          <Label htmlFor={`${id}-gas-energy`}>{t("utility_bill_gas_energy")}</Label>
          <Input
            id={`${id}-gas-energy`}
            type="number"
            aria-invalid={invalid("gasEnergyKwh")}
            min="0"
            max="1000000000"
            step="0.000001"
            value={values.gasEnergyKwh}
            onChange={(event) => onChange({ ...values, gasEnergyKwh: event.target.value })}
          />
        </div>
      )}
      {kind === "electricity" && (
        <div className="space-y-3 sm:col-span-2">
          {ELECTRICITY_TIERS.map((key) => (
            <fieldset
              key={key}
              className="grid grid-cols-1 gap-3 rounded-xl border px-3 pb-3 sm:grid-cols-3"
            >
              <legend className="px-1 text-sm font-medium">{t(`utility_bill_tier_${key}`)}</legend>
              {tierFields.map(({ field, label, max, decimals }) => (
                <div key={field} className="space-y-1.5">
                  <Label htmlFor={`${id}-${key}-${field}`} className="text-xs">
                    {t(label)}
                    {field === "usage"
                      ? " (kWh)"
                      : field === "rate"
                        ? ` (${values.currency}/kWh)`
                        : ""}
                  </Label>
                  <Input
                    id={`${id}-${key}-${field}`}
                    type="number"
                    aria-invalid={invalid(field, key)}
                    min="0"
                    max={max}
                    step={10 ** -decimals}
                    value={values.tiers[key][field]}
                    onChange={(event) =>
                      onChange({
                        ...values,
                        tiers: {
                          ...values.tiers,
                          [key]: { ...values.tiers[key], [field]: event.target.value },
                        },
                      })
                    }
                  />
                </div>
              ))}
            </fieldset>
          ))}
        </div>
      )}
    </div>
  );
}
