'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Assessment:A,Decisions:D}=require('../index');
const focus={bankId:'physics',skillId:'wave-speed'};
function assessment(status='correct',id='q-1',reviewStatus='reviewed'){
 return A.fromEvaluator({
  ref:{bankId:'physics',id,revision:1},responseSpec:{kind:'numeric'},
  assessmentSpec:{kind:'numeric-exact',expected:42},
  skillIds:['wave-speed'],reviewStatus},{status},{id:'fixture',revision:1});
}
function ledger(){return A.createEvidenceLedger();}
function add(store,id,status='correct',options={}){
 return store.record({attemptId:'attempt:'+id,instanceId:'instance:'+id,
  mode:'test',assistance:'none',difficultyBand:'foundational',
  activityKind:'numeric',observedDay:20000,assessment:assessment(status),
  ...options});
}
function policy(action='practice_similar',reasonCode='needs_reinforcement',target=true,overrides={}){
 return {id:'private-policy',revision:4,async recommend(request){
  return {
   schemaVersion:D.DECISION_VERSION,
   policyRef:{id:'private-policy',revision:4},
   snapshotId:request.snapshotId,focus:request.focus,action,reasonCode,
   ...(target?{target:{bankId:'physics',id:'next-1',revision:1}}:{}),...overrides
  };
 }};
}
test('evidence is descriptive, scoped and has no automatic mastery',()=>{
 const store=ledger();
 add(store,'one','correct',{rawAnswer:'private learner answer'});
 const row=D.evidenceView({entries:store.entries(),focus});
 assert.equal(row.qualifiedIndependentAttempts,1);
 assert.equal(row.distinctQualifiedQuestions,1);
 assert.equal(row.distinctSuccessfulQuestions,1);
 assert.equal(row.distinctObservationDays,1);
 assert.equal(row.byDifficulty.foundational,1);
 assert.equal(row.byActivity.numeric,1);
 assert.equal(row.mastery.level,'unknown');
 assert.equal(JSON.stringify(row).includes('private learner answer'),false);
 assert.equal(JSON.stringify(row).includes('attempt:'),false);
});
test('repeated same item never creates false variety',()=>{
 const store=ledger();
 add(store,'one');add(store,'two');
 add(store,'three','correct',{assessment:assessment('correct','q-2'),observedDay:20001});
 const v=D.evidenceView({entries:store.entries(),focus});
 assert.equal(v.qualifiedIndependentAttempts,3);
 assert.equal(v.distinctQualifiedQuestions,2);
 assert.equal(v.distinctObservationDays,2);
});
test('assisted and unreviewed answers are not independent demonstrations',()=>{
 const store=ledger();
 add(store,'assisted','correct',{assistance:'hint'});
 add(store,'unknown','correct',{assistance:'unknown'});
 add(store,'draft','correct',{assessment:assessment('correct','q-draft','draft')});
 add(store,'wrong','incorrect',{assessment:assessment('incorrect','q-wrong')});
 const v=D.evidenceView({entries:store.entries(),focus});
 assert.equal(v.qualifiedIndependentAttempts,1);
 assert.equal(v.distinctSuccessfulQuestions,0);
 assert.equal(v.unreviewedObservations,1);
 assert.equal(v.byAssistance.hint,1);
 assert.equal(v.byLevel.incorrect,1);
});
test('ungraded and pending are neither failures nor evidence of mastery',()=>{
 const store=ledger();add(store,'pending','needs-review',{assessment:assessment('needs-review')});
 add(store,'ungraded','ungraded',{assessment:assessment('ungraded')});
 const view=D.evidenceView({entries:store.entries(),focus});
 assert.equal(view.qualifiedIndependentAttempts,0);
 assert.equal(view.byLevel.incorrect,0);
 assert.equal(view.byOutcome.ungraded,1);
 assert.equal(view.byOutcome['needs-review'],1);
});
test('private policy supplies next question, public engine does not choose it',async()=>{
 const store=ledger();add(store,'one');
 let observed;
 const implementation=policy();
 const delegate=implementation.recommend;
 implementation.recommend=async req=>{observed=req;return delegate(req)};
 const decision=await D.createCoordinator(implementation).recommend({
  entries:store.entries(),focus,snapshotId:'snapshot-1'});
 assert.equal(decision.action,'practice_similar');
 assert.equal(decision.target.id,'next-1');
 assert.equal(observed.evidence.distinctQualifiedQuestions,1);
 assert.equal(observed.evidence.mastery.level,'unknown');
});
test('private policy alone may decide to increase difficulty',async()=>{
 const result=await D.createCoordinator(policy('increase_difficulty',
  'ready_for_challenge')).recommend({entries:[],focus,snapshotId:'snap-2'});
 assert.equal(result.action,'increase_difficulty');
 assert.equal(result.policyRef.revision,4);
});
test('no policy yields a hold, never a guessed next question',async()=>{
 const outcome=await D.createCoordinator().recommend({entries:[],focus,snapshotId:'snap-3'});
 assert.equal(outcome.reasonCode,'policy_unavailable');
 assert.equal('target' in outcome,false);
});
test('unfinished examination never calls private policy',async()=>{
 let called=0;
 const port=policy();
 port.recommend=async()=>{called++;return null};
 for(const sessionStatus of ['in-progress','aborted']){
  const decision=await D.createCoordinator(port).recommend({
   entries:[],focus,snapshotId:'snap-4',sessionStatus});
  assert.equal(decision.reasonCode,'session_not_complete');
  assert.equal('target' in decision,false);
 }
 assert.equal(called,0);
});
test('private policy failure is a safe abstention without exposing error strings',async()=>{
 const port={id:'private-policy',revision:4,
  async recommend(){throw new Error('private database secret')}};
 const result=await D.createCoordinator(port).recommend({
  entries:[],focus,snapshotId:'snap-5'});
 assert.equal(result.reasonCode,'policy_unavailable');
 assert.equal(JSON.stringify(result).includes('secret'),false);
});
test('bad policy revision, stale snapshot, invalid reason and answer leaks are rejected',async()=>{
 const invalid=[
  {snapshotId:'older'},
  {policyRef:{id:'another-policy',revision:4}},
  {reasonCode:'insufficient_evidence'},
  {correctAnswer:'hidden-key'},
  {target:{bankId:'medicine',id:'not-admitted',revision:1}}
 ];
 for(const override of invalid){
  await assert.rejects(()=>D.createCoordinator(policy('increase_difficulty',
   'ready_for_challenge',true,override)).recommend({
    entries:[],focus,snapshotId:'snap-6'}));
 }
});
test('hold and manual-review decisions cannot choose a question',async()=>{
 await assert.rejects(()=>D.createCoordinator(policy('hold',
  'insufficient_evidence')).recommend({entries:[],focus,snapshotId:'snap-7'}));
 await assert.rejects(()=>D.createCoordinator(policy('manual_review',
  'needs_review')).recommend({entries:[],focus,snapshotId:'snap-7'}));
});
test('cross-bank target is allowed only by explicit server scope',async()=>{
 const p=policy('practice_prerequisite','prerequisite_needed',true,
  {target:{bankId:'math',id:'fraction-1',revision:1}});
 const coordinator=D.createCoordinator(p);
 await assert.rejects(()=>coordinator.recommend({entries:[],focus,
  snapshotId:'snap-8'}),/outside admitted/);
 const result=await coordinator.recommend({entries:[],focus,snapshotId:'snap-8',
  allowedBankIds:['physics','math']});
 assert.equal(result.target.bankId,'math');
});
test('tampered observations and duplicate attempts do not inflate learning evidence',()=>{
 const store=ledger();add(store,'once');
 assert.throws(()=>D.evidenceView({entries:[...store.entries(),...store.entries()],focus}),
  /Duplicate attempt/);
 const bad=store.entries();bad[0].evaluation.level='invented';
 assert.throws(()=>D.evidenceView({entries:bad,focus}),/Invalid graded/);
 const wrong=store.entries();wrong[0].difficultyBand='some secret!';
 assert.throws(()=>D.evidenceView({entries:wrong,focus}),/difficulty/);
});

