import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Transaction } from '../lib/data';
import { formatNumber, parseQuickAmount, periodForDate } from '../lib/utils';
import { useCategorySuggestion } from '../hooks/useCategorySuggestion';
import DateTimePicker from '@/components/ui/datetime-picker';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { CalendarClock, History, Loader2 } from 'lucide-react';

const TYPE_OPTIONS = [
  { value: 'cash', label: 'Cash' },
  { value: 'credit_expense', label: 'Credit Expense' },
  { value: 'credit_payment', label: 'Credit Payment' },
];

interface Props {
  open: boolean;
  transaction: Partial<Transaction> | null;
  onChange: (field: keyof Transaction, value: string | number | boolean) => void;
  onSave: () => void | Promise<void>;
  onCancel: () => void;
  showMonth?: boolean;
  months?: string[];
  periods?: { period_id: number; month: string }[];
  categories?: string[];
}

function extractLocalDateTime(tx: Partial<Transaction> | null): { date: string; time: string } {
  const raw = tx?.created_time || tx?.date;
  if (raw) {
    const d = new Date(raw);
    if (!isNaN(d.getTime())) {
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      const hh = String(d.getHours()).padStart(2, '0');
      const min = String(d.getMinutes()).padStart(2, '0');
      return { date: `${yyyy}-${mm}-${dd}`, time: `${hh}:${min}` };
    }
  }
  const now = new Date();
  return {
    date: now.toLocaleDateString('en-CA'),
    time: now.toTimeString().slice(0, 5),
  };
}

