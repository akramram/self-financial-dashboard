import { describe, it, expect, vi, beforeEach } from 'vitest';

// Redirect better-sqlite3 to an isolated in-memory database so data/financial.db is never touched.
vi.mock('better-sqlite3', async () => {
  const actual = await vi.importActual<{ default: any }>('better-sqlite3');
  const RealDatabase = actual.default ?? actual;
  const MockDatabase = function (this: any) {
    return new RealDatabase(':memory:');
  };
  return { default: MockDatabase };
});

import {
  db,
  getAssets,
  getAssetById,
  createAsset,
  updateAsset,
  deleteAsset,
} from '../lib/db';
import {
  formatAssetAge,
  computeAssetTotals,
  getAssetValueDiff,
  type HomeAsset,
} from '../lib/home-assets';
import { GET as listAssetsRoute, POST as createAssetRoute } from '../pages/api/assets/index';
import { GET as getAssetRoute, PATCH as patchAssetRoute, DELETE as deleteAssetRoute } from '../pages/api/assets/[id]';

describe('DB — home_assets CRUD & hardening', () => {
  beforeEach(() => {
    db.prepare('DELETE FROM home_assets').run();
  });

  it('creates, reads, filters, updates partially, and deletes an asset', () => {
    const created = createAsset({
      name: 'Kulkas 2 Pintu',
      category: 'Peralatan Dapur',
      purchase_date: '2024-01-15',
      purchase_price: 5200000,
      current_value: 3500000,
      condition: 'baik',
      location: 'Dapur',
      quantity: 1,
      brand: 'LG',
      notes: 'Inverter hemat listrik',
    });

    expect(created.id).toBeGreaterThan(0);
    expect(created.status).toBe('active');
    expect(created.brand).toBe('LG');

    const fetched = getAssetById(created.id);
    expect(fetched.name).toBe('Kulkas 2 Pintu');

    // Partial update preserves untouched fields
    const updated = updateAsset(created.id, {
      status: 'sold',
      sold_date: '2026-11-20',
      sold_price: 3000000,
    });
    expect(updated.status).toBe('sold');
    expect(updated.sold_price).toBe(3000000);
    expect(updated.brand).toBe('LG');
    expect(updated.name).toBe('Kulkas 2 Pintu');

    expect(getAssets({ status: 'sold' })).toHaveLength(1);
    expect(getAssets({ status: 'active' })).toHaveLength(0);
    expect(getAssets({ q: 'Inverter' })).toHaveLength(1);
    expect(getAssets({ category: 'Peralatan Dapur' })).toHaveLength(1);

    expect(deleteAsset(created.id)).toBe(true);
    expect(getAssetById(created.id)).toBeUndefined();
    expect(deleteAsset(created.id)).toBe(false);
  });

  it('normalizes booleans and strips undefined/unknown fields without better-sqlite3 bind errors', () => {
    const created = createAsset({
      name: 'Meja Kerja',
      category: 'Furnitur Kustom',
      brand: undefined,
      notes: false as any,
      location: undefined,
      purchase_price: undefined,
      current_value: undefined,
      extra_field: true,
    });

    expect(created.name).toBe('Meja Kerja');
    expect(created.category).toBe('Furnitur Kustom');
    expect(created.quantity).toBe(1);
    expect(created.condition).toBe('baik');
    expect(created.brand).toBeNull();
    expect(created.notes).toBeNull();
    expect(created.purchase_price).toBeNull();

    const updated = updateAsset(created.id, {
      location: undefined,
      notes: false as any,
      unknown_col: 'ignored',
      current_value: 900000,
    });
    expect(updated.current_value).toBe(900000);
    expect(updated.notes).toBeNull();
  });

  it('validates required name, quantity >= 1, and non-negative prices', () => {
    expect(() => createAsset({ name: '   ', category: 'Elektronik' })).toThrow('name is required');
    expect(() => createAsset({ name: 'Kursi', category: 'Furnitur', quantity: 0 })).toThrow('quantity must be an integer >= 1');
    expect(() => createAsset({ name: 'Kursi', category: 'Furnitur', purchase_price: -100 })).toThrow('purchase_price must be a non-negative number');
    expect(() => createAsset({ name: 'Kursi', category: 'Furnitur', condition: 'hancur' })).toThrow('Invalid condition');
  });
});

