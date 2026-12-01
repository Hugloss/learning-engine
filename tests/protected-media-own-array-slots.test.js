'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {ProtectedDelivery}=require('../index');
const context={};
const image=(token,alt='Synthetic image')=>({
 id:'private-image',type:'image',
 url:'/api/learning/media/'+token.repeat(32),alt
});
async function fixture(media){
 const gate=ProtectedDelivery.createProtectedDelivery({
  authenticate:async()=>({tenantId:'school',subjectId:'learner'}),
  bank:{
   plan:async()=>[{bankId:'physics',id:'question-one',revision:1}],
   present:async()=>({prompt:'Count the pictured items.',
    responseSpec:{kind:'numeric'},media}),
   grade:async()=>({status:'correct'})
  },
  store:ProtectedDelivery.createInMemoryStore(),
  now:()=>1_000_000,allowInMemoryForTests:true
 });
 const session=await gate.createSession({context,bankId:'physics',requestedCount:1});
 return ()=>gate.nextQuestion({context,sessionId:session.sessionId});
}
test('getter-backed private media slots are rejected before question release',async()=>{
 const media=[image('a')];let reads=0;
 Object.defineProperty(media,0,{configurable:true,get(){
  reads++;return image('b','INJECTED IMAGE');
 }});
 const issue=await fixture(media);
 await assert.rejects(issue(),e=>e.code==='unsafe_public_projection');
 assert.equal(reads,0);
 Object.defineProperty(media,0,{configurable:true,writable:true,value:image('a')});
 const retry=await issue();
 assert.equal(retry.status,'question');
 assert.deepEqual(retry.question.media,[{
  id:'image-1',type:'image',url:image('a').url,alt:image('a').alt
 }]);
});
test('physical media arrays ignore private custom iterators and map overrides',async()=>{
 const media=[image('a')];let iterated=0,mapped=0;
 media[Symbol.iterator]=function*(){
  iterated++;yield image('b','INJECTED IMAGE');
 };
 media.map=()=>{mapped++;return [image('b','INJECTED IMAGE')];};
 const issue=await fixture(media);
 const result=await issue();
 assert.equal(result.status,'question');
 assert.equal(result.question.media[0].url,image('a').url);
 assert.equal(iterated,0);
 assert.equal(mapped,0);
});
