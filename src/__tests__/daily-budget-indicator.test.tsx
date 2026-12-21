/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

// Mock all child deps BEFORE importing the component
vi.mock('../lib/utils', () => ({
  formatIdr: (n: number) => `IDR ${n.toLocaleString('id-ID')}`,
  getActivePeriod: () => ({ month: 'September', year: 2026 }),
}));

// Local-date helpers must run against a fixed "today".
// Sept 10 2026 inside the "September 2026" period (21 Aug → 20 Sep = 31 days):
//   days_elapsed = 21, days_remaining = 10  (canonical date-only math, same as
//   /api/safe-to-spend — 2026-12-18 the card read "4 days left" and IDR 0).
const FAKE_TODAY = new Date(2026, 8, 10, 10, 0, 0); // month 8 = September (0-indexed)
const RealDate = Date;
class FakeDate extends RealDate {
  constructor(...args: [] | [number] | [number, number, number, number?, number?, number?, number?] | [string]) {
    if (args.length === 0) super(FAKE_TODAY.getTime());
    else super(...(args as ConstructorParameters<typeof RealDate>));
  }
  static now() { return FAKE_TODAY.getTime(); }
}
vi.stubGlobal('Date', FakeDate);

import DailyBudgetIndicator, { getCanonicalSpent } from '../components/DailyBudgetIndicator';
import type { Transaction } from '../lib/data';

const mk = (id: number, created_time: string, amount: number, done = true, type: Transaction['type'] = 'cash'): Transaction => ({
  id,
  date: '2026-09-21',
  title: `tx${id}`,
  category: 'Test',
  amount,
  currency: 'IDR',
  type,
  payment_method: 'Cash',
  done,
  created_time,
  notes: '',
  period_id: 38,
} as unknown as Transaction);

// Local-day timestamps (constructed in local tz so local-date mapping is stable)
const day = (offsetFromToday: number, hour = 8) => {
  const d = new RealDate(FAKE_TODAY.getTime());
  d.setDate(d.getDate() + offsetFromToday);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
};

