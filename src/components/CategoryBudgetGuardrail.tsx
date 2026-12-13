import React, { useEffect, useMemo, useRef, useState } from 'react';
import { formatIdr } from '../lib/utils';
import { onDataChanged } from '../lib/dataSync';

/**
 * Live budget guardrail for the add-transaction form.
 *
 * Answers the one question the user has while typing an amount: "kalau saya
 * simpan ini, kategori ini masih di bawah limit atau lewat?" Data comes from
 * `/api/budget-pace` (same per-category envelope the dashboard / Budget pages
 * show), so the number here never disagrees with the card on /budget.
 *
 * Progressive enhancement on purpose:
 * - no category, no limit, or a failed fetch → renders nothing (the form still
 *   works; a category without a limit has no guardrail to speak of)
 * - loading → keeps the same height with a muted skeleton, so the form does
 *   not jump when data lands
 * - never blocks submit; it informs, the user decides
 */

interface PaceCategory {
  category: string;
  limit: number;
  spent: number;
}

interface PacePayload {
  period_label?: string;
  days_remaining?: number;
  categories?: PaceCategory[];
}

const CACHE_TTL_MS = 20_000;

let cache: { at: number; data: PacePayload | null } | null = null;
let inflight: Promise<PacePayload | null> | null = null;

/** Drop the module cache (new transaction, new period, manual refresh). */
export function invalidateBudgetGuardrailCache() {
  cache = null;
}

function loadPace(): Promise<PacePayload | null> {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return Promise.resolve(cache.data);
  if (inflight) return inflight;
  inflight = fetch('/api/category-budget-status')
    .then(async (r) => (r.ok ? ((await r.json()) as PacePayload) : null))
    .catch(() => null)
    .then((data) => {
      cache = { at: Date.now(), data };
      inflight = null;
      return data;
    });
  return inflight;
}

type Tone = 'ok' | 'near' | 'over';

function toneFor(pct: number): Tone {
  if (pct > 100) return 'over';
  if (pct >= 75) return 'near';
  return 'ok';
}

const TONE_BAR: Record<Tone, string> = {
  ok: 'bg-emerald-500',
  near: 'bg-amber-500',
  over: 'bg-rose-500',
};

const TONE_DELTA: Record<Tone, string> = {
  ok: 'bg-emerald-500/35',
  near: 'bg-amber-500/35',
  over: 'bg-rose-500/35',
};

const TONE_TEXT: Record<Tone, string> = {
  ok: 'text-emerald-700 dark:text-emerald-400',
  near: 'text-amber-700 dark:text-amber-400',
  over: 'text-rose-700 dark:text-rose-400',
};

interface Props {
  /** Category currently selected/typed in the form. Case-insensitive match. */
  category: string;
  /** Amount being entered (0/NaN while the field is empty). */
  amount: number;
  /** Optional className passthrough for the calling form. */
  className?: string;
}

