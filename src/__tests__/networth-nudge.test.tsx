/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';

import NetworthNudge from '../components/NetworthNudge';
import type { NetworthRecord } from '../lib/data';

function rec(month: string, date: string, total: number): NetworthRecord {
  return {
    period_id: 1,
    month,
    date,
    total,
    currency: 'IDR',
    month_over_month_change: null,
    month_over_month_pct: null,
    breakdown: {},
  };
}

describe('NetworthNudge', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('renders nothing when the active period already has a snapshot', () => {
    const { container } = render(
      <NetworthNudge networth={[rec('December 2026', '2026-11-21', 1000)]} activeMonth="December 2026" />,
    );
    expect(container.innerHTML).toBe('');
  });

  it('nudges when the active period is missing, showing the latest figure', () => {
    render(
      <NetworthNudge
        networth={[rec('October 2026', '2026-09-21', 5000000), rec('November 2026', '2026-10-21', 7000000)]}
        activeMonth="December 2026"
      />,
    );
    expect(screen.getByText('Net worth December 2026 belum dicatat')).toBeInTheDocument();
    // latest by date, not array order
    expect(screen.getByText(/November 2026/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Catat sekarang' })).toHaveAttribute('href', '/add#networth');
  });

  it('handles a completely empty history', () => {
    render(<NetworthNudge networth={[]} activeMonth="December 2026" />);
    expect(screen.getByText('Belum ada catatan net worth sama sekali.')).toBeInTheDocument();
  });

  it('dismiss persists per period in localStorage', () => {
    const { unmount } = render(
      <NetworthNudge networth={[rec('November 2026', '2026-10-21', 1)]} activeMonth="December 2026" />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Tutup pengingat net worth' }));
    expect(screen.queryByText('Net worth December 2026 belum dicatat')).not.toBeInTheDocument();
    expect(localStorage.getItem('fin-nw-nudge-dismissed-December 2026')).toBe('1');
    unmount();

    // stays hidden on remount for the same period...
    const { container } = render(
      <NetworthNudge networth={[rec('November 2026', '2026-10-21', 1)]} activeMonth="December 2026" />,
    );
    // effect-driven dismiss: initial render shows, effect hides
    expect(container.querySelector('[role="status"]')).toBeNull();
  });

  it('has 44px tap targets on both controls', () => {
    render(
      <NetworthNudge networth={[rec('November 2026', '2026-10-21', 1)]} activeMonth="December 2026" />,
    );
    expect(screen.getByRole('button', { name: 'Tutup pengingat net worth' }).className).toMatch(/w-11/);
    expect(screen.getByRole('link', { name: 'Catat sekarang' }).className).toMatch(/min-h-\[44px\]/);
  });
});
