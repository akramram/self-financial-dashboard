/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';

const confirmMock = vi.fn();
vi.mock('../components/ConfirmDialog', () => ({
  useConfirm: () => ({ confirm: confirmMock }),
}));

import HomeAssets from '../components/HomeAssets';
import type { HomeAsset } from '../lib/home-assets';

const SEED: HomeAsset[] = [
  {
    id: 1,
    name: 'TV OLED 55',
    category: 'Elektronik',
    purchase_date: '2024-09-01',
    purchase_price: 15000000,
    current_value: 11000000,
    condition: 'baik',
    location: 'Ruang Keluarga',
    quantity: 1,
    brand: 'LG',
    notes: 'Garansi habis',
    status: 'active',
    sold_date: null,
    sold_price: null,
    created_at: '2026-01-01',
    updated_at: '2026-01-01',
  },
  {
    id: 2,
    name: 'Sepeda Lipat',
    category: 'Hobi & Olahraga',
    purchase_date: '2023-01-01',
    purchase_price: 6000000,
    current_value: 3500000,
    condition: 'cukup',
    location: 'Garasi',
    quantity: 1,
    brand: 'Polygon',
    notes: null,
    status: 'sold',
    sold_date: '2026-10-10',
    sold_price: 3800000,
    created_at: '2026-01-01',
    updated_at: '2026-10-10',
  },
];

describe('HomeAssets UI', () => {
  beforeEach(() => {
    confirmMock.mockReset();
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders active-only summary cards and filters by search', () => {
    render(<HomeAssets initialAssets={SEED} />);
    expect(screen.getByText('Aset Aktif')).toBeInTheDocument();
    // 1 active item (Sepeda Lipat is sold so excluded from active count/totals)
    expect(screen.getByText('1 unit · 1 terjual')).toBeInTheDocument();
    expect(screen.getAllByText('TV OLED 55').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Sepeda Lipat').length).toBeGreaterThanOrEqual(1);

    const search = screen.getByLabelText('Cari aset rumah');
    fireEvent.change(search, { target: { value: 'Polygon' } });
    expect(screen.queryByText('TV OLED 55')).not.toBeInTheDocument();
    expect(screen.getAllByText('Sepeda Lipat').length).toBeGreaterThanOrEqual(1);
  });

  it('opens quick-add modal on same page, validates, and creates asset via API', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({
        ...SEED[0],
        id: 99,
        name: 'Air Fryer',
        category: 'Peralatan Dapur',
        purchase_price: 1200000,
        current_value: 900000,
      }),
    } as Response);
    vi.stubGlobal('fetch', fetchMock);

    render(<HomeAssets initialAssets={SEED} />);
    fireEvent.click(screen.getByRole('button', { name: /Tambah Aset/i }));

    // Empty name blocked
    fireEvent.click(screen.getByRole('button', { name: 'Tambah' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Nama aset wajib diisi');
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Nama Barang *'), { target: { value: 'Air Fryer' } });
    fireEvent.change(screen.getByLabelText('Kategori *'), { target: { value: 'Peralatan Dapur' } });
    fireEvent.change(screen.getByLabelText('Harga Beli (IDR)'), { target: { value: '1.2jt' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tambah' }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/assets',
        expect.objectContaining({ method: 'POST' }),
      );
      expect(screen.getAllByText('Air Fryer').length).toBeGreaterThanOrEqual(1);
    });
  });

  it('uses ConfirmDialog (not window.confirm) before deleting asset', async () => {
    confirmMock.mockResolvedValue(true);
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ success: true }),
    } as Response);
    vi.stubGlobal('fetch', fetchMock);

    render(<HomeAssets initialAssets={[SEED[0]]} />);
    const deleteBtns = screen.getAllByRole('button', { name: /Hapus/i });
    fireEvent.click(deleteBtns[0]);

    await waitFor(() => {
      expect(confirmMock).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith('/api/assets/1', expect.objectContaining({ method: 'DELETE' }));
    });
    expect(screen.queryByText('TV OLED 55')).not.toBeInTheDocument();
  });
});
