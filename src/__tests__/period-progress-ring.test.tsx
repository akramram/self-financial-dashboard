/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import PeriodProgressRing from '../components/ui/period-progress-ring';

afterEach(() => vi.useRealTimers());

describe('PeriodProgressRing — shared period day math', () => {
  it('reads Day 28 of 30 and 2 days left on Dec 18 2026, 03:00 (matches /api/safe-to-spend)', () => {
    // Old private math rounded a timestamp that still had the time of day, so
    // before noon this rendered "Day 27 of 30" / "3 days left" / "90%" while
    // Safe to Spend on the same screen said 28/30, 2 days, 93.3%.
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 18, 3, 0, 0));

    render(<PeriodProgressRing activeMonth="December 2026" />);

    expect(screen.getByText('Day 28 of 30')).toBeInTheDocument();
    expect(screen.getByText('2 days left')).toBeInTheDocument();
    expect(screen.getByText('93%')).toBeInTheDocument();
  });

  it('is identical at 23:59 the same day (time-of-day invariant)', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 18, 23, 59, 0));

    render(<PeriodProgressRing activeMonth="December 2026" />);

    expect(screen.getByText('Day 28 of 30')).toBeInTheDocument();
    expect(screen.getByText('2 days left')).toBeInTheDocument();
  });

  it('shows "Last day" on the final day of the period (0 days remaining)', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 20, 9, 0, 0));

    render(<PeriodProgressRing activeMonth="December 2026" />);

    expect(screen.getByText('Day 30 of 30')).toBeInTheDocument();
    expect(screen.getByText('Last day')).toBeInTheDocument();
    expect(screen.getByText('100%')).toBeInTheDocument();
  });

  it('falls back to the salary period containing today when activeMonth is missing', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 18, 3, 0, 0));

    render(<PeriodProgressRing />);

    expect(screen.getByText('Day 28 of 30')).toBeInTheDocument();
    expect(screen.getByText('2 days left')).toBeInTheDocument();
  });
});
