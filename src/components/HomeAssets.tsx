import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Package, Plus, Search, X, Pencil, Trash2, MapPin, Tag, Clock, Loader2,
} from 'lucide-react';
import { toast } from 'sonner';
import type { HomeAsset, AssetCondition, AssetStatus } from '../lib/home-assets';
import {
  HOME_ASSET_CATEGORIES,
  ASSET_CONDITION_LABELS,
  ASSET_STATUS_LABELS,
  formatAssetAge,
  getAssetAgeMonths,
  computeAssetTotals,
  getAssetValueDiff,
} from '../lib/home-assets';
import { createAssetApi, updateAssetApi, deleteAssetApi } from '../lib/api';
import { formatIdr, formatNumber, parseQuickAmount } from '../lib/utils';
import { useConfirm } from './ConfirmDialog';
import { useSortState } from '../hooks/useSortState';
import SortableHeader from './SortableHeader';
import EmptyState from './ui/empty-state';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

interface Props {
  initialAssets: HomeAsset[];
}

type SortPreset = 'default' | 'name' | 'age' | 'purchase' | 'current';

interface AssetFormState {
  name: string;
  category: string;
  customCategory: string;
  useCustomCategory: boolean;
  purchase_date: string;
  purchase_price: string;
  current_value: string;
  condition: AssetCondition;
  location: string;
  quantity: string;
  brand: string;
  notes: string;
  status: AssetStatus;
  sold_date: string;
  sold_price: string;
}

const CUSTOM_CAT_SENTINEL = '__custom__';

function parseAssetAmount(raw: string): { valid: boolean; value: number | null } {
  const trimmed = raw.trim();
  if (!trimmed) return { valid: true, value: null };
  if (/^0+([.,]0+)?$/.test(trimmed)) return { valid: true, value: 0 };
  const parsed = parseQuickAmount(trimmed);
  if (parsed === null || parsed < 0) return { valid: false, value: null };
  return { valid: true, value: parsed };
}

function conditionBadgeClass(c: AssetCondition): string {
  switch (c) {
    case 'baru':
      return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30';
    case 'baik':
      return 'bg-mint-500/15 text-mint-700 dark:text-mint-400 border-mint-500/30';
    case 'cukup':
      return 'bg-gold-500/15 text-gold-700 dark:text-gold-400 border-gold-500/30';
    case 'rusak':
      return 'bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/30';
  }
}

function statusBadgeClass(s: AssetStatus): string {
  switch (s) {
    case 'active':
      return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30';
    case 'sold':
      return 'bg-gold-500/15 text-gold-700 dark:text-gold-400 border-gold-500/30';
    case 'disposed':
      return 'bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-white/60 border-slate-300 dark:border-white/15';
  }
}

function buildInitialForm(asset: HomeAsset | null, knownCategories: string[]): AssetFormState {
  if (!asset) {
    return {
      name: '',
      category: 'Elektronik',
      customCategory: '',
      useCustomCategory: false,
      purchase_date: '',
      purchase_price: '',
      current_value: '',
      condition: 'baik',
      location: '',
      quantity: '1',
      brand: '',
      notes: '',
      status: 'active',
      sold_date: '',
      sold_price: '',
    };
  }
  const inKnown = knownCategories.includes(asset.category);
  return {
    name: asset.name,
    category: inKnown ? asset.category : CUSTOM_CAT_SENTINEL,
    customCategory: inKnown ? '' : asset.category,
    useCustomCategory: !inKnown,
    purchase_date: asset.purchase_date ?? '',
    purchase_price: asset.purchase_price != null ? String(asset.purchase_price) : '',
    current_value: asset.current_value != null ? String(asset.current_value) : '',
    condition: asset.condition ?? 'baik',
    location: asset.location ?? '',
    quantity: String(asset.quantity || 1),
    brand: asset.brand ?? '',
    notes: asset.notes ?? '',
    status: asset.status ?? 'active',
    sold_date: asset.sold_date ?? '',
    sold_price: asset.sold_price != null ? String(asset.sold_price) : '',
  };
}

