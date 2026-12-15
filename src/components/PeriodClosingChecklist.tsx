import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ClipboardCheck } from 'lucide-react';
import GlassCard from './ui/glass-card';
import { onDataChanged } from '../lib/dataSync';
import type { ClosingChecklistResult } from '../lib/closing-checklist';

/**
 * PeriodClosingChecklist — "what still needs a decision before this salary
 * period closes?" Sits next to PeriodClosingCard (projection) and turns the
 * open loose ends into actionable rows: unpaid bills, unconfirmed Jenius
 * emails, categories over their limit, a missing networth snapshot, and
 * transactions still parked in 'Others'.
 *
 * Visibility comes from the API (`show`): any open item, or the last 7 days
 * of the period so the all-clear state is still visible at closing time.
 * Silent on error / no active period — the card is additive, never blocking.
 */

const FOCUS_RING =
  'rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint-500 focus-visible:ring-offset-2 focus-visible:ring-offset-background';

export default function PeriodClosingChecklist({ activePeriodId }: { activePeriodId: number | null }) {
  const [data, setData] = useState<ClosingChecklistResult | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/closing-checklist', { headers: { accept: 'application/json' } });
      if (!res.ok) {
        setData(null);
        return;
      }
      const json: ClosingChecklistResult = await res.json();
      setData(json);
    } catch {
      /* offline — the card just stays hidden */
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, activePeriodId]);

  useEffect(() => onDataChanged(() => load()), [load]);

  if (!data || !data.show) return null;

  const openEmailQueue = () => {
    window.dispatchEvent(new CustomEvent('email-review-refresh'));
  };

  const daysLabel =
    data.days_remaining <= 1 ? 'Hari terakhir' : `${data.days_remaining} hari lagi`;
  const closingSoon = data.days_remaining <= 7;

  return (
    <GlassCard
      className="mb-4"
      data-testid="closing-checklist"
      aria-label={`Tutup buku periode ${data.period_label}: ${data.open_count} hal belum beres`}
    >
      <div className="flex items-center justify-between gap-2 mb-1">
        <div className="flex items-center gap-2 min-w-0">
          <ClipboardCheck className="w-4 h-4 shrink-0 text-slate-500 dark:text-white/50" aria-hidden />
          <span className="text-sm font-semibold text-slate-700 dark:text-white/80">Tutup Buku</span>
        </div>
        <span
          className={`text-[11px] font-semibold whitespace-nowrap ${
            closingSoon
              ? 'text-amber-700 dark:text-amber-400'
              : 'text-slate-500 dark:text-white/50'
          }`}
        >
          {daysLabel}
        </span>
      </div>

      {data.all_clear ? (
        <div className="flex items-start gap-2 pt-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700 dark:text-emerald-400" aria-hidden />
          <p className="text-sm text-slate-700 dark:text-white/70 break-words">
            Semua beres. Tidak ada yang menggantung untuk periode {data.period_label}.
          </p>
        </div>
      ) : (
        <>
          <p className="text-xs text-slate-500 dark:text-white/60 mb-1">
            {data.open_count} hal belum beres untuk periode {data.period_label}
          </p>
          <ul className="divide-y divide-slate-200 dark:divide-white/10">
            {data.items.map((item) => (
              <li key={item.key} className="flex items-start gap-3 py-3">
                <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-amber-500" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-slate-800 dark:text-white/90 break-words">
                    {item.label}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-white/60 break-words">{item.detail}</p>
                </div>
                {item.href ? (
                  <a
                    href={item.href}
                    className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center px-2 text-xs font-semibold text-mint-700 hover:underline dark:text-mint-400 shrink-0 ${FOCUS_RING}`}
                  >
                    {item.action}
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={openEmailQueue}
                    className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center px-2 text-xs font-semibold text-mint-700 hover:underline dark:text-mint-400 shrink-0 ${FOCUS_RING}`}
                  >
                    {item.action}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </GlassCard>
  );
}
