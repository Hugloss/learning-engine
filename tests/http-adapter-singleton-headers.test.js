'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHttpHandler}=require('../src/http-adapter-v1');

const data=Buffer.from('{"bankId":"synthetic","requestedCount":1}');
const bearer='Bearer alice-synthetic-test-token';
function makeProbe({allowedOrigin=null}={}){
 let dispatched=0;
 const delivery={
  async createSession(){dispatched++;return {status:'started'};},
  async nextQuestion(){dispatched++;return {};},
  async submitAnswer(){dispatched++;return {};},
  async summary(){dispatched++;return {};}
 };
 const handler=createHttpHandler(delivery,{allowedOrigin});
 async function request(extraHeaders={},rawHeaders){
  const headers={authorization:bearer,
   'content-type':'application/json',...extraHeaders};
  const req={method:'POST',url:'/v1/learning/sessions',headers,
   ...(rawHeaders===undefined?{}:{rawHeaders}),
   async *[Symbol.asyncIterator](){yield data;}};
  let code=0,payload;
  await handler(req,{
   writeHead(status){code=status;},
   end(text){payload=JSON.parse(text);}
  });
  return {code,payload};
 }
 const standard=['Host','127.0.0.1','Authorization',bearer,
  'Content-Type','application/json'];
 return {request,standard,count:()=>dispatched};
}

test('rejects repeated raw singleton headers before calling private delivery',async()=>{
 const {request,standard,count}=makeProbe();
 for(const [name,value] of [
  ['Authorization','Bearer attacker-synthetic-token'],
  ['Host','evil.example'],['Content-Type','text/plain'],
  ['Origin','https://foreign.example'],['Content-Length','99'],
  ['Transfer-Encoding','chunked']
 ]){
  const raw=[...standard,name,value,name,value];
  const result=await request({},raw);
  assert.equal(result.code,400,name);
  assert.deepEqual(result.payload,{error:'invalid_headers'},name);
 }
 assert.equal(count(),0,'Ambiguous input reached private delivery');
});

test('rejects corrupt raw-header pair inventories',async()=>{
 const {request,standard,count}=makeProbe();
 for(const raw of [[],['Host'],[...standard,42,'value'],
  [...standard,'Origin',{}],null]){
  const result=await request({},raw);
  assert.equal(result.code,400);
  assert.deepEqual(result.payload,{error:'invalid_headers'});
 }
 assert.equal(count(),0);
});

test('preserves ordinary requests and direct mock ports without rawHeaders',async()=>{
 const {request,standard,count}=makeProbe();
 assert.equal((await request({},standard)).code,200);
 assert.equal((await request()).code,200);
 assert.equal(count(),2);
});

test('rejects an explicitly empty Origin and accepts the configured origin',async()=>{
 const {request,standard,count}=makeProbe({
  allowedOrigin:'https://learning.example'
 });
 const empty=await request({origin:''},[...standard,'Origin','']);
 assert.equal(empty.code,403);
 assert.deepEqual(empty.payload,{error:'origin_not_allowed'});
 const admitted=await request({origin:'https://learning.example'},
  [...standard,'Origin','https://learning.example']);
 assert.equal(admitted.code,200);
 assert.equal(count(),1);
});
