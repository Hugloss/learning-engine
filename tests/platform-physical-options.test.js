'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {QuestionPlatform}=require('../index');
const ref={bankId:'synthetic',id:'question-one',revision:1};
function question(kind,options){
 const assessment=kind==='single-choice'?{
  kind,correctOptionId:'option-one'
 }:kind==='ordering'?{
  kind,correctOrder:['option-one','option-two']
 }:{kind,correctOptionIds:['option-one']};
 return {ref,prompt:'Synthetic choice',skillIds:['reading'],
  responseSpec:{kind,options,...(kind==='multi-select'?{
   selectionCount:1
  }: {})},
  assessmentSpec:assessment};
}
function register(kind,options){
 const platform=QuestionPlatform.createRegistry();
 platform.register({describe:()=>({bankId:'synthetic',revision:1}),
  listQuestionIds:()=>['question-one'],getQuestion:()=>question(kind,options)});
 return platform;
}
function options(){return [
 {id:'option-one',label:'One'}, {id:'option-two',label:'Two'}
];}
test('injected option map cannot change what the learner sees',()=>{
 for(const kind of ['single-choice','ordering','multi-select']){
  const rows=options();let mapped=0;
  rows.map=()=>{mapped++;return [
   {id:'option-one',label:'PRIVATE ANSWER'},
   {id:'option-two',label:'Two'}
  ]};
  const platform=register(kind,rows);
  const projected=platform.present(ref).responseSpec.options;
  assert.equal(projected.find(row=>row.id==='option-one').label,'One');
  assert.equal(mapped,0,'never call private authored array map');
 }
});
test('forged option iterators do not replace the authored option inventory',()=>{
 const rows=options();let iterated=0;
 rows[Symbol.iterator]=function*(){
  iterated++;yield {id:'secret-key',label:'PRIVATE ANSWER'};
  yield {id:'option-two',label:'Two'};
 };
 const platform=register('single-choice',rows);
 assert.equal(iterated,0);
 assert.deepEqual(platform.present(ref).responseSpec.options,options());
});
test('unauthorized option IDs remain invalid even if map would list them',()=>{
 const rows=options();rows.map=()=>[
  {id:'secret-key',label:'Private'},{id:'option-two',label:'Two'}
 ];
 const platform=register('single-choice',rows);
 assert.equal(platform.assess(ref,'secret-key').status,'invalid');
 assert.equal(platform.assess(ref,'option-one').status,'correct');
});
test('sparse and dynamic physical option entries fail before registration',()=>{
 for(const mutate of [
  rows=>{delete rows[0];},
  rows=>Object.defineProperty(rows,0,{get(){
   throw Error('untrusted slot getter must not run');
  }}),
  rows=>Object.defineProperty(rows[0],'label',{get(){
   throw Error('untrusted label getter must not run');
  }})
 ]){
  const rows=options();mutate(rows);
  assert.throws(()=>register('single-choice',rows),
   /Invalid choice/);
 }
});
