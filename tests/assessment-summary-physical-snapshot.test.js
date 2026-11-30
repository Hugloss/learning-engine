'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Assessment}=require('../index');
const q={ref:{bankId:'synthetic',id:'question-one',revision:1},
 responseSpec:{kind:'numeric'},
 assessmentSpec:{kind:'numeric-exact',expected:42},
 skillIds:['reading'],reviewStatus:'reviewed'};
const valid=()=>Assessment.fromEvaluator(q,{status:'correct'},
 {id:'numeric',revision:1});
test('forged assessment iterator cannot double-count grades',()=>{
 const first=valid(),rows=[first];let iterated=0;
 rows[Symbol.iterator]=function*(){
  iterated++;yield first;yield first;
 };
 const summary=Assessment.summarize(rows);
 assert.equal(iterated,0);
 assert.equal(summary.total,1);
 assert.equal(summary.byOutcome.completed,1);
 assert.equal(summary.byLevel.correct,1);
});
test('sparse and dynamic assessment slots cannot fabricate result totals',()=>{
 const first=valid(),sparse=[, first];
 sparse[Symbol.iterator]=function*(){yield first;yield first;};
 assert.throws(()=>Assessment.summarize(sparse),
  /Invalid assessment summary/);
 const changing=[first];let reads=0;
 Object.defineProperty(changing,0,{get(){reads++;return first;}});
 assert.throws(()=>Assessment.summarize(changing),
  /Invalid assessment summary/);
 assert.equal(reads,0);
});
test('summary uses the same captured nested evaluation it validated',()=>{
 const first=valid(),evaluation=first.evaluation;let reads=0;
 Object.defineProperty(evaluation,'level',{enumerable:true,
  get(){reads++;return reads===1?'correct':'incorrect';}});
 const summary=Assessment.summarize([first]);
 assert.equal(summary.total,1);
 assert.equal(summary.byLevel.correct,1);
 assert.equal(summary.byLevel.incorrect,0);
 assert.equal(reads,1);
});
test('valid empty and multiple result summaries remain unchanged',()=>{
 assert.equal(Assessment.summarize([]).total,0);
 const summary=Assessment.summarize([valid(),valid()]);
 assert.equal(summary.total,2);
 assert.equal(summary.byOutcome.completed,2);
 assert.equal(summary.byLevel.correct,2);
});
