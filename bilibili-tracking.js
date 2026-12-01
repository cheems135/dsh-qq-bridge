import {randomUUID} from 'node:crypto';

export const BILI_TRACK_KINDS=['watch','comment','like','favorite','coin'];
const videoUrl=bvid=>/^BV[\w]{10}$/.test(bvid||'')?'https://www.bilibili.com/video/'+bvid:'';

// Playback progress and model observation are different facts. Never infer
// complete understanding from the player ending or from having all subtitles.
export function biliObservation(sample={}){
 const times=(sample.frames||[]).filter(f=>f.at!==null&&f.at!==undefined).map(f=>Number(f.at)).filter(t=>Number.isFinite(t)&&t>=0);
 const audio=sample.audioDecoded&&sample.audio?sample.audio:null;
 const ranges=audio&&Number.isFinite(Number(audio.start))&&Number(audio.end)>Number(audio.start)?[{start:Number(audio.start),end:Number(audio.end)}]:[];
 const substantive=times.length>0||ranges.length>0;
 return {substantive,complete:false,frameTimes:times,audioRanges:ranges,mode:sample.observationMode||'sampled',
  coverage:substantive?String(sample.coverage||'已取得视频片段')+'；仅理解列出的画面与音轨片段，不代表完整看完':'未取得实际视听片段'};
}

export function appendBiliActivity(state,row,now=Date.now()){
 state.activity||=[];
 const record={id:randomUUID(),at:now,actor:'robot',...row};
 state.activity.push(record);state.activity=state.activity.slice(-2000);
 return record;
}

export function robotBiliTracking(state,{kind='watch',uid='',page=1,legacy=[]}={}){
 const rows=kind==='watch'?(state.history||[]).map(h=>({...h,kind:'watch',actor:'robot',status:h.substantive?'observed':h.complete===false?'unobserved':'legacy',url:videoUrl(h.bvid)})):
  kind==='comment'?(state.drafts||[]).filter(d=>d.status!=='draft').map(d=>({id:d.id,kind:'comment',actor:'robot',uid:d.authorUid||'',at:d.submittedAt||d.at,bvid:d.bvid,title:d.title,text:d.text,rpid:d.rpid,status:d.status==='sent'?'accepted':d.status,error:d.error,url:videoUrl(d.bvid)})):
  [...(state.activity||[]),...legacy.filter(old=>!(state.activity||[]).some(r=>r.kind===old.kind&&r.bvid===old.bvid&&r.on===old.on&&Math.abs(r.at-old.at)<30000))].filter(r=>r.kind===kind);
 const unique=[...new Map(rows.filter(r=>!r.uid||r.uid===uid).map(r=>[r.id,{...r,url:videoUrl(r.bvid),legacyAccount:!r.uid}])).values()].sort((a,b)=>b.at-a.at);
 const start=(page-1)*20;
 return {ok:true,kind,source:'robot',items:unique.slice(start,start+20),page,total:unique.length,hasMore:start+20<unique.length,
  coverage:kind==='watch'?'机器人实际读取记录；逐条显示观察片段及账号历史同步结果。':kind==='coin'?'显示有实际回执的机器人投币记录；账号的其他投币可切换到账号平台记录。':'机器人调用留下的记录；接口已接受不等于公开可见。'};
}

export async function accountBiliTracking({api,uid,kind='watch',page=1,folderId='',cursor={}}){
 let result,items=[],hasMore=false,nextCursor=null,folders=[];
 if(kind==='watch'){
  result=await api('/x/web-interface/history/cursor',{ps:20,...Object.fromEntries(['max','view_at','business'].filter(k=>cursor[k]!==undefined).map(k=>[k,cursor[k]]))});
  if(!Array.isArray(result.data?.list))throw Error('观看历史返回格式无效');
  items=result.data.list.map(r=>({id:String(r.history?.oid||r.history?.bvid||''),bvid:r.history?.bvid,title:r.title,at:Number(r.view_at)*1000,progress:r.progress,duration:r.duration,status:'verified'}));
  nextCursor=result.data.cursor||null;hasMore=!!items.length&&!!nextCursor?.max;
 }else if(kind==='like'||kind==='coin'){
  result=await api('/x/space/'+kind+'/video',{vmid:uid,pn:page,ps:20});
  const rows=Array.isArray(result.data)?result.data:result.data?.list;
  if(!Array.isArray(rows))throw Error('平台未返回可读取的'+(kind==='like'?'点赞':'投币')+'列表');
  items=rows.map(r=>({id:String(r.aid||r.bvid),bvid:r.bvid,title:r.title,at:Number(r.time||r.like_time||0)*1000,coins:r.coins,status:'verified'}));
  // These endpoints expose a recent list, not a complete pageable archive.
 }else if(kind==='favorite'){
  result=await api('/x/v3/fav/folder/created/list-all',{up_mid:uid});
  if(result.data?.list!=null&&!Array.isArray(result.data.list))throw Error('收藏夹返回格式无效');
  folders=(result.data?.list||[]).map(f=>({id:String(f.id||f.fid),title:f.title,count:f.media_count}));
  if(!folderId)folderId=folders[0]?.id||'';
  if(folderId&&!folders.some(f=>f.id===String(folderId)))throw Error('所选收藏夹不属于当前账号');
  if(folderId){result=await api('/x/v3/fav/resource/list',{media_id:folderId,pn:page,ps:20});
   if(result.data?.medias!=null&&!Array.isArray(result.data.medias))throw Error('收藏视频返回格式无效');
   items=(result.data?.medias||[]).map(r=>({id:String(r.id||r.bvid),bvid:r.bvid,title:r.title,at:Number(r.fav_time||0)*1000,status:'verified'}));hasMore=result.data.has_more===true||result.data.has_more===1;}
 }else throw Error('该记录类型不支持账号列表查询');
 return {ok:true,kind,source:'account',items:items.map(r=>({...r,actor:'account',url:videoUrl(r.bvid)})),page,hasMore,nextCursor,folders,folderId,
  coverage:kind==='like'||kind==='coin'?'平台返回的近期记录；接口未提供完整历史分页，不能保证覆盖全部旧记录。':'账号平台记录可能包含本人操作，不能全部归因于机器人。'};
}
