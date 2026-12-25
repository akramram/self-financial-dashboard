/**
 * Deteksi perubahan nominal tagihan rutin.
 *
 * Membandingkan pembayaran terakhir tiap tagihan rutin dengan baseline
 * (median hingga 3 periode sebelumnya, atau nominal template bila baru ada
 * satu pembayaran). Perubahan < 5% dianggap derau, bukan perubahan nyata.
 */

export interface BillAmountPoint {
  period_id: number;
  month: string;
  start_date: string;
  amount: number;
}

export interface BillSeriesInput {
  title: string;
  category: string | null;
  templateAmount: number;
  /** Titik pembayaran per periode, urutan bebas (diurutkan ulang di sini). */
  points: BillAmountPoint[];
}

export interface BillDriftItem {
  title: string;
  category: string | null;
  direction: 'up' | 'down';
  templateAmount: number;
  current: number;
  baseline: number;
  delta: number;
  pct: number;
  sinceMonth: string;
  periodsCompared: number;
}

export interface BillDriftResult {
  checkedCount: number;
  stableCount: number;
  changedCount: number;
  upCount: number;
  downCount: number;
  monthlyUpTotal: number;
  monthlyDownTotal: number;
  items: BillDriftItem[];
}

export const DEFAULT_DRIFT_THRESHOLD_PCT = 5;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export function detectBillDrift(
  series: BillSeriesInput[],
  options: { thresholdPct?: number; baselineWindow?: number } = {},
): BillDriftResult {
  const thresholdPct = options.thresholdPct ?? DEFAULT_DRIFT_THRESHOLD_PCT;
  const baselineWindow = options.baselineWindow ?? 3;

  const items: BillDriftItem[] = [];
  let checkedCount = 0;

  for (const s of series) {
    const points = s.points
      .filter((p) => p && Number.isFinite(p.amount) && p.amount > 0)
      .sort((a, b) => a.start_date.localeCompare(b.start_date));
    if (points.length === 0) continue;

    const latest = points[points.length - 1];
    let baseline: number;
    let sinceMonth = latest.month;
    let periodsCompared = 1;

    // Cukup data untuk membandingkan jendela terbaru vs jendela sebelumnya
    // (median dalam jendela tahan terhadap lonjakan satu periode).
    if (points.length >= baselineWindow + 1) {
      const latestWindow = points.slice(-baselineWindow);
      const priorWindow = points.slice(-(baselineWindow * 2), -baselineWindow);
      baseline = median(priorWindow.map((p) => p.amount));
      periodsCompared = latestWindow.length + priorWindow.length;
      const changedStart = latestWindow.find(
        (p) => baseline > 0 && Math.abs(((p.amount - baseline) / baseline) * 100) >= thresholdPct,
      );
      if (changedStart) sinceMonth = changedStart.month;
    } else {
      baseline = s.templateAmount;
      periodsCompared = points.length;
    }
    if (!(baseline > 0)) continue;

    checkedCount += 1;

    const delta = latest.amount - baseline;
    const pct = (delta / baseline) * 100;
    if (Math.abs(pct) < thresholdPct) continue;

    items.push({
      title: s.title,
      category: s.category,
      direction: delta > 0 ? 'up' : 'down',
      templateAmount: s.templateAmount,
      current: latest.amount,
      baseline,
      delta,
      pct,
      sinceMonth,
      periodsCompared,
    });
  }

  items.sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct));

  const up = items.filter((i) => i.direction === 'up');
  const down = items.filter((i) => i.direction === 'down');

  return {
    checkedCount,
    stableCount: checkedCount - items.length,
    changedCount: items.length,
    upCount: up.length,
    downCount: down.length,
    monthlyUpTotal: up.reduce((sum, i) => sum + i.delta, 0),
    monthlyDownTotal: down.reduce((sum, i) => sum + Math.abs(i.delta), 0),
    items,
  };
}

/** Normalisasi judul untuk pencocokan template <-> transaksi. */
export function normalizeBillTitle(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, ' ');
}
