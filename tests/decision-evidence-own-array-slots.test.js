'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Assessment:A,Decisions:D}=require('../index');
const focus={bankId:'synthetic',skillId:'reading'};
function savedEvidence(){
 const ref={bankId:'synthetic',id:'question-one',revision:1};
 const assessed=A.fromEvaluator({ref,responseSpec:{kind:'numeric'},
  assessmentSpec:{kind:'numeric-exact',expected:42},
  skillIds:['reading'],reviewStatus:'draft'},
  {status:'correct'},{id:'fixture',revision:1});
 return A.createEvidenceLedger().record({
  attemptId:'attempt-one',instanceId:'instance-one',
  mode:'train',assistance:'none',assessment:assessed
 });
}
test('evidence-entry array getters cannot promote draft to reviewed success',()=>{
 const draft=savedEvidence();const entries=[draft];let reads=0;
 Object.defineProperty(entries,0,{configurable:true,get(){
  reads++;return {...draft,reviewStatus:'reviewed'};
 }});
 assert.throws(()=>D.evidenceView({entries,focus}),
  /Invalid learning evidence/);
 assert.equal(reads,0);
});
test('nested evidence skill-array index getters never execute',()=>{
 const draft=savedEvidence();let reads=0;
 Object.defineProperty(draft.skillIds,0,{configurable:true,get(){
  reads++;return 'unrelated-mastery';
 }});
 assert.throws(()=>D.evidenceView({entries:[draft],focus}),
  /Invalid learning evidence/);
 assert.equal(reads,0);
});
test('legitimate physical draft evidence remains unqualified despite forged iterator',()=>{
 const draft=savedEvidence(),entries=[draft];let reads=0;
 entries[Symbol.iterator]=function*(){
  reads++;yield {...draft,reviewStatus:'reviewed'};
 };
 const result=D.evidenceView({entries,focus});
 assert.equal(result.qualifiedIndependentAttempts,0);
 assert.equal(result.unreviewedObservations,1);
 assert.equal(reads,0);
});
