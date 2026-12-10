import { describe, it, expect } from 'vitest';
import {
  summarizeInstallmentCommitments,
  computeRecurringRunRate,
  shiftYYYYMM,
  periodMonthToYYYYMM,
} from '../lib/installment-summary';
import type { RecurringTransaction } from '../lib/data';

function rec(over: Partial<RecurringTransaction>): RecurringTransaction {
  return {
    id: 1,
    title: 'Cicilan A',
    category: 'Tagihan',
    amount: 500000,
    type: 'credit_expense',
    payment_method: 'Credit',
    done: false,
    active: true,
    end_date: null,
    created_at: '21',
    ...over,
  };
}

describe('summarizeInstallmentCommitments', () => {
  it('drops installments whose last billing period already passed', () => {
    const recurring = [
      rec({ id: 1, title: 'Cicilan Lama', amount: 400000, end_date: '2026-09' }),
      rec({ id: 2, title: 'Cicilan Jalan', amount: 600000, end_date: '2027-02' }),
    ];

    const result = summarizeInstallmentCommitments({
      recurring,
      transactions: [],
      currentPeriodMonth: 'December 2026',
    });

    expect(result.activeCount).toBe(1);
    expect(result.items.map((i) => i.id)).toEqual([2]);
    expect(result.monthlyInstallment).toBe(600000);
  });

  it('sums monthly obligation and remaining liability across installments', () => {
    const recurring = [
      rec({ id: 1, title: 'Cicilan Hybrid Inverter', amount: 1100910, end_date: '2026-12' }),
      rec({ id: 2, title: 'Cicilan Battery Lifepo4', amount: 609333, end_date: '2027-04' }),
    ];

    const result = summarizeInstallmentCommitments({
      recurring,
      transactions: [],
      currentPeriodMonth: 'December 2026',
    });

    expect(result.activeCount).toBe(2);
    expect(result.monthlyInstallment).toBe(1100910 + 609333);
    // Hybrid: 1 period left (Dec), Battery: 5 periods left (Dec..Apr)
    expect(result.knownLiability).toBe(1100910 * 1 + 609333 * 5);
  });

  it('reports the latest payoff month, not the largest remaining tenor', () => {
    const recurring = [
      rec({ id: 1, title: 'Cicilan A', amount: 100000, end_date: '2027-06' }),
      rec({ id: 2, title: 'Cicilan B', amount: 900000, end_date: '2026-12' }),
    ];

    const result = summarizeInstallmentCommitments({
      recurring,
      transactions: [],
      currentPeriodMonth: 'December 2026',
    });

    expect(result.lastPayoffYYYYMM).toBe('2027-06');
    expect(result.lastPayoffMonth).toBe('June 2027');
    expect(result.items.map((i) => i.id)).toEqual([2, 1]);
  });

  it('ignores paused installments and non-installment recurring bills', () => {
    const recurring = [
      rec({ id: 1, title: 'Cicilan Paused', amount: 700000, end_date: '2027-03', active: false }),
      rec({ id: 2, title: 'Kontrakan', amount: 1150000, type: 'cash', end_date: null }),
      rec({ id: 3, title: 'Cicilan Aktif', amount: 250000, end_date: '2027-01' }),
    ];

    const result = summarizeInstallmentCommitments({
      recurring,
      transactions: [],
      currentPeriodMonth: 'December 2026',
    });

    expect(result.activeCount).toBe(1);
    expect(result.items[0].id).toBe(3);
  });

  it('returns an empty summary when nothing is active', () => {
    const result = summarizeInstallmentCommitments({
      recurring: [rec({ end_date: '2025-01' })],
      transactions: [],
      currentPeriodMonth: 'December 2026',
    });

    expect(result.activeCount).toBe(0);
    expect(result.monthlyInstallment).toBe(0);
    expect(result.lastPayoffYYYYMM).toBeNull();
    expect(result.lastPayoffMonth).toBeNull();
  });
});

describe('computeRecurringRunRate', () => {
  it('drops installments from the run rate after they finish', () => {
    const recurring = [
      rec({ id: 1, title: 'Cicilan A', amount: 1000000, end_date: '2027-04' }),
      rec({ id: 2, title: 'Kontrakan', amount: 1500000, type: 'cash', end_date: null }),
      rec({ id: 3, title: 'Internet Lama', amount: 358483, end_date: '2026-09' }),
    ];

    const runRate = computeRecurringRunRate(recurring, 1000000, 'December 2026');

    expect(runRate.currentMonthly).toBe(2500000);
    expect(runRate.endedCount).toBe(1);
    expect(runRate.freedMonthly).toBe(1000000);
    expect(runRate.afterInstallmentMonthly).toBe(1500000);
  });

  it('never renders a negative run rate when installment space is larger', () => {
    const recurring = [rec({ id: 1, title: 'Cicilan A', amount: 400000, end_date: '2027-04' })];
    const runRate = computeRecurringRunRate(recurring, 900000, 'December 2026');

    expect(runRate.freedMonthly).toBe(400000);
    expect(runRate.afterInstallmentMonthly).toBe(0);
  });

  it('keeps bills whose end_date is the reference period', () => {
    const recurring = [rec({ id: 1, title: 'Cicilan A', amount: 500000, end_date: '2026-12' })];
    const runRate = computeRecurringRunRate(recurring, 500000, 'December 2026');

    expect(runRate.currentMonthly).toBe(500000);
    expect(runRate.endedCount).toBe(0);
  });
});

describe('YYYY-MM helpers', () => {
  it('parses period labels and shifts months across year boundaries', () => {
    expect(periodMonthToYYYYMM('December 2026')).toBe('2026-12');
    expect(periodMonthToYYYYMM('April 2027')).toBe('2027-04');
    expect(periodMonthToYYYYMM('nope')).toBeNull();
    expect(shiftYYYYMM('2026-12', 4)).toBe('2027-04');
    expect(shiftYYYYMM('2027-01', -1)).toBe('2026-12');
    expect(shiftYYYYMM('2026-12', 0)).toBe('2026-12');
  });
});