describe('API — /api/assets & /api/assets/[id]', () => {
  beforeEach(() => {
    db.prepare('DELETE FROM home_assets').run();
  });

  it('handles GET, POST, PATCH, DELETE lifecycle with proper status codes', async () => {
    // Bad POST
    const badRes = await createAssetRoute({
      request: new Request('http://localhost/api/assets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: '', purchase_price: -5 }),
      }),
    } as any);
    expect(badRes.status).toBe(400);

    // Valid POST
    const postRes = await createAssetRoute({
      request: new Request('http://localhost/api/assets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'AC Inverter',
          category: 'Elektronik',
          quantity: 2,
          purchase_price: 4000000,
          current_value: 3000000,
        }),
      }),
    } as any);
    expect(postRes.status).toBe(201);
    const created = await postRes.json();
    expect(created.id).toBeGreaterThan(0);

    // GET list with query
    const listRes = await listAssetsRoute({
      request: new Request('http://localhost/api/assets?q=Inverter'),
    } as any);
    expect(listRes.status).toBe(200);
    const list = await listRes.json();
    expect(list).toHaveLength(1);

    // GET detail + 404
    const getRes = await getAssetRoute({ params: { id: String(created.id) } } as any);
    expect(getRes.status).toBe(200);
    const missingRes = await getAssetRoute({ params: { id: '99999' } } as any);
    expect(missingRes.status).toBe(404);

    // PATCH partial
    const patchRes = await patchAssetRoute({
      params: { id: String(created.id) },
      request: new Request(`http://localhost/api/assets/${created.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ location: 'Kamar Utama' }),
      }),
    } as any);
    expect(patchRes.status).toBe(200);
    const patchJson = await patchRes.json();
    expect(patchJson.asset.location).toBe('Kamar Utama');

    // DELETE
    const delRes = await deleteAssetRoute({ params: { id: String(created.id) } } as any);
    expect(delRes.status).toBe(200);
  });
});

describe('Domain helpers — formatAssetAge, computeAssetTotals, getAssetValueDiff', () => {
  it('formats asset age accurately as "X th Y bl" or "-" when missing', () => {
    const now = new Date(2026, 11, 1); // 2026-12-01
    expect(formatAssetAge(null, now)).toBe('-');
    expect(formatAssetAge('', now)).toBe('-');
    expect(formatAssetAge('2024-09-01', now)).toBe('2 th 3 bl');
    expect(formatAssetAge('2025-12-01', now)).toBe('1 th');
    expect(formatAssetAge('2026-07-01', now)).toBe('5 bl');
    expect(formatAssetAge('2026-11-25', now)).toBe('< 1 bl');
    expect(formatAssetAge('2027-01-01', now)).toBe('-');
  });

  it('computes active totals excluding sold/disposed items and multiplies by quantity', () => {
    const now = new Date(2026, 11, 1);
    const sample: HomeAsset[] = [
      {
        id: 1,
        name: 'Kursi',
        category: 'Furnitur',
        purchase_date: '2024-12-01',
        purchase_price: 500000,
        current_value: 300000,
        condition: 'baik',
        location: null,
        quantity: 2,
        brand: null,
        notes: null,
        status: 'active',
        sold_date: null,
        sold_price: null,
        created_at: '',
        updated_at: '',
      },
      {
        id: 2,
        name: 'Laptop Lama',
        category: 'Elektronik',
        purchase_date: '2020-12-01',
        purchase_price: 10000000,
        current_value: 4000000,
        condition: 'cukup',
        location: null,
        quantity: 1,
        brand: null,
        notes: null,
        status: 'sold',
        sold_date: '2026-10-01',
        sold_price: 4500000,
        created_at: '',
        updated_at: '',
      },
    ];

    const totals = computeAssetTotals(sample, now);
    expect(totals.activeCount).toBe(1);
    expect(totals.activeUnits).toBe(2);
    expect(totals.soldCount).toBe(1);
    expect(totals.totalPurchaseValue).toBe(1000000);
    expect(totals.totalCurrentValue).toBe(600000);
    expect(totals.avgAgeLabel).toBe('2 th');

    const diff = getAssetValueDiff(sample[0]);
    expect(diff).toEqual({ diff: -400000, pct: -40 });
  });
});
