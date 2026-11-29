import React, { useEffect, useMemo, useState } from 'react';
import type { Transaction } from '../lib/data';
import { formatIdr } from '../lib/utils';
import { SPLIT_ISSUE_MESSAGE, splitEvenly, splitRemainder, validateSplit } from '../lib/split';
import { splitTransactionApi } from '../lib/api';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Plus, Scissors, Trash2, Equal } from 'lucide-react';

interface Props {
  open: boolean;
  transaction: Transaction | null;
  categories: string[];
  onClose: () => void;
  onSuccess: () => void;
}

interface Row {
  amount: string;
  category: string;
}

const LIST_ID = 'split-category-list';

function parseAmount(raw: string): number {
  const digits = raw.replace(/[^\d]/g, '');
  return digits ? parseInt(digits, 10) : 0;
}

const inputBase =
  'h-11 bg-slate-100 dark:bg-white/[0.05] border-slate-300 dark:border-white/[0.1] text-slate-800 dark:text-white/80 placeholder:text-slate-600 dark:placeholder:text-white/40';

/**
 * Split one payment across several categories. The original row keeps its id
 * (and created_time, so the heatmap does not move); the extra lines become new
 * rows on the same day.
 */
export default function SplitTransactionDialog({ open, transaction, categories, onClose, onSuccess }: Props) {
  const total = transaction?.amount ?? 0;
  const [rows, setRows] = useState<Row[]>([{ amount: '', category: '' }, { amount: '', category: '' }]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset the form each time a different transaction opens.
  useEffect(() => {
    if (!open || !transaction) return;
    setRows([
      { amount: String(transaction.amount), category: transaction.category || '' },
      { amount: '', category: '' },
    ]);
    setSaving(false);
    setError(null);
  }, [open, transaction]);

  const lines = useMemo(
    () => rows.map((r) => ({ amount: parseAmount(r.amount), category: r.category.trim() })),
    [rows],
  );
  const remaining = splitRemainder(total, lines.map((l) => l.amount));
  const issue = validateSplit(total, lines);
  const balanced = remaining === 0;

  const setRow = (idx: number, patch: Partial<Row>) =>
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));

  const addRow = () => setRows((prev) => [...prev, { amount: '', category: '' }]);

  const removeRow = (idx: number) =>
    setRows((prev) => (prev.length <= 2 ? prev : prev.filter((_, i) => i !== idx)));

  const distributeEvenly = () =>
    setRows((prev) => {
      const parts = splitEvenly(total, prev.length);
      return prev.map((r, i) => ({ ...r, amount: String(parts[i]) }));
    });

  const save = async () => {
    if (!transaction || issue) return;
    setSaving(true);
    setError(null);
    try {
      await splitTransactionApi(transaction, lines);
      onSuccess();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal membagi transaksi');
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v && !saving) onClose(); }}>
      <DialogContent className="max-w-lg bg-white dark:bg-slate-900 border-slate-200 dark:border-white/[0.08]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-slate-900 dark:text-white">
            <Scissors className="w-4 h-4 text-slate-600 dark:text-white/60" aria-hidden /> Bagi Transaksi
          </DialogTitle>
          <DialogDescription className="text-slate-600 dark:text-white/60">
            {transaction ? `"${transaction.title}" · ${formatIdr(total)}` : ''} dibagi ke beberapa kategori.
            Baris pertama tetap menyimpan ID transaksi aslinya.
          </DialogDescription>
        </DialogHeader>

        <datalist id={LIST_ID}>
          {categories.map((c) => <option key={c} value={c} />)}
        </datalist>

        <div className="max-h-[45vh] overflow-y-auto overscroll-contain -mx-1 px-1 space-y-2">
          {rows.map((row, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <span className="w-6 shrink-0 text-xs font-semibold text-slate-600 dark:text-white/50 text-center" aria-hidden>
                {idx + 1}
              </span>
              <Input
                list={LIST_ID}
                value={row.category}
                onChange={(e) => setRow(idx, { category: e.target.value })}
                placeholder="Kategori"
                aria-label={`Kategori baris ${idx + 1}`}
                className={`${inputBase} flex-1 min-w-0`}
              />
              <Input
                type="text"
                inputMode="decimal"
                value={row.amount}
                onChange={(e) => setRow(idx, { amount: e.target.value })}
                placeholder="0"
                aria-label={`Nominal baris ${idx + 1}`}
                className={`${inputBase} w-32 shrink-0 text-right tabular-nums`}
              />
              <button
                type="button"
                onClick={() => removeRow(idx)}
                disabled={rows.length <= 2}
                aria-label={`Hapus baris ${idx + 1}`}
                className="w-11 h-11 shrink-0 flex items-center justify-center rounded-lg text-slate-600 dark:text-white/50 hover:bg-red-500/10 hover:text-red-600 dark:hover:text-red-400 disabled:opacity-30 disabled:hover:bg-transparent transition-colors"
              >
                <Trash2 className="w-4 h-4" aria-hidden />
              </button>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={addRow}
            className="h-11 bg-slate-100 dark:bg-white/[0.05] border-slate-300 dark:border-white/[0.1] text-slate-700 dark:text-white/80 hover:bg-slate-200 dark:hover:bg-white/[0.1]"
          >
            <Plus className="w-4 h-4 mr-1.5" aria-hidden /> Tambah baris
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={distributeEvenly}
            className="h-11 bg-slate-100 dark:bg-white/[0.05] border-slate-300 dark:border-white/[0.1] text-slate-700 dark:text-white/80 hover:bg-slate-200 dark:hover:bg-white/[0.1]"
          >
            <Equal className="w-4 h-4 mr-1.5" aria-hidden /> Bagi rata
          </Button>
        </div>

        <div
          className="flex items-center justify-between rounded-lg px-3 py-2.5 text-sm bg-slate-100 dark:bg-white/[0.05]"
          role="status"
          aria-live="polite"
        >
          <span className="text-slate-600 dark:text-white/60">Sisa</span>
          <span className={`font-semibold tabular-nums ${balanced ? 'text-mint-700 dark:text-mint-400' : 'text-red-600 dark:text-red-400'}`}>
            {formatIdr(remaining)}
          </span>
        </div>

        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}

        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={saving}
            className="h-11 bg-slate-100 dark:bg-white/[0.05] border-slate-300 dark:border-white/[0.1] text-slate-700 dark:text-white/80"
          >
            Batal
          </Button>
          <Button type="button" onClick={save} disabled={!!issue || saving} className="h-11">
            {saving ? 'Menyimpan...' : 'Bagi'}
          </Button>
        </div>
        {issue && !error && <p className="text-xs text-slate-600 dark:text-white/50 text-right">{SPLIT_ISSUE_MESSAGE[issue]}</p>}
      </DialogContent>
    </Dialog>
  );
}
