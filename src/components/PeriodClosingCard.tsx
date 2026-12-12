import React, { useEffect, useState } from 'react';
import { formatIdr } from '../lib/utils';
import type { MonthlySummary } from '../lib/data';
import { Flag, TrendingUp, TrendingDown, Minus, ArrowRight } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import GlassCard from './ui/glass-card';

// ─────────────────────────────────────────────────────────────────────────────
// PeriodClosingCard
//
// Shows ONLY in the last CLOSING_THRESHOLD days of a salary period (default 10).
// Gives a macro-level "where will I land by period end?" answer that complements
// SafeToSpend (daily allowance) and BudgetPace (per-category pace):
//
//   • Days remaining → countdown strip
//   • Projected total = total_spent + avg_7d × days_remaining
//   • Comparison vs. income (over/under)
//   • Comparison vs. previous period's total
//
// Data source: /api/safe-to-spend (existing endpoint, no new API needed).
// Previous period total: derived from summaries prop sorted by date.
// ─────────────────────────────────────────────────────────────────────────────

const CLOSING_THRESHOLD = 10; // days remaining to show this card

interface SafeToSpendData {
  period_id: number;
  period_label: string;
  income: number;
  total_spent: number;
  days_elapsed: number;
  days_total: number;
  days_remaining: number;
  avg_7d: number;
  status: 'healthy' | 'tight' | 'over';
  time_elapsed_pct: number;
}

interface Props {
  summaries: MonthlySummary[];
  activePeriodId: number | null;
}

type ClosingStatus = 'on_track' | 'over_budget' | 'above_last' | 'below_last';

function getStatusConfig(projectedTotal: number, income: number, prevTotal: number | null) {
  if (projectedTotal > income) {
    return {
      label: 'Potensi Over Budget',
      color: 'text-rose-600 dark:text-rose-400',
      bg: 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800',
      barColor: 'bg-rose-500',
      icon: <TrendingUp className="w-4 h-4" aria-hidden />,
    };
  }
  if (prevTotal !== null && projectedTotal > prevTotal * 1.05) {
    return {
      label: 'Di atas periode lalu',
      color: 'text-amber-700 dark:text-amber-400',
      bg: 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800',
      barColor: 'bg-amber-500',
      icon: <TrendingUp className="w-4 h-4" aria-hidden />,
    };
  }
  if (prevTotal !== null && projectedTotal < prevTotal * 0.95) {
    return {
      label: 'Lebih hemat dari periode lalu',
      color: 'text-emerald-700 dark:text-emerald-400',
      bg: 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800',
      barColor: 'bg-emerald-500',
      icon: <TrendingDown className="w-4 h-4" aria-hidden />,
    };
  }
  return {
    label: 'Sesuai jalur',
    color: 'text-teal-700 dark:text-teal-400',
    bg: 'bg-teal-50 dark:bg-teal-950/30 border-teal-200 dark:border-teal-800',
    barColor: 'bg-teal-500',
    icon: <Minus className="w-4 h-4" aria-hidden />,
  };
}

