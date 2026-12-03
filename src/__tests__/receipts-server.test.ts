import { describe, it, expect } from 'vitest';
import { parseReceiptDataUrl, RECEIPT_NAME_RE } from '../lib/receipts';

const TINY_PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

describe('receipts — parseReceiptDataUrl', () => {
  it('accepts a valid PNG data URL', () => {
    const { bytes, ext } = parseReceiptDataUrl(`data:image/png;base64,${TINY_PNG_B64}`);
    expect(ext).toBe('png');
    expect(bytes.length).toBeGreaterThan(0);
    // PNG magic number
    expect(bytes[0]).toBe(0x89);
  });

  it('maps image/jpeg to jpg extension', () => {
    const { ext } = parseReceiptDataUrl(`data:image/jpeg;base64,${TINY_PNG_B64}`);
    expect(ext).toBe('jpg');
  });

  it('rejects non-image mime types', () => {
    expect(() => parseReceiptDataUrl(`data:text/html;base64,${TINY_PNG_B64}`)).toThrow(/JPEG, PNG, or WebP/);
  });

  it('rejects malformed data URLs', () => {
    expect(() => parseReceiptDataUrl('http://example.com/img.png')).toThrow(/Invalid data URL/);
    expect(() => parseReceiptDataUrl(null)).toThrow(/must be a string/);
    expect(() => parseReceiptDataUrl('data:image/png;base64,not base64!!')).toThrow(/Invalid data URL/);
  });

  it('rejects payloads over 3MB', () => {
    const big = Buffer.alloc(3 * 1024 * 1024 + 10, 1).toString('base64');
    expect(() => parseReceiptDataUrl(`data:image/png;base64,${big}`)).toThrow(/too large/);
  });
});

describe('receipts — RECEIPT_NAME_RE traversal guard', () => {
  it('accepts canonical names', () => {
    expect(RECEIPT_NAME_RE.test('42-1733200000000.jpg')).toBe(true);
    expect(RECEIPT_NAME_RE.test('1-2.png')).toBe(true);
    expect(RECEIPT_NAME_RE.test('1-2.webp')).toBe(true);
  });

  it('rejects traversal and foreign names', () => {
    expect(RECEIPT_NAME_RE.test('../financial.db')).toBe(false);
    expect(RECEIPT_NAME_RE.test('..%2F..%2Fetc%2Fpasswd')).toBe(false);
    expect(RECEIPT_NAME_RE.test('42-1.jpg.exe')).toBe(false);
    expect(RECEIPT_NAME_RE.test('42-1.svg')).toBe(false);
    expect(RECEIPT_NAME_RE.test('')).toBe(false);
  });
});
