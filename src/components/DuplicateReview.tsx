import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Copy, RefreshCw, Trash2, ChevronDown, CheckCircle2 } from 'lucide-react';
import { confirm } from './ConfirmDialog';
import { deleteTransactionApi, deleteTransactionsBulkApi } from '../lib/api';
import { notifyDataChanged } from '../lib/dataSync';
import { formatIdr } from '../lib/utils';
import type { DuplicateGroup } from '../lib/duplicate-scan';

const TYPE_LABEL: Record<string, string> = {
  cash: 'Cash',
  credit_expense: 'Credit',
  credit_payment: 'CC Payment',
};

function timeLabel(iso: string | null): string {
  if (!iso) return 'tanpa waktu';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return 'waktu tidak valid';
  return d.toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function gapLabel(seconds: number): string {
  if (seconds <= 0) return 'waktu identik';
  if (seconds < 60) return `${seconds} detik`;
  return `${Math.round(seconds / 60)} menit`;
}

export default function DuplicateReview() {
  const [groups, setGroups] = useState<DuplicateGroup[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [openKey, setOpenKey] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    fetch('/api/duplicates')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Gagal memindai transaksi ganda'))))
      .then((d: { groups?: DuplicateGroup[] }) => setGroups(Array.isArray(d.groups) ? d.groups : []))
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load]);

  const totalExtra = useMemo(
    () => (groups ?? []).reduce((n, g) => n + g.extra, 0),
    [groups]
  );

  const removeRows = useCallback(
    async (group: DuplicateGroup, ids: number[]) => {
      const label =
        ids.length === 1
          ? `Hapus transaksi #${ids[0]} "${group.title}"?`
          : `Hapus ${ids.length} baris "${group.title}" (${formatIdr(group.amount)})?`;
      const ok = await confirm({
        title: 'Hapus transaksi ganda?',
        description: `${label} Satu baris tetap disimpan. Tindakan ini tidak bisa dibatalkan.`,
        confirmLabel: 'Hapus',
        cancelLabel: 'Batal',
        variant: 'destructive',
      });
      if (!ok) return;

      setBusyKey(group.key);
      try {
        if (ids.length === 1) await deleteTransactionApi(ids[0]);
        else await deleteTransactionsBulkApi(ids);
        toast.success(`${ids.length} baris dihapus.`);
        setGroups((prev) =>
          (prev ?? [])
            .map((g) =>
              g.key === group.key
                ? {
                    ...g,
                    rows: g.rows.filter((r) => !ids.includes(r.id)),
                  }
                : g
            )
            .map((g) => ({ ...g, extra: g.rows.length - 1 }))
            .filter((g) => g.rows.length > 1)
        );
        notifyDataChanged('transactions');
        notifyDataChanged('summaries');
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Gagal menghapus transaksi.');
      } finally {
        setBusyKey(null);
      }
    },
    []
  );

  if (loading) {
    return (
      <div className="glass-card rounded-2xl p-8 text-center" data-testid="duplicates-loading">
        <div className="flex items-center justify-center gap-2 text-sm text-slate-600 dark:text-white/50">
          <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" />
          Memindai transaksi ganda…
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="glass-card rounded-2xl p-6 text-center space-y-3" data-testid="duplicates-error">
        <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
        <Button variant="outline" size="sm" onClick={load}>
          Coba lagi
        </Button>
      </div>
    );
  }

  if (!groups || groups.length === 0) {
    return (
      <div className="glass-card rounded-2xl p-6 text-center space-y-1.5" data-testid="duplicates-clean">
        <CheckCircle2 className="w-8 h-8 mx-auto text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
        <p className="font-semibold text-slate-900 dark:text-white">Tidak ada transaksi ganda</p>
        <p className="text-sm text-slate-600 dark:text-white/50">
          Tidak ditemukan baris dengan judul, nominal, dan tipe sama dalam rentang 10 menit.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3" data-testid="duplicates-review">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-600 dark:text-white/60">
          <span className="font-semibold text-slate-900 dark:text-white">{groups.length} kelompok</span> ·{' '}
          <span className="font-semibold text-slate-900 dark:text-white">{totalExtra} baris</span> berlebih
        </p>
        <Button variant="outline" size="sm" onClick={load} data-testid="duplicates-refresh">
          <RefreshCw className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
          Pindai ulang
        </Button>
      </div>

      {groups.map((g) => {
        const open = openKey === g.key;
        const busy = busyKey === g.key;
        const keep = g.rows[0];
        const toDelete = g.rows.slice(1);
        return (
          <div
            key={g.key}
            className="glass-card rounded-2xl p-4 space-y-3"
            data-testid={`dup-group-${g.key}`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <Copy className="w-5 h-5 mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900 dark:text-white break-words">{g.title}</p>
                  <p className="text-xs text-slate-600 dark:text-white/55 mt-0.5">
                    {formatIdr(g.amount)} · {TYPE_LABEL[g.type] ?? g.type} · {g.category || 'tanpa kategori'} ·{' '}
                    {g.month || 'periode tidak dikenal'}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-white/55 mt-1">
                    {g.rows.length} baris, selisih {gapLabel(g.windowSeconds)}
                  </p>
                </div>
              </div>
              <span className="shrink-0 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300 px-2.5 py-0.5 text-[11px] font-semibold">
                {g.extra} duplikat
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                onClick={() => removeRows(g, toDelete.map((r) => r.id))}
                disabled={busy}
                data-testid={`dup-merge-${g.key}`}
                className="min-h-[44px] bg-red-600 hover:bg-red-700 text-white"
              >
                <Trash2 className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                {busy ? 'Menghapus…' : `Hapus ${toDelete.length} duplikat`}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setOpenKey(open ? null : g.key)}
                aria-expanded={open}
                className="min-h-[44px]"
              >
                <ChevronDown
                  className={`w-3.5 h-3.5 mr-1.5 transition-transform ${open ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
                {open ? 'Sembunyikan baris' : 'Lihat baris'}
              </Button>
            </div>

            {open && (
              <ul className="space-y-1.5 border-l-2 border-slate-200 dark:border-white/10 pl-3">
                {g.rows.map((row, idx) => (
                  <li
                    key={row.id}
                    className="flex items-start justify-between gap-2 text-xs text-slate-600 dark:text-white/60"
                  >
                    <span className="min-w-0 break-words">
                      <span className="font-mono text-[11px] text-slate-500 dark:text-white/45">#{row.id}</span>{' '}
                      {timeLabel(row.created_time)}
                      {idx === 0 && (
                        <span className="ml-1.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300 px-1.5 py-0.5 text-[10px] font-semibold">
                          disarankan
                        </span>
                      )}
                      {row.notes ? <span className="block text-slate-500 dark:text-white/45">{row.notes}</span> : null}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeRows(g, [row.id])}
                      disabled={busy}
                      aria-label={`Hapus transaksi #${row.id}`}
                      className="shrink-0 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}

      <p className="text-xs text-slate-500 dark:text-white/55">
        Baris tertua ditandai <span className="font-medium">disarankan</span> untuk dipertahankan, tetapi baris mana
        pun bisa kamu hapus lewat tombol hapus di tiap baris.
      </p>
    </div>
  );
}
