import { describe, it, expect } from 'vitest';
import {
  computePeriodDayInfo,
  daysLeftLabel,
  getPeriodDayInfo,
  periodRangeFromLabel,
  latestLiveSummary,
} from '../lib/period-days';

const d = (y: number, m: number, day: number, h = 0, min = 0) => new Date(y, m - 1, day, h, min, 0, 0);

describe('periodRangeFromLabel', () => {
  it('resolves "December 2026" to 21 Nov → 20 Dec', () => {
    const { start, end } = periodRangeFromLabel('December 2026');
    expect(start).toEqual(d(2026, 11, 21));
    expect(end).toEqual(d(2026, 12, 20));
  });

  it('rolls the year over for "January 2027" (21 Dec 2026 → 20 Jan 2027)', () => {
    const { start, end } = periodRangeFromLabel('January 2027');
    expect(start).toEqual(d(2026, 12, 21));
    expect(end).toEqual(d(2027, 1, 20));
  });

  it('returns local midnight (no time-of-day component)', () => {
    const { start, end } = periodRangeFromLabel('December 2026');
    expect([start.getHours(), start.getMinutes(), end.getHours(), end.getMinutes()]).toEqual([0, 0, 0, 0]);
  });

  it('falls back to the salary period containing now when the label is missing/invalid', () => {
    const mid = periodRangeFromLabel(undefined, d(2026, 12, 18, 3));
    expect(mid.start).toEqual(d(2026, 11, 21));
    expect(mid.end).toEqual(d(2026, 12, 20));

    const after21 = periodRangeFromLabel('nonsense', d(2026, 12, 25, 9));
    expect(after21.start).toEqual(d(2026, 12, 21));
    expect(after21.end).toEqual(d(2027, 1, 20));
  });
});

describe('computePeriodDayInfo — canonical date-only, inclusive math', () => {
  // Fixed live shape: "December 2026" period = 21 Nov → 20 Dec = 30 days.
  const dec26 = () => periodRangeFromLabel('December 2026');

  it('Dec 18 is Day 28 of 30 with 2 days remaining (93.3% elapsed)', () => {
    const { start, end } = dec26();
    const info = computePeriodDayInfo(start, end, d(2026, 12, 18, 3));
    expect(info.daysTotal).toBe(30);
    expect(info.daysElapsed).toBe(28);
    expect(info.daysRemaining).toBe(2);
    expect(Math.round(info.pctElapsed * 10) / 10).toBe(93.3);
  });

  it('is time-of-day invariant (this is what made the hero ring read Day 27 before noon)', () => {
    const { start, end } = dec26();
    const dawn = computePeriodDayInfo(start, end, d(2026, 12, 18, 0, 0));
    const lateNight = computePeriodDayInfo(start, end, d(2026, 12, 18, 23, 59));
    expect(dawn).toEqual(lateNight);
    expect(dawn.daysElapsed).toBe(28);
  });

  it('day 1 of the period is the 21st (elapsed 1, remaining total − 1)', () => {
    const { start, end } = dec26();
    const info = computePeriodDayInfo(start, end, d(2026, 11, 21, 15));
    expect(info.daysElapsed).toBe(1);
    expect(info.daysRemaining).toBe(29);
  });

  it('the last day (20th) is fully elapsed: 0 days remaining, 100%', () => {
    const { start, end } = dec26();
    const info = computePeriodDayInfo(start, end, d(2026, 12, 20, 8));
    expect(info.daysElapsed).toBe(30);
    expect(info.daysRemaining).toBe(0);
    expect(info.pctElapsed).toBe(100);
  });

  it('clamps after the period end (no negative remaining)', () => {
    const { start, end } = dec26();
    const info = computePeriodDayInfo(start, end, d(2027, 1, 5, 8));
    expect(info.daysElapsed).toBe(30);
    expect(info.daysRemaining).toBe(0);
  });

  it('reports 0 elapsed before the period starts', () => {
    const { start, end } = dec26();
    const info = computePeriodDayInfo(start, end, d(2026, 11, 10, 8));
    expect(info.daysElapsed).toBe(0);
    expect(info.daysRemaining).toBe(30);
    expect(info.pctElapsed).toBe(0);
  });

  it('counts 31 days for a 21 Aug → 20 Sep period (31-day month before)', () => {
    const { start, end } = periodRangeFromLabel('September 2026');
    const info = computePeriodDayInfo(start, end, d(2026, 9, 10, 12));
    expect(info.daysTotal).toBe(31);
    expect(info.daysElapsed).toBe(21);
    expect(info.daysRemaining).toBe(10);
  });

  it('strips a time-of-day on the passed start/end dates', () => {
    const info = computePeriodDayInfo(d(2026, 11, 21, 23, 30), d(2026, 12, 20, 23, 59), d(2026, 12, 18, 3));
    expect(info.daysTotal).toBe(30);
    expect(info.daysElapsed).toBe(28);
  });
});

describe('getPeriodDayInfo', () => {
  it('returns range + day facts in one call', () => {
    const info = getPeriodDayInfo('December 2026', d(2026, 12, 18, 3));
    expect(info.range.start).toEqual(d(2026, 11, 21));
    expect(info.daysRemaining).toBe(2);
  });
});

describe('daysLeftLabel', () => {
  it('pluralizes and names the last day', () => {
    expect(daysLeftLabel(2)).toBe('2 days left');
    expect(daysLeftLabel(1)).toBe('1 day left');
    expect(daysLeftLabel(0)).toBe('Last day');
  });
});

describe('latestLiveSummary — kickoff marker', () => {
  it('skips a period row that exists before kickoff (income 0)', () => {
    const rows = [
      { month: 'November 2026', income: 23_000_000 },
      { month: 'December 2026', income: 23_000_000 },
      { month: 'January 2027', income: 0 },
    ];
    expect(latestLiveSummary(rows).month).toBe('December 2026');
  });

  it('picks the newest period once it is kicked off, and falls back to the last row otherwise', () => {
    expect(latestLiveSummary([{ month: 'December 2026', income: 1 }, { month: 'January 2027', income: 2 }]).month)
      .toBe('January 2027');
    expect(latestLiveSummary([{ month: 'December 2026', income: 0 }]).month).toBe('December 2026');
  });
});
