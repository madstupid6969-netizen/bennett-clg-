import { useState } from 'react';
import {
  CATEGORY_META,
  EXPENSE_CATEGORIES,
  ExpenseCategory,
  formatCompactINR,
  formatINR,
} from '../types/expense';

export interface CategorySummaryItem {
  category: ExpenseCategory;
  total: number;
  count: number;
  percentage: number;
}

export type BudgetAlertTier = 'none' | 'safe' | 'caution' | 'critical' | 'exceeded';

interface CategoryBarChartProps {
  summaries: CategorySummaryItem[];
  monthlyTotal: number;
  monthLabel: string;
  alertTier?: BudgetAlertTier;
}

function getNiceUpperBound(maxVal: number): number {
  if (maxVal <= 0) return 1000;
  const magnitude = Math.pow(10, Math.floor(Math.log10(maxVal)));
  const normalized = maxVal / magnitude;
  let niceFactor = 1;
  if (normalized <= 1.2) niceFactor = 1.2;
  else if (normalized <= 1.5) niceFactor = 1.5;
  else if (normalized <= 2) niceFactor = 2;
  else if (normalized <= 2.5) niceFactor = 2.5;
  else if (normalized <= 3) niceFactor = 3;
  else if (normalized <= 4) niceFactor = 4;
  else if (normalized <= 5) niceFactor = 5;
  else if (normalized <= 6) niceFactor = 6;
  else if (normalized <= 8) niceFactor = 8;
  else niceFactor = 10;
  return Math.ceil((niceFactor * magnitude) / 4) * 4;
}

