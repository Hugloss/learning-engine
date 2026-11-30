'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {ProtectedDelivery:Delivery}=require('../index');
const DAY=86400000,now=1000000;
const clean=()=>({lastClockAt:null,lastRevealAt:null,
 starts:[],reveals:[],sessions:[]});
const capabilities={atomicAccountTransactions:true,
 durableAcrossRestarts:true,sharedAcrossWorkers:true};
async function start(state,clock=now){
 const bank={
  async plan({bankId}){return [{bankId,id:'synthetic-question',revision:1}]},
  async present(){throw Error('not needed')},
  async grade(){throw Error('not needed')}
 };
 const store={capabilities,
  async transact(_key,run){return run(state)}};
 const gate=Delivery.createProtectedDelivery({
  authenticate:async()=>({tenantId:'synthetic',subjectId:'learner'}),
  bank,store,now:()=>clock
 });
 return gate.createSession({context:{},bankId:'physics',requestedCount:1});
}
test('a valid account history still creates a one-question session',async()=>{
 const state={...clean(),lastClockAt:900000,lastRevealAt:880000,
  starts:[800000],reveals:[880000]};
 const result=await start(state);
 assert.equal(result.status,'started');
 assert.equal(result.progress.requested,1);
 assert.equal(state.starts.length,2);
 assert.equal(state.lastClockAt,now);
});
test('bad quota accounting fails closed instead of silently erasing history',async()=>{
 const rows=[
  {...clean(),lastClockAt:900000,starts:['bad']},
  {...clean(),lastClockAt:900000,starts:[999999,1000001]},
  {...clean(),lastClockAt:900000,reveals:[1000001]},
  {...clean(),lastClockAt:900000,starts:[850000,800000]},
  {...clean(),lastClockAt:900000,reveals:[850000,800000],
   lastRevealAt:800000},
  {...clean(),lastClockAt:900000,lastRevealAt:'invalid'},
  {...clean(),lastClockAt:900000,reveals:[800000]},
  {...clean(),lastClockAt:900000,reveals:[800000],
   lastRevealAt:750000},
  {...clean(),starts:[800000]}
 ];
 for(const state of rows){
  await assert.rejects(()=>start(state),error=>error.code==='storage_unavailable');
 }
});
test('server clock regression retains its separate fail-closed error',async()=>{
 await assert.rejects(()=>start({...clean(),lastClockAt:now+1}),
  error=>error.code==='clock_regressed');
});
test('expired well-formed events can still be pruned normally',async()=>{
 const current=DAY+2000;
 const state={...clean(),lastClockAt:1,starts:[1]};
 const result=await start(state,current);
 assert.equal(result.status,'started');
 assert.deepEqual(state.starts,[current]);
});

test('malformed or duplicate issued-ID histories fail closed on durable state',async()=>{
 const choice='choice-'+'a'.repeat(32);
 const instance='B'.repeat(32);
 const bad=[
  {issuedChoiceIds:'not-an-array'},
  {issuedChoiceIds:[choice,choice]},
  {issuedChoiceIds:[choice,,]}, // hole previously passed Set/every checks
  {issuedChoiceIds:['choice-short']},
  {issuedChoiceIds:Array(1201).fill(choice)},
  {issuedInstanceIds:'not-an-array'},
  {issuedInstanceIds:[instance,instance]},
  {issuedInstanceIds:[instance,,]},
  {issuedInstanceIds:['malformed']},
  {issuedInstanceIds:Array(101).fill(instance)}
 ];
 for(const history of bad){
  const state={...clean(),sessions:[{
   id:'older-session',expiresAt:now+60000,phase:'completed',...history
  }]};
  await assert.rejects(()=>start(state),e=>e.code==='storage_unavailable');
 }
});

test('existing persisted sessions without issued-ID history remain compatible',async()=>{
 const state={...clean(),sessions:[{
  id:'older-session',expiresAt:now+60000,phase:'completed'
 }]};
 const result=await start(state);
 assert.equal(result.status,'started');
 assert.equal(state.sessions.length,2);
});

test('malformed and duplicate stored session identities fail closed',async()=>{
 const row={id:'prior-session',expiresAt:now+60000,phase:'completed'};
 const histories=[
  [{...row},{...row}],
  [{...row,id:null}],
  [{...row,id:''}],
  [{...row,id:'x'.repeat(129)}],
  [{...row,expiresAt:'soon'}],
  [{...row,expiresAt:-1}],
  [{...row,expiresAt:Number.NaN}]
 ];
 for(const sessions of histories){
  await assert.rejects(()=>start({...clean(),sessions}),
   error=>error.code==='storage_unavailable');
 }
});

test('distinct historical session IDs with valid expiries remain compatible',async()=>{
 const state={...clean(),sessions:[
  {id:'previous-one',expiresAt:now+60000,phase:'completed'},
  {id:'previous-two',expiresAt:now+30000,phase:'completed'}
 ]};
 const result=await start(state);
 assert.equal(result.status,'started');
 assert.equal(state.sessions.length,3);
});

