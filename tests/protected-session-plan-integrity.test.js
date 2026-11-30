'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {ProtectedDelivery:Delivery}=require('../index');
const now=1000000;
function existingSession(){
 return {
  id:'previous-session',expiresAt:1100000,phase:'completed',mode:'train',
  refs:[{bankId:'physics',id:'question-one',revision:1}],
  issued:1,answered:1,
  counts:{correct:1,incorrect:0,partial:0,'needs-review':0,ungraded:0},
  current:null,issuedChoiceIds:[],issuedInstanceIds:[]
 };
}
function createWith(history){
 const state={lastClockAt:null,lastRevealAt:null,starts:[],reveals:[],
  sessions:history};
 const store={capabilities:{atomicAccountTransactions:true,
  durableAcrossRestarts:true,sharedAcrossWorkers:true},
  async transact(_key,callback){return callback(state);}};
 const gate=Delivery.createProtectedDelivery({
  authenticate:async()=>({tenantId:'synthetic',subjectId:'learner'}),
  bank:{
   async plan({bankId}){return [{bankId,id:'fresh-question',revision:1}]},
   async present(){throw Error('Not required')},
   async grade(){throw Error('Not required')}
  },store,now:()=>now
 });
 return gate.createSession({context:{},bankId:'physics',requestedCount:1});
}
test('stored private plans reject corrupt bank scopes and repeated question IDs',async()=>{
 const badBank=existingSession();
 badBank.refs[0].bankId='other-bank';
 // Valid in isolation; a single bank may have an arbitrary allowed bank ID.
 // The scope mismatch requires two references from different banks.
 badBank.refs.push({bankId:'physics',id:'question-two',revision:1});
 badBank.issued=2;badBank.answered=2;badBank.counts.correct=2;
 const duplicate=existingSession();
 duplicate.refs.push({bankId:'physics',id:'question-one',revision:2});
 duplicate.issued=2;duplicate.answered=2;duplicate.counts.correct=2;
 const oversized=existingSession();
 oversized.refs=Array.from({length:101},(_,i)=>({
  bankId:'physics',id:'question-'+String(i+1),revision:1
 }));
 oversized.issued=101;oversized.answered=101;oversized.counts.correct=101;
 for(const session of [badBank,duplicate,oversized]){
  await assert.rejects(()=>createWith([session]),
   error=>error.code==='storage_unavailable');
 }
});
test('stored counters and completion phase must agree with the private plan',async()=>{
 for(const mutate of [
  row=>{row.issued=2},
  row=>{row.answered=2},
  row=>{row.counts.correct=0},
  row=>{row.mode='preview'},
  row=>{row.phase='active'},
  row=>{delete row.counts}
 ]){
  const session=existingSession();mutate(session);
  await assert.rejects(()=>createWith([session]),
   error=>error.code==='storage_unavailable');
 }
});
test('valid historical completed sessions still permit new protected sessions',async()=>{
 const started=await createWith([existingSession()]);
 assert.equal(started.status,'started');
 assert.equal(started.progress.requested,1);
 const compact={id:'compact-historical-session',phase:'completed',
  expiresAt:1100000};
 const accepted=await createWith([compact]);
 assert.equal(accepted.status,'started');
});

test('an active protected session cannot lose its issued current question',async()=>{
 const session=existingSession();
 session.phase='active';
 session.answered=0;
 session.counts.correct=0;
 session.current=null;
 await assert.rejects(()=>createWith([session]),
  error=>error.code==='storage_unavailable');
});

test('current private question reference must match the last issued plan item',async()=>{
 const base=existingSession();
 base.phase='active';base.answered=0;base.counts.correct=0;
 base.current={ref:{bankId:'physics',id:'another-question',revision:1},
  answered:false};
 await assert.rejects(()=>createWith([base]),
  error=>error.code==='storage_unavailable');
 base.current.ref.id='question-one';
 await assert.rejects(()=>createWith([base]),
  error=>error.code==='active_session_exists');
});

test('issued and answered counters must agree with the current state',async()=>{
 for(const edit of [
  row=>{row.issued=1;row.answered=0;row.counts.correct=0;
   row.current={ref:{...row.refs[0]},answered:true};},
  row=>{row.issued=1;row.answered=1;
   row.current={ref:{...row.refs[0]},answered:false};},
  row=>{row.issued=0;row.answered=0;row.counts.correct=0;
   row.current={ref:{...row.refs[0]},answered:false};}
 ]){
  const session=existingSession();session.phase='active';edit(session);
  await assert.rejects(()=>createWith([session]),
   error=>error.code==='storage_unavailable');
 }
});

test('valid current completed or pending state retains existing session rules',async()=>{
 const complete=existingSession();
 complete.current={ref:{...complete.refs[0]},answered:true};
 assert.equal((await createWith([complete])).status,'started');

 const active=existingSession();
 active.phase='active';active.answered=0;active.counts.correct=0;
 active.current={ref:{...active.refs[0]},answered:false};
 await assert.rejects(()=>createWith([active]),
  error=>error.code==='active_session_exists');
});


test('sparse persisted private plans cannot masquerade as completed sessions',async()=>{
 const row=existingSession();
 row.refs=[{bankId:'physics',id:'question-one',revision:1},,];
 row.issued=2;row.answered=2;row.counts.correct=2;
 await assert.rejects(()=>createWith([row]),
  error=>error.code==='storage_unavailable');
 assert.equal((await createWith([existingSession()])).status,'started');
});

test('stored plan validation cannot be replaced by custom refs.every',async()=>{
 const invalid=existingSession();
 let calls=0;
 invalid.refs=[{bankId:'physics',id:'question-one',revision:0}];
 invalid.refs.every=()=>{calls++;return true};
 await assert.rejects(()=>createWith([invalid]),
  error=>error.code==='storage_unavailable');
 assert.equal(calls,0,'must inspect physical stored reference');
 const mixed=existingSession();
 mixed.refs.push({bankId:'another-bank',id:'question-two',revision:1});
 mixed.refs.every=()=>true;
 mixed.issued=2;mixed.answered=2;mixed.counts.correct=2;
 await assert.rejects(()=>createWith([mixed]),
  error=>error.code==='storage_unavailable');
 const valid=existingSession();
 valid.refs.every=()=>{throw Error('stored every must not run')};
 const result=await createWith([valid]);
 assert.equal(result.status,'started');
});
