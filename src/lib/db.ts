import Database from 'better-sqlite3';
import bcrypt from 'bcryptjs';
import path from 'path';
import { computePeriodDayInfo } from './period-days';
import { periodForDate } from './utils';

const DB_PATH = path.resolve('./data/financial.db');

// Category treated as saving (not expense) in savings-rate math (#235)
export const INVEST_CATEGORY = 'Invest';

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');

initSchema();

export function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS periods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      month TEXT NOT NULL UNIQUE,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      period_id INTEGER NOT NULL REFERENCES periods(id),
      date TEXT NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      amount REAL NOT NULL,
      currency TEXT NOT NULL DEFAULT 'IDR',
      type TEXT NOT NULL CHECK(type IN ('cash', 'credit_expense', 'credit_payment')),
      payment_method TEXT NOT NULL,
      done INTEGER NOT NULL DEFAULT 0,
      created_time TEXT
    );

    CREATE TABLE IF NOT EXISTS networth (
      period_id INTEGER PRIMARY KEY REFERENCES periods(id),
      date TEXT NOT NULL,
      total REAL NOT NULL,
      currency TEXT NOT NULL DEFAULT 'IDR',
      month_over_month_change REAL,
      month_over_month_pct REAL
    );

    CREATE TABLE IF NOT EXISTS networth_breakdown (
      period_id INTEGER NOT NULL REFERENCES periods(id),
      investment TEXT NOT NULL,
      value REAL NOT NULL,
      PRIMARY KEY (period_id, investment)
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      color TEXT NOT NULL DEFAULT '#3b82f6',
      monthly_limit REAL DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS monthly_income (
      period_id INTEGER PRIMARY KEY REFERENCES periods(id),
      date TEXT NOT NULL,
      income REAL NOT NULL DEFAULT 0,
      other_income REAL NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS recurring_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      amount REAL NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('cash', 'credit_expense', 'credit_payment')),
      payment_method TEXT NOT NULL DEFAULT 'Cash',
      done INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      end_date TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS goals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      target_amount REAL NOT NULL DEFAULT 0,
      current_amount REAL NOT NULL DEFAULT 0,
      start_date TEXT NOT NULL,
      target_date TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '#6366f1',
      icon TEXT NOT NULL DEFAULT 'savings',
      completed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS investments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      ticker TEXT NOT NULL DEFAULT '',
      type TEXT NOT NULL DEFAULT 'stock' CHECK(type IN ('stock', 'crypto', 'etf', 'bond', 'mutual_fund', 'real_estate', 'other')),
      quantity REAL NOT NULL DEFAULT 0,
      avg_purchase_price REAL NOT NULL DEFAULT 0,
      current_price REAL NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'IDR',
      platform TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      purchase_date TEXT NOT NULL DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS home_assets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      purchase_date TEXT,
      purchase_price REAL,
      current_value REAL,
      condition TEXT NOT NULL DEFAULT 'baik' CHECK(condition IN ('baru', 'baik', 'cukup', 'rusak')),
      location TEXT,
      quantity INTEGER NOT NULL DEFAULT 1,
      brand TEXT,
      notes TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'sold', 'disposed')),
      sold_date TEXT,
      sold_price REAL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_tx_period ON transactions(period_id);
    CREATE INDEX IF NOT EXISTS idx_tx_type ON transactions(type);
    CREATE INDEX IF NOT EXISTS idx_tx_date ON transactions(date);
    CREATE INDEX IF NOT EXISTS idx_goals_completed ON goals(completed);
    CREATE INDEX IF NOT EXISTS idx_investments_type ON investments(type);
    CREATE INDEX IF NOT EXISTS idx_home_assets_status ON home_assets(status);
    CREATE INDEX IF NOT EXISTS idx_home_assets_category ON home_assets(category);
  `);

  // Migrations for columns added after initial schema
  try { db.exec(`ALTER TABLE transactions ADD COLUMN notes TEXT DEFAULT ''`); } catch (_) { /* already exists */ }
  try { db.exec(`ALTER TABLE transactions ADD COLUMN receipt TEXT`); } catch (_) { /* already exists */ }
  try { db.exec('ALTER TABLE recurring_transactions ADD COLUMN end_date TEXT'); } catch (_) { /* already exists */ }
  try { db.exec('ALTER TABLE recurring_transactions ADD COLUMN created_at TEXT DEFAULT CURRENT_TIMESTAMP'); } catch (_) { /* already exists */ }
  try { db.exec('ALTER TABLE recurring_transactions ADD COLUMN goal_id INTEGER REFERENCES goals(id)'); } catch (_) { /* already exists */ }
  try { db.exec(`ALTER TABLE categories ADD COLUMN bucket TEXT DEFAULT ''`); } catch (_) { /* already exists */ }

  // Goal contribution ledger: one row per (goal, recurring, period) — idempotent kickoff
  db.exec(`
    CREATE TABLE IF NOT EXISTS goal_contributions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      goal_id INTEGER NOT NULL REFERENCES goals(id),
      recurring_id INTEGER NOT NULL REFERENCES recurring_transactions(id),
      period_id INTEGER NOT NULL REFERENCES periods(id),
      amount REAL NOT NULL,
      contributed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  try { db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_goal_contrib_unique ON goal_contributions(goal_id, recurring_id, period_id)'); } catch (_) { /* already exists */ }

  // Auth tables
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'viewer' CHECK(role IN ('admin', 'viewer')),
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
  `);

  // Seed default users (only if no users exist)
  const userCount = db.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number };
  if (userCount.count === 0) {
    const adminHash = bcrypt.hashSync('Deimon98', 10);
    const viewerHash = bcrypt.hashSync('viewer', 10);
    db.prepare('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)').run('chowderlatte', adminHash, 'admin');
    db.prepare('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)').run('viewer', viewerHash, 'viewer');
  }

  // KUR-29: BBRI.JK quote + TTM dividend cache (additive — existing tables untouched)
  db.exec(`
    CREATE TABLE IF NOT EXISTS bbri_quotes (
      symbol TEXT PRIMARY KEY,
      price REAL NOT NULL,
      prev_close REAL NOT NULL,
      ttm_dividend REAL NOT NULL DEFAULT 0,
      fetched_at TEXT NOT NULL,
      last_dividend_date TEXT,
      dividends_json TEXT
    );
  `);

  // KUR-40: AKSes (KSEI) portfolio snapshot cache (additive — existing tables untouched)
  db.exec(`
    CREATE TABLE IF NOT EXISTS ksei_snapshots (
      snapshot_date TEXT PRIMARY KEY,
      total_value REAL NOT NULL,
      breakdown_json TEXT NOT NULL,
      fetched_at TEXT NOT NULL
    );
  `);

  // FIN-022 (KUR-127 AC-2): persistent alert dismissal state (additive —
  // existing tables untouched). One row per dismissed alert key:
  //   anomaly → `a:{transaction_id}`   (stable SQLite row id, db.ts getAnomalies)
  //   budget  → `{period_id}:{category}` (identical to the legacy localStorage
  //             key format in alertsStore.ts / AlertsPanel.tsx — compatible)
  // Single-user app: no user column. Dismissals must outlive transaction
  // deletes/re-imports, so deliberately NO foreign keys / ON DELETE CASCADE
  // (KUR-129 checklist #2): an orphaned key is benign — a re-imported
  // transaction gets a new id and surfaces as a fresh alert.
  db.exec(`
    CREATE TABLE IF NOT EXISTS alert_state (
      alert_key TEXT PRIMARY KEY,
      dismissed_at TEXT NOT NULL
    );
  `);

  // FIN-022 lanjutan (KUR-132 ruling §2): alert preferences live in SQLite,
  // served through the same /api/alerts/state endpoint. Absent row = enabled
  // (ON) — the table ships empty and NO rows are seeded here, so behavior is
  // byte-identical to pre-prefs baseline until the user toggles something.
  db.exec(`
    CREATE TABLE IF NOT EXISTS alert_prefs (
      pref_key TEXT PRIMARY KEY,
      enabled  INTEGER NOT NULL DEFAULT 1
    );
  `);

  // KUR-42 prep (KUR-143): raw, shape-agnostic AKSes (KSEI) drill-down cache.
  // Payload is the response body stored VERBATIM (JSON string as received) —
  // field names in KUR-42 comments come from the minified SPA and have never
  // been seen in a 200 response, so no typed columns here. Parsing happens in
  // the wiring ticket, after the shape is verified live via
  // scripts/ksei-capture-fixtures.sh. Additive only — ksei_snapshots is
  // untouched. code='' for endpoints without a per-fund dimension; PK
  // (snapshot_date, kind, code) mirrors the capture dimensions.
  db.exec(`
    CREATE TABLE IF NOT EXISTS ksei_detail_snapshots (
      snapshot_date TEXT NOT NULL,
      kind TEXT NOT NULL,
      code TEXT NOT NULL DEFAULT '',
      payload_json TEXT NOT NULL,
      fetched_at TEXT NOT NULL,
      PRIMARY KEY (snapshot_date, kind, code)
    );
  `);

  // Jenius email ingest queue: parsed card-notification emails land here as
  // 'pending' and stay OUT of `transactions` until the user confirms them in
  // the EmailReviewModal (one card at a time on app open). message_id is the
  // IMAP Message-ID and is UNIQUE — that is the whole dedup story, so the
  // fetcher can re-scan the mailbox every run without double-inserting.
  db.exec(`
    CREATE TABLE IF NOT EXISTS pending_email_tx (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      message_id TEXT NOT NULL UNIQUE,
      source TEXT NOT NULL DEFAULT 'jenius',
      subject TEXT NOT NULL,
      tx_date TEXT NOT NULL,
      tx_time TEXT NOT NULL DEFAULT '',
      merchant TEXT NOT NULL DEFAULT '',
      amount REAL NOT NULL,
      card_last4 TEXT NOT NULL DEFAULT '',
      raw_excerpt TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
      transaction_id INTEGER,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_pending_email_status ON pending_email_tx(status, created_at)`);

  // tx_time shipped after the first queue rows existed — add it in place and
  // backfill from raw_excerpt (the email body is stored verbatim) so an
  // already-queued row still shows its clock time. Idempotent: only fills ''.
  const cols = db.prepare(`PRAGMA table_info(pending_email_tx)`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === 'tx_time')) {
    db.exec(`ALTER TABLE pending_email_tx ADD COLUMN tx_time TEXT NOT NULL DEFAULT ''`);
  }
  const missing = db
    .prepare(`SELECT id, tx_date, raw_excerpt FROM pending_email_tx WHERE tx_time = '' OR tx_time IS NULL`)
    .all() as Array<{ id: number; tx_date: string; raw_excerpt: string }>;
  const setTime = db.prepare(`UPDATE pending_email_tx SET tx_time = ? WHERE id = ?`);
  for (const row of missing) {
    const numbered = row.raw_excerpt.match(
      /\d{2}[\/\-.]\d{2}[\/\-.]\d{4}\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/
    );
    const named = row.raw_excerpt.match(
      /\d{1,2}\s+[A-Z]{3}[A-Za-z]*\s+\d{4}\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/
    );
    const g = numbered || named;
    if (!g) continue;
    setTime.run(`${g[1].padStart(2, '0')}:${g[2]}:${g[3] || '00'}`, row.id);
  }
}

// ─── Period helpers ─────────────────────────────────────────────────────────

export function getPeriodById(id: number) {
  return db.prepare('SELECT * FROM periods WHERE id = ?').get(id) as any;
}

export function getPeriodByMonth(month: string) {
  return db.prepare('SELECT * FROM periods WHERE month = ?').get(month) as any;
}

export function getAllPeriods() {
  return db.prepare('SELECT * FROM periods ORDER BY start_date ASC').all() as any[];
}

/** Get the active salary period (21st→20th cycle). Returns period row if it exists, null otherwise. */
export function getActivePeriod() {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + 1; // 1-12
  const d = now.getDate();

  let periodMonth: number, periodYear: number;
  if (d >= 21) {
    // New period starts — named after NEXT month
    periodMonth = m + 1;
    periodYear = y;
    if (periodMonth > 12) { periodMonth = 1; periodYear = y + 1; }
  } else {
    periodMonth = m;
    periodYear = y;
  }

  const monthNames = ['January','February','March','April','May','June',
    'July','August','September','October','November','December'];
  const monthStr = `${monthNames[periodMonth - 1]} ${periodYear}`;
  return db.prepare('SELECT * FROM periods WHERE month = ?').get(monthStr) as any;
}

/** Get active period ID. Returns null if period doesn't exist yet. */
export function getActivePeriodId(): number | null {
  const p = getActivePeriod();
  return p ? p.id : null;
}

/** Ensure a period row exists for the given month string. Returns the period id. */
export function ensurePeriod(month: string): number {
  let p = db.prepare('SELECT id FROM periods WHERE month = ?').get(month) as any;
  if (p) return p.id;

  // Compute dates from month name
  const monthNames = ['January','February','March','April','May','June',
    'July','August','September','October','November','December'];
  // Also handle alternate spellings
  const altNames: Record<string,string> = { 'Oktober': 'October' };

  const parts = month.split(' ');
  if (parts.length !== 2) throw new Error(`Cannot parse month: "${month}"`);
  let idx = monthNames.indexOf(parts[0]);
  if (idx === -1) idx = monthNames.indexOf(altNames[parts[0]] || '');
  if (idx === -1) throw new Error(`Unknown month name: "${parts[0]}"`);
  const year = parseInt(parts[1], 10);
  const m = idx + 1;

  const endDate = `${year}-${String(m).padStart(2,'0')}-20`;
  let prevM = m - 1, prevY = year;
  if (prevM === 0) { prevM = 12; prevY = year - 1; }
  const startDate = `${prevY}-${String(prevM).padStart(2,'0')}-21`;

  db.prepare('INSERT INTO periods (month, start_date, end_date) VALUES (?, ?, ?)').run(month, startDate, endDate);
  return (db.prepare('SELECT id FROM periods WHERE month = ?').get(month) as any).id;
}

// ─── Transactions CRUD ──────────────────────────────────────────────────────

export function getTransactions(filters?: { periodId?: number; type?: string; search?: string; category?: string }) {
  let sql = 'SELECT * FROM transactions WHERE 1=1';
  const params: any[] = [];
  if (filters?.periodId) {
    sql += ' AND period_id = ?';
    params.push(filters.periodId);
  }
  if (filters?.type) {
    sql += ' AND type = ?';
    params.push(filters.type);
  }
  if (filters?.search) {
    sql += ' AND (title LIKE ? OR category LIKE ?)';
    params.push(`%${filters.search}%`, `%${filters.search}%`);
  }
  if (filters?.category) {
    sql += ' AND category = ?';
    params.push(filters.category);
  }
  sql += ' ORDER BY COALESCE(created_time, date) DESC';
  return db.prepare(sql).all(...params) as any[];
}

export function getTransactionById(id: number) {
  return db.prepare('SELECT * FROM transactions WHERE id = ?').get(id) as any;
}

/** All transactions whose created_time (or date fallback) falls on the given YYYY-MM-DD day. */
export function getTransactionsByDate(day: string) {
  return db.prepare(`
    SELECT * FROM transactions
    WHERE SUBSTR(COALESCE(created_time, date), 1, 10) = ?
    ORDER BY created_time DESC
  `).all(day) as any[];
}

function normalizeTx(tx: any) {
  const copy = { ...tx };
  if (typeof copy.done === 'boolean') copy.done = copy.done ? 1 : 0;
  if (copy.notes === undefined) copy.notes = '';
  if (!copy.currency) copy.currency = 'IDR';
  return copy;
}

export function insertTransaction(tx: Omit<any, 'id'>) {
  const normalized = normalizeTx(tx);
  if (!normalized.created_time) normalized.created_time = new Date().toISOString();
  const stmt = db.prepare(`
    INSERT INTO transactions (period_id, date, title, category, amount, currency, type, payment_method, done, created_time, notes)
    VALUES (@period_id, @date, @title, @category, @amount, @currency, @type, @payment_method, @done, @created_time, @notes)
  `);
  const result = stmt.run(normalized);
  return result.lastInsertRowid as number;
}

const TRANSACTION_UPDATABLE = new Set([
  'period_id',
  'date',
  'title',
  'category',
  'amount',
  'currency',
  'type',
  'payment_method',
  'done',
  'created_time',
  'notes',
]);
const TRANSACTION_TYPES = new Set(['cash', 'credit_expense', 'credit_payment']);

function sanitizeTxUpdates(tx: Partial<any>): Record<string, any> {
  const copy: Record<string, any> = {};
  for (const k of Object.keys(tx)) {
    if (!TRANSACTION_UPDATABLE.has(k)) continue;
    const val = (tx as Record<string, any>)[k];
    if (val === undefined) continue;
    copy[k] = val;
  }
  if ('done' in copy) {
    if (typeof copy.done === 'boolean') copy.done = copy.done ? 1 : 0;
    else copy.done = Number(copy.done) ? 1 : 0;
  }
  if (copy.notes === null) copy.notes = '';
  if ('currency' in copy && !copy.currency) copy.currency = 'IDR';

  if ('amount' in copy) {
    copy.amount = Number(copy.amount);
    if (!Number.isFinite(copy.amount) || copy.amount <= 0) {
      throw new Error('Amount must be a positive number');
    }
  }
  if ('title' in copy) {
    if (typeof copy.title !== 'string' || !copy.title.trim()) {
      throw new Error('Title cannot be empty');
    }
    copy.title = copy.title.trim();
  }
  if ('category' in copy) {
    if (typeof copy.category !== 'string' || !copy.category.trim()) {
      throw new Error('Category cannot be empty');
    }
    copy.category = copy.category.trim();
  }
  if ('type' in copy && !TRANSACTION_TYPES.has(copy.type)) {
    throw new Error('Invalid transaction type');
  }
  if ('period_id' in copy) {
    copy.period_id = Number(copy.period_id);
    if (!Number.isInteger(copy.period_id) || copy.period_id <= 0) {
      throw new Error('period_id must be a positive integer');
    }
  }
  for (const [k, v] of Object.entries(copy)) {
    if (v !== null && typeof v === 'object') {
      throw new Error(`Invalid value for ${k}`);
    }
  }
  return copy;
}

export function updateTransaction(id: number, tx: Partial<any>) {
  // Whitelist updatable columns & only touch keys explicitly provided so partial
  // updates (e.g. toggling `done`) never wipe `notes` or crash on joined fields.
  const clean = sanitizeTxUpdates(tx);
  const fields = Object.keys(clean);
  if (fields.length === 0) return;
  const setClause = fields.map((f) => `${f} = @${f}`).join(', ');
  const stmt = db.prepare(`UPDATE transactions SET ${setClause} WHERE id = @id`);
  try {
    stmt.run({ ...clean, id });
  } catch (e: any) {
    const m = /NOT NULL constraint failed: transactions\.(\w+)/.exec(e.message || '');
    if (m) throw new Error(`${m[1]} cannot be empty`);
    throw e;
  }
}

export function deleteTransaction(id: number) {
  db.prepare('DELETE FROM transactions WHERE id = ?').run(id);
}

/** Set or clear a transaction's receipt filename (managed via /api/receipts). */
export function setTransactionReceipt(id: number, receipt: string | null) {
  db.prepare('UPDATE transactions SET receipt = ? WHERE id = ?').run(receipt, id);
}

export function getTransactionIdByReceipt(receipt: string) {
  const row = db.prepare('SELECT id FROM transactions WHERE receipt = ?').get(receipt) as any;
  return row?.id ?? null;
}

export function deleteTransactionsBulk(ids: number[]) {
  if (ids.length === 0) return;
  const placeholders = ids.map(() => '?').join(',');
  db.prepare(`DELETE FROM transactions WHERE id IN (${placeholders})`).run(...ids);
}

export function updateTransactionsBulk(ids: number[], updates: Partial<any>) {
  if (ids.length === 0) return { changes: 0 };
  const clean = sanitizeTxUpdates(updates);
  const fields = Object.keys(clean);
  if (fields.length === 0) return { changes: 0 };
  const setParts = fields.map((f) => `${f} = ?`);
  const setClause = setParts.join(', ');
  const idPlaceholders = ids.map(() => '?').join(',');
  const values = fields.map((f) => clean[f]);
  const stmt = db.prepare(`UPDATE transactions SET ${setClause} WHERE id IN (${idPlaceholders})`);
  const result = stmt.run(...values, ...ids);
  return { changes: result.changes };
}

export function findDuplicateTransaction(tx: { title: string; amount: number; category: string; type: string }, hours = 24) {
  const since = new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
  const row = db.prepare(
    `SELECT id FROM transactions WHERE title = ? AND amount = ? AND category = ? AND type = ? AND created_time > ? LIMIT 1`
  ).get(tx.title, tx.amount, tx.category, tx.type, since);
  return row ? (row as any).id : null;
}

// ─── Networth CRUD ──────────────────────────────────────────────────────────

export function getNetworth() {
  const rows = db.prepare(`
    SELECT n.*, p.month, p.start_date, p.end_date
    FROM networth n JOIN periods p ON n.period_id = p.id
    ORDER BY p.start_date ASC
  `).all() as any[];
  for (const row of rows) {
    const breakdown = db.prepare('SELECT investment, value FROM networth_breakdown WHERE period_id = ?').all(row.period_id) as any[];
    row.breakdown = Object.fromEntries(breakdown.map((b) => [b.investment, b.value]));
  }
  return rows;
}

export function getNetworthByPeriod(periodId: number) {
  const row = db.prepare(`
    SELECT n.*, p.month, p.start_date, p.end_date
    FROM networth n JOIN periods p ON n.period_id = p.id
    WHERE n.period_id = ?
  `).get(periodId) as any;
  if (!row) return null;
  const breakdown = db.prepare('SELECT investment, value FROM networth_breakdown WHERE period_id = ?').all(periodId) as any[];
  row.breakdown = Object.fromEntries(breakdown.map((b) => [b.investment, b.value]));
  return row;
}

export function upsertNetworth(record: any) {
  const safeRecord = {
    period_id: record.period_id,
    date: record.date,
    total: record.total,
    currency: record.currency || 'IDR',
    month_over_month_change: record.month_over_month_change ?? null,
    month_over_month_pct: record.month_over_month_pct ?? null,
  };
  const existing = db.prepare('SELECT period_id FROM networth WHERE period_id = ?').get(record.period_id);
  if (existing) {
    db.prepare(`
      UPDATE networth SET date = @date, total = @total, currency = @currency,
      month_over_month_change = @month_over_month_change, month_over_month_pct = @month_over_month_pct
      WHERE period_id = @period_id
    `).run(safeRecord);
    db.prepare('DELETE FROM networth_breakdown WHERE period_id = ?').run(record.period_id);
  } else {
    db.prepare(`
      INSERT INTO networth (period_id, date, total, currency, month_over_month_change, month_over_month_pct)
      VALUES (@period_id, @date, @total, @currency, @month_over_month_change, @month_over_month_pct)
    `).run(safeRecord);
  }
  const insertBreakdown = db.prepare(`
    INSERT INTO networth_breakdown (period_id, investment, value) VALUES (@period_id, @investment, @value)
  `);
  for (const [investment, value] of Object.entries(record.breakdown || {})) {
    insertBreakdown.run({ period_id: record.period_id, investment, value: value as number });
  }
}

export function deleteNetworth(periodId: number) {
  db.prepare('DELETE FROM networth WHERE period_id = ?').run(periodId);
}

// ─── Categories CRUD ───────────────────────────────────────────────────────

export function getCategories() {
  return db.prepare('SELECT * FROM categories ORDER BY name ASC').all() as any[];
}

export function getCategoryById(id: number) {
  return db.prepare('SELECT * FROM categories WHERE id = ?').get(id) as any;
}

export function getCategoryByName(name: string) {
  return db.prepare('SELECT * FROM categories WHERE name = ? COLLATE NOCASE').get(name) as any;
}

/**
 * Count active alerts for the current period — anomaly alerts (server-side
 * detection) + budget alerts (over-limit AND the 80–99% "approaching" band).
 * Used by Layout to badge the bell.
 *
 * FIN-022 lanjutan (KUR-132 §3): the approaching band now counts server-side
 * under the SAME rules as AlertsPanel (≥80% of limit; approaching skipped
 * when all category spend is recurring). The rules live in
 * classifyBudgetAlert() — this count and the client list share one source of
 * truth, so the SSR badge and the hydrated client count agree (AC-8).
 *
 * Alert preferences (KUR-132 §2) filter here too: a family toggled OFF
 * (`alert_prefs` table, absent row = ON) drops out of the badge exactly as
 * it drops from the client list. Dismissals (`alert_state`) are excluded.
 */
export function getActiveAlertCount(): number {
  try {
    const periodId = getActivePeriodId();
    if (periodId == null) return 0;

    const prefs = getAlertPrefs();

    const count = getAnomalies(periodId).filter((a) => {
      if (isAlertKeyDismissed(`a:${a.id}`)) return false;
      // category_outlier is never produced by getAnomalies() (KUR-132 §3);
      // anomalyPrefFamily returns null for it → stays visible, not filtered.
      const family = anomalyPrefFamily(a.reason);
      return family == null || prefs[family];
    }).length;

    let extra = 0;

    const txRows = db.prepare(`
      SELECT t.category AS cat, t.title AS title, t.amount AS amount
      FROM transactions t
      WHERE t.period_id = ? AND t.done = 1
        AND t.type IN ('cash', 'credit_expense')
    `).all(periodId) as { cat: string; title: string; amount: number }[];

    if (txRows.length > 0) {
      const limits: Record<string, number> = {};
      for (const c of getCategories() as any[]) {
        if (c.monthly_limit > 0) limits[c.name] = c.monthly_limit;
      }

      // Same recurring rule as AlertsPanel: active recurring titles,
      // lowercased; a category whose spend is entirely recurring never
      // alerts "approaching" (over-limit still alerts).
      const recurringSet = new Set(
        (getRecurringTransactions() as any[])
          .filter((r) => r.active)
          .map((r) => String(r.title).toLowerCase()),
      );

      const catTotal: Record<string, number> = {};
      const catDiscretionary: Record<string, number> = {};
      for (const t of txRows) {
        catTotal[t.cat] = (catTotal[t.cat] || 0) + t.amount;
        if (!recurringSet.has(String(t.title).toLowerCase())) {
          catDiscretionary[t.cat] = (catDiscretionary[t.cat] || 0) + t.amount;
        }
      }

      for (const [cat, total] of Object.entries(catTotal)) {
        const limit = limits[cat];
        if (!limit) continue;
        const cls = classifyBudgetAlert(total, limit, (catDiscretionary[cat] ?? 0) === 0);
        if (!cls) continue;
        if (!prefs[cls.family]) continue;
        if (isAlertKeyDismissed(`${periodId}:${cat}`)) continue;
        extra++;
      }
    }

    return count + extra;
  } catch (err) {
    // FIN-022 (KUR-129 checklist #8): don't let a DB error masquerade as a
    // clean badge-0 — log it, then degrade to 0 as before.
    console.error('getActiveAlertCount failed:', err);
    return 0;
  }
}

// ─── Alert dismissal state (FIN-022 / KUR-127 AC-2) ─────────────────────────
// Single-user persistence for dismissed alerts. Keys are stable across
// renders and months: anomaly `a:{tx_id}`, budget `{period_id}:{category}`.

export function getDismissedAlertKeys(): string[] {
  return db
    .prepare('SELECT alert_key FROM alert_state')
    .all()
    .map((r: any) => r.alert_key as string);
}

export function isAlertKeyDismissed(key: string): boolean {
  return (
    db.prepare('SELECT 1 FROM alert_state WHERE alert_key = ?').get(key) != null
  );
}

/** Dismiss a batch of alert keys (idempotent; single transaction). */
export function dismissAlertKeys(keys: string[], dismissedAt?: string): void {
  if (!keys.length) return;
  const ts = dismissedAt ?? new Date().toISOString();
  const stmt = db.prepare(
    'INSERT INTO alert_state (alert_key, dismissed_at) VALUES (?, ?) ' +
      'ON CONFLICT(alert_key) DO NOTHING',
  );
  const run = db.transaction((ks: string[]) => {
    for (const k of ks) stmt.run(k, ts);
  });
  run(keys);
}

/** Restore (un-dismiss) a batch of alert keys. Returns rows removed. */
export function restoreAlertKeys(keys: string[]): number {
  if (!keys.length) return 0;
  const stmt = db.prepare('DELETE FROM alert_state WHERE alert_key = ?');
  const run = db.transaction((ks: string[]) => {
    let n = 0;
    for (const k of ks) n += stmt.run(k).changes;
    return n;
  });
  return run(keys);
}

// ─── Alert preferences (FIN-022 lanjutan / KUR-132 ruling §2+§3) ────────────
// Flat allow-list of exactly the four alert families that are actually
// produced (KUR-132 §3: no master switch, no "category outlier" —
// getAnomalies() never pushes that reason). Absent row = enabled; the table
// ships empty and no rows are seeded, so an untouched install behaves
// identically to the pre-prefs baseline. Prefs are a VIEW filter only —
// toggling never writes or deletes alert_state.
//
// The family keys and the ≥80%/all-recurring classification rules live in
// alertRules.ts (client-safe, imported by AlertsPanel) — one source of truth
// for server count and client list alike. Only the SQLite plumbing is here.

export {
  ALERT_PREF_KEYS,
  DEFAULT_ALERT_PREFS,
  anomalyPrefFamily,
  classifyBudgetAlert,
  type AlertPrefKey,
  type BudgetAlertClass,
} from './alertRules';

import {
  ALERT_PREF_KEYS,
  DEFAULT_ALERT_PREFS,
  anomalyPrefFamily,
  classifyBudgetAlert,
  type AlertPrefKey,
} from './alertRules';

/** Map pref_key → enabled. Absent rows default to true (absent = ON). */
export function getAlertPrefs(): Record<AlertPrefKey, boolean> {
  const prefs = { ...DEFAULT_ALERT_PREFS };
  const rows = db
    .prepare('SELECT pref_key, enabled FROM alert_prefs')
    .all() as { pref_key: string; enabled: number }[];
  for (const row of rows) {
    if (row.pref_key in prefs) prefs[row.pref_key as AlertPrefKey] = row.enabled !== 0;
  }
  return prefs;
}

/** Set exactly one pref. Returns the persisted boolean. Unknown keys throw. */
export function setAlertPref(key: AlertPrefKey, enabled: boolean): boolean {
  if (!ALERT_PREF_KEYS.includes(key)) {
    throw new Error(`Unknown alert pref key: ${key}`);
  }
  db.prepare(
    'INSERT INTO alert_prefs (pref_key, enabled) VALUES (?, ?) ' +
      'ON CONFLICT(pref_key) DO UPDATE SET enabled = excluded.enabled',
  ).run(key, enabled ? 1 : 0);
  return enabled;
}

const CATEGORY_COLORS = [
  '#ef4444', '#f97316', '#f59e0b', '#84cc16', '#22c55e',
  '#10b981', '#14b8a6', '#06b6d4', '#0ea5e9', '#3b82f6',
  '#6366f1', '#8b5cf6', '#a855f7', '#d946ef', '#ec4899',
  '#f43f5e', '#78716c', '#475569',
];

// ponytail: deterministic hash color; upgrade = smarter palette (oklch spread) when categories > 18
export function ensureCategory(name: string): number | null {
  const trimmed = name.trim();
  if (!trimmed) return null;
  const existing = db.prepare('SELECT id FROM categories WHERE name = ?').get(trimmed) as { id: number } | undefined;
  if (existing) return existing.id;
  let hash = 0;
  for (let i = 0; i < trimmed.length; i++) hash = (hash * 31 + trimmed.charCodeAt(i)) >>> 0;
  const color = CATEGORY_COLORS[hash % CATEGORY_COLORS.length];
  const result = db.prepare('INSERT INTO categories (name, color, monthly_limit) VALUES (?, ?, 0)').run(trimmed, color);
  return result.lastInsertRowid as number;
}

export function insertCategory(cat: { name: string; color: string; monthly_limit?: number; bucket?: string }) {
  const stmt = db.prepare(`
    INSERT INTO categories (name, color, monthly_limit, bucket)
    VALUES (@name, @color, @monthly_limit, @bucket)
  `);
  const result = stmt.run({
    name: cat.name,
    color: cat.color,
    monthly_limit: cat.monthly_limit ?? 0,
    bucket: cat.bucket ?? '',
  });
  return result.lastInsertRowid as number;
}

export function updateCategory(id: number, cat: Partial<{ name: string; color: string; monthly_limit: number; bucket: string }>) {
  const fields = Object.keys(cat).filter((k) => k !== 'id');
  if (fields.length === 0) return;
  const setClause = fields.map((f) => `${f} = @${f}`).join(', ');
  const stmt = db.prepare(`UPDATE categories SET ${setClause} WHERE id = @id`);
  stmt.run({ ...cat, id });
}

export function deleteCategory(id: number) {
  db.prepare('DELETE FROM categories WHERE id = ?').run(id);
}

/**
 * Merge one category into another: rewrites the category name on every
 * transaction and recurring template (case-insensitive match, because
 * historical rows carry case variants), then deletes the source row.
 * The target keeps its own color and monthly_limit.
 * ponytail: home_assets.category is a separate domain (asset kinds, not spend
 * categories) and intentionally untouched; add when users merge asset kinds.
 */
export function mergeCategories(sourceId: number, targetId: number) {
  const source = getCategoryById(sourceId);
  const target = getCategoryById(targetId);
  if (!source || !target) throw new Error('Category not found');
  if (sourceId === targetId) throw new Error('Cannot merge a category into itself');
  const run = db.transaction(() => {
    const tx = db
      .prepare('UPDATE transactions SET category = ? WHERE category = ? COLLATE NOCASE')
      .run(target.name, source.name);
    const rec = db
      .prepare('UPDATE recurring_transactions SET category = ? WHERE category = ? COLLATE NOCASE')
      .run(target.name, source.name);
    db.prepare('DELETE FROM categories WHERE id = ?').run(sourceId);
    return { transactionsMoved: tx.changes, recurringMoved: rec.changes };
  });
  return run();
}

// ─── Monthly Summary ────────────────────────────────────────────────────────

export function getMonthlySummary() {
  // Iterate over periods that have transactions
  const periodRows = db.prepare(`
    SELECT DISTINCT p.id, p.month, p.start_date, p.end_date
    FROM periods p
    INNER JOIN transactions t ON t.period_id = p.id
    ORDER BY p.start_date ASC
  `).all() as any[];

  // Fetch monthly_income once for all periods
  const incomeRows = db.prepare('SELECT period_id, income FROM monthly_income').all() as any[];
  const incomeMap = new Map<number, number>();
  for (const r of incomeRows) {
    incomeMap.set(r.period_id, r.income || 0);
  }

  const summaries = [];
  for (const p of periodRows) {
    const tx = db.prepare('SELECT * FROM transactions WHERE period_id = ? AND done = 1').all(p.id) as any[];
    const cash = tx.filter((t) => t.type === 'cash').reduce((s, t) => s + t.amount, 0);
    const credit_payment = tx.filter((t) => t.type === 'credit_payment').reduce((s, t) => s + t.amount, 0);
    const credit_expenses = tx.filter((t) => t.type === 'credit_expense').reduce((s, t) => s + t.amount, 0);
    const total_outcome = cash + credit_payment;
    // Invest category is saving, not expense — track separately (#235)
    const invest_total = tx.filter((t) => t.category === INVEST_CATEGORY).reduce((s, t) => s + t.amount, 0);

    const nw = db.prepare('SELECT total FROM networth WHERE period_id = ?').get(p.id) as any;

    const category_totals: Record<string, number> = {};
    tx.filter((t) => t.type === 'cash' || t.type === 'credit_expense' || t.type === 'credit_payment').forEach((t) => {
      category_totals[t.category] = (category_totals[t.category] || 0) + t.amount;
    });

    const income = incomeMap.get(p.id) || 0;
    const savings = income - (total_outcome - invest_total);
    const savings_rate_pct = income > 0 ? Number(((savings / income) * 100).toFixed(2)) : 0;

    summaries.push({
      period_id: p.id,
      month: p.month,
      date: p.start_date,
      start_date: p.start_date,
      end_date: p.end_date,
      income,
      outcome: { cash, credit_payment, credit_expenses, total: total_outcome },
      invest_total,
      savings,
      savings_rate_pct,
      networth: nw?.total || 0,
      category_totals,
    });
  }
  return summaries;
}

// ─── Monthly Income CRUD ────────────────────────────────────────────────────

export function getMonthlyIncome() {
  return db.prepare(`
    SELECT mi.*, p.month, p.start_date, p.end_date
    FROM monthly_income mi JOIN periods p ON mi.period_id = p.id
    ORDER BY p.start_date ASC
  `).all() as any[];
}

export function getMonthlyIncomeByPeriod(periodId: number) {
  return db.prepare(`
    SELECT mi.*, p.month, p.start_date, p.end_date
    FROM monthly_income mi JOIN periods p ON mi.period_id = p.id
    WHERE mi.period_id = ?
  `).get(periodId) as any;
}

export function upsertMonthlyIncome(record: { period_id: number; date: string; income: number; other_income?: number }) {
  const existing = db.prepare('SELECT period_id FROM monthly_income WHERE period_id = ?').get(record.period_id);
  if (existing) {
    db.prepare(`
      UPDATE monthly_income SET date = @date, income = @income, other_income = @other_income WHERE period_id = @period_id
    `).run({
      period_id: record.period_id,
      date: record.date,
      income: record.income,
      other_income: record.other_income ?? 0,
    });
  } else {
    db.prepare(`
      INSERT INTO monthly_income (period_id, date, income, other_income)
      VALUES (@period_id, @date, @income, @other_income)
    `).run({
      period_id: record.period_id,
      date: record.date,
      income: record.income,
      other_income: record.other_income ?? 0,
    });
  }
}

export function deleteMonthlyIncome(periodId: number) {
  db.prepare('DELETE FROM monthly_income WHERE period_id = ?').run(periodId);
}

// ─── Recurring Transactions ─────────────────────────────────────────────────

export function getRecurringTransactions() {
  return db.prepare(`
    SELECT r.*, g.name AS goal_name
    FROM recurring_transactions r
    LEFT JOIN goals g ON g.id = r.goal_id
    ORDER BY r.active DESC, r.created_at ASC
  `).all() as any[];
}

/**
 * Idempotent goal contribution: insert-or-ignore into ledger, bump goal
 * current_amount only when the ledger row is new. Skips completed goals.
 * ponytail: single-recurring-per-goal links; migrate to a link table if a
 * recurring ever needs to feed multiple goals.
 */
export function contributeToGoal(goalId: number, recurringId: number, periodId: number, amount: number): boolean {
  const goal = db.prepare('SELECT completed, target_amount, current_amount FROM goals WHERE id = ?').get(goalId) as any;
  if (!goal || goal.completed === 1) return false;
  const res = db.prepare(`
    INSERT OR IGNORE INTO goal_contributions (goal_id, recurring_id, period_id, amount)
    VALUES (?, ?, ?, ?)
  `).run(goalId, recurringId, periodId, amount);
  if (res.changes === 0) return false; // already contributed this period
  const newCurrent = Number(goal.current_amount) + Number(amount);
  const nowCompleted = newCurrent >= Number(goal.target_amount) ? 1 : 0;
  db.prepare('UPDATE goals SET current_amount = ?, completed = COALESCE(?, completed), updated_at = CURRENT_TIMESTAMP WHERE id = ?')
    .run(newCurrent, nowCompleted, goalId);
  return true;
}

export function getRecurringTransactionById(id: number) {
  return db.prepare('SELECT * FROM recurring_transactions WHERE id = ?').get(id) as any;
}

export function insertRecurringTransaction(tx: Omit<any, 'id'>) {
  const stmt = db.prepare(`
    INSERT INTO recurring_transactions (title, category, amount, type, payment_method, done, active, end_date, created_at, goal_id)
    VALUES (@title, @category, @amount, @type, @payment_method, @done, @active, @end_date, @created_at, @goal_id)
  `);
  const result = stmt.run({
    title: tx.title,
    category: tx.category,
    amount: Number(tx.amount),
    type: tx.type,
    payment_method: tx.payment_method || 'Cash',
    done: tx.done ? 1 : 0,
    active: tx.active !== false ? 1 : 0,
    end_date: tx.end_date || null,
    created_at: tx.created_at || new Date().toISOString(),
    goal_id: tx.goal_id ?? null,
  });
  return result.lastInsertRowid as number;
}

const RECURRING_UPDATABLE = new Set([
  'title', 'category', 'amount', 'type', 'payment_method',
  'done', 'active', 'end_date', 'created_at', 'goal_id',
]);

export function updateRecurringTransaction(id: number, tx: Partial<any>) {
  const copy: Record<string, any> = { ...tx };
  delete copy.id;
  // Drop fields that are not real columns (e.g. joined goal_name) so a stale
  // or sloppy client payload can never reach the bind layer as an object.
  for (const k of Object.keys(copy)) {
    if (!RECURRING_UPDATABLE.has(k)) delete copy[k];
  }
  if (typeof copy.active === 'boolean') copy.active = copy.active ? 1 : 0;
  if (typeof copy.done === 'boolean') copy.done = copy.done ? 1 : 0;
  if (copy.amount !== undefined) {
    copy.amount = Number(copy.amount);
    if (!Number.isFinite(copy.amount)) {
      throw new Error('Amount must be a valid number');
    }
  }
  if (copy.goal_id !== undefined && copy.goal_id !== null) {
    copy.goal_id = Number(copy.goal_id);
    if (!Number.isInteger(copy.goal_id)) {
      throw new Error('goal_id must be an integer or null');
    }
  }
  const fields = Object.keys(copy).filter((k) => copy[k] !== undefined);
  if (fields.length === 0) return;
  const setClause = fields.map((f) => `${f} = @${f}`).join(', ');
  const stmt = db.prepare(`UPDATE recurring_transactions SET ${setClause} WHERE id = @id`);
  try {
    stmt.run({ ...copy, id });
  } catch (e: any) {
    // Surface constraint failures as actionable messages instead of raw SQL errors.
    const m = /NOT NULL constraint failed: recurring_transactions\.(\w+)/.exec(e.message || '');
    if (m) throw new Error(`${m[1]} cannot be empty`);
    throw e;
  }
}

export function deleteRecurringTransaction(id: number) {
  db.prepare('DELETE FROM recurring_transactions WHERE id = ?').run(id);
}

// ─── Networth MoM ───────────────────────────────────────────────────────────

export function recalcNetworthMoM() {
  const rows = db.prepare(`
    SELECT n.period_id, n.total, p.start_date
    FROM networth n JOIN periods p ON n.period_id = p.id
    ORDER BY p.start_date ASC
  `).all() as any[];
  let prev: number | null = null;
  for (const row of rows) {
    if (prev === null) {
      db.prepare('UPDATE networth SET month_over_month_change = NULL, month_over_month_pct = NULL WHERE period_id = ?').run(row.period_id);
    } else {
      const change = Number((row.total - prev).toFixed(2));
      const pct = prev > 0 ? Number(((row.total - prev) / prev * 100).toFixed(2)) : null;
      db.prepare('UPDATE networth SET month_over_month_change = ?, month_over_month_pct = ? WHERE period_id = ?').run(change, pct, row.period_id);
    }
    prev = row.total;
  }
}

// ─── Goals CRUD ────────────────────────────────────────────────────────────

export function getGoals() {
  return db.prepare('SELECT * FROM goals ORDER BY completed ASC, target_date ASC').all() as any[];
}

export function getGoalById(id: number) {
  return db.prepare('SELECT * FROM goals WHERE id = ?').get(id) as any;
}

export function insertGoal(goal: {
  name: string;
  description?: string;
  target_amount: number;
  current_amount?: number;
  start_date: string;
  target_date: string;
  color?: string;
  icon?: string;
}) {
  const stmt = db.prepare(`
    INSERT INTO goals (name, description, target_amount, current_amount, start_date, target_date, color, icon, completed, updated_at)
    VALUES (@name, @description, @target_amount, @current_amount, @start_date, @target_date, @color, @icon, 0, CURRENT_TIMESTAMP)
  `);
  const result = stmt.run({
    name: goal.name,
    description: goal.description ?? '',
    target_amount: Number(goal.target_amount),
    current_amount: Number(goal.current_amount ?? 0),
    start_date: goal.start_date,
    target_date: goal.target_date,
    color: goal.color ?? '#6366f1',
    icon: goal.icon ?? 'savings',
  });
  return result.lastInsertRowid as number;
}

export function updateGoal(id: number, goal: Partial<{
  name: string;
  description: string;
  target_amount: number;
  current_amount: number;
  start_date: string;
  target_date: string;
  color: string;
  icon: string;
  completed: boolean;
}>) {
  const copy: Record<string, any> = { ...goal };
  delete copy.id;
  if (typeof copy.completed === 'boolean') copy.completed = copy.completed ? 1 : 0;
  const fields = Object.keys(copy).filter((k) => copy[k] !== undefined);
  if (fields.length === 0) return;
  const setClause = fields.map((f) => `${f} = @${f}`).join(', ');
  const stmt = db.prepare(`UPDATE goals SET ${setClause}, updated_at = CURRENT_TIMESTAMP WHERE id = @id`);
  stmt.run({ ...copy, id });
}

export function deleteGoal(id: number) {
  db.prepare('DELETE FROM goals WHERE id = ?').run(id);
}

// ─── Analytics helpers ──────────────────────────────────────────────────────

export function getDailySpending(periodId: number) {
  return db.prepare(`
    SELECT
      SUBSTR(COALESCE(created_time, date), 1, 10) AS day,
      COUNT(*) AS tx_count,
      SUM(CASE WHEN done = 1 THEN amount ELSE 0 END) AS paid_amount,
      SUM(amount) AS total_amount
    FROM transactions
    WHERE period_id = ?
    GROUP BY day
    ORDER BY day ASC
  `).all(periodId) as any[];
}

export function getDayOfWeekSpending() {
  return db.prepare(`
    SELECT
      CAST(strftime('%w', COALESCE(created_time, date)) AS INTEGER) AS dow,
      COUNT(*) AS tx_count,
      SUM(CASE WHEN done = 1 THEN amount ELSE 0 END) AS paid_amount,
      AVG(CASE WHEN done = 1 THEN amount ELSE 0 END) AS avg_paid
    FROM transactions
    WHERE done = 1
    GROUP BY dow
    ORDER BY dow ASC
  `).all() as any[];
}

// ============================================================
// Spending Streaks — gamify no-spend days
// "No-spend day" = a calendar day with zero discretionary spending
//   (discretionary = cash or credit_expense, excludes credit_payment
//    which is just moving money between accounts, not real spending)
// ============================================================

export interface StreakDay {
  date: string;          // YYYY-MM-DD
  dow: number;           // 0=Sun .. 6=Sat
  isNoSpend: boolean;
  txCount: number;
  total: number;
}

export interface DayOfWeekPattern {
  dow: number;           // 0=Sun .. 6=Sat
  label: string;
  spendDays: number;     // distinct days with spending on this weekday
  noSpendDays: number;   // distinct no-spend days on this weekday
  totalSpend: number;
  avgPerSpendDay: number;
}

export interface StreakBadge {
  id: string;
  label: string;
  description: string;
  icon: string;          // emoji
  unlocked: boolean;
  progress?: { current: number; target: number };
}

export interface StreakResult {
  currentStreak: number;
  longestStreak: number;
  todayIsNoSpend: boolean;
  yesterdayWasNoSpend: boolean;
  noSpendLast30: number;
  noSpendLast90: number;
  totalDaysTracked: number;
  firstTrackedDate: string | null;
  recentDays: StreakDay[];           // last 35 days, oldest→newest, for the strip
  dowPattern: DayOfWeekPattern[];    // 7 entries
  badges: StreakBadge[];
  // recent no-spend days with a transaction drilldown (newest first)
  recentNoSpendDays: string[];
}

const DOW_LABELS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function getSpendingStreaks(): StreakResult {
  // 1. Pull every distinct discretionary spend day (all-time), with totals.
  //    created_time is the real per-day timestamp; date is just a period marker.
  const spendDayRows = db.prepare(`
    SELECT DATE(created_time) AS day,
           COUNT(*) AS tx_count,
           SUM(amount) AS total
    FROM transactions
    WHERE type IN ('cash', 'credit_expense')
      AND done = 1
      AND created_time IS NOT NULL
      AND DATE(created_time) <= DATE('now')
    GROUP BY day
  `).all() as { day: string; tx_count: number; total: number }[];

  const spendDaySet = new Set(spendDayRows.map((r) => r.day));
  const spendDayMap = new Map(spendDayRows.map((r) => [r.day, r]));

  // 2. Determine the tracking window: from the earliest discretionary
  //    transaction date through today.
  const today = new Date();
  const todayStr = ymd(today);

  let firstTrackedDate: string | null = null;
  if (spendDayRows.length > 0) {
    const sorted = spendDayRows.map((r) => r.day).sort();
    // Start tracking the day BEFORE the first spend, so the first no-spend
    // streak can include that boundary if it was genuinely no-spend.
    firstTrackedDate = sorted[0];
  }

  // 3. Build a per-day map for the last 120 days (enough for 90-day stats + strip).
  //    We walk day-by-day from today backwards so no-spend gaps are explicit.
  const lookbackDays = 120;
  const stripDays: StreakDay[] = [];
  let noSpendLast30 = 0;
  let noSpendLast90 = 0;
  const windowStart90 = new Date(today);
  windowStart90.setDate(windowStart90.getDate() - 89); // inclusive 90 days
  const windowStart30 = new Date(today);
  windowStart30.setDate(windowStart30.getDate() - 29); // inclusive 30 days

  for (let i = lookbackDays - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const ds = ymd(d);
    const spend = spendDayMap.get(ds);
    const isNoSpend = !spend; // no discretionary spend that day
    const dow = (d.getDay() + 7) % 7; // 0=Sun..6=Sat (JS already uses this)
    const day: StreakDay = {
      date: ds,
      dow,
      isNoSpend,
      txCount: spend?.tx_count ?? 0,
      total: spend?.total ?? 0,
    };
    stripDays.push(day);
    if (isNoSpend) {
      if (d >= windowStart30 && d <= today) noSpendLast30++;
      if (d >= windowStart90 && d <= today) noSpendLast90++;
    }
  }

  // 4. Current streak — consecutive no-spend days ending today OR yesterday.
  //    (If today already has spending, the streak is held by yesterday's run,
  //     giving the user the rest of today to extend it.)
  const todayIsNoSpend = !spendDaySet.has(todayStr);
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayStr = ymd(yesterday);
  const yesterdayWasNoSpend = !spendDaySet.has(yesterdayStr);

  const streakAnchor = todayIsNoSpend
    ? new Date(today)
    : yesterdayWasNoSpend
      ? new Date(yesterday)
      : null;

  let currentStreak = 0;
  if (streakAnchor) {
    const cursor = new Date(streakAnchor);
    while (!spendDaySet.has(ymd(cursor))) {
      currentStreak++;
      cursor.setDate(cursor.getDate() - 1);
    }
  }

  // 5. Longest streak — walk all tracked days from firstTrackedDate→today,
  //    counting maximal runs of no-spend days.
  let longestStreak = 0;
  let run = 0;
  if (firstTrackedDate) {
    const start = new Date(firstTrackedDate + 'T00:00:00');
    const end = new Date(todayStr + 'T00:00:00');
    // Cap at 3 years of day-walking to stay cheap.
    const guard = new Date(start);
    guard.setFullYear(guard.getFullYear() + 3);
    const hardEnd = end < guard ? end : guard;
    const cursor = new Date(start);
    while (cursor <= hardEnd) {
      if (!spendDaySet.has(ymd(cursor))) {
        run++;
        if (run > longestStreak) longestStreak = run;
      } else {
        run = 0;
      }
      cursor.setDate(cursor.getDate() + 1);
    }
  }

  // 6. Day-of-week pattern — from the last 90 days strip.
  const dowAgg: Record<number, { spendDays: number; noSpendDays: number; totalSpend: number }> = {};
  for (let i = 0; i < 7; i++) dowAgg[i] = { spendDays: 0, noSpendDays: 0, totalSpend: 0 };
  for (const d of stripDays) {
    const dt = new Date(d.date + 'T00:00:00');
    if (dt >= windowStart90 && dt <= today) {
      if (d.isNoSpend) dowAgg[d.dow].noSpendDays++;
      else {
        dowAgg[d.dow].spendDays++;
        dowAgg[d.dow].totalSpend += d.total;
      }
    }
  }
  const dowPattern: DayOfWeekPattern[] = [];
  for (let i = 0; i < 7; i++) {
    const a = dowAgg[i];
    dowPattern.push({
      dow: i,
      label: DOW_LABELS[i],
      spendDays: a.spendDays,
      noSpendDays: a.noSpendDays,
      totalSpend: a.totalSpend,
      avgPerSpendDay: a.spendDays > 0 ? Math.round(a.totalSpend / a.spendDays) : 0,
    });
  }

  // 7. Badges
  const badges: StreakBadge[] = [
    { id: 'first-step', label: 'First Step', description: '1 no-spend day', icon: '🌱',
      unlocked: longestStreak >= 1 || currentStreak >= 1 },
    { id: 'three-peat', label: 'Three-peat', description: '3-day streak', icon: '🔥',
      unlocked: longestStreak >= 3,
      progress: { current: Math.min(longestStreak, 3), target: 3 } },
    { id: 'week-warrior', label: 'Week Warrior', description: '7-day streak', icon: '⚡',
      unlocked: longestStreak >= 7,
      progress: { current: Math.min(longestStreak, 7), target: 7 } },
    { id: 'fortnight', label: 'Fortnight', description: '14-day streak', icon: '🏆',
      unlocked: longestStreak >= 14,
      progress: { current: Math.min(longestStreak, 14), target: 14 } },
    { id: 'month-master', label: 'Month Master', description: '30-day streak', icon: '👑',
      unlocked: longestStreak >= 30,
      progress: { current: Math.min(longestStreak, 30), target: 30 } },
    { id: 'consistent-30', label: 'Consistent', description: '10+ no-spend days in last 30', icon: '📅',
      unlocked: noSpendLast30 >= 10,
      progress: { current: Math.min(noSpendLast30, 10), target: 10 } },
    { id: 'on-fire', label: 'On Fire', description: 'Current streak ≥ 3 days', icon: '🚀',
      unlocked: currentStreak >= 3,
      progress: { current: Math.min(currentStreak, 3), target: 3 } },
  ];

  // 8. Recent no-spend days (last 30, newest first) for drilldown list
  const recentNoSpendDays = stripDays
    .filter((d) => d.isNoSpend && new Date(d.date + 'T00:00:00') >= windowStart30)
    .map((d) => d.date)
    .reverse();

  // Total tracked days = days between firstTrackedDate and today (inclusive)
  let totalDaysTracked = 0;
  if (firstTrackedDate) {
    const ms = today.getTime() - new Date(firstTrackedDate + 'T00:00:00').getTime();
    totalDaysTracked = Math.floor(ms / (1000 * 60 * 60 * 24)) + 1;
  }

  return {
    currentStreak,
    longestStreak,
    todayIsNoSpend,
    yesterdayWasNoSpend,
    noSpendLast30,
    noSpendLast90,
    totalDaysTracked,
    firstTrackedDate,
    recentDays: stripDays.slice(-35),
    dowPattern,
    badges,
    recentNoSpendDays,
  };
}

/** Format a Date as YYYY-MM-DD in local time (avoids UTC off-by-one). */
function ymd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getTransactionStats(periodId: number) {
  const rows = db.prepare(`
    SELECT amount, category, title, type, done, COALESCE(created_time, date) AS tx_date
    FROM transactions WHERE period_id = ?
  `).all(periodId) as any[];

  if (rows.length === 0) {
    return {
      total: 0, count: 0, paid_count: 0, unpaid_count: 0,
      avg_amount: 0, median_amount: 0, min_amount: 0, max_amount: 0,
      largest_title: '', smallest_title: '',
      paid_amount: 0, unpaid_amount: 0,
    };
  }

  const paid = rows.filter((r) => r.done);
  const paidAmounts = paid.map((r) => r.amount).sort((a, b) => a - b);
  const allAmounts = rows.map((r) => r.amount).sort((a, b) => a - b);

  const median = (arr: number[]) => {
    if (arr.length === 0) return 0;
    const mid = Math.floor(arr.length / 2);
    return arr.length % 2 !== 0 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
  };

  const largest = paid.reduce((max, r) => r.amount > max.amount ? r : max, paid[0]);
  const smallest = paid.length > 0 ? paid.reduce((min, r) => r.amount < min.amount ? r : min, paid[0]) : rows[0];

  return {
    total: paid.reduce((s, r) => s + r.amount, 0),
    count: rows.length,
    paid_count: paid.length,
    unpaid_count: rows.length - paid.length,
    avg_amount: paid.length > 0 ? paid.reduce((s, r) => s + r.amount, 0) / paid.length : 0,
    median_amount: median(paidAmounts),
    min_amount: paid.length > 0 ? paidAmounts[0] : 0,
    max_amount: paid.length > 0 ? paidAmounts[paidAmounts.length - 1] : 0,
    largest_title: largest?.title ?? '',
    smallest_title: smallest?.title ?? '',
    paid_amount: paid.reduce((s, r) => s + r.amount, 0),
    unpaid_amount: rows.filter((r) => !r.done).reduce((s, r) => s + r.amount, 0),
  };
}

// ─── Forecast helpers ──────────────────────────────────────────────────────

export function getMonthlySpendingByCategory(periodId: number) {
  const rows = db.prepare(`
    SELECT category, type, SUM(CASE WHEN done = 1 THEN amount ELSE 0 END) AS spent,
           SUM(amount) AS total_amount, COUNT(*) AS tx_count
    FROM transactions WHERE period_id = ?
    GROUP BY category, type
  `).all(periodId) as any[];
  return rows;
}

export function getCreditStatus(periodId: number) {
  const row = db.prepare(`
    SELECT
      SUM(CASE WHEN type = 'credit_expense' AND done = 1 THEN amount ELSE 0 END) AS credit_expenses_paid,
      SUM(CASE WHEN type = 'credit_expense' THEN amount ELSE 0 END) AS credit_expenses_total,
      SUM(CASE WHEN type = 'credit_payment' AND done = 1 THEN amount ELSE 0 END) AS credit_payments_paid,
      SUM(CASE WHEN type = 'credit_payment' THEN amount ELSE 0 END) AS credit_payments_total
    FROM transactions WHERE period_id = ?
  `).get(periodId) as any;
  return row || { credit_expenses_paid: 0, credit_expenses_total: 0, credit_payments_paid: 0, credit_payments_total: 0 };
}

export function getRecentMonthlyTotals(limit = 6) {
  const periodRows = db.prepare(`
    SELECT DISTINCT p.id, p.month, p.start_date, MIN(t.created_time) AS first_tx
    FROM periods p
    INNER JOIN transactions t ON t.period_id = p.id
    GROUP BY p.id
    ORDER BY p.start_date DESC LIMIT ?
  `).all(limit) as any[];

  const result = [];
  for (const p of periodRows) {
    const row = db.prepare(`
      SELECT SUM(CASE WHEN done = 1 THEN amount ELSE 0 END) AS total,
             MIN(COALESCE(created_time, date)) AS earliest,
             MAX(COALESCE(created_time, date)) AS latest
      FROM transactions WHERE period_id = ?
    `).get(p.id) as any;
    if (row && row.earliest) {
      const earliest = new Date(row.earliest);
      const latest = new Date(row.latest);
      const days = Math.max(1, Math.ceil((latest.getTime() - earliest.getTime()) / (1000 * 60 * 60 * 24)) + 1);
      result.push({
        period_id: p.id,
        month: p.month,
        total: row.total || 0,
        days,
        daily_avg: (row.total || 0) / days,
        month_start: p.start_date,
      });
    }
  }
  return result.reverse(); // chronological order
}

export function getCumulativeDailySpending(periodId: number) {
  const daily = getDailySpending(periodId);
  let cumulative = 0;
  return daily.map((d: any) => {
    cumulative += d.paid_amount;
    return { day: d.day, amount: d.paid_amount, cumulative };
  });
}

export function getAllMonthsWithSpending() {
  return db.prepare(`
    SELECT p.id AS period_id, p.month, p.start_date, p.end_date
    FROM periods p
    INNER JOIN transactions t ON t.period_id = p.id
    GROUP BY p.id
    ORDER BY p.start_date ASC
  `).all() as any[];
}

// ─── Category × Period Spending Matrix ──────────────────────────────────────

export interface CategoryPeriodCell {
  amount: number;
  tx_count: number;
}

export interface CategoryPeriodMatrixRow {
  category: string;
  /** keyed by period_id */
  cells: Record<number, CategoryPeriodCell>;
  total: number;
  avg: number;
  periodCount: number;   // how many periods had any spend
  max: number;           // peak spend across periods
  maxPeriodId: number | null;
  trendPct: number | null;  // % change comparing last half vs first half
}

export interface CategoryPeriodMatrix {
  periods: { id: number; month: string; start_date: string; end_date: string }[];
  categories: CategoryPeriodMatrixRow[];
  /** period_id → total spend across categories (for column comparison) */
  periodTotals: Record<number, number>;
}

/**
 * Returns a category × period spending matrix.
 * Each cell contains the total paid spend for a (category, period) pair.
 * Categories are sorted by total spend descending.
 * Periods are ordered chronologically.
 */
export function getCategoryPeriodMatrix(): CategoryPeriodMatrix {
  // Get all periods that have paid spending transactions
  const periods = db.prepare(`
    SELECT DISTINCT p.id, p.month, p.start_date, p.end_date
    FROM periods p
    INNER JOIN transactions t ON t.period_id = p.id
    WHERE t.done = 1 AND t.type IN ('cash', 'credit_expense')
    ORDER BY p.start_date ASC
  `).all() as { id: number; month: string; start_date: string; end_date: string }[];

  if (periods.length === 0) {
    return { periods: [], categories: [], periodTotals: {} };
  }

  const periodIds = periods.map((p) => p.id);

  // Aggregate spend per (category, period)
  const rows = db.prepare(`
    SELECT category, period_id, SUM(amount) AS amount, COUNT(*) AS tx_count
    FROM transactions
    WHERE done = 1 AND type IN ('cash', 'credit_expense')
      AND period_id IN (${periodIds.map(() => '?').join(',')})
    GROUP BY category, period_id
  `).all(...periodIds) as { category: string; period_id: number; amount: number; tx_count: number }[];

  // Build a nested map: category → period_id → { amount, tx_count }
  const byCategory = new Map<string, Map<number, CategoryPeriodCell>>();
  const periodTotals: Record<number, number> = {};
  for (const pid of periodIds) periodTotals[pid] = 0;

  for (const row of rows) {
    if (!byCategory.has(row.category)) byCategory.set(row.category, new Map());
    byCategory.get(row.category)!.set(row.period_id, {
      amount: Math.round(row.amount * 100) / 100,
      tx_count: row.tx_count,
    });
    periodTotals[row.period_id] += row.amount;
  }
  for (const pid of periodIds) {
    periodTotals[pid] = Math.round(periodTotals[pid] * 100) / 100;
  }

  // Build matrix rows with stats
  const matrixRows: CategoryPeriodMatrixRow[] = [];
  for (const [category, cellMap] of byCategory.entries()) {
    const values: number[] = [];
    let total = 0;
    let max = 0;
    let maxPeriodId: number | null = null;

    for (const pid of periodIds) {
      const cell = cellMap.get(pid);
      const amt = cell?.amount ?? 0;
      values.push(amt);
      total += amt;
      if (amt > max) {
        max = amt;
        maxPeriodId = pid;
      }
    }

    const periodCount = values.filter((v) => v > 0).length;
    const avg = periodCount > 0 ? total / periodCount : 0;

    // Trend: compare first half vs second half average
    let trendPct: number | null = null;
    if (values.length >= 3) {
      const half = Math.floor(values.length / 2);
      const firstSlice = values.slice(0, half);
      const secondSlice = values.slice(values.length - half);
      const firstAvg = firstSlice.reduce((s, v) => s + v, 0) / Math.max(1, firstSlice.length);
      const secondAvg = secondSlice.reduce((s, v) => s + v, 0) / Math.max(1, secondSlice.length);
      if (firstAvg > 0) {
        trendPct = Math.round(((secondAvg - firstAvg) / firstAvg) * 1000) / 10;
      }
    }

    const cells: Record<number, CategoryPeriodCell> = {};
    for (const [pid, cell] of cellMap.entries()) {
      cells[pid] = cell;
    }

    matrixRows.push({
      category,
      cells,
      total: Math.round(total * 100) / 100,
      avg: Math.round(avg * 100) / 100,
      periodCount,
      max: Math.round(max * 100) / 100,
      maxPeriodId,
      trendPct,
    });
  }

  // Sort categories by total spend descending
  matrixRows.sort((a, b) => b.total - a.total);

  return { periods, categories: matrixRows, periodTotals };
}

export function getSpendingVelocity(periodId: number) {
  // Get spending for current and previous periods to compute velocity
  const periodRows = db.prepare(`
    SELECT DISTINCT p.id, p.month, p.start_date
    FROM periods p
    INNER JOIN transactions t ON t.period_id = p.id
    GROUP BY p.id
    ORDER BY p.start_date DESC LIMIT 4
  `).all() as any[];

  const periodIds = periodRows.map((p) => p.id);
  const currentIdx = periodIds.indexOf(periodId);

  const currentDaily = getDailySpending(periodId);
  const daysWithSpending = currentDaily.filter((d) => d.paid_amount > 0);

  // Compute average daily spend from history
  const allDays: { period_id: number; day: string; paid_amount: number }[] = [];
  for (const pid of periodIds) {
    const daily = getDailySpending(pid);
    daily.forEach((d) => allDays.push({ period_id: pid, day: d.day, paid_amount: d.paid_amount }));
  }

  const allSpendingDays = allDays.filter((d) => d.paid_amount > 0);
  const historicalAvgDaily = allSpendingDays.length > 0
    ? allSpendingDays.reduce((s, d) => s + d.paid_amount, 0) / allSpendingDays.length
    : 0;

  const currentAvgDaily = daysWithSpending.length > 0
    ? daysWithSpending.reduce((s, d) => s + d.paid_amount, 0) / daysWithSpending.length
    : 0;

  const cumulative = currentDaily.reduce((s, d) => s + d.paid_amount, 0);
  const totalDaysInPeriod = currentDaily.length || 1;

  return {
    current_avg_daily: currentAvgDaily,
    historical_avg_daily: historicalAvgDaily,
    days_with_spending: daysWithSpending.length,
    days_tracked: currentDaily.length,
    cumulative_spend: cumulative,
    projected_monthly: currentAvgDaily * 30,
    velocity_vs_history: historicalAvgDaily > 0
      ? ((currentAvgDaily - historicalAvgDaily) / historicalAvgDaily) * 100
      : 0,
  };
}

export function getTitleSpending(periodId: number) {
  return db.prepare(`
    SELECT
      title,
      category,
      SUM(CASE WHEN done = 1 THEN amount ELSE 0 END) as paid_amount,
      SUM(amount) as total_amount,
      COUNT(*) as tx_count,
      AVG(amount) as avg_amount,
      MAX(amount) as max_amount,
      MIN(amount) as min_amount
    FROM transactions
    WHERE period_id = ?
    GROUP BY title
    ORDER BY SUM(CASE WHEN done = 1 THEN amount ELSE 0 END) DESC
  `).all(periodId) as any[];
}

// ─── Smart Amount Presets ──────────────────────────────────────────────────

export interface AmountPresetSuggestion {
  value: number;
  count: number;
}

// ─── Smart Title Presets ───────────────────────────────────────────────────

export interface TitlePreset {
  title: string;
  count: number;
  amount: number | null;
  type: string | null;
  category: string | null;
  last_used: string | null;
}

/**
 * Most frequently used transaction titles (case/whitespace-normalized),
 * with the modal (most common) amount/type/category for each title.
 * Used by Quick Add for title autocomplete + one-shot auto-fill on match.
 */
export function getTopTitles(limit = 30): TitlePreset[] {
  const rows = db.prepare(`
    SELECT
      LOWER(TRIM(title)) AS norm,
      COUNT(*) AS count,
      MAX(COALESCE(created_time, date)) AS last_used
    FROM transactions
    WHERE done = 1 AND TRIM(title) != ''
    GROUP BY norm
    ORDER BY count DESC, last_used DESC
    LIMIT ?
  `).all(limit) as Array<{ norm: string; count: number; last_used: string }>;
  if (rows.length === 0) return [];

  // Modal amount/type/category per normalized title (single pass per field)
  const modal = db.prepare(`
    SELECT LOWER(TRIM(title)) AS norm, amount, type, category, COUNT(*) AS cnt
    FROM transactions
    WHERE done = 1 AND TRIM(title) != ''
    GROUP BY norm, amount, type, category
  `).all() as Array<{ norm: string; amount: number; type: string; category: string; cnt: number }>;

  const best = new Map<string, { amount: number; type: string; category: string; cnt: number }>();
  for (const m of modal) {
    const cur = best.get(m.norm);
    if (!cur || m.cnt > cur.cnt) best.set(m.norm, m);
  }

  // Preserve original casing: pick the most recent original-cased variant per norm
  const cased = db.prepare(`
    SELECT title, LOWER(TRIM(title)) AS norm, COALESCE(created_time, date) AS ts
    FROM transactions
    WHERE done = 1 AND TRIM(title) != ''
    ORDER BY ts ASC
  `).all() as Array<{ title: string; norm: string; ts: string }>;
  const casing = new Map<string, string>();
  for (const c of cased) casing.set(c.norm, c.title); // later ts overwrites → most recent casing wins

  return rows.map((r) => {
    const b = best.get(r.norm);
    return {
      title: casing.get(r.norm) || r.norm,
      count: r.count,
      amount: b ? b.amount : null,
      type: b ? b.type : null,
      category: b ? b.category : null,
      last_used: r.last_used,
    };
  });
}

/**
 * Most frequently used exact amounts from recent paid expense transactions.
 * Used by Quick Add to personalize the amount preset chips.
 * Considers only cash/credit_expense (not income, not credit_payment —
 * those amounts are dictated by statements, not habit).
 */
export function getTopAmounts(limit = 6, periodWindow = 6): AmountPresetSuggestion[] {
  const rows = db.prepare(`
    SELECT t.amount as value, COUNT(*) as count
    FROM transactions t
    JOIN periods p ON t.period_id = p.id
    WHERE t.done = 1
      AND t.type IN ('cash', 'credit_expense')
      AND t.amount > 0
      AND p.start_date >= (
        SELECT COALESCE(MIN(start_date), '9999-99-99') FROM (
          SELECT start_date FROM periods ORDER BY start_date DESC LIMIT ?
        )
      )
    GROUP BY t.amount
    ORDER BY count DESC, t.amount ASC
    LIMIT ?
  `).all(periodWindow, limit) as AmountPresetSuggestion[];
  return rows;
}

// ─── Smart Category Suggestion ─────────────────────────────────────────────

export interface CategorySuggestion {
  category: string | null;
  confidence: number;
  match_type: 'exact' | 'prefix' | null;
  sample_count: number;
}

/**
 * Suggest a category for a transaction title based on historical data.
 *
 * Algorithm:
 * 1. Exact match (case-insensitive, trimmed): plurality vote across done=1
 *    transactions with the same title. Requires >=2 samples and >0.5 confidence.
 * 2. Prefix match fallback: uses the first word of the query to match variants
 *    (e.g. "Kopi Pagi" matches "Kopi Senja", "Kopi Kenangan"). Requires >=3
 *    samples and >0.5 confidence.
 * 3. Returns { category: null } if no reliable suggestion can be made.
 *
 * Only considers done=1 transactions (paid) — pending items may be miscategorized.
 */
export function suggestCategory(title: string): CategorySuggestion {
  const normalized = (title || '').trim().toLowerCase();
  if (!normalized) {
    return { category: null, confidence: 0, match_type: null, sample_count: 0 };
  }

  // Exact match: plurality vote across done=1 transactions
  const exactRows = db.prepare(`
    SELECT category, COUNT(*) as cnt
    FROM transactions
    WHERE done = 1 AND LOWER(TRIM(title)) = ?
    GROUP BY category
    ORDER BY cnt DESC
  `).all(normalized) as Array<{ category: string; cnt: number }>;

  const exactTotal = exactRows.reduce((s, r) => s + r.cnt, 0);
  if (exactTotal > 0) {
    const top = exactRows[0];
    const confidence = exactTotal > 0 ? top.cnt / exactTotal : 0;
    if (exactTotal >= 2 && confidence > 0.5) {
      return {
        category: top.category,
        confidence,
        match_type: 'exact',
        sample_count: exactTotal,
      };
    }
    // Match found but below threshold — report match_type but null category
    return {
      category: null,
      confidence,
      match_type: 'exact',
      sample_count: exactTotal,
    };
  }

  // Prefix match fallback — match on first word to capture variants
  // e.g. query "Kopi Pagi" matches titles "Kopi Senja", "Kopi Kenangan"
  const firstWord = normalized.split(/\s+/)[0];
  if (firstWord.length >= 3) {
    const prefixRows = db.prepare(`
      SELECT category, COUNT(*) as cnt
      FROM transactions
      WHERE done = 1 AND LOWER(TRIM(title)) LIKE ?
      GROUP BY category
      ORDER BY cnt DESC
    `).all(`${firstWord}%`) as Array<{ category: string; cnt: number }>;

    const prefixTotal = prefixRows.reduce((s, r) => s + r.cnt, 0);
    if (prefixTotal > 0) {
      const top = prefixRows[0];
      const confidence = prefixTotal > 0 ? top.cnt / prefixTotal : 0;
      if (prefixTotal >= 3 && confidence > 0.5) {
        return {
          category: top.category,
          confidence,
          match_type: 'prefix',
          sample_count: prefixTotal,
        };
      }
      return {
        category: null,
        confidence,
        match_type: 'prefix',
        sample_count: prefixTotal,
      };
    }
  }

  return { category: null, confidence: 0, match_type: null, sample_count: 0 };
}

// ─── Investments CRUD ──────────────────────────────────────────────────────

export function getInvestments() {
  return db.prepare('SELECT * FROM investments ORDER BY type ASC, name ASC').all() as any[];
}

export function getInvestmentById(id: number) {
  return db.prepare('SELECT * FROM investments WHERE id = ?').get(id) as any;
}

export function insertInvestment(inv: {
  name: string;
  ticker?: string;
  type?: string;
  quantity?: number;
  avg_purchase_price?: number;
  current_price?: number;
  currency?: string;
  platform?: string;
  notes?: string;
  purchase_date?: string;
}) {
  const stmt = db.prepare(`
    INSERT INTO investments (name, ticker, type, quantity, avg_purchase_price, current_price, currency, platform, notes, purchase_date)
    VALUES (@name, @ticker, @type, @quantity, @avg_purchase_price, @current_price, @currency, @platform, @notes, @purchase_date)
  `);
  const result = stmt.run({
    name: inv.name,
    ticker: inv.ticker ?? '',
    type: inv.type ?? 'stock',
    quantity: Number(inv.quantity ?? 0),
    avg_purchase_price: Number(inv.avg_purchase_price ?? 0),
    current_price: Number(inv.current_price ?? 0),
    currency: inv.currency ?? 'IDR',
    platform: inv.platform ?? '',
    notes: inv.notes ?? '',
    purchase_date: inv.purchase_date ?? '',
  });
  return result.lastInsertRowid as number;
}

export function updateInvestment(id: number, inv: Partial<{
  name: string;
  ticker: string;
  type: string;
  quantity: number;
  avg_purchase_price: number;
  current_price: number;
  currency: string;
  platform: string;
  notes: string;
  purchase_date: string;
}>) {
  const fields = Object.keys(inv).filter((k) => k !== 'id');
  if (fields.length === 0) return;
  const setClause = fields.map((f) => `${f} = @${f}`).join(', ');
  const stmt = db.prepare(`UPDATE investments SET ${setClause}, updated_at = CURRENT_TIMESTAMP WHERE id = @id`);
  stmt.run({ ...inv, id });
}

export function deleteInvestment(id: number) {
  db.prepare('DELETE FROM investments WHERE id = ?').run(id);
}

export function getPortfolioSummary() {
  const rows = db.prepare('SELECT * FROM investments').all() as any[];
  let totalInvested = 0;
  let totalCurrentValue = 0;
  const byType: Record<string, { invested: number; currentValue: number; count: number }> = {};

  for (const row of rows) {
    const invested = row.avg_purchase_price * row.quantity;
    const currentValue = row.current_price * row.quantity;
    totalInvested += invested;
    totalCurrentValue += currentValue;

    if (!byType[row.type]) {
      byType[row.type] = { invested: 0, currentValue: 0, count: 0 };
    }
    byType[row.type].invested += invested;
    byType[row.type].currentValue += currentValue;
    byType[row.type].count++;
  }

  const totalGainLoss = totalCurrentValue - totalInvested;
  const totalGainLossPct = totalInvested > 0 ? (totalGainLoss / totalInvested) * 100 : 0;

  return {
    totalInvested,
    totalCurrentValue,
    totalGainLoss,
    totalGainLossPct,
    holdingsCount: rows.length,
    byType,
  };
}

// ─── Anomaly Detection ──────────────────────────────────────────────────────

export interface Anomaly {
  id: number;
  title: string;
  category: string;
  amount: number;
  type: string;
  created_time: string;
  reason: 'amount_spike' | 'new_merchant' | 'category_outlier';
  severity: 'high' | 'medium' | 'low';
  detail: string;
}

export function getAnomalies(periodId: number): Anomaly[] {
  const currentTxs = db.prepare(`
    SELECT id, title, category, amount, type, created_time, done
    FROM transactions WHERE period_id = ? AND done = 1
  `).all(periodId) as any[];

  if (currentTxs.length === 0) return [];

  // Get all historical periods (excluding current)
  const historicalPeriods = db.prepare(`
    SELECT DISTINCT p.id
    FROM periods p
    INNER JOIN transactions t ON t.period_id = p.id
    WHERE p.id != ?
    ORDER BY p.start_date ASC
  `).all(periodId) as { id: number }[];

  const histIds = historicalPeriods.map((p) => p.id);

  const allHistorical = histIds.length > 0
    ? db.prepare(`
        SELECT id, title, category, amount, type, created_time
        FROM transactions WHERE period_id IN (${histIds.map(() => '?').join(',')}) AND done = 1
      `).all(...histIds) as any[]
    : [];

  // Compute per-category stats
  const catStats: Record<string, { mean: number; stddev: number; amounts: number[] }> = {};
  for (const tx of allHistorical) {
    if (!catStats[tx.category]) catStats[tx.category] = { mean: 0, stddev: 0, amounts: [] };
    catStats[tx.category].amounts.push(tx.amount);
  }

  for (const cat of Object.keys(catStats)) {
    const amounts = catStats[cat].amounts;
    const n = amounts.length;
    const mean = amounts.reduce((s, a) => s + a, 0) / n;
    catStats[cat].mean = mean;
    if (n > 1) {
      const variance = amounts.reduce((s, a) => s + (a - mean) ** 2, 0) / (n - 1);
      catStats[cat].stddev = Math.sqrt(variance);
    } else {
      catStats[cat].stddev = mean * 0.5;
    }
  }

  const historicalTitles = new Set(allHistorical.map((tx) => tx.title.toLowerCase().trim()));
  const anomalies: Anomaly[] = [];

  for (const tx of currentTxs) {
    const stats = catStats[tx.category];

    if (stats && stats.amounts.length >= 2) {
      const threshold = stats.mean + 2.5 * stats.stddev;
      if (tx.amount > threshold && tx.amount > stats.mean * 1.5) {
        const zScore = stats.stddev > 0 ? ((tx.amount - stats.mean) / stats.stddev) : 0;
        anomalies.push({
          id: tx.id,
          title: tx.title,
          category: tx.category,
          amount: tx.amount,
          type: tx.type,
          created_time: tx.created_time,
          reason: 'amount_spike',
          severity: zScore > 4 ? 'high' : zScore > 3 ? 'medium' : 'low',
          detail: `${zScore.toFixed(1)}x above avg (avg ${formatIdrShort(stats.mean)}, this ${formatIdrShort(tx.amount)})`,
        });
        continue;
      }
    }

    const titleKey = tx.title.toLowerCase().trim();
    if (!historicalTitles.has(titleKey) && historicalTitles.size > 0) {
      if (tx.amount > 10000) {
        anomalies.push({
          id: tx.id,
          title: tx.title,
          category: tx.category,
          amount: tx.amount,
          type: tx.type,
          created_time: tx.created_time,
          reason: 'new_merchant',
          severity: tx.amount > 500000 ? 'medium' : 'low',
          detail: `First time seeing "${tx.title}" — new spending pattern?`,
        });
      }
    }
  }

  return anomalies;
}

function formatIdrShort(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`;
  return Math.round(n).toString();
}

// ─── Budget Recommendations Engine ──────────────────────────────────────────

export interface CategoryStat {
  categoryId: number;
  category: string;
  periodCount: number;
  totalSpent: number;
  avgSpent: number;
  medianSpent: number;
  p80Spent: number;
  maxSpent: number;
  minSpent: number;
  stdDev: number;
  trend: 'rising' | 'falling' | 'stable';
  trendPct: number;       // estimated % change per period
  volatility: 'low' | 'medium' | 'high';
  currentLimit: number;   // existing monthly_limit or 0
  recommendedLimit: number;
  confidence: 'high' | 'medium' | 'low'; // based on data points
}

/** Compute category-level statistics across ALL periods for budget recommendations */
export function getCategoryStats(): CategoryStat[] {
  // Get per-period spending by category
  const rows = db.prepare(`
    SELECT t.period_id, t.category, SUM(t.amount) as spent
    FROM transactions t
    WHERE t.done = 1
      AND t.type IN ('cash', 'credit_expense')
    GROUP BY t.period_id, t.category
    ORDER BY t.category, t.period_id
  `).all() as { period_id: number; category: string; spent: number }[];

  // Group by category
  const byCategory: Record<string, number[]> = {};
  for (const row of rows) {
    if (!byCategory[row.category]) byCategory[row.category] = [];
    byCategory[row.category].push(row.spent);
  }

  // Get existing limits
  const catRows = db.prepare('SELECT id, name, monthly_limit FROM categories').all() as { id: number; name: string; monthly_limit: number }[];
  const limitMap = new Map(catRows.map((c) => [c.name, c.monthly_limit ?? 0]));
  const idMap = new Map(catRows.map((c) => [c.name, c.id]));

  const stats: CategoryStat[] = [];

  for (const [category, values] of Object.entries(byCategory)) {
    if (values.length < 1) continue;

    const sorted = [...values].sort((a, b) => a - b);
    const n = sorted.length;
    const total = sorted.reduce((s, v) => s + v, 0);
    const avg = total / n;

    // Median
    const mid = Math.floor(n / 2);
    const median = n % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];

    // 80th percentile
    const p80Idx = Math.ceil(n * 0.8) - 1;
    const p80 = sorted[Math.min(p80Idx, n - 1)];

    // Standard deviation
    const variance = sorted.reduce((s, v) => s + (v - avg) ** 2, 0) / n;
    const stdDev = Math.sqrt(variance);

    // Trend: linear regression across periods (simple slope estimate)
    let trend: 'rising' | 'falling' | 'stable' = 'stable';
    let trendPct = 0;
    if (n >= 3 && avg > 0) {
      // Compare first half vs second half average
      const half = Math.floor(n / 2);
      const firstHalf = sorted.slice(0, half);
      const secondHalf = sorted.slice(n - half);
      const firstAvg = firstHalf.reduce((s, v) => s + v, 0) / firstHalf.length;
      const secondAvg = secondHalf.reduce((s, v) => s + v, 0) / secondHalf.length;
      if (firstAvg > 0) {
        trendPct = ((secondAvg - firstAvg) / firstAvg) * 100;
        if (trendPct > 10) trend = 'rising';
        else if (trendPct < -10) trend = 'falling';
        else trend = 'stable';
      }
    }

    // Volatility
    let volatility: 'low' | 'medium' | 'high' = 'medium';
    if (avg > 0) {
      const cv = stdDev / avg; // coefficient of variation
      if (cv < 0.25) volatility = 'low';
      else if (cv > 0.5) volatility = 'high';
    }

    // Confidence
    let confidence: 'high' | 'medium' | 'low' = 'low';
    if (n >= 12) confidence = 'high';
    else if (n >= 6) confidence = 'medium';

    // Recommended limit: weighted blend of 80th percentile and average
    // For stable/low-volatility categories, lean toward p80; for volatile, lean toward avg
    const recommendedLimit = volatility === 'high'
      ? Math.round(avg * 1.1)  // volatile: add 10% buffer to average
      : Math.round(p80 * 0.95); // stable: 95% of p80 (slight stretch)

    stats.push({
      categoryId: idMap.get(category) ?? 0,
      category,
      periodCount: n,
      totalSpent: total,
      avgSpent: Math.round(avg),
      medianSpent: Math.round(median),
      p80Spent: Math.round(p80),
      maxSpent: Math.round(sorted[n - 1]),
      minSpent: Math.round(sorted[0]),
      stdDev: Math.round(stdDev),
      trend,
      trendPct: Math.round(trendPct * 10) / 10,
      volatility,
      currentLimit: limitMap.get(category) ?? 0,
      recommendedLimit,
      confidence,
    });
  }

  // Sort by total spent descending
  stats.sort((a, b) => b.totalSpent - a.totalSpent);

  return stats;
}

