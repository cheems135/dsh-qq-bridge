import {createHash, randomUUID} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmdirSync, writeFileSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';

const hash=value=>createHash('sha256').update(value).digest('hex');
const own=(value,key)=>Object.hasOwn(value,key);
const customName=/^custom\/[a-z][a-z0-9-]{0,47}$/;
const sourceLimit=24000, jsonLimit=32000;
function json(value){
  const text=JSON.stringify(value);
  if(typeof text!=='string'||Buffer.byteLength(text)>jsonLimit)throw Error('功能输入或输出超出 JSON 容量');
  return text;
}

// No host objects, IO, module loader, timers or tool callbacks enter the guest.
// A fresh runtime also prevents data moving between invocations via globals.
export async function runFeatureCode(source,input){
  if(typeof source!=='string'||!source.trim()||Buffer.byteLength(source)>sourceLimit)throw Error('需要有效的 JavaScript 函数源码，最多 24 KB');
  const args=json(input);
  const {getFeatureVM}=await import('./vendor/quickjs/runtime.mjs');
  const module=await getFeatureVM();
  const runtime=module.newRuntime();
  try{
    runtime.setMemoryLimit(8*1024*1024);
    runtime.setMaxStackSize(256*1024);
    const deadline=performance.now()+80;
    runtime.setInterruptHandler(()=>performance.now()>=deadline);
    const context=runtime.newContext();
    try{
      // Keep the trusted envelope separate from guest text. A function result is
      // encoded inside QuickJS so getters/toJSON run under the same limits.
      const out=context.evalCode('(()=>{const encode=JSON.stringify;const value=('+source+'\n)(JSON.parse('+JSON.stringify(args)+'));if(value===undefined||value?.then)throw Error("需要同步 JSON 结果");const text=encode(value);if(typeof text!=="string"||text.length>'+jsonLimit+')throw Error("结果过大或不能保存");return text;})()','feature.js',{type:'global'});
      if(out.error){
        let message='';
        try{
          const detail=context.getProp(out.error,'message');
          try{if(context.typeof(detail)==='string')message=context.getString(detail).slice(0,200);}
          finally{detail.dispose();}
        }finally{out.error.dispose();}
        throw Error('功能执行失败'+(message?'：'+message:'，请检查源码、时间和内存'));
      }
      try{
        if(context.typeof(out.value)!=='string')throw Error('功能未返回 JSON');
        const raw=context.getString(out.value);
        if(Buffer.byteLength(raw)>jsonLimit)throw Error('功能输出过长');
        return JSON.parse(raw);
      }finally{out.value.dispose();}
    }finally{context.dispose();}
  }finally{runtime.dispose();}
}