test('unknown persisted session phases cannot bypass active-session accounting',async()=>{
 const invalid=['pending','paused','abandoned','',null,undefined];
 for(const phase of invalid){
  const state={...clean(),sessions:[{
   id:'prior-session',expiresAt:now+60000,phase
  }]};
  await assert.rejects(()=>start(state),
   error=>error.code==='storage_unavailable');
 }
});

test('a prior active session still prevents starting a second session',async()=>{
 const state={...clean(),sessions:[{
  id:'prior-session',expiresAt:now+60000,phase:'active',mode:'train',
  refs:[{bankId:'physics',id:'existing-question',revision:1}],
  issued:0,answered:0,current:null,
  counts:{correct:0,incorrect:0,partial:0,'needs-review':0,ungraded:0}
 }]};
 await assert.rejects(()=>start(state),
  error=>error.code==='active_session_exists');
});
test('an active session missing its stored private plan fails closed',async()=>{
 const state={...clean(),sessions:[{
  id:'prior-session',expiresAt:now+60000,phase:'active'
 }]};
 await assert.rejects(()=>start(state),
  error=>error.code==='storage_unavailable');
});


test('implausible persisted quota history lengths and expiries fail closed',async()=>{
 const recent={...clean(),lastClockAt:900000};
 const invalid=[
  {...recent,starts:Array(25).fill(900000)},
  {...recent,reveals:Array(3001).fill(900000),
   lastRevealAt:900000},
  {...recent,sessions:Array.from({length:169},(_,index)=>({
   id:'old-session-'+index,phase:'completed',expiresAt:now+60000
  }))},
  {...recent,sessions:[{
   id:'future-forever',phase:'completed',expiresAt:now+7*DAY+1
  }]}
 ];
 for(const state of invalid)
  await assert.rejects(()=>start(state),
   error=>error.code==='storage_unavailable');
 const allowed={...clean(),sessions:[{
  id:'max-expiry',phase:'completed',expiresAt:now+7*DAY
 }]};
 assert.equal((await start(allowed)).status,'started');
});


test('sparse quota event and account session histories fail before cleanup',async()=>{
 const cases=[
  {...clean(),lastClockAt:900000,starts:[,]},
  {...clean(),lastClockAt:900000,starts:[800000,,]},
  {...clean(),lastClockAt:900000,reveals:[,]},
  {...clean(),sessions:[,]},
  {...clean(),sessions:[{
   id:'old-session',phase:'completed',expiresAt:now+60000
  },,]}
 ];
 for(const state of cases)
  await assert.rejects(()=>start(state),
   error=>error.code==='storage_unavailable');
 const ordinary={...clean(),lastClockAt:900000,starts:[800000]};
 assert.equal((await start(ordinary)).status,'started');
});

test('persisted quota event validators ignore overridden every',async()=>{
 const state={...clean(),lastClockAt:900000,starts:[900000,1000001]};
 let calls=0;
 state.starts.every=()=>{calls++;return true};
 await assert.rejects(()=>start(state),
  error=>error.code==='storage_unavailable');
 assert.equal(calls,0,'stored custom every must not bypass timestamp validation');
 const older={...clean(),lastClockAt:900000,starts:[900001,900000]};
 older.starts.every=()=>true;
 await assert.rejects(()=>start(older),
  error=>error.code==='storage_unavailable');
});
test('persisted quota history cannot override filter to erase prior starts',async()=>{
 const state={...clean(),lastClockAt:900000,
  starts:[900000,900001]};
 let filtered=0;
 state.starts.filter=()=>{filtered++;return []};
 await assert.rejects(()=>start(state),
  error=>error.code==='session_quota');
 assert.equal(filtered,0,'previous starts must survive the custom filter');
});

test('persisted issued-ID inventories reject forged iterators and every methods',async()=>{
 const compact={id:'old-session',phase:'completed',
  expiresAt:now+60000};
 const physical=['invalid-choice-id'];
 let iteratorCalls=0,everyCalls=0;
 physical[Symbol.iterator]=function*(){
  iteratorCalls++;yield 'choice-'+('a'.repeat(32));
 };
 physical.every=()=>{everyCalls++;return true};
 await assert.rejects(()=>start({...clean(),sessions:[{
  ...compact,issuedChoiceIds:physical
 }]}),error=>error.code==='storage_unavailable');
 assert.deepEqual([iteratorCalls,everyCalls],[0,0]);
 const invalidInstance=['broken-instance'];
 invalidInstance[Symbol.iterator]=function*(){yield 'B'.repeat(32)};
 invalidInstance.every=()=>true;
 await assert.rejects(()=>start({...clean(),sessions:[{
  ...compact,issuedInstanceIds:invalidInstance
 }]}),error=>error.code==='storage_unavailable');
 // A valid physical ID remains valid even when untrusted array helpers
 // would throw or yield an unrelated value.
 const valid=['choice-'+('a'.repeat(32))];
 valid.every=()=>{throw Error('must not use custom every')};
 valid[Symbol.iterator]=function*(){throw Error('must not use iterator')};
 assert.equal((await start({...clean(),sessions:[{
  ...compact,issuedChoiceIds:valid
 }]})).status,'started');
});

