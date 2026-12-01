'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {PublicQuestion:Public}=require('../index');
const source=()=>({
 instanceId:'session:1',ref:{bankId:'radiology',id:'scan-1',revision:2},
 prompt:'Vilken struktur visas?',stimulus:'En schematisk bild',
 responseSpec:{kind:'single-choice',options:[
  {id:'option-a',label:'Struktur A',correct:false,privateWeight:0.75},
  {id:'option-b',label:'Struktur B',correct:true,privateWeight:0.95}
 ]},
 assessmentSpec:{correctOptionId:'option-b',policyId:'private-rubric'},
 answer:'option-b',secretRubric:{threshold:6},
 skillIds:['private-skill-graph'],provenance:{privateSource:'secret bank'}
});
test('public projection strips every internal answer, rubric and policy field',()=>{
 const packet=Public.toPublicQuestion(source(),{sessionId:'session-1'});
 assert.equal(packet.schemaVersion,'learning-public-question.v1');
 assert.equal(packet.responseSpec.options.length,2);
 assert.deepEqual(Object.keys(packet.responseSpec.options[0]),['id','label']);
 const encoded=JSON.stringify(packet);
 for(const secret of ['correctOptionId','private-rubric','privateWeight',
   'private-skill-graph','privateSource','secretRubric','"correct":true'])
  assert.equal(encoded.includes(secret),false,secret);
});
test('a static medical picture can be provided without enabling interaction',()=>{
 const packet=Public.toPublicQuestion(source(),{sessionId:'session-1',
  media:[{id:'img-1',type:'image',url:'https://cdn.example.org/scan.webp',
    alt:'Schematisk anatomisk illustration',metadata:'private'}]});
 assert.deepEqual(packet.media,[{
  id:'img-1',type:'image',url:'https://cdn.example.org/scan.webp',
  alt:'Schematisk anatomisk illustration'
 }]);
 assert.equal(packet.media[0].type,'image');
});
test('public packet rejects raw answer keys and secret policy fields',()=>{
 const p=Public.toPublicQuestion(source(),{sessionId:'session-1'});
 assert.throws(()=>Public.validatePublicQuestion({...p,correctAnswer:'option-b'}),
  /envelope/);
 assert.throws(()=>Public.validatePublicQuestion({...p,
  responseSpec:{...p.responseSpec,correctOptionId:'option-b'}}),/interaction/);
 assert.throws(()=>Public.validatePublicQuestion({...p,
  responseSpec:{...p.responseSpec,options:[
   ...p.responseSpec.options,{id:'option-a',label:'Duplicate'}
  ]}}),/Duplicate/);
});
test('unsupported media and unsafe resource paths are rejected',()=>{
 for(const url of ['javascript:alert(1)','http://insecure.test/x.png',
   '//attacker.test/x.png','../outside.png','./assets/../secret.png']){
  assert.throws(()=>Public.toPublicQuestion(source(),{sessionId:'session-1',
   media:[{id:'img-1',type:'image',url,alt:'Bild'}]}),/Unsafe/);
 }
 assert.throws(()=>Public.toPublicQuestion(source(),{sessionId:'session-1',
  media:[{id:'img-1',type:'video',url:'./assets/test.webm',alt:'Video'}]}),
  /Invalid static image/);
});
test('public image locators reject internal hosts and credential-bearing URLs',()=>{
 for(const url of [
  'https://localhost/example.png','https://localhost./example.png',
  'https://127.0.0.1/example.png','https://127.1/example.png',
  'https://192.168.1.9/example.png','https://[::1]/example.png',
  'https://cdn.local/example.png','https://docs.internal/example.png',
  'https://cdn.example.org:8443/example.png',
  'https://cdn.example.org/example.png?token=private',
  'https://cdn.example.org/example.png?client%5Fsecret=private',
  'https://cdn.example.org/example.png?X-API-Key=',
  'https://cdn.example.org/example.png?x-amz-signature=x',
  'https://cdn.example.org/line\nfeed.png',
  'https://cdn.example.org/tab\tname.png',
  'https://@cdn.example.org/example.png'
 ]){
  assert.throws(()=>Public.toPublicQuestion(source(),{sessionId:'demo',
   media:[{id:'img-1',type:'image',url,alt:'Synthetic illustration'}]}),
   /Unsafe static image URL/,url);
 }
 const url='https://cdn.example.org/diagram.png?edition=2026&locale=sv';
 const packet=Public.toPublicQuestion(source(),{sessionId:'demo',media:[
  {id:'img-1',type:'image',url,alt:'Fictional diagram'}
 ]});
 assert.equal(packet.media[0].url,url);
});