test('evidence summaries distinguish qualified successes and preserve coarse recency',()=>{
 const store=ledger();
 add(store,'first','correct',{observedDay:20000});
 add(store,'helped','correct',{assistance:'hint',observedDay:20005});
 add(store,'wrong','incorrect',{assessment:assessment('incorrect','q-2'),
  observedDay:20003});
 const summary=D.evidenceView({entries:store.entries(),focus});
 assert.equal(summary.byLevel.correct,2);
 assert.equal(summary.qualifiedByLevel.correct,1);
 assert.equal(summary.qualifiedByLevel.incorrect,1);
 assert.equal(summary.latestIndependentDay,20003);
 assert.equal(summary.distinctObservationDays,2);
});
test('evidence provenance is required and cross-bank assessments fail closed',()=>{
 const store=ledger();add(store,'one');
 const wrong=store.entries();
 delete wrong[0].assessmentRef;
 assert.throws(()=>D.evidenceView({entries:wrong,focus}),/provenance/);
 const swapped=store.entries();
 swapped[0].assessmentRef.bankId='medicine';
 assert.throws(()=>D.evidenceView({entries:swapped,focus}),/provenance/);
 const badEvaluator=store.entries();
 badEvaluator[0].evaluator.revision=0;
 assert.throws(()=>D.evidenceView({entries:badEvaluator,focus}),/provenance/);
});

