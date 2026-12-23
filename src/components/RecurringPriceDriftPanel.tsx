import React, { useEffect, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, ReceiptText } from 'lucide-react';
import { formatIdr } from '../lib/utils';
import type { BillDriftResult } from '../lib/recurring-drift';

/**
 * Panel perubahan nominal tagihan rutin di halaman Recurring.
 * Data diambil client-side dari /api/recurring-drift (hindari prop devalue).
 */
export default function RecurringPriceDriftPanel() {
  const [data, setData] = useState<BillDriftResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch('/api/recurring-drift')
      .then((r) => {
        if (!r.ok) throw new Error('bad status');
        return r.json();
      })
      .then((d: BillDriftResult) => {
        if (!alive) return;
        setData(d);
        setLoading(false);
      })
      .catch(() => {
        if (!alive) return;
        setError(true);
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  if (loading) {
    return (
      <section
        aria-label="Perubahan tagihan rutin"
        className="glass-card p-4 sm:p-5 rounded-xl border border-slate-200/80 dark:border-white/[0.08]"
      >
        <div className="h-4 w-40 rounded bg-slate-200 dark:bg-white/[0.08] animate-pulse" />
        <div className="mt-3 h-3 w-56 rounded bg-slate-100 dark:bg-white/[0.05] animate-pulse" />
      </section>
    );
  }

  if (error) {
    return (
      <section
        aria-label="Perubahan tagihan rutin"
        className="glass-card p-4 sm:p-5 rounded-xl border border-slate-200/80 dark:border-white/[0.08]"
      >
        <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <ReceiptText className="w-4 h-4 text-slate-500 dark:text-white/60" aria-hidden="true" />
          Perubahan Tagihan Rutin
        </h3>
        <p className="text-xs text-slate-600 dark:text-white/60 mt-1">
          Gagal memuat data perubahan tagihan. Muat ulang halaman untuk mencoba lagi.
        </p>
      </section>
    );
  }

  if (!data || data.checkedCount === 0) return null;

  return (
    <section
      aria-labelledby="bill-drift-heading"
      className="glass-card p-4 sm:p-5 rounded-xl border border-slate-200/80 dark:border-white/[0.08]"
    >
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="min-w-0">
          <h3
            id="bill-drift-heading"
            className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2"
          >
            <ReceiptText className="w-4 h-4 text-gold-700 dark:text-gold-400 shrink-0" aria-hidden="true" />
            Perubahan Tagihan Rutin
          </h3>
          <p className="text-xs text-slate-600 dark:text-white/60 mt-1">
            Median 3 periode terakhir dibanding 3 periode sebelumnya. Perubahan di bawah 5% diabaikan.
          </p>
        </div>
        <span
          className={`shrink-0 inline-flex items-center px-2 py-1 rounded-md text-[11px] font-medium ${
            data.changedCount === 0
              ? 'bg-mint-500/15 text-mint-700 dark:text-mint-400'
              : 'bg-gold-500/15 text-gold-700 dark:text-gold-400'
          }`}
        >
          {data.changedCount === 0 ? 'Semua stabil' : `${data.changedCount} berubah`}
        </span>
      </div>

      {data.changedCount === 0 ? (
        <p className="text-sm text-slate-600 dark:text-white/60">
          {data.checkedCount} tagihan rutin aktif, semuanya sama dengan nominal biasanya.
        </p>
      ) : (
        <>
          {(data.monthlyUpTotal > 0 || data.monthlyDownTotal > 0) && (
            <div className="flex flex-wrap gap-2 mb-3">
              {data.monthlyUpTotal > 0 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-coral-500/10 text-coral-700 dark:text-coral-400 tabular-nums">
                  Naik {formatIdr(data.monthlyUpTotal)}/periode
                </span>
              )}
              {data.monthlyDownTotal > 0 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-mint-500/10 text-mint-700 dark:text-mint-400 tabular-nums">
                  Turun {formatIdr(data.monthlyDownTotal)}/periode
                </span>
              )}
            </div>
          )}

          <ul className="space-y-2">
            {data.items.map((item) => {
              const up = item.direction === 'up';
              const Icon = up ? ArrowUpRight : ArrowDownRight;
              return (
                <li
                  key={item.title}
                  className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-slate-50 dark:bg-white/[0.04] border border-slate-200/60 dark:border-white/[0.04]"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-800 dark:text-white/80 truncate">
                      {item.title}
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-white/60 tabular-nums">
                      {formatIdr(item.baseline)} ke {formatIdr(item.current)} · sejak {item.sinceMonth}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-semibold tabular-nums ${
                      up
                        ? 'bg-coral-500/15 text-coral-700 dark:text-coral-400'
                        : 'bg-mint-500/15 text-mint-700 dark:text-mint-400'
                    }`}
                    aria-label={`${up ? 'naik' : 'turun'} ${Math.abs(item.pct).toFixed(1)} persen`}
                  >
                    <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                    {up ? '+' : '-'}
                    {Math.abs(item.pct).toFixed(1)}%
                  </span>
                </li>
              );
            })}
          </ul>

          <p className="mt-2 text-[11px] text-slate-600 dark:text-white/60">
            {data.stableCount} dari {data.checkedCount} tagihan rutin aktif tidak berubah.
          </p>
        </>
      )}
    </section>
  );
}
