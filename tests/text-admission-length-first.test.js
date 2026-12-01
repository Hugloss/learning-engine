'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {QuestionPlatform,QuestionSession}=require('../index');
const ref={bankId:'synthetic',id:'question-one',revision:1};
const longText='Too long '.repeat(600);
function noOversizeTrim(callback){
 const original=String.prototype.trim;
 let oversizeTrims=0;
 String.prototype.trim=function(){
  if(this.length>4000){oversizeTrims++;throw Error('Oversized trim was called');}
  return original.call(this);
 };
 try{
  callback();
  assert.equal(oversizeTrims,0);
 }finally{String.prototype.trim=original;}
}
test('registry rejects oversized authored display text before trimming',()=>{
 noOversizeTrim(()=>{
  const bank=prompt=>({
   describe:()=>({bankId:'synthetic',revision:1}),
   listQuestionIds:()=>['question-one'],
   getQuestion:()=>({ref,prompt,skillIds:['reading'],
    responseSpec:{kind:'numeric'},
    assessmentSpec:{kind:'numeric-exact',expected:42}})
  });
  assert.throws(()=>QuestionPlatform.createRegistry().register(bank(longText)),
   /Invalid question text or skills/);
  const registry=QuestionPlatform.createRegistry();
  registry.register(bank('Vad är svaret? 🦊'));
  assert.equal(registry.present(ref).prompt,'Vad är svaret? 🦊');
 });
});
test('session refuses oversized injected prompts before trimming',()=>{
 noOversizeTrim(()=>{
  const create=prompt=>QuestionSession.create({
   present:()=>({prompt,skillIds:['reading'],responseSpec:{kind:'numeric'}}),
   assess:()=>({status:'correct'})
  },{mode:'train',refs:[ref]});
  assert.throws(()=>create(longText).current(),/Invalid question presentation/);
  assert.equal(create('Hur många? 🦊').current().question.prompt,'Hur många? 🦊');
 });
});
