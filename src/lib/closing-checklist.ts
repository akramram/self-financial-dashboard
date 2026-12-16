import { formatIdr } from './utils';

/**
 * Closing checklist — the action items that still hang before a salary period
 * closes. The dashboard already answers "where will I land?" (PeriodClosingCard);
 * this answers "what still needs a decision so the books can be closed cleanly?".
 *
 * Four checks, all scoped to the active period (pending email is global):
 *   unpaid         → transactions with done = 0 in this period
 *   pending_email  → Jenius notifications still waiting in the review queue
 *   over_limit     → categories whose spend passed their monthly_limit
 *   networth       → the period has no networth row yet
 *   uncategorized  → done rows still sitting in '' / 'Others'
 *
 * Pure module: the API route collects numbers, this only turns them into
 * ordered, copy-complete items so the wording is unit-testable.
 */

export type ClosingCheckKey =
  | 'unpaid'
  | 'pending_email'
  | 'over_limit'
  | 'networth'
  | 'uncategorized';

export interface ClosingCheckItem {
  key: ClosingCheckKey;
  label: string;
  detail: string;
  /** Short verb for the row's action button (or link). */
  action: string;
  /** Where the action navigates. Absent for actions handled in-place (email queue). */
  href?: string;
}

export interface ClosingChecklistInput {
  period_id: number;
  period_label: string;
  days_remaining: number;
  unpaid_count: number;
  unpaid_amount: number;
  pending_email_count: number;
  over_limit_categories: string[];
  networth_missing: boolean;
  uncategorized_count: number;
}

export interface ClosingChecklistResult {
  period_id: number;
  period_label: string;
  days_remaining: number;
  items: ClosingCheckItem[];
  open_count: number;
  all_clear: boolean;
  /** Visibility rule: show when there is something to resolve, or in the last week. */
  show: boolean;
}

/** Days left in the period at which the card always shows, even when clear. */
export const CLOSING_WINDOW_DAYS = 7;

const MAX_NAMES = 3;

function joinNames(names: string[]): string {
  const shown = names.slice(0, MAX_NAMES).join(', ');
  const rest = names.length - MAX_NAMES;
  return rest > 0 ? `${shown} +${rest} lainnya` : shown;
}

export function buildClosingChecklist(input: ClosingChecklistInput): ClosingChecklistResult {
  const items: ClosingCheckItem[] = [];

  if (input.unpaid_count > 0) {
    items.push({
      key: 'unpaid',
      label: 'Tagihan belum ditandai lunas',
      detail: `${input.unpaid_count} transaksi · ${formatIdr(input.unpaid_amount)}`,
      action: 'Tinjau',
      href: `/transactions?period_id=${input.period_id}&paid=unpaid`,
    });
  }

  if (input.pending_email_count > 0) {
    items.push({
      key: 'pending_email',
      label: 'Email transaksi belum dikonfirmasi',
      detail: `${input.pending_email_count} email dari notifikasi kartu Jenius`,
      action: 'Tinjau',
      // Handled in-place: the component dispatches the queue refresh event.
    });
  }

  if (input.over_limit_categories.length > 0) {
    items.push({
      key: 'over_limit',
      label:
        input.over_limit_categories.length === 1
          ? '1 kategori lewat limit'
          : `${input.over_limit_categories.length} kategori lewat limit`,
      detail: joinNames(input.over_limit_categories),
      action: 'Lihat budget',
      href: '/budget',
    });
  }

  if (input.networth_missing) {
    items.push({
      key: 'networth',
      label: `Networth ${input.period_label} belum diisi`,
      detail: 'Belum ada catatan networth untuk periode ini',
      action: 'Isi',
      href: '/networth',
    });
  }

  if (input.uncategorized_count > 0) {
    items.push({
      key: 'uncategorized',
      label: 'Transaksi tanpa kategori',
      detail: `${input.uncategorized_count} transaksi masih di kategori Others`,
      action: 'Rapikan',
      href: `/transactions?period_id=${input.period_id}&category=Others`,
    });
  }

  const open_count = items.length;

  return {
    period_id: input.period_id,
    period_label: input.period_label,
    days_remaining: input.days_remaining,
    items,
    open_count,
    all_clear: open_count === 0,
    show: open_count > 0 || input.days_remaining <= CLOSING_WINDOW_DAYS,
  };
}