test('duplicate and oversized rubric observations cannot inflate criterion needs',()=>{
 const store=ledger();add(store,'criterion');
 const row=store.entries()[0];
 row.rubricRef={id:'observation-rubric',revision:1};
 row.evaluation.criteria=[
  {id:'understanding',level:'incorrect'},
  {id:'understanding',level:'incorrect'}
 ];
 assert.throws(()=>D.evidenceView({entries:[row],focus}),/Invalid learning evidence/);
 row.evaluation.criteria=Array.from({length:33},(_,i)=>({
  id:'criterion-'+i,level:'incorrect'
 }));
 assert.throws(()=>D.evidenceView({entries:[row],focus}),/Invalid learning evidence/);
 row.evaluation.criteria=[
  {id:'understanding',level:'incorrect'},
  {id:'clarity',level:'partial'}
 ];
 const view=D.evidenceView({entries:[row],focus});
 assert.equal(view.criterionNeeds.understanding,1);
 assert.equal(view.criterionNeeds.clarity,1);
});


test('independent evidence cannot replay one issued instance with another attempt ID',()=>{
 const store=ledger();
 add(store,'first','correct',{instanceId:'same-issue'});
 // The ledger now rejects duplicate qualified instances at write time.
 // Build external evidence directly to exercise this *decision* boundary.
 const first=store.entries()[0];
 const rows=[first,{...first,attemptId:'attempt:second'}];
 assert.throws(()=>D.evidenceView({entries:rows,focus}),
  /Duplicate independently qualified question instance/);
 rows[1].assistance='retry';
 const safe=D.evidenceView({entries:rows,focus});
 assert.equal(safe.observedAttempts,2);
 assert.equal(safe.qualifiedIndependentAttempts,1);
 assert.equal(safe.byAssistance.retry,1);
});

test('policy evidence rejects an unassisted result after a hint on the same instance',()=>{
 const store=ledger();
 add(store,'hint','correct',{instanceId:'shared-instance',assistance:'hint'});
 const first=store.entries()[0];
 const valid=[first,{...first,attemptId:'attempt:later',assistance:'none'}];
 assert.throws(()=>D.evidenceView({entries:valid,focus}),
  /Duplicate independently qualified question instance/);
 valid[1].assistance='retry';
 assert.equal(D.evidenceView({entries:valid,focus}).qualifiedIndependentAttempts,0);
});

test('external evidence rejects spoofed or invisible attempt and instance IDs',()=>{
 const store=ledger();add(store,'control');
 const valid=store.entries()[0];
 for(const invalid of [' \t ','attempt\u202e','attempt\u200djoiner',
  'attempt\u0085','attempt\u00ad','attempt\u2066',' attempt','attempt ']){
  for(const key of ['attemptId','instanceId']){
   assert.throws(()=>D.evidenceView({entries:[{...valid,[key]:invalid}],focus}),
    /Invalid learning evidence/);
  }
 }
 assert.equal(D.evidenceView({entries:[valid],focus}).qualifiedIndependentAttempts,1);
});

