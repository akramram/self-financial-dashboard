import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Route tests for /api/receipts — db and fs-touching helpers are mocked,
 * validation logic (mime, size, name pattern) stays real.
 */

const {
  mockGetTransactionById,
  mockSetTransactionReceipt,
  mockGetTransactionIdByReceipt,
  mockWriteReceipt,
  mockRemoveReceiptFile,
  mockReadReceipt,
} = vi.hoisted(() => ({
  mockGetTransactionById: vi.fn(),
  mockSetTransactionReceipt: vi.fn(),
  mockGetTransactionIdByReceipt: vi.fn(),
  mockWriteReceipt: vi.fn(),
  mockRemoveReceiptFile: vi.fn(),
  mockReadReceipt: vi.fn(),
}));

vi.mock('../lib/db', () => ({
  db: {},
  getTransactionById: mockGetTransactionById,
  setTransactionReceipt: mockSetTransactionReceipt,
  getTransactionIdByReceipt: mockGetTransactionIdByReceipt,
}));

vi.mock('../lib/receipts', async () => {
  const actual = await vi.importActual<typeof import('../lib/receipts')>('../lib/receipts');
  return {
    ...actual,
    writeReceipt: (...args: any[]) => mockWriteReceipt(...args),
    removeReceiptFile: (...args: any[]) => mockRemoveReceiptFile(...args),
    readReceipt: (...args: any[]) => mockReadReceipt(...args),
  };
});

const TINY_PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

import { POST } from '../pages/api/receipts/index';
import { GET, DELETE } from '../pages/api/receipts/[name]';

function jsonRequest(body: unknown, method = 'POST'): Request {
  return new Request('http://localhost/api/receipts', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const ctx: any = { params: {}, request: null, url: new URL('http://localhost/api/receipts') };

beforeEach(() => {
  vi.clearAllMocks();
});

describe('POST /api/receipts', () => {
  it('400 on malformed JSON', async () => {
    const res = await POST({ ...ctx, request: jsonRequest('{oops') } as any);
    expect(res.status).toBe(400);
  });

  it('400 on invalid transactionId', async () => {
    const res = await POST({
      ...ctx,
      request: jsonRequest({ transactionId: 'abc', dataUrl: `data:image/png;base64,${TINY_PNG_B64}` }),
    } as any);
    expect(res.status).toBe(400);
  });

  it('404 when transaction does not exist', async () => {
    mockGetTransactionById.mockReturnValue(undefined);
    const res = await POST({
      ...ctx,
      request: jsonRequest({ transactionId: 99, dataUrl: `data:image/png;base64,${TINY_PNG_B64}` }),
    } as any);
    expect(res.status).toBe(404);
  });

  it('400 on non-image dataUrl', async () => {
    mockGetTransactionById.mockReturnValue({ id: 7, receipt: null });
    const res = await POST({
      ...ctx,
      request: jsonRequest({ transactionId: 7, dataUrl: `data:text/html;base64,${TINY_PNG_B64}` }),
    } as any);
    expect(res.status).toBe(400);
    expect(mockWriteReceipt).not.toHaveBeenCalled();
  });

  it('stores receipt, replaces old file, returns name', async () => {
    mockGetTransactionById.mockReturnValue({ id: 7, receipt: '7-111.png' });
    const res = await POST({
      ...ctx,
      request: jsonRequest({ transactionId: 7, dataUrl: `data:image/png;base64,${TINY_PNG_B64}` }),
    } as any);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.receipt).toMatch(/^7-\d+\.png$/);
    expect(mockWriteReceipt).toHaveBeenCalledWith(json.receipt, expect.any(Buffer));
    expect(mockSetTransactionReceipt).toHaveBeenCalledWith(7, json.receipt);
    expect(mockRemoveReceiptFile).toHaveBeenCalledWith('7-111.png');
  });
});

describe('GET /api/receipts/[name]', () => {
  it('400 on traversal-style name', async () => {
    const res = await GET({ ...ctx, params: { name: '../financial.db' } } as any);
    expect(res.status).toBe(400);
    expect(mockReadReceipt).not.toHaveBeenCalled();
  });

  it('404 when file missing', async () => {
    mockReadReceipt.mockReturnValue(null);
    const res = await GET({ ...ctx, params: { name: '7-123.jpg' } } as any);
    expect(res.status).toBe(404);
  });

  it('serves image with content type', async () => {
    mockReadReceipt.mockReturnValue({ bytes: Buffer.from([1, 2, 3]), contentType: 'image/jpeg' });
    const res = await GET({ ...ctx, params: { name: '7-123.jpg' } } as any);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/jpeg');
  });
});

describe('DELETE /api/receipts/[name]', () => {
  it('clears the column and unlinks the file', async () => {
    mockGetTransactionIdByReceipt.mockReturnValue(7);
    const res = await DELETE({ ...ctx, params: { name: '7-123.jpg' } } as any);
    expect(res.status).toBe(200);
    expect(mockSetTransactionReceipt).toHaveBeenCalledWith(7, null);
    expect(mockRemoveReceiptFile).toHaveBeenCalledWith('7-123.jpg');
  });

  it('is idempotent when no transaction references the file', async () => {
    mockGetTransactionIdByReceipt.mockReturnValue(null);
    const res = await DELETE({ ...ctx, params: { name: '7-999.jpg' } } as any);
    expect(res.status).toBe(200);
    expect(mockSetTransactionReceipt).not.toHaveBeenCalled();
    expect(mockRemoveReceiptFile).toHaveBeenCalled();
  });
});
