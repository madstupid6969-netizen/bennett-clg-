import { Expense } from '../types/expense';

const FORMULA_PREFIX_REGEX = /^[=+\-@\t\r]/;

function escapeCsvCell(value: string | number | boolean): string {
  const raw = String(value ?? '');
  const safe = FORMULA_PREFIX_REGEX.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildMonthExpensesCsv(expenses: Expense[]): string {
  const headers = [
    'Date',
    'Month',
    'Category',
    'Description',
    'Amount (INR)',
    'Recurring',
  ];

  const sorted = [...expenses].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return a.createdAtMs - b.createdAtMs;
  });

  const rows = sorted.map((item) => [
    escapeCsvCell(item.date),
    escapeCsvCell(item.month),
    escapeCsvCell(item.category),
    escapeCsvCell(item.note || item.category),
    escapeCsvCell(Number(item.amount.toFixed(2))),
    escapeCsvCell(item.isRecurring ? 'Yes' : 'No'),
  ]);

  const csvBody = [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
  // Prepend UTF-8 BOM for clean Excel / spreadsheet compatibility
  return `\uFEFF${csvBody}`;
}

export function downloadMonthExpensesCsv(expenses: Expense[], month: string): void {
  const csvContent = buildMonthExpensesCsv(expenses);
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = `bennett-hostel-expenses-${month}.csv`;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}
