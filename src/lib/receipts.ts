/**
 * Server-side receipt storage helpers (Node only — uses fs/path).
 * Receipts are small JPEG/PNG/WebP images attached to a transaction,
 * stored under data/receipts/ and served via /api/receipts/[name]
 * (session-cookie auth applies, same as every other /api route).
 */
import fs from 'node:fs';
import path from 'node:path';

const RECEIPT_DIR = path.resolve('./data/receipts');
const MAX_BYTES = 3 * 1024 * 1024; // 3MB decoded — plenty for a downscaled phone photo
const ALLOWED: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

/** Filename pattern: `<txId>-<timestamp>.<ext>`. Anything else is rejected (no traversal). */
export const RECEIPT_NAME_RE = /^\d+-\d+\.(jpg|png|webp)$/;

export function receiptPath(name: string): string {
  return path.join(RECEIPT_DIR, name);
}

export function buildReceiptName(txId: number, ext: string): string {
  return `${txId}-${Date.now()}.${ext}`;
}

/**
 * Parse a `data:<mime>;base64,...` URL into bytes.
 * Throws on non-image mime, malformed prefix, or oversize payload.
 */
export function parseReceiptDataUrl(dataUrl: unknown): { bytes: Buffer; ext: string } {
  if (typeof dataUrl !== 'string') throw new Error('dataUrl must be a string');
  const m = /^data:([^;]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
  if (!m) throw new Error('Invalid data URL');
  const ext = ALLOWED[m[1].toLowerCase()];
  if (!ext) throw new Error('Only JPEG, PNG, or WebP images are allowed');
  const bytes = Buffer.from(m[2], 'base64');
  if (bytes.length === 0) throw new Error('Empty image data');
  if (bytes.length > MAX_BYTES) throw new Error('Image too large (max 3MB)');
  return { bytes, ext };
}

export function writeReceipt(name: string, bytes: Buffer): void {
  fs.mkdirSync(RECEIPT_DIR, { recursive: true });
  fs.writeFileSync(receiptPath(name), bytes);
}

/** Best-effort unlink — a missing file is not an error. */
export function removeReceiptFile(name: string | null | undefined): void {
  if (!name || !RECEIPT_NAME_RE.test(name)) return;
  try { fs.unlinkSync(receiptPath(name)); } catch { /* already gone */ }
}

export function readReceipt(name: string): { bytes: Buffer; contentType: string } | null {
  if (!RECEIPT_NAME_RE.test(name)) return null;
  const file = receiptPath(name);
  if (!fs.existsSync(file)) return null;
  const ext = name.split('.').pop()!;
  const contentType = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
  return { bytes: fs.readFileSync(file), contentType };
}
