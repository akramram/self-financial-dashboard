/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';

import CategoryBudgetGuardrail, { invalidateBudgetGuardrailCache } from '../components/CategoryBudgetGuardrail';
import { notifyDataChanged } from '../lib/dataSync';

function mockPace(payload: unknown, ok = true) {
  const fetchMock = vi.fn(async () => ({
    ok,
    json: async () => payload,
  }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const PACE = {
  period_label: 'December 2026',
  days_remaining: 8,
  categories: [
    { category: 'Belanja', limit: 3000000, spent: 1800000 },
    { category: 'Tagihan', limit: 3500000, spent: 3400000 },
    { category: 'Makanan', limit: 0, spent: 250000 },
    { category: 'Istri', limit: 3200000, spent: 4000000 },
  ],
};

beforeEach(() => {
  invalidateBudgetGuardrailCache();
  vi.unstubAllGlobals();
});

describe('CategoryBudgetGuardrail — live category limit in the add form', () => {
  it('shows current usage and what the typed amount adds', async () => {
    mockPace(PACE);
    render(<CategoryBudgetGuardrail category="Belanja" amount={600000} />);

    const box = await screen.findByTestId('budget-guardrail');
    expect(box).toHaveTextContent('Belanja');
    expect(box).toHaveTextContent('IDR 1.800.000');
    expect(box).toHaveTextContent('/ IDR 3.000.000');
    // (1.8M + 600k) / 3M = 80% → warning tone, sisa 600k
    expect(box).toHaveTextContent('80% terpakai setelah ini');
    expect(box).toHaveTextContent('sisa IDR 600.000');
    expect(box.getAttribute('aria-label')).toContain('80 persen');
  });

  it('warns when the transaction pushes the category over its limit', async () => {
    mockPace(PACE);
    render(<CategoryBudgetGuardrail category="Tagihan" amount={250000} />);

    const box = await screen.findByTestId('budget-guardrail');
    expect(box).toHaveTextContent('Lewat limit IDR 150.000 setelah ini');
    expect(box.getAttribute('aria-label')).toContain('lewat limit IDR 150.000');
  });

  it('reports the plain remaining amount when no amount is typed yet', async () => {
    mockPace(PACE);
    render(<CategoryBudgetGuardrail category="Belanja" amount={0} />);

    const box = await screen.findByTestId('budget-guardrail');
    expect(box).toHaveTextContent('60% terpakai');
    expect(box).toHaveTextContent('sisa IDR 1.200.000');
    expect(box.textContent).not.toContain('setelah ini');
  });

  it('hides for a category without a monthly limit', async () => {
    mockPace(PACE);
    render(<CategoryBudgetGuardrail category="Makanan" amount={100000} />);
    await waitFor(() => expect(screen.queryByTestId('budget-guardrail')).not.toBeInTheDocument());
  });

  it('hides for a category the pace payload does not know', async () => {
    mockPace(PACE);
    render(<CategoryBudgetGuardrail category="Kucing" amount={50000} />);
    await waitFor(() => expect(screen.queryByTestId('budget-guardrail')).not.toBeInTheDocument());
  });

  it('matches category names case-insensitively', async () => {
    mockPace(PACE);
    render(<CategoryBudgetGuardrail category="belanja" amount={0} />);
    const box = await screen.findByTestId('budget-guardrail');
    expect(box).toHaveTextContent('IDR 1.800.000');
  });

  it('stays silent when the API fails (the form must keep working)', async () => {
    mockPace({}, false);
    render(<CategoryBudgetGuardrail category="Belanja" amount={100000} />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByTestId('budget-guardrail')).not.toBeInTheDocument());
    expect(screen.queryByTestId('budget-guardrail-loading')).not.toBeInTheDocument();
  });

  it('says "lewat limit" instead of a negative remaining when already over', async () => {
    mockPace(PACE);
    render(<CategoryBudgetGuardrail category="Istri" amount={0} />);

    const box = await screen.findByTestId('budget-guardrail');
    expect(box).toHaveTextContent('Lewat limit IDR 800.000');
    expect(box.textContent).not.toContain('-');
  });

  it('refetches after a transaction is saved', async () => {
    const fetchMock = mockPace(PACE);
    render(<CategoryBudgetGuardrail category="Belanja" amount={0} />);
    await screen.findByTestId('budget-guardrail');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    notifyDataChanged('transactions');

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  it('keeps the bar height stable while loading', () => {
    mockPace(PACE);
    render(<CategoryBudgetGuardrail category="Belanja" amount={0} />);
    expect(screen.getByTestId('budget-guardrail-loading')).toBeInTheDocument();
  });

  it('updates without a reload when the amount changes', async () => {
    mockPace(PACE);
    const { rerender } = render(<CategoryBudgetGuardrail category="Belanja" amount={0} />);
    await screen.findByTestId('budget-guardrail');

    rerender(<CategoryBudgetGuardrail category="Belanja" amount={900000} />);
    const box = screen.getByTestId('budget-guardrail');
    expect(box).toHaveTextContent('90% terpakai setelah ini');
    expect(box).toHaveTextContent('sisa IDR 300.000');
    expect(fireEvent).toBeTruthy();
  });
});
