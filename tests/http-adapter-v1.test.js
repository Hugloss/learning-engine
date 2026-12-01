'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const {ProtectedDelivery:Delivery,HttpAdapter}=require('../index');
async function withServer(run){
 let at=1000000;
 const bank={
  async plan({bankId,requestedCount}){
   return Array.from({length:requestedCount},(_,i)=>({
    bankId,id:'question-'+(i+1),revision:1
   }));
  },
  async present(){return {
   prompt:'Choose one of the two options',
   responseSpec:{kind:'single-choice',options:[
    {id:'original-left',label:'Left'},
    {id:'original-right',label:'Right'}
   ]},
   answerKey:'original-right',secretRubric:'NEVER_LEAK'
  }},
  async grade({answer}){return {status:answer==='original-right'?
    'correct':'incorrect',privateNotes:'hidden'}}
 };
 const delivery=Delivery.createProtectedDelivery({
  authenticate:async context=>{
   if(context.token==='alice-synthetic-test-token')
    return {tenantId:'school',subjectId:'alice'};
   if(context.token==='bob-synthetic-test-token')
    return {tenantId:'school',subjectId:'bob'};
   throw new Error('hidden authentication details');
  },
  bank,store:Delivery.createInMemoryStore(),allowInMemoryForTests:true,
  now:()=>at
 });
 const server=http.createServer(HttpAdapter.createHttpHandler(delivery));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const root='http://127.0.0.1:'+server.address().port;
 async function call(route,{method='GET',token='alice-synthetic-test-token',
    body,headers={}}={}){
  return fetch(root+route,{
   method,
   headers:{...(token?{Authorization:'Bearer '+token}:{}),
     ...(body===undefined?{}:{'Content-Type':'application/json'}),
     ...headers},
   ...(body===undefined?{}:{body:typeof body==='string'?body:JSON.stringify(body)})
  });
 }
 try{return await run({call,advance:n=>{at+=n}})}
 finally{
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
 }
}
test('HTTP 100-question selection returns no bulk data, and endpoint releases one opaque item',async()=>{
 await withServer(async({call})=>{
  const started=await call('/v1/learning/sessions',{
   method:'POST',body:{bankId:'physics',requestedCount:100,mode:'test'}});
  assert.equal(started.status,200);
  assert.match(started.headers.get('cache-control'),/no-store/);
  assert.equal(started.headers.get('vary'),'Authorization');
  const state=await started.json();
  assert.equal(state.progress.requested,100);
  assert.equal('questions' in state,false);
  const q=await call('/v1/learning/sessions/'+state.sessionId+'/next',{
   method:'POST'});
  assert.equal(q.status,200);
  const data=await q.json();
  assert.equal(data.progress.issued,1);
  assert.equal(data.question.responseSpec.options.length,2);
  assert.equal('ref' in data.question,false);
  const raw=JSON.stringify(data);
  for(const secret of ['original-right','original-left','question-1',
    'NEVER_LEAK','answerKey','secretRubric','privateNotes'])
   assert.equal(raw.includes(secret),false,secret);
  const list=await call('/v1/learning/sessions');
  assert.equal(list.status,405);
 });
});
test('HTTP cooldown maps to 429 with Retry-After, and client-supplied clocks fail',async()=>{
 await withServer(async({call,advance})=>{
  const s=await (await call('/v1/learning/sessions',{method:'POST',
   body:{bankId:'physics',requestedCount:2}})).json();
  const base='/v1/learning/sessions/'+s.sessionId;
  const q=(await (await call(base+'/next',{method:'POST'})).json()).question;
  const good=q.responseSpec.options.find(x=>x.label==='Right');
  const answer=await call(base+'/answers',{method:'POST',
   body:{instanceId:q.instanceId,response:good.id}});
  assert.equal(answer.status,200);
  const next=await call(base+'/next',{method:'POST'});
  assert.equal(next.status,429);
  assert.equal(next.headers.get('retry-after'),'30');
  assert.equal((await next.json()).error,'cooldown');
  const bad=await call(base+'/next',{method:'POST',body:{now:999999999}});
  assert.equal(bad.status,400);
  advance(30000);
  const second=await call(base+'/next',{method:'POST'});
  assert.equal(second.status,200);
  assert.equal((await second.json()).progress.issued,2);
 });
});
test('HTTP access checks identity each time, denies cross-user sessions and foreign origins',async()=>{
 await withServer(async({call})=>{
  const s=(await (await call('/v1/learning/sessions',{method:'POST',
   body:{bankId:'physics',requestedCount:1}})).json());
  const base='/v1/learning/sessions/'+s.sessionId;
  assert.equal((await call(base+'/next',{method:'POST',token:null})).status,401);
  assert.equal((await call(base+'/next',{
   method:'POST',token:'bad-long-bearer-token'})).status,401);
  assert.equal((await call(base+'/next',{
   method:'POST',token:'bob-synthetic-test-token'})).status,404);
  assert.equal((await call(base+'/next',{
   method:'POST',headers:{Origin:'https://attacker.example'}})).status,403);
  assert.equal((await call(base+'/next',{method:'POST'})).status,200);
 });
});
test('HTTP test mode withholds per-question results until completion',async()=>{
 await withServer(async({call})=>{
  const s=(await (await call('/v1/learning/sessions',{method:'POST',
   body:{bankId:'physics',requestedCount:1,mode:'test'}})).json());
  const base='/v1/learning/sessions/'+s.sessionId;
  const question=(await (await call(base+'/next',{method:'POST'})).json()).question;
  const option=question.responseSpec.options.find(x=>x.label==='Right');
  const result=await (await call(base+'/answers',{method:'POST',
   body:{instanceId:question.instanceId,response:option.id}})).json();
  assert.equal('feedback' in result,false);
  const summary=await call(base);
  assert.equal(summary.status,200);
  assert.equal((await summary.json()).results.correct,1);
 });
});
test('HTTP rejects oversized or malformed JSON without disclosing input or stack',async()=>{
 await withServer(async({call})=>{
  const big=await call('/v1/learning/sessions',{method:'POST',
   body:{bankId:'physics',requestedCount:1,padding:'x'.repeat(20000)}});
  assert.equal(big.status,413);
  const invalid=await call('/v1/learning/sessions',{method:'POST',
   body:'{"bad":"sensitive bank secret"'});
  assert.equal(invalid.status,400);
  assert.equal(JSON.stringify(await invalid.json()).includes('sensitive'),false);
 });
});
test('HTTP adapter rejects invalid production origin configuration',()=>{
 assert.throws(()=>HttpAdapter.createHttpHandler({
  createSession(){},nextQuestion(){},submitAnswer(){},summary(){}
 },{allowedOrigin:'https://alice.example/path'}),/origin/);
 assert.throws(()=>HttpAdapter.createHttpHandler({
  createSession(){},nextQuestion(){},submitAnswer(){},summary(){}
 },{allowedOrigin:'http://alice.example'}),/origin/);
});

