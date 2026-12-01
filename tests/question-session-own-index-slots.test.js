'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {QuestionSession}=require('../index');
const ref={bankId:'synthetic',id:'question-one',revision:1};
const options=()=>[{id:'option-one',label:'One'},{id:'option-two',label:'Two'}];
const make=(skills,choices)=>QuestionSession.create({
 present:()=>({prompt:'Read first',skillIds:skills,
  responseSpec:{kind:'single-choice',options:choices}}),
 assess:()=>({status:'correct'})
},{mode:'train',refs:[ref]});
test('injected skill array-index getters are not executed or trusted',()=>{
 const skills=['approved-skill'];let reads=0;
 Object.defineProperty(skills,0,{configurable:true,get(){
  reads++;return 'forged-skill';
 }});
 assert.throws(()=>make(skills,options()).current(),/Invalid question presentation/);
 assert.equal(reads,0);
});
test('injected option array-index getters cannot fabricate answer choices',()=>{
 const rows=options();let reads=0;
 Object.defineProperty(rows,0,{configurable:true,get(){
  reads++;return {id:'injected-answer',label:'Injected choice'};
 }});
 assert.throws(()=>make(['reading'],rows).current(),/Invalid question presentation/);
 assert.equal(reads,0);
});
test('plain authored array slots still project the actual choices and skills',()=>{
 const selected=make(['reading'],options()).current().question;
 assert.deepEqual(selected.skillIds,['reading']);
 assert.deepEqual(selected.responseSpec.options,options());
});
