import React, { useMemo } from 'react';
import { Clock } from 'lucide-react';
import { daysLeftLabel, getPeriodDayInfo } from '../../lib/period-days';

interface PeriodProgressRingProps {
  /** Month label from periods table, e.g. "August 2026" */
  activeMonth?: string;
  /** Optional class for the wrapper */
  className?: string;
}

interface PeriodInfo {
  daysElapsed: number;
  daysTotal: number;
  daysRemaining: number;
  pctElapsed: number;
  status: 'early' | 'mid' | 'late';
  label: string;
}

// Day math lives in lib/period-days.ts (shared with /api/safe-to-spend,
// SpendingPulse and Today's Budget) so every card on the dashboard reports
// the same "Day N of M" and the same days-left figure.
function getPeriodInfo(activeMonth?: string): PeriodInfo {
  const { daysElapsed, daysTotal, daysRemaining, pctElapsed: rawPct } = getPeriodDayInfo(activeMonth);
  const pctElapsed = Math.min(100, Math.round(rawPct));

  let status: 'early' | 'mid' | 'late';
  if (pctElapsed < 50) status = 'early';
  else if (pctElapsed < 80) status = 'mid';
  else status = 'late';

  return {
    daysElapsed,
    daysTotal,
    daysRemaining,
    pctElapsed,
    status,
    label: daysLeftLabel(daysRemaining),
  };
}

/**
 * A small SVG ring that shows salary period time progress.
 * Displays how many days remain in the current salary period (21st → 20th).
 * Placed inside the Balance Hero on the Dashboard.
 */
export default function PeriodProgressRing({ activeMonth, className = '' }: PeriodProgressRingProps) {
  const info = useMemo(() => getPeriodInfo(activeMonth), [activeMonth]);

  // SVG ring dimensions
  const size = 52;
  const strokeWidth = 4;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (info.pctElapsed / 100) * circumference;

  // Colors based on status — text pairs must hold AA on light AND dark
  const colorMap = {
    early: { ring: '#34d399', bg: 'rgba(52,211,153,0.12)', text: 'text-mint-700 dark:text-mint-400' },
    mid: { ring: '#f59e0b', bg: 'rgba(245,158,11,0.12)', text: 'text-gold-700 dark:text-gold-400' },
    late: { ring: '#ef4444', bg: 'rgba(239,68,68,0.12)', text: 'text-coral-600 dark:text-coral-400' },
  };
  const colors = colorMap[info.status];

  return (
    <div className={`flex items-center gap-3 ${className}`}>
      {/* SVG Ring */}
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          {/* Background track */}
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="currentColor"
            strokeWidth={strokeWidth}
            className="text-slate-200 dark:text-white/[0.08]"
          />
          {/* Progress arc */}
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={colors.ring}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            className="transition-all duration-700 ease-out"
          />
        </svg>
        {/* Center percentage */}
        <div className="absolute inset-0 flex items-center justify-center">
          <span className={`text-[11px] font-bold ${colors.text}`}>
            {info.pctElapsed}%
          </span>
        </div>
      </div>

      {/* Label */}
      <div>
        <p className="text-xs font-medium text-slate-700 dark:text-white/70 flex items-center gap-1">
          <Clock className="w-3 h-3" style={{ color: colors.ring }} />
          {info.label}
        </p>
        <p className="text-[11px] text-slate-500 dark:text-white/60">
          Day {info.daysElapsed} of {info.daysTotal}
        </p>
      </div>
    </div>
  );
}
