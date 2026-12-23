import { roundMoney } from './inventoryCosting.js';

function toDate(value) {
  if (value instanceof Date) return value;
  if (typeof value === 'string' || typeof value === 'number') {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (value && typeof value.toDate === 'function') return value.toDate();
  const seconds = value?._seconds ?? value?.seconds;
  return Number.isFinite(seconds) ? new Date(seconds * 1000) : null;
}

export function summarizeMonthlyPerformance(invoices, now = new Date()) {
  const currentMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const months = Array.from({ length: 8 }, (_, index) => {
    const month = new Date(Date.UTC(
      currentMonth.getUTCFullYear(),
      currentMonth.getUTCMonth() - 7 + index,
      1
    ));
    const key = `${month.getUTCFullYear()}-${String(month.getUTCMonth() + 1).padStart(2, '0')}`;
    return {
      key,
      label: new Intl.DateTimeFormat('en', { month: 'short', timeZone: 'UTC' }).format(month),
      revenue: 0,
      pending: 0
    };
  });
  const monthByKey = new Map(months.map((month) => [month.key, month]));

  for (const invoice of invoices) {
    const date = toDate(invoice.postedAt || invoice.createdAt);
    if (!date) continue;
    const key = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
    const month = monthByKey.get(key);
    if (!month) continue;
    month.revenue += Math.max(
      0,
      Number(invoice.subtotal ?? invoice.total ?? 0) -
        Number(invoice.returnsNetTotal ?? invoice.returnsTotal ?? 0)
    );
    month.pending += Math.max(0, Number(invoice.balance ?? invoice.total ?? 0));
  }

  return months.map((month) => ({
    ...month,
    revenue: roundMoney(month.revenue),
    pending: roundMoney(month.pending)
  }));
}
