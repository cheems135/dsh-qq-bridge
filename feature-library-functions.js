import {createHash} from 'node:crypto';
import {lstatSync,readFileSync} from 'node:fs';
import {join} from 'node:path';

// The workshop returns this function's source to the character. Keep it pure
// and self-contained so it also runs in the offline QuickJS runtime.
export function songListScores({title,artist,entries}){
  const fold=value=>String(value||'').normalize('NFKC').trim().toLowerCase();
  const wantedTitle=fold(title), wantedArtist=fold(artist);
  return entries.map(entry=>{
    const name=fold(entry.title), performer=fold(entry.artist);
    if(!name.includes(wantedTitle)||!performer.includes(wantedArtist))return null;
    return Number(!!wantedTitle&&name===wantedTitle)+Number(!!wantedArtist&&performer===wantedArtist);
  });
}

export const songLibraryFeatures={
  'song.list':{
    description:'歌曲库 list 查询与排序。输入 {title,artist,entries:[{kind,title,artist,quality}]}，kind 为 covers、sources 或 recent。每项返回一个有限数值，越大越靠前，null 隐藏。各列表分别保持同分项的原顺序。',
    run:songListScores,
    valid:(scores,input)=>Array.isArray(input?.entries)&&Array.isArray(scores)&&scores.length===input.entries.length&&scores.every(score=>score===null||Number.isFinite(score)),
  },
};

// Only public display fields reach editable code. Rebuild each list from its
// authorized host rows so sorting cannot manufacture records or overwrite them.
export async function querySongLibrary(groups,query,scoreBatch){
  const items=Object.entries(groups).flatMap(([kind,rows])=>rows.map(row=>({kind,row})));
  const short=value=>String(value??'').slice(0,96);
  const ranked=[];
  for(let start=0;start<items.length;start+=16){
    const batch=items.slice(start,start+16);
    const entries=batch.map(({kind,row})=>({kind,title:short(row.title),artist:short(row.artist),quality:short(row.quality)}));
    const scores=await scoreBatch({title:short(query.title),artist:short(query.artist),entries});
    for(const [index,score] of scores.entries())if(score!==null)ranked.push({...batch[index],score});
  }
  const lists={covers:[],sources:[],recent:[]};
  ranked.sort((a,b)=>b.score-a.score);
  for(const {kind,row} of ranked)lists[kind].push(row);
  return lists;
}
export function stickerGroupScores({group,entries}){
  return entries.map(entry=>entry.group===group?1:null);
}

const stickerFeature={
  description:'已选择发送某个分组的表情时，给本机启用且与公开预设相符的候选打分。输入 {group,entries:[{name,group,note}]}。每项返回有限数值或 null；优先从最高分中抽取，null 跳过。',
  run:stickerGroupScores,
  valid:(scores,input)=>Array.isArray(input?.entries)&&Array.isArray(scores)&&scores.length===input.entries.length&&scores.every(score=>score===null||Number.isFinite(score)),
};
export const libraryFeatures={...songLibraryFeatures,'sticker.pick':stickerFeature};

// A matching name alone is insufficient: a user may replace the local image.
// Only packaged labels and notes go to editable code. Chat-collected images,
// user notes and local paths never enter the ranker.
export function createPresetStickerPicker(directory){
  let presets;
  const fingerprints=new Map();
  function matches(preset,local){
    if(!local)return false;
    try{
      let known=fingerprints.get(preset.file);
      if(!known){
        const bytes=readFileSync(join(directory,preset.file));
        known={size:bytes.length,digest:createHash('sha256').update(bytes).digest('hex')};
        fingerprints.set(preset.file,known);
      }
      const stat=lstatSync(local);
      return stat.isFile()&&stat.size===known.size&&createHash('sha256').update(readFileSync(local)).digest('hex')===known.digest;
    }catch{return false;}
  }
  return async function pick(group,activeFile,scoreBatch){
    if(!presets){
      try{presets=JSON.parse(readFileSync(join(directory,'manifest.json'),'utf8'));}
      catch{return undefined;}
    }
    const sameGroup=presets.filter(p=>p.group===group);
    if(!sameGroup.length)return undefined;
    const candidates=sameGroup.filter(p=>matches(p,activeFile(p.name)));
    if(!candidates.length)return null;
    const entries=candidates.map(p=>({name:p.name,group:p.group,note:p.note||''}));
    const scores=await scoreBatch({group,entries});
    const eligible=candidates.map((p,i)=>({p,score:scores[i]})).filter(row=>row.score!==null);
    if(!eligible.length)return null;
    const best=Math.max(...eligible.map(row=>row.score));
    const tied=eligible.filter(row=>row.score===best);
    const chosen=tied[Math.floor(Math.random()*tied.length)].p;
    const local=activeFile(chosen.name);
    return matches(chosen,local)?{name:chosen.name,file:join(directory,chosen.file)}:null;
  };
}