test('HTTP error retry metadata is bounded and limited to 429 responses',async()=>{
 const session='a'.repeat(43),token='alice-synthetic-test-token';
 let current={code:'unauthorized',retryAfterMs:30_000};
 const fake={
  createSession:async()=>({}),nextQuestion:async()=>({}),
  submitAnswer:async()=>({}),
  async summary(){throw Object.assign(Error('private backend detail'),current);}
 };
 const server=http.createServer(HttpAdapter.createHttpHandler(fake));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const root='http://127.0.0.1:'+server.address().port;
 try{
  for(const [code,ms,status,header] of [
   ['unauthorized',30_000,401,null],
   ['session_not_found',30_000,404,null],
   ['service_unavailable',30_000,503,null],
   ['cooldown',30_000,429,'30'],
   ['daily_quota',86_400_000,429,'86400'],
   ['cooldown',86_400_001,429,null],
   ['cooldown',1e308,429,null],
   ['cooldown',2.5,429,null]
  ]){
   current={code,retryAfterMs:ms};
   const response=await fetch(root+'/v1/learning/sessions/'+session,{
    headers:{Authorization:'Bearer '+token}});
   assert.equal(response.status,status,code);
   assert.equal(response.headers.get('retry-after'),header,code);
   const payload=await response.json();
   assert.equal(payload.error,code);
   assert.equal(Object.hasOwn(payload,'retryAfterMs'),header!==null,code);
   assert.equal(JSON.stringify(payload).includes('private backend'),false);
  }
 }finally{
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
 }
});

