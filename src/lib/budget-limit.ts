import { parseQuickAmount } from './utils';

/**
 * Monthly budget-limit helpers for the /budget page.
 *
 * A limit only means something per salary period, so the suggestion is the
 * average spend across the N most recent periods (absent categories count as 0
 * — a category that skipped two months then blew up is not "3x its average").
 * Pure functions so the maths can be unit-tested without a DOM.
 */

export interface SuggestionInput {
  date: string;
  category_totals?: Record<string, number>;
}

export interface LimitSuggestion {
  /** Rounded monthly suggestion, or null when there is nothing to base it on. */
  amount: number | null;
  /** How many recent periods contributed to the average. */
  periods: number;
  /** Raw (unrounded) mean, useful for copy like "avg IDR 412.300". */
  average: number;
}

const SUGGESTION_ROUNDING = 10_000;

/**
 * Average spend for one category over the `periods` most recent periods.
 * Returns amount=null when every sampled period spent 0 (no basis to suggest).
 */
export function suggestLimit(
  categoryName: string,
  summaries: SuggestionInput[],
  periods = 3,
): LimitSuggestion {
  const sorted = [...summaries].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
  );
  const sample = sorted.slice(0, Math.max(1, periods));
  if (sample.length === 0) return { amount: null, periods: 0, average: 0 };

  const total = sample.reduce(
    (sum, s) => sum + Number(s.category_totals?.[categoryName] ?? 0),
    0,
  );
  const average = total / sample.length;
  if (!Number.isFinite(average) || average <= 0) {
    return { amount: null, periods: sample.length, average: 0 };
  }
  // Round UP: a limit rounded down would be born already over budget.
  const rounded = Math.ceil(average / SUGGESTION_ROUNDING) * SUGGESTION_ROUNDING;
  return { amount: rounded, periods: sample.length, average };
}

export type LimitParseResult =
  | { ok: true; limit: number }
  | { ok: false; error: string };

/**
 * Parse the limit field: accepts quick syntax ("1,5jt", "750rb", "2.500.000"),
 * plain digits, or an empty string (= clear the limit back to 0).
 */
export function parseLimitInput(raw: string): LimitParseResult {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, limit: 0 };
  // Quick syntax rejects plain "0" (treats non-positive as null), so allow it
  // explicitly — clearing via "0" is a natural thing to type.
  if (/^0+$/.test(trimmed.replace(/[.,\s]/g, ''))) return { ok: true, limit: 0 };
  const parsed = parseQuickAmount(trimmed);
  if (parsed === null) {
    return { ok: false, error: 'Nominal tidak valid. Contoh: 1,5jt atau 1500000' };
  }
  if (parsed > 100_000_000_000) {
    return { ok: false, error: 'Nominal terlalu besar' };
  }
  return { ok: true, limit: Math.round(parsed) };
}
