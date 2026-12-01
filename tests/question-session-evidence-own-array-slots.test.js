'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Assessment,QuestionSession}=require('../index');
const ref={bankId:'synthetic',id:'question-one',revision:1};
const question={ref,responseSpec:{kind:'numeric'},
 assessmentSpec:{kind:'numeric-exact',expected:42},
 skillIds:['reading'],reviewStatus:'draft'};
const result=()=>Assessment.fromEvaluator(question,{status:'correct'},
 {id:'fixture',revision:1});
function game(details){
 return QuestionSession.create({
  present:()=>({prompt:'Read first',skillIds:['reading'],
   responseSpec:{kind:'numeric'}}),
  assess:()=>({status:'incorrect'}),assessDetailed:()=>details
 },{mode:'train',refs:[ref]});
}
test('assessor cannot fabricate assessed skills through an array index getter',()=>{
 const detail=result(),original=detail.evidence.skillIds;let reads=0;
 Object.defineProperty(original,0,{configurable:true,get(){
  reads++;return 'fabricated-mastery';
 }});
 const session=game(detail);
 assert.throws(()=>session.answer(42),/Invalid assessment evidence snapshot/);
 assert.equal(reads,0);
 assert.equal(session.snapshot().answered,0);
});
test('getter-backed criterion positions cannot generate apparent reviewed evidence',()=>{
 const detail=result(),criteria=[{id:'criterion-one',level:'correct'}];
 detail.evaluation.criteria=criteria;
 let reads=0;
 Object.defineProperty(criteria,0,{configurable:true,get(){
  reads++;return {id:'criterion-one',level:'correct'};
 }});
 const session=game(detail);
 assert.throws(()=>session.answer(42),/Invalid assessment evidence snapshot/);
 assert.equal(reads,0);
 assert.equal(session.snapshot().answered,0);
});
test('ordinary detailed skill evidence stays captured and distinct from later mutations',()=>{
 const detail=result(),session=game(detail);
 assert.equal(session.answer(42).accepted,true);
 detail.evidence.skillIds[0]='fabricated-mastery';
 const ended=session.finish();
 assert.deepEqual(ended.assessments[0].evidence.skillIds,['reading']);
 assert.equal(ended.assessmentSummary.missingDetailed,0);
});
