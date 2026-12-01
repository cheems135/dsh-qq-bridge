import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';

const root=fileURLToPath(new URL('../',import.meta.url));
export function bundleFileAllowed(file,patterns){
  const match=pattern=>{
    if(!pattern.includes('*'))return file===pattern||file.startsWith(pattern.replace(/\/$/,'')+'/');
    const escaped=pattern.replace(/[.+?^${}()|[\]\\]/g,'\\$&')
      .replace(/\*\*\//g,'\u0001').replace(/\*\*/g,'\u0002').replace(/\*/g,'[^/]*')
      .replaceAll('\u0001','(?:.*/)?').replaceAll('\u0002','.*');
    return new RegExp('^'+escaped+'$').test(file);
  };
  const included=file==='package.json'||/^README(?:\.en)?\.md$|^LICENSE(?:\..*)?$/.test(file)||patterns.some(p=>!p.startsWith('!')&&match(p));
  return included&&!patterns.some(p=>p.startsWith('!')&&match(p.slice(1)));
}
export function buildPlatformBundle(platform,destination){
  if(!['desktop','mobile'].includes(platform))throw Error('平台必须为 desktop 或 mobile');
  if(!destination)throw Error('请指定空的输出目录');
  const out=path.resolve(destination),relative=path.relative(root,out);
  if(!relative||!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative))throw Error('输出目录必须在源码目录以外');
  if(fs.existsSync(out)&&fs.readdirSync(out).length)throw Error('输出目录不是空目录，未覆盖文件');
  const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
  const paths=execFileSync('git',['ls-files','--cached','--others','--exclude-standard','-z'],{cwd:root,encoding:'utf8'}).split('\0').filter(Boolean);
  const allowed=p=>bundleFileAllowed(p,pkg.files);
  fs.mkdirSync(out,{recursive:true});
  for(const p of new Set(paths.filter(allowed))){
    if(/(?:^|\/)\.[^/]+|(?:^|\/)media-runtime-local\.json$|\.local\.json$/.test(p))continue;
    const source=path.join(root,p);if(!fs.lstatSync(source).isFile())throw Error('不打包符号链接或目录：'+p);
    const target=path.join(out,p);fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(source,target);
  }
  const mobile=platform==='mobile',name=mobile?'dsh-im-bridge-mobile':'dsh-im-bridge',id=mobile?'im-bridge-mobile':'im-bridge';
  pkg.name=name;fs.writeFileSync(path.join(out,'package.json'),JSON.stringify(pkg,null,2)+'\n');
  const client=path.join(out,'client.js');
  fs.writeFileSync(client,fs.readFileSync(client,'utf8').replace(/dsh-im-bridge(?:-mobile)?(?![\w-])/g,name).replace(/id: 'im-bridge(?:-mobile)?'/g,`id: '${id}'`));
  const patch=path.join(out,'cordis.patch.yml');
  fs.writeFileSync(patch,fs.readFileSync(patch,'utf8').replace(/im-bridge(?:-mobile)?(?![\w-])/g,id).replace('dir: ./napcat',mobile?'dir: ./napcat/squashfs-root':'dir: ./napcat'));
  const files={};
  const walk=(dir,prefix='')=>{for(const e of fs.readdirSync(dir,{withFileTypes:true})){const p=prefix+e.name;if(e.isDirectory())walk(path.join(dir,e.name),p+'/');else files[p]=createHash('sha256').update(fs.readFileSync(path.join(dir,e.name))).digest('hex');}};
  walk(out);
  const manifest={version:pkg.version,platform,sourceRevision:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),files};
  fs.writeFileSync(path.join(out,'bundle-manifest.json'),JSON.stringify(manifest,null,2)+'\n');
  return {version:pkg.version,platform,files:Object.keys(files).length,destination:out};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{console.log(JSON.stringify(buildPlatformBundle(process.argv[2],process.argv[3])));}catch(error){console.error(error.message);process.exitCode=1;}
}
