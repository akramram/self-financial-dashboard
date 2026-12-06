import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatIdr(n: number | undefined | null): string {
  if (n == null) return 'IDR 0';
  return 'IDR ' + Math.round(n).toLocaleString('id-ID');
}

export function formatNumber(n: number | undefined | null): string {
  if (n == null) return '0';
  return Math.round(n).toLocaleString('id-ID');
}

/**
 * Parse quick amount syntax used in Quick Add: "25rb", "1,5jt", "30k", "2.5m",
 * "1.500.000", "25000". Returns the rupiah value, or null when unparseable.
 * ponytail: no parentheses/negative math — expenses are always positive here.
 */
export function parseQuickAmount(raw: string): number | null {
  const s = raw.trim().toLowerCase().replace(/\s+/g, '');
  if (!s) return null;
  const m = s.match(/^([\d.,]+)(jt|juta|m|rb|ribu|k)?$/);
  if (!m) return null;
  const numPart = m[1];
  const suffix = m[2];
  let n: number;
  if (suffix) {
    // With a suffix, '.'/',' act as decimal separators: "1,5jt" / "1.5m"
    n = Number(numPart.replace(/,/g, '.'));
  } else if (/^\d{1,3}(\.\d{3})+$/.test(numPart)) {
    // Indonesian thousands grouping without suffix: "1.500.000"
    n = Number(numPart.replace(/\./g, ''));
  } else {
    // Plain number; allow comma as decimal ("12,5" → 12.5)
    n = Number(numPart.replace(/,/g, '.'));
  }
  if (!Number.isFinite(n) || n <= 0) return null;
  switch (suffix) {
    case 'jt': case 'juta': case 'm': return Math.round(n * 1_000_000);
    case 'rb': case 'ribu': case 'k': return Math.round(n * 1_000);
    default: return Math.round(n);
  }
}

/**
 * Smart single-line title parsing for Quick Add: "Kopi 25rb kemarin" →
 * { title: "Kopi", amount: 25000, date: <yesterday ISO> }. Detects the same
 * quick-amount tokens as parseQuickAmount plus relative day words
 * (kemarin/yesterday/hari ini/today). Returns amount/date = null when absent.
 * Opt-in UX: callers show a suggestion chip, the raw title is never mutated
 * without the user tapping apply.
 * ponytail: relative words only (no "senin lalu" / "2 hari lalu"); add when
 * real usage shows demand.
 */
export interface SmartTitleParse {
  title: string;
  amount: number | null;
  /** YYYY-MM-DD (local) when a relative day word matched, else null. */
  date: string | null;
  /** Which relative word matched, for the chip label ("kemarin"). */
  dateWord: string | null;
}

export function parseSmartTitle(raw: string, today: Date = new Date()): SmartTitleParse {
  let text = raw;
  let amount: number | null = null;
  let date: string | null = null;
  let dateWord: string | null = null;

  const m = text.match(/([\d.,]+\s*(?:jt|juta|rb|ribu|k|m)\b|[\d.,]{4,})/i);
  if (m) {
    const parsed = parseQuickAmount(m[1].replace(/\s+/g, ''));
    if (parsed != null) {
      amount = parsed;
      text = text.replace(m[0], ' ');
    }
  }

  const dm = text.match(/\b(kemarin|yesterday|hari ini|today)\b/i);
  if (dm) {
    dateWord = dm[1].toLowerCase();
    const d = new Date(today);
    if (dateWord === 'kemarin' || dateWord === 'yesterday') d.setDate(d.getDate() - 1);
    date = d.toLocaleDateString('en-CA');
    text = text.replace(dm[0], ' ');
  }

  let title = text.replace(/\s+/g, ' ').replace(/[\s\-–—,·]+$/, '').replace(/^[\s\-–—,·]+/, '').trim();
  // Never strip the amount token if nothing would remain ("25rb" alone).
  if (!title && raw.trim()) title = raw.trim();
  return { title, amount, date, dateWord };
}

/**
 * Returns the current active billing period based on the 21st-of-month kickoff rule.
 * Each period runs from the 21st of a month to the 20th of the next month.
 * The period is named after the month it ends in (the 20th).
 * If today is >= 21 → next calendar month.
 * If today is < 21  → current calendar month.
 *
 * Returns the month string for use with getPeriodByMonth() on the server,
 * or for display purposes on the client.
 */
export function getActivePeriod(): { month: string; year: number } {
  const now = new Date();
  const day = now.getDate();
  if (day >= 21) {
    // New period started today — it ends next month
    const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    return {
      month: next.toLocaleDateString('en-US', { month: 'long' }),
      year: next.getFullYear(),
    };
  }
  return {
    month: now.toLocaleDateString('en-US', { month: 'long' }),
    year: now.getFullYear(),
  };
}

/**
 * Formats the active period as "Month Year" string (e.g., "June 2026").
 * Client-side compatible (no DB call).
 */
export function getActivePeriodMonth(): string {
  const { month, year } = getActivePeriod();
  return `${month} ${year}`;
}

/**
 * Salary period that contains an arbitrary YYYY-MM-DD date.
 * Same 21st→20th convention as getActivePeriod(), but for a given day
 * instead of today. Returns null for unparseable input.
 * Used by Quick Add to place a transaction on a specific calendar day.
 */
export function periodForDate(dateStr: string): { month: string; year: number } | null {
  const d = new Date(`${dateStr}T12:00:00`);
  if (isNaN(d.getTime())) return null;
  const day = d.getDate();
  if (day >= 21) {
    // Second half of the period → period is named after next month
    const next = new Date(d.getFullYear(), d.getMonth() + 1, 1);
    return {
      month: next.toLocaleDateString('en-US', { month: 'long' }),
      year: next.getFullYear(),
    };
  }
  return {
    month: d.toLocaleDateString('en-US', { month: 'long' }),
    year: d.getFullYear(),
  };
}

export function getMonthSortKey(monthName: string): number {
  const monthMap: Record<string, number> = {
    january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
    july: 7, august: 8, september: 9, october: 10, oktober: 10,
    november: 11, december: 12, month: 1,
  };
  const parts = monthName.toLowerCase().split(' ');
  let year = 0;
  let monthNum = 0;
  for (const part of parts) {
    if (monthMap[part]) monthNum = monthMap[part];
    else if (/^\d+$/.test(part)) year = parseInt(part, 10);
  }
  return year * 100 + monthNum;
}
