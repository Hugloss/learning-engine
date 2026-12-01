'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Assessment:A}=require('../index');
const ref={bankId:'synthetic',id:'question-one',revision:1};
const question=status=>({ref,skillIds:['reading'],reviewStatus:status,
 responseSpec:{kind:'numeric'},assessmentSpec:{kind:'numeric-exact',expected:42}});
const grade=status=>A.fromEvaluator(question(status),{status:'correct'},
 {id:'fixture',revision:1});
function record(assessment){
 const ledger=A.createEvidenceLedger();
 ledger.record({attemptId:'attempt-one',instanceId:'instance-one',
  mode:'train',assistance:'none',assessment});
 return ledger;
}
test('ledger rejects dynamic reviewStatus without promoting draft evidence',()=>{
 const detail=grade('draft');let reads=0;
 Object.defineProperty(detail.evidence,'reviewStatus',{enumerable:true,get(){
  reads++;return 'reviewed';
 }});
 assert.throws(()=>record(detail),/Invalid assessment evidence snapshot/);
 assert.equal(reads,0);
});
test('ledger refuses getter-backed assessment outcome before counting results',()=>{
 const detail=grade('draft');let reads=0;
 Object.defineProperty(detail,'status',{enumerable:true,get(){
  reads++;return 'correct';
 }});
 assert.throws(()=>record(detail),/Invalid assessment evidence snapshot/);
 assert.equal(reads,0);
});
test('actual reviewed assessment qualifies while a draft does not',()=>{
 const draft=record(grade('draft'));
 assert.equal(draft.report({bankId:'synthetic',skillId:'reading'})
  .qualifiedIndependentAttempts,0);
 const reviewed=record(grade('reviewed'));
 assert.equal(reviewed.report({bankId:'synthetic',skillId:'reading'})
  .qualifiedIndependentAttempts,1);
});
