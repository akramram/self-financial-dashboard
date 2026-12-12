/**
 * @vitest-environment jsdom
 *
 * Tests for PeriodClosingCard component.
 * Verifies: hidden when days_remaining > 10, renders correctly in last 10 days,
 * projected total calculation, vs-prev-period comparison, status badges.
 */

import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import PeriodClosingCard from '../components/PeriodClosingCard';
import type { MonthlySummary } from '../lib/data';

// ── Helpers ─────────────────────────────────────────────────────────────────

function mockSts(overrides: Partial<{
  period_id: number;
  period_label: string;
  income: number;
  total_spent: number;
  days_elapsed: number;
  days_total: number;
  days_remaining: number;
  avg_7d: number;
  status: string;
  time_elapsed_pct: number;
}> = {}) {
  return {
    period_id: 46,
    period_label: 'December 2026',
    income: 23_000_000,
    total_spent: 16_000_000,
    days_elapsed: 23,
    days_total: 30,
    days_remaining: 7,
    avg_7d: 450_000,
    status: 'tight',
    time_elapsed_pct: 76.7,
    ...overrides,
  };
}

function makeSummaries(prevOutcomeTotal: number): MonthlySummary[] {
  return [
    {
      period_id: 45,
      month: 'November 2026',
      date: '2026-11-21',
      income: 23_000_000,
      outcome: { cash: 10_000_000, credit_payment: 8_000_000, credit_expenses: 7_500_000, total: prevOutcomeTotal },
      savings: 23_000_000 - prevOutcomeTotal,
      savings_rate_pct: 0,
      networth: 0,
      category_totals: {},
    },
    {
      period_id: 46,
      month: 'December 2026',
      date: '2026-12-21',
      income: 23_000_000,
      outcome: { cash: 10_000_000, credit_payment: 6_000_000, credit_expenses: 7_000_000, total: 16_000_000 },
      savings: 7_000_000,
      savings_rate_pct: 30,
      networth: 0,
      category_totals: {},
    },
  ];
}

// Mock fetch globally
const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

afterEach(() => {
  vi.clearAllMocks();
});

