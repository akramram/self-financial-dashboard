import type { APIRoute } from 'astro';
import { getAssets, createAsset } from '../../../lib/db';
import { parseJsonBody, jsonError } from '../../../lib/http';

export const GET: APIRoute = async ({ request }) => {
  const url = new URL(request.url);
  const category = url.searchParams.get('category') || undefined;
  const status = url.searchParams.get('status') || undefined;
  const q = url.searchParams.get('q') || undefined;

  const assets = getAssets({ category, status, q });
  return new Response(JSON.stringify(assets), {
    headers: { 'Content-Type': 'application/json' },
  });
};

export const POST: APIRoute = async ({ request }) => {
  const body = await parseJsonBody(request);
  if (!body || typeof body !== 'object') {
    return jsonError('Invalid JSON body', 400);
  }
  try {
    const asset = createAsset(body);
    return new Response(JSON.stringify(asset), {
      status: 201,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err: any) {
    return jsonError(err?.message || 'Failed to create asset', 400);
  }
};
