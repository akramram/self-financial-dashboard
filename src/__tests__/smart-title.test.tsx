/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import React from 'react';

import { parseSmartTitle } from '../lib/utils';
import { useTransactionForm, todayLocal } from '../hooks/useTransactionForm';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import QuickAddTransactionModal from '../components/QuickAddTransactionModal';

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const fetchMock = vi.fn();

describe('parseSmartTitle', () => {
  const today = new Date('2026-12-06T10:00:00');

  it('extracts quick-amount token and cleans the title', () => {
    expect(parseSmartTitle('Kopi 25rb', today)).toMatchObject({ title: 'Kopi', amount: 25000, date: null });
    expect(parseSmartTitle('Netflix 1,5jt', today)).toMatchObject({ title: 'Netflix', amount: 1500000, date: null });
    expect(parseSmartTitle('Makan 35.000', today)).toMatchObject({ title: 'Makan', amount: 35000, date: null });
  });

  it('extracts relative day words', () => {
    expect(parseSmartTitle('Bensin kemarin', today)).toMatchObject({ title: 'Bensin', amount: null, date: '2026-12-05', dateWord: 'kemarin' });
    expect(parseSmartTitle('Bensin yesterday', today)).toMatchObject({ date: '2026-12-05' });
    expect(parseSmartTitle('Kopi hari ini', today)).toMatchObject({ title: 'Kopi', date: '2026-12-06', dateWord: 'hari ini' });
  });

  it('handles full one-liner: title + amount + day word', () => {
    expect(parseSmartTitle('Grab 32rb kemarin', today)).toMatchObject({
      title: 'Grab', amount: 32000, date: '2026-12-05', dateWord: 'kemarin',
    });
  });

  it('returns nulls for a plain title', () => {
    expect(parseSmartTitle('Kontrakan rumah', today)).toMatchObject({ title: 'Kontrakan rumah', amount: null, date: null });
  });

  it('keeps the raw text when stripping would empty the title', () => {
    expect(parseSmartTitle('25rb', today)).toMatchObject({ title: '25rb', amount: 25000 });
  });

  it('does not treat short numbers as amounts ("Kopi 25" stays intact)', () => {
    expect(parseSmartTitle('Kopi 25', today)).toMatchObject({ title: 'Kopi 25', amount: null });
  });
});

describe('useTransactionForm — smart title', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => [] } as Response);
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('suggests only while the amount field is empty', () => {
    const { result } = renderHook(() => useTransactionForm());
    act(() => result.current.setTitle('Kopi 25rb'));
    expect(result.current.smartTitle).toMatchObject({ title: 'Kopi', amount: 25000 });
    // user typed an amount manually → no suggestion
    act(() => result.current.setAmount('30000'));
    expect(result.current.smartTitle).toBeNull();
  });

  it('applySmartTitle fills title, amount, and yesterday date + snaps period', () => {
    const { result } = renderHook(() => useTransactionForm());
    act(() => result.current.setTitle('Grab 32rb kemarin'));
    expect(result.current.smartTitle).not.toBeNull();
    act(() => result.current.applySmartTitle());
    expect(result.current.title).toBe('Grab');
    expect(result.current.parsedAmount).toBe(32000);
    // yesterday (local) — computed the same way the hook does
    const y = new Date();
    y.setDate(y.getDate() - 1);
    expect(result.current.txDate).toBe(y.toLocaleDateString('en-CA'));
    expect(result.current.isJustNow).toBe(false);
  });

  it('does not suggest a date override after the user picked a date', () => {
    const { result } = renderHook(() => useTransactionForm());
    act(() => result.current.handleDateChange('2026-11-01'));
    act(() => result.current.setTitle('Kopi hari ini'));
    // "hari ini" differs from the picked date but isJustNow is false → no chip
    expect(result.current.smartTitle).toBeNull();
  });

  it('no suggestion for a plain title', () => {
    const { result } = renderHook(() => useTransactionForm());
    act(() => result.current.setTitle('Kontrakan'));
    expect(result.current.smartTitle).toBeNull();
  });
});

describe('QuickAddTransactionModal: smart title chip', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => [] } as Response);
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows the chip for a one-liner title and applies it on click', async () => {
    render(<QuickAddTransactionModal open={true} onOpenChange={() => {}} />);
    expect(screen.queryByTestId('smart-title-chip')).toBeNull();

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Kopi 25rb kemarin' } });
    const chip = await screen.findByTestId('smart-title-chip');
    expect(chip).toHaveTextContent('Kopi');
    expect(chip).toHaveTextContent('Rp25.000');
    expect(chip).toHaveTextContent('kemarin');

    fireEvent.click(chip);
    await waitFor(() => {
      expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('Kopi');
      expect((screen.getByLabelText('Amount (IDR)') as HTMLInputElement).value).toBe('25000');
    });
    // chip disappears once the amount field is filled
    expect(screen.queryByTestId('smart-title-chip')).toBeNull();
  });
});
