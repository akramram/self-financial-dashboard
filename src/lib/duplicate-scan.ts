// Duplicate-transaction scan: pure detection of rows that look double-entered.
//
// Why a time window instead of an exact timestamp match: a double tap, a
// double POST retry, or an emailed receipt plus a manual entry land seconds
// apart, never on the same millisecond. Real repeat purchases (two identical
// coffees at 09:00 and 15:00) fall outside the window, so they are not flagged.
//
// No DB access here. The caller passes rows, so this module stays testable and
// safe to import from a client island bundle.

export interface DupRow {
  id: number;
  title: string;
  amount: number;
  type: string;
  category: string | null;
  done: number;
  date: string | null;
  created_time: string | null;
  period_id: number | null;
  month?: string | null;
  notes?: string | null;
}

export interface DuplicateGroup {
  /** Stable identity for React keys and tests. */
  key: string;
  title: string;
  amount: number;
  type: string;
  category: string | null;
  period_id: number | null;
  month: string | null;
  /** Oldest first. */
  rows: DupRow[];
  /** Seconds between the oldest and newest row in the cluster. */
  windowSeconds: number;
  /** Rows beyond the one worth keeping. */
  extra: number;
}

export interface ScanOptions {
  /** Max seconds between two consecutive rows to still be one cluster. */
  windowSeconds?: number;
}

const DEFAULT_WINDOW = 600;
const NOISE_TYPES = new Set(['']);

function timeOf(row: DupRow): number | null {
  if (!row.created_time) return null;
  const ms = new Date(row.created_time).getTime();
  return Number.isFinite(ms) ? ms : null;
}

function groupKey(row: DupRow): string {
  if (NOISE_TYPES.has(row.type ?? '')) return '';
  return [
    row.period_id ?? 'none',
    (row.title ?? '').trim().toLowerCase().replace(/\s+/g, ' '),
    Math.round(row.amount),
    row.type,
  ].join('|');
}

/**
 * Cluster rows that share period + title + amount + type and were created
 * within `windowSeconds` of each other. Returns only clusters of 2 or more,
 * biggest exposure first.
 */
export function findDuplicateGroups(
  transactions: DupRow[],
  options: ScanOptions = {}
): DuplicateGroup[] {
  const windowSeconds = options.windowSeconds ?? DEFAULT_WINDOW;
  const buckets = new Map<string, DupRow[]>();

  for (const row of transactions) {
    if (!row || Math.round(row.amount ?? 0) <= 0) continue;
    const t = timeOf(row);
    if (t == null) continue; // created_time_missing check owns these
    const key = groupKey(row);
    if (!key) continue;
    const bucket = buckets.get(key);
    if (bucket) bucket.push(row);
    else buckets.set(key, [row]);
  }

  const groups: DuplicateGroup[] = [];

  for (const [key, rows] of buckets) {
    if (rows.length < 2) continue;
    rows.sort((a, b) => (timeOf(a) ?? 0) - (timeOf(b) ?? 0));

    let cluster: DupRow[] = [rows[0]];
    const flush = () => {
      if (cluster.length < 2) return;
      const first = timeOf(cluster[0]) ?? 0;
      const last = timeOf(cluster[cluster.length - 1]) ?? 0;
      const head = cluster[0];
      groups.push({
        key: `${key}#${head.id}`,
        title: head.title,
        amount: head.amount,
        type: head.type,
        category: head.category ?? null,
        period_id: head.period_id ?? null,
        month: head.month ?? null,
        rows: [...cluster],
        windowSeconds: Math.round((last - first) / 1000),
        extra: cluster.length - 1,
      });
    };

    for (let i = 1; i < rows.length; i++) {
      const prev = timeOf(cluster[cluster.length - 1]) ?? 0;
      const curr = timeOf(rows[i]) ?? 0;
      if (curr - prev <= windowSeconds * 1000) {
        cluster.push(rows[i]);
      } else {
        flush();
        cluster = [rows[i]];
      }
    }
    flush();
  }

  // Bigger clusters first, then tighter time windows (more certain duplicates).
  return groups.sort((a, b) => b.extra - a.extra || a.windowSeconds - b.windowSeconds);
}

/** Total rows a user could delete while keeping one row per cluster. */
export function duplicateExtraCount(groups: DuplicateGroup[]): number {
  return groups.reduce((n, g) => n + g.extra, 0);
}