export default function HomeAssets({ initialAssets }: Props) {
  const { confirm } = useConfirm();
  const [assets, setAssets] = useState<HomeAsset[]>(initialAssets);
  const [search, setSearch] = useState('');
  const [filterCategory, setFilterCategory] = useState('all');
  const [filterStatus, setFilterStatus] = useState<'all' | AssetStatus>('all');
  const [sortPreset, setSortPreset] = useState<SortPreset>('default');
  const { toggleSort, sortData, isSorted } = useSortState();

  const [modalOpen, setModalOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState<HomeAsset | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const categoryOptions = useMemo(() => {
    const set = new Set<string>(HOME_ASSET_CATEGORIES);
    for (const a of assets) {
      if (a.category?.trim()) set.add(a.category.trim());
    }
    return Array.from(set);
  }, [assets]);

  const totals = useMemo(() => computeAssetTotals(assets), [assets]);

  const summaryDiff = useMemo(() => {
    if (totals.comparablePurchaseValue <= 0 && totals.comparableCurrentValue <= 0) return null;
    if (totals.comparablePurchaseValue === 0) return null;
    const diff = totals.comparableCurrentValue - totals.comparablePurchaseValue;
    const pct = Math.round((diff / totals.comparablePurchaseValue) * 1000) / 10;
    return { diff, pct };
  }, [totals]);

  const filtered = useMemo(() => {
    let list = assets;
    if (filterCategory !== 'all') {
      list = list.filter((a) => a.category === filterCategory);
    }
    if (filterStatus !== 'all') {
      list = list.filter((a) => a.status === filterStatus);
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (a) =>
          a.name.toLowerCase().includes(q) ||
          a.category.toLowerCase().includes(q) ||
          (a.brand || '').toLowerCase().includes(q) ||
          (a.location || '').toLowerCase().includes(q) ||
          (a.notes || '').toLowerCase().includes(q),
      );
    }
    return list;
  }, [assets, filterCategory, filterStatus, search]);

  const getCellValue = useCallback((a: HomeAsset, key: string): string | number => {
    const qty = Math.max(1, a.quantity || 1);
    switch (key) {
      case 'name':
        return a.name.toLowerCase();
      case 'category':
        return a.category.toLowerCase();
      case 'age':
        return getAssetAgeMonths(a.purchase_date) ?? -1;
      case 'purchase':
        return a.purchase_price != null ? qty * a.purchase_price : -1;
      case 'current':
        return a.current_value != null ? qty * a.current_value : -1;
      case 'status':
        return a.status;
      default:
        return '';
    }
  }, []);

  const sortedAssets = useMemo(() => {
    const presetSorted = [...filtered];
    if (sortPreset === 'name') {
      presetSorted.sort((a, b) => a.name.localeCompare(b.name, 'id-ID'));
    } else if (sortPreset === 'age') {
      presetSorted.sort((a, b) => (getAssetAgeMonths(b.purchase_date) ?? -1) - (getAssetAgeMonths(a.purchase_date) ?? -1));
    } else if (sortPreset === 'purchase') {
      presetSorted.sort((a, b) => {
        const av = a.purchase_price != null ? (a.quantity || 1) * a.purchase_price : -1;
        const bv = b.purchase_price != null ? (b.quantity || 1) * b.purchase_price : -1;
        return bv - av;
      });
    } else if (sortPreset === 'current') {
      presetSorted.sort((a, b) => {
        const av = a.current_value != null ? (a.quantity || 1) * a.current_value : -1;
        const bv = b.current_value != null ? (b.quantity || 1) * b.current_value : -1;
        return bv - av;
      });
    }
    return sortData(presetSorted, getCellValue, (data) => data);
  }, [filtered, sortPreset, sortData, getCellValue]);

  const openAdd = () => {
    setEditingAsset(null);
    setModalOpen(true);
  };

  const openEdit = (asset: HomeAsset) => {
    setEditingAsset(asset);
    setModalOpen(true);
  };

  const handleDelete = async (asset: HomeAsset) => {
    const ok = await confirm({
      title: 'Hapus Aset Rumah',
      description: `Aset "${asset.name}" akan dihapus permanen dari inventaris. Lanjutkan?`,
      confirmLabel: 'Hapus',
      cancelLabel: 'Batal',
      variant: 'destructive',
    });
    if (!ok) return;
    setDeletingId(asset.id);
    try {
      await deleteAssetApi(asset.id);
      setAssets((prev) => prev.filter((a) => a.id !== asset.id));
      toast.success(`"${asset.name}" dihapus`);
    } catch (err: any) {
      toast.error(err?.message || 'Gagal menghapus aset');
    } finally {
      setDeletingId(null);
    }
  };

  const clearFilters = () => {
    setSearch('');
    setFilterCategory('all');
    setFilterStatus('all');
    setSortPreset('default');
  };

  const hasActiveFilter = search.trim() !== '' || filterCategory !== 'all' || filterStatus !== 'all';

  return (
    <div className="space-y-6">
      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="glass-card p-4 sm:p-5">
          <p className="text-xs uppercase tracking-wider text-slate-500 dark:text-white/50">Aset Aktif</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
            {totals.activeCount}
          </p>
          <p className="text-xs text-slate-500 dark:text-white/50 mt-1">
            {totals.activeUnits} unit
            {totals.soldCount > 0 ? ` · ${totals.soldCount} terjual` : ''}
          </p>
        </div>

        <div className="glass-card p-4 sm:p-5">
          <p className="text-xs uppercase tracking-wider text-slate-500 dark:text-white/50">Total Nilai Beli</p>
          <p className="text-lg sm:text-2xl font-bold text-slate-900 dark:text-white tabular-nums mt-1 break-words">
            {formatIdr(totals.totalPurchaseValue)}
          </p>
          <p className="text-xs text-slate-500 dark:text-white/50 mt-1">Aset aktif (qty × harga beli)</p>
        </div>

        <div className="glass-card p-4 sm:p-5">
          <p className="text-xs uppercase tracking-wider text-slate-500 dark:text-white/50">Total Nilai Sekarang</p>
          <p className="text-lg sm:text-2xl font-bold text-slate-900 dark:text-white tabular-nums mt-1 break-words">
            {formatIdr(totals.totalCurrentValue)}
          </p>
          <p className="text-xs mt-1">
            {summaryDiff ? (
              <span className={summaryDiff.diff >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}>
                {summaryDiff.diff >= 0 ? '+' : ''}
                {formatIdr(summaryDiff.diff)}
                {summaryDiff.pct != null ? ` (${summaryDiff.diff >= 0 ? '+' : ''}${summaryDiff.pct}%)` : ''}
              </span>
            ) : (
              <span className="text-slate-500 dark:text-white/50">Estimasi manual aktif</span>
            )}
          </p>
        </div>

        <div className="glass-card p-4 sm:p-5">
          <p className="text-xs uppercase tracking-wider text-slate-500 dark:text-white/50">Rata-rata Umur</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
            {totals.avgAgeLabel}
          </p>
          <p className="text-xs text-slate-500 dark:text-white/50 mt-1">Dari tanggal beli aset aktif</p>
        </div>
      </div>

      {/* Filter Toolbar + Table/Cards */}
      <div className="glass-card overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-white/[0.06] space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="relative flex-1 sm:max-w-sm">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 dark:text-white/50 pointer-events-none" />
              <Input
                aria-label="Cari aset rumah"
                placeholder="Cari nama, merek, lokasi, catatan..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9 min-h-[44px] sm:min-h-0 sm:h-9 text-base sm:text-sm"
              />
              {search && (
                <button
                  type="button"
                  aria-label="Hapus pencarian"
                  onClick={() => setSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 p-2 flex items-center justify-center text-slate-500 dark:text-white/50 hover:text-slate-800 dark:hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Select value={filterStatus} onValueChange={(v) => setFilterStatus(v as 'all' | AssetStatus)}>
                <SelectTrigger aria-label="Filter status aset" className="w-[130px] min-h-[44px] sm:min-h-0 sm:h-9">
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Semua Status</SelectItem>
                  <SelectItem value="active">Aktif</SelectItem>
                  <SelectItem value="sold">Terjual</SelectItem>
                  <SelectItem value="disposed">Dihapus</SelectItem>
                </SelectContent>
              </Select>

              <Select value={sortPreset} onValueChange={(v) => setSortPreset(v as SortPreset)}>
                <SelectTrigger aria-label="Urutkan aset" className="w-[155px] min-h-[44px] sm:min-h-0 sm:h-9">
                  <SelectValue placeholder="Urutkan" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="default">Urutan Default</SelectItem>
                  <SelectItem value="name">Nama (A-Z)</SelectItem>
                  <SelectItem value="age">Umur Terlama</SelectItem>
                  <SelectItem value="purchase">Nilai Beli</SelectItem>
                  <SelectItem value="current">Nilai Sekarang</SelectItem>
                </SelectContent>
              </Select>

              <Button
                type="button"
                onClick={openAdd}
                className="min-h-[44px] sm:min-h-0 sm:h-9 gap-1.5 ml-auto sm:ml-0"
              >
                <Plus className="w-4 h-4" />
                Tambah Aset
              </Button>
            </div>
          </div>

          {/* Category filter chips */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setFilterCategory('all')}
              aria-pressed={filterCategory === 'all'}
              className={`shrink-0 min-h-[36px] px-3 rounded-full text-xs font-medium border transition-colors ${
                filterCategory === 'all'
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-400'
                  : 'bg-slate-100 dark:bg-white/[0.04] border-slate-300 dark:border-white/[0.08] text-slate-600 dark:text-white/60 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Semua ({assets.length})
            </button>
            {categoryOptions.map((cat) => {
              const count = assets.filter((a) => a.category === cat).length;
              if (count === 0 && filterCategory !== cat) return null;
              const active = filterCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setFilterCategory(active ? 'all' : cat)}
                  aria-pressed={active}
                  className={`shrink-0 min-h-[36px] px-3 rounded-full text-xs font-medium border transition-colors ${
                    active
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-400'
                      : 'bg-slate-100 dark:bg-white/[0.04] border-slate-300 dark:border-white/[0.08] text-slate-600 dark:text-white/60 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {cat} ({count})
                </button>
              );
            })}
            {hasActiveFilter && (
              <button
                type="button"
                onClick={clearFilters}
                className="shrink-0 min-h-[36px] px-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        {/* Empty state */}
        {sortedAssets.length === 0 ? (
          <div className="py-12 px-4 text-center">
            <EmptyState
              icon={Package}
              message={
                assets.length === 0
                  ? 'Belum ada aset rumah yang dicatat. Tambahkan barang elektronik, furnitur, atau perlengkapan rumah pertama Anda.'
                  : 'Tidak ada aset yang cocok dengan filter saat ini.'
              }
              className="py-0"
            />
            <div className="mt-3">
              <Button
                type="button"
                variant="outline"
                onClick={assets.length === 0 ? openAdd : clearFilters}
                className="min-h-[44px] text-emerald-700 dark:text-emerald-400"
              >
                {assets.length === 0 ? 'Tambah Aset Pertama' : 'Reset Filter'}
              </Button>
            </div>
          </div>
        ) : (
          <>
            {/* Desktop Table (>=md) */}
            <div className="hidden md:block">
              <Table wrapperClassName="max-h-[70vh] overflow-y-auto" data-testid="home-assets-table">
                <TableHeader className="sticky top-0 z-10">
                  <TableRow className="bg-background hover:bg-background border-b border-slate-200 dark:border-white/[0.06]">
                    <SortableHeader sortKey="name" currentDirection={isSorted('name')} onSort={toggleSort}>Nama Aset</SortableHeader>
                    <SortableHeader sortKey="category" currentDirection={isSorted('category')} onSort={toggleSort}>Kategori</SortableHeader>
                    <TableHead>Kondisi</TableHead>
                    <SortableHeader sortKey="age" currentDirection={isSorted('age')} onSort={toggleSort}>Umur</SortableHeader>
                    <SortableHeader sortKey="purchase" currentDirection={isSorted('purchase')} onSort={toggleSort} className="text-right">Nilai Beli</SortableHeader>
                    <SortableHeader sortKey="current" currentDirection={isSorted('current')} onSort={toggleSort} className="text-right">Nilai Sekarang</SortableHeader>
                    <SortableHeader sortKey="status" currentDirection={isSorted('status')} onSort={toggleSort}>Status</SortableHeader>
                    <TableHead className="text-right">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sortedAssets.map((asset) => {
                    const qty = Math.max(1, asset.quantity || 1);
                    const buyTotal = asset.purchase_price != null ? qty * asset.purchase_price : null;
                    const curTotal = asset.current_value != null ? qty * asset.current_value : null;
                    const diffInfo = getAssetValueDiff(asset);
                    const ageLabel = formatAssetAge(asset.purchase_date);

                    return (
                      <TableRow
                        key={asset.id}
                        className={asset.status !== 'active' ? 'opacity-70' : undefined}
                      >
                        <TableCell className="align-top">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-medium text-slate-900 dark:text-white">{asset.name}</span>
                            {qty > 1 && (
                              <Badge variant="outline" className="text-[11px] px-1.5 py-0">
                                ×{qty}
                              </Badge>
                            )}
                          </div>
                          {(asset.brand || asset.location) && (
                            <p className="text-xs text-slate-500 dark:text-white/50 mt-0.5">
                              {[asset.brand, asset.location].filter(Boolean).join(' · ')}
                            </p>
                          )}
                          {asset.notes && (
                            <p className="text-xs text-slate-500 dark:text-white/50 mt-0.5 line-clamp-1">
                              {asset.notes}
                            </p>
                          )}
                        </TableCell>
                        <TableCell className="align-top">
                          <Badge variant="secondary" className="font-normal text-xs">
                            {asset.category}
                          </Badge>
                        </TableCell>
                        <TableCell className="align-top">
                          <Badge variant="outline" className={`text-xs ${conditionBadgeClass(asset.condition)}`}>
                            {ASSET_CONDITION_LABELS[asset.condition] || asset.condition}
                          </Badge>
                        </TableCell>
                        <TableCell className="align-top text-sm text-slate-700 dark:text-white/70 whitespace-nowrap">
                          {ageLabel}
                        </TableCell>
                        <TableCell className="align-top text-right tabular-nums whitespace-nowrap">
                          {buyTotal != null ? formatIdr(buyTotal) : <span className="text-muted-foreground">-</span>}
                        </TableCell>
                        <TableCell className="align-top text-right tabular-nums whitespace-nowrap">
                          {curTotal != null ? (
                            <div>
                              <span className="font-medium text-slate-900 dark:text-white">{formatIdr(curTotal)}</span>
                              {diffInfo && (
                                <p className={`text-[11px] ${diffInfo.diff >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                                  {diffInfo.diff >= 0 ? '+' : ''}
                                  {formatIdr(diffInfo.diff)}
                                  {diffInfo.pct != null ? ` (${diffInfo.diff >= 0 ? '+' : ''}${diffInfo.pct}%)` : ''}
                                </p>
                              )}
                            </div>
                          ) : (
                            <span className="text-muted-foreground">-</span>
                          )}
                        </TableCell>
                        <TableCell className="align-top">
                          <Badge variant="outline" className={`text-xs ${statusBadgeClass(asset.status)}`}>
                            {ASSET_STATUS_LABELS[asset.status] || asset.status}
                          </Badge>
                          {asset.status === 'sold' && asset.sold_price != null && (
                            <p className="text-[11px] text-slate-500 dark:text-white/50 mt-0.5 tabular-nums">
                              {formatIdr(asset.sold_price)}
                            </p>
                          )}
                        </TableCell>
                        <TableCell className="align-top text-right">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => openEdit(asset)}
                              className="h-8 px-2 text-xs text-mint-700 dark:text-mint-400"
                            >
                              <Pencil className="w-3.5 h-3.5 mr-1" />
                              Edit
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={deletingId === asset.id}
                              onClick={() => handleDelete(asset)}
                              className="h-8 px-2 text-xs text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300"
                            >
                              <Trash2 className="w-3.5 h-3.5 mr-1" />
                              {deletingId === asset.id ? '…' : 'Hapus'}
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            {/* Mobile Card List (<md) */}
            <div className="md:hidden divide-y divide-slate-200 dark:divide-white/[0.05]">
              {sortedAssets.map((asset) => {
                const qty = Math.max(1, asset.quantity || 1);
                const buyTotal = asset.purchase_price != null ? qty * asset.purchase_price : null;
                const curTotal = asset.current_value != null ? qty * asset.current_value : null;
                const diffInfo = getAssetValueDiff(asset);
                const ageLabel = formatAssetAge(asset.purchase_date);

                return (
                  <div
                    key={asset.id}
                    className={`p-4 space-y-2.5 ${asset.status !== 'active' ? 'opacity-75' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="font-semibold text-slate-900 dark:text-white break-words">{asset.name}</p>
                          {qty > 1 && (
                            <Badge variant="outline" className="text-[11px] px-1.5 py-0">
                              ×{qty}
                            </Badge>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1 text-xs text-slate-500 dark:text-white/50">
                          <span className="inline-flex items-center gap-1">
                            <Tag className="w-3 h-3" aria-hidden="true" />
                            {asset.category}
                          </span>
                          {asset.location && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="w-3 h-3" aria-hidden="true" />
                              {asset.location}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" aria-hidden="true" />
                            {ageLabel}
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <Badge variant="outline" className={`text-[11px] ${conditionBadgeClass(asset.condition)}`}>
                          {ASSET_CONDITION_LABELS[asset.condition] || asset.condition}
                        </Badge>
                        {asset.status !== 'active' && (
                          <Badge variant="outline" className={`text-[11px] ${statusBadgeClass(asset.status)}`}>
                            {ASSET_STATUS_LABELS[asset.status] || asset.status}
                          </Badge>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs pt-1">
                      <div>
                        <span className="text-slate-500 dark:text-white/50 block">Nilai Beli</span>
                        <span className="font-medium text-slate-800 dark:text-white/80 tabular-nums">
                          {buyTotal != null ? formatIdr(buyTotal) : '-'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-white/50 block">Nilai Sekarang</span>
                        <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
                          {curTotal != null ? formatIdr(curTotal) : '-'}
                        </span>
                        {diffInfo && (
                          <span className={`block text-[11px] tabular-nums ${diffInfo.diff >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                            {diffInfo.diff >= 0 ? '+' : ''}
                            {formatIdr(diffInfo.diff)}
                            {diffInfo.pct != null ? ` (${diffInfo.diff >= 0 ? '+' : ''}${diffInfo.pct}%)` : ''}
                          </span>
                        )}
                      </div>
                    </div>

                    {asset.status === 'sold' && (asset.sold_price != null || asset.sold_date) && (
                      <p className="text-xs text-gold-700 dark:text-gold-400">
                        Terjual{asset.sold_date ? ` ${asset.sold_date}` : ''}
                        {asset.sold_price != null ? ` · ${formatIdr(asset.sold_price)}` : ''}
                      </p>
                    )}

                    {(asset.brand || asset.notes) && (
                      <p className="text-xs text-slate-500 dark:text-white/50">
                        {[asset.brand ? `Merek: ${asset.brand}` : '', asset.notes || ''].filter(Boolean).join(' · ')}
                      </p>
                    )}

                    <div className="flex items-center gap-2 pt-1">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => openEdit(asset)}
                        className="flex-1 min-h-[44px] text-xs text-mint-700 dark:text-mint-400"
                      >
                        <Pencil className="w-3.5 h-3.5 mr-1.5" />
                        Edit
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={deletingId === asset.id}
                        onClick={() => handleDelete(asset)}
                        className="flex-1 min-h-[44px] text-xs text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300"
                      >
                        <Trash2 className="w-3.5 h-3.5 mr-1.5" />
                        {deletingId === asset.id ? 'Menghapus…' : 'Hapus'}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Quick-Add / Edit Modal */}
      <AssetFormDialog
        open={modalOpen}
        asset={editingAsset}
        categories={categoryOptions}
        onOpenChange={(v) => {
          setModalOpen(v);
          if (!v) setEditingAsset(null);
        }}
        onSaved={(saved, isEdit) => {
          setAssets((prev) =>
            isEdit ? prev.map((a) => (a.id === saved.id ? saved : a)) : [saved, ...prev],
          );
        }}
      />
    </div>
  );
}

interface AssetFormDialogProps {
  open: boolean;
  asset: HomeAsset | null;
  categories: string[];
  onOpenChange: (open: boolean) => void;
  onSaved: (saved: HomeAsset, isEdit: boolean) => void;
}

function AssetFormDialog({ open, asset, categories, onOpenChange, onSaved }: AssetFormDialogProps) {
  const isEdit = Boolean(asset);
  const [form, setForm] = useState<AssetFormState>(() => buildInitialForm(asset, categories));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setForm(buildInitialForm(asset, categories));
      setError('');
      setSaving(false);
    }
  }, [open, asset, categories]);

  const purchaseParsed = useMemo(() => parseAssetAmount(form.purchase_price), [form.purchase_price]);
  const currentParsed = useMemo(() => parseAssetAmount(form.current_value), [form.current_value]);
  const soldParsed = useMemo(() => parseAssetAmount(form.sold_price), [form.sold_price]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const trimmedName = form.name.trim();
    if (!trimmedName) {
      setError('Nama aset wajib diisi');
      return;
    }

    const resolvedCategory = form.useCustomCategory
      ? form.customCategory.trim()
      : form.category.trim();
    if (!resolvedCategory || resolvedCategory === CUSTOM_CAT_SENTINEL) {
      setError('Kategori aset wajib diisi');
      return;
    }

    const qtyNum = Number(form.quantity.trim() || '1');
    if (!Number.isInteger(qtyNum) || qtyNum < 1) {
      setError('Jumlah harus bilangan bulat minimal 1');
      return;
    }

    if (!purchaseParsed.valid) {
      setError('Harga beli tidak valid (contoh: 2500000 atau 2.5jt)');
      return;
    }
    if (!currentParsed.valid) {
      setError('Nilai sekarang tidak valid (contoh: 1800000 atau 1.8jt)');
      return;
    }
    if (!soldParsed.valid) {
      setError('Harga jual tidak valid');
      return;
    }

    const payload: Record<string, unknown> = {
      name: trimmedName,
      category: resolvedCategory,
      purchase_date: form.purchase_date.trim() || null,
      purchase_price: purchaseParsed.value,
      current_value: currentParsed.value,
      condition: form.condition,
      location: form.location.trim() || null,
      quantity: qtyNum,
      brand: form.brand.trim() || null,
      notes: form.notes.trim() || null,
      status: form.status,
      sold_date: form.status === 'sold' ? (form.sold_date.trim() || null) : null,
      sold_price: form.status === 'sold' ? soldParsed.value : null,
    };

    setError('');
    setSaving(true);
    try {
      const saved = isEdit && asset
        ? await updateAssetApi(asset.id, payload)
        : await createAssetApi(payload);
      onSaved(saved, isEdit);
      toast.success(isEdit ? `"${saved.name}" diperbarui` : `"${saved.name}" ditambahkan`);
      onOpenChange(false);
    } catch (err: any) {
      const msg = err?.message || 'Gagal menyimpan aset';
      setError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const fieldCls = 'min-h-[44px] text-base sm:min-h-0 sm:h-9 sm:text-sm';
  const selectCls =
    'flex min-h-[44px] sm:min-h-0 sm:h-9 w-full rounded-md border border-input bg-background text-foreground px-3 py-1 text-base sm:text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring';

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!saving) onOpenChange(v); }}>
      <DialogContent
        className="
          sm:max-w-[520px] p-0 gap-0 flex flex-col overflow-hidden max-h-[90vh]
          max-md:top-auto max-md:bottom-0 max-md:left-0 max-md:-translate-x-0 max-md:-translate-y-0
          max-md:w-full max-md:max-w-full max-md:rounded-b-none max-md:rounded-t-2xl
          max-md:max-h-[90dvh] max-md:border-x-0 max-md:border-b-0
        "
      >
        <div className="hidden max-md:flex shrink-0 justify-center pt-2.5 pb-1" aria-hidden="true">
          <span className="w-9 h-1 rounded-full bg-slate-300 dark:bg-white/20" />
        </div>

        <DialogHeader className="px-5 pt-4 sm:pt-5 pb-3 pr-12 shrink-0 text-left">
          <DialogTitle>{isEdit ? 'Edit Aset Rumah' : 'Tambah Aset Rumah'}</DialogTitle>
          <DialogDescription className="sr-only">
            Catat atau perbarui detail barang fisik rumah tangga
          </DialogDescription>
        </DialogHeader>

        <form
          id="home-asset-form"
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

          <div className="grid gap-1.5">
            <Label htmlFor="asset-name" className="text-xs text-muted-foreground">Nama Barang *</Label>
            <Input
              id="asset-name"
              type="text"
              value={form.name}
              onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
              placeholder="e.g. TV OLED 55 inch"
              className={fieldCls}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="asset-category" className="text-xs text-muted-foreground">Kategori *</Label>
              <select
                id="asset-category"
                value={form.useCustomCategory ? CUSTOM_CAT_SENTINEL : form.category}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === CUSTOM_CAT_SENTINEL) {
                    setForm((p) => ({ ...p, category: CUSTOM_CAT_SENTINEL, useCustomCategory: true }));
                  } else {
                    setForm((p) => ({ ...p, category: v, useCustomCategory: false }));
                  }
                }}
                className={selectCls}
              >
                {categories.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
                <option value={CUSTOM_CAT_SENTINEL}>+ Kategori Kustom...</option>
              </select>
              {form.useCustomCategory && (
                <Input
                  aria-label="Nama kategori kustom"
                  type="text"
                  value={form.customCategory}
                  onChange={(e) => setForm((p) => ({ ...p, customCategory: e.target.value }))}
                  placeholder="Ketik kategori baru"
                  className={fieldCls}
                />
              )}
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="asset-condition" className="text-xs text-muted-foreground">Kondisi</Label>
              <select
                id="asset-condition"
                value={form.condition}
                onChange={(e) => setForm((p) => ({ ...p, condition: e.target.value as AssetCondition }))}
                className={selectCls}
              >
                <option value="baru">Baru</option>
                <option value="baik">Baik</option>
                <option value="cukup">Cukup</option>
                <option value="rusak">Rusak</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="asset-purchase-price" className="text-xs text-muted-foreground">Harga Beli (IDR)</Label>
              <Input
                id="asset-purchase-price"
                type="text"
                inputMode="decimal"
                value={form.purchase_price}
                onChange={(e) => setForm((p) => ({ ...p, purchase_price: e.target.value }))}
                placeholder="0 · contoh 3.5jt"
                className={fieldCls}
              />
              {purchaseParsed.valid && purchaseParsed.value != null && (
                <p className="text-xs font-medium text-mint-700 dark:text-mint-400">
                  Rp{formatNumber(purchaseParsed.value)}
                </p>
              )}
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="asset-current-value" className="text-xs text-muted-foreground">Nilai Sekarang (IDR)</Label>
              <Input
                id="asset-current-value"
                type="text"
                inputMode="decimal"
                value={form.current_value}
                onChange={(e) => setForm((p) => ({ ...p, current_value: e.target.value }))}
                placeholder="Opsional · taksiran manual"
                className={fieldCls}
              />
              {currentParsed.valid && currentParsed.value != null && (
                <p className="text-xs font-medium text-mint-700 dark:text-mint-400">
                  Rp{formatNumber(currentParsed.value)}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="asset-purchase-date" className="text-xs text-muted-foreground">Tanggal Beli</Label>
              <Input
                id="asset-purchase-date"
                type="date"
                value={form.purchase_date}
                onChange={(e) => setForm((p) => ({ ...p, purchase_date: e.target.value }))}
                className={fieldCls}
              />
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="asset-quantity" className="text-xs text-muted-foreground">Jumlah (Unit)</Label>
              <Input
                id="asset-quantity"
                type="text"
                inputMode="decimal"
                value={form.quantity}
                onChange={(e) => setForm((p) => ({ ...p, quantity: e.target.value }))}
                className={fieldCls}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="asset-location" className="text-xs text-muted-foreground">Lokasi / Ruangan</Label>
              <Input
                id="asset-location"
                type="text"
                value={form.location}
                onChange={(e) => setForm((p) => ({ ...p, location: e.target.value }))}
                placeholder="e.g. Kamar Utama"
                className={fieldCls}
              />
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="asset-brand" className="text-xs text-muted-foreground">Merek / Brand</Label>
              <Input
                id="asset-brand"
                type="text"
                value={form.brand}
                onChange={(e) => setForm((p) => ({ ...p, brand: e.target.value }))}
                placeholder="e.g. LG, IKEA"
                className={fieldCls}
              />
            </div>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="asset-status" className="text-xs text-muted-foreground">Status</Label>
            <select
              id="asset-status"
              value={form.status}
              onChange={(e) => setForm((p) => ({ ...p, status: e.target.value as AssetStatus }))}
              className={selectCls}
            >
              <option value="active">Aktif</option>
              <option value="sold">Terjual</option>
              <option value="disposed">Dihapus / Tidak Dipakai</option>
            </select>
          </div>

          {form.status === 'sold' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg border border-gold-500/30 bg-gold-500/5">
              <div className="grid gap-1.5">
                <Label htmlFor="asset-sold-date" className="text-xs text-muted-foreground">Tanggal Terjual</Label>
                <Input
                  id="asset-sold-date"
                  type="date"
                  value={form.sold_date}
                  onChange={(e) => setForm((p) => ({ ...p, sold_date: e.target.value }))}
                  className={fieldCls}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="asset-sold-price" className="text-xs text-muted-foreground">Harga Jual (IDR)</Label>
                <Input
                  id="asset-sold-price"
                  type="text"
                  inputMode="decimal"
                  value={form.sold_price}
                  onChange={(e) => setForm((p) => ({ ...p, sold_price: e.target.value }))}
                  placeholder="0 · contoh 1.5jt"
                  className={fieldCls}
                />
              </div>
            </div>
          )}

          <div className="grid gap-1.5">
            <Label htmlFor="asset-notes" className="text-xs text-muted-foreground">Catatan</Label>
            <Input
              id="asset-notes"
              type="text"
              value={form.notes}
              onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
              placeholder="Garansi, nomor seri, atau keterangan lain"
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
            disabled={saving}
            onClick={() => onOpenChange(false)}
            className="min-h-[44px] sm:min-h-0 flex-1 sm:flex-none"
          >
            Batal
          </Button>
          <Button
            type="submit"
            form="home-asset-form"
            disabled={saving}
            className="min-h-[44px] sm:min-h-0 flex-1 sm:flex-none"
          >
            {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
            {saving ? 'Menyimpan…' : isEdit ? 'Simpan' : 'Tambah'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