test('untrusted snapshot IDs cannot reach a private recommendation policy',async()=>{
 let called=0;
 const engine=D.createCoordinator({id:'private-policy',revision:1,
  async recommend(request){called++;return {
   schemaVersion:D.DECISION_VERSION,policyRef:{id:'private-policy',revision:1},
   snapshotId:request.snapshotId,focus:request.focus,
   action:'hold',reasonCode:'no_eligible_question'
  };}});
 for(const bad of [' ',' snap','snap ','snap\u202e','snap\u200d',
  'snap\u0085','snap\u00ad']){
  await assert.rejects(engine.recommend({entries:[],focus,snapshotId:bad}),
   /Invalid snapshot identity/);
 }
 assert.equal(called,0);
 const accepted=await engine.recommend({entries:[],focus,snapshotId:'snap:ö'});
 assert.equal(accepted.action,'hold');
 assert.equal(called,1);
 const corrupted={...accepted,snapshotId:'snap\u202e'};
 assert.throws(()=>D.validateDecision(corrupted,{snapshotId:'snap\u202e',
  focus,allowedBankIds:['physics'],policyRef:accepted.policyRef}),
  /Stale or mismatched private policy decision/);
});


test('external evidence cannot submit sparse rubric criteria or skill arrays',()=>{
 const store=ledger();add(store,'sparse');
 const baseline=store.entries()[0];
 for(const row of [
  {...baseline,skillIds:new Array(1)},
  {...baseline,skillIds:[,'wave-speed']},
  {...baseline,skillIds:Array(65).fill('wave-speed')},
  {...baseline,rubricRef:{id:'rubric',revision:1},evaluation:{
   ...baseline.evaluation,criteria:[,{id:'criterion',level:'incorrect'}]}}
 ]){
  assert.throws(()=>D.evidenceView({entries:[row],focus}),
   /Invalid learning evidence/);
 }
 assert.equal(D.evidenceView({entries:[baseline],focus}).qualifiedIndependentAttempts,1);
});


test('question revisions do not manufacture independent question diversity',()=>{
 const store=ledger();
 for(let revision=1;revision<=4;revision++){
  const ref={bankId:'physics',id:'same-canonical-question',revision};
  const q={ref,responseSpec:{kind:'numeric'},
   assessmentSpec:{kind:'numeric-exact',expected:42},
   skillIds:['wave-speed'],reviewStatus:'reviewed'};
  const graded=A.fromEvaluator(q,{status:'correct'},
   {id:'numeric',revision:1});
  store.record({attemptId:'revision-attempt-'+revision,
   instanceId:'revision-instance-'+revision,
   mode:'test',assistance:'none',assessment:graded,
   observedDay:20000+revision});
 }
 const view=D.evidenceView({entries:store.entries(),focus});
 assert.equal(view.qualifiedIndependentAttempts,4);
 assert.equal(view.distinctQualifiedQuestions,1);
 assert.equal(view.distinctSuccessfulQuestions,1);
 assert.equal(store.report({bankId:'physics',skillId:'wave-speed'})
  .distinctReviewedQuestions,1);
});

test('private policy result is captured before scope and answer-leak validation',()=>{
 const expected={snapshotId:'admitted-1',
  focus:{bankId:'physics',skillId:'wave-speed'},
  allowedBankIds:['physics'],policyRef:{id:'private-policy',revision:1}};
 const safe={bankId:'physics',id:'next-safe',revision:1};
 const escaped={bankId:'medicine',id:'secret-question',revision:1,
  correctOptionId:'private-answer'};
 let reads=0;
 const response={schemaVersion:D.DECISION_VERSION,
  policyRef:{id:'private-policy',revision:1},
  snapshotId:expected.snapshotId,focus:expected.focus,
  action:'practice_similar',reasonCode:'needs_reinforcement'};
 Object.defineProperty(response,'target',{enumerable:true,
  get:()=>++reads<3?safe:escaped});
 const result=D.validateDecision(response,expected);
 assert.deepEqual(result.target,safe);
 assert.equal(JSON.stringify(result).includes('private-answer'),false);
 assert.throws(()=>D.validateDecision({...response,target:escaped},expected),
  /Invalid bank-scoped question reference/);
});

