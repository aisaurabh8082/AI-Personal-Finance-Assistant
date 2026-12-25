import { expect, test, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { create as category, update as editCategory } from '../src/validations/category.validation';
import { create, listQuery, summaryQuery } from '../src/validations/transaction.validation';

test('category normalization and immutable fields', () => {
  const input = { name: '  New\t home  ', type: 'EXPENSE', color: '#abc', icon: 'home' };
  expect(category.parse(input).name).toBe('New home');
  for (const name of [' X ', 'x'.repeat(51), 'a\0b']) expect(category.safeParse({ ...input, name }).success).toBe(false);
  expect(editCategory.safeParse({ type: 'INCOME' }).success).toBe(false);
});

test('Kolkata midnight changes both date and default period together', () => {
  vi.useFakeTimers();
  try {
    const data = { type: 'INCOME', amount: '0.01', description: 'Pay', categoryId: randomUUID(), transactionDate: '2025-01-01' };
    vi.setSystemTime(new Date('2024-12-31T18:29:59Z'));
    expect(create.safeParse(data).success).toBe(false);
    expect(summaryQuery.parse({})).toEqual({ month: '2024-12' });
    vi.advanceTimersByTime(1000);
    expect(create.parse(data)).toEqual(data);
    expect(summaryQuery.parse({})).toEqual({ month: '2025-01' });
    expect(summaryQuery.parse({ startDate: '2024-02-29', endDate: data.transactionDate })).toEqual({ startDate: '2024-02-29', endDate: '2025-01-01' });
    for (const amount of ['0.00', '-1', 'NaN', '1e9', '1.001', '1000000000000'])
      expect(create.safeParse({ ...data, amount }).success).toBe(false);
  } finally { vi.useRealTimers(); }
});

test('query bounds preserve exact values and accept the maximum safe offset', () => {
  const input = { search: '   ', minAmount: '0', maxAmount: '999999999999.99', limit: '50', page: '2001' };
  const query = listQuery.parse(input);
  expect(query.search).toBe('');
  expect(query.minAmount?.isZero()).toBe(true);
  expect(query.maxAmount?.toFixed(2)).toBe(input.maxAmount);
  for (const patch of [{ page: '2002' }, { sortBy: 'notes' }, { sortOrder: 'DESC' }, { limit: '100' }])
    expect(listQuery.safeParse({ ...input, ...patch }).success).toBe(false);
});
