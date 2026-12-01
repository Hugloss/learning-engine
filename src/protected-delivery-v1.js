/* Protected question delivery v1.
 * Server-only, storage-transaction backed, no authored questions or private
 * selection/grading algorithms. Never import this module from browser bundles.
 */
'use strict';
const {randomBytes,randomInt}=require('node:crypto');
const {toProtectedQuestion,validateProtectedQuestion}=require('./public-question-v1');
const ID=/^[a-z][a-z0-9-]{1,95}$/;
const HOUR=60*60*1000, DAY=24*HOUR;
const defaults=Object.freeze({
  maxQuestionsPerSession:100,
  minRevealIntervalMs:30000,
  maxRevealsPerHour:60,
  maxRevealsPerDay:120,
  maxSessionsPerDay:2,
  sessionTtlMs:6*HOUR,
  maxInvalidSubmissions:4,
  maxAnswerBytes:2048
});
const validToken=value=>typeof value==='string'&&ID.test(value);
const isObj=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const clone=value=>structuredClone(value);
// Only errors created by this module are safe to expose as protocol codes.
// Untrusted bank and store adapters may attach arbitrary .code properties.
const INTERNAL_FAILURES=new WeakSet();
function reject(code,retryAfterMs=0){
  const error=new Error('Protected question delivery rejected: '+code);
  INTERNAL_FAILURES.add(error);
  error.code=code;
  if(retryAfterMs>0)error.retryAfterMs=Math.ceil(retryAfterMs);
  return error;
}
function assert(ok,code){if(!ok)throw reject(code);}
function safeClock(now){
  const value=now();
  assert(Number.isSafeInteger(value)&&value>=0&&value<=4102444800000,'clock_unavailable');
  return value;
}
function validateLimits(overrides){
  assert(isObj(overrides),'invalid_limits');
  const values={...defaults,...overrides};
  assert(Object.keys(overrides).every(k=>Object.hasOwn(defaults,k)),'invalid_limits');
  const ranges={
    maxQuestionsPerSession:[1,100],minRevealIntervalMs:[10000,300000],
    maxRevealsPerHour:[1,1000],maxRevealsPerDay:[1,3000],
    maxSessionsPerDay:[1,24],sessionTtlMs:[60000,7*DAY],
    maxInvalidSubmissions:[1,10],maxAnswerBytes:[32,8192]
  };
  for(const [key,[minimum,maximum]] of Object.entries(ranges))
    assert(Number.isSafeInteger(values[key])&&values[key]>=minimum&&
      values[key]<=maximum,'invalid_limits');
  assert(values.maxRevealsPerDay>=values.maxRevealsPerHour,'invalid_limits');
  return Object.freeze(values);
}
// Authenticated tenant and subject IDs are opaque keys, not emoji text.
// Reject format controls that can spoof, alias or obscure storage identities.
const ID_CONTROL=/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060\u2066-\u2069\ufeff]/u;
const UNPAIRED_SURROGATE=/[\uD800-\uDFFF]/u;
function validateIdentity(value){
  // Read authenticated claims once, before checking or composing storage
  // keys. A changing adapter getter must not rebind the subject afterward.
  const captured=isObj(value)?{
    tenantId:value.tenantId,subjectId:value.subjectId
  }:null;
  assert(captured&&typeof captured.tenantId==='string'&&
    typeof captured.subjectId==='string'&&
    captured.tenantId.length>0&&captured.tenantId.length<=128&&
    captured.subjectId.length>0&&captured.subjectId.length<=128&&
    captured.tenantId===captured.tenantId.trim()&&
    captured.subjectId===captured.subjectId.trim()&&
    !ID_CONTROL.test(captured.tenantId)&&
    !ID_CONTROL.test(captured.subjectId)&&
    !UNPAIRED_SURROGATE.test(captured.tenantId)&&
    !UNPAIRED_SURROGATE.test(captured.subjectId),'unauthorized');
  // Do not persist or expose any other claim from an auth provider.
  return captured;
}
function identityKey(identity){
  return identity.tenantId+'\x00'+identity.subjectId;
}
function initialState(){
  return {lastClockAt:null,lastRevealAt:null,starts:[],reveals:[],sessions:[]};
}
function validEventTimes(events,now){
  if(!denseArray(events))return false;
  // Validate every physical quota event: an overridden .every must not
  // disguise a future, malformed or unsorted timestamp.
  let previous=-1;
  for(let index=0;index<events.length;index++){
    const time=events[index];
    if(!Number.isSafeInteger(time)||time<0||time>now||
       time<previous)return false;
    previous=time;
  }
  return true;
}
function validIssuedIds(values,pattern,maxItems){
  // Missing history is supported for older persisted sessions. Once
  // recorded, validate each physical ID slot, not a stored array's
  // potentially overridden iterator or .every implementation.
  if(values===undefined)return true;
  if(!Array.isArray(values)||values.length>maxItems||!denseArray(values))
    return false;
  const seen=new Set();
  for(let index=0;index<values.length;index++){
    const slot=Object.getOwnPropertyDescriptor(values,index);
    if(!slot||!Object.hasOwn(slot,'value'))return false;
    const id=slot.value;
    if(typeof id!=='string'||!pattern.test(id)||seen.has(id))
      return false;
    seen.add(id);
  }
  return true;
}
function validStoredPlan(session){
  // Old compact completed-session metadata can lack the plan. For sessions
  // carrying a plan, validate that storage still matches the private
  // creation contract instead of trusting mutated refs and progress totals.
  if(session.refs===undefined)return session.phase==='completed';
  const refs=session.refs;
  if(!denseArray(refs)||refs.length<1||
     refs.length>defaults.maxQuestionsPerSession)return false;
  const seen=new Set(),capturedRefs=[];
  let bankId=null;
  // A stored ref may have changing getters. Validate each physical field
  // once and own the exact plan used after authorizing a session.
  for(let index=0;index<refs.length;index++){
    const slot=Object.getOwnPropertyDescriptor(refs,index);
    if(!slot||!Object.hasOwn(slot,'value'))return false;
    const source=slot.value;
    if(!isObj(source))return false;
    const ref={bankId:source.bankId,id:source.id,
      revision:source.revision};
    if(index===0)bankId=ref.bankId;
    if(!validToken(bankId)||ref.bankId!==bankId||
       !validToken(ref.id)||!Number.isSafeInteger(ref.revision)||
       ref.revision<1||seen.has(ref.id))return false;
    seen.add(ref.id);capturedRefs.push(ref);
  }
  if(!['train','test'].includes(session.mode)||
     !Number.isSafeInteger(session.issued)||session.issued<0||
     session.issued>refs.length||
     !Number.isSafeInteger(session.answered)||session.answered<0||
     session.answered>session.issued)return false;
  if(session.phase==='completed'&&session.answered!==refs.length||
     session.phase==='active'&&session.answered===refs.length)return false;
  // The cursor and the stored current step must tell the same story.
  // Otherwise an absent or forged current question can skip an item and
  // strand the learner with an unanswerable protected session.
  const supplied=session.current;
  let current=supplied;
  if(supplied!==null&&supplied!==undefined){
    if(!isObj(supplied))return false;
    const keys=Object.keys(supplied);
    if(keys.length>32)return false;
    current={};
    for(const key of keys){
      if(['__proto__','constructor','prototype'].includes(key))return false;
      const slot=Object.getOwnPropertyDescriptor(supplied,key);
      if(!slot||!Object.hasOwn(slot,'value'))return false;
      current[key]=slot.value;
    }
  }
  if(current===null||current===undefined){
    if(session.phase==='active'&&session.issued!==0||
       session.issued!==session.answered)return false;
  }else{
    if(!isObj(current)||typeof current.answered!=='boolean'||
       session.issued<1||!isObj(current.ref))return false;
    const latest=capturedRefs[session.issued-1];
    if(current.ref.bankId!==latest.bankId||
       current.ref.id!==latest.id||
       current.ref.revision!==latest.revision)return false;
    if(current.answered){
      if(session.issued!==session.answered)return false;
    }else if(session.phase==='completed'||
             session.issued!==session.answered+1)return false;
  }
  const kinds=['correct','incorrect','partial','needs-review','ungraded'];
  const counts=session.counts;
  if(!isObj(counts)||Object.keys(counts).length!==kinds.length)
    return false;
  // A durable adapter's score getter must not report one value during
  // validation and another when the authenticated summary is emitted.
  const capturedCounts={};
  let recorded=0;
  for(const key of kinds){
    const value=counts[key];
    if(!Number.isSafeInteger(value)||value<0||
       value>session.answered)return false;
    recorded+=value;
    capturedCounts[key]=value;
  }
  if(recorded!==session.answered)return false;
  // Commit only after the whole stored-session contract passes.
  session.refs=capturedRefs;
  session.counts=capturedCounts;
  if(current!==null&&current!==undefined)session.current=current;
  return true;
}
function cleanState(state,now){
  // The account record itself is untrusted. Resolve the five authorization
  // fields from own data descriptors exactly once before quota validation or
  // mutation; dynamic top-level getters must never switch account histories.
  assert(isObj(state),'storage_unavailable');
  const snapshot={};
  for(const name of ['starts','reveals','sessions','lastClockAt','lastRevealAt']){
    const slot=Object.getOwnPropertyDescriptor(state,name);
    assert(slot&&Object.hasOwn(slot,'value'),'storage_unavailable');
    snapshot[name]=slot.value;
  }
  assert(isObj(state)&&denseArray(snapshot.starts)&&denseArray(snapshot.reveals)&&
    denseArray(snapshot.sessions)&&
    // These ceilings are the maximum permitted configuration across seven
    // days, not an attempt to loosen the per-account rate limits.
    snapshot.starts.length<=24&&snapshot.reveals.length<=3000&&
    snapshot.sessions.length<=168,'storage_unavailable');
  // Own the bounded physical record arrays before running validation,
  // pruning or future session-admission checks. Stored array methods and
  // iterators are not authorization or quota authorities.
  function capture(items){
    const rows=[];
    for(let index=0;index<items.length;index++){
      const slot=Object.getOwnPropertyDescriptor(items,index);
      assert(slot&&Object.hasOwn(slot,'value'),'storage_unavailable');
      rows.push(slot.value);
    }
    return rows;
  }
  const starts=capture(snapshot.starts),reveals=capture(snapshot.reveals);
  // A stored session must be detached from adapter getters before the active
  // session gate. Otherwise phase can be "active" during validation and
  // "completed" when checking whether another session may start.
  const sessions=capture(snapshot.sessions).map(source=>{
    assert(isObj(source),'storage_unavailable');
    const keys=Object.keys(source);
    assert(keys.length<=32,'storage_unavailable');
    const row={};
    for(const key of keys){
      assert(!['__proto__','constructor','prototype'].includes(key),
        'storage_unavailable');
      const slot=Object.getOwnPropertyDescriptor(source,key);
      assert(slot&&Object.hasOwn(slot,'value'),'storage_unavailable');
      row[key]=slot.value;
    }
    return row;
  });
  assert((snapshot.lastClockAt===null||Number.isSafeInteger(snapshot.lastClockAt)&&
    snapshot.lastClockAt>=0)&&
    (snapshot.lastRevealAt===null||Number.isSafeInteger(snapshot.lastRevealAt)&&
    snapshot.lastRevealAt>=0),'storage_unavailable');
  if(snapshot.lastClockAt!==null&&now<snapshot.lastClockAt)
    throw reject('clock_regressed');
  // Quota events are trusted accounting records, not optional hints. Do not
  // silently delete invalid/future/unsorted history and open another session.
  const sessionIds=new Set();
  assert(sessions.every(session=>isObj(session)&&
    typeof session.id==='string'&&session.id.length>0&&
    session.id.length<=128&&!sessionIds.has(session.id)&&
    Number.isSafeInteger(session.expiresAt)&&session.expiresAt>=0&&
    session.expiresAt<=now+7*DAY&&
    ['active','completed'].includes(session.phase)&&
    validStoredPlan(session)&&
    (sessionIds.add(session.id),true)&&
    validIssuedIds(session.issuedChoiceIds,/^choice-[a-f0-9]{32}$/,1200)&&
    validIssuedIds(session.issuedInstanceIds,/^[A-Za-z0-9_-]{32}$/,100))&&
    validEventTimes(starts,now)&&validEventTimes(reveals,now)&&
    (starts.length===0&&reveals.length===0||
      snapshot.lastClockAt!==null)&&
    (snapshot.lastRevealAt===null||
      snapshot.lastClockAt!==null&&snapshot.lastRevealAt<=snapshot.lastClockAt&&
       snapshot.lastRevealAt<=now)&&
    (reveals.length===0||
      snapshot.lastRevealAt===reveals.at(-1)),
    'storage_unavailable');
  // Validation of physical IDs is not enough if later collision checks can
  // still invoke a stored iterator or .includes from the original adapter.
  // Replace those histories with bounded plain arrays before any operation.
  for(const session of sessions){
   if(session.issuedChoiceIds!==undefined)
    session.issuedChoiceIds=capture(session.issuedChoiceIds);
   if(session.issuedInstanceIds!==undefined)
    session.issuedInstanceIds=capture(session.issuedInstanceIds);
  }
  state.lastClockAt=now;
  // Keep the validated physical quota history; a stored .filter method is
  // not allowed to erase previously admitted accounting events.
  state.starts=starts.filter(t=>t>now-DAY);
  state.reveals=reveals.filter(t=>t>now-DAY);
  state.sessions=sessions.filter(s=>s.expiresAt>now);
}
function safeProgress(session){
  return {requested:session.refs.length,issued:session.issued,
    answered:session.answered};
}
function elapsedGate(state,now,settings){
  if(state.lastRevealAt!==null){
    const wait=state.lastRevealAt+settings.minRevealIntervalMs-now;
    if(wait>0)throw reject('cooldown',wait);
  }
  const hourly=state.reveals.filter(t=>t>now-HOUR);
  if(hourly.length>=settings.maxRevealsPerHour)
    throw reject('hourly_quota',hourly[0]+HOUR-now);
  if(state.reveals.length>=settings.maxRevealsPerDay)
    throw reject('daily_quota',state.reveals[0]+DAY-now);
}
function validateRef(ref,bankId){
  // Read each authority-bearing field once. A private planner must not
  // switch to another bank or question after the initial scope check.
  const captured=isObj(ref)?{
    bankId:ref.bankId,id:ref.id,revision:ref.revision
  }:null;
  assert(captured&&validToken(captured.bankId)&&validToken(captured.id)&&
    Number.isSafeInteger(captured.revision)&&captured.revision>=1&&
    captured.bankId===bankId,'invalid_private_plan');
  return captured;
}
function validatePlan(rows,count,bankId){
  assert(denseArray(rows)&&rows.length===count,'invalid_private_plan');
  // The actual planned positions, not an adapter-overridden Array.map or
  // iterator, define which private questions may enter an authorized session.
  const refs=[];
  for(let index=0;index<count;index++){
    const slot=Object.getOwnPropertyDescriptor(rows,index);
    assert(slot&&Object.hasOwn(slot,'value'),'invalid_private_plan');
    refs.push(validateRef(slot.value,bankId));
  }
  // An updated revision is still the same learning question. Do not allow
  // two versions of one canonical ID to masquerade as independent items.
  const unique=new Set(refs.map(row=>row.bankId+'/'+row.id));
  assert(unique.size===refs.length,'duplicate_private_question');
  return refs;
}
// JS array iteration methods can skip sparse holes. A response must contain
// an actual selected option at every array index before private grading.
function denseArray(value){
 if(!Array.isArray(value))return false;
 for(let i=0;i<value.length;i++)if(!Object.hasOwn(value,i))return false;
 return true;
}
function validateAnswer(answer,spec,maxBytes){
  const kind=spec.kind;
  assert(['single-choice','numeric','ordering','multi-select'].includes(kind),
    'invalid_answer');
  const allowed=kind==='numeric'?null:spec.options.map(x=>x.id);
  if(kind==='single-choice'){
    assert(typeof answer==='string'&&allowed.includes(answer),
      'invalid_answer');
  }else if(kind==='numeric'){
    assert((typeof answer==='number'&&Number.isFinite(answer))||
      (typeof answer==='string'&&answer.length<=100&&
       /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(answer.trim())&&
       Number.isFinite(Number(answer.trim()))),'invalid_answer');
  }else{
    const expected=kind==='multi-select'?spec.selectionCount:allowed.length;
    assert(denseArray(answer)&&answer.length===expected,'invalid_answer');
    const captured=[],seen=new Set();
    // A caller can override Array.iterator, .every or .map; the submitted
    // own indexed values must be exactly the values later mapped to the bank.
    for(let index=0;index<expected;index++){
      const slot=Object.getOwnPropertyDescriptor(answer,index);
      assert(slot&&Object.hasOwn(slot,'value'),'invalid_answer');
      const id=slot.value;
      assert(typeof id==='string'&&allowed.includes(id)&&!seen.has(id),
        'invalid_answer');
      seen.add(id);captured.push(id);
    }
    answer=captured;
  }
  let size;
  try{size=Buffer.byteLength(JSON.stringify(answer),'utf8')}
  catch(_){throw reject('invalid_answer')}
  assert(size<=maxBytes,'answer_too_large');
  return answer;
}
function opaquePresentation(spec){
  assert(isObj(spec),'unsafe_public_projection');
  // Capture the response kind, choice inventory and selection count once.
  // A changing private-presenter getter must not retarget the learner packet
  // after the initial interaction contract was checked.
  const kind=spec.kind;
  assert(['single-choice','ordering','numeric','multi-select'].includes(kind),
    'unsafe_public_projection');
  // Numeric questions never carry a hidden authored choice inventory or
  // a selection count. Likewise only multi-select may declare a count.
  const absentField=name=>{
    const slot=Object.getOwnPropertyDescriptor(spec,name);
    return !slot||(Object.hasOwn(slot,'value')&&slot.value===undefined);
  };
  if(kind==='numeric'){
    assert(absentField('options')&&absentField('selectionCount'),
      'unsafe_public_projection');
    return {publicSpec:{kind},optionMap:null};
  }
  if(kind!=='multi-select')
    assert(absentField('selectionCount'),'unsafe_public_projection');
  const sourceOptions=spec.options;
  const selectionCount=kind==='multi-select'?spec.selectionCount:undefined;
  assert(Array.isArray(sourceOptions)&&sourceOptions.length>=2&&
    sourceOptions.length<=12,'unsafe_public_projection');
  if(kind==='multi-select')
    assert(Number.isSafeInteger(selectionCount)&&
      selectionCount>=1&&selectionCount<sourceOptions.length,
      'unsafe_public_projection');
  const ids=new Set(),map=Object.create(null),options=[];
  // Private option arrays may have overridden iterators or changing getters.
  // Read each physical option ID/label once before assigning an opaque ID.
  for(let index=0;index<sourceOptions.length;index++){
    const slot=Object.getOwnPropertyDescriptor(sourceOptions,index);
    assert(slot&&Object.hasOwn(slot,'value'),'unsafe_public_projection');
    const option=slot.value;
    const id=option?.id,label=option?.label;
    assert(isObj(option)&&validToken(id)&&
      typeof label==='string'&&label.trim().length>0&&
      !ids.has(id),'unsafe_public_projection');
    ids.add(id);
    const opaque='choice-'+randomBytes(16).toString('hex');
    map[opaque]=id;
    options.push({id:opaque,label});
  }
  // Randomize presentation order without changing the private grader's
  // canonical option IDs or the correct ordered sequence.
  for(let index=options.length-1;index>0;index--){
    const other=randomInt(index+1);
    [options[index],options[other]]=[options[other],options[index]];
  }
  return {publicSpec:{kind,options,
    ...(kind==='multi-select'?{selectionCount}:{})},
    optionMap:map};
}
function canonicalAnswer(response,optionMap,kind){
  if(kind==='numeric')return response;
  if(kind==='single-choice')return optionMap[response];
  return response.map(id=>optionMap[id]);
}


