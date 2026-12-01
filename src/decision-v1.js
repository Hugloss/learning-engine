/* Public learning core: safe evidence summaries and a private policy decision port. */
'use strict';
const EVIDENCE_VERSION='learning-evidence.v1';
const DECISION_VERSION='learning-decision.v1';
const OUTCOMES=['completed','incomplete','invalid','ungraded','needs-review'];
const LEVELS=['incorrect','limited','partial','correct','excellent'];
const ASSISTANCE=['none','hint','retry','revealed','unknown'];
const REASONS=Object.freeze({
 practice_similar:['needs_reinforcement','assistance_observed','unseen_skill'],
 practice_prerequisite:['prerequisite_needed'],
 increase_difficulty:['ready_for_challenge'],
 spaced_review:['review_due'],
 continue:['continue_sequence'],
 hold:['insufficient_evidence','policy_unavailable','session_not_complete',
  'no_eligible_question','safety_hold'],
 manual_review:['needs_review']
});
const TOKEN=/^[a-z][a-z0-9-]{1,95}$/;
const isObject=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const isToken=x=>typeof x==='string'&&TOKEN.test(x);
const assert=(condition,message)=>{if(!condition)throw new Error(message);};
// External evidence and private policy decisions must be checked as actually
// provided. Custom toJSON hooks could promote draft attempts or substitute a
// different, valid-looking policy decision before validation.
function copy(input,{dataOnly=false}={}){
 const bad=()=>{throw new Error('Invalid learning data snapshot')};
 const seen=new WeakSet();
 let remaining=300000;
 function capture(value,depth){
  if(value===null||typeof value==='string'||typeof value==='boolean')
   return value;
  if(typeof value==='number'&&Number.isFinite(value))return value;
  if(!value||typeof value!=='object'||depth>12||remaining--<=0||
     seen.has(value)||Object.hasOwn(value,'toJSON'))return bad();
  seen.add(value);
  try{
   if(Array.isArray(value)){
    if(value.length>20000)return bad();
    const result=[];
    for(let i=0;i<value.length;i++){
     const slot=Object.getOwnPropertyDescriptor(value,i);
     if(!slot||!Object.hasOwn(slot,'value'))return bad();
     result.push(capture(slot.value,depth+1));
    }
    return result;
   }
   const prototype=Object.getPrototypeOf(value);
   if(prototype!==Object.prototype&&prototype!==null)return bad();
   const keys=Object.keys(value);
   if(keys.length>64)return bad();
   const result={};
   for(const key of keys){
    if(['__proto__','constructor','prototype'].includes(key))return bad();
    const slot=Object.getOwnPropertyDescriptor(value,key);
    if(!slot||dataOnly&&!Object.hasOwn(slot,'value'))return bad();
    const raw=Object.hasOwn(slot,'value')?slot.value:value[key];
    if(raw!==undefined)result[key]=capture(raw,depth+1);
   }
   return result;
  }finally{seen.delete(value);}
 }
 return capture(input,0);
}
const onlyKeys=(o,keys)=>isObject(o)&&Object.keys(o).every(k=>keys.includes(k));
const counters=keys=>Object.fromEntries(keys.map(k=>[k,0]));

// Attempt/instance IDs are opaque ledger keys, not display strings.
// Reject invisible direction controls and delimiter spoofing without changing
// historical visible punctuation such as s:1 and valid Swedish letters.
const EVIDENCE_ID_CONTROL=/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060\u2066-\u2069\ufeff]/u;
const UNPAIRED_SURROGATE=/[\uD800-\uDFFF]/u;
const validEvidenceKey=value=>typeof value==='string'&&value.length<=160&&
 value.trim().length>0&&value===value.trim()&&
 !EVIDENCE_ID_CONTROL.test(value)&&!UNPAIRED_SURROGATE.test(value);

// Snapshot IDs bind trusted policy decisions to one evidence version.
// Treat them as opaque keys, never text with invisible formatting.
const SNAPSHOT_CONTROLS=/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060\u2066-\u2069\ufeff]/u;
const validSnapshotId=value=>typeof value==='string'&&value.length<=128&&
 value.trim().length>0&&value===value.trim()&&
 !SNAPSHOT_CONTROLS.test(value)&&!UNPAIRED_SURROGATE.test(value);

