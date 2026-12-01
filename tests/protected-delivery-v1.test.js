'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {ProtectedDelivery:Delivery,PublicQuestion:Public}=require('../index');
function fixture(overrides={}){
 let serverTime=1000000,graded=0,revealed=0,plans=0;
 const displayed=new Map();
 const bank={
  async plan({bankId,requestedCount}){
   plans+=1;
   return Array.from({length:requestedCount},(_,n)=>({
    bankId,id:'question-'+(n+1),revision:1
   }));
  },
  async present({ref,instanceId}){
   revealed+=1;
   return {
    instanceId,ref,
    prompt:'Select the best matching answer.',
    responseSpec:{kind:'single-choice',options:[
      {id:'option-a',label:'Left',correct:false,weight:0.25},
      {id:'option-b',label:'Right',correct:true,weight:0.75}
    ]},
    assessmentSpec:{correctOptionId:'option-b'},
    secretKey:'PRIVATE_KEY'
   };
  },
  async grade({answer}){
   graded+=1;
   return {status:answer==='option-b'?'correct':'incorrect',
     secret:'DO_NOT_SHARE_PRIVATE_RUBRIC'};
  }
 };
 const authenticate=async(context)=>{
  if(context?.token==='alice')return {tenantId:'school',subjectId:'alice'};
  if(context?.token==='bob')return {tenantId:'school',subjectId:'bob'};
  throw new Error('secret auth stack trace');
 };
 const clock=()=>serverTime;
 const settings={
  maxQuestionsPerSession:100,
  minRevealIntervalMs:30000,
  maxRevealsPerHour:60,
  maxRevealsPerDay:120,
  maxSessionsPerDay:2,
  sessionTtlMs:6*60*60*1000,
  maxInvalidSubmissions:4,
  ...overrides.limits
 };
 const gate=Delivery.createProtectedDelivery({
  authenticate,bank,store:Delivery.createInMemoryStore(),
  now:clock,limits:settings,allowInMemoryForTests:true
 });
 const forAlice=()=>({context:{token:'alice'}});
 const create=(count=100,mode='train',context={token:'alice'})=>gate.createSession({
  context,bankId:'physics',requestedCount:count,mode});
 const issue=async(sessionId,context={token:'alice'})=>{
  const result=await gate.nextQuestion({context,sessionId});
  if(result.status==='question')
   displayed.set(result.question.instanceId,result.question);
  return result;
 };
 const answer=(sessionId,instanceId,response='option-b',context={token:'alice'})=>{
  const label=response==='option-b'?'Right':
    response==='option-a'?'Left':null;
  const visible=displayed.get(instanceId);
  const selected=label&&visible?.responseSpec.options.find(x=>x.label===label);
  return gate.submitAnswer({context,sessionId,instanceId,
    response:selected?selected.id:response});
 };
 return {gate,bank,create,issue,answer,forAlice,
  advance:ms=>{serverTime+=ms},
  time:()=>serverTime,
  counts:()=>({graded,revealed,plans})};
}
const errorCode=code=>err=>err&&err.code===code;
test('one-question delivery: requesting 100 never discloses the plan or 100 questions',async()=>{
 const f=fixture();
 const started=await f.create(100);
 assert.equal(started.status,'started');
 assert.equal(started.progress.requested,100);
 assert.equal(JSON.stringify(started).includes('question-'),false);
 const first=await f.issue(started.sessionId);
 assert.equal(first.status,'question');
 assert.equal(first.progress.issued,1);
 assert.equal(first.progress.answered,0);
 const text=JSON.stringify(first);
 assert.equal(text.includes('question-1'),false); // hidden private ref
 assert.equal(text.includes('option-a'),false);
 assert.equal(text.includes('option-b'),false);
 assert.equal(first.question.responseSpec.options.every(x=>
   /^choice-[a-f0-9]{32}$/.test(x.id)),true);
 for(const secret of ['"ref"','assessmentSpec','correctOptionId',
    '"correct":true','weight','PRIVATE_KEY','DO_NOT_SHARE_PRIVATE_RUBRIC'])
  assert.equal(text.includes(secret),false,secret);
 const repeated=await f.issue(started.sessionId);
 assert.equal(repeated.resumed,true);
 assert.equal(repeated.question.instanceId,first.question.instanceId);
 assert.equal(f.counts().revealed,1);
 assert.deepEqual(Object.keys(first.question).sort(),
  ['schemaVersion','sessionId','instanceId','prompt','responseSpec','media'].sort());
});
test('server timer blocks high-speed scraping even when user selects 100',async()=>{
 const f=fixture();
 const s=await f.create(100);
 const first=await f.issue(s.sessionId);
 await f.answer(s.sessionId,first.question.instanceId);
 await assert.rejects(f.issue(s.sessionId),err=>
   err.code==='cooldown'&&err.retryAfterMs===30000);
 const many=await Promise.allSettled(Array.from({length:100},()=>f.issue(s.sessionId)));
 assert.equal(many.filter(x=>x.status==='fulfilled').length,0);
 assert.equal(f.counts().revealed,1);
 f.advance(29999);
 await assert.rejects(f.issue(s.sessionId),errorCode('cooldown'));
 f.advance(1);
 const next=await f.issue(s.sessionId);
 assert.equal(next.progress.issued,2);
 assert.equal(f.counts().revealed,2);
});
test('caller-supplied timestamps cannot bypass the server clock',async()=>{
 const f=fixture();
 const s=await f.create(2);
 const q=await f.issue(s.sessionId);
 await f.answer(s.sessionId,q.question.instanceId);
 await assert.rejects(f.gate.nextQuestion({context:{token:'alice'},
  sessionId:s.sessionId,now:999999999999,elapsedMs:100000}),
  errorCode('cooldown'));
});
test('parallel next calls do not issue many questions or duplicate quota usage',async()=>{
 const f=fixture();
 const s=await f.create(4);
 const responses=await Promise.all(Array.from({length:20},()=>f.issue(s.sessionId)));
 assert.equal(responses.every(x=>x.question.instanceId===
   responses[0].question.instanceId),true);
 assert.equal(f.counts().revealed,1);
 assert.equal((await f.gate.summary({context:{token:'alice'},
  sessionId:s.sessionId})).progress.issued,1);
});
test('authentication and session ownership are mandatory on every operation',async()=>{
 const f=fixture();
 await assert.rejects(f.gate.createSession({context:{token:'fake'},
   bankId:'physics',requestedCount:1}),errorCode('unauthorized'));
 const s=await f.create(2);
 await assert.rejects(f.issue(s.sessionId,{token:'bob'}),errorCode('session_not_found'));
 await assert.rejects(f.answer(s.sessionId,'invalid', 'option-b',
  {token:'bob'}),errorCode('session_not_found'));
 await assert.rejects(f.gate.summary({context:{token:'bob'},
  sessionId:s.sessionId}),errorCode('session_not_found'));
 await assert.rejects(f.issue('A'.repeat(43)),errorCode('session_not_found'));
});
test('only one active session and a daily start cap stop session farming',async()=>{
 const f=fixture({limits:{maxSessionsPerDay:1}});
 const s=await f.create(1);
 await assert.rejects(f.create(1),errorCode('session_quota'));
 const q=await f.issue(s.sessionId);
 await f.answer(s.sessionId,q.question.instanceId);
 await assert.rejects(f.create(1),errorCode('session_quota'));
 const f2=fixture();
 await f2.create(1);
 await assert.rejects(f2.create(1),errorCode('active_session_exists'));
});
test('session limit rejects 101 questions and invalid counts, but allows 100',async()=>{
 const f=fixture();
 for(const count of [0,101,-1,2.5,'100',NaN,Infinity]){
  await assert.rejects(f.create(count),errorCode('invalid_session_request'));
 }
 const s=await f.create(100);
 assert.equal(s.progress.requested,100);
});
test('hourly and daily budgets are enforced across question issuances',async()=>{
 const f=fixture({limits:{
  maxRevealsPerHour:2,maxRevealsPerDay:2,
  minRevealIntervalMs:10000,sessionTtlMs:2*60*60*1000
 }});
 const s=await f.create(3);
 for(let i=0;i<2;i++){
  const q=await f.issue(s.sessionId);
  await f.answer(s.sessionId,q.question.instanceId);
  f.advance(10000);
 }
 await assert.rejects(f.issue(s.sessionId),errorCode('hourly_quota'));
 f.advance(60*60*1000);
 await assert.rejects(f.issue(s.sessionId),errorCode('daily_quota'));
 assert.equal(f.counts().revealed,2);
});
test('answers are single-use and instance-bound, with no raw responses returned',async()=>{
 const f=fixture();
 const s=await f.create(2);
 const q=await f.issue(s.sessionId);
 await assert.rejects(f.answer(s.sessionId,'invalid','option-b'),
  errorCode('question_not_active'));
 const grade=await f.answer(s.sessionId,q.question.instanceId,'option-b');
 assert.equal(grade.status,'recorded');
 assert.equal(grade.feedback.status,'correct');
 assert.equal(JSON.stringify(grade).includes('DO_NOT_SHARE'),false);
 assert.equal((await f.answer(s.sessionId,q.question.instanceId)).status,
   'already_recorded');
 assert.equal(f.counts().graded,1);
});
test('exam mode hides feedback until all questions are completed',async()=>{
 const f=fixture();
 const s=await f.create(2,'test');
 const q1=await f.issue(s.sessionId);
 const grade1=await f.answer(s.sessionId,q1.question.instanceId,'option-b');
 assert.equal('feedback' in grade1,false);
 const incomplete=await f.gate.summary({context:{token:'alice'},
  sessionId:s.sessionId});
 assert.equal('results' in incomplete,false);
 f.advance(30000);
 const q2=await f.issue(s.sessionId);
 const grade2=await f.answer(s.sessionId,q2.question.instanceId,'option-a');
 assert.equal('feedback' in grade2,false);
 const end=await f.gate.summary({context:{token:'alice'},sessionId:s.sessionId});
 assert.deepEqual(end.results,{
  correct:1,incorrect:1,partial:0,'needs-review':0,ungraded:0});
 assert.equal(end.status,'completed');
 assert.equal('question' in end,false);
 assert.equal((await f.issue(s.sessionId)).status,'completed');
});
test('invalid submissions are bounded and never unlock another question',async()=>{
 const f=fixture({limits:{maxInvalidSubmissions:2}});
 const s=await f.create(2);
 const q=await f.issue(s.sessionId);
 const one=await f.answer(s.sessionId,q.question.instanceId,{'object':'malformed'});
 assert.equal(one.status,'invalid_answer');
 const two=await f.answer(s.sessionId,q.question.instanceId,
  'x'.repeat(9999));
 assert.equal(two.status,'invalid_answer');
 assert.equal(two.remainingSubmissions,0);
 await assert.rejects(f.answer(s.sessionId,q.question.instanceId,'option-b'),
  errorCode('invalid_answer_limit'));
 const still=await f.issue(s.sessionId);
 assert.equal(still.question.instanceId,q.question.instanceId);
 assert.equal(f.counts().graded,0);
});
test('private bank errors fail closed and never leak internal details',async()=>{
 const f=fixture();
 const original=f.bank.present;
 f.bank.present=async()=>{throw Error('db password is 123')};
 const s=await f.create(2);
 await assert.rejects(f.issue(s.sessionId),err=>
  err.code==='private_bank_unavailable'&&!err.message.includes('password'));
 assert.equal((await f.gate.summary({context:{token:'alice'},
  sessionId:s.sessionId})).progress.issued,0);
 f.bank.present=original;
 const q=await f.issue(s.sessionId);
 assert.equal(q.progress.issued,1);
 const grade=f.bank.grade;
 f.bank.grade=async()=>{throw Error('proprietary rubric secret')};
 await assert.rejects(f.answer(s.sessionId,q.question.instanceId),
  err=>err.code==='private_grading_unavailable'&&
    !err.message.includes('secret'));
 f.bank.grade=grade;
 assert.equal((await f.answer(s.sessionId,q.question.instanceId)).status,'recorded');
});
test('bank plan mismatch and duplicate refs reject before session creation',async()=>{
 const f=fixture();
 const old=f.bank.plan;
 f.bank.plan=async()=>[{bankId:'private',id:'q-one',revision:1}];
 await assert.rejects(f.create(1),errorCode('private_bank_unavailable'));
 f.bank.plan=async()=>Array(2).fill({bankId:'physics',id:'q-one',revision:1});
 await assert.rejects(f.create(2),errorCode('private_bank_unavailable'));
 f.bank.plan=old;
 const s=await f.create(2);
 assert.equal(s.progress.requested,2);
});
test('a session plan cannot repeat one question through different revisions',async()=>{
 const f=fixture();
 f.bank.plan=async()=>[
  {bankId:'physics',id:'same-question',revision:1},
  {bankId:'physics',id:'same-question',revision:2}
 ];
 await assert.rejects(f.create(2),errorCode('private_bank_unavailable'));
 assert.equal(f.counts().revealed,0);
 // A rejected private plan must not consume the account's session quota.
 f.bank.plan=async()=>[
  {bankId:'physics',id:'question-one',revision:1},
  {bankId:'physics',id:'question-two',revision:2}
 ];
 const started=await f.create(2);
 assert.equal(started.progress.requested,2);
});