test('numeric questions have no answer options in a public packet',()=>{
 const q=source();q.responseSpec={kind:'numeric'};
 const packet=Public.toPublicQuestion(q,{sessionId:'s'});
 assert.deepEqual(packet.responseSpec,{kind:'numeric'});
});

test('public and protected projections reject invisible question text and choices',()=>{
 for(const field of ['prompt','stimulus','option']){
  const q=source();
  if(field==='option')q.responseSpec.options[0].label='Svar\u202e A';
  else q[field]='Ett exempel\u200b med dold text';
  assert.throws(()=>Public.toPublicQuestion(q,{sessionId:'session-1'}),
   /public question envelope|public stimulus|public option/);
 }
 const protectedQ=source();
 protectedQ.responseSpec.options=[
  {id:'choice-'+'a'.repeat(32),label:'First'},
  {id:'choice-'+'b'.repeat(32),label:'Second\u2066'}
 ];
 assert.throws(()=>Public.toProtectedQuestion(protectedQ,{sessionId:'session-1'}),
  /public option/);
});

test('generic question display rejects hidden Unicode in every projected field',()=>{
 for(const character of ['\u0085','\u009f','\u00ad','\u061c','\u180e',
  '\u200c','\u2028','\u2029','\u2060']){
  const prompt=source();prompt.prompt='Display '+character+' text';
  assert.throws(()=>Public.toPublicQuestion(prompt,{sessionId:'demo-session'}),
   /Invalid public question envelope/);
  const option=source();option.responseSpec.options[0].label='Choice '+character+' label';
  assert.throws(()=>Public.toPublicQuestion(option,{sessionId:'demo-session'}),
   /Duplicate or unsafe public option/);
  assert.throws(()=>Public.toPublicQuestion(source(),{sessionId:'demo-session',
   media:[{id:'image-1',type:'image',url:'./assets/example.png',
    alt:'Diagram '+character+' caption'}]}),/Invalid static image/);
  const protectedPacket={
   schemaVersion:'learning-protected-question.v1',sessionId:'demo-session',
   instanceId:'instance',prompt:'Text '+character+' prompt',
   responseSpec:{kind:'single-choice',options:[
    {id:'choice-'+'a'.repeat(32),label:'First'},
    {id:'choice-'+'b'.repeat(32),label:'Second'}]}
  };
  assert.throws(()=>Public.validateProtectedQuestion(protectedPacket),
   /Invalid protected question envelope/);
 }
 const good=source();good.prompt='A teacher 👩‍🏫 explains\nclearly';
 assert.doesNotThrow(()=>Public.toPublicQuestion(good,{sessionId:'demo-session'}));
});

test('image alt text obeys the same safety contract without blocking joined emoji',()=>{
 const bad=source();
 assert.throws(()=>Public.toPublicQuestion(bad,{sessionId:'session-1',
  media:[{id:'img-1',type:'image',url:'./assets/synthetic.png',
   alt:'Illustration\u202e'}]}),/Invalid static image/);
 const q=source();
 q.prompt='👨‍👩‍👧 lär sig\ntillsammans';
 q.responseSpec.options[0].label='Ett svar 🦊';
 const result=Public.toPublicQuestion(q,{sessionId:'session-1',media:[
  {id:'img-1',type:'image',url:'./assets/synthetic.png',alt:'Familj 👨‍👩‍👧'}
 ]});
 assert.equal(result.responseSpec.options.length,2);
 assert.ok(result.prompt.includes('👨‍👩‍👧'));
});