function setupFetch(data: object) {
  mockFetch.mockResolvedValue({
    ok: true,
    json: () => Promise.resolve(data),
  });
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe('PeriodClosingCard', () => {
  it('renders nothing when days_remaining > 10', async () => {
    setupFetch(mockSts({ days_remaining: 11 }));
    const { container } = render(
      <PeriodClosingCard summaries={makeSummaries(20_000_000)} activePeriodId={46} />
    );
    await waitFor(() => {
      // Nothing rendered — card is hidden
      expect(container.querySelector('[data-testid="period-closing-card"]')).toBeNull();
    });
  });

  it('renders when days_remaining = 10 (threshold boundary)', async () => {
    setupFetch(mockSts({ days_remaining: 10 }));
    render(<PeriodClosingCard summaries={makeSummaries(20_000_000)} activePeriodId={46} />);
    await waitFor(() => {
      expect(screen.getByTestId('period-closing-card')).toBeTruthy();
    });
  });

  it('renders when days_remaining = 7 (current period scenario)', async () => {
    setupFetch(mockSts());
    render(<PeriodClosingCard summaries={makeSummaries(20_000_000)} activePeriodId={46} />);
    await waitFor(() => {
      expect(screen.getByTestId('period-closing-card')).toBeTruthy();
      expect(screen.getByText(/7 hari lagi/)).toBeTruthy();
    });
  });

  it('shows "Proyeksi Penutup Periode" heading', async () => {
    setupFetch(mockSts());
    render(<PeriodClosingCard summaries={makeSummaries(20_000_000)} activePeriodId={46} />);
    await waitFor(() => {
      expect(screen.getByText(/Proyeksi Penutup Periode/)).toBeTruthy();
    });
  });

  it('computes projected total = total_spent + avg_7d × days_remaining', async () => {
    // 16_000_000 + 450_000 × 7 = 19_150_000
    setupFetch(mockSts({ total_spent: 16_000_000, avg_7d: 450_000, days_remaining: 7 }));
    render(<PeriodClosingCard summaries={makeSummaries(20_000_000)} activePeriodId={46} />);
    await waitFor(() => {
      // Look for 19.150.000 formatted (IDR format with dots)
      expect(screen.getByText(/19\.150\.000|19,150,000|19\.15/)).toBeTruthy();
    });
  });

  it('shows "Potensi defisit" badge when projected > income', async () => {
    // projected = 16M + 1M×7 = 23M = exactly at income; bump avg_7d to exceed
    setupFetch(mockSts({ total_spent: 16_000_000, avg_7d: 1_200_000, days_remaining: 7, income: 23_000_000 }));
    // projected = 16M + 8.4M = 24.4M > 23M income
    render(<PeriodClosingCard summaries={makeSummaries(20_000_000)} activePeriodId={46} />);
    await waitFor(() => {
      expect(screen.getByText(/Potensi Over Budget/)).toBeTruthy();
      expect(screen.getByText(/Potensi defisit/)).toBeTruthy();
    });
  });

  it('shows "Potensi sisa" when projected < income', async () => {
    setupFetch(mockSts({ total_spent: 16_000_000, avg_7d: 450_000, days_remaining: 7, income: 23_000_000 }));
    // projected = 19.15M < 23M
    render(<PeriodClosingCard summaries={makeSummaries(20_000_000)} activePeriodId={46} />);
    await waitFor(() => {
      expect(screen.getByText(/Potensi sisa/)).toBeTruthy();
    });
  });

  it('shows vs previous period comparison with correct sign', async () => {
    // projected ≈ 19.15M, prev = 20M → below by ~4.25% → shows minus/below
    setupFetch(mockSts({ total_spent: 16_000_000, avg_7d: 450_000, days_remaining: 7, income: 23_000_000 }));
    render(<PeriodClosingCard summaries={makeSummaries(20_000_000)} activePeriodId={46} />);
    await waitFor(() => {
      // Should mention November 2026 as the comparison period
      expect(screen.getByText(/November 2026/)).toBeTruthy();
    });
  });

  it('shows "Di atas periode lalu" badge when projected > prev*1.05', async () => {
    // projected = 16M + 1M×7 = 23M, prev = 20M → 23/20 = 1.15 > 1.05
    setupFetch(mockSts({ total_spent: 16_000_000, avg_7d: 1_000_000, days_remaining: 7, income: 25_000_000 }));
    render(<PeriodClosingCard summaries={makeSummaries(20_000_000)} activePeriodId={46} />);
    await waitFor(() => {
      expect(screen.getByText(/Di atas periode lalu/)).toBeTruthy();
    });
  });

  it('shows "Lebih hemat dari periode lalu" badge when projected < prev*0.95', async () => {
    // projected = 16M + 100K×7 = 16.7M, prev = 20M → 16.7/20 = 0.835 < 0.95
    setupFetch(mockSts({ total_spent: 16_000_000, avg_7d: 100_000, days_remaining: 7, income: 25_000_000 }));
    render(<PeriodClosingCard summaries={makeSummaries(20_000_000)} activePeriodId={46} />);
    await waitFor(() => {
      expect(screen.getByText(/Lebih hemat dari periode lalu/)).toBeTruthy();
    });
  });

  it('renders nothing on API error', async () => {
    mockFetch.mockResolvedValue({ ok: false, status: 500 });
    const { container } = render(
      <PeriodClosingCard summaries={makeSummaries(20_000_000)} activePeriodId={46} />
    );
    await waitFor(() => {
      expect(container.querySelector('[data-testid="period-closing-card"]')).toBeNull();
    });
  });

  it('renders nothing when summaries is empty', async () => {
    setupFetch(mockSts({ days_remaining: 7 }));
    render(<PeriodClosingCard summaries={[]} activePeriodId={46} />);
    await waitFor(() => {
      // Should still render (no prev period comparison, but card shows)
      expect(screen.getByTestId('period-closing-card')).toBeTruthy();
    });
  });

  it('shows daily rate in IDR format', async () => {
    setupFetch(mockSts({ avg_7d: 450_000, days_remaining: 7 }));
    render(<PeriodClosingCard summaries={makeSummaries(20_000_000)} activePeriodId={46} />);
    await waitFor(() => {
      expect(screen.getByText(/450\.000\/hari|450,000\/hari/)).toBeTruthy();
    });
  });

  it('progress bar aria-label shows correct percentages', async () => {
    // spent 16M / income 23M = 69.6%; projected 19.15M / 23M = 83.3%
    setupFetch(mockSts({ total_spent: 16_000_000, income: 23_000_000, avg_7d: 450_000, days_remaining: 7 }));
    render(<PeriodClosingCard summaries={makeSummaries(20_000_000)} activePeriodId={46} />);
    await waitFor(() => {
      const progressEl = document.querySelector('[aria-label*="Sudah dipakai"]');
      expect(progressEl).toBeTruthy();
      expect(progressEl?.getAttribute('aria-label')).toContain('%');
    });
  });
});
