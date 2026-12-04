/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import '@testing-library/jest-dom/vitest';

import { buildShareCard, drawShareCard, shareOrDownload, CARD_W, CARD_H } from '../lib/shareCard';
import ShareSummaryButton from '../components/ShareSummaryButton';
import type { MonthlySummary } from '../lib/data';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const summary: MonthlySummary = {
  period_id: 42,
  month: 'December 2026',
  date: '2026-11-21',
  start_date: '2026-11-21',
  end_date: '2026-12-20',
  income: 10000000,
  outcome: { cash: 2000000, credit_payment: 1000000, credit_expenses: 1000000, total: 4000000 },
  savings: 6000000,
  savings_rate_pct: 60,
  networth: 500000000,
  category_totals: { Makanan: 1500000, Transport: 500000, Belanja: 2000000, Zero: 0, A: 10, B: 20, C: 30, D: 40 },
};

function mockCtx() {
  const calls: { fn: string; args: any[] }[] = [];
  const handler: ProxyHandler<any> = {
    get(_t, prop: string) {
      if (prop === 'canvas') return { width: CARD_W, height: CARD_H };
      return (...args: any[]) => { calls.push({ fn: prop, args }); };
    },
    set() { return true; },
  };
  return { ctx: new Proxy({}, handler) as unknown as CanvasRenderingContext2D, calls };
}

describe('buildShareCard', () => {
  it('takes top 5 non-zero categories sorted desc with pct of total category spend', () => {
    const card = buildShareCard(summary);
    expect(card.topCategories).toHaveLength(5);
    // pct base = sum of all non-zero category_totals (4,000,100), not outcome.total
    expect(card.topCategories[0]).toEqual({ name: 'Belanja', amount: 2000000, pct: 50 });
    expect(card.topCategories[1]).toEqual({ name: 'Makanan', amount: 1500000, pct: 37 });
    expect(card.topCategories.some((c) => c.name === 'Zero')).toBe(false);
  });

  it('maps period, totals, and period range', () => {
    const card = buildShareCard(summary);
    expect(card.month).toBe('December 2026');
    expect(card.periodRange).toBe('2026-11-21 s/d 2026-12-20');
    expect(card.income).toBe(10000000);
    expect(card.spent).toBe(4000000);
    expect(card.saved).toBe(6000000);
    expect(card.savingsRatePct).toBe(60);
  });

  it('falls back saved = income - spent when savings missing', () => {
    const card = buildShareCard({ ...summary, savings: undefined as any });
    expect(card.saved).toBe(6000000);
  });
});

describe('drawShareCard', () => {
  it('paints background, accent strip, and all money figures', () => {
    const { ctx, calls } = mockCtx();
    drawShareCard(ctx, buildShareCard(summary));
    const texts = calls.filter((c) => c.fn === 'fillText').map((c) => String(c.args[0]));
    expect(texts).toContain('FinDash');
    expect(texts).toContain('December 2026');
    expect(texts.some((t) => t.includes('10.000.000'))).toBe(true); // income
    expect(texts.some((t) => t.includes('4.000.000'))).toBe(true); // spent
    expect(texts.some((t) => t.includes('6.000.000'))).toBe(true); // saved hero
    expect(texts.some((t) => t.includes('Belanja'))).toBe(true);
    expect(calls.some((c) => c.fn === 'fillRect' && c.args[2] === CARD_W && c.args[3] === CARD_H)).toBe(true);
  });
});

describe('shareOrDownload', () => {
  beforeEach(() => {
    vi.stubGlobal('URL', Object.assign(new URL('', 'http://x').constructor, {
      createObjectURL: vi.fn(() => 'blob:mock'),
      revokeObjectURL: vi.fn(),
    }));
  });

  it('uses navigator.share with files when available', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, share, canShare: () => true });
    const blob = new Blob(['x'], { type: 'image/png' });
    const how = await shareOrDownload(blob, 'a.png', 'text');
    expect(how).toBe('shared');
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ files: expect.any(Array), text: 'text' }));
    vi.unstubAllGlobals();
  });

  it('treats user cancel (AbortError) as shared, not an error', async () => {
    const err = Object.assign(new Error('cancel'), { name: 'AbortError' });
    vi.stubGlobal('navigator', { ...navigator, share: vi.fn().mockRejectedValue(err), canShare: () => true });
    const how = await shareOrDownload(new Blob(['x']), 'a.png', 't');
    expect(how).toBe('shared');
    vi.unstubAllGlobals();
  });

  it('falls back to download when navigator.share missing', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    vi.stubGlobal('navigator', { ...navigator, share: undefined, canShare: undefined });
    const how = await shareOrDownload(new Blob(['x']), 'findash.png', 't');
    expect(how).toBe('downloaded');
    expect(click).toHaveBeenCalled();
    click.mockRestore();
    vi.unstubAllGlobals();
  });
});

describe('ShareSummaryButton', () => {
  beforeEach(() => {
    // jsdom has no canvas backend — stub getContext + toBlob.
    const { ctx } = mockCtx();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as any);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, cb: any) {
      cb(new Blob(['png'], { type: 'image/png' }));
    });
  });

  it('renders nothing without a summary (no dead control)', () => {
    const { container } = render(<ShareSummaryButton summary={null} />);
    expect(container.querySelector('button')).toBeNull();
  });

  it('renders a 44px labelled share button and produces a PNG on click', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:mock'), revokeObjectURL: vi.fn() }));
    vi.stubGlobal('navigator', { ...navigator, share: undefined, canShare: undefined });
    render(<ShareSummaryButton summary={summary} />);
    const btn = screen.getByLabelText('Bagikan ringkasan December 2026 sebagai gambar');
    expect(btn.className).toContain('w-[44px]');
    fireEvent.click(btn);
    await waitFor(() => expect(click).toHaveBeenCalled());
    click.mockRestore();
    vi.unstubAllGlobals();
  });
});
