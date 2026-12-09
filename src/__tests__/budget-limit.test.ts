import { describe, it, expect } from 'vitest';
import { suggestLimit, parseLimitInput } from '../lib/budget-limit';

const period = (date: string, totals: Record<string, number>) => ({ date, category_totals: totals });

describe('suggestLimit', () => {
  it('averages the 3 most recent periods and rounds up to 10rb', () => {
    const summaries = [
      period('2026-09-21', { Makanan: 900_000 }),
      period('2026-10-21', { Makanan: 1_200_000 }),
      period('2026-11-21', { Makanan: 1_000_000 }),
      period('2026-06-21', { Makanan: 9_000_000 }), // outside the 3-period window
    ];
    // (900k + 1.2M + 1M) / 3 = 1.033.333 → ceil to 1.040.000
    expect(suggestLimit('Makanan', summaries, 3)).toEqual({
      amount: 1_040_000,
      periods: 3,
      average: 1_033_333.3333333334,
    });
  });

  it('counts a period with no spend as zero instead of skipping it', () => {
    const summaries = [
      period('2026-10-21', { Makanan: 600_000 }),
      period('2026-11-21', {}),
      period('2026-12-21', { Makanan: 600_000 }),
    ];
    // (600k + 0 + 600k) / 3 = 400k
    expect(suggestLimit('Makanan', summaries, 3).amount).toBe(400_000);
  });

  it('returns null when there is no spending to base a limit on', () => {
    const summaries = [period('2026-11-21', { Lainnya: 500_000 })];
    expect(suggestLimit('Makanan', summaries, 3)).toEqual({ amount: null, periods: 1, average: 0 });
  });

  it('returns null for an empty history', () => {
    expect(suggestLimit('Makanan', [], 3)).toEqual({ amount: null, periods: 0, average: 0 });
  });

  it('sorts by date descending regardless of input order', () => {
    const summaries = [
      period('2026-06-21', { X: 5_000_000 }),
      period('2026-12-21', { X: 100_000 }),
    ];
    // 1-period window on the newest row only
    expect(suggestLimit('X', summaries, 1).amount).toBe(100_000);
  });
});

describe('parseLimitInput', () => {
  it('accepts quick amount syntax', () => {
    expect(parseLimitInput('1,5jt')).toEqual({ ok: true, limit: 1_500_000 });
    expect(parseLimitInput('750rb')).toEqual({ ok: true, limit: 750_000 });
    expect(parseLimitInput('2.500.000')).toEqual({ ok: true, limit: 2_500_000 });
    expect(parseLimitInput('300000')).toEqual({ ok: true, limit: 300_000 });
  });

  it('treats an empty field as "clear the limit"', () => {
    expect(parseLimitInput('')).toEqual({ ok: true, limit: 0 });
    expect(parseLimitInput('   ')).toEqual({ ok: true, limit: 0 });
  });

  it('treats an explicit zero as "clear the limit"', () => {
    expect(parseLimitInput('0')).toEqual({ ok: true, limit: 0 });
  });

  it('rejects text that is not an amount', () => {
    const result = parseLimitInput('banyak');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('Nominal tidak valid');
  });

  it('rejects an absurdly large amount', () => {
    const result = parseLimitInput('999999jt'); // ≈ Rp1T, di atas cap 100 miliar
    expect(result.ok).toBe(false);
  });
});
