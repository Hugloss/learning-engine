'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createCoordinator}=require('../src/decision-v1');

test('decision scope rejects sparse allowed-bank lists before private policy',async()=>{
 let calls=0;
 const coord=createCoordinator({id:'synthetic-private',revision:1,
  async recommend(request){calls++;return {
   schemaVersion:'learning-decision.v1',
   policyRef:{id:'synthetic-private',revision:1},
   snapshotId:request.snapshotId,focus:request.focus,
   action:'hold',reasonCode:'no_eligible_question'};
  }});
 const request=allowedBankIds=>({entries:[],
  focus:{bankId:'math',skillId:'algebra'},
  snapshotId:'scope-snapshot',allowedBankIds});
 for(const scope of [[,'math'],['math',,'science'],new Array(1)]){
  await assert.rejects(()=>coord.recommend(request(scope)),
   /Invalid allowed-bank scope/);
 }
 assert.equal(calls,0,'invalid scope must never reach the private policy');
 const accepted=await coord.recommend(request(['math','science']));
 assert.equal(accepted.action,'hold');
 assert.equal(calls,1);
});

test('authorization reads indexed bank entries, not a forged array iterator',async()=>{
 const original=['math'];
 original[Symbol.iterator]=function*(){yield 'math';yield 'secret-bank';};
 let observed;
 const coord=createCoordinator({id:'synthetic-private',revision:1,
  async recommend(request){
   observed=request.allowedBankIds;
   return {schemaVersion:'learning-decision.v1',
    policyRef:{id:'synthetic-private',revision:1},
    snapshotId:request.snapshotId,focus:request.focus,
    action:'practice_similar',reasonCode:'needs_reinforcement',
    target:{bankId:'secret-bank',id:'unapproved',revision:1}};
  }});
 await assert.rejects(()=>coord.recommend({entries:[],
  focus:{bankId:'math',skillId:'algebra'},
  snapshotId:'indexed-scope',allowedBankIds:original}),/outside admitted banks/);
 assert.deepEqual(observed,['math']);
 assert.deepEqual(original.slice(0,1),['math']);
});

test('sparse bank scopes cannot be filled by custom iterators',async()=>{
 let called=false;
 const coord=createCoordinator({id:'synthetic-private',revision:1,
  async recommend(){called=true;return null;}});
 const sparse=new Array(1);
 sparse[Symbol.iterator]=function*(){yield 'math';};
 await assert.rejects(()=>coord.recommend({entries:[],
  focus:{bankId:'math',skillId:'algebra'},
  snapshotId:'sparse-iterator',allowedBankIds:sparse}),
 /Invalid allowed-bank scope/);
 assert.equal(called,false);
});
