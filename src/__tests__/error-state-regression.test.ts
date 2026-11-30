/**
 * Source-scan regression: fetch gagal tidak boleh disamarkan jadi "no data".
 *
 * Tiga permukaan ini sebelumnya memakai `.catch(() => {})` / `.catch(() => setData(null))`
 * sehingga kegagalan API tampil identik dengan periode kosong (user tidak bisa
 * membedakan "gagal memuat" dari "belum ada transaksi"). Sekarang masing-masing
 * wajib punya state error eksplisit + ErrorState yang merender role="alert".
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

const ROOT = join(__dirname, '..');

const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');

const SURFACES = [
  'components/SpendingAnalytics.tsx',
  'components/WeeklyTracker.tsx',
  'components/CreditCardTracker.tsx',
];

describe('fetch error tidak ditelan jadi empty state', () => {
  for (const rel of SURFACES) {
    it(`${rel}: punya state error + render ErrorState`, () => {
      const src = read(rel);
      expect(src).toMatch(/loadError/);
      expect(src).toMatch(/<ErrorState/);
      expect(src).toMatch(/from '\.\/ui\/error-state'/);
    });
  }

  it('tidak ada lagi catch kosong pada fetch data utama', () => {
    for (const rel of SURFACES) {
      const src = read(rel);
      // `.catch(() => {})` dan `.catch(() => setData(null))` = kegagalan senyap
      expect(src).not.toMatch(/\.catch\(\(\)\s*=>\s*\{\s*\}\)/);
      expect(src).not.toMatch(/\.catch\(\(\)\s*=>\s*setData\(null\)\)/);
    }
  });
});
