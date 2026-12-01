'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {QuestionPlatform}=require('../index');

const ref={bankId:'synthetic',id:'question-one',revision:1};
function question(kind='single-choice'){
 const q={ref,prompt:'Synthetic question',skillIds:['reading'],
  responseSpec:{kind},assessmentSpec:{kind}};
 if(kind==='numeric'){
  q.assessmentSpec={kind:'numeric-exact',expected:42};return q;
 }
 q.responseSpec.options=[
  {id:'step-left',label:'Left'}, {id:'step-right',label:'Right'}
 ];
 if(kind==='single-choice')q.assessmentSpec.correctOptionId='step-right';
 if(kind==='ordering')q.assessmentSpec.correctOrder=['step-left','step-right'];
 if(kind==='multi-select'){
  q.responseSpec.selectionCount=1;
  q.assessmentSpec.correctOptionIds=['step-right'];
 }
 return q;
}
function registry(q){
 const engine=QuestionPlatform.createRegistry();
 engine.register({describe:()=>({bankId:'synthetic',revision:1}),
  listQuestionIds:()=>['question-one'],getQuestion:()=>q});
 return engine;
}

test('review-status getter cannot change a validated answer during grading',()=>{
 const q=question();
 let reads=0;
 Object.defineProperty(q,'reviewStatus',{get(){
  reads++;q.assessmentSpec.correctOptionId='step-left';return 'reviewed';
 }});
 const engine=registry(q);
 q.assessmentSpec.correctOptionId='step-right';
 assert.equal(engine.assess(ref,'step-left').status,'incorrect');
 assert.ok(reads>=2);
});

test('rejects getter-backed single-choice answer keys before reading them',()=>{
 const q=question();
 let reads=0;
 Object.defineProperty(q.assessmentSpec,'correctOptionId',{get(){
  reads++;return 'step-right';
 }});
 assert.throws(()=>registry(q),/Invalid assessment definition snapshot/);
 assert.equal(reads,0);
});

test('rejects getter-backed ordering and multi-select private keys',()=>{
 for(const [kind,key] of [
  ['ordering','correctOrder'],['multi-select','correctOptionIds']]){
  const q=question(kind);
  let reads=0;
  Object.defineProperty(q.assessmentSpec,key,{get(){
   reads++;return ['step-right'];
  }});
  assert.throws(()=>registry(q),/Invalid assessment definition snapshot/);
  assert.equal(reads,0);
 }
});

test('rejects getter-backed numeric target before registration',()=>{
 const q=question('numeric');
 let reads=0;
 Object.defineProperty(q.assessmentSpec,'expected',{get(){
  reads++;return 42;
 }});
 assert.throws(()=>registry(q),/Invalid assessment definition snapshot/);
 assert.equal(reads,0);
});

test('ordinary built-in question formats preserve correct and wrong grades',()=>{
 for(const [kind,right,wrong] of [
  ['single-choice','step-right','step-left'],
  ['ordering',['step-left','step-right'],['step-right','step-left']],
  ['multi-select',['step-right'],['step-left']],
  ['numeric',42,43]
 ]){
  const engine=registry(question(kind));
  assert.equal(engine.assess(ref,right).status,'correct',kind);
  assert.equal(engine.assess(ref,wrong).status,'incorrect',kind);
 }
});

test('custom evaluator still receives the original authorized question object',()=>{
 const q={ref,prompt:'Synthetic question',skillIds:['reading'],
  responseSpec:{kind:'synthetic-grade'},
  assessmentSpec:{kind:'synthetic-grade',policyId:'policy-one',
   policyRevision:1}};
 const engine=QuestionPlatform.createRegistry();
 let received=null;
 engine.registerEvaluator('synthetic-grade',{
  validate:()=>{},
  grade:(source)=>{received=source;return {status:'correct'};}
 });
 engine.register({describe:()=>({bankId:'synthetic',revision:1}),
  listQuestionIds:()=>['question-one'],getQuestion:()=>q});
 assert.equal(engine.assess(ref,42).status,'correct');
 assert.equal(received,q);
});