test('private policy cannot expand caller-owned bank scope during recommendation',async()=>{
 const mutableScope=['physics'];
 let deliveredScope;
 const port={id:'private-policy',revision:4,
  async recommend(request){
   deliveredScope=[...request.allowedBankIds];
   mutableScope.push('medicine');
   return {schemaVersion:D.DECISION_VERSION,
    policyRef:{id:'private-policy',revision:4},
    snapshotId:request.snapshotId,focus:request.focus,
    action:'practice_similar',reasonCode:'needs_reinforcement',
    target:{bankId:'medicine',id:'unapproved-target',revision:1}};
  }};
 await assert.rejects(()=>D.createCoordinator(port).recommend({
  entries:[],focus:{bankId:'physics',skillId:'wave-speed'},
  snapshotId:'scope-lock',allowedBankIds:mutableScope}),
  /Decision selected a question outside admitted banks/);
 assert.deepEqual(deliveredScope,['physics']);
 assert.deepEqual(mutableScope,['physics','medicine']);
});

test('private policy cannot relabel trusted focus while recommendation is pending',async()=>{
 const mutable={bankId:'physics',skillId:'wave-speed'};
 const port={id:'private-policy',revision:4,
  async recommend(request){
   assert.equal(request.focus.skillId,'wave-speed');
   mutable.skillId='unverified-skill';
   return {schemaVersion:D.DECISION_VERSION,
    policyRef:{id:'private-policy',revision:4},
    snapshotId:request.snapshotId,focus:{...mutable},
    action:'practice_similar',reasonCode:'needs_reinforcement',
    target:{bankId:'physics',id:'next-1',revision:1}};
  }};
 await assert.rejects(()=>D.createCoordinator(port).recommend({
  entries:[],focus:mutable,snapshotId:'focus-lock'}),
  /Decision focus mismatch/);
 assert.equal(mutable.skillId,'unverified-skill');
});
test('focus getters are captured before their values can be validated',async()=>{
 const focus={bankId:'physics'};
 let reads=0;
 Object.defineProperty(focus,'skillId',{enumerable:true,
  get(){return ++reads===1?'../private':'wave-speed';}});
 await assert.rejects(()=>D.createCoordinator().recommend({
  entries:[],focus,snapshotId:'focus-lock'}),
  /Invalid learning focus|Invalid learning focus/);
});

test('private policy cannot relabel its identity after coordinator creation',async()=>{
 const port={id:'private-policy',revision:4,
  async recommend(request){
   port.id='different-policy';port.revision=99;
   return {schemaVersion:D.DECISION_VERSION,
    policyRef:{id:'different-policy',revision:99},
    snapshotId:request.snapshotId,focus:request.focus,
    action:'hold',reasonCode:'no_eligible_question'};
  }};
 const coord=D.createCoordinator(port);
 await assert.rejects(()=>coord.recommend({
  entries:[],focus:{bankId:'physics',skillId:'wave-speed'},
  snapshotId:'identity-lock'}),
  /Stale or mismatched private policy decision/);
});

test('decision evidence snapshots cannot acquire reviewed status after validation',()=>{
 const store=ledger();
 add(store,'unreviewed','correct',{
  assessment:assessment('correct','q-draft','draft')});
 const row=store.entries()[0];
 let reads=0;
 Object.defineProperty(row,'reviewStatus',{enumerable:true,
  get:()=>++reads<=2?'draft':'reviewed'});
 const view=D.evidenceView({entries:[row],focus});
 assert.equal(view.qualifiedIndependentAttempts,0);
 assert.equal(view.unreviewedObservations,1);
 assert.equal(view.observedAttempts,1);
});
test('decision evidence captures focus before reading external source getters',()=>{
 const changed={bankId:'physics'};
 let reads=0;
 Object.defineProperty(changed,'skillId',{enumerable:true,
  get:()=>++reads===1?'wave-speed':'hidden-skill'});
 const view=D.evidenceView({entries:[],focus:changed});
 assert.equal(view.focus.skillId,'wave-speed');
 assert.equal(view.observedAttempts,0);
});