test('private media must be an authorized expiring asset path',()=>{
 const p={
  instanceId:'opaque-instance',ref:{bankId:'radiology',id:'scan-1',revision:1},
  prompt:'What structure?',responseSpec:{kind:'numeric'}
 };
 assert.throws(()=>Public.toProtectedQuestion(p,{sessionId:'s',
  media:[{id:'img-1',type:'image',url:'https://cdn.example.org/secret.jpg',
   alt:'Example'}]}),/authorized expiring/);
 const q=Public.toProtectedQuestion(p,{sessionId:'s',
  media:[{id:'img-1',type:'image',url:'/api/learning/media/'+
   'A'.repeat(40),alt:'Example'}]});
 assert.equal(q.media.length,1);
 assert.equal('ref' in q,false);
 assert.equal(q.schemaVersion,'learning-protected-question.v1');
});
test('reverse time changes fail closed; request timestamps cannot rewind quotas',async()=>{
 const f=fixture();
 const s=await f.create(2);
 const q=await f.issue(s.sessionId);
 await f.answer(s.sessionId,q.question.instanceId);
 f.advance(-100);
 await assert.rejects(f.issue(s.sessionId),errorCode('clock_regressed'));
 f.advance(100);
 await assert.rejects(f.issue(s.sessionId),errorCode('cooldown'));
});
test('test memory adapter cannot silently be used for production',()=>{
 assert.throws(()=>Delivery.createProtectedDelivery({
  authenticate:async()=>({tenantId:'org',subjectId:'user'}),
  bank:{plan:async()=>[],present:async()=>{},grade:async()=>({status:'correct'})},
  store:Delivery.createInMemoryStore()
 }),errorCode('non_durable_store'));
});
test('the API does not expose bulk questions, private plans or a client clock control',()=>{
 const exposed=Object.keys(Delivery.createProtectedDelivery({
  authenticate:async()=>({tenantId:'org',subjectId:'user'}),
  bank:{plan:async()=>[],present:async()=>{},grade:async()=>({status:'correct'})},
  store:Delivery.createInMemoryStore(),allowInMemoryForTests:true
 }));
 assert.deepEqual(exposed,['createSession','nextQuestion','submitAnswer','summary']);
});

test('global cooldown follows the same account across completed sessions',async()=>{
 const f=fixture();
 const first=await f.create(1);
 const q=await f.issue(first.sessionId);
 await f.answer(first.sessionId,q.question.instanceId);
 const second=await f.create(1);
 await assert.rejects(f.issue(second.sessionId),errorCode('cooldown'));
 f.advance(30000);
 const later=await f.issue(second.sessionId);
 assert.equal(later.progress.issued,1);
 assert.equal(f.counts().revealed,2);
});
test('the security interval cannot be weakened to 1 second by configuration',()=>{
 assert.throws(()=>fixture({limits:{minRevealIntervalMs:1000}}),
  errorCode('invalid_limits'));
});
test('an expired active session cannot be resumed by guessing its ID',async()=>{
 const f=fixture({limits:{sessionTtlMs:60000}});
 const s=await f.create(2);
 await f.issue(s.sessionId);
 f.advance(60000);
 await assert.rejects(f.issue(s.sessionId),errorCode('session_not_found'));
});
test('a second principal has its own quota, making external anti-sybil protection mandatory',async()=>{
 const f=fixture();
 const alice=await f.create(1);
 const bob=await f.create(1,'train',{token:'bob'});
 const q1=await f.issue(alice.sessionId);
 const q2=await f.issue(bob.sessionId,{token:'bob'});
 assert.notEqual(q1.question.instanceId,q2.question.instanceId);
 assert.equal(f.counts().revealed,2);
});

test('client choice IDs are per-instance, opaque, and translated only for private grading',async()=>{
 const f=fixture();
 const s=await f.create(2);
 const a=await f.issue(s.sessionId);
 const firstOptions=a.question.responseSpec.options.map(o=>o.id);
 assert.equal(firstOptions.some(x=>x==='option-a'||x==='option-b'),false);
 await f.answer(s.sessionId,a.question.instanceId,'option-b');
 f.advance(30000);
 const b=await f.issue(s.sessionId);
 const nextOptions=b.question.responseSpec.options.map(o=>o.id);
 assert.equal(nextOptions.some(id=>firstOptions.includes(id)),false);
 assert.equal((await f.answer(s.sessionId,b.question.instanceId,'option-a'))
   .feedback.status,'incorrect');
 assert.deepEqual((await f.gate.summary({context:{token:'alice'},
   sessionId:s.sessionId})).results,{
    correct:1,incorrect:1,partial:0,'needs-review':0,ungraded:0
   });
});
test('client cannot send the private canonical ID directly to infer the answer',async()=>{
 const f=fixture();
 const s=await f.create(1);
 const q=await f.issue(s.sessionId);
 const result=await f.gate.submitAnswer({context:{token:'alice'},
   sessionId:s.sessionId,instanceId:q.question.instanceId,response:'option-b'});
 assert.equal(result.status,'invalid_answer');
 assert.equal(f.counts().graded,0);
 assert.equal((await f.answer(s.sessionId,q.question.instanceId))
   .feedback.status,'correct');
});

test('ordering questions use opaque choices and are graded in the original semantic order',async()=>{
 let serverTime=1000000,gradedAnswer;
 const bank={
  async plan(){return [{bankId:'logic',id:'order-1',revision:1}]},
  async present(){return {
   prompt:'Sort three steps into order',
   responseSpec:{kind:'ordering',options:[
    {id:'step-one',label:'First'},
    {id:'step-two',label:'Second'},
    {id:'step-three',label:'Third'}
   ]},correctOrder:['step-one','step-two','step-three']
  }},
  async grade({answer}){
   gradedAnswer=answer;
   return {status:JSON.stringify(answer)===
    JSON.stringify(['step-one','step-two','step-three'])?'correct':'incorrect'};
  }
 };
 const gate=Delivery.createProtectedDelivery({
  authenticate:async()=>({tenantId:'synthetic',subjectId:'learner'}),
  bank,store:Delivery.createInMemoryStore(),now:()=>serverTime,
  allowInMemoryForTests:true
 });
 const s=await gate.createSession({context:{},bankId:'logic',requestedCount:1});
 const issued=await gate.nextQuestion({context:{},sessionId:s.sessionId});
 assert.equal(issued.question.responseSpec.options.every(x=>
  x.id.startsWith('choice-')),true);
 const ordered=['First','Second','Third'].map(label=>
  issued.question.responseSpec.options.find(x=>x.label===label).id);
 const recorded=await gate.submitAnswer({context:{},sessionId:s.sessionId,
  instanceId:issued.question.instanceId,response:ordered});
 assert.equal(recorded.feedback.status,'correct');
 assert.deepEqual(gradedAnswer,['step-one','step-two','step-three']);
});
test('numeric answers remain numeric and protected images never expose source asset IDs',async()=>{
 let received;
 const bank={
  async plan(){return [{bankId:'math',id:'problem-1',revision:1}]},
  async present(){return {
   prompt:'What is six times seven?',responseSpec:{kind:'numeric'},
   media:[{id:'private-asset-src',type:'image',
    url:'/api/learning/media/'+'Q'.repeat(40),alt:'Simple diagram'}]
  }},
  async grade({answer}){received=answer;return {status:answer===42?'correct':'incorrect'}}
 };
 const gate=Delivery.createProtectedDelivery({
  authenticate:async()=>({tenantId:'synthetic',subjectId:'learner'}),
  bank,store:Delivery.createInMemoryStore(),allowInMemoryForTests:true
 });
 const s=await gate.createSession({context:{},bankId:'math',requestedCount:1});
 const issued=await gate.nextQuestion({context:{},sessionId:s.sessionId});
 assert.equal(issued.question.media[0].id,'image-1');
 assert.equal(JSON.stringify(issued).includes('private-asset-src'),false);
 const res=await gate.submitAnswer({context:{},sessionId:s.sessionId,
  instanceId:issued.question.instanceId,response:42});
 assert.equal(res.feedback.status,'correct');
 assert.equal(received,42);
});

test('a nominal production store without declared cross-worker durability is rejected',()=>{
 const mockBank={
  plan:async()=>[],present:async()=>({}),grade:async()=>({status:'correct'})
 };
 assert.throws(()=>Delivery.createProtectedDelivery({
  authenticate:async()=>({tenantId:'school',subjectId:'learner'}),
  bank:mockBank,store:{transact:async()=>({})}
 }),errorCode('non_durable_store'));
 assert.throws(()=>Delivery.createProtectedDelivery({
  authenticate:async()=>({tenantId:'school',subjectId:'learner'}),
  bank:mockBank,store:{
   transact:async()=>({}),
   capabilities:{atomicAccountTransactions:true,durableAcrossRestarts:true}
  }
 }),errorCode('non_durable_store'));
});


test('authenticated identity controls fail before account storage or private bank access',async()=>{
 for(const identity of [
  {tenantId:'  ',subjectId:'learner'},
  {tenantId:'school',subjectId:'   '},
  {tenantId:'school\u202e',subjectId:'learner'},
  {tenantId:'school',subjectId:'learner\u200dsecret'},
  {tenantId:'school\u0085',subjectId:'learner'},
  {tenantId:'school',subjectId:'learner\u00ad'},
  {tenantId:' school',subjectId:'learner'},
  {tenantId:'school ',subjectId:'learner'},
  {tenantId:'school',subjectId:' learner'},
  {tenantId:'school',subjectId:'learner '},
  {tenantId:'school\u061c',subjectId:'learner'}
 ]){
  let accessed=0;
  const gate=Delivery.createProtectedDelivery({
   authenticate:async()=>identity,
   store:{developmentOnly:true,async transact(){accessed++;throw Error('storage');}},
   bank:{async plan(){accessed++;return []},async present(){},async grade(){}},
   allowInMemoryForTests:true,now:()=>1000000
  });
  await assert.rejects(gate.createSession({context:{},bankId:'physics',
   requestedCount:1}),e=>e.code==='unauthorized');
  assert.equal(accessed,0,'untrusted identity reached the account store');
 }
});


