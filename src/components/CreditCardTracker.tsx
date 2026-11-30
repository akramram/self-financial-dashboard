import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { Skeleton } from './ui/skeleton';
import type { Transaction, MonthlySummary, Category, RecurringTransaction } from '../lib/data';
import { formatIdr, formatNumber } from '../lib/utils';
import { fetchTransactions, fetchSummaries, fetchCategories, fetchRecurringTransactions } from '../lib/api';
import { summarizeInstallments } from '../lib/installment-summary';
import ConvertToInstallmentModal from './ConvertToInstallmentModal';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  Title,
  Tooltip,
  Legend,
  Filler,
} from 'chart.js';
import { Line, Bar } from 'react-chartjs-2';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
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
import { CreditCard, ArrowDownLeft, ArrowUpRight, TrendingUp, AlertTriangle, CheckCircle2, Wallet, Clock, CalendarClock, Split, Flame } from 'lucide-react';
import { useSortState } from '../hooks/useSortState';
import SortableHeader from './SortableHeader';
import DebtPayoffHub from './DebtPayoffHub';
import ErrorState from './ui/error-state';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, BarElement, Title, Tooltip, Legend, Filler);

export default function CreditCardTracker() {
  const [summaries, setSummaries] = useState<MonthlySummary[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [recurring, setRecurring] = useState<RecurringTransaction[]>([]);
  const [convertingTx, setConvertingTx] = useState<Transaction | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [selectedPeriod, setSelectedPeriod] = useState<string>('latest');
  const [activeTab, setActiveTab] = useState<'tracker' | 'debt_hub'>('tracker');

  // All hooks BEFORE any early returns (Rules of Hooks)
  const { toggleSort, sortData, isSorted } = useSortState();

  const loadData = useCallback(() => {
    setLoading(true);
    setLoadError(false);
    Promise.all([
      fetchSummaries(),
      fetchTransactions(),
      fetchCategories(),
      fetchRecurringTransactions(),
    ])
      .then(([s, t, c, r]) => {
        setSummaries(s);
        setTransactions(t);
        setCategories(c);
        setRecurring(r || []);
      })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Build period options from summaries (newest first)
  const periodOptions = useMemo(() => {
    const seen = new Set<string>();
    return summaries
      .filter((s) => {
        if (seen.has(s.month)) return false;
        seen.add(s.month);
        return true;
      })
      .reverse();
  }, [summaries]);

  const activeSummary = useMemo(() => {
    if (selectedPeriod === 'latest') return periodOptions[0] ?? null;
    return summaries.find((s) => s.month === selectedPeriod) ?? periodOptions[0] ?? null;
  }, [selectedPeriod, summaries, periodOptions]);

  const filteredTransactions = useMemo(() => {
    if (!activeSummary) return [];
    return transactions.filter((t) => t.period_id === activeSummary.period_id);
  }, [transactions, activeSummary]);

  const creditExpenses = useMemo(() => {
    return filteredTransactions.filter(
      (t) => t.type === 'credit_expense' && t.done
    );
  }, [filteredTransactions]);

  const creditPayments = useMemo(() => {
    return filteredTransactions.filter(
      (t) => t.type === 'credit_payment' && t.done
    );
  }, [filteredTransactions]);

  const unpaidCreditExpenses = useMemo(() => {
    return filteredTransactions.filter(
      (t) => t.type === 'credit_expense' && !t.done
    );
  }, [filteredTransactions]);

  const installmentSummary = useMemo(() => {
    return summarizeInstallments({
      recurring,
      transactions,
      currentPeriodMonth: activeSummary?.month ?? null,
    });
  }, [recurring, transactions, activeSummary]);

  const totalCreditExpenses = creditExpenses.reduce((sum, t) => sum + t.amount, 0);
  const totalCreditPayments = creditPayments.reduce((sum, t) => sum + t.amount, 0);
  const unpaidTotal = unpaidCreditExpenses.reduce((sum, t) => sum + t.amount, 0);
  const outstandingBalance = totalCreditExpenses + unpaidTotal;

  // Credit balance trend over all periods (expenses - payments)
  const balanceTrend = useMemo(() => {
    const sorted = [...summaries].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
    );

    let runningBalance = 0;
    return sorted.map((s) => {
      const periodTxs = transactions.filter((t) => t.period_id === s.period_id);
      const expenses = periodTxs
        .filter((t) => t.type === 'credit_expense' && t.done)
        .reduce((sum, t) => sum + t.amount, 0);
      const payments = periodTxs
        .filter((t) => t.type === 'credit_payment' && t.done)
        .reduce((sum, t) => sum + t.amount, 0);
      runningBalance = runningBalance + expenses - payments;
      return {
        month: s.month,
        expenses,
        payments,
        balance: runningBalance,
      };
    });
  }, [summaries, transactions]);

  // Category breakdown for credit expenses
  const categoryBreakdown = useMemo(() => {
    const map: Record<string, { total: number; count: number; paid: number }> = {};
    for (const t of [...creditExpenses, ...unpaidCreditExpenses]) {
      if (!map[t.category]) map[t.category] = { total: 0, count: 0, paid: 0 };
      map[t.category].total += t.amount;
      map[t.category].count++;
      if (t.done) map[t.category].paid += t.amount;
    }
    return Object.entries(map)
      .sort((a, b) => b[1].total - a[1].total);
  }, [creditExpenses, unpaidCreditExpenses]);

  const categoryColorMap = useMemo(() => {
    const map: Record<string, string> = {};
    categories.forEach((c) => { map[c.name] = c.color; });
    return map;
  }, [categories]);

  // Sortable tables
  const getUnpaidCellValue = useCallback((t: Transaction, key: string): string | number => {
    switch (key) {
      case 'title': return t.title;
      case 'category': return t.category;
      case 'amount': return t.amount;
      case 'date': return new Date(t.created_time || t.date).getTime();
      case 'payment_method': return t.payment_method;
      default: return '';
    }
  }, []);

  const sortedUnpaid = useMemo(() => {
    return sortData(
      unpaidCreditExpenses,
      getUnpaidCellValue,
      (data) => [...data].sort((a, b) => b.amount - a.amount)
    );
  }, [unpaidCreditExpenses, sortData, getUnpaidCellValue]);

  const getPaymentCellValue = useCallback((t: Transaction, key: string): string | number => {
    switch (key) {
      case 'title': return t.title;
      case 'amount': return t.amount;
      case 'date': return new Date(t.created_time || t.date).getTime();
      default: return '';
    }
  }, []);

  const sortedPayments = useMemo(() => {
    return sortData(
      creditPayments,
      getPaymentCellValue,
      (data) => [...data].sort((a, b) => new Date(b.created_time || b.date).getTime() - new Date(a.created_time || a.date).getTime())
    );
  }, [creditPayments, sortData, getPaymentCellValue]);

  // Payment ratio (how much of credit expenses have been paid)
  const paymentRatio = outstandingBalance > 0
    ? Math.min(100, (totalCreditPayments / outstandingBalance) * 100)
    : 100;

  // Line chart data for balance trend
  const balanceChartData = useMemo(() => ({
    labels: balanceTrend.map((b) => b.month),
    datasets: [
      {
        label: 'Outstanding Balance',
        data: balanceTrend.map((b) => b.balance),
        borderColor: '#f59e0b',
        backgroundColor: 'rgba(245, 158, 11, 0.1)',
        fill: true,
        tension: 0.3,
        pointRadius: 4,
        pointHoverRadius: 6,
      },
    ],
  }), [balanceTrend]);

  const balanceChartOptions = useMemo(() => ({
    responsive: true,
    maintainAspectRatio: false,
    animation: false as const,
    plugins: {
      legend: { display: false },
      tooltip: {
        callbacks: {
          label: (ctx: any) => `Balance: ${formatIdr(ctx.parsed.y)}`,
        },
      },
    },
    scales: {
      y: {
        beginAtZero: true,
        ticks: {
          callback: (value: any) => formatIdr(value).replace('IDR ', ''),
        },
      },
    },
  }), []);

  // Bar chart data for expenses vs payments per period
  const comparisonChartData = useMemo(() => ({
    labels: balanceTrend.map((b) => b.month),
    datasets: [
      {
        label: 'Credit Expenses',
        data: balanceTrend.map((b) => b.expenses),
        // KUR-213 E2: red is a breach signal, not a series color: expenses
        // render neutral; red stays reserved for genuine over-limit states.
        backgroundColor: '#64748b',
        borderRadius: 4,
      },
      {
        label: 'Credit Payments',
        data: balanceTrend.map((b) => b.payments),
        backgroundColor: '#10b981',
        borderRadius: 4,
      },
    ],
  }), [balanceTrend]);

  const comparisonChartOptions = useMemo(() => ({
    responsive: true,
    maintainAspectRatio: false,
    animation: false as const,
    plugins: {
      legend: {
        position: 'top' as const,
        labels: { boxWidth: 12, padding: 16 },
      },
      tooltip: {
        callbacks: {
          label: (ctx: any) => `${ctx.dataset.label}: ${formatIdr(ctx.parsed.y)}`,
        },
      },
    },
    scales: {
      y: {
        beginAtZero: true,
        ticks: {
          callback: (value: any) => formatIdr(value).replace('IDR ', ''),
        },
      },
    },
  }), []);

  if (loading) {
    return (
      <div className="glass-card p-5 space-y-4">
        <Skeleton className="h-5 w-44" />
        <div className="space-y-3">
          {[0, 1].map((i) => (
            <div key={i} className="flex items-center justify-between gap-4">
              <div className="space-y-2 flex-1">
                <Skeleton className="h-3.5 w-2/3" />
                <Skeleton className="h-2.5 w-1/3" />
              </div>
              <Skeleton className="h-8 w-24 rounded-lg" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="glass-card">
        <ErrorState
          message="Gagal memuat data kartu kredit."
          hint="Periksa koneksi lalu coba lagi."
          onRetry={loadData}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Tab Switcher & Period Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        {/* Tab pills */}
        <div className="flex items-center gap-1 bg-slate-100 dark:bg-white/[0.06] p-1 rounded-xl border border-slate-200 dark:border-white/10">
          <button
            type="button"
            onClick={() => setActiveTab('tracker')}
            className={`text-xs px-3.5 py-1.5 rounded-lg font-semibold transition-all flex items-center gap-1.5 ${
              activeTab === 'tracker'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-white/60 hover:text-slate-900'
            }`}
          >
            <CreditCard className="w-3.5 h-3.5" />
            Ringkasan & Transaksi
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('debt_hub')}
            className={`text-xs px-3.5 py-1.5 rounded-lg font-semibold transition-all flex items-center gap-1.5 ${
              activeTab === 'debt_hub'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-white/60 hover:text-slate-900'
            }`}
          >
            <Flame className="w-3.5 h-3.5 text-amber-500" />
            Debt Payoff & Health Hub
          </button>
        </div>

        {/* Period Filter (Tracker tab only) */}
        {activeTab === 'tracker' && (
          <div className="flex items-center gap-3">
            <span className="text-sm font-medium text-slate-600 dark:text-white/60">Period:</span>
            <Select value={selectedPeriod} onValueChange={setSelectedPeriod}>
              <SelectTrigger className="w-[180px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="latest">Latest Period</SelectItem>
                {periodOptions.map((p) => (
                  <SelectItem key={p.month} value={p.month}>{p.month}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      {activeTab === 'debt_hub' ? (
        <DebtPayoffHub
          transactions={transactions}
          recurring={recurring}
          summaries={summaries}
          activePeriodMonth={activeSummary?.month}
          categoryColorMap={categoryColorMap}
        />
      ) : (
        <>
          {/* Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Outstanding Balance */}
        <div className="glass-card p-5">
          
            <div className="flex items-center gap-2 mb-1">
              <CreditCard className="w-4 h-4 text-gold-600" />
              <span className="text-xs text-slate-600 dark:text-white/50">Outstanding Balance</span>
            </div>
            <p className="text-xl font-bold text-gold-700 dark:text-gold-400">
              {formatIdr(outstandingBalance)}
            </p>
            <p className="text-xs text-slate-500 dark:text-white/50 mt-1">
              {formatNumber(creditExpenses.length)} transactions + {formatNumber(unpaidCreditExpenses.length)} pending
            </p>
          
        </div>

        {/* Card 2: Paid This Period */}
        <div className="glass-card p-5">
          
            <div className="flex items-center gap-2 mb-1">
              <CheckCircle2 className="w-4 h-4 text-emerald-500" />
              <span className="text-xs text-slate-600 dark:text-white/50">Paid This Period</span>
            </div>
            <p className="text-xl font-bold text-emerald-700 dark:text-emerald-400">
              {formatIdr(totalCreditPayments)}
            </p>
            <p className="text-xs text-slate-500 dark:text-white/50 mt-1">
              {formatNumber(creditPayments.length)} payment{creditPayments.length !== 1 ? 's' : ''}
            </p>
          
        </div>

        {/* Card 3: Unpaid Expenses */}
        <div className="glass-card p-5">
          
            <div className="flex items-center gap-2 mb-1">
              <Clock className="w-4 h-4 text-red-500" />
              <span className="text-xs text-slate-600 dark:text-white/50">Unpaid Expenses</span>
            </div>
            <p className="text-xl font-bold text-red-600 dark:text-red-400">
              {formatIdr(unpaidTotal)}
            </p>
            <div className="flex items-center gap-1 mt-1">
              <Badge variant="secondary" className="text-[11px] px-1.5 py-0">
                {formatNumber(unpaidCreditExpenses.length)} item{unpaidCreditExpenses.length !== 1 ? 's' : ''}
              </Badge>
            </div>
          
        </div>

        {/* Card 4: Payment Progress */}
        <div className="glass-card p-5">
          
            <div className="flex items-center gap-2 mb-1">
              <Wallet className="w-4 h-4 text-mint-600" />
              <span className="text-xs text-slate-600 dark:text-white/50">Payment Coverage</span>
            </div>
            <p className="text-xl font-bold text-mint-700 dark:text-mint-400">
              {paymentRatio.toFixed(0)}%
            </p>
            <div className="w-full bg-slate-200/60 dark:bg-white/[0.08] rounded-full h-2 mt-2">
              <div
                className={`h-2 rounded-full transition-all ${
                  paymentRatio >= 100
                    ? 'bg-emerald-500'
                    : paymentRatio >= 70
                      ? 'bg-gold-500/50'
                      : 'bg-red-500'
                }`}
                style={{ width: `${Math.min(100, paymentRatio)}%` }}
              />
            </div>
            <p className="text-xs text-slate-500 dark:text-white/50 mt-1">
              of {formatIdr(outstandingBalance)} charged
            </p>
          
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Balance Trend */}
        <div className="glass-card p-5">
          
            <h3 className="text-base flex items-center gap-2 text-slate-800 dark:text-white/80">
              <TrendingUp className="w-4 h-4 text-gold-600" />
              Credit Balance Trend
            </h3>
            <p className="text-slate-600 dark:text-white/50">
              Running outstanding balance over time (expenses - payments)
            </p>
          
          
            <div style={{ height: 280 }}>
              <Line data={balanceChartData} options={balanceChartOptions} />
            </div>
          
        </div>

        {/* Expenses vs Payments Comparison */}
        <div className="glass-card p-5">
          
            <h3 className="text-base flex items-center gap-2 text-slate-800 dark:text-white/80">
              <ArrowDownLeft className="w-4 h-4 text-emerald-500" />
              Expenses vs Payments
            </h3>
            <p className="text-slate-600 dark:text-white/50">
              Per-period credit card spending and payment amounts
            </p>
          
          
            <div style={{ height: 280 }}>
              <Bar data={comparisonChartData} options={comparisonChartOptions} />
            </div>
          
        </div>
      </div>

      {/* Category Breakdown */}
      {categoryBreakdown.length > 0 && (
        <div className="glass-card p-5">
          
            <h3 className="text-base text-slate-800 dark:text-white/80">Credit Spending by Category</h3>
            <p className="text-slate-600 dark:text-white/50">
              Where your credit card spending goes in {activeSummary?.month || 'the selected period'}
            </p>
          
          
            <div className="space-y-3">
              {categoryBreakdown.map(([cat, data]) => {
                const color = categoryColorMap[cat] || '#6b7280';
                const maxTotal = categoryBreakdown[0]?.[1].total || 1;
                const pctOfTotal = (data.total / maxTotal) * 100;
                const paidPct = data.total > 0 ? (data.paid / data.total) * 100 : 0;
                return (
                  <div key={cat}>
                    <div className="flex items-center justify-between mb-1">
                      <div className="flex items-center gap-2">
                        <div
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: color }}
                        />
                        <span className="text-sm font-medium text-slate-700 dark:text-white/70">{cat}</span>
                        <Badge variant="secondary" className="text-[11px] px-1.5 py-0">
                          {data.count}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-3 text-right">
                        <span className="text-xs text-slate-500 dark:text-white/50">
                          {paidPct.toFixed(0)}% paid
                        </span>
                        <span className="text-sm font-semibold">{formatIdr(data.total)}</span>
                      </div>
                    </div>
                    <div className="flex gap-1">
                      <div className="flex-1 bg-slate-100 dark:bg-white/[0.05] rounded-full h-2 overflow-hidden">
                        <div
                          className="h-2 rounded-full transition-all"
                          style={{
                            width: `${pctOfTotal}%`,
                            backgroundColor: color,
                            opacity: 0.4 + (paidPct / 100) * 0.6,
                          }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          
        </div>
      )}

      {/* Active Installments (Cicilan Berjalan) */}
      <div className="glass-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold flex items-center gap-2 text-slate-900 dark:text-white">
              <CalendarClock className="w-4 h-4 text-mint-600" />
              Active Installments (Cicilan Berjalan)
            </h3>
            <p className="text-xs text-slate-600 dark:text-white/50">
              Active credit card installment commitments, tenor progress, and estimated monthly debt
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="bg-mint-500/10 text-mint-700 dark:text-mint-400 border-mint-500/20 text-xs">
              {installmentSummary.activeCount} Active
            </Badge>
            {installmentSummary.monthlyObligation > 0 && (
              <Badge className="bg-gold-500/10 text-gold-700 dark:text-gold-300 border-gold-500/20 text-xs">
                {formatIdr(installmentSummary.monthlyObligation)} / mo
              </Badge>
            )}
            {installmentSummary.totalRemainingLiability > 0 && (
              <Badge className="bg-slate-100 text-slate-700 dark:bg-white/[0.08] dark:text-white/80 border-slate-200 dark:border-white/10 text-xs">
                Remaining: {formatIdr(installmentSummary.totalRemainingLiability)}
              </Badge>
            )}
          </div>
        </div>

        {installmentSummary.items.length === 0 ? (
          <div className="text-center py-6 text-slate-500 dark:text-white/50 border border-dashed border-slate-200 dark:border-white/10 rounded-lg">
            <CalendarClock className="w-7 h-7 mx-auto mb-2 text-slate-400 dark:text-white/30" />
            <p className="text-sm font-medium text-slate-700 dark:text-white/70">No active installments detected</p>
            <p className="text-xs text-slate-500 dark:text-white/50 mt-0.5">
              Click &quot;Installment&quot; on any unpaid credit expense below to convert charges into installments.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {installmentSummary.items.map((item) => {
              const progressPct = item.totalTenor && item.totalTenor > 0
                ? Math.min(100, Math.round((item.paidTenor / item.totalTenor) * 100))
                : null;
              return (
                <div
                  key={item.id}
                  className="rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/50 dark:bg-white/[0.02] p-4 flex flex-col justify-between hover:border-mint-500/40 transition-colors"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate" title={item.title}>
                          {item.cleanTitle}
                        </p>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span
                            className="w-2 h-2 rounded-full flex-shrink-0"
                            style={{ backgroundColor: categoryColorMap[item.category] || '#10b981' }}
                          />
                          <span className="text-xs text-slate-600 dark:text-white/50 truncate">
                            {item.category}
                          </span>
                        </div>
                      </div>
                      {item.isCompleted ? (
                        <Badge variant="outline" className="text-emerald-700 dark:text-emerald-400 border-emerald-400/30 text-[10px]">
                          Completed
                        </Badge>
                      ) : !item.active ? (
                        <Badge variant="outline" className="text-slate-500 dark:text-white/50 text-[10px]">
                          Paused
                        </Badge>
                      ) : (
                        <Badge className="bg-mint-500/10 text-mint-700 dark:text-mint-400 border-mint-500/30 text-[10px]">
                          Active
                        </Badge>
                      )}
                    </div>

                    <div className="pt-1">
                      <span className="text-xs text-slate-500 dark:text-white/50">Monthly Installment</span>
                      <p className="text-base font-bold text-slate-900 dark:text-white">
                        {formatIdr(item.monthlyAmount)}
                        <span className="text-xs font-normal text-slate-500 dark:text-white/50 ml-1">/ mo</span>
                      </p>
                    </div>

                    {/* Tenor / Progress */}
                    {progressPct !== null && item.totalTenor ? (
                      <div className="space-y-1 pt-1">
                        <div className="flex justify-between text-xs text-slate-600 dark:text-white/60">
                          <span>Tenor: {item.paidTenor} of {item.totalTenor} mos</span>
                          <span className="font-semibold text-mint-700 dark:text-mint-400">{progressPct}%</span>
                        </div>
                        <div className="w-full bg-slate-200 dark:bg-white/[0.08] rounded-full h-1.5 overflow-hidden">
                          <div
                            className="bg-gradient-to-r from-mint-500 to-sky-500 h-1.5 rounded-full transition-all"
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                      </div>
                    ) : item.remainingTenor !== null ? (
                      <p className="text-xs text-slate-600 dark:text-white/60 pt-1">
                        Remaining: <span className="font-semibold text-slate-900 dark:text-white">{item.remainingTenor} months</span>
                      </p>
                    ) : (
                      <p className="text-xs text-slate-500 dark:text-white/50 pt-1">
                        Ongoing installment
                      </p>
                    )}
                  </div>

                  <div className="mt-3 pt-2.5 border-t border-slate-200/60 dark:border-white/[0.06] flex items-center justify-between text-xs text-slate-500 dark:text-white/50">
                    <span>
                      {item.endPeriodMonth ? `Ends: ${item.endPeriodMonth}` : `Day ${item.billingDay} each month`}
                    </span>
                    {item.estimatedRemainingAmount !== null && (
                      <span className="font-medium text-slate-700 dark:text-white/70">
                        Remaining: {formatIdr(item.estimatedRemainingAmount)}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Unpaid Credit Expenses Table */}
      <div className="glass-card p-5">
        
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base flex items-center gap-2 text-slate-800 dark:text-white/80">
                <AlertTriangle className="w-4 h-4 text-red-500" />
                Unpaid Credit Expenses
              </h3>
              <p className="text-slate-600 dark:text-white/50">
                Credit card charges waiting to be paid ({unpaidCreditExpenses.length} item{unpaidCreditExpenses.length !== 1 ? 's' : ''})
              </p>
            </div>
            {unpaidTotal > 0 && (
              <Badge className="bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300">
                {formatIdr(unpaidTotal)}
              </Badge>
            )}
          </div>
        
        
          {sortedUnpaid.length === 0 ? (
            <div className="text-center py-8 text-slate-500 dark:text-white/50">
              <CheckCircle2 className="w-8 h-8 mx-auto mb-2 text-emerald-400" />
              <p className="text-sm">All credit expenses are paid! 🎉</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <SortableHeader sortKey="title" currentDirection={isSorted('title')} onSort={toggleSort}>Title</SortableHeader>
                  <SortableHeader sortKey="category" currentDirection={isSorted('category')} onSort={toggleSort}>Category</SortableHeader>
                  <SortableHeader sortKey="amount" currentDirection={isSorted('amount')} onSort={toggleSort} className="text-right">Amount</SortableHeader>
                  <SortableHeader sortKey="payment_method" currentDirection={isSorted('payment_method')} onSort={toggleSort}>Payment Method</SortableHeader>
                  <TableHead className="w-[100px]">Status</TableHead>
                  <TableHead className="w-[110px] text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sortedUnpaid.map((tx) => (
                  <TableRow key={tx.id}>
                    <TableCell className="font-medium">{tx.title}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1.5">
                        <div
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: categoryColorMap[tx.category] || '#6b7280' }}
                        />
                        {tx.category}
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-semibold text-red-600 dark:text-red-400">
                      {formatIdr(tx.amount)}
                    </TableCell>
                    <TableCell className="text-slate-600 dark:text-white/50">{tx.payment_method}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className="text-gold-700 dark:text-gold-400 border-gold-400/30 dark:border-gold-700 text-[11px]">
                        Pending
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 text-xs px-2 text-mint-700 dark:text-mint-400 hover:bg-mint-500/10 inline-flex items-center gap-1"
                        onClick={() => setConvertingTx(tx)}
                        title="Convert transaction into installments"
                      >
                        <Split className="w-3.5 h-3.5" />
                        Installment
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        
      </div>

      {/* Payment History Table */}
      <div className="glass-card p-5">
        
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base flex items-center gap-2 text-slate-800 dark:text-white/80">
                <ArrowUpRight className="w-4 h-4 text-emerald-500" />
                Payment History
              </h3>
              <p className="text-slate-600 dark:text-white/50">
                Credit card payments in this period
              </p>
            </div>
            {totalCreditPayments > 0 && (
              <Badge className="bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300">
                {formatIdr(totalCreditPayments)}
              </Badge>
            )}
          </div>
        
        
          {sortedPayments.length === 0 ? (
            <div className="text-center py-8 text-slate-500 dark:text-white/50">
              <Wallet className="w-8 h-8 mx-auto mb-2 text-slate-500 dark:text-white/50" />
              <p className="text-sm">No credit card payments recorded yet</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <SortableHeader sortKey="title" currentDirection={isSorted('title')} onSort={toggleSort}>Title</SortableHeader>
                  <SortableHeader sortKey="amount" currentDirection={isSorted('amount')} onSort={toggleSort} className="text-right">Amount</SortableHeader>
                  <SortableHeader sortKey="date" currentDirection={isSorted('date')} onSort={toggleSort}>Date</SortableHeader>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sortedPayments.map((tx) => (
                  <TableRow key={tx.id}>
                    <TableCell className="font-medium">{tx.title}</TableCell>
                    <TableCell className="text-right font-semibold text-emerald-700 dark:text-emerald-400">
                      {formatIdr(tx.amount)}
                    </TableCell>
                    <TableCell className="text-slate-600 dark:text-white/50 text-sm">
                      {tx.created_time
                        ? new Date(tx.created_time).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
                        : '-'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        
      </div>

      {/* Balance Trend Data Table */}
      <div className="glass-card p-5">
        
          <h3 className="text-base text-slate-800 dark:text-white/80">Period-by-Period Summary</h3>
          <p className="text-slate-600 dark:text-white/50">
            Credit expenses, payments, and running balance for each period
          </p>
        
        
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Period</TableHead>
                <TableHead className="text-right">Expenses</TableHead>
                <TableHead className="text-right">Payments</TableHead>
                <TableHead className="text-right">Running Balance</TableHead>
                <TableHead className="w-[80px]">Trend</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {balanceTrend.map((b, i) => {
                const prev = i > 0 ? balanceTrend[i - 1].balance : 0;
                const trend = b.balance - prev;
                return (
                  <TableRow key={b.month}>
                    <TableCell className="font-medium">{b.month}</TableCell>
                    <TableCell className="text-right text-red-600 dark:text-red-400">
                      {formatIdr(b.expenses)}
                    </TableCell>
                    <TableCell className="text-right text-emerald-700 dark:text-emerald-400">
                      {formatIdr(b.payments)}
                    </TableCell>
                    <TableCell className={`text-right font-semibold ${b.balance > 0 ? 'text-gold-700 dark:text-gold-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                      {formatIdr(b.balance)}
                    </TableCell>
                    <TableCell>
                      {trend > 0 ? (
                        <TrendingUp className="w-4 h-4 text-red-500 inline" />
                      ) : trend < 0 ? (
                        <TrendingUp className="w-4 h-4 text-emerald-500 inline rotate-180" />
                      ) : (
                        <span className="text-slate-500 dark:text-white/50">-</span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        
      </div>
        </>
      )}

      {convertingTx && (
        <ConvertToInstallmentModal
          open={!!convertingTx}
          transaction={convertingTx}
          onClose={() => setConvertingTx(null)}
          onSuccess={() => {
            setConvertingTx(null);
            loadData();
          }}
        />
      )}
    </div>
  );
}
