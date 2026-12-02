import type { Transaction, NetworthRecord, MonthlySummary, Category, Investment, PortfolioSummary } from './data';
import { getActivePeriod } from './utils';

export async function fetchTransactions(filters?: { periodId?: number; month?: string; type?: string; search?: string; category?: string }): Promise<Transaction[]> {
  const params = new URLSearchParams();
  if (filters?.periodId) params.set('period_id', String(filters.periodId));
  // `month` (period label) is resolved to a period server-side; ignored when periodId is set.
  else if (filters?.month) params.set('month', filters.month);
  if (filters?.type) params.set('type', filters.type);
  if (filters?.search) params.set('search', filters.search);
  if (filters?.category) params.set('category', filters.category);
  const res = await fetch(`/api/transactions?${params.toString()}`);
  return res.json();
}

export async function fetchTransaction(id: number): Promise<Transaction> {
  const res = await fetch(`/api/transactions/${id}`);
  return res.json();
}

export async function createTransaction(tx: Omit<Transaction, 'id'>): Promise<Transaction> {
  const res = await fetch('/api/transactions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(tx),
  });
  return res.json();
}

// Callers (TransactionTable, Dashboard) already revert optimistic UI and toast on
// rejection; these helpers must actually reject on HTTP errors for that to run.
export async function updateTransactionApi(id: number, tx: Partial<Transaction>): Promise<void> {
  const res = await fetch(`/api/transactions/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(tx),
  });
  await assertOk(res, 'Update transaksi');
}

export async function toggleTransactionDoneApi(id: number, done: boolean): Promise<void> {
  const res = await fetch(`/api/transactions/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ done }),
  });
  await assertOk(res, 'Update status bayar');
}

export async function deleteTransactionApi(id: number): Promise<void> {
  const res = await fetch(`/api/transactions/${id}`, { method: 'DELETE' });
  await assertOk(res, 'Hapus transaksi');
}

export async function convertToInstallmentApi(
  transactionId: number,
  payload: {
    months: number;
    interest_percent?: number;
    interest_flat_monthly?: number;
    admin_fee?: number;
    start_date: string;
  }
): Promise<{ success: boolean; result?: any; error?: string }> {
  const res = await fetch(`/api/transactions/${transactionId}/convert-to-installment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return res.json();
}

/**
 * One-tap repeat: duplicate a transaction into the ACTIVE period (today).
 * Copies title/category/amount/type/payment_method/notes; done=true; created_time=now.
 * force:true bypasses the duplicate guard (a repeat IS an intentional duplicate).
 */
export async function repeatTransactionApi(tx: Transaction): Promise<Response> {
  const now = new Date();
  const { month, year } = getActivePeriod();
  const monthIdx = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ].indexOf(month) + 1;
  return fetch('/api/transactions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      month,
      date: `${year}-${String(monthIdx).padStart(2, '0')}-21`,
      title: tx.title,
      category: tx.category,
      amount: tx.amount,
      currency: tx.currency || 'IDR',
      type: tx.type,
      payment_method: tx.payment_method,
      done: true,
      created_time: now.toISOString(),
      notes: tx.notes,
      force: true,
    }),
  });
}

/**
 * Split one transaction into several category lines: line 0 rewrites the
 * original (keeps its id + created_time), the rest become new rows in the same
 * period/day. New rows are created BEFORE the original is rewritten, so a
 * mid-way failure leaves the original amount intact.
 */
export async function splitTransactionApi(
  tx: Transaction,
  lines: { amount: number; category: string }[],
): Promise<void> {
  const [first, ...rest] = lines;
  for (const line of rest) {
    const res = await fetch('/api/transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        period_id: tx.period_id,
        date: tx.date,
        title: tx.title,
        category: line.category,
        amount: line.amount,
        currency: tx.currency || 'IDR',
        type: tx.type,
        payment_method: tx.payment_method,
        done: tx.done,
        notes: tx.notes,
        created_time: tx.created_time,
        force: true,
      }),
    });
    await assertOk(res, 'Bagi transaksi');
  }
  await updateTransactionApi(tx.id, { amount: first.amount, category: first.category });
}

export async function fetchNetworth(): Promise<NetworthRecord[]> {
  const res = await fetch('/api/networth');
  return res.json();
}

export interface NetworthSaveResult {
  success: boolean;
  milestones?: { target: number; label: string; tier: string; icon: string }[];
  nextMilestone?: { target: number; label: string; tier: string; icon: string } | null;
}

export async function createNetworth(record: Omit<NetworthRecord, "period_id"> & { period_id?: number }): Promise<NetworthSaveResult> {
  const res = await fetch('/api/networth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(record),
  });
  return res.json().catch(() => ({ success: res.ok }));
}

export async function updateNetworthApi(periodId: number, record: Partial<NetworthRecord>): Promise<NetworthSaveResult> {
  const res = await fetch(`/api/networth/${periodId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(record),
  });
  await assertOk(res, 'Update networth');
  return res.json().catch(() => ({ success: true }));
}

