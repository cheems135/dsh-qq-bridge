import test from 'node:test';
import assert from 'node:assert/strict';
import {biliObservation,robotBiliTracking,accountBiliTracking} from '../bilibili-tracking.js';
import {renderBiliTracking} from '../ui/bilibili-tracking.js';
const BV='BV1xx411c7mD';
test('coverage ignores missing frame timestamps and never asserts a full watch',()=>{
 assert.equal(biliObservation({frames:[{at:null}]}).substantive,false);
 const r=biliObservation({frames:[{at:100}],audioDecoded:true,audio:{start:95,end:100},observed:{complete:true}});
 assert.equal(r.complete,false);assert.deepEqual(r.audioRanges,[{start:95,end:100}]);
});
test('robot tracking isolates known account actions, labels legacy receipts and removes duplicate legacy events',()=>{
 const row={id:'1',kind:'like',bvid:BV,uid:'42',on:true,at:1000};
 const r=robotBiliTracking({activity:[row,{...row,id:'2',uid:'other'}]},{kind:'like',uid:'42',legacy:[{...row,id:'old',uid:'',at:1010},{...row,id:'older',uid:'',at:1e6}]});
 assert.equal(r.total,2);assert.equal(r.items[0].legacyAccount,true);assert(!r.items.some(r=>r.uid==='other'));
});
test('platform watch tracking forwards cursors and distinguishes platform progress from comprehension',async()=>{
 const calls=[];const r=await accountBiliTracking({uid:'42',cursor:{max:7,view_at:8,business:'archive',injected:'bad'},api:async(path,params)=>{calls.push({path,params});return {data:{list:[{history:{bvid:BV,oid:9},view_at:123,progress:-1}],cursor:{max:9}}};}});
 assert.equal(calls[0].params.injected,undefined);assert.equal(calls[0].params.max,7);assert.equal(r.hasMore,true);assert.equal(r.items[0].actor,'account');assert.match(renderBiliTracking(r),/不代表模型理解了全部内容/);
});
test('favorites validate folder ownership and support numeric pagination; failures are never rendered as empty',async()=>{
 const api=async p=>p.includes('list-all')?{data:{list:[{id:7,title:'saved'}]}}:{data:{medias:[{bvid:BV,title:'v'}],has_more:1}};
 const r=await accountBiliTracking({api,uid:'42',kind:'favorite'});assert.equal(r.folderId,'7');assert.equal(r.hasMore,true);
 await assert.rejects(accountBiliTracking({api,uid:'42',kind:'favorite',folderId:'8'}),/不属于/);
 await assert.rejects(accountBiliTracking({api:async()=>({data:{}}),uid:'42',kind:'watch'}),/格式无效/);
});
test('recent like/coin arrays are readable without claiming full history or triggering a write',async()=>{
 for(const kind of ['like','coin']){const r=await accountBiliTracking({uid:'42',kind,api:async(path,params)=>{assert.equal(path,'/x/space/'+kind+'/video');assert.equal(params.vmid,'42');return {data:kind==='like'?{list:[{bvid:BV}]}:[{bvid:BV,coins:2}]};}});assert.equal(r.items.length,1);assert.equal(r.hasMore,false);assert.match(r.coverage,/不能保证/);}
});
test('tracking markup escapes comments and refuses untrusted links',()=>{
 const html=renderBiliTracking({kind:'comment',items:[{text:'<img src=x onerror=alert(1)>',title:'<script>x</script>',url:'javascript:alert(1)',status:'unknown',error:'<b>failure</b>'}]});
 assert(!html.includes('<img'));assert(!html.includes('<script'));assert(!html.includes('href='));assert.match(html,/结果待核对/);assert.match(html,/&lt;b&gt;/);
});
