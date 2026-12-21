import { describe, it, expect, vi } from 'vitest';

// Isolated in-memory DB — data/financial.db is never touched.
vi.mock('better-sqlite3', async () => {
  const actual = await vi.importActual<{ default: any }>('better-sqlite3');
  const RealDatabase = actual.default ?? actual;
  const MockDatabase = function (this: any) {
    return new RealDatabase(':memory:');
  };
  return { default: MockDatabase };
});

import { db, insertPendingEmailTx, approvePendingEmailTx, getTransactionById } from '../lib/db';

function queue(tx_date: string, tx_time = '10:15'): number {
  return insertPendingEmailTx({
    message_id: `m-${tx_date}-${tx_time}`,
    source: 'jenius',
    subject: 'Transaksi Kartu Kredit',
    tx_date,
    tx_time: `${tx_time}:00`,
    merchant: 'Kopi Kenangan',
    amount: 25_000,
    card_last4: '9514',
    raw_excerpt: 'raw',
  }) as number;
}

function periodOf(txId: number) {
  const tx = getTransactionById(txId) as any;
  const period = db.prepare('SELECT month, start_date, end_date FROM periods WHERE id = ?').get(tx.period_id) as any;
  return { tx, period };
}

describe('approvePendingEmailTx — salary period mapping', () => {
  it('files a day-21 approval into NEXT month\'s period (Dec 21 → January 2027)', () => {
    const { tx, period } = periodOf(approvePendingEmailTx(queue('2026-12-21'), {}));
    expect(period.month).toBe('January 2027');
    expect(period.start_date).toBe('2026-12-21');
    expect(period.end_date).toBe('2027-01-20');
    // Period marker: 21st of the month the period is named after.
    expect(tx.date).toBe('2027-01-21');
    expect(tx.notes).toBe('email:jenius');
  });

  it('files a day-20 approval into the period that is still running (Dec 20 → December 2026)', () => {
    const { tx, period } = periodOf(approvePendingEmailTx(queue('2026-12-20'), {}));
    expect(period.month).toBe('December 2026');
    expect(tx.date).toBe('2026-12-21');
  });

  it('rolls the year over for late-December approvals (Jan 5 → January 2027)', () => {
    const { tx, period } = periodOf(approvePendingEmailTx(queue('2027-01-05'), {}));
    expect(period.month).toBe('January 2027');
    expect(tx.date).toBe('2027-01-21');
  });

  it('keeps the email clock in created_time (local day + time), edited time wins', () => {
    const id = approvePendingEmailTx(queue('2026-12-22', '08:30'), { time: '09:45' });
    const tx = getTransactionById(id) as any;
    const created = new Date(tx.created_time);
    expect(created.getFullYear()).toBe(2026);
    expect(created.getMonth()).toBe(11);
    expect(created.getDate()).toBe(22);
    expect(created.getHours()).toBe(9);
    expect(created.getMinutes()).toBe(45);
  });
});
