import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatIdr } from '../lib/utils';
import { updateCategoryApi, createCategory } from '../lib/api';
import { notifyDataChanged } from '../lib/dataSync';
import { parseLimitInput, type LimitSuggestion } from '../lib/budget-limit';
import { Check, Loader2, Sparkles, Wallet } from 'lucide-react';

interface Props {
  open: boolean;
  /** Category being budgeted; null keeps the dialog closed. */
  category: { id: number; name: string; color: string } | null;
  currentLimit: number;
  suggestion: LimitSuggestion;
  onClose: () => void;
  /** Fires after the server accepted the new limit. */
  onSaved: (categoryId: number, limit: number) => void;
}

/**
 * Inline budget-limit editor for /budget. Before this existed the only way to
 * set a limit was Settings › Categories, so the page that measures adherence
 * could not define the target it measures.
 */
export default function BudgetLimitDialog({
  open,
  category,
  currentLimit,
  suggestion,
  onClose,
  onSaved,
}: Props) {
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setValue(currentLimit > 0 ? String(Math.round(currentLimit)) : '');
    setError('');
    setSaving(false);
  }, [open, currentLimit, category?.id]);

  const preview = useMemo(() => {
    if (!value.trim()) return null;
    const parsed = parseLimitInput(value);
    return parsed.ok ? parsed.limit : null;
  }, [value]);

  const save = async (limitToSave: number) => {
    if (!category) return;
    setSaving(true);
    setError('');
    try {
      // A category can exist only inside transaction rows (never registered in
      // `categories`), which has no id to PATCH. Register it first so the limit
      // has somewhere to live instead of silently 404-ing.
      let targetId = category.id;
      if (!targetId) {
        const created = await createCategory({
          name: category.name,
          color: category.color || '#3b82f6',
          monthly_limit: limitToSave,
        });
        targetId = created.id;
      } else {
        await updateCategoryApi(targetId, { monthly_limit: limitToSave });
      }
      onSaved(targetId, limitToSave);
      notifyDataChanged('summaries');
      toast.success(
        limitToSave > 0
          ? `Limit ${category.name} diset ${formatIdr(limitToSave)}`
          : `Limit ${category.name} dihapus`,
      );
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal menyimpan limit');
    } finally {
      setSaving(false);
    }
  };

  const submit = () => {
    const parsed = parseLimitInput(value);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    save(parsed.limit);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !saving) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader className="pr-8">
          <DialogTitle className="flex items-center gap-2 break-words">
            <span
              className="inline-block w-3 h-3 rounded-full shrink-0"
              style={{ backgroundColor: category?.color || '#94a3b8' }}
              aria-hidden="true"
            />
            {category?.name} · Limit bulanan
          </DialogTitle>
          <DialogDescription className="break-words">
            Batas pengeluaran per periode gaji. Kosongkan untuk menghapus limit.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="budget-limit-input" className="text-xs text-muted-foreground">
              Limit (IDR)
            </Label>
            <div className="relative">
              <Wallet
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-white/40"
                aria-hidden="true"
              />
              <Input
                id="budget-limit-input"
                type="text"
                inputMode="decimal"
                autoFocus
                value={value}
                onChange={(e) => {
                  setValue(e.target.value);
                  if (error) setError('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    submit();
                  }
                }}
                placeholder="mis. 1,5jt atau 1500000"
                className="pl-9 h-11 text-base tabular-nums"
                aria-describedby="budget-limit-hint"
              />
            </div>
            <p id="budget-limit-hint" className="text-[11px] text-slate-500 dark:text-white/50">
              Singkatan didukung: 750rb, 1,5jt, 2.500.000.
            </p>
          </div>

          {suggestion.amount !== null && (
            <button
              type="button"
              onClick={() => {
                setValue(String(suggestion.amount));
                setError('');
              }}
              className="w-full flex items-center gap-3 rounded-xl border border-mint-500/30 bg-mint-500/[0.06] px-3 py-2.5 text-left transition hover:bg-mint-500/[0.12] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint-500/50"
            >
              <Sparkles className="w-4 h-4 shrink-0 text-mint-700 dark:text-mint-400" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-semibold text-slate-900 dark:text-white">
                  Pakai saran {formatIdr(suggestion.amount)}
                </span>
                <span className="block text-[11px] text-slate-600 dark:text-white/60">
                  Rata-rata {suggestion.periods} periode terakhir ({formatIdr(suggestion.average)})
                </span>
              </span>
              {preview === suggestion.amount && (
                <Check className="w-4 h-4 shrink-0 text-mint-700 dark:text-mint-400" aria-hidden="true" />
              )}
            </button>
          )}

          {preview !== null && (
            <p className="text-xs text-slate-600 dark:text-white/60 tabular-nums">
              Akan disimpan: <span className="font-semibold text-slate-900 dark:text-white">{formatIdr(preview)}</span>
            </p>
          )}

          {error && (
            <p role="alert" className="text-xs text-red-600 dark:text-red-400 break-words">
              {error}
            </p>
          )}

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
            {currentLimit > 0 && (
              <Button
                variant="ghost"
                className="h-11 sm:h-9 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                onClick={() => save(0)}
                disabled={saving}
              >
                Hapus limit
              </Button>
            )}
            <Button variant="outline" className="h-11 sm:h-9" onClick={onClose} disabled={saving}>
              Batal
            </Button>
            <Button
              className="h-11 sm:h-9 font-semibold bg-mint-600 hover:bg-mint-700 text-slate-900 dark:text-white"
              onClick={submit}
              disabled={saving}
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : null}
              {saving ? 'Menyimpan...' : 'Simpan limit'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
