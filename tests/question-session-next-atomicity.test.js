'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {QuestionSession}=require('../index');
const ref=id=>({bankId:'synthetic',id,revision:1});
function round(){
 const first={prompt:'First question',skillIds:['reading'],
  responseSpec:{kind:'numeric'}};
 const second={prompt:'',skillIds:['reading'],
  responseSpec:{kind:'numeric'}};
 let grading=0;
 const registry={
  present:r=>r.id==='one'?first:second,
  assess:()=>{grading++;return {status:'correct'};}
 };
 return {session:QuestionSession.create(registry,{
  mode:'test',refs:[ref('one'),ref('two')]
 }),second,graded:()=>grading};
}
test('invalid next question cannot consume an already graded session step',()=>{
 const f=round();
 assert.deepEqual(f.session.answer(42),{accepted:true,feedback:null});
 assert.throws(()=>f.session.next(),/Invalid question presentation/);
 assert.equal(f.session.snapshot().index,0,
  'failed navigation must not advance the session');
 assert.equal(f.session.snapshot().answered,1);
 assert.equal(f.graded(),1);
 assert.equal(f.session.current().question.ref.id,'one');
 assert.throws(()=>f.session.answer(42),/already answered/);
});
test('failed navigation may retry safely after the private projection is repaired',()=>{
 const f=round();f.session.answer(42);
 assert.throws(()=>f.session.next(),/Invalid question presentation/);
 f.second.prompt='Second question';
 const next=f.session.next();
 assert.equal(next.question.ref.id,'two');
 assert.equal(next.index,1);
 assert.equal(next.answered,false);
 assert.equal(f.session.answer(42).accepted,true);
 assert.equal(f.session.next(),null);
 const done=f.session.finish();
 assert.equal(done.answered,2);
 assert.equal(done.correct,2);
 assert.equal(f.graded(),2);
});
test('ordinary completed one-step sessions still finish unchanged',()=>{
 const registry={present:()=>({
  prompt:'One',skillIds:['reading'],responseSpec:{kind:'numeric'}
 }),assess:()=>({status:'correct'})};
 const session=QuestionSession.create(registry,{mode:'train',refs:[ref('one')]});
 session.answer(42);
 assert.equal(session.next(),null);
 assert.equal(session.finish().correct,1);
});
