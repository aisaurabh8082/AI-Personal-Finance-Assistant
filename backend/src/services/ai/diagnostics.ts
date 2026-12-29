import { AIError, type AIErrorCode } from './errors';

// Only explicitly approved fields leave this boundary. In particular SDK errors
// may embed credentials, response bodies or echoed request text in their message.
const providerCodes = new Set([
  'invalid_api_key','insufficient_quota','billing_hard_limit_reached','rate_limit_exceeded',
  'model_not_found','unsupported_model','unsupported_parameter','invalid_request_error',
  'invalid_json_schema','invalid_schema','invalid_value','invalid_parameter','context_length_exceeded',
  'server_error','internal_server_error','service_unavailable','permission_denied','invalid_prompt',
  'content_policy_violation','invalid_request','model_overloaded','too_many_requests',
]);
const types = new Set(['Error','TypeError','SyntaxError','ZodError','AIError','ContextError',
  'PrismaClientKnownRequestError','PrismaClientInitializationError','PrismaClientValidationError',
  'PrismaClientUnknownRequestError','APIError','APIConnectionError','APIConnectionTimeoutError',
  'BadRequestError','AuthenticationError','PermissionDeniedError','NotFoundError','RateLimitError',
  'InternalServerError','APIUserAbortError','invalid_request_error','authentication_error',
  'insufficient_quota','rate_limit_error','server_error','permission_error']);
const allowed = (v:unknown,list:Set<string>) => typeof v==='string' && list.has(v) ? v : null;

export function safeModel(model?:string) {
  return model && /^gpt-\d[\w.-]{0,60}$/.test(model) && !model.includes('sk-') ? model : null;
}

export function internalFailure(error:unknown,fallback:AIErrorCode='AI_INTERNAL_ERROR'){
  if(error instanceof AIError)return error;
  const code=(error as {code?:unknown}|null)?.code;
  if(code==='P2021'||code==='P2022')return new AIError('AI_DATABASE_SCHEMA');
  return new AIError(fallback);
}

export class Diagnostic {
  stage='request';
  versions?: {templateVersion:string;schemaVersion?:string};
  private start=performance.now();
  private providerRequestId:string|null=null;
  private httpStatus:number|null=null;
  private providerCode:string|null=null;
  private providerType:string|null=null;
  private incompleteReason:string|null=null;
  constructor(private requestId:string,private model:string|undefined,public outputLimit:number|undefined){}

  provider(source:unknown,receivedStatus?:number){
    const e=(source??{}) as Record<string,unknown>;
    const id=e.requestID??e._request_id;
    if(typeof id==='string' && /^req_[a-zA-Z0-9]{1,96}$/.test(id))this.providerRequestId=id;
    if(receivedStatus!==undefined)this.httpStatus=receivedStatus;
    else if(typeof e.status==='number' && Number.isInteger(e.status) && e.status>=400 && e.status<600)
      this.httpStatus=e.status;
    this.providerCode=allowed(e.code,providerCodes);
    this.providerType=allowed(e.type,types)??allowed(e.name,types);
    const details=e.incomplete_details;
    const reason=details && typeof details==='object' ? (details as Record<string,unknown>).reason : e.reason;
    this.incompleteReason=reason==='max_output_tokens' || reason==='content_filter' ? reason : null;
  }

  failure(original:unknown,failure:AIError){
    const e=(original??{}) as Record<string,unknown>;
    console.error(JSON.stringify({event:'ai_failure',requestId:this.requestId,stage:this.stage,
      model:safeModel(this.model),outputLimit:this.outputLimit??null,
      providerRequestId:this.providerRequestId,httpStatus:this.httpStatus,providerCode:this.providerCode,
      ...(this.incompleteReason && { incompleteReason:this.incompleteReason }),
      errorType:this.providerType??allowed(e.name,types)??'UnknownError',
      databaseCode:typeof e.code==='string' && /^P\d{4}$/.test(e.code)?e.code:null,
      ...(failure.validation && { ...failure.validation,
        promptVersion:this.versions?.templateVersion, schemaVersion:this.versions?.schemaVersion }),
      errorCode:failure.code,message:new AIError(failure.code).message,
      durationMs:Math.round(performance.now()-this.start)}));
  }
}
