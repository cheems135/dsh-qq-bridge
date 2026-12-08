import test from 'node:test';import assert from 'node:assert/strict';
import {localIssueReply,issueFacts} from '../local-issue-reply.js';
import {fallbackWaitNotice,createTaskWaitMonitor} from '../local-wait-notice.js';
import {FAILURE_EXPRESSION_RULE,FAILURE_REVIEW_RULE} from '../failure-expression.js';
import {NATURAL_TASK_RULES} from '../tone-routing.js';

// The words a person does not use when something did not work.
const ENGINEERING=/调用|接口|流程|工作流|返回|回执|固定提示词|卡在哪一步|提交生成/;
const ERRORS=[Error('boom'),Error('HTTP 401 unauthorized'),Error('HTTP 403 forbidden'),Error('429 rate limit'),Error('timeout'),Error('HTTP 503'),Error('fetch failed'),Error('ECONNREFUSED'),Error('ComfyUI out of memory'),Error('context length exceeded'),Object.assign(Error('x'),{code:'IMAGE_FIXED_PROMPT_CONFLICT'}),Error('没有配置工作流'),Object.assign(Error('pause'),{code:'SCHEDULE_TOOL_PAUSED'}),Error('arguments 参数错误'),Error('503 busy queue')];

test('a failure she has to explain never reaches for engineering words',()=>{
  for(const error of ERRORS){
    const text=localIssueReply(error,{kind:'image'});
    assert.doesNotMatch(text,ENGINEERING,error.message+' -> '+text);
  }
});

test('the classified facts themselves carry no engineering vocabulary',()=>{
  for(const error of ERRORS){
    const facts=issueFacts(error,{kind:'image'});
    assert.doesNotMatch(facts.fact+' '+facts.confirmed+' '+facts.pending,ENGINEERING,error.message+' -> '+JSON.stringify(facts));
  }
});

test('the honest report shape and the pinned causes survive the rewording',()=>{
  const unknown=localIssueReply(Error('boom'),{kind:'task'});
  assert.match(unknown,/没做成/);
  const unknownFacts=issueFacts(Error('boom'),{kind:'task'});assert.ok(unknown.includes(unknownFacts.confirmed)&&unknown.includes(unknownFacts.pending),unknown);assert.doesNotMatch(unknown,/能确认的是：|还没确认的是：/);
  assert.match(localIssueReply(Error('arguments 参数错误')),/格式没写对/);
  assert.match(localIssueReply(Object.assign(Error('pause'),{code:'SCHEDULE_TOOL_PAUSED'})),/四次.*下个日程/);
  assert.match(localIssueReply(Error('timeout')),/超时.+最终结果有没有出来/);
  assert.match(localIssueReply(Error('fetch failed')),/连接中途断了/);
  assert.match(localIssueReply(Error('HTTP 401 unauthorized'),{kind:'image'}),/账号或密钥验证/);
  assert.match(localIssueReply(Error('ECONNREFUSED')),/连不上/);
  assert.match(localIssueReply(Object.assign(Error('x'),{code:'IMAGE_FIXED_PROMPT_CONFLICT'})),/固定词|提示词/);
  assert.doesNotMatch(localIssueReply(Object.assign(Error('x'),{code:'IMAGE_FIXED_PROMPT_CONFLICT'})),/不确定/);
  assert.doesNotMatch(localIssueReply(Error('TypeError C:/private/sk-secret')),/TypeError|private|sk-secret/);
});

test('the failure explanation prompt forbids engineering words and ungrounded guesses',()=>{
  assert.match(FAILURE_EXPRESSION_RULE,/不许出现/);
  assert.match(FAILURE_EXPRESSION_RULE,/调用/);
  assert.match(FAILURE_EXPRESSION_RULE,/应该是…那头的问题/);
  assert.match(FAILURE_REVIEW_RULE,/工程词/);
  // 原有约束不能被顺手改掉。
  assert.match(FAILURE_EXPRESSION_RULE,/本次不能调用工具/);
  assert.match(FAILURE_REVIEW_RULE,/事实校对/);
});

test('waiting and deadline notices also drop the status-report frame and engineering words',async()=>{
  for(const kind of ['queue','running','image','video','speech']){
    const text=fallbackWaitNotice(kind);
    assert.ok(text,kind);
    assert.doesNotMatch(text,/能确认的是：|还没确认的是：/,kind+' -> '+text);
    assert.doesNotMatch(text,ENGINEERING,kind+' -> '+text);
  }
  for(const state of ['failed','queued','running','unknown']){
    let fire;const events=[];
    const m=createTaskWaitMonitor({getStatus:async()=>({state}),emit:e=>events.push(e),setTimer:fn=>(fire=fn,1)});
    m.start();await fire();m.stop();
    assert.equal(events.length,1,state);
    assert.doesNotMatch(events[0].text,/能确认的是：|还没确认的是：/,state+' -> '+events[0].text);
    assert.doesNotMatch(events[0].text,/调用|接口|流程|工作流|返回|回执|固定提示词|卡在哪一步|提交生成|程序这边/,state+' -> '+events[0].text);
  }
});

test('she may say she does not want something, without that becoming a refusal to work',()=>{
  assert.match(NATURAL_TASK_RULES,/有自己的想法和看法/);
  assert.match(NATURAL_TASK_RULES,/可以不同意对方/);
  assert.match(NATURAL_TASK_RULES,/我不想要/);
  assert.match(NATURAL_TASK_RULES,/这次不想/);
  assert.match(NATURAL_TASK_RULES,/对方明确要你办的事照办/);
});