export async function deleteNetworthApi(periodId: number): Promise<void> {
  const res = await fetch(`/api/networth/${periodId}`, { method: 'DELETE' });
  await assertOk(res, 'Hapus networth');
}

export async function fetchSummaries(): Promise<MonthlySummary[]> {
  const res = await fetch('/api/summary');
  return res.json();
}

export async function fetchCategories(): Promise<Category[]> {
  const res = await fetch('/api/categories');
  return res.json();
}

export async function createCategory(cat: Omit<Category, 'id' | 'created_at'>): Promise<Category> {
  const res = await fetch('/api/categories', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(cat),
  });
  // 409 "Category already exists" used to look like success (form closed, nothing added).
  await assertOk(res, 'Tambah kategori');
  return res.json();
}

export async function updateCategoryApi(id: number, cat: Partial<Omit<Category, 'id' | 'created_at'>>): Promise<void> {
  const res = await fetch(`/api/categories/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(cat),
  });
  await assertOk(res, 'Update kategori');
}

export async function deleteCategoryApi(id: number): Promise<void> {
  const res = await fetch(`/api/categories/${id}`, { method: 'DELETE' });
  await assertOk(res, 'Hapus kategori');
}

export async function mergeCategoriesApi(sourceId: number, targetId: number): Promise<{ transactionsMoved: number; recurringMoved: number }> {
  const res = await fetch('/api/categories/merge', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sourceId, targetId }),
  });
  await assertOk(res, 'Gabung kategori');
  return res.json();
}

export async function deleteTransactionsBulkApi(ids: number[]): Promise<void> {
  const res = await fetch('/api/transactions', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids }),
  });
  await assertOk(res, 'Hapus transaksi massal');
}

export async function updateTransactionsBulkApi(ids: number[], updates: Partial<Transaction>): Promise<{ updated: number }> {
  const res = await fetch('/api/transactions', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids, updates }),
  });
  await assertOk(res, 'Update transaksi massal');
  return res.json();
}

export interface MonthlyIncome {
  period_id: number;
  month: string;
  date: string;
  income: number;
  other_income: number;
}

export async function fetchMonthlyIncome(): Promise<MonthlyIncome[]> {
  const res = await fetch('/api/income');
  return res.json();
}

async function assertOk(res: Response, action: string): Promise<void> {
  if (res.ok) return;
  let detail = '';
  try {
    const body: unknown = await res.json();
    if (body && typeof body === 'object' && 'error' in body && typeof body.error === 'string') detail = body.error;
  } catch {
    /* non-JSON error body */
  }
  throw new Error(`${action} gagal (${res.status})${detail ? `: ${detail}` : ''}`);
}

export async function upsertMonthlyIncomeApi(record: Omit<MonthlyIncome, 'other_income' | 'period_id'> & { other_income?: number }): Promise<void> {
  const res = await fetch('/api/income', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(record),
  });
  await assertOk(res, 'Simpan income');
}

export async function updateMonthlyIncomeApi(periodId: number, record: Partial<MonthlyIncome>): Promise<void> {
  const res = await fetch(`/api/income/${periodId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(record),
  });
  await assertOk(res, 'Update income');
}

export async function deleteMonthlyIncomeApi(periodId: number): Promise<void> {
  const res = await fetch(`/api/income/${periodId}`, { method: 'DELETE' });
  await assertOk(res, 'Hapus income');
}

export interface RecurringTransaction {
  id: number;
  title: string;
  category: string;
  amount: number;
  type: 'cash' | 'credit_expense' | 'credit_payment';
  payment_method: string;
  done: boolean;
  active: boolean;
  end_date: string | null;
  created_at: string;
  goal_id?: number | null;
  goal_name?: string | null;
}

export async function fetchRecurringTransactions(): Promise<RecurringTransaction[]> {
  const res = await fetch('/api/recurring');
  return res.json();
}

export async function createRecurringTransaction(tx: Omit<RecurringTransaction, 'id'> & { goal_id?: number | null }): Promise<RecurringTransaction> {
  const res = await fetch('/api/recurring', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(tx),
  });
  await assertOk(res, 'Tambah recurring');
  return res.json();
}

