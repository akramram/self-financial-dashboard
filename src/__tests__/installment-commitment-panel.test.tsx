/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';

import InstallmentCommitmentPanel from '../components/InstallmentCommitmentPanel';
import type { RecurringTransaction } from '../lib/data';

function rec(over: Partial<RecurringTransaction>): RecurringTransaction {
  return {
    id: 1,
    title: 'Cicilan A',
    category: 'Tagihan',
    amount: 500000,
    type: 'credit_expense',
    payment_method: 'Credit',
    done: false,
    active: true,
    end_date: null,
    created_at: '21',
    ...over,
  };
}

const installments: RecurringTransaction[] = [
  rec({ id: 1, title: 'Cicilan Hybrid Inverter', amount: 1100910, end_date: '2026-12' }),
  rec({ id: 2, title: 'Cicilan Battery Lifepo4 24v', amount: 609333, end_date: '2027-04' }),
  rec({ id: 3, title: 'Kontrakan', amount: 1150000, type: 'cash', end_date: null }),
];

describe('InstallmentCommitmentPanel', () => {
  it('renders nothing when there is no active installment', () => {
    const { container } = render(
      <InstallmentCommitmentPanel
        recurring={[rec({ id: 9, title: 'Kontrakan', type: 'cash', end_date: null })]}
        currentPeriodMonth="December 2026"
      />,
    );
    expect(container.innerHTML).toBe('');
  });

  it('shows the remaining liability, last payoff month and freed run rate', () => {
    render(<InstallmentCommitmentPanel recurring={installments} currentPeriodMonth="December 2026" />);

    expect(screen.getByRole('heading', { name: /Komitmen Cicilan/i })).toBeInTheDocument();
    expect(screen.getByText('2 aktif')).toBeInTheDocument();

    // 1.100.910 x 1 + 609.333 x 5
    expect(screen.getByText('IDR 4.147.575')).toBeInTheDocument();
    expect(screen.getByText('April 2027')).toBeInTheDocument();
    expect(screen.getByText('5 periode lagi, termasuk periode ini')).toBeInTheDocument();
    expect(screen.getByText('IDR 1.710.243 per periode')).toBeInTheDocument();
    expect(screen.getByText('IDR 1.150.000')).toBeInTheDocument();
    expect(screen.getByText('Lega IDR 1.710.243 per periode')).toBeInTheDocument();
  });

  it('lists each installment with its payoff month and remaining periods', () => {
    render(<InstallmentCommitmentPanel recurring={installments} currentPeriodMonth="December 2026" />);

    expect(screen.getByText('Hybrid Inverter')).toBeInTheDocument();
    expect(screen.getByText('Battery Lifepo4 24v')).toBeInTheDocument();
    expect(screen.getByText('Lunas April 2027, 5 periode tersisa')).toBeInTheDocument();
    expect(screen.getByText('Lunas December 2026, 1 periode tersisa')).toBeInTheDocument();
  });

  it('explains ended recurring bills that are excluded from the run rate', () => {
    render(
      <InstallmentCommitmentPanel
        recurring={[
          ...installments,
          rec({ id: 4, title: 'Internet Lama', amount: 358483, end_date: '2026-09' }),
        ]}
        currentPeriodMonth="December 2026"
      />,
    );

    expect(
      screen.getByText('1 tagihan rutin yang sudah berakhir tidak dihitung.'),
    ).toBeInTheDocument();
  });
});
