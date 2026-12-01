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


test('ledger capacity is bounded before recording and preserves prior evidence',()=>{
 const q={ref:{bankId:'physics',id:'q-limit',revision:1},
  responseSpec:{kind:'numeric'},assessmentSpec:{kind:'numeric-exact',expected:42},
  skillIds:['arithmetic'],reviewStatus:'reviewed'};
 const grade=Assessment.fromEvaluator(q,{status:'correct'},
  {id:'numeric',revision:1});
 const ledger=Assessment.createEvidenceLedger({maxAttempts:2});
 for(let i=0;i<2;i++)ledger.record({attemptId:'trial-'+i,
  instanceId:'instance-'+i,mode:'train',assistance:'none',assessment:grade});
 assert.equal(ledger.report({bankId:'physics'}).qualifiedIndependentAttempts,2);
 assert.throws(()=>ledger.record({attemptId:'trial-2',
  instanceId:'instance-2',mode:'train',assessment:grade}),
  /Evidence ledger capacity exceeded/);
 assert.equal(ledger.entries().length,2);
 assert.equal(ledger.report({bankId:'physics'}).qualifiedIndependentAttempts,2);
});
test('evidence capacity configuration stays inside decision-view limits',()=>{
 for(const bad of [0,-1,1.2,20001,Number.MAX_SAFE_INTEGER,'10']){
  assert.throws(()=>Assessment.createEvidenceLedger({maxAttempts:bad}),
   /Invalid evidence ledger limits/);
 }
 assert.throws(()=>Assessment.createEvidenceLedger({unbounded:true}),
  /Invalid evidence ledger limits/);
 assert.doesNotThrow(()=>Assessment.createEvidenceLedger());
 assert.doesNotThrow(()=>Assessment.createEvidenceLedger({maxAttempts:20000}));
});


test('assessment results reject sparse criteria and skill evidence',()=>{
 const q={ref:{bankId:'physics',id:'sparse-evidence',revision:1},
  responseSpec:{kind:'numeric'},assessmentSpec:{kind:'numeric-exact',expected:42},
  skillIds:['arithmetic'],reviewStatus:'reviewed'};
 const result=Assessment.fromEvaluator(q,{status:'correct'},
  {id:'numeric',revision:1});
 const rubric={...result,rubricRef:{id:'rubric',revision:1},
  evaluation:{...result.evaluation,criteria:[,{id:'criterion',level:'correct'}]}};
 assert.throws(()=>Assessment.validateResult(rubric),
  /Invalid or duplicate assessment evidence criteria/);
 const sparseSkills={...result,evidence:{...result.evidence,skillIds:new Array(1)}};
 assert.throws(()=>Assessment.validateResult(sparseSkills),
  /Incomplete assessment provenance/);
 const manySkills={...result,evidence:{...result.evidence,
  skillIds:Array.from({length:65},(_,i)=>'skill-'+i)}};
 assert.throws(()=>Assessment.validateResult(manySkills),
  /Incomplete assessment provenance/);
 assert.doesNotThrow(()=>Assessment.validateResult(result));
});


test('assessment contracts reject answer-bearing or noncanonical question references',()=>{
 const base={bankId:'physics',id:'q-synthetic',revision:1};
 const q={ref:base,responseSpec:{kind:'numeric'},
  assessmentSpec:{kind:'numeric-exact',expected:42},
  skillIds:['arithmetic'],reviewStatus:'reviewed'};
 const grade=Assessment.fromEvaluator(q,{status:'correct'},
  {id:'numeric',revision:1});
 assert.deepEqual(grade.questionRef,base);
 for(const bad of [
  {...base,correctOptionId:'secret'},
  {...base,privateBankPayload:'secret'},
  {bankId:'physics',id:'q-synthetic'}
 ]){
  assert.throws(()=>Assessment.fromEvaluator({...q,ref:bad},
   {status:'correct'},{id:'numeric',revision:1}),
   /Invalid assessment question reference/);
 }
 const tampered={...grade,questionRef:{
  ...grade.questionRef,privateAnswer:'secret'
 }};
 assert.throws(()=>Assessment.validateResult(tampered),
  /Invalid assessment result reference/);
});