// Source and activation pointers live outside the installed package. Neither a
// feature name nor code written by a character is ever used as a filesystem path.
export function createFeatureWorkshop({directory,catalog,execute=runFeatureCode}){
  const states=new Map(),drafts=new Map(),problems=new Map();
  const keyFor=scope=>hash(JSON.stringify([scope.accountId,scope.personaId]));
  const scopeDir=key=>join(directory(),key);
  function load(key,refresh=false){
    const dir=scopeDir(key),cached=states.get(key);
    if(!refresh&&cached&&!existsSync(join(dir,'r'+(cached.sequence+1))))return cached;
    for(let attempt=0;attempt<3;attempt++){
      let sequence=0;
      try{for(const name of readdirSync(dir))if(/^r[1-9]\d*$/.test(name))sequence=Math.max(sequence,Number(name.slice(1)));}
      catch(error){if(error.code!=='ENOENT')throw error;}
      let features={};
      if(sequence)try{features=JSON.parse(readFileSync(join(dir,'r'+sequence,'features.json'),'utf8'));}
      catch(error){if(error.code==='ENOENT'&&existsSync(join(dir,'r'+(sequence+1))))continue;throw error;}
      if(!features||typeof features!=='object'||Array.isArray(features))throw Error('功能版本记录损坏');
      const state={sequence,features};states.set(key,state);return state;
    }
    throw Error('功能版本正在连续更新，请重新读取');
  }
  function store(key,id,entry,expectedRevision){
    const latest=load(key,true);
    if(rev(latest.features[id])!==expectedRevision)throw Error('功能版本已改变，请先读取当前源码与版本');
    if(customName.test(id)&&entry.active&&!latest.features[id]?.active&&Object.entries(latest.features).filter(([name,v])=>customName.test(name)&&v.active).length>=32)throw Error('已启用的自建功能达到容量上限');
    const features={...latest.features,[id]:entry},sequence=latest.sequence+1,dir=scopeDir(key);
    mkdirSync(dir,{recursive:true});
    const temp=mkdtempSync(join(dir,'pending-')),target=join(dir,'r'+sequence);
    try{
      writeFileSync(join(temp,'features.json'),JSON.stringify(features),{mode:0o600});
      // Publishing a non-empty directory is atomic and cannot replace a
      // competing commit on Windows or POSIX. No lock is left after a crash.
      writeFileSync(join(temp,'committed'),'');
      renameSync(temp,target);
    }catch(error){
      rmSync(join(temp,'features.json'),{force:true});
      rmSync(join(temp,'committed'),{force:true});
      rmdirSync(temp);
      if(existsSync(target))throw Error('功能版本已改变，请先读取当前源码与版本');
      throw error;
    }
    states.set(key,{sequence,features});
    // Keep the markers for old sequence numbers but retire bulky snapshots.
    if(sequence>2)try{rmSync(join(dir,'r'+(sequence-2),'features.json'),{force:true});}catch{}
  }
  const known=id=>typeof id==='string'&&(own(catalog,id)||customName.test(id));
  const base=id=>own(catalog,id)?catalog[id].run.toString():null;
  const rev=entry=>entry?.revision||'builtin';
  function validate(id,value,input){
    if(own(catalog,id)&&!catalog[id].valid(value,input))throw Error('返回值不符合该功能接口');
  }
  async function invoke(scope,id,input,{strict=false,withStatus=false}={}){
    if(!known(id))throw Error('没有这个非核心功能');
    const key=keyFor(scope),entry=load(key).features[id];
    if(entry?.active){
      try{
        const value=await execute(entry.active,input);
        validate(id,value,input);return withStatus?{value,custom:true}:value;
      }catch(error){
        // Guest errors can contain the current caller's private input.
        problems.set(key+'|'+id,{revision:entry.revision,failed:true,usedBuiltin:!strict&&own(catalog,id)});
        if(strict||!own(catalog,id))throw error;
      }
    }
    if(!own(catalog,id))throw Error('该自建功能尚未启用');
    const value=catalog[id].run(input);
    return withStatus?{value,custom:false}:value;
  }
  async function act(args,scope,current){
    current();
    const key=keyFor(scope),entries=load(key,true).features,id=args.name;
    if(args.action==='list')return {features:[...new Set([...Object.keys(catalog),...Object.keys(entries)])].map(name=>({name,description:catalog[name]?.description||'自建 JavaScript 功能',active:!!entries[name]?.active,revision:rev(entries[name])}))};
    if(!known(id))throw Error('请选择列表中的功能或 custom/ 名称，核心不提供维护入口');
    const entry=entries[id],revision=rev(entry);
    if(args.action==='read'){
      const source=entry?.active||base(id),length=source?.length||0,offset=args.offset??0;
      if(!Number.isInteger(offset)||offset<0||offset>length)throw Error('源码页起点无效');
      if(offset&&args.revision!==revision)throw Error('续读需要同一源码版本');
      let end=Math.min(length,offset+2400);
      // Escaped source still fits the local agent's 6000-character JSON receipt.
      while(source&&JSON.stringify(source.slice(offset,end)).length>3600)end=offset+Math.ceil((end-offset)/2);
      if(end<length&&/[\uD800-\uDBFF]/.test(source[end-1]))end--;
      return {name:id,revision,source:source===null?null:source.slice(offset,end),offset,nextOffset:end<length?end:null,sourceLength:length,previousAvailable:!!entry?.active,lastProblem:problems.get(key+'|'+id)||null,description:catalog[id]?.description||'同步函数，输入和返回值均为 JSON'};
    }
    if(args.action==='run'){const result=await invoke(scope,id,args.input??null,{strict:true});current();return {name:id,revision,result};}
    if(args.revision!==revision)throw Error('功能版本已改变，请先读取当前源码与版本');
    if(args.action==='test'){
      let source=args.source;
      if(own(args,'find')||own(args,'replace')){
        if(source!==undefined||typeof args.find!=='string'||!args.find||typeof args.replace!=='string')throw Error('请使用完整源码，或一对 find/replace');
        const initial=entry?.active||base(id)||'',at=initial.indexOf(args.find);
        if(at<0||initial.indexOf(args.find,at+1)!==-1)throw Error('待替换的原文需要在当前版本中唯一匹配');
        source=initial.slice(0,at)+args.replace+initial.slice(at+args.find.length);
      }
      const input=args.input??null,result=await execute(source,input);
      validate(id,result,input);
      if(own(args,'expected')&&!isDeepStrictEqual(result,args.expected))throw Error('测试结果与预期不同');
      current();
      if(rev(load(key).features[id])!==revision)throw Error('验证期间功能版本已改变');
      for(const [token,draft] of drafts)if(Date.now()-draft.at>900000)drafts.delete(token);
      if(drafts.size>=64)drafts.delete(drafts.keys().next().value);
      const token=randomUUID();
      drafts.set(token,{key,id,revision,source,at:Date.now()});
      return {name:id,revision,tested:true,token,result};
    }
    if(args.action==='enable'){
      const draft=drafts.get(args.token);
      if(!draft||draft.key!==key||draft.id!==id||draft.revision!==revision||Date.now()-draft.at>900000)throw Error('需要同一功能当前版本的测试结果');
      const next={revision:randomUUID(),active:draft.source,previous:entry?.active||null};
      store(key,id,next,revision);drafts.delete(args.token);problems.delete(key+'|'+id);return {name:id,revision:next.revision,enabled:true};
    }
    if(args.action==='restore'){
      if(!entry?.active)throw Error('当前没有已启用的修改');
      const next={revision:randomUUID(),active:entry.previous||null,previous:null};
      store(key,id,next,revision);problems.delete(key+'|'+id);return {name:id,revision:next.revision,restored:true,customActive:!!next.active};
    }
    throw Error('未知功能维护操作');
  }
  return {act,invoke};
}
