import { describe, it, expect } from 'vitest';
import { getCategoryBudgetStatus, db } from '../lib/db';

/**
 * Integration checks against the live read-only DB. Assertions are invariants
 * (shape, no double-count, case-collapsed keys), never hardcoded rupiah values,
 * so the test keeps passing as the real data grows.
 */
describe('getCategoryBudgetStatus — lean limit vs spend payload', () => {
  const status = getCategoryBudgetStatus();

  it('only lists categories that actually carry a limit', () => {
    // On the 21st (period rollover) the new period row may not exist yet — no
    // kickoff run — so the payload is legitimately empty. Once a period exists,
    // every listed row must carry a positive limit.
    if (status.period_id === 0) {
      expect(status.categories).toEqual([]);
      return;
    }
    expect(status.categories.length).toBeGreaterThan(0);
    for (const c of status.categories) expect(c.limit).toBeGreaterThan(0);
  });

  it('never reports negative or NaN spend', () => {
    for (const c of status.categories) {
      expect(Number.isFinite(c.spent)).toBe(true);
      expect(c.spent).toBeGreaterThanOrEqual(0);
    }
  });

  it('collapses category names that differ only by case (Istri / istri)', () => {
    const keys = status.categories.map((c) => c.category.trim().toLowerCase());
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('matches the canonical cash + credit_expense envelope for every listed category', () => {
    if (status.period_id === 0) return; // no active period: nothing to compare
    const stmt = db.prepare(`
      SELECT COALESCE(SUM(amount), 0) AS spent
      FROM transactions
      WHERE period_id = ? AND done = 1 AND type IN ('cash', 'credit_expense')
        AND LOWER(TRIM(category)) = ?
    `);
    for (const c of status.categories) {
      const row = stmt.get(status.period_id, c.category.trim().toLowerCase()) as any;
      expect(Math.round(c.spent)).toBe(Math.round(Number(row.spent)));
    }
  });

  it('does not fold credit_payment rows into category spend', () => {
    if (status.period_id === 0) return;
    const envelope = db.prepare(`
      SELECT COALESCE(SUM(amount), 0) AS spent
      FROM transactions
      WHERE period_id = ? AND done = 1 AND type IN ('cash', 'credit_expense')
    `).get(status.period_id) as any;
    const withPayments = db.prepare(`
      SELECT COALESCE(SUM(amount), 0) AS spent
      FROM transactions
      WHERE period_id = ? AND done = 1
    `).get(status.period_id) as any;
    const totalReported = status.categories.reduce((sum, c) => sum + c.spent, 0);
    // Budgeted categories can only ever sit at or below the envelope total…
    expect(totalReported).toBeLessThanOrEqual(Math.round(Number(envelope.spent)) + 1);
    // …and the envelope itself excludes credit payments when any exist.
    if (Number(withPayments.spent) > Number(envelope.spent)) {
      expect(totalReported).toBeLessThan(Number(withPayments.spent));
    }
  });

  it('exposes the period label used by the form caption', () => {
    if (status.period_id === 0) return;
    expect(typeof status.period_label).toBe('string');
    expect(status.period_label.length).toBeGreaterThan(0);
  });
});
