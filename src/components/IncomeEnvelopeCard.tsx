import React from 'react';
import { formatIdr } from '../lib/utils';
import { computeEnvelope, type EnvelopeSegment } from '../lib/envelope';

/**
 * Income Envelope card for /budget.
 *
 * Category limits answer "boleh belanja berapa per kategori", but the sum of
 * those limits was never compared with the income they come out of. This card
 * closes that gap: one focal number (income not yet assigned to any limit), one
 * stacked bar (spent / limit still free / unassigned), and three exact amounts.
 *
 * Rules it follows:
 * - income <= 0  -> renders nothing (no income data, nothing honest to say)
 * - no limits    -> empty state pointing at the pencil button in the table below
 * - limits > income -> the bar shows the excess in rose and the copy says "lewat"
 * Numbers come from the same summaries the table uses, so they never disagree.
 */

export type SegKey = EnvelopeSegment['key'];

const SEG_BAR: Record<SegKey, string> = {
  spent: 'bg-emerald-500',
  left: 'bg-emerald-500/35',
  over: 'bg-rose-500',
  unallocated: 'bg-slate-400/50 dark:bg-white/20',
};

const SEG_DOT: Record<SegKey, string> = {
  spent: 'bg-emerald-500',
  left: 'bg-emerald-500/35',
  over: 'bg-rose-500',
  unallocated: 'bg-slate-400/60 dark:bg-white/25',
};

interface Props {
  income: number;
  /** sum of categories.monthly_limit */
  limit: number;
  /** spending booked in categories that carry a limit */
  spent: number;
  /** display label of the period these numbers belong to */
  periodLabel?: string;
  className?: string;
}

export default function IncomeEnvelopeCard({ income, limit, spent, periodLabel, className }: Props) {
  const env = computeEnvelope({ income, limit, spent });
  if (env.income <= 0) return null;

  const { status, segments } = env;
  const over = status === 'over';
  const unset = status === 'unset';

  const headlineValue = over ? env.over : env.unallocated;
  const headlineLabel = over ? 'Lewat dari pemasukan' : 'Belum dialokasikan';

  const barAria = over
    ? `Pemasukan ${formatIdr(env.income)}: terpakai ${formatIdr(env.spent)}, sisa limit ${formatIdr(env.left)}, lewat ${formatIdr(env.over)}`
    : `Pemasukan ${formatIdr(env.income)}: terpakai ${formatIdr(env.spent)}, sisa limit ${formatIdr(env.left)}, belum dialokasikan ${formatIdr(env.unallocated)}`;

  const stats: { key: SegKey | 'income'; label: string; amount: number; sub: string; dot?: string }[] = [
    {
      key: 'income',
      label: 'Pemasukan',
      amount: env.income,
      sub: 'periode ini',
    },
    {
      key: 'spent',
      label: 'Terpakai dari limit',
      amount: env.spent,
      sub: `${Math.round(env.spentPctOfLimit)}% dari limit`,
      dot: SEG_DOT.spent,
    },
    {
      key: 'left',
      label: 'Sisa limit',
      amount: env.left,
      sub: 'belum terpakai',
      dot: SEG_DOT.left,
    },
  ];

  return (
    <section
      className={['glass-card p-5 space-y-3', className ?? ''].join(' ').trim()}
      data-testid="income-envelope"
      aria-label="Alokasi limit kategori terhadap pemasukan"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Alokasi dari Pemasukan</h3>
        {periodLabel && (
          <span className="text-xs text-slate-600 dark:text-white/60">{periodLabel}</span>
        )}
      </div>

      {unset ? (
        <p className="text-sm text-slate-600 dark:text-white/60">
          Pemasukan {formatIdr(env.income)} belum dibagi ke limit kategori. Setel limit lewat ikon
          pensil di tabel kategori di bawah.
        </p>
      ) : (
        <>
          <div>
            <p className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-white/60">
              <span
                aria-hidden="true"
                className={`inline-block w-2 h-2 rounded-full ${over ? SEG_DOT.over : SEG_DOT.unallocated}`}
              />
              {headlineLabel}
            </p>
            <p
              className={[
                'text-2xl sm:text-3xl font-bold tracking-tight break-words',
                over ? 'text-rose-700 dark:text-rose-400' : 'text-slate-900 dark:text-white',
              ].join(' ')}
            >
              {formatIdr(headlineValue)}
            </p>
            <p className="text-xs text-slate-600 dark:text-white/60">
              {over
                ? `total limit ${formatIdr(env.limit)} melebihi pemasukan ${formatIdr(env.income)}`
                : `dari pemasukan ${formatIdr(env.income)} · limit ${Math.round(env.limitPctOfIncome)}% pemasukan`}
            </p>
          </div>

          <div
            className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-white/[0.08]"
            role="img"
            aria-label={barAria}
          >
            {segments.map((s) => (
              <div
                key={s.key}
                data-segment={s.key}
                className={`${SEG_BAR[s.key]} transition-all duration-500`}
                style={{ width: `${s.pct}%` }}
              />
            ))}
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-3 gap-x-4 gap-y-2">
            {stats.map((s) => (
              <div key={s.key} className="flex items-start gap-2 min-w-0">
                {s.dot && (
                  <span
                    aria-hidden="true"
                    className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${s.dot}`}
                  />
                )}
                <div className="min-w-0">
                  <dt className="text-xs text-slate-600 dark:text-white/60">{s.label}</dt>
                  <dd className="text-sm font-semibold tabular-nums break-words text-slate-900 dark:text-white">
                    {formatIdr(s.amount)}
                  </dd>
                  <dd className="text-[11px] text-slate-600 dark:text-white/60">{s.sub}</dd>
                </div>
              </div>
            ))}
          </dl>

          <p className="text-[11px] text-slate-600 dark:text-white/60">
            Hanya kategori yang punya limit yang dihitung. Pengeluaran kategori tanpa limit tidak
            masuk angka terpakai.
          </p>
        </>
      )}
    </section>
  );
}
