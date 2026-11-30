'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Assessment}=require('../index');
test('standalone package can load its own canonical assessment contract',()=>{
 assert.equal(Assessment.SCHEMA_VERSION,'learning-assessment.v1');
});
test('a typed evidence observation preserves coarse metadata but never raw responses',()=>{
 const question={ref:{bankId:'physics',id:'q-wave',revision:1},
  responseSpec:{kind:'numeric'},assessmentSpec:{kind:'numeric-exact',expected:42},
  skillIds:['wave-speed'],reviewStatus:'reviewed'};
 const result=Assessment.fromEvaluator(question,{status:'correct'},{id:'numeric',revision:1});
 const ledger=Assessment.createEvidenceLedger();
 const entry=ledger.record({attemptId:'s:1',instanceId:'s:1',mode:'train',
  assistance:'none',assessment:result,difficultyBand:'foundational',
  activityKind:'numeric',observedDay:20000,rawAnswer:'never persist me'});
 assert.equal(entry.difficultyBand,'foundational');
 assert.equal(entry.observedDay,20000);
 assert.equal(JSON.stringify(entry).includes('never persist'),false);
 assert.throws(()=>ledger.record({attemptId:'s:1',instanceId:'s:1',
  mode:'train',assessment:result}),/Duplicate/);
 assert.throws(()=>ledger.record({attemptId:'s:2',instanceId:'s:2',
  mode:'train',assessment:result,difficultyBand:'raw text?'}),/difficulty/);
});

test('rubric evidence cannot exceed the authored 32-criterion limit',()=>{
 const q={ref:{bankId:'physics',id:'q-criterion',revision:1},
  responseSpec:{kind:'numeric'},assessmentSpec:{kind:'numeric-exact',expected:42},
  skillIds:['wave-speed'],reviewStatus:'reviewed'};
 const result=Assessment.fromEvaluator(q,{status:'correct'},{id:'numeric',revision:1});
 result.rubricRef={id:'skills',revision:1};
 result.evaluation.criteria=Array.from({length:33},(_,i)=>({
  id:'criterion-'+i,level:'correct'
 }));
 assert.throws(()=>Assessment.validateResult(result),
  /Invalid or duplicate assessment evidence criteria/);
 result.evaluation.criteria.pop();
 assert.doesNotThrow(()=>Assessment.validateResult(result));
});


test('the evidence ledger refuses to report the same instance as two independent attempts',()=>{
 const question={ref:{bankId:'physics',id:'q-repeat',revision:1},
  responseSpec:{kind:'numeric'},assessmentSpec:{kind:'numeric-exact',expected:42},
  skillIds:['wave-speed'],reviewStatus:'reviewed'};
 const result=Assessment.fromEvaluator(question,{status:'correct'},{id:'numeric',revision:1});
 const record=(ledger,attemptId,assistance)=>ledger.record({
  attemptId,instanceId:'instance-one',mode:'train',assistance,assessment:result
 });
 const invalid=Assessment.createEvidenceLedger();
 record(invalid,'attempt-one','none');
 assert.throws(()=>record(invalid,'attempt-two','none'),
  /Duplicate independently qualified question instance/);
 assert.equal(invalid.entries().length,1,'rejected replay must not poison the ledger');
 assert.equal(invalid.report({bankId:'physics',skillId:'wave-speed'}).qualifiedIndependentAttempts,1);
 const legitimate=Assessment.createEvidenceLedger();
 record(legitimate,'attempt-one','none');
 record(legitimate,'attempt-two','retry');
 const report=legitimate.report({bankId:'physics',skillId:'wave-speed'});
 assert.equal(report.total,2);
 assert.equal(report.qualifiedIndependentAttempts,1);
});


test('same instance may be retried with assistance but not recorded as another independent result',()=>{
 const q={ref:{bankId:'physics',id:'q-lesson',revision:1},
  responseSpec:{kind:'numeric'},assessmentSpec:{kind:'numeric-exact',expected:42},
  skillIds:['multiplication'],reviewStatus:'reviewed'};
 const assessment=Assessment.fromEvaluator(q,{status:'correct'},
  {id:'numeric',revision:1});
 const ledger=Assessment.createEvidenceLedger();
 for(const [attemptId,assistance] of [
  ['attempt-first','none'],['attempt-hint','hint'],['attempt-retry','retry']
 ])ledger.record({attemptId,instanceId:'same-instance',mode:'train',
  assistance,assessment});
 assert.equal(ledger.report({bankId:'physics'}).qualifiedIndependentAttempts,1);
 assert.throws(()=>ledger.record({attemptId:'attempt-second',instanceId:'same-instance',
  mode:'train',assistance:'none',assessment}),/Duplicate independently qualified/);
 assert.deepEqual(ledger.entries().map(item=>item.attemptId),
  ['attempt-first','attempt-hint','attempt-retry']);
});

test('an assisted first attempt cannot later masquerade as independent',()=>{
 const question={ref:{bankId:'physics',id:'q-assist',revision:1},
  responseSpec:{kind:'numeric'},assessmentSpec:{kind:'numeric-exact',expected:42},
  skillIds:['wave-speed'],reviewStatus:'reviewed'};
 const grade=Assessment.fromEvaluator(question,{status:'correct'},
  {id:'numeric',revision:1});
 const ledger=Assessment.createEvidenceLedger();
 ledger.record({attemptId:'hint-first',instanceId:'one-issue',mode:'train',
  assistance:'hint',assessment:grade});
 assert.throws(()=>ledger.record({attemptId:'none-second',instanceId:'one-issue',
  mode:'train',assistance:'none',assessment:grade}),
  /Duplicate independently qualified question instance/);
 assert.equal(ledger.report({bankId:'physics'}).qualifiedIndependentAttempts,0);
 assert.equal(ledger.entries().length,1);
});

test('attempt and instance IDs reject hidden Unicode before evidence storage',()=>{
 const q={ref:{bankId:'physics',id:'q-text',revision:1},
  responseSpec:{kind:'numeric'},assessmentSpec:{kind:'numeric-exact',expected:42},
  skillIds:['wave-speed'],reviewStatus:'reviewed'};
 const result=Assessment.fromEvaluator(q,{status:'correct'},
  {id:'numeric',revision:1});
 const store=Assessment.createEvidenceLedger();
 for(const invalid of [' \t ','attempt\u202e','attempt\u200djoiner',
  'attempt\u0085','attempt\u00ad','attempt\u2066',' attempt','attempt ']){
  assert.throws(()=>store.record({attemptId:invalid,instanceId:'one',
   mode:'train',assessment:result}),/Invalid evidence identity/);
  assert.throws(()=>store.record({attemptId:'safe-'+store.entries().length,
   instanceId:invalid,mode:'train',assessment:result}),
   /Invalid evidence identity/);
  assert.equal(store.entries().length,0);
 }
 const accepted=store.record({attemptId:'attempt:ö-one',instanceId:'session:ö',
  mode:'train',assessment:result});
 assert.equal(accepted.attemptId,'attempt:ö-one');
});
