/**
 * Split math for "Bagi Transaksi": one payment → several category lines.
 * Rupiah has no minor unit in practice, so every line is a whole number.
 */
export interface SplitLine {
  amount: number;
  category: string;
}

/** Divide `total` into `count` whole-rupiah parts; the remainder lands on the first part so the sum is exact. */
export function splitEvenly(total: number, count: number): number[] {
  const n = Math.max(1, Math.floor(count) || 1);
  const base = Math.floor(total / n);
  const parts = Array.from({ length: n }, () => base);
  parts[0] += total - base * n;
  return parts;
}

/** Amount left unallocated. 0 means the split balances. */
export function splitRemainder(total: number, amounts: number[]): number {
  return total - amounts.reduce((sum, a) => sum + (Number.isFinite(a) ? a : 0), 0);
}

export type SplitIssue = 'too-few-lines' | 'empty-category' | 'non-positive' | 'unbalanced';

export const SPLIT_ISSUE_MESSAGE: Record<SplitIssue, string> = {
  'too-few-lines': 'Minimal 2 baris untuk dibagi.',
  'empty-category': 'Setiap baris butuh kategori.',
  'non-positive': 'Nominal setiap baris harus lebih dari 0.',
  unbalanced: 'Total baris belum sama dengan nominal transaksi.',
};

export function validateSplit(total: number, lines: SplitLine[]): SplitIssue | null {
  if (lines.length < 2) return 'too-few-lines';
  if (lines.some((l) => !l.category.trim())) return 'empty-category';
  if (lines.some((l) => !Number.isFinite(l.amount) || l.amount <= 0)) return 'non-positive';
  if (splitRemainder(total, lines.map((l) => l.amount)) !== 0) return 'unbalanced';
  return null;
}
