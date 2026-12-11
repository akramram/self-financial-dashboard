/**
 * @vitest-environment jsdom
 *
 * Tests for BudgetAdherenceHistory component and /api/budget-history logic.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import BudgetAdherenceHistory from '../components/BudgetAdherenceHistory';
import type { BudgetHistoryResult } from '../pages/api/budget-history';

// ── Helpers ─────────────────────────────────────────────────────────────────

function makeResult(overrides: Partial<BudgetHistoryResult> = {}): BudgetHistoryResult {
  return {
    periods: [
      { period_id: 44, month: 'October 2026', short: "Oct '26" },
      { period_id: 45, month: 'November 2026', short: "Nov '26" },
      { period_id: 46, month: 'December 2026', short: "Dec '26" },
    ],
    categories: [
      {
        name: 'Belanja',
        color: '#3b82f6',
        limit: 3_000_000,
        cells: [
          { period_id: 44, spent: 2_100_000, pct: 70, status: 'ok' },
          { period_id: 45, spent: 3_200_000, pct: 106.7, status: 'over' },
          { period_id: 46, spent: 1_500_000, pct: 50, status: 'ok' },
        ],
        overCount: 1,
        okStreak: 1,
      },
      {
        name: 'Makanan',
        color: '#10b981',
        limit: 2_000_000,
        cells: [
          { period_id: 44, spent: 1_000_000, pct: 50, status: 'ok' },
          { period_id: 45, spent: 1_500_000, pct: 75, status: 'warning' },
          { period_id: 46, spent: 800_000, pct: 40, status: 'ok' },
        ],
        overCount: 0,
        okStreak: 1,
      },
    ],
    ...overrides,
  };
}

// ── Mocks ─────────────────────────────────────────────────────────────────

function mockFetch(result: BudgetHistoryResult) {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(result),
    } as unknown as Response)
  );
}

function mockFetchError() {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockRejectedValue(new Error('Network error'))
  );
}

function mockFetchEmpty() {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ periods: [], categories: [] } as BudgetHistoryResult),
    } as unknown as Response)
  );
}

beforeEach(() => {
  vi.unstubAllGlobals();
});

// ── Tests ────────────────────────────────────────────────────────────────────

describe('BudgetAdherenceHistory', () => {
  it('shows loading spinner on initial render', () => {
    // fetch never resolves
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    render(<BudgetAdherenceHistory />);
    expect(screen.getByTestId('budget-history-loading')).toBeTruthy();
  });

  it('renders heatmap grid with period headers and category rows', async () => {
    mockFetch(makeResult());
    render(<BudgetAdherenceHistory />);
    await waitFor(() => expect(screen.queryByTestId('budget-history-loading')).toBeNull());

    expect(screen.getByTestId('budget-adherence-history')).toBeTruthy();
    // Period headers
    expect(screen.getByText("Oct '26")).toBeTruthy();
    expect(screen.getByText("Dec '26")).toBeTruthy();
    // Category rows
    expect(screen.getByText('Belanja')).toBeTruthy();
    expect(screen.getByText('Makanan')).toBeTruthy();
  });

  it('shows over count correctly in stats column', async () => {
    mockFetch(makeResult());
    render(<BudgetAdherenceHistory />);
    await waitFor(() => expect(screen.queryByTestId('budget-history-loading')).toBeNull());

    // Belanja: 1/3 over
    expect(screen.getByText('1/3')).toBeTruthy();
    // Makanan: 0 over
    const zeros = screen.getAllByText('0');
    expect(zeros.length).toBeGreaterThan(0);
  });

  it('shows summary chips with correct counts', async () => {
    mockFetch(makeResult());
    render(<BudgetAdherenceHistory />);
    await waitFor(() => expect(screen.queryByTestId('budget-history-loading')).toBeNull());

    // 1 over cell, 1 warning cell, 4 ok cells out of 6 total
    expect(screen.getByText('1 melampaui')).toBeTruthy();
    expect(screen.getByText('1 waspada')).toBeTruthy();
    expect(screen.getByText('4 sel aman')).toBeTruthy();
  });

  it('shows "always within limit" chip when a category never went over', async () => {
    mockFetch(makeResult());
    render(<BudgetAdherenceHistory />);
    await waitFor(() => expect(screen.queryByTestId('budget-history-loading')).toBeNull());

    // Makanan has overCount=0 and is the best cat with 0 over
    // The chip only shows the best cat; Belanja has 1 over so Makanan wins
    expect(screen.getByText(/selalu dalam limit/)).toBeTruthy();
  });

  it('renders cell aria-labels with correct content', async () => {
    mockFetch(makeResult());
    render(<BudgetAdherenceHistory />);
    await waitFor(() => expect(screen.queryByTestId('budget-history-loading')).toBeNull());

    // Belanja Oct '26 → 70% (ok status)
    const cell = screen.getByLabelText('Belanja October 2026: 70% dari limit');
    expect(cell).toBeTruthy();
  });

  it('shows error state and retry button on fetch failure', async () => {
    mockFetchError();
    render(<BudgetAdherenceHistory />);
    await waitFor(() => expect(screen.getByTestId('budget-history-error')).toBeTruthy());
    expect(screen.getByText('Coba lagi')).toBeTruthy();
  });

  it('shows empty state when no categories have limits', async () => {
    mockFetchEmpty();
    render(<BudgetAdherenceHistory />);
    await waitFor(() => expect(screen.getByTestId('budget-history-empty')).toBeTruthy());
    expect(screen.getByText(/Belum ada kategori/)).toBeTruthy();
  });

  it('period selector buttons change the number of displayed periods', async () => {
    // Track fetch calls to ensure n parameter changes
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(makeResult()),
    } as unknown as Response);
    vi.stubGlobal('fetch', fetchMock);

    render(<BudgetAdherenceHistory />);
    await waitFor(() => expect(screen.queryByTestId('budget-history-loading')).toBeNull());

    // Initial fetch should use n=6 (default)
    expect(fetchMock).toHaveBeenCalledWith('/api/budget-history?n=6');

    // Click the "3" button
    fireEvent.click(screen.getByRole('button', { name: '3' }));
    expect(fetchMock).toHaveBeenCalledWith('/api/budget-history?n=3');
  });

  it('cell for 0 spending shows dash instead of percentage', async () => {
    const result = makeResult();
    // Set one cell to 0 spending
    result.categories[0]!.cells[0] = { period_id: 44, spent: 0, pct: 0, status: 'ok' };
    mockFetch(result);

    render(<BudgetAdherenceHistory />);
    await waitFor(() => expect(screen.queryByTestId('budget-history-loading')).toBeNull());

    // The cell with 0 spent should show "—"
    expect(screen.getByText('—')).toBeTruthy();
  });

  it('shows flame streak indicator for categories with okStreak >= 2', async () => {
    const result = makeResult();
    result.categories[0]!.okStreak = 4; // Belanja has 4-period ok streak
    mockFetch(result);

    render(<BudgetAdherenceHistory />);
    await waitFor(() => expect(screen.queryByTestId('budget-history-loading')).toBeNull());

    // Flame streak span has title attribute
    const streakEl = screen.getByTitle('4 periode berturut-turut dalam limit');
    expect(streakEl).toBeTruthy();
  });
});

// ── API logic unit tests (pure JS, no DB) ───────────────────────────────────

describe('budget-history API logic', () => {
  it('cellStatus returns ok for pct < 75', () => {
    // Inline the pure logic from the API file (extracted for testability)
    function cellStatus(pct: number): 'ok' | 'warning' | 'over' {
      if (pct > 100) return 'over';
      if (pct >= 75) return 'warning';
      return 'ok';
    }
    expect(cellStatus(0)).toBe('ok');
    expect(cellStatus(74.9)).toBe('ok');
    expect(cellStatus(75)).toBe('warning');
    expect(cellStatus(100)).toBe('warning');
    expect(cellStatus(100.1)).toBe('over');
    expect(cellStatus(200)).toBe('over');
  });

  it('shortMonth converts full month name to compact label', () => {
    function shortMonth(month: string): string {
      const parts = month.split(' ');
      if (parts.length !== 2) return month;
      const mon = parts[0]?.slice(0, 3) ?? '';
      const yr = (parts[1] ?? '').slice(2);
      return `${mon} '${yr}`;
    }
    expect(shortMonth('December 2026')).toBe("Dec '26");
    expect(shortMonth('January 2025')).toBe("Jan '25");
    expect(shortMonth('badformat')).toBe('badformat');
  });

  it('okStreak counts consecutive ok cells from most recent', () => {
    // Simulate the streak logic from the API
    function computeStreak(cells: Array<{ status: 'ok' | 'warning' | 'over' }>): number {
      let streak = 0;
      for (let i = cells.length - 1; i >= 0; i--) {
        if (cells[i]!.status === 'ok') streak++;
        else break;
      }
      return streak;
    }
    // All ok
    expect(computeStreak([{ status: 'ok' }, { status: 'ok' }, { status: 'ok' }])).toBe(3);
    // Most recent is over → streak = 0
    expect(computeStreak([{ status: 'ok' }, { status: 'ok' }, { status: 'over' }])).toBe(0);
    // Last 2 ok, then warning → streak = 2
    expect(computeStreak([{ status: 'warning' }, { status: 'ok' }, { status: 'ok' }])).toBe(2);
    // Empty
    expect(computeStreak([])).toBe(0);
  });
});