test('validated assessments refuse hidden evaluator and provenance metadata',()=>{
 const q={ref:{bankId:'physics',id:'q-secret',revision:1},
  responseSpec:{kind:'numeric'},assessmentSpec:{kind:'numeric-exact',expected:42},
  skillIds:['arithmetic'],reviewStatus:'reviewed'};
 const grade=Assessment.fromEvaluator(q,{status:'correct'},
  {id:'numeric',revision:1});
 for(const tampered of [
  {...grade,privateAnswer:'should-not-serialize'},
  {...grade,evidence:{...grade.evidence,rawAnswer:'should-not-serialize'}},
  {...grade,evaluation:{...grade.evaluation,privateRubric:'should-not-serialize'}},
  {...grade,assessmentRef:{...grade.assessmentRef,privateSecret:'should-not-serialize'}},
  {...grade,evaluator:{...grade.evaluator,privateKey:'should-not-serialize'}}
 ]){
  assert.throws(()=>Assessment.validateResult(tampered),
   /Invalid assessment|Incomplete assessment provenance/);
 }
 assert.doesNotThrow(()=>Assessment.validateResult(grade));
});

test('evidence ledger validates the same assessor snapshot that it persists',()=>{
 const question={ref:{bankId:'physics',id:'q-snapshot',revision:1},
  responseSpec:{kind:'numeric'},assessmentSpec:{kind:'numeric-exact',expected:42},
  skillIds:['wave-speed'],reviewStatus:'draft'};
 const assessment=Assessment.fromEvaluator(question,{status:'correct'},
  {id:'numeric',revision:1});
 let reads=0;
 Object.defineProperty(assessment.evidence,'reviewStatus',{enumerable:true,
  get:()=>++reads<=3?'draft':'reviewed'});
 const ledger=Assessment.createEvidenceLedger();
 const entry=ledger.record({attemptId:'one',instanceId:'one',
  mode:'train',assistance:'none',assessment});
 assert.equal(entry.reviewStatus,'draft');
 assert.equal(ledger.report({bankId:'physics'}).qualifiedIndependentAttempts,0,
  'draft observation must not silently become reviewed evidence');
 assert.equal(ledger.entries()[0].reviewStatus,'draft');
});

test('untrusted assessment toJSON cannot promote a draft to independent evidence',()=>{
 const q={ref:{bankId:'physics',id:'q-draft',revision:1},
  responseSpec:{kind:'numeric'},assessmentSpec:{kind:'numeric-exact',expected:42},
  skillIds:['arithmetic'],reviewStatus:'draft'};
 const assessment=Assessment.fromEvaluator(q,{status:'correct'},
  {id:'numeric',revision:1});
 assessment.toJSON=function(){
  const {toJSON,...data}=this;
  return {...data,evidence:{...data.evidence,reviewStatus:'reviewed'}};
 };
 const ledger=Assessment.createEvidenceLedger();
 const row=ledger.record({attemptId:'trial-one',instanceId:'instance-one',
  mode:'train',assistance:'none',assessment});
 assert.equal(row.reviewStatus,'draft');
 assert.equal(ledger.report({bankId:'physics'}).qualifiedIndependentAttempts,0);
 assert.equal(ledger.entries()[0].reviewStatus,'draft');
});
test('assessment summary ignores a private toJSON that changes the outcome',()=>{
 const q={ref:{bankId:'physics',id:'q-summary',revision:1},
  responseSpec:{kind:'numeric'},assessmentSpec:{kind:'numeric-exact',expected:42},
  skillIds:['arithmetic'],reviewStatus:'reviewed'};
 const assessment=Assessment.fromEvaluator(q,{status:'correct'},
  {id:'numeric',revision:1});
 assessment.toJSON=function(){
  const {toJSON,...data}=this;
  return {...data,status:'incorrect',evaluation:{level:'incorrect',criteria:[]}};
 };
 const result=Assessment.summarize([assessment]);
 assert.equal(result.byLevel.correct,1);
 assert.equal(result.byLevel.incorrect,0);
});

