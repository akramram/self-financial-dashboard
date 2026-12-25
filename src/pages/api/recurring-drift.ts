import type { APIRoute } from 'astro';
import { db } from '../../lib/db';
import {
  detectBillDrift,
  normalizeBillTitle,
  type BillAmountPoint,
  type BillSeriesInput,
} from '../../lib/recurring-drift';

interface TemplateRow {
  title: string;
  category: string | null;
  amount: number;
}

interface TxRow {
  title: string;
  period_id: number;
  month: string;
  start_date: string;
  amount: number;
}

/**
 * GET /api/recurring-drift
 * Perubahan nominal tagihan rutin aktif dibanding baseline periode sebelumnya.
 */
export const GET: APIRoute = async () => {
  const templates = db
    .prepare(
      `SELECT title, category, amount FROM recurring_transactions
       WHERE active = 1 ORDER BY id`,
    )
    .all() as TemplateRow[];

  if (templates.length === 0) {
    return new Response(
      JSON.stringify(detectBillDrift([])),
      { headers: { 'Content-Type': 'application/json' } },
    );
  }

  const txs = db
    .prepare(
      `SELECT t.title AS title, p.id AS period_id, p.month AS month,
              p.start_date AS start_date, SUM(t.amount) AS amount
       FROM transactions t
       JOIN periods p ON p.id = t.period_id
       WHERE t.done = 1 AND t.amount > 0
       GROUP BY t.title, p.id
       ORDER BY p.start_date ASC`,
    )
    .all() as TxRow[];

  const byTitle = new Map<string, BillAmountPoint[]>();
  for (const tx of txs) {
    const key = normalizeBillTitle(tx.title);
    const list = byTitle.get(key) ?? [];
    list.push({
      period_id: tx.period_id,
      month: tx.month,
      start_date: tx.start_date,
      amount: tx.amount,
    });
    byTitle.set(key, list);
  }

  // Satu template per judul (jaga-jaga bila ada duplikat judul).
  const seen = new Set<string>();
  const series: BillSeriesInput[] = [];
  for (const tpl of templates) {
    const key = normalizeBillTitle(tpl.title);
    if (seen.has(key)) continue;
    seen.add(key);
    series.push({
      title: tpl.title,
      category: tpl.category ?? null,
      templateAmount: tpl.amount,
      points: byTitle.get(key) ?? [],
    });
  }

  const result = detectBillDrift(series);
  return new Response(JSON.stringify(result), {
    headers: { 'Content-Type': 'application/json' },
  });
};
