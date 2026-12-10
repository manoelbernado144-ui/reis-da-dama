import type { CurrencyCode } from '../types';

export const DEFAULT_BRL_PER_USD = 5.8;
export const DEFAULT_EUR_PER_USD = 0.92;
export const DEFAULT_GBP_PER_USD = 0.79;

export interface CurrencyMeta {
  code: CurrencyCode;
  symbol: string;
  label: string;
  shortName: string;
  locale: string;
  defaultPerUsd: number;
  zeroDecimal?: boolean;
  flag: string;
  countryCodes: string[];
}

export const SUPPORTED_CURRENCIES: readonly CurrencyMeta[] = [
  {
    code: 'BRL',
    symbol: 'R$',
    label: 'Real Brasileiro (R$)',
    shortName: 'BRL (R$)',
    locale: 'pt-BR',
    defaultPerUsd: DEFAULT_BRL_PER_USD,
    flag: '🇧🇷',
    countryCodes: ['BR'],
  },
  {
    code: 'USD',
    symbol: 'US$',
    label: 'US Dollar (US$)',
    shortName: 'USD (US$)',
    locale: 'en-US',
    defaultPerUsd: 1,
    flag: '🇺🇸',
    countryCodes: ['US', 'EC', 'SV', 'PA', 'PR'],
  },
  {
    code: 'EUR',
    symbol: '€',
    label: 'Euro (€)',
    shortName: 'EUR (€)',
    locale: 'de-DE',
    defaultPerUsd: DEFAULT_EUR_PER_USD,
    flag: '🇪🇺',
    countryCodes: [
      'PT', 'ES', 'FR', 'DE', 'IT', 'NL', 'BE', 'AT', 'IE', 'FI', 'GR',
      'LU', 'MT', 'CY', 'SK', 'SI', 'EE', 'LV', 'LT', 'HR',
    ],
  },
  {
    code: 'GBP',
    symbol: '£',
    label: 'British Pound (£)',
    shortName: 'GBP (£)',
    locale: 'en-GB',
    defaultPerUsd: DEFAULT_GBP_PER_USD,
    flag: '🇬🇧',
    countryCodes: ['GB', 'UK'],
  },
  {
    code: 'ARS',
    symbol: 'ARS',
    label: 'Peso Argentino (ARS)',
    shortName: 'ARS ($)',
    locale: 'es-AR',
    defaultPerUsd: 1050,
    flag: '🇦🇷',
    countryCodes: ['AR'],
  },
  {
    code: 'MXN',
    symbol: 'MX$',
    label: 'Peso Mexicano (MX$)',
    shortName: 'MXN (MX$)',
    locale: 'es-MX',
    defaultPerUsd: 20.1,
    flag: '🇲🇽',
    countryCodes: ['MX'],
  },
  {
    code: 'CAD',
    symbol: 'CA$',
    label: 'Canadian Dollar (CA$)',
    shortName: 'CAD (CA$)',
    locale: 'en-CA',
    defaultPerUsd: 1.4,
    flag: '🇨🇦',
    countryCodes: ['CA'],
  },
  {
    code: 'AUD',
    symbol: 'A$',
    label: 'Australian Dollar (A$)',
    shortName: 'AUD (A$)',
    locale: 'en-AU',
    defaultPerUsd: 1.54,
    flag: '🇦🇺',
    countryCodes: ['AU'],
  },
  {
    code: 'CLP',
    symbol: 'CLP$',
    label: 'Peso Chileno (CLP$)',
    shortName: 'CLP ($)',
    locale: 'es-CL',
    defaultPerUsd: 960,
    zeroDecimal: true,
    flag: '🇨🇱',
    countryCodes: ['CL'],
  },
  {
    code: 'COP',
    symbol: 'COP$',
    label: 'Peso Colombiano (COP$)',
    shortName: 'COP ($)',
    locale: 'es-CO',
    defaultPerUsd: 4300,
    flag: '🇨🇴',
    countryCodes: ['CO'],
  },
  {
    code: 'PEN',
    symbol: 'S/',
    label: 'Sol Peruano (S/)',
    shortName: 'PEN (S/)',
    locale: 'es-PE',
    defaultPerUsd: 3.75,
    flag: '🇵🇪',
    countryCodes: ['PE'],
  },
  {
    code: 'CHF',
    symbol: 'CHF',
    label: 'Swiss Franc (CHF)',
    shortName: 'CHF',
    locale: 'de-CH',
    defaultPerUsd: 0.88,
    flag: '🇨🇭',
    countryCodes: ['CH'],
  },
  {
    code: 'JPY',
    symbol: '¥',
    label: 'Japanese Yen (¥)',
    shortName: 'JPY (¥)',
    locale: 'ja-JP',
    defaultPerUsd: 152,
    zeroDecimal: true,
    flag: '🇯🇵',
    countryCodes: ['JP'],
  },
] as const;

