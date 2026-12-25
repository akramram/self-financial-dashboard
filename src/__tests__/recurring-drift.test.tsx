/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import RecurringPriceDriftPanel from '../components/RecurringPriceDriftPanel';
import { detectBillDrift, normalizeBillTitle, type BillSeriesInput } from '../lib/recurring-drift';

function series(title: string, amounts: [string, number][], templateAmount = amounts[amounts.length - 1][1]): BillSeriesInput {
  return {
    title,
    category: 'Tagihan',
    templateAmount,
    points: amounts.map(([month, amount], i) => ({
      period_id: i + 1,
      month,
      start_date: `2026-${String(i + 1).padStart(2, '0')}-21`,
      amount,
    })),
  };
}

describe('detectBillDrift', () => {
  it('flags an increase above threshold vs median of prior periods', () => {
    const r = detectBillDrift([series('Internet', [['Jul 2026', 400000], ['Aug 2026', 400000], ['Sep 2026', 400000], ['Oct 2026', 460000]])]);
    expect(r.changedCount).toBe(1);
    expect(r.upCount).toBe(1);
    expect(r.items[0].direction).toBe('up');
    expect(r.items[0].baseline).toBe(400000);
    expect(r.items[0].delta).toBe(60000);
    expect(r.items[0].pct).toBeCloseTo(15, 5);
    expect(r.items[0].sinceMonth).toBe('Oct 2026');
    expect(r.monthlyUpTotal).toBe(60000);
  });

  it('ignores small fluctuations below 5%', () => {
    const r = detectBillDrift([series('Listrik', [['May 2026', 200000], ['Jun 2026', 200000], ['Jul 2026', 203000]])]);
    expect(r.changedCount).toBe(0);
    expect(r.stableCount).toBe(1);
  });

  it('flags a decrease and reports monthlyDownTotal as positive magnitude', () => {
    const r = detectBillDrift([series('Internet', [['Jul 2026', 358483], ['Aug 2026', 358483], ['Sep 2026', 358483], ['Oct 2026', 277000]])]);
    expect(r.downCount).toBe(1);
    expect(r.items[0].direction).toBe('down');
    expect(r.monthlyDownTotal).toBeCloseTo(81483, 5);
  });

  it('falls back to template amount when only one payment exists', () => {
    const r = detectBillDrift([series('Internet', [['Dec 2026', 277000]], 358483)]);
    expect(r.changedCount).toBe(1);
    expect(r.items[0].baseline).toBe(358483);
    expect(r.items[0].periodsCompared).toBe(1);
  });

  it('detects a sustained drop across the latest window and dates it', () => {
    const r = detectBillDrift([
      series('Internet', [
        ['Jul 2026', 358483],
        ['Aug 2026', 358483],
        ['Sep 2026', 358483],
        ['Oct 2026', 274725],
        ['Nov 2026', 277500],
        ['Dec 2026', 277000],
      ]),
    ]);
    expect(r.changedCount).toBe(1);
    expect(r.items[0].direction).toBe('down');
    expect(r.items[0].baseline).toBe(358483);
    expect(r.items[0].sinceMonth).toBe('Oct 2026');
  });

  it('skips series without any paid points', () => {
    const r = detectBillDrift([{ title: 'Cicilan Mesin Air', category: null, templateAmount: 616666, points: [] }]);
    expect(r.checkedCount).toBe(0);
    expect(r.changedCount).toBe(0);
  });

  it('uses median so one-off spike does not skew baseline', () => {
    const r = detectBillDrift([
      series('Zakat', [['Jun 2026', 250000], ['Jul 2026', 250000], ['Aug 2026', 900000], ['Sep 2026', 250000], ['Oct 2026', 400000]]),
    ]);
    expect(r.changedCount).toBe(1);
    expect(r.items[0].baseline).toBe(250000);
    expect(r.items[0].current).toBe(400000);
  });

  it('normalizes titles for matching', () => {
    expect(normalizeBillTitle('  Kontrakan  ')).toBe('kontrakan');
    expect(normalizeBillTitle('Cicilan   Hybrid')).toBe('cicilan hybrid');
  });
});

describe('RecurringPriceDriftPanel', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const mockFetch = (body: unknown, ok = true) => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok, json: async () => body }),
    );
  };

  it('renders changed bills with direction and amounts', async () => {
    mockFetch({
      checkedCount: 3,
      stableCount: 2,
      changedCount: 1,
      upCount: 0,
      downCount: 1,
      monthlyUpTotal: 0,
      monthlyDownTotal: 81483,
      items: [
        {
          title: 'Internet',
          category: 'Tagihan',
          direction: 'down',
          templateAmount: 358483,
          current: 277000,
          baseline: 358483,
          delta: -81483,
          pct: -22.73,
          sinceMonth: 'October 2026',
          periodsCompared: 3,
        },
      ],
    });
    render(<RecurringPriceDriftPanel />);
    await waitFor(() => expect(screen.getByText('Internet')).toBeTruthy());
    expect(screen.getByText('1 berubah')).toBeTruthy();
    expect(screen.getByText(/22\.7/)).toBeTruthy();
    expect(screen.getByText(/2 dari 3 tagihan rutin aktif tidak berubah/)).toBeTruthy();
  });

  it('shows stable message when nothing changed', async () => {
    mockFetch({
      checkedCount: 4,
      stableCount: 4,
      changedCount: 0,
      upCount: 0,
      downCount: 0,
      monthlyUpTotal: 0,
      monthlyDownTotal: 0,
      items: [],
    });
    render(<RecurringPriceDriftPanel />);
    await waitFor(() => expect(screen.getByText('Semua stabil')).toBeTruthy());
    expect(screen.getByText(/4 tagihan rutin aktif/)).toBeTruthy();
  });

  it('renders error state when fetch fails', async () => {
    mockFetch({}, false);
    render(<RecurringPriceDriftPanel />);
    await waitFor(() => expect(screen.getByText(/Gagal memuat data perubahan tagihan/)).toBeTruthy());
  });

  it('renders nothing when there are no recurring bills with payments', async () => {
    mockFetch({
      checkedCount: 0,
      stableCount: 0,
      changedCount: 0,
      upCount: 0,
      downCount: 0,
      monthlyUpTotal: 0,
      monthlyDownTotal: 0,
      items: [],
    });
    const { container } = render(<RecurringPriceDriftPanel />);
    await waitFor(() => expect(screen.queryByText('Perubahan Tagihan Rutin')).toBeNull());
    expect(container.firstChild).toBeNull();
  });
});
