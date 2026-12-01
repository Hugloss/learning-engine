'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {QuestionSession}=require('../index');
const ref={bankId:'synthetic',id:'question-one',revision:1};
function create(display){
 return QuestionSession.create({
  present:()=>display,assess:()=>({status:'correct'})
 },{mode:'train',refs:[ref]});
}
const options=()=>[{id:'option-one',label:'One'},
 {id:'option-two',label:'Two'}];
test('presenter cannot forge learning skill IDs using a custom iterator',()=>{
 const skills=['actual-skill'];let iterated=0;
 skills[Symbol.iterator]=function*(){
  iterated++;yield 'fabricated-mastery';
 };
 const session=create({prompt:'Read first',skillIds:skills,
  responseSpec:{kind:'single-choice',options:options()}});
 assert.deepEqual(session.current().question.skillIds,['actual-skill']);
 assert.equal(iterated,0);
});
test('presenter cannot replace visible choices using a forged map method',()=>{
 const choices=options();let mapped=0;
 choices.map=()=>{mapped++;return [
  {id:'option-one',label:'PRIVATE ANSWER'},
  {id:'option-two',label:'Two'}
 ];};
 const session=create({prompt:'Read first',skillIds:['reading'],
  responseSpec:{kind:'single-choice',options:choices}});
 assert.deepEqual(session.current().question.responseSpec.options,options());
 assert.equal(mapped,0);
});
test('sparse physical skills remain invalid despite a forged complete iterator',()=>{
 const skills=[,];skills[Symbol.iterator]=function*(){yield 'reading'};
 const session=create({prompt:'Read first',skillIds:skills,
  responseSpec:{kind:'single-choice',options:options()}});
 assert.throws(()=>session.current(),/Invalid question presentation/);
});
test('dynamic option labels are projected once and cannot switch after validation',()=>{
 const choices=options();let reads=0;
 Object.defineProperty(choices[0],'label',{get(){
  reads++;return reads===1?'Actual option':'PRIVATE';
 }});
 const session=create({prompt:'Read first',skillIds:['reading'],
  responseSpec:{kind:'single-choice',options:choices}});
 const presented=session.current();
 assert.equal(presented.question.responseSpec.options[0].label,'Actual option');
 assert.equal(reads,1);
});

test('unrecognized interaction kinds fail closed before display',()=>{
 for(const kind of ['mystery','numeric-exact','']){
  const session=create({prompt:'Read first',skillIds:['reading'],
   responseSpec:{kind}});
  assert.throws(()=>session.current(),/Invalid question presentation/);
 }
});
test('selection counts are exclusive to multi-select presentations',()=>{
 for(const kind of ['numeric','single-choice','ordering']){
  const responseSpec={kind,selectionCount:1,
   ...(kind==='numeric'?{}:{options:options()})};
  const session=create({prompt:'Read first',skillIds:['reading'],
   responseSpec});
  assert.throws(()=>session.current(),/Invalid question presentation/);
 }
});
test('ordinary numeric and multi-select presentations remain valid',()=>{
 const numeric=create({prompt:'Number?',skillIds:['reading'],
  responseSpec:{kind:'numeric'}}).current().question.responseSpec;
 assert.deepEqual(numeric,{kind:'numeric'});
 const multi=create({prompt:'Select?',skillIds:['reading'],
  responseSpec:{kind:'multi-select',selectionCount:1,options:options()}})
  .current().question.responseSpec;
 assert.equal(multi.kind,'multi-select');
 assert.equal(multi.selectionCount,1);
 assert.deepEqual(multi.options,options());
});

test('answer cannot grade an invalid presentation before current is called',()=>{
 const packet={prompt:'',skillIds:['reading'],
  responseSpec:{kind:'numeric'}};
 let graded=0;
 const session=QuestionSession.create({
  present:()=>packet,
  assess:()=>{graded++;return {status:'correct'};}
 },{mode:'train',refs:[ref]});
 assert.throws(()=>session.answer(42),/Invalid question presentation/);
 assert.equal(graded,0,'invalid display must not reach the grader');
 assert.equal(session.snapshot().answered,0);
 packet.prompt='Valid repaired question';
 assert.equal(session.answer(42).accepted,true);
 assert.equal(graded,1);
 assert.equal(session.current().question.prompt,'Valid repaired question');
 assert.equal(session.finish().correct,1);
});