const CURRENCY_META_MAP: Record<CurrencyCode, CurrencyMeta> = SUPPORTED_CURRENCIES.reduce(
  (acc, item) => {
    acc[item.code] = item;
    return acc;
  },
  {} as Record<CurrencyCode, CurrencyMeta>,
);

export const DEFAULT_USD_RATES: Record<CurrencyCode, number> = SUPPORTED_CURRENCIES.reduce(
  (acc, item) => {
    acc[item.code] = item.defaultPerUsd;
    return acc;
  },
  {} as Record<CurrencyCode, number>,
);

export function isSupportedCurrencyCode(value: unknown): value is CurrencyCode {
  if (typeof value !== 'string') return false;
  const upper = value.trim().toUpperCase();
  return Object.prototype.hasOwnProperty.call(CURRENCY_META_MAP, upper);
}

export function normalizeCurrencyCode(value: unknown, fallback: CurrencyCode = 'USD'): CurrencyCode {
  if (typeof value === 'string') {
    const upper = value.trim().toUpperCase();
    if (isSupportedCurrencyCode(upper)) return upper;
  }
  return fallback;
}

export function getCurrencyMeta(currency: CurrencyCode): CurrencyMeta {
  return CURRENCY_META_MAP[currency] ?? CURRENCY_META_MAP.BRL;
}

export function getCurrencyForCountryCode(countryCode: string | null | undefined): CurrencyCode {
  const cc = String(countryCode || '').trim().toUpperCase();
  if (!cc) return 'USD';
  for (const meta of SUPPORTED_CURRENCIES) {
    if (meta.countryCodes.includes(cc)) return meta.code;
  }
  return 'USD';
}

export function getUsdToCurrencyRate(
  currency: CurrencyCode,
  usdRates?: Partial<Record<CurrencyCode, number>> | null,
): number {
  if (currency === 'USD') return 1;
  const live = usdRates?.[currency];
  if (typeof live === 'number' && Number.isFinite(live) && live > 0) {
    return live;
  }
  return getCurrencyMeta(currency).defaultPerUsd;
}

export function getBrlPerCurrencyRate(
  currency: CurrencyCode,
  rateBrlPerUsd: number,
  usdRates?: Partial<Record<CurrencyCode, number>> | null,
): number {
  const safeUsdRate = rateBrlPerUsd > 0 ? rateBrlPerUsd : DEFAULT_BRL_PER_USD;
  if (currency === 'BRL') return 1;
  if (currency === 'USD') return safeUsdRate;
  const perUsd = getUsdToCurrencyRate(currency, usdRates);
  return safeUsdRate / perUsd;
}

export const CURRENCY_FLAG_MAP: Record<CurrencyCode, string> = SUPPORTED_CURRENCIES.reduce(
  (acc, item) => {
    acc[item.code] = item.flag;
    return acc;
  },
  {} as Record<CurrencyCode, string>,
);

export function getCurrencyFlag(currency: CurrencyCode | string | null | undefined): string {
  const code = normalizeCurrencyCode(currency, 'BRL');
  return CURRENCY_FLAG_MAP[code] ?? CURRENCY_META_MAP.BRL.flag;
}

export function getCurrencySymbol(currency: CurrencyCode): string {
  return getCurrencyMeta(currency).symbol;
}

export function getCurrencyLabel(currency: CurrencyCode): string {
  return getCurrencyMeta(currency).label;
}

export function getCurrencyShortName(currency: CurrencyCode): string {
  return getCurrencyMeta(currency).shortName;
}