export async function updateRecurringTransactionApi(id: number, tx: Partial<Omit<RecurringTransaction, 'id'>> & { goal_id?: number | null }): Promise<void> {
  const res = await fetch(`/api/recurring/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(tx),
  });
  await assertOk(res, 'Update recurring');
}

export async function deleteRecurringTransactionApi(id: number): Promise<void> {
  const res = await fetch(`/api/recurring/${id}`, { method: 'DELETE' });
  await assertOk(res, 'Hapus recurring');
}

export interface KickoffStatus {
  latestMonth: string | null;
  nextMonth: string | null;
  hasNextMonth: boolean;
}

export interface FinancialGoal {
  id: number;
  name: string;
  description: string;
  target_amount: number;
  current_amount: number;
  start_date: string;
  target_date: string;
  color: string;
  icon: string;
  completed: boolean;
  created_at: string;
  updated_at: string;
}

export async function fetchKickoffStatus(): Promise<KickoffStatus> {
  const res = await fetch('/api/kickoff');
  return res.json();
}

export interface KickoffResult {
  success: boolean;
  month: string;
  period_id: number;
  salary: number;
  preloaded: number;
}

export async function kickoffMonth(month: string, salary: number): Promise<KickoffResult> {
  const res = await fetch('/api/kickoff', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ month, salary }),
  });
  return res.json();
}

export interface ImportResult {
  imported: number;
  skipped: number;
  errors: number;
}

export async function importDataApi(type: 'transactions' | 'networth' | 'monthly_income', rows: any[]): Promise<ImportResult> {
  const res = await fetch('/api/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type, rows }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Import failed' }));
    throw new Error(err.error || 'Import failed');
  }
  return res.json();
}

// ─── Goals API ───────────────────────────────────────────────────────────────

export async function fetchGoals(): Promise<FinancialGoal[]> {
  const res = await fetch('/api/goals');
  return res.json();
}

export async function createGoalApi(goal: Omit<FinancialGoal, 'id' | 'completed' | 'created_at' | 'updated_at'>): Promise<{ id: number }> {
  const res = await fetch('/api/goals', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(goal),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to create goal' }));
    throw new Error(err.error || 'Failed to create goal');
  }
  return res.json();
}

export async function updateGoalApi(id: number, goal: Partial<FinancialGoal>): Promise<void> {
  const res = await fetch(`/api/goals/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(goal),
  });
  await assertOk(res, 'Update goal');
}

export async function deleteGoalApi(id: number): Promise<void> {
  const res = await fetch(`/api/goals/${id}`, { method: 'DELETE' });
  await assertOk(res, 'Hapus goal');
}

// ─── Investments API ─────────────────────────────────────────────────────────

export async function fetchInvestments(): Promise<Investment[]> {
  const res = await fetch('/api/investments');
  return res.json();
}

export async function fetchInvestment(id: number): Promise<Investment> {
  const res = await fetch(`/api/investments/${id}`);
  return res.json();
}

export async function createInvestmentApi(inv: Omit<Investment, 'id' | 'created_at' | 'updated_at'>): Promise<{ id: number }> {
  const res = await fetch('/api/investments', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(inv),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to create investment' }));
    throw new Error(err.error || 'Failed to create investment');
  }
  return res.json();
}

export async function updateInvestmentApi(id: number, inv: Partial<Investment>): Promise<void> {
  const res = await fetch(`/api/investments/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(inv),
  });
  await assertOk(res, 'Update investasi');
}

export async function deleteInvestmentApi(id: number): Promise<void> {
  const res = await fetch(`/api/investments/${id}`, { method: 'DELETE' });
  await assertOk(res, 'Hapus investasi');
}

export async function fetchPortfolioSummary(): Promise<PortfolioSummary> {
  const res = await fetch('/api/investments/summary');
  return res.json();
}

// ─── Home Assets API ──────────────────────────────────────────────────────────

import type { HomeAsset } from './home-assets';

export async function fetchAssets(): Promise<HomeAsset[]> {
  const res = await fetch('/api/assets');
  await assertOk(res, 'Muat aset rumah');
  return res.json();
}

export async function createAssetApi(payload: Record<string, unknown>): Promise<HomeAsset> {
  const res = await fetch('/api/assets', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Gagal menambah aset' }));
    throw new Error(err.error || 'Gagal menambah aset');
  }
  return res.json();
}

export async function updateAssetApi(id: number, payload: Record<string, unknown>): Promise<HomeAsset> {
  const res = await fetch(`/api/assets/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Gagal memperbarui aset' }));
    throw new Error(err.error || 'Gagal memperbarui aset');
  }
  const data = await res.json();
  return data.asset ?? data;
}

export async function deleteAssetApi(id: number): Promise<void> {
  const res = await fetch(`/api/assets/${id}`, { method: 'DELETE' });
  await assertOk(res, 'Hapus aset rumah');
}

export async function fetchAchievements(): Promise<any> {
  const res = await fetch('/api/achievements');
  if (!res.ok) {
    throw new Error('Failed to fetch achievements');
  }
  return res.json();
}

