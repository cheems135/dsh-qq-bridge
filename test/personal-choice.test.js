import test from 'node:test';
import assert from 'node:assert/strict';
import {dialogueReceiptHint} from '../api-conversation-context.js';
import {choiceMode} from '../personal-choice.js';
import {mediaPreviewNeeded} from '../background-cost-policy.js';

const at=Date.parse('2026-11-22T17:00:00+08:00');
const scope={key:'private:31',accountId:'a',personaId:'p',at};
const sent=(text,time,extra={})=>({chat:scope.key,accountId:'a',personaId:'p',dir:'out',delivery:'sent',text,time,...extra});
const received=(userText,time,extra={})=>({...sent(userText,time),dir:'in',userText,...extra});
const hint=(rows,words,extra={})=>dialogueReceiptHint(rows,{...scope,words,...extra});

test('she can make the offered decision without treating a vague assent as a media request',()=>{
 const offer=sent('今晚想看木刻还是油画？',at-1000,{messageId:'offer'});
 assert.match(hint([offer],'都行'),/木刻还是油画/);
 assert.match(hint([offer],'你来定吧'),/木刻还是油画/);
 assert.doesNotMatch(hint([offer],'你来定吧'),/选一个|拿主意|具体落点/);
 assert.equal(hint([],'你来定吧'),'');
 assert.equal(hint([offer],'都行',{at:at+21*60000}),'');
 assert.equal(hint([offer,received('我先回个电话',at-500)],'都行'),'');
 assert.equal(hint([offer],'都行',{replyId:'missing'}),'');
 assert.equal(mediaPreviewNeeded('都行',[{role:'assistant',text:'要听歌还是看画？'}]),false);
 assert.equal(hint([offer],'“你来定吧”用英语怎么说？'),'');
 assert.equal(hint([offer],'不用替我做决定，我自己挑。'),'');
 assert.equal(hint([offer],'都行',{companion:false}),'');
});

test('a personal opinion can survive a change of topic and a day offline, without adopting the other person’s tastes',()=>{
 const yesterday=at-86400000;
 const rows=[received('爵士还是摇滚？',yesterday),sent('我更喜欢爵士，鼓点有意思。',yesterday+1000),
   received('我最喜欢摇滚，尤其是现场。',yesterday+2000),sent('你上回讲过那个乐队。',yesterday+3000)];
 assert.match(hint(rows,'我爱摇滚，你也一样吧？'),/你当时说过.*我更喜欢爵士/);
 assert.doesNotMatch(hint(rows,'我爱摇滚，你也一样吧？'),/最喜欢摇滚/);
 assert.equal(hint(rows,'今天在车站遇见一只猫。'),'');
 assert.doesNotMatch(hint(rows,'你更喜欢木刻还是油画？'),/你当时说过/);
 rows.push(received('最近爵士还是摇滚？',at-60000),sent('我最近改听摇滚了。',at-50000));
 assert.match(hint(rows,'你还喜欢爵士吗？'),/你当时说过.*改听摇滚/);
 assert.doesNotMatch(hint(rows,'你还喜欢爵士吗？'),/鼓点有意思/);
});

test('private choices respect retention floors, memory switches, retractions, identity and speaker boundaries',()=>{
 const text='我更喜欢木刻。',query='你还喜欢木刻吗？';
 const older=sent(text,at-60000);
 for(const extra of [{accountId:'b'},{personaId:'q'},{key:'private:32'},{key:'group:31'},{floor:older.time},{remember:false}])
   assert.doesNotMatch(hint([older],query,extra),/你当时说过/);
 for(const row of [received(text,at-1000),{...older,retracted:true},{...older,delivery:'queued'},
   sent('她说“我更喜欢木刻”。',at-1000),sent('我更喜欢木刻吗？',at-1000)])
   assert.doesNotMatch(hint([row],query),/你当时说过/);
 assert.equal(choiceMode('我室友说你喜欢木刻'),'');
});

