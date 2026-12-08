import {realpathSync} from 'node:fs';
import {basename,dirname,isAbsolute,join,relative,resolve,sep} from 'node:path';

function canonicalFile(path){
  const full=resolve(path);
  try{return realpathSync(full);}
  catch(error){
    const parent=dirname(full);
    if(error.code!=='ENOENT'||full===parent)throw error;
    return join(canonicalFile(parent),basename(full));
  }
}
export function registerBridgePackageGuard(ctx,root,isBridgeSession,coreFiles=[],coreDirectories=[]){
  const directories=[root,...coreDirectories].map(canonicalFile);
  const exactFiles=coreFiles.map(canonicalFile);
  function check(target,exec,next){
    if(isBridgeSession(String(exec?.agent?.id||''))){
      // The host has already resolved the session's cwd and filesystem links.
      const path=ctx.get('fs')?.processPath?.(target);
      if(typeof path==='string'&&isAbsolute(path)){
        const protectedDirectory=directories.some(dir=>{
          const part=relative(dir,path);
          return !isAbsolute(part)&&part!=='..'&&!part.startsWith('..'+sep);
        });
        if(protectedDirectory||exactFiles.some(file=>relative(file,path)===''))throw Error('QQ 工具不能直接改写桥接插件安装文件或核心配置。非核心功能可用 bridge_features 维护。');
      }
    }
    return next();
  }
  for(const event of ['fs/write-intent','fs/edit-intent'])ctx.on(event,check,{prepend:true});
}
