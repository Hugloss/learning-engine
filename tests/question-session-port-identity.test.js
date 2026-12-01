'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Assessment,QuestionSession}=require('../index');
const ref={bankId:'synthetic',id:'question-one',revision:1};
const packet=prompt=>({prompt,skillIds:['reading'],
 responseSpec:{kind:'numeric'}});
const details=status=>Assessment.fromEvaluator({
 ref,responseSpec:{kind:'numeric'},assessmentSpec:{kind:'numeric-exact',expected:42},
 skillIds:['reading'],reviewStatus:'reviewed'
},{status},{id:'fixture',revision:1});
test('replacing a registry assessor after session creation cannot promote an answer',()=>{
 const registry={present:()=>packet('Read first'),
  assess:()=>({status:'incorrect'})};
 const session=QuestionSession.create(registry,{mode:'train',refs:[ref]});
 registry.assess=()=>({status:'correct'});
 assert.equal(session.answer(42).feedback.status,'incorrect');
 assert.equal(session.finish().correct,0);
});
test('removing a detailed grader after creation cannot downgrade evidence to fallback',()=>{
 const registry={present:()=>packet('Read first'),
  assess:()=>({status:'correct'}),
  assessDetailed:()=>details('incorrect')};
 const session=QuestionSession.create(registry,{mode:'train',refs:[ref]});
 registry.assessDetailed=undefined;registry.assess=()=>({status:'correct'});
 assert.equal(session.answer(42).feedback.status,'incorrect');
 const final=session.finish();
 assert.equal(final.correct,0);
 assert.equal(final.assessmentSummary.missingDetailed,0);
 assert.equal(final.assessments[0].status,'incorrect');
});
test('presenter function identity remains stable across multiple rounds',()=>{
 const second={...ref,id:'question-two'};
 let originals=0,replacements=0;
 const registry={
  present(){
   originals++;
   this.present=()=>{replacements++;return packet('Injected text')};
   return packet('Original '+originals);
  },
  assess:()=>({status:'incorrect'})
 };
 const session=QuestionSession.create(registry,{
  mode:'train',refs:[ref,second]});
 assert.equal(session.current().question.prompt,'Original 1');
 session.answer(42);
 assert.equal(session.next().question.prompt,'Original 2');
 assert.equal(originals,2);
 assert.equal(replacements,0);
});
