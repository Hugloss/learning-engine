'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {QuestionPlatform,QuestionSession}=require('../index');
function registry(){
 const ref={bankId:'math',id:'forty-two',revision:1};
 const q={ref,prompt:'Synthetic test: six times seven?',skillIds:['multiplication'],
  responseSpec:{kind:'numeric'},assessmentSpec:{kind:'numeric-exact',expected:42}};
 const engine=QuestionPlatform.createRegistry();
 engine.register({describe:()=>({bankId:'math',revision:1}),
  listQuestionIds:()=>[ref.id],getQuestion:id=>id===ref.id?q:null});
 return {engine,ref};
}
test('portable registry has no subject knowledge or authoring dependency',()=>{
 const {engine,ref}=registry();
 assert.equal(engine.resolve(ref).assessmentSpec.expected,42);
 assert.equal(engine.present(ref).assessmentSpec,undefined);
 assert.equal(engine.assessDetailed(ref,42).evaluation.level,'correct');
 assert.equal(engine.assess(ref,41).status,'incorrect');
 assert.equal(engine.assess(ref,'not-a-number').status,'invalid');
});
test('standalone sessions preserve exam secrecy and evidence contracts',()=>{
 const {engine,ref}=registry();
 const session=QuestionSession.create(engine,{mode:'test',refs:[ref],sessionId:'migration-test'});
 assert.equal(session.current().question.responseSpec.kind,'numeric');
 assert.deepEqual(session.answer(42),{accepted:true,feedback:null});
 assert.equal(JSON.stringify(session.snapshot()).includes('correct'),false);
 session.next();
 const result=session.finish();
 assert.equal(result.correct,1);
 assert.equal(result.assessmentSummary.total,1);
 assert.equal(result.assessments[0].schemaVersion,'learning-assessment.v1');
});

test('numeric bank registration rejects fabricated answer-choice metadata',()=>{
 const ref={bankId:'math',id:'synthetic-number',revision:1};
 const base={ref,prompt:'How many?',skillIds:['arithmetic'],
  responseSpec:{kind:'numeric'},
  assessmentSpec:{kind:'numeric-exact',expected:42}};
 const register=question=>{
  const engine=QuestionPlatform.createRegistry();
  engine.register({describe:()=>({bankId:'math',revision:1}),
   listQuestionIds:()=>[ref.id],getQuestion:()=>question});
  return engine;
 };
 for(const injected of [
  {options:[]},
  {options:[{id:'option-a',label:'42'}]},
  {options:null},
  {selectionCount:1}
 ]){
  assert.throws(()=>register({...base,responseSpec:{
   ...base.responseSpec,...injected}}),
   /Numeric response cannot contain answer options/);
 }
 assert.equal(register(base).assess(ref,42).status,'correct');
 assert.equal(register({...base,responseSpec:{kind:'numeric',options:undefined}})
  .assess(ref,41).status,'incorrect');
});


test('sparse ordering arrays never count as complete graded responses',()=>{
 const ref={bankId:'math',id:'sparse-order',revision:1};
 const base={ref,prompt:'Synthetic order?',skillIds:['ordering'],
  responseSpec:{kind:'ordering',options:[
   {id:'step-one',label:'First'},{id:'step-two',label:'Second'}]},
  assessmentSpec:{kind:'ordering',correctOrder:['step-one','step-two']}};
 const register=question=>{
  const engine=QuestionPlatform.createRegistry();
  engine.register({describe:()=>({bankId:'math',revision:1}),
   listQuestionIds:()=>[ref.id],getQuestion:()=>question});
  return engine;
 };
 const engine=register(base);
 assert.equal(engine.assess(ref,[,'step-two']).status,'invalid');
 assert.equal(engine.assess(ref,['step-one',]).status,'invalid');
 assert.equal(engine.assess(ref,['step-one','step-two']).status,'correct');
 const corrupted={...base,assessmentSpec:{kind:'ordering',
  correctOrder:[,'step-two']}};
 assert.throws(()=>register(corrupted),/Invalid authored grading authority/);
});


