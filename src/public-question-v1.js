/* Public v1 question envelope: explicit projection, never serialize a bank question. */
'use strict';
const SCHEMA_VERSION='learning-public-question.v1';
const TOKEN=/^[a-z][a-z0-9-]{1,95}$/;
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const goodId=x=>typeof x==='string'&&TOKEN.test(x);
const check=(ok,msg)=>{if(!ok)throw new Error(msg);};
// Reject invisible control and bidi formatting that can mislead a learner or
// reviewer. Keep tabs/newlines and U+200D (legitimate joined emoji).
const INVISIBLE=/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200c\u200e-\u200f\u2028-\u202e\u2060\u2066-\u2069\ufeff]/u;
// Keep emoji family/profession joiners but not invisible joining inside words.
const EMOJI_JOINER=/\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?\u200D(?=\p{Extended_Pictographic})/gu;
// A malformed UTF-16 code unit is not a displayed character. Reject it
// before JSON or URL transport can silently replace it with U+FFFD.
const UNPAIRED_SURROGATE=/[\uD800-\uDFFF]/u;
const safeJoiners=value=>!value.replace(EMOJI_JOINER,'').includes('\u200D');
const validText=x=>typeof x==='string'&&x.length<=4000&&
 x.trim().length>0&&!INVISIBLE.test(x)&&
 !UNPAIRED_SURROGATE.test(x)&&safeJoiners(x);
// Envelope keys are opaque identifiers, never decorated display text.
const validEnvelopeId=(value,max)=>typeof value==='string'&&value.length<=max&&
 value.trim().length>0&&value===value.trim()&&
 !INVISIBLE.test(value)&&!UNPAIRED_SURROGATE.test(value)&&
 !value.includes('\u200D');
