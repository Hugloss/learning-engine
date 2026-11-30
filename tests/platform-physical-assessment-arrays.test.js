'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {QuestionPlatform}=require('../index');
const ref={bankId:'synthetic',id:'question-one',revision:1};
function question(kind,correct){
 const options=[{id:'option-one',label:'One'},
  {id:'option-two',label:'Two'},{id:'option-three',label:'Three'}];
 return {ref,prompt:'Synthetic test',skillIds:['reading'],
  responseSpec:{kind,options,...(kind==='multi-select'?{
   selectionCount:2
  }: {})},
  assessmentSpec:kind==='ordering'?{kind,correctOrder:correct}:{
   kind,correctOptionIds:correct}};
}
function register(kind,correct){
 const platform=QuestionPlatform.createRegistry();
 platform.register({describe:()=>({bankId:'synthetic',revision:1}),
  listQuestionIds:()=>['question-one'],getQuestion:()=>question(kind,correct)});
 return platform;
}
test('wrong ordered response cannot fake success using an overridden every method',()=>{
 const platform=register('ordering',['option-one','option-two','option-three']);
 const answer=['option-three','option-two','option-one'];
 answer.every=()=>true;
 assert.equal(platform.assess(ref,answer).status,'incorrect');
 assert.equal(platform.assess(ref,['option-one','option-two','option-three'])
  .status,'correct');
});
test('multi-select authored answer keys cannot forge every to accept any pair',()=>{
 const correct=['option-one','option-two'];
 correct.every=()=>true;
 const platform=register('multi-select',correct);
 assert.equal(platform.assess(ref,['option-one','option-three'])
  .status,'incorrect');
 assert.equal(platform.assess(ref,['option-one','option-two'])
  .status,'correct');
});
test('authored keys must match actual slots rather than forged iterators',()=>{
 const wrong=['option-one','option-one'];
 wrong[Symbol.iterator]=function*(){
  yield 'option-one';yield 'option-two';
 };
 wrong.every=()=>true;
 assert.throws(()=>register('multi-select',wrong),
  /Invalid multi-select answer definition/);
});
test('submitted duplicated selections cannot bypass validation with custom iterator',()=>{
 const platform=register('multi-select',['option-one','option-two']);
 const duplicate=['option-one','option-one'];
 duplicate[Symbol.iterator]=function*(){
  yield 'option-one';yield 'option-two';
 };
 duplicate.some=()=>false;
 assert.equal(platform.assess(ref,duplicate).status,'invalid');
});
test('response slot accessors are rejected without being invoked',()=>{
 const platform=register('ordering',['option-one','option-two','option-three']);
 let access=0;
 const response=['option-one','option-two','option-three'];
 Object.defineProperty(response,0,{get(){
  access++;throw Error('must not inspect untrusted getter');
 }});
 assert.equal(platform.assess(ref,response).status,'invalid');
 assert.equal(access,0);
});
