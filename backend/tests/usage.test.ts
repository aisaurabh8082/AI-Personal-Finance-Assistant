import './guard.cjs';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import request from 'supertest';
import app from '../src/app';
import { config, readOpenAIConfig } from '../src/config/env';
import { prisma } from '../src/config/prisma';
import { signAccessToken } from '../src/services/access-token';
import { generateStructured, generateText } from '../src/services/ai/ai.service';
import { registerPrice, effectivePrice, estimate } from '../src/services/ai/usage/pricing';
import { fixture } from './prompt-evaluation';

const create = vi.hoisted(() => vi.fn());
vi.mock('../src/config/openai', () => ({ getOpenAIClient: () => ({ responses: { create } }) }));
const userId = randomUUID(), other = randomUUID();
const original = config.openai;
const env = { OPENAI_ENABLED:'true', OPENAI_API_KEY:'mock-key', OPENAI_MODEL:'gpt-4.1',
  OPENAI_STRUCTURED_MAX_OUTPUT_TOKENS:'2000' };
const price = { provider:'openai', model:'mock-exact', version:'v1', source:'synthetic',
  input:'1', cached:'0.5', output:'2', starts:'2020-01-01T00:00:00Z', ends:'2099-01-01T00:00:00Z' };
const payload = { userId, input:'private input', feature:'test' };
const response = { status:'completed', model:price.model, output_text:'private output',
  usage:{ input_tokens:3, input_tokens_details:{cached_tokens:2}, output_tokens:1,
    output_tokens_details:{reasoning_tokens:1}, total_tokens:4 } };
const get = (path:string,id=userId) => request(app).get('/api/ai/usage/'+path)
  .set({Cookie:'accessToken='+signAccessToken(id),Origin:config.frontendOrigin});
beforeAll(async () => {
  await prisma.user.createMany({data:[userId,other].map(id=>({id,fullName:'Test',email:id+'@example.test',
    mobile:'9876543210',passwordHash:'private',termsAcceptedAt:new Date()}))});
  await registerPrice(price);
});
beforeEach(() => { create.mockReset(); config.openai = readOpenAIConfig(env); });
afterAll(async () => {
  config.openai = original;
  await prisma.aIRequestRecord.deleteMany({where:{userId:{in:[userId,other]}}});
  await prisma.aIPrice.deleteMany({where:{model:price.model}});
  await prisma.user.deleteMany({where:{id:{in:[userId,other]}}});
  await prisma.$disconnect();
});

test('exact prices, exclusive end, overlap, breakdown and decimal precision',async()=>{
  await expect(registerPrice({...price,version:'v2'})).rejects.toThrow('Overlapping');
  expect(await effectivePrice('openai',price.model,new Date(price.ends))).toBeNull();
  expect(await effectivePrice('openai','gpt-4.1',new Date())).toBeNull();
  const p = await effectivePrice('openai',price.model,new Date(price.starts));
  expect(estimate(p,{inputTokens:1,outputTokens:0})).toBeUndefined();
  expect(estimate(p,{inputTokens:1,cachedInputTokens:2,outputTokens:0})).toBeUndefined();
  expect(estimate(p,{inputTokens:0,outputTokens:0})).toMatchObject({costUsd:'0',costInr:null});
  expect(estimate(p,{inputTokens:1,cachedInputTokens:0,outputTokens:0})?.costUsd).toBe('0.000001');
});

test('retry, immutable snapshot and authenticated reconciled reports',async()=>{
  config.openai=readOpenAIConfig({...env,OPENAI_MAX_RETRIES:'1'});
  create.mockRejectedValueOnce({status:503}).mockResolvedValueOnce({...response,id:'resp_unique'});
  const r=await generateText(payload);
  const rows=await prisma.aIAttempt.findMany({where:{requestId:r.requestId},orderBy:{number:'asc'}});
  expect(rows[0]?.totalTokens).toBeNull();
  expect(rows[1]).toMatchObject({cachedInputTokens:2,reasoningTokens:1,totalTokens:4,snapshot:{version:'v1',input:'1'}});
  expect(rows[1]?.costUsd?.toFixed()).toBe('0.000004');
  create.mockClear();
  for(const path of ['summary','history','features','models','trends','pricing']){
    await request(app).get('/api/ai/usage/'+path).expect(401);
    const res=await get(path).expect(200).expect('Cache-Control','no-store');
    expect(res.text).not.toMatch(/private|mock-key|resp_unique/);
    if(['summary','features','models'].includes(path))
      expect(path==='summary'?res.body.data:res.body.data[0]).toMatchObject({requests:1,attempts:2,
        totalTokens:4,unknownUsage:1,costCoverage:0.5,successRate:1,attemptSuccessRate:0.5});
  }
  expect((await get('summary',other)).body.data.requests).toBe(0);
  await get('history?userId='+other).expect(400);
  await get('history?pageSize=51').expect(400);
  expect((await get('history?pageSize=1&page=2&feature=test&model=gpt-4.1&status=success')).body.data.rows).toEqual([]);
  expect(create).not.toHaveBeenCalled();
  await expect(generateText({...payload,requestId:r.requestId})).rejects.toMatchObject({code:'AI_TRACKING_FAILED'});
  expect(create).not.toHaveBeenCalled();
  create.mockResolvedValue({...response,id:'resp_unique'});
  await expect(generateText(payload)).rejects.toMatchObject({code:'AI_TRACKING_FAILED'});
  expect(create).toHaveBeenCalledTimes(1);
  expect((await get('summary')).body.data).toMatchObject({pending:1,totalTokens:4});
});

