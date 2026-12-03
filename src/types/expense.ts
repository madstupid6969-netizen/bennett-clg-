export const EXPENSE_CATEGORIES = [
  'Food',
  'Hostel',
  'Books',
  'Entertainment & Others',
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export interface Expense {
  id: string;
  userId: string;
  date: string; // YYYY-MM-DD
  month: string; // YYYY-MM
  category: ExpenseCategory;
  note: string;
  amount: number;
  isRecurring: boolean;
  recurringActive: boolean;
  recurringSourceId: string;
  lastPopulatedMonth: string;
  createdAtMs: number;
}

export interface MonthlyBudget {
  id: string;
  userId: string;
  month: string; // YYYY-MM
  maxAmount: number;
  enforceCap: boolean;
}

export type SavingEntryType = 'goal' | 'deposit';

export interface SavingRecord {
  id: string;
  userId: string;
  entryType: SavingEntryType;
  month: string; // YYYY-MM
  date: string; // YYYY-MM-DD
  amount: number;
  note: string;
  createdAtMs: number;
}

export interface ScannedReceiptResult {
  amount: number | null;
  date: string | null;
  category: ExpenseCategory;
  merchantName: string;
  confidenceNote: string;
}

export type InternationalCurrency = 'USD' | 'EUR';

export interface ExchangeRatesData {
  base: 'INR';
  rates: Record<InternationalCurrency, number>;
  rateDate: string;
  source: string;
}

// Synchronized verbatim with firebase-blueprint.json
export const USER_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
export const USER_ID_MAX_LENGTH = 128;
export const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
export const MONTH_REGEX = /^\d{4}-\d{2}$/;
export const MAX_NOTE_LENGTH = 80;
export const MIN_AMOUNT = 0.01;
export const MAX_AMOUNT = 50000;

export const CATEGORY_META: Record<
  ExpenseCategory,
  { color: string; hoverColor: string; shortLabel: string; description: string }
> = {
  Food: {
    color: '#2DD4BF',
    hoverColor: '#5EEAD4',
    shortLabel: 'Food',
    description: 'Mess extras, Maggi point, canteen & late-night snacks',
  },
  Hostel: {
    color: '#60A5FA',
    hoverColor: '#93C5FD',
    shortLabel: 'Hostel',
    description: 'Laundry, room supplies, utilities & hostel essentials',
  },
  Books: {
    color: '#FBBF24',
    hoverColor: '#FCD34D',
    shortLabel: 'Books',
    description: 'Textbooks, printouts, lab manuals & stationery',
  },
  'Entertainment & Others': {
    color: '#A78BFA',
    hoverColor: '#C4B5FD',
    shortLabel: 'Entertainment',
    description: 'Outings, movies, subscriptions & miscellaneous',
  },
};

export function formatINR(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const hasDecimals = Math.abs(safe % 1) > 0.001;
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(safe);
  return `₹${formatted}`;
}

export function formatInternationalCurrency(
  amountInINR: number,
  currency: InternationalCurrency,
  rate: number
): string {
  const safeAmount = Number.isFinite(amountInINR) ? amountInINR : 0;
  const safeRate = Number.isFinite(rate) && rate > 0 ? rate : 0;
  const converted = safeAmount * safeRate;
  return new Intl.NumberFormat(currency === 'USD' ? 'en-US' : 'en-IE', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(converted);
}

export function formatCompactINR(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  if (safe >= 100000) {
    return `₹${(safe / 100000).toFixed(safe % 100000 === 0 ? 0 : 1)}L`;
  }
  if (safe >= 1000) {
    return `₹${(safe / 1000).toFixed(safe % 1000 === 0 ? 0 : 1)}k`;
  }
  return formatINR(safe);
}

export function getTodayDateString(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getCurrentMonthString(): string {
  return getTodayDateString().slice(0, 7);
}

export function formatMonthLabel(monthStr: string): string {
  if (!MONTH_REGEX.test(monthStr)) return monthStr;
  const [yearStr, monthNumStr] = monthStr.split('-');
  const date = new Date(Number(yearStr), Number(monthNumStr) - 1, 1);
  return new Intl.DateTimeFormat('en-IN', {
    month: 'long',
    year: 'numeric',
  }).format(date);
}

export function formatShortMonthLabel(monthStr: string): string {
  if (!MONTH_REGEX.test(monthStr)) return monthStr;
  const [yearStr, monthNumStr] = monthStr.split('-');
  const date = new Date(Number(yearStr), Number(monthNumStr) - 1, 1);
  return new Intl.DateTimeFormat('en-IN', {
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatDateHeading(dateStr: string): string {
  if (!DATE_REGEX.test(dateStr)) return dateStr;
  const [year, month, day] = dateStr.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function shiftMonth(monthStr: string, delta: number): string {
  const [year, month] = monthStr.split('-').map(Number);
  const date = new Date(year, month - 1 + delta, 1);
  const nextYear = date.getFullYear();
  const nextMonth = String(date.getMonth() + 1).padStart(2, '0');
  return `${nextYear}-${nextMonth}`;
}

export function buildRecurringDateForMonth(
  sourceDate: string,
  targetMonth: string
): string {
  const sourceDay = DATE_REGEX.test(sourceDate)
    ? Number(sourceDate.slice(8, 10))
    : 1;
  const [year, month] = targetMonth.split('-').map(Number);
  const maxDaysInMonth = new Date(year, month, 0).getDate();
  const clampedDay = Math.min(Math.max(1, sourceDay), maxDaysInMonth);
  return `${targetMonth}-${String(clampedDay).padStart(2, '0')}`;
}
