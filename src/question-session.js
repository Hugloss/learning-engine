/* Stateless-content gameplay policies: independent of bank contents and rewards. */
(function(root,factory){
  const assessment=typeof module!=='undefined'&&module.exports?
    require('./assessment-v1'):root.LearningAssessmentV1;
  const api=factory(assessment);
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  root.OrdjaktenQuestionSession=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(Assessment){
  'use strict';
  // Match the generic question-platform display text rules for injected presenters.
  const INVISIBLE=/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200c\u200e-\u200f\u2028-\u202e\u2060\u2066-\u2069\ufeff]/u;
    // Only emoji sequences may use the zero-width joiner; invisible word joins are unsafe.
    const EMOJI_JOINER=/\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?\u200D(?=\p{Extended_Pictographic})/gu;
  // Reject malformed UTF-16 without rejecting valid paired emoji.
  const UNPAIRED_SURROGATE=/[\uD800-\uDFFF]/u;
    const safeJoiners=value=>!value.replace(EMOJI_JOINER,'').includes('\u200D');
    const validText=value=>typeof value==='string'&&
      value.length<=4000&&value.trim().length>0&&!INVISIBLE.test(value)&&!UNPAIRED_SURROGATE.test(value)&&safeJoiners(value);
  if(!Assessment)throw new Error('Learning Assessment v1 must be loaded before sessions');
  // Preserve the actual evaluator evidence, not an arbitrary JSON view.
  // Custom toJSON hooks could replace an approved correct grade with a
  // different, valid grade after the first validation step.
  // Preserve trusted question/evidence snapshots independently of inherited
  // Object.prototype.toJSON and Array.prototype.toJSON methods. JSON roundtrip
  // cloning would invoke those global serializers after validation.
  function snapshotOwned(source){
    const bad=()=>{throw new Error('Invalid assessment evidence snapshot')};
    const seen=new WeakSet();
    let remaining=512;
    function capture(value,depth){
      if(value===null||typeof value==='boolean'||typeof value==='string')
        return value;
      if(typeof value==='number'&&Number.isFinite(value))return value;
      if(!value||typeof value!=='object'||depth>10||
         remaining--<=0||seen.has(value)||Object.hasOwn(value,'toJSON'))
        return bad();
      seen.add(value);
      try{
        if(Array.isArray(value)){
          if(value.length>64)return bad();
          const rows=[];
          for(let index=0;index<value.length;index++){
            const item=Object.getOwnPropertyDescriptor(value,index);
            if(!item||!Object.hasOwn(item,'value'))return bad();
            rows.push(capture(item.value,depth+1));
          }
          return rows;
        }
        const proto=Object.getPrototypeOf(value);
        if(proto!==Object.prototype&&proto!==null)return bad();
        const keys=Object.keys(value);
        if(keys.length>32)return bad();
        const result={};
        for(const key of keys){
          if(['__proto__','constructor','prototype'].includes(key))
            return bad();
          const field=Object.getOwnPropertyDescriptor(value,key);
          if(!field||!Object.hasOwn(field,'value'))return bad();
          if(field.value!==undefined)result[key]=capture(field.value,depth+1);
        }
        return result;
      }finally{seen.delete(value);}
    }
    try{return capture(source,0)}
    catch(_){return bad()}
  }
  function create(registry,{mode,refs,seed=0,sessionId='local-session'}={}){
    // Presenter and grader capabilities are pinned when a round is created.
    // Replacing an adapter method later must not change the question shown
    // or degrade an independently qualified detailed assessment to a fallback.
    const presentPort=registry?.present,assessPort=registry?.assess,
      detailedPort=registry?.assessDetailed;
    if(!registry||typeof presentPort!=='function'||typeof assessPort!=='function')
      throw new Error('Question registry is required');
    if(!['train','test'].includes(mode))throw new Error('Unsupported game mode');
    if(!Array.isArray(refs)||refs.length===0||refs.length>100)
      throw new Error('Invalid round size');
    // Never retain caller-owned references. Their getters or later
    // mutations could otherwise bind a question's displayed content to a
    // different canonical identity when registry.present() is called.
    const refId=/^[a-z][a-z0-9-]{1,95}$/;
    const safeRefs=[];
    for(let i=0;i<refs.length;i++){
      const slot=Object.getOwnPropertyDescriptor(refs,i);
      if(!slot||!Object.hasOwn(slot,'value'))
        throw new Error('Invalid round size');
      const original=slot.value;
      if(!original||typeof original!=='object'||Array.isArray(original)||
         Object.keys(original).length!==3)
        throw new Error('Invalid question reference');
      const fields={};
      for(const field of ['bankId','id','revision']){
        const descriptor=Object.getOwnPropertyDescriptor(original,field);
        if(!descriptor||!Object.hasOwn(descriptor,'value'))
          throw new Error('Invalid question reference');
        fields[field]=descriptor.value;
      }
      if(typeof fields.bankId!=='string'||!refId.test(fields.bankId)||
         typeof fields.id!=='string'||!refId.test(fields.id)||
         !Number.isSafeInteger(fields.revision)||fields.revision<1)
        throw new Error('Invalid question reference');
      safeRefs.push(Object.freeze(fields));
    }
    // In a sealed test, replaying the same canonical question with a
    // different revision or seed does not create independent evidence.
    // Training may intentionally repeat questions; preserve that behavior.
    if(mode==='test'){
      const seen=new Set();
      for(const ref of safeRefs){
        const key=ref.bankId+'/'+ref.id;
        if(seen.has(key))throw new Error('Duplicate test question reference');
        seen.add(key);
      }
    }
    if(!Number.isSafeInteger(seed)||seed<0||seed>4294967295)throw new Error('Invalid round seed');
    // Session instance IDs later become evidence ledger keys. Refuse hidden
    // Unicode controls and padding before any private presentation is loaded.
    const unsafeSession=/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060\u2066-\u2069\ufeff]/u;
    if(typeof sessionId!=='string'||!sessionId||sessionId.length>128||
       sessionId!==sessionId.trim()||unsafeSession.test(sessionId)||
       UNPAIRED_SURROGATE.test(sessionId))
      throw new Error('Invalid session ID');
    const rounds=safeRefs.map((ref,index)=>{
      const instanceId=sessionId+':'+index;
      return {ref:Object.freeze({...ref}),instanceId,
        // The injected presenter receives its own copy, never the canonical
        // reference held for grading, session evidence and final outcomes.
        visible:Reflect.apply(presentPort,registry,[
          {...ref},{seed:(seed+index)>>>0,instanceId}]),
        grade:null,assessment:null,assistance:'unknown',publicPacket:null};
    });
    let index=0;
    let finished=false;
    function current(){
      if(finished||index>=rounds.length)return null;
      const row=rounds[index];
      // A learner who revisits this round must see exactly the same approved
      // question. Never reread private bank getters after first presentation.
      if(row.publicPacket!==null)
        return {index,total:rounds.length,answered:row.grade!==null,
          question:snapshotOwned(row.publicPacket)};
      // Only presentation-contract fields reach callers. An injected bank
      // presenter cannot append answer keys or forge the issued instance ID.
      const visible=row.visible,spec=visible?.responseSpec;
      if(!visible||typeof visible!=='object'||!spec)
        throw new Error('Invalid question presentation');
      // Capture each field once. Private port getters must not change the
      // values after they pass display and evidence checks.
      const prompt=visible.prompt,stimulus=visible.stimulus;
      const sourceSkills=visible.skillIds;
      if(!validText(prompt)||
         (stimulus!==null&&stimulus!==undefined&&!validText(stimulus))||
         !Array.isArray(sourceSkills)||sourceSkills.length===0||
         sourceSkills.length>64)
        throw new Error('Invalid question presentation');
      // Only the physical source slots are part of the authored skill list.
      // An overridden iterator must not swap a genuine skill for an
      // unrelated private-bank or mastered-skill label.
      const skillIds=[];
      for(let i=0;i<sourceSkills.length;i++){
        const slot=Object.getOwnPropertyDescriptor(sourceSkills,i);
        if(!slot||!Object.hasOwn(slot,'value'))
          throw new Error('Invalid question presentation');
        skillIds.push(slot.value);
      }
      if(skillIds.some(skill=>typeof skill!=='string'||!refId.test(skill)))
        throw new Error('Invalid question presentation');
      const kind=spec.kind,options=spec.options,
        selectionCount=spec.selectionCount;
      if(!['single-choice','ordering','multi-select','numeric'].includes(kind)||
         (kind!=='multi-select'&&selectionCount!==undefined))
        throw new Error('Invalid question presentation');
      if((['single-choice','ordering','multi-select'].includes(kind)&&
          options===undefined)||(kind==='numeric'&&options!==undefined))
        throw new Error('Invalid question presentation');
      let exposedOptions=null;
      if(options!==undefined){
        if(!Array.isArray(options)||options.length<2||options.length>12)
          throw new Error('Invalid question presentation');
        // Validate physical array entries, not a custom .map() or iterator.
        // Capture each option's id and label only once, then validate the
        // exact values that the learner will see.
        exposedOptions=[];
        for(let i=0;i<options.length;i++){
          const slot=Object.getOwnPropertyDescriptor(options,i);
          if(!slot||!Object.hasOwn(slot,'value'))
            throw new Error('Invalid question presentation');
          const option=slot.value;
          if(!option||typeof option!=='object'||Array.isArray(option))
            throw new Error('Invalid question presentation');
          exposedOptions.push({id:option.id,label:option.label});
        }
        const seenIds=new Set(),seenLabels=new Set();
        for(const option of exposedOptions){
          if(typeof option.id!=='string'||!refId.test(option.id)||
             !validText(option.label)||seenIds.has(option.id))
            throw new Error('Invalid question presentation');
          const label=option.label.normalize('NFC').toLocaleLowerCase('sv-SE')
            .trim().replace(/\s+/gu,' ');
          if(seenLabels.has(label))throw Error('Invalid question presentation');
          seenIds.add(option.id);seenLabels.add(label);
        }
      }
      if(kind==='multi-select'&&(!exposedOptions||
        !Number.isSafeInteger(selectionCount)||selectionCount<1||
        selectionCount>=exposedOptions.length))
        throw new Error('Invalid question presentation');
      const question={
        instanceId:row.instanceId,
        ref:{bankId:row.ref.bankId,id:row.ref.id,revision:row.ref.revision},
        skillIds,prompt,stimulus:stimulus??null,
        responseSpec:{kind,
          ...(exposedOptions===null?{}:{options:exposedOptions}),
          ...(kind==='multi-select'?{selectionCount}:{})}
      };
      // Commit the presentation only after all of its visible fields pass
      // validation. Return a detached copy so callers cannot mutate the
      // saved packet by editing the question they received.
      row.publicPacket=snapshotOwned(question);
      return {index,total:rounds.length,answered:row.grade!==null,
        question:snapshotOwned(row.publicPacket)};
    }
    function answer(response,{assistance='unknown'}={}){
      if(finished||index>=rounds.length)throw new Error('Round has finished');
      const row=rounds[index];
      if(row.grade!==null)throw new Error('Question was already answered');
      if(!['unknown','none','hint','retry','revealed'].includes(assistance))
        throw new Error('Invalid assistance observation');
      // Grading may be requested before current(); never accept evidence
      // for a question whose learner-facing presentation failed validation.
      // Validate and cache the original packet before invoking the grader.
      if(row.publicPacket===null)current();
      const detailed=typeof detailedPort==='function'?
        Reflect.apply(detailedPort,registry,[{...row.ref},response]):null;
      // A private assessment adapter may reuse or mutate its result object
      // after grading. Freeze the accepted evidence by copying and rechecking
      // the exact serialized value before changing the round state.
      let captured=null;
      if(detailed!==null&&detailed!==undefined){
        captured=snapshotOwned(detailed);
        Assessment.validateResult(captured);
        if(captured.questionRef.bankId!==row.ref.bankId||
           captured.questionRef.id!==row.ref.id||
           captured.questionRef.revision!==row.ref.revision)
          throw new Error('Assessment question reference mismatch');
      }
      const rawGrade=captured?{status:captured.status}:
        Reflect.apply(assessPort,registry,[{...row.ref},response]);
      // Only a validated grading status can become feedback or final
      // evidence. Never retain assessor-owned objects or extra private keys.
      // An assessor's status must be a physical returned value, not a
      // getter (or inherited property) that can fabricate correct feedback.
      let status;
      try{
        const slot=rawGrade&&typeof rawGrade==='object'&&
          !Array.isArray(rawGrade)?
          Object.getOwnPropertyDescriptor(rawGrade,'status'):null;
        status=slot&&Object.hasOwn(slot,'value')?slot.value:null;
      }catch(_){throw new Error('Invalid question assessment result')}
      if(!rawGrade||typeof rawGrade!=='object'||![
        'correct','incorrect','partial','needs-review','ungraded',
        'invalid','incomplete'
      ].includes(status))
        throw new Error('Invalid question assessment result');
      const grade={status};
      if(['invalid','incomplete'].includes(grade.status))return {accepted:false,feedback:null};
      row.grade=grade;
      row.assessment=captured;
      row.assistance=assistance;
      return {accepted:true,feedback:mode==='train'?{...grade}:null};
    }
    function next(){
      if(finished||index>=rounds.length)throw new Error('Round has finished');
      if(rounds[index].grade===null)throw new Error('Answer the question before continuing');
      // Validate the next presentation before committing navigation. A
      // temporarily invalid bank packet must not silently skip a question or
      // leave an unanswerable current round after a failed next() call.
      const previous=index;
      index+=1;
      try{return current()}
      catch(error){index=previous;throw error}
    }
    function finish(){
      if(finished)throw new Error('Round already finished');
      if(rounds.some(row=>row.grade===null))throw new Error('Cannot finish an unanswered round');
      // Commit completion only after all evidence and summary projections succeed.
      // A transient failure must leave the fully answered round retryable.
      const outcomes=rounds.map(row=>({ref:{...row.ref},status:row.grade.status}));
      const count=status=>outcomes.filter(row=>row.status===status).length;
      const assessments=rounds.map(row=>row.assessment?
        snapshotOwned(row.assessment):null);
      const complete=assessments.filter(Boolean);
      const evidence=rounds.filter(row=>row.assessment).map((row,index)=>({
        attemptId:row.instanceId,instanceId:row.instanceId,
        mode,assistance:row.assistance,assessment:snapshotOwned(row.assessment)
      }));
      const final={mode,answered:outcomes.length,correct:count('correct'),
        incorrect:count('incorrect'),partial:count('partial'),
        ungraded:count('ungraded'),needsReview:count('needs-review'),
        outcomes,assessments,
        assessmentSummary:{...Assessment.summarize(complete),
          missingDetailed:outcomes.length-complete.length},evidence};
      finished=true;
      return final;
    }
    function snapshot(){
      return {mode,index,total:rounds.length,answered:rounds.filter(row=>row.grade!==null).length,
        finished,refs:rounds.map(row=>({...row.ref}))};
    }
    return {current,answer,next,finish,snapshot};
  }
  return {create};
});
