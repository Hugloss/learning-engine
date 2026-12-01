/* Strict Node HTTP adapter for server-only protected learning sessions.
 * No authentication implementation, private bank, cache or server listener
 * is bundled. A production host must supply all security-critical ports.
 */
'use strict';
const TOKEN_RE=/^Bearer ([A-Za-z0-9._~-]{12,2048})$/;
const SESSION_PATH=/^\/v1\/learning\/sessions\/([A-Za-z0-9_-]{43})(?:\/(next|answers))?$/;
const HEADERS=Object.freeze({
  'Content-Type':'application/json; charset=utf-8',
  'Cache-Control':'private, no-store, max-age=0',
  'Pragma':'no-cache',
  'Vary':'Authorization',
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer',
  'Cross-Origin-Resource-Policy':'same-origin',
  'X-Frame-Options':'DENY',
  'Content-Security-Policy':"default-src 'none'"
});
const CODE_STATUS=Object.freeze({
  unauthorized:401,
  session_not_found:404,
  cooldown:429,hourly_quota:429,daily_quota:429,session_quota:429,
  active_session_exists:409,question_not_active:409,
  invalid_answer_limit:429,invalid_session_state:409,
  invalid_session_request:422,
  invalid_answer:422,answer_too_large:413,
  service_unavailable:503,clock_unavailable:503,clock_regressed:503,
  private_bank_unavailable:503,private_grading_unavailable:503,
  unsafe_public_projection:503,storage_unavailable:503
});
function response(res,status,body,retryAfterMs=0){
  const extra=retryAfterMs>0?{'Retry-After':String(Math.ceil(retryAfterMs/1000))}:{};
  const content=JSON.stringify(body);
  res.writeHead(status,{...HEADERS,...extra,'Content-Length':Buffer.byteLength(content)});
  res.end(content);
}
function bodyError(code){
  const error=new Error('invalid_request');
  error.code=code;
  return error;
}
function allowedFields(object,names){
  return object!==null&&typeof object==='object'&&!Array.isArray(object)&&
    Object.keys(object).every(name=>names.includes(name));
}
// JSON.parse keeps only the last duplicate object key. Reject ambiguous
// source packets before accepting any authority-bearing request fields.
const SINGLETON_REQUEST_HEADERS=new Set([
 'host','authorization','origin','content-type','content-length',
 'transfer-encoding'
]);
function hasUnambiguousRequestHeaders(req){
 // Real Node HTTP requests expose rawHeaders. Direct synthetic port
 // fixtures may omit them; keep those fixtures backward compatible.
 if(req.rawHeaders===undefined)return true;
 const raw=req.rawHeaders;
 if(!Array.isArray(raw)||raw.length===0||raw.length%2!==0)return false;
 const seen=new Set();
 for(let index=0;index<raw.length;index+=2){
  if(typeof raw[index]!=='string'||typeof raw[index+1]!=='string')
   return false;
  const name=raw[index].toLowerCase();
  if(SINGLETON_REQUEST_HEADERS.has(name)){
   if(seen.has(name))return false;
   seen.add(name);
  }
 }
 return true;
}
function hasDuplicateJsonKeys(source){
 const stack=[];
 for(let index=0;index<source.length;index++){
  const char=source[index];
  if(char==='"'){
   const begin=index;
   let escaped=false;
   for(index++;index<source.length;index++){
    if(escaped){escaped=false;continue;}
    if(source[index]==='\\'){escaped=true;continue;}
    if(source[index]==='"')break;
   }
   const frame=stack[stack.length-1];
   if(frame?.kind==='object'&&frame.expectKey){
    const key=JSON.parse(source.slice(begin,index+1));
    if(frame.keys.has(key))return true;
    frame.keys.add(key);
    frame.expectKey=false;
   }
  }else if(char==='{'){
   stack.push({kind:'object',keys:new Set(),expectKey:true});
  }else if(char==='['){
   stack.push({kind:'array'});
  }else if(char==='}'||char===']'){
   stack.pop();
  }else if(char===','){
   const frame=stack[stack.length-1];
   if(frame?.kind==='object')frame.expectKey=true;
  }
 }
 return false;
}
function hasNonfiniteJsonNumbers(value){
 // JSON.parse accepts 1e999 as Infinity. Nothing outside JSON's finite
 // numeric domain can be an authorized count, answer or metadata value.
 const pending=[value];
 while(pending.length){
  const item=pending.pop();
  if(typeof item==='number'&&!Number.isFinite(item))return true;
  if(item&&typeof item==='object')
   for(const child of Object.values(item))pending.push(child);
 }
 return false;
}
async function jsonBody(req,maxBytes,{allowEmpty=false}={}){
  const length=req.headers['content-length'];
  // Node's native headers are single strings. Reject array/coercible or
  // malformed lengths rather than trusting implicit RegExp conversion.
  if(length!==undefined){
    if(typeof length!=='string'||!/^\d+$/.test(length))
      throw bodyError('invalid_content_length');
    if(Number(length)>maxBytes)throw bodyError('payload_too_large');
  }
  const parts=[];
  let size=0;
  for await(const chunk of req){
    size+=chunk.length;
    if(size>maxBytes)throw bodyError('payload_too_large');
    parts.push(chunk);
  }
  if(length!==undefined&&size!==Number(length))
    throw bodyError('invalid_content_length');
  if(size===0&&allowEmpty)return {};
  const contentType=req.headers['content-type'];
  if(typeof contentType!=='string'||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(contentType))
    throw bodyError('invalid_content_type');
  let parsed;
  try{
    const utf8=new TextDecoder('utf-8',{fatal:true})
      .decode(Buffer.concat(parts));
    if(hasDuplicateJsonKeys(utf8))throw bodyError('invalid_json');
    parsed=JSON.parse(utf8);
    if(hasNonfiniteJsonNumbers(parsed))throw bodyError('invalid_json');
  }catch(_){throw bodyError('invalid_json')}
  // Operation-specific schemas validate every allowed key after parsing.
  if(parsed===null||typeof parsed!=='object'||Array.isArray(parsed))
    throw bodyError('invalid_json');
  return parsed;
}
function createHttpHandler(delivery,{allowedOrigin=null,maxBodyBytes=4096}={}){
  if(!delivery||['createSession','nextQuestion','submitAnswer','summary']
    .some(name=>typeof delivery[name]!=='function'))
    throw new Error('A protected delivery service is required');
  if(allowedOrigin!==null){
    let origin;
    try{origin=new URL(allowedOrigin)}
    catch(_){throw new Error('Invalid allowed HTTPS origin')}
    if(origin.protocol!=='https:'||origin.username||origin.password||
      origin.pathname!=='/'||origin.search||origin.hash||
      origin.origin!==allowedOrigin)
      throw new Error('Invalid allowed HTTPS origin');
  }
  if(!Number.isSafeInteger(maxBodyBytes)||maxBodyBytes<512||maxBodyBytes>8192)
    throw new Error('Invalid HTTP request body limit');
  return async function protectedLearningHttp(req,res){
    try{
      // Proxies and Node may normalize repeated Authorization/Origin/Host
      // headers differently. Never dispatch an ambiguous request.
      if(!hasUnambiguousRequestHeaders(req)){
        response(res,400,{error:'invalid_headers'});
        return;
      }
      const origin=req.headers.origin;
      if(origin!==undefined&&(
        typeof origin!=='string'||!origin||
        allowedOrigin===null||origin!==allowedOrigin)){
        response(res,403,{error:'origin_not_allowed'});
        return;
      }
      if(typeof req.url!=='string'||req.url.includes('?')||req.url.includes('#')){
        response(res,400,{error:'invalid_route'});
        return;
      }
      const match=SESSION_PATH.exec(req.url);
      const base=req.url==='/v1/learning/sessions';
      if(!base&&!match){
        response(res,404,{error:'not_found'});
        return;
      }
      if(!(base&&req.method==='POST'||match&&
        (req.method==='GET'&&!match[2]||
         req.method==='POST'&&['next','answers'].includes(match[2])))){
        response(res,405,{error:'method_not_allowed'});
        return;
      }
      const authorization=req.headers.authorization;
      const token=typeof authorization==='string'?
        TOKEN_RE.exec(authorization):null;
      if(!token){response(res,401,{error:'unauthorized'});return;}
      // Authentication is performed by the delivery service's injected,
      // trusted auth callback for EACH request. Never trust caller user IDs.
      const context={token:token[1]};
      let result;
      if(base){
        const data=await jsonBody(req,maxBodyBytes);
        if(!allowedFields(data,['bankId','requestedCount','mode']))
          throw bodyError('invalid_json');
        result=await delivery.createSession({context,...data});
      }else if(req.method==='POST'&&match[2]==='next'){
        const data=await jsonBody(req,maxBodyBytes,{allowEmpty:true});
        if(!allowedFields(data,[])||Object.keys(data).length!==0)
          throw bodyError('invalid_json');
        result=await delivery.nextQuestion({context,sessionId:match[1]});
      }else if(req.method==='POST'&&match[2]==='answers'){
        const data=await jsonBody(req,maxBodyBytes);
        if(!allowedFields(data,['instanceId','response']))
          throw bodyError('invalid_json');
        result=await delivery.submitAnswer({
          context,sessionId:match[1],instanceId:data.instanceId,
          response:data.response
        });
      }else{
        result=await delivery.summary({context,sessionId:match[1]});
      }
      response(res,200,result);
    }catch(err){
      const codes=['payload_too_large','invalid_content_type',
        'invalid_content_length','invalid_json'];
      // Error adapters can carry changing or throwing accessors. Inspect
      // physical data descriptors once, never call a getter while handling
      // an exception; a second exception could prevent any HTTP reply.
      const errorField=name=>{
        try{
          const field=err&&typeof err==='object'?
            Object.getOwnPropertyDescriptor(err,name):null;
          return field&&Object.hasOwn(field,'value')?field.value:undefined;
        }catch(_){return undefined}
      };
      const rawCode=errorField('code');
      const code=typeof rawCode==='string'&&(codes.includes(rawCode)||
        Object.hasOwn(CODE_STATUS,rawCode))?rawCode:'service_unavailable';
      const status=code==='payload_too_large'?413:
        code==='invalid_content_type'?415:
        ['invalid_json','invalid_content_length'].includes(code)?400:
        CODE_STATUS[code]||503;
      // No error stack, private grading reason, author name or raw answer.
      // A private adapter error may carry arbitrary retry metadata.
      // Only a bounded, integer 429 delay belongs in a client response.
      // Other statuses must not disclose backend timing or emit Retry-After.
      const rawRetryAfter=errorField('retryAfterMs');
      const retryAfterMs=status===429&&
        Number.isSafeInteger(rawRetryAfter)&&
        rawRetryAfter>0&&rawRetryAfter<=86400000?
        rawRetryAfter:0;
      response(res,status,{error:code,...(retryAfterMs?{retryAfterMs}:{})},
        retryAfterMs);
    }
  };
}
module.exports={createHttpHandler};
