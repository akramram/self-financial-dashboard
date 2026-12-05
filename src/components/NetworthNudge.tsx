import React, { useEffect, useState } from 'react';
import type { NetworthRecord } from '../lib/data';
import { formatIdr } from '../lib/utils';
import { TrendingUp, X } from 'lucide-react';

interface Props {
  networth: NetworthRecord[];
  /** Active period label, e.g. "December 2026". */
  activeMonth: string;
}

const dismissKey = (month: string) => `fin-nw-nudge-dismissed-${month}`;

/**
 * Nudge banner shown when the active period has no networth snapshot yet.
 * Networth is period-stamped, not live — without this the dashboard silently
 * presents a stale figure. Dismissible per period (localStorage).
 */
export default function NetworthNudge({ networth, activeMonth }: Props) {
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    try {
      setDismissed(localStorage.getItem(dismissKey(activeMonth)) === '1');
    } catch {
      setDismissed(false);
    }
  }, [activeMonth]);

  const latest = networth.length
    ? [...networth].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())[networth.length - 1]
    : null;

  if (!activeMonth || dismissed || latest?.month === activeMonth) return null;

  const dismiss = () => {
    try { localStorage.setItem(dismissKey(activeMonth), '1'); } catch { /* private mode */ }
    setDismissed(true);
  };

  return (
    <div
      role="status"
      className="mb-3 flex items-start gap-3 rounded-xl border border-amber-300/60 dark:border-amber-400/25 bg-amber-50 dark:bg-amber-400/10 px-4 py-3"
    >
      <TrendingUp className="w-5 h-5 mt-0.5 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-medium text-amber-900 dark:text-amber-200">
          Net worth {activeMonth} belum dicatat
        </p>
        <p className="text-amber-800 dark:text-amber-300/90 break-words">
          {latest
            ? <>Angka terakhir dari {latest.month}: {formatIdr(latest.total)}.</>
            : 'Belum ada catatan net worth sama sekali.'}
        </p>
        <a
          href="/add#networth"
          className="mt-1.5 inline-flex items-center min-h-[44px] rounded-lg bg-amber-600 hover:bg-amber-700 dark:bg-amber-500 dark:hover:bg-amber-400 px-4 text-sm font-semibold text-white dark:text-slate-900 no-underline transition-colors"
        >
          Catat sekarang
        </a>
      </div>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Tutup pengingat net worth"
        className="w-11 h-11 -mt-1 -mr-1 shrink-0 flex items-center justify-center rounded-lg text-amber-800 dark:text-amber-300 hover:bg-amber-200/60 dark:hover:bg-amber-400/15 transition-colors"
      >
        <X className="w-4 h-4" aria-hidden />
      </button>
    </div>
  );
}