test('bank registration rejects sparse skill arrays and missing question IDs',()=>{
 const ref={bankId:'synthetic',id:'sparse-list',revision:1};
 const q={ref,prompt:'Synthetic?',skillIds:['reading'],
  responseSpec:{kind:'single-choice',options:[
   {id:'first',label:'One'},{id:'second',label:'Two'}]},
  assessmentSpec:{kind:'single-choice',correctOptionId:'first'}};
 const register=(question,ids=[ref.id])=>{
  const platform=QuestionPlatform.createRegistry();
  platform.register({describe:()=>({bankId:'synthetic',revision:1}),
   listQuestionIds:()=>ids,getQuestion:()=>question});
  return platform;
 };
 assert.throws(()=>register({...q,skillIds:new Array(1)}),
  /Invalid question text or skills/);
 assert.throws(()=>register(q,[,ref.id]),
  /Invalid or duplicated question IDs/);
 assert.throws(()=>register({...q,skillIds:Array(65).fill('reading')}),
  /Invalid question text or skills/);
 assert.equal(register(q).listQuestionRefs('synthetic').length,1);
});


test('sparse session plans fail before revealing any private question',()=>{
 const {engine,ref}=registry();
 let reveals=0;
 const tracked={present(...args){reveals++;return engine.present(...args)},
  assess:(...args)=>engine.assess(...args),
  assessDetailed:(...args)=>engine.assessDetailed(...args)};
 const sparse=[ref,,];
 assert.throws(()=>QuestionSession.create(tracked,{mode:'test',refs:sparse,
  sessionId:'synthetic-exam'}),/Invalid round size/);
 assert.equal(reveals,0,'a partial plan must not reveal private questions');
 const valid=QuestionSession.create(tracked,{mode:'test',refs:[ref],
  sessionId:'synthetic-exam'});
 assert.equal(valid.current().total,1);
 assert.equal(reveals,1);
});


test('sealed test rounds reject repeated canonical questions before private presentation',()=>{
 const {engine,ref}=registry();
 let presentations=0;
 const tracked={present(...args){presentations++;return engine.present(...args)},
  assess:(...args)=>engine.assess(...args),
  assessDetailed:(...args)=>engine.assessDetailed(...args)};
 for(const duplicated of [[ref,ref],[ref,{...ref,revision:2}]]){
  assert.throws(()=>QuestionSession.create(tracked,{mode:'test',
   refs:duplicated,sessionId:'sealed-round'}),
   /Duplicate test question reference/);
 }
 assert.equal(presentations,0,'rejected exam cannot reveal its first item');
 const practice=QuestionSession.create(tracked,{mode:'train',
  refs:[ref,ref],sessionId:'review-round'});
 assert.equal(practice.current().total,2);
 assert.equal(presentations,2);
 assert.equal(practice.answer(42).accepted,true);
 practice.next();
 assert.equal(practice.current().index,1);
});


test('unrecognized grading statuses fail closed and keep the question retryable',()=>{
 const {engine,ref}=registry();
 for(const bad of [{status:'invented'}, {status:'pass'}, {}, null]){
  let result=bad;
  const adapter={present:(...args)=>engine.present(...args),
   assess:()=>result};
  const round=QuestionSession.create(adapter,{mode:'train',
   refs:[ref],sessionId:'synthetic-grade'});
  assert.throws(()=>round.answer(42),/Invalid question assessment result/);
  assert.equal(round.snapshot().answered,0);
  assert.throws(()=>round.next(),/Answer the question/);
  result={status:'correct'};
  assert.deepEqual(round.answer(42),{
   accepted:true,feedback:{status:'correct'}
  });
  assert.equal(round.snapshot().answered,1);
 }
});


test('detailed assessment must match current question and be valid before grading',()=>{
 const {engine,ref}=registry();
 const good=engine.assessDetailed(ref,42);
 const forged=structuredClone(good);
 forged.questionRef={...ref,id:'different-question'};
 const wrongRef={...ref,id:'different-question'};
 const wrongSource=AssessmentFixtureResult(wrongRef);
 function AssessmentFixtureResult(refToUse){
  return {
   ...good,questionRef:refToUse,
   assessmentRef:{...good.assessmentRef,id:refToUse.id}
  };
 }
 for(const detailed of [
  {status:'correct'},forged,wrongSource
 ]){
  let current=detailed;
  const adapter={present:(...args)=>engine.present(...args),
   assess:(...args)=>engine.assess(...args),
   assessDetailed:()=>current};
  const round=QuestionSession.create(adapter,{mode:'train',
   refs:[ref],sessionId:'detailed-integrity'});
  assert.throws(()=>round.answer(42),
   /Invalid assessment|assessment|Assessment question reference mismatch/);
  assert.equal(round.snapshot().answered,0);
  current=good;
  assert.equal(round.answer(42).accepted,true);
  assert.equal(round.snapshot().answered,1);
 }
});


