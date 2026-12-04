import React, { useState } from 'react';
import { Share2, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import type { MonthlySummary } from '../lib/data';
import { buildShareCard, renderShareCardPng, shareOrDownload } from '../lib/shareCard';

interface Props {
  summary: MonthlySummary | null | undefined;
}

/**
 * Share the active period as a PNG card (Web Share API → download fallback).
 * Rendered only when a summary exists — no dead control (antislop R-26).
 */
export default function ShareSummaryButton({ summary }: Props) {
  const [busy, setBusy] = useState(false);
  if (!summary) return null;

  const onShare = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const card = buildShareCard(summary);
      const blob = await renderShareCardPng(card);
      const slug = summary.month.toLowerCase().replace(/\s+/g, '-');
      const how = await shareOrDownload(blob, `findash-${slug}.png`, `Ringkasan ${summary.month} (FinDash)`);
      if (how === 'downloaded') toast.success('Gambar ringkasan diunduh');
    } catch (err: any) {
      toast.error(err?.message || 'Gagal membuat gambar ringkasan');
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      onClick={onShare}
      disabled={busy}
      aria-label={`Bagikan ringkasan ${summary.month} sebagai gambar`}
      title={`Bagikan ringkasan ${summary.month} sebagai gambar`}
      className="inline-flex items-center justify-center w-[44px] h-[44px] min-h-[44px] rounded-xl bg-slate-100 dark:bg-white/[0.05] border border-slate-300 dark:border-white/[0.08] text-slate-600 dark:text-white/60 hover:text-slate-900 dark:hover:text-white/90 hover:bg-slate-200/70 dark:hover:bg-white/10 transition disabled:opacity-50"
    >
      {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Share2 className="w-4 h-4" strokeWidth={1.8} />}
    </button>
  );
}