test('malformed response definitions fail with controlled public-contract errors',()=>{
 const clean=Public.toPublicQuestion(source(),{sessionId:'session-1'});
 for(const responseSpec of [null,undefined,[],42]){
  assert.throws(()=>Public.validatePublicQuestion({...clean,responseSpec}),
   /Unsupported public answer interaction/);
 }
 const malformed=source();
 malformed.responseSpec.options[0]=null;
 assert.throws(()=>Public.toPublicQuestion(malformed,{sessionId:'session-1'}),
  /Duplicate or unsafe public option/);
});

test('malformed media inputs cannot bypass public projection validation',()=>{
 for(const media of [null,42,{},'raw']){
  assert.throws(()=>Public.toPublicQuestion(source(),{
   sessionId:'session-1',media}),/Invalid public media list/);
 }
 for(const item of [null,[],{},'raw']){
  assert.throws(()=>Public.toPublicQuestion(source(),{
   sessionId:'session-1',media:[item]}),/Invalid static image asset/);
 }
});

test('public projections reject visually duplicate answers even with distinct IDs',()=>{
 for(const [first,second] of [
  ['Första svar','första svar'],
  ['Första svar','Första svar'],
  ['Nästa steg',' NÄSTA    STEG ']
 ]){
  const q=source();
  q.responseSpec.options[0].label=first;
  q.responseSpec.options[1].label=second;
  assert.throws(()=>Public.toPublicQuestion(q,{sessionId:'session-1'}),
   /Duplicate or unsafe public option label/);
 }
});

test('protected question projections also reject normalized duplicate choices',()=>{
 const q=source();
 q.responseSpec.options[0]={id:'choice-'+'a'.repeat(32),
  label:'Samma svar'};
 q.responseSpec.options[1]={id:'choice-'+'b'.repeat(32),
  label:'samma   SVAR'};
 assert.throws(()=>Public.toProtectedQuestion(q,{sessionId:'session-1'}),
  /Duplicate or unsafe public option label/);
 q.responseSpec.options[1].label='Ett annat svar';
 const accepted=Public.toProtectedQuestion(q,{sessionId:'session-1'});
 assert.equal(accepted.responseSpec.options.length,2);
});

test('public projection rejects disguised text joiners but accepts joined emoji',()=>{
 for(const field of ['prompt','stimulus','label','alt']){
  const q=source();
  const media=[{id:'picture',type:'image',url:'./assets/example.png',alt:'Bild'}];
  if(field==='prompt')q.prompt='En\u200Dfråga';
  if(field==='stimulus')q.stimulus='En\u200Dsituation';
  if(field==='label')q.responseSpec.options[0].label='Svar\u200Dtext';
  if(field==='alt')media[0].alt='Ett\u200Ddiagram';
  assert.throws(()=>Public.toPublicQuestion(q,{sessionId:'demo',media}),
   /public question envelope|public stimulus|public option|Invalid static image/);
 }
 const q=source();q.prompt='👩🏽‍💻 och 👨‍👩‍👧';
 q.responseSpec.options[0].label='❤️‍🔥';
 assert.equal(Public.toPublicQuestion(q,{sessionId:'demo'}).prompt,q.prompt);
});


