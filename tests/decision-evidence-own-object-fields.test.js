'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Assessment:A,Decisions:D}=require('../index');
const focus={bankId:'synthetic',skillId:'reading'};
function entry(status='draft'){
 const ref={bankId:'synthetic',id:'question-one',revision:1};
 const assessed=A.fromEvaluator({ref,skillIds:['reading'],reviewStatus:status,
  responseSpec:{kind:'numeric'},assessmentSpec:{kind:'numeric-exact',expected:42}},
  {status:'correct'},{id:'fixture',revision:1});
 return A.createEvidenceLedger().record({attemptId:'attempt-one',instanceId:'instance-one',
  mode:'train',assistance:'none',assessment:assessed});
}
test('evidence reviewStatus getter cannot promote an unreviewed attempt',()=>{
 const row=entry();let reads=0;
 Object.defineProperty(row,'reviewStatus',{enumerable:true,get(){
  reads++;return 'reviewed';
 }});
 assert.throws(()=>D.evidenceView({entries:[row],focus}),/Invalid learning evidence/);
 assert.equal(reads,0);
});
test('dynamic nested evidence evaluation fields cannot fabricate a success',()=>{
 const row=entry();let reads=0;
 Object.defineProperty(row.evaluation,'level',{enumerable:true,get(){
  reads++;return 'correct';
 }});
 assert.throws(()=>D.evidenceView({entries:[row],focus}),/Invalid learning evidence/);
 assert.equal(reads,0);
});
test('physical draft evidence stays unqualified',()=>{
 const observed=D.evidenceView({entries:[entry()],focus});
 assert.equal(observed.qualifiedIndependentAttempts,0);
 assert.equal(observed.unreviewedObservations,1);
});
test('physical reviewed evidence still qualifies one independent attempt',()=>{
 const observed=D.evidenceView({entries:[entry('reviewed')],focus});
 assert.equal(observed.qualifiedIndependentAttempts,1);
});
