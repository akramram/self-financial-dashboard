/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';

vi.mock('../lib/utils', () => ({
  formatIdr: (n: number) => `IDR ${Math.round(n).toLocaleString('id-ID')}`,
  cn: (...c: any[]) => c.filter(Boolean).join(' '),
}));

import PeriodClosingChecklist from '../components/PeriodClosingChecklist';
import {
  buildClosingChecklist,
  CLOSING_WINDOW_DAYS,
  type ClosingChecklistInput,
} from '../lib/closing-checklist';

const BASE: ClosingChecklistInput = {
  period_id: 46,
  period_label: 'December 2026',
  days_remaining: 12,
  unpaid_count: 0,
  unpaid_amount: 0,
  pending_email_count: 0,
  over_limit_categories: [],
  networth_missing: false,
  uncategorized_count: 0,
};

describe('buildClosingChecklist — pure', () => {
  it('empty period outside the closing window stays hidden, all clear', () => {
    const r = buildClosingChecklist(BASE);
    expect(r.items).toEqual([]);
    expect(r.open_count).toBe(0);
    expect(r.all_clear).toBe(true);
    expect(r.show).toBe(false);
  });

  it('all-clear period becomes visible inside the closing window', () => {
    const r = buildClosingChecklist({ ...BASE, days_remaining: CLOSING_WINDOW_DAYS });
    expect(r.show).toBe(true);
    expect(r.all_clear).toBe(true);
  });

  it('an open item shows the card even with many days left', () => {
    const r = buildClosingChecklist({ ...BASE, pending_email_count: 1 });
    expect(r.show).toBe(true);
    expect(r.open_count).toBe(1);
  });

  it('unpaid item links to the unpaid filter of the active period', () => {
    const r = buildClosingChecklist({ ...BASE, unpaid_count: 2, unpaid_amount: 450000 });
    expect(r.items[0]).toMatchObject({
      key: 'unpaid',
      label: 'Tagihan belum ditandai lunas',
      action: 'Tinjau',
      href: '/transactions?period_id=46&paid=unpaid',
    });
    expect(r.items[0].detail).toContain('2 transaksi');
    expect(r.items[0].detail).toContain('IDR 450.000');
  });

  it('pending email row is handled in-place (no href)', () => {
    const r = buildClosingChecklist({ ...BASE, pending_email_count: 1 });
    expect(r.items[0].key).toBe('pending_email');
    expect(r.items[0].href).toBeUndefined();
    expect(r.items[0].detail).toContain('1 email');
  });

  it('over-limit row pluralises and folds long category lists', () => {
    const one = buildClosingChecklist({ ...BASE, over_limit_categories: ['Istri'] });
    expect(one.items[0].label).toBe('1 kategori lewat limit');
    expect(one.items[0].detail).toBe('Istri');
    expect(one.items[0].href).toBe('/budget');

    const many = buildClosingChecklist({
      ...BASE,
      over_limit_categories: ['Istri', 'Belanja', 'Makanan', 'Hiburan'],
    });
    expect(many.items[0].label).toBe('4 kategori lewat limit');
    expect(many.items[0].detail).toBe('Istri, Belanja, Makanan +1 lainnya');
  });

  it('missing networth names the period; uncategorized links to the Others filter', () => {
    const r = buildClosingChecklist({
      ...BASE,
      networth_missing: true,
      uncategorized_count: 3,
    });
    expect(r.items.map((i) => i.key)).toEqual(['networth', 'uncategorized']);
    expect(r.items[0].label).toBe('Networth December 2026 belum diisi');
    expect(r.items[0].href).toBe('/networth');
    expect(r.items[1].href).toBe('/transactions?period_id=46&category=Others');
    expect(r.open_count).toBe(2);
    expect(r.all_clear).toBe(false);
  });

  it('keeps a stable order: unpaid, email, over limit, networth, uncategorized', () => {
    const r = buildClosingChecklist({
      ...BASE,
      uncategorized_count: 1,
      networth_missing: true,
      over_limit_categories: ['Belanja'],
      pending_email_count: 2,
      unpaid_count: 1,
      unpaid_amount: 1000,
    });
    expect(r.items.map((i) => i.key)).toEqual([
      'unpaid',
      'pending_email',
      'over_limit',
      'networth',
      'uncategorized',
    ]);
    expect(r.open_count).toBe(5);
  });
});