function validateActivePacket(session){
 // Returning a resumed question AND grading one must validate the same
 // persisted packet, plan identity and one-to-one canonical answer map.
 try{
  const current=session.current;
  const packet=validateProtectedQuestion(current.packet);
  // A corrupted retry counter must never expand the allowed answer budget.
  // Ten is the maximum supported configured limit, not a per-session reset.
  assert(Number.isSafeInteger(current.invalidSubmissions)&&
    current.invalidSubmissions>=0&&current.invalidSubmissions<=10&&
    typeof current.instanceId==='string'&&
    /^[A-Za-z0-9_-]{32}$/.test(current.instanceId),
    'storage_unavailable');
  const planned=session.refs?.[session.issued-1];
  const storedRef=current.ref;
  // A durable adapter can provide a changing current.ref getter. Capture
  // both reference identities once, compare exactly, and grade the captured
  // current reference rather than the mutable stored object.
  const expected=isObj(planned)?{
    bankId:planned.bankId,id:planned.id,revision:planned.revision
  }:null;
  const activeRef=isObj(storedRef)?{
    bankId:storedRef.bankId,id:storedRef.id,revision:storedRef.revision
  }:null;
  assert(packet.sessionId===session.id&&
    packet.instanceId===current.instanceId&&
    isObj(expected)&&isObj(activeRef)&&
    validToken(expected.bankId)&&validToken(expected.id)&&
    Number.isSafeInteger(expected.revision)&&expected.revision>=1&&
    expected.bankId===activeRef.bankId&&
    expected.id===activeRef.id&&
    expected.revision===activeRef.revision,
    'storage_unavailable');
  let pinnedMap=null;
  if(packet.responseSpec.kind==='numeric'){
    assert(current.optionMap===null,'storage_unavailable');
  }else{
    const ids=packet.responseSpec.options.map(option=>option.id);
    const answerMap=current.optionMap;
    // Read each stored mapping exactly once. A changing getter must not
    // substitute a new canonical answer after packet validation.
    const canonical=ids.map(id=>answerMap?.[id]);
    assert(isObj(answerMap)&&
      Object.keys(answerMap).length===ids.length&&
      ids.every(id=>Object.hasOwn(answerMap,id))&&
      canonical.every(validToken)&&
      new Set(canonical).size===ids.length&&
      (session.issuedChoiceIds===undefined||
       ids.every(id=>session.issuedChoiceIds.includes(id))),
      'storage_unavailable');
    pinnedMap=Object.fromEntries(ids.map((id,index)=>[id,canonical[index]]));
  }

  assert(session.issuedInstanceIds===undefined||
    session.issuedInstanceIds.includes(session.current.instanceId),
    'storage_unavailable');
  // Replace untrusted stored getters only after all stored-provenance checks
  // have passed, before returning a resumed packet or invoking the grader.
  if(pinnedMap!==null)current.optionMap=pinnedMap;
  current.ref=activeRef;
  return packet;
 }catch(_){throw reject('storage_unavailable')}
}

