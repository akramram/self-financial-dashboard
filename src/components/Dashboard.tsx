import React, { useState, useMemo, useEffect, useCallback } from 'react';
import type { Transaction, NetworthRecord, MonthlySummary, Category, RecurringTransaction } from '../lib/data';
import { formatIdr, getActivePeriod } from '../lib/utils';
import { latestLiveSummary } from '../lib/period-days';
import { updateTransactionApi, deleteTransactionApi, toggleTransactionDoneApi, repeatTransactionApi, fetchCategories, fetchRecurringTransactions, fetchTransactions } from '../lib/api';
import { showDeleteUndoToast } from '../lib/undo';
import { onDataChanged, notifyDataChanged } from '../lib/dataSync';
import '../lib/chartConfig';

import { LazyMotion, domAnimation } from 'motion/react';

import GlassCard from './ui/glass-card';
import StatCard from './ui/stat-card';
import AnimatedCounter from './ui/animated-counter';
import InView from './ui/in-view';
import Sparkline from './Sparkline';

import { DollarSign, Wallet, BarChart3, TrendingUp, TrendingDown, Scale, Shield, Bell, Plus, X, AlertTriangle, Search, ChevronRight, CalendarClock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { useConfirm } from './ConfirmDialog';
import { useSortState } from '../hooks/useSortState';
import SortableHeader from './SortableHeader';
import EditTransactionDialog from './EditTransactionDialog';
import MonthKickoffModal from './MonthKickoffModal';
import PeriodProgressRing from './ui/period-progress-ring';
import { toast } from 'sonner';

import SpendingPulse from './SpendingPulse';
import CategoryBudgets from './CategoryBudgets';
import FinancialInsights from './FinancialInsights';
import AlertsPanel from './AlertsPanel';
import OutcomeChart from './OutcomeChart';
import NetworthChart from './NetworthChart';
import CategoryChart from './CategoryChart';
import CategoryTrendChart from './CategoryTrendChart';
import SavingsRateChart from './SavingsRateChart';
import OutcomeBarChart from './OutcomeBarChart';
import PeriodVsAverage from './PeriodVsAverage';
import PeriodPaceCompare from './PeriodPaceCompare';
import DailyBudgetIndicator from './DailyBudgetIndicator';
import SafeToSpend from './SafeToSpend';
import TopMerchantsMini from './TopMerchantsMini';
import UpcomingBills from './UpcomingBills';
import GoalsSnapshot from './GoalsSnapshot';
import TransactionDetailSheet from './TransactionDetailSheet';
import ConvertToInstallmentModal from './ConvertToInstallmentModal';
import SplitTransactionDialog from './SplitTransactionDialog';
import NetworthNudge from './NetworthNudge';
import HealthChip from './HealthChip';
import KseiCard, { type KseiCardData } from './KseiCard';
import SectionNavRail from './SectionNavRail';
import QuickAddTransactionModal from './QuickAddTransactionModal';
import ShareSummaryButton from './ShareSummaryButton';
import PeriodClosingCard from './PeriodClosingCard';

function parseCreatedTime(tx: Transaction): Date {
  if (tx.created_time) {
    const d = new Date(tx.created_time);
    if (!isNaN(d.getTime())) return d;
  }
  return new Date(tx.date);
}

function MiniSparkline({ data, color }: { data: number[]; color: string }) {
  const max = Math.max(...data, 1);
  const min = Math.min(...data, 0);
  const range = max - min || 1;
  const h = 28; const w = 64;
  const points = data.map((v, i) => ({ x: (i / (data.length - 1)) * w, y: h - ((v - min) / range) * (h - 4) - 2 }));
  const d = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="shrink-0">
      <path d={d} fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" opacity={0.6} />
      <circle cx={points[points.length - 1].x} cy={points[points.length - 1].y} r="2" fill={color} />
    </svg>
  );
}

interface Props {
  transactions: Transaction[];
  networth: NetworthRecord[];
  summaries: MonthlySummary[];
}

// Dashboard sections in scroll order — drives SectionNavRail (sticky chips + scroll-spy)
const SECTIONS = [
  { id: 'pulse', label: 'Pulse' },
  { id: 'ksei', label: 'Assets' },
  { id: 'flow', label: 'Flow' },
  { id: 'act', label: 'Act' },
  { id: 'insights', label: 'Insights' },
  { id: 'feed', label: 'Feed' },
  { id: 'charts', label: 'Charts' },
];

