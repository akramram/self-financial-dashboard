import type { APIRoute } from 'astro';
import { db } from '../../lib/db';
import { computePeriodDayInfo } from '../../lib/period-days';

/**
 * GET /api/safe-to-spend?period_id=36
 *
 * Computes the daily "safe-to-spend" allowance for the active (or specified) salary period.
 *
 * Formula (envelope, canonical):
 *   totalSpent          = Σ(done = 1 AND type IN ('cash','credit_payment'))
 *     Exactly `outcome.total` from getMonthlySummary() — the same envelope the
 *     dashboard "Spent" card, savings rate and Available Balance use. A
 *     credit_expense is NOT cash out this period (it is settled by next
 *     period's credit_payment), so counting both would double count the same
 *     rupiah across two periods.
 *   creditExpensesCharged = Σ(done = 1 AND type = 'credit_expense')
 *     Reported separately for transparency: charged now, paid next period.
 *   unpaidObligations   = Σ(done = 0 AND type IN ('cash','credit_payment')) — same period.
 *     Mirrors the projected-balance definition (glance.unpaidTotal). Unpaid
 *     credit_expense is excluded for the same reasons as above.
 *   remainingBudget     = income − totalSpent − unpaidObligations
 *   daysRemaining       = period end date − today (minimum 0), date-only math
 *   dailySafeToSpend    = remainingBudget / max(1, daysRemaining)
 *
 * Also returns:
 *   unpaidObligations — sum of unpaid cash + unpaid credit_payment this period
 *   spentToday       — sum of done spending transactions created today
 *   leftToday        — dailySafeToSpend − spentToday
 *   avg7d            — average daily spending over the last 7 days
 *   status           — 'healthy' | 'tight' | 'over' based on remainingBudget and leftToday
 */

interface SafeToSpendResponse {
  period_id: number;
  period_label: string;
  start_date: string;
  end_date: string;
  income: number;
  total_spent: number;
  credit_expenses_charged: number;
  unpaid_obligations: number;
  remaining_budget: number;
  days_elapsed: number;
  days_total: number;
  days_remaining: number;
  daily_safe_to_spend: number;
  spent_today: number;
  left_today: number;
  avg_7d: number;
  status: 'healthy' | 'tight' | 'over';
  time_elapsed_pct: number;
}

