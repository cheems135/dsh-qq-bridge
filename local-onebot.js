import fs from 'node:fs';import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
function reservePort(host,port=0) {
 return new Promise(resolve=>{
  const server=createServer();
  server.once('error',()=>resolve(0));
  server.listen({host,port,exclusive:true},()=>{
   const selected=server.address().port;
   server.close(()=>resolve(selected));
  });
 });
}

const availablePort=async(host,port)=>!!await reservePort(host,port);

export async function ensureLocalListener({client,wsUrl,expectedQQ,preferredToken,current,available=availablePort}) {
 const url=new URL(wsUrl), host=url.hostname==='[::1]'?'::1':url.hostname==='localhost'?'127.0.0.1':url.hostname;
 if(url.protocol!=='ws:'||!['127.0.0.1','::1'].includes(host)||url.pathname!=='/'||url.search||url.hash||url.username||url.password)return null;
 const port=Number(url.port)||80;
 if(!current())return null;
 const status=await client.getStatus();
 if(!current()||!status.isLogin||status.isOffline||status.hasLoginError)return null;
 const {uin}=await client.getLoginInfo();
 if(!current()||!/^\d{5,12}$/.test(uin)||expectedQQ&&expectedQQ!==uin)return null;
 const config=await client.getOneBotConfig();
 if(!current())return null;
 const servers=config?.network?.websocketServers;
 if(!Array.isArray(servers))throw Error('本机连接配置格式无法确认，请检查 NapCat 的网络配置。');
 const match=servers.find(s=>s.enable===true&&Number(s.port)===port&&(!s.path||s.path==='/'));
 if(match){
  if(preferredToken&&match.token!==preferredToken)throw Error('已登录 QQ 的监听凭据与所选配置不一致，请核对连接配置。');
  return {qq:uin,created:false};
 }
 if(servers.length)throw Error('当前 QQ 已有自定义 WebSocket 配置，请在账号与连接里核对端口及启用状态。');
 if(!await available(host,port))throw Error('桥接端口已被占用，请在账号与连接里核对端口。');
 const entry={name:'qq-bridge-local',enable:true,host,port,messagePostFormat:'array',reportSelfMessage:false,token:preferredToken||randomBytes(32).toString('hex'),enableForcePushEvent:true,debug:false,heartInterval:30000};
 const latest=await client.getOneBotConfig();
 if(!current()||JSON.stringify(latest)!==JSON.stringify(config)||(await client.getLoginInfo()).uin!==uin||!current())return null;
 await client.saveOneBotConfig({...latest,network:{...latest.network,websocketServers:[entry]}});
 if(!current()||(await client.getLoginInfo()).uin!==uin||!current())return null;
 const back=await client.getOneBotConfig();
 if(!current())return null;
 if(!back?.network?.websocketServers?.some(s=>s.enable===true&&s.host===host&&Number(s.port)===port&&s.token===entry.token))throw Error('本机连接已提交，NapCat 尚未确认配置。');
 return {qq:uin,created:true};
}

function loopbackHost(host) {
 if(host==='[::1]'||host==='::1')return '::1';
 if(host==='127.0.0.1'||host==='localhost')return '127.0.0.1';
 return '';
}

function scannedEndpoint(wsUrl) {
 try{
  const url=new URL(wsUrl),host=loopbackHost(url.hostname);
  if(url.protocol==='ws:'&&host&&url.pathname==='/'&&!url.search&&!url.hash&&!url.username&&!url.password){
   return {host,port:Number(url.port)||80};
  }
 }catch{}
 return {host:'127.0.0.1',port:0};
}

function scannedListener(server) {
 const host=loopbackHost(server?.host),port=Number(server?.port);
 if(server?.enable!==true||!host||!Number.isInteger(port)||port<1||port>65535||
    server.path&&server.path!=='/'||typeof server.token!=='string'||!server.token)return null;
 return {host,port,token:server.token,wsUrl:`ws://${host==='::1'?'[::1]':host}:${port}`};
}

function scanListenerName(qq,token) {
 return `qq-bridge-scan-${qq}-${token.slice(0,12)}`;
}

