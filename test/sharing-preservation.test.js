import test from 'node:test';
import assert from 'node:assert/strict';
import {imageShareReply,sharingKnownIssue} from '../sharing-dialogue.js';
import {socialShareReply,socialRewriteNeeded,scheduledMusicSilence,proactiveShareReply} from '../social-sharing.js';
const mustNotAsk=async()=>{throw Error('unexpected rewrite');};

test('natural image caption preserves original viewpoint, emoji, paragraphs and length with zero rewrite calls',async()=>{
 let calls=0;
 for(const original of ['想先给你看这一张🙂。','我反而喜欢这块留白。\n不想把它填满。','这个感觉我想留下。'.repeat(60)]){
  assert.equal(await imageShareReply(original,{evidence:{coverage:'本轮实际返回图片'},ask:async()=>{calls++;return '统一甜话';}}),original);
 }
 assert.equal(calls,0);
});

test('observed details may be retained, while a preference or future plan is not a claim about the current image',async()=>{
 const text='这张蓝色睡衣我想留下🙂。';
 assert.equal(await imageShareReply(text,{evidence:{imageDescription:'蓝色睡衣'},ask:mustNotAsk}),text);
 for(const original of ['我更喜欢蓝色。','下次想试试红色。','如果背景是海面会是什么样？'])assert.equal(await imageShareReply(original,{ask:mustNotAsk}),original);
});

test('title, plan and requested details are not visual observation; correction receives the original wording',async()=>{
 let calls=0;
 const original='蓝色睡衣的袖口花纹很漂亮。';
 const value=await imageShareReply(original,{request:'想要带袖口花纹',scene:{activity:'画袖口花纹'},evidence:{title:'袖口花纹',imageDescription:'蓝色睡衣'},ask:async(system,input)=>{
  calls++;const data=JSON.parse(input);assert.equal(data.candidate,original);assert.equal(data.issue,'unobserved-image-detail');assert.equal(data.evidence.imageDescription,'蓝色睡衣');
  assert.match(system,/scene是计划/);assert.match(system,/title只是题名/);return '蓝色睡衣的这个颜色，我想留下。';
 }});
 assert.equal(calls,1);assert.equal(value,'蓝色睡衣的这个颜色，我想留下。');
});

test('unknown explicit scene claims and unsupported details are not accepted as a correction or fallback',async()=>{
 for(const original of ['图里有一座火山。','袖口的花纹很细。','如果你喜欢，图里有一座火山。']){
  await assert.rejects(imageShareReply(original,{evidence:{imageDescription:'蓝色睡衣'},ask:async()=>original}),e=>e.code==='SHARE_CAPTION_REQUIRED');
  await assert.rejects(imageShareReply(original,{evidence:{imageDescription:'蓝色睡衣'}}),e=>e.code==='SHARE_CAPTION_REQUIRED');
 }
});

test('actual attempt count grounds a trial claim, but not a redraw claim or a title repeating the claim',async()=>{
 const text='我试了三次，这次想给你看看。';
 assert.equal(await imageShareReply(text,{evidence:{attempts:3},ask:mustNotAsk}),text);
 for(const evidence of [{attempts:2},{title:text},{strokes:3},{method:'准备试三次'},{method:'计划：我试了三次'}])await assert.rejects(imageShareReply(text,{evidence,ask:async()=>text}),e=>e.code==='SHARE_CAPTION_REQUIRED');
 await assert.rejects(imageShareReply('我重画了三遍。',{evidence:{attempts:3},ask:async()=> '我重画了三遍。'}),e=>e.code==='SHARE_CAPTION_REQUIRED');
});

test('partial coverage cannot become complete experience even under a technical request',async()=>{
 const text='我听完整首歌曲了。';
 await assert.rejects(socialShareReply(text,{request:'请详细分析',evidence:{experienced:true,partial:true,complete:true,coverage:'实际试听片段'},ask:async()=>text}),e=>e.code==='SHARING_STYLE_REQUIRED');
 assert.equal(await socialShareReply(text,{evidence:{experienced:true,complete:true,coverage:'完整试听'},ask:mustNotAsk}),text);
});

test('image-only and exact operator wording retain their original bypass contracts',async()=>{
 assert.equal(await imageShareReply('原配话',{request:'只发图片，不要配文',ask:mustNotAsk}),'');
 const literal='这是对方指定的原文🙂。';
 assert.equal(await imageShareReply(literal,{request:'配文原样发送',ask:mustNotAsk}),literal);
 assert.equal(await socialShareReply(literal,{request:'配文一字不改发送',ask:mustNotAsk}),literal);
});