export default function PeriodClosingCard({ summaries, activePeriodId }: Props) {
  const [data, setData] = useState<SafeToSpendData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(false);
    fetch('/api/safe-to-spend')
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((d: SafeToSpendData) => {
        if (!alive) return;
        setData(d);
      })
      .catch(() => {
        if (alive) setError(true);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [activePeriodId]);

  // Don't render if still loading, error, or more than CLOSING_THRESHOLD days remain
  if (loading || error || !data) return null;
  if (data.days_remaining > CLOSING_THRESHOLD) return null;

  // Previous period total: the period immediately before the active one,
  // sorted by date descending.
  const previousSummary = summaries
    .filter((s) => s.period_id !== data.period_id)
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0];
  const prevTotal = previousSummary ? previousSummary.outcome.total : null;

  // Projected end-of-period total at current 7-day daily rate
  const dailyRate = data.avg_7d > 0 ? data.avg_7d : data.days_elapsed > 0 ? data.total_spent / data.days_elapsed : 0;
  const projectedTotal = data.total_spent + dailyRate * Math.max(0, data.days_remaining);
  const surplusOrDeficit = data.income - projectedTotal;
  const isOver = projectedTotal > data.income;

  const cfg = getStatusConfig(projectedTotal, data.income, prevTotal);
  const progressPct = Math.min(100, data.income > 0 ? (projectedTotal / data.income) * 100 : 0);
  const spentPct = Math.min(100, data.income > 0 ? (data.total_spent / data.income) * 100 : 0);

  // vs prev period delta
  const prevDelta = prevTotal !== null ? projectedTotal - prevTotal : null;
  const prevDeltaPct = prevTotal && prevTotal > 0 ? ((projectedTotal - prevTotal) / prevTotal) * 100 : null;

  return (
    <GlassCard
      className="mb-4"
      data-testid="period-closing-card"
      aria-label={`Proyeksi penutup periode: ${data.days_remaining} hari tersisa`}
    >
      {/* Header */}
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <Flag className="w-4 h-4 text-slate-500 dark:text-white/50" aria-hidden />
          <span className="text-sm font-semibold text-slate-700 dark:text-white/80">
            Proyeksi Penutup Periode
          </span>
        </div>
        <Badge
          className={`text-[11px] font-semibold px-2 py-0.5 border ${cfg.bg} ${cfg.color}`}
          variant="outline"
        >
          {cfg.icon}
          <span className="ml-1">{cfg.label}</span>
        </Badge>
      </div>

      {/* Countdown strip */}
      <div className="flex items-center gap-1.5 mb-4">
        {Array.from({ length: data.days_total }).map((_, i) => (
          <div
            key={i}
            className={`flex-1 h-1.5 rounded-full transition-all ${
              i < data.days_elapsed
                ? 'bg-slate-400 dark:bg-white/30'
                : i < data.days_elapsed + data.days_remaining
                ? 'bg-amber-400 dark:bg-amber-500'
                : 'bg-slate-200 dark:bg-white/10'
            }`}
            aria-hidden
          />
        ))}
      </div>
      <p className="text-xs text-slate-500 dark:text-white/50 mb-4 -mt-2">
        {data.days_remaining} hari lagi · {data.period_label}
      </p>

      {/* Main numbers */}
      <div className="grid grid-cols-2 gap-3 mb-4">
        {/* Projected total */}
        <div>
          <p className="text-[11px] text-slate-500 dark:text-white/50 mb-0.5">Proyeksi akhir periode</p>
          <p
            className={`text-lg font-bold tabular-nums break-words ${isOver ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-white'}`}
          >
            {formatIdr(projectedTotal)}
          </p>
          {data.income > 0 && (
            <p className="text-[11px] text-slate-500 dark:text-white/50">
              dari {formatIdr(data.income)} pemasukan
            </p>
          )}
        </div>

        {/* Surplus / deficit */}
        <div>
          <p className="text-[11px] text-slate-500 dark:text-white/50 mb-0.5">
            {isOver ? 'Potensi defisit' : 'Potensi sisa'}
          </p>
          <p
            className={`text-lg font-bold tabular-nums break-words ${
              isOver ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {isOver ? '-' : '+'}{formatIdr(Math.abs(surplusOrDeficit))}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-white/50">
            laju {formatIdr(dailyRate)}/hari
          </p>
        </div>
      </div>

      {/* Progress bar: spent (solid) + projected (lighter) vs income */}
      <div className="mb-3" aria-label={`Sudah dipakai ${spentPct.toFixed(0)}%, proyeksi ${progressPct.toFixed(0)}% dari pemasukan`}>
        <div className="relative h-3 w-full rounded-full bg-slate-200 dark:bg-slate-700/80 overflow-hidden">
          {/* Projected extension */}
          <div
            className={`absolute top-0 left-0 h-full rounded-full opacity-30 ${cfg.barColor}`}
            style={{ width: `${progressPct}%` }}
          />
          {/* Actual spent */}
          <div
            className="absolute top-0 left-0 h-full rounded-full bg-slate-500 dark:bg-white/50"
            style={{ width: `${spentPct}%` }}
          />
        </div>
        <div className="flex justify-between text-[10px] text-slate-500 dark:text-white/50 mt-1">
          <span>Terpakai {formatIdr(data.total_spent)}</span>
          <span>{spentPct.toFixed(0)}%</span>
        </div>
      </div>

      {/* vs previous period */}
      {prevTotal !== null && prevDelta !== null && (
        <div className="flex items-center gap-2 pt-2 border-t border-slate-200 dark:border-white/10">
          <ArrowRight className="w-3.5 h-3.5 text-slate-500 dark:text-white/50 shrink-0" aria-hidden />
          <span className="text-[11px] text-slate-500 dark:text-white/50">
            vs {previousSummary?.month}:
            <span
              className={`ml-1 font-semibold ${
                prevDelta > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {prevDelta > 0 ? '+' : ''}{prevDeltaPct !== null ? `${prevDeltaPct.toFixed(1)}%` : formatIdr(Math.abs(prevDelta))}
            </span>
            {prevDeltaPct !== null && (
              <span className="text-slate-500 dark:text-white/50 ml-1">
                ({prevDelta > 0 ? '+' : ''}{formatIdr(Math.abs(prevDelta))})
              </span>
            )}
          </span>
        </div>
      )}
    </GlassCard>
  );
}
