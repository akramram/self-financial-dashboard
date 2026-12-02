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
  ensurePeriod,
  insertTransaction,
  insertCategory,
  getCategories,
  getCategoryById,
  mergeCategories,
} from '../lib/db';

describe('DB — mergeCategories', () => {
  let foodId: number;
  let snacksId: number;
  let periodId: number;

  beforeEach(() => {
    // in-memory db is shared across tests in this file — start each test clean
    db.prepare('DELETE FROM transactions').run();
    db.prepare('DELETE FROM recurring_transactions').run();
    db.prepare('DELETE FROM categories').run();
    foodId = insertCategory({ name: 'Makanan', color: '#10b981', monthly_limit: 1200000 });
    snacksId = insertCategory({ name: 'Snacks', color: '#ef4444', monthly_limit: 0 });
    periodId = ensurePeriod('December 2026');
    insertTransaction({
      period_id: periodId,
      date: '2026-11-21',
      title: 'Nasi Goreng',
      category: 'Snacks',
      amount: 25000,
      currency: 'IDR',
      type: 'cash',
      payment_method: 'Cash',
      done: 1,
      created_time: '2026-11-22T08:00:00.000Z',
      notes: '',
    });
  });

  it('moves transactions (case-insensitive) and deletes the source category', () => {
    // case variant row, mirrors FIN-035 legacy data
    insertTransaction({
      period_id: periodId,
      date: '2026-11-21',
      title: 'Keripik',
      category: 'snacks',
      amount: 10000,
      currency: 'IDR',
      type: 'cash',
      payment_method: 'Cash',
      done: 1,
      created_time: '2026-11-23T08:00:00.000Z',
      notes: '',
    });

    const result = mergeCategories(snacksId, foodId);

    expect(result.transactionsMoved).toBe(2);
    expect(getCategoryById(snacksId)).toBeUndefined();
    const remaining = db
      .prepare('SELECT category FROM transactions')
      .all() as { category: string }[];
    expect(remaining.every((r) => r.category === 'Makanan')).toBe(true);
    // target keeps its own color & limit
    const target = getCategoryById(foodId);
    expect(target.color).toBe('#10b981');
    expect(target.monthly_limit).toBe(1200000);
  });

  it('moves recurring templates too', () => {
    db.prepare(
      "INSERT INTO recurring_transactions (title, category, amount, type, payment_method) VALUES ('Netflix', 'Snacks', 54000, 'cash', 'Cash')",
    ).run();

    const result = mergeCategories(snacksId, foodId);

    expect(result.recurringMoved).toBe(1);
    const row = db.prepare('SELECT category FROM recurring_transactions').get() as any;
    expect(row.category).toBe('Makanan');
  });

  it('rejects merging a category into itself or unknown ids', () => {
    expect(() => mergeCategories(foodId, foodId)).toThrow(/itself/);
    expect(() => mergeCategories(9999, foodId)).toThrow(/not found/i);
    expect(() => mergeCategories(foodId, 9999)).toThrow(/not found/i);
    // nothing was deleted by the failed attempts
    expect(getCategories().length).toBe(2);
  });
});
