export function resolveLocale(
  language: { resolvedLanguage?: string; language?: string } | undefined,
  fallback = "en",
) {
  return (language?.resolvedLanguage || language?.language || fallback).replace(/_/g, "-");
}

export function resolveDateLocale(
  language: { resolvedLanguage?: string; language?: string } | undefined,
  country?: string,
) {
  const locale = resolveLocale(language);
  return country && /^[a-z]{2}$/i.test(country)
    ? new Intl.Locale(locale, { region: country.toUpperCase() }).toString()
    : locale;
}