test('session and instance envelopes refuse controls and noncanonical IDs',()=>{
 for(const bad of [' ',' session','session ','session\u202e',
  'session\u200d','session\u0085','session\u00ad']){
  assert.throws(()=>Public.toPublicQuestion(source(),{sessionId:bad}),
   /Invalid public question envelope/);
  const q=source();q.instanceId=bad;
  assert.throws(()=>Public.toPublicQuestion(q,{sessionId:'safe-session'}),
   /Invalid public question envelope/);
 }
 const q=source();q.instanceId='lesson:ö-1';
 assert.equal(Public.toPublicQuestion(q,{sessionId:'class:ö'}).instanceId,'lesson:ö-1');
 for(const key of ['sessionId','instanceId']){
  const bad={schemaVersion:'learning-protected-question.v1',
   sessionId:'session-safe',instanceId:'instance-safe',
   prompt:'Vilken färg?',responseSpec:{kind:'numeric'}};
  bad[key]='hidden\u2066';
  assert.throws(()=>Public.validateProtectedQuestion(bad),
   /Invalid protected question envelope/);
 }
});

test('direct public and protected envelope validators capture checked fields',()=>{
 const clean=Public.toPublicQuestion(source(),{sessionId:'session-1'});
 let reads=0;
 const mutable={...clean};
 Object.defineProperty(mutable,'prompt',{enumerable:true,
  get:()=>++reads===1?'Safe prompt':
   'Unsafe'+String.fromCharCode(0x202e)});
 const accepted=Public.validatePublicQuestion(mutable);
 assert.equal(accepted.prompt,'Safe prompt');
 assert.equal(JSON.stringify(accepted).includes('Unsafe'),false);
 reads=0;
 const nested=Public.toPublicQuestion(source(),{sessionId:'session-1'});
 Object.defineProperty(nested.responseSpec.options[0],'label',{enumerable:true,
  get:()=>++reads===1?'Struktur A':
   'Unsafe'+String.fromCharCode(0x202e)});
 assert.equal(Public.validatePublicQuestion(nested).responseSpec.options[0].label,
  'Struktur A');
 reads=0;
 const protectedPacket={schemaVersion:Public.PROTECTED_SCHEMA_VERSION,
  sessionId:'session-1',instanceId:'instance-1',prompt:'Safe prompt',
  responseSpec:{kind:'numeric'}};
 Object.defineProperty(protectedPacket,'prompt',{enumerable:true,
  get:()=>++reads===1?'Safe prompt':
   'Unsafe'+String.fromCharCode(0x202e)});
 assert.equal(Public.validateProtectedQuestion(protectedPacket).prompt,
  'Safe prompt');
});

test('public projection bounds media and options before invoking map',()=>{
 const hugeMedia=new Array(1000);
 hugeMedia.map=()=>{throw Error('unbounded media map invoked');};
 assert.throws(()=>Public.toPublicQuestion(source(),{
  sessionId:'session-1',media:hugeMedia}),/Invalid public media list/);
 const sparseMedia=[{id:'one',type:'image',url:'./diagram.png',
  alt:'Illustration'},,];
 assert.throws(()=>Public.toPublicQuestion(source(),{
  sessionId:'session-1',media:sparseMedia}),/Invalid public media list/);
 const q=source();
 q.responseSpec.options=new Array(1000);
 q.responseSpec.options.map=()=>{
  throw Error('unbounded options map invoked');
 };
 assert.throws(()=>Public.toPublicQuestion(q,{sessionId:'session-1'}),
  /Invalid public answer options/);
 const short=source();
 short.responseSpec.options=[{id:'one',label:'One'},,];
 assert.throws(()=>Public.toPublicQuestion(short,{sessionId:'session-1'}),
  /Invalid public answer options/);
});

test('media projection ignores caller-controlled array map implementation',()=>{
 const q=source();
 const media=[{id:'one',type:'image',url:'./diagram.png',
  alt:'Diagram of a synthetic example'}];
 media.map=()=>{throw Error('caller map must not be invoked')};
 q.responseSpec.options.map=()=>{
  throw Error('private options map must not be invoked');
 };
 const projected=Public.toPublicQuestion(q,{sessionId:'session-1',media});
 assert.equal(projected.media.length,1);
 assert.equal(projected.responseSpec.options.length,2);
});