export default function CategoryBudgetGuardrail({ category, amount, className }: Props) {
  const [data, setData] = useState<PacePayload | null>(cache?.data ?? null);
  const [loading, setLoading] = useState(!cache);
  const [failed, setFailed] = useState(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    setLoading(true);
    setFailed(false);
    loadPace().then((d) => {
      if (!alive.current) return;
      setData(d);
      setFailed(d == null);
      setLoading(false);
    });
    return () => { alive.current = false; };
  }, []);

  // Any saved/deleted transaction invalidates what we know about spending.
  useEffect(() => {
    return onDataChanged(() => {
      invalidateBudgetGuardrailCache();
      setLoading(true);
      loadPace().then((d) => {
        if (!alive.current) return;
        setData(d);
        setFailed(d == null);
        setLoading(false);
      });
    });
  }, []);

  const entry = useMemo(() => {
    if (!data?.categories || !category.trim()) return null;
    const key = category.trim().toLowerCase();
    // Last write wins would be wrong if two categories differ only by case:
    // prefer the row that actually carries a limit.
    let found: PaceCategory | null = null;
    for (const c of data.categories) {
      if (c.category.trim().toLowerCase() !== key) continue;
      if (!found || (c.limit > 0 && found.limit === 0)) found = c;
    }
    return found && found.limit > 0 ? found : null;
  }, [data, category]);

  if (failed) return null;
  if (!loading && !entry) return null;
  if (loading && !entry) {
    return (
      <div className={['space-y-1.5', className ?? ''].join(' ').trim()} data-testid="budget-guardrail-loading" aria-hidden="true">
        <div className="h-1.5 w-full rounded-full bg-slate-200/70 dark:bg-white/[0.06] animate-pulse" />
      </div>
    );
  }
  if (!entry) return null;

  const spent = entry.spent;
  const limit = entry.limit;
  const add = Number.isFinite(amount) && amount > 0 ? amount : 0;
  const spentPct = (spent / limit) * 100;
  const afterPct = ((spent + add) / limit) * 100;
  const after = spent + add;
  const remaining = limit - after;
  const tone = toneFor(afterPct);
  const clamp = (n: number) => Math.min(100, Math.max(0, n));

  const ariaLabel = add > 0
    ? `${entry.category}: terpakai ${formatIdr(spent)} dari ${formatIdr(limit)}, setelah transaksi ini ${Math.round(afterPct)} persen, ${remaining >= 0 ? `sisa ${formatIdr(remaining)}` : `lewat limit ${formatIdr(-remaining)}`}`
    : remaining < 0
      ? `${entry.category}: terpakai ${formatIdr(spent)} dari ${formatIdr(limit)}, lewat limit ${formatIdr(-remaining)}`
      : `${entry.category}: terpakai ${formatIdr(spent)} dari ${formatIdr(limit)}, ${Math.round(spentPct)} persen, sisa ${formatIdr(remaining)}`;

  return (
    <div
      className={['space-y-1.5', className ?? ''].join(' ').trim()}
      data-testid="budget-guardrail"
      role="status"
      aria-label={ariaLabel}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <p className="text-xs text-slate-600 dark:text-white/60 min-w-0">
          Limit <span className="font-medium text-slate-800 dark:text-white/80">{entry.category}</span>
        </p>
        <p className="text-xs font-medium text-slate-700 dark:text-white/70 tabular-nums whitespace-nowrap">
          {formatIdr(spent)}
          <span className="text-slate-600 dark:text-white/60"> / {formatIdr(limit)}</span>
        </p>
      </div>

      <div
        className="relative h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-white/[0.08]"
        role="presentation"
      >
        {/* spend already booked */}
        <div
          className={`absolute inset-y-0 left-0 rounded-full transition-all duration-300 ${TONE_BAR[toneFor(spentPct)]}`}
          style={{ width: `${clamp(spentPct)}%` }}
        />
        {/* what this transaction would add */}
        {add > 0 && (
          <div
            className={`absolute inset-y-0 rounded-full transition-all duration-300 ${TONE_DELTA[tone]}`}
            style={{ left: `${clamp(spentPct)}%`, width: `${clamp(afterPct) - clamp(spentPct)}%` }}
          />
        )}
      </div>

      <p className={`text-xs tabular-nums ${add > 0 || remaining < 0 ? TONE_TEXT[tone] : 'text-slate-600 dark:text-white/50'}`}>
        {add > 0
          ? remaining >= 0
            ? `${Math.round(afterPct)}% terpakai setelah ini · sisa ${formatIdr(remaining)}`
            : `Lewat limit ${formatIdr(-remaining)} setelah ini`
          : remaining < 0
            ? `Lewat limit ${formatIdr(-remaining)} · ${Math.round(spentPct)}% terpakai`
            : `${Math.round(spentPct)}% terpakai · sisa ${formatIdr(remaining)}`}
      </p>
    </div>
  );
}
