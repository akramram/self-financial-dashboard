import type { APIRoute } from 'astro';
import { jsonError } from '../../../lib/http';
import { getTransactionIdByReceipt, setTransactionReceipt } from '../../../lib/db';
import { readReceipt, removeReceiptFile, RECEIPT_NAME_RE } from '../../../lib/receipts';

/**
 * GET /api/receipts/[name] — serve a stored receipt image (session-authed
 * via middleware; <img src> sends the cookie same-origin).
 * DELETE /api/receipts/[name] — detach: unlink file + clear the tx column.
 */
export const GET: APIRoute = async ({ params }) => {
  const name = String(params.name ?? '');
  if (!RECEIPT_NAME_RE.test(name)) return jsonError('Invalid receipt name', 400);
  const file = readReceipt(name);
  if (!file) return jsonError('Receipt not found', 404);
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      'Content-Type': file.contentType,
      'Cache-Control': 'private, max-age=86400',
    },
  });
};

export const DELETE: APIRoute = async ({ params }) => {
  const name = String(params.name ?? '');
  if (!RECEIPT_NAME_RE.test(name)) return jsonError('Invalid receipt name', 400);
  const txId = getTransactionIdByReceipt(name);
  if (txId != null) setTransactionReceipt(txId, null);
  removeReceiptFile(name);
  return new Response(JSON.stringify({ success: true }), {
    headers: { 'Content-Type': 'application/json' },
  });
};
