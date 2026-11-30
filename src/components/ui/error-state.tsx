import type { LucideIcon } from 'lucide-react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

/**
 * Error state aksesibel yang konsisten (melengkapi LoadingState + EmptyState).
 * Kenapa ada: sebelumnya fetch gagal ditelan `.catch(() => {})`, jadi layar
 * menampilkan "belum ada data" padahal sebenarnya gagal memuat. Dua keadaan itu
 * berbeda dan harus bisa dibedakan user.
 *
 * Kontras AA: red-600 di atas putih (4.8:1) + white/70 di atas navy (>=4.5:1).
 * Retry = tombol nyata, bukan kontrol mati; kalau retry tidak diberikan,
 * tombol tidak dirender sama sekali.
 */
export default function ErrorState({
  message,
  hint,
  onRetry,
  retryLabel = 'Coba lagi',
  icon: Icon = AlertTriangle,
  className = 'py-12',
}: {
  message: string;
  hint?: string;
  onRetry?: () => void;
  retryLabel?: string;
  icon?: LucideIcon;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={`flex flex-col items-center justify-center text-center text-sm text-slate-700 dark:text-white/70 ${className}`}
    >
      <Icon
        aria-hidden="true"
        className="mb-3 h-8 w-8 text-red-600 dark:text-red-400"
        strokeWidth={1.8}
      />
      <p className="font-medium">{message}</p>
      {hint && (
        <p className="mt-1 text-xs text-slate-500 dark:text-white/50">{hint}</p>
      )}
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 px-4 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 dark:border-white/[0.12] dark:text-white/70 dark:hover:bg-white/[0.06]"
        >
          <RotateCcw aria-hidden="true" className="h-4 w-4" />
          {retryLabel}
        </button>
      )}
    </div>
  );
}
