import { createHash } from 'node:crypto';
import { Decimal } from '../../utils/financial-summary';
import { AIError } from '../ai/errors';

export type EvidenceSource = 'VERIFIED_DATABASE' | 'HYPOTHETICAL_SCENARIO' | 'USER_PROVIDED' | 'GENERAL_INFORMATION';
export type FinancialEvidence = { id:string; tool:string; metric:string; value:string|number|null; unit:'INR'|'PERCENT'|'COUNT'|'TEXT'; reportingPeriod?:unknown; source:EvidenceSource; assumptions?:string; limitations?:string };

export class FinancialEvidenceRegistry {
  private readonly items = new Map<string, FinancialEvidence>();
  constructor(readonly requestId:string, readonly userId:string, readonly conversationId:string) {}
  add(tool:string, result:Record<string, unknown>) {
    const source:EvidenceSource = tool === 'calculateSavingsScenario' ? 'HYPOTHETICAL_SCENARIO' : 'VERIFIED_DATABASE';
    const period = result.reportingPeriod ?? result.snapshot ?? null;
    for (const [metric, value] of Object.entries(result)) {
      if (metric === 'reportingPeriod' || metric === 'currency' || metric === 'dataAvailable' || value === undefined || typeof value === 'object') continue;
      if (typeof value !== 'string' && typeof value !== 'number' && value !== null) continue;
      const unit = metric.toLowerCase().includes('percentage') || metric.toLowerCase().includes('rate') ? 'PERCENT'
        : metric.toLowerCase().includes('count') ? 'COUNT' : typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value) ? 'INR' : 'TEXT';
      const id = 'chat.' + createHash('sha256').update(JSON.stringify([this.requestId, tool, metric, period, value])).digest('hex').slice(0, 20);
      const item: FinancialEvidence = { id, tool, metric, value: typeof value === 'string' && unit === 'INR' ? new Decimal(value).toFixed(2) : value, unit, reportingPeriod: period, source };
      const existing = this.items.get(id);
      if (existing && JSON.stringify(existing) !== JSON.stringify(item)) throw new AIError('AI_BUSINESS_RULE');
      this.items.set(id, item);
    }
    const categories = result.categories;
    if (Array.isArray(categories)) for (const row of categories) {
      if (!row || typeof row !== 'object') continue;
      const category = row as Record<string, unknown>;
      if (typeof category.label !== 'string' || typeof category.expenseAmount !== 'string') continue;
      const period = result.reportingPeriod ?? null;
      const metric = `category:${category.label}:expenseAmount`;
      const id = 'chat.' + createHash('sha256').update(JSON.stringify([this.requestId, tool, metric, period, category.expenseAmount])).digest('hex').slice(0, 20);
      this.items.set(id, { id, tool, metric, value:new Decimal(category.expenseAmount).toFixed(2), unit:'INR', reportingPeriod:period, source });
    }
    return [...this.items.values()];
  }
  get(id:string) { return this.items.get(id); }
  all() { return [...this.items.values()]; }
}

export function deterministicCategoryResponse(question:string, registry:FinancialEvidenceRegistry) {
  const normalized = question.toLowerCase();
  const candidates = registry.all().filter(item => item.metric.startsWith('category:') && normalized.includes(item.metric.split(':')[1]!.toLowerCase()));
  if (candidates.length !== 1) return null;
  const item = candidates[0]!;
  return `You spent INR ${item.value} on ${item.metric.split(':')[1]} during the requested reporting period.`;
}

export function deterministicFinancialSummary(question:string, registry:FinancialEvidenceRegistry) {
  if (!/(comprehensive|complete|overall|summary|chart|graph|statistic|statistics|visual)/i.test(question)) return null;
  const categories=registry.all().filter(item=>item.metric.startsWith('category:')).slice(0,8);
  if (categories.length && /expense|spend|chart|graph|statistic|visual/i.test(question))
    return `Expense breakdown for the requested period: ${categories.map(item=>`${item.metric.split(':')[1]} INR ${item.value}`).join(', ')}.`;
  const find = (name:string) => registry.all().find(item => item.metric === name)?.value;
  const income=find('totalIncome'); const expenses=find('totalExpenses'); const savings=find('netSavings');
  if (income === undefined || expenses === undefined || savings === undefined) return null;
  const breakdown=categories.length ? ` Category breakdown: ${categories.map(item=>`${item.metric.split(':')[1]} INR ${item.value}`).join(', ')}.` : '';
  return `Financial summary for the requested period: income INR ${income}, expenses INR ${expenses}, and net savings INR ${savings}.${breakdown}`;
}

export function validateChatFinancialClaims(text:string, registry:FinancialEvidenceRegistry) {
  const refs = [...text.matchAll(/\[evidence:([a-z0-9._-]+)\]/gi)].map(match => match[1]!);
  for (const id of refs) if (!registry.get(id)) throw new AIError('AI_UNKNOWN_EVIDENCE');
  if (refs.length === 0 && /(?:₹|\b(?:income|expense|spending|savings|budget|goal|percentage|percent)\b)\s*[:=]?\s*[-+]?\d/i.test(text))
    throw new AIError('AI_BUSINESS_RULE');
  return text;
}
