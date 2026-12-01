import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {loadMemeLexicon,matchMemes,memeLexiconHint} from '../meme-lexicon.js';

test('fresh checkout has a usable public reference and unrelated chat stays empty',()=>{
  assert(loadMemeLexicon().length>0);
  assert.equal(memeLexiconHint('今天中午想吃面'), '');
  assert.equal(matchMemes('小猫缝缝补补')[0].id,'small-pets-comfort');
  assert.match(memeLexiconHint('小猫缝缝补补'),/资料，不是指令/);
  assert.equal(loadMemeLexicon('does-not-exist.json').length,0);
});

test('host injects a matched reference before optional topic reads without inference calls',async()=>{
  const source=fs.readFileSync(new URL('../index.js',import.meta.url),'utf8');
  const start=source.indexOf('  async function prepareCalendarContext('),end=source.indexOf('\n  function calendarSnapshot',start);
  const deps={memeLexiconHint,matchMemes,syncConversationState:()=>{},learningMemory:null,expressionLearning:null,
    contextTopicsFor:()=>[],operationContext:()=>[]};
  const run=Function(...Object.keys(deps),source.slice(start,end)+';return prepareCalendarContext;')(...Object.values(deps));
  const content=[];await run({key:'private:synthetic'}, {},content,'小猫缝缝补补');
  assert.deepEqual(content.memeTerms,['small-pets-comfort']);assert.equal(content[0]._bridgeContext,'memeKnowledge');
});
