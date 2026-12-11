import type { APIRoute } from 'astro';
import { db } from '../../lib/db';

export interface BudgetHistoryCell {
  period_id: number;
  spent: number;
  pct: number; // spent / limit * 100
  status: 'ok' | 'warning' | 'over'; // <75%, 75-100%, >100%
}

export interface BudgetHistoryCategory {
  name: string;
  color: string;
  limit: number;
  cells: BudgetHistoryCell[];
  overCount: number; // how many periods over budget
  okStreak: number; // current consecutive "ok" streak (most-recent first)
}

export interface BudgetHistoryPeriod {
  period_id: number;
  month: string;
  short: string; // e.g. "Dec '26"
}

export interface BudgetHistoryResult {
  periods: BudgetHistoryPeriod[];
  categories: BudgetHistoryCategory[];
}

function shortMonth(month: string): string {
  // "December 2026" → "Dec '26"
  const parts = month.split(' ');
  if (parts.length !== 2) return month;
  const mon = parts[0]?.slice(0, 3) ?? '';
  const yr = (parts[1] ?? '').slice(2);
  return `${mon} '${yr}`;
}

function cellStatus(pct: number): BudgetHistoryCell['status'] {
  if (pct > 100) return 'over';
  if (pct >= 75) return 'warning';
  return 'ok';
}

export const GET: APIRoute = async ({ url }) => {
  const nParam = url.searchParams.get('n');
  const n = nParam ? Math.min(Math.max(1, parseInt(nParam, 10) || 6), 12) : 6;

  // 1. Categories with a budget limit
  const cats = db
    .prepare('SELECT name, color, monthly_limit FROM categories WHERE monthly_limit > 0 ORDER BY monthly_limit DESC')
    .all() as { name: string; color: string; monthly_limit: number }[];

  if (cats.length === 0) {
    return new Response(JSON.stringify({ periods: [], categories: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // 2. Last N periods, oldest-first (for left-to-right display)
  const periods = db
    .prepare('SELECT id, month FROM periods ORDER BY start_date DESC LIMIT ?')
    .all(n) as { id: number; month: string }[];
  periods.reverse(); // oldest first

  const periodIds = periods.map((p) => p.id);

  if (periodIds.length === 0) {
    return new Response(JSON.stringify({ periods: [], categories: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // 3. Spending per category per period
  //    Uses same envelope as budget page: done transactions, type cash|credit_expense|credit_payment
  const placeholders = periodIds.map(() => '?').join(',');
  const spendRows = db
    .prepare(
      `SELECT period_id, category, SUM(amount) as total
       FROM transactions
       WHERE done = 1
         AND type IN ('cash', 'credit_expense', 'credit_payment')
         AND period_id IN (${placeholders})
       GROUP BY period_id, category`
    )
    .all(...periodIds) as { period_id: number; category: string; total: number }[];

  // Build lookup: spendMap[period_id][category] = amount
  const spendMap = new Map<number, Map<string, number>>();
  for (const row of spendRows) {
    if (!spendMap.has(row.period_id)) spendMap.set(row.period_id, new Map());
    spendMap.get(row.period_id)!.set(row.category, row.total);
  }

  // 4. Assemble result
  const histPeriods: BudgetHistoryPeriod[] = periods.map((p) => ({
    period_id: p.id,
    month: p.month,
    short: shortMonth(p.month),
  }));

  const histCategories: BudgetHistoryCategory[] = cats.map((cat) => {
    const cells: BudgetHistoryCell[] = histPeriods.map((hp) => {
      const spent = spendMap.get(hp.period_id)?.get(cat.name) ?? 0;
      const pct = cat.monthly_limit > 0 ? (spent / cat.monthly_limit) * 100 : 0;
      return {
        period_id: hp.period_id,
        spent,
        pct,
        status: cellStatus(pct),
      };
    });

    const overCount = cells.filter((c) => c.status === 'over').length;

    // Current ok streak: count consecutive "ok" cells from most recent backwards
    let okStreak = 0;
    for (let i = cells.length - 1; i >= 0; i--) {
      if (cells[i]!.status === 'ok') okStreak++;
      else break;
    }

    return {
      name: cat.name,
      color: cat.color,
      limit: cat.monthly_limit,
      cells,
      overCount,
      okStreak,
    };
  });

  const result: BudgetHistoryResult = {
    periods: histPeriods,
    categories: histCategories,
  };

  return new Response(JSON.stringify(result), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};
