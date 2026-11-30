/**
 * @vitest-environment jsdom
 * @jest-dom
 *
 * ErrorState — melengkapi LoadingState + EmptyState. Sebelumnya fetch gagal
 * ditelan `.catch(() => {})` sehingga layar menampilkan "belum ada data"
 * padahal gagal memuat. Test ini mengunci kontrak: role=alert, ikon
 * aria-hidden, retry hanya dirender saat ada handler, dan tap target 44px.
 */
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ErrorState from '../components/ui/error-state';

describe('ErrorState', () => {
  it('role=alert + pesan + hint, ikon aria-hidden', () => {
    const { container } = render(
      <ErrorState message="Gagal memuat data." hint="Periksa koneksi." />
    );
    const root = container.firstElementChild!;
    expect(root).toHaveAttribute('role', 'alert');
    expect(screen.getByText('Gagal memuat data.')).toBeInTheDocument();
    expect(screen.getByText('Periksa koneksi.')).toBeInTheDocument();
    const icon = root.querySelector('svg');
    expect(icon).toHaveAttribute('aria-hidden', 'true');
  });

  it('tanpa onRetry tidak merender tombol (tidak ada kontrol mati)', () => {
    render(<ErrorState message="Gagal memuat data." />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('retry memanggil handler, label default "Coba lagi", target 44px', () => {
    const onRetry = vi.fn();
    render(<ErrorState message="Gagal memuat data." onRetry={onRetry} />);
    const btn = screen.getByRole('button', { name: /Coba lagi/ });
    expect(btn).toHaveClass('min-h-[44px]');
    fireEvent.click(btn);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('label retry bisa dikustom', () => {
    render(
      <ErrorState message="Gagal." onRetry={() => {}} retryLabel="Muat ulang" />
    );
    expect(screen.getByRole('button', { name: /Muat ulang/ })).toBeInTheDocument();
  });
});