test('stored session arrays cannot hide active sessions with custom methods',async()=>{
 const active={id:'prior-active-session',phase:'active',expiresAt:now+60000,
  mode:'train',refs:[{bankId:'physics',id:'question-one',revision:1}],
  current:null,issued:0,answered:0,
  counts:{correct:0,incorrect:0,partial:0,'needs-review':0,ungraded:0}};
 const sessions=[active];
 let every=0,filter=0,some=0,iterator=0;
 sessions.every=()=>{every++;return true};
 sessions.filter=()=>{filter++;return []};
 sessions.some=()=>{some++;return false};
 sessions[Symbol.iterator]=function*(){iterator++};
 await assert.rejects(()=>start({...clean(),sessions}),
  error=>error.code==='active_session_exists');
 assert.deepEqual([every,filter,some,iterator],[0,0,0,0]);
});
test('stored corrupt sessions remain visible despite spoofed validation helpers',async()=>{
 const sessions=[{id:'old',phase:'unknown',expiresAt:now+60000}];
 sessions.every=()=>true;sessions.filter=()=>[];
 await assert.rejects(()=>start({...clean(),sessions}),
  error=>error.code==='storage_unavailable');
 const valid=[{id:'old',phase:'completed',expiresAt:now+60000}];
 valid.every=()=>{throw Error('custom every invoked')};
 valid.filter=()=>{throw Error('custom filter invoked')};
 valid[Symbol.iterator]=function*(){throw Error('custom iterator invoked')};
 assert.equal((await start({...clean(),sessions:valid})).status,'started');
});

test('valid stored issued-ID histories are normalized before future collision checks',async()=>{
 const choice='choice-'+('a'.repeat(32)),instance='B'.repeat(32);
 const choices=[choice],instances=[instance];
 let choiceIteratorCalls=0,instanceIncludesCalls=0;
 choices[Symbol.iterator]=function*(){
  choiceIteratorCalls++;yield 'choice-'+('b'.repeat(32));
 };
 instances.includes=()=>{instanceIncludesCalls++;return false};
 const state={...clean(),sessions:[{
  id:'past-session',phase:'completed',expiresAt:now+60000,
  issuedChoiceIds:choices,issuedInstanceIds:instances
 }]};
 assert.equal((await start(state)).status,'started');
 const retained=state.sessions.find(row=>row.id==='past-session');
 assert.deepEqual(retained.issuedChoiceIds,[choice]);
 assert.deepEqual(retained.issuedInstanceIds,[instance]);
 assert.equal(Object.hasOwn(retained.issuedChoiceIds,Symbol.iterator),false);
 assert.equal(Object.hasOwn(retained.issuedInstanceIds,'includes'),false);
 assert.deepEqual([choiceIteratorCalls,instanceIncludesCalls],[0,0]);
});

test('validated persisted question plans retain only captured reference fields',async()=>{
 const state=clean();
 let reads=0;
 const source={bankId:'physics',revision:1};
 Object.defineProperty(source,'id',{enumerable:true,
  configurable:true,get(){
   reads++;return reads===1?'question-one':'private-retargeted';
  }});
 state.sessions=[{id:'historical-session',phase:'completed',
  expiresAt:now+60000,mode:'train',refs:[source],
  issued:1,answered:1,current:null,
  counts:{correct:1,incorrect:0,partial:0,'needs-review':0,ungraded:0}}];
 const created=await start(state);
 assert.equal(created.status,'started');
 const historical=state.sessions.find(row=>row.id==='historical-session');
 assert.equal(historical.refs[0].id,'question-one');
 assert.equal(Object.getOwnPropertyDescriptor(historical.refs[0],'id').get,
  undefined,'validated plan is no longer caller-owned');
 assert.equal(reads,1,'original plan getter was read once');
});

test('validated persisted results cannot change after score counter admission',async()=>{
 const state=clean();
 let reads=0;
 const source={incorrect:0,partial:0,'needs-review':0,ungraded:0};
 Object.defineProperty(source,'correct',{enumerable:true,
  configurable:true,get(){
   reads++;return reads===1?1:99;
  }});
 state.sessions=[{id:'historical-session',phase:'completed',
  expiresAt:now+60000,mode:'train',
  refs:[{bankId:'physics',id:'question-one',revision:1}],
  issued:1,answered:1,current:null,counts:source}];
 const started=await start(state);
 assert.equal(started.status,'started');
 const historical=state.sessions.find(row=>row.id==='historical-session');
 assert.equal(historical.counts.correct,1);
 assert.equal(reads,1,'original score counter getter read only once');
 assert.equal(Object.getOwnPropertyDescriptor(historical.counts,'correct').get,
  undefined,'stored score counters are no longer adapter-owned');
});
