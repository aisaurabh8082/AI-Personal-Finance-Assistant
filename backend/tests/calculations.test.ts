import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { Prisma } from '../src/generated/prisma/client';
import { financialSummary, percentage } from '../src/utils/financial-summary';
import { monthWindow } from '../src/utils/month';
import { dashboardQuerySchema } from '../src/validations/dashboard.validation';

const decimal = (value: string) => new Prisma.Decimal(value);
const totals = (income: string, expenses: string) => ({ income: decimal(income), expenses: decimal(expenses) });

for (const [income, expenses, savings, rate] of [
  ['0.00', '0.00', '0.00', null],
  ['0.00', '5.50', '-5.50', null],
  ['0.01', '0.00', '0.01', '100.00'],
  ['10.10', '10.10', '0.00', '0.00'],
  ['0.30', '0.10', '0.20', '66.67'],
  ['32.00', '32.04', '-0.04', '-0.13'],
  ['999999999999.99', '0.01', '999999999999.98', '100.00'],
] as const) {
  test('exact summary for income ' + income + ' and expenses ' + expenses, () => {
    const month = totals(income, expenses);
    assert.deepEqual(financialSummary(month, totals('0', '0'), month), {
      totalBalance: savings, openingBalance: '0.00', closingBalance: savings, monthlyIncome: income, monthlyExpenses: expenses,
      netSavings: savings, savingsRate: rate,
    });
  });
}

test('lifetime totals remain exact beyond safe integer cents when a month has no rows', () => {
  const prior = totals('9007199254740993.01', '0.02');
  assert.deepEqual(financialSummary(prior, prior), {
    openingBalance: '9007199254740992.99', closingBalance: '9007199254740992.99',
    totalBalance: '9007199254740992.99', monthlyIncome: '0.00', monthlyExpenses: '0.00',
    netSavings: '0.00', savingsRate: null,
  });
});

test('category percentages round half up at two places', () => {
  assert.equal(percentage(decimal('0.04'), decimal('32')), '0.13');
  assert.equal(percentage(decimal('1'), decimal('3')), '33.33');
});

test('controlled query date accepts valid months through December and rejects January ahead', () => {
  const schema = dashboardQuerySchema('2026-12');
  assert.deepEqual(schema.parse({}), { month: '2026-12' });
  for (const month of ['2026-01', '2026-12']) assert.equal(schema.parse({ month }).month, month);
  for (const month of ['2027-01', '2026-1', '2026-13', '2026-00', '2026-12-01', ' 2026-01']) {
    assert.equal(schema.safeParse({ month }).success, false);
  }
  const range = monthWindow('2027-01');
  assert.deepEqual(range.months, ['2026-08','2026-09','2026-10','2026-11','2026-12','2027-01']);
  assert.equal(range.historyStart.toISOString(), '2026-08-01T00:00:00.000Z');
  assert.equal(range.start.toISOString(), '2027-01-01T00:00:00.000Z');
  assert.equal(range.end.toISOString(), '2027-02-01T00:00:00.000Z');
});

test('guard refuses the wrong database before any connection', () => {
  const result = spawnSync(process.execPath, ['tests/guard.cjs'], {
    env: { ...process.env, DATABASE_URL: 'postgresql://auth_test:' + 'a'.repeat(64) + '@127.0.0.1:5555/wrong_db',
      JWT_ISSUER: 'finance-test', JWT_AUDIENCE: 'finance-test-api', JWT_SECRET: 'b'.repeat(64) },
    encoding: 'utf8', windowsHide: true,
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Isolated test configuration required/);
});
