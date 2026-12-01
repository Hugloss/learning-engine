'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {PublicQuestion:Public}=require('../index');
const ref={bankId:'synthetic',id:'question-one',revision:1};
const options=()=>[{id:'option-one',label:'One'},{id:'option-two',label:'Two'}];
const presentation=choices=>({ref,instanceId:'instance-one',
 prompt:'Choose one',responseSpec:{kind:'single-choice',options:choices}});
test('public projection rejects accessor-backed choice arrays before invoking getters',()=>{
 const choices=options();let reads=0;
 Object.defineProperty(choices,0,{configurable:true,get(){
  reads++;return {id:'injected',label:'Injected option'};
 }});
 assert.throws(()=>Public.toPublicQuestion(presentation(choices),{sessionId:'session-one'}),
  /Invalid public answer options/);
 assert.equal(reads,0);
});
test('public projection rejects accessor-backed media collection slots',()=>{
 const media=[{id:'image-one',type:'image',
  url:'./assets/one.png',alt:'Safe illustration'}];
 let reads=0;
 Object.defineProperty(media,0,{configurable:true,get(){
  reads++;return {id:'image-one',type:'image',
   url:'./assets/secret.png',alt:'Injected image'};
 }});
 assert.throws(()=>Public.toPublicQuestion(presentation(options()),{
  sessionId:'session-one',media}),/Invalid public media list/);
 assert.equal(reads,0);
});
test('direct public and protected envelopes refuse dynamic answer-array slots',()=>{
 const publicPacket=Public.toPublicQuestion(presentation(options()),{
  sessionId:'session-one'});
 let reads=0;
 Object.defineProperty(publicPacket.responseSpec.options,0,{
  configurable:true,get(){reads++;return options()[0];}});
 assert.throws(()=>Public.validatePublicQuestion(publicPacket),
  /Invalid public question envelope/);
 const protectedPacket={schemaVersion:Public.PROTECTED_SCHEMA_VERSION,
  sessionId:'session-one',instanceId:'instance-one',prompt:'Choose one',
  responseSpec:{kind:'single-choice',options:[
   {id:'choice-'+('a'.repeat(32)),label:'One'},
   {id:'choice-'+('b'.repeat(32)),label:'Two'}]}};
 Object.defineProperty(protectedPacket.responseSpec.options,1,{
  configurable:true,get(){reads++;return {
   id:'choice-'+('b'.repeat(32)),label:'Two'}}});
 assert.throws(()=>Public.validateProtectedQuestion(protectedPacket),
  /Invalid protected question envelope/);
 assert.equal(reads,0);
});
test('physical option and media slots remain compatible',()=>{
 const approved=Public.toPublicQuestion(presentation(options()),{
  sessionId:'session-one',media:[{id:'image-one',type:'image',
   url:'./assets/one.png',alt:'Safe illustration'}]});
 assert.deepEqual(approved.responseSpec.options,options());
 assert.equal(approved.media[0].url,'./assets/one.png');
});