describe('DailyBudgetIndicator — 7-day burn bars', () => {
  it('renders 7 bars with weekday labels and "Last 7 Days" header', () => {
    const txs = [mk(1, day(0), 50000), mk(2, day(-1), 200000)];
    render(
      <DailyBudgetIndicator
        transactions={txs}
        income={1000000}
        spent={200000}
        activeMonth="September 2026"
      />
    );
    expect(screen.getByText('Last 7 Days')).toBeInTheDocument();
    expect(screen.getByText('line = allowance')).toBeInTheDocument();
    // 7 bars rendered (title tooltip per bar)
    const bars = document.querySelectorAll('[title^="2026-"]');
    expect(bars.length).toBe(7);
  });

  it('reports the canonical day count (10 days left in a 31-day Sept-2026 period)', () => {
    render(
      <DailyBudgetIndicator
        transactions={[mk(1, day(0), 50000)]}
        income={1000000}
        spent={0}
        activeMonth="September 2026"
      />
    );
    expect(screen.getByText('10 days left • IDR 1.000.000 remaining')).toBeInTheDocument();
    // 1.000.000 / 10 days
    expect(screen.getAllByText('IDR 100.000').length).toBeGreaterThan(0);
  });

  it('aggregates spend per local day and colors over-allowance bars red', () => {
    // allowance = remaining/daysRemaining: income 1M, spent 300k, 10 days left → 70k
    // day -2 (Sept 8): 800k total (two txs) → over → red
    const txs = [
      mk(1, day(-2), 500000),
      mk(2, day(-2, 9), 300000),
      mk(3, day(-3), 100000),
    ];
    render(
      <DailyBudgetIndicator
        transactions={txs}
        income={1000000}
        spent={300000}
        activeMonth="September 2026"
      />
    );
    const overBar = document.querySelector('[title^="2026-09-08"]');
    expect(overBar).not.toBeNull();
    const style = overBar!.firstElementChild!.getAttribute('style') || '';
    expect(style.includes('rgb(239, 68, 68)') || style.includes('#ef4444')).toBe(true);
  });

  it('ignores unpaid and non-spend (credit_payment) transactions', () => {
    const txs = [
      mk(1, day(-4), 100000, false),                      // unpaid → ignored
      mk(2, day(-4), 999999, true, 'credit_payment'),     // payment type → ignored
      mk(3, day(-4), 50000),                              // counted
    ];
    const { rerender } = render(
      <DailyBudgetIndicator transactions={txs} income={1000000} spent={100000} activeMonth="September 2026" />
    );
    const bar = document.querySelector('[title^="2026-09-06"]');
    expect(bar).not.toBeNull();
    expect(bar!.getAttribute('title')).toContain('50.000');

    // sanity: rerender with empty list still renders 7 bars
    rerender(
      <DailyBudgetIndicator transactions={[]} income={1000000} spent={0} activeMonth="September 2026" />
    );
    expect(document.querySelectorAll('[title^="2026-"]').length).toBe(7);
  });

  it('subtracts unpaid obligations (cash + credit_payment) from the daily allowance', () => {
    // income 1M, done spent 300k, unpaid 200k cash + 100k credit_payment
    // → remaining 400k / 10 days left = 40k
    const txs = [
      mk(1, day(0), 300000),                             // done today → spent
      mk(2, day(1), 200000, false),                      // unpaid cash (tomorrow, same period)
      mk(3, day(1, 9), 100000, false, 'credit_payment'), // unpaid credit payment
      mk(4, day(-2), 50000),                             // done, past day
    ];
    render(
      <DailyBudgetIndicator transactions={txs} income={1000000} spent={300000} activeMonth="September 2026" />
    );
    expect(screen.getAllByText('IDR 40.000').length).toBeGreaterThan(0);
  });

  it('does not double-count unpaid in today burn bars (allowance hit instead)', () => {
    // unpaid today stays out of today's bar; only allowance drops
    const txs = [mk(1, day(0), 300000), mk(2, day(0, 9), 100000, false)];
    render(
      <DailyBudgetIndicator transactions={txs} income={1000000} spent={300000} activeMonth="September 2026" />
    );
    const todayBar = document.querySelector(`[title^="2026-09-10"]`);
    expect(todayBar!.getAttribute('title')).toContain('300.000');
  });

  it('shows "− X unpaid" note when unpaid obligations exist', () => {
    // income 1M, spent 300k, unpaid 100k cash + 50k credit_payment → remaining 550k / 10 = 55k
    const txs = [
      mk(1, day(0), 300000),
      mk(2, day(0, 9), 100000, false),
      mk(3, day(0, 10), 50000, false, 'credit_payment'),
    ];
    render(
      <DailyBudgetIndicator transactions={txs} income={1000000} spent={300000} activeMonth="September 2026" />
    );
    expect(screen.getByText((_, el) => el?.textContent === '− IDR 150.000 unpaid')).toBeInTheDocument();
    expect(screen.getAllByText('IDR 55.000').length).toBeGreaterThan(0);
  });

  it('hides the unpaid note when there are no unpaid obligations', () => {
    const txs = [mk(1, day(0), 300000)];
    render(
      <DailyBudgetIndicator transactions={txs} income={1000000} spent={300000} activeMonth="September 2026" />
    );
    expect(screen.queryByText((_, el) => el?.textContent?.endsWith('unpaid') ?? false)).toBeNull();
  });

  it('uses the canonical envelope when the spent prop is omitted (credit_expense is NOT cash out)', () => {
    // income 1M, done txs: 200k cash + 200k credit_expense.
    // Canonical spent = 200k (credit expense settles next period) → remaining 800k / 10 = 80k.
    const txs = [
      mk(1, day(-1), 200000, true, 'cash'),
      mk(2, day(0), 200000, true, 'credit_expense'),
    ];
    render(
      <DailyBudgetIndicator transactions={txs} income={1000000} activeMonth="September 2026" />
    );
    expect(screen.getAllByText('IDR 80.000').length).toBeGreaterThan(0);
    expect(screen.getByText('10 days left • IDR 800.000 remaining')).toBeInTheDocument();
  });

  it('never drives the allowance to IDR 0 because of credit_expense double counting', () => {
    // Live December 2026 shape: income 23M, done cash+credit_payment 20.0M,
    // done credit_expense 11.8M. Canonical remaining = 23M − 20.03M = 2.97M,
    // NOT max(0, 23M − 31.8M) = 0. Allowance stays positive.
    const txs = [
      mk(1, day(-1), 20_000_000, true, 'credit_payment'),
      mk(2, day(-1), 11_800_000, true, 'credit_expense'),
    ];
    render(
      <DailyBudgetIndicator transactions={txs} income={23_000_000} activeMonth="September 2026" />
    );
    expect(screen.queryByText(/^IDR 0$/)).toBeNull();
    expect(screen.getByText('10 days left • IDR 3.000.000 remaining')).toBeInTheDocument();
    expect(screen.getAllByText('IDR 300.000').length).toBeGreaterThan(0);
  });

  it('unpaid credit_expense alone does not trigger the unpaid note', () => {
    const txs = [mk(1, day(0), 300000), mk(2, day(0, 9), 200000, false, 'credit_expense')];
    render(
      <DailyBudgetIndicator transactions={txs} income={1000000} spent={300000} activeMonth="September 2026" />
    );
    expect(screen.queryByText((_, el) => el?.textContent?.endsWith('unpaid') ?? false)).toBeNull();
  });
});

describe('getCanonicalSpent', () => {
  it('sums done cash + credit_payment and ignores credit_expense + unpaid rows', () => {
    const txs = [
      mk(1, day(-1), 100000, true, 'cash'),
      mk(2, day(-1), 250000, true, 'credit_payment'),
      mk(3, day(-1), 999999, true, 'credit_expense'),
      mk(4, day(-1), 888888, false, 'cash'),
    ];
    expect(getCanonicalSpent(txs)).toBe(350000);
  });
});
