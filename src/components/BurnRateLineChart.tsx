import { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Expense,
  formatCompactINR,
  formatDateHeading,
  formatINR,
} from '../types/expense';
import { BudgetAlertTier } from './CategoryBarChart';

interface BurnRateLineChartProps {
  expenses: Expense[];
  monthlyBudgetLimit: number | null;
  alertTier?: BudgetAlertTier;
}

interface BurnRatePoint {
  date: string;
  shortLabel: string;
  dailySpend: number;
  cumulativeSpend: number;
  txCount: number;
}

type ChartViewMode = 'daily' | 'cumulative';

function formatLocalDateISO(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatShortDayMonth(date: Date): string {
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
  }).format(date);
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: BurnRatePoint }>;
  mode: ChartViewMode;
}

function BurnRateTooltip({ active, payload, mode }: CustomTooltipProps) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;

  return (
    <div className="bg-[#0B0B0F]/95 border border-white/[0.14] rounded-xl px-3.5 py-2.5 shadow-xl text-xs space-y-1">
      <p className="font-semibold text-zinc-100">{formatDateHeading(point.date)}</p>
      <div className="flex items-center justify-between gap-4 font-mono tabular-nums">
        <span className="text-zinc-400">Daily spend</span>
        <span className="font-semibold text-amber-300">
          {formatINR(point.dailySpend)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4 font-mono tabular-nums">
        <span className="text-zinc-400">30-day cumulative</span>
        <span className="font-medium text-zinc-200">
          {formatINR(point.cumulativeSpend)}
        </span>
      </div>
      {mode === 'daily' && (
        <p className="text-[11px] text-zinc-500 pt-0.5 border-t border-white/[0.06] font-mono tabular-nums">
          {point.txCount} {point.txCount === 1 ? 'expense' : 'expenses'}
        </p>
      )}
    </div>
  );
}

