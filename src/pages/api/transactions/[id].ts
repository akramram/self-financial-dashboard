import type { APIRoute } from 'astro';
import { parseJsonBody, jsonError } from '../../../lib/http';
import { updateTransaction, deleteTransaction, getTransactionById, ensureCategory } from '../../../lib/db';

export const GET: APIRoute = async ({ params }) => {
  const id = Number(params.id);
  const row = getTransactionById(id);
  if (!row) {
    return new Response(JSON.stringify({ error: 'Not found' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
  }
  return new Response(JSON.stringify(row), { headers: { 'Content-Type': 'application/json' } });
};

export const PUT: APIRoute = async ({ params, request }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return jsonError('Invalid transaction id', 400);
  }
  const existing = getTransactionById(id);
  if (!existing) {
    return jsonError('Transaction not found', 404);
  }
  const body = await parseJsonBody(request);
  if (!body) return jsonError('Invalid JSON body');
  try {
    if (typeof body.category === 'string' && body.category.trim()) ensureCategory(body.category.trim());
    updateTransaction(id, body);
    return new Response(JSON.stringify({ success: true }), { headers: { 'Content-Type': 'application/json' } });
  } catch (err: any) {
    return jsonError(err?.message || 'Failed to update transaction', 400);
  }
};

export const DELETE: APIRoute = async ({ params }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return jsonError('Invalid transaction id', 400);
  }
  deleteTransaction(id);
  return new Response(JSON.stringify({ success: true }), { headers: { 'Content-Type': 'application/json' } });
};
