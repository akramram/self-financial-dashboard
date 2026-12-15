import { describe, it, expect } from 'vitest';
import { computeEnvelope, budgetedTotals } from '../lib/envelope';

describe('computeEnvelope', () => {
  it('splits income into spent, remaining limit, and unallocated', () => {
    const e = computeEnvelope({ income: 23_000_000, limit: 15_400_000, spent: 14_000_000 });
    expect(e.status).toBe('ok');
    expect(e.left).toBe(1_400_000);
    expect(e.unallocated).toBe(7_600_000);
    expect(e.over).toBe(0);
    expect(e.limitPctOfIncome).toBeCloseTo(66.96, 1);
    expect(e.spentPctOfLimit).toBeCloseTo(90.9, 1);
  });

  it('segments always cover exactly 100% of the bar', () => {
    const cases = [
      { income: 10_000_000, limit: 4_000_000, spent: 3_550_000 },
      { income: 10_000_000, limit: 4_000_000, spent: 0 },
      { income: 10_000_000, limit: 4_000_000, spent: 4_500_000 }, // spent over limit
      { income: 5_000_000, limit: 8_000_000, spent: 2_000_000 }, // limit over income
      { income: 5_000_000, limit: 8_000_000, spent: 9_000_000 }, // both over
      { income: 3_000_000, limit: 0, spent: 0 },
    ];
    for (const c of cases) {
      const e = computeEnvelope(c);
      const sum = e.segments.reduce((s, x) => s + x.pct, 0);
      expect(sum).toBeCloseTo(100, 5);
      const amounts = e.segments.reduce((s, x) => s + x.amount, 0);
      expect(amounts).toBe(Math.max(c.income, c.limit, c.spent));
    }
  });

  it('flags limits larger than income as over', () => {
    const e = computeEnvelope({ income: 5_000_000, limit: 8_000_000, spent: 2_000_000 });
    expect(e.status).toBe('over');
    expect(e.over).toBe(3_000_000);
    expect(e.unallocated).toBe(0);
    expect(e.segments.some((s) => s.key === 'over' && s.amount === 3_000_000)).toBe(true);
  });

  it('is unset when no category carries a limit', () => {
    const e = computeEnvelope({ income: 10_000_000, limit: 0, spent: 500_000 });
    expect(e.status).toBe('unset');
    // spending without a limit still consumes unallocated income
    expect(e.unallocated).toBe(9_500_000);
    expect(e.limitPctOfIncome).toBe(0);
    expect(e.spentPctOfLimit).toBe(0);
  });

  it('tolerates garbage input without NaN', () => {
    const e = computeEnvelope({ income: NaN as any, limit: -5 as any, spent: undefined as any });
    expect(e.income).toBe(0);
    expect(e.status).toBe('unset');
    expect(e.segments).toEqual([]);
  });
});

describe('budgetedTotals', () => {
  const cats = [
    { name: 'Belanja', monthly_limit: 3_000_000 },
    { name: 'Istri', monthly_limit: 3_200_000 },
    { name: 'Hiburan', monthly_limit: 0 },
  ];

  it('sums only categories that carry a limit', () => {
    const { limit, spent } = budgetedTotals(
      { Belanja: 2_182_047, Istri: 4_037_883, Makanan: 2_516_103, Hiburan: 407_076 },
      cats,
    );
    expect(limit).toBe(6_200_000);
    expect(spent).toBe(6_219_930); // Makanan (no limit) and Hiburan (limit 0) excluded
  });

  it('matches names case-insensitively on both sides', () => {
    const { spent } = budgetedTotals({ istri: 1_000, ' BELANJA ': 2_000 }, cats);
    expect(spent).toBe(3_000);
  });

  it('counts a duplicated name once, preferring the row with a limit', () => {
    const { limit } = budgetedTotals({}, [
      { name: 'Belanja', monthly_limit: 0 },
      { name: 'belanja', monthly_limit: 2_500_000 },
      { name: 'BELANJA', monthly_limit: 1_000_000 },
    ]);
    expect(limit).toBe(2_500_000);
  });

  it('returns zeros for empty inputs', () => {
    expect(budgetedTotals(undefined, [])).toEqual({ limit: 0, spent: 0 });
    expect(budgetedTotals({ Belanja: 500 }, [])).toEqual({ limit: 0, spent: 0 });
  });
});
