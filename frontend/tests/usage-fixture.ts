const base = { key:'all', requests:1, attempts:1, successes:1, failures:0, pending:0, insufficient:0, rejected:0,
  unknownUsage:0, knownUsage:1, priced:1, converted:0, costUsd:'0.000004', costInr:null, averageMs:812, p95Ms:812,
  successRate:1, attemptSuccessRate:1, inputTokens:3, outputTokens:1, totalTokens:4 }
const missing = {...base, successes:0, failures:1, unknownUsage:1, knownUsage:0, priced:0, costUsd:null,
  successRate:0,attemptSuccessRate:0,inputTokens:null,outputTokens:null,totalTokens:null}
const summary = {...base,requests:3, attempts:3, successes:2, failures:1, unknownUsage:1, knownUsage:2,
  priced:2,costUsd:'0.000008',successRate:2/3,attemptSuccessRate:2/3,inputTokens:6,outputTokens:2,totalTokens:8}
export function usageFixture(url: string) {
  const {pathname,searchParams}=new URL(url,'http://localhost')
  const page=Number(searchParams.get('page')??1)
  const rows=[missing,base,base].map((m,i)=>({
    id:String(i),createdAt:'2026-01-0'+(3-i)+'T09:10:00Z',feature:i===0?'connection-test':'SAVINGS_ANALYSIS',
    model:'demo-model',stale:false,status:i===0?'timeout':'success',durationMs:812,costUsd:m.costUsd,
    attempts:[{...m,number:1,status:i===0?'timeout':'success',actualModel:'demo-model',durationMs:812}],
  }))
  switch(pathname.split('/').pop()){
    case 'history': return {page,pageSize:2,total:3,rows:rows.slice((page-1)*2,page*2)}
    case 'features': return [{...summary,requests:2,totalTokens:8,unknownUsage:0,key:'SAVINGS_ANALYSIS'},{...missing,key:'connection-test'}]
    case 'models': return [{...summary,key:'openai / demo-model'}]
    case 'trends': return [base,base,missing].map((m,i)=>({...m,key:'2026-01-0'+(i+1)}))
    default:return summary
  }
}
