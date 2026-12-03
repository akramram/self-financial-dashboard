import React from 'react';
import type { Transaction } from '../lib/data';
import { formatIdr } from '../lib/utils';
import { fileToReceiptDataUrl } from '../lib/receiptClient';
import { notifyDataChanged } from '../lib/dataSync';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Wallet, CreditCard, Receipt, Pencil, Trash2, CheckCircle2, Circle, RotateCcw, CalendarClock, Scissors, Paperclip, ImageOff, Loader2 } from 'lucide-react';

interface Props {
  open: boolean;
  transaction: Transaction | null;
  onClose: () => void;
  onToggleDone: (tx: Transaction) => void;
  onEdit: (tx: Transaction) => void;
  onDelete: (tx: Transaction) => void;
  /** Duplicate this transaction into the active period (one-tap repeat). */
  onRepeat: (tx: Transaction) => void;
  /** Convert this transaction into a recurring installment. */
  onConvertToInstallment?: (tx: Transaction) => void;
  /** Split one payment across several categories. */
  onSplit?: (tx: Transaction) => void;
}

const DISMISS_THRESHOLD = 90; // px of downward drag before the sheet dismisses

/**
 * Transaction detail sheet — bottom sheet on mobile, centered dialog on desktop.
 * Row actions live here, not inline in the feed table.
 * Swipe-to-dismiss: touch/pen drag downward (from scroll-top) translates the
 * sheet with the finger; past DISMISS_THRESHOLD it closes, else it springs back.
 * ponytail: no velocity fling — pure distance threshold; add velocity tracking
 * if the spring-back ever feels sluggish.
 */
