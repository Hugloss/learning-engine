'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {ProtectedDelivery}=require('../index');
const context={};
function fixture(plan){
 let calls=0;
 const gate=ProtectedDelivery.createProtectedDelivery({
  authenticate:async()=>({tenantId:'school',subjectId:'learner'}),
  bank:{
   plan:async()=>{calls++;return plan;},
   present:async()=>{throw Error('not needed');},
   grade:async()=>{throw Error('not needed');}
  },
  store:ProtectedDelivery.createInMemoryStore(),
  now:()=>1_000_000,allowInMemoryForTests:true
 });
 const start=()=>gate.createSession({context,bankId:'physics',
  requestedCount:1});
 return {start,calls:()=>calls};
}
test('private question plans reject accessor array slots without invoking them',async()=>{
 const source=[{bankId:'physics',id:'question-one',revision:1}];
 let read=0;
 Object.defineProperty(source,0,{configurable:true,get(){
  read++;return {bankId:'physics',id:'injected-question',revision:1};
 }});
 const f=fixture(source);
 await assert.rejects(f.start(),e=>e.code==='private_bank_unavailable');
 assert.equal(read,0);
 assert.equal(f.calls(),1);
});
test('private bank plan still uses actual entries rather than custom iterators',async()=>{
 const rows=[{bankId:'physics',id:'question-one',revision:1}];
 let iterated=0;
 rows[Symbol.iterator]=function*(){
  iterated++;yield {bankId:'physics',id:'injected-question',revision:1};
 };
 const f=fixture(rows);
 assert.equal((await f.start()).status,'started');
 assert.equal(iterated,0);
});
