'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Assessment,QuestionSession}=require('../index');
const ref={bankId:'synthetic',id:'question-one',revision:1};
const question={ref,skillIds:['reading'],reviewStatus:'draft',
 responseSpec:{kind:'numeric'},assessmentSpec:{kind:'numeric-exact',expected:42}};
const detail=()=>Assessment.fromEvaluator(question,{status:'correct'},
 {id:'fixture',revision:1});
function game(result){return QuestionSession.create({
 present:()=>({prompt:'Read first',skillIds:['reading'],
  responseSpec:{kind:'numeric'}}),
 assess:()=>({status:'incorrect'}),assessDetailed:()=>result
},{mode:'train',refs:[ref]})}
test('review-status getter cannot promote draft to independent success',()=>{
 const result=detail();let reads=0;
 Object.defineProperty(result.evidence,'reviewStatus',{enumerable:true,
  configurable:true,get(){reads++;return 'reviewed';}});
 const session=game(result);
 assert.throws(()=>session.answer(42,{assistance:'none'}),
  /Invalid assessment evidence snapshot/);
 assert.equal(reads,0);
 assert.equal(session.snapshot().answered,0);
});
test('dynamic detailed outcome and evaluation fields cannot fabricate grader success',()=>{
 for(const [where,key,value] of [
  ['root','status','correct'],['evaluation','level','correct']
 ]){
  const result=detail(),source=where==='root'?result:result.evaluation;
  let reads=0;
  Object.defineProperty(source,key,{enumerable:true,configurable:true,
   get(){reads++;return value;}});
  const session=game(result);
  assert.throws(()=>session.answer(42),/Invalid assessment evidence snapshot/);
  assert.equal(reads,0);
  assert.equal(session.snapshot().answered,0);
 }
});
test('ordinary detailed draft evidence does not become qualified learning',()=>{
 const result=detail(),session=game(result);
 assert.equal(session.answer(42,{assistance:'none'}).accepted,true);
 const finished=session.finish();
 const ledger=Assessment.createEvidenceLedger();
 ledger.record(finished.evidence[0]);
 assert.equal(finished.evidence[0].assessment.evidence.reviewStatus,'draft');
 assert.equal(ledger.report({bankId:'synthetic',
  skillId:'reading'}).qualifiedIndependentAttempts,0);
});
test('ordinary reviewed evidence remains eligible without dynamic getters',()=>{
 const reviewed=Assessment.fromEvaluator({...question,reviewStatus:'reviewed'},
  {status:'correct'},{id:'fixture',revision:1});
 const session=game(reviewed);
 assert.equal(session.answer(42,{assistance:'none'}).accepted,true);
 const ledger=Assessment.createEvidenceLedger();
 ledger.record(session.finish().evidence[0]);
 assert.equal(ledger.report({bankId:'synthetic',
  skillId:'reading'}).qualifiedIndependentAttempts,1);
});
