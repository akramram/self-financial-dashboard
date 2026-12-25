/**
 * @vitest-environment jsdom
 *
 * PeriodPaceCompare — "Pace vs periode lalu" card on the dashboard.
 * Compares cumulative cash-out this period (cut at today) with the previous
 * period cut at the same day number.
 */
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import PeriodPaceCompare from '../components/PeriodPaceCompare';
import type { MonthlySummary, Transaction } from '../lib/data';

afterEach(() => vi.useRealTimers());

function iso(y: number, m: number, d: number, h = 12): string {
  return new Date(y, m - 1, d, h, 0).toISOString();
}

function mk(overrides: Partial<Transaction>): Transaction {
  return {
    id: 1,
    period_id: 47,
    month: 'January 2027',
    date: '2027-01-21',
    title: 'Kopi',
    category: 'Makanan',
    amount: 10_000,
    currency: 'IDR',
    type: 'cash',
    payment_method: 'Cash',
    done: 1,
    created_time: iso(2026, 12, 21),
    ...overrides,
  };
}

function summary(period_id: number, month: string, date: string): MonthlySummary {
  return {
    period_id,
    month,
    date,
    income: 0,
    outcome: { cash: 0, credit_payment: 0, credit_expenses: 0, total: 0 },
    category_totals: {},
  } as MonthlySummary;
}

const SUMMARIES = [
  summary(46, 'December 2026', '2026-11-21'),
  summary(47, 'January 2027', '2026-12-21'),
];

describe('PeriodPaceCompare', () => {
  it('shows both periods at the same day number and the verdict', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 22, 9, 0, 0)); // day 2 of January 2027

    render(
      <PeriodPaceCompare
        summaries={SUMMARIES}
        activeMonth="January 2027"
        transactions={[
          mk({ id: 1, amount: 100_000, created_time: iso(2026, 12, 21) }),
          mk({ id: 2, amount: 50_000, created_time: iso(2026, 12, 22) }),
          mk({ id: 3, amount: 80_000, period_id: 46, created_time: iso(2026, 11, 21) }),
        ]}
      />,
    );

    expect(screen.getByText('Pace vs Dec 2026')).toBeInTheDocument();
    expect(screen.getByText('Hari ke-2 dari 31')).toBeInTheDocument();
    expect(screen.getByText('IDR 150.000')).toBeInTheDocument();
    expect(screen.getByText('IDR 80.000')).toBeInTheDocument();
    expect(screen.getByText('Dec 2026 s.d. hari ke-2')).toBeInTheDocument();
    expect(screen.getByText(/Lebih boros IDR 70\.000 \(\+88%\)/)).toBeInTheDocument();
  });

  it('says "Lebih hemat" when spending is below the previous period', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 22, 9, 0, 0));

    render(
      <PeriodPaceCompare
        summaries={SUMMARIES}
        activeMonth="January 2027"
        transactions={[mk({ amount: 40_000 }), mk({ id: 2, period_id: 46, amount: 100_000, created_time: iso(2026, 11, 21) })]}
      />,
    );

    expect(screen.getByText(/Lebih hemat IDR 60\.000 \(-60%\)/)).toBeInTheDocument();
  });

  it('never claims a "Lebih hemat -100%" verdict when nothing is paid yet', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 26, 9, 0, 0)); // day 6, no cash-out this period
    render(
      <PeriodPaceCompare
        summaries={SUMMARIES}
        activeMonth="January 2027"
        transactions={[mk({ id: 2, period_id: 46, amount: 13_156_801, created_time: iso(2026, 11, 21) })]}
      />,
    );
    expect(screen.getByText('Belum ada pengeluaran tunai di periode ini')).toBeInTheDocument();
    expect(screen.queryByText(/Lebih hemat/)).toBeNull();
    expect(screen.queryByText(/sejauh ini/)).toBeNull();
  });

  it('keeps one decimal for sub-10% gaps so 0,4% never reads as 0%', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 22, 9, 0, 0));
    render(
      <PeriodPaceCompare
        summaries={SUMMARIES}
        activeMonth="January 2027"
        transactions={[
          mk({ amount: 100_400 }),
          mk({ id: 2, period_id: 46, amount: 100_000, created_time: iso(2026, 11, 21) }),
        ]}
      />,
    );
    expect(screen.getByText(/Lebih boros IDR 400 \(\+0,4%\)/)).toBeInTheDocument();
  });

  it('draws the cumulative chart only once there are 3+ days', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 22, 9, 0, 0));
    const first = render(
      <PeriodPaceCompare summaries={SUMMARIES} activeMonth="January 2027" transactions={[]} />,
    );
    expect(screen.queryByRole('img')).toBeNull();
    first.unmount();

    vi.setSystemTime(new Date(2026, 11, 25, 9, 0, 0)); // day 5
    render(
      <PeriodPaceCompare
        summaries={SUMMARIES}
        activeMonth="January 2027"
        transactions={[mk({ created_time: iso(2026, 12, 21) })]}
      />,
    );
    const chart = screen.getByRole('img');
    expect(chart).toHaveAttribute('aria-label', expect.stringContaining('sampai hari ke-5'));
    expect(chart.querySelectorAll('polyline')).toHaveLength(2);
  });

  it('renders nothing when there is no previous period to compare against', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 22, 9, 0, 0));
    const { container } = render(
      <PeriodPaceCompare summaries={[SUMMARIES[1]]} activeMonth="January 2027" transactions={[]} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing before the period starts', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 10, 9, 0, 0)); // still December 2026
    const { container } = render(
      <PeriodPaceCompare summaries={SUMMARIES} activeMonth="January 2027" transactions={[]} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