export default function TransactionDetailSheet({
  open,
  transaction,
  onClose,
  onToggleDone,
  onEdit,
  onDelete,
  onRepeat,
  onConvertToInstallment,
  onSplit,
}: Props) {
  const contentRef = React.useRef<HTMLDivElement | null>(null);
  const drag = React.useRef<{ startY: number; startX: number; startScroll: number; pointerId: number; active: boolean } | null>(null);
  const [dragY, setDragY] = React.useState(0);
  const [dragging, setDragging] = React.useState(false);

  React.useEffect(() => {
    if (open) { setDragY(0); setDragging(false); drag.current = null; }
  }, [open]);

  // ─── Receipt attachment ──────────────────────────────────────────────
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const [receipt, setReceipt] = React.useState<string | null>(null);
  const [receiptBusy, setReceiptBusy] = React.useState(false);

  React.useEffect(() => {
    setReceipt(transaction?.receipt ?? null);
  }, [transaction?.id, transaction?.receipt]);

  const onReceiptFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-selecting the same file
    if (!file || !transaction) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
      toast.error('Format tidak didukung. Pakai JPEG, PNG, atau WebP');
      return;
    }
    setReceiptBusy(true);
    try {
      const dataUrl = await fileToReceiptDataUrl(file);
      const res = await fetch('/api/receipts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transactionId: transaction.id, dataUrl }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.receipt) throw new Error(json?.error || 'Gagal mengunggah struk');
      setReceipt(json.receipt);
      notifyDataChanged('transactions');
      toast.success('Struk terlampir');
    } catch (err: any) {
      toast.error(err?.message || 'Gagal melampirkan struk');
    } finally {
      setReceiptBusy(false);
    }
  };

  const removeReceipt = async () => {
    if (!receipt) return;
    setReceiptBusy(true);
    try {
      const res = await fetch(`/api/receipts/${encodeURIComponent(receipt)}`, { method: 'DELETE' });
      if (!res.ok) throw new Error();
      setReceipt(null);
      notifyDataChanged('transactions');
      toast.success('Struk dihapus');
    } catch {
      toast.error('Gagal menghapus struk');
    } finally {
      setReceiptBusy(false);
    }
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse') return; // mouse users have X + backdrop
    drag.current = { startY: e.clientY, startX: e.clientX, startScroll: contentRef.current?.scrollTop ?? 0, pointerId: e.pointerId, active: false };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const st = drag.current;
    if (!st || st.pointerId !== e.pointerId) return;
    const dy = e.clientY - st.startY;
    const dx = e.clientX - st.startX;
    if (!st.active) {
      // claim only clearly-vertical downward drags from the top of the sheet —
      // at scrollTop 0 a downward drag cannot be a scroll, so no conflict
      if (dy > 10 && dy > Math.abs(dx) && st.startScroll <= 0) {
        st.active = true;
        setDragging(true);
      }
      return;
    }
    if (dy > 0) setDragY(dy);
  };

  const endDrag = (e?: React.PointerEvent) => {
    const st = drag.current;
    if (!st || (e && st.pointerId !== e.pointerId)) return;
    drag.current = null;
    if (st.active) {
      setDragging(false);
      if (dragY > DISMISS_THRESHOLD) onClose();
      else setDragY(0); // spring back (200ms transition via style)
    }
  };

  const d = transaction?.created_time ? new Date(transaction.created_time) : transaction ? new Date(transaction.date) : null;
  const valid = d ? !isNaN(d.getTime()) : false;
  const dateStr = valid && d ? d.toLocaleDateString('id-ID', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }) : transaction?.date ?? '';
  const timeStr = valid && d ? d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '';

  const typeMeta = transaction?.type === 'cash'
    ? { label: 'Cash', icon: Wallet, cls: 'text-mint-400' }
    : transaction?.type === 'credit_payment'
      ? { label: 'Credit Payment', icon: Receipt, cls: 'text-gold-400' }
      : { label: 'Credit Expense', icon: CreditCard, cls: 'text-coral-400' };
  const TypeIcon = typeMeta.icon;

  if (!transaction) return null;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      {/* bottom-sheet via positioning classes on DialogContent, no separate
          Sheet primitive needed; swipe gesture implemented inline above. */}
      <DialogContent
        ref={contentRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        className="max-w-lg w-full fixed left-1/2 bottom-0 -translate-x-1/2 translate-y-0 top-auto rounded-b-none sm:rounded-b-lg rounded-t-2xl border-t border-slate-300 dark:border-white/[0.08] bg-slate-100 dark:bg-navy-800 p-0 gap-0 overflow-hidden max-h-[90vh] overflow-y-auto"
        style={{
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
          ...(dragY > 0 ? { transform: `translate(-50%, ${dragY}px)` } : null),
          transition: dragging ? 'none' : 'transform 200ms ease-out',
          overscrollBehavior: 'contain',
        }}
      >
        {/* drag handle */}
        <div className="flex justify-center pt-3 pb-1 touch-none select-none">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/20" />
        </div>

        <DialogHeader className="px-6 pt-2 pb-4 pr-12 sm:pr-16 text-left items-start">
          <div className="flex items-start justify-between w-full gap-3">
            <div className="min-w-0">
              <DialogTitle className="text-lg font-semibold leading-snug break-words text-slate-900 dark:text-white">
                {transaction.title}
              </DialogTitle>
              <DialogDescription className="text-sm text-slate-500 dark:text-white/50">
                {transaction.month}
              </DialogDescription>
            </div>
            <span className={`shrink-0 inline-flex items-center gap-1.5 text-xs font-semibold uppercase ${typeMeta.cls}`}>
              <TypeIcon className="w-4 h-4" strokeWidth={2} />
              {typeMeta.label}
            </span>
          </div>
        </DialogHeader>

        <div className="px-6 pb-2">
          <p className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            {formatIdr(transaction.amount)}
          </p>
          <p className="text-xs text-slate-500 dark:text-white/50 mt-1">
            {transaction.currency}
          </p>
        </div>

        <div className="px-6 py-4 space-y-3">
          <div className="flex items-center justify-between text-sm">
            <span className="text-slate-500 dark:text-white/50">Category</span>
            <Badge variant="secondary">{transaction.category || '-'}</Badge>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-slate-500 dark:text-white/50">Payment Method</span>
            <span className="font-medium text-slate-800 dark:text-white/80">{transaction.payment_method || '-'}</span>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-slate-500 dark:text-white/50">Date</span>
            <span className="font-medium text-slate-800 dark:text-white/80 text-right">{dateStr}{timeStr ? ` · ${timeStr}` : ''}</span>
          </div>
          {transaction.notes ? (
            <div className="flex items-start justify-between text-sm gap-4">
              <span className="text-slate-500 dark:text-white/50 shrink-0">Notes</span>
              <span className="text-slate-800 dark:text-white/80 text-right break-words">{transaction.notes}</span>
            </div>
          ) : null}

          {/* Receipt attachment: photo of the physical receipt, stored server-side */}
          <div className="flex items-center justify-between text-sm gap-3 pt-1">
            <span className="text-slate-500 dark:text-white/50 shrink-0">Struk</span>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={onReceiptFile}
              aria-label="Pilih foto struk"
            />
            {receipt ? (
              <span className="flex items-center gap-2 min-w-0">
                <a
                  href={`/api/receipts/${encodeURIComponent(receipt)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="block shrink-0 rounded-lg overflow-hidden border border-slate-300 dark:border-white/[0.12] focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500"
                  aria-label="Buka struk ukuran penuh"
                >
                  <img
                    src={`/api/receipts/${encodeURIComponent(receipt)}`}
                    alt="Foto struk transaksi"
                    className="h-14 w-14 object-cover bg-slate-200 dark:bg-white/[0.06]"
                    loading="lazy"
                  />
                </a>
                <button
                  type="button"
                  onClick={removeReceipt}
                  disabled={receiptBusy}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] min-w-[44px] px-3 rounded-lg text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 disabled:opacity-50"
                >
                  <ImageOff className="w-4 h-4" aria-hidden="true" /> Hapus
                </button>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={receiptBusy}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 rounded-lg text-sm font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-500/10 disabled:opacity-50"
              >
                {receiptBusy
                  ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  : <Paperclip className="w-4 h-4" aria-hidden="true" />}
                {receiptBusy ? 'Mengunggah...' : 'Lampirkan foto'}
              </button>
            )}
          </div>
        </div>

        <div className="px-6 pb-2">
          <button
            onClick={() => onToggleDone(transaction)}
            className={`w-full flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-semibold transition-colors ${
              transaction.done
                ? 'bg-mint-500/10 text-mint-700 dark:text-mint-400 hover:bg-mint-500/15'
                : 'bg-slate-200/60 dark:bg-white/[0.05] text-slate-600 dark:text-white/60 hover:bg-slate-300/60 dark:hover:bg-white/[0.08]'
            }`}
          >
            {transaction.done ? <CheckCircle2 className="w-5 h-5" /> : <Circle className="w-5 h-5" />}
            {transaction.done ? 'Paid, tap to mark unpaid' : 'Unpaid, tap to mark paid'}
          </button>
        </div>

        {onConvertToInstallment ? (
          <div className="px-6 pb-1">
            <button
              onClick={() => {
                onClose();
                onConvertToInstallment(transaction);
              }}
              className="w-full flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold border border-blue-500/20 bg-blue-500/10 text-blue-600 dark:text-blue-400 hover:bg-blue-500/15 transition-colors"
            >
              <CalendarClock className="w-4 h-4" /> Ubah Jadi Cicilan
            </button>
          </div>
        ) : null}

        <div className="px-6 pb-6 pt-2 grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Button
            variant="outline"
            onClick={() => onEdit(transaction)}
            className="h-11 bg-slate-100 dark:bg-white/[0.05] border-slate-300 dark:border-white/[0.1] text-slate-700 dark:text-white/80 hover:bg-slate-200 dark:hover:bg-white/[0.1]"
          >
            <Pencil className="w-4 h-4 mr-1.5" /> Edit
          </Button>
          <Button
            variant="outline"
            onClick={() => onRepeat(transaction)}
            className="h-11 bg-slate-100 dark:bg-white/[0.05] border-slate-300 dark:border-white/[0.1] text-mint-700 dark:text-mint-400 hover:bg-mint-500/10"
          >
            <RotateCcw className="w-4 h-4 mr-1.5" /> Repeat
          </Button>
          {onSplit ? (
            <Button
              variant="outline"
              onClick={() => {
                onClose();
                onSplit(transaction);
              }}
              className="h-11 bg-slate-100 dark:bg-white/[0.05] border-slate-300 dark:border-white/[0.1] text-slate-700 dark:text-white/80 hover:bg-slate-200 dark:hover:bg-white/[0.1]"
            >
              <Scissors className="w-4 h-4 mr-1.5" /> Bagi
            </Button>
          ) : null}
          <Button
            variant="outline"
            onClick={() => onDelete(transaction)}
            className="h-11 bg-slate-100 dark:bg-white/[0.05] border-slate-300 dark:border-white/[0.1] text-red-400 hover:bg-red-500/10 hover:text-red-300"
          >
            <Trash2 className="w-4 h-4 mr-1.5" /> Delete
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