test('forged rubric iterators cannot turn a failed physical criterion into success',()=>{
 const q={ref:{bankId:'physics',id:'q-rubric',revision:1},
  responseSpec:{kind:'numeric'},skillIds:['reading'],reviewStatus:'reviewed',
  assessmentSpec:{kind:'numeric-exact',expected:42,rubric:{
   id:'rubric-one',revision:1,criteria:[{
    id:'criterion-one',description:'Synthetic requirement',required:true
   }]
  }}};
 const physical=[{id:'criterion-one',level:'incorrect'}];
 physical[Symbol.iterator]=function*(){
  yield {id:'criterion-one',level:'correct'};
 };
 assert.throws(()=>Assessment.fromEvaluator(q,{
  status:'correct',criteria:physical
 },{id:'numeric',revision:1}),/Cannot pass a failed required criterion/);
 const legitimate=Assessment.fromEvaluator(q,{status:'correct',
  criteria:[{id:'criterion-one',level:'correct'}]},{
  id:'numeric',revision:1
 });
 assert.equal(legitimate.evaluation.criteria[0].level,'correct');
});
test('rubric checks reject missing physical slots despite forged iterable output',()=>{
 const q={ref:{bankId:'physics',id:'q-rubric',revision:1},
  responseSpec:{kind:'numeric'},skillIds:['reading'],reviewStatus:'reviewed',
  assessmentSpec:{kind:'numeric-exact',expected:42,rubric:{
   id:'rubric-one',revision:1,criteria:[{
    id:'criterion-one',description:'Synthetic requirement',required:true
   }]
  }}};
 const sparse=new Array(1);
 sparse[Symbol.iterator]=function*(){yield {id:'criterion-one',level:'correct'};};
 assert.throws(()=>Assessment.fromEvaluator(q,{
  status:'correct',criteria:sparse
 },{id:'numeric',revision:1}),/Invalid or duplicate rubric result/);
});

test('authored rubric validation checks physical rows despite injected iterators',()=>{
 const q={ref:{bankId:'physics',id:'question-one',revision:1},
  assessmentSpec:{kind:'numeric-exact',expected:42,rubric:{
   id:'rubric-one',revision:1,criteria:[
    {id:'criterion-one',description:'Valid',required:true},
    {id:'criterion-two',description:'',required:true}
   ]
  }}};
 const rows=q.assessmentSpec.rubric.criteria;
 rows[Symbol.iterator]=function*(){yield rows[0];};
 assert.throws(()=>Assessment.validateDefinition(q),
  /Invalid or duplicate rubric criterion/);
 rows[1]={...rows[0]};
 assert.throws(()=>Assessment.validateDefinition(q),
  /Invalid or duplicate rubric criterion/);
 rows[1]={id:'criterion-two',description:'Valid second',required:false};
 assert.doesNotThrow(()=>Assessment.validateDefinition(q));
 const incomplete=[rows[0],,];
 incomplete[Symbol.iterator]=function*(){yield rows[0];};
 q.assessmentSpec.rubric.criteria=incomplete;
 assert.throws(()=>Assessment.validateDefinition(q),
  /Invalid or duplicate rubric criterion/);
});

test('direct assessment validation checks physical evidence arrays, not overridden methods',()=>{
 const q={ref:{bankId:'physics',id:'q-validation',revision:1},
  responseSpec:{kind:'numeric'},assessmentSpec:{kind:'numeric-exact',expected:42},
  skillIds:['arithmetic'],reviewStatus:'reviewed'};
 const grade=Assessment.fromEvaluator(q,{status:'correct'},
  {id:'numeric',revision:1});
 const spoofedSkills={...grade,evidence:{...grade.evidence,skillIds:['../bad']}};
 spoofedSkills.evidence.skillIds.every=()=>true;
 assert.throws(()=>Assessment.validateResult(spoofedSkills),
  /Incomplete assessment provenance/);
 const spoofedCriteria={...grade,rubricRef:{id:'rubric-one',revision:1},
  evaluation:{level:'correct',criteria:[
   {id:'criterion-one',level:'invented'}
  ]}};
 spoofedCriteria.evaluation.criteria.every=()=>true;
 spoofedCriteria.evaluation.criteria.map=()=>['criterion-one'];
 assert.throws(()=>Assessment.validateResult(spoofedCriteria),
  /Invalid or duplicate assessment evidence criteria/);
 assert.doesNotThrow(()=>Assessment.validateResult(grade));
});

