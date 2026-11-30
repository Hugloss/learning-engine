'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {QuestionPlatform}=require('../index');
const bank=description=>({
 describe:()=>description,listQuestionIds:()=>[],getQuestion:()=>{
  throw Error('Must never load question content');
 }
});
test('private bank descriptions cannot leak arbitrary fields via register or bankInfo',()=>{
 const engine=QuestionPlatform.createRegistry();
 const info=engine.register(bank({
  bankId:'synthetic',revision:1,privateAnswer:'never-export',
  accessToken:'NEVER_SHOW',title:'Private editorial name'
 }));
 assert.deepEqual(info,{bankId:'synthetic',revision:1});
 assert.deepEqual(engine.bankInfo(),[{bankId:'synthetic',revision:1,count:0}]);
 assert.ok(!JSON.stringify(engine.bankInfo()).includes('NEVER_SHOW'));
});
test('changing and inherited bank identity getters fail without being executed',()=>{
 const engine=QuestionPlatform.createRegistry();
 let reads=0;
 const dynamic={bankId:'synthetic',revision:1};
 Object.defineProperty(dynamic,'bankId',{enumerable:true,
  get(){reads++;return reads===1?'synthetic':'secret-bank';}});
 assert.throws(()=>engine.register(bank(dynamic)),/Invalid bank description/);
 assert.equal(reads,0);
 const inherited=Object.create({bankId:'synthetic'});
 inherited.revision=1;
 assert.throws(()=>engine.register(bank(inherited)),/Invalid bank description/);
 assert.deepEqual(engine.bankInfo(),[]);
});
test('returned bank metadata cannot modify stored registry identity',()=>{
 const engine=QuestionPlatform.createRegistry();
 const result=engine.register(bank({bankId:'synthetic',revision:2}));
 result.bankId='changed';
 const seen=engine.bankInfo();
 assert.deepEqual(seen,[{bankId:'synthetic',revision:2,count:0}]);
 seen[0].revision=99;
 assert.deepEqual(engine.bankInfo(),[{bankId:'synthetic',revision:2,count:0}]);
});