test('bank registration rejects private answer fields embedded in question refs',()=>{
 const ref={bankId:'math',id:'q-synthetic',revision:1};
 const base={ref,prompt:'Synthetic?',skillIds:['reading'],
  responseSpec:{kind:'numeric'},assessmentSpec:{kind:'numeric-exact',expected:42}};
 for(const bad of [
  {...ref,correctOptionId:'secret'},
  {...ref,assessmentSpec:{kind:'numeric-exact',expected:42}},
  {bankId:'math',id:'q-synthetic'}
 ]){
  const reg=QuestionPlatform.createRegistry();
  assert.throws(()=>reg.register({describe:()=>({bankId:'math',revision:1}),
   listQuestionIds:()=>[ref.id],getQuestion:()=>({...base,ref:bad})}),
   /Invalid question reference/);
 }
 const reg=QuestionPlatform.createRegistry();
 assert.doesNotThrow(()=>reg.register({describe:()=>({bankId:'math',revision:1}),
  listQuestionIds:()=>[ref.id],getQuestion:()=>base}));
 assert.equal(reg.present(ref).ref.id,ref.id);
});


test('session current projects presentation fields and ignores secret bank extras',()=>{
 const {engine,ref}=registry();
 const expected='synthetic-round:0';
 const custom={present:(questionRef,options)=>({
  ...engine.present(questionRef,options),instanceId:'forged-instance',
  ref:{...questionRef,privateAnswer:'hidden-key'},
  secretAnswers:['hidden-key'],assessmentSpec:{correctOptionId:'hidden-key'},
  responseSpec:{kind:'single-choice',options:[
   {id:'public-one',label:'One',correct:true,privateAnswer:'hidden-key'},
   {id:'public-two',label:'Two',correct:false}]}
 }),assess:(...args)=>engine.assess(...args),
 assessDetailed:(...args)=>engine.assessDetailed(...args)};
 const session=QuestionSession.create(custom,{mode:'train',
  refs:[ref],sessionId:'synthetic-round'});
 const shown=session.current().question;
 assert.equal(shown.instanceId,expected);
 assert.equal(JSON.stringify(shown).includes('hidden-key'),false);
 assert.deepEqual(Object.keys(shown.responseSpec),['kind','options']);
 assert.deepEqual(Object.keys(shown.responseSpec.options[0]),['id','label']);
 assert.deepEqual(shown.ref,ref);
 assert.equal(session.answer(42).accepted,true);
 session.next();
 const finished=session.finish();
 assert.equal(finished.evidence[0].instanceId,expected);
 assert.equal(finished.evidence[0].attemptId,expected);
});
test('session presentation refuses sparse choices before a partial current view',()=>{
 const {engine,ref}=registry();
 const custom={present:(...args)=>({...engine.present(...args),
  responseSpec:{kind:'single-choice',options:[{id:'one',label:'One'},,]}}),
  assess:(...args)=>engine.assess(...args)};
 const session=QuestionSession.create(custom,{mode:'train',refs:[ref]});
 assert.throws(()=>session.current(),/Invalid question presentation/);
 assert.equal(session.snapshot().answered,0);
});


test('session refs reject extra private fields before any question is presented',()=>{
 const {engine,ref}=registry();
 let presentations=0;
 const tracked={present(...args){presentations++;return engine.present(...args)},
  assess:(...args)=>engine.assess(...args),
  assessDetailed:(...args)=>engine.assessDetailed(...args)};
 for(const wrong of [
  {...ref,privateAnswer:'should-not-serialize'},
  {...ref,assessmentSpec:{kind:'numeric-exact',expected:42}},
  {bankId:ref.bankId,id:ref.id},
  {...ref,revision:0}
 ]){
  assert.throws(()=>QuestionSession.create(tracked,{mode:'train',
   refs:[wrong],sessionId:'private-reference'}),
   /Invalid question reference/);
 }
 assert.equal(presentations,0);
 const round=QuestionSession.create(tracked,{mode:'train',refs:[ref],
  sessionId:'ordinary-reference'});
 assert.deepEqual(round.snapshot().refs,[ref]);
 assert.equal(round.answer(42).accepted,true);
 round.next();
 assert.deepEqual(round.finish().outcomes[0].ref,ref);
});