const only=(o,keys)=>plain(o)&&Object.keys(o).every(k=>keys.includes(k));
const SECRET_URL_KEYS=new Set([
 'access_token','api_key','apikey','authorization','auth','password',
 'secret','token','signature','sig','x-amz-signature','x-amz-credential',
 'x-amz-security-token','x-goog-signature','x-goog-credential',
 'auth_token','authtoken','session_token','client_secret',
 'access_key_id','awsaccesskeyid','x-api-key'
]);
function validateRef(ref){
 check(only(ref,['bankId','id','revision'])&&goodId(ref.bankId)&&
   goodId(ref.id)&&Number.isSafeInteger(ref.revision)&&ref.revision>=1,
   'Invalid public question reference');
 return ref;
}
function validateImage(row){
 check(only(row,['id','type','url','alt'])&&goodId(row.id)&&
   row.type==='image'&&validText(row.alt)&&row.alt.length<=500&&
   typeof row.url==='string'&&row.url.length>0&&row.url.length<=1024&&
   !UNPAIRED_SURROGATE.test(row.url),
   'Invalid static image asset');
 if(row.url.startsWith('https://')){
  // URL() silently normalizes tabs/newlines and empty userinfo markers.
  // Reject ambiguous raw inputs before parsing or rendering.
  check(!/[\s\\\u0000-\u001f\u007f-\u009f]/u.test(row.url)&&
    !row.url.slice(8).split(/[/?#]/,1)[0].includes('@'),
    'Unsafe static image URL');
  let url;
  try{url=new URL(row.url)}catch(_){throw new Error('Invalid image URL')}
  // A public image locator is never a private-media capability or a link
  // to a local service. URLs are not independent publisher/rights evidence.
  const host=url.hostname.toLowerCase().replace(/[.]$/,'');
  check(url.protocol==='https:'&&!url.username&&!url.password&&!url.hash&&
    !url.port&&host.includes('.')&&
    host!=='localhost'&&!host.endsWith('.localhost')&&
    !host.endsWith('.local')&&!host.endsWith('.internal')&&
    !/^(?:[0-9]+[.]){3}[0-9]+$/.test(host)&&!host.includes(':')&&
    [...url.searchParams.keys()].every(k=>!SECRET_URL_KEYS.has(k.toLowerCase())),
    'Unsafe static image URL');
 }else{
  check(/^(?:\.\/|\/(?!\/))[A-Za-z0-9_.\/-]+$/.test(row.url)&&
    !row.url.split('/').includes('..')&&!row.url.includes('//'),
    'Unsafe local static image path');
 }
 return row;
}
function validateResponse(response){
 // Guard the shape before reading .kind: invalid inputs should fail through
 // the public contract, not produce an accidental null-property TypeError.
 check(plain(response),'Unsupported public answer interaction');
 check(only(response,response.kind==='multi-select'?
    ['kind','options','selectionCount']:['kind','options'])&&
   ['single-choice','numeric','ordering','multi-select'].includes(response.kind),
   'Unsupported public answer interaction');
 if(response.kind==='numeric'){
  check(response.options===undefined,'Numeric response cannot contain options');
  return response;
 }
 check(Array.isArray(response.options)&&
   response.options.length>=2&&response.options.length<=12,
   'Invalid public answer options');
 if(response.kind==='multi-select')
  check(Number.isSafeInteger(response.selectionCount)&&
   response.selectionCount>=1&&
   response.selectionCount<response.options.length,
   'Invalid public selection count');
 const ids=new Set(),labels=new Set();
 for(const row of response.options){
  check(only(row,['id','label'])&&goodId(row.id)&&validText(row.label)&&
    !ids.has(row.id),'Duplicate or unsafe public option');
  // Distinct opaque IDs are not enough when two displayed answers look
  // identical after Unicode, Swedish casing and whitespace normalization.
  const label=row.label.normalize('NFC').toLocaleLowerCase('sv-SE')
   .trim().replace(/\s+/gu,' ');
  check(!labels.has(label),'Duplicate or unsafe public option label');
  ids.add(row.id);labels.add(label);
 }
 return response;
}
function snapshotEnvelope(question,kind){
 // Validate the actual supplied envelope. JSON serialization can call
 // toJSON hooks that hide private fields or substitute another question.
 const invalid=()=>{throw new Error('Invalid '+kind+' question envelope')};
 const seen=new WeakSet();
 let remaining=256;
 function capture(value,depth){
  if(value===null||typeof value==='string'||typeof value==='boolean')
   return value;
  if(typeof value==='number'&&Number.isFinite(value))return value;
  if(depth>8||remaining--<=0||(!plain(value)&&!Array.isArray(value))||
     seen.has(value)||Object.hasOwn(value,'toJSON'))return invalid();
  seen.add(value);
  try{
   if(Array.isArray(value)){
    if(value.length>12)return invalid();
    const rows=[];
    for(let index=0;index<value.length;index++){
     const field=Object.getOwnPropertyDescriptor(value,index);
     if(!field||!Object.hasOwn(field,'value'))return invalid();
     rows.push(capture(field.value,depth+1));
    }
    return rows;
   }
   const prototype=Object.getPrototypeOf(value);
   if(prototype!==Object.prototype&&prototype!==null)return invalid();
   const keys=Object.keys(value);
   if(keys.length>32)return invalid();
   const snapshot={};
   for(const key of keys){
    if(['__proto__','constructor','prototype'].includes(key))return invalid();
    const field=Object.getOwnPropertyDescriptor(value,key);
    if(!field)return invalid();
    // Display getters remain compatible when captured exactly once. Unlike
    // toJSON, their actual field identity still undergoes validation.
    const raw=Object.hasOwn(field,'value')?field.value:value[key];
    if(raw!==undefined)snapshot[key]=capture(raw,depth+1);
   }
   return snapshot;
  }finally{seen.delete(value);}
 }
 try{return capture(question,0)}
 catch(_){return invalid()}
}
function validatePublicQuestion(question){
 question=snapshotEnvelope(question,'public');
 check(only(question,['schemaVersion','sessionId','instanceId','ref',
  'prompt','stimulus','responseSpec','media'])&&
  question.schemaVersion===SCHEMA_VERSION&&
  validEnvelopeId(question.sessionId,128)&&
  validEnvelopeId(question.instanceId,160)&&
  validText(question.prompt),'Invalid public question envelope');
 validateRef(question.ref);
 validateResponse(question.responseSpec);
 if(question.stimulus!==undefined)
  check(validText(question.stimulus),'Invalid public stimulus');
 if(question.media!==undefined){
  check(Array.isArray(question.media)&&question.media.length<=6,
    'Too many public images');
  const ids=new Set();
  for(const item of question.media){
   validateImage(item);
   check(!ids.has(item.id),'Duplicate image asset');
   ids.add(item.id);
  }
 }
 return question;
}
// By design: strip every unknown/internal field (answer keys, rubrics, skill
// graph, provenance and selection weights). No private source is serialized.
function toPublicQuestion(presentation,{sessionId,media=[]}={}){
 const responseSpec=presentation?.responseSpec;
 check(plain(presentation)&&plain(responseSpec),
  'Invalid question presentation');
 // Capture the interaction kind and options once. A private adapter's
 // changing getter must not turn a reviewed choice into a numeric question.
 const kind=responseSpec.kind,selectionCount=responseSpec.selectionCount,
   rawOptions=responseSpec.options;
 // Reject a massive or holey caller collection BEFORE invoking Array.map.
 // Both limits are part of the public v1 envelope contract.
 const denseList=items=>{
  if(!Array.isArray(items))return false;
  for(let index=0;index<items.length;index++){
   const slot=Object.getOwnPropertyDescriptor(items,index);
   if(!slot||!Object.hasOwn(slot,'value'))return false;
  }
  return true;
 };
 check(Array.isArray(media)&&media.length<=6&&denseList(media),
  'Invalid public media list');
 const choiceKind=['single-choice','ordering','multi-select'].includes(kind);
 if(choiceKind)
  check(Array.isArray(rawOptions)&&
   rawOptions.length>=2&&rawOptions.length<=12&&
   denseList(rawOptions),'Invalid public answer options');
 const publicResponse={
  kind,
  ...(choiceKind?{
   options:Array.prototype.map.call(rawOptions,x=>({
    id:x?.id,label:x?.label}))
  }:{}),
  ...(kind==='multi-select'?{selectionCount}:{})
 };
 // Capture each authorized field once before creating the reviewed
 // envelope. An adapter getter must not retarget a question between reads.
 const privateRef=presentation.ref,stimulus=presentation.stimulus;
 const publicRef=privateRef?{
  bankId:privateRef.bankId,id:privateRef.id,revision:privateRef.revision
 }:null;
 const question={
  schemaVersion:SCHEMA_VERSION,sessionId,
  instanceId:presentation.instanceId,
  ref:publicRef,
  prompt:presentation.prompt,
  ...(stimulus==null?{}:{stimulus}),
  responseSpec:publicResponse,
  media:Array.prototype.map.call(media,item=>({
   id:item?.id,type:item?.type,url:item?.url,alt:item?.alt}))
 };
 return validatePublicQuestion(question);
}

const PROTECTED_SCHEMA_VERSION='learning-protected-question.v1';
// Private media is always served through a server-authorized, expiring,
// instance-bound route. Never emit a permanent public CDN URL for a private bank.
const PRIVATE_MEDIA_URL=/^\/api\/learning\/media\/[A-Za-z0-9_-]{32,128}$/;
function validateProtectedQuestion(question){
 question=snapshotEnvelope(question,'protected');
 check(only(question,['schemaVersion','sessionId','instanceId','prompt',
  'stimulus','responseSpec','media'])&&
  question.schemaVersion===PROTECTED_SCHEMA_VERSION&&
  validEnvelopeId(question.sessionId,128)&&
  validEnvelopeId(question.instanceId,160)&&
  validText(question.prompt),'Invalid protected question envelope');
 validateResponse(question.responseSpec);
 if(question.responseSpec.kind!=='numeric')
  check(question.responseSpec.options.every(row=>
   /^choice-[a-f0-9]{32}$/.test(row.id)),
   'Protected choices require opaque per-session option IDs');
 if(question.stimulus!==undefined)
  check(validText(question.stimulus),'Invalid protected stimulus');
 if(question.media!==undefined){
  check(Array.isArray(question.media)&&question.media.length<=6,
   'Too many protected images');
  const ids=new Set();
  for(const item of question.media){
   validateImage(item);
   check(PRIVATE_MEDIA_URL.test(item.url),
    'Protected image must use an authorized expiring media route');
   check(!ids.has(item.id),'Duplicate protected image ID');
   ids.add(item.id);
  }
 }
 return question;
}
function toProtectedQuestion(presentation,options={}){
 const publicPacket=toPublicQuestion(presentation,options);
 // No stable bank/question IDs or private learning targets enter a protected
 // client. The server keeps the mapping inside the authenticated session.
 const packet={
  schemaVersion:PROTECTED_SCHEMA_VERSION,
  sessionId:publicPacket.sessionId,instanceId:publicPacket.instanceId,
  prompt:publicPacket.prompt,
  ...(publicPacket.stimulus===undefined?{}:{stimulus:publicPacket.stimulus}),
  responseSpec:publicPacket.responseSpec,media:publicPacket.media
 };
 return validateProtectedQuestion(packet);
}

module.exports={SCHEMA_VERSION,PROTECTED_SCHEMA_VERSION,validatePublicQuestion,
  toPublicQuestion,validateProtectedQuestion,toProtectedQuestion};
