/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React, { useState } from 'react';
import EditTransactionDialog from '../components/EditTransactionDialog';
import type { Transaction } from '../lib/data';

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = ResizeObserverMock as unknown as typeof ResizeObserver;
}

const BASE_TX: Partial<Transaction> = {
  id: 42,
  period_id: 10,
  date: '2026-10-21',
  title: 'Kopi Kenangan',
  category: 'Food',
  amount: 25000,
  currency: 'IDR',
  type: 'cash',
  payment_method: 'Cash',
  done: true,
  notes: 'Morning coffee',
  created_time: '2026-11-05T09:30:00.000Z',
};

const PERIODS = [
  { period_id: 10, month: 'November 2026' },
  { period_id: 11, month: 'December 2026' },
];

function Harness({
  initial = BASE_TX,
  onSave = vi.fn(),
  showMonth = true,
  periods = PERIODS,
}: {
  initial?: Partial<Transaction>;
  onSave?: () => void | Promise<void>;
  showMonth?: boolean;
  periods?: { period_id: number; month: string }[];
}) {
  const [tx, setTx] = useState<Partial<Transaction>>(initial);
  return (
    <EditTransactionDialog
      open={true}
      transaction={tx}
      onChange={(field, value) => setTx((prev) => ({ ...prev, [field]: value }))}
      onSave={onSave}
      onCancel={vi.fn()}
      showMonth={showMonth}
      periods={periods}
      categories={['Food', 'Transport', 'Utilities']}
    />
  );
}

describe('EditTransactionDialog', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ category: 'Coffee', confidence: 0.9, match_type: 'exact', sample_count: 4 }),
      } as Response),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('allows clearing amount without snapping to 0 and parses quick suffixes (50k, 1.5jt)', () => {
    const onSave = vi.fn();
    render(<Harness onSave={onSave} />);
    const amountInput = screen.getByLabelText('Amount (IDR)') as HTMLInputElement;

    fireEvent.change(amountInput, { target: { value: '' } });
    expect(amountInput.value).toBe('');

    fireEvent.change(amountInput, { target: { value: '50k' } });
    expect(amountInput.value).toBe('50k');
    expect(screen.getByTestId('edit-amount-preview')).toHaveTextContent('Rp50.000');

    fireEvent.change(amountInput, { target: { value: '1.5jt' } });
    expect(screen.getByTestId('edit-amount-preview')).toHaveTextContent('Rp1.500.000');

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('blocks save with inline error when title is empty or amount is invalid', () => {
    const onSave = vi.fn();
    render(<Harness onSave={onSave} />);

    const titleInput = screen.getByLabelText('Title') as HTMLInputElement;
    fireEvent.change(titleInput, { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Title cannot be empty');
    expect(onSave).not.toHaveBeenCalled();

    fireEvent.change(titleInput, { target: { value: 'Kopi' } });
    const amountInput = screen.getByLabelText('Amount (IDR)') as HTMLInputElement;
    fireEvent.change(amountInput, { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Amount must be greater than 0');
    expect(onSave).not.toHaveBeenCalled();
  });

  it('uses real period_id values in Period selector and preserves tap-title select all', () => {
    render(<Harness />);
    const periodSelect = screen.getByLabelText('Period') as HTMLSelectElement;
    expect(periodSelect.value).toBe('10');

    fireEvent.change(periodSelect, { target: { value: '11' } });
    expect(periodSelect.value).toBe('11');

    const titleInput = screen.getByLabelText('Title') as HTMLInputElement;
    fireEvent.focus(titleInput);
    expect(titleInput.selectionStart).toBe(0);
    expect(titleInput.selectionEnd).toBe('Kopi Kenangan'.length);
  });

  it('surfaces category auto-suggest hint chip without overwriting existing category', async () => {
    render(<Harness />);
    const catInput = screen.getByLabelText('Category') as HTMLInputElement;
    expect(catInput.value).toBe('Food');

    const suggestBtn = await screen.findByRole('button', { name: /Use: Coffee/i });
    fireEvent.click(suggestBtn);
    await waitFor(() => {
      expect(catInput.value).toBe('Coffee');
    });
  });

  it('meets mobile bottom-sheet, decimal inputMode, overscroll-contain, and 44px touch target standards', () => {
    render(<Harness />);
    const amountInput = screen.getByLabelText('Amount (IDR)');
    expect(amountInput).toHaveAttribute('inputmode', 'decimal');
    expect(amountInput.className).toContain('min-h-[44px]');

    const form = document.getElementById('edit-tx-form')!;
    expect(form.className).toContain('overscroll-contain');

    const dialog = screen.getByRole('dialog');
    expect(dialog.className).toContain('max-md:bottom-0');
    expect(dialog.className).toContain('max-md:max-h-[90dvh]');
  });
});
