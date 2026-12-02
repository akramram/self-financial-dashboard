import type { APIRoute } from 'astro';
import { parseJsonBody, jsonError } from '../../../lib/http';
import { mergeCategories, getCategoryById } from '../../../lib/db';

// POST /api/categories/merge { sourceId, targetId }
// Static segment wins over [id].ts, so no route conflict.
export const POST: APIRoute = async ({ request }) => {
  const body = await parseJsonBody(request);
  if (!body) return jsonError('Invalid JSON body');
  const sourceId = Number(body.sourceId);
  const targetId = Number(body.targetId);
  if (!Number.isInteger(sourceId) || !Number.isInteger(targetId) || sourceId <= 0 || targetId <= 0) {
    return jsonError('sourceId and targetId are required integers');
  }
  if (sourceId === targetId) return jsonError('Source and target must be different categories');
  if (!getCategoryById(sourceId) || !getCategoryById(targetId)) {
    return jsonError('Category not found', 404);
  }
  try {
    const result = mergeCategories(sourceId, targetId);
    return new Response(JSON.stringify({ success: true, ...result }), {
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (e: any) {
    return jsonError(e?.message || 'Merge failed', 500);
  }
};
