import { z } from 'zod';
const periods=['this_month','last_month','last_3_months','last_6_months','this_year','last_year','custom'] as const;
const sections=['FINANCIAL_SUMMARY','CASH_FLOW','SAVINGS_TRENDS','CATEGORY_SPENDING','TRANSACTIONS','ADVANCED_ANALYTICS','BUDGET_PERFORMANCE','FINANCIAL_GOALS','GOAL_CONTRIBUTIONS','FINANCIAL_HEALTH','FINANCIAL_INSIGHTS'] as const;
const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v=>{const d=new Date(v+'T00:00:00Z');return d.toISOString().slice(0,10)===v},'Invalid date');
export const reportRequest=z.strictObject({period:z.enum(periods),startDate:date.optional(),endDate:date.optional(),sections:z.array(z.enum(sections)).min(1).refine(v=>new Set(v).size===v.length,'Duplicate report sections'),includeCharts:z.boolean().default(false),includeTransactionNotes:z.boolean().default(false)}).superRefine((v,c)=>{if(v.period==='custom'&&(!v.startDate||!v.endDate))c.addIssue({code:'custom',path:['startDate'],message:'Custom reports require dates'});if(v.period!=='custom'&&(v.startDate||v.endDate))c.addIssue({code:'custom',path:['startDate'],message:'Dates require custom period'});if(v.startDate&&v.endDate&&v.startDate>v.endDate)c.addIssue({code:'custom',path:['endDate'],message:'End date must not precede start date'});});
export const reportPreview=reportRequest;
export type ReportRequest=z.infer<typeof reportRequest>;