test('standalone session IDs must also be valid evidence instance keys',()=>{
 const {engine,ref}=registry();
 let reads=0;
 const tracked={present:(...args)=>{reads++;return engine.present(...args)},
  assess:(...args)=>engine.assess(...args)};
 for(const invalid of [' leading','trailing ',
  'direction'+String.fromCharCode(0x202e),
  'joiner'+String.fromCharCode(0x200d),
  'control'+String.fromCharCode(0x85),
  'soft'+String.fromCharCode(0xad)]){
  assert.throws(()=>QuestionSession.create(tracked,{mode:'train',
   refs:[ref],sessionId:invalid}),/Invalid session ID/);
 }
 assert.equal(reads,0,'invalid identity must not present private questions');
 const valid=QuestionSession.create(tracked,{mode:'train',
  refs:[ref],sessionId:'class:ö-lesson'});
 assert.equal(valid.current().question.instanceId,'class:ö-lesson:0');
 assert.equal(reads,1);
});

test('standalone sessions capture detailed evidence before an assessor can mutate it',()=>{
 const {engine,ref}=registry();
 const detailed=engine.assessDetailed(ref,42);
 const adapter={present:(...args)=>engine.present(...args),
  assess:(...args)=>engine.assess(...args),
  assessDetailed:()=>detailed};
 const round=QuestionSession.create(adapter,{mode:'train',
  refs:[ref],sessionId:'captured-assessment'});
 assert.equal(round.answer(42).accepted,true);
 detailed.evidence.skillIds[0]='forged-skill';
 detailed.evaluation.level='incorrect';
 detailed.evaluation.reason='A later private mutation';
 round.next();
 const result=round.finish();
 assert.equal(result.correct,1);
 assert.deepEqual(result.assessments[0].evidence.skillIds,['multiplication']);
 assert.equal(result.assessments[0].evaluation.level,'correct');
 assert.equal(result.assessments[0].evaluation.reason,undefined);
 assert.equal(result.evidence[0].assessment.evidence.skillIds[0],
  'multiplication');
});

test('standalone finish is retryable after a failed evidence summary projection',()=>{
 const {engine,ref}=registry();
 const round=QuestionSession.create(engine,{mode:'train',
  refs:[ref],sessionId:'atomic-finish'});
 assert.equal(round.answer(42).accepted,true);
 round.next();
 const Assessment=require('../index').Assessment;
 const original=Assessment.summarize;
 try{
  Assessment.summarize=()=>{throw Error('Synthetic summary failure');};
  assert.throws(()=>round.finish(),/Synthetic summary failure/);
  assert.equal(round.snapshot().finished,false);
 }finally{Assessment.summarize=original;}
 const result=round.finish();
 assert.equal(result.correct,1);
 assert.equal(result.assessmentSummary.total,1);
 assert.equal(round.snapshot().finished,true);
 assert.throws(()=>round.finish(),/Round already finished/);
});

test('standalone current refuses sparse or malformed private skill inventories',()=>{
 const {engine,ref}=registry();
 const badSkills=[[, 'multiplication'],[],['../private'],
  ['multiplication',null],Array(65).fill('multiplication')];
 for(const skills of badSkills){
  const custom={present:(...args)=>({...engine.present(...args),skillIds:skills}),
   assess:(...args)=>engine.assess(...args)};
  const session=QuestionSession.create(custom,{mode:'train',
   refs:[ref],sessionId:'skills-contract'});
  assert.throws(()=>session.current(),/Invalid question presentation/);
  assert.equal(session.snapshot().answered,0);
 }
 const valid=QuestionSession.create(engine,{mode:'train',refs:[ref],
  sessionId:'skills-valid'});
 assert.deepEqual(valid.current().question.skillIds,['multiplication']);
});

test('standalone custom presentations refuse unsafe prompt and situation text',()=>{
 const {engine,ref}=registry();
 const controls=[
  present=>{present.prompt='Bad '+String.fromCharCode(0x202e);},
  present=>{present.stimulus='Bad'+String.fromCharCode(0x200b);},
  present=>{present.prompt='Not'+String.fromCharCode(0x200d)+'joined';},
  present=>{present.prompt='  ';},
  present=>{present.stimulus=42;}
 ];
 for(const alter of controls){
  const custom={present:(...args)=>{const p=engine.present(...args);
   alter(p);return p;},assess:(...args)=>engine.assess(...args)};
  const session=QuestionSession.create(custom,{mode:'train',refs:[ref]});
  assert.throws(()=>session.current(),/Invalid question presentation/);
 }
 const custom={present:(...args)=>({...engine.present(...args),
  prompt:'A teacher 👩🏽‍💻 helps 👨‍👩‍👧'}),
  assess:(...args)=>engine.assess(...args)};
 const good=QuestionSession.create(custom,{mode:'train',refs:[ref]});
 assert.ok(good.current().question.prompt.includes('👩🏽‍💻'));
});

