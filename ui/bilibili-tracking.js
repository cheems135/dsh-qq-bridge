const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const labels={watch:'观看历史',comment:'发表的评论',like:'点赞',favorite:'收藏',coin:'投币'};
export function biliTrackingMarkup(){return '<section class="card" id="biliTracking"><h2>行为追踪</h2><p class="muted">查看她实际读过什么、发表过什么，以及互动回执。</p><div class="btnrow"><label>记录来源 <select id="biliTrackSource"><option value="robot">机器人记录</option><option value="account">账号平台记录</option></select></label><label>类型 <select id="biliTrackKind">'+Object.entries(labels).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('')+'</select></label><button type="button" id="biliTrackRefresh">刷新追踪</button></div><div id="biliTrackFolders"></div><p id="biliTrackStatus" role="status" class="muted"></p><div id="biliTrackRows"></div><button type="button" id="biliTrackMore" hidden>下一页</button></section>';}
export function renderBiliTracking(result){
 const status={unobserved:'未取得视听片段',browser:'浏览器负责同步，尚未核对',observed:'已读取片段',legacy:'旧读取记录',verified:'平台已核对',accepted:'接口已接受',sending:'提交中',unknown:'结果待核对',failed:'失败'};
 return (result.items||[]).map(r=>'<article class="card"><div class="section-heading"><b>'+escape(r.title||r.bvid||labels[result.kind])+'</b><span class="tag">'+escape(status[r.status]||r.status||'有记录')+'</span></div>'+
  '<p class="muted">'+(r.at?escape(new Date(r.at).toLocaleString()):'平台未提供操作时间')+(r.actor==='account'?' · 账号记录，操作者未确认':' · 机器人')+(r.legacyAccount?' · 旧记录未记载 B站账号':'')+'</p>'+
  (r.on===false?'<p>已请求取消这次互动</p>':'')+
  (r.coins!==undefined?'<p>投币数量：'+escape(r.coins)+'</p>':'')+
  (r.backend?'<p class="muted">读取通道：'+escape(({'bilibili-api':'内置 API 与视听模块','authenticated-browser-fallback':'同账号浏览器备用通道','guest-browser-fallback':'未登录的浏览器'})[r.backend]||r.backend)+'</p>':'')+
  (r.text?'<p style="white-space:pre-wrap">'+escape(r.text)+'</p>':'')+
  (r.coverage?'<p>'+escape(r.coverage)+'</p>':'')+
  (r.frameTimes?.length?'<p class="muted">已观察画面：'+r.frameTimes.map(t=>escape(Number(t).toFixed(1))+' 秒').join('、')+'</p>':'')+
  (r.audioRanges?.length?'<p class="muted">已听取音轨：'+r.audioRanges.map(a=>escape(a.start)+'–'+escape(a.end)+' 秒').join('、')+'</p>':'')+
  (r.historySync?'<p class="muted">账号历史：'+escape(({browser:'浏览器负责同步，尚未核对',accepted:'已提交实际播放进度',verified:'已读回核对',failed:'同步失败',unknown:'同步结果待核对',guest:'未登录，只有本地记录',skipped:'未产生新的播放进度'})[r.historySync.status]||r.historySync.status)+(r.historySync.error?' · '+escape(r.historySync.error):'')+'</p>':'')+
  (r.error?'<p role="alert">'+escape(r.error)+'</p>':'')+
  (r.rpid?'<p class="muted">评论 ID：'+escape(r.rpid)+'</p>':'')+
  (r.progress!==undefined?'<p class="muted">平台播放进度：'+escape(r.progress===-1?'已播放到结尾':r.progress+' 秒')+'；不代表模型理解了全部内容</p>':'')+
  (/^https:\/\/www\.bilibili\.com\/video\/BV[\w]{10}$/.test(r.url||'')?'<a href="'+escape(r.url)+'" target="_blank" rel="noopener noreferrer">打开原视频 ↗</a>':'')+'</article>').join('')||'<p class="muted">这一类暂时没有可显示的记录。</p>';
}
