const {randomUUID}=require('node:crypto')
function candidate(category='SAVINGS',evidenceIds=['summary.netSavings'],changes={}) {
  return {summary:'Review your recorded activity.',insights:[{category,severity:'INFORMATIONAL',
    title:'Recorded activity',description:'Review the attached evidence.',
    recommendation:'Compare these figures with your plan.',priority:1,evidenceIds,...changes}],dataLimitations:[]}
}
function response(body=candidate(),changes={}) {
  return {id:'resp_'+randomUUID(),model:'gpt-4.1',status:'completed',output_text:JSON.stringify(body),
    usage:{input_tokens:100,output_tokens:40,total_tokens:140,input_tokens_details:{cached_tokens:10},
      output_tokens_details:{reasoning_tokens:5}},...changes}
}
function mockProvider(client) {
  if(process.env.BLOCK_OPENAI_NETWORK!=='1')throw Error('Expected offline mode')
  const mock={calls:0,next:()=>response(),inspect:()=>{}}
  client.responses.create=async params=>{
    mock.calls++
    mock.inspect(params)
    return mock.next()
  }
  return mock
}
const syntheticPrice={provider:'openai',model:'gpt-4.1',version:'synthetic-eval',source:'test only',
  starts:'2020-01-01T00:00:00Z',input:'1',cached:'0.5',output:'2'}
module.exports={candidate,response,mockProvider,syntheticPrice}

