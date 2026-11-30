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
  ensurePeriod,
  insertTransaction,
  getTransactionById,
  updateTransaction,
  updateTransactionsBulk,
} from '../lib/db';

describe('DB — updateTransaction & updateTransactionsBulk hardening', () => {
  let periodId: number;
  let txId: number;

  beforeEach(() => {
    periodId = ensurePeriod('November 2026');
    txId = insertTransaction({
      period_id: periodId,
      date: '2026-10-21',
      title: 'Kopi Susu',
      category: 'Food',
      amount: 25000,
      currency: 'IDR',
      type: 'cash',
      payment_method: 'Cash',
      done: 0,
      created_time: '2026-11-05T08:00:00.000Z',
      notes: 'Keep my note',
    });
  });

  it('preserves existing notes when toggling done on partial update', () => {
    updateTransaction(txId, { done: true });
    const row = getTransactionById(txId);
    expect(row.done).toBe(1);
    expect(row.notes).toBe('Keep my note');
    expect(row.currency).toBe('IDR');
  });

  it('preserves existing notes on bulk done update', () => {
    updateTransactionsBulk([txId], { done: true });
    const row = getTransactionById(txId);
    expect(row.done).toBe(1);
    expect(row.notes).toBe('Keep my note');
  });

  it('drops unknown/joined fields like month instead of throwing SQLite column error', () => {
    expect(() =>
      updateTransaction(txId, { title: 'Kopi Tubruk', month: 'November 2026' } as any),
    ).not.toThrow();
    expect(getTransactionById(txId).title).toBe('Kopi Tubruk');
  });

  it('rejects non-positive, NaN, empty title, invalid type, and object values cleanly', () => {
    expect(() => updateTransaction(txId, { amount: NaN })).toThrow('Amount must be a positive number');
    expect(() => updateTransaction(txId, { amount: 0 })).toThrow('Amount must be a positive number');
    expect(() => updateTransaction(txId, { amount: -100 })).toThrow('Amount must be a positive number');
    expect(() => updateTransaction(txId, { title: '   ' })).toThrow('Title cannot be empty');
    expect(() => updateTransaction(txId, { category: '' })).toThrow('Category cannot be empty');
    expect(() => updateTransaction(txId, { type: 'crypto' })).toThrow('Invalid transaction type');
    expect(() => updateTransaction(txId, { period_id: 'abc' })).toThrow('period_id must be a positive integer');
    expect(() => updateTransaction(txId, { notes: { nested: true } })).toThrow('Invalid value for notes');
  });
});