test('technical vocabulary is not a defect and actual listening evidence preserves an individual assessment',async()=>{
 const facts={experienced:true,coverage:'实际试听片段与声学测量：96 BPM，44100 Hz'};
 const originals=['我偏爱96 BPM这种不着急的速度。','96 BPM，采样率44100 Hz，我听着很舒服。','它八个音全是往下滑的，一声都没往上爬。'];
 let calls=0;
 for(const text of originals){assert.equal(socialRewriteNeeded(text,{evidence:facts}),false);assert.equal(await socialShareReply(text,{evidence:facts,ask:async()=>{calls++;return '泛泛邀请';}}),text);}
 assert.equal(calls,0);
});

test('explicit request to omit parameters is honored without discarding the original emotional content',async()=>{
 const text='96 BPM这版很合我心意，我还想再试一种速度。';let data;
 const value=await socialShareReply(text,{request:'别讲参数，保留你的想法',ask:async(system,input)=>{data=JSON.parse(input);assert.match(system,/保留原稿观点/);return '这版很合我心意，我还想再试一种速度。';}});
 assert.equal(data.candidate,text);assert.equal(data.issue,'requested-plain-expression');assert.equal(value,'这版很合我心意，我还想再试一种速度。');
});

test('requested process and failure explanations are retained, but requests do not prove experience',async()=>{
 const text='工具返回：这次读取失败，尚未取得文件。';
 assert.equal(await socialShareReply(text,{request:'请解释错误信息',ask:mustNotAsk}),text);
 assert.equal(await imageShareReply(text,{request:'请解释这次故障细节',ask:mustNotAsk}),text);
 await assert.rejects(socialShareReply('工具回执：我试了三次。',{request:'请讲制作过程',ask:async()=> '工具回执：我试了三次。'}),e=>e.code==='SHARING_STYLE_REQUIRED');
 assert.equal(sharingKnownIssue('我试了三次。',{attempts:3}),'');
});

test('internal artifact payloads and local paths never pass merely because a technical explanation was requested',async()=>{
 for(const text of ['deliveryId=private-job','C:/private/artifact.wav','/root/private/file.png','authorization: secret'])await assert.rejects(socialShareReply(text,{request:'请解释错误信息',ask:async()=>text}),e=>e.code==='SHARING_STYLE_REQUIRED');
});

test('correction receives only allowlisted evidence and does not force generic polite prose',async()=>{
 let data;
 const text=await socialShareReply('工具回执：音频生成成功。',{evidence:{title:'片段',bytes:100,file:'/private/file.wav',token:'secret'},ask:async(system,input)=>{
  data=JSON.parse(input);assert.match(system,/技术兴趣/);assert(!system.includes('最多300字'));assert(!input.includes('/private/file.wav'));assert(!input.includes('secret'));return '我偏爱96 BPM这一版，不急着改。';
 }});
 assert.equal(data.candidate,'工具回执：音频生成成功。');assert.equal(data.discardedReport,false);assert.equal(text,'我偏爱96 BPM这一版，不急着改。');
});

test('music interests are not silenced by recent user speech or technical detail; explicit schedule reports still are',async()=>{
 const scene={activity:'听音乐'},text='刚才那首96 BPM的歌让我想到一个问题。';
 for(const active of [true,false])assert.equal(scheduledMusicSilence(text,{scene,kind:'listen',active}),false);
 assert.equal(scheduledMusicSilence('日程：听音乐已完成。',{scene,kind:'listen',active:true}),true);
 assert.equal(await proactiveShareReply(text,{scene,ask:mustNotAsk}),text);
 assert.equal(await proactiveShareReply('日程：听音乐已完成。',{scene,ask:mustNotAsk}),'[skip]');
 assert.equal(await proactiveShareReply('日程：听音乐已完成。',{scene,request:'把日程结果原样给我',ask:mustNotAsk}),'日程：听音乐已完成。');
});

test('proactive media marker survives a correction, but failed correction cannot leak a known bad draft',async()=>{
 const raw='工具回执：音频已返回。\n[语音:已有片段]';
 assert.equal(await proactiveShareReply(raw,{ask:async()=> '96 BPM这版我想留下。'}),'96 BPM这版我想留下。\n[语音:已有片段]');
 assert.equal(await proactiveShareReply(raw,{ask:async()=>{throw Error('offline');}}),'[skip]');
 const natural='96 BPM这版我想留下。\n[语音:已有片段]';assert.equal(await proactiveShareReply(natural,{ask:mustNotAsk}),natural);
});

test('cancellation with a custom reason propagates instead of becoming a silent skipped correction',async()=>{
 const c=new AbortController(),reason=Error('current turn changed');
 await assert.rejects(proactiveShareReply('工具回执：已生成。',{signal:c.signal,ask:async()=>{c.abort(reason);return 'late';}}),error=>error===reason);
});
