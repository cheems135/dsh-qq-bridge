import fs from 'node:fs';
import path from 'node:path';
const dir=process.argv[2];
const settings={autoStart:false,owners:[],life:{enabled:false},autonomy:{enabled:false},wallet:{enabled:false},localChat:{autoStartGateway:false}};
if(process.argv[3]!==undefined)settings.basePersona=process.argv[3];
fs.writeFileSync(path.join(dir,'settings.json'),JSON.stringify(settings));
fs.writeFileSync(path.join(dir,'sticker-notes.json'),JSON.stringify({'fixture-sticker':'A user-provided meaning'}));
globalThis.fetch=async()=>{throw Error('External requests are disabled in the startup smoke test');};
const effects=[],routes=[];
const web={register:route=>{routes.push(route);return()=>{};}};
const ctx={get:name=>name==='webServer'?web:name==='tools'?{register:()=>()=>{}}:undefined,
 sessionController:{cancel(){},modelCatalog:async()=>({groups:[]}),getSession:async()=>null},
 effect:fn=>{effects.push(fn);return()=>{};},on:()=>()=>{}};
try{
 const plugin=await import('../../index.js');
 plugin.apply(ctx,{dataDir:dir,logFile:path.join(dir,'bridge.log'),stickerDir:path.join(dir,'stickers'),wsUrl:'ws://127.0.0.1:9',napcat:{dir:'./napcat',autoStart:false}});
 // Register real HTTP handlers, while connection/background effects stay dormant.
 for(const effect of effects)if(/\.register\s*\(/.test(String(effect)))effect();
 const page=routes.find(route=>route.path==='/im-bridge/console');
 if(!page)throw Error('Console route was not registered');
 const call=(requestHeaders)=>{let body='';const headers={};const res={statusCode:200,setHeader:(key,value)=>{headers[key.toLowerCase()]=value;},writeHead:(code,values={})=>{res.statusCode=code;Object.assign(headers,values);},end:value=>{body+=value||'';}};page.handler({method:'GET',url:'/im-bridge/console',headers:requestHeaders},res);return {status:res.statusCode,body};};
 const allowed=call({host:'127.0.0.1:1234'});
 const rebound=call({host:'rebound.example'});
 const crossSite=call({host:'127.0.0.1:1234','sec-fetch-site':'cross-site'});
 const body=allowed.body,status=allowed.status;
 const logs=fs.readFileSync(path.join(dir,'bridge.log'),'utf8');
 const notes=JSON.parse(fs.readFileSync(path.join(dir,'sticker-notes.json'),'utf8'));
 const result={status,html:/<html[\s>]/i.test(body),routes:routes.map(route=>route.path),stickerNotes:notes['fixture-sticker'],seeded:fs.readdirSync(path.join(dir,'stickers')).length,initializationError:/before initialization|sticker notes save failed/i.test(logs),reboundStatus:rebound.status,crossSiteStatus:crossSite.status};
 console.log('STARTUP_RESULT '+JSON.stringify(result));process.exit(0);
}catch(error){console.error(error.stack);process.exit(1);}
