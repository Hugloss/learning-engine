'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {QuestionPlatform}=require('../index');
const ref=id=>({bankId:'synthetic',id,revision:1});
function question(id){
 return {ref:ref(id),prompt:'Synthetic question',skillIds:['reading'],
  responseSpec:{kind:'numeric'},
  assessmentSpec:{kind:'numeric-exact',expected:42}};
}
function register(ids){
 const fetches=[],bank={
  describe:()=>({bankId:'synthetic',revision:1}),
  listQuestionIds:()=>ids,
  getQuestion:id=>{fetches.push(id);return question(id);}
 };
 const registry=QuestionPlatform.createRegistry();
 registry.register(bank);
 return {registry,fetches};
}
test('unlisted private question cannot be fetched, presented or graded',()=>{
 const {registry,fetches}=register(['published-one']);
 for(const operation of [
  ()=>registry.resolve(ref('not-admitted')),
  ()=>registry.present(ref('not-admitted')),
  ()=>registry.assess(ref('not-admitted'),42),
  ()=>registry.assessDetailed(ref('not-admitted'),42)
 ])assert.throws(operation,/Unknown question/);
 assert.deepEqual(fetches,['published-one'],
  'reject unregistered items before the bank adapter sees their IDs');
 assert.deepEqual(registry.listQuestionRefs('synthetic'),[ref('published-one')]);
});
test('forged bank index iterator cannot replace admitted physical IDs',()=>{
 const ids=['published-one'];
 ids[Symbol.iterator]=function*(){yield 'secret-draft';};
 ids.map=()=>['secret-draft'];
 const {registry,fetches}=register(ids);
 assert.deepEqual(fetches,['published-one']);
 assert.deepEqual(registry.listQuestionRefs('synthetic'),[ref('published-one')]);
 assert.throws(()=>registry.present(ref('secret-draft')),/Unknown question/);
});
test('sparse and dynamic bank inventory slots fail before private content fetch',()=>{
 for(const bad of [
  [, 'published-one'],['published-one', ,],
  Object.defineProperty(['published-one'],0,{get(){throw Error('getter used')}})
 ]){
  let reads=0;
  const registry=QuestionPlatform.createRegistry();
  assert.throws(()=>registry.register({
   describe:()=>({bankId:'synthetic',revision:1}),
   listQuestionIds:()=>bad,
   getQuestion:()=>{reads++;return question('published-one');}
  }),/Invalid or duplicated question IDs/);
  assert.equal(reads,0);
 }
});
test('normal registered questions still grade and present correctly',()=>{
 const {registry}=register(['published-one','published-two']);
 assert.equal(registry.present(ref('published-two')).prompt,'Synthetic question');
 assert.equal(registry.assess(ref('published-two'),42).status,'correct');
 assert.equal(registry.assess(ref('published-one'),41).status,'incorrect');
});