test('standalone option projections validate IDs, labels, and selection counts',()=>{
 const {engine,ref}=registry();
 const clean=()=>({kind:'single-choice',options:[
  {id:'public-one',label:'One'},
  {id:'public-two',label:'Two'}]});
 const invalid=[
  s=>{s.options[1].label='Hidden'+String.fromCharCode(0x202e);},
  s=>{s.options[1].id='public-one';},
  s=>{s.options[1].label='  ONE  ';},
  s=>{s.options[0].label='One   two';s.options[1].label='one two';},
  s=>{s.options[0].id='../key';},
  s=>{delete s.options[0];},
  s=>{s.kind='multi-select';s.selectionCount=2;},
  s=>{delete s.options;},
  s=>{s.kind='numeric';}
 ];
 for(const mutate of invalid){
  const spec=clean();mutate(spec);
  const registry={present:(...args)=>({...engine.present(...args),
   responseSpec:spec}),assess:(...args)=>engine.assess(...args)};
  const round=QuestionSession.create(registry,{mode:'train',refs:[ref]});
  assert.throws(()=>round.current(),/Invalid question presentation/);
 }
 const correct={present:(...args)=>({...engine.present(...args),
  responseSpec:clean()}),assess:(...args)=>engine.assess(...args)};
 assert.equal(QuestionSession.create(correct,{mode:'train',refs:[ref]})
  .current().question.responseSpec.options.length,2);
});

test('standalone projections pin fields before validating injected getters',()=>{
 const {engine,ref}=registry();
 const make=alter=>QuestionSession.create({
  present:(...args)=>{const p=engine.present(...args);alter(p);return p;},
  assess:(...args)=>engine.assess(...args)},
  {mode:'train',refs:[ref],sessionId:'getter-safe'}).current().question;
 let n=0;
 const prompt=make(p=>Object.defineProperty(p,'prompt',{get:()=>
  ++n===1?'Safe prompt':'Hidden'+String.fromCharCode(0x202e)}));
 assert.equal(prompt.prompt,'Safe prompt');
 n=0;
 const context=make(p=>Object.defineProperty(p,'stimulus',{get:()=>
  ++n<=3?'Safe context':'Hidden'+String.fromCharCode(0x202e)}));
 assert.equal(context.stimulus,'Safe context');
 n=0;
 const skills=make(p=>Object.defineProperty(p,'skillIds',{get:()=>
  ++n<=4?['multiplication']:['forged-skill']}));
 assert.deepEqual(skills.skillIds,['multiplication']);
 n=0;
 const count=make(p=>{
  const spec={kind:'multi-select',options:[
   {id:'public-one',label:'One'},{id:'public-two',label:'Two'}]};
  Object.defineProperty(spec,'selectionCount',{get:()=>++n<=3?1:99});
  p.responseSpec=spec;
 });
 assert.equal(count.responseSpec.selectionCount,1);
});

test('fallback assessor cannot leak private extras or mutate accepted grading',()=>{
 const {engine,ref}=registry();
 for(const mode of ['train','test']){
  const grade={status:'correct',correctOptionId:'private-answer',
   assessmentSpec:{expected:42}};
  const adapter={present:(...args)=>engine.present(...args),assess:()=>grade};
  const round=QuestionSession.create(adapter,{mode,refs:[ref],
   sessionId:'fallback-sealed'});
  const accepted=round.answer(42);
  assert.equal(accepted.accepted,true);
  if(mode==='train')assert.deepEqual(accepted.feedback,{status:'correct'});
  else assert.equal(accepted.feedback,null);
  assert.equal(JSON.stringify(accepted).includes('private-answer'),false);
  grade.status='incorrect';
  round.next();
  const result=round.finish();
  assert.equal(result.correct,1);
  assert.equal(result.incorrect,0);
  assert.equal(JSON.stringify(result).includes('private-answer'),false);
 }
});
