import type { APIRoute } from 'astro';
import { getAssetById, updateAsset, deleteAsset } from '../../../lib/db';
import { parseJsonBody, jsonError } from '../../../lib/http';

function parseId(raw: string | undefined): number | null {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export const GET: APIRoute = async ({ params }) => {
  const id = parseId(params.id);
  if (!id) return jsonError('Invalid asset id', 400);
  const asset = getAssetById(id);
  if (!asset) return jsonError('Asset not found', 404);
  return new Response(JSON.stringify(asset), {
    headers: { 'Content-Type': 'application/json' },
  });
};

export const PATCH: APIRoute = async ({ params, request }) => {
  const id = parseId(params.id);
  if (!id) return jsonError('Invalid asset id', 400);
  const existing = getAssetById(id);
  if (!existing) return jsonError('Asset not found', 404);

  const body = await parseJsonBody(request);
  if (!body || typeof body !== 'object') {
    return jsonError('Invalid JSON body', 400);
  }
  try {
    const asset = updateAsset(id, body);
    return new Response(JSON.stringify({ success: true, asset }), {
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err: any) {
    return jsonError(err?.message || 'Failed to update asset', 400);
  }
};

export const DELETE: APIRoute = async ({ params }) => {
  const id = parseId(params.id);
  if (!id) return jsonError('Invalid asset id', 400);
  const existing = getAssetById(id);
  if (!existing) return jsonError('Asset not found', 404);

  deleteAsset(id);
  return new Response(JSON.stringify({ success: true }), {
    headers: { 'Content-Type': 'application/json' },
  });
};
