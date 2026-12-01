/* Versioned, domain-neutral assessment and privacy-minimal evidence contracts. */
(function(root,factory){
  const api=factory();
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  root.LearningAssessmentV1=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const SCHEMA_VERSION='learning-assessment.v1';
  const EVIDENCE_VERSION='learning-evidence.v1';
  const LEVELS=Object.freeze(['incorrect','limited','partial','correct','excellent']);
  const STATUS_OUTCOME=Object.freeze({
    incorrect:'completed',partial:'completed',correct:'completed',
    invalid:'invalid',incomplete:'incomplete',ungraded:'ungraded',
    'needs-review':'needs-review'
  });
  const ID=/^[a-z][a-z0-9-]{1,95}$/;
  const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
  const validId=value=>typeof value==='string'&&ID.test(value);
  // A validated assessment must be safe to serialize. Never carry extra
  // proprietary fields through detailed evaluator or evidence ports.
  const onlyKeys=(row,allowed)=>object(row)&&
    Object.keys(row).every(key=>allowed.includes(key));
  function validRef(ref){
    if(!object(ref)||Object.keys(ref).length!==3)return false;
    const captured={};
    // A caller can pass a changing getter as an apparently valid question
    // or assessment identity. Require exactly three physical data fields.
    for(const field of ['bankId','id','revision']){
      const descriptor=Object.getOwnPropertyDescriptor(ref,field);
      if(!descriptor||!Object.hasOwn(descriptor,'value'))return false;
      captured[field]=descriptor.value;
    }
    return validId(captured.bankId)&&validId(captured.id)&&
      Number.isSafeInteger(captured.revision)&&captured.revision>=1;
  }
  // A question reference is a canonical own-data identity. A getter on
  // question.ref or its fields must not switch provenance after validation.
  function snapshotQuestionRef(question){
    if(!object(question))return null;
    const field=Object.getOwnPropertyDescriptor(question,'ref');
    if(!field||!Object.hasOwn(field,'value')||!object(field.value))return null;
    const source=field.value;
    if(Object.keys(source).length!==3)return null;
    const checked={};
    for(const key of ['bankId','id','revision']){
      const descriptor=Object.getOwnPropertyDescriptor(source,key);
      if(!descriptor||!Object.hasOwn(descriptor,'value'))return null;
      checked[key]=descriptor.value;
    }
    return validRef(checked)?checked:null;
  }
  const assert=(ok,message)=>{if(!ok)throw new Error(message);};
  // Assessment evidence comes from private grading adapters. JSON.stringify
  // would invoke an untrusted toJSON() and permit it to fabricate review
  // status, outcome or policy metadata before the actual row is validated.
  // Read only bounded physical JSON-like fields; a getter is captured once.
  function copy(value,{dataOnly=false}={}){
    const path=new WeakSet();
    let remaining=2048;
    function clone(input,depth){
      if(input===null||typeof input==='string'||typeof input==='boolean')
        return input;
      if(typeof input==='number'&&Number.isFinite(input))return input;
      if((!object(input)&&!Array.isArray(input))||
         depth>12||remaining--<=0||path.has(input))
        throw new Error('Invalid assessment evidence snapshot');
      path.add(input);
      try{
        if(Array.isArray(input)){
          if(input.length>64)throw new Error('Invalid assessment evidence snapshot');
          const result=[];
          for(let index=0;index<input.length;index++){
            const item=Object.getOwnPropertyDescriptor(input,index);
            if(!item||!Object.hasOwn(item,'value'))
              throw new Error('Invalid assessment evidence snapshot');
            result.push(clone(item.value,depth+1));
          }
          return result;
        }
        const prototype=Object.getPrototypeOf(input);
        if(prototype!==Object.prototype&&prototype!==null)
          throw new Error('Invalid assessment evidence snapshot');
        const keys=Object.keys(input);
        if(keys.length>32)throw new Error('Invalid assessment evidence snapshot');
        const result={};
        for(const key of keys){
          if(key==='toJSON')continue;
          if(key==='__proto__'||key==='constructor'||key==='prototype')
            throw new Error('Invalid assessment evidence snapshot');
          const item=Object.getOwnPropertyDescriptor(input,key);
          if(!item||dataOnly&&!Object.hasOwn(item,'value'))
            throw new Error('Invalid assessment evidence snapshot');
          const raw=Object.hasOwn(item,'value')?item.value:input[key];
          if(raw!==undefined)result[key]=clone(raw,depth+1);
        }
        return result;
      }finally{path.delete(input);}
    }
    return clone(value,0);
  }

  // Attempt/instance IDs are opaque ledger keys, not display strings.
  // Reject invisible direction controls and delimiter spoofing without changing
  // historical visible punctuation such as s:1 and valid Swedish letters.
  const EVIDENCE_ID_CONTROL=/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060\u2066-\u2069\ufeff]/u;
  const UNPAIRED_SURROGATE=/[\uD800-\uDFFF]/u;
  const validEvidenceKey=value=>typeof value==='string'&&value.length<=160&&
   value.trim().length>0&&value===value.trim()&&
   !EVIDENCE_ID_CONTROL.test(value)&&!UNPAIRED_SURROGATE.test(value);

  function denseArray(value){
    if(!Array.isArray(value))return false;
    for(let i=0;i<value.length;i++)if(!Object.hasOwn(value,i))return false;
    return true;
  }
  function validateDefinition(question){
    assert(object(question)&&Object.hasOwn(question,'ref')&&
      object(question.assessmentSpec),'Missing assessment definition');
    assert(snapshotQuestionRef(question),'Invalid assessment question reference');
    const spec=question.assessmentSpec;
    if(spec.policyId!==undefined)assert(validId(spec.policyId),'Invalid assessment policy ID');
    if(spec.policyRevision!==undefined)
      assert(Number.isSafeInteger(spec.policyRevision)&&spec.policyRevision>=1,
        'Invalid assessment policy revision');
    if(spec.rubric===undefined)return;
    const rubric=spec.rubric;
    assert(object(rubric)&&validId(rubric.id)&&
      Number.isSafeInteger(rubric.revision)&&rubric.revision>=1&&
      Array.isArray(rubric.criteria)&&rubric.criteria.length>0&&rubric.criteria.length<=32,
      'Invalid assessment rubric');
    const ids=new Set(),criteria=rubric.criteria;
    // Private authoring arrays can hide malformed or duplicate physical
    // criteria behind an overridden iterator. Validate every actual slot.
    for(let index=0;index<criteria.length;index++){
      const slot=Object.getOwnPropertyDescriptor(criteria,index);
      assert(slot&&Object.hasOwn(slot,'value')&&object(slot.value),
        'Invalid or duplicate rubric criterion');
      const criterion=slot.value;
      const id=Object.getOwnPropertyDescriptor(criterion,'id');
      const description=Object.getOwnPropertyDescriptor(criterion,'description');
      const required=Object.getOwnPropertyDescriptor(criterion,'required');
      assert(id&&Object.hasOwn(id,'value')&&validId(id.value)&&
        description&&Object.hasOwn(description,'value')&&
        typeof description.value==='string'&&description.value.trim()&&
        (!required||(Object.hasOwn(required,'value')&&
          typeof required.value==='boolean'))&&
        !ids.has(id.value),'Invalid or duplicate rubric criterion');
      ids.add(id.value);
    }
  }
  function levelFor(status,proposed){
    if(STATUS_OUTCOME[status]!=='completed'){
      assert(proposed===undefined||proposed===null,'Unassessed result cannot carry a grade');
      return null;
    }
    const level=proposed===undefined?status:proposed;
    assert(LEVELS.includes(level),'Invalid string assessment grade');
    assert((status==='correct'&&['correct','excellent'].includes(level))||
      (status==='partial'&&['limited','partial'].includes(level))||
      (status==='incorrect'&&level==='incorrect'),'Inconsistent assessment status and grade');
    return level;
  }
  function normalizedCriteria(question,raw,level){
    const rubric=question.assessmentSpec.rubric;
    const rawCriteria=raw.criteria;
    const supplied=rawCriteria===undefined?[]:rawCriteria;
    assert(Array.isArray(supplied),'Invalid assessment criteria');
    if(!rubric||level===null){
      assert(supplied.length===0,'Unexpected criteria for ungraded or non-rubric answer');
      return [];
    }
    const sourceCriteria=rubric.criteria;
    assert(Array.isArray(sourceCriteria)&&sourceCriteria.length>0&&
      sourceCriteria.length<=32,'Invalid assessment rubric');
    assert(supplied.length===sourceCriteria.length,'Incomplete rubric assessment');
    // Both authoring and grading arrays can supply deceptive iterators or
    // overridden methods. Only bounded physical slots establish authority.
    const expected=[],expectedIds=new Set(),rows=new Map();
    for(let index=0;index<sourceCriteria.length;index++){
      const slot=Object.getOwnPropertyDescriptor(sourceCriteria,index);
      assert(slot&&Object.hasOwn(slot,'value')&&object(slot.value),
        'Invalid assessment rubric');
      const criterion=slot.value,id=criterion.id,required=criterion.required;
      assert(validId(id)&&typeof criterion.description==='string'&&
        criterion.description.trim()&&
        (required===undefined||typeof required==='boolean')&&
        !expectedIds.has(id),'Invalid assessment rubric');
      expectedIds.add(id);
      expected.push({id,required});
    }
    for(let index=0;index<supplied.length;index++){
      const slot=Object.getOwnPropertyDescriptor(supplied,index);
      assert(slot&&Object.hasOwn(slot,'value')&&object(slot.value),
        'Invalid or duplicate rubric result');
      const row=slot.value,id=row.id,grade=row.level,reason=row.reason;
      assert(validId(id)&&LEVELS.includes(grade)&&
        !rows.has(id),'Invalid or duplicate rubric result');
      if(reason!==undefined)
        assert(typeof reason==='string'&&reason.trim()&&reason.length<=500,
          'Invalid rubric reason');
      rows.set(id,{level:grade,reason});
    }
    assert(expected.every(row=>rows.has(row.id)),
      'Rubric result contains unknown criteria');
    const criteria=expected.map(row=>{
      const grade=rows.get(row.id);
      return {id:row.id,level:grade.level,
        ...(grade.reason===undefined?{}:{reason:grade.reason})};
    });
    if(level==='correct'||level==='excellent'){
      assert(expected.every(row=>row.required===false||
        LEVELS.indexOf(rows.get(row.id).level)>=LEVELS.indexOf('correct')),
        'Cannot pass a failed required criterion');
    }
    return criteria;
  }
  function validEvidenceSkills(value){
    if(!denseArray(value)||value.length===0||value.length>64)return false;
    for(let index=0;index<value.length;index++)
      if(!validId(value[index]))return false;
    return true;
  }
  function validateResult(result){
    assert(onlyKeys(result,['schemaVersion','status','outcome','questionRef',
      'assessmentRef','rubricRef','evaluator','evaluation','evidence'])&&
      result.schemaVersion===SCHEMA_VERSION&&
      validRef(result.questionRef),'Invalid assessment result reference');
    assert(Object.hasOwn(STATUS_OUTCOME,result.status)&&
      result.outcome===STATUS_OUTCOME[result.status]&&
      onlyKeys(result.evaluation,['level','criteria','reason']),'Invalid assessment outcome');
    const checkedLevel=levelFor(result.status,result.evaluation.level);
    assert(result.evaluation.level===checkedLevel,
      'Missing or inconsistent assessment grade field');
    const criteria=result.evaluation.criteria;
    let validCriteria=denseArray(criteria)&&criteria.length<=32;
    const criterionIds=new Set();
    if(validCriteria)for(let index=0;index<criteria.length;index++){
      const row=criteria[index];
      if(!onlyKeys(row,['id','level','reason'])||!validId(row.id)||
         !LEVELS.includes(row.level)||
         (row.reason!==undefined&&(typeof row.reason!=='string'||
          !row.reason.trim()||row.reason.length>500))||
         criterionIds.has(row.id)){
        validCriteria=false;break;
      }
      criterionIds.add(row.id);
    }
    assert(validCriteria,'Invalid or duplicate assessment evidence criteria');
    assert((result.outcome==='completed'||criteria.length===0)&&
      ((result.outcome==='completed'&&Boolean(result.rubricRef))===
        (result.outcome==='completed'&&criteria.length>0)),
      'Rubric evidence missing or present for an unassessed result');
    if(result.rubricRef!==undefined)
      assert(onlyKeys(result.rubricRef,['id','revision'])&&
        Object.hasOwn(result.rubricRef,'id')&&Object.hasOwn(result.rubricRef,'revision')&&
        validId(result.rubricRef.id)&&
        Number.isSafeInteger(result.rubricRef.revision)&&result.rubricRef.revision>0,
        'Invalid rubric revision reference');
    if(result.evaluation.reason!==undefined)
      assert(typeof result.evaluation.reason==='string'&&
        result.evaluation.reason.trim()&&result.evaluation.reason.length<=500,
        'Invalid assessment explanation');
    assert(validRef(result.assessmentRef)&&
      result.assessmentRef.bankId===result.questionRef.bankId&&
      onlyKeys(result.evaluator,['id','revision','source'])&&
      validId(result.evaluator.id)&&Number.isSafeInteger(result.evaluator.revision)&&
      result.evaluator.revision>0&&
      ['deterministic','plugin'].includes(result.evaluator.source)&&
      onlyKeys(result.evidence,['skillIds','reviewStatus'])&&
      validEvidenceSkills(result.evidence.skillIds)&&
      typeof result.evidence.reviewStatus==='string'&&
      result.evidence.reviewStatus.length>0&&result.evidence.reviewStatus.length<=64,
      'Incomplete assessment provenance');
    return result;
  }
  function capturedAssessmentSkills(question){
    // Authored skill evidence must match the physical, bounded labels.
    // Symbol.iterator may otherwise substitute unlisted skill identities.
    const source=question.skillIds;
    assert(Array.isArray(source)&&source.length>0&&source.length<=64,
      'Invalid assessment skill evidence');
    const ids=[];
    for(let index=0;index<source.length;index++){
      const slot=Object.getOwnPropertyDescriptor(source,index);
      assert(slot&&Object.hasOwn(slot,'value')&&validId(slot.value),
        'Invalid assessment skill evidence');
      ids.push(slot.value);
    }
    return ids;
  }
  function fromEvaluator(question,raw,evaluator){
    const fixedRef=snapshotQuestionRef(question);
    validateDefinition(question);
    assert(fixedRef,'Invalid assessment question reference');
    assert(object(raw),'Invalid evaluator outcome');
    // A private grader's getters can change during evidence construction.
    // Own the validated primitive outcome and explanation exactly once.
    const status=raw.status;
    assert(Object.hasOwn(STATUS_OUTCOME,status),'Invalid evaluator outcome');
    const level=levelFor(status,raw.level),reason=raw.reason;
    if(reason!==undefined)
      assert(typeof reason==='string'&&reason.trim()&&reason.length<=500,
        'Invalid evaluation reason');
    const criteria=normalizedCriteria(question,raw,level);
    const spec=question.assessmentSpec;
    const skills=capturedAssessmentSkills(question);
    const metadata=evaluator||{};
    const result={
      schemaVersion:SCHEMA_VERSION,
      status,
      outcome:STATUS_OUTCOME[status],
      questionRef:{bankId:fixedRef.bankId,id:fixedRef.id,
        revision:fixedRef.revision},
      assessmentRef:{
        bankId:fixedRef.bankId,
        id:spec.policyId||fixedRef.id,
        revision:spec.policyRevision||fixedRef.revision
      },
      ...(spec.rubric?{rubricRef:{id:spec.rubric.id,
        revision:spec.rubric.revision}}:{}),
      evaluator:{
        id:metadata.id||question.responseSpec.kind,
        revision:metadata.revision||1,
        source:metadata.source||'plugin'
      },
      evaluation:{level,criteria,...(reason===undefined?{}:{reason})},
      evidence:{skillIds:skills,reviewStatus:question.reviewStatus||'unspecified'}
    };
    const current=snapshotQuestionRef(question);
    assert(current&&current.bankId===fixedRef.bankId&&
      current.id===fixedRef.id&&current.revision===fixedRef.revision,
      'Assessment question reference changed during grading');
    return validateResult(result);
  }
  function summarize(results){
    assert(Array.isArray(results)&&results.length<=20000,
      'Invalid assessment summary');
    const byOutcome=Object.fromEntries([...new Set(Object.values(STATUS_OUTCOME))].map(x=>[x,0]));
    const byLevel=Object.fromEntries(LEVELS.map(x=>[x,0]));
    // Aggregates must reflect the actual physical result list. A custom
    // iterator can otherwise count twice as many grades as results.length,
    // and a changing grader getter can rewrite a validated outcome.
    for(let i=0;i<results.length;i++){
      const slot=Object.getOwnPropertyDescriptor(results,i);
      assert(slot&&Object.hasOwn(slot,'value'),'Invalid assessment summary');
      let row;
      try{row=copy(slot.value,{dataOnly:true})}
      catch(_){throw new Error('Invalid assessment summary')}
      validateResult(row);
      byOutcome[row.outcome]+=1;
      if(row.evaluation.level!==null)byLevel[row.evaluation.level]+=1;
    }
    return {
      total:results.length,byOutcome,byLevel,
      mastery:{level:'unknown',confidence:'insufficient',
        reason:'Requires a separately qualified bank-specific mastery policy'}
    };
  }
  function createEvidenceLedger(options={}){
    assert(object(options)&&Object.keys(options).every(k=>k==='maxAttempts'),
      'Invalid evidence ledger limits');
    const maxAttempts=options.maxAttempts===undefined?20000:options.maxAttempts;
    assert(Number.isSafeInteger(maxAttempts)&&maxAttempts>=1&&maxAttempts<=20000,
      'Invalid evidence ledger limits');
    const attempts=new Map(),seenInstances=new Set();
    function record({attemptId,instanceId,mode,assistance='unknown',assessment,
      difficultyBand=null,activityKind=null,observedDay=null}){
      assert(validEvidenceKey(attemptId)&&validEvidenceKey(instanceId)&&
        validId(mode),'Invalid evidence identity or mode');
      assert(['unknown','none','hint','retry','revealed'].includes(assistance),
        'Invalid assistance observation');
      assert(!attempts.has(attemptId),'Duplicate attempt evidence');
      assert(attempts.size<maxAttempts,'Evidence ledger capacity exceeded');
      assert(difficultyBand===null||(validId(difficultyBand)&&difficultyBand.length<=64),
        'Invalid difficulty band');
      assert(activityKind===null||(validId(activityKind)&&activityKind.length<=64),
        'Invalid activity kind');
      assert(observedDay===null||(Number.isSafeInteger(observedDay)&&
        observedDay>=0&&observedDay<=200000),'Invalid observation day');
      // Capture exactly the validated assessment. Dynamic getter values
      // cannot convert draft evidence into a reviewed success afterward.
      try{assessment=copy(assessment,{dataOnly:true})}catch(_){
        throw new Error('Invalid assessment evidence snapshot');
      }
      validateResult(assessment);
      const independent=assessment.outcome==='completed'&&assistance==='none'&&
        ['reviewed','published'].includes(assessment.evidence.reviewStatus);
      // A hint/reveal on this instance before a purported unassisted
      // result means the later attempt is not independent either.
      assert(!independent||!seenInstances.has(instanceId),
        'Duplicate independently qualified question instance');
      const row={
        schemaVersion:EVIDENCE_VERSION,attemptId,instanceId,mode,assistance,
        questionRef:{...assessment.questionRef},
        assessmentRef:{...assessment.assessmentRef},
        ...(assessment.rubricRef?{rubricRef:{...assessment.rubricRef}}:{}),
        evaluator:{...assessment.evaluator},
        outcome:assessment.outcome,
        evaluation:{
          level:assessment.evaluation.level,
          criteria:assessment.evaluation.criteria.map(x=>({id:x.id,level:x.level}))
        },
        skillIds:[...assessment.evidence.skillIds],
        reviewStatus:assessment.evidence.reviewStatus,
        ...(difficultyBand===null?{}:{difficultyBand}),
        ...(activityKind===null?{}:{activityKind}),
        ...(observedDay===null?{}:{observedDay})
      };
      const saved=copy(row);
      attempts.set(attemptId,saved);
      seenInstances.add(instanceId);
      return copy(saved);
    }
    function entries(){return [...attempts.values()].map(copy);}
    function report({bankId=null,skillId=null}={}){
      const selected=entries().filter(row=>
        (bankId===null||row.questionRef.bankId===bankId)&&
        (skillId===null||row.skillIds.includes(skillId)));
      const byOutcome=Object.fromEntries([...new Set(Object.values(STATUS_OUTCOME))].map(x=>[x,0]));
      const byLevel=Object.fromEntries(LEVELS.map(x=>[x,0]));
      const distinct=new Set(),independentInstances=new Set(),seenInstances=new Set();
      let independent=0;
      for(const row of selected){
        const firstInstance=!seenInstances.has(row.instanceId);
        seenInstances.add(row.instanceId);
        byOutcome[row.outcome]+=1;
        if(row.evaluation.level!==null)byLevel[row.evaluation.level]+=1;
        if(row.outcome==='completed'&&row.assistance==='none'&&
          ['reviewed','published'].includes(row.reviewStatus)){
          assert(firstInstance&&!independentInstances.has(row.instanceId),
            'Duplicate independently qualified question instance');
          independentInstances.add(row.instanceId);
          independent+=1;
          distinct.add(row.questionRef.bankId+'/'+row.questionRef.id);
        }
      }
      return {total:selected.length,byOutcome,byLevel,
        qualifiedIndependentAttempts:independent,distinctReviewedQuestions:distinct.size,
        mastery:{level:'unknown',confidence:'insufficient',
          reason:'Evidence alone does not establish mastery; a bank policy is required'}};
    }
    return {record,entries,report};
  }
  return {SCHEMA_VERSION,EVIDENCE_VERSION,LEVELS,validateDefinition,
    validateResult,fromEvaluator,summarize,createEvidenceLedger};
});