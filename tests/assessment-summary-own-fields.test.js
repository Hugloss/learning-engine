'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Assessment:A}=require('../index');
const ref={bankId:'synthetic',id:'question-one',revision:1};
const question={ref,skillIds:['reading'],reviewStatus:'reviewed',
 responseSpec:{kind:'numeric'},assessmentSpec:{kind:'numeric-exact',expected:42}};
const grade=()=>A.fromEvaluator(question,{status:'correct'},{id:'fixture',revision:1});
test('summary cannot count synthetic correct outcomes from getter-backed fields',()=>{
 const detail=grade();let reads=0;
 Object.defineProperty(detail.evaluation,'level',{enumerable:true,get(){
  reads++;return 'correct';
 }});
 assert.throws(()=>A.summarize([detail]),/Invalid assessment summary/);
 assert.equal(reads,0);
});
test('summary with physical correct results remains unchanged',()=>{
 const result=A.summarize([grade(),grade()]);
 assert.equal(result.total,2);
 assert.equal(result.byOutcome.completed,2);
 assert.equal(result.byLevel.correct,2);
});
