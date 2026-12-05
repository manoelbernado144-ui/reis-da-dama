import type { CurrencyCode } from '../types';

export const DEFAULT_BRL_PER_USD = 5.8;
export const DEFAULT_EUR_PER_USD = 0.92;
export const DEFAULT_GBP_PER_USD = 0.79;

export function getBrlPerCurrencyRate(currency: CurrencyCode, rateBrlPerUsd: number): number {
  const safeUsdRate = rateBrlPerUsd > 0 ? rateBrlPerUsd : DEFAULT_BRL_PER_USD;
  if (currency === 'BRL') return 1;
  if (currency === 'USD') return safeUsdRate;
  if (currency === 'EUR') return safeUsdRate / DEFAULT_EUR_PER_USD;
  if (currency === 'GBP') return safeUsdRate / DEFAULT_GBP_PER_USD;
  return 1;
}

export function getCurrencySymbol(currency: CurrencyCode): string {
  if (currency === 'USD') return 'US$';
  if (currency === 'EUR') return '€';
  if (currency === 'GBP') return '£';
  return 'R$';
}

export function getCurrencyLabel(currency: CurrencyCode): string {
  if (currency === 'USD') return 'Dólar (US$)';
  if (currency === 'EUR') return 'Euro (€)';
  if (currency === 'GBP') return 'Libra (£)';
  return 'Reais (R$)';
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
  if (currency === 'USD') return formatUsd(cents);
  if (currency === 'EUR') return formatEur(cents);
  if (currency === 'GBP') return formatGbp(cents);
  return formatBrl(cents);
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
): number {
  const rate = getBrlPerCurrencyRate(currency, rateBrlPerUsd);
  return Math.round(brlCents / rate);
}

export function currencyCentsToBrlCents(
  displayCents: number,
  currency: CurrencyCode,
  rateBrlPerUsd: number,
): number {
  const rate = getBrlPerCurrencyRate(currency, rateBrlPerUsd);
  return Math.round(displayCents * rate);
}

export function formatConvertedMoney(
  brlCents: number,
  currency: CurrencyCode,
  rateBrlPerUsd: number,
): string {
  if (currency === 'BRL') return formatBrl(brlCents);
  const convertedCents = brlCentsToCurrencyCents(brlCents, currency, rateBrlPerUsd);
  return formatNativeCurrency(convertedCents, currency);
}

export function parseMoneyInputToCents(raw: string): number {
  let cleaned = raw
    .replace(/US\$/gi, '')
    .replace(/R\$/gi, '')
    .replace(/USD/gi, '')
    .replace(/BRL/gi, '')
    .replace(/EUR/gi, '')
    .replace(/GBP/gi, '')
    .replace(/[€£$]/g, '')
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
