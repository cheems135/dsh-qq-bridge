import {statSync,readFileSync,writeFileSync,mkdirSync,existsSync,renameSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

export const AUDIO_DELIVERY_GUIDANCE='语音、翻唱和音频作品默认发QQ语音气泡，听一听不等于索要文件。仅对方明确要求音频文件、原件或下载保存时才选delivery="file"；发送失败先如实说明或修复，不擅自改发文件。';
export function requestedAudioDelivery(request='',delivery){
 const words=String(request).replace(/《[^》]*》|“[^”]*”|「[^」]*」/gu,'');
 const clauses=words.split(/[，,。；;！!?？\n]/u);
 let format=delivery==='file'&&!/(?:唱给我听|我想听|给我听听|让我听听|听一听)/u.test(words)?'file':'record';
 for(const clause of clauses){
   if(/(?:别|不要|不用|不必|不想|不需要)(?:给我|给|再|另外|特意|发|传|用|下载|保存|原始|音频|歌曲|成|以|的|形式|当作|当|作为|个)*(?:文件|原件|下载)|(?:文件|原件)(?:就)?(?:别|不用|不必)发|(?:发成|发个|只要|直接|只发)(?:QQ)?语音|(?:只|还是|直接)(?:想听|发语音|要语音|发气泡)/iu.test(clause))format='record';
   else if(/(?:发|传|给|要|用|存成|当作).{0,8}(?:文件|原件)|(?:文件|原件).{0,5}(?:发|传|给我)|(?:我要|我想|让我|方便|能|好)?下载(?:保存|下来|收藏)|(?:我要|我想|让我|方便)下载/u.test(clause))format='file';
 }
 return format;
}
export function audioDeliveryKind(file,{delivery}={}){
  return /\.(?:wav|mp3|flac|ogg|opus|m4a|aac|amr|silk)$/i.test(String(file))&&delivery!=='file'?'record':'file';
}
const mp3=bytes=>bytes.subarray(0,3).toString()==='ID3'||bytes[0]===255&&(bytes[1]&224)===224;
export async function prepareRecordFile(file,{outputDir,ffmpegPath,maxBytes=24*1024*1024,signal,run=promisify(execFile),format='mp3'}={}){
  signal?.throwIfAborted();
  const stat=statSync(file);if(!stat.isFile())throw Error('待发送语音不是音频文件');
  if(format==='silk')return prepareSilkRecord(file,{outputDir,ffmpegPath,maxBytes,signal,run});
  if(stat.size<=maxBytes&&!/\.(?:flac|m4a|aac)$/i.test(file))return file;
  if(!ffmpegPath||!outputDir)throw Object.assign(Error('语音较大，尚未配置音频转换工具；未发送，也没有改发文件'),{code:'VOICE_TRANSPORT_PREPARE_FAILED',submitted:false});
  const hash=createHash('sha256').update(readFileSync(file)).digest('hex');
  mkdirSync(outputDir,{recursive:true});const target=join(outputDir,hash+'-qq.mp3'),temp=join(outputDir,hash+'-'+randomUUID()+'.partial.mp3');
  const valid=path=>{try{const stat=statSync(path);return stat.size>128&&stat.size<=maxBytes&&mp3(readFileSync(path));}catch{return false;}};
  if(valid(target))return target;
  try{
    await run(ffmpegPath,['-nostdin','-v','error','-y','-i',file,'-map','0:a:0','-vn','-c:a','libmp3lame','-b:a','128k','-f','mp3',temp],{windowsHide:true,timeout:180000,maxBuffer:512*1024,signal});
    signal?.throwIfAborted();
    if(!valid(temp))throw Error('转换结果不是符合语音大小要求的MP3');
    renameSync(temp,target);return target;
  }catch(error){throw Object.assign(Error('语音传送准备失败，原始音频已保留，未改发文件：'+String(error.message||error).slice(0,180)),{code:'VOICE_TRANSPORT_PREPARE_FAILED',submitted:false});}
  finally{if(existsSync(temp))try{unlinkSync(temp);}catch{}}
}

// Prepare the wire format in the plugin. Some bridge distributions can read
// SILK but ship no native encoder; a valid MP3 alone is not a sendable record.
async function prepareSilkRecord(file,{outputDir,ffmpegPath,maxBytes,signal,run}){
  const {encode,isSilk,getDuration}=await import('./vendor/silk-wasm/index.mjs');
  const original=readFileSync(file);
  const valid=bytes=>{try{return bytes.length>10&&bytes.length<=maxBytes&&isSilk(bytes)&&getDuration(bytes)>0;}catch{return false;}};
  if(valid(original))return file;
  if(!ffmpegPath||!outputDir)throw Object.assign(Error('缺少语音编码所需的 FFmpeg，尚未提交 QQ，也没有改发文件'),{code:'VOICE_TRANSPORT_PREPARE_FAILED',submitted:false});
  const hash=createHash('sha256').update(original).digest('hex');
  mkdirSync(outputDir,{recursive:true});
  const target=join(outputDir,hash+'-qq-v1.silk'),scratch=join(outputDir,hash+'-'+randomUUID());
  const pcm=scratch+'.pcm',temp=scratch+'.partial.silk';
  if(existsSync(target)&&valid(readFileSync(target)))return target;
  try{
    await run(ffmpegPath,['-nostdin','-v','error','-y','-i',file,'-map','0:a:0','-vn','-ac','1','-ar','24000','-f','s16le',pcm],{windowsHide:true,timeout:180000,maxBuffer:512*1024,signal});
    signal?.throwIfAborted();
    const input=readFileSync(pcm);
    if(!input.length||input.length%2)throw Error('解码结果不是完整 PCM 音频');
    const encoded=await encode(input,24000),bytes=Buffer.from(encoded.data);
    signal?.throwIfAborted();
    if(!valid(bytes)||Math.abs(getDuration(bytes)-input.length/48)>100)throw Error('SILK 编码结果或时长核验失败');
    writeFileSync(temp,bytes);renameSync(temp,target);return target;
  }catch(error){throw Object.assign(Error('语音编码失败，原始音频已保留，未改发文件：'+String(error.message||error).slice(0,180)),{code:'VOICE_TRANSPORT_PREPARE_FAILED',submitted:false});}
  finally{for(const path of [pcm,temp])if(existsSync(path))try{unlinkSync(path);}catch{}}
}
