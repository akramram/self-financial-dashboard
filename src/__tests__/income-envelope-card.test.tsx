/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('../lib/utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/utils')>();
  return {
    ...actual,
    formatIdr: (n: number) => `IDR ${Math.round(n).toLocaleString('id-ID')}`,
  };
});

import IncomeEnvelopeCard from '../components/IncomeEnvelopeCard';

describe('IncomeEnvelopeCard', () => {
  it('shows the unallocated income as the focal number', () => {
    render(<IncomeEnvelopeCard income={23_000_000} limit={15_400_000} spent={14_000_000} periodLabel="December 2026" />);
    expect(screen.getByTestId('income-envelope')).toBeInTheDocument();
    expect(screen.getByText('Alokasi dari Pemasukan')).toBeInTheDocument();
    expect(screen.getByText('December 2026')).toBeInTheDocument();
    expect(screen.getAllByText('IDR 7.600.000').length).toBe(1);
    expect(screen.getByText('Belum dialokasikan')).toBeInTheDocument();
    expect(screen.getByText(/dari pemasukan IDR 23.000.000/)).toBeInTheDocument();
    expect(screen.getByText('Pemasukan')).toBeInTheDocument();
    expect(screen.getByText('Terpakai dari limit')).toBeInTheDocument();
    expect(screen.getByText('IDR 14.000.000')).toBeInTheDocument();
    expect(screen.getByText('Sisa limit')).toBeInTheDocument();
    expect(screen.getByText('IDR 1.400.000')).toBeInTheDocument();
    expect(screen.getByText('91% dari limit')).toBeInTheDocument();
  });

  it('renders bar segments proportional to the envelope', () => {
    render(<IncomeEnvelopeCard income={10_000_000} limit={4_000_000} spent={3_000_000} />);
    const spent = document.querySelector('[data-segment="spent"]') as HTMLElement;
    const left = document.querySelector('[data-segment="left"]') as HTMLElement;
    const unalloc = document.querySelector('[data-segment="unallocated"]') as HTMLElement;
    expect(spent.style.width).toBe('30%');
    expect(left.style.width).toBe('10%');
    expect(unalloc.style.width).toBe('60%');
    const bar = screen.getByRole('img');
    expect(bar.getAttribute('aria-label')).toContain('belum dialokasikan IDR 6.000.000');
  });

  it('warns in rose when total limits exceed income', () => {
    render(<IncomeEnvelopeCard income={5_000_000} limit={8_000_000} spent={2_000_000} />);
    expect(screen.getByText('Lewat dari pemasukan')).toBeInTheDocument();
    expect(screen.getByText('IDR 3.000.000')).toBeInTheDocument();
    expect(screen.getByText(/melebihi pemasukan IDR 5.000.000/)).toBeInTheDocument();
    expect(document.querySelector('[data-segment="over"]')).not.toBeNull();
  });

  it('shows the empty state when no category has a limit yet', () => {
    render(<IncomeEnvelopeCard income={9_000_000} limit={0} spent={0} />);
    expect(screen.getByText(/belum dibagi ke limit kategori/)).toBeInTheDocument();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('renders nothing when there is no income data', () => {
    const { container } = render(<IncomeEnvelopeCard income={0} limit={4_000_000} spent={1_000_000} />);
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByTestId('income-envelope')).toBeNull();
  });

  it('does not use an em dash in its copy', () => {
    const { container } = render(<IncomeEnvelopeCard income={23_000_000} limit={15_400_000} spent={14_000_000} />);
    expect(container.textContent ?? '').not.toContain('\u2014');
  });
});
