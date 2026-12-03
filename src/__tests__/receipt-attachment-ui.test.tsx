/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import TransactionDetailSheet from '../components/TransactionDetailSheet';
import type { Transaction } from '../lib/data';

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = ResizeObserverMock as unknown as typeof ResizeObserver;
}

const BASE_TX: Transaction = {
  id: 7,
  period_id: 3,
  month: 'December 2026',
  date: '2026-11-21',
  title: 'Belanja Bulanan',
  category: 'Belanja',
  amount: 450000,
  currency: 'IDR',
  type: 'cash',
  payment_method: 'Cash',
  done: true,
  created_time: '2026-12-01T09:00:00.000Z',
  notes: '',
};

function renderSheet(tx: Transaction) {
  return render(
    <TransactionDetailSheet
      open={true}
      transaction={tx}
      onClose={vi.fn()}
      onToggleDone={vi.fn()}
      onEdit={vi.fn()}
      onDelete={vi.fn()}
      onRepeat={vi.fn()}
    />
  );
}

describe('TransactionDetailSheet — receipt attachment UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('shows attach button and hidden file input when no receipt', () => {
    renderSheet(BASE_TX);
    expect(screen.getByRole('button', { name: /Lampirkan foto/i })).toBeInTheDocument();
    const input = screen.getByLabelText(/Pilih foto struk/i) as HTMLInputElement;
    expect(input.type).toBe('file');
    expect(input.accept).toContain('image/jpeg');
  });

  it('shows thumbnail linking to the receipt image when attached', () => {
    renderSheet({ ...BASE_TX, receipt: '7-1733200000000.jpg' });
    const link = screen.getByRole('link', { name: /Buka struk ukuran penuh/i });
    expect(link).toHaveAttribute('href', '/api/receipts/7-1733200000000.jpg');
    const img = screen.getByAltText(/Foto struk transaksi/i) as HTMLImageElement;
    expect(img.src).toContain('/api/receipts/7-1733200000000.jpg');
  });

  it('DELETE removes the receipt and clears the thumbnail', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
    });
    vi.stubGlobal('fetch', fetchMock);
    renderSheet({ ...BASE_TX, receipt: '7-1733200000000.jpg' });

    fireEvent.click(screen.getByRole('button', { name: /Hapus/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/receipts/7-1733200000000.jpg',
        expect.objectContaining({ method: 'DELETE' })
      );
    });
    await waitFor(() => {
      expect(screen.queryByAltText(/Foto struk transaksi/i)).not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /Lampirkan foto/i })).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it('rejects a non-image file without calling the API', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    renderSheet(BASE_TX);

    const input = screen.getByLabelText(/Pilih foto struk/i);
    const file = new File(['not an image'], 'nota.pdf', { type: 'application/pdf' });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    fireEvent.change(input);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Lampirkan foto/i })).toBeEnabled();
    });
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