function validateRef(ref){
 assert(onlyKeys(ref,['bankId','id','revision'])&&isToken(ref.bankId)&&
  isToken(ref.id)&&Number.isSafeInteger(ref.revision)&&ref.revision>=1,
  'Invalid bank-scoped question reference');
 return ref;
}
function validateFocus(focus){
 assert(onlyKeys(focus,['bankId','skillId'])&&isToken(focus.bankId)&&
  isToken(focus.skillId),'Invalid learning focus');
 return focus;
}
// Trusted summaries may come from durable snapshots or external ports.
// A sparse array is not a valid complete set of rubric/skill observations.
function denseArray(value,max){
 if(!Array.isArray(value)||value.length>max)return false;
 for(let i=0;i<value.length;i++)if(!Object.hasOwn(value,i))return false;
 return true;
}
function validateEvidence(row){
 assert(isObject(row)&&row.schemaVersion===EVIDENCE_VERSION&&
  validEvidenceKey(row.attemptId)&&validEvidenceKey(row.instanceId)&&
  isToken(row.mode)&&ASSISTANCE.includes(row.assistance)&&
  denseArray(row.skillIds,64)&&row.skillIds.length>0&&
  row.skillIds.every(isToken)&&typeof row.reviewStatus==='string'&&
  row.reviewStatus.length>0&&row.reviewStatus.length<=64&&
  OUTCOMES.includes(row.outcome)&&isObject(row.evaluation)&&
  denseArray(row.evaluation.criteria,32)&&
  new Set(row.evaluation.criteria.map(c=>c?.id)).size===row.evaluation.criteria.length&&
  row.evaluation.criteria.every(c=>isObject(c)&&isToken(c.id)&&
    LEVELS.includes(c.level)),'Invalid learning evidence');
 validateRef(row.questionRef);
 assert(onlyKeys(row.assessmentRef,['bankId','id','revision'])&&
  isToken(row.assessmentRef.bankId)&&isToken(row.assessmentRef.id)&&
  Number.isSafeInteger(row.assessmentRef.revision)&&row.assessmentRef.revision>=1&&
  row.assessmentRef.bankId===row.questionRef.bankId,
  'Invalid evidence assessment provenance');
 assert(onlyKeys(row.evaluator,['id','revision','source'])&&
  isToken(row.evaluator.id)&&Number.isSafeInteger(row.evaluator.revision)&&
  row.evaluator.revision>=1&&['deterministic','plugin'].includes(row.evaluator.source),
  'Invalid evidence evaluator provenance');
 if(row.rubricRef!==undefined)
  assert(onlyKeys(row.rubricRef,['id','revision'])&&isToken(row.rubricRef.id)&&
   Number.isSafeInteger(row.rubricRef.revision)&&row.rubricRef.revision>=1,
   'Invalid evidence rubric provenance');
 assert((row.evaluation.criteria.length===0||row.rubricRef!==undefined)&&
  (row.outcome==='completed'||row.evaluation.criteria.length===0),
  'Invalid evidence rubric criteria');
 assert(row.outcome==='completed'?
  LEVELS.includes(row.evaluation.level):row.evaluation.level===null,
  'Invalid graded or ungraded evidence');
 if(row.difficultyBand!==undefined)
  assert(isToken(row.difficultyBand)&&row.difficultyBand.length<=64,
   'Invalid evidence difficulty band');
 if(row.activityKind!==undefined)
  assert(isToken(row.activityKind)&&row.activityKind.length<=64,
   'Invalid evidence activity kind');
 if(row.observedDay!==undefined)
  assert(Number.isSafeInteger(row.observedDay)&&row.observedDay>=0&&
   row.observedDay<=200000,'Invalid evidence day');
 return row;
}
// Aggregate observations without inventing mastery or proprietary selection.
function evidenceView({entries,focus}){
 // A durable evidence adapter can provide mutable objects and getters.
 // Analyze exactly the validated snapshot, never re-read source objects.
 try{focus=copy(focus)}catch(_){throw Error('Invalid learning focus')}
 validateFocus(focus);
 assert(Array.isArray(entries)&&entries.length<=20000,'Invalid evidence population');
 try{entries=copy(entries,{dataOnly:true})}catch(_){throw Error('Invalid learning evidence')}
 assert(denseArray(entries,20000),'Invalid evidence population');
 const seen=new Set(),qualified=new Set(),successes=new Set(),days=new Set(),
  independentInstances=new Set(),seenInstances=new Set();
 const byOutcome=counters(OUTCOMES),byLevel=counters(LEVELS),
  qualifiedByLevel=counters(LEVELS),byAssistance=counters(ASSISTANCE);
 const byDifficulty=Object.create(null),byActivity=Object.create(null),
  criterionNeeds=Object.create(null);
 let observed=0,independent=0,unreviewed=0,knownDay=0,latestIndependentDay=null;
 for(const row of entries){
  validateEvidence(row);
  assert(!seen.has(row.attemptId),'Duplicate attempt evidence');
  seen.add(row.attemptId);
  if(row.questionRef.bankId!==focus.bankId||!row.skillIds.includes(focus.skillId))continue;
  const firstInstance=!seenInstances.has(row.instanceId);
  seenInstances.add(row.instanceId);
  observed+=1;
  byOutcome[row.outcome]+=1;
  byAssistance[row.assistance]+=1;
  if(row.evaluation.level!==null)byLevel[row.evaluation.level]+=1;
  if(row.difficultyBand!==undefined)
   byDifficulty[row.difficultyBand]=(byDifficulty[row.difficultyBand]||0)+1;
  if(row.activityKind!==undefined)
   byActivity[row.activityKind]=(byActivity[row.activityKind]||0)+1;
  const reviewed=['reviewed','published'].includes(row.reviewStatus);
  if(!reviewed)unreviewed+=1;
  if(!reviewed||row.assistance!=='none'||row.outcome!=='completed')continue;
  assert(firstInstance&&!independentInstances.has(row.instanceId),
    'Duplicate independently qualified question instance');
  independentInstances.add(row.instanceId);
  independent+=1;
  qualifiedByLevel[row.evaluation.level]+=1;
  const ref=row.questionRef;
  // A new revision of the same canonical question is not a new skill
  // demonstration. Revisions retain provenance, but not extra diversity.
  const key=ref.bankId+'/'+ref.id;
  qualified.add(key);
  if(['correct','excellent'].includes(row.evaluation.level))successes.add(key);
  if(row.observedDay!==undefined){
   days.add(row.observedDay);knownDay+=1;
   latestIndependentDay=latestIndependentDay===null?
     row.observedDay:Math.max(latestIndependentDay,row.observedDay);
  }
  for(const criterion of row.evaluation.criteria)
   if(!['correct','excellent'].includes(criterion.level))
    criterionNeeds[criterion.id]=(criterionNeeds[criterion.id]||0)+1;
 }
 return {
  schemaVersion:'learning-evidence-view.v1',focus:copy(focus),
  observedAttempts:observed,byOutcome,byLevel,qualifiedByLevel,byAssistance,
  byDifficulty:{...byDifficulty},byActivity:{...byActivity},
  unreviewedObservations:unreviewed,
  qualifiedIndependentAttempts:independent,
  distinctQualifiedQuestions:qualified.size,
  distinctSuccessfulQuestions:successes.size,
  knownObservationDays:knownDay,distinctObservationDays:days.size,
  latestIndependentDay,
  criterionNeeds:{...criterionNeeds},
  mastery:{level:'unknown',confidence:'insufficient',
   reason:'Requires an independently qualified bank-specific policy'}
 };
}
function validateDecision(row,expected){
 // This public validator can be used directly, outside the coordinator.
 // Only the actual owned bank IDs authorize cross-bank recommendations.
 const admitted=expected?.allowedBankIds,authorized=new Set();
 assert(Array.isArray(admitted)&&admitted.length>0&&admitted.length<=20,
  'Invalid decision authority scope');
 for(let index=0;index<admitted.length;index++){
  const slot=Object.getOwnPropertyDescriptor(admitted,index);
  assert(slot&&Object.hasOwn(slot,'value')&&isToken(slot.value)&&
   !authorized.has(slot.value),'Invalid decision authority scope');
  authorized.add(slot.value);
 }
 // The private policy may return objects with changing getters. Capture the
 // exact JSON-safe decision before checking scope, action or identity.
 try{row=copy(row)}catch(_){
  throw new Error('Invalid private policy decision envelope');
 }
 assert(onlyKeys(row,['schemaVersion','policyRef','snapshotId','focus',
  'action','reasonCode','target'])&&row.schemaVersion===DECISION_VERSION,
  'Invalid private policy decision envelope');
 assert(onlyKeys(row.policyRef,['id','revision'])&&isToken(row.policyRef.id)&&
  Number.isSafeInteger(row.policyRef.revision)&&row.policyRef.revision>=1,
  'Invalid decision policy reference');
 assert(validSnapshotId(row.snapshotId)&&row.snapshotId===expected.snapshotId&&
  row.policyRef.id===expected.policyRef.id&&
  row.policyRef.revision===expected.policyRef.revision,
  'Stale or mismatched private policy decision');
 validateFocus(row.focus);
 assert(row.focus.bankId===expected.focus.bankId&&
  row.focus.skillId===expected.focus.skillId,'Decision focus mismatch');
 assert(Object.hasOwn(REASONS,row.action)&&
  REASONS[row.action].includes(row.reasonCode),'Invalid decision action or reason');
 if(['hold','manual_review'].includes(row.action)){
  assert(row.target===undefined,'Non-selecting decision cannot contain a target');
 }else{
  validateRef(row.target);
  assert(authorized.has(row.target.bankId),
   'Decision selected a question outside admitted banks');
 }
 return row;
}
function hold(reasonCode,snapshotId,focus){
 return {schemaVersion:DECISION_VERSION,
  policyRef:{id:'public-fallback',revision:1},snapshotId,
  focus:copy(focus),action:'hold',reasonCode};
}
function createCoordinator(policyPort=null){
 // The policy identity is part of the trust boundary, not a mutable field
 // to reread after an asynchronous recommendation returns.
 const policyIdentity=policyPort===null?null:{
  id:policyPort.id,revision:policyPort.revision
 };
 // Capture the approved implementation once, together with its identity.
 // Reassigning .recommend later must not change accepted policy provenance.
 const policyRecommend=policyPort===null?null:policyPort.recommend;
 if(policyPort!==null)
  assert(isObject(policyPort)&&isToken(policyIdentity.id)&&
   Number.isSafeInteger(policyIdentity.revision)&&policyIdentity.revision>=1&&
   typeof policyRecommend==='function','Invalid private policy port');
 async function recommend({entries,focus,snapshotId,sessionStatus='completed',
  allowedBankIds=null}){
  // Do not retain caller-owned focus identity across an asynchronous policy.
  // Capture before checking so changing getters cannot replace a checked skill.
  try{focus=copy(focus)}catch(_){throw Error('Invalid learning focus')}
  validateFocus(focus);
  assert(validSnapshotId(snapshotId),'Invalid snapshot identity');
  assert(['completed','in-progress','aborted'].includes(sessionStatus),
   'Invalid session state');
  // Scope is a caller-owned mutable array. Capture it before any await;
  // a policy port must never gain authorization by mutating the source.
  // Only the caller's own indexed bank entries define authorization.
  // An overridden Array iterator must not introduce additional bank IDs.
  const banks=[];
  if(allowedBankIds===null)banks.push(focus.bankId);
  else{
   assert(Array.isArray(allowedBankIds)&&
    Number.isSafeInteger(allowedBankIds.length)&&
    allowedBankIds.length>0&&allowedBankIds.length<=20,
    'Invalid allowed-bank scope');
   const count=allowedBankIds.length;
   for(let index=0;index<count;index++){
    const slot=Object.getOwnPropertyDescriptor(allowedBankIds,index);
    assert(slot&&Object.hasOwn(slot,'value'),'Invalid allowed-bank scope');
    banks.push(slot.value);
   }
  }
  assert(denseArray(banks,20)&&banks.length>0&&
   banks.every(isToken)&&new Set(banks).size===banks.length&&
   banks.includes(focus.bankId),'Invalid allowed-bank scope');
  // Never invoke a private policy before an examination is finished.
  if(sessionStatus!=='completed')return hold('session_not_complete',snapshotId,focus);
  const view=evidenceView({entries,focus});
  if(!policyPort)return hold('policy_unavailable',snapshotId,focus);
  let decision;
  try{
   decision=await Reflect.apply(policyRecommend,policyPort,[{
    schemaVersion:'learning-recommendation-request.v1',
    snapshotId,focus:copy(focus),evidence:view,allowedBankIds:[...banks]
   }]);
  }catch(_){
   // Never expose implementation details of a private policy to a client.
   return hold('policy_unavailable',snapshotId,focus);
  }
  return validateDecision(decision,{
   snapshotId,focus,allowedBankIds:banks,
   policyRef:policyIdentity
  });
 }
 return Object.freeze({recommend});
}
module.exports={DECISION_VERSION,LEVELS,OUTCOMES,REASONS,
 validateRef,validateDecision,evidenceView,createCoordinator};