function buildIsoTimestamp(date: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const safeTime = /^\d{2}:\d{2}/.test(time) ? time.slice(0, 5) : '00:00';
  const d = new Date(`${date}T${safeTime}:00`);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

export default function EditTransactionDialog({
  open,
  transaction,
  onChange,
  onSave,
  onCancel,
  showMonth = false,
  periods = [],
  categories = [],
}: Props) {
  const [amountText, setAmountText] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const titleRef = useRef<HTMLInputElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);

  // Sync text buffer when dialog opens or switches to a different transaction
  // so clearing or typing quick suffixes ("50k", "1.5jt") never snaps to 0.
  const txId = transaction?.id;
  useEffect(() => {
    if (open && transaction) {
      setAmountText(transaction.amount != null && transaction.amount > 0 ? String(transaction.amount) : '');
      setError('');
      setSaving(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, txId]);

  const parsedAmount = useMemo(() => parseQuickAmount(amountText), [amountText]);
  const previewAmount = parsedAmount != null ? formatNumber(parsedAmount) : null;

  const categoryOptions = useMemo(() => {
    const names = new Set<string>(categories.filter(Boolean));
    if (transaction?.category) names.add(transaction.category);
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [categories, transaction?.category]);

  const { suggestedCategory } = useCategorySuggestion(open ? (transaction?.title ?? '') : '');
  const showCategorySuggestion =
    Boolean(suggestedCategory) &&
    suggestedCategory!.toLowerCase() !== (transaction?.category ?? '').trim().toLowerCase();

  const { date: localDate, time: localTime } = useMemo(
    () => extractLocalDateTime(transaction),
    [transaction?.created_time, transaction?.date]
  );

  // Suggest matching salary period if the user moved the date across a 21st-20th boundary
  const suggestedPeriod = useMemo(() => {
    if (!showMonth || periods.length === 0) return null;
    const expected = periodForDate(localDate);
    if (!expected) return null;
    const targetLabel = `${expected.month} ${expected.year}`.toLowerCase();
    const matched = periods.find((p) => p.month.toLowerCase() === targetLabel);
    if (!matched || matched.period_id === transaction?.period_id) return null;
    return matched;
  }, [showMonth, periods, localDate, transaction?.period_id]);

  if (!transaction) return null;

  const handleAmountChange = (val: string) => {
    setAmountText(val);
    if (error) setError('');
    const parsed = parseQuickAmount(val);
    if (parsed !== null) {
      onChange('amount', parsed);
    }
  };

  const handleDateTimeChange = (nextDate: string, nextTime: string) => {
    const iso = buildIsoTimestamp(nextDate, nextTime);
    if (iso) {
      onChange('created_time', iso);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    if (!(transaction.title ?? '').trim()) {
      setError('Title cannot be empty');
      titleRef.current?.focus();
      return;
    }

    const finalAmount = parseQuickAmount(amountText);
    if (!finalAmount || finalAmount <= 0) {
      setError('Amount must be greater than 0 (e.g. 50000 or 50k)');
      amountRef.current?.focus();
      return;
    }

    if (finalAmount !== transaction.amount) {
      onChange('amount', finalAmount);
    }

    setError('');
    setSaving(true);
    try {
      await onSave();
    } finally {
      setSaving(false);
    }
  };

  const fieldCls = 'min-h-[44px] text-base sm:min-h-0 sm:h-9 sm:text-sm';
  const selectCls =
    'flex min-h-[44px] sm:min-h-0 sm:h-9 w-full rounded-md border border-input bg-background text-foreground px-3 py-1 text-base sm:text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring';

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v && !saving) onCancel(); }}>
      <DialogContent
        className="
          sm:max-w-[480px] p-0 gap-0 flex flex-col overflow-hidden max-h-[90vh]
          max-md:top-auto max-md:bottom-0 max-md:left-0 max-md:-translate-x-0 max-md:-translate-y-0
          max-md:w-full max-md:max-w-full max-md:rounded-b-none max-md:rounded-t-2xl
          max-md:max-h-[90dvh] max-md:border-x-0 max-md:border-b-0
        "
      >
        {/* Mobile bottom-sheet drag indicator */}
        <div className="hidden max-md:flex shrink-0 justify-center pt-2.5 pb-1" aria-hidden="true">
          <span className="w-9 h-1 rounded-full bg-slate-300 dark:bg-white/20" />
        </div>

        <DialogHeader className="px-5 pt-4 sm:pt-5 pb-3 pr-12 shrink-0 text-left">
          <DialogTitle>Edit Transaction</DialogTitle>
          <DialogDescription className="sr-only">
            Update transaction details, category, amount, period, and payment status
          </DialogDescription>
        </DialogHeader>

        <form
          id="edit-tx-form"
          onSubmit={handleSubmit}
          noValidate
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 pb-4 space-y-4"
        >
          {error && (
            <Badge
              variant="outline"
              role="alert"
              className="w-full justify-start px-3 py-2 rounded-lg bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/30 text-xs font-medium"
            >
              {error}
            </Badge>
          )}

          {/* Paid/Unpaid — full-width 44px tap target row */}
          <label
            htmlFor="edit-done"
            className="flex items-center gap-3 min-h-[44px] px-3 rounded-lg border border-slate-200 dark:border-white/[0.08] cursor-pointer hover:bg-slate-100 dark:hover:bg-white/[0.04] transition-colors"
          >
            <Checkbox
              id="edit-done"
              checked={!!transaction.done}
              onCheckedChange={(v) => onChange('done', !!v)}
            />
            <span className="text-sm font-medium select-none">
              {transaction.done ? 'Paid' : 'Unpaid'}
            </span>
          </label>

          {showMonth && periods.length > 0 && (
            <div className="grid gap-1.5">
              <Label htmlFor="edit-period" className="text-xs text-muted-foreground">Period</Label>
              <select
                id="edit-period"
                value={transaction.period_id ?? ''}
                onChange={(e) => onChange('period_id', parseInt(e.target.value, 10))}
                className={selectCls}
              >
                <option value="" disabled>Select period</option>
                {periods.map((p) => (
                  <option key={p.period_id} value={p.period_id}>{p.month}</option>
                ))}
              </select>
            </div>
          )}

          <div className="grid gap-1.5">
            <Label htmlFor="edit-title" className="text-xs text-muted-foreground">Title</Label>
            <Input
              ref={titleRef}
              id="edit-title"
              type="text"
              value={transaction.title ?? ''}
              onChange={(e) => {
                if (error) setError('');
                onChange('title', e.target.value);
              }}
              /* Tap title -> select all, so typing replaces the whole title. */
              onFocus={(e) => e.currentTarget.select()}
              onClick={(e) => {
                const el = e.currentTarget;
                if (el.selectionStart === el.selectionEnd) el.select();
              }}
              className={fieldCls}
            />
          </div>

          <div className="grid gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="edit-category" className="text-xs text-muted-foreground">Category</Label>
              {showCategorySuggestion && suggestedCategory && (
                <button
                  type="button"
                  onClick={() => onChange('category', suggestedCategory)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-mint-700 dark:text-mint-400 hover:underline"
                >
                  <History className="w-3 h-3" aria-hidden="true" />
                  Use: {suggestedCategory}
                </button>
              )}
            </div>
            <Input
              id="edit-category"
              list="edit-category-list"
              type="text"
              value={transaction.category ?? ''}
              onChange={(e) => onChange('category', e.target.value)}
              placeholder="Pick or type a category"
              className={fieldCls}
            />
            <datalist id="edit-category-list">
              {categoryOptions.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="edit-amount" className="text-xs text-muted-foreground">Amount (IDR)</Label>
            <Input
              ref={amountRef}
              id="edit-amount"
              type="text"
              inputMode="decimal"
              value={amountText}
              onChange={(e) => handleAmountChange(e.target.value)}
              placeholder="0 · try 50k or 1.5jt"
              className={fieldCls}
            />
            {previewAmount != null && (
              <p data-testid="edit-amount-preview" className="text-xs font-medium text-mint-700 dark:text-mint-400">
                Rp{previewAmount}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="edit-type" className="text-xs text-muted-foreground">Type</Label>
              <select
                id="edit-type"
                value={transaction.type ?? ''}
                onChange={(e) => onChange('type', e.target.value)}
                className={selectCls}
              >
                {TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="edit-payment" className="text-xs text-muted-foreground">Payment Method</Label>
              <Input
                id="edit-payment"
                type="text"
                value={transaction.payment_method ?? ''}
                onChange={(e) => onChange('payment_method', e.target.value)}
                className={fieldCls}
              />
            </div>
          </div>

          <div className="grid gap-1.5">
            <Label className="text-xs text-muted-foreground">Date &amp; Time</Label>
            <DateTimePicker
              date={localDate}
              time={localTime}
              onChange={handleDateTimeChange}
              className="w-full justify-start min-h-[44px] sm:min-h-0 sm:h-9 text-sm"
            />
            {suggestedPeriod && (
              <button
                type="button"
                onClick={() => onChange('period_id', suggestedPeriod.period_id)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline w-fit"
              >
                <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
                Snap period to {suggestedPeriod.month}
              </button>
            )}
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="edit-notes" className="text-xs text-muted-foreground">Notes</Label>
            <Input
              id="edit-notes"
              type="text"
              value={transaction.notes ?? ''}
              onChange={(e) => onChange('notes', e.target.value)}
              placeholder="Optional notes"
              className={fieldCls}
            />
          </div>
        </form>

        <div
          className="shrink-0 border-t border-slate-200 dark:border-white/[0.06] bg-background px-5 py-3 flex items-center justify-end gap-2"
          style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom))' }}
        >
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            disabled={saving}
            className="min-h-[44px] sm:min-h-0 flex-1 sm:flex-none"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form="edit-tx-form"
            disabled={saving}
            className="min-h-[44px] sm:min-h-0 flex-1 sm:flex-none"
          >
            {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
            {saving ? 'Saving...' : 'Save'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
