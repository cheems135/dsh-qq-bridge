import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {appendDialogueAttention,DIALOGUE_TURN_RULE} from '../dialogue-only.js';
import {localSharedContext} from '../local-chat-context.js';
import {createPromptBudget,BUDGET_MARKER} from '../prompt-budget.js';

test('turn-local attention is bounded and idempotent, with no rewriting of the actual message',()=>{
 const user={type:'text',text:'我去读书，等我自己回来。'},parts=[user];parts.userParts=new Set([user]);
 assert(appendDialogueAttention(parts,{kind:'private'}));assert.equal(appendDialogueAttention(parts,{kind:'private'}),false);
 assert.equal(parts[0],user);assert.equal(parts[1].text,DIALOGUE_TURN_RULE);assert(DIALOGUE_TURN_RULE.length<=250);
 for(const opts of [{kind:'group'},{kind:'private',payload:{_sleepReview:true}},{kind:'private',payload:{_bridgeApiTaskDone:true}},{kind:'private',payload:{_bridgePoke:true}}]){
  const content=[];assert.equal(appendDialogueAttention(content,opts),false);assert.equal(content.length,0);
 }
});

test('actual API turn splitting and local packing carry the same rule without treating it as the user words',()=>{
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');const start=source.indexOf('  function takeTurnContext('),end=source.indexOf('  async function admit(',start);
 const take=Function('MAX_TURN_CONTEXT_CHARS',source.slice(start,end)+';return takeTurnContext;')(12000);
 const user={type:'text',text:'今天挺开心。'},content=[user];content.userParts=new Set([user]);appendDialogueAttention(content,{kind:'private'});
 assert.equal(take(content,true),DIALOGUE_TURN_RULE);assert.deepEqual([...content],[user]);
 const shared=[];appendDialogueAttention(shared,{kind:'private'});const local=localSharedContext(shared);
 assert.equal(local.messages.length,1);assert.equal(local.messages[0].content,DIALOGUE_TURN_RULE);assert.equal(local.messages[0]._localContextKind,'instruction');
 assert.equal(local.budget.requiredChars,DIALOGUE_TURN_RULE.length);
 assert.match(source,/appendDialogueAttention\(shared,\{kind:chat.kind,payload\}\)/);assert.match(source,/appendDialogueAttention\(content,\{kind:chat.kind,payload\}\)/);
});

test('fallback host pruning removes old attention with transient context and retains real user text',()=>{
 const budget=createPromptBudget(),messages=[];
 for(let i=0;i<6;i++){
  const user={type:'text',text:'原消息 '+i},parts=[user];parts.userParts=new Set([user]);appendDialogueAttention(parts,{kind:'private'});budget.pack(parts,{protectedParts:new Set([user])});
  messages.push({role:'user',content:parts},{role:'assistant',content:'已回复 '+i});
 }
 const result=budget.request({system:BUDGET_MARKER,messages});assert(result.changed);
 const text=JSON.stringify(result.messages);assert.equal(text.split(DIALOGUE_TURN_RULE).length-1,2);
 for(let i=0;i<6;i++)assert(text.includes('原消息 '+i));
});