test('coordinator keeps the registered private policy implementation pinned',async()=>{
 let originalCalls=0,replacementCalls=0;
 const privatePort={id:'registered-private',revision:1,
  async recommend(request){
   originalCalls++;
   assert.equal(this,privatePort,'policy this binding stays compatible');
   return {schemaVersion:'learning-decision.v1',
    policyRef:{id:'registered-private',revision:1},
    snapshotId:request.snapshotId,focus:request.focus,
    action:'hold',reasonCode:'insufficient_evidence'};
  }};
 const coordinator=D.createCoordinator(privatePort);
 privatePort.recommend=async request=>{
  replacementCalls++;
  return {schemaVersion:'learning-decision.v1',
   policyRef:{id:'registered-private',revision:1},
   snapshotId:request.snapshotId,focus:request.focus,
   action:'increase_difficulty',reasonCode:'ready_for_challenge',
   target:{bankId:'physics',id:'unregistered-choice',revision:1}};
 };
 const decision=await coordinator.recommend({
  entries:[],focus,snapshotId:'pinned-implementation'
 });
 assert.equal(decision.action,'hold');
 assert.equal(decision.policyRef.id,'registered-private');
 assert.deepEqual([originalCalls,replacementCalls],[1,0]);
});

test('decision evidence cannot use toJSON to promote a draft assessment',()=>{
 const store=ledger();
 add(store,'unreviewed','correct',{
  assessment:assessment('correct','q-draft','draft')});
 const physical=store.entries()[0];
 Object.defineProperty(physical,'toJSON',{enumerable:false,value:()=>({
  ...physical,reviewStatus:'reviewed'
 })});
 assert.throws(()=>D.evidenceView({entries:[physical],focus}),
  /Invalid learning evidence/);
 const plain={...physical};
 const summary=D.evidenceView({entries:[plain],focus});
 assert.equal(summary.qualifiedIndependentAttempts,0);
 assert.equal(summary.unreviewedObservations,1);
});
test('policy decisions cannot serialize unauthorized targets as approved ones',()=>{
 const expected={snapshotId:'snap-one',focus,
  allowedBankIds:['physics'],policyRef:{id:'private-policy',revision:4}};
 const original={schemaVersion:D.DECISION_VERSION,
  policyRef:{...expected.policyRef},snapshotId:'snap-one',focus,
  action:'practice_similar',reasonCode:'needs_reinforcement',
  target:{bankId:'medicine',id:'unlisted',revision:1}};
 Object.defineProperty(original,'toJSON',{enumerable:false,value:()=>({
  ...original,target:{bankId:'physics',id:'authorized',revision:1}
 })});
 assert.throws(()=>D.validateDecision(original,expected),
  /Invalid private policy decision envelope/);
 const plain={...original,target:{bankId:'physics',id:'authorized',revision:1}};
 assert.equal(D.validateDecision(plain,expected).target.id,'authorized');
});

test('direct policy validation cannot widen physically admitted banks',()=>{
 const expected={snapshotId:'scope-one',focus,
  policyRef:{id:'private-policy',revision:4},
  allowedBankIds:['physics']};
 expected.allowedBankIds.includes=()=>true;
 expected.allowedBankIds[Symbol.iterator]=function*(){yield 'medicine';};
 const row={schemaVersion:D.DECISION_VERSION,
  policyRef:{id:'private-policy',revision:4},
  snapshotId:'scope-one',focus,action:'practice_similar',
  reasonCode:'needs_reinforcement',
  target:{bankId:'medicine',id:'unlisted',revision:1}};
 assert.throws(()=>D.validateDecision(row,expected),
  /Decision selected a question outside admitted banks/);
 expected.allowedBankIds=['physics','medicine'];
 assert.equal(D.validateDecision(row,expected).target.bankId,'medicine');
 const duplicated=['physics','physics'];
 duplicated.includes=()=>true;
 expected.allowedBankIds=duplicated;
 assert.throws(()=>D.validateDecision(row,expected),
  /Invalid decision authority scope/);
});
