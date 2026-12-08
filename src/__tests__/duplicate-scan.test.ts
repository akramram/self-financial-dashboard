import { describe, it, expect } from 'vitest';
import { findDuplicateGroups, duplicateExtraCount, type DupRow } from '../lib/duplicate-scan';

function row(overrides: Partial<DupRow>): DupRow {
  return {
    id: 1,
    title: 'Kopi',
    amount: 20000,
    type: 'cash',
    category: 'Makanan',
    done: 1,
    date: '2026-10-21',
    created_time: '2026-10-21T12:00:00.000Z',
    period_id: 2,
    month: 'October 2026',
    notes: '',
    ...overrides,
  };
}

describe('findDuplicateGroups', () => {
  it('clusters rows created seconds apart with identical title, amount, type', () => {
    const groups = findDuplicateGroups([
      row({ id: 1, created_time: '2026-10-21T12:00:00.000Z' }),
      row({ id: 2, created_time: '2026-10-21T12:00:07.000Z' }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].rows.map((r) => r.id)).toEqual([1, 2]);
    expect(groups[0].extra).toBe(1);
    expect(groups[0].windowSeconds).toBe(7);
  });

  it('sorts cluster rows oldest first regardless of input order', () => {
    const groups = findDuplicateGroups([
      row({ id: 9, created_time: '2026-10-21T12:00:45.000Z' }),
      row({ id: 4, created_time: '2026-10-21T12:00:00.000Z' }),
    ]);
    expect(groups[0].rows[0].id).toBe(4);
  });

  it('does not flag two identical purchases outside the window', () => {
    const groups = findDuplicateGroups([
      row({ id: 1, created_time: '2026-10-21T09:00:00.000Z' }),
      row({ id: 2, created_time: '2026-10-21T15:00:00.000Z' }),
    ]);
    expect(groups).toEqual([]);
  });

  it('separates distinct amounts, titles, types, and periods', () => {
    const groups = findDuplicateGroups([
      row({ id: 1 }),
      row({ id: 2, amount: 25000 }),
      row({ id: 3, title: 'Teh' }),
      row({ id: 4, type: 'credit_expense' }),
      row({ id: 5, period_id: 3 }),
    ]);
    expect(groups).toEqual([]);
  });

  it('matches titles case-insensitively and collapses whitespace', () => {
    const groups = findDuplicateGroups([
      row({ id: 1, title: 'Ayam  Prima' }),
      row({ id: 2, title: 'ayam prima' }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].extra).toBe(1);
  });

  it('creates separate clusters when a gap exceeds the window', () => {
    const groups = findDuplicateGroups(
      [
        row({ id: 1, created_time: '2026-10-21T12:00:00.000Z' }),
        row({ id: 2, created_time: '2026-10-21T12:00:10.000Z' }),
        row({ id: 3, created_time: '2026-10-21T12:30:00.000Z' }),
        row({ id: 4, created_time: '2026-10-21T12:30:04.000Z' }),
      ],
      { windowSeconds: 60 }
    );
    expect(groups).toHaveLength(2);
    expect(groups.map((g) => g.rows.length)).toEqual([2, 2]);
  });

  it('ignores zero-amount rows and rows without a usable created_time', () => {
    const groups = findDuplicateGroups([
      row({ id: 1, amount: 0 }),
      row({ id: 2, amount: 0 }),
      row({ id: 3, created_time: null }),
      row({ id: 4, created_time: 'bukan tanggal' }),
    ]);
    expect(groups).toEqual([]);
  });

  it('orders biggest clusters first', () => {
    const groups = findDuplicateGroups([
      row({ id: 1, title: 'A', created_time: '2026-10-21T12:00:00.000Z' }),
      row({ id: 2, title: 'A', created_time: '2026-10-21T12:00:05.000Z' }),
      row({ id: 3, title: 'B', created_time: '2026-10-22T12:00:00.000Z' }),
      row({ id: 4, title: 'B', created_time: '2026-10-22T12:00:05.000Z' }),
      row({ id: 5, title: 'B', created_time: '2026-10-22T12:00:09.000Z' }),
    ]);
    expect(groups[0].title).toBe('B');
    expect(groups[0].extra).toBe(2);
    expect(duplicateExtraCount(groups)).toBe(3);
  });
});
