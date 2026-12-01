/* A bank-neutral, dependency-free runtime. Banks own data and taxonomies. */
(function(root,factory){
  const assessment=typeof module!=='undefined'&&module.exports?
    require('./assessment-v1'):root.LearningAssessmentV1;
  const api=factory(assessment);
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  root.OrdjaktenQuestionPlatform=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(Assessment){
  'use strict';
  if(!Assessment)throw new Error('Learning Assessment v1 must be loaded before the question platform');
  const ID=/^[a-z][a-z0-9-]{1,95}$/;
  const obj=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
  const validId=value=>typeof value==='string'&&ID.test(value);
  // Authoring validation must be as strict as the public/protected projector;
  // other registered consumers can present() directly without that wrapper.
  // Preserve multiline text and U+200D for legitimate joined emoji.
  const INVISIBLE=/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200c\u200e-\u200f\u2028-\u202e\u2060\u2066-\u2069\ufeff]/u;
  // Only emoji sequences may use the zero-width joiner; invisible word joins are unsafe.
  const EMOJI_JOINER=/\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?\u200D(?=\p{Extended_Pictographic})/gu;
  // Reject malformed UTF-16 without rejecting valid paired emoji.
  const UNPAIRED_SURROGATE=/[\uD800-\uDFFF]/u;
  const safeJoiners=value=>!value.replace(EMOJI_JOINER,'').includes('\u200D');
  const validText=value=>typeof value==='string'&&
    value.length<=4000&&value.trim().length>0&&!INVISIBLE.test(value)&&!UNPAIRED_SURROGATE.test(value)&&safeJoiners(value);
  const assert=(condition,message)=>{if(!condition)throw new Error(message);};
  function physicalOptions(options,message){
    assert(Array.isArray(options)&&options.length>=2&&options.length<=12,
      message);
    const rows=[];
    for(let i=0;i<options.length;i++){
      const slot=Object.getOwnPropertyDescriptor(options,i);
      assert(slot&&Object.hasOwn(slot,'value')&&obj(slot.value),message);
      const id=Object.getOwnPropertyDescriptor(slot.value,'id');
      const label=Object.getOwnPropertyDescriptor(slot.value,'label');
      assert(id&&Object.hasOwn(id,'value')&&
        label&&Object.hasOwn(label,'value'),message);
      rows.push({id:id.value,label:label.value});
    }
    return rows;
  }
  // Private grading authority must be an owned physical value, never a
  // getter that can return a different key during validation and grading.
  function ownAssessmentValue(source,name){
    const field=source&&typeof source==='object'?
      Object.getOwnPropertyDescriptor(source,name):null;
    assert(field&&Object.hasOwn(field,'value'),
      'Invalid authored grading authority');
    return field.value;
  }
  function physicalChoiceIds(value){
    // Client selections and authored keys are bounded ordered arrays. Never
    // use an injected iterator/every/some to decide whether an attempt
    // qualifies or whether a stored correct-order definition is complete.
    if(!Array.isArray(value)||value.length>12)return null;
    const ids=[];
    for(let i=0;i<value.length;i++){
      const slot=Object.getOwnPropertyDescriptor(value,i);
      if(!slot||!Object.hasOwn(slot,'value')||
         typeof slot.value!=='string')return null;
      ids.push(slot.value);
    }
    return ids;
  }
  function physicalSkillIds(value){
    if(!Array.isArray(value)||value.length===0||value.length>64)return null;
    const captured=[];
    for(let i=0;i<value.length;i++){
      const slot=Object.getOwnPropertyDescriptor(value,i);
      if(!slot||!Object.hasOwn(slot,'value')||!validId(slot.value))
        return null;
      captured.push(slot.value);
    }
    return captured;
  }
  function distinctOptionLabels(options){
    const labels=options.map(option=>option.label.normalize('NFC')
      .toLocaleLowerCase('sv-SE').trim().replace(/\s+/gu,' '));
    return new Set(labels).size===labels.length;
  }

  function choiceEvaluator(){
    return {
      validate(question){
        const rawOptions=question.responseSpec.options;
        assert(Array.isArray(rawOptions)&&rawOptions.length>=2&&rawOptions.length<=12,'single-choice needs 2–12 options');
        const options=physicalOptions(rawOptions,'Invalid choice');
        const ids=new Set();
        for(const option of options){
          assert(obj(option)&&validId(option.id)&&validText(option.label),'Invalid choice');
          assert(!ids.has(option.id),'Duplicate choice ID');
          ids.add(option.id);
        }
        assert(distinctOptionLabels(options),'Duplicate choice label');
        assert(question.assessmentSpec.kind==='single-choice'&&
          ids.has(question.assessmentSpec.correctOptionId),'Invalid choice answer');
      },
      grade(question,response){
        const ids=physicalOptions(question.responseSpec.options,'Invalid choice')
          .map(x=>x.id);
        if(typeof response!=='string'||!ids.includes(response))return {status:'invalid'};
        return {status:response===question.assessmentSpec.correctOptionId?'correct':'incorrect'};
      }
    };
  }
  function orderingEvaluator(){
    return {
      validate(question){
        const rawOptions=question.responseSpec.options;
        assert(Array.isArray(rawOptions)&&rawOptions.length>=2&&rawOptions.length<=12,
          'ordering needs 2–12 options');
        const options=physicalOptions(rawOptions,'Invalid ordering option');
        const ids=new Set();
        for(const option of options){
          assert(obj(option)&&validId(option.id)&&validText(option.label),'Invalid ordering option');
          assert(!ids.has(option.id),'Duplicate ordering option ID');
          ids.add(option.id);
        }
        assert(distinctOptionLabels(options),'Duplicate ordering option label');
        const expected=physicalChoiceIds(question.assessmentSpec.correctOrder);
        assert(question.assessmentSpec.kind==='ordering'&&expected&&
          expected.length===options.length&&new Set(expected).size===ids.size&&
          expected.every(id=>ids.has(id)),'Invalid ordering answer');
      },
      grade(question,response){
        const expected=physicalChoiceIds(question.assessmentSpec.correctOrder);
        const selected=physicalChoiceIds(response);
        const ids=new Set(physicalOptions(question.responseSpec.options,
          'Invalid ordering option').map(row=>row.id));
        if(!expected||!selected||selected.length!==expected.length||
          new Set(selected).size!==expected.length||
          selected.some(id=>!ids.has(id)))return {status:'invalid'};
        return {status:selected.every((id,index)=>id===expected[index])?
          'correct':'incorrect'};
      }
    };
  }

  // A selection is a set, not a sequence. This domain-neutral evaluator
  // supports e.g. the original Ordjakten magic-lab (pick two of four).
  function multiSelectEvaluator(){
    return {
      validate(question){
        const spec=question.responseSpec,rawOptions=spec.options;
        assert(Array.isArray(rawOptions)&&rawOptions.length>=2&&rawOptions.length<=12,
          'multi-select needs 2–12 options');
        const options=physicalOptions(rawOptions,'Invalid multi-select option');
        const ids=new Set();
        for(const row of options){
          assert(obj(row)&&validId(row.id)&&validText(row.label)&&
            !ids.has(row.id),'Invalid multi-select option');
          ids.add(row.id);
        }
        assert(distinctOptionLabels(options),'Duplicate multi-select option label');
        const count=spec.selectionCount,
          expected=physicalChoiceIds(question.assessmentSpec.correctOptionIds);
        assert(question.assessmentSpec.kind==='multi-select'&&
          Number.isSafeInteger(count)&&count>=1&&count<options.length&&
          expected&&expected.length===count&&
          new Set(expected).size===count&&expected.every(id=>ids.has(id)),
          'Invalid multi-select answer definition');
      },
      grade(question,response){
        const spec=question.responseSpec,
          expected=physicalChoiceIds(question.assessmentSpec.correctOptionIds),
          submitted=physicalChoiceIds(response);
        const ids=new Set(physicalOptions(spec.options,
          'Invalid multi-select option').map(row=>row.id));
        if(!expected||!submitted||submitted.length!==spec.selectionCount||
          new Set(submitted).size!==submitted.length||
          submitted.some(id=>!ids.has(id)))return {status:'invalid'};
        const selected=new Set(submitted);
        return {status:expected.every(id=>selected.has(id))?'correct':'incorrect'};
      }
    };
  }

  function numericEvaluator(){
    return {
      validate(question){
        const response=question.responseSpec;
        // Numeric responses are free-form. Authored answer-choice inventory
        // or selection counts belong to other kinds and cannot be silently
        // dropped by the public numeric projection.
        assert(response.options===undefined&&response.selectionCount===undefined,
          'Numeric response cannot contain answer options');
        const check=question.assessmentSpec;
        assert(check.kind==='numeric-exact'&&Number.isFinite(check.expected),'Invalid numeric assessment');
        assert(check.tolerance===undefined||
          (Number.isFinite(check.tolerance)&&check.tolerance>=0),'Invalid numeric tolerance');
      },
      grade(question,response){
        let number=response;
        if(typeof response==='string'){
          const text=response.trim();
          if(!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text))return {status:'invalid'};
          number=Number(text);
        }
        if(typeof number!=='number'||!Number.isFinite(number))return {status:'invalid'};
        const target=question.assessmentSpec;
        return {status:Math.abs(number-target.expected)<=(target.tolerance||0)?'correct':'incorrect'};
      }
    };
  }
  // Evidence provenance uses only approved policy/rubric metadata, never a
  // private spec's toJSON hook, dynamic getter, or correct-answer contents.
  function ownAssessmentValue(row,key,optional=false){
    assert(obj(row),'Invalid assessment definition snapshot');
    const descriptor=Object.getOwnPropertyDescriptor(row,key);
    if(!descriptor){
      if(optional)return undefined;
      throw new Error('Invalid assessment definition snapshot');
    }
    assert(Object.hasOwn(descriptor,'value'),
      'Invalid assessment definition snapshot');
    return descriptor.value;
  }
  function snapshotAssessmentMetadata(spec){
    const captured={kind:ownAssessmentValue(spec,'kind')};
    for(const field of ['policyId','policyRevision']){
      const value=ownAssessmentValue(spec,field,true);
      if(value!==undefined)captured[field]=value;
    }
    const rubric=ownAssessmentValue(spec,'rubric',true);
    if(rubric!==undefined){
      const raw=ownAssessmentValue(rubric,'criteria');
      assert(Array.isArray(raw)&&raw.length>0&&raw.length<=32,
        'Invalid assessment definition snapshot');
      const criteria=[];
      for(let index=0;index<raw.length;index++){
        const slot=Object.getOwnPropertyDescriptor(raw,index);
        assert(slot&&Object.hasOwn(slot,'value'),
          'Invalid assessment definition snapshot');
        const row=slot.value,criterion={
          id:ownAssessmentValue(row,'id'),
          description:ownAssessmentValue(row,'description')
        };
        const required=ownAssessmentValue(row,'required',true);
        if(required!==undefined)criterion.required=required;
        criteria.push(criterion);
      }
      captured.rubric={id:ownAssessmentValue(rubric,'id'),
        revision:ownAssessmentValue(rubric,'revision'),criteria};
    }
    return captured;
  }
  function createRegistry(){
    const banks=new Map();
    const evaluators=new Map([['single-choice',choiceEvaluator()],['numeric',numericEvaluator()],
      ['ordering',orderingEvaluator()],['multi-select',multiSelectEvaluator()]]);
    function registerEvaluator(kind,evaluator){
      // A registered grading implementation is part of the assessment
      // authority. Pin the functions and provenance once; later adapter
      // mutation must not silently replace the authorized grader.
      const validate=obj(evaluator)?evaluator.validate:null;
      const grade=obj(evaluator)?evaluator.grade:null;
      const id=obj(evaluator)?evaluator.id:undefined;
      const revision=obj(evaluator)?evaluator.revision:undefined;
      const supportsRubric=obj(evaluator)?evaluator.supportsRubric:undefined;
      assert(validId(kind)&&obj(evaluator)&&typeof validate==='function'&&
        typeof grade==='function','Invalid evaluator');
      assert(!evaluators.has(kind),'Evaluator already registered: '+kind);
      evaluators.set(kind,Object.freeze({
        id,revision,supportsRubric,
        validate(...args){return Reflect.apply(validate,evaluator,args)},
        grade(...args){return Reflect.apply(grade,evaluator,args)}
      }));
    }
    function canonicalRef(ref){
      // A reference is a locator, never an arbitrary container for private
      // answer data. Capture its own primitive identity without getters.
      assert(obj(ref)&&Object.keys(ref).length===3,'Invalid question reference');
      const checked={};
      for(const field of ['bankId','id','revision']){
        const descriptor=Object.getOwnPropertyDescriptor(ref,field);
        assert(descriptor&&Object.hasOwn(descriptor,'value'),
          'Invalid question reference');
        checked[field]=descriptor.value;
      }
      assert(validId(checked.bankId)&&validId(checked.id)&&
        Number.isSafeInteger(checked.revision)&&checked.revision>=1,
        'Invalid question reference');
      return checked;
    }
    function validateQuestion(question,expectedBank,expectedId){
      assert(obj(question),'Question missing reference');
      const descriptor=Object.getOwnPropertyDescriptor(question,'ref');
      assert(descriptor&&Object.hasOwn(descriptor,'value'),
        'Question missing reference');
      const ref=canonicalRef(descriptor.value);
      if(expectedBank!==undefined)assert(ref.bankId===expectedBank&&ref.id===expectedId,
        'Question escaped its bank: '+expectedBank+'/'+expectedId);
      // Capture what the learner may see before a private rubric/evaluator
      // can mutate bank-owned fields. Never re-read changing prompt getters
      // after their safe first value was validated.
      const prompt=question.prompt,stimulus=question.stimulus,
        skillIds=physicalSkillIds(question.skillIds);
      assert(validText(prompt)&&
        (stimulus===undefined||stimulus===null||validText(stimulus))&&
        skillIds!==null,'Invalid question text or skills');
      const spec=ownAssessmentValue(question,'responseSpec'),
        assessment=ownAssessmentValue(question,'assessmentSpec');
      assert(obj(spec)&&obj(assessment),'Missing response/assessment specification');
      const kind=ownAssessmentValue(spec,'kind');
      const selectionCount=kind==='multi-select'?
        ownAssessmentValue(spec,'selectionCount'):spec.selectionCount;
      const choiceKind=['single-choice','ordering','multi-select'].includes(kind);
      const optionError=kind==='single-choice'?'Invalid choice':
        kind==='ordering'?'Invalid ordering option':
        'Invalid multi-select option';
      const rawOptions=choiceKind?ownAssessmentValue(spec,'options'):null;
      const options=choiceKind&&Array.isArray(rawOptions)&&
        rawOptions.length>=2&&rawOptions.length<=12?
        physicalOptions(rawOptions,optionError):null;
      // Build a narrow, owned grading snapshot for the four built-in kinds.
      // Later private getters (including reviewStatus) cannot alter a key
      // between validation and the evaluator's synchronous grade call.
      let gradingQuestion=null;
      if(['single-choice','ordering','multi-select','numeric'].includes(kind)){
        const pinnedResponse={kind,...(choiceKind?{options}:{}),
          ...(kind==='multi-select'?{selectionCount}:{})};
        const pinnedAssessment={kind:ownAssessmentValue(assessment,'kind')};
        if(kind==='single-choice')
          pinnedAssessment.correctOptionId=
            ownAssessmentValue(assessment,'correctOptionId');
        if(kind==='ordering'){
          pinnedAssessment.correctOrder=physicalChoiceIds(
            ownAssessmentValue(assessment,'correctOrder'));
          assert(pinnedAssessment.correctOrder,'Invalid authored grading authority');
        }
        if(kind==='multi-select'){
          pinnedAssessment.correctOptionIds=physicalChoiceIds(
            ownAssessmentValue(assessment,'correctOptionIds'));
          assert(pinnedAssessment.correctOptionIds,
            'Invalid authored grading authority');
        }
        if(kind==='numeric'){
          pinnedAssessment.expected=ownAssessmentValue(assessment,'expected');
          if(Object.hasOwn(assessment,'tolerance'))
            pinnedAssessment.tolerance=ownAssessmentValue(assessment,'tolerance');
        }
        gradingQuestion={responseSpec:pinnedResponse,
          assessmentSpec:pinnedAssessment};
      }
      const evaluator=evaluators.get(kind);
      assert(evaluator,'Unsupported response kind: '+kind);
      Assessment.validateDefinition(question);
      if(question.assessmentSpec.rubric&&evaluator.supportsRubric!==true)
        throw new Error('Evaluator does not support authored rubric: '+kind);
      evaluator.validate(question);
      if(choiceKind){
        assert(options&&options.every(option=>validId(option.id)&&
          validText(option.label))&&
          new Set(options.map(option=>option.id)).size===options.length&&
          distinctOptionLabels(options),
          'Invalid question presentation');
        if(kind==='multi-select')
          assert(Number.isSafeInteger(selectionCount)&&
            selectionCount>=1&&selectionCount<options.length,
            'Invalid question presentation');
      }
      const reviewStatus=question.reviewStatus||'unspecified';
      return {question,ref,prompt,stimulus:stimulus??null,
        skillIds,reviewStatus,kind,selectionCount,options,gradingQuestion};
    }
    function register(bank){
      assert(bank&&typeof bank.describe==='function'&&typeof bank.listQuestionIds==='function'&&
        typeof bank.getQuestion==='function','Invalid bank adapter');
      const described=bank.describe();
      assert(obj(described),'Invalid bank description');
      // A private bank may describe operational metadata not approved for
      // callers. Expose only the canonical public identity, captured from
      // own data fields rather than dynamic or inherited getters.
      const idField=Object.getOwnPropertyDescriptor(described,'bankId');
      const revisionField=Object.getOwnPropertyDescriptor(described,'revision');
      const info={
        bankId:idField&&Object.hasOwn(idField,'value')?idField.value:null,
        revision:revisionField&&Object.hasOwn(revisionField,'value')?
          revisionField.value:null
      };
      assert(validId(info.bankId)&&Number.isSafeInteger(info.revision)&&
        info.revision>=1,'Invalid bank description');
      assert(!banks.has(info.bankId),'Bank already registered: '+info.bankId);
      const ids=bank.listQuestionIds();
      assert(Array.isArray(ids),'Invalid or duplicated question IDs in '+info.bankId);
      // The bank registry authorizes exactly the physical IDs reviewed at
      // registration. An overridden iterator/every/map must not substitute
      // unseen private questions into a later session or grading call.
      const admitted=[],idSet=new Set();
      for(let index=0;index<ids.length;index++){
        const descriptor=Object.getOwnPropertyDescriptor(ids,index);
        assert(descriptor&&Object.hasOwn(descriptor,'value')&&
          validId(descriptor.value)&&!idSet.has(descriptor.value),
          'Invalid or duplicated question IDs in '+info.bankId);
        admitted.push(descriptor.value);
        idSet.add(descriptor.value);
      }
      for(const id of admitted)validateQuestion(bank.getQuestion(id),info.bankId,id);
      banks.set(info.bankId,{bank,info:Object.freeze(info),ids:admitted,idSet});
      return {...info};
    }
    function bankInfo(){
      return [...banks.values()].map(row=>({...row.info,count:row.ids.length}));
    }
    function listQuestionRefs(bankId){
      assert(validId(bankId)&&banks.has(bankId),'Unknown knowledge bank: '+bankId);
      const row=banks.get(bankId);
      return row.ids.map(id=>{
        const validated=validateQuestion(row.bank.getQuestion(id),bankId,id);
        return {...validated.ref};
      });
    }
    function resolveChecked(ref){
      const requested=canonicalRef(ref);
      const row=banks.get(requested.bankId);
      assert(row,'Unknown knowledge bank: '+requested.bankId);
      // A question not registered in the bank's admitted inventory must
      // never be fetched, presented or graded, even when getQuestion() would
      // resolve a valid-looking revision on demand.
      assert(row.idSet.has(requested.id),
        'Unknown question: '+requested.bankId+'/'+requested.id);
      const question=row.bank.getQuestion(requested.id);
      assert(question,'Unknown question: '+requested.bankId+'/'+requested.id);
      const validated=validateQuestion(question,requested.bankId,requested.id);
      assert(validated.ref.revision===requested.revision,
        'Question revision mismatch: '+requested.bankId+'/'+requested.id);
      return validated;
    }
    function resolve(ref){return resolveChecked(ref).question;}
    function seededOrder(options,seed,ref){
      assert(Number.isSafeInteger(seed)&&seed>=0&&seed<=4294967295,'Invalid random seed');
      const list=physicalOptions(options,'Invalid presentation choices');
      let hash=2166136261;
      const key=ref.bankId+'/'+ref.id+'/'+ref.revision+'/'+seed;
      for(const char of key)hash=Math.imul(hash^char.charCodeAt(0),16777619)>>>0;
      for(let i=list.length-1;i>0;i--){
        hash^=hash<<13;hash^=hash>>>17;hash^=hash<<5;hash>>>=0;
        const j=hash%(i+1);
        [list[i],list[j]]=[list[j],list[i]];
      }
      return list;
    }
    function present(ref,{seed=0,instanceId=null}={}){
      const checked=canonicalRef(ref);
      const presentation=resolveChecked(checked);
      const {kind,selectionCount,options,skillIds,prompt,stimulus}=presentation;
      const response=options!==null?
        {kind,options:seededOrder(options,seed,checked),
         ...(kind==='multi-select'?{selectionCount}:{})}:
        {kind};
      return {
        instanceId:instanceId||checked.bankId+'/'+checked.id+'/'+checked.revision+'/'+seed,
        ref:checked,skillIds,prompt,stimulus,responseSpec:response
      };
    }
    function assessDetailed(ref,response){
      const checked=canonicalRef(ref);
      const {question,kind,skillIds,reviewStatus,gradingQuestion}=
        resolveChecked(checked);
      const evaluator=evaluators.get(kind);
      // Only a captured version of the authored rubric/policy reference may
      // qualify a completed attempt. A custom grader must never promote a
      // draft to reviewed or rewrite its assessment revision after grading.
      let assessmentSpec;
      try{assessmentSpec=snapshotAssessmentMetadata(question.assessmentSpec)}
      catch(_){throw new Error('Invalid assessment definition snapshot')}
      const raw=evaluator.grade(gradingQuestion||question,response);
      const builtin=['single-choice','numeric','ordering','multi-select'].includes(kind);
      // Use only the fields required by the versioned assessment contract.
      // Spreading the entire bank question here would invoke arbitrary
      // private getters and copy unrelated authored answer metadata.
      return Assessment.fromEvaluator({
        ref:checked,responseSpec:{kind},assessmentSpec,
        skillIds,reviewStatus
      },raw,{
        id:evaluator.id||kind,revision:evaluator.revision||1,
        source:builtin?'deterministic':'plugin'
      });
    }
    function assess(ref,response){return {status:assessDetailed(ref,response).status};}
    return {register,registerEvaluator,bankInfo,listQuestionRefs,resolve,present,
      assess,assessDetailed};
  }
  return {createRegistry};
});
