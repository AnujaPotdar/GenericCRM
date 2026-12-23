import assert from 'node:assert/strict';
import test from 'node:test';
import { summarizeMonthlyPerformance } from '../src/modules/dashboardSummary.js';

test('monthly dashboard performance aggregates posted revenue and pending balance for eight months', () => {
  const now = new Date('2026-12-22T12:00:00.000Z');
  const months = summarizeMonthlyPerformance([
    {
      postedAt: new Date('2026-12-10T00:00:00.000Z'),
      subtotal: 1200,
      returnsNetTotal: 200,
      balance: 500
    },
    {
      postedAt: { _seconds: Date.parse('2026-11-10T00:00:00.000Z') / 1000 },
      total: 300,
      balance: 0
    },
    {
      postedAt: new Date('2026-04-10T00:00:00.000Z'),
      subtotal: 99,
      balance: 99
    }
  ], now);

  assert.equal(months.length, 8);
  assert.deepEqual(months.map(({ key }) => key), [
    '2026-05', '2026-06', '2026-07', '2026-08',
    '2026-09', '2026-10', '2026-11', '2026-12'
  ]);
  assert.deepEqual(months.slice(-2).map(({ revenue, pending }) => ({ revenue, pending })), [
    { revenue: 300, pending: 0 },
    { revenue: 1000, pending: 500 }
  ]);
});

test('monthly dashboard performance skips invoices with invalid dates', () => {
  const months = summarizeMonthlyPerformance([
    { postedAt: 'not-a-date', subtotal: 100, balance: 50 }
  ], new Date('2026-12-22T12:00:00.000Z'));

  assert.equal(months.reduce((sum, month) => sum + month.revenue + month.pending, 0), 0);
});