export function CategoryBarChart({
  summaries,
  monthlyTotal,
  monthLabel,
  alertTier = 'none',
}: CategoryBarChartProps) {
  const [hoveredCategory, setHoveredCategory] = useState<ExpenseCategory | null>(null);

  const cardBorderClass =
    alertTier === 'exceeded'
      ? 'border-rose-500/30'
      : alertTier === 'critical'
      ? 'border-orange-500/25'
      : alertTier === 'caution'
      ? 'border-amber-500/20'
      : 'border-white/[0.08]';

  const maxCategoryValue = Math.max(...summaries.map((item) => item.total), 0);
  const yMax = getNiceUpperBound(maxCategoryValue);
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => Math.round(yMax * ratio));

  const chartWidth = 600;
  const chartHeight = 290;
  const padLeft = 68;
  const padRight = 24;
  const padTop = 34;
  const padBottom = 52;
  const plotWidth = chartWidth - padLeft - padRight;
  const plotHeight = chartHeight - padTop - padBottom;

  const slotWidth = plotWidth / EXPENSE_CATEGORIES.length;
  const barWidth = Math.min(64, slotWidth * 0.52);

  const activeItem = hoveredCategory
    ? summaries.find((item) => item.category === hoveredCategory) ?? null
    : null;

  return (
    <div
      className={`bg-[#101014] border ${cardBorderClass} rounded-2xl p-6 flex flex-col justify-between h-full shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] transition-colors duration-300`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-white/[0.06]">
        <div>
          <h2 className="text-base font-semibold text-zinc-50 tracking-wide">
            Spending by Category
          </h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            {monthLabel} · Total in ₹ across 4 categories
          </p>
        </div>
        <div className="text-xs font-mono tabular-nums text-zinc-300 min-h-[18px]">
          {activeItem ? (
            <span>
              {activeItem.category}:{' '}
              <strong className="font-semibold text-white">
                {formatINR(activeItem.total)}
              </strong>{' '}
              ({activeItem.percentage.toFixed(0)}%)
            </span>
          ) : (
            <span className="text-zinc-400">
              Total: <span className="text-zinc-200">{formatINR(monthlyTotal)}</span>
            </span>
          )}
        </div>
      </div>

      <div className="mt-4 w-full">
        <svg
          viewBox={`0 0 ${chartWidth} ${chartHeight}`}
          className="w-full h-auto overflow-visible select-none"
          role="img"
          aria-label={`Bar chart showing total spending by category for ${monthLabel}`}
        >
          {/* Horizontal Gridlines & Y-Axis Labels */}
          {yTicks.map((tickValue) => {
            const ratio = yMax > 0 ? tickValue / yMax : 0;
            const y = padTop + plotHeight * (1 - ratio);
            return (
              <g key={tickValue}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={chartWidth - padRight}
                  y2={y}
                  stroke={tickValue === 0 ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.06)'}
                  strokeWidth={1}
                />
                <text
                  x={padLeft - 10}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-zinc-500 text-[11px] font-mono tabular-nums"
                >
                  {formatCompactINR(tickValue)}
                </text>
              </g>
            );
          })}

          {/* Bars */}
          {summaries.map((item, idx) => {
            const meta = CATEGORY_META[item.category];
            const ratio = yMax > 0 ? item.total / yMax : 0;
            const rawBarHeight = ratio * plotHeight;
            const barHeight = item.total > 0 ? Math.max(rawBarHeight, 4) : 0;
            const centerX = padLeft + slotWidth * idx + slotWidth / 2;
            const barX = centerX - barWidth / 2;
            const barY = padTop + plotHeight - barHeight;
            const isHovered = hoveredCategory === item.category;
            const isDimmed = hoveredCategory !== null && !isHovered;

            const displayLabel =
              item.category === 'Entertainment & Others'
                ? 'Entertainment'
                : item.category;

            return (
              <g
                key={item.category}
                className="cursor-pointer focus:outline-none"
                tabIndex={0}
                role="graphics-symbol"
                aria-label={`${item.category}: ${formatINR(item.total)}`}
                onMouseEnter={() => setHoveredCategory(item.category)}
                onMouseLeave={() => setHoveredCategory(null)}
                onFocus={() => setHoveredCategory(item.category)}
                onBlur={() => setHoveredCategory(null)}
              >
                {/* Invisible full-column hit target */}
                <rect
                  x={padLeft + slotWidth * idx + 4}
                  y={padTop}
                  width={slotWidth - 8}
                  height={plotHeight + padBottom - 8}
                  fill="transparent"
                />

                {/* Zero baseline bar stub when total is 0 */}
                {barHeight === 0 && (
                  <rect
                    x={barX}
                    y={padTop + plotHeight - 2}
                    width={barWidth}
                    height={2}
                    rx={1}
                    fill="rgba(255,255,255,0.14)"
                  />
                )}

                {/* Active Bar */}
                {barHeight > 0 && (
                  <rect
                    x={barX}
                    y={barY}
                    width={barWidth}
                    height={barHeight}
                    rx={6}
                    fill={isHovered ? meta.hoverColor : meta.color}
                    opacity={isDimmed ? 0.35 : 1}
                    className="transition-opacity duration-150"
                  />
                )}

                {/* Rupee Amount Above Bar */}
                <text
                  x={centerX}
                  y={Math.max(barY - 9, 14)}
                  textAnchor="middle"
                  className={`text-[12px] font-mono tabular-nums font-semibold transition-opacity duration-150 ${
                    isDimmed ? 'fill-zinc-600' : 'fill-zinc-100'
                  }`}
                >
                  {formatINR(item.total)}
                </text>

                {/* X-Axis Category Label */}
                <text
                  x={centerX}
                  y={padTop + plotHeight + 22}
                  textAnchor="middle"
                  className={`text-[12px] font-medium ${
                    isHovered ? 'fill-white' : 'fill-zinc-400'
                  }`}
                >
                  {displayLabel}
                </text>
                {item.category === 'Entertainment & Others' && (
                  <text
                    x={centerX}
                    y={padTop + plotHeight + 37}
                    textAnchor="middle"
                    className="text-[11px] fill-zinc-500"
                  >
                    & Others
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