export const GET: APIRoute = async ({ url }) => {
  const periodIdParam = url.searchParams.get('period_id');
  const requestedPeriodId = periodIdParam ? parseInt(periodIdParam, 10) : undefined;

  // Resolve period: explicit param → active period
  let period: any;
  if (requestedPeriodId) {
    period = db.prepare('SELECT * FROM periods WHERE id = ?').get(requestedPeriodId);
  } else {
    // Active period: today falls within [start_date, end_date]
    const today = new Date().toISOString().slice(0, 10);
    period = db
      .prepare('SELECT * FROM periods WHERE start_date <= ? AND end_date >= ? ORDER BY start_date DESC LIMIT 1')
      .get(today, today);
  }

  if (!period) {
    // Legitimate state: new salary cycle (21st) before kickoff created its period.
    return new Response(
      JSON.stringify({ error: 'no_active_period' }),
      { status: 404, headers: { 'Content-Type': 'application/json' } }
    );
  }

  // --- Income ---
  const incomeRow = db
    .prepare('SELECT income FROM monthly_income WHERE period_id = ?')
    .get(period.id) as { income: number } | undefined;
  const income = incomeRow?.income ?? 0;

  // No income record = this period was never kicked off (approving an email or
  // adding a transaction can create the period row first). Serve the same
  // 404 the pre-kickoff state uses instead of a 0-income "Hemat IDR 0/hari".
  if (!incomeRow) {
    return new Response(
      JSON.stringify({ error: 'no_active_period' }),
      { status: 404, headers: { 'Content-Type': 'application/json' } }
    );
  }

  // --- Total spent (cash out this period: cash + credit_payment) ---
  // This is exactly getMonthlySummary().outcome.total. credit_expense is NOT
  // included: it is a liability settled by next period's credit_payment.
  const spentRow = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) as total
       FROM transactions
       WHERE period_id = ? AND done = 1 AND type IN ('cash', 'credit_payment')`
    )
    .get(period.id) as { total: number };
  const totalSpent = spentRow.total;

  // --- Credit expenses charged this period (paid next period) ---
  // Surfaced separately so the card can explain the gap between "charged"
  // and "cash out" without adding it to the envelope.
  const creditChargedRow = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) as total
       FROM transactions
       WHERE period_id = ? AND done = 1 AND type = 'credit_expense'`
    )
    .get(period.id) as { total: number };
  const creditExpensesCharged = creditChargedRow.total;

  // --- Unpaid obligations (committed spend, not yet paid) ---
  // done = 0 AND type IN ('cash','credit_payment') — same definition as the
  // projected balance in Dashboard (glance.unpaidTotal). Unpaid credit_expense
  // is deliberately excluded: it is already counted when the expense is
  // created (including it here would double count).
  const unpaidRow = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) as total
       FROM transactions
       WHERE period_id = ? AND done = 0 AND type IN ('cash', 'credit_payment')`
    )
    .get(period.id) as { total: number };
  const unpaidObligations = unpaidRow.total;

  // --- Period days computation (date-only, shared with the client) ---
  // Using T23:59:59 for the end date rounds the duration up and inflates both
  // days_total and days_elapsed by one (31/20 instead of 30/19 for a 21st→20th
  // period). Normalise both ends to midnight so day 1 is the start date.
  // The math itself lives in src/lib/period-days.ts so the hero ring, Spending
  // Pulse and Today's Budget cards print the exact same numbers as this API.
  const startDate = new Date(period.start_date + 'T00:00:00');
  const endDate = new Date(period.end_date + 'T00:00:00');
  const now = new Date();
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);

  const { daysTotal, daysElapsed, daysRemaining, pctElapsed } = computePeriodDayInfo(startDate, endDate, now);

  // --- Core computation ---
  const remainingBudget = income - totalSpent - unpaidObligations;
  const dailySafeToSpend = daysRemaining > 0 ? remainingBudget / daysRemaining : remainingBudget;

  // --- Spent today ---
  // Local calendar date (not UTC) so the window matches the user's day.
  const todayStr = `${todayStart.getFullYear()}-${String(todayStart.getMonth() + 1).padStart(2, '0')}-${String(
    todayStart.getDate()
  ).padStart(2, '0')}`;
  const todayRow = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) as total
       FROM transactions
       WHERE period_id = ? AND done = 1 AND type IN ('cash', 'credit_expense')
         AND DATE(created_time) = ?`
    )
    .get(period.id, todayStr) as { total: number };
  const spentToday = todayRow.total;

  const leftToday = dailySafeToSpend - spentToday;

  // --- 7-day average ---
  const sevenDaysAgo = new Date(now.getTime() - 7 * 86_400_000);
  const sevenDaysStr = sevenDaysAgo.toISOString().slice(0, 10);
  const avg7dRow = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) as total, COUNT(DISTINCT DATE(created_time)) as active_days
       FROM transactions
       WHERE period_id = ? AND done = 1 AND type IN ('cash', 'credit_expense')
         AND DATE(created_time) >= ?`
    )
    .get(period.id, sevenDaysStr) as { total: number; active_days: number };
  const avg7d = avg7dRow.total / 7; // average over 7 calendar days

  // --- Status ---
  let status: SafeToSpendResponse['status'] = 'healthy';
  if (remainingBudget < 0) {
    status = 'over';
  } else if (leftToday < 0 || (daysRemaining > 0 && remainingBudget / daysRemaining < avg7d * 0.5)) {
    status = 'tight';
  }

  const result: SafeToSpendResponse = {
    period_id: period.id,
    period_label: period.month,
    start_date: period.start_date,
    end_date: period.end_date,
    income,
    total_spent: totalSpent,
    credit_expenses_charged: Math.round(creditExpensesCharged),
    unpaid_obligations: Math.round(unpaidObligations),
    remaining_budget: remainingBudget,
    days_elapsed: daysElapsed,
    days_total: daysTotal,
    days_remaining: daysRemaining,
    daily_safe_to_spend: Math.round(dailySafeToSpend),
    spent_today: spentToday,
    left_today: Math.round(leftToday),
    avg_7d: Math.round(avg7d),
    status,
    time_elapsed_pct: Math.round(pctElapsed * 10) / 10,
  };

  return new Response(JSON.stringify(result), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};