test('public question identity and response kind are pinned from one adapter read',()=>{
 const presentation={instanceId:'instance-one',prompt:'What is six?'};
 let refs=0,specs=0;
 Object.defineProperty(presentation,'ref',{get(){
  refs++;return refs===1?
   {bankId:'physics',id:'question-real',revision:1}:
   {bankId:'clinical',id:'question-forged',revision:1};
 }});
 Object.defineProperty(presentation,'responseSpec',{get(){
  specs++;return specs===1?{kind:'numeric'}:
   {kind:'single-choice',options:[{id:'one',label:'One'},{id:'two',label:'Two'}]};
 }});
 const projected=Public.toPublicQuestion(presentation,{sessionId:'session-one'});
 assert.deepEqual(projected.ref,
  {bankId:'physics',id:'question-real',revision:1});
 assert.deepEqual(projected.responseSpec,{kind:'numeric'});
 assert.deepEqual([refs,specs],[1,1]);
});

test('changing response-kind getters cannot erase authorized answer choices',()=>{
 const q=source(),options=q.responseSpec.options;
 let kindReads=0,optionsReads=0;
 Object.defineProperty(q.responseSpec,'kind',{get(){
  kindReads++;return kindReads===1?'single-choice':'numeric';
 }});
 Object.defineProperty(q.responseSpec,'options',{get(){
  optionsReads++;return optionsReads===1?options:[];
 }});
 const projected=Public.toPublicQuestion(q,{sessionId:'session-one'});
 assert.equal(projected.responseSpec.kind,'single-choice');
 assert.deepEqual(projected.responseSpec.options,[
  {id:'option-a',label:'Struktur A'},{id:'option-b',label:'Struktur B'}
 ]);
 assert.deepEqual([kindReads,optionsReads],[1,1]);
});

test('direct envelope validation cannot use toJSON to hide disallowed fields',()=>{
 const normal=Public.toPublicQuestion(source(),{sessionId:'session-one'});
 const publicBad={...normal,correctOptionId:'secret-canonical'};
 publicBad.toJSON=function(){
  const {toJSON,correctOptionId,...approved}=this;return approved;
 };
 assert.throws(()=>Public.validatePublicQuestion(publicBad),
  /Invalid public question envelope/);
 const protectedSource=source();
 protectedSource.responseSpec.options=[
  {id:'choice-'+'a'.repeat(32),label:'First'},
  {id:'choice-'+'b'.repeat(32),label:'Second'}
 ];
 const packet=Public.toProtectedQuestion(protectedSource,{sessionId:'session-one'});
 const protectedBad={...packet,correctOptionId:'secret-canonical'};
 protectedBad.toJSON=function(){
  const {toJSON,correctOptionId,...approved}=this;return approved;
 };
 assert.throws(()=>Public.validateProtectedQuestion(protectedBad),
  /Invalid protected question envelope/);
 assert.equal(Public.validateProtectedQuestion(packet).responseSpec.kind,
  'single-choice');
});
test('nested response serializers and accessor-backed arrays cannot hide unsafe options',()=>{
 const q=Public.toPublicQuestion(source(),{sessionId:'session-one'});
 const hidden={...q,responseSpec:{...q.responseSpec,correctOptionId:'secret'}};
 hidden.responseSpec.toJSON=function(){
  const {toJSON,correctOptionId,...approved}=this;return approved;
 };
 assert.throws(()=>Public.validatePublicQuestion(hidden),
  /Invalid public question envelope/);
 const accessor={...q,responseSpec:{...q.responseSpec}};
 Object.defineProperty(accessor.responseSpec,'kind',{enumerable:true,
  get(){throw Error('must not evaluate unreviewed getter');}});
 assert.throws(()=>Public.validatePublicQuestion(accessor),
  /Invalid public question envelope/);
});

