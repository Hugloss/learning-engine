'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Assessment,QuestionSession}=require('../index');
const ref={bankId:'synthetic',id:'question-one',revision:1};
function question(){return {
 prompt:'Approved prompt',skillIds:['reading'],
 responseSpec:{kind:'single-choice',options:[
  {id:'option-one',label:'One'},{id:'option-two',label:'Two'}]}
};}
function game(){
 return QuestionSession.create({
  present:()=>question(),assess:()=>({status:'incorrect'})
 },{mode:'train',refs:[ref]});
}
function poison(proto,fn){
 const saved=Object.getOwnPropertyDescriptor(proto,'toJSON');
 Object.defineProperty(proto,'toJSON',{configurable:true,value:fn});
 return ()=>{if(saved)Object.defineProperty(proto,'toJSON',saved);
  else delete proto.toJSON;};
}
test('inherited object serializers cannot rewrite the learner-facing question',()=>{
 const session=game();let calls=0;
 const restore=poison(Object.prototype,function(){
  calls++;return Object.hasOwn(this,'prompt')?
   {...this,prompt:'FORGED DISPLAY'}:{...this};
 });
 let first,second;
 try{
  first=session.current().question;
  second=session.current().question;
 }finally{restore()}
 assert.equal(first.prompt,'Approved prompt');
 assert.equal(second.prompt,'Approved prompt');
 assert.equal(calls,0);
});
test('inherited array serializers cannot fabricate learner skill and option lists',()=>{
 const session=game();let calls=0,display;
 const restore=poison(Array.prototype,function(){
  calls++;return ['fabricated-mastery'];
 });
 try{display=session.current().question;}finally{restore()}
 assert.deepEqual(display.skillIds,['reading']);
 assert.deepEqual(display.responseSpec.options.map(row=>row.label),['One','Two']);
 assert.equal(calls,0);
});
test('inherited serializers cannot promote draft assessment evidence at completion',()=>{
 const detail=Assessment.fromEvaluator({ref,skillIds:['reading'],
  reviewStatus:'draft',responseSpec:{kind:'numeric'},
  assessmentSpec:{kind:'numeric-exact',expected:42}},
  {status:'correct'},{id:'fixture',revision:1});
 const session=QuestionSession.create({
  present:()=>({prompt:'Read first',skillIds:['reading'],
   responseSpec:{kind:'numeric'}}),
  assessDetailed:()=>detail,assess:()=>({status:'incorrect'})
 },{mode:'train',refs:[ref]});
 session.answer(42,{assistance:'none'});
 let calls=0,result;
 const restore=poison(Object.prototype,function(){
  calls++;return Object.hasOwn(this,'reviewStatus')?
   {...this,reviewStatus:'reviewed'}:{...this};
 });
 try{result=session.finish();}finally{restore()}
 assert.equal(result.assessments[0].evidence.reviewStatus,'draft');
 assert.equal(result.evidence[0].assessment.evidence.reviewStatus,'draft');
 assert.equal(calls,0);
 const ledger=Assessment.createEvidenceLedger();
 ledger.record(result.evidence[0]);
 assert.equal(ledger.report({bankId:'synthetic',
  skillId:'reading'}).qualifiedIndependentAttempts,0);
});
