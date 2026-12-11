/**
 * BudgetAdherenceHistory
 *
 * Heatmap grid: rows = categories with limits, columns = last N periods.
 * Each cell shows % of limit used, colored by status:
 *   ok (< 75%)  → emerald
 *   warning (75-100%) → amber
 *   over (> 100%) → rose
 *
 * Mounted client-side; fetches /api/budget-history.
 */
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { formatIdr } from '../lib/utils';
import {
  CheckCircle2,
  AlertTriangle,
  TrendingUp,
  RefreshCw,
  Flame,
  SlidersHorizontal,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

// ── Types (mirror src/pages/api/budget-history.ts) ─────────────────────────

interface BudgetHistoryCell {
  period_id: number;
  spent: number;
  pct: number;
  status: 'ok' | 'warning' | 'over';
}

interface BudgetHistoryCategory {
  name: string;
  color: string;
  limit: number;
  cells: BudgetHistoryCell[];
  overCount: number;
  okStreak: number;
}

interface BudgetHistoryPeriod {
  period_id: number;
  month: string;
  short: string;
}

interface BudgetHistoryResult {
  periods: BudgetHistoryPeriod[];
  categories: BudgetHistoryCategory[];
}

// ── Cell helpers ────────────────────────────────────────────────────────────

const STATUS_BG: Record<BudgetHistoryCell['status'], string> = {
  ok: 'bg-emerald-500/20 dark:bg-emerald-500/25 border-emerald-400/40 dark:border-emerald-500/30',
  warning: 'bg-amber-400/20 dark:bg-amber-500/20 border-amber-400/50 dark:border-amber-500/30',
  over: 'bg-rose-500/20 dark:bg-rose-500/25 border-rose-400/50 dark:border-rose-500/30',
};

const STATUS_TEXT: Record<BudgetHistoryCell['status'], string> = {
  ok: 'text-emerald-700 dark:text-emerald-400',
  warning: 'text-amber-700 dark:text-amber-400',
  over: 'text-rose-700 dark:text-rose-400',
};

const STATUS_DOT: Record<BudgetHistoryCell['status'], string> = {
  ok: 'bg-emerald-500',
  warning: 'bg-amber-400',
  over: 'bg-rose-500',
};

const STATUS_ICON = {
  ok: <CheckCircle2 className="w-3 h-3" aria-hidden />,
  warning: <AlertTriangle className="w-3 h-3" aria-hidden />,
  over: <TrendingUp className="w-3 h-3" aria-hidden />,
};

// ── Tooltip ─────────────────────────────────────────────────────────────────

interface TooltipInfo {
  catName: string;
  periodMonth: string;
  spent: number;
  limit: number;
  pct: number;
  status: BudgetHistoryCell['status'];
  x: number;
  y: number;
}

function CellTooltip({ info }: { info: TooltipInfo }) {
  const excess = info.spent - info.limit;
  return (
    <div
      role="tooltip"
      className="pointer-events-none fixed z-50 max-w-[200px] rounded-xl bg-slate-900 dark:bg-slate-800 text-white shadow-xl border border-white/10 px-3 py-2 text-xs"
      style={{ left: info.x + 12, top: info.y - 8 }}
    >
      <p className="font-semibold truncate">{info.catName}</p>
      <p className="text-white/60 truncate mb-1">{info.periodMonth}</p>
      <p>
        <span className={STATUS_TEXT[info.status]}>{info.pct.toFixed(0)}% dari limit</span>
      </p>
      <p className="tabular-nums mt-0.5">
        {formatIdr(info.spent)}{' '}
        <span className="text-white/50">/ {formatIdr(info.limit)}</span>
      </p>
      {info.status === 'over' && excess > 0 && (
        <p className="text-rose-400 mt-0.5">+{formatIdr(excess)} melebihi limit</p>
      )}
    </div>
  );
}

// ── Cell ────────────────────────────────────────────────────────────────────

function GridCell({
  cell,
  catName,
  limit,
  periodMonth,
  onHover,
  onLeave,
}: {
  cell: BudgetHistoryCell;
  catName: string;
  limit: number;
  periodMonth: string;
  onHover: (info: TooltipInfo) => void;
  onLeave: () => void;
}) {
  const handlePointerEnter = (e: React.PointerEvent) => {
    onHover({
      catName,
      periodMonth,
      spent: cell.spent,
      limit,
      pct: cell.pct,
      status: cell.status,
      x: e.clientX,
      y: e.clientY,
    });
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    onHover({
      catName,
      periodMonth,
      spent: cell.spent,
      limit,
      pct: cell.pct,
      status: cell.status,
      x: e.clientX,
      y: e.clientY,
    });
  };

  return (
    <td className="px-1 py-1">
      <button
        type="button"
        onPointerEnter={handlePointerEnter}
        onPointerMove={handlePointerMove}
        onPointerLeave={onLeave}
        onFocus={handlePointerEnter as unknown as React.FocusEventHandler}
        onBlur={onLeave}
        aria-label={`${catName} ${periodMonth}: ${cell.pct.toFixed(0)}% dari limit`}
        className={`
          w-full h-9 rounded-lg border flex flex-col items-center justify-center gap-0.5
          transition-all duration-150 cursor-default select-none
          focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500/50
          ${STATUS_BG[cell.status]}
          ${cell.spent === 0 ? 'opacity-40' : ''}
        `}
      >
        {/* Bar fill */}
        <div className="w-[70%] h-1 rounded-full bg-slate-200/50 dark:bg-white/10 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all ${STATUS_DOT[cell.status]}`}
            style={{ width: `${Math.min(100, cell.pct)}%` }}
          />
        </div>
        {/* Percentage label */}
        <span className={`text-[9px] font-bold tabular-nums leading-none ${cell.spent === 0 ? 'text-slate-400 dark:text-white/40' : STATUS_TEXT[cell.status]}`}>
          {cell.spent === 0 ? '—' : `${Math.round(cell.pct)}%`}
        </span>
      </button>
    </td>
  );
}

// ── Legend ───────────────────────────────────────────────────────────────────

function Legend() {
  return (
    <div className="flex items-center gap-4 text-[11px] text-slate-500 dark:text-white/50">
      <span className="flex items-center gap-1.5">
        <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500/50" />
        Aman (&lt;75%)
      </span>
      <span className="flex items-center gap-1.5">
        <span className="w-2.5 h-2.5 rounded-sm bg-amber-400/60" />
        Waspada (75–100%)
      </span>
      <span className="flex items-center gap-1.5">
        <span className="w-2.5 h-2.5 rounded-sm bg-rose-500/50" />
        Melampaui (&gt;100%)
      </span>
    </div>
  );
}

// ── Main Component ───────────────────────────────────────────────────────────

export default function BudgetAdherenceHistory() {
  const [data, setData] = useState<BudgetHistoryResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [n, setN] = useState(6); // number of periods to show
  const [tooltip, setTooltip] = useState<TooltipInfo | null>(null);
  const mounted = useRef(true);

  // All hooks before any early return
  const load = useCallback((periods: number) => {
    if (!mounted.current) return;
    setLoading(true);
    setError(null);
    fetch(`/api/budget-history?n=${periods}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Gagal memuat data'))))
      .then((d: BudgetHistoryResult) => {
        if (!mounted.current) return;
        setData(d);
        setLoading(false);
      })
      .catch(() => {
        if (!mounted.current) return;
        setError('Gagal memuat riwayat anggaran. Coba lagi.');
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    load(n);
  }, [n, load]);

  // Summary stats derived from data (computed unconditionally)
  const summary = React.useMemo(() => {
    if (!data || data.categories.length === 0 || data.periods.length === 0) return null;
    const totalCells = data.categories.length * data.periods.length;
    const overCells = data.categories.flatMap((c) => c.cells).filter((c) => c.status === 'over').length;
    const warnCells = data.categories.flatMap((c) => c.cells).filter((c) => c.status === 'warning').length;
    const bestCat = data.categories.reduce((best, c) =>
      c.overCount < best.overCount ? c : best,
    );
    const worstCat = data.categories.reduce((worst, c) =>
      c.overCount > worst.overCount ? c : worst,
    );
    return { totalCells, overCells, warnCells, bestCat, worstCat };
  }, [data]);

  if (loading) {
    return (
      <div className="glass-card rounded-2xl p-6 text-center" data-testid="budget-history-loading">
        <RefreshCw className="w-5 h-5 mx-auto animate-spin text-slate-400 dark:text-white/40" />
        <p className="mt-2 text-sm text-slate-500 dark:text-white/50">Memuat riwayat anggaran...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="glass-card rounded-2xl p-6 text-center space-y-3" data-testid="budget-history-error">
        <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>
        <Button onClick={() => load(n)} variant="outline" size="sm">Coba lagi</Button>
      </div>
    );
  }

  if (!data || data.categories.length === 0) {
    return (
      <div className="glass-card rounded-2xl p-6 text-center" data-testid="budget-history-empty">
        <SlidersHorizontal className="w-6 h-6 mx-auto mb-2 text-slate-400 dark:text-white/30" />
        <p className="text-sm text-slate-500 dark:text-white/50">
          Belum ada kategori dengan limit anggaran. Atur limit di halaman{' '}
          <a href="/budget" className="underline text-slate-700 dark:text-white/70">Budget</a>.
        </p>
      </div>
    );
  }

  const { periods, categories } = data;

  // Per-period "over" count for the footer
  const periodOverCounts = periods.map((p) =>
    categories.filter((c) => c.cells.find((cell) => cell.period_id === p.period_id)?.status === 'over').length,
  );

  return (
    <div className="space-y-5" data-testid="budget-adherence-history">
      {tooltip && <CellTooltip info={tooltip} />}

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Riwayat Kepatuhan Anggaran</h2>
          <p className="text-sm text-slate-500 dark:text-white/50 mt-0.5">
            Setiap sel menunjukkan % dari limit yang terpakai per periode
          </p>
        </div>

        {/* Period count selector */}
        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-500 dark:text-white/50">Tampilkan</span>
          {[3, 6, 9, 12].map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setN(v)}
              className={`
                px-2.5 py-1 rounded-lg text-xs font-medium transition-all
                ${n === v
                  ? 'bg-slate-800 dark:bg-white/20 text-white dark:text-white'
                  : 'bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-white/60 hover:bg-slate-200 dark:hover:bg-white/10'
                }
              `}
              aria-pressed={n === v}
            >
              {v}
            </button>
          ))}
          <span className="text-xs text-slate-500 dark:text-white/50">periode</span>
        </div>
      </div>

      {/* Summary chips */}
      {summary && (
        <div className="flex flex-wrap gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/20">
            {STATUS_ICON.ok}
            {summary.totalCells - summary.overCells - summary.warnCells} sel aman
          </span>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-500/20">
            {STATUS_ICON.warning}
            {summary.warnCells} waspada
          </span>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-500/20">
            {STATUS_ICON.over}
            {summary.overCells} melampaui
          </span>
          {summary.bestCat.overCount === 0 && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-slate-50 dark:bg-white/[0.06] text-slate-600 dark:text-white/60 border border-slate-200 dark:border-white/[0.08]">
              <Flame className="w-3 h-3 text-amber-500" />
              {summary.bestCat.name} selalu dalam limit
            </span>
          )}
        </div>
      )}

      {/* Heatmap grid */}
      <div className="glass-card rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[420px] border-collapse" role="grid" aria-label="Riwayat kepatuhan anggaran per kategori">
            <thead>
              <tr>
                {/* Category name column header */}
                <th
                  scope="col"
                  className="text-left text-xs text-slate-600 dark:text-white/60 font-medium px-4 py-3 border-b border-slate-200 dark:border-white/[0.05] bg-slate-50/60 dark:bg-white/[0.02] min-w-[130px]"
                >
                  Kategori
                </th>
                {/* Period column headers */}
                {periods.map((p) => (
                  <th
                    key={p.period_id}
                    scope="col"
                    className="text-center text-xs text-slate-600 dark:text-white/60 font-medium px-1 py-3 border-b border-slate-200 dark:border-white/[0.05] bg-slate-50/60 dark:bg-white/[0.02] min-w-[64px]"
                  >
                    {p.short}
                  </th>
                ))}
                {/* Stats columns */}
                <th
                  scope="col"
                  className="text-center text-xs text-slate-600 dark:text-white/60 font-medium px-3 py-3 border-b border-slate-200 dark:border-white/[0.05] bg-slate-50/60 dark:bg-white/[0.02] min-w-[72px]"
                >
                  Melampaui
                </th>
              </tr>
            </thead>
            <tbody>
              {categories.map((cat) => (
                <tr
                  key={cat.name}
                  className="border-b border-slate-100 dark:border-white/[0.03] last:border-0 hover:bg-slate-50/40 dark:hover:bg-white/[0.015] transition-colors"
                >
                  {/* Category label */}
                  <td className="px-4 py-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: cat.color }}
                        aria-hidden
                      />
                      <span className="text-sm font-medium text-slate-800 dark:text-white/85 truncate">
                        {cat.name}
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-500 dark:text-white/50 ml-4.5 mt-0.5 tabular-nums">
                      Limit {formatIdr(cat.limit)}
                    </p>
                  </td>

                  {/* Cells */}
                  {cat.cells.map((cell) => {
                    const period = periods.find((p) => p.period_id === cell.period_id);
                    return (
                      <GridCell
                        key={cell.period_id}
                        cell={cell}
                        catName={cat.name}
                        limit={cat.limit}
                        periodMonth={period?.month ?? ''}
                        onHover={setTooltip}
                        onLeave={() => setTooltip(null)}
                      />
                    );
                  })}

                  {/* Over count + streak */}
                  <td className="px-3 py-1 text-center">
                    <div className="flex flex-col items-center gap-0.5">
                      {cat.overCount === 0 ? (
                        <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">0</span>
                      ) : (
                        <span className={`text-xs font-bold ${cat.overCount >= 3 ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'}`}>
                          {cat.overCount}/{periods.length}
                        </span>
                      )}
                      {cat.okStreak >= 2 && (
                        <span
                          className="inline-flex items-center gap-0.5 text-[9px] text-amber-600 dark:text-amber-400"
                          title={`${cat.okStreak} periode berturut-turut dalam limit`}
                        >
                          <Flame className="w-2.5 h-2.5" />
                          {cat.okStreak}
                        </span>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>

            {/* Footer: per-period over-budget count */}
            <tfoot>
              <tr className="bg-slate-50/60 dark:bg-white/[0.02] border-t border-slate-200 dark:border-white/[0.05]">
                <td className="px-4 py-2 text-xs text-slate-600 dark:text-white/60 font-medium">
                  Kategori over
                </td>
                {periods.map((p, idx) => (
                  <td key={p.period_id} className="px-1 py-2 text-center">
                    <span
                      className={`
                        inline-block min-w-[28px] px-1.5 py-0.5 rounded-lg text-[10px] font-bold tabular-nums
                        ${periodOverCounts[idx] === 0
                          ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                          : periodOverCounts[idx]! >= 3
                            ? 'bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-400'
                            : 'bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400'
                        }
                      `}
                    >
                      {periodOverCounts[idx]}
                    </span>
                  </td>
                ))}
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Legend */}
      <Legend />
    </div>
  );
}
