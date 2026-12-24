import { Prisma } from '../generated/prisma/client';

export type Totals = { income: Prisma.Decimal; expenses: Prisma.Decimal };

// Extra precision for aggregate arithmetic without changing global Decimal defaults.
const Decimal = Prisma.Decimal.clone({ precision: 80, rounding: Prisma.Decimal.ROUND_HALF_UP });

export function percentage(value: Prisma.Decimal, total: Prisma.Decimal) {
  return new Decimal(value).times(100).div(total).toDecimalPlaces(2).toFixed(2);
}

export function financialSummary(history: Totals, selected?: Totals) {
  const income = new Decimal(selected?.income ?? 0);
  const expenses = new Decimal(selected?.expenses ?? 0);
  const savings = income.minus(expenses);
  return {
    totalBalance: new Decimal(history.income).minus(history.expenses).toFixed(2),
    monthlyIncome: income.toFixed(2),
    monthlyExpenses: expenses.toFixed(2),
    netSavings: savings.toFixed(2),
    savingsRate: income.isZero() ? null : percentage(savings, income),
  };
}
