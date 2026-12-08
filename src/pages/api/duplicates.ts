import type { APIRoute } from 'astro';
import { db } from '../../lib/db';
import { findDuplicateGroups, type DupRow } from '../../lib/duplicate-scan';

const WINDOW_SECONDS = 600;

export const GET: APIRoute = async () => {
  const rows = db
    .prepare(
      `SELECT t.id, t.title, t.amount, t.type, t.category, t.done, t.date,
              t.created_time, t.period_id, t.notes, p.month
       FROM transactions t
       LEFT JOIN periods p ON p.id = t.period_id
       WHERE t.created_time IS NOT NULL`
    )
    .all() as DupRow[];

  const groups = findDuplicateGroups(rows, { windowSeconds: WINDOW_SECONDS });

  return new Response(
    JSON.stringify({ groups, windowSeconds: WINDOW_SECONDS }),
    { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } }
  );
};