// ─── Recurring vs Discretionary Breakdown ────────────────────────────────────

export interface RecurringBreakdownPeriod {
  period_id: number;
  month: string;
  recurring: number;
  discretionary: number;
  total: number;
  recurring_pct: number;
  discretionary_pct: number;
  recurring_count: number;
  discretionary_count: number;
}

export interface RecurringBreakdownTopItem {
  title: string;
  category: string;
  amount: number;
}

export interface RecurringBreakdownCategoryShare {
  category: string;
  amount: number;
  pct: number;
}

export interface RecurringBreakdownTxItem {
  id: number;
  title: string;
  category: string;
  amount: number;
  is_recurring: boolean;
  date: string;
}

export interface RecurringBreakdown {
  periods: RecurringBreakdownPeriod[];
  current: RecurringBreakdownPeriod | null;
  topRecurring: RecurringBreakdownTopItem[];
  topDiscretionary?: RecurringBreakdownTopItem[];
  discretionaryCategories?: RecurringBreakdownCategoryShare[];
  recurringCategories?: RecurringBreakdownCategoryShare[];
  periodTransactions?: RecurringBreakdownTxItem[];
}

export function getRecurringVsDiscretionary(periodId?: number): RecurringBreakdown {
  // Get all active recurring transaction titles (lowercased for matching)
  const recurringTitles = db.prepare(
    "SELECT LOWER(title) as title, title as original_title, category, amount FROM recurring_transactions WHERE active = 1"
  ).all() as { title: string; original_title: string; category: string; amount: number }[];

  const recurringTitleSet = new Set(recurringTitles.map((r) => r.title));

  // Get all periods with transactions
  const periodRows = db.prepare(`
    SELECT DISTINCT p.id, p.month, p.start_date
    FROM periods p
    INNER JOIN transactions t ON t.period_id = p.id
    WHERE t.done = 1 AND t.type IN ('cash', 'credit_expense')
    ORDER BY p.start_date ASC
  `).all() as { id: number; month: string; start_date: string }[];

  // Always compute all periods so the dropdown & historical trajectory are preserved
  const periods: RecurringBreakdownPeriod[] = [];

  for (const p of periodRows) {
    const txs = db.prepare(`
      SELECT title, category, amount FROM transactions
      WHERE period_id = ? AND done = 1 AND type IN ('cash', 'credit_expense')
    `).all(p.id) as { title: string; category: string; amount: number }[];

    let recurring = 0;
    let discretionary = 0;
    let recurring_count = 0;
    let discretionary_count = 0;

    for (const tx of txs) {
      const titleLower = tx.title.toLowerCase();
      const isRecurring = recurringTitleSet.has(titleLower) ||
        [...recurringTitleSet].some((rt) => titleLower.includes(rt) || rt.includes(titleLower));

      if (isRecurring) {
        recurring += tx.amount;
        recurring_count++;
      } else {
        discretionary += tx.amount;
        discretionary_count++;
      }
    }

    const total = recurring + discretionary;
    periods.push({
      period_id: p.id,
      month: p.month,
      recurring: Math.round(recurring * 100) / 100,
      discretionary: Math.round(discretionary * 100) / 100,
      total: Math.round(total * 100) / 100,
      recurring_pct: total > 0 ? Math.round((recurring / total) * 1000) / 10 : 0,
      discretionary_pct: total > 0 ? Math.round((discretionary / total) * 1000) / 10 : 0,
      recurring_count,
      discretionary_count,
    });
  }

  // Determine target period for deep breakdown
  const targetPeriodId = periodId ?? (periods.length > 0 ? periods[periods.length - 1].period_id : null);
  const current = periods.find((p) => p.period_id === targetPeriodId) || (periods.length > 0 ? periods[periods.length - 1] : null);

  // Top recurring items across all periods
  const recurringTotals = new Map<string, { title: string; category: string; amount: number }>();
  for (const p of periodRows) {
    const txs = db.prepare(`
      SELECT title, category, amount FROM transactions
      WHERE period_id = ? AND done = 1 AND type IN ('cash', 'credit_expense')
    `).all(p.id) as { title: string; category: string; amount: number }[];

    for (const tx of txs) {
      const titleLower = tx.title.toLowerCase();
      const isRecurring = recurringTitleSet.has(titleLower) ||
        [...recurringTitleSet].some((rt) => titleLower.includes(rt) || rt.includes(titleLower));

      if (isRecurring) {
        const key = tx.title;
        const existing = recurringTotals.get(key);
        if (existing) {
          existing.amount += tx.amount;
        } else {
          recurringTotals.set(key, { title: tx.title, category: tx.category, amount: tx.amount });
        }
      }
    }
  }

  const topRecurring = [...recurringTotals.values()]
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 10)
    .map((item) => ({
      ...item,
      amount: Math.round(item.amount * 100) / 100,
    }));

  // Target period deep breakdown: categories & transactions
  const discretionaryCatMap = new Map<string, number>();
  const recurringCatMap = new Map<string, number>();
  const discretionaryTxTotals = new Map<string, { title: string; category: string; amount: number }>();
  const periodTransactions: RecurringBreakdownTxItem[] = [];

  if (targetPeriodId) {
    const txs = db.prepare(`
      SELECT id, title, category, amount, date FROM transactions
      WHERE period_id = ? AND done = 1 AND type IN ('cash', 'credit_expense')
      ORDER BY amount DESC
    `).all(targetPeriodId) as { id: number; title: string; category: string; amount: number; date: string }[];

    for (const tx of txs) {
      const titleLower = tx.title.toLowerCase();
      const isRecurring = recurringTitleSet.has(titleLower) ||
        [...recurringTitleSet].some((rt) => titleLower.includes(rt) || rt.includes(titleLower));

      periodTransactions.push({
        id: tx.id,
        title: tx.title,
        category: tx.category,
        amount: tx.amount,
        is_recurring: isRecurring,
        date: tx.date,
      });

      if (isRecurring) {
        recurringCatMap.set(tx.category, (recurringCatMap.get(tx.category) || 0) + tx.amount);
      } else {
        discretionaryCatMap.set(tx.category, (discretionaryCatMap.get(tx.category) || 0) + tx.amount);
        const existing = discretionaryTxTotals.get(tx.title);
        if (existing) {
          existing.amount += tx.amount;
        } else {
          discretionaryTxTotals.set(tx.title, { title: tx.title, category: tx.category, amount: tx.amount });
        }
      }
    }
  }

  const discTotal = current?.discretionary || 0;
  const recTotal = current?.recurring || 0;

  const discretionaryCategories: RecurringBreakdownCategoryShare[] = [...discretionaryCatMap.entries()]
    .map(([category, amount]) => ({
      category,
      amount: Math.round(amount * 100) / 100,
      pct: discTotal > 0 ? Math.round((amount / discTotal) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  const recurringCategories: RecurringBreakdownCategoryShare[] = [...recurringCatMap.entries()]
    .map(([category, amount]) => ({
      category,
      amount: Math.round(amount * 100) / 100,
      pct: recTotal > 0 ? Math.round((amount / recTotal) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  const topDiscretionary: RecurringBreakdownTopItem[] = [...discretionaryTxTotals.values()]
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 10)
    .map((item) => ({
      ...item,
      amount: Math.round(item.amount * 100) / 100,
    }));

  return {
    periods,
    current,
    topRecurring,
    topDiscretionary,
    discretionaryCategories,
    recurringCategories,
    periodTransactions,
  };
}

// ─── Savings Rate Tracker ────────────────────────────────────────────────────

export interface SavingsRatePeriod {
  period_id: number;
  month: string;
  start_date: string;
  end_date: string;
  income: number;
  outcome: number;          // total paid spending (cash + credit_payment)
  invest: number;           // Invest category total (counted as savings)
  living_expense: number;   // outcome - invest (net living consumption)
  cash_surplus: number;     // income - outcome (unspent liquid cash)
  savings: number;          // income - (outcome - invest)
  savings_rate: number;     // pct, can be negative
  invest_rate: number;      // invest / income * 100
  is_positive: boolean;
}

export interface SavingsRateResult {
  periods: SavingsRatePeriod[];
  current: SavingsRatePeriod | null;
  avg_rate: number;
  median_rate: number;
  best_rate: number;
  worst_rate: number;
  best_month: string | null;
  worst_month: string | null;
  positive_count: number;
  negative_count: number;
  total_periods: number;
  consecutive_positive: number;   // current run ending at latest period
  longest_positive_streak: number;
  total_saved: number;
  total_invested: number;
  total_cash_surplus: number;
  avg_invest_rate: number;
  // Trailing-3 and trailing-6 average rates for trend detection
  trailing3_avg: number;
  trailing6_avg: number;
  trend: 'improving' | 'declining' | 'stable';
}

/**
 * Compute per-period savings rate (income − outcome) / income.
 * Uses the same outcome definition as getMonthlySummary (cash + credit_payment, done=1).
 */
export function getSavingsRate(): SavingsRateResult {
  const periodRows = db.prepare(`
    SELECT DISTINCT p.id, p.month, p.start_date, p.end_date
    FROM periods p
    INNER JOIN transactions t ON t.period_id = p.id
    ORDER BY p.start_date ASC
  `).all() as { id: number; month: string; start_date: string; end_date: string }[];

  // Income per period
  const incomeRows = db.prepare(`
    SELECT mi.period_id, mi.income, mi.other_income
    FROM monthly_income mi JOIN periods p ON mi.period_id = p.id
    ORDER BY p.start_date ASC
  `).all() as { period_id: number; income: number; other_income: number }[];
  const incomeMap = new Map<number, number>();
  for (const r of incomeRows) {
    incomeMap.set(r.period_id, (r.income || 0) + (r.other_income || 0));
  }

  // Outcome per period (cash + credit_payment, done=1) — same definition as summary
  const outcomeRows = db.prepare(`
    SELECT period_id, SUM(amount) AS outcome
    FROM transactions
    WHERE done = 1 AND type IN ('cash', 'credit_payment')
    GROUP BY period_id
  `).all() as { period_id: number; outcome: number }[];
  const outcomeMap = new Map<number, number>();
  for (const r of outcomeRows) {
    outcomeMap.set(r.period_id, r.outcome || 0);
  }

  // Invest category is saving, not expense — subtract back out (#235)
  const investRows = db.prepare(`
    SELECT period_id, SUM(amount) AS invest
    FROM transactions
    WHERE done = 1 AND type IN ('cash', 'credit_payment') AND category = ?
    GROUP BY period_id
  `).all(INVEST_CATEGORY) as { period_id: number; invest: number }[];
  const investMap = new Map<number, number>();
  for (const r of investRows) {
    investMap.set(r.period_id, r.invest || 0);
  }

  const periods: SavingsRatePeriod[] = [];
  for (const p of periodRows) {
    const income = incomeMap.get(p.id) || 0;
    const outcome = outcomeMap.get(p.id) || 0;
    if (income <= 0) continue; // skip periods with no income, cannot compute a rate
    const invest = investMap.get(p.id) || 0;
    const living_expense = Math.max(0, outcome - invest);
    const cash_surplus = income - outcome;
    const savings = income - (outcome - invest);
    const rate = (savings / income) * 100;
    const investRate = (invest / income) * 100;
    periods.push({
      period_id: p.id,
      month: p.month,
      start_date: p.start_date,
      end_date: p.end_date,
      income,
      outcome,
      invest,
      living_expense,
      cash_surplus,
      savings,
      savings_rate: Math.round(rate * 100) / 100,
      invest_rate: Math.round(investRate * 100) / 100,
      is_positive: savings >= 0,
    });
  }

  if (periods.length === 0) {
    return {
      periods: [], current: null, avg_rate: 0, median_rate: 0,
      best_rate: 0, worst_rate: 0, best_month: null, worst_month: null,
      positive_count: 0, negative_count: 0, total_periods: 0,
      consecutive_positive: 0, longest_positive_streak: 0, total_saved: 0,
      total_invested: 0, total_cash_surplus: 0, avg_invest_rate: 0,
      trailing3_avg: 0, trailing6_avg: 0, trend: 'stable',
    };
  }

  const rates = periods.map((p) => p.savings_rate);
  const sortedRates = [...rates].sort((a, b) => a - b);
  const n = rates.length;
  const avg = rates.reduce((s, r) => s + r, 0) / n;
  const mid = Math.floor(n / 2);
  const median = n % 2 === 0 ? (sortedRates[mid - 1] + sortedRates[mid]) / 2 : sortedRates[mid];

  let bestIdx = 0, worstIdx = 0;
  for (let i = 1; i < n; i++) {
    if (rates[i] > rates[bestIdx]) bestIdx = i;
    if (rates[i] < rates[worstIdx]) worstIdx = i;
  }

  const positive_count = periods.filter((p) => p.is_positive).length;
  const negative_count = n - positive_count;

  // Consecutive positive streaks (ending at latest period)
  let consecutive_positive = 0;
  for (let i = n - 1; i >= 0; i--) {
    if (periods[i].is_positive) consecutive_positive++;
    else break;
  }
  let longest_positive_streak = 0;
  let run = 0;
  for (const p of periods) {
    if (p.is_positive) { run++; if (run > longest_positive_streak) longest_positive_streak = run; }
    else run = 0;
  }

  const total_saved = periods.reduce((s, p) => s + p.savings, 0);
  const total_invested = periods.reduce((s, p) => s + p.invest, 0);
  const total_cash_surplus = periods.reduce((s, p) => s + p.cash_surplus, 0);
  const avg_invest_rate = periods.reduce((s, p) => s + p.invest_rate, 0) / Math.max(1, n);

  // Trailing averages
  const trailing3 = periods.slice(-3).map((p) => p.savings_rate);
  const trailing6 = periods.slice(-6).map((p) => p.savings_rate);
  const trailing3_avg = trailing3.reduce((s, r) => s + r, 0) / Math.max(1, trailing3.length);
  const trailing6_avg = trailing6.reduce((s, r) => s + r, 0) / Math.max(1, trailing6.length);

  let trend: 'improving' | 'declining' | 'stable' = 'stable';
  if (n >= 3) {
    const diff = trailing3_avg - trailing6_avg;
    if (diff > 3) trend = 'improving';
    else if (diff < -3) trend = 'declining';
  }

  return {
    periods,
    current: periods[periods.length - 1],
    avg_rate: Math.round(avg * 100) / 100,
    median_rate: Math.round(median * 100) / 100,
    best_rate: rates[bestIdx],
    worst_rate: rates[worstIdx],
    best_month: periods[bestIdx].month,
    worst_month: periods[worstIdx].month,
    positive_count,
    negative_count,
    total_periods: n,
    consecutive_positive,
    longest_positive_streak,
    total_saved: Math.round(total_saved),
    total_invested: Math.round(total_invested),
    total_cash_surplus: Math.round(total_cash_surplus),
    avg_invest_rate: Math.round(avg_invest_rate * 100) / 100,
    trailing3_avg: Math.round(trailing3_avg * 100) / 100,
    trailing6_avg: Math.round(trailing6_avg * 100) / 100,
    trend,
  };
}

// ============================================================
// Spending Rhythm — behavioral day-of-week / time-of-day analysis
// Uses created_time to reveal WHEN you spend (not just how much).
// Aggregation is done in JS (not SQL strftime) because created_time
// has mixed formats (ISO 8601 AND human-readable) that new Date()
// handles but SQLite strftime() cannot.
// ============================================================

export interface RhythmDowStat {
  dow: number;            // 0=Sun .. 6=Sat
  label: string;          // "Sunday" ... "Saturday"
  shortLabel: string;     // "Sun" ... "Sat"
  isWeekend: boolean;
  txCount: number;
  totalSpend: number;
  avgPerTx: number;       // average amount per transaction
  distinctDays: number;   // how many distinct calendar days had spending on this weekday
  avgPerDay: number;      // totalSpend / distinctDays
  pctOfTotal: number;     // share of total spending
}

export interface RhythmTimeBucket {
  label: string;          // "Late Night", "Morning", etc.
  rangeLabel: string;     // "12–5am"
  txCount: number;
  totalSpend: number;
  pctOfTx: number;        // share of transaction count
  pctOfSpend: number;     // share of total spend
}

export interface RhythmCategoryCell {
  category: string;
  dow: number;            // 0=Sun .. 6=Sat
  total: number;
  count: number;
}

export interface RhythmInsight {
  icon: string;
  title: string;
  detail: string;
  tone: 'good' | 'neutral' | 'warn';
}

export interface SpendingRhythmResult {
  // overall
  totalTx: number;
  totalSpend: number;
  dateRangeStart: string | null;   // ISO of earliest tx
  dateRangeEnd: string | null;
  // day of week
  dowStats: RhythmDowStat[];       // 7 entries, ordered Mon-first (dow 1..6, 0)
  weekdayVsWeekend: {
    weekdayTx: number; weekdaySpend: number; weekdayAvgPerDay: number;
    weekendTx: number; weekendSpend: number; weekendAvgPerDay: number;
    weekdayPctSpend: number; weekendPctSpend: number;
  };
  peakDay: RhythmDowStat | null;    // highest avgPerDay
  quietDay: RhythmDowStat | null;   // lowest avgPerDay (among days with data)
  // time of day
  timeBuckets: RhythmTimeBucket[];  // 4 entries
  peakHour: number | null;          // 0-23
  // category x dow heatmap (top categories only)
  categoryHeatmap: { category: string; cells: number[] }[]; // cells[0..6] = total per dow
  // insights
  insights: RhythmInsight[];
}

const RHYTHM_DOW_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const RHYTHM_DOW_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function parseCreatedTimeSafe(raw: string | null | undefined): Date | null {
  if (!raw || raw.length < 5) return null;
  const d = new Date(raw);
  return isNaN(d.getTime()) ? null : d;
}

export function getSpendingRhythm(): SpendingRhythmResult {
  // Pull all spending transactions with created_time.
  // Exclude only credit_payment (internal money movement) — same convention as
  // spending streaks. Keep cash + credit_expense.
  const rows = db.prepare(`
    SELECT id, title, category, amount, type, created_time
    FROM transactions
    WHERE done = 1
      AND type IN ('cash', 'credit_expense')
      AND created_time IS NOT NULL
      AND amount > 0
  `).all() as any[];

  // Accumulators
  const dowTxCount = new Array(7).fill(0);
  const dowTotal = new Array(7).fill(0);
  const dowDays = Array.from({ length: 7 }, () => new Set<string>());

  const hourTxCount = new Array(24).fill(0);
  const hourTotal = new Array(24).fill(0);

  // category x dow → { total, count }
  const catDowMap = new Map<string, { total: number; count: number; dowTotals: number[]; dowCounts: number[] }>();

  let minDate: Date | null = null;
  let maxDate: Date | null = null;
  let totalSpend = 0;

  for (const r of rows) {
    const d = parseCreatedTimeSafe(r.created_time);
    if (!d) continue;
    const dow = d.getDay();       // 0-6
    const hour = d.getHours();    // 0-23
    const dayKey = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

    dowTxCount[dow]++;
    dowTotal[dow] += r.amount;
    dowDays[dow].add(dayKey);

    hourTxCount[hour]++;
    hourTotal[hour] += r.amount;

    const cat = r.category || 'Unknown';
    if (!catDowMap.has(cat)) {
      catDowMap.set(cat, { total: 0, count: 0, dowTotals: new Array(7).fill(0), dowCounts: new Array(7).fill(0) });
    }
    const ce = catDowMap.get(cat)!;
    ce.total += r.amount;
    ce.count++;
    ce.dowTotals[dow] += r.amount;
    ce.dowCounts[dow]++;

    if (!minDate || d < minDate) minDate = d;
    if (!maxDate || d > maxDate) maxDate = d;
    totalSpend += r.amount;
  }

  // Build dowStats (order: Mon, Tue, Wed, Thu, Fri, Sat, Sun → display order)
  const order = [1, 2, 3, 4, 5, 6, 0];
  const dowStats: RhythmDowStat[] = order.map((dow) => {
    const distinctDays = dowDays[dow].size;
    const total = dowTotal[dow];
    return {
      dow,
      label: RHYTHM_DOW_FULL[dow],
      shortLabel: RHYTHM_DOW_SHORT[dow],
      isWeekend: dow === 0 || dow === 6,
      txCount: dowTxCount[dow],
      totalSpend: Math.round(total),
      avgPerTx: dowTxCount[dow] > 0 ? Math.round(total / dowTxCount[dow]) : 0,
      distinctDays,
      avgPerDay: distinctDays > 0 ? Math.round(total / distinctDays) : 0,
      pctOfTotal: totalSpend > 0 ? Number(((total / totalSpend) * 100).toFixed(1)) : 0,
    };
  });

  // Weekday vs weekend
  const weekdayDows = [1, 2, 3, 4, 5];
  const weekendDows = [0, 6];
  const sumReducer = (arr: number[], sel: number[]) => sel.reduce((s, d) => s + arr[d], 0);
  const weekdayTx = sumReducer(dowTxCount, weekdayDows);
  const weekendTx = sumReducer(dowTxCount, weekendDows);
  const weekdaySpend = sumReducer(dowTotal, weekdayDows);
  const weekendSpend = sumReducer(dowTotal, weekendDows);
  const weekdayDistinct = weekdayDows.reduce((s, d) => s + dowDays[d].size, 0);
  const weekendDistinct = weekendDows.reduce((s, d) => s + dowDays[d].size, 0);

  // Peak / quiet day
  const daysWithData = dowStats.filter((s) => s.distinctDays > 0);
  let peakDay: RhythmDowStat | null = null;
  let quietDay: RhythmDowStat | null = null;
  if (daysWithData.length > 0) {
    peakDay = daysWithData.reduce((best, s) => (s.avgPerDay > best.avgPerDay ? s : best));
    quietDay = daysWithData.reduce((worst, s) => (s.avgPerDay < worst.avgPerDay ? s : worst));
  }

  // Time buckets: Late Night (0-5), Morning (6-11), Afternoon (12-17), Evening (18-23)
  const bucketDefs = [
    { label: 'Late Night', rangeLabel: '12–6 AM', hours: [0, 1, 2, 3, 4, 5], icon: '🌙' },
    { label: 'Morning', rangeLabel: '6 AM–12 PM', hours: [6, 7, 8, 9, 10, 11], icon: '🌅' },
    { label: 'Afternoon', rangeLabel: '12–6 PM', hours: [12, 13, 14, 15, 16, 17], icon: '☀️' },
    { label: 'Evening', rangeLabel: '6 PM–12 AM', hours: [18, 19, 20, 21, 22, 23], icon: '🌆' },
  ];
  const totalTxWithHour = hourTxCount.reduce((s, c) => s + c, 0);
  const totalSpendHour = hourTotal.reduce((s, c) => s + c, 0);
  const timeBuckets: RhythmTimeBucket[] = bucketDefs.map((b) => {
    const txCount = b.hours.reduce((s, h) => s + hourTxCount[h], 0);
    const spend = b.hours.reduce((s, h) => s + hourTotal[h], 0);
    return {
      label: b.label,
      rangeLabel: b.rangeLabel,
      txCount,
      totalSpend: Math.round(spend),
      pctOfTx: totalTxWithHour > 0 ? Number(((txCount / totalTxWithHour) * 100).toFixed(1)) : 0,
      pctOfSpend: totalSpendHour > 0 ? Number(((spend / totalSpendHour) * 100).toFixed(1)) : 0,
    };
  });

  // Peak hour
  let peakHour: number | null = null;
  let peakHourCount = 0;
  for (let h = 0; h < 24; h++) {
    if (hourTxCount[h] > peakHourCount) { peakHourCount = hourTxCount[h]; peakHour = h; }
  }

  // Category x dow heatmap — top 8 categories by total
  const topCats = [...catDowMap.entries()].sort((a, b) => b[1].total - a[1].total).slice(0, 8);
  const categoryHeatmap = topCats.map(([category, ce]) => ({
    category,
    cells: order.map((dow) => Math.round(ce.dowTotals[dow])),
  }));

  // ── Generate insights ──
  const insights: RhythmInsight[] = [];

  if (peakDay && quietDay && peakDay.dow !== quietDay.dow && quietDay.avgPerDay > 0) {
    const ratio = peakDay.avgPerDay / quietDay.avgPerDay;
    insights.push({
      icon: ratio >= 2 ? '⚡' : '📊',
      title: `${peakDay.label}s are your biggest spending day`,
      detail: `You spend ${ratio.toFixed(1)}× more on ${peakDay.label.toLowerCase()}s (${formatIdrInline(peakDay.avgPerDay)}/day) than ${quietDay.label.toLowerCase()}s (${formatIdrInline(quietDay.avgPerDay)}/day).`,
      tone: ratio >= 3 ? 'warn' : 'neutral',
    });
  }

  if (weekendDistinct > 0 && weekdayDistinct > 0) {
    const wkdAvgPerDay = weekdaySpend / weekdayDistinct;
    const wkeAvgPerDay = weekendSpend / weekendDistinct;
    if (wkeAvgPerDay > wkdAvgPerDay * 1.25) {
      insights.push({
        icon: '🎉',
        title: 'Weekends drain your wallet',
        detail: `Per-day weekend spending (${formatIdrInline(wkeAvgPerDay)}) is ${(wkeAvgPerDay / Math.max(1, wkdAvgPerDay)).toFixed(1)}× your weekday average (${formatIdrInline(wkdAvgPerDay)}).`,
        tone: 'warn',
      });
    } else if (wkdAvgPerDay > wkeAvgPerDay * 1.25) {
      insights.push({
        icon: '💼',
        title: 'You spend more on weekdays',
        detail: `Weekday spending (${formatIdrInline(wkdAvgPerDay)}/day) exceeds weekends (${formatIdrInline(wkeAvgPerDay)}/day) — likely commuting and work-day expenses.`,
        tone: 'neutral',
      });
    }
  }

  if (peakHour !== null) {
    const peakBucket = bucketDefs.find((b) => b.hours.includes(peakHour!));
    insights.push({
      icon: peakBucket?.icon ?? '🕒',
      title: `Peak spending hour: ${formatHour(peakHour)}`,
      detail: `Most transactions happen around ${formatHour(peakHour)} (${peakHourCount} transactions). ${peakBucket ? peakBucket.label + ' is your most active time window.' : ''}`,
      tone: 'neutral',
    });
  }

  // Find the dominant time bucket
  const dominantBucket = [...timeBuckets].sort((a, b) => b.txCount - a.txCount)[0];
  if (dominantBucket && dominantBucket.pctOfTx > 50) {
    insights.push({
      icon: dominantBucket.label === 'Late Night' ? '🌙' : dominantBucket.label === 'Morning' ? '🌅' : dominantBucket.label === 'Afternoon' ? '☀️' : '🌆',
      title: `${dominantBucket.label} spender`,
      detail: `${dominantBucket.pctOfTx}% of your transactions happen in the ${dominantBucket.label.toLowerCase()} (${dominantBucket.rangeLabel}).`,
      tone: dominantBucket.label === 'Late Night' ? 'warn' : 'neutral',
    });
  }

  // No-spend day: if any weekday has 0 distinct days (never spent on that weekday)
  const neverSpentDays = dowStats.filter((s) => s.distinctDays === 0);
  if (neverSpentDays.length > 0) {
    insights.push({
      icon: '🛡️',
      title: `You've never spent on a ${neverSpentDays.map((d) => d.label).join(' or ')}`,
      detail: `Across ${rows.length} tracked transactions, no spending has ever landed on a ${neverSpentDays[0].label}.`,
      tone: 'good',
    });
  }

  return {
    totalTx: rows.length,
    totalSpend: Math.round(totalSpend),
    dateRangeStart: minDate ? minDate.toISOString() : null,
    dateRangeEnd: maxDate ? maxDate.toISOString() : null,
    dowStats,
    weekdayVsWeekend: {
      weekdayTx, weekdaySpend: Math.round(weekdaySpend),
      weekendTx, weekendSpend: Math.round(weekendSpend),
      weekdayAvgPerDay: weekdayDistinct > 0 ? Math.round(weekdaySpend / weekdayDistinct) : 0,
      weekendAvgPerDay: weekendDistinct > 0 ? Math.round(weekendSpend / weekendDistinct) : 0,
      weekdayPctSpend: totalSpend > 0 ? Number(((weekdaySpend / totalSpend) * 100).toFixed(1)) : 0,
      weekendPctSpend: totalSpend > 0 ? Number(((weekendSpend / totalSpend) * 100).toFixed(1)) : 0,
    },
    peakDay,
    quietDay,
    timeBuckets,
    peakHour,
    categoryHeatmap,
    insights,
  };
}

function formatIdrInline(n: number): string {
  return 'IDR ' + Math.round(n).toLocaleString('id-ID');
}

function formatHour(h: number): string {
  const period = h < 12 ? 'AM' : 'PM';
  const hr = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return `${hr} ${period}`;
}

// ============================================================
// Achievements & Milestones
// Aggregates net-worth milestones, savings streaks, spending
// discipline badges, and tracking longevity into a gamified
// "trophy case" view that celebrates financial progress.
// ============================================================

export interface AchievementBadge {
  id: string;
  title: string;
  description: string;
  icon: string;            // emoji
  category: 'networth' | 'savings' | 'discipline' | 'longevity' | 'diversity';
  tier: 'bronze' | 'silver' | 'gold' | 'platinum';
  unlocked: boolean;
  unlockedDate: string | null;   // ISO date when threshold was first met
  progress?: { current: number; target: number; unit: string };
  value?: string;                // formatted milestone value when unlocked
}

export interface MilestoneHighlight {
  label: string;
  value: string;
  icon: string;
  subtext?: string;
}

export interface AchievementsResult {
  highlights: MilestoneHighlight[];
  badges: AchievementBadge[];
  unlockedCount: number;
  totalCount: number;
  nextMilestone: AchievementBadge | null;   // closest locked badge with progress
  levelInfo: {
    level: number;             // 1 point per unlocked badge
    title: string;             // rank title based on level
    progressToNext: number;    // 0-100
    pointsToNext: number;
  };
}

function getEarliestTxDate(): Date | null {
  const row = db.prepare(`
    SELECT MIN(COALESCE(created_time, date)) AS earliest FROM transactions
  `).get() as any;
  if (!row || !row.earliest) return null;
  const d = new Date(row.earliest);
  return isNaN(d.getTime()) ? null : d;
}

// ── Net-worth milestone thresholds (IDR) ─────────────────────────────────
// Single source of truth — shared by getAchievements() badges and the
// milestone-crossing detection used by the networth POST/PUT APIs.
export const NETWORTH_MILESTONES = [
  { target: 10_000_000,  label: '10 Million',  tier: 'bronze',   icon: '🥉' },
  { target: 25_000_000,  label: '25 Million',  tier: 'silver',   icon: '🥈' },
  { target: 50_000_000,  label: '50 Million',  tier: 'gold',     icon: '🥇' },
  { target: 100_000_000, label: '100 Million', tier: 'platinum', icon: '💎' },
  { target: 500_000_000, label: '500 Million', tier: 'platinum', icon: '👑' },
] as const;

/**
 * Detect milestone(s) newly crossed by writing `newTotal` for `periodId`:
 * milestones where the PRE-EXISTING all-time peak was below target but the
 * new total (including this write) reaches it. Returns crossed list plus
 * the next locked milestone (for "X to go" context). Null-safe on
 * first-ever entry (no prior rows → all milestones up to newTotal count).
 */
export function getNetworthMilestoneCrossing(periodId: number, newTotal: number) {
  const peakRow = db.prepare(`
    SELECT MAX(n.total) AS peak
    FROM networth n JOIN periods p ON n.period_id = p.id
    WHERE n.period_id != ?
  `).get(periodId) as { peak: number | null } | undefined;
  const prevPeak = peakRow?.peak ?? 0;

  const crossed = NETWORTH_MILESTONES.filter(
    (m) => prevPeak < m.target && newTotal >= m.target,
  ).map((m) => ({ ...m }));

  const next = NETWORTH_MILESTONES.find((m) => newTotal < m.target) ?? null;
  return { crossed, prevPeak, next };
}

export function getAchievements(): AchievementsResult {
  // ── Pull the raw data we need ────────────────────────────────────────────
  const networthRows = db.prepare(`
    SELECT n.total, n.date, p.month, p.start_date
    FROM networth n JOIN periods p ON n.period_id = p.id
    ORDER BY p.start_date ASC
  `).all() as { total: number; date: string; month: string; start_date: string }[];

  const summaryRows = db.prepare(`
    SELECT p.id AS period_id, p.month, p.start_date,
           SUM(CASE WHEN t.done=1 AND t.type='cash' THEN t.amount ELSE 0 END) AS cash,
           SUM(CASE WHEN t.done=1 AND t.type='credit_payment' THEN t.amount ELSE 0 END) AS credit_payment,
           SUM(CASE WHEN t.done=1 AND t.type='credit_expense' THEN t.amount ELSE 0 END) AS credit_expense
    FROM periods p
    INNER JOIN transactions t ON t.period_id = p.id
    GROUP BY p.id
    ORDER BY p.start_date ASC
  `).all() as any[];

  const incomeRows = db.prepare(`
    SELECT mi.period_id, mi.income, mi.other_income
    FROM monthly_income mi
  `).all() as any[];
  const incomeByPeriod = new Map(incomeRows.map((r) => [r.period_id, r.income + (r.other_income || 0)]));

  // Per-period savings (income - total outflow) and savings rate
  // Invest category counts as saving — excluded from outcome (#235)
  const investRows = db.prepare(`
    SELECT period_id, SUM(amount) AS invest
    FROM transactions
    WHERE done = 1 AND type IN ('cash', 'credit_payment') AND category = ?
    GROUP BY period_id
  `).all(INVEST_CATEGORY) as any[];
  const investByPeriod = new Map(investRows.map((r) => [r.period_id, r.invest || 0]));
  const perPeriod = summaryRows.map((s) => {
    const outcome = (s.cash || 0) + (s.credit_payment || 0);
    const income = incomeByPeriod.get(s.period_id) || 0;
    const savings = income - (outcome - (investByPeriod.get(s.period_id) || 0));
    const rate = income > 0 ? (savings / income) * 100 : 0;
    return { ...s, income, outcome, savings, rate };
  });

  const allTxRow = db.prepare(`
    SELECT COUNT(*) AS c,
           SUM(CASE WHEN done=1 AND type IN ('cash','credit_expense') THEN amount ELSE 0 END) AS total_spend
    FROM transactions
  `).get() as any;

  const distinctCategories = db.prepare(`
    SELECT COUNT(DISTINCT category) AS c FROM transactions WHERE done=1
  `).get() as any;

  // Consecutive positive-savings periods (ending at the most recent period)
  let savingsStreak = 0;
  for (let i = perPeriod.length - 1; i >= 0; i--) {
    if (perPeriod[i].income > 0 && perPeriod[i].savings > 0) savingsStreak++;
    else if (perPeriod[i].income > 0) break; // a period with income but no savings breaks the streak
  }

  // Best (highest) single-period savings rate, and how many periods were ≥10%, ≥20%, ≥30%
  let bestRate = 0;
  let periodsAbove10 = 0;
  let periodsAbove20 = 0;
  let periodsAbove30 = 0;
  for (const p of perPeriod) {
    if (p.income <= 0) continue;
    if (p.rate > bestRate) bestRate = p.rate;
    if (p.rate >= 10) periodsAbove10++;
    if (p.rate >= 20) periodsAbove20++;
    if (p.rate >= 30) periodsAbove30++;
  }

  // Peak net worth + growth from first to last
  let peakNw = 0;
  let peakNwMonth = '';
  for (const n of networthRows) {
    if (n.total > peakNw) { peakNw = n.total; peakNwMonth = n.month; }
  }
  const firstNw = networthRows.length > 0 ? networthRows[0].total : 0;
  const lastNw = networthRows.length > 0 ? networthRows[networthRows.length - 1].total : 0;
  const nwGrowth = lastNw - firstNw;
  const nwGrowthPct = firstNw > 0 ? (nwGrowth / firstNw) * 100 : 0;

  // Tracking longevity (days since first transaction)
  const earliest = getEarliestTxDate();
  const today = new Date();
  const daysTracked = earliest ? Math.floor((today.getTime() - earliest.getTime()) / (1000 * 60 * 60 * 24)) : 0;

  // Spending discipline: largest single discretionary tx, and whether it's < 30% of monthly income
  const largestTxRow = db.prepare(`
    SELECT amount, title, category, date, period_id FROM transactions
    WHERE done=1 AND type IN ('cash','credit_expense')
    ORDER BY amount DESC LIMIT 1
  `).get() as any;
  const largestTx = largestTxRow?.amount ?? 0;

  const nwThresholds = NETWORTH_MILESTONES;

  // ── Build badge list ─────────────────────────────────────────────────────
  const badges: AchievementBadge[] = [];

  // Net-worth milestones (based on peak)
  for (const t of nwThresholds) {
    const unlocked = peakNw >= t.target;
    badges.push({
      id: `nw-${t.target}`,
      title: `${t.label} Club`,
      description: `Reach IDR ${t.target.toLocaleString('id-ID')} net worth`,
      icon: t.icon,
      category: 'networth',
      tier: t.tier as any,
      unlocked,
      unlockedDate: unlocked ? (networthRows.find((n) => n.total >= t.target)?.start_date ?? null) : null,
      progress: !unlocked ? { current: Math.max(0, peakNw), target: t.target, unit: 'IDR' } : undefined,
      value: unlocked ? `First hit in ${networthRows.find((n) => n.total >= t.target)?.month ?? '-'}` : undefined,
    });
  }

  // Net-worth growth badges
  if (firstNw > 0) {
    badges.push({
      id: 'nw-double',
      title: 'Doubling Down',
      description: 'Double your initial recorded net worth',
      icon: '📈',
      category: 'networth',
      tier: 'gold',
      unlocked: lastNw >= firstNw * 2,
      unlockedDate: null,
      progress: lastNw < firstNw * 2 ? { current: Math.max(0, nwGrowthPct), target: 100, unit: '%' } : undefined,
      value: lastNw >= firstNw * 2 ? `+${nwGrowthPct.toFixed(0)}% growth` : undefined,
    });
    badges.push({
      id: 'nw-growth-25',
      title: 'Climbing Higher',
      description: 'Grow net worth by 25% from your starting point',
      icon: '🚀',
      category: 'networth',
      tier: 'silver',
      unlocked: nwGrowthPct >= 25,
      unlockedDate: null,
      progress: nwGrowthPct < 25 ? { current: Math.max(0, nwGrowthPct), target: 25, unit: '%' } : undefined,
      value: nwGrowthPct >= 25 ? `+${nwGrowthPct.toFixed(0)}% from start` : undefined,
    });
  }

  // Savings streak badges
  badges.push({
    id: 'saver-streak-2',
    title: 'Consistent Saver',
    description: 'Save money 2 salary periods in a row',
    icon: '🐷',
    category: 'savings',
    tier: 'bronze',
    unlocked: savingsStreak >= 2,
    unlockedDate: null,
    progress: savingsStreak < 2 ? { current: savingsStreak, target: 2, unit: 'periods' } : undefined,
    value: savingsStreak >= 2 ? `${savingsStreak}-period streak` : undefined,
  });
  badges.push({
    id: 'saver-streak-3',
    title: 'Savings Machine',
    description: 'Save money 3 salary periods in a row',
    icon: '⚙️',
    category: 'savings',
    tier: 'silver',
    unlocked: savingsStreak >= 3,
    unlockedDate: null,
    progress: savingsStreak < 3 ? { current: savingsStreak, target: 3, unit: 'periods' } : undefined,
    value: savingsStreak >= 3 ? `${savingsStreak}-period streak` : undefined,
  });
  badges.push({
    id: 'saver-streak-6',
    title: 'Savings Virtuoso',
    description: 'Save money 6 salary periods in a row',
    icon: '🏆',
    category: 'savings',
    tier: 'gold',
    unlocked: savingsStreak >= 6,
    unlockedDate: null,
    progress: savingsStreak < 6 ? { current: savingsStreak, target: 6, unit: 'periods' } : undefined,
    value: savingsStreak >= 6 ? `${savingsStreak}-period streak` : undefined,
  });

  // Savings-rate badges
  badges.push({
    id: 'rate-10',
    title: 'Ten Percent Club',
    description: 'Save 10%+ of income in any period',
    icon: '🔟',
    category: 'savings',
    tier: 'bronze',
    unlocked: bestRate >= 10,
    unlockedDate: null,
    progress: bestRate < 10 ? { current: Math.max(0, bestRate), target: 10, unit: '%' } : undefined,
    value: bestRate >= 10 ? `Best: ${bestRate.toFixed(1)}%` : undefined,
  });
  badges.push({
    id: 'rate-20',
    title: 'Twenty Percent Elite',
    description: 'Save 20%+ of income in any period',
    icon: '⭐',
    category: 'savings',
    tier: 'silver',
    unlocked: bestRate >= 20,
    unlockedDate: null,
    progress: bestRate < 20 ? { current: Math.max(0, bestRate), target: 20, unit: '%' } : undefined,
    value: bestRate >= 20 ? `Best: ${bestRate.toFixed(1)}%` : undefined,
  });
  badges.push({
    id: 'rate-30',
    title: 'Thirty Percent Master',
    description: 'Save 30%+ of income in any period',
    icon: '🌟',
    category: 'savings',
    tier: 'gold',
    unlocked: bestRate >= 30,
    unlockedDate: null,
    progress: bestRate < 30 ? { current: Math.max(0, bestRate), target: 30, unit: '%' } : undefined,
    value: bestRate >= 30 ? `Best: ${bestRate.toFixed(1)}%` : undefined,
  });

  // Longevity badges
  badges.push({
    id: 'track-30',
    title: 'Getting Started',
    description: 'Track your finances for 30 days',
    icon: '🌱',
    category: 'longevity',
    tier: 'bronze',
    unlocked: daysTracked >= 30,
    unlockedDate: null,
    progress: daysTracked < 30 ? { current: daysTracked, target: 30, unit: 'days' } : undefined,
    value: daysTracked >= 30 ? `${daysTracked} days tracked` : undefined,
  });
  badges.push({
    id: 'track-90',
    title: 'Quarter Master',
    description: 'Track your finances for 90 days',
    icon: '📅',
    category: 'longevity',
    tier: 'silver',
    unlocked: daysTracked >= 90,
    unlockedDate: null,
    progress: daysTracked < 90 ? { current: daysTracked, target: 90, unit: 'days' } : undefined,
    value: daysTracked >= 90 ? `${daysTracked} days tracked` : undefined,
  });
  badges.push({
    id: 'track-365',
    title: 'One Year Strong',
    description: 'Track your finances for a full year',
    icon: '🎂',
    category: 'longevity',
    tier: 'gold',
    unlocked: daysTracked >= 365,
    unlockedDate: null,
    progress: daysTracked < 365 ? { current: daysTracked, target: 365, unit: 'days' } : undefined,
    value: daysTracked >= 365 ? `${Math.floor(daysTracked / 30)} months tracked` : undefined,
  });

  // Discipline badges
  if (largestTxRow) {
    badges.push({
      id: 'no-impulse-1m',
      title: 'Big Spender Under Control',
      description: 'Keep every single transaction under IDR 1,000,000',
      icon: '🛡️',
      category: 'discipline',
      tier: 'silver',
      unlocked: largestTx < 1_000_000,
      unlockedDate: null,
      progress: largestTx >= 1_000_000 ? { current: 1_000_000, target: largestTx, unit: 'IDR' } : undefined,
      value: largestTx < 1_000_000 ? 'Largest tx < 1M' : undefined,
    });
  }

  // Diversity badges
  badges.push({
    id: 'cat-5',
    title: 'Category Explorer',
    description: 'Use 5 or more spending categories',
    icon: '🎨',
    category: 'diversity',
    tier: 'bronze',
    unlocked: distinctCategories.c >= 5,
    unlockedDate: null,
    progress: distinctCategories.c < 5 ? { current: distinctCategories.c, target: 5, unit: 'categories' } : undefined,
    value: distinctCategories.c >= 5 ? `${distinctCategories.c} categories` : undefined,
  });
  badges.push({
    id: 'cat-10',
    title: 'Category Master',
    description: 'Use 10 or more spending categories',
    icon: '🗂️',
    category: 'diversity',
    tier: 'silver',
    unlocked: distinctCategories.c >= 10,
    unlockedDate: null,
    progress: distinctCategories.c < 10 ? { current: distinctCategories.c, target: 10, unit: 'categories' } : undefined,
    value: distinctCategories.c >= 10 ? `${distinctCategories.c} categories` : undefined,
  });

  // ── Compute highlights (top stat cards) ──────────────────────────────────
  const highlights: MilestoneHighlight[] = [
    {
      label: 'Net Worth Peak',
      value: formatIdrInline(peakNw),
      icon: '💎',
      subtext: peakNwMonth ? `Reached in ${peakNwMonth}` : undefined,
    },
    {
      label: 'Total Tracked Spend',
      value: formatIdrInline(allTxRow.total_spend || 0),
      icon: '💸',
      subtext: `${allTxRow.c || 0} transactions logged`,
    },
    {
      label: 'Best Savings Rate',
      value: bestRate > 0 ? `${bestRate.toFixed(1)}%` : '-',
      icon: '💰',
      subtext: `${periodsAbove10} period(s) above 10%`,
    },
    {
      label: 'Savings Streak',
      value: `${savingsStreak}`,
      icon: '🔥',
      subtext: 'consecutive saving periods',
    },
    {
      label: 'Tracking Span',
      value: daysTracked > 0 ? `${Math.floor(daysTracked / 30)} mo` : '-',
      icon: '📅',
      subtext: `${daysTracked} days since first entry`,
    },
    {
      label: 'Net Worth Growth',
      value: nwGrowthPct !== 0 ? `${nwGrowthPct >= 0 ? '+' : ''}${nwGrowthPct.toFixed(0)}%` : '-',
      icon: nwGrowthPct >= 0 ? '📈' : '📉',
      subtext: `from ${formatIdrInline(firstNw)}`,
    },
  ];

  // ── Level / rank computation ─────────────────────────────────────────────
  const unlockedBadges = badges.filter((b) => b.unlocked);
  const unlockedCount = unlockedBadges.length;
  const totalCount = badges.length;
  const level = unlockedCount;

  const rankTitles = [
    'Newcomer', 'Tracker', 'Saver', 'Budgeter', 'Wealth Builder',
    'Investor', 'Disciplined', 'Strategist', 'Master', 'Guru', 'Legend',
  ];
  const title = rankTitles[Math.min(level, rankTitles.length - 1)];

  // Find next locked badge with the closest progress ratio
  const lockedWithProgress = badges
    .filter((b) => !b.unlocked && b.progress)
    .map((b) => ({ badge: b, ratio: (b.progress!.current / b.progress!.target) }))
    .sort((a, b) => b.ratio - a.ratio);
  const nextMilestone = lockedWithProgress.length > 0 ? lockedWithProgress[0].badge : null;
  const pointsToNext = totalCount - unlockedCount;

  // Progress to next level: based on overall completion
  const progressToNext = Math.round((unlockedCount / Math.max(totalCount, 1)) * 100);

  return {
    highlights,
    badges,
    unlockedCount,
    totalCount,
    nextMilestone,
    levelInfo: {
      level,
      title,
      progressToNext,
      pointsToNext,
    },
  };
}

// ─── Weekly Spending Tracker ──────────────────────────────────────────────────

export interface WeeklyTransactionItem {
  id: number;
  title: string;
  category: string;
  amount: number;
  type: string;
  done: number;
  created_time: string;
  date: string;
  isWeekend?: boolean;
}

export interface WeeklyBucket {
  weekNum: number;
  label: string;       // "Week 1 (May 21–27)"
  startDate: string;   // "2026-05-21"
  endDate: string;     // "2026-05-27"
  total: number;
  txCount: number;
  categoryTotals: Record<string, number>;
  avgDaily: number;
  weekdaySpend?: number;
  weekendSpend?: number;
  weekdayCount?: number;
  weekendCount?: number;
  transactions?: WeeklyTransactionItem[];
}

export interface WeeklySpendingResult {
  periodId: number;
  month: string;
  periodStart: string;
  periodEnd: string;
  weeks: WeeklyBucket[];
  totalSpend: number;
  totalTxCount: number;
  weeklyBudget: number;
  daysPerWeek: number[];
  income: number;
}

export function getWeeklySpending(periodId: number): WeeklySpendingResult {
  // Get period info
  const period = db.prepare('SELECT id, month, start_date, end_date FROM periods WHERE id = ?').get(periodId) as any;
  if (!period) {
    return { periodId, month: '', periodStart: '', periodEnd: '', weeks: [], totalSpend: 0, totalTxCount: 0, weeklyBudget: 0, daysPerWeek: [], income: 0 };
  }

  const startParts = period.start_date.split('-').map(Number);
  const endParts = period.end_date.split('-').map(Number);
  // Use local date construction to avoid UTC offset issues
  const start = new Date(startParts[0], startParts[1] - 1, startParts[2]);
  const end = new Date(endParts[0], endParts[1] - 1, endParts[2], 23, 59, 59);

  // Get income for the period
  const incomeRow = db.prepare('SELECT income FROM monthly_income WHERE period_id = ?').get(periodId) as any;
  const income = incomeRow?.income ?? 0;

  // Get all expense transactions for the period with created_time
  const txs = db.prepare(
    'SELECT id, title, category, amount, type, done, created_time, date FROM transactions WHERE period_id = ? AND done = 1 AND type IN (\'cash\', \'credit_expense\')'
  ).all(periodId) as any[];

  // Build weeks: 7-day buckets from period start
  const weeks: WeeklyBucket[] = [];
  let weekStart = new Date(start);
  let weekNum = 1;

  while (weekStart <= end) {
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekEnd.getDate() + 6);
    if (weekEnd > end) weekEnd.setTime(end.getTime());

    const startDateStr = `${weekStart.getFullYear()}-${String(weekStart.getMonth() + 1).padStart(2, '0')}-${String(weekStart.getDate()).padStart(2, '0')}`;
    const endDateStr = `${weekEnd.getFullYear()}-${String(weekEnd.getMonth() + 1).padStart(2, '0')}-${String(weekEnd.getDate()).padStart(2, '0')}`;
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    const label = `Week ${weekNum} (${monthNames[weekStart.getMonth()]} ${weekStart.getDate()}${weekEnd.getMonth() !== weekStart.getMonth() ? ' – ' + monthNames[weekEnd.getMonth()] + ' ' : '–'}${weekEnd.getDate()})`;

    // Filter transactions that fall in this week using created_time
    const weekTxs = txs.filter((t) => {
      let txDate: Date;
      if (t.created_time) {
        txDate = new Date(t.created_time);
      } else {
        txDate = new Date(t.date);
      }
      return txDate >= weekStart && txDate <= new Date(weekEnd.getTime() + 86399999); // include end day
    });

    let weekdaySpend = 0;
    let weekendSpend = 0;
    let weekdayCount = 0;
    let weekendCount = 0;

    const enrichedTxs: WeeklyTransactionItem[] = weekTxs.map((t) => {
      const txDate = t.created_time ? new Date(t.created_time) : new Date(t.date);
      const day = txDate.getDay();
      const isWeekend = day === 0 || day === 6;
      if (isWeekend) {
        weekendSpend += t.amount;
        weekendCount++;
      } else {
        weekdaySpend += t.amount;
        weekdayCount++;
      }
      return {
        id: t.id,
        title: t.title,
        category: t.category,
        amount: t.amount,
        type: t.type,
        done: t.done,
        created_time: t.created_time,
        date: t.date,
        isWeekend,
      };
    });

    enrichedTxs.sort((a, b) => {
      const dateA = a.created_time ? new Date(a.created_time).getTime() : new Date(a.date).getTime();
      const dateB = b.created_time ? new Date(b.created_time).getTime() : new Date(b.date).getTime();
      return dateB - dateA;
    });

    const total = weekTxs.reduce((s, t) => s + t.amount, 0);
    const categoryTotals: Record<string, number> = {};
    weekTxs.forEach((t) => {
      categoryTotals[t.category] = (categoryTotals[t.category] || 0) + t.amount;
    });

    const daysInWeek = Math.min(7, Math.floor((weekEnd.getTime() - weekStart.getTime()) / 86400000) + 1);
    const avgDaily = daysInWeek > 0 ? total / daysInWeek : 0;

    weeks.push({
      weekNum,
      label,
      startDate: startDateStr,
      endDate: endDateStr,
      total,
      txCount: weekTxs.length,
      categoryTotals,
      avgDaily,
      weekdaySpend,
      weekendSpend,
      weekdayCount,
      weekendCount,
      transactions: enrichedTxs,
    });

    weekStart = new Date(weekStart);
    weekStart.setDate(weekStart.getDate() + 7);
    weekNum++;
  }

  const totalSpend = weeks.reduce((s, w) => s + w.total, 0);
  const totalTxCount = weeks.reduce((s, w) => s + w.txCount, 0);

  // Weekly budget = income / number of weeks
  const totalDays = Math.floor((end.getTime() - start.getTime()) / 86400000) + 1;
  const numWeeks = Math.ceil(totalDays / 7);
  const weeklyBudget = income > 0 ? income / numWeeks : 0;

  const daysPerWeek = weeks.map((w) => {
    const sp = w.startDate.split('-').map(Number);
    const ep = w.endDate.split('-').map(Number);
    const s = new Date(sp[0], sp[1] - 1, sp[2]);
    const e = new Date(ep[0], ep[1] - 1, ep[2]);
    return Math.floor((e.getTime() - s.getTime()) / 86400000) + 1;
  });

  return {
    periodId,
    month: period.month,
    periodStart: period.start_date,
    periodEnd: period.end_date,
    weeks,
    totalSpend,
    totalTxCount,
    weeklyBudget,
    daysPerWeek,
    income,
  };
}

// ─── Recurring Cost Analysis ────────────────────────────────────────────────

export interface RecurringCostItem {
  id: number;
  title: string;
  category: string;
  amount: number;
  type: 'cash' | 'credit_expense' | 'credit_payment';
  active: boolean;
  end_date: string | null;
  isTemporary: boolean;
}

export interface RecurringCostResult {
  items: RecurringCostItem[];
  activeItems: RecurringCostItem[];
  pausedItems: RecurringCostItem[];
  monthlyTotal: number;
  annualTotal: number;
  monthlyByCategory: Record<string, number>;
  monthlyByType: { cash: number; credit_expense: number; credit_payment: number };
  categoryCount: number;
  activeCount: number;
  temporaryCount: number;
  largestItem: RecurringCostItem | null;
  avgPerItem: number;
  latestIncome?: number;
}

export function getRecurringCostAnalysis(): RecurringCostResult {
  const rows = db.prepare(`
    SELECT id, title, category, amount, type, active, end_date
    FROM recurring_transactions
    ORDER BY active DESC, amount DESC
  `).all() as any[];

  const items: RecurringCostItem[] = rows.map((r) => ({
    id: r.id,
    title: r.title,
    category: r.category,
    amount: r.amount,
    type: r.type,
    active: !!r.active,
    end_date: r.end_date,
    isTemporary: !!r.end_date,
  }));

  const activeItems = items.filter((i) => i.active);
  const pausedItems = items.filter((i) => !i.active);

  const monthlyTotal = activeItems.reduce((s, i) => s + i.amount, 0);
  const annualTotal = monthlyTotal * 12;

  const monthlyByCategory: Record<string, number> = {};
  for (const item of activeItems) {
    monthlyByCategory[item.category] = (monthlyByCategory[item.category] || 0) + item.amount;
  }

  const monthlyByType = { cash: 0, credit_expense: 0, credit_payment: 0 };
  for (const item of activeItems) {
    if (item.type in monthlyByType) {
      monthlyByType[item.type as keyof typeof monthlyByType] += item.amount;
    }
  }

  const temporaryCount = activeItems.filter((i) => i.isTemporary).length;
  const largestItem = activeItems.length > 0
    ? activeItems.reduce((max, i) => (i.amount > max.amount ? i : max))
    : null;
  const avgPerItem = activeItems.length > 0 ? monthlyTotal / activeItems.length : 0;
  const lastIncomeRow = db.prepare(`
    SELECT mi.income 
    FROM monthly_income mi 
    JOIN periods p ON mi.period_id = p.id 
    ORDER BY p.start_date DESC 
    LIMIT 1
  `).get() as { income?: number } | undefined;
  const latestIncome = lastIncomeRow?.income || 0;

  return {
    items,
    activeItems,
    pausedItems,
    monthlyTotal,
    annualTotal,
    monthlyByCategory,
    monthlyByType,
    categoryCount: Object.keys(monthlyByCategory).length,
    activeCount: activeItems.length,
    temporaryCount,
    largestItem,
    avgPerItem,
    latestIncome,
  };
}

// ─── Budget Pace ───────────────────────────────────────────────────────────

export interface BudgetPaceTransaction {
  id: number;
  title: string;
  amount: number;
  date: string;
  payment_method: string;
  type: string;
}

export interface BudgetPaceCategory {
  category: string;
  color: string;
  limit: number;
  spent: number;
  spent_pct: number;       // spent / limit * 100
  expected_pct: number;    // time_elapsed_pct, same for all categories
  pace_diff: number;       // spent_pct - expected_pct (positive = over pace)
  pace_status: 'on_track' | 'warning' | 'over_pace' | 'under_budget' | 'no_limit';
  projected_total: number; // linear projection at end of period
  projected_diff: number;  // projected_total - limit
  days_elapsed: number;
  days_total: number;
  days_remaining: number;
  remaining_budget: number;
  safe_daily_burn: number;
  actual_daily_burn: number;
  tx_count: number;
  transactions?: BudgetPaceTransaction[];
}

export interface BudgetPaceTimelinePoint {
  day: number;
  date: string;
  spent_daily: number;
  spent_cumulative: number;
  expected_cumulative: number;
  budget_limit: number;
  projected_cumulative?: number;
}

export interface BudgetPacePeriodOption {
  id: number;
  month: string;
  start_date: string;
  end_date: string;
  is_active: boolean;
}

export interface CategoryBudgetStatus {
  period_id: number;
  period_label: string;
  days_remaining: number;
  categories: { category: string; limit: number; spent: number }[];
}

/**
 * Lean per-category limit vs spend for the active period.
 * Same envelope as getBudgetPace (done=1, cash + credit_expense) but without
 * the transaction lists and timeline — this one is polled by the add-form
 * guardrail on every form mount, so the payload stays small.
 */
export function getCategoryBudgetStatus(periodId?: number): CategoryBudgetStatus {
  const activePeriod = getActivePeriod();
  const period = periodId
    ? (db.prepare('SELECT * FROM periods WHERE id = ?').get(periodId) as any)
    : activePeriod;
  if (!period) {
    return { period_id: 0, period_label: 'N/A', days_remaining: 0, categories: [] };
  }

  const startDate = new Date(period.start_date + 'T00:00:00');
  const endDate = new Date(period.end_date + 'T00:00:00');
  const { daysRemaining } = computePeriodDayInfo(startDate, endDate);

  const limitRows = db.prepare('SELECT name, monthly_limit FROM categories WHERE monthly_limit > 0').all() as any[];
  // Aggregate case-insensitively so 'Istri' and 'istri' cannot split one limit.
  const spentRows = db.prepare(`
    SELECT LOWER(TRIM(category)) AS key, SUM(amount) AS spent
    FROM transactions
    WHERE period_id = ? AND done = 1 AND type IN ('cash', 'credit_expense')
    GROUP BY LOWER(TRIM(category))
  `).all(period.id) as any[];
  const spentByKey = new Map<string, number>(spentRows.map((r) => [String(r.key), Number(r.spent) || 0]));

  // One row per limit, keyed by lower(name). When two category rows differ only
  // by case, keep the larger limit instead of listing the pair twice.
  const byKey = new Map<string, { category: string; limit: number }>();
  for (const row of limitRows) {
    const key = String(row.name).trim().toLowerCase();
    const limit = Number(row.monthly_limit) || 0;
    const prev = byKey.get(key);
    if (!prev || limit > prev.limit) byKey.set(key, { category: String(row.name), limit });
  }

  return {
    period_id: period.id,
    period_label: period.month,
    days_remaining: daysRemaining,
    categories: Array.from(byKey.entries()).map(([key, v]) => ({
      category: v.category,
      limit: v.limit,
      spent: spentByKey.get(key) ?? 0,
    })),
  };
}

export interface BudgetPaceResult {
  period_id: number;
  /** True when no period covers today (gap between salary day and kickoff) and the latest started period is shown instead. */
  is_fallback_period?: boolean;
  period_label: string;
  start_date: string;
  end_date: string;
  days_elapsed: number;
  days_total: number;
  days_remaining: number;
  time_elapsed_pct: number;    // days_elapsed / days_total * 100
  total_budget: number;        // sum of all category limits
  total_spent: number;         // sum of actual spending in budgeted categories
  remaining_budget: number;    // total_budget - total_spent
  total_expected: number;      // linear: total_budget * time_elapsed_pct / 100
  total_pace_diff: number;     // total_spent - total_expected
  total_pace_pct: number;      // (spent - expected) / expected * 100
  total_projected: number;     // projected total at period end
  safe_daily_burn: number;     // remaining_budget / days_remaining
  actual_daily_burn: number;   // total_spent / days_elapsed
  budget_burn_rate_ratio: number; // actual_daily_burn / (total_budget / days_total)
  run_out_day: number | null;  // day number when budget runs out if over-pacing
  run_out_date: string | null; // calendar date string when budget runs out
  overall_status: 'on_track' | 'warning' | 'over_pace' | 'critical';
  categories: BudgetPaceCategory[];
  available_periods: BudgetPacePeriodOption[];
  daily_timeline: BudgetPaceTimelinePoint[];
}

export function getBudgetPace(periodId?: number): BudgetPaceResult {
  // Resolve period
  const activePeriod = getActivePeriod();
  // A period only counts as live once it was kicked off (monthly_income row).
  // An approved email or manual transaction can create the period row early;
  // rendering that as active would zero every ratio on the page.
  const activeLive = activePeriod && db.prepare('SELECT 1 FROM monthly_income WHERE period_id = ?').get(activePeriod.id)
    ? activePeriod
    : null;
  // Gap between salary day and month kickoff: no kicked-off period covers today
  // yet. Fall back to the most recent started period instead of an empty result.
  const fallbackPeriod = !periodId && !activeLive
    ? (db.prepare(`SELECT * FROM periods WHERE start_date <= date('now', 'localtime') AND id IN (SELECT period_id FROM monthly_income) ORDER BY start_date DESC LIMIT 1`).get() as any)
    : null;
  const period = periodId
    ? (db.prepare('SELECT * FROM periods WHERE id = ?').get(periodId) as any)
    : (activeLive ?? fallbackPeriod);

  const available_periods: BudgetPacePeriodOption[] = db.prepare(`
    SELECT id, month, start_date, end_date
    FROM periods
    ORDER BY start_date DESC
  `).all().map((p: any) => ({
    id: p.id,
    month: p.month,
    start_date: p.start_date,
    end_date: p.end_date,
    is_active: activeLive ? p.id === activeLive.id : false,
  }));

  if (!period) {
    // No active period: return empty result
    return {
      period_id: 0,
      period_label: 'N/A',
      start_date: '',
      end_date: '',
      days_elapsed: 0,
      days_total: 0,
      days_remaining: 0,
      time_elapsed_pct: 0,
      total_budget: 0,
      total_spent: 0,
      remaining_budget: 0,
      total_expected: 0,
      total_pace_diff: 0,
      total_pace_pct: 0,
      total_projected: 0,
      safe_daily_burn: 0,
      actual_daily_burn: 0,
      budget_burn_rate_ratio: 1,
      run_out_day: null,
      run_out_date: null,
      overall_status: 'on_track',
      categories: [],
      available_periods,
      daily_timeline: [],
    };
  }

  const startDate = new Date(period.start_date + 'T00:00:00');
  const endDate = new Date(period.end_date + 'T00:00:00');
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const msPerDay = 1000 * 60 * 60 * 24;
  const days_total = Math.max(1, Math.round((endDate.getTime() - startDate.getTime()) / msPerDay) + 1);

  let days_elapsed = 0;
  if (today.getTime() >= endDate.getTime()) {
    days_elapsed = days_total;
  } else if (today.getTime() >= startDate.getTime()) {
    days_elapsed = Math.min(
      days_total,
      Math.max(0, Math.round((today.getTime() - startDate.getTime()) / msPerDay) + 1)
    );
  } else {
    days_elapsed = 0;
  }
  const days_remaining = Math.max(0, days_total - days_elapsed);
  const time_elapsed_pct = (days_elapsed / days_total) * 100;

  // Get all categories with budget limits
  const categories = db.prepare('SELECT name, color, monthly_limit FROM categories WHERE monthly_limit > 0').all() as any[];

  // Get detailed spending transactions for this period (done=1, cash & credit_expense)
  const txRows = db.prepare(`
    SELECT id, title, amount, category, type, payment_method, done,
           SUBSTR(COALESCE(created_time, date), 1, 10) AS day_date
    FROM transactions
    WHERE period_id = ? AND done = 1 AND type IN ('cash', 'credit_expense')
    ORDER BY COALESCE(created_time, date) DESC, id DESC
  `).all(period.id) as any[];

  const txByCategory = new Map<string, BudgetPaceTransaction[]>();
  const spendingByDay = new Map<string, number>();
  const spendingMap = new Map<string, number>();

  for (const tx of txRows) {
    const catList = txByCategory.get(tx.category) || [];
    catList.push({
      id: tx.id,
      title: tx.title,
      amount: tx.amount,
      date: tx.day_date,
      payment_method: tx.payment_method,
      type: tx.type,
    });
    txByCategory.set(tx.category, catList);

    const prevCatSpent = spendingMap.get(tx.category) || 0;
    spendingMap.set(tx.category, prevCatSpent + tx.amount);

    const prevDaySpent = spendingByDay.get(tx.day_date) || 0;
    spendingByDay.set(tx.day_date, prevDaySpent + tx.amount);
  }

  let total_budget = 0;
  let total_spent = 0;

  const paceCategories: BudgetPaceCategory[] = categories.map((cat) => {
    const limit = cat.monthly_limit || 0;
    const spent = spendingMap.get(cat.name) || 0;
    const spent_pct = limit > 0 ? (spent / limit) * 100 : 0;
    const expected_pct = time_elapsed_pct;
    const pace_diff = spent_pct - expected_pct;
    const projected_total = days_elapsed > 0 ? (spent / days_elapsed) * days_total : 0;
    const projected_diff = projected_total - limit;
    const remaining_budget = Math.max(0, limit - spent);
    const safe_daily_burn = days_remaining > 0 ? remaining_budget / days_remaining : 0;
    const actual_daily_burn = days_elapsed > 0 ? spent / days_elapsed : 0;
    const catTxs = txByCategory.get(cat.name) || [];

    let pace_status: BudgetPaceCategory['pace_status'];
    if (limit === 0) {
      pace_status = 'no_limit';
    } else if (spent >= limit) {
      pace_status = 'over_pace';
    } else if (pace_diff > 15) {
      pace_status = 'over_pace';
    } else if (pace_diff > 5) {
      pace_status = 'warning';
    } else if (spent_pct < expected_pct - 20) {
      pace_status = 'under_budget';
    } else {
      pace_status = 'on_track';
    }

    total_budget += limit;
    total_spent += spent;

    return {
      category: cat.name,
      color: cat.color,
      limit,
      spent,
      spent_pct,
      expected_pct,
      pace_diff,
      pace_status,
      projected_total,
      projected_diff,
      days_elapsed,
      days_total,
      days_remaining,
      remaining_budget,
      safe_daily_burn,
      actual_daily_burn,
      tx_count: catTxs.length,
      transactions: catTxs,
    };
  });

  const total_expected = total_budget * (time_elapsed_pct / 100);
  const total_pace_diff = total_spent - total_expected;
  const total_pace_pct = total_expected > 0 ? (total_pace_diff / total_expected) * 100 : 0;
  const total_projected = days_elapsed > 0 ? (total_spent / days_elapsed) * days_total : 0;
  const remaining_budget = Math.max(0, total_budget - total_spent);
  const safe_daily_burn = days_remaining > 0 ? remaining_budget / days_remaining : 0;
  const actual_daily_burn = days_elapsed > 0 ? total_spent / days_elapsed : 0;
  const standard_daily_budget = days_total > 0 ? total_budget / days_total : 1;
  const budget_burn_rate_ratio = standard_daily_budget > 0 ? actual_daily_burn / standard_daily_budget : 1;

  let run_out_day: number | null = null;
  let run_out_date: string | null = null;
  if (actual_daily_burn > 0 && total_budget > 0) {
    const projectedDay = Math.ceil(total_budget / actual_daily_burn);
    if (projectedDay <= days_total) {
      run_out_day = projectedDay;
      const runOutD = new Date(startDate.getTime() + (projectedDay - 1) * msPerDay);
      const y = runOutD.getFullYear();
      const m = String(runOutD.getMonth() + 1).padStart(2, '0');
      const d = String(runOutD.getDate()).padStart(2, '0');
      run_out_date = `${y}-${m}-${d}`;
    }
  }

  // Daily timeline
  const daily_timeline: BudgetPaceTimelinePoint[] = [];
  let runningCumulative = 0;
  for (let i = 0; i < days_total; i++) {
    const d = new Date(startDate.getTime() + i * msPerDay);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const dayOfMonth = String(d.getDate()).padStart(2, '0');
    const dateStr = `${y}-${m}-${dayOfMonth}`;
    const dayNum = i + 1;
    const spent_daily = spendingByDay.get(dateStr) || 0;

    if (dayNum <= days_elapsed) {
      runningCumulative += spent_daily;
    }

    const expected_cumulative = Math.round((dayNum / days_total) * total_budget);

    const point: BudgetPaceTimelinePoint = {
      day: dayNum,
      date: dateStr,
      spent_daily: dayNum <= days_elapsed ? spent_daily : 0,
      spent_cumulative: dayNum <= days_elapsed ? runningCumulative : (days_elapsed > 0 ? total_spent : 0),
      expected_cumulative,
      budget_limit: total_budget,
    };

    if (dayNum > days_elapsed && days_elapsed > 0) {
      point.projected_cumulative = Math.round(total_spent + (dayNum - days_elapsed) * actual_daily_burn);
    }

    daily_timeline.push(point);
  }

  let overall_status: BudgetPaceResult['overall_status'];
  if (total_budget === 0) {
    overall_status = 'on_track';
  } else if (total_spent >= total_budget) {
    overall_status = 'critical';
  } else if (total_pace_pct > 15) {
    overall_status = 'over_pace';
  } else if (total_pace_pct > 5) {
    overall_status = 'warning';
  } else {
    overall_status = 'on_track';
  }

  return {
    period_id: period.id,
    is_fallback_period: !periodId && !activeLive,
    period_label: period.month,
    start_date: period.start_date,
    end_date: period.end_date,
    days_elapsed,
    days_total,
    days_remaining,
    time_elapsed_pct,
    total_budget,
    total_spent,
    remaining_budget,
    total_expected,
    total_pace_diff,
    total_pace_pct,
    total_projected,
    safe_daily_burn,
    actual_daily_burn,
    budget_burn_rate_ratio,
    run_out_day,
    run_out_date,
    overall_status,
    categories: paceCategories,
    available_periods,
    daily_timeline,
  };
}

// ─── BBRI quote cache (KUR-29) ──────────────────────────────────────────────

export interface BbriQuoteRow {
  symbol: string;
  price: number;
  prev_close: number;
  ttm_dividend: number;
  fetched_at: string;
  last_dividend_date: string | null;
  dividends_json: string | null;
}

export function getCachedBbriQuote(symbol: string): BbriQuoteRow | null {
  const row = db
    .prepare('SELECT * FROM bbri_quotes WHERE symbol = ?')
    .get(symbol) as BbriQuoteRow | undefined;
  return row ?? null;
}

export function saveBbriQuote(q: {
  symbol: string;
  price: number;
  prev_close: number;
  ttm_dividend: number;
  fetched_at: string;
  last_dividend_date?: string | null;
  dividends?: { date: string; amount: number }[];
}): void {
  db.prepare(
    `INSERT INTO bbri_quotes (symbol, price, prev_close, ttm_dividend, fetched_at, last_dividend_date, dividends_json)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(symbol) DO UPDATE SET
       price = excluded.price,
       prev_close = excluded.prev_close,
       ttm_dividend = excluded.ttm_dividend,
       fetched_at = excluded.fetched_at,
       last_dividend_date = excluded.last_dividend_date,
       dividends_json = excluded.dividends_json`
  ).run(
    q.symbol,
    q.price,
    q.prev_close,
    q.ttm_dividend,
    q.fetched_at,
    q.last_dividend_date ?? null,
    q.dividends ? JSON.stringify(q.dividends) : null
  );
}

// ─── AKSes (KSEI) portfolio snapshot cache (KUR-40) ─────────────────────────

export interface KseiSnapshotRow {
  snapshot_date: string;
  total_value: number;
  breakdown_json: string | null;
  fetched_at: string;
}

export function getCachedKseiSnapshot(snapshotDate: string): KseiSnapshotRow | null {
  const row = db
    .prepare('SELECT * FROM ksei_snapshots WHERE snapshot_date = ?')
    .get(snapshotDate) as KseiSnapshotRow | undefined;
  return row ?? null;
}

export function getLatestKseiSnapshot(): KseiSnapshotRow | null {
  const row = db
    .prepare('SELECT * FROM ksei_snapshots ORDER BY snapshot_date DESC LIMIT 1')
    .get() as KseiSnapshotRow | undefined;
  return row ?? null;
}

export function saveKseiSnapshot(s: {
  snapshot_date: string;
  total_value: number;
  breakdown: { type: string; amount: number; percent: number }[];
  fetched_at: string;
}): void {
  db.prepare(
    `INSERT INTO ksei_snapshots (snapshot_date, total_value, breakdown_json, fetched_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(snapshot_date) DO UPDATE SET
       total_value = excluded.total_value,
       breakdown_json = excluded.breakdown_json,
       fetched_at = excluded.fetched_at`
  ).run(s.snapshot_date, s.total_value, JSON.stringify(s.breakdown), s.fetched_at);
}

// ─── AKSes (KSEI) drill-down raw cache (KUR-42 prep / KUR-143) ───────────────
// Shape-agnostic by design: payload_json is the response body VERBATIM, so
// these helpers are safe before the live shape is verified. No parsing here —
// that lands with the wiring ticket once fixtures confirm the real shape.

export interface KseiDetailSnapshotRow {
  snapshot_date: string;
  kind: string;
  code: string;
  payload_json: string;
  fetched_at: string;
}

export function getKseiDetailSnapshot(
  snapshotDate: string,
  kind: string,
  code = ''
): KseiDetailSnapshotRow | null {
  const row = db
    .prepare(
      'SELECT * FROM ksei_detail_snapshots WHERE snapshot_date = ? AND kind = ? AND code = ?'
    )
    .get(snapshotDate, kind, code) as KseiDetailSnapshotRow | undefined;
  return row ?? null;
}

export function getLatestKseiDetailSnapshot(
  kind: string,
  code = ''
): KseiDetailSnapshotRow | null {
  const row = db
    .prepare(
      'SELECT * FROM ksei_detail_snapshots WHERE kind = ? AND code = ? ORDER BY snapshot_date DESC LIMIT 1'
    )
    .get(kind, code) as KseiDetailSnapshotRow | undefined;
  return row ?? null;
}

export function saveKseiDetailSnapshot(s: {
  snapshot_date: string;
  kind: string;
  code?: string;
  payload_json: string;
  fetched_at: string;
}): void {
  db.prepare(
    `INSERT INTO ksei_detail_snapshots (snapshot_date, kind, code, payload_json, fetched_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(snapshot_date, kind, code) DO UPDATE SET
       payload_json = excluded.payload_json,
       fetched_at = excluded.fetched_at`
  ).run(s.snapshot_date, s.kind, s.code ?? '', s.payload_json, s.fetched_at);
}

// ============================================================
// Month Comparison Intelligence Hub
// ============================================================

export interface ComparePeriodSummary {
  id: number;
  month: string;
  start_date: string;
  end_date: string;
  income: number;
  outcome: {
    total: number;
    cash: number;
    credit_payment: number;
    credit_expenses: number;
  };
  invest_total: number;
  savings: number;
  savings_rate_pct: number;
  networth_total: number;
  tx_count: number;
  avg_per_tx: number;
  top_transactions: Array<{
    id: number;
    title: string;
    amount: number;
    category: string;
    date: string;
    type: string;
  }>;
}

export interface CategoryCompareRow {
  name: string;
  color: string;
  leftAmount: number;
  rightAmount: number;
  delta: number;
  pctChange: number;
  status: 'up' | 'down' | 'same' | 'new' | 'zero';
  leftCount: number;
  rightCount: number;
}

export interface CompareResult {
  availablePeriods: Array<{
    id: number;
    month: string;
    start_date: string;
    end_date: string;
    tx_count: number;
  }>;
  periodA: ComparePeriodSummary;
  periodB: ComparePeriodSummary;
  categories: CategoryCompareRow[];
  topDrivers: {
    topIncreases: CategoryCompareRow[];
    topSavings: CategoryCompareRow[];
  };
  insights: string[];
  categoryTransactions?: {
    category: string;
    periodA: Array<{ id: number; title: string; amount: number; date: string; type: string }>;
    periodB: Array<{ id: number; title: string; amount: number; date: string; type: string }>;
  };
}

export function getMonthComparison(options?: {
  periodAId?: number;
  periodBId?: number;
  monthA?: string;
  monthB?: string;
  drilldownCategory?: string;
}): CompareResult {
  const availablePeriods = db.prepare(`
    SELECT p.id, p.month, p.start_date, p.end_date, COUNT(t.id) as tx_count
    FROM periods p
    LEFT JOIN transactions t ON t.period_id = p.id AND t.done = 1
    GROUP BY p.id
    ORDER BY p.start_date DESC
  `).all() as Array<{ id: number; month: string; start_date: string; end_date: string; tx_count: number }>;

  if (availablePeriods.length === 0) {
    const emptyPeriod: ComparePeriodSummary = {
      id: 0,
      month: 'N/A',
      start_date: '',
      end_date: '',
      income: 0,
      outcome: { total: 0, cash: 0, credit_payment: 0, credit_expenses: 0 },
      invest_total: 0,
      savings: 0,
      savings_rate_pct: 0,
      networth_total: 0,
      tx_count: 0,
      avg_per_tx: 0,
      top_transactions: [],
    };
    return {
      availablePeriods: [],
      periodA: emptyPeriod,
      periodB: emptyPeriod,
      categories: [],
      topDrivers: { topIncreases: [], topSavings: [] },
      insights: ['Belum ada data periode yang tersedia untuk komparasi.'],
    };
  }

  // Resolve Period A and Period B
  let pB = availablePeriods[0];
  let pA = availablePeriods.length > 1 ? availablePeriods[1] : availablePeriods[0];

  if (options?.periodBId) {
    const found = availablePeriods.find((p) => p.id === options.periodBId);
    if (found) pB = found;
  } else if (options?.monthB) {
    const found = availablePeriods.find((p) => p.month === options.monthB);
    if (found) pB = found;
  }

  if (options?.periodAId) {
    const found = availablePeriods.find((p) => p.id === options.periodAId);
    if (found) pA = found;
  } else if (options?.monthA) {
    const found = availablePeriods.find((p) => p.month === options.monthA);
    if (found) pA = found;
  }

  const buildPeriodSummary = (p: typeof availablePeriods[0]): { summary: ComparePeriodSummary; txs: any[] } => {
    const txRows = db.prepare(`
      SELECT id, title, amount, category, date, type
      FROM transactions
      WHERE period_id = ? AND done = 1
      ORDER BY amount DESC
    `).all(p.id) as Array<{ id: number; title: string; amount: number; category: string; date: string; type: string }>;

    const cash = txRows.filter((t) => t.type === 'cash').reduce((sum, t) => sum + t.amount, 0);
    const credit_payment = txRows.filter((t) => t.type === 'credit_payment').reduce((sum, t) => sum + t.amount, 0);
    const credit_expenses = txRows.filter((t) => t.type === 'credit_expense').reduce((sum, t) => sum + t.amount, 0);
    const total_outcome = cash + credit_payment;
    const invest_total = txRows.filter((t) => t.category === INVEST_CATEGORY).reduce((sum, t) => sum + t.amount, 0);

    const incRow = db.prepare('SELECT income FROM monthly_income WHERE period_id = ?').get(p.id) as any;
    const income = incRow ? (incRow.income || 0) : 0;
    const savings = income - (total_outcome - invest_total);
    const savings_rate_pct = income > 0 ? Number(((savings / income) * 100).toFixed(2)) : 0;

    const nwRow = db.prepare('SELECT total FROM networth WHERE period_id = ?').get(p.id) as any;
    const networth_total = nwRow ? (nwRow.total || 0) : 0;
    const tx_count = txRows.length;
    const avg_per_tx = tx_count > 0 ? Math.round(total_outcome / tx_count) : 0;
    const top_transactions = txRows.slice(0, 5);

    return {
      summary: {
        id: p.id,
        month: p.month,
        start_date: p.start_date,
        end_date: p.end_date,
        income,
        outcome: {
          total: total_outcome,
          cash,
          credit_payment,
          credit_expenses,
        },
        invest_total,
        savings,
        savings_rate_pct,
        networth_total,
        tx_count,
        avg_per_tx,
        top_transactions,
      },
      txs: txRows,
    };
  };

  const dataA = buildPeriodSummary(pA);
  const dataB = buildPeriodSummary(pB);

  const catRows = db.prepare('SELECT name, color FROM categories').all() as Array<{ name: string; color: string }>;
  const catColorMap = new Map<string, string>();
  catRows.forEach((c) => catColorMap.set(c.name, c.color));

  const catMap = new Map<string, { leftAmount: number; rightAmount: number; leftCount: number; rightCount: number }>();

  for (const t of dataA.txs) {
    if (t.type === 'cash' || t.type === 'credit_payment') {
      const entry = catMap.get(t.category) || { leftAmount: 0, rightAmount: 0, leftCount: 0, rightCount: 0 };
      entry.leftAmount += t.amount;
      entry.leftCount += 1;
      catMap.set(t.category, entry);
    }
  }

  for (const t of dataB.txs) {
    if (t.type === 'cash' || t.type === 'credit_payment') {
      const entry = catMap.get(t.category) || { leftAmount: 0, rightAmount: 0, leftCount: 0, rightCount: 0 };
      entry.rightAmount += t.amount;
      entry.rightCount += 1;
      catMap.set(t.category, entry);
    }
  }

  const categories: CategoryCompareRow[] = Array.from(catMap.entries()).map(([name, val]) => {
    const delta = val.rightAmount - val.leftAmount;
    let status: 'up' | 'down' | 'same' | 'new' | 'zero' = 'same';
    if (val.leftAmount === 0 && val.rightAmount === 0) status = 'zero';
    else if (val.leftAmount === 0 && val.rightAmount > 0) status = 'new';
    else if (delta > 0) status = 'up';
    else if (delta < 0) status = 'down';

    const pctChange = val.leftAmount > 0
      ? Number(((delta / val.leftAmount) * 100).toFixed(1))
      : (val.rightAmount > 0 ? 100 : 0);

    return {
      name,
      color: catColorMap.get(name) || '#64748b',
      leftAmount: val.leftAmount,
      rightAmount: val.rightAmount,
      delta,
      pctChange,
      status,
      leftCount: val.leftCount,
      rightCount: val.rightCount,
    };
  }).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));

  const topIncreases = categories
    .filter((c) => c.delta > 0 && c.rightAmount > 0)
    .sort((a, b) => b.delta - a.delta)
    .slice(0, 3);

  const topSavings = categories
    .filter((c) => c.delta < 0)
    .sort((a, b) => a.delta - b.delta)
    .slice(0, 3);

  const insights: string[] = [];
  const outcomeDelta = dataB.summary.outcome.total - dataA.summary.outcome.total;
  const outcomePct = dataA.summary.outcome.total > 0
    ? Math.abs(Number(((outcomeDelta / dataA.summary.outcome.total) * 100).toFixed(1)))
    : 0;

  if (outcomeDelta > 0) {
    insights.push(
      `Total pengeluaran ${pB.month} (${formatIdrInline(dataB.summary.outcome.total)}) naik ${formatIdrInline(outcomeDelta)} (+${outcomePct}%) dibandingkan ${pA.month} (${formatIdrInline(dataA.summary.outcome.total)}).`
    );
  } else if (outcomeDelta < 0) {
    insights.push(
      `Total pengeluaran ${pB.month} (${formatIdrInline(dataB.summary.outcome.total)}) lebih hemat ${formatIdrInline(Math.abs(outcomeDelta))} (-${outcomePct}%) dibandingkan ${pA.month} (${formatIdrInline(dataA.summary.outcome.total)}).`
    );
  } else {
    insights.push(
      `Total pengeluaran ${pB.month} seimbang sama persis dengan ${pA.month} pada angka ${formatIdrInline(dataB.summary.outcome.total)}.`
    );
  }

  if (topIncreases.length > 0) {
    insights.push(
      `Pemicu kenaikan pengeluaran terbesar berasal dari kategori ${topIncreases[0].name} dengan penambahan +${formatIdrInline(topIncreases[0].delta)} (+${topIncreases[0].pctChange}%).`
    );
  }

  if (topSavings.length > 0) {
    insights.push(
      `Efisiensi biaya terbaik dicapai pada kategori ${topSavings[0].name} dengan penghematan ${formatIdrInline(Math.abs(topSavings[0].delta))} (${topSavings[0].pctChange}%).`
    );
  }

  if (dataB.summary.income > 0) {
    const surplusLabel = dataB.summary.savings >= 0 ? 'surplus' : 'defisit';
    insights.push(
      `Tingkat tabungan berada pada ${dataB.summary.savings_rate_pct}% (${surplusLabel} ${formatIdrInline(Math.abs(dataB.summary.savings))}), dibandingkan ${dataA.summary.savings_rate_pct}% pada ${pA.month}.`
    );
  }

  let categoryTransactions: CompareResult['categoryTransactions'] = undefined;
  if (options?.drilldownCategory) {
    const cat = options.drilldownCategory;
    const catTxsA = db.prepare(`
      SELECT id, title, amount, date, type
      FROM transactions
      WHERE period_id = ? AND category = ? AND done = 1
      ORDER BY date DESC, amount DESC
    `).all(pA.id, cat) as Array<{ id: number; title: string; amount: number; date: string; type: string }>;

    const catTxsB = db.prepare(`
      SELECT id, title, amount, date, type
      FROM transactions
      WHERE period_id = ? AND category = ? AND done = 1
      ORDER BY date DESC, amount DESC
    `).all(pB.id, cat) as Array<{ id: number; title: string; amount: number; date: string; type: string }>;

    categoryTransactions = {
      category: cat,
      periodA: catTxsA,
      periodB: catTxsB,
    };
  }

  return {
    availablePeriods,
    periodA: dataA.summary,
    periodB: dataB.summary,
    categories,
    topDrivers: {
      topIncreases,
      topSavings,
    },
    insights,
    categoryTransactions,
  };
}

// ─── Jenius email ingest queue ──────────────────────────────────────────────
// Flow: scripts/jenius-email-ingest.py (IMAP, launchd every 5 min) → POST
// /api/ingest/email → insertPendingEmailTx (pending) → EmailReviewModal
// (app open) → approvePendingEmailTx (real insertTransaction) | reject.

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export interface PendingEmailTx {
  id: number;
  message_id: string;
  source: string;
  subject: string;
  tx_date: string;
  tx_time: string;
  merchant: string;
  amount: number;
  card_last4: string;
  raw_excerpt: string;
  status: 'pending' | 'approved' | 'rejected';
  transaction_id: number | null;
  created_at: string;
}

/** Queue a parsed email. Returns the row id, or null when message_id was already seen. */
export function insertPendingEmailTx(row: {
  message_id: string;
  source?: string;
  subject: string;
  tx_date: string;
  tx_time?: string;
  merchant: string;
  amount: number;
  card_last4?: string;
  raw_excerpt?: string;
}): number | null {
  const res = db
    .prepare(
      `INSERT OR IGNORE INTO pending_email_tx (message_id, source, subject, tx_date, tx_time, merchant, amount, card_last4, raw_excerpt)
       VALUES (@message_id, @source, @subject, @tx_date, @tx_time, @merchant, @amount, @card_last4, @raw_excerpt)`
    )
    .run({
      message_id: row.message_id,
      source: row.source || 'jenius',
      subject: row.subject,
      tx_date: row.tx_date,
      tx_time: row.tx_time || '',
      merchant: row.merchant,
      amount: row.amount,
      card_last4: row.card_last4 || '',
      raw_excerpt: row.raw_excerpt || '',
    });
  return res.changes ? Number(res.lastInsertRowid) : null;
}

export function listPendingEmailTx(): PendingEmailTx[] {
  return db
    .prepare(`SELECT * FROM pending_email_tx WHERE status = 'pending' ORDER BY tx_date ASC, id ASC`)
    .all() as PendingEmailTx[];
}

export function getPendingEmailTx(id: number): PendingEmailTx | undefined {
  return db.prepare('SELECT * FROM pending_email_tx WHERE id = ?').get(id) as PendingEmailTx | undefined;
}

/** Confirm a queued email into `transactions` with the user's edits applied. */
export function approvePendingEmailTx(
  id: number,
  edits: { title?: string; category?: string; amount?: number; date?: string; time?: string; payment_method?: string }
): number {
  const row = getPendingEmailTx(id);
  if (!row) throw new Error('Pending transaction not found');
  if (row.status !== 'pending') throw new Error('Already resolved');

  // Same semantics as useTransactionForm: created_time carries the REAL
  // timestamp (day + clock from the email), while `date` is only the period
  // marker (21st of that period) — daily grouping reads created_time.
  const day = edits.date || row.tx_date; // YYYY-MM-DD
  // `time` arrives as HH:mm from the modal, but stored rows carry HH:mm:ss —
  // normalize to HH:mm before building the timestamp, otherwise the double
  // seconds ("T10:25:00:00") makes Date() throw Invalid time value.
  const hhmm = (edits.time || row.tx_time || '00:00').slice(0, 5);
  // Salary period, not calendar month: a day >= 21 belongs to NEXT month's
  // period (Dec 21 → "January 2027"). Reading the calendar month instead filed
  // every 21st..31st approval into the period that had just closed.
  const periodLabel = periodForDate(day);
  if (!periodLabel) throw new Error(`Invalid transaction date: ${day}`);
  const month = `${periodLabel.month} ${periodLabel.year}`;
  const period_id = ensurePeriod(month);
  const periodMonthIdx = MONTH_NAMES.indexOf(periodLabel.month) + 1;
  const localTs = new Date(`${day}T${hhmm}:00`);
  const created_time = isNaN(localTs.getTime()) ? new Date().toISOString() : localTs.toISOString();

  const txId = insertTransaction({
    period_id,
    // Period marker: 21st of the month the period is named after (the same
    // value useTransactionForm writes for this period).
    date: `${periodLabel.year}-${String(periodMonthIdx).padStart(2, '0')}-21`,
    title: edits.title || row.merchant || 'Transaksi Kartu Kredit Jenius',
    category: edits.category || 'Others',
    amount: edits.amount ?? row.amount,
    currency: 'IDR',
    type: 'credit_expense',
    payment_method: edits.payment_method || 'Credit',
    done: 1,
    created_time,
    notes: `email:${row.source}`,
  });

  db.prepare(`UPDATE pending_email_tx SET status = 'approved', transaction_id = ? WHERE id = ?`).run(txId, id);
  return txId;
}

export function rejectPendingEmailTx(id: number, reason = '') {
  db.prepare(`UPDATE pending_email_tx SET status = 'rejected', raw_excerpt = raw_excerpt || ? WHERE id = ?`).run(
    reason ? `\n[rejected: ${reason}]` : '',
    id
  );
}

// ─── Home Assets Inventory ──────────────────────────────────────────────────

const HOME_ASSET_CONDITIONS = new Set(['baru', 'baik', 'cukup', 'rusak']);
const HOME_ASSET_STATUSES = new Set(['active', 'sold', 'disposed']);
const HOME_ASSET_UPDATABLE = new Set([
  'name',
  'category',
  'purchase_date',
  'purchase_price',
  'current_value',
  'condition',
  'location',
  'quantity',
  'brand',
  'notes',
  'status',
  'sold_date',
  'sold_price',
]);

function normalizeAssetNullableText(val: unknown, field: string): string | null {
  if (val === undefined || val === null || typeof val === 'boolean') return null;
  if (typeof val === 'object') throw new Error(`${field} must be text`);
  const s = String(val).trim();
  return s.length > 0 ? s : null;
}

function normalizeAssetNullableDate(val: unknown, field: string): string | null {
  const s = normalizeAssetNullableText(val, field);
  if (s === null) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    throw new Error(`${field} must use YYYY-MM-DD format`);
  }
  return s;
}

function normalizeAssetNullablePrice(val: unknown, field: string): number | null {
  if (val === undefined || val === null || val === '' || typeof val === 'boolean') return null;
  if (typeof val === 'object') throw new Error(`${field} must be a number`);
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) {
    throw new Error(`${field} must be a non-negative number`);
  }
  return num;
}

function sanitizeAssetFields(raw: Record<string, unknown>, isCreate: boolean): Record<string, string | number | null> {
  const out: Record<string, string | number | null> = {};

  if (isCreate || Object.prototype.hasOwnProperty.call(raw, 'name')) {
    const nameVal = raw.name;
    if (typeof nameVal !== 'string' || !nameVal.trim()) {
      throw new Error('name is required');
    }
    out.name = nameVal.trim();
  }

  if (isCreate || Object.prototype.hasOwnProperty.call(raw, 'category')) {
    const catVal = raw.category;
    if (catVal === undefined || catVal === null) {
      if (isCreate) out.category = 'Lainnya';
      else throw new Error('category cannot be empty');
    } else if (typeof catVal !== 'string' || !catVal.trim()) {
      throw new Error('category cannot be empty');
    } else {
      out.category = catVal.trim();
    }
  }

  if (isCreate || Object.prototype.hasOwnProperty.call(raw, 'quantity')) {
    const qVal = raw.quantity;
    if (qVal === undefined || qVal === null || qVal === '' || typeof qVal === 'boolean') {
      if (isCreate) out.quantity = 1;
      else throw new Error('quantity must be an integer >= 1');
    } else {
      const q = Number(qVal);
      if (!Number.isInteger(q) || q < 1) {
        throw new Error('quantity must be an integer >= 1');
      }
      out.quantity = q;
    }
  }

  if (isCreate || Object.prototype.hasOwnProperty.call(raw, 'condition')) {
    const cVal = raw.condition;
    if (cVal === undefined || cVal === null || cVal === '' || typeof cVal === 'boolean') {
      if (isCreate) out.condition = 'baik';
      else throw new Error('Invalid condition');
    } else if (typeof cVal !== 'string' || !HOME_ASSET_CONDITIONS.has(cVal)) {
      throw new Error('Invalid condition');
    } else {
      out.condition = cVal;
    }
  }

  if (isCreate || Object.prototype.hasOwnProperty.call(raw, 'status')) {
    const sVal = raw.status;
    if (sVal === undefined || sVal === null || sVal === '' || typeof sVal === 'boolean') {
      if (isCreate) out.status = 'active';
      else throw new Error('Invalid status');
    } else if (typeof sVal !== 'string' || !HOME_ASSET_STATUSES.has(sVal)) {
      throw new Error('Invalid status');
    } else {
      out.status = sVal;
    }
  }

  if (isCreate || Object.prototype.hasOwnProperty.call(raw, 'purchase_date')) {
    out.purchase_date = normalizeAssetNullableDate(raw.purchase_date, 'purchase_date');
  }
  if (isCreate || Object.prototype.hasOwnProperty.call(raw, 'sold_date')) {
    out.sold_date = normalizeAssetNullableDate(raw.sold_date, 'sold_date');
  }
  if (isCreate || Object.prototype.hasOwnProperty.call(raw, 'purchase_price')) {
    out.purchase_price = normalizeAssetNullablePrice(raw.purchase_price, 'purchase_price');
  }
  if (isCreate || Object.prototype.hasOwnProperty.call(raw, 'current_value')) {
    out.current_value = normalizeAssetNullablePrice(raw.current_value, 'current_value');
  }
  if (isCreate || Object.prototype.hasOwnProperty.call(raw, 'sold_price')) {
    out.sold_price = normalizeAssetNullablePrice(raw.sold_price, 'sold_price');
  }
  if (isCreate || Object.prototype.hasOwnProperty.call(raw, 'location')) {
    out.location = normalizeAssetNullableText(raw.location, 'location');
  }
  if (isCreate || Object.prototype.hasOwnProperty.call(raw, 'brand')) {
    out.brand = normalizeAssetNullableText(raw.brand, 'brand');
  }
  if (isCreate || Object.prototype.hasOwnProperty.call(raw, 'notes')) {
    out.notes = normalizeAssetNullableText(raw.notes, 'notes');
  }

  // Never let undefined/boolean/object slip through to better-sqlite3 bind
  for (const key of Object.keys(out)) {
    if (!HOME_ASSET_UPDATABLE.has(key) || out[key] === undefined) {
      delete out[key];
    }
  }
  return out;
}

export function getAssets(filters?: { category?: string; status?: string; q?: string }) {
  let sql = 'SELECT * FROM home_assets WHERE 1=1';
  const params: any[] = [];
  if (filters?.category && filters.category !== 'all') {
    sql += ' AND category = ?';
    params.push(filters.category);
  }
  if (filters?.status && filters.status !== 'all') {
    sql += ' AND status = ?';
    params.push(filters.status);
  }
  if (filters?.q && filters.q.trim()) {
    const like = `%${filters.q.trim()}%`;
    sql += ' AND (name LIKE ? OR COALESCE(brand, \'\') LIKE ? OR COALESCE(notes, \'\') LIKE ? OR COALESCE(location, \'\') LIKE ? OR category LIKE ?)';
    params.push(like, like, like, like, like);
  }
  sql += ` ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'sold' THEN 1 ELSE 2 END, COALESCE(updated_at, created_at) DESC, id DESC`;
  return db.prepare(sql).all(...params) as any[];
}

export function getAssetById(id: number) {
  return db.prepare('SELECT * FROM home_assets WHERE id = ?').get(id) as any;
}

export function createAsset(asset: Record<string, any>) {
  const clean = sanitizeAssetFields(asset || {}, true);
  const stmt = db.prepare(`
    INSERT INTO home_assets (
      name, category, purchase_date, purchase_price, current_value,
      condition, location, quantity, brand, notes, status, sold_date, sold_price
    )
    VALUES (
      @name, @category, @purchase_date, @purchase_price, @current_value,
      @condition, @location, @quantity, @brand, @notes, @status, @sold_date, @sold_price
    )
  `);
  const result = stmt.run(clean);
  return getAssetById(Number(result.lastInsertRowid));
}

export function updateAsset(id: number, patch: Record<string, any>) {
  const existing = getAssetById(id);
  if (!existing) return null;
  const clean = sanitizeAssetFields(patch || {}, false);
  const fields = Object.keys(clean);
  if (fields.length === 0) return existing;
  const setClause = fields.map((f) => `${f} = @${f}`).join(', ');
  const stmt = db.prepare(`UPDATE home_assets SET ${setClause}, updated_at = CURRENT_TIMESTAMP WHERE id = @id`);
  stmt.run({ ...clean, id });
  return getAssetById(id);
}

export function deleteAsset(id: number): boolean {
  const res = db.prepare('DELETE FROM home_assets WHERE id = ?').run(id);
  return res.changes > 0;
}