test('sparse private plans are rejected without consuming a protected session quota',async()=>{
 const f=fixture();
 f.bank.plan=async()=>[
  {bankId:'physics',id:'question-one',revision:1},,
 ];
 await assert.rejects(f.create(2),errorCode('private_bank_unavailable'));
 f.bank.plan=async()=>[
  {bankId:'physics',id:'question-one',revision:1},
  {bankId:'physics',id:'question-two',revision:1}
 ];
 const started=await f.create(2);
 assert.equal(started.status,'started');
 assert.equal(started.progress.requested,2);
});

test('oversized private images fail before mapping and leave question retryable',async()=>{
 const f=fixture();
 const original=f.bank.present;
 const huge=new Array(1000);
 huge.map=()=>{throw Error('private media map must not be invoked');};
 f.bank.present=async args=>({...await original(args),media:huge});
 const session=await f.create(1);
 await assert.rejects(f.issue(session.sessionId),
  errorCode('unsafe_public_projection'));
 // Failure cannot consume the session's question cursor or reveal quota.
 f.bank.present=original;
 const issued=await f.issue(session.sessionId);
 assert.equal(issued.progress.issued,1);
 assert.equal(issued.question.responseSpec.options.length,2);
});

test('untrusted store and bank error codes are never exposed to callers',async()=>{
 const auth=async()=>({tenantId:'school',subjectId:'learner'});
 const suppliedError=code=>{
  const error=new Error('PRIVATE database or bank detail: password');
  error.code=code;
  return error;
 };
 const store={
  developmentOnly:true,
  async transact(){throw suppliedError('SQLITE_PRIVATE_TABLE_DETAIL')}
 };
 const simpleBank={
  async plan(){return [{bankId:'physics',id:'question-1',revision:1}]},
  async present(){return {prompt:'Synthetic prompt',responseSpec:{kind:'numeric'}}},
  async grade(){return {status:'correct'}}
 };
 const delivery=Delivery.createProtectedDelivery({
  authenticate:auth,bank:simpleBank,store,now:()=>1000000,
  allowInMemoryForTests:true
 });
 await assert.rejects(delivery.createSession({
  context:{},bankId:'physics',requestedCount:1
 }),error=>error.code==='service_unavailable'&&
  !error.message.includes('PRIVATE')&&!error.message.includes('SQLITE'));
 const bank={...simpleBank,async plan(){
  throw suppliedError('unauthorized');
 }};
 const healthy=Delivery.createProtectedDelivery({
  authenticate:auth,bank,store:Delivery.createInMemoryStore(),
  now:()=>1000000,allowInMemoryForTests:true
 });
 await assert.rejects(healthy.createSession({
  context:{},bankId:'physics',requestedCount:1
 }),error=>error.code==='private_bank_unavailable'&&
  !error.message.includes('PRIVATE')&&!error.message.includes('password'));
});

test('protected planning uses actual array slots, not a forged map or iterator',async()=>{
 const f=fixture();
 const physical=[{bankId:'medicine',id:'sensitive-question',revision:1}];
 let overriddenMapCalls=0,iterCalls=0;
 physical.map=()=>{
  overriddenMapCalls++;
  return [{bankId:'physics',id:'invented-safe-question',revision:1}];
 };
 physical[Symbol.iterator]=function*(){
  iterCalls++;yield {bankId:'physics',id:'forged-question',revision:1};
 };
 f.bank.plan=async()=>physical;
 await assert.rejects(f.create(1),errorCode('private_bank_unavailable'));
 assert.equal(overriddenMapCalls,0);
 assert.equal(iterCalls,0);
 // A legitimate private plan is still accepted if its array methods
 // have been replaced by unrelated adapter code.
 const allowed=[{bankId:'physics',id:'question-one',revision:1}];
 allowed.map=()=>{throw Error('map must not run')};
 allowed[Symbol.iterator]=function*(){throw Error('iterator must not run')};
 f.bank.plan=async()=>allowed;
 const started=await f.create(1);
 assert.equal(started.status,'started');
 assert.equal(started.progress.requested,1);
});

