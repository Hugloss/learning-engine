'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createCoordinator}=require('../src/decision-v1');
const request=allowedBankIds=>({entries:[],
 focus:{bankId:'math',skillId:'algebra'},
 snapshotId:'physical-scope',allowedBankIds});
test('authorization refuses accessor-backed bank-scope slots without calling getters',async()=>{
 let called=0,read=0;
 const policy=createCoordinator({id:'private-policy',revision:1,
  async recommend(){called++;return null;}});
 const forged=['math'];
 Object.defineProperty(forged,0,{configurable:true,get(){
  read++;return 'math';
 }});
 await assert.rejects(()=>policy.recommend(request(forged)),/Invalid allowed-bank scope/);
 assert.equal(read,0);
 assert.equal(called,0);
});
test('normal physical bank scopes still reach policy with exact identities',async()=>{
 const observed=[];
 const policy=createCoordinator({id:'private-policy',revision:1,
  async recommend(req){observed.push(req.allowedBankIds);
   return {schemaVersion:'learning-decision.v1',
    policyRef:{id:'private-policy',revision:1},
    snapshotId:req.snapshotId,focus:req.focus,
    action:'hold',reasonCode:'no_eligible_question'};
  }});
 const original=['math','science'];
 original[Symbol.iterator]=function*(){yield 'fabricated-bank';};
 const result=await policy.recommend(request(original));
 assert.equal(result.action,'hold');
 assert.deepEqual(observed,[['math','science']]);
});
