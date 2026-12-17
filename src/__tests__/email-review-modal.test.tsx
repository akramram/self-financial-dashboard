/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import React from 'react';

import EmailReviewModal from '../components/EmailReviewModal';

const MERCHANT = 'SIOMAY & BATAGOR MANG HEN';
const fetchMock = vi.fn();

function json(body: unknown) {
  return Promise.resolve({ ok: true, status: 200, json: async () => body } as Response);
}

describe('EmailReviewModal', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation((url: unknown) => {
      const u = String(url);
      if (u.includes('/api/pending-email')) {
        return json({
          items: [
            {
              id: 1,
              subject: 'Notifikasi Transaksi QRIS Kartu Kredit Jenius',
              tx_date: '2026-11-29',
              tx_time: '08:22:37',
              merchant: MERCHANT,
              amount: 20000,
              card_last4: '9514',
              suggested_category: null,
            },
          ],
          categories: ['Makanan', 'Others'],
        });
      }
      if (u.includes('/api/suggest-category')) {
        return json({ category: 'Makanan', confidence: 0.9, match_type: 'exact', sample_count: 3 });
      }
      return json({});
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('selects the whole title on tap', async () => {
    render(<EmailReviewModal />);
    const title = (await screen.findByDisplayValue(MERCHANT)) as HTMLInputElement;
    fireEvent.focus(title);
    expect(title.selectionStart).toBe(0);
    expect(title.selectionEnd).toBe(MERCHANT.length);
  });

  it('auto-fills the category from the merchant title', async () => {
    render(<EmailReviewModal />);
    await screen.findByDisplayValue(MERCHANT);
    await waitFor(() => {
      const select = document.getElementById('er-category') as HTMLSelectElement;
      expect(select.value).toBe('Makanan');
    });
  });

  it('shows the floating pill with the pending count after dismissing the dialog', async () => {
    render(<EmailReviewModal />);
    await screen.findByDisplayValue(MERCHANT);
    fireEvent.click(screen.getByRole('button', { name: 'Nanti' }));
    const pill = await screen.findByRole('button', { name: 'Buka konfirmasi transaksi email (1)' });
    expect(pill).toHaveTextContent('1');
  });

  it('hides the floating pill when the queue is empty', async () => {
    fetchMock.mockImplementation((url: unknown) => {
      if (String(url).includes('/api/pending-email')) return json({ items: [], categories: [] });
      return json({});
    });
    render(<EmailReviewModal />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: /Buka konfirmasi transaksi email/ })).not.toBeInTheDocument();
  });

  it('opens the empty dialog on email-review-open so manual sync stays reachable', async () => {
    fetchMock.mockImplementation((url: unknown) => {
      if (String(url).includes('/api/pending-email')) return json({ items: [], categories: [] });
      return json({});
    });
    render(<EmailReviewModal />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    window.dispatchEvent(new CustomEvent('email-review-open'));
    expect(await screen.findByText('Tidak ada transaksi menunggu')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sync email/i })).toBeInTheDocument();
  });
});
