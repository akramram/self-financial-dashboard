import React, { useMemo } from 'react';
import type { MonthlySummary, Transaction } from '../lib/data';
import { formatIdr } from '../lib/utils';
import { computePeriodPaceCompare } from '../lib/period-pace';
import { TrendingDown, TrendingUp, Minus } from 'lucide-react';
import GlassCard from './ui/glass-card';

// ─────────────────────────────────────────────────────────────────────────────
// PeriodPaceCompare — "apakah saya belanja lebih banyak dari periode lalu?"
//
// Cash-out kumulatif periode aktif dipotong di HARI INI, dibandingkan dengan
// periode sebelumnya yang dipotong di hari ke-N yang sama. Kartu lain di Flow
// menjawab pertanyaan berbeda: Spending Pulse (aktual vs ekspektasi income),
// PeriodClosingCard (proyeksi akhir periode, hanya 10 hari terakhir), dan
// PeriodVsAverage (selisih per kategori vs rata-rata 6 periode).
//
// Data: props `transactions` dari dashboard (semua transaksi), tanpa API baru.
// Envelope sama dengan Safe to Spend: done + (cash | credit_payment).
// ─────────────────────────────────────────────────────────────────────────────

interface Props {
  transactions: Transaction[];
  summaries: MonthlySummary[];
  activeMonth: string;
}

function shortLabel(label: string): string {
  const [month, year] = label.split(' ');
  return year ? `${month.slice(0, 3)} ${year}` : label;
}

/** Polyline points for a cumulative series, normalized into a 100×30 box. */
function points(cumulative: number[], max: number): string {
  if (cumulative.length === 0) return '';
  const last = Math.max(1, cumulative.length - 1);
  return cumulative
    .map((value, i) => {
      const x = (i / last) * 100;
      const y = 30 - (max > 0 ? (value / max) * 30 : 0);
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(' ');
}

export default function PeriodPaceCompare({ transactions, summaries, activeMonth }: Props) {
  const previousMonth = useMemo(() => {
    const sorted = [...summaries].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    const idx = sorted.findIndex((s) => s.month === activeMonth);
    return idx > 0 ? sorted[idx - 1].month : null;
  }, [summaries, activeMonth]);

  const pace = useMemo(() => {
    if (!previousMonth) return null;
    return computePeriodPaceCompare(transactions, activeMonth, previousMonth);
  }, [transactions, activeMonth, previousMonth]);

  if (!pace) return null;

  const { current, previous, delta, deltaPct, verdict, inProgress } = pace;
  const max = Math.max(
    current.cumulative[current.cumulative.length - 1] ?? 0,
    previous.cumulative[previous.cumulative.length - 1] ?? 0,
  );
  const showChart = current.cutoffDay >= 3;
  // Sub-10% moves keep one decimal: 0,4% printed as "0%" reads like no change.
  const pctText = Math.abs(deltaPct) < 10 ? `${Math.abs(deltaPct).toFixed(1).replace('.', ',')}%` : `${Math.abs(deltaPct).toFixed(0)}%`;
  // Start of period: nothing paid in cash yet. "Lebih hemat -100%" against a
  // full previous cut would be a claim about a period that has barely begun,
  // so say what is actually true instead of declaring a verdict.
  const noSpendYet = current.spent === 0;
  const verdictCopy = noSpendYet
    ? 'Belum ada pengeluaran tunai di periode ini'
    : verdict === 'less'
      ? `Lebih hemat ${formatIdr(Math.abs(delta))} (-${pctText})`
      : verdict === 'more'
        ? `Lebih boros ${formatIdr(Math.abs(delta))} (+${pctText})`
        : 'Sama dengan periode lalu';
  const VerdictIcon = noSpendYet ? Minus : verdict === 'less' ? TrendingDown : verdict === 'more' ? TrendingUp : Minus;
  const verdictColor = noSpendYet
    ? 'text-slate-600 dark:text-white/60'
    : verdict === 'less'
      ? 'text-emerald-700 dark:text-emerald-400'
      : verdict === 'more'
        ? 'text-rose-600 dark:text-rose-400'
        : 'text-slate-500 dark:text-white/50';

  const chartLabel =
    `Belanja kumulatif periode ini ${formatIdr(current.spent)} sampai hari ke-${current.cutoffDay}, ` +
    `periode lalu ${formatIdr(previous.spent)} sampai hari ke-${previous.cutoffDay}.`;

  return (
    <GlassCard className="mb-4">
      <div className="flex items-start justify-between gap-3 mb-3">
        <h3 className="text-base font-semibold text-slate-800 dark:text-white/80">
          Pace vs {shortLabel(previous.label)}
        </h3>
        <span className="text-[11px] text-slate-500 dark:text-white/50 shrink-0 pt-1">
          Hari ke-{current.cutoffDay} dari {current.daysTotal}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <p className="text-[11px] text-slate-500 dark:text-white/50">Periode ini</p>
          <p className="text-lg font-bold tabular-nums break-words text-slate-900 dark:text-white">
            {formatIdr(current.spent)}
          </p>
        </div>
        <div>
          <p className="text-[11px] text-slate-500 dark:text-white/50">
            {shortLabel(previous.label)} s.d. hari ke-{previous.cutoffDay}
          </p>
          <p className="text-lg font-bold tabular-nums break-words text-slate-700 dark:text-white/70">
            {formatIdr(previous.spent)}
          </p>
        </div>
      </div>

      <p className={`mt-2 flex items-center gap-1.5 text-xs font-medium ${verdictColor}`}>
        <VerdictIcon className="w-3.5 h-3.5 shrink-0" aria-hidden />
        <span className="break-words">{verdictCopy}</span>
        {inProgress && !noSpendYet && <span className="font-normal text-slate-500 dark:text-white/50">sejauh ini</span>}
      </p>

      {showChart && (
        <div className="mt-3" role="img" aria-label={chartLabel}>
          <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="w-full h-12" aria-hidden>
            <polyline
              points={points(previous.cumulative, max)}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeDasharray="3 3"
              strokeLinecap="round"
              className="text-slate-500 dark:text-white/50"
              vectorEffect="non-scaling-stroke"
            />
            <polyline
              points={points(current.cumulative, max)}
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              className={verdict === 'more' ? 'text-rose-600 dark:text-rose-400' : 'text-mint-700 dark:text-mint-400'}
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          <div className="flex items-center gap-3 text-[10px] text-slate-500 dark:text-white/50 mt-1">
            <span className="inline-flex items-center gap-1">
              <span className="inline-block w-3 h-0.5 rounded bg-mint-700 dark:bg-mint-400" aria-hidden />
              Periode ini
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="inline-block w-3 h-0.5 rounded bg-slate-500 dark:bg-white/50" aria-hidden />
              {shortLabel(previous.label)}
            </span>
          </div>
        </div>
      )}

      <p className="mt-2 text-[11px] text-slate-500 dark:text-white/50">
        Cash + pembayaran kartu kredit yang sudah dibayar, sampai hari yang sama di periode lalu.
      </p>
    </GlassCard>
  );
}
