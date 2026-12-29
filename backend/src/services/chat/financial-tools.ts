import { z } from 'zod';
import { AIError } from '../ai/errors';
import { buildFinancialContext } from '../ai/context/financial-context';
import { analyticsQuerySchema } from '../../validations/analytics.validation';
import { Decimal } from '../../utils/financial-summary';
import { prisma } from '../../config/prisma';
import { chatMessageRepository } from '../../repositories/chat-message.repository';
import { sections } from '../ai/context/schema';

const period = analyticsQuerySchema;
// Responses strict schemas require nullable date properties, while the
// analytics service expects omitted dates for non-custom periods. Normalize
// null to omission at the tool boundary without weakening date validation.
const toolPeriod = z.strictObject({
  period: z.enum(['this_month','last_month','last_3_months','last_6_months','this_year','last_year','custom']),
  startDate: z.string().nullable().optional(), endDate: z.string().nullable().optional(),
}).transform(value => ({ ...value, startDate: value.startDate ?? undefined, endDate: value.endDate ?? undefined }));
const toolArgs = z.strictObject({ query: toolPeriod });
const decimal = z.string().regex(/^-?\d+(?:\.\d{1,2})?$/);
const reportingPeriod = z.object({ startInclusive: z.iso.date(), endExclusive: z.iso.date(), period: z.enum(['this_month','last_month','last_3_months','last_6_months','this_year','last_year','custom']), partial: z.boolean() }).strict();
const count = z.number().int().nonnegative();
const categoryRows = sections.topCategories;
const resultBase = { reportingPeriod, currency:z.literal('INR'), dataAvailable:z.boolean() };
const periodResult = z.object({ ...resultBase,
  totalIncome:decimal.optional(), totalExpenses:decimal.optional(), transactionCount:count.optional(),
  monthlyIncome:decimal.optional(), monthlyExpenses:decimal.optional(), netSavings:decimal.optional(), savingsRate:z.number().nullable().optional(),
  expenseToIncomeRatio:z.number().nullable().optional(), incomeTransactionCount:count.optional(), expenseTransactionCount:count.optional(), totalTransactionCount:count.optional(),
  categories:categoryRows.optional(), budget:z.object({ overall:sections.overall, alerts:sections.alerts.nullable(), categoryBudgets:sections.categoryBudgets.nullable() }).strict().optional(),
  snapshot:sections.goals.nullable().optional(), current:reportingPeriod.optional(), comparison:sections.financialComparison.nullable().optional(),
  patterns:sections.recurringExpenses.nullable().optional(), historyAvailable:z.boolean().optional(), anomalies:sections.spendingAnomalies.nullable().optional(),
  category:z.string().regex(/^C[1-9]\d*$/).optional(), currentCategorySpending:decimal.optional(), reductionPercentage:z.number().min(0).max(100).optional(),
  hypotheticalReduction:decimal.optional(), hypotheticalExpenses:decimal.optional(), hypotheticalSavings:decimal.optional(),
  assumption:z.string().max(300).optional(),
}).strict();
type ToolContext = { userId:string; conversationId:string; signal?:AbortSignal };
type ToolDefinition = { name:string; description:string; version:string; privacy:'financial'; parameters:Record<string,unknown>; args:z.ZodType; result:z.ZodType; execute:(ctx:ToolContext,args:unknown)=>Promise<unknown> };
const schema = { type:'object', additionalProperties:false, properties:{ query:{ type:'object', additionalProperties:false, properties:{ period:{type:'string',enum:['this_month','last_month','last_3_months','last_6_months','this_year','last_year','custom']}, startDate:{type:['string','null']}, endDate:{type:['string','null']} }, required:['period','startDate','endDate'] } }, required:['query'] };
const scenarioParameters = { type:'object', additionalProperties:false, properties:{ query:schema.properties.query, reductionPercentage:{type:'number',minimum:0,maximum:100}, category:{type:'string',minLength:1,maxLength:80} }, required:['query','reductionPercentage','category'] };
const parse=(args:unknown)=>toolArgs.parse(args);
const categoryMatches=(row:{category:string;label:string}, query:string) => row.category.toLowerCase() === query.trim().toLowerCase() || row.label.toLowerCase() === query.trim().toLowerCase();
import { inspectChatInput } from './guardrails';
async function context(ctx:ToolContext,args:unknown){
  const a=parse(args);
  return buildFinancialContext(ctx.userId,a.query,{}, name =>
    name.length <= 80 && inspectChatInput(name).decision === 'ALLOW' ? name : undefined);
}
const registry:ToolDefinition[] = [
  {name:'getIncomeSummary',description:'Get the authenticated user recorded income summary for a reporting period.',version:'1.0.0',privacy:'financial',parameters:schema,args:toolArgs,result:periodResult,execute:async(ctx,args)=>{const c=await context(ctx,args);return{reportingPeriod:c.reportingPeriod,currency:c.currency,totalIncome:c.financialSummary.totalIncome,transactionCount:c.financialSummary.incomeTransactionCount,dataAvailable:c.dataQuality.hasActivity}}},
  {name:'getExpenseSummary',description:'Get the authenticated user recorded expense summary for a reporting period.',version:'1.0.0',privacy:'financial',parameters:schema,args:toolArgs,result:periodResult,execute:async(ctx,args)=>{const c=await context(ctx,args);return{reportingPeriod:c.reportingPeriod,currency:c.currency,totalExpenses:c.financialSummary.totalExpenses,transactionCount:c.financialSummary.expenseTransactionCount,dataAvailable:c.dataQuality.hasActivity}}},
  {name:'getCategorySpending',description:'Get privacy-safe category spending totals for a reporting period.',version:'1.0.0',privacy:'financial',parameters:schema,args:toolArgs,result:periodResult,execute:async(ctx,args)=>{const c=await context(ctx,args);return{reportingPeriod:c.reportingPeriod,currency:c.currency,categories:c.spendingAnalysis.topCategories??[],dataAvailable:c.dataQuality.hasActivity}}},
  {name:'getSavingsSummary',description:'Get recorded income, expenses, net savings and savings rate.',version:'1.0.0',privacy:'financial',parameters:schema,args:toolArgs,result:periodResult,execute:async(ctx,args)=>{const c=await context(ctx,args);return{reportingPeriod:c.reportingPeriod,currency:c.currency,...c.financialSummary,dataAvailable:c.dataQuality.hasActivity}}},
  {name:'getBudgetStatus',description:'Get configured budget status and limits for a reporting period.',version:'1.0.0',privacy:'financial',parameters:schema,args:toolArgs,result:periodResult,execute:async(ctx,args)=>{const c=await context(ctx,args);return{reportingPeriod:c.reportingPeriod,currency:c.currency,budget:c.budgetAnalysis,dataAvailable:c.budgetAnalysis.overall!==null}}},
  {name:'getFinancialGoals',description:'Get the authenticated user current financial goal snapshot.',version:'1.0.0',privacy:'financial',parameters:schema,args:toolArgs,result:periodResult,execute:async(ctx,args)=>{const c=await context(ctx,args);return{snapshot:c.financialGoals,dataAvailable:c.financialGoals!==null}}},
  {name:'compareFinancialPeriods',description:'Compare the selected period with its existing equivalent previous period.',version:'1.0.0',privacy:'financial',parameters:schema,args:toolArgs,result:periodResult,execute:async(ctx,args)=>{const c=await context(ctx,args);return{current:c.reportingPeriod,comparison:c.financialComparison,dataAvailable:c.dataQuality.hasComparisonHistory}}},
  {name:'getRecurringExpenses',description:'Get deterministic recurring expense patterns and limitations.',version:'1.0.0',privacy:'financial',parameters:schema,args:toolArgs,result:periodResult,execute:async(ctx,args)=>{const c=await context(ctx,args);return{reportingPeriod:c.reportingPeriod,patterns:c.recurringExpenses,historyAvailable:c.dataQuality.sufficientRecurringHistory}}},
  {name:'getSpendingAnomalies',description:'Get rule-based unusual spending candidates with bounded evidence.',version:'1.0.0',privacy:'financial',parameters:schema,args:toolArgs,result:periodResult,execute:async(ctx,args)=>{const c=await context(ctx,args);return{reportingPeriod:c.reportingPeriod,anomalies:c.spendingAnomalies,historyAvailable:c.dataQuality.sufficientAnomalyHistory}}},
  {name:'calculateSavingsScenario',description:'Calculate a bounded hypothetical expense reduction without changing records.',version:'1.0.0',privacy:'financial',parameters:{...schema,properties:{...schema.properties,query:{...schema.properties.query,properties:{...schema.properties.query.properties,reductionPercentage:{type:'number',minimum:0,maximum:100},category:{type:'string',minLength:1,maxLength:80}},required:['period','startDate','endDate','reductionPercentage','category']}}},args:toolArgs.extend({reductionPercentage:z.number().min(0).max(100),category:z.string().trim().min(1).max(80)}),result:periodResult,execute:async(ctx,args)=>{const a=(args as z.infer<typeof toolArgs> & {reductionPercentage:number;category:string});const c=await context(ctx,a);const rows=c.spendingAnalysis.topCategories??[];const match=rows.filter(x=>x.category===a.category||x.category.toLowerCase()===a.category.toLowerCase());if(match.length!==1)throw new AIError('AI_INVALID_REQUEST');const amount=new Decimal(match[0]!.expenseAmount);const reduction=amount.mul(a.reductionPercentage).div(100);return{reportingPeriod:c.reportingPeriod,currency:c.currency,category:match[0]!.category,currentCategorySpending:match[0]!.expenseAmount,reductionPercentage:a.reductionPercentage,hypotheticalReduction:reduction.toFixed(2),hypotheticalExpenses:new Decimal(c.financialSummary.totalExpenses).minus(reduction).toFixed(2),hypotheticalSavings:new Decimal(c.financialSummary.netSavings).plus(reduction).toFixed(2),assumption:'Hypothetical calculation only. It does not change records or guarantee future savings.'}}},
];
export const financialToolRegistry={list:()=>registry.map(({name,description,version,privacy,parameters})=>({name,description,version,privacy,parameters})),get:(name:string)=>registry.find(x=>x.name===(task10Names[name] ?? name)),all:()=>registry};
const task10Names: Record<string,string> = { get_financial_summary:'getSavingsSummary', get_total_income:'getIncomeSummary', get_total_expenses:'getExpenseSummary', get_expense_by_category:'getCategorySpending', get_recent_transactions:'getExpenseSummary', get_budget_status:'getBudgetStatus', get_savings_summary:'getSavingsSummary', get_financial_goals:'getFinancialGoals', get_monthly_comparison:'compareFinancialPeriods', get_top_spending_categories:'getCategorySpending' };
const resolveToolName = (name:string) => task10Names[name] ?? name;
export const financialToolSchemas = Object.fromEntries(registry.map(tool => [tool.name, tool.result]));
export const financialProviderTools = () => registry.map(tool => ({ type: 'function' as const, name: Object.entries(task10Names).find(([, value]) => value === tool.name)?.[0] ?? tool.name, description: tool.description, parameters: tool.name === 'calculateSavingsScenario' ? scenarioParameters : tool.parameters, strict: true }));
export async function executeFinancialTool(ctx:ToolContext,name:string,args:unknown){const definition=financialToolRegistry.get(name);if(!definition)throw new AIError('AI_INVALID_REQUEST');await chatMessageRepository.assertOwnedConversation(ctx.userId,ctx.conversationId);const preference=await prisma.aIPreference.findUnique({where:{userId:ctx.userId},select:{chatConsentAt:true}});if(!preference?.chatConsentAt)throw new AIError('AI_CHAT_CONSENT_REQUIRED');if(ctx.signal?.aborted)throw new AIError('AI_CANCELLED');const parsed=definition.args.safeParse(args);if(!parsed.success)throw new AIError('AI_INVALID_REQUEST');const timer=AbortSignal.timeout(5000);const signal=ctx.signal?AbortSignal.any([ctx.signal,timer]):timer;const result=await definition.execute({...ctx,signal},parsed.data);const valid=definition.result.safeParse(result);if(!valid.success)throw new AIError('AI_INTERNAL_ERROR');return valid.data;}
