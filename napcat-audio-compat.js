import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

const marker='qq-bridge-exact-silk-duration-v1';
export function patchLegacySilkDuration(source,moduleUrl=new URL('./silk-duration.js',import.meta.url).href){
 // Match only the known size-guess fallback. Unknown upstream implementations
 // are left untouched; this does not replace QQ files or native conversion.
 const legacy=/async function ([\w$]+)\(([\w$]+), ([\w$]+)\) \{\s*const ([\w$]+) = await [\w$]+\.stat\(\2\), ([\w$]+) = Math\.max\(1, Math\.floor\(\4\.size \/ 1024 \/ 3\)\);\s*return \3\.log\("通过文件大小估算语音的时长:", \5\), \5;\s*\}/g;
 const patched=/async function ([\w$]+)\(([\w$]+), ([\w$]+)\) \{\s*\/\* qq-bridge-exact-silk-duration-v1 \*\/\s*return \(await import\("[^"\r\n]*"\)\)\.readSilkDurationSeconds\(\2\);\s*\}/g;
 const prior=[...source.matchAll(patched)],matches=[...source.matchAll(legacy)];
 if(prior.length+matches.length!==1)return {status:'not-applicable',source};
 const m=prior[0]||matches[0];
 const replacement=`async function ${m[1]}(${m[2]}, ${m[3]}) {\n  /* ${marker} */\n  return (await import(${JSON.stringify(moduleUrl)})).readSilkDurationSeconds(${m[2]});\n}`;
 const next=source.slice(0,m.index)+replacement+source.slice(m.index+m[0].length);
 return {status:next===source?'current':'patched',source:next};
}
export function ensureLegacySilkDuration({dir,backupDir,io=fs,moduleUrl}={}){
 const file=path.join(dir,'napcat.mjs');if(!io.existsSync(file))return {status:'not-applicable'};
 const before=io.readFileSync(file,'utf8'),result=patchLegacySilkDuration(before,moduleUrl);
 if(result.status!=='patched')return {status:result.status};
 if(!backupDir)throw Error('Audio compatibility backup directory is required');
 io.mkdirSync(backupDir,{recursive:true});
 const backup=path.join(backupDir,'napcat-'+createHash('sha256').update(before).digest('hex')+'.mjs');
 if(!io.existsSync(backup))io.writeFileSync(backup,before);
 const temp=file+'.qq-audio.tmp';
 try{io.writeFileSync(temp,result.source);io.renameSync(temp,file);}finally{try{io.unlinkSync(temp);}catch{}}
 return {status:'patched',backup};
}