test('protected delivery refuses iterator-forged options before issuing a question',async()=>{
 const f=fixture();
 const original=f.bank.present;
 let iterCalls=0;
 const physical=[{id:'INVALID private option',label:'Hidden'},
  {id:'option-b',label:'Visible'}];
 physical[Symbol.iterator]=function*(){
  iterCalls++;
  yield {id:'option-a',label:'Left'};
  yield {id:'option-b',label:'Right'};
 };
 f.bank.present=async args=>({
  ...await original(args),
  responseSpec:{kind:'single-choice',options:physical}
 });
 const session=await f.create(1);
 await assert.rejects(f.issue(session.sessionId),
  errorCode('unsafe_public_projection'));
 assert.equal(iterCalls,0,'bank iterator cannot substitute physical options');
 f.bank.present=original;
 const issued=await f.issue(session.sessionId);
 assert.equal(issued.question.responseSpec.options.length,2);
});
test('protected presentation captures canonical option getters exactly once',async()=>{
 const f=fixture();
 let reads=0,gradeAnswer;
 f.bank.present=async()=>({
  prompt:'Pick a synthetic word',responseSpec:{kind:'single-choice',
   options:[{get id(){
    reads++;return reads===1?'option-a':'replaced-private-answer';
   },label:'Left'},{id:'option-b',label:'Right'}]}
 });
 f.bank.grade=async({answer})=>{
  gradeAnswer=answer;return {status:'correct'};
 };
 const session=await f.create(1);
 const issued=await f.issue(session.sessionId);
 assert.equal(reads,1);
 const left=issued.question.responseSpec.options.find(x=>x.label==='Left');
 assert.ok(left);
 await f.gate.submitAnswer({context:{token:'alice'},sessionId:session.sessionId,
  instanceId:issued.question.instanceId,response:left.id});
 assert.equal(gradeAnswer,'option-a');
 assert.equal(reads,1,'grading must use captured canonical ID, not re-read getter');
});

test('protected ordering binds grading to physical opaque answer entries',async()=>{
 let answerAtBank,gradeCalls=0;
 const ref={bankId:'logic',id:'ordered-one',revision:1};
 const gate=Delivery.createProtectedDelivery({
  authenticate:async()=>({tenantId:'school',subjectId:'learner'}),
  bank:{
   async plan(){return [ref]},
   async present(){return {prompt:'Order two steps',
    responseSpec:{kind:'ordering',options:[
     {id:'step-a',label:'First'},{id:'step-b',label:'Second'}]}}},
   async grade({answer}){gradeCalls++;answerAtBank=answer;return{status:'correct'}}
  },store:Delivery.createInMemoryStore(),allowInMemoryForTests:true,
  now:()=>1000000
 });
 const session=await gate.createSession({context:{},bankId:'logic',requestedCount:1});
 const issued=await gate.nextQuestion({context:{},sessionId:session.sessionId});
 const physical=issued.question.responseSpec.options.map(option=>option.id);
 const expectedCanonical=issued.question.responseSpec.options.map(option=>
  option.label==='First'?'step-a':'step-b');
 const forged=[...physical];let mapped=0,iterated=0,everyCalled=0;
 forged.map=()=>{mapped++;return ['private-invented','private-invented']};
 forged.every=()=>{everyCalled++;return true};
 forged[Symbol.iterator]=function*(){iterated++;yield 'forged'};
 const recorded=await gate.submitAnswer({context:{},
  sessionId:session.sessionId,instanceId:issued.question.instanceId,
  response:forged});
 assert.equal(recorded.status,'recorded');
 assert.deepEqual(answerAtBank,expectedCanonical);
 assert.equal(gradeCalls,1);
 assert.deepEqual([mapped,iterated,everyCalled],[0,0,0]);
});
test('forged array methods cannot validate physically invalid protected responses',async()=>{
 let gradeCalls=0;
 const gate=Delivery.createProtectedDelivery({
  authenticate:async()=>({tenantId:'school',subjectId:'learner'}),
  bank:{
   async plan(){return [{bankId:'logic',id:'ordered-one',revision:1}]},
   async present(){return {prompt:'Order two steps',
    responseSpec:{kind:'ordering',options:[
     {id:'step-a',label:'First'},{id:'step-b',label:'Second'}]}}},
   async grade(){gradeCalls++;return{status:'correct'}}
  },store:Delivery.createInMemoryStore(),allowInMemoryForTests:true,
  now:()=>1000000
 });
 const session=await gate.createSession({context:{},bankId:'logic',requestedCount:1});
 const issued=await gate.nextQuestion({context:{},sessionId:session.sessionId});
 const ids=issued.question.responseSpec.options.map(option=>option.id);
 const falseAnswer=['wrong','wrong'];
 falseAnswer[Symbol.iterator]=function*(){yield ids[0];yield ids[1]};
 falseAnswer.every=()=>true;
 falseAnswer.map=()=>['step-a','step-b'];
 const invalid=await gate.submitAnswer({context:{},
  sessionId:session.sessionId,instanceId:issued.question.instanceId,
  response:falseAnswer});
 assert.equal(invalid.status,'invalid_answer');
 assert.equal(gradeCalls,0);
});

