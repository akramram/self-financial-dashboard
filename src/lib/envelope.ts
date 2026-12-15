/**
 * Income envelope math for the Budget page.
 *
 * One question: "apakah total limit kategori masih muat di pemasukan?"
 * Category limits answer "boleh belanja berapa", but nothing compared the sum
 * of those limits against the income they have to come out of. This module is
 * pure so the card, the tests and any future surface share one definition.
 *
 * The bar is normalised to max(income, allocated) so it always adds up:
 *   allocated = max(limit, spent)          // the envelope actually claimed
 *   left      = max(0, limit - spent)      // limit not used yet
 *   unallocated = max(0, income - allocated) // income with no category yet
 *   over      = max(0, allocated - income) // limits larger than income
 */

export interface EnvelopeInput {
  income: number;
  /** sum of categories.monthly_limit */
  limit: number;
  /** spending booked in categories that carry a limit */
  spent: number;
}

export type EnvelopeStatus = 'unset' | 'over' | 'ok';

export interface EnvelopeSegment {
  key: 'spent' | 'left' | 'over' | 'unallocated';
  amount: number;
  /** width share of the whole bar, 0..100 */
  pct: number;
}

export interface EnvelopeResult {
  income: number;
  limit: number;
  spent: number;
  allocated: number;
  left: number;
  unallocated: number;
  over: number;
  limitPctOfIncome: number;
  spentPctOfLimit: number;
  status: EnvelopeStatus;
  segments: EnvelopeSegment[];
}

const positive = (n: number | undefined | null): number => {
  const v = Number(n);
  return Number.isFinite(v) && v > 0 ? v : 0;
};

export function computeEnvelope(input: EnvelopeInput): EnvelopeResult {
  const income = positive(input?.income);
  const limit = positive(input?.limit);
  const spent = positive(input?.spent);

  const allocated = Math.max(limit, spent);
  const left = Math.max(0, limit - spent);
  const unallocated = Math.max(0, income - allocated);
  const over = Math.max(0, allocated - income);

  // The bar is drawn to the envelope size (allocated) but only income covers
  // it: everything above income is the rose "over" slice. Sum is always
  // max(income, allocated) = allocated + unallocated, never overflows.
  const covered = Math.min(income, allocated);
  const spentBar = Math.min(spent, covered);
  const leftBar = covered - spentBar;
  const total = allocated + unallocated;
  const pct = (n: number) => (total > 0 ? (n / total) * 100 : 0);

  const segments: EnvelopeSegment[] = (
    [
      { key: 'spent', amount: spentBar },
      { key: 'left', amount: leftBar },
      { key: 'over', amount: over },
      { key: 'unallocated', amount: unallocated },
    ] as const
  )
    .filter((s) => s.amount > 0)
    .map((s) => ({ ...s, pct: pct(s.amount) }));

  return {
    income,
    limit,
    spent,
    allocated,
    left,
    unallocated,
    over,
    limitPctOfIncome: income > 0 ? (limit / income) * 100 : 0,
    spentPctOfLimit: limit > 0 ? (spent / limit) * 100 : 0,
    status: limit <= 0 ? 'unset' : over > 0 ? 'over' : 'ok',
    segments,
  };
}

export interface LimitedCategory {
  name: string;
  monthly_limit: number;
}

/**
 * Roll up the limits and the spending of budgeted categories for ONE period.
 *
 * Names are matched case-insensitively on both sides (the same rule the form
 * guardrail uses) so "Istri" and "istri" do not become two envelopes. A
 * category listed twice with different casing is counted once, preferring the
 * row that carries a limit.
 */
export function budgetedTotals(
  categoryTotals: Record<string, number> | undefined | null,
  categories: LimitedCategory[],
): { limit: number; spent: number } {
  const limitByKey = new Map<string, number>();
  for (const c of categories) {
    const key = (c?.name ?? '').trim().toLowerCase();
    if (!key) continue;
    const lim = positive(c.monthly_limit);
    if (lim <= 0) continue; // no limit = not part of the envelope
    if (!limitByKey.has(key) || lim > (limitByKey.get(key) ?? 0)) limitByKey.set(key, lim);
  }

  let limit = 0;
  for (const v of limitByKey.values()) limit += v;

  let spent = 0;
  for (const [name, amount] of Object.entries(categoryTotals ?? {})) {
    const key = name.trim().toLowerCase();
    if (!limitByKey.has(key)) continue;
    spent += positive(amount);
  }
  return { limit, spent };
}