export function formatBrl(cents: number): string {
  const safe = Number.isFinite(cents) ? cents : 0;
  return (safe / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatUsd(cents: number): string {
  const safe = Number.isFinite(cents) ? cents : 0;
  const formatted = (safe / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `US$ ${formatted}`;
}

export function formatEur(cents: number): string {
  const safe = Number.isFinite(cents) ? cents : 0;
  const formatted = (safe / 100).toLocaleString('de-DE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `€ ${formatted}`;
}

export function formatGbp(cents: number): string {
  const safe = Number.isFinite(cents) ? cents : 0;
  const formatted = (safe / 100).toLocaleString('en-GB', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `£ ${formatted}`;
}

export function formatNativeCurrency(cents: number, currency: CurrencyCode): string {
  if (currency === 'BRL') return formatBrl(cents);
  if (currency === 'USD') return formatUsd(cents);
  if (currency === 'EUR') return formatEur(cents);
  if (currency === 'GBP') return formatGbp(cents);

  const meta = getCurrencyMeta(currency);
  const safe = Number.isFinite(cents) ? cents : 0;
  const amount = safe / 100;
  const decimals = meta.zeroDecimal ? 0 : 2;
  const formatted = amount.toLocaleString(meta.locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${meta.symbol} ${formatted}`;
}

export function usdCentsToCurrencyCents(
  usdCents: number,
  currency: CurrencyCode,
  usdRates?: Partial<Record<CurrencyCode, number>> | null,
): number {
  const safeUsd = Number.isFinite(usdCents) ? Math.max(0, usdCents) : 0;
  if (currency === 'USD') return Math.round(safeUsd);
  const perUsd = getUsdToCurrencyRate(currency, usdRates);
  const meta = getCurrencyMeta(currency);
  const rawCents = safeUsd * perUsd;
  if (meta.zeroDecimal) {
    // Round to whole unit (100 cents) for zero-decimal currencies like JPY / CLP
    return Math.round(rawCents / 100) * 100;
  }
  return Math.round(rawCents);
}

export function brlCentsToUsdCents(brlCents: number, rateBrlPerUsd: number): number {
  const safeRate = rateBrlPerUsd > 0 ? rateBrlPerUsd : DEFAULT_BRL_PER_USD;
  return Math.round(brlCents / safeRate);
}

export function usdCentsToBrlCents(usdCents: number, rateBrlPerUsd: number): number {
  const safeRate = rateBrlPerUsd > 0 ? rateBrlPerUsd : DEFAULT_BRL_PER_USD;
  return Math.round(usdCents * safeRate);
}

export function brlCentsToCurrencyCents(
  brlCents: number,
  currency: CurrencyCode,
  rateBrlPerUsd: number,
  usdRates?: Partial<Record<CurrencyCode, number>> | null,
): number {
  if (currency === 'BRL') return Math.round(brlCents);
  const rate = getBrlPerCurrencyRate(currency, rateBrlPerUsd, usdRates);
  const rawCents = brlCents / rate;
  const meta = getCurrencyMeta(currency);
  if (meta.zeroDecimal) {
    return Math.round(rawCents / 100) * 100;
  }
  return Math.round(rawCents);
}

export function currencyCentsToBrlCents(
  displayCents: number,
  currency: CurrencyCode,
  rateBrlPerUsd: number,
  usdRates?: Partial<Record<CurrencyCode, number>> | null,
): number {
  if (currency === 'BRL') return Math.round(displayCents);
  const rate = getBrlPerCurrencyRate(currency, rateBrlPerUsd, usdRates);
  return Math.round(displayCents * rate);
}

export function formatConvertedMoney(
  brlCents: number,
  currency: CurrencyCode,
  rateBrlPerUsd: number,
  usdRates?: Partial<Record<CurrencyCode, number>> | null,
): string {
  if (currency === 'BRL') return formatBrl(brlCents);
  const convertedCents = brlCentsToCurrencyCents(brlCents, currency, rateBrlPerUsd, usdRates);
  return formatNativeCurrency(convertedCents, currency);
}

export function parseMoneyInputToCents(raw: string): number {
  let cleaned = raw
    .replace(/US\$/gi, '')
    .replace(/MX\$/gi, '')
    .replace(/CA\$/gi, '')
    .replace(/CLP\$/gi, '')
    .replace(/COP\$/gi, '')
    .replace(/A\$/gi, '')
    .replace(/R\$/gi, '')
    .replace(/S\//gi, '')
    .replace(/\b(USD|BRL|EUR|GBP|ARS|MXN|CAD|AUD|CLP|COP|PEN|CHF|JPY)\b/gi, '')
    .replace(/[€£¥$]/g, '')
    .replace(/\s+/g, '');

  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');

  if (lastComma !== -1 && lastDot !== -1) {
    if (lastComma > lastDot) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (lastComma !== -1) {
    const afterComma = cleaned.slice(lastComma + 1);
    if (afterComma.length <= 2) {
      cleaned = cleaned.replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (lastDot !== -1) {
    const afterDot = cleaned.slice(lastDot + 1);
    if (afterDot.length > 2) {
      cleaned = cleaned.replace(/\./g, '');
    }
  }

  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num * 100);
}

export function parseBrlToCents(raw: string): number {
  return parseMoneyInputToCents(raw);
}
