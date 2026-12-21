// ─── Salary-period day arithmetic (single source of truth) ──────────────────
//
// The dashboard shows the same period-day facts in several places: the hero
// ring ("Day 28 of 30"), Spending Pulse ("Time Elapsed"), Top Categories
// ("Day 28/30 · pace-aware"), the Today's Budget card ("N days left") and the
// Safe to Spend card ("Hari tersisa N / 30", via /api/safe-to-spend).
//
// Before this module each one had its own copy of the math and they drifted:
// the hero ring rounded a timestamp that still carried the time of day (so it
// read "Day 27 of 30" before noon and "3 days left" while the API said 2), and
// Today's Budget used ceil(end 23:59:59 − today 00:00) + 1 (which counted today
// twice → "4 days left"). This file is the ONE implementation they all share,
// and /api/safe-to-spend uses it too.
//
// Rules (locked by the 2026-12-09 coherence fix, see ITERATION_LOG):
//   • Periods are named after the month they END in: 21st of previous month →
//     20th of the named month.
//   • Date-only, local midnight on both ends (never 23:59:59 — that turns a
//     30-day cycle into 31).
//   • Inclusive: day 1 is the start date, the last day is the end date, so a
//     21st→20th cycle is 30 or 31 days depending on the month length.
//   • daysElapsed counts TODAY, so daysRemaining is the number of days AFTER
//     today (0 on the final day of the period).
//
// Client-safe: no better-sqlite3 / node imports.

export const PERIOD_MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

export interface PeriodRange {
  /** Local midnight of the period's first day (21st of the previous month). */
  start: Date;
  /** Local midnight of the period's last day (20th of the named month). */
  end: Date;
}

export interface PeriodDayInfo {
  /** Total calendar days in the period, both ends inclusive. */
  daysTotal: number;
  /** Days elapsed including today (clamped to [0, daysTotal]). */
  daysElapsed: number;
  /** Days left AFTER today (daysTotal − daysElapsed). 0 on the last day. */
  daysRemaining: number;
  /** daysElapsed / daysTotal × 100 (unrounded). */
  pctElapsed: number;
}

const MS_PER_DAY = 1000 * 60 * 60 * 24;

function atMidnight(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/**
 * Period range for a period display label such as "December 2026" (the month
 * the period ends in). When the label is missing or unparseable, falls back to
 * the salary period that contains `now`.
 */
export function periodRangeFromLabel(
  label: string | null | undefined,
  now: Date = new Date(),
): PeriodRange {
  let monthIdx = -1;
  let year = NaN;

  if (label) {
    const parts = label.trim().split(/\s+/);
    monthIdx = PERIOD_MONTH_NAMES.indexOf(parts[0] as (typeof PERIOD_MONTH_NAMES)[number]);
    year = parseInt(parts[1] || '', 10);
  }

  if (monthIdx >= 0 && Number.isFinite(year)) {
    const startMonth = monthIdx === 0 ? 11 : monthIdx - 1;
    const startYear = monthIdx === 0 ? year - 1 : year;
    return {
      start: new Date(startYear, startMonth, 21),
      end: new Date(year, monthIdx, 20),
    };
  }

  // Fallback: the salary period that contains `now`.
  // (Date() normalizes month overflow / underflow, so no manual year math.)
  const today = now.getDate();
  if (today >= 21) {
    return {
      start: new Date(now.getFullYear(), now.getMonth(), 21),
      end: new Date(now.getFullYear(), now.getMonth() + 1, 20),
    };
  }
  return {
    start: new Date(now.getFullYear(), now.getMonth() - 1, 21),
    end: new Date(now.getFullYear(), now.getMonth(), 20),
  };
}

/**
 * Day facts for a period given its [start, end] dates (any time of day on
 * those dates; time is stripped before counting).
 */
export function computePeriodDayInfo(start: Date, end: Date, now: Date = new Date()): PeriodDayInfo {
  const startDay = atMidnight(start);
  const endDay = atMidnight(end);
  const today = atMidnight(now);

  const daysTotal = Math.max(1, Math.round((endDay.getTime() - startDay.getTime()) / MS_PER_DAY) + 1);

  let daysElapsed: number;
  if (today.getTime() >= endDay.getTime()) daysElapsed = daysTotal;
  else if (today.getTime() >= startDay.getTime()) {
    daysElapsed = Math.min(
      daysTotal,
      Math.max(0, Math.round((today.getTime() - startDay.getTime()) / MS_PER_DAY) + 1),
    );
  } else daysElapsed = 0;

  const daysRemaining = Math.max(0, daysTotal - daysElapsed);
  const pctElapsed = (daysElapsed / daysTotal) * 100;

  return { daysTotal, daysElapsed, daysRemaining, pctElapsed };
}

/** Convenience: label → range → day facts. Always returns a value. */
export function getPeriodDayInfo(
  label: string | null | undefined,
  now: Date = new Date(),
): PeriodDayInfo & { range: PeriodRange } {
  const range = periodRangeFromLabel(label, now);
  return { ...computePeriodDayInfo(range.start, range.end, now), range };
}

/** Shared wording for "how many days left". 0 means today is the last day. */
export function daysLeftLabel(daysRemaining: number): string {
  if (daysRemaining <= 0) return 'Last day';
  return `${daysRemaining} day${daysRemaining === 1 ? '' : 's'} left`;
}

/**
 * Newest summary that was actually kicked off (income recorded). A period row
 * can exist before kickoff (an approved email or manual transaction creates
 * it), and defaulting a page to that 0-income period zeroes every ratio.
 * Falls back to the last row when no period has income.
 */
export function latestLiveSummary<T extends { income?: number }>(summaries: T[]): T {
  return ([...summaries].reverse().find((s) => (s.income ?? 0) > 0) ?? summaries[summaries.length - 1]) as T;
}
