'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {QuestionPlatform}=require('../index');

function question(kind,first,second){
 const ref={bankId:'sample-bank',id:'question-one',revision:1};
 const options=[{id:'option-one',label:first},{id:'option-two',label:second}];
 const assessmentSpec=kind==='single-choice'?
  {kind,correctOptionId:'option-one'}:
  kind==='ordering'?{kind,correctOrder:['option-one','option-two']}:
  {kind,correctOptionIds:['option-one']};
 return {ref,prompt:'Synthetic question?',skillIds:['skill-one'],
  responseSpec:{kind,options,...(kind==='multi-select'?{selectionCount:1}:{})},
  assessmentSpec};
}
function register(q){
 const engine=QuestionPlatform.createRegistry();
 engine.register({describe:()=>({bankId:'sample-bank',revision:1}),
  listQuestionIds:()=>[q.ref.id],getQuestion:()=>q});
 return engine;
}
test('all built-in choice evaluators reject normalized duplicate labels',()=>{
 for(const kind of ['single-choice','ordering','multi-select']){
  for(const [first,second] of [
   ['Första svar','första svar'],
   ['Första svar','Första svar'],
   ['Nästa steg','  NÄSTA    STEG ']
  ]){
   assert.throws(()=>register(question(kind,first,second)),
    /Duplicate .*label/);
  }
 }
});

test('distinct options remain valid for all built-in choice evaluators',()=>{
 for(const kind of ['single-choice','ordering','multi-select']){
  const q=question(kind,'Första svar','Andra svar');
  const engine=register(q);
  assert.equal(engine.resolve(q.ref).ref.id,'question-one');
  assert.equal(engine.present(q.ref).responseSpec.options.length,2);
 }
});

test('authoring registry rejects invisible or bidi display text in any interaction',()=>{
 for(const kind of ['single-choice','ordering','multi-select']){
  for(const field of ['prompt','stimulus','label']){
   const q=question(kind,'Första svar','Andra svar');
   if(field==='prompt')q.prompt='Dold\u202e fråga?';
   if(field==='stimulus')q.stimulus='En situation\u200b';
   if(field==='label')q.responseSpec.options[1].label='Ett\u2066 svar';
   assert.throws(()=>register(q),/Invalid question text or skills|Invalid .*option|Invalid choice/);
  }
 }
});
test('question registry keeps legitimate multiline Swedish and joined emoji',()=>{
 for(const kind of ['single-choice','ordering','multi-select']){
  const q=question(kind,'👨‍👩‍👧 berättar','Ett annat svar');
  q.prompt='Läs detta först.\nVälj sedan svaret 👨‍👩‍👧';
  q.stimulus='En familj 👨‍👩‍👧 pratar om djur.';
  assert.equal(register(q).present(q.ref).prompt,q.prompt);
 }
});
test('numeric questions cannot bypass the shared display-text validation',()=>{
 const q={
  ref:{bankId:'sample-bank',id:'numeric-one',revision:1},
  prompt:'Vad blir svaret?',skillIds:['arithmetic'],
  responseSpec:{kind:'numeric'},
  assessmentSpec:{kind:'numeric-exact',expected:42}
 };
 assert.equal(register(q).resolve(q.ref).prompt,q.prompt);
 q.stimulus='En osynlig\u202e beskrivning';
 assert.throws(()=>register(q),/Invalid question text or skills/);
});

test('authored joiners require genuine emoji context',()=>{
 for(const kind of ['single-choice','ordering','multi-select']){
  for(const field of ['prompt','stimulus','label']){
   const q=question(kind,'Första svar','Andra svar');
   if(field==='prompt')q.prompt='Frågan\u200Där här?';
   if(field==='stimulus')q.stimulus='En\u200Dosynlig uppdelning';
   if(field==='label')q.responseSpec.options[1].label='Andra\u200Dsvar';
   assert.throws(()=>register(q),/Invalid question text or skills|Invalid .*option|Invalid choice/);
  }
  const q=question(kind,'👩🏽‍💻 arbetar','❤️‍🔥 lyser');
  q.prompt='👨‍👩‍👧 beskriver en familj';
  assert.equal(register(q).present(q.ref).prompt,q.prompt);
 }
});