function createInMemoryStore(){
  const data=new Map(),locks=new Map();
  return {
    developmentOnly:true,
    async transact(key,run){
      assert(typeof key==='string'&&key.length>0,'storage_unavailable');
      const preceding=locks.get(key)||Promise.resolve();
      let release;
      const gate=new Promise(resolve=>{release=resolve});
      locks.set(key,gate);
      await preceding;
      try{
        const copyOfState=clone(data.get(key)||initialState());
        const result=await run(copyOfState);
        data.set(key,copyOfState);
        return clone(result);
      }finally{
        release();
        if(locks.get(key)===gate)locks.delete(key);
      }
    }
  };
}
// Store must implement *atomic cross-worker* account-scoped transactions.
// In-memory adapter is explicitly test-only and rejected by default.
function createProtectedDelivery({
  authenticate,bank,store,now=Date.now,limits={},
  allowInMemoryForTests=false
}={}){
  assert(typeof authenticate==='function','missing_authentication');
  assert(isObj(bank)&&typeof bank.plan==='function'&&
    typeof bank.present==='function'&&typeof bank.grade==='function',
    'missing_private_bank_ports');
  assert(isObj(store)&&typeof store.transact==='function',
    'missing_transaction_store');
  const testOnly=store.developmentOnly===true&&allowInMemoryForTests===true;
  const durable=store.developmentOnly!==true&&
    store.capabilities?.atomicAccountTransactions===true&&
    store.capabilities?.durableAcrossRestarts===true&&
    store.capabilities?.sharedAcrossWorkers===true;
  assert(testOnly||durable,'non_durable_store');
  assert(typeof now==='function','clock_unavailable');
  const settings=validateLimits(limits);
  async function owner(context){
    let verified;
    try{verified=await authenticate(context)}
    catch(_){throw reject('unauthorized')}
    const identity=validateIdentity(verified);
    return {identity,key:identityKey(identity)};
  }
  async function transact(context,callback){
    const {identity,key}=await owner(context);
    const currentTime=safeClock(now);
    try{
      return await store.transact(key,async state=>{
        cleanState(state,currentTime);
        return callback(state,currentTime,identity);
      });
    }catch(error){
      if(error&&typeof error==='object'&&INTERNAL_FAILURES.has(error))
        throw error;
      // An adapter-supplied .code is NOT a trusted service error.
      // Never echo database, authentication or private bank exceptions.
      throw reject('service_unavailable');
    }
  }
  function findSession(state,sessionId,nowMs){
    assert(typeof sessionId==='string'&&sessionId.length===43&&
      /^[A-Za-z0-9_-]+$/.test(sessionId),'session_not_found');
    const row=state.sessions.find(s=>s.id===sessionId);
    assert(row&&row.expiresAt>nowMs,'session_not_found');
    return row;
  }
  async function createSession({context,bankId,requestedCount,mode='train'}={}){
    assert(validToken(bankId)&&Number.isSafeInteger(requestedCount)&&
      requestedCount>=1&&requestedCount<=settings.maxQuestionsPerSession,
      'invalid_session_request');
    assert(['train','test'].includes(mode),'invalid_session_request');
    return transact(context,async(state,at,identity)=>{
      if(state.starts.length>=settings.maxSessionsPerDay)
        throw reject('session_quota',state.starts[0]+DAY-at);
      if(state.sessions.some(s=>s.phase==='active'))
        throw reject('active_session_exists');
      let refs;
      try{
        refs=validatePlan(await bank.plan({
          identity,bankId,requestedCount,mode
        }),requestedCount,bankId);
      }catch(_){
        // A bank adapter must not be able to spoof an internal unauthorized
        // error by adding {code:'unauthorized'} to a private exception.
        throw reject('private_bank_unavailable');
      }
      const token=randomBytes(32).toString('base64url');
      assert(/^[A-Za-z0-9_-]{43}$/.test(token)&&
        !state.sessions.some(s=>s?.id===token),'service_unavailable');
      const session={
        id:token,refs,mode,phase:'active',
        createdAt:at,expiresAt:at+settings.sessionTtlMs,
        current:null,issued:0,answered:0,
        issuedChoiceIds:[],issuedInstanceIds:[],counts:{
          correct:0,incorrect:0,partial:0,'needs-review':0,ungraded:0
        }
      };
      state.sessions.push(session);
      state.starts.push(at);
      // No question, private refs, facit or detailed plan is returned.
      return {status:'started',sessionId:session.id,
        mode,progress:safeProgress(session)};
    });
  }
  async function nextQuestion({context,sessionId}={}){
    return transact(context,async(state,at,identity)=>{
      const session=findSession(state,sessionId,at);
      if(session.phase==='completed')
        return {status:'completed',progress:safeProgress(session)};
      if(session.current&&!session.current.answered){
        // The stored packet is not a browser trust boundary. A corrupted or
        // mismatched persisted packet must never be replayed to a learner.
        const packet=validateActivePacket(session);
        return {status:'question',question:clone(packet),
          progress:safeProgress(session),resumed:true};
      }
      assert(session.issued<session.refs.length,'invalid_session_state');
      elapsedGate(state,at,settings);
      const ref=session.refs[session.issued];
      const instanceId=randomBytes(24).toString('base64url');
      assert((session.issuedInstanceIds===undefined||
        Array.isArray(session.issuedInstanceIds))&&
        /^[A-Za-z0-9_-]{32}$/.test(instanceId)&&
        !(session.issuedInstanceIds||[]).includes(instanceId),
        'unsafe_public_projection');
      let presentation;
      try{
        presentation=await bank.present({identity,ref,instanceId,
          sessionId:session.id});
      }catch(_){throw reject('private_bank_unavailable')}
      assert(isObj(presentation)&&isObj(presentation.responseSpec),
        'private_bank_unavailable');
      // Intentionally discard arbitrary bank metadata. A private bank must
      // issue opaque, authenticated expiring URLs for protected static images.
      let packet,optionMap;
      try{
        const projected=opaquePresentation(presentation.responseSpec);
        optionMap=projected.optionMap;
        const privateMedia=presentation.media??[];
        // Do not iterate or copy an unbounded private bank media collection.
        assert(Array.isArray(privateMedia)&&
          privateMedia.length<=6&&denseArray(privateMedia),
          'unsafe_public_projection');
        // Media rows can carry private asset metadata and getters.
        // Transfer only the fields needed by the protected media contract.
        const protectedMedia=[];
        for(let index=0;index<privateMedia.length;index++){
          const slot=Object.getOwnPropertyDescriptor(privateMedia,index);
          assert(slot&&Object.hasOwn(slot,'value'),'unsafe_public_projection');
          const image=slot.value;
          protectedMedia.push({
            id:'image-'+(index+1),type:image?.type,url:image?.url,
            alt:image?.alt
          });
        }
        // Project only the approved presentation fields, never spread an
        // arbitrary private adapter object into the output preparation.
        const stimulus=presentation.stimulus;
        packet=toProtectedQuestion({
          instanceId,ref,prompt:presentation.prompt,
          ...(stimulus==null?{}:{stimulus}),
          responseSpec:projected.publicSpec
        },{sessionId:session.id,media:protectedMedia});
      }catch(_){throw reject('unsafe_public_projection')}
      // Opaque per-question choices must never become valid again later in
      // the same authenticated session, even if the random source collides.
      const oldChoices=new Set(session.issuedChoiceIds||[]);
      const nextChoices=packet.responseSpec.options||[];
      assert(nextChoices.every(choice=>!oldChoices.has(choice.id)),
        'unsafe_public_projection');
      for(const choice of nextChoices)oldChoices.add(choice.id);
      session.issuedChoiceIds=[...oldChoices];
      session.issuedInstanceIds=[...(session.issuedInstanceIds||[]),instanceId];
      session.current={ref,instanceId,packet,optionMap,issuedAt:at,answered:false,
        invalidSubmissions:0};
      session.issued+=1;
      state.lastRevealAt=at;
      state.reveals.push(at);
      return {status:'question',question:clone(packet),
        progress:safeProgress(session),resumed:false};
    });
  }
  async function submitAnswer({context,sessionId,instanceId,response}={}){
    return transact(context,async(state,at,identity)=>{
      const session=findSession(state,sessionId,at);
      assert(session.phase==='active'&&session.current,'question_not_active');
      const item=session.current;
      assert(typeof instanceId==='string'&&instanceId===item.instanceId,
        'question_not_active');
      if(item.answered)return {status:'already_recorded',
        progress:safeProgress(session)};
      const verifiedPacket=validateActivePacket(session);
      assert(item.invalidSubmissions<settings.maxInvalidSubmissions,
        'invalid_answer_limit');
      let answer;
      try{
        answer=validateAnswer(response,verifiedPacket.responseSpec,
          settings.maxAnswerBytes);
      }catch(error){
        // Validation errors are not a chance to enumerate correct answers.
        item.invalidSubmissions+=1;
        return {status:'invalid_answer',remainingSubmissions:
          Math.max(0,settings.maxInvalidSubmissions-item.invalidSubmissions),
          progress:safeProgress(session)};
      }
      let graded;
      try{
        graded=await bank.grade({
          identity,ref:item.ref,instanceId:item.instanceId,
          answer:canonicalAnswer(answer,item.optionMap,
            verifiedPacket.responseSpec.kind),mode:session.mode
        });
      }catch(_){throw reject('private_grading_unavailable')}
      // A private grader may supply a changing getter. Validate one owned
      // status and use the exact same value for counters and feedback.
      const gradeStatus=graded?.status;
      assert(isObj(graded)&&[
        'correct','incorrect','partial','needs-review','ungraded','invalid'
      ].includes(gradeStatus),'private_grading_unavailable');
      if(gradeStatus==='invalid'){
        item.invalidSubmissions+=1;
        return {status:'invalid_answer',remainingSubmissions:
          Math.max(0,settings.maxInvalidSubmissions-item.invalidSubmissions),
          progress:safeProgress(session)};
      }
      item.answered=true;
      item.packet=null; // Discard previously exposed content from active store.
      item.optionMap=null; // Canonical answer IDs are no longer needed.
      item.grade=gradeStatus; // No raw answer or private explanation stored.
      session.answered+=1;
      session.counts[gradeStatus]+=1;
      if(session.answered===session.refs.length)session.phase='completed';
      return {
        status:'recorded',
        progress:safeProgress(session),
        // Exam secrecy: no grading feedback before session completion.
        ...(session.mode==='train'?{feedback:{status:gradeStatus}}:{})
      };
    });
  }
  async function summary({context,sessionId}={}){
    return transact(context,async(state,at)=>{
      const session=findSession(state,sessionId,at);
      return {status:session.phase,progress:safeProgress(session),
        ...(session.phase==='completed'?{results:{...session.counts}}:{})};
    });
  }
  return Object.freeze({createSession,nextQuestion,submitAnswer,summary});
}
module.exports={defaults,createInMemoryStore,createProtectedDelivery};