test('HTTP error serialization never executes injected error getters',async()=>{
 const session='a'.repeat(43),token='alice-synthetic-test-token';
 let current;
 const fake={
  createSession:async()=>({}),nextQuestion:async()=>({}),
  submitAnswer:async()=>({}),
  async summary(){throw current;}
 };
 const server=http.createServer(HttpAdapter.createHttpHandler(fake));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const root='http://127.0.0.1:'+server.address().port;
 try{
  for(const name of ['code','retryAfterMs']){
   let reads=0;
   current=Object.assign(Error('Never disclose backend details'),{
    ...(name==='retryAfterMs'?{code:'cooldown'}:{})
   });
   Object.defineProperty(current,name,{get(){
    reads++;throw Error('untrusted accessor executed');
   }});
   const response=await fetch(root+'/v1/learning/sessions/'+session,{
    headers:{Authorization:'Bearer '+token}});
   assert.equal(response.status,name==='code'?503:429);
   assert.equal(response.headers.get('retry-after'),null);
   const payload=await response.json();
   assert.equal(payload.error,name==='code'?'service_unavailable':'cooldown');
   assert.equal(Object.hasOwn(payload,'retryAfterMs'),false);
   assert.equal(reads,0,'Error getter executed while preparing HTTP response');
  }
  current=Object.assign(Error('Private error'),{code:'cooldown',
   retryAfterMs:30_000});
  const ordinary=await fetch(root+'/v1/learning/sessions/'+session,{
   headers:{Authorization:'Bearer '+token}});
  assert.equal(ordinary.status,429);
  assert.equal(ordinary.headers.get('retry-after'),'30');
  assert.deepEqual(await ordinary.json(),
   {error:'cooldown',retryAfterMs:30_000});
 }finally{
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
 }
});

test('HTTP rejects ambiguous header coercion and mismatched body lengths',async()=>{
 let calls=0;
 const fake={
  async createSession(){calls++;return {status:'started'};},
  async nextQuestion(){calls++;return {}},
  async submitAnswer(){calls++;return {}},
  async summary(){calls++;return {}}
 };
 const handler=HttpAdapter.createHttpHandler(fake);
 const body=Buffer.from('{"bankId":"physics","requestedCount":1}');
 async function probe(headers,method='POST',chunks=[body]){
  const req={method,url:'/v1/learning/sessions',headers,
   async *[Symbol.asyncIterator](){for(const chunk of chunks)yield chunk;}};
  let status,headersSent,payload;
  await handler(req,{
   writeHead(code,received){status=code;headersSent=received;},
   end(text){payload=JSON.parse(text);}
  });
  return {status,payload,headers:headersSent};
 }
 const token='Bearer alice-synthetic-test-token';
 const base={authorization:token,'content-type':'application/json'};
 const object={toString(){throw Error('must not coerce header');}};
 for(const [headers,status,error] of [
  [{...base,authorization:[token]},401,'unauthorized'],
  [{...base,authorization:object},401,'unauthorized'],
  [{...base,'content-type':['application/json']},415,'invalid_content_type'],
  [{...base,'content-type':object},415,'invalid_content_type'],
  [{...base,'content-length':['39']},400,'invalid_content_length'],
  [{...base,'content-length':'invalid'},400,'invalid_content_length'],
  [{...base,'content-length':String(body.length-1)},400,
   'invalid_content_length'],
  [{...base,'content-length':String(body.length+1)},400,
   'invalid_content_length']
 ]){
  const found=await probe(headers);
  assert.equal(found.status,status);
  assert.equal(found.payload.error,error);
  assert.equal(found.headers['Content-Type'],'application/json; charset=utf-8');
 }
 assert.equal(calls,0,'malformed headers reached the private delivery port');
 const good=await probe({...base,'content-length':String(body.length)});
 assert.equal(good.status,200);
 assert.equal(good.payload.status,'started');
 assert.equal(calls,1);
});

test('protected HTTP rejects duplicate and overflowing JSON before dispatch',async()=>{
 await withServer(async({call})=>{
  for(const body of [
   '{"bankId":"physics","bankId":"private","requestedCount":1}',
   '{"bankId":"physics","\\u0062ankId":"private","requestedCount":1}',
   '{"bankId":"physics","requestedCount":1,"nested":{"a":1,"a":2}}',
   '{"bankId":"physics","requestedCount":1e999}',
   '{"bankId":"physics","requestedCount":1,"extra":[-1e999]}'
  ]){
   const response=await call('/v1/learning/sessions',{
    method:'POST',body});
   assert.equal(response.status,400,body);
   assert.deepEqual(await response.json(),{error:'invalid_json'});
  }
  const ordinary=await call('/v1/learning/sessions',{
   method:'POST',body:'{"bankId":"physics","requestedCount":1}'});
  assert.equal(ordinary.status,200);
  assert.equal((await ordinary.json()).progress.requested,1);
 });
});