export async function prepareScannedOneBot({client,expectedQQ,preferredWsUrl,current,available=availablePort,allocatePort=reservePort,verifyListener}) {
 const qq=String(expectedQQ||'');
 if(!/^\d{5,12}$/.test(qq))return null;
 const sameAccount=async()=>{
  if(!current())return false;
  const status=await client.getStatus();
  if(!current()||status.isLogin!==true||status.isOffline||status.coreReady===false||status.hasLoginError)return false;
  const info=await client.getLoginInfo();
  return current()&&String(info?.uin)===qq;
 };
 if(!await sameAccount())return null;
 const config=await client.getOneBotConfig();
 if(!current())return null;
 const servers=config?.network?.websocketServers;
 if(!Array.isArray(servers))throw Error('无法识别当前 QQ 的 OneBot 配置。');

 const preferred=scannedEndpoint(preferredWsUrl);
 const candidates=servers.map(scannedListener).filter(Boolean);
 const preferredIndex=candidates.findIndex(item=>item.host===preferred.host&&item.port===preferred.port);
 if(preferredIndex>0)candidates.unshift(...candidates.splice(preferredIndex,1));
 for(const {host,port,wsUrl,token} of candidates){
  if(!current())return null;
  // A free port proves the saved listener is down. Socket identity is checked
  // either by the supplied probe or by the bridge before it accepts messages.
  const active=verifyListener?await verifyListener({qq,wsUrl,token}):!await available(host,port);
  if(!active)continue;
  const latest=await client.getOneBotConfig();
  if(JSON.stringify(latest)!==JSON.stringify(config)||!await sameAccount())return null;
  return {qq,wsUrl,token,created:false};
 }

 // Reserve configured ports as well as ports in use. Reapplying a saved
 // adapter at the same address does not reopen it in the bundled NapCat.
 const otherAdapters=Object.values(config.network).filter(Array.isArray).flat();
 const configuredPorts=new Set(otherAdapters.map(item=>Number(item?.port)));
 const host=preferred.host;
 let port=preferred.port&&!configuredPorts.has(preferred.port)&&await available(host,preferred.port)?preferred.port:0;
 for(let attempt=0;!port&&attempt<4;attempt++){
  if(!current())return null;
  const candidate=await allocatePort(host);
  if(Number.isInteger(candidate)&&candidate>0&&candidate<=65535&&!configuredPorts.has(candidate))port=candidate;
 }
 if(!port)throw Error('没有找到可用的本机 OneBot 监听端口。');

 const latest=await client.getOneBotConfig();
 if(JSON.stringify(latest)!==JSON.stringify(config)||!await sameAccount())return null;
 const index=servers.findIndex(server=>typeof server?.token==='string'&&/^[a-f0-9]{64}$/.test(server.token)&&
   server.name===scanListenerName(qq,server.token));
 const token=index<0?randomBytes(32).toString('hex'):servers[index].token;
 const entry={name:scanListenerName(qq,token),enable:true,host,port,messagePostFormat:'array',
  reportSelfMessage:false,token,enableForcePushEvent:true,debug:false,heartInterval:30000};
 const entries=latest.network.websocketServers.slice();
 if(index<0)entries.push(entry);
 else entries[index]={...entries[index],...entry};
 await client.saveOneBotConfig({...latest,network:{...latest.network,websocketServers:entries}});
 if(!current())return null;
 const confirmed=await client.getOneBotConfig();
 if(!await sameAccount())return null;
 const binding=scannedListener(confirmed?.network?.websocketServers?.find(server=>server?.name===entry.name));
 if(binding?.host!==host||binding.port!==port||binding.token!==token)throw Error('NapCat 尚未确认当前 QQ 的 OneBot 监听配置。');
 return {qq,wsUrl:binding.wsUrl,token,created:index<0};
}

export function localOneBotAccount({wsUrl,napcatDir,token},io=fs){
 if(!token)return '';
 try{const ids=io.readdirSync(path.join(napcatDir,'config')).map(n=>/^onebot11_(\d{5,12})\.json$/.exec(n)?.[1]).filter(Boolean).filter(qq=>localOneBotBinding({wsUrl,napcatDir,qq},io.readFileSync.bind(io))?.token===token);return ids.length===1?ids[0]:'';}catch{return '';}
}
export function localOneBotBinding({wsUrl,napcatDir,qq},readFile=fs.readFileSync){
 try{
  const url=new URL(wsUrl);if(!['ws:','wss:'].includes(url.protocol)||!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||!/^\d{5,12}$/.test(String(qq)))return null;
  const config=JSON.parse(readFile(path.join(napcatDir,'config','onebot11_'+qq+'.json'),'utf8'));
  const port=Number(url.port)||(url.protocol==='wss:'?443:80),server=config.network?.websocketServers?.find(s=>s.enable===true&&Number(s.port)===port&&(!s.path||s.path===url.pathname));
  return server?{token:String(server.token||''),port}:null;
 }catch{return null;}
}
