'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Assessment,QuestionPlatform}=require('../index');
const ref={bankId:'synthetic',id:'question-one',revision:1};
function question(status='draft'){
 return {ref,prompt:'Synthetic',skillIds:['reading'],reviewStatus:status,
  responseSpec:{kind:'synthetic-grade'},
  assessmentSpec:{kind:'synthetic-grade',policyId:'policy-one',
   policyRevision:1}};
}
function register(q,grade){
 const engine=QuestionPlatform.createRegistry();
 engine.registerEvaluator('synthetic-grade',{validate:()=>{},grade});
 engine.register({describe:()=>({bankId:'synthetic',revision:1}),
  listQuestionIds:()=>['question-one'],getQuestion:()=>q});
 return engine;
}
test('injected grader cannot promote a draft assessment to independently reviewed',()=>{
 const q=question(),engine=register(q,source=>{
  source.reviewStatus='reviewed';
  return {status:'correct'};
 });
 const result=engine.assessDetailed(ref,42);
 assert.equal(result.evidence.reviewStatus,'draft');
 const ledger=Assessment.createEvidenceLedger();
 ledger.record({attemptId:'attempt-one',instanceId:'instance-one',
  mode:'train',assistance:'none',assessment:result});
 assert.equal(ledger.report({bankId:'synthetic',skillId:'reading'})
  .qualifiedIndependentAttempts,0);
});
test('private grader cannot silently change the assessment policy identity',()=>{
 const q=question('reviewed'),engine=register(q,source=>{
  source.assessmentSpec.policyId='private-other-policy';
  source.assessmentSpec.policyRevision=99;
  return {status:'correct'};
 });
 const result=engine.assessDetailed(ref,42);
 assert.deepEqual(result.assessmentRef,{bankId:'synthetic',
  id:'policy-one',revision:1});
 assert.equal(result.evidence.reviewStatus,'reviewed');
});
test('valid authored review remains independent when grading does not mutate it',()=>{
 const engine=register(question('published'),()=>({status:'correct'}));
 const result=engine.assessDetailed(ref,42);
 const ledger=Assessment.createEvidenceLedger();
 ledger.record({attemptId:'attempt-one',instanceId:'instance-one',
  mode:'train',assistance:'none',assessment:result});
 assert.equal(ledger.report({bankId:'synthetic',skillId:'reading'})
  .qualifiedIndependentAttempts,1);
});
test('unrelated authored getters are never read while exporting assessment',()=>{
 const q=question('reviewed'),engine=register(q,()=>({status:'correct'}));
 let privateReads=0;
 Object.defineProperty(q,'privateAnswer',{enumerable:true,
  get(){privateReads++;throw Error('Never inspect private answer');}});
 const result=engine.assessDetailed(ref,42);
 assert.equal(result.status,'correct');
 assert.equal(privateReads,0);
});

test('private assessment toJSON cannot forge a reviewed policy version',()=>{
 const q=question('reviewed');
 q.assessmentSpec.toJSON=()=>({kind:'synthetic-grade',
  policyId:'forged-policy',policyRevision:99});
 const result=register(q,()=>({status:'correct'})).assessDetailed(ref,42);
 assert.deepEqual(result.assessmentRef,{bankId:'synthetic',
  id:'policy-one',revision:1});
});
test('private rubric toJSON cannot replace the authored rubric revision',()=>{
 const q=question('reviewed');
 q.assessmentSpec.rubric={id:'rubric-one',revision:1,
  criteria:[{id:'criterion-one',description:'Synthetic requirement',required:true}],
  toJSON(){return {...this,id:'forged-rubric',revision:99}}};
 const engine=QuestionPlatform.createRegistry();
 engine.registerEvaluator('synthetic-grade',{validate:()=>{},
  supportsRubric:true,grade:()=>({status:'correct',
   criteria:[{id:'criterion-one',level:'correct'}]})});
 engine.register({describe:()=>({bankId:'synthetic',revision:1}),
  listQuestionIds:()=>['question-one'],getQuestion:()=>q});
 const result=engine.assessDetailed(ref,42);
 assert.deepEqual(result.rubricRef,{id:'rubric-one',revision:1});
});
