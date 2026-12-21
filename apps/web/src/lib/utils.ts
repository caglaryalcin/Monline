import { type ClassValue, clsx } from "clsx";
import i18n from "i18next";
import { twMerge } from "tailwind-merge";

import { numberFormatter, resolveNumberLocale } from "@/lib/numberFormat";
import { automaticLogoUrls } from "@/lib/subscriptionLogo";
import { subscriptionsService } from "@/services/subscriptions";
import type { Currency, Subscription } from "@/types";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function toMainCurrency(price: number, cur: Currency | undefined): number {
  if (!cur || !cur.rate || cur.is_main) return price;
  return price / cur.rate;
}

export function getLogoUrl(sub: Subscription): string | null {
  return subscriptionsService.logoUrl(sub) ?? automaticLogoUrls(sub)[0] ?? null;
}

export const EVENT_COLORS = [
  "bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30",
  "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30",
  "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30",
  "bg-purple-500/15 text-purple-700 dark:text-purple-400 border-purple-500/30",
  "bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30",
  "bg-cyan-500/15 text-cyan-700 dark:text-cyan-400 border-cyan-500/30",
  "bg-orange-500/15 text-orange-700 dark:text-orange-400 border-orange-500/30",
  "bg-pink-500/15 text-pink-700 dark:text-pink-400 border-pink-500/30",
  "bg-indigo-500/15 text-indigo-700 dark:text-indigo-400 border-indigo-500/30",
  "bg-teal-500/15 text-teal-700 dark:text-teal-400 border-teal-500/30",
];

export function getColorForSub(sub: Subscription, index: number): string {
  const hash = sub.id.split("").reduce((a, c) => a + c.charCodeAt(0), 0);
  return EVENT_COLORS[(hash + index) % EVENT_COLORS.length];
}

export interface PriceFormatOptions {
  currencyCode?: string;
  locale?: string;
  showCurrencyCode?: boolean;
  fractionDigits?: number;
  useGrouping?: boolean;
}

export function getCurrencyFractionDigits(currencyCode?: string): number {
  if (!currencyCode) return 2;

  try {
    return (
      new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: currencyCode.toUpperCase(),
      }).resolvedOptions().maximumFractionDigits ?? 2
    );
  } catch {
    return 2;
  }
}

export function formatPrice(
  price: number,
  symbol: string | undefined,
  options: PriceFormatOptions | string = {},
): string {
  const opts = typeof options === "string" ? {} : options;
  const locale = typeof options === "string" ? options : (options.locale ?? resolveNumberLocale());
  const code = opts.currencyCode?.trim().toUpperCase();
  const fractionDigits = opts.fractionDigits ?? getCurrencyFractionDigits(code);

  let amount: string;
  try {
    amount = numberFormatter(
      {
        minimumFractionDigits: fractionDigits,
        maximumFractionDigits: fractionDigits,
        useGrouping: opts.useGrouping,
      },
      locale,
    ).format(price);
  } catch {
    amount = price.toFixed(fractionDigits);
  }

  const displaySymbol = symbol?.trim() || currencySymbol(code, locale);
  return opts.showCurrencyCode && code
    ? `${displaySymbol}${amount} ${code}`
    : `${amount}${displaySymbol}`;
}

function currencySymbol(code: string | undefined, locale: string): string {
  if (!code) return "";
  try {
    return (
      numberFormatter({ style: "currency", currency: code, currencyDisplay: "narrowSymbol" }, locale)
        .formatToParts(0)
        .find((part) => part.type === "currency")?.value ?? ""
    );
  } catch {
    return "";
  }
}

export function toMonthly(price: number, cycleName: string, frequency: number): number {
  const f = frequency || 1;
  switch (cycleName) {
    case "Daily":
      return (price / f) * 30.44;
    case "Weekly":
      return (price / f) * (52 / 12);
    case "Monthly":
    case "Last-Weekday":
      return price / f;
    case "Quarterly":
      return price / (f * 3);
    case "Half-Yearly":
      return price / (f * 6);
    case "Yearly":
      return price / (f * 12);
    case "One-Time":
      return 0;
    default:
      return price;
  }
}

export function formatDate(dateStr: string, locale = i18n.resolvedLanguage ?? "en-US"): string {
  if (!dateStr) return "";
  try {
    return new Intl.DateTimeFormat(locale, {
      year: "numeric",
      month: "short",
      day: "numeric",
    }).format(parseLocalDate(dateStr));
  } catch {
    return dateStr;
  }
}

function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function sanitizeHref(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return url;
    }
  } catch {
  }
  return null;
}

export function sanitizeImageSrc(src: string | null | undefined): string | null {
  if (!src) return null;
  try {
    const parsed = new URL(src, window.location.origin);
    if (["http:", "https:", "blob:"].includes(parsed.protocol)) {
      return parsed.href;
    }
  } catch {
  }
  return null;
}

export function daysUntil(dateStr: string): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = parseLocalDate(dateStr);
  return Math.ceil((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export function subscriptionProgress(startDate: string, nextPayment: string): number {
  if (!startDate || !nextPayment) return 0;
  const start = parseLocalDate(startDate).getTime();
  const end = parseLocalDate(nextPayment).getTime();
  const now = Date.now();
  if (end <= start) return 100;
  return Math.min(100, Math.max(0, ((now - start) / (end - start)) * 100));
}
