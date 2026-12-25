import { describe, it, expect } from 'vitest';
import { computePeriodPaceCompare } from '../lib/period-pace';
import type { PaceTx } from '../lib/period-pace';

// Local noon timestamps so the test is timezone-independent.
function iso(y: number, m: number, d: number, h = 12, min = 0): string {
  return new Date(y, m - 1, d, h, min).toISOString();
}

function tx(created_time: string, amount: number, extra: Partial<PaceTx> = {}): PaceTx {
  return { amount, type: 'cash', done: 1, created_time, date: '2026-12-21', ...extra };
}

const now = new Date(2026, 11, 22, 9, 0); // 22 Dec 2026 — day 2 of "January 2027"

describe('computePeriodPaceCompare', () => {
  it('cuts the previous period at the same day number as the current one', () => {
    const pace = computePeriodPaceCompare([], 'January 2027', 'December 2026', now);
    expect(pace).not.toBeNull();
    expect(pace!.current.cutoffDay).toBe(2); // Dec 21 + Dec 22
    expect(pace!.previous.cutoffDay).toBe(2); // Nov 21 + Nov 22
    expect(pace!.current.daysTotal).toBe(31); // 21 Dec → 20 Jan
    expect(pace!.previous.daysTotal).toBe(30); // 21 Nov → 20 Dec
    expect(pace!.inProgress).toBe(true);
  });

  it('sums the canonical envelope only (done cash + credit_payment)', () => {
    const txs: PaceTx[] = [
      tx(iso(2026, 12, 21, 10), 100_000),
      tx(iso(2026, 12, 22, 8), 50_000, { type: 'credit_payment' }),
      tx(iso(2026, 12, 21, 11), 999_000, { type: 'credit_expense' }), // settled next period
      tx(iso(2026, 12, 21, 12), 400_000, { done: 0 }), // unpaid
      tx(iso(2026, 11, 21, 10), 80_000),
      tx(iso(2026, 11, 22, 10), 20_000),
      tx(iso(2026, 11, 25, 10), 500_000), // after the day-2 cut → ignored
    ];
    const pace = computePeriodPaceCompare(txs, 'January 2027', 'December 2026', now)!;
    expect(pace.current.spent).toBe(150_000);
    expect(pace.current.cumulative).toEqual([100_000, 150_000]);
    expect(pace.previous.spent).toBe(100_000);
    expect(pace.previous.cumulative).toEqual([80_000, 100_000]);
    expect(pace.delta).toBe(50_000);
    expect(pace.deltaPct).toBeCloseTo(50, 5);
    expect(pace.verdict).toBe('more');
  });

  it('reports less / even verdicts', () => {
    const less = computePeriodPaceCompare(
      [tx(iso(2026, 12, 21), 50_000), tx(iso(2026, 11, 21), 200_000)],
      'January 2027', 'December 2026', now,
    )!;
    expect(less.verdict).toBe('less');
    expect(less.delta).toBe(-150_000);
    expect(less.deltaPct).toBeCloseTo(-75, 5);

    const even = computePeriodPaceCompare(
      [tx(iso(2026, 12, 21), 200_000), tx(iso(2026, 11, 21), 200_000)],
      'January 2027', 'December 2026', now,
    )!;
    expect(even.verdict).toBe('even');
  });

  it('compares a finished period over its whole span, not cut at today', () => {
    // 25 Jan 2027 → "December 2026" (21 Nov → 20 Dec) is over: 30 of 30 days.
    const later = new Date(2027, 0, 25, 9, 0);
    const pace = computePeriodPaceCompare(
      [tx(iso(2026, 12, 18), 300_000), tx(iso(2026, 11, 10), 400_000)],
      'December 2026', 'November 2026', later,
    )!;
    expect(pace.current.cutoffDay).toBe(30);
    expect(pace.current.spent).toBe(300_000);
    expect(pace.inProgress).toBe(false);
    expect(pace.previous.cutoffDay).toBe(30); // clamped: Nov 2026 period has 31 days
  });

  it('clamps the previous cutoff when the previous period is shorter', () => {
    // 20 Jan 2027 → last day of "January 2027" = day 31; December 2026 has 30 days.
    const lastDay = new Date(2027, 0, 20, 9, 0);
    const pace = computePeriodPaceCompare([], 'January 2027', 'December 2026', lastDay)!;
    expect(pace.current.cutoffDay).toBe(31);
    expect(pace.previous.cutoffDay).toBe(30);
  });

  it('returns null while the current period has not started yet', () => {
    const before = new Date(2026, 11, 10, 9, 0); // still in "December 2026"
    expect(computePeriodPaceCompare([], 'January 2027', 'December 2026', before)).toBeNull();
  });

  it('falls back to the period marker when created_time is missing', () => {
    const pace = computePeriodPaceCompare(
      [{ amount: 10_000, type: 'cash', done: true, created_time: '', date: '2026-12-21' }],
      'January 2027', 'December 2026', now,
    )!;
    expect(pace.current.spent).toBe(10_000);
  });
});
