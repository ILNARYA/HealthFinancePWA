/**
 * Dynamic month helpers.
 * Months are derived from the current system date, not hardcoded.
 */

export interface MonthOption {
  id: string; // 'YYYY-MM'
  label: string; // 'Декабрь 2026'
  year: number;
  month: number; // 0-based
  prefix: string; // 'YYYY-MM', for prefix matching expense/analysis dates
}

const MONTH_NAMES_RU = [
  'Январь',
  'Февраль',
  'Март',
  'Апрель',
  'Май',
  'Июнь',
  'Июль',
  'Август',
  'Сентябрь',
  'Октябрь',
  'Ноябрь',
  'Декабрь',
];

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

export function toMonthId(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}`;
}

export function formatMonthLabel(year: number, month0: number): string {
  return `${MONTH_NAMES_RU[month0]} ${year}`;
}

/**
 * Generate the last `count` months ending with the current month (newest first).
 */
export function generateMonthOptions(count = 12, now = new Date()): MonthOption[] {
  const options: MonthOption[] = [];
  const base = new Date(now.getFullYear(), now.getMonth(), 1);
  for (let i = 0; i < count; i++) {
    const d = new Date(base.getFullYear(), base.getMonth() - i, 1);
    options.push({
      id: toMonthId(d),
      label: formatMonthLabel(d.getFullYear(), d.getMonth()),
      year: d.getFullYear(),
      month: d.getMonth(),
      prefix: toMonthId(d),
    });
  }
  return options;
}

export function currentMonthId(now = new Date()): string {
  return toMonthId(now);
}
