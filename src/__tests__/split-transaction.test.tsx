/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';

import SplitTransactionDialog from '../components/SplitTransactionDialog';
import { splitEvenly, splitRemainder, validateSplit } from '../lib/split';
import type { Transaction } from '../lib/data';

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const fetchMock = vi.fn();
function jsonResponse(status: number, body: unknown = {}) {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
}

const TX = {
  id: 7,
  period_id: 3,
  month: 'November 2026',
  date: '2026-10-21',
  title: 'Indomaret',
  category: 'Belanja',
  amount: 300000,
  currency: 'IDR',
  type: 'cash',
  payment_method: 'Cash',
  done: 1,
  created_time: '2026-11-02T10:00:00.000Z',
} as Transaction;

describe('split math', () => {
  it('divides evenly and keeps the sum exact (remainder on the first line)', () => {
    expect(splitEvenly(100000, 3)).toEqual([33334, 33333, 33333]);
    expect(splitRemainder(100000, splitEvenly(100000, 3))).toBe(0);
  });

  it('reports the unallocated remainder', () => {
    expect(splitRemainder(300000, [200000, 50000])).toBe(50000);
  });

  it('rejects fewer than 2 lines, empty categories, non-positive amounts and unbalanced totals', () => {
    expect(validateSplit(100, [{ amount: 100, category: 'A' }])).toBe('too-few-lines');
    expect(validateSplit(100, [{ amount: 100, category: 'A' }, { amount: 0, category: 'B' }])).toBe('non-positive');
    expect(validateSplit(100, [{ amount: 100, category: 'A' }, { amount: 0, category: ' ' }])).toBe('empty-category');
    expect(validateSplit(100, [{ amount: 60, category: 'A' }, { amount: 30, category: 'B' }])).toBe('unbalanced');
    expect(validateSplit(100, [{ amount: 60, category: 'A' }, { amount: 40, category: 'B' }])).toBeNull();
  });
});

describe('SplitTransactionDialog', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(jsonResponse(200, {}));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const renderDialog = (onSuccess = vi.fn(), onClose = vi.fn()) =>
    render(
      <SplitTransactionDialog
        open={true}
        transaction={TX}
        categories={['Belanja', 'Rumah Tangga']}
        onClose={onClose}
        onSuccess={onSuccess}
      />,
    );

  it('pre-fills the first line with the full amount and blocks save until the split balances', () => {
    renderDialog();
    expect((screen.getByLabelText('Nominal baris 1') as HTMLInputElement).value).toBe('300000');
    expect((screen.getByLabelText('Kategori baris 1') as HTMLInputElement).value).toBe('Belanja');

    fireEvent.change(screen.getByLabelText('Nominal baris 2'), { target: { value: '100000' } });
    fireEvent.change(screen.getByLabelText('Kategori baris 2'), { target: { value: 'Rumah Tangga' } });
    // 300000 - (300000 + 100000) = -100000 → still unbalanced
    expect(screen.getByRole('button', { name: 'Bagi' })).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Nominal baris 1'), { target: { value: '200000' } });
    expect(screen.getByRole('button', { name: 'Bagi' })).toBeEnabled();
  });

  it('Bagi rata fills every line with an exact, balancing split', () => {
    renderDialog();
    fireEvent.click(screen.getByRole('button', { name: /Tambah baris/ }));
    fireEvent.click(screen.getByRole('button', { name: /Bagi rata/ }));
    const amounts = [1, 2, 3].map((i) => (screen.getByLabelText(`Nominal baris ${i}`) as HTMLInputElement).value);
    expect(amounts.map(Number).reduce((a, b) => a + b, 0)).toBe(300000);
  });

  it('creates the extra lines first, then rewrites the original amount/category', async () => {
    const onSuccess = vi.fn();
    const onClose = vi.fn();
    renderDialog(onSuccess, onClose);

    fireEvent.change(screen.getByLabelText('Nominal baris 1'), { target: { value: '200.000' } });
    fireEvent.change(screen.getByLabelText('Nominal baris 2'), { target: { value: '100000' } });
    fireEvent.change(screen.getByLabelText('Kategori baris 2'), { target: { value: 'Rumah Tangga' } });
    fireEvent.click(screen.getByRole('button', { name: 'Bagi' }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(onClose).toHaveBeenCalled();

    const [postUrl, postInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(postUrl).toBe('/api/transactions');
    expect(postInit.method).toBe('POST');
    const post = JSON.parse(String(postInit.body));
    expect(post).toMatchObject({
      period_id: 3,
      title: 'Indomaret',
      category: 'Rumah Tangga',
      amount: 100000,
      created_time: '2026-11-02T10:00:00.000Z',
      force: true,
    });

    const [putUrl, putInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(putUrl).toBe('/api/transactions/7');
    expect(putInit.method).toBe('PUT');
    expect(JSON.parse(String(putInit.body))).toEqual({ amount: 200000, category: 'Belanja' });
  });

  it('surfaces an API failure without closing the dialog', async () => {
    const onSuccess = vi.fn();
    const onClose = vi.fn();
    fetchMock.mockResolvedValue(jsonResponse(500, { error: 'boom' }));
    renderDialog(onSuccess, onClose);

    fireEvent.change(screen.getByLabelText('Nominal baris 1'), { target: { value: '200000' } });
    fireEvent.change(screen.getByLabelText('Nominal baris 2'), { target: { value: '100000' } });
    fireEvent.change(screen.getByLabelText('Kategori baris 2'), { target: { value: 'Rumah Tangga' } });
    fireEvent.click(screen.getByRole('button', { name: 'Bagi' }));

    await waitFor(() => expect(screen.getByText(/Bagi transaksi gagal/)).toBeInTheDocument());
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
