/**
 * @vitest-environment jsdom
 * @jest-dom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import '@testing-library/jest-dom/vitest';

// ─── Mock dependencies ──────────────────────────────────────────────────────

vi.mock('@/components/ui/card', () => ({
  Card: ({ children, className }: any) => <div data-testid="card" className={className}>{children}</div>,
  CardContent: ({ children, className }: any) => <div data-testid="card-content" className={className}>{children}</div>,
  CardHeader: ({ children, className }: any) => <div data-testid="card-header" className={className}>{children}</div>,
  CardTitle: ({ children, className }: any) => <div data-testid="card-title" className={className}>{children}</div>,
}));

vi.mock('@/components/ui/badge', () => ({
  Badge: ({ children, className, variant }: any) => <span data-testid="badge" className={className} data-variant={variant}>{children}</span>,
}));

vi.mock('@/components/ui/button', () => ({
  Button: ({ children, className, onClick, ...rest }: any) => (
    <button data-testid="button" className={className} onClick={onClick} {...rest}>{children}</button>
  ),
}));

vi.mock('../components/Sparkline', () => ({
  default: ({ data, color }: any) => (
    <svg data-testid="sparkline" data-color={color}>
      <circle cx={data?.length || 0} />
    </svg>
  ),
}));

vi.mock('../lib/utils', () => ({
  formatIdr: (n: number) => `IDR ${Math.round(n).toLocaleString()}`,
  cn: (...args: any[]) => args.filter(Boolean).join(' '),
}));

// ─── Import components at top level (module scope) ──────────────────────────

import DashboardSummaryCards from '../components/DashboardSummaryCards';
import SpendingPulse from '../components/SpendingPulse';
import AlertsPanel from '../components/AlertsPanel';
import AlertsDrawer from '../components/AlertsDrawer';
import { resetAlertsState, dismissBudgetShared, dismissAnomalyShared, openAlertsDrawer, resetAlertsDataCache } from '../lib/alertsStore';
import type { Transaction } from '../lib/data';
import FinancialInsights from '../components/FinancialInsights';
import HealthChip from '../components/HealthChip';
import { formatIdr } from '../lib/utils';

// ─── Shared test data helpers ────────────────────────────────────────────────

function makeSummary(month: string, income: number, outcome: number, periodId = 1) {
  return {
    period_id: periodId,
    month,
    date: '2026-07-08',
    income,
    outcome: { cash: outcome * 0.6, credit_payment: outcome * 0.4, credit_expenses: outcome * 0.3, total: outcome },
    savings: income - outcome,
    savings_rate_pct: income > 0 ? ((income - outcome) / income) * 100 : 0,
    networth: 0,
    category_totals: {},
  };
}

function makeSummaryWithCats(
  month: string,
  periodId: number,
  income: number,
  outcome: number,
  category_totals: Record<string, number>,
) {
  return {
    period_id: periodId,
    month,
    date: '2026-07-08',
    income,
    outcome: { cash: outcome * 0.6, credit_payment: outcome * 0.4, credit_expenses: outcome * 0.3, total: outcome },
    savings: income - outcome,
    savings_rate_pct: income > 0 ? ((income - outcome) / income) * 100 : 0,
    networth: 0,
    category_totals,
  };
}

function makeNetworth(month: string, total: number) {
  return {
    period_id: 1,
    month,
    date: '2026-07-20',
    total,
    currency: 'IDR',
    month_over_month_change: null,
    month_over_month_pct: null,
    breakdown: {},
  };
}

function makeCategory(name: string, limit: number) {
  return { id: 1, name, color: '#ef4444', monthly_limit: limit, created_at: '2026-01-01' };
}

const makeTxRow = (over: Partial<Transaction> = {}): Transaction => ({
  id: 1,
  period_id: 1,
  month: 'July 2026',
  date: '2026-07-08',
  title: 'Steak',
  category: 'Food',
  amount: 600000,
  currency: 'IDR',
  type: 'cash',
  payment_method: 'cash',
  done: true,
  created_time: '2026-07-08T09:00:00Z',
  ...over,
});


// Mock fetch for anomaly API
const mockFetch = vi.fn();
const originalFetch = globalThis.fetch;

// ─── DashboardSummaryCards tests ─────────────────────────────────────────────

describe('DashboardSummaryCards', () => {
  it('renders 4 cards: Income, Spending, Balance, Net Worth', () => {
    render(
      <DashboardSummaryCards
        summaries={[makeSummary('July 2026', 10_000_000, 7_000_000)]}
        networth={[makeNetworth('July 2026', 50_000_000)]}
        activeMonth="July 2026"
      />,
    );
    expect(screen.getByText('Income')).toBeInTheDocument();
    expect(screen.getByText('Spending')).toBeInTheDocument();
    expect(screen.getByText('Balance')).toBeInTheDocument();
    expect(screen.getByText('Net Worth')).toBeInTheDocument();
  });

  it('Balance card shows positive value (income - spending)', () => {
    render(
      <DashboardSummaryCards
        summaries={[makeSummary('July 2026', 10_000_000, 7_000_000)]}
        networth={[makeNetworth('July 2026', 50_000_000)]}
        activeMonth="July 2026"
      />,
    );
    const balanceEl = screen.getByText('Balance');
    const card = balanceEl.closest('.glass-card')!;
    expect(card.textContent).toContain('3,000,000');
  });

  it('Balance card shows negative value when spending > income', () => {
    render(
      <DashboardSummaryCards
        summaries={[makeSummary('July 2026', 5_000_000, 7_000_000)]}
        networth={[makeNetworth('July 2026', 50_000_000)]}
        activeMonth="July 2026"
      />,
    );
    const balanceEl = screen.getByText('Balance');
    const card = balanceEl.closest('.glass-card')!;
    expect(card.textContent).toContain('-2,000,000');
  });

  it('Balance delta shows +prefix for positive month-over-month change', () => {
    const summaries = [
      makeSummary('June 2026', 9_000_000, 6_000_000),  // prev balance: 3M
      makeSummary('July 2026', 10_000_000, 6_000_000), // curr balance: 4M
    ];
    render(
      <DashboardSummaryCards
        summaries={summaries}
        networth={[makeNetworth('July 2026', 50_000_000)]}
        activeMonth="July 2026"
      />,
    );
    const balanceEl = screen.getByText('Balance');
    const card = balanceEl.closest('.glass-card')!;
    expect(card.textContent).toContain('IDR 1,000,000');
  });

  it('Balance sparkline renders (last 6 months of income - outcome)', () => {
    const summaries = [
      makeSummary('Feb 2026', 8_000_000, 5_000_000),
      makeSummary('Mar 2026', 9_000_000, 6_000_000),
      makeSummary('Apr 2026', 10_000_000, 5_000_000),
      makeSummary('May 2026', 8_500_000, 7_000_000),
      makeSummary('June 2026', 9_500_000, 6_500_000),
      makeSummary('July 2026', 10_000_000, 7_000_000),
    ];
    render(
      <DashboardSummaryCards
        summaries={summaries}
        networth={[makeNetworth('July 2026', 50_000_000)]}
        activeMonth="July 2026"
      />,
    );
    const sparklines = screen.getAllByTestId('sparkline');
    expect(sparklines.length).toBe(4);
  });

  it('uses cyan color (#06b6d4) for Balance card', () => {
    render(
      <DashboardSummaryCards
        summaries={[makeSummary('July 2026', 10_000_000, 7_000_000)]}
        networth={[makeNetworth('July 2026', 50_000_000)]}
        activeMonth="July 2026"
      />,
    );
    const colorBars = document.querySelectorAll('[style*="background-color"]');
    const colors = Array.from(colorBars).map(
      (el) => (el as HTMLElement).style.backgroundColor,
    );
    expect(colors).toContain('rgb(6, 182, 212)');
  });

  it('returns null when no summaries and no networth', () => {
    const { container } = render(
      <DashboardSummaryCards summaries={[]} networth={[]} activeMonth="July 2026" />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('Balance deltaPct handles zero previous balance', () => {
    render(
      <DashboardSummaryCards
        summaries={[makeSummary('July 2026', 10_000_000, 7_000_000)]}
        networth={[makeNetworth('July 2026', 50_000_000)]}
        activeMonth="July 2026"
      />,
    );
    const balanceEl = screen.getByText('Balance');
    const card = balanceEl.closest('.glass-card')!;
    expect(card.textContent).toContain('%');
  });
});

// ─── SpendingPulse tests ────────────────────────────────────────────────────

describe('SpendingPulse', () => {
  it('returns null when no matching summary', () => {
    const { container } = render(
      <SpendingPulse summaries={[]} activeMonth="July 2026" />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('returns null when income is zero', () => {
    const { container } = render(
      <SpendingPulse
        summaries={[makeSummary('July 2026', 0, 1000)]}
        activeMonth="July 2026"
      />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders key sections: Time, Spend, Budget, PACE', () => {
    render(
      <SpendingPulse
        summaries={[makeSummary('July 2026', 10_000_000, 4_000_000)]}
        activeMonth="July 2026"
      />,
    );
    expect(screen.getByText('Spending Pulse')).toBeInTheDocument();
    expect(screen.getByText('Time Elapsed')).toBeInTheDocument();
    expect(screen.getByText('Spend vs Expected')).toBeInTheDocument();
    expect(screen.getByText('Budget')).toBeInTheDocument();
    expect(screen.getByText('PACE')).toBeInTheDocument();
  });

  it('reports a 21st→20th period as 30 days, date-only (no 31-day off-by-one)', () => {
    // July 2026 period = 21 Jun → 20 Jul. Freeze on 9 Jul 2026 = day 19 of 30.
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 6, 9, 18, 0, 0));
    try {
      render(
        <SpendingPulse
          summaries={[makeSummary('July 2026', 10_000_000, 4_000_000)]}
          activeMonth="July 2026"
        />,
      );
      expect(screen.getByText('Day 19 of 30')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows Cash vs Credit when both are positive', () => {
    render(
      <SpendingPulse
        summaries={[makeSummary('July 2026', 10_000_000, 4_000_000)]}
        activeMonth="July 2026"
      />,
    );
    expect(screen.getByText('Cash vs Credit')).toBeInTheDocument();
  });

  it('hides Cash vs Credit when cash and credit are 0', () => {
    const summary = makeSummary('July 2026', 10_000_000, 4_000_000);
    summary.outcome.cash = 0;
    summary.outcome.credit_payment = 0;
    render(
      <SpendingPulse summaries={[summary]} activeMonth="July 2026" />,
    );
    expect(screen.queryByText('Cash vs Credit')).not.toBeInTheDocument();
  });

  it('budget bar uses green class when spending < 50% of income', () => {
    render(
      <SpendingPulse
        summaries={[makeSummary('July 2026', 10_000_000, 2_000_000)]}
        activeMonth="July 2026"
      />,
    );
    const greenBars = document.querySelectorAll('.bg-emerald-500');
    expect(greenBars.length).toBeGreaterThan(0);
  });

  it('budget bar uses red class when spending > 80% of income', () => {
    render(
      <SpendingPulse
        summaries={[makeSummary('July 2026', 10_000_000, 9_000_000)]}
        activeMonth="July 2026"
      />,
    );
    const redBars = document.querySelectorAll('.bg-red-500');
    expect(redBars.length).toBeGreaterThan(0);
  });

  it('shows projected total text', () => {
    render(
      <SpendingPulse
        summaries={[makeSummary('July 2026', 10_000_000, 4_000_000)]}
        activeMonth="July 2026"
      />,
    );
    expect(screen.getByText(/Projected period total/)).toBeInTheDocument();
  });

  it('filters out future transactions when transactions array is provided', () => {
    // Current period ending in the NEXT month if day >= 21, or THIS month if day <= 20
    const now = new Date();
    const periodEndMonth = now.getDate() >= 21 ? new Date(now.getFullYear(), now.getMonth() + 1, 1) : now;
    const monthLabel = periodEndMonth.toLocaleString('en-US', { month: 'long', year: 'numeric' });
    const summary = makeSummary(monthLabel, 10_000_000, 5_500_000);
    const txPast = makeTx({
      amount: 500_000,
      type: 'cash',
      done: true,
      created_time: new Date(Date.now() - 2 * 86_400_000).toISOString(),
    });
    const txFuture = makeTx({
      amount: 5_000_000,
      type: 'cash',
      done: true,
      created_time: new Date(Date.now() + 10 * 86_400_000).toISOString(),
    });

    render(
      <SpendingPulse
        summaries={[summary]}
        activeMonth={monthLabel}
        transactions={[txPast, txFuture]}
      />,
    );

    // Spend vs Expected should show 500_000 instead of 5_500_000
    expect(screen.getAllByText(formatIdr(500_000)).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(formatIdr(5_500_000))).not.toBeInTheDocument();
  });
});

// ─── AlertsPanel tests ───────────────────────────────────────────────────────

describe('HealthChip', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('renders score, grade, and trend delta from supplied data', () => {
    render(
      <HealthChip data={{ overall: 56, grade: 'C', gradeColor: 'amber', trend: 'up', prevScore: 49 }} />,
    );
    expect(screen.getByText('56')).toBeInTheDocument();
    expect(screen.getByText('C')).toBeInTheDocument();
    expect(screen.getByText(/7 pts/)).toBeInTheDocument();
  });

  it('fetches /api/health when no data prop supplied', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({ overall: 78, grade: 'B', gradeColor: 'green' }) });
    vi.stubGlobal('fetch', fetchMock);
    render(<HealthChip />);
    await waitFor(() => expect(screen.getByText('78')).toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledWith('/api/health');
    vi.unstubAllGlobals();
  });

  it('shows loading dash while fetch pending and no crash on failure', async () => {
    const fetchMock = vi.fn().mockReturnValue(new Promise(() => {}));
    vi.stubGlobal('fetch', fetchMock);
    render(<HealthChip />);
    expect(screen.getByText('—')).toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});

describe('AlertsPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetAlertsState();
    globalThis.fetch = mockFetch;
    mockFetch.mockResolvedValue({ json: () => Promise.resolve([]) });
    const store: Record<string, string> = {};
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation((key) => store[key] || null);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key, val) => { store[key] = val; });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('returns null during loading (pending fetch)', () => {
    mockFetch.mockReturnValue(new Promise(() => {}));
    const { container } = render(
      <AlertsPanel
        month="July 2026"
        summaries={[makeSummaryWithCats('July 2026', 1, 10_000_000, 4_000_000, { Food: 400000 })]}
        categories={[makeCategory('Food', 500000)]}
        transactions={[]}
        recurringTitles={[]}
      />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('returns null when no alerts exist', async () => {
    mockFetch.mockResolvedValue({ json: () => Promise.resolve([]) });
    const { container } = render(
      <AlertsPanel
        month="July 2026"
        summaries={[makeSummaryWithCats('July 2026', 1, 10_000_000, 4_000_000, { Food: 300000 })]}
        categories={[makeCategory('Food', 500000)]}
        transactions={[]}
        recurringTitles={[]}
      />,
    );
    await waitFor(() => {
      expect(container.querySelector('[data-testid="card"]')).toBeNull();
    });
  });

  it('renders over-budget alert when category exceeds limit', async () => {
    mockFetch.mockResolvedValue({ json: () => Promise.resolve([]) });
    const txs = [
      makeTxRow({ title: 'Grab Food', amount: 500000, done: 1 }),
    ];
    render(
      <AlertsPanel
        month="July 2026"
        summaries={[makeSummaryWithCats('July 2026', 1, 10_000_000, 4_000_000, { Food: 500000 })]}
        categories={[makeCategory('Food', 400000)]}
        transactions={txs}
        recurringTitles={[]}
      />,
    );
    await waitFor(() => {
      expect(screen.getByText('Alerts')).toBeInTheDocument();
    });
    expect(screen.getByText(/Food is over budget/)).toBeInTheDocument();
  });

  it('renders approaching alert when category at 80%+ of limit', async () => {
    mockFetch.mockResolvedValue({ json: () => Promise.resolve([]) });
    const txs = [
      makeTxRow({ title: 'Lunch', amount: 400000, done: 1 }),
    ];
    render(
      <AlertsPanel
        month="July 2026"
        summaries={[makeSummaryWithCats('July 2026', 1, 10_000_000, 4_000_000, { Food: 400000 })]}
        categories={[makeCategory('Food', 500000)]}
        transactions={txs}
        recurringTitles={[]}
      />,
    );
    await waitFor(() => {
      expect(screen.getByText('Alerts')).toBeInTheDocument();
    });
    expect(screen.getByText(/Food approaching limit/)).toBeInTheDocument();
  });

  it('renders anomaly alerts from API response', async () => {
    mockFetch.mockResolvedValue({
      json: () => Promise.resolve([{
        id: 99,
        title: 'Big spike',
        category: 'Food',
        amount: 5000000,
        type: 'cash',
        created_time: '2026-07-08',
        reason: 'amount_spike' as const,
        severity: 'high' as const,
        detail: '5M is way more than usual',
      }]),
    });
    render(
      <AlertsPanel
        month="July 2026"
        summaries={[makeSummaryWithCats('July 2026', 1, 10_000_000, 4_000_000, {})]}
        categories={[]}
        transactions={[]}
        recurringTitles={[]}
      />,
    );
    await waitFor(() => {
      expect(screen.getByText('Big spike')).toBeInTheDocument();
    });
    expect(screen.getByText('Anomaly: Unusual Amount')).toBeInTheDocument();
  });

  it('shows "X over" badge for high severity alerts', async () => {
    mockFetch.mockResolvedValue({ json: () => Promise.resolve([]) });
    const txs = [
      makeTxRow({ amount: 600000, done: 1 }),
    ];
    render(
      <AlertsPanel
        month="July 2026"
        summaries={[makeSummaryWithCats('July 2026', 1, 10_000_000, 4_000_000, { Food: 600000 })]}
        categories={[makeCategory('Food', 500000)]}
        transactions={txs}
        recurringTitles={[]}
      />,
    );
    await waitFor(() => {
      expect(screen.getByText('1 over')).toBeInTheDocument();
    });
  });

  it('shows "X approaching" badge for medium severity alerts', async () => {
    mockFetch.mockResolvedValue({ json: () => Promise.resolve([]) });
    const txs = [
      makeTxRow({ title: 'Lunch', amount: 400000, done: 1 }),
    ];
    render(
      <AlertsPanel
        month="July 2026"
        summaries={[makeSummaryWithCats('July 2026', 1, 10_000_000, 4_000_000, { Food: 400000 })]}
        categories={[makeCategory('Food', 500000)]}
        transactions={txs}
        recurringTitles={[]}
      />,
    );
    await waitFor(() => {
      expect(screen.getByText('1 approaching')).toBeInTheDocument();
    });
  });

  it('card border is red when critical (high severity) alerts exist', async () => {
    mockFetch.mockResolvedValue({ json: () => Promise.resolve([]) });
    const txs = [
      makeTxRow({ amount: 600000, done: 1 }),
    ];
    render(
      <AlertsPanel
        month="July 2026"
        summaries={[makeSummaryWithCats('July 2026', 1, 10_000_000, 4_000_000, { Food: 600000 })]}
        categories={[makeCategory('Food', 500000)]}
        transactions={txs}
        recurringTitles={[]}
      />,
    );
    await waitFor(() => {
      const card = document.querySelector('.glass-card') as HTMLElement;
      expect(card?.className).toContain('border-red-300');
    });
  });

  it('dismiss button removes budget alert from view', async () => {
    mockFetch.mockResolvedValue({ json: () => Promise.resolve([]) });
    const txs = [
      makeTxRow({ amount: 600000, done: 1 }),
    ];
    render(
      <AlertsPanel
        month="July 2026"
        summaries={[makeSummaryWithCats('July 2026', 1, 10_000_000, 4_000_000, { Food: 600000 })]}
        categories={[makeCategory('Food', 500000)]}
        transactions={txs}
        recurringTitles={[]}
      />,
    );
    await waitFor(() => {
      expect(screen.getByText(/Food is over budget/)).toBeInTheDocument();
    });
    const dismissBtn = screen.getAllByTitle('Dismiss')[0];
    dismissBtn.click();
    await waitFor(() => {
      expect(screen.queryByText(/Food is over budget/)).not.toBeInTheDocument();
    });
  });

  it('broadcasts alerts-count event with live alert total for sidebar bells', async () => {
    mockFetch.mockResolvedValue({ json: () => Promise.resolve([]) });
    const txs = [
      makeTxRow({ amount: 600000, done: 1 }),
      makeTxRow({ title: 'Coffee', category: 'Drink', amount: 450000, done: 1 }),
    ];
    const events: number[] = [];
    const listener = (e: Event) => events.push((e as CustomEvent<number>).detail);
    window.addEventListener('alerts-count', listener);
    render(
      <AlertsPanel
        month="July 2026"
        summaries={[makeSummaryWithCats('July 2026', 1, 10_000_000, 4_000_000, { Food: 600000, Drink: 450000 })]}
        categories={[makeCategory('Food', 500000), makeCategory('Drink', 500000)]}
        transactions={txs}
        recurringTitles={[]}
      />,
    );
    await waitFor(() => {
      expect(events).toContain(2);
    });
    window.removeEventListener('alerts-count', listener);
  });

  it('rebroadcasts lower count after dismissal', async () => {
    mockFetch.mockResolvedValue({ json: () => Promise.resolve([]) });
    const txs = [
      makeTxRow({ amount: 600000, done: 1 }),
    ];
    const events: number[] = [];
    const listener = (e: Event) => events.push((e as CustomEvent<number>).detail);
    window.addEventListener('alerts-count', listener);
    render(
      <AlertsPanel
        month="July 2026"
        summaries={[makeSummaryWithCats('July 2026', 1, 10_000_000, 4_000_000, { Food: 600000 })]}
        categories={[makeCategory('Food', 500000)]}
        transactions={txs}
        recurringTitles={[]}
      />,
    );
    await waitFor(() => {
      expect(screen.getByText(/Food is over budget/)).toBeInTheDocument();
    });
    screen.getAllByTitle('Dismiss')[0].click();
    await waitFor(() => {
      expect(events[events.length - 1]).toBe(0);
    });
    window.removeEventListener('alerts-count', listener);
  });
});

// ─── FIN-021: shared dismiss store + AlertsDrawer ────────────────────────────

describe('FIN-021 shared dismiss store', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetAlertsState();
    globalThis.fetch = mockFetch;
    mockFetch.mockResolvedValue({ json: () => Promise.resolve([]) });
    const store: Record<string, string> = {};
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation((key) => store[key] || null);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key, val) => { store[key] = val; });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  const makeTx = (over: Partial<Transaction> = {}): Transaction => ({
    id: 1,
    period_id: 1,
    month: 'July 2026',
    date: '2026-07-08',
    title: 'Steak',
    category: 'Food',
    amount: 600000,
    currency: 'IDR',
    type: 'cash',
    payment_method: 'cash',
    done: true,
    created_time: '2026-07-08T09:00:00Z',
    ...over,
  });

  const overBudgetProps = {
    month: 'July 2026',
    summaries: [makeSummaryWithCats('July 2026', 1, 10_000_000, 4_000_000, { Food: 600000 })],
    categories: [makeCategory('Food', 500000)],
    transactions: [makeTx()],
    recurringTitles: [],
  };

  it('dismiss in one AlertsPanel instance syncs another instance (single source of truth)', async () => {
    render(
      <>
        <AlertsPanel {...overBudgetProps} />
        <AlertsPanel {...overBudgetProps} />
      </>,
    );
    await waitFor(() => {
      expect(screen.getAllByText(/Food is over budget/)).toHaveLength(2);
    });
    screen.getAllByTitle('Dismiss')[0].click();
    await waitFor(() => {
      expect(screen.queryByText(/Food is over budget/)).not.toBeInTheDocument();
    });
  });

  it('anomaly pre-dismissed via shared store is filtered immediately', async () => {
    dismissAnomalyShared(99);
    mockFetch.mockResolvedValue({
      json: () => Promise.resolve([{
        id: 99, title: 'Big spike', category: 'Food', amount: 5000000, type: 'cash',
        created_time: '2026-07-08', reason: 'amount_spike' as const, severity: 'high' as const,
        detail: 'way more than usual',
      }]),
    });
    render(<AlertsPanel {...overBudgetProps} />);
    await waitFor(() => {
      expect(screen.getByText(/Food is over budget/)).toBeInTheDocument();
    });
    expect(screen.queryByText('Big spike')).not.toBeInTheDocument();
  });
});

describe('FIN-021 AlertsDrawer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetAlertsState();
    resetAlertsDataCache();
    const store: Record<string, string> = {};
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation((key) => store[key] || null);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key, val) => { store[key] = val; });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  function stubFetchByRoute(routes: Record<string, unknown>) {
    return vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      const match = Object.keys(routes).find((k) => url.includes(k));
      const payload = match ? routes[match] : [];
      return Promise.resolve({ ok: true, json: () => Promise.resolve(payload) } as any);
    }) as any;
  }

  it('closed initially; opens via drawer-open event and fetches alerts for the active month', async () => {
    const fetchStub = stubFetchByRoute({
      '/api/summary': [makeSummaryWithCats('July 2026', 1, 10_000_000, 4_000_000, {})],
      '/api/anomalies': [{
        id: 7, title: 'Weird txn', category: 'Food', amount: 900000, type: 'cash',
        created_time: '2026-07-09', reason: 'amount_spike' as const, severity: 'high' as const,
        detail: 'spike',
      }],
    });
    globalThis.fetch = fetchStub as any;

    render(<AlertsDrawer />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    openAlertsDrawer();
    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });
    await waitFor(() => {
      expect(screen.getByText('Weird txn')).toBeInTheDocument();
    });
    expect(fetchStub.mock.calls.some((c: unknown[]) => String(c[0]).includes('/api/anomalies?month=July'))).toBe(true);
  });

  it('shows error state with retry when fetch fails', async () => {
    globalThis.fetch = vi.fn(() => Promise.reject(new Error('network down'))) as any;
    render(<AlertsDrawer />);
    openAlertsDrawer();
    await waitFor(() => {
      expect(screen.getByText(/Gagal memuat alert/)).toBeInTheDocument();
    });
    globalThis.fetch = vi.fn(() => new Promise(() => {})) as any;
    fireEvent.click(screen.getByRole('button', { name: /coba lagi/i }));
    await waitFor(() => {
      expect(screen.getByRole('status')).toBeInTheDocument();
    });
  });

  it('renders empty state when active month has zero alerts and stays open', async () => {
    globalThis.fetch = stubFetchByRoute({
      '/api/summary': [makeSummaryWithCats('July 2026', 1, 10_000_000, 4_000_000, {})],
    });
    render(<AlertsDrawer />);
    openAlertsDrawer();
    await waitFor(() => {
      expect(screen.getByText("Semua alert tertangani")).toBeInTheDocument();
    });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('Escape closes the drawer and focus returns to the opener bell', async () => {
    const user = userEvent.setup();
    globalThis.fetch = vi.fn(() => new Promise(() => {})) as any;
    render(
      <>
        <button data-testid="bell" onClick={(e) => openAlertsDrawer(e.currentTarget)}>Bell</button>
        <AlertsDrawer />
      </>,
    );
    fireEvent.click(screen.getByTestId('bell'));
    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(screen.getByTestId('bell')).toHaveFocus();
    });
  });

  it('budget dismiss inside the drawer mutates the shared store', async () => {
    globalThis.fetch = stubFetchByRoute({
      '/api/summary': [makeSummaryWithCats('July 2026', 1, 10_000_000, 4_000_000, { Food: 600000 })],
      '/api/categories': [makeCategory('Food', 500000)],
      '/api/transactions': [{ id: 1, period_id: 1, title: 'Steak', category: 'Food', amount: 600000, type: 'cash', done: 1 }],
    });
    render(<AlertsDrawer />);
    openAlertsDrawer();
    await waitFor(() => {
      expect(screen.getByText(/Food is over budget/)).toBeInTheDocument();
    });
    screen.getByTitle('Dismiss').click();
    await waitFor(() => {
      expect(screen.queryByText(/Food is over budget/)).not.toBeInTheDocument();
    });
  });
});

describe('FinancialInsights', () => {
  it('flags unpaid transactions for the active period (period_id filter, not t.month)', () => {
    const txs = [
      { id: 1, period_id: 1, month: 'July 2026', title: 'Netflix', category: 'Tagihan', amount: 150000, type: 'cash', done: false },
      { id: 2, period_id: 1, month: 'July 2026', title: 'Gaji', category: 'Income', amount: 10000000, type: 'cash', done: true },
      // different period — must NOT count even though t.month label differs
      { id: 3, period_id: 2, month: 'August 2026', title: 'Old bill', category: 'Tagihan', amount: 200000, type: 'cash', done: false },
    ];
    render(
      <FinancialInsights
        transactions={txs as any}
        networth={[]}
        summaries={[makeSummary('July 2026', 10_000_000, 7_000_000, 1)]}
        categories={[]}
        activeMonth="July 2026"
      />,
    );
    expect(screen.getByText('Unpaid Transactions')).toBeInTheDocument();
    expect(screen.getByText(/1 unpaid bill totaling IDR 150,000/)).toBeInTheDocument();
  });

  it('shows All Caught Up when the active period has no unpaid transactions', () => {
    const txs = [
      { id: 1, period_id: 1, title: 'Netflix', category: 'Tagihan', amount: 150000, type: 'cash', done: true },
      // unpaid but belongs to another period
      { id: 2, period_id: 2, title: 'Old bill', category: 'Tagihan', amount: 200000, type: 'cash', done: false },
    ];
    render(
      <FinancialInsights
        transactions={txs as any}
        networth={[]}
        summaries={[makeSummary('July 2026', 10_000_000, 7_000_000, 1)]}
        categories={[]}
        activeMonth="July 2026"
      />,
    );
    expect(screen.getByText('All Caught Up')).toBeInTheDocument();
    expect(screen.queryByText('Unpaid Transactions')).not.toBeInTheDocument();
  });
});

// ─── UpcomingBills tests ────────────────────────────────────────────────────

import UpcomingBills from '../components/UpcomingBills';

function makeRecurring(overrides: Partial<any> = {}) {
  return {
    id: 1,
    title: 'Netflix',
    category: 'Tagihan',
    amount: 150000,
    type: 'cash',
    payment_method: 'Cash',
    done: false,
    active: true,
    end_date: null,
    created_at: '5',
    ...overrides,
  } as any;
}

function makeTx(overrides: Partial<any> = {}) {
  return {
    id: 900,
    period_id: 38,
    month: 'September 2026',
    date: '2026-08-21',
    title: 'Netflix',
    category: 'Tagihan',
    amount: 150000,
    currency: 'IDR',
    type: 'cash',
    payment_method: 'Cash',
    done: true,
    created_time: '2026-08-25T02:00:00.000Z',
    ...overrides,
  } as any;
}

describe('UpcomingBills', () => {
  it('renders bill rows with title and amount (live amount from period tx)', () => {
    render(
      <UpcomingBills
        recurring={[makeRecurring({ id: 1, title: 'Kontrakan', amount: 1150000, created_at: '4' })]}
        transactions={[makeTx({ id: 913, title: 'Kontrakan', amount: 1100000, done: false })]}
        activePeriodId={38}
        activeMonth="August 2026"
      />,
    );
    expect(screen.getByText('Kontrakan')).toBeInTheDocument();
    // real billed amount (1.1M) wins over template amount (1.15M)
    expect(screen.getAllByText('IDR 1,100,000').length).toBeGreaterThan(0);
    expect(screen.getByText(/pending/)).toBeInTheDocument();
  });

  it('derives paid status from the generated period transaction, not the template done flag', () => {
    render(
      <UpcomingBills
        recurring={[
          // template says done=true, but the period tx is unpaid → must render unpaid (no mint check)
          makeRecurring({ id: 1, title: 'StaleTpl', created_at: '22', done: true }),
        ]}
        transactions={[makeTx({ id: 950, title: 'StaleTpl', done: false })]}
        activePeriodId={38}
        activeMonth="August 2026"
      />,
    );
    expect(screen.getByText('StaleTpl')).toBeInTheDocument();
    expect(screen.getByText('OVERDUE')).toBeInTheDocument(); // due Jul 22 — past, unpaid
    // no line-through paid styling on the title
    const title = screen.getByText('StaleTpl');
    expect(title.className).not.toContain('line-through');
  });

  it('marks a bill paid when its period transaction is done even if template is done=false', () => {
    render(
      <UpcomingBills
        recurring={[makeRecurring({ id: 1, title: 'PaidLive', created_at: '28', done: false })]}
        transactions={[makeTx({ id: 951, title: 'PaidLive', done: true })]}
        activePeriodId={38}
        activeMonth="August 2026"
      />,
    );
    expect(screen.getByText('PaidLive')).toBeInTheDocument();
    expect(screen.queryByText('OVERDUE')).not.toBeInTheDocument();
    const title = screen.getByText('PaidLive');
    expect(title.className).toContain('line-through');
  });

  it('ignores transactions from other periods', () => {
    render(
      <UpcomingBills
        recurring={[makeRecurring({ id: 1, title: 'OtherPeriod', created_at: '22' })]}
        transactions={[makeTx({ id: 952, title: 'OtherPeriod', done: true, period_id: 37 })]}
        activePeriodId={38}
        activeMonth="August 2026"
      />,
    );
    // tx belongs to period 37, not the active 38 → bill stays unpaid → OVERDUE
    expect(screen.getByText('OVERDUE')).toBeInTheDocument();
  });

  it('calls onTogglePaid with the period tx id when a bill row is tapped', async () => {
    const onTogglePaid = vi.fn();
    render(
      <UpcomingBills
        recurring={[makeRecurring({ id: 1, title: 'TapMe', created_at: '28', done: false })]}
        transactions={[makeTx({ id: 953, title: 'TapMe', done: false })]}
        activePeriodId={38}
        activeMonth="August 2026"
        onTogglePaid={onTogglePaid}
      />,
    );
    const row = screen.getByRole('button', { name: /Mark TapMe as paid/i });
    await userEvent.click(row);
    expect(onTogglePaid).toHaveBeenCalledWith({ txId: 953, title: 'TapMe', amount: 150000, done: true });
  });

  it('does not render toggle affordance when onTogglePaid is absent', () => {
    render(
      <UpcomingBills
        recurring={[makeRecurring({ id: 1, title: 'NoToggle', created_at: '28', done: false })]}
        transactions={[makeTx({ id: 954, title: 'NoToggle', done: false })]}
        activePeriodId={38}
        activeMonth="August 2026"
      />,
    );
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('skips inactive recurring items and items past their end_date', () => {
    render(
      <UpcomingBills
        recurring={[
          makeRecurring({ id: 1, title: 'Paused', active: false }),
          makeRecurring({ id: 2, title: 'Ended', end_date: '2026-07' }), // active period Aug 2026 > end 2026-07
          makeRecurring({ id: 3, title: 'Still Active', end_date: '2026-09' }),
        ]}
        transactions={[]}
        activePeriodId={38}
        activeMonth="August 2026"
      />,
    );
    expect(screen.queryByText('Paused')).not.toBeInTheDocument();
    expect(screen.queryByText('Ended')).not.toBeInTheDocument();
    expect(screen.getByText('Still Active')).toBeInTheDocument();
  });

  it('renders nothing when no active recurring items exist', () => {
    const { container } = render(
      <UpcomingBills recurring={[makeRecurring({ active: false })]} transactions={[]} activePeriodId={38} activeMonth="August 2026" />,
    );
    expect(container.firstChild).toBeNull();
  });
});

// ─── TransactionDetailSheet swipe-to-dismiss tests ─────────────────────────

import TransactionDetailSheet from '../components/TransactionDetailSheet';

vi.mock('@/components/ui/dialog', () => ({
  Dialog: ({ children, open, onOpenChange }: any) => (
    <div data-testid="dialog" data-open={open}>{open ? children : null}</div>
  ),
  DialogContent: ({ children, onPointerDown, onPointerMove, onPointerUp, onPointerCancel, style }: any) => (
    <div
      data-testid="dialog-content"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      style={style}
    >
      {children}
    </div>
  ),
  DialogHeader: ({ children }: any) => <div>{children}</div>,
  DialogTitle: ({ children }: any) => <h2>{children}</h2>,
  DialogDescription: ({ children }: any) => <p>{children}</p>,
}));

function makeSheetTx(overrides: Partial<any> = {}) {
  return {
    id: 77,
    period_id: 38,
    month: 'September 2026',
    date: '2026-08-21',
    title: 'Kopi Kenangan',
    category: 'Makanan',
    amount: 28000,
    currency: 'IDR',
    type: 'cash',
    payment_method: 'Cash',
    done: true,
    created_time: '2026-08-25T02:00:00.000Z',
    ...overrides,
  } as any;
}

function pointerEvent(type: string, opts: { clientY?: number; clientX?: number; pointerType?: string; pointerId?: number } = {}) {
  return {
    type,
    pointerType: opts.pointerType ?? 'touch',
    pointerId: opts.pointerId ?? 1,
    clientX: opts.clientX ?? 0,
    clientY: opts.clientY ?? 0,
    bubbles: true,
    cancelable: true,
  } as any;
}

describe('TransactionDetailSheet', () => {
  const base = { open: true, onClose: vi.fn(), onToggleDone: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn(), onRepeat: vi.fn() };

  it('renders transaction details when open', () => {
    render(<TransactionDetailSheet {...base} transaction={makeSheetTx()} />);
    expect(screen.getByText('Kopi Kenangan')).toBeInTheDocument();
    expect(screen.getAllByText('IDR 28,000').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Cash').length).toBeGreaterThan(0);
  });

  it('calls onRepeat when the Repeat button is clicked', () => {
    render(<TransactionDetailSheet {...base} transaction={makeSheetTx()} />);
    fireEvent.click(screen.getByRole('button', { name: /repeat/i }));
    expect(base.onRepeat).toHaveBeenCalledTimes(1);
    expect(base.onRepeat).toHaveBeenCalledWith(expect.objectContaining({ id: 77, title: 'Kopi Kenangan' }));
  });

  it('calls onClose when dragged down past the dismiss threshold', () => {
    const onClose = vi.fn();
    render(<TransactionDetailSheet {...base} onClose={onClose} transaction={makeSheetTx()} />);
    const el = screen.getByTestId('dialog-content');
    fireEvent.pointerDown(el, pointerEvent('pointerdown', { clientY: 300 }));
    fireEvent.pointerMove(el, pointerEvent('pointermove', { clientY: 350 }));
    fireEvent.pointerMove(el, pointerEvent('pointermove', { clientY: 420 }));
    fireEvent.pointerUp(el, pointerEvent('pointerup', { clientY: 420 }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('springs back (no onClose) on a short drag', () => {
    const onClose = vi.fn();
    render(<TransactionDetailSheet {...base} onClose={onClose} transaction={makeSheetTx()} />);
    const el = screen.getByTestId('dialog-content');
    fireEvent.pointerDown(el, pointerEvent('pointerdown', { clientY: 300 }));
    fireEvent.pointerMove(el, pointerEvent('pointermove', { clientY: 320 }));
    fireEvent.pointerUp(el, pointerEvent('pointerup', { clientY: 320 }));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('ignores mouse drags (desktop uses X button)', () => {
    const onClose = vi.fn();
    render(<TransactionDetailSheet {...base} onClose={onClose} transaction={makeSheetTx()} />);
    const el = screen.getByTestId('dialog-content');
    fireEvent.pointerDown(el, pointerEvent('pointerdown', { clientY: 300, pointerType: 'mouse' }));
    fireEvent.pointerMove(el, pointerEvent('pointermove', { clientY: 420, pointerType: 'mouse' }));
    fireEvent.pointerUp(el, pointerEvent('pointerup', { clientY: 420, pointerType: 'mouse' }));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('ignores horizontal swipes (lateral, not dismiss)', () => {
    const onClose = vi.fn();
    render(<TransactionDetailSheet {...base} onClose={onClose} transaction={makeSheetTx()} />);
    const el = screen.getByTestId('dialog-content');
    fireEvent.pointerDown(el, pointerEvent('pointerdown', { clientY: 300, clientX: 100 }));
    fireEvent.pointerMove(el, pointerEvent('pointermove', { clientY: 305, clientX: 250 }));
    fireEvent.pointerUp(el, pointerEvent('pointerup', { clientY: 305, clientX: 250 }));
    expect(onClose).not.toHaveBeenCalled();
  });
});

// ─── FIN-022: persistent alert state (server-backed store) ───────────────────

describe('FIN-022 persistent alert state', () => {
  function stubRoutes(routes: Record<string, unknown>) {
    return vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      const match = Object.keys(routes).find((k) => url.includes(k));
      const payload = match ? routes[match] : [];
      return Promise.resolve({ ok: true, json: () => Promise.resolve(payload) } as any);
    }) as any;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    resetAlertsState();
    resetAlertsDataCache();
    globalThis.fetch = mockFetch;
    mockFetch.mockResolvedValue({ json: () => Promise.resolve([]) });
    const store: Record<string, string> = {};
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation((key) => store[key] || null);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key, val) => { store[key] = val; });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation((key) => { delete store[key]; });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  const makeTx = (over: Partial<Transaction> = {}): Transaction => ({
    id: 1,
    period_id: 1,
    month: 'July 2026',
    date: '2026-07-08',
    title: 'Steak',
    category: 'Food',
    amount: 600000,
    currency: 'IDR',
    type: 'cash',
    payment_method: 'cash',
    done: true,
    created_time: '2026-07-08T09:00:00Z',
    ...over,
  });

  const overBudgetProps = {
    month: 'July 2026',
    summaries: [makeSummaryWithCats('July 2026', 1, 10_000_000, 4_000_000, { Food: 600000 })],
    categories: [makeCategory('Food', 500000)],
    transactions: [makeTx()],
    recurringTitles: [],
  };

  const anomalyProps = {
    ...overBudgetProps,
    anomalies: [{
      id: 5, title: 'Big spike', category: 'Food', amount: 5000000, type: 'cash',
      created_time: '2026-07-08', reason: 'amount_spike' as const, severity: 'high' as const,
      detail: 'way more than usual',
    }],
  };

  function postCallsToAlertsState() {
    return mockFetch.mock.calls.filter(
      (c: unknown[]) =>
        String(c[0]).includes('/api/alerts/state') && (c[1] as any)?.method === 'POST',
    );
  }

  it('anomaly dismissal uses the stable key a:{tx_id} and persists across remount', async () => {
    const { unmount } = render(<AlertsPanel {...anomalyProps} />);
    await waitFor(() => {
      expect(screen.getByText('Big spike')).toBeInTheDocument();
    });
    screen.getAllByTitle('Dismiss')[0].click();
    await waitFor(() => {
      expect(screen.queryByText('Big spike')).not.toBeInTheDocument();
    });
    const posts = postCallsToAlertsState();
    expect(posts.length).toBeGreaterThanOrEqual(1);
    expect(JSON.parse((posts[0][1] as any).body)).toEqual({ keys: ['a:5'] });
    unmount();

    // Fresh module state — only the server snapshot can keep it dismissed.
    resetAlertsState();
    mockFetch.mockImplementation(((input: RequestInfo | URL) => {
      if (String(input).includes('/api/alerts/state')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ dismissed: ['a:5'] }) });
      }
      return Promise.resolve({ json: () => Promise.resolve([]) });
    }) as any);
    render(<AlertsPanel {...anomalyProps} />);
    await waitFor(() => {
      expect(screen.queryByText('Big spike')).not.toBeInTheDocument();
    });
    expect(screen.getByText(/Food is over budget/)).toBeInTheDocument();
  });

  it('budget dismissal persists across remount with per-period key {period_id}:{category}', async () => {
    const { unmount } = render(<AlertsPanel {...overBudgetProps} />);
    await waitFor(() => {
      expect(screen.getByText(/Food is over budget/)).toBeInTheDocument();
    });
    screen.getAllByTitle('Dismiss')[0].click();
    await waitFor(() => {
      expect(screen.queryByText(/Food is over budget/)).not.toBeInTheDocument();
    });
    const posts = postCallsToAlertsState();
    expect(JSON.parse((posts[0][1] as any).body)).toEqual({ keys: ['1:Food'] });
    unmount();

    resetAlertsState();
    mockFetch.mockImplementation(((input: RequestInfo | URL) => {
      if (String(input).includes('/api/alerts/state')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ dismissed: ['1:Food'] }) });
      }
      return Promise.resolve({ json: () => Promise.resolve([]) });
    }) as any);
    render(<AlertsPanel {...overBudgetProps} />);
    await waitFor(() => {
      expect(screen.queryByText(/Food is over budget/)).not.toBeInTheDocument();
    });
  });

  it('legacy localStorage mirror migrates to the server once, then is removed (AC-7)', async () => {
    localStorage.setItem('budget-alerts-dismissed', JSON.stringify({ '1:Food': true }));
    mockFetch.mockImplementation(((input: RequestInfo | URL, init?: any) => {
      if (String(input).includes('/api/alerts/state')) {
        if (init?.method === 'POST') {
          return Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true }) });
        }
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ dismissed: [] }) });
      }
      return Promise.resolve({ json: () => Promise.resolve([]) });
    }) as any);
    render(<AlertsPanel {...overBudgetProps} />);
    await waitFor(() => {
      // Merged optimistically at hydration, before/without the server roundtrip.
      expect(screen.queryByText(/Food is over budget/)).not.toBeInTheDocument();
    });
    const posts = postCallsToAlertsState();
    expect(posts.length).toBe(1);
    expect(JSON.parse((posts[0][1] as any).body)).toEqual({ keys: ['1:Food'] });
    await waitFor(() => {
      // Mirror removed only after the POST succeeded; failure keeps it (retry next load).
      expect(localStorage.getItem('budget-alerts-dismissed')).toBeNull();
    });
  });

  it('POST failure keeps the optimistic in-memory dismissal (degraded mode, AC-2 fallback)', async () => {
    mockFetch.mockImplementation(((input: RequestInfo | URL, init?: any) => {
      if (String(input).includes('/api/alerts/state') && init?.method === 'POST') {
        return Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({}) });
      }
      return Promise.resolve({ json: () => Promise.resolve([]) });
    }) as any);
    render(
      <>
        <AlertsPanel {...overBudgetProps} />
        <AlertsPanel {...overBudgetProps} />
      </>,
    );
    await waitFor(() => {
      expect(screen.getAllByText(/Food is over budget/)).toHaveLength(2);
    });
    screen.getAllByTitle('Dismiss')[0].click();
    await waitFor(() => {
      // Optimistic: drops immediately in BOTH instances.
      expect(screen.queryByText(/Food is over budget/)).not.toBeInTheDocument();
    });
    // Give the failed POST a tick, then assert the dismissal is NOT rolled back
    // (same in-memory fallback contract as the localStorage try/catch era).
    await Promise.resolve();
    expect(screen.queryByText(/Food is over budget/)).not.toBeInTheDocument();
  });

  it('GET failure at load keeps alerts visible (default undismissed state)', async () => {
    mockFetch.mockImplementation(((input: RequestInfo | URL) => {
      if (String(input).includes('/api/alerts/state')) {
        return Promise.reject(new Error('server down'));
      }
      return Promise.resolve({ json: () => Promise.resolve([]) });
    }) as any);
    render(<AlertsPanel {...overBudgetProps} />);
    await waitFor(() => {
      expect(screen.getByText(/Food is over budget/)).toBeInTheDocument();
    });
  });

  it('mark-all-read dismisses every visible alert in one bulk POST; restore reverses it (AC-6)', async () => {
    globalThis.fetch = stubRoutes({
      '/api/summary': [makeSummaryWithCats('July 2026', 1, 10_000_000, 4_000_000, { Food: 600000 })],
      '/api/categories': [makeCategory('Food', 500000)],
      '/api/transactions': [makeTx()],
      '/api/recurring-transactions': [],
      '/api/anomalies': [{
        id: 7, title: 'Weird txn', category: 'Food', amount: 900000, type: 'cash',
        created_time: '2026-07-09', reason: 'amount_spike' as const, severity: 'high' as const,
        detail: 'spike',
      }],
    }) as any;
    render(
      <>
        <button data-testid="bell" onClick={(e) => openAlertsDrawer(e.currentTarget)}>Bell</button>
        <AlertsDrawer />
      </>,
    );
    fireEvent.click(screen.getByTestId('bell'));
    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });
    await waitFor(() => {
      expect(screen.getByText('Weird txn')).toBeInTheDocument();
      expect(screen.getByText(/Food is over budget/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('mark-all-read'));
    await waitFor(() => {
      expect(screen.getAllByText('Semua alert ditandai').length).toBeGreaterThan(0);
    });
    expect(screen.queryByText('Weird txn')).not.toBeInTheDocument();
    expect(screen.queryByText(/Food is over budget/)).not.toBeInTheDocument();
    // Footer hidden (not disabled) at 0 alerts.
    expect(screen.queryByTestId('mark-all-read')).not.toBeInTheDocument();

    const posts = (globalThis.fetch as any).mock.calls.filter(
      (c: unknown[]) =>
        String(c[0]).includes('/api/alerts/state') && (c[1] as any)?.method === 'POST',
    );
    expect(posts.length).toBe(1); // one bulk request, never N
    expect(JSON.parse((posts[0][1] as any).body).keys).toEqual(
      expect.arrayContaining(['a:7', '1:Food']),
    );

    fireEvent.click(screen.getByTestId('restore-all-alerts'));
    await waitFor(() => {
      expect(screen.getByText('Weird txn')).toBeInTheDocument();
      expect(screen.getByText(/Food is over budget/)).toBeInTheDocument();
    });
    const deletes = (globalThis.fetch as any).mock.calls.filter(
      (c: unknown[]) =>
        String(c[0]).includes('/api/alerts/state') && (c[1] as any)?.method === 'DELETE',
    );
    expect(deletes.length).toBe(1);
  });

  it('footer bulk action is absent when there are no alerts (hidden, not disabled)', async () => {
    globalThis.fetch = stubRoutes({
      '/api/summary': [makeSummaryWithCats('July 2026', 1, 10_000_000, 4_000_000, {})],
      '/api/categories': [],
      '/api/transactions': [],
      '/api/recurring-transactions': [],
    }) as any;
    render(<AlertsDrawer />);
    openAlertsDrawer();
    await waitFor(() => {
      expect(screen.getByText("Semua alert tertangani")).toBeInTheDocument();
    });
    expect(screen.queryByTestId('mark-all-read')).not.toBeInTheDocument();
  });
});