test('public and protected envelopes refuse unpaired Unicode surrogate code units',()=>{
 for(const bad of ['Fråga \ud800','\udc00 svar','X\ud800Y','A\ud800\ud800\udc00']){
  for(const field of ['prompt','stimulus','label','alt']){
   const q=source();
   const media=[{id:'safe-image',type:'image',url:'./assets/image.png',alt:'Safe'}];
   if(field==='prompt'||field==='stimulus')q[field]=bad;
   if(field==='label')q.responseSpec.options[0].label=bad;
   if(field==='alt')media[0].alt=bad;
   assert.throws(()=>Public.toPublicQuestion(q,{sessionId:'session-safe',media}),
    /public question envelope|public stimulus|public option|Invalid static image/);
  }
  const q=source();
  q.responseSpec.options=[
   {id:'choice-'+'a'.repeat(32),label:'Safe first'},
   {id:'choice-'+'b'.repeat(32),label:bad}];
  assert.throws(()=>Public.toProtectedQuestion(q,{sessionId:'session-safe'}),
   /Duplicate or unsafe public option/);
  for(const field of ['sessionId','instanceId']){
   const q=source();
   const sessionId=field==='sessionId'?bad:'session-safe';
   if(field==='instanceId')q.instanceId=bad;
   assert.throws(()=>Public.toPublicQuestion(q,{sessionId}),
    /Invalid public question envelope/);
  }
  assert.throws(()=>Public.toPublicQuestion(source(),{sessionId:'session-safe',
   media:[{id:'safe-image',type:'image',url:'./assets/'+bad,alt:'Safe'}]}),
   /Invalid static image asset/);
 }
 const emoji=source();
 emoji.prompt='Barn 👨‍👩‍👧 lär sig 🐕';
 emoji.responseSpec.options[0].label='👩🏽‍💻';
 emoji.stimulus='Svenska ÅÄÖ';
 const packet=Public.toPublicQuestion(emoji,{sessionId:'session-safe'});
 assert.equal(JSON.parse(JSON.stringify(packet)).prompt,emoji.prompt);
});

test('oversized public and protected envelope strings fail before trim',()=>{
 const original=String.prototype.trim;
 let expensiveTrims=0;
 const huge=' '.repeat(100000);
 try{
  String.prototype.trim=function(){
   if(this.length>10000){
    expensiveTrims++;
    throw Error('Oversized trim was called');
   }
   return original.call(this);
  };
  for(const field of ['prompt','stimulus','label','alt']){
   const q=source(),media=[{id:'safe-image',type:'image',
    url:'./assets/image.png',alt:'Safe'}];
   if(field==='prompt'||field==='stimulus')q[field]=huge;
   if(field==='label')q.responseSpec.options[0].label=huge;
   if(field==='alt')media[0].alt=huge;
   assert.throws(()=>Public.toPublicQuestion(q,{sessionId:'session-safe',media}),
    /public question envelope|public stimulus|public option|Invalid static image/);
  }
  for(const field of ['sessionId','instanceId']){
   const q=source();
   if(field==='instanceId')q.instanceId=huge;
   assert.throws(()=>Public.toPublicQuestion(q,{
    sessionId:field==='sessionId'?huge:'session-safe'}),
    /Invalid public question envelope/);
  }
  const q=source();
  q.responseSpec.options=[
   {id:'choice-'+'a'.repeat(32),label:'First'},
   {id:'choice-'+'b'.repeat(32),label:huge}];
  assert.throws(()=>Public.toProtectedQuestion(q,{sessionId:'session-safe'}),
   /Duplicate or unsafe public option/);
  const good=Public.toPublicQuestion(source(),{sessionId:'session-safe'});
  assert.equal(good.prompt,'Vilken struktur visas?');
 }finally{
  String.prototype.trim=original;
 }
 assert.equal(expensiveTrims,0);
});
