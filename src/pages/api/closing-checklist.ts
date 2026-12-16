import type { APIRoute } from 'astro';
import { db, getCategoryBudgetStatus } from '../../lib/db';
import { buildClosingChecklist } from '../../lib/closing-checklist';

/**
 * GET /api/closing-checklist
 *
 * Action items still open before the active salary period closes. Mirrors the
 * numbers the rest of the dashboard already shows so the checklist never
 * disagrees with the page it links to:
 *   - unpaid: transactions.done = 0 in the active period (all types)
 *   - pending_email: pending_email_tx.status = 'pending' (global queue)
 *   - over_limit: getCategoryBudgetStatus() rows with spent > limit
 *     (same envelope as the add-form guardrail: done = 1, cash + credit_expense)
 *   - networth: no networth row for the active period
 *   - uncategorized: done rows with category '' or 'Others'
 */
export const GET: APIRoute = async () => {
  const now = new Date();
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);
  const todayStr = `${todayStart.getFullYear()}-${String(todayStart.getMonth() + 1).padStart(2, '0')}-${String(
    todayStart.getDate()
  ).padStart(2, '0')}`;

  const period = db
    .prepare('SELECT * FROM periods WHERE start_date <= ? AND end_date >= ? ORDER BY start_date DESC LIMIT 1')
    .get(todayStr, todayStr) as any;

  if (!period) {
    return new Response(JSON.stringify({ error: 'no_active_period' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  }

  // Date-only day math (same as safe-to-spend): day 1 is the start date, so a
  // 21st→20th period is 30 days, not 31.
  const startDate = new Date(period.start_date + 'T00:00:00');
  const endDate = new Date(period.end_date + 'T00:00:00');
  const msPerDay = 86_400_000;
  const daysTotal = Math.max(1, Math.round((endDate.getTime() - startDate.getTime()) / msPerDay) + 1);
  let daysElapsed = 0;
  if (todayStart.getTime() >= endDate.getTime()) daysElapsed = daysTotal;
  else if (todayStart.getTime() >= startDate.getTime()) {
    daysElapsed = Math.min(daysTotal, Math.round((todayStart.getTime() - startDate.getTime()) / msPerDay) + 1);
  }
  const daysRemaining = Math.max(0, daysTotal - daysElapsed);

  const unpaid = db
    .prepare(
      `SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS amount
       FROM transactions WHERE period_id = ? AND done = 0`
    )
    .get(period.id) as { n: number; amount: number };

  const pendingEmail = db
    .prepare(`SELECT COUNT(*) AS n FROM pending_email_tx WHERE status = 'pending'`)
    .get() as { n: number };

  const overLimit = getCategoryBudgetStatus(period.id)
    .categories.filter((c) => c.limit > 0 && c.spent > c.limit)
    .map((c) => c.category);

  const networthRow = db.prepare('SELECT 1 AS x FROM networth WHERE period_id = ?').get(period.id);

  const uncategorized = db
    .prepare(
      `SELECT COUNT(*) AS n FROM transactions
       WHERE period_id = ? AND done = 1
         AND (category IS NULL OR TRIM(category) = '' OR TRIM(category) = 'Others')`
    )
    .get(period.id) as { n: number };

  const result = buildClosingChecklist({
    period_id: period.id,
    period_label: period.month,
    days_remaining: daysRemaining,
    unpaid_count: unpaid.n,
    unpaid_amount: unpaid.amount,
    pending_email_count: pendingEmail.n,
    over_limit_categories: overLimit,
    networth_missing: !networthRow,
    uncategorized_count: uncategorized.n,
  });

  return new Response(JSON.stringify(result), {
    status: 200,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
};