export function BurnRateLineChart({
  expenses,
  monthlyBudgetLimit,
  alertTier = 'none',
}: BurnRateLineChartProps) {
  const [mode, setMode] = useState<ChartViewMode>('daily');

  const {
    series,
    total30d,
    dailyBurnRate,
    activeDayAvg,
    activeDaysCount,
    peakDay,
    rangeLabel,
  } = useMemo(() => {
    const today = new Date();
    const todayMidnight = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate()
    );

    const byDate = new Map<string, { total: number; count: number }>();
    for (const exp of expenses) {
      const prev = byDate.get(exp.date);
      if (prev) {
        prev.total += exp.amount;
        prev.count += 1;
      } else {
        byDate.set(exp.date, { total: exp.amount, count: 1 });
      }
    }

    const points: BurnRatePoint[] = [];
    let runningTotal = 0;
    let activeCount = 0;
    let highest: BurnRatePoint | null = null;

    for (let offset = 29; offset >= 0; offset -= 1) {
      const d = new Date(
        todayMidnight.getFullYear(),
        todayMidnight.getMonth(),
        todayMidnight.getDate() - offset
      );
      const iso = formatLocalDateISO(d);
      const bucket = byDate.get(iso);
      const dailySpend = bucket ? Math.round(bucket.total * 100) / 100 : 0;
      const txCount = bucket ? bucket.count : 0;
      if (dailySpend > 0) activeCount += 1;
      runningTotal = Math.round((runningTotal + dailySpend) * 100) / 100;

      const point: BurnRatePoint = {
        date: iso,
        shortLabel: formatShortDayMonth(d),
        dailySpend,
        cumulativeSpend: runningTotal,
        txCount,
      };
      if (!highest || dailySpend > highest.dailySpend) {
        highest = point;
      }
      points.push(point);
    }

    const burnPerDay = runningTotal / 30;
    const avgActive = activeCount > 0 ? runningTotal / activeCount : 0;
    const startLabel = points[0]?.shortLabel ?? '';
    const endLabel = points[points.length - 1]?.shortLabel ?? '';

    return {
      series: points,
      total30d: runningTotal,
      dailyBurnRate: burnPerDay,
      activeDayAvg: avgActive,
      activeDaysCount: activeCount,
      peakDay: highest && highest.dailySpend > 0 ? highest : null,
      rangeLabel: startLabel && endLabel ? `${startLabel} – ${endLabel}` : 'Last 30 days',
    };
  }, [expenses]);

  const cardBorderClass =
    alertTier === 'exceeded'
      ? 'border-rose-500/30'
      : alertTier === 'critical'
      ? 'border-orange-500/25'
      : alertTier === 'caution'
      ? 'border-amber-500/20'
      : 'border-white/[0.08]';

  const strokeColor =
    alertTier === 'exceeded'
      ? '#fb7185'
      : alertTier === 'critical'
      ? '#fb923c'
      : '#fbbf24';

  const dailyAllowance =
    monthlyBudgetLimit && monthlyBudgetLimit > 0 ? monthlyBudgetLimit / 30 : null;

  return (
    <section
      id="burn-rate"
      className={`bg-[#101014] border ${cardBorderClass} rounded-2xl p-6 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] transition-colors duration-300`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-5 border-b border-white/[0.06]">
        <div>
          <h2 className="text-base font-semibold text-white tracking-wide">
            30-Day Spending Trend &amp; Burn Rate
          </h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            {rangeLabel} ·{' '}
            {total30d > 0
              ? `${activeDaysCount} active spending ${
                  activeDaysCount === 1 ? 'day' : 'days'
                }`
              : 'No expenses logged in the last 30 days yet'}
          </p>
        </div>

        {/* Toggle between Daily Spend and Cumulative Burn */}
        <div
          role="tablist"
          aria-label="30-day burn rate chart view"
          className="inline-flex items-center gap-1 p-1 bg-[#09090C] border border-white/[0.08] rounded-lg self-start sm:self-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'daily'}
            onClick={() => setMode('daily')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              mode === 'daily'
                ? 'bg-white/[0.12] text-white'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            Daily Spend
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'cumulative'}
            onClick={() => setMode('cumulative')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              mode === 'cumulative'
                ? 'bg-white/[0.12] text-white'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            Cumulative Burn
          </button>
        </div>
      </div>

      {/* Key Burn Rate Metrics Strip */}
      <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-[#09090C]/90 border border-white/[0.06] rounded-xl px-4 py-3">
          <p className="text-[11px] font-medium text-zinc-400">
            Daily Burn Rate (30d avg)
          </p>
          <p className="mt-1 text-lg font-bold font-mono tabular-nums text-white">
            {formatINR(dailyBurnRate)}
            <span className="text-xs font-normal text-zinc-500"> / day</span>
          </p>
          {dailyAllowance !== null && (
            <p className="mt-0.5 text-[11px] font-mono tabular-nums text-zinc-500">
              Budget pace: {formatINR(dailyAllowance)}/day
            </p>
          )}
        </div>

        <div className="bg-[#09090C]/90 border border-white/[0.06] rounded-xl px-4 py-3">
          <p className="text-[11px] font-medium text-zinc-400">
            Rolling 30-Day Total
          </p>
          <p className="mt-1 text-lg font-bold font-mono tabular-nums text-amber-400">
            {formatINR(total30d)}
          </p>
          <p className="mt-0.5 text-[11px] font-mono tabular-nums text-zinc-500">
            {activeDaysCount > 0
              ? `${formatINR(activeDayAvg)} avg on active days`
              : '0 active days'}
          </p>
        </div>

        <div className="bg-[#09090C]/90 border border-white/[0.06] rounded-xl px-4 py-3">
          <p className="text-[11px] font-medium text-zinc-400">
            Peak Single Day
          </p>
          <p className="mt-1 text-lg font-bold font-mono tabular-nums text-white">
            {peakDay ? formatINR(peakDay.dailySpend) : '₹0'}
          </p>
          <p className="mt-0.5 text-[11px] font-mono tabular-nums text-zinc-500">
            {peakDay ? peakDay.shortLabel : 'No spike recorded'}
          </p>
        </div>
      </div>

      {/* Recharts Line Chart */}
      <div className="mt-5 w-full h-[280px]">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <LineChart
            data={series}
            margin={{ top: 16, right: 16, left: 4, bottom: 4 }}
          >
            <CartesianGrid
              stroke="rgba(255,255,255,0.06)"
              strokeDasharray="3 3"
              vertical={false}
            />
            <XAxis
              dataKey="shortLabel"
              stroke="#71717a"
              tick={{ fill: '#71717a', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
              tickLine={false}
              axisLine={{ stroke: 'rgba(255,255,255,0.12)' }}
              interval={4}
              minTickGap={20}
            />
            <YAxis
              stroke="#71717a"
              tick={{ fill: '#71717a', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
              tickLine={false}
              axisLine={false}
              width={56}
              tickFormatter={(val: number) => formatCompactINR(val)}
            />
            <Tooltip
              content={<BurnRateTooltip mode={mode} />}
              cursor={{ stroke: 'rgba(255,255,255,0.18)', strokeWidth: 1 }}
            />

            {mode === 'daily' && dailyBurnRate > 0 && (
              <ReferenceLine
                y={dailyBurnRate}
                stroke="#34d399"
                strokeDasharray="4 4"
                strokeOpacity={0.85}
                label={{
                  value: `Burn ${formatCompactINR(dailyBurnRate)}/d`,
                  position: 'insideTopRight',
                  fill: '#34d399',
                  fontSize: 11,
                  fontFamily: 'JetBrains Mono, monospace',
                }}
              />
            )}

            {mode === 'cumulative' &&
              monthlyBudgetLimit !== null &&
              monthlyBudgetLimit > 0 && (
                <ReferenceLine
                  y={monthlyBudgetLimit}
                  stroke="#fb7185"
                  strokeDasharray="4 4"
                  strokeOpacity={0.85}
                  label={{
                    value: `Cap ${formatCompactINR(monthlyBudgetLimit)}`,
                    position: 'insideTopRight',
                    fill: '#fb7185',
                    fontSize: 11,
                    fontFamily: 'JetBrains Mono, monospace',
                  }}
                />
              )}

            <Line
              type="monotone"
              dataKey={mode === 'daily' ? 'dailySpend' : 'cumulativeSpend'}
              stroke={strokeColor}
              strokeWidth={2.5}
              dot={
                mode === 'daily'
                  ? { r: 2.5, fill: strokeColor, strokeWidth: 0 }
                  : false
              }
              activeDot={{
                r: 5,
                fill: strokeColor,
                stroke: '#070709',
                strokeWidth: 2,
              }}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
