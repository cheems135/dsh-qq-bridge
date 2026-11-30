import {spawn} from 'node:child_process';
import {readFileSync,writeFileSync,existsSync,mkdirSync,openSync,closeSync,chmodSync,statSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import {mobileLoginHold} from '../mobile-napcat.js';
const config=JSON.parse(readFileSync(process.argv[2],'utf8'));
if(!/^\d{5,12}$/.test(config.qq)||!existsSync(join(config.dir,'qq')))throw Error('Invalid local QQ configuration');
mkdirSync(config.dataDir,{recursive:true});mkdirSync(config.cacheDir,{recursive:true});
const pidFile=join(config.dataDir,'mobile-qq-supervisor.pid');
try{const pid=Number(readFileSync(pidFile,'utf8'));const args=readFileSync('/proc/'+pid+'/cmdline','utf8');if(pid!==process.pid&&args.includes(process.argv[1]))process.exit();}catch{}
writeFileSync(pidFile,String(process.pid),{mode:0o600});
const socketDir='/tmp/qq-bridge-mobile-wayland';mkdirSync(socketDir,{recursive:true});chmodSync(socketDir,0o700);
let compositor=null,qq=null,stopping=false,timer=null,crashStreak=0;
const logFile=join(config.cacheDir,'napcat-mobile.log');
const log=()=>{try{if(statSync(logFile).size>20*1024*1024)renameSync(logFile,logFile+'.previous');}catch{}return openSync(logFile,'a',0o600);};
// Bounded diagnostic facts only: no account ids, tokens, chat or raw errors.
function event(kind,detail={}){try{const fd=log();writeFileSync(fd,'[supervisor] '+JSON.stringify({at:new Date().toISOString(),event:kind,pid:process.pid,...detail})+'\n');closeSync(fd);}catch{}}
function groupStop(child){if(!child)return;try{process.kill(-child.pid,'SIGTERM');}catch{try{child.kill('SIGTERM');}catch{}}}
function stop(){if(stopping)return;stopping=true;event('stopping');clearTimeout(timer);groupStop(qq);groupStop(compositor);setTimeout(()=>process.exit(),500);}
process.on('SIGTERM',stop);process.on('SIGINT',stop);
const env={...process.env,XDG_RUNTIME_DIR:socketDir,WAYLAND_DISPLAY:'qq-mobile',NAPCAT_WORKDIR:config.dir,LD_LIBRARY_PATH:join(config.dir,'usr/lib')+(process.env.LD_LIBRARY_PATH?':'+process.env.LD_LIBRARY_PATH:'')};
const out=log();compositor=spawn('weston',['--backend=headless-backend.so','--socket=qq-mobile','--width=1024','--height=768','--no-config','--idle-time=0'],{env,stdio:['ignore',out,out],detached:true});closeSync(out);
compositor.on('error',()=>{event('compositor-error');stop();});compositor.on('close',(code,signal)=>{event('compositor-exit',{exitCode:Number.isInteger(code)?code:null,signal:['SIGTERM','SIGKILL','SIGSEGV','SIGABRT','SIGBUS'].includes(signal)?signal:null});if(!stopping)stop();});
const compositorDeadline=Date.now()+30000;
// Present only on a foreground verification request for a specific platform notice.
let verificationTime=Number(process.argv[3]) || 0;
function launch(){
  if(stopping)return;
  if(!existsSync(join(socketDir,'qq-mobile'))){if(Date.now()>compositorDeadline){stop();return;}timer=setTimeout(launch,700);return;}
  // Check on every launch, including a retry already scheduled before a hold.
  // A temporarily unreadable state file must not be mistaken for a release.
  try {
    const hold=mobileLoginHold(config);
    const verify=verificationTime>0 && hold && hold.source!=='user' && hold.receiver===config.qq && hold.time===verificationTime;
    if(hold && !verify){stop();return;}
  }
  catch { timer=setTimeout(launch,15000);return; }
  verificationTime=0;
  const out=log();qq=spawn(join(config.dir,'qq'),['--no-sandbox','-q',config.qq,'--disable-gpu','--disable-dev-shm-usage','--ozone-platform=wayland','--enable-features=UseOzonePlatform'],{env,cwd:config.dir,stdio:['ignore',out,out],detached:true});closeSync(out);
  const launchedAt=Date.now();event('qq-started',{childPid:qq.pid});
  let finished=false;const retry=(code,signal)=>{if(finished)return;finished=true;qq=null;
    const uptimeMs=Math.max(0,Date.now()-launchedAt);
    crashStreak=uptimeMs>=300000?1:crashStreak+1;
    const retryMs=Math.min(300000,15000*2**Math.min(5,crashStreak-1));
    event('qq-exit',{exitCode:Number.isInteger(code)?code:null,signal:['SIGTERM','SIGKILL','SIGSEGV','SIGABRT','SIGBUS'].includes(signal)?signal:null,uptimeMs,retryMs:stopping?null:retryMs});
    if(!stopping)timer=setTimeout(launch,retryMs);
  };
  qq.on('error',()=>retry(null,null));qq.on('close',retry);
}
timer=setTimeout(launch,700);
