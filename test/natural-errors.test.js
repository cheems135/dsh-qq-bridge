import test from 'node:test';import assert from 'node:assert/strict';import {localIssueReply,issueFacts} from '../local-issue-reply.js';
test('fallback facts stay short without forced persona catchphrases, technical leaks, fake success or extra model calls',()=>{
 const error=Error('TypeError C:/private/sk-secret');const first=localIssueReply(error,{style:'playful',scope:'test'}),second=localIssueReply(error,{style:'playful',scope:'test'});
 assert.equal(first,second);assert.doesNotMatch(first,/调用记录|这次未能完成|啧|唔/);assert.match(first,/没做成/);assert.doesNotMatch(first,/TypeError|private|sk-secret|[（(]|已完成|已经发出/);
 assert.match(localIssueReply(Error('arguments 参数错误')),/格式没写对/);
 assert.match(localIssueReply(Object.assign(Error('pause'),{code:'SCHEDULE_TOOL_PAUSED'})),/四次.*下个日程/);
});
test('a failure is classified into confirmed and unverified facts, and one conversation never repeats the same sentence',()=>{
 const facts=issueFacts(Object.assign(Error('HTTP 401 unauthorized'),{code:'E401'}),{kind:'image'});
 assert.equal(facts.category,'auth');
 assert.equal(facts.subject,'这张图');
 assert.match(facts.fact,/账号或密钥验证/);
 assert.ok(facts.confirmed&&facts.pending&&facts.confirmed!==facts.pending);
 assert.doesNotMatch(JSON.stringify(facts),/401|unauthorized/);
 const first=localIssueReply(Error('HTTP 401 unauthorized'),{kind:'image'});
 const second=localIssueReply(Error('HTTP 401 unauthorized'),{kind:'image',recent:[first]});
 assert.notEqual(first,second);
 assert.match(second,/账号或密钥验证/);
 assert.match(second,/这次到底有没有真的生成出结果/);assert.doesNotMatch(second,/能确认的是：|还没确认的是：/);
});
test('unknown completion does not encourage blind retry and API errors preserve their actual reason',()=>{
 assert.match(localIssueReply(Error('timeout')),/超时.+最终结果有没有出来/);assert.doesNotMatch(localIssueReply(Error('timeout')),/能确认的是：|还没确认的是：/);
 assert.match(localIssueReply(Error('fetch failed')),/连接中途断了/);
 const reply=localIssueReply(Error('401 unauthorized'),{backend:'api'});assert.match(reply,/账号或密钥验证/);assert.doesNotMatch(reply,/本地窗口|ECONN|401/);
});
