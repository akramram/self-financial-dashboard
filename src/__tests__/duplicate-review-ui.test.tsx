/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import DuplicateReview from '../components/DuplicateReview';
import type { DuplicateGroup } from '../lib/duplicate-scan';

const group: DuplicateGroup = {
  key: '2|listrik|101500|credit_expense#1021',
  title: 'Listrik',
  amount: 101500,
  type: 'credit_expense',
  category: 'Tagihan',
  period_id: 2,
  month: 'September 2026',
  windowSeconds: 0,
  extra: 1,
  rows: [
    {
      id: 1021,
      title: 'Listrik',
      amount: 101500,
      type: 'credit_expense',
      category: 'Tagihan',
      done: 1,
      date: '2026-09-21',
      created_time: '2026-09-15T12:04:00.000Z',
      period_id: 2,
      notes: '',
    },
    {
      id: 1022,
      title: 'Listrik',
      amount: 101500,
      type: 'credit_expense',
      category: 'Tagihan',
      done: 1,
      date: '2026-09-21',
      created_time: '2026-09-15T12:04:00.000Z',
      period_id: 2,
      notes: '',
    },
  ],
};

type Call = [string, RequestInit | undefined];

function stubFetch(groups: DuplicateGroup[], opts: { fail?: boolean } = {}) {
  const calls: Call[] = [];
  const mock = vi.fn((url: string, init?: RequestInit) => {
    calls.push([url, init]);
    if (opts.fail && !init?.method) {
      return Promise.resolve({ ok: false, json: async () => ({}) });
    }
    if (init?.method === 'DELETE') {
      return Promise.resolve({ ok: true, json: async () => ({ success: true, deleted: 1 }) });
    }
    return Promise.resolve({ ok: true, json: async () => ({ groups, windowSeconds: 600 }) });
  });
  vi.stubGlobal('fetch', mock);
  return calls;
}

describe('DuplicateReview', () => {
  beforeEach(() => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders the empty state when there are no clusters', async () => {
    stubFetch([]);
    render(<DuplicateReview />);
    await waitFor(() => expect(screen.getByTestId('duplicates-clean')).toBeInTheDocument());
    expect(screen.getByText('Tidak ada transaksi ganda')).toBeInTheDocument();
  });

  it('shows error state with a retry button', async () => {
    stubFetch([], { fail: true });
    render(<DuplicateReview />);
    await waitFor(() => expect(screen.getByTestId('duplicates-error')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Coba lagi' })).toBeInTheDocument();
  });

  it('lists a cluster with its duplicate count and row count', async () => {
    stubFetch([group]);
    render(<DuplicateReview />);
    await waitFor(() => expect(screen.getByTestId('duplicates-review')).toBeInTheDocument());
    expect(screen.getByText('1 kelompok')).toBeInTheDocument();
    expect(screen.getByText('1 baris')).toBeInTheDocument();
    expect(screen.getByText('2 baris, selisih waktu identik')).toBeInTheDocument();
  });

  it('deletes the redundant rows only, keeping the oldest one', async () => {
    const calls = stubFetch([group]);
    render(<DuplicateReview />);
    await waitFor(() => screen.getByTestId('duplicates-review'));

    const user = userEvent.setup();
    await user.click(screen.getByTestId(`dup-merge-${group.key}`));

    await waitFor(() => {
      const del = calls.find(([, init]) => init?.method === 'DELETE');
      expect(del).toBeTruthy();
      // One redundant row only, so the single-row endpoint is used.
      expect(del![0]).toBe('/api/transactions/1022');
    });
    // Cluster collapses to a single row, so it disappears from the list.
    await waitFor(() => expect(screen.getByTestId('duplicates-clean')).toBeInTheDocument());
  });

  it('uses the bulk endpoint when a cluster holds more than two rows', async () => {
    const triplicate: DuplicateGroup = {
      ...group,
      extra: 2,
      rows: [
        ...group.rows,
        { ...group.rows[1], id: 1023, created_time: '2026-09-15T12:04:09.000Z' },
      ],
    };
    const calls = stubFetch([triplicate]);
    render(<DuplicateReview />);
    await waitFor(() => screen.getByTestId('duplicates-review'));

    await userEvent.setup().click(screen.getByTestId(`dup-merge-${triplicate.key}`));

    await waitFor(() => {
      const del = calls.find(([, init]) => init?.method === 'DELETE');
      expect(del![0]).toBe('/api/transactions');
      expect(JSON.parse(String(del![1]!.body))).toEqual({ ids: [1022, 1023] });
    });
  });

  it('expands rows and exposes a per-row delete with a 44px target', async () => {
    stubFetch([group]);
    render(<DuplicateReview />);
    await waitFor(() => screen.getByTestId('duplicates-review'));

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Lihat baris' }));

    const card = screen.getByTestId(`dup-group-${group.key}`);
    expect(within(card).getByText('#1021')).toBeInTheDocument();
    expect(within(card).getByText('#1022')).toBeInTheDocument();
    expect(within(card).getByText('disarankan')).toBeInTheDocument();

    const rowDelete = within(card).getByRole('button', { name: 'Hapus transaksi #1022' });
    expect(rowDelete.className).toContain('min-h-[44px]');
    // Both rows are individually removable, so either one can be dropped:
    // the older row is only a default suggestion, never a lock.
    expect(rowDelete).toBeEnabled();
  });

  it('does nothing when the confirm dialog is cancelled', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    const calls = stubFetch([group]);
    render(<DuplicateReview />);
    await waitFor(() => screen.getByTestId('duplicates-review'));
    await userEvent.setup().click(screen.getByTestId(`dup-merge-${group.key}`));
    await waitFor(() => expect(window.confirm).toHaveBeenCalled());
    expect(calls.some(([, init]) => init?.method === 'DELETE')).toBe(false);
  });
});
