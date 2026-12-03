import type { APIRoute } from 'astro';
import { parseJsonBody, jsonError } from '../../../lib/http';
import { getTransactionById, setTransactionReceipt } from '../../../lib/db';
import { parseReceiptDataUrl, buildReceiptName, writeReceipt, removeReceiptFile } from '../../../lib/receipts';

/**
 * POST /api/receipts
 * Body: { transactionId: number, dataUrl: string }
 * Attaches (or replaces) the receipt image for a transaction. The client
 * downscales to a JPEG data URL before upload; the server re-validates
 * mime + size and stores the file under data/receipts/.
 */
export const POST: APIRoute = async ({ request }) => {
  const body = await parseJsonBody(request);
  if (!body) return jsonError('Invalid JSON body');

  const txId = Number(body.transactionId);
  if (!Number.isInteger(txId) || txId <= 0) return jsonError('Invalid transactionId');
  const tx = getTransactionById(txId);
  if (!tx) return jsonError('Transaction not found', 404);

  let parsed: { bytes: Buffer; ext: string };
  try {
    parsed = parseReceiptDataUrl(body.dataUrl);
  } catch (err: any) {
    return jsonError(err?.message || 'Invalid image');
  }

  try {
    const name = buildReceiptName(txId, parsed.ext);
    writeReceipt(name, parsed.bytes);
    // Replace: drop the previous file only after the new one is on disk.
    const old = typeof tx.receipt === 'string' ? tx.receipt : null;
    setTransactionReceipt(txId, name);
    if (old && old !== name) removeReceiptFile(old);
    return new Response(JSON.stringify({ receipt: name }), {
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err: any) {
    return jsonError(err?.message || 'Failed to store receipt', 500);
  }
};
