'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {create}=require('../src/question-session');
const ref=id=>({bankId:'synthetic',id,revision:1});
function registry(onPresent=()=>{}){
 return {
  present:r=>{
   onPresent(r);
   return {prompt:'Read this question',skillIds:['skill-one'],
    responseSpec:{kind:'numeric'}};
  },
  assess:()=>({status:'correct'})
 };
}
test('session refuses changing question reference getters before presenting content',()=>{
 let called=0,presented=0;
 const dynamic=ref('question-one');
 Object.defineProperty(dynamic,'id',{enumerable:true,
  get(){called++;return called%2?'question-one':'question-two';}});
 assert.throws(()=>create(registry(()=>presented++),{
  mode:'train',refs:[dynamic]
 }),/Invalid question reference/);
 assert.equal(called,0);
 assert.equal(presented,0);
});
test('session rejects dynamic slots without invoking plan getters',()=>{
 let reads=0;
 const plan=[ref('question-one')];
 Object.defineProperty(plan,0,{enumerable:true,
  get(){reads++;return ref('question-two');}});
 assert.throws(()=>create(registry(),{
  mode:'train',refs:plan
 }),/Invalid round size/);
 assert.equal(reads,0);
});
test('presenter mutations cannot rewrite recorded canonical question identity',()=>{
 const original=ref('question-one');
 let shown=null;
 const session=create(registry(r=>{shown=r.id;r.id='question-two';}),{
  mode:'train',refs:[original]
 });
 original.id='question-three';
 assert.equal(shown,'question-one');
 assert.equal(session.current().question.ref.id,'question-one');
 assert.equal(session.snapshot().refs[0].id,'question-one');
 const result=session.answer('42');
 assert.equal(result.accepted,true);
 assert.equal(session.finish().outcomes[0].ref.id,'question-one');
});
test('test mode still rejects duplicate canonical questions across revisions',()=>{
 assert.throws(()=>create(registry(),{mode:'test',refs:[
  ref('question-one'),{...ref('question-one'),revision:2}
 ]}),/Duplicate test question reference/);
});