export default function Dashboard({ transactions: txProps, networth: nwProps, summaries: sumProps }: Props) {
  const { confirm: confirmAction } = useConfirm();
  const activePeriod = useMemo(() => { const { month, year } = getActivePeriod(); return `${month} ${year}`; }, []);

  // ── State ─────────────────────────────────────────────────────
  // Local state (mirrors props, updated optimistically on mutations + live-synced)
  const [localTransactions, setLocalTransactions] = useState<Transaction[]>(txProps);
  const [networth, setNetworth] = useState<NetworthRecord[]>(nwProps);
  const [summaries, setSummaries] = useState<MonthlySummary[]>(sumProps);
  const [filterPeriodId, setFilterPeriodId] = useState<number | null>(null);
  const [filterAllTime, setFilterAllTime] = useState(true);
  const [txPage, setTxPage] = useState(1); const txPerPage = 10;
  const [categories, setCategories] = useState<Category[]>([]);
  const [recurringTitles, setRecurringTitles] = useState<string[]>([]);
  const [recurringAll, setRecurringAll] = useState<RecurringTransaction[]>([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editForm, setEditForm] = useState<Partial<Transaction>>({});
  const [showAlerts, setShowAlerts] = useState(false);
  const [feedSearch, setFeedSearch] = useState('');
  const [kickoffBanner, setKickoffBanner] = useState<{ show: boolean; currentMonth: string; nextMonth: string; recurringCount: number } | null>(null);
  const [kickoffOpen, setKickoffOpen] = useState(false);
  const [runwayData, setRunwayData] = useState<{ runway_months: number; status: string; tips?: string[] } | null>(null);
  const [healthData, setHealthData] = useState<{ overall: number; grade: string; gradeColor: string; trend?: string; prevScore?: number | null } | null>(null);
  const [kseiData, setKseiData] = useState<KseiCardData | null>(null);
  const [detailTx, setDetailTx] = useState<Transaction | null>(null);
  const [splitTx, setSplitTx] = useState<Transaction | null>(null);
  const [installmentTx, setInstallmentTx] = useState<Transaction | null>(null);
  const [quickAddOpen, setQuickAddOpen] = useState(false);

  // ── Derived ───────────────────────────────────────────────────
  const periodOptions = useMemo(() => {
    const seen = new Set<number>();
    return summaries.filter(s => { if (seen.has(s.period_id)) return false; seen.add(s.period_id); return true; }).map(s => ({ id: s.period_id, month: s.month })).reverse();
  }, [summaries]);

  const isAllTime = filterAllTime;
  const activeSummary = useMemo(() => {
    if (isAllTime) return latestLiveSummary(summaries);
    return summaries.find(s => s.period_id === filterPeriodId) ?? latestLiveSummary(summaries);
  }, [filterPeriodId, summaries, isAllTime]);

  const filteredSummaries = useMemo(() => isAllTime ? summaries : summaries.filter(s => s.period_id === filterPeriodId), [filterPeriodId, summaries, isAllTime]);
  const filteredNetworth = useMemo(() => isAllTime ? networth : networth.filter(n => n.period_id === filterPeriodId), [filterPeriodId, networth, isAllTime]);
  const filteredTransactions = useMemo(() => {
    if (!activeSummary) return [];
    if (isAllTime) return localTransactions.filter(t => t.period_id === activeSummary.period_id);
    return localTransactions.filter(t => t.period_id === filterPeriodId);
  }, [filterPeriodId, localTransactions, activeSummary, isAllTime]);

  const categoryMap = useMemo(() => { const map: Record<string, Category> = {}; categories.forEach(c => { map[c.name] = c; }); return map; }, [categories]);

  // ── Computed glance data ─────────────────────────────────────
  const glance = useMemo(() => {
    if (!activeSummary) return null;
    const sorted = [...summaries].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    const idx = sorted.findIndex(s => s.month === activeSummary.month);
    const prev = idx > 0 ? sorted[idx - 1] : null;
    const income = activeSummary.income ?? 0;
    const spending = activeSummary.outcome?.total ?? 0;
    const prevIncome = prev?.income ?? 0;
    const prevSpending = prev?.outcome?.total ?? 0;
    const balance = income - spending;
    const prevBalance = prevIncome - prevSpending;
    const nwSorted = [...networth].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    const nwCurrent = nwSorted.find(n => n.month === activeSummary.month) ?? nwSorted[nwSorted.length - 1];
    const nwPrevIdx = nwSorted.findIndex(n => n.month === activeSummary.month);
    const nwPrev = nwPrevIdx > 0 ? nwSorted[nwPrevIdx - 1] : null;
    const nw = nwCurrent?.total ?? 0;
    const prevNw = nwPrev?.total ?? 0;
    const unpaidTransactions = filteredTransactions.filter(t => !t.done && (t.type === 'cash' || t.type === 'credit_payment'));
    const unpaidTotal = unpaidTransactions.reduce((s, t) => s + t.amount, 0);
    const unpaidCount = unpaidTransactions.length;
    const projectedBalance = balance - unpaidTotal;
    return { income, spending, balance, prevBalance, prevIncome, prevSpending, nw, prevNw, unpaidTotal, unpaidCount, projectedBalance, last6Income: sorted.slice(-6).map(s => s.income ?? 0), last6Spending: sorted.slice(-6).map(s => s.outcome?.total ?? 0), last6Nw: nwSorted.slice(-6).map(n => n.total ?? 0) };
  }, [activeSummary, summaries, networth, filteredTransactions]);

  // Canonical spend envelope for the ACTIVE period — identical to
  // /api/safe-to-spend `total_spent` and summary.outcome.total: done cash +
  // done credit_payment. A credit_expense is settled by next period's
  // credit_payment, so counting it here too counted the same rupiah twice and
  // pushed Today's Budget to "IDR 0 remaining" while Safe to Spend (same
  // income, same period) still showed a healthy daily allowance.
  // Keyed on the active period, not the feed filter: the allowance card is
  // always about the period we are in.
  const activePeriodSpent = useMemo(() => {
    const pid = activeSummary?.period_id;
    if (pid != null && localTransactions.length > 0) {
      return localTransactions
        .filter(t => t.period_id === pid && Boolean(t.done) && (t.type === 'cash' || t.type === 'credit_payment'))
        .reduce((s, t) => s + t.amount, 0);
    }
    return activeSummary?.outcome?.total ?? 0;
  }, [localTransactions, activeSummary]);

  // ── Effects ───────────────────────────────────────────────────
  useEffect(() => { fetchCategories().then(setCategories).catch(() => {}); fetchRecurringTransactions().then(r => { setRecurringTitles(r.filter(rx => rx.active).map(rx => rx.title)); setRecurringAll(r); }).catch(() => {}); fetch('/api/runway').then(r => r.json()).then(d => setRunwayData(d)).catch(() => {}); fetch('/api/health').then(r => r.json()).then(d => setHealthData(d)).catch(() => {}); fetch('/api/ksei').then(async r => { const d = await r.json().catch(() => null); if (d) setKseiData(d); }).catch(() => {}); }, []);

  // Live data sync: refetch server truth when another component mutates data
  // (quick add dialog, command palette, other widgets)
  // Includes categories: server auto-registers new categories on insert (ensureCategory).
  useEffect(() => onDataChanged(() => {
    fetchTransactions().then(setLocalTransactions).catch(() => {});
    fetchCategories().then(setCategories).catch(() => {});
    fetch('/api/summary').then(r => r.json()).then(setSummaries).catch(() => {});
    fetch('/api/networth').then(r => r.json()).then(setNetworth).catch(() => {});
    fetch('/api/runway').then(r => r.json()).then(d => setRunwayData(d)).catch(() => {});
    fetch('/api/health').then(r => r.json()).then(d => setHealthData(d)).catch(() => {});
    fetch('/api/ksei').then(async r => { const d = await r.json().catch(() => null); if (d) setKseiData(d); }).catch(() => {});
  }), []);
  useEffect(() => { const today = new Date(); if (today.getDate() < 21) return; const latest = summaries[summaries.length - 1]; if (!latest) return; const latestDate = new Date(latest.month + ' 1'); const nextDate = new Date(latestDate); nextDate.setMonth(nextDate.getMonth() + 1); const nextMonthStr = nextDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }); fetch('/api/kickoff').then(res => res.json()).then((status: any) => { if (status.hasNextMonth) { setKickoffBanner(null); return; } fetchRecurringTransactions().then(recurring => { setKickoffBanner({ show: true, currentMonth: latest.month, nextMonth: status.nextMonth || nextMonthStr, recurringCount: recurring.filter(r => r.active).length }); }).catch(() => {}); }).catch(() => {}); }, [summaries]);

  // ── URL state (hydration-safe: defaults match SSR, real values set post-mount) ──
  // Pattern from PR #200: reading window.location during render causes React #418.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const p = params.get('period');
    if (p && p !== 'all' && /^\d+$/.test(p)) {
      setFilterPeriodId(parseInt(p, 10));
      setFilterAllTime(false);
    }
    const q = params.get('q');
    if (q) setFeedSearch(q);
  }, []);

  // Sync filter + search back to URL — shareable/bookmarkable, survives refresh.
  useEffect(() => {
    const params = new URLSearchParams();
    if (!filterAllTime && filterPeriodId != null) params.set('period', String(filterPeriodId));
    if (feedSearch.trim()) params.set('q', feedSearch.trim());
    const qs = params.toString();
    window.history.replaceState({}, '', qs ? `${window.location.pathname}?${qs}` : window.location.pathname);
  }, [filterPeriodId, filterAllTime, feedSearch]);

  // ── Keyboard shortcut: / to focus feed search ────────────────
  const feedSearchRef = React.useRef<HTMLInputElement>(null);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName) && !(e.target as HTMLElement)?.closest('[contenteditable]')) {
        e.preventDefault();
        feedSearchRef.current?.focus();
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, []);

  // ── Sort + pagination ────────────────────────────────────────
  const { toggleSort, sortData, isSorted } = useSortState();
  const getTxCellValue = useCallback((t: Transaction, key: string): string | number => { switch (key) { case 'paid': return t.done ? 1 : 0; case 'title': return t.title; case 'category': return t.category; case 'date': return new Date(t.created_time || t.date).getTime(); case 'amount': return t.amount; case 'type': return t.type; default: return ''; } }, []);
  const sortedTransactions = useMemo(() => sortData(filteredTransactions, getTxCellValue, data => [...data].sort((a, b) => parseCreatedTime(b).getTime() - parseCreatedTime(a).getTime())), [filteredTransactions, sortData, getTxCellValue]);
  const searchedTransactions = useMemo(() => {
    if (!feedSearch.trim()) return sortedTransactions;
    const q = feedSearch.toLowerCase().trim();
    return sortedTransactions.filter(t =>
      t.title.toLowerCase().includes(q) ||
      t.category.toLowerCase().includes(q) ||
      t.type.toLowerCase().includes(q)
    );
  }, [sortedTransactions, feedSearch]);
  const totalTxPages = Math.max(1, Math.ceil(searchedTransactions.length / txPerPage));
  const pagedTransactions = searchedTransactions.slice((txPage - 1) * txPerPage, txPage * txPerPage);
  const goToPage = (page: number) => setTxPage(Math.max(1, Math.min(totalTxPages, page)));

  // ── Edit handlers ────────────────────────────────────────────
  const startEdit = (row: Transaction) => { setEditingId(row.id); setEditForm({ ...row }); };
  const cancelEdit = () => { setEditingId(null); setEditForm({}); };
  const saveEdit = async () => {
    if (!editForm.id) return;
    const original = localTransactions.find(t => t.id === editForm.id);
    if (!original) return;
    const updates = { ...original, ...(editForm as Transaction) };
    const { month: _ignoredMonth, ...payload } = updates as any;
    try {
      await updateTransactionApi(editForm.id, payload);
      setLocalTransactions(prev => prev.map(t => t.id === editForm.id ? updates : t));
      setEditingId(null);
      setEditForm({});
      toast.success('Transaction updated');
      notifyDataChanged('transactions');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update transaction');
    }
  };
  const handleChange = (field: keyof Transaction, value: string | number | boolean) => setEditForm(prev => ({ ...prev, [field]: value }));
  const openCategoryDialog = (cat: string) => { setSelectedCategory(cat); setDialogOpen(true); };

  return (
    <LazyMotion features={domAnimation}>
      <div className="space-y-5">
        <SectionNavRail sections={SECTIONS} />

        {/* ═══════════ SECTION 1: PULSE - "Gimana kondisi sekarang?" ═══════════ */}
        <InView as="section" y={16} blur={6} data-section="pulse">
          {/* Period filter pill */}
          <div className="flex items-center justify-between mb-3">
            <p className="text-xs uppercase tracking-wider text-slate-500 dark:text-white/50">Pulse</p>
            <div className="flex items-center gap-2">
              <ShareSummaryButton summary={activeSummary} />
              <Select value={filterPeriodId?.toString() ?? "all"} onValueChange={v => { setFilterAllTime(v === "all"); setFilterPeriodId(v === "all" ? null : parseInt(v)); setTxPage(1); }}>
              <SelectTrigger className="w-[150px] min-h-[44px] text-xs bg-slate-100 dark:bg-white/[0.05] border-slate-300 dark:border-white/[0.08] text-slate-600 dark:text-white/60">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All-time</SelectItem>
                {periodOptions.map(p => <SelectItem key={p.id} value={p.id.toString()}>{p.month}</SelectItem>)}
              </SelectContent>
              </Select>
            </div>
          </div>

          {/* Balance Hero */}
          {glance && (() => {
            const spendPct = glance.income > 0 ? Math.min(Math.round((glance.spending / glance.income) * 100), 100) : 0;
            const savingsPct = 100 - spendPct;
            const barColor = spendPct >= 100 ? '#ef4444' : spendPct >= 80 ? '#f59e0b' : '#34d399';
            return (
            <GlassCard variant="hero" className="p-6 mb-4">
              <div className="relative flex items-start justify-between">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-slate-500 dark:text-white/50 mb-1">Available Balance</p>
                  <AnimatedCounter value={glance.balance} formatFn={formatIdr} className="text-4xl font-bold text-slate-900 dark:text-white tracking-tight" />
                  {glance.unpaidCount > 0 && (
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-1.5 text-xs">
                      <span className="text-slate-500 dark:text-white/50">Est. after unpaid:</span>
                      <span className={`font-semibold ${glance.projectedBalance >= 0 ? 'text-slate-700 dark:text-white/90' : 'text-rose-600 dark:text-coral-400'}`}>
                        {formatIdr(glance.projectedBalance)}
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-white/50">
                        ({glance.unpaidCount} unpaid • -{formatIdr(glance.unpaidTotal)})
                      </span>
                    </div>
                  )}
                  <div className="flex items-center gap-3 mt-3">
                    {glance.prevBalance !== 0 && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold" style={{ backgroundColor: 'rgba(52,211,153,0.12)', color: '#34d399' }}>
                        {glance.balance >= glance.prevBalance ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                        {glance.balance >= glance.prevBalance ? '+' : ''}{formatIdr(glance.balance - glance.prevBalance)}
                      </span>
                    )}
                    <span className="text-xs text-slate-500 dark:text-white/50">vs last period</span>
                  </div>

                  {/* Income Allocation Bar */}
                  <div className="mt-4">
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-xs font-medium text-slate-500 dark:text-white/50">Income Allocation</span>
                      <span className="text-xs font-semibold" style={{ color: barColor }}>{spendPct}% spent</span>
                    </div>
                    <div className="w-full h-2.5 rounded-full overflow-hidden bg-white/[0.15]">
                      <div className="h-full rounded-full transition-all duration-500" style={{ width: `${spendPct}%`, backgroundColor: barColor }} />
                    </div>
                    <div className="flex items-center justify-between mt-1.5">
                      <div className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full" style={{ backgroundColor: barColor }} />
                        <span className="text-[11px] text-slate-500 dark:text-white/50">Spent {formatIdr(glance.spending)}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] text-slate-500 dark:text-white/50">Saved {formatIdr(Math.max(0, glance.balance))}</span>
                        <span className="w-2 h-2 rounded-full bg-white/30" />
                      </div>
                    </div>
                  </div>
                </div>
                <PeriodProgressRing activeMonth={activeSummary?.month} />
              </div>
            </GlassCard>
            ); 
          })()}

          {/* Credit Snapshot — directly under Balance Hero */}
          {activeSummary && (
            <GlassCard className="mb-4">
              <h3 className="text-base font-semibold text-slate-800 dark:text-white/80 mb-3">Credit Snapshot</h3>
              <div className="space-y-3">
                <div>
                  <div className="flex justify-between text-sm mb-1">
                    <span className="text-slate-600 dark:text-white/50">Credit Payment (Prior Month)</span>
                    <span className="font-semibold text-gold-400">{formatIdr(activeSummary.outcome.credit_payment ?? 0)}</span>
                  </div>
                  <div className="w-full bg-slate-200/60 dark:bg-white/[0.06] rounded-full h-2">
                    <div className="bg-gold-500 h-2 rounded-full transition-all" style={{ width: `${activeSummary.outcome.total > 0 ? Math.round(((activeSummary.outcome.credit_payment ?? 0) / activeSummary.outcome.total) * 100) : 0}%` }} />
                  </div>
                </div>
                <div>
                  <div className="flex justify-between text-sm mb-1">
                    <span className="text-slate-600 dark:text-white/50">Current Month Credit Expenses</span>
                    <span className="font-semibold text-coral-400">{formatIdr(activeSummary.outcome.credit_expenses ?? 0)}</span>
                  </div>
                  <div className="w-full bg-slate-200/60 dark:bg-white/[0.06] rounded-full h-2">
                    <div className="bg-coral-500 h-2 rounded-full transition-all" style={{ width: `${activeSummary.outcome.total > 0 ? Math.round(((activeSummary.outcome.credit_expenses ?? 0) / activeSummary.outcome.total) * 100) : 0}%` }} />
                  </div>
                </div>
                <p className="text-xs text-slate-500 dark:text-white/50">Credit expenses this month will be paid next month.</p>
              </div>
            </GlassCard>
          )}

          {/* 4 Glance Chips: Income, Spent, Net Worth, Health */}
          {glance && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <StatCard label="Income" value={formatIdr(glance.income)} delta={glance.prevIncome !== 0 ? `${glance.income >= glance.prevIncome ? '+' : ''}${formatIdr(glance.income - glance.prevIncome)}` : undefined} isPositive={glance.income >= glance.prevIncome} color="#34d399" icon={<DollarSign className="w-4 h-4" />} sparkline={<MiniSparkline data={glance.last6Income} color="#34d399" />} />
              <StatCard label="Spent" value={formatIdr(glance.spending)} delta={glance.prevSpending !== 0 ? `${glance.spending <= glance.prevSpending ? '' : '+'}${formatIdr(glance.spending - glance.prevSpending)}` : undefined} isPositive={glance.spending <= glance.prevSpending} color="#ef4444" icon={<Wallet className="w-4 h-4" />} sparkline={<MiniSparkline data={glance.last6Spending} color="#ef4444" />} />
              <StatCard emphasis label="Net Worth" value={formatIdr(glance.nw)} isPositive={glance.nw >= glance.prevNw} color="#f59e0b" icon={<BarChart3 className="w-4 h-4" />} sparkline={<MiniSparkline data={glance.last6Nw} color="#f59e0b" />} />
              <HealthChip data={healthData} />
            </div>
          )}
        </InView>

        {/* ═══════════ SECTION 1b: KSEI — Live Assets via AKSes (KUR-40) [HIDDEN] ═══════════ */}
        {/*
        <InView as="section" y={16} blur={6} data-section="ksei">
          <p className="text-xs uppercase tracking-wider text-slate-500 dark:text-white/50 mb-3">Assets</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <KseiCard data={kseiData} />
          </div>
        </InView>
        */}

        {/* ═══════════ SECTION 2: FLOW - "Ke mana duit?" ═══════════ */}
        <InView as="section" delay={0.05} data-section="flow">
          <p className="text-xs uppercase tracking-wider text-slate-500 dark:text-white/50 mb-3">Flow</p>

          {/* Safe to Spend: "berapa boleh dibelanjakan hari ini" (angka utama Flow) */}
          <div className="mb-4">
            <SafeToSpend />
          </div>

          {/* Period Closing Card: "di mana saya akan berakhir?" — only last 10 days */}
          <PeriodClosingCard
            summaries={summaries}
            activePeriodId={activeSummary?.period_id ?? null}
          />

          {/* Spending Pulse + Safe to Spend merged */}
          <GlassCard className="mb-4">
            <SpendingPulse
              summaries={summaries}
              activeMonth={activeSummary?.month}
              transactions={filteredTransactions}
            />
          </GlassCard>

          {/* Pace vs periode lalu — hari ke-N yang sama, apple to apple */}
          {activeSummary && (
            <PeriodPaceCompare
              transactions={localTransactions}
              summaries={summaries}
              activeMonth={activeSummary.month}
            />
          )}

          {/* Daily Budget Indicator */}
          <GlassCard className="mb-4">
            <DailyBudgetIndicator
              transactions={filteredTransactions}
              income={glance?.income ?? 0}
              spent={activePeriodSpent}
              activeMonth={activeSummary?.month}
            />
          </GlassCard>

          {/* Category Budgets full width */}
          <div className="mb-4">
            <GlassCard>
              <h3 className="text-base font-semibold text-slate-800 dark:text-white/80 mb-3">Top Categories</h3>
              <CategoryBudgets summaries={summaries} categories={categories} activeMonth={activeSummary?.month} onCategoryClick={openCategoryDialog} />
            </GlassCard>
          </div>

          {/* Top Merchants, merchant/title-level spend breakdown */}
          <GlassCard className="mb-4">
            <h3 className="text-base font-semibold text-slate-800 dark:text-white/80 mb-3">Top Merchants</h3>
            <TopMerchantsMini transactions={filteredTransactions} activePeriodId={activeSummary?.period_id ?? null} />
          </GlassCard>
        </InView>

        {/* ═══════════ SECTION 3: ACT - "Apa yang harus dilakukan?" ═══════════ */}
        <InView as="section" delay={0.1} data-section="act">
          <div className="flex items-center justify-between mb-3">
            <p className="text-xs uppercase tracking-wider text-slate-500 dark:text-white/50">Act</p>
            {/* Alert bell */}
            <button onClick={() => setShowAlerts(!showAlerts)} className="relative p-3 rounded-xl hover:bg-slate-200/50 dark:bg-white/10 transition" aria-label="Toggle alerts">
              <Bell className="w-5 h-5 text-slate-500 dark:text-white/50" strokeWidth={1.8} />
              {/* Red dot if kickoff is ready (as a nudge) */}
              {kickoffBanner?.show && <span className="absolute top-0.5 right-0.5 w-2.5 h-2.5 rounded-full" style={{ backgroundColor: '#ef4444' }} />}
            </button>
          </div>

          {/* Expandable alerts */}
          {showAlerts && (
            <GlassCard className="mb-4">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-base font-semibold text-slate-800 dark:text-white/80">Alerts</h3>
                <button onClick={() => setShowAlerts(false)} className="text-slate-500 dark:text-white/50 hover:text-slate-600 dark:text-white/60"><X className="w-4 h-4" /></button>
              </div>
              <AlertsPanel month={activeSummary?.month} summaries={summaries} categories={categories} transactions={localTransactions} recurringTitles={recurringTitles} />
            </GlassCard>
          )}

          {/* Quick Actions — primary opens the quick-add modal (no page nav); /add stays for the full form */}
          <div className="flex flex-wrap items-center gap-3 mb-4">
            <button
              onClick={() => setQuickAddOpen(true)}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold text-slate-900 dark:text-white transition-all hover:scale-105"
              style={{ background: 'linear-gradient(135deg, #34d399, #0ea5e9)' }}
            >
              <Plus className="w-4 h-4" /> Add Transaction
            </button>
            <a href="/add" className="text-sm font-medium text-slate-500 dark:text-white/50 hover:text-slate-700 dark:hover:text-white/70 transition no-underline inline-flex items-center min-h-[44px]">
              Full form →
            </a>
            {kickoffBanner?.show && (
              <Button onClick={() => setKickoffOpen(true)} variant="secondary" size="sm" className="bg-slate-200/60 dark:bg-white/[0.08] text-slate-800 dark:text-white/80 hover:bg-slate-300/50 dark:bg-white/[0.15] border-slate-300 dark:border-white/[0.1] h-auto py-2.5 px-4 rounded-xl">
                💰 Start {kickoffBanner.nextMonth} ({kickoffBanner.recurringCount} recurring)
              </Button>
            )}
          </div>

          {/* Upcoming Bills, recurring schedule for active period (paid state synced to generated tx, tap-to-toggle) */}
          <GlassCard className="mb-4">
            <UpcomingBills
              recurring={recurringAll}
              transactions={localTransactions}
              activePeriodId={activeSummary?.period_id ?? null}
              activeMonth={activeSummary?.month ?? ''}
              onTogglePaid={async (bill) => {
                // Optimistic update (same pattern as feed table toggle)
                setLocalTransactions(prev => prev.map(t => t.id === bill.txId ? { ...t, done: bill.done } as Transaction : t));
                try {
                  await toggleTransactionDoneApi(bill.txId, bill.done);
                  toast.success(bill.done ? `"${bill.title}" marked as paid` : `"${bill.title}" marked as unpaid`);
                  notifyDataChanged('transactions');
                } catch {
                  setLocalTransactions(prev => prev.map(t => t.id === bill.txId ? { ...t, done: !bill.done } as Transaction : t));
                  toast.error('Failed to update payment status');
                }
              }}
            />
          </GlassCard>

          <MonthKickoffModal open={kickoffOpen} onOpenChange={setKickoffOpen} nextMonth={kickoffBanner?.nextMonth || ''} recurringCount={kickoffBanner?.recurringCount || 0} onSuccess={() => { setKickoffBanner(null); notifyDataChanged('summaries'); }} />
          <QuickAddTransactionModal open={quickAddOpen} onOpenChange={setQuickAddOpen} />
        </InView>

        {/* ═══════════ SECTION 4: INSIGHTS - "Pahami lebih dalam" ═══════════ */}
        <InView as="section" delay={0.15} data-section="insights">
          <p className="text-xs uppercase tracking-wider text-slate-500 dark:text-white/50 mb-3">Insights</p>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-4">
            {/* Net Worth mini chart */}
            <GlassCard className="sm:col-span-2">
              <h3 className="text-base font-semibold text-slate-800 dark:text-white/80 mb-2">Net Worth Trend</h3>
              <NetworthNudge networth={networth} activeMonth={activePeriod} />
              <div className="h-48">
                <NetworthChart data={filteredNetworth} />
              </div>
            </GlassCard>

            {/* Runway snapshot */}
            <GlassCard>
              <h3 className="text-base font-semibold text-slate-800 dark:text-white/80 mb-3">Runway</h3>
              {runwayData ? (
                <div>
                  <div className="flex items-center gap-3">
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center`} style={{ backgroundColor: runwayData.status === 'healthy' ? 'rgba(52,211,153,0.12)' : runwayData.status === 'caution' ? 'rgba(245,158,11,0.12)' : 'rgba(239,68,68,0.12)' }}>
                      {runwayData.status === 'healthy' ? <Shield className="w-5 h-5" style={{ color: '#34d399' }} strokeWidth={1.8} /> : runwayData.status === 'caution' ? <AlertTriangle className="w-5 h-5" style={{ color: '#f59e0b' }} strokeWidth={1.8} /> : <AlertTriangle className="w-5 h-5" style={{ color: '#ef4444' }} strokeWidth={1.8} />}
                    </div>
                    <div>
                      <p className="text-2xl font-bold text-slate-900 dark:text-white">{runwayData.runway_months.toFixed(1)}</p>
                      <p className="text-xs text-slate-500 dark:text-white/50">months of emergency fund</p>
                    </div>
                  </div>
                  <a href="/runway" className="block mt-2 text-xs text-mint-700 hover:text-mint-600 no-underline">View details →</a>
                </div>
              ) : (
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-slate-200/60 dark:bg-white/[0.06]">
                    <Shield className="w-5 h-5 text-slate-500 dark:text-white/50" strokeWidth={1.8} />
                  </div>
                  <div>
                    <p className="text-2xl font-bold text-slate-300 dark:text-white/50">-</p>
                    <p className="text-xs text-slate-500 dark:text-white/50">months of emergency fund</p>
                  </div>
                </div>
                )}
            </GlassCard>

            {/* Goals snapshot — active goals progress + ETA (live-synced) */}
            <GlassCard>
              <GoalsSnapshot />
            </GlassCard>
          </div>

          {/* Financial Insights, compact */}
          <GlassCard className="mb-4">
            <FinancialInsights transactions={localTransactions} networth={networth} summaries={summaries} categories={categories} activeMonth={activeSummary?.month} />
          </GlassCard>
        </InView>

        {/* ═══════════ SECTION 5: FEED, Recent transactions ═══════════ */}
        <InView as="section" delay={0.2} data-section="feed">
          <div className="flex items-center justify-between mb-3">
            <p className="text-xs uppercase tracking-wider text-slate-500 dark:text-white/50">Feed</p>
            <a href={`/transactions${!filterAllTime && filterPeriodId != null ? `?period_id=${filterPeriodId}` : ''}${feedSearch.trim() ? `${!filterAllTime && filterPeriodId != null ? '&' : '?'}search=${encodeURIComponent(feedSearch.trim())}` : ''}`} className="text-xs text-slate-500 dark:text-white/50 hover:text-slate-700 dark:hover:text-white/70 no-underline">View all →</a>
          </div>

          <GlassCard className="p-0 overflow-hidden">
            {/* Search bar */}
            <div className="relative px-4 pt-3 pb-2">
              <Search className="absolute left-6 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 dark:text-white/50" />
              <input
                ref={feedSearchRef}
                type="text"
                placeholder="Search transactions... ( / )"
                value={feedSearch}
                onChange={(e) => { setFeedSearch(e.target.value); setTxPage(1); }}
                className="w-full pl-9 pr-8 py-2 text-sm rounded-lg bg-slate-100 dark:bg-white/[0.05] border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-white/80 placeholder:text-slate-600 dark:placeholder:text-white/50 focus:outline-none focus:ring-2 focus:ring-mint-500/60 focus:ring-offset-0 focus:border-mint-500/50 transition"
              />
              {feedSearch && (
                <button onClick={() => { setFeedSearch(''); setTxPage(1); }} className="absolute right-6 top-1/2 -translate-y-1/2 text-slate-500 dark:text-white/50 hover:text-slate-600 dark:text-white/60 transition">
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
              {feedSearch && (
                <p className="mt-1 text-[11px] text-slate-500 dark:text-white/50">
                  {searchedTransactions.length} result{searchedTransactions.length !== 1 ? 's' : ''} found
                </p>
              )}
            </div>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-slate-200 dark:border-white/[0.05]">
                    <SortableHeader sortKey="paid" currentDirection={isSorted('paid')} onSort={toggleSort}>Paid</SortableHeader>
                    <SortableHeader sortKey="title" currentDirection={isSorted('title')} onSort={toggleSort}>Title</SortableHeader>
                    <SortableHeader sortKey="category" currentDirection={isSorted('category')} onSort={toggleSort}>Category</SortableHeader>
                    <SortableHeader sortKey="date" currentDirection={isSorted('date')} onSort={toggleSort}>Date</SortableHeader>
                    <SortableHeader sortKey="amount" currentDirection={isSorted('amount')} onSort={toggleSort} className="text-right">Amount</SortableHeader>
                    <SortableHeader sortKey="type" currentDirection={isSorted('type')} onSort={toggleSort}>Type</SortableHeader>
                    <TableHead className="w-8"></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pagedTransactions.map(row => {
                    const createdDate = parseCreatedTime(row);
                    const dateStr = isNaN(createdDate.getTime()) ? row.date : createdDate.toLocaleDateString('id-ID', { year: 'numeric', month: 'short', day: 'numeric' });
                    const typeClass = row.type === 'cash' ? 'text-mint-400' : row.type === 'credit_payment' ? 'text-gold-400' : 'text-coral-400';
                    const typeLabel = row.type === 'cash' ? 'Cash' : row.type === 'credit_payment' ? 'Credit Pay' : 'Credit';
                    return (
                      <TableRow key={row.id} onClick={() => setDetailTx(row)} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setDetailTx(row); } }} className="cursor-pointer border-slate-200 dark:border-white/[0.03] hover:bg-slate-100 dark:hover:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500/50 transition-colors">
                        <TableCell>
                          <Button size="sm" variant="ghost" onClick={async (e) => {
                            e.stopPropagation();
                            const newDone = !row.done;
                            setLocalTransactions(prev => prev.map(t => t.id === row.id ? { ...t, done: newDone ? 1 : 0 } as Transaction : t));
                            if (detailTx?.id === row.id) setDetailTx(prev => prev && prev.id === row.id ? { ...prev, done: !!newDone } : prev);
                            try {
                              await toggleTransactionDoneApi(row.id, newDone);
                              toast.success(newDone ? 'Marked as paid' : 'Marked as unpaid');
                              notifyDataChanged('transactions');
                            } catch {
                              setLocalTransactions(prev => prev.map(t => t.id === row.id ? { ...t, done: newDone ? 0 : 1 } as Transaction : t));
                              toast.error('Failed to update payment status');
                            }
                          }} className="h-7 text-xs font-semibold px-2 py-0" style={{ backgroundColor: row.done ? 'rgba(52,211,153,0.12)' : 'rgba(239,68,68,0.12)', color: row.done ? '#34d399' : '#ef4444' }}>
                            {row.done ? 'Paid' : 'Unpaid'}
                          </Button>
                        </TableCell>
                        <TableCell className="text-slate-800 dark:text-white/80">{row.title}</TableCell>
                        <TableCell><Badge variant="secondary" style={{ backgroundColor: categoryMap[row.category]?.color || undefined, color: categoryMap[row.category]?.color ? '#fff' : undefined }}>{row.category}</Badge></TableCell>
                        <TableCell className="text-slate-500 dark:text-white/50 text-xs">{dateStr}</TableCell>
                        <TableCell className="font-medium text-right text-slate-800 dark:text-white/90">{formatIdr(row.amount)}</TableCell>
                        <TableCell className={`${typeClass} text-xs font-semibold uppercase`}>{typeLabel}</TableCell>
                        <TableCell className="text-slate-500 dark:text-white/50">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setInstallmentTx(row);
                              }}
                              className="p-1 rounded text-slate-500 hover:text-blue-500 hover:bg-blue-500/10 transition-colors"
                              title="Ubah Jadi Cicilan"
                            >
                              <CalendarClock className="w-4 h-4" />
                            </button>
                            <ChevronRight className="w-4 h-4" />
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>

              {feedSearch && pagedTransactions.length === 0 && (
                <div className="py-8 text-center">
                  <Search className="w-8 h-8 mx-auto mb-2 text-slate-300 dark:text-white/50" />
                  <p className="text-sm text-slate-500 dark:text-white/50">No transactions match "{feedSearch}"</p>
                  <button onClick={() => { setFeedSearch(''); setTxPage(1); }} className="mt-2 text-xs text-mint-700 hover:text-mint-600 transition">Clear search</button>
                </div>
              )}
            </div>

            <EditTransactionDialog
              open={editingId !== null}
              transaction={editForm}
              onChange={handleChange}
              onSave={saveEdit}
              onCancel={cancelEdit}
              showMonth={true}
              periods={summaries.map(s => ({ period_id: s.period_id, month: s.month }))}
              categories={categories.map(c => c.name)}
            />

            {/* Transaction detail sheet, row tap target */}
            <TransactionDetailSheet
              open={!!detailTx}
              transaction={localTransactions.find(t => t.id === detailTx?.id) ?? detailTx}
              onClose={() => setDetailTx(null)}
              onToggleDone={async (tx) => {
                const newDone = !tx.done;
                setLocalTransactions(prev => prev.map(t => t.id === tx.id ? { ...t, done: !!newDone } : t));
                setDetailTx(prev => prev && prev.id === tx.id ? { ...prev, done: !!newDone } : prev);
                try {
                  await toggleTransactionDoneApi(tx.id, newDone);
                  toast.success(newDone ? 'Marked as paid' : 'Marked as unpaid');
                  notifyDataChanged('transactions');
                } catch {
                  setLocalTransactions(prev => prev.map(t => t.id === tx.id ? { ...t, done: !newDone } : t));
                  setDetailTx(prev => prev && prev.id === tx.id ? { ...prev, done: !newDone } : prev);
                  toast.error('Failed to update payment status');
                }
              }}
              onEdit={(tx) => { setDetailTx(null); startEdit(tx); }}
              onRepeat={async (tx) => {
                try {
                  const res = await repeatTransactionApi(tx);
                  if (!res.ok) throw new Error();
                  setDetailTx(null);
                  toast.success(`${tx.title} - ${formatIdr(tx.amount)} repeated`);
                  notifyDataChanged('transactions');
                } catch {
                  toast.error('Failed to repeat transaction');
                }
              }}
              onDelete={async (tx) => {
                const confirmed = await confirmAction({ title: 'Delete Transaction', description: `Delete "${tx.title}" (${formatIdr(tx.amount)})?`, confirmLabel: 'Delete', variant: 'destructive' });
                if (!confirmed) return;
                try {
                  await deleteTransactionApi(tx.id);
                  setLocalTransactions(prev => prev.filter(t => t.id !== tx.id));
                  setDetailTx(null);
                  showDeleteUndoToast([tx], restored => setLocalTransactions(prev => [...prev, ...restored]));
                } catch {
                  toast.error('Failed to delete transaction');
                }
              }}
              onConvertToInstallment={(tx) => setInstallmentTx(tx)}
              onSplit={(tx) => setSplitTx(tx)}
            />

            {splitTx && (
              <SplitTransactionDialog
                open={!!splitTx}
                transaction={localTransactions.find(t => t.id === splitTx.id) ?? splitTx}
                categories={categories.map((c) => c.name)}
                onClose={() => setSplitTx(null)}
                onSuccess={() => {
                  toast.success('Transaksi berhasil dibagi');
                  fetchTransactions().then(setLocalTransactions).catch(() => {});
                  fetch('/api/summary').then(r => r.json()).then(setSummaries).catch(() => {});
                  notifyDataChanged('transactions');
                }}
              />
            )}

            {installmentTx && (
              <ConvertToInstallmentModal
                open={!!installmentTx}
                transaction={installmentTx}
                onClose={() => setInstallmentTx(null)}
                onSuccess={() => {
                  toast.success('Berhasil diubah menjadi cicilan');
                  notifyDataChanged('transactions');
                }}
              />
            )}

            {searchedTransactions.length > txPerPage && (
              <div className="flex items-center justify-between px-5 py-3 border-t border-slate-200 dark:border-white/[0.05]">
                <p className="text-xs text-slate-500 dark:text-white/50">Showing {(txPage - 1) * txPerPage + 1}–{Math.min(txPage * txPerPage, searchedTransactions.length)} of {searchedTransactions.length}</p>
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="sm" onClick={() => goToPage(txPage - 1)} disabled={txPage <= 1} className="h-7 text-xs bg-slate-100 dark:bg-white/[0.05] border-slate-300 dark:border-white/[0.08] text-slate-600 dark:text-white/60">Previous</Button>
                  <span className="text-xs text-slate-500 dark:text-white/50 min-w-[3rem] text-center">{txPage} / {totalTxPages}</span>
                  <Button variant="outline" size="sm" onClick={() => goToPage(txPage + 1)} disabled={txPage >= totalTxPages} className="h-7 text-xs bg-slate-100 dark:bg-white/[0.05] border-slate-300 dark:border-white/[0.08] text-slate-600 dark:text-white/60">Next</Button>
                </div>
              </div>
            )}
          </GlassCard>
        </InView>

        {/* ═══════════ CHARTS, lower section ═══════════ */}
        <InView as="section" delay={0.25} data-section="charts">
          <p className="text-xs uppercase tracking-wider text-slate-500 dark:text-white/50 mb-3">Charts</p>
          <div className="glass-card p-4 sm:p-5 bg-slate-100 dark:bg-white/[0.02] border-slate-200 dark:border-white/[0.06] mb-4">
            <h3 className="text-base font-semibold text-slate-800 dark:text-white/80">Cash Outcome vs Credit Payment</h3><OutcomeChart data={filteredSummaries} /></div>
          <div className="glass-card p-4 sm:p-5 bg-slate-100 dark:bg-white/[0.02] border-slate-200 dark:border-white/[0.06] mb-4">
            <h3 className="text-base font-semibold text-slate-800 dark:text-white/80">Savings Rate Trend</h3><SavingsRateChart data={filteredSummaries} /></div>
          <div className="glass-card p-4 sm:p-5 bg-slate-100 dark:bg-white/[0.02] border-slate-200 dark:border-white/[0.06] mb-4">
            <h3 className="text-base font-semibold text-slate-800 dark:text-white/80">Category Spending Trend</h3><CategoryTrendChart data={filteredSummaries} categories={categories} /></div>
          <div className="mb-4">
            <div className="glass-card p-4 sm:p-5 bg-slate-100 dark:bg-white/[0.02] border-slate-200 dark:border-white/[0.06]"><h3 className="text-base font-semibold text-slate-800 dark:text-white/80">{isAllTime ? 'Latest Month Categories' : `${activeSummary?.month ?? ''} Categories`}</h3>{activeSummary?.category_totals && Object.keys(activeSummary.category_totals).length > 0 ? <CategoryChart data={activeSummary.category_totals} categories={categories} onCategoryClick={openCategoryDialog} /> : <p className="text-slate-600 dark:text-white/50 text-sm">No category data available.</p>}</div>
          </div>
          <PeriodVsAverage summaries={filteredSummaries} categories={categories} activePeriodId={filterPeriodId} />
        </InView>

        {/* ═══════════ Category Drill-Down Dialog ═══════════ */}
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto bg-slate-100 dark:bg-navy-800 border-slate-300 dark:border-white/[0.08]">
            <DialogHeader>
              <DialogTitle className="text-slate-900 dark:text-white">{selectedCategory} - {activeSummary?.month}</DialogTitle>
              <DialogDescription className="text-slate-500 dark:text-white/50">
                {(() => { const catTxs = localTransactions.filter(t => t.category === selectedCategory && t.period_id === activeSummary?.period_id); const total = catTxs.reduce((sum, t) => sum + t.amount, 0); return `${catTxs.length} transaction${catTxs.length !== 1 ? 's' : ''} • Total: ${formatIdr(total)}`; })()}
              </DialogDescription>
            </DialogHeader>
            <div className="mb-4">
              <h4 className="text-sm font-semibold text-slate-700 dark:text-white/70 mb-2">Outcome by Category</h4>
              <OutcomeBarChart data={activeSummary?.category_totals || {}} categories={categories} highlightCategory={selectedCategory} summaries={summaries} />
            </div>
            <div>
              {(() => { const catTxs = localTransactions.filter(t => t.category === selectedCategory && t.period_id === activeSummary?.period_id).sort((a, b) => parseCreatedTime(b).getTime() - parseCreatedTime(a).getTime()); if (catTxs.length === 0) return <p className="text-sm text-slate-500 dark:text-white/50">No transactions found.</p>; return (
                <Table>
                  <TableHeader><TableRow className="border-slate-200 dark:border-white/[0.05]"><TableHead className="text-slate-600 dark:text-white/50">Title</TableHead><TableHead className="text-slate-600 dark:text-white/50">Date</TableHead><TableHead className="text-right text-slate-600 dark:text-white/50">Amount</TableHead><TableHead className="text-slate-600 dark:text-white/50">Type</TableHead></TableRow></TableHeader>
                  <TableBody>{catTxs.map(t => { const d = parseCreatedTime(t); const dateStr = isNaN(d.getTime()) ? t.date : d.toLocaleDateString('id-ID', { year: 'numeric', month: 'short', day: 'numeric' }); const typeLabel = t.type === 'cash' ? 'Cash' : t.type === 'credit_payment' ? 'Credit Pay' : 'Credit'; return (<TableRow key={t.id} onClick={() => { setDialogOpen(false); setDetailTx(t); }} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setDialogOpen(false); setDetailTx(t); } }} className="cursor-pointer border-slate-200 dark:border-white/[0.03] hover:bg-slate-100 dark:hover:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500/50 transition-colors"><TableCell className="font-medium text-slate-800 dark:text-white/80">{t.title}</TableCell><TableCell className="text-slate-500 dark:text-white/50 text-xs">{dateStr}</TableCell><TableCell className="text-right font-medium text-slate-800 dark:text-white/90">{formatIdr(t.amount)}</TableCell><TableCell className="text-xs font-semibold uppercase"><Badge variant="outline" className="border-slate-300 dark:border-white/[0.1]">{typeLabel}</Badge></TableCell></TableRow>); })}</TableBody>
                </Table>
              ); })()}
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </LazyMotion>
  );
}
