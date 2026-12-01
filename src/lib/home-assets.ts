export type AssetCondition = 'baru' | 'baik' | 'cukup' | 'rusak';
export type AssetStatus = 'active' | 'sold' | 'disposed';

export interface HomeAsset {
  id: number;
  name: string;
  category: string;
  purchase_date: string | null;
  purchase_price: number | null;
  current_value: number | null;
  condition: AssetCondition;
  location: string | null;
  quantity: number;
  brand: string | null;
  notes: string | null;
  status: AssetStatus;
  sold_date: string | null;
  sold_price: number | null;
  created_at: string;
  updated_at: string;
}

export const HOME_ASSET_CATEGORIES = [
  'Elektronik',
  'Furnitur',
  'Kendaraan',
  'Peralatan Dapur',
  'Peralatan Rumah Tangga',
  'Hobi & Olahraga',
  'Lainnya',
] as const;

export const ASSET_CONDITION_LABELS: Record<AssetCondition, string> = {
  baru: 'Baru',
  baik: 'Baik',
  cukup: 'Cukup',
  rusak: 'Rusak',
};

export const ASSET_STATUS_LABELS: Record<AssetStatus, string> = {
  active: 'Aktif',
  sold: 'Terjual',
  disposed: 'Dihapus',
};

/**
 * Compute full calendar months elapsed since YYYY-MM-DD purchase_date.
 * Returns null if purchase_date is missing, invalid, or in the future.
 */
export function getAssetAgeMonths(purchaseDate?: string | null, now: Date = new Date()): number | null {
  if (!purchaseDate || !/^\d{4}-\d{2}-\d{2}$/.test(purchaseDate)) return null;
  const [yStr, mStr, dStr] = purchaseDate.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const parsed = new Date(y, m - 1, d);
  if (
    isNaN(parsed.getTime()) ||
    parsed.getFullYear() !== y ||
    parsed.getMonth() !== m - 1 ||
    parsed.getDate() !== d
  ) {
    return null;
  }

  let months = (now.getFullYear() - y) * 12 + (now.getMonth() - (m - 1));
  if (now.getDate() < d) months -= 1;
  if (months < 0) return null;
  return months;
}

/** Format elapsed months into concise Indonesian label (e.g. "2 th 3 bl"), or "-" when unavailable. */
export function formatMonthsAge(months: number | null): string {
  if (months == null || !Number.isFinite(months) || months < 0) return '-';
  const rounded = Math.round(months);
  const years = Math.floor(rounded / 12);
  const rem = rounded % 12;
  if (years > 0 && rem > 0) return `${years} th ${rem} bl`;
  if (years > 0) return `${years} th`;
  if (rem > 0) return `${rem} bl`;
  return '< 1 bl';
}

export function formatAssetAge(purchaseDate?: string | null, now: Date = new Date()): string {
  return formatMonthsAge(getAssetAgeMonths(purchaseDate, now));
}

export interface AssetTotalsSummary {
  activeCount: number;
  activeUnits: number;
  soldCount: number;
  disposedCount: number;
  totalPurchaseValue: number;
  totalCurrentValue: number;
  comparablePurchaseValue: number;
  comparableCurrentValue: number;
  avgAgeMonths: number | null;
  avgAgeLabel: string;
}

/**
 * Aggregate active-asset KPIs. Sold and disposed items are excluded from active totals
 * per MVP spec; avgAgeMonths averages only active items with a valid purchase_date.
 */
export function computeAssetTotals(assets: HomeAsset[], now: Date = new Date()): AssetTotalsSummary {
  let activeCount = 0;
  let activeUnits = 0;
  let soldCount = 0;
  let disposedCount = 0;
  let totalPurchaseValue = 0;
  let totalCurrentValue = 0;
  let comparablePurchaseValue = 0;
  let comparableCurrentValue = 0;
  let ageSum = 0;
  let ageCount = 0;

  for (const a of assets) {
    if (a.status === 'sold') {
      soldCount += 1;
      continue;
    }
    if (a.status === 'disposed') {
      disposedCount += 1;
      continue;
    }

    const qty = Math.max(1, Number(a.quantity) || 1);
    activeCount += 1;
    activeUnits += qty;

    if (a.purchase_price != null && Number.isFinite(a.purchase_price)) {
      totalPurchaseValue += qty * a.purchase_price;
    }
    if (a.current_value != null && Number.isFinite(a.current_value)) {
      totalCurrentValue += qty * a.current_value;
    }
    if (
      a.purchase_price != null &&
      a.current_value != null &&
      Number.isFinite(a.purchase_price) &&
      Number.isFinite(a.current_value)
    ) {
      comparablePurchaseValue += qty * a.purchase_price;
      comparableCurrentValue += qty * a.current_value;
    }

    const m = getAssetAgeMonths(a.purchase_date, now);
    if (m != null) {
      ageSum += m;
      ageCount += 1;
    }
  }

  const avgAgeMonths = ageCount > 0 ? ageSum / ageCount : null;
  return {
    activeCount,
    activeUnits,
    soldCount,
    disposedCount,
    totalPurchaseValue,
    totalCurrentValue,
    comparablePurchaseValue,
    comparableCurrentValue,
    avgAgeMonths,
    avgAgeLabel: formatMonthsAge(avgAgeMonths),
  };
}

/** Subtle value difference (current_value - purchase_price) * quantity when both values exist. */
export function getAssetValueDiff(asset: Pick<HomeAsset, 'quantity' | 'purchase_price' | 'current_value'>): {
  diff: number;
  pct: number | null;
} | null {
  if (
    asset.purchase_price == null ||
    asset.current_value == null ||
    !Number.isFinite(asset.purchase_price) ||
    !Number.isFinite(asset.current_value)
  ) {
    return null;
  }
  const qty = Math.max(1, Number(asset.quantity) || 1);
  const buyTotal = qty * asset.purchase_price;
  const curTotal = qty * asset.current_value;
  const diff = curTotal - buyTotal;
  const pct = buyTotal > 0 ? Math.round((diff / buyTotal) * 1000) / 10 : null;
  return { diff, pct };
}