test.each([
  ['refusal',{output:[{type:'message',content:[{type:'refusal'}]}]}],
  ['incomplete',{status:'incomplete'}],['validation',{}],
  ['evidence',{output_text:JSON.stringify({summary:'Review finances.',insights:[{category:'SAVINGS',
    severity:'WARNING',title:'Review spending',description:'Expenses exceed income.',
    recommendation:'Review flexible costs.',priority:1,evidenceIds:['summary.missing']}],dataLimitations:[]})}],
  ['timeout',{error:{status:408},usage:undefined}],['cancelled',{status:'cancelled',usage:undefined}],
] as const)('records %s',async(status,change)=>{
  const requestId=randomUUID();
  create.mockResolvedValue({...response,...change});
  await expect(generateStructured({userId,requestId,templateId:'COMPREHENSIVE_INSIGHTS',context:fixture})).rejects.toThrow();
  const attempt=await prisma.aIAttempt.findFirstOrThrow({where:{requestId}});
  expect(attempt).toMatchObject({status,totalTokens:'usage' in change?null:4});
});

test('IST midnight and monthly grouping',async()=>{
  await prisma.aIRequestRecord.createMany({data:['2024-01-31T18:29:59Z','2024-01-31T18:30:00Z'].map(t=>({
    id:randomUUID(),userId:other,feature:'test',provider:'openai',status:'insufficient',createdAt:new Date(t)}))});
  for(const groupBy of ['day','month']){
    const res=await get('trends?period=custom&startDate=2024-01-31&endDate=2024-02-01&groupBy='+groupBy,other).expect(200);
    expect(res.body.data.map((r:{requests:number})=>r.requests)).toEqual([1,1]);
  }
});

test('server FX snapshot and exact decimal conversion',async()=>{
  const starts='2099-01-01T00:00:00Z'
  await registerPrice({...price,version:'v2',starts,ends:'2100-01-01T00:00:00Z',
    exchange:{rate:'80',source:'synthetic',date:starts}})
  const p=await effectivePrice('openai',price.model,new Date(starts))
  expect(estimate(p,{inputTokens:1,cachedInputTokens:0,outputTokens:0})?.costInr).toBe('0.00008')
  const saved=await prisma.aIAttempt.findFirstOrThrow({where:{responseId:'resp_unique'}})
  expect(saved.snapshot).toMatchObject({version:'v1',fx:null})
})

test('zero, unsupported tiers and preflight rejection',async()=>{
  create.mockResolvedValueOnce({...response,usage:{input_tokens:0,output_tokens:0,total_tokens:0}})
    .mockResolvedValueOnce({...response,service_tier:'priority'})
  const zero=await generateText(payload)
  const tier=await generateText(payload)
  const attempt=(requestId:string)=>prisma.aIAttempt.findFirstOrThrow({where:{requestId}})
  expect((await attempt(zero.requestId)).costUsd?.toFixed()).toBe('0')
  expect((await attempt(tier.requestId)).costUsd).toBeNull()
  const requestId=randomUUID()
  await expect(generateText({...payload,requestId},AbortSignal.abort())).rejects.toThrow()
  expect(await prisma.aIRequestRecord.findUnique({where:{id:requestId},include:{attempts:true}}))
    .toMatchObject({status:'rejected',attempts:[]})
  expect(create).toHaveBeenCalledTimes(2)
})

// Exercise Task 8 retry and persistence independently of shared Task 9 admission.
vi.mock('../src/services/ai/controls/budget',()=>({ reserve:vi.fn(), settle:vi.fn() }));
