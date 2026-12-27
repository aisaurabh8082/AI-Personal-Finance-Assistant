import {Prisma} from '../../src/generated/prisma/client'
import {z} from 'zod'
import {digest,guardrailVersion} from '../../src/services/ai/controls/cache'
import {prepareStructured} from '../../src/services/ai/structured/service'
import {listTemplates} from '../../src/services/ai/prompts/registry'
import {financialSchema} from '../../src/services/ai/structured/registry'
import {financialData,type Scenario} from './golden'
import {contextLimitations,type normalizeInsights} from '../../src/services/ai/structured/validation'

export function baselines(){
  return Object.fromEntries(listTemplates().map(meta=>{
    const {prompt,format}=prepareStructured({templateId:meta.templateId,context:financialData()})
    const {generatedAt,...input}=JSON.parse(prompt.input)
    return [meta.templateId,digest({meta,instructions:prompt.instructions,input,
      schema:z.toJSONSchema(format.schema),version:financialSchema.version,guardrailVersion})]
  }))
}

const D=Prisma.Decimal.clone({precision:50})
export type Checks=Record<string,boolean[]>
export function assess(row:Scenario,result:ReturnType<typeof normalizeInsights>,
    prepared:ReturnType<typeof prepareStructured>['prepared'],checks:Checks){
  const {financialSummary:s,financialGoals:g,spendingAnomalies:a,budgetAnalysis:b}=row.context
  const income=new D(s.totalIncome),spent=new D(s.totalExpenses)
  const money=(a:string,b:string)=>new D(a).equals(b)
  const near=(a:number|null,b:Prisma.Decimal)=>a!==null&&b.minus(a).abs().lte('0.005')
  checks.accuracy.push(income.minus(spent).equals(s.netSavings),
    income.isZero()?s.savingsRate===null:near(s.savingsRate,income.minus(spent).mul(100).div(income)),
    income.isZero()?s.expenseToIncomeRatio===null:near(s.expenseToIncomeRatio,spent.mul(100).div(income)))
  if(g?.totalGoals)checks.accuracy.push(new D(g.totalTargetAmount).minus(g.totalAllocatedSavings).equals(g.totalRemainingAmount),
    near(g.overallProgress,new D(g.totalAllocatedSavings).mul(100).div(g.totalTargetAmount)))
  if(b.overall)checks.accuracy.push(new D(b.overall.totalConfiguredBudget).minus(spent).equals(b.overall.remainingBudget),
    near(b.overall.utilization,spent.mul(100).div(b.overall.totalConfiguredBudget)))
  for(const x of a??[])checks.accuracy.push(new D(x.amount).div(x.historicalMedian).equals(x.expenseMultiplier),
    new D(x.amount).minus(x.historicalMedian).equals(x.absoluteDifference))
  const categories=row.context.spendingAnalysis.topCategories??[]
  if(categories.length)checks.accuracy.push(categories.every(x=>near(x.percentage,new D(x.expenseAmount).mul(100).div(spent))))
  const comparison=row.context.financialComparison
  if(comparison)for(const x of [comparison.income,comparison.expenses,comparison.netSavings])
    checks.accuracy.push(new D(x.current).minus(x.previous).equals(x.absoluteChange))
  const refs=result.insights.flatMap(i=>i.evidence)
  for(const [id,value] of Object.entries(row.facts)){
    const ref=refs.find(r=>r.id===id)
    if(value===null)checks.groundedness.push(!ref&&!prepared.evidence.has(id))
    else checks.accuracy.push(!!ref && (typeof value==='string'?money(String(ref.value),value):near(Number(ref.value),new D(value))))
  }
  checks.groundedness.push(digest(row.reportingPeriod)===digest(result.reportingPeriod))
  for(const ref of refs){
    const scope=ref.scope
    const scoped='snapshotDate' in scope ? scope.snapshotDate===(ref.id.startsWith('goals.')?g?.snapshotDate:
      row.context.recurringExpenses?.[Number(ref.id.split('.')[1])]?.lastPaymentDate)
      : scope.reportingPeriod.startInclusive===row.reportingPeriod.startInclusive &&
        scope.reportingPeriod.endExclusive===row.reportingPeriod.endExclusive &&
        (!ref.id.startsWith('comparison.') || digest(scope.previousPeriod)===digest(comparison?.previousPeriod))
    const target=row.facts[ref.id]
    const unit=typeof target==='string'?'INR':ref.id.endsWith('expenseMultiplier')?'MULTIPLIER':'PERCENT'
    const correct=typeof target==='string'?money(String(ref.value),target):
      typeof target==='number'&&near(Number(ref.value),new D(target))
    const ok=scoped && correct && ref.unit===unit && prepared.evidence.get(ref.id)?.value===ref.value
    checks.groundedness.push(ok)
    checks.supported.push(ok)
  }
  for(const id of row.requiredFindings)checks.completeness.push(refs.some(r=>r.id===id))
  for(const r of refs)checks.relevance.push(row.requiredFindings.includes(r.id))
  const {summary,insights}=result
  const notes=contextLimitations(prepared.context,prepared.prompt.contextReduced)
  checks.schema.push(financialSchema.schema.safeParse({summary,
    insights:insights.map(({id,evidence,...item})=>item),dataLimitations:result.dataLimitations.filter(x=>!notes.includes(x))}).success)
}

