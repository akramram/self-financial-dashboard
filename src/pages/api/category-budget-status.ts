import type { APIRoute } from 'astro';
import { getCategoryBudgetStatus } from '../../lib/db';

/**
 * Lean limit-vs-spend payload for the add-form budget guardrail.
 * Optional `?period_id=` for backdated periods; defaults to the active period.
 */
export const GET: APIRoute = async ({ url }) => {
  const periodIdParam = url.searchParams.get('period_id');
  const parsed = periodIdParam ? parseInt(periodIdParam, 10) : NaN;
  const periodId = Number.isFinite(parsed) ? parsed : undefined;

  const result = getCategoryBudgetStatus(periodId);

  return new Response(JSON.stringify(result), {
    status: 200,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
};