test('changing private grade getter cannot rewrite accepted feedback or score counters',async()=>{
 const f=fixture();
 let reads=0;
 f.bank.grade=async()=>Object.defineProperty({},'status',{get(){
  reads++;return reads===1?'correct':'incorrect';
 }});
 const started=await f.create(1);
 const question=await f.issue(started.sessionId);
 const recorded=await f.answer(started.sessionId,question.question.instanceId);
 assert.equal(recorded.feedback.status,'correct');
 const summary=await f.gate.summary({context:{token:'alice'},
  sessionId:started.sessionId});
 assert.deepEqual(summary.results,{
  correct:1,incorrect:0,partial:0,'needs-review':0,ungraded:0
 });
 assert.equal(reads,1);
});

test('changing private plan getters cannot switch the requested bank or question',async()=>{
 const f=fixture();
 let bankReads=0,idReads=0;
 const ref={revision:1,
  get bankId(){bankReads++;return bankReads===1?'physics':'clinical';},
  get id(){idReads++;return idReads===1?'question-one':'unlisted-question';}
 };
 f.bank.plan=async()=>[ref];
 const original=f.bank.present;
 let presented;
 f.bank.present=async args=>{presented=args.ref;return original(args)};
 const started=await f.create(1);
 const result=await f.issue(started.sessionId);
 assert.equal(result.status,'question');
 assert.deepEqual(presented,{bankId:'physics',id:'question-one',revision:1});
 assert.deepEqual([bankReads,idReads],[1,1]);
 assert.equal(JSON.stringify(result).includes('clinical'),false);
});

test('changing authenticated principal getter cannot rebind the storage account',async()=>{
 const store=Delivery.createInMemoryStore();
 const transact=store.transact;
 let recordedKey=null;
 store.transact=async(key,fn)=>{recordedKey=key;return transact(key,fn)};
 let reads=0;
 const claimed={subjectId:'child',get tenantId(){
  reads++;return reads===1?'school':'private-tenant';
 }};
 const gate=Delivery.createProtectedDelivery({
  authenticate:async()=>claimed,
  bank:{plan:async()=>[{bankId:'physics',id:'question-one',revision:1}],
   present:async()=>({prompt:'Question?',responseSpec:{kind:'numeric'}}),
   grade:async()=>({status:'correct'})},
  store,allowInMemoryForTests:true,now:()=>1000000
 });
 const session=await gate.createSession({context:{},bankId:'physics',requestedCount:1});
 assert.equal(session.status,'started');
 assert.equal(recordedKey,'school\x00child');
 assert.equal(reads,1);
});

test('unrelated presentation getters are never enumerated by question projection',async()=>{
 const f=fixture(),original=f.bank.present;
 let reads=0;
 f.bank.present=async args=>{
  const presentation=await original(args);
  Object.defineProperty(presentation,'unusedMetadata',{
   enumerable:true,get(){reads++;throw Error('unused field accessed');}
  });
  return presentation;
 };
 const started=await f.create(1);
 const result=await f.issue(started.sessionId);
 assert.equal(result.status,'question');
 assert.equal(result.question.prompt,'Select the best matching answer.');
 assert.equal(reads,0);
 assert.equal(JSON.stringify(result).includes('unusedMetadata'),false);
});

test('protected media projection ignores unrelated media source getters',async()=>{
 const f=fixture(),original=f.bank.present;
 let reads=0;
 const source={id:'asset-internal',type:'image',
  url:'/api/learning/media/'+'A'.repeat(40),alt:'Illustration'};
 Object.defineProperty(source,'unusedMetadata',{enumerable:true,get(){
  reads++;throw Error('unused field accessed');
 }});
 f.bank.present=async args=>({...await original(args),media:[source]});
 const started=await f.create(1);
 const result=await f.issue(started.sessionId);
 assert.equal(result.status,'question');
 assert.equal(result.question.media[0].id,'image-1');
 assert.equal(result.question.media[0].alt,'Illustration');
 assert.equal(reads,0);
 assert.equal(JSON.stringify(result).includes('unusedMetadata'),false);
});