const RESPONSE = {
  period_id: 46,
  period_label: 'December 2026',
  days_remaining: 4,
  items: [
    {
      key: 'pending_email',
      label: 'Email transaksi belum dikonfirmasi',
      detail: '1 email dari notifikasi kartu Jenius',
      action: 'Tinjau',
    },
    {
      key: 'over_limit',
      label: '2 kategori lewat limit',
      detail: 'Istri, Belanja',
      action: 'Lihat budget',
      href: '/budget',
    },
  ],
  open_count: 2,
  all_clear: false,
  show: true,
};

describe('PeriodClosingChecklist — component', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders each open item with its detail and link', async () => {
    vi.stubGlobal('fetch', vi.fn(() =>
      Promise.resolve({ ok: true, json: () => Promise.resolve(RESPONSE) } as Response)
    ));
    render(<PeriodClosingChecklist activePeriodId={46} />);
    await waitFor(() => expect(screen.getByTestId('closing-checklist')).toBeInTheDocument());
    expect(screen.getByText('Tutup Buku')).toBeInTheDocument();
    expect(screen.getByText('4 hari lagi')).toBeInTheDocument();
    expect(screen.getByText('2 hal belum beres untuk periode December 2026')).toBeInTheDocument();
    expect(screen.getByText('Email transaksi belum dikonfirmasi')).toBeInTheDocument();
    const link = screen.getByText('Lihat budget').closest('a');
    expect(link).toHaveAttribute('href', '/budget');
  });

  it('email row dispatches the queue refresh event instead of navigating', async () => {
    vi.stubGlobal('fetch', vi.fn(() =>
      Promise.resolve({ ok: true, json: () => Promise.resolve(RESPONSE) } as Response)
    ));
    const events: string[] = [];
    const onRefresh = () => events.push('email-review-refresh');
    window.addEventListener('email-review-refresh', onRefresh);
    render(<PeriodClosingChecklist activePeriodId={46} />);
    const btn = await screen.findByRole('button', { name: 'Tinjau' });
    fireEvent.click(btn);
    window.removeEventListener('email-review-refresh', onRefresh);
    expect(events).toEqual(['email-review-refresh']);
  });

  it('renders the all-clear line when nothing is pending', async () => {
    const clear = { ...RESPONSE, items: [], open_count: 0, all_clear: true };
    vi.stubGlobal('fetch', vi.fn(() =>
      Promise.resolve({ ok: true, json: () => Promise.resolve(clear) } as Response)
    ));
    render(<PeriodClosingChecklist activePeriodId={46} />);
    await waitFor(() => expect(screen.getByTestId('closing-checklist')).toBeInTheDocument());
    expect(screen.getByText(/Semua beres/)).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('stays hidden when the API says show=false (mid-period, nothing open)', async () => {
    const hidden = { ...RESPONSE, items: [], open_count: 0, all_clear: true, show: false, days_remaining: 18 };
    vi.stubGlobal('fetch', vi.fn(() =>
      Promise.resolve({ ok: true, json: () => Promise.resolve(hidden) } as Response)
    ));
    render(<PeriodClosingChecklist activePeriodId={46} />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(screen.queryByTestId('closing-checklist')).not.toBeInTheDocument();
  });

  it('stays silent when the API fails (404 no active period)', async () => {
    vi.stubGlobal('fetch', vi.fn(() =>
      Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({ error: 'no_active_period' }) } as Response)
    ));
    render(<PeriodClosingChecklist activePeriodId={null} />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(screen.queryByTestId('closing-checklist')).not.toBeInTheDocument();
  });

  it('refetches when data changes elsewhere in the app', async () => {
    const fetchMock = vi.fn(() =>
      Promise.resolve({ ok: true, json: () => Promise.resolve(RESPONSE) } as Response)
    );
    vi.stubGlobal('fetch', fetchMock);
    render(<PeriodClosingChecklist activePeriodId={46} />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    window.dispatchEvent(new CustomEvent('fin-data-changed', { detail: { scope: 'transactions' } }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });
});
