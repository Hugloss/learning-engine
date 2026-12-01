'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {ProtectedDelivery}=require('../index');
const bank={
 async plan({bankId}){return [{bankId,id:'question-one',revision:1}]},
 async present(){throw Error('not needed')},
 async grade(){throw Error('not needed')}
};
function fixture(identity){
 let transactions=0;
 const store={capabilities:{atomicAccountTransactions:true,
  durableAcrossRestarts:true,sharedAcrossWorkers:true},
  transact:async(_key,run)=>{
   transactions++;
   return run({lastClockAt:null,lastRevealAt:null,starts:[],reveals:[],sessions:[]});
  }};
 const gate=ProtectedDelivery.createProtectedDelivery({
  bank,store,now:()=>1_000_000,authenticate:async()=>identity
 });
 const start=()=>gate.createSession({context:{},
  bankId:'physics',requestedCount:1});
 return {start,transactions:()=>transactions};
}
test('malformed tenant and subject identities never enter transaction store',async()=>{
 for(const bad of ['bad-\uD800','bad-\uDC00']){
  for(const field of ['tenantId','subjectId']){
   const identity={tenantId:'school',subjectId:'learner',[field]:bad};
   const f=fixture(identity);
   await assert.rejects(f.start(),error=>error.code==='unauthorized');
   assert.equal(f.transactions(),0);
  }
 }
});
test('oversized protected principals fail before string trimming',async()=>{
 const original=String.prototype.trim;
 let badTrims=0;
 String.prototype.trim=function(){
  if(this.length>128){badTrims++;throw Error('oversized trim called');}
  return original.call(this);
 };
 try{
  for(const field of ['tenantId','subjectId']){
   const f=fixture({tenantId:'school',subjectId:'learner',
    [field]:'x'.repeat(129)});
   await assert.rejects(f.start(),error=>error.code==='unauthorized');
   assert.equal(f.transactions(),0);
  }
  assert.equal(badTrims,0);
 }finally{String.prototype.trim=original;}
});
test('ordinary Swedish and valid emoji identity strings remain admissible',async()=>{
 const f=fixture({tenantId:'skola-åäö',subjectId:'barn-🦊'});
 assert.equal((await f.start()).status,'started');
 assert.equal(f.transactions(),1);
});