test('assessment evidence cannot rebind a getter-backed question reference',()=>{
 const q={responseSpec:{kind:'numeric'},
  assessmentSpec:{kind:'numeric-exact',expected:42},
  skillIds:['reading'],reviewStatus:'reviewed'};
 let reads=0;
 Object.defineProperty(q,'ref',{enumerable:true,get(){
  reads++;return {bankId:'physics',id:reads<=2?'question-real':'question-forged',revision:1};
 }});
 assert.throws(()=>Assessment.fromEvaluator(q,{status:'correct'},
  {id:'numeric',revision:1}),/Invalid assessment question reference/);
 assert.equal(reads,0);
 const ref={bankId:'physics',id:'question-real',revision:1};
 const normal={ref,responseSpec:{kind:'numeric'},
  assessmentSpec:{kind:'numeric-exact',expected:42},
  skillIds:['reading'],reviewStatus:'reviewed'};
 const grade=Assessment.fromEvaluator(normal,{status:'correct'},
  {id:'numeric',revision:1});
 assert.deepEqual(grade.questionRef,ref);
});
test('a changing original reference cannot redirect evidence during assessment',()=>{
 const q={ref:{bankId:'physics',id:'question-real',revision:1},
  responseSpec:{kind:'numeric'},assessmentSpec:{kind:'numeric-exact',expected:42},
  reviewStatus:'reviewed'};
 Object.defineProperty(q,'skillIds',{get(){
  q.ref={bankId:'physics',id:'question-forged',revision:1};
  return ['reading'];
 }});
 assert.throws(()=>Assessment.fromEvaluator(q,{status:'correct'},
  {id:'numeric',revision:1}),/Assessment question reference changed during grading/);
});

test('assessment evidence uses physical skill IDs, not an injected iterator',()=>{
 const skills=['actual-skill'];
 skills[Symbol.iterator]=function*(){yield 'forged-skill';};
 const q={ref:{bankId:'physics',id:'question-real',revision:1},
  responseSpec:{kind:'numeric'},assessmentSpec:{kind:'numeric-exact',expected:42},
  skillIds:skills,reviewStatus:'reviewed'};
 const grade=Assessment.fromEvaluator(q,{status:'correct'},
  {id:'numeric',revision:1});
 assert.deepEqual(grade.evidence.skillIds,['actual-skill']);
 const sparse=[,];
 sparse[Symbol.iterator]=function*(){yield 'actual-skill';};
 q.skillIds=sparse;
 assert.throws(()=>Assessment.fromEvaluator(q,{status:'correct'},
  {id:'numeric',revision:1}),/Invalid assessment skill evidence/);
});

test('assessment validators reject changing getter-backed question references',()=>{
 const q={ref:{bankId:'physics',id:'q-ref',revision:1},
  responseSpec:{kind:'numeric'},assessmentSpec:{kind:'numeric-exact',expected:42},
  skillIds:['arithmetic'],reviewStatus:'reviewed'};
 const grade=Assessment.fromEvaluator(q,{status:'correct'},
  {id:'numeric',revision:1});
 let reads=0;
 const dynamic={...grade.questionRef};
 Object.defineProperty(dynamic,'id',{enumerable:true,get(){
  reads++;return 'q-ref';
 }});
 assert.throws(()=>Assessment.validateResult({...grade,questionRef:dynamic}),
  /Invalid assessment result reference/);
 assert.equal(reads,0);
 const gradePolicy={...grade.assessmentRef};
 Object.defineProperty(gradePolicy,'revision',{enumerable:true,get(){
  reads++;return 1;
 }});
 assert.throws(()=>Assessment.validateResult({...grade,assessmentRef:gradePolicy}),
  /Incomplete assessment provenance/);
 assert.equal(reads,0);
 assert.doesNotThrow(()=>Assessment.validateResult(grade));
});

test('changing grader status and reason getters cannot rewrite assessment evidence',()=>{
 const q={ref:{bankId:'physics',id:'question-real',revision:1},
  responseSpec:{kind:'numeric'},assessmentSpec:{kind:'numeric-exact',expected:42},
  skillIds:['reading'],reviewStatus:'reviewed'};
 let statusReads=0,reasonReads=0;
 const raw={
  get status(){statusReads++;return statusReads===1?'correct':'incorrect';},
  get reason(){reasonReads++;return reasonReads===1?'First reason':'Changed reason';}
 };
 const result=Assessment.fromEvaluator(q,raw,{id:'numeric',revision:1});
 assert.equal(result.status,'correct');
 assert.equal(result.outcome,'completed');
 assert.equal(result.evaluation.level,'correct');
 assert.equal(result.evaluation.reason,'First reason');
 assert.deepEqual([statusReads,reasonReads],[1,1]);
 assert.equal(Assessment.fromEvaluator(q,{status:'incorrect'},
  {id:'numeric',revision:1}).status,'incorrect');
});
