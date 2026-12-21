// ─── Like-for-like pace vs the previous salary period ───────────────────────
//
// "Am I spending more than last period at this point?" Cash-out so far in the
// current period, compared against the PREVIOUS period cut at the same day
// number. Different question from the cards already on the dashboard:
//   • Spending Pulse   → actual vs expected (income / days)
//   • PeriodClosing    → projection of the final total (last 10 days only)
//   • PeriodVsAverage  → full period vs 6-period average, per category
//   • MonthComparison  → two complete periods side by side
//
// Envelope is the canonical one used by Safe to Spend / Spending Pulse:
// done + (cash | credit_payment). credit_expense is settled by next period's
// credit_payment, so counting it here would double count.
//
// Client-safe: no better-sqlite3 / node imports.

import { computePeriodDayInfo, periodRangeFromLabel } from './period-days';
import type { Transaction } from './data';

export type PaceTx = Pick<Transaction, 'amount' | 'type' | 'done' | 'created_time' | 'date'>;

export interface PaceSeries {
  /** Period label, e.g. "December 2026". */
  label: string;
  /** Cumulative cash-out at the cutoff day (period-local). */
  spent: number;
  /** Day number the series was cut at (1-based, inclusive). */
  cutoffDay: number;
  /** Total calendar days in the period. */
  daysTotal: number;
  /** Cumulative values per day, index 0 = day 1 … index cutoffDay - 1. */
  cumulative: number[];
}

export interface PeriodPace {
  current: PaceSeries;
  previous: PaceSeries;
  /** current.spent − previous.spent (negative = spending less than last period). */
  delta: number;
  /** delta as % of previous.spent; 0 when previous.spent is 0. */
  deltaPct: number;
  verdict: 'less' | 'more' | 'even';
  /** True while the current period still has days left. */
  inProgress: boolean;
}

function addDays(d: Date, n: number): Date {
  // Date() normalizes month/year overflow, and noon keeps DST switches from
  // landing on the previous day.
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12);
}

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Local calendar day of a transaction (created_time first, date as fallback). */
function txDayKey(tx: PaceTx): string | null {
  const c = tx.created_time ? new Date(tx.created_time) : null;
  if (c && !isNaN(c.getTime())) return dayKey(c);
  const d = tx.date ? new Date(`${tx.date.slice(0, 10)}T12:00:00`) : null;
  return d && !isNaN(d.getTime()) ? dayKey(d) : null;
}

function countsInEnvelope(tx: PaceTx): boolean {
  return Boolean(tx.done) && (tx.type === 'cash' || tx.type === 'credit_payment');
}

/** Cumulative cash-out for days 1..cutoffDay of the period starting at `start`. */
function series(
  byDay: Map<string, number>,
  start: Date,
  cutoffDay: number,
  label: string,
  daysTotal: number,
): PaceSeries {
  const cumulative: number[] = [];
  let running = 0;
  for (let day = 1; day <= cutoffDay; day++) {
    const key = dayKey(addDays(start, day - 1));
    running += byDay.get(key) ?? 0;
    cumulative.push(running);
  }
  return { label, spent: running, cutoffDay, daysTotal, cumulative };
}

/**
 * Compare the current period (cut at today) against the previous period cut at
 * the same day number. Returns null when there is nothing comparable yet: the
 * current period has not started, or either period has no real dates.
 */
export function computePeriodPaceCompare(
  transactions: PaceTx[],
  currentLabel: string,
  previousLabel: string,
  now: Date = new Date(),
): PeriodPace | null {
  const cur = periodRangeFromLabel(currentLabel, now);
  const prev = periodRangeFromLabel(previousLabel, now);

  const curInfo = computePeriodDayInfo(cur.start, cur.end, now);
  const prevInfo = computePeriodDayInfo(prev.start, prev.end, now);
  if (curInfo.daysElapsed <= 0) return null; // current period is in the future

  const cutoffDay = Math.min(curInfo.daysElapsed, curInfo.daysTotal);
  const prevCutoffDay = Math.min(cutoffDay, prevInfo.daysTotal);

  const curStartKey = dayKey(cur.start);
  const curEndKey = dayKey(cur.end);
  const prevStartKey = dayKey(prev.start);
  const prevEndKey = dayKey(prev.end);

  const curDayTotals = new Map<string, number>();
  const prevDayTotals = new Map<string, number>();

  for (const tx of transactions) {
    if (!countsInEnvelope(tx)) continue;
    const key = txDayKey(tx);
    if (!key) continue;
    if (key >= curStartKey && key <= curEndKey) {
      curDayTotals.set(key, (curDayTotals.get(key) ?? 0) + tx.amount);
    } else if (key >= prevStartKey && key <= prevEndKey) {
      prevDayTotals.set(key, (prevDayTotals.get(key) ?? 0) + tx.amount);
    }
  }

  const current = series(curDayTotals, cur.start, cutoffDay, currentLabel, curInfo.daysTotal);
  const previous = series(prevDayTotals, prev.start, prevCutoffDay, previousLabel, prevInfo.daysTotal);

  const delta = current.spent - previous.spent;
  const deltaPct = previous.spent > 0 ? (delta / previous.spent) * 100 : current.spent > 0 ? 100 : 0;
  const verdict: PeriodPace['verdict'] = Math.abs(delta) < 1 ? 'even' : delta < 0 ? 'less' : 'more';

  return {
    current,
    previous,
    delta,
    deltaPct,
    verdict,
    inProgress: curInfo.daysElapsed > 0 && curInfo.daysRemaining > 0,
  };
}
