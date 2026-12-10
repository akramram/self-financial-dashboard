import React, { useMemo } from 'react';
import { CreditCard, CalendarClock, TrendingDown } from 'lucide-react';
import type { RecurringTransaction } from '../lib/data';
import { formatIdr } from '../lib/utils';
import {
  summarizeInstallmentCommitments,
  computeRecurringRunRate,
  parseYYYYMM,
} from '../lib/installment-summary';

interface InstallmentCommitmentPanelProps {
  recurring: RecurringTransaction[];
  /** Reference salary period, e.g. "December 2026". Defaults to the wall clock. */
  currentPeriodMonth?: string | null;
}

function periodsUntil(fromYYYYMM: string, toYYYYMM: string): number {
  const from = parseYYYYMM(fromYYYYMM);
  const to = parseYYYYMM(toYYYYMM);
  if (!from || !to) return 0;
  return (to.year - from.year) * 12 + (to.month - from.month) + 1;
}

/**
 * Ringkasan kewajiban cicilan pada halaman Recurring: sisa tagihan, bulan lunas
 * terakhir, dan run rate tagihan rutin setelah cicilan selesai.
 */
export default function InstallmentCommitmentPanel({
  recurring,
  currentPeriodMonth,
}: InstallmentCommitmentPanelProps) {
  const { commitment, runRate, periodsLeft } = useMemo(() => {
    const commitment = summarizeInstallmentCommitments({
      recurring,
      transactions: [],
      currentPeriodMonth,
    });
    const runRate = computeRecurringRunRate(recurring, commitment.monthlyInstallment, currentPeriodMonth);
    const periodsLeft =
      commitment.lastPayoffYYYYMM !== null
        ? periodsUntil(runRate.referenceYYYYMM, commitment.lastPayoffYYYYMM)
        : 0;
    return { commitment, runRate, periodsLeft };
  }, [recurring, currentPeriodMonth]);

  if (commitment.activeCount === 0) return null;

  const notes: string[] = [];
  if (runRate.endedCount > 0) {
    notes.push(`${runRate.endedCount} tagihan rutin yang sudah berakhir tidak dihitung.`);
  }
  if (commitment.unknownPayoffCount > 0) {
    notes.push(`${commitment.unknownPayoffCount} cicilan belum punya tanggal lunas.`);
  }

  return (
    <section
      aria-labelledby="installment-commitment-heading"
      className="glass-card p-4 sm:p-5 rounded-xl border border-slate-200/80 dark:border-white/[0.08]"
    >
      <div className="flex items-start justify-between gap-3 mb-4">
        <div className="min-w-0">
          <h3
            id="installment-commitment-heading"
            className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2"
          >
            <CreditCard className="w-4 h-4 text-mint-700 dark:text-mint-400 shrink-0" aria-hidden="true" />
            Komitmen Cicilan
          </h3>
          <p className="text-xs text-slate-600 dark:text-white/60 mt-1">
            Kewajiban yang masih berjalan, di luar tagihan rutin biasa.
          </p>
        </div>
        <span className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-mint-500/15 text-mint-700 dark:text-mint-400">
          {commitment.activeCount} aktif
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-lg bg-slate-50 dark:bg-white/[0.04] p-3 sm:p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-white/60">
            Sisa kewajiban
          </div>
          <div className="mt-1 text-lg sm:text-xl font-bold text-slate-900 dark:text-white tabular-nums break-words">
            {formatIdr(commitment.knownLiability)}
          </div>
          <div className="mt-1 text-xs text-slate-600 dark:text-white/60 break-words">
            {formatIdr(commitment.monthlyInstallment)} per periode
          </div>
        </div>

        <div className="rounded-lg bg-slate-50 dark:bg-white/[0.04] p-3 sm:p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-white/60 flex items-center gap-1.5">
            <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
            Lunas terakhir
          </div>
          <div className="mt-1 text-lg sm:text-xl font-bold text-slate-900 dark:text-white break-words">
            {commitment.lastPayoffMonth}
          </div>
          <div className="mt-1 text-xs text-slate-600 dark:text-white/60">
            {periodsLeft} periode lagi, termasuk periode ini
          </div>
        </div>

        <div className="rounded-lg bg-slate-50 dark:bg-white/[0.04] p-3 sm:p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-white/60 flex items-center gap-1.5">
            <TrendingDown className="w-3.5 h-3.5" aria-hidden="true" />
            Setelah cicilan lunas
          </div>
          <div className="mt-1 text-lg sm:text-xl font-bold text-slate-900 dark:text-white tabular-nums break-words">
            {formatIdr(runRate.afterInstallmentMonthly)}
          </div>
          <div className="mt-1 text-xs font-medium text-mint-700 dark:text-mint-400 break-words">
            Lega {formatIdr(runRate.freedMonthly)} per periode
          </div>
        </div>
      </div>

      <ul className="mt-4 divide-y divide-slate-200/80 dark:divide-white/[0.06]">
        {commitment.items.map((item) => (
          <li key={item.id} className="py-2.5 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-medium text-slate-900 dark:text-white break-words">{item.title}</div>
              <div className="text-xs text-slate-600 dark:text-white/60 mt-0.5">
                Lunas {item.payoffMonth}, {item.remainingTenor} periode tersisa
              </div>
            </div>
            <div className="text-sm font-semibold text-slate-900 dark:text-white tabular-nums shrink-0">
              {formatIdr(item.monthlyAmount)}
            </div>
          </li>
        ))}
      </ul>

      {notes.length > 0 && (
        <p className="mt-3 text-[11px] text-slate-600 dark:text-white/60">{notes.join(' ')}</p>
      )}
    </section>
  );
}
