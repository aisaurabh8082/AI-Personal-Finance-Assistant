import type { budgetMetrics } from '../utils/budget';

type Limit = ReturnType<typeof budgetMetrics> & { id: string };
type CategoryLimit = Limit & { categoryId: string; categoryName: string };
const titles = {
  APPROACHING_LIMIT: 'Approaching limit',
  LIMIT_REACHED: 'Limit reached',
  EXCEEDED: 'Budget exceeded',
} as const;

export interface BudgetAlert extends Omit<Limit, 'status'> {
  budgetId: string;
  budgetType: 'MONTHLY_BUDGET' | 'CATEGORY_BUDGET';
  categoryId?: string;
  categoryName?: string;
  month: string;
  severity: 'CRITICAL' | 'WARNING';
  status: keyof typeof titles;
  title: string;
  message: string;
  exceededAmount?: string;
}

export function budgetAlerts(month: string, overall: Limit | null, categories: CategoryLimit[]) {
  const alerts = new Map<string, BudgetAlert>();
  function add(row: Limit | CategoryLimit) {
    const { id: budgetId, status, amount, spent, remaining, utilization } = row;
    if (status === 'ON_TRACK') return;
    const category = 'categoryId' in row ? row : null;
    const budgetType = category ? 'CATEGORY_BUDGET' : 'MONTHLY_BUDGET';
    const key = budgetType + ':' + budgetId;
    const subject = category ? category.categoryName : 'Overall monthly budget';
    const message = status === 'EXCEEDED' ? 'Spending is above the monthly limit.'
      : status === 'LIMIT_REACHED' ? 'Spending has reached the monthly limit.' : 'Spending is near the monthly limit.';
    alerts.set(key, {
      id: key + ':' + status, budgetId, budgetType, month, status, amount, spent, remaining, utilization,
      severity: status === 'APPROACHING_LIMIT' ? 'WARNING' : 'CRITICAL',
      title: subject + ' - ' + titles[status], message,
      ...(category && { categoryId: category.categoryId, categoryName: category.categoryName }),
      ...(status === 'EXCEEDED' && { exceededAmount: remaining.slice(1) }),
    });
  }
  if (overall) add(overall);
  categories.forEach(add);
  return [...alerts.values()].sort((a, b) => a.severity.localeCompare(b.severity) || a.id.localeCompare(b.id));
}
