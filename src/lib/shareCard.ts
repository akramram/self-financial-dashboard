/**
 * Share Summary Card — renders a period summary into a PNG (1080×1350, 4:5 —
 * WhatsApp/IG friendly) using the plain Canvas 2D API. No new dependencies.
 *
 * Split into three layers so the pure parts are testable in jsdom (no canvas):
 *   buildShareCard(summary)  → plain data
 *   drawShareCard(ctx, card) → only ctx.* calls, testable with a mock ctx
 *   shareOrDownload(blob)    → navigator.share with files, download fallback
 */
import type { MonthlySummary } from './data';
import { formatIdr } from './utils';

export interface ShareCardData {
  month: string;
  periodRange: string;
  income: number;
  spent: number;
  saved: number;
  savingsRatePct: number;
  networth: number;
  topCategories: { name: string; amount: number; pct: number }[];
}

export const CARD_W = 1080;
export const CARD_H = 1350;

/** Dark navy card — matches the dashboard's dark theme; screenshots well on chat apps. */
const C = {
  bg: '#0f172a',
  panel: '#1e293b',
  text: '#f8fafc',
  muted: '#94a3b8',
  accent: '#34d399', // emerald (income/saved)
  spent: '#ef4444', // red (spent)
  gold: '#f59e0b', // gold (networth)
  bar: '#334155',
};

const FONT = '-apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

export function buildShareCard(s: MonthlySummary): ShareCardData {
  const entries = Object.entries(s.category_totals ?? {}).filter(([, v]) => v > 0);
  const totals = entries.sort((a, b) => b[1] - a[1]).slice(0, 5);
  // Denominator = sum of ALL category totals, not outcome.total — category_totals
  // includes credit expenses & Invest that outcome.total counts differently, which
  // made pct rows sum past 100%.
  const catSum = entries.reduce((acc, [, v]) => acc + v, 0);
  const spentTotal = s.outcome?.total ?? 0;
  const start = s.start_date ?? s.date;
  const end = s.end_date ?? '';
  return {
    month: s.month,
    periodRange: end ? `${start} s/d ${end}` : String(start ?? ''),
    income: s.income ?? 0,
    spent: spentTotal,
    saved: s.savings ?? Math.max(0, (s.income ?? 0) - spentTotal),
    savingsRatePct: typeof s.savings_rate_pct === 'number' ? s.savings_rate_pct : 0,
    networth: s.networth ?? 0,
    topCategories: totals.map(([name, amount]) => ({
      name,
      amount,
      pct: catSum > 0 ? Math.round((amount / catSum) * 100) : 0,
    })),
  };
}

type Ctx = CanvasRenderingContext2D;

function row(ctx: Ctx, y: number, label: string, value: string, color: string) {
  ctx.font = `500 34px ${FONT}`;
  ctx.fillStyle = C.muted;
  ctx.textAlign = 'left';
  ctx.fillText(label, 72, y);
  ctx.font = `700 36px ${FONT}`;
  ctx.fillStyle = color;
  ctx.textAlign = 'right';
  ctx.fillText(value, CARD_W - 72, y);
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function drawShareCard(ctx: Ctx, card: ShareCardData): void {
  // Background
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  // Top accent strip — one deliberate accent, marks the card as FinDash
  ctx.fillStyle = C.accent;
  ctx.fillRect(0, 0, CARD_W, 14);

  // Header
  ctx.textAlign = 'left';
  ctx.font = `800 40px ${FONT}`;
  ctx.fillStyle = C.text;
  ctx.fillText('FinDash', 72, 110);
  ctx.font = `500 32px ${FONT}`;
  ctx.fillStyle = C.muted;
  ctx.textAlign = 'right';
  ctx.fillText(card.month, CARD_W - 72, 110);

  // Hero: saved
  ctx.textAlign = 'left';
  ctx.font = `500 30px ${FONT}`;
  ctx.fillStyle = C.muted;
  ctx.fillText('Ditabung periode ini', 72, 210);
  ctx.font = `800 96px ${FONT}`;
  ctx.fillStyle = card.saved > 0 ? C.accent : C.spent;
  ctx.fillText(formatIdr(card.saved), 72, 320);
  ctx.font = `600 34px ${FONT}`;
  ctx.fillStyle = C.muted;
  ctx.fillText(`Saving rate ${card.savingsRatePct.toFixed(1)}%`, 72, 380);

  // Income / Spent / Networth panel
  roundRect(ctx, 56, 430, CARD_W - 112, 260, 28);
  ctx.fillStyle = C.panel;
  ctx.fill();
  row(ctx, 510, 'Pemasukan', formatIdr(card.income), C.accent);
  row(ctx, 585, 'Pengeluaran', formatIdr(card.spent), C.spent);
  row(ctx, 660, 'Net worth', formatIdr(card.networth), C.gold);

  // Top categories with bars
  let y = 770;
  ctx.textAlign = 'left';
  ctx.font = `700 34px ${FONT}`;
  ctx.fillStyle = C.text;
  ctx.fillText('Top kategori', 72, y);
  const barMax = card.topCategories[0]?.amount ?? 1;
  for (const c of card.topCategories) {
    y += 40;
    ctx.font = `500 30px ${FONT}`;
    ctx.fillStyle = C.muted;
    ctx.textAlign = 'left';
    ctx.fillText(c.name, 72, y);
    ctx.textAlign = 'right';
    ctx.fillStyle = C.text;
    ctx.font = `600 30px ${FONT}`;
    ctx.fillText(`${formatIdr(c.amount)}  (${c.pct}%)`, CARD_W - 72, y);
    y += 20;
    const w = CARD_W - 144;
    roundRect(ctx, 72, y, w, 12, 6);
    ctx.fillStyle = C.bar;
    ctx.fill();
    const fw = Math.max(12, Math.round((c.amount / barMax) * w));
    roundRect(ctx, 72, y, fw, 12, 6);
    ctx.fillStyle = C.accent;
    ctx.fill();
    y += 32;
  }

  // Footer
  ctx.textAlign = 'left';
  ctx.font = `400 26px ${FONT}`;
  ctx.fillStyle = C.muted;
  ctx.fillText(`Periode ${card.periodRange}`, 72, CARD_H - 60);
  ctx.textAlign = 'right';
  ctx.fillText(`Dibuat ${new Date().toLocaleDateString('id-ID')}`, CARD_W - 72, CARD_H - 60);
}

export function renderShareCardPng(card: ShareCardData): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error('Canvas 2D tidak tersedia'));
  drawShareCard(ctx, card);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Gagal membuat gambar'))),
      'image/png',
    );
  });
}

/** Web Share API with files; falls back to a plain download. User cancel is not an error. */
export async function shareOrDownload(blob: Blob, filename: string, text: string): Promise<'shared' | 'downloaded'> {
  const file = new File([blob], filename, { type: 'image/png' });
  const nav = navigator as Navigator & { canShare?(d: { files: File[] }): boolean };
  if (typeof nav.share === 'function' && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], text });
      return 'shared';
    } catch (err: any) {
      if (err?.name === 'AbortError') return 'shared'; // user cancelled — not a failure
      // fall through to download
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return 'downloaded';
}