test('an old question cannot lend its subject to an unrelated answer',()=>{
 const yesterday=at-86400000;
 const rows=[received('爵士还是摇滚？',yesterday),sent('我更喜欢烤地瓜。',yesterday+1000)];
 assert.doesNotMatch(hint(rows,'你还喜欢爵士吗？'),/你当时说过/);
 assert.match(hint(rows,'你还喜欢烤地瓜吗？'),/你当时说过.*烤地瓜/);
 const older=[received('爵士还是摇滚？',yesterday-60000),sent('我选摇滚。',yesterday-59000),...rows];
 assert.match(hint(older,'你还喜欢爵士吗？'),/你当时说过.*我选摇滚/);
 const opinion=sent('我偏爱爵士。',yesterday+1000);
 assert.doesNotMatch(hint([opinion],'你还偏爱咖啡吗？'),/你当时说过/);
 assert.doesNotMatch(hint([received('你偏爱爵士还是摇滚？',yesterday),opinion],'你还偏爱咖啡吗？'),/你当时说过/);
});

test('an indirect reminder uses the choices in the question she actually answered',()=>{
 const yesterday=at-86400000;
 for(const separator of ['？','，']){
   const rows=[received('今天喝咖啡还是红茶'+separator+'放爵士还是摇滚？',yesterday),sent('我选爵士。',yesterday+1000)];
   assert.doesNotMatch(hint(rows,'你还喜欢红茶吗？'),/你当时说过/);
   assert.match(hint(rows,'你还喜欢摇滚吗？'),/你当时说过.*我选爵士/);
 }
 const rows=[received('想听爵士，还是摇滚？',yesterday),sent('我最近改听摇滚了。',yesterday+1000)];
 assert.match(hint(rows,'你还喜欢爵士吗？'),/你当时说过.*改听摇滚/);
});

test('an ordinal choice carries the original question and stays private',()=>{
 const yesterday=at-86400000;
 const makeRows=question=>[received(question,yesterday),sent('我选后者。',yesterday+1000)];
 const rows=makeRows('想听爵士，还是摇滚？我把水壶放桌上了。');
 assert.match(hint(rows,'你还喜欢爵士吗？'),/对方当时问.*想听爵士，还是摇滚.*\n你当时说过.*我选后者/);
 assert.doesNotMatch(hint(rows,'你还喜欢爵士吗？'),/水壶/);
 for(const question of ['爵士还是摇滚？咖啡还是红茶？','验证码 123456，爵士还是摇滚？'])
   assert.doesNotMatch(hint(makeRows(question),'你还喜欢爵士吗？'),/对方当时问|你当时说过/);
 assert.doesNotMatch(hint(makeRows('我还是不想出门。'),'你还喜欢出门吗？'),/对方当时问|你当时说过/);
 for(const scope of [{key:'private:32'},{accountId:'b'},{personaId:'q'},{remember:false}])
   assert.doesNotMatch(hint(rows,'你还喜欢爵士吗？',scope),/对方当时问|你当时说过/);
});

test('a delegated choice uses the original preference to favor an available option',()=>{
 const yesterday=at-86400000;
 const rows=[received('爵士还是摇滚？',yesterday),sent('我更喜欢爵士，鼓点有意思。',yesterday+1000),
   received('我最喜欢摇滚，尤其是现场。',yesterday+2000)];
 for(const request of ['今晚放爵士还是摇滚，你说了算。','今晚放爵士还是摇滚，你来定吧。']){
   const result=hint(rows,request);
   assert.match(result,/优先选你喜欢的选项/);
   assert.match(result,/你当时说过 "我更喜欢爵士，鼓点有意思。"/);
   assert.ok(result.includes(new Date(yesterday+1000).toISOString()));
   assert.doesNotMatch(result,/我最喜欢摇滚/);
   assert.doesNotMatch(hint(rows,request,{remember:false}),/优先选|你当时说过/);
 }
 assert.equal(hint(rows,'今晚放流行还是古典，你说了算。'),'');
 assert.equal(hint(rows,'不用你说了算，我自己挑爵士。'),'');
});

test('a choice based on recorded dislikes or speech habits keeps the actual wording',()=>{
 for(const [original,request] of [
   ['我讨厌摇滚。','放爵士还是摇滚，你来定吧。'],
   ['我习惯叫你小满。','叫我小满还是小冬，你来定吧。']
 ]){
   const result=hint([sent(original,at-1000)],request);
   assert.match(result,/避开你明确不喜欢的选项/);
   assert.match(result,/沿用适合本轮的说话习惯/);
   assert.ok(result.includes(JSON.stringify(original)));
 }
});
