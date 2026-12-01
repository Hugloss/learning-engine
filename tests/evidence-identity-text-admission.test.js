'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Assessment:A,Decisions:D}=require('../index');
const question={ref:{bankId:'synthetic',id:'question-one',revision:1},
 responseSpec:{kind:'numeric'},assessmentSpec:{kind:'numeric-exact',expected:42},
 skillIds:['reading'],reviewStatus:'reviewed'};
function makeAssessment(){
 return A.fromEvaluator(question,{status:'correct'},
  {id:'fixture',revision:1,source:'deterministic'});
}
function newAttempt(id,instance='instance-one'){
 return {attemptId:id,instanceId:instance,mode:'test',
  assistance:'none',assessment:makeAssessment()};
}
const request=id=>({entries:[],
 focus:{bankId:'synthetic',skillId:'reading'},snapshotId:id});
test('malformed UTF-16 attempt and instance identities cannot enter the ledger',()=>{
 for(const bad of ['bad-\uD800','bad-\uDC00']){
  assert.throws(()=>A.createEvidenceLedger().record(newAttempt(bad)),
   /Invalid evidence identity/);
  assert.throws(()=>A.createEvidenceLedger().record(newAttempt('attempt-one',bad)),
   /Invalid evidence identity/);
 }
 const ledger=A.createEvidenceLedger();
 assert.equal(ledger.record(newAttempt('försök:ett')).attemptId,'försök:ett');
});
test('malformed UTF-16 evidence and snapshot IDs cannot reach decision policy',async()=>{
 for(const bad of ['bad-\uD800','bad-\uDC00']){
  const ledger=A.createEvidenceLedger();ledger.record(newAttempt('attempt-one'));
  const forged=ledger.entries();forged[0].attemptId=bad;
  assert.throws(()=>D.evidenceView({entries:forged,
   focus:{bankId:'synthetic',skillId:'reading'}}),/Invalid learning evidence/);
  await assert.rejects(()=>D.createCoordinator().recommend(request(bad)),
   /Invalid snapshot identity/);
 }
 assert.equal((await D.createCoordinator().recommend(request('snapshot-ok')))
  .reasonCode,'policy_unavailable');
});
test('oversized ledger and recommendation keys fail before trimming',async()=>{
 const original=String.prototype.trim;
 let oversizedTrims=0;
 String.prototype.trim=function(){
  if(this.length>160){oversizedTrims++;throw Error('Oversized trim was called');}
  return original.call(this);
 };
 try{
  assert.throws(()=>A.createEvidenceLedger().record(
   newAttempt('x'.repeat(161))),/Invalid evidence identity/);
  const ledger=A.createEvidenceLedger();
  ledger.record(newAttempt('attempt-one'));
  const forged=ledger.entries();forged[0].attemptId='x'.repeat(161);
  assert.throws(()=>D.evidenceView({entries:forged,
   focus:{bankId:'synthetic',skillId:'reading'}}),/Invalid learning evidence/);
  await assert.rejects(()=>D.createCoordinator().recommend(
   request('x'.repeat(129))),/Invalid snapshot identity/);
  assert.equal(oversizedTrims,0);
 }finally{String.prototype.trim=original;}
});
