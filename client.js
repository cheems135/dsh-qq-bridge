/**
 * Client half: the settings page under 设置 → QQ 桥接.
 *
 * It deliberately renders the host-served management page in an iframe instead
 * of re-implementing it in React. Two consequences, both intended:
 *   - the UI is written once (console.html), so there is no second copy to drift;
 *   - a bug in that page can only blank its own frame, never the app shell.
 *
 * Loader contract copied from a working installed bundle: CommonJS factory,
 * `require("react")`, and `inject = ["slots"]`.
 */
window.__ModuleLoader__.load({
  id: 'dsh-im-bridge',
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    const React = require('react');
    const h = React.createElement;
    const inject = ['slots'];

    function Panel() {
      const [height, setHeight] = React.useState(760);
      const [attempt, setAttempt] = React.useState(0);
      const [page, setPage] = React.useState({state:'loading',error:''});
      const frame = React.useRef(null);

      React.useEffect(() => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12000);
        let active = true;
        setPage({state:'loading',error:''});
        (async () => {
          try {
            const response = await fetch('/im-bridge/console', {cache:'no-store',credentials:'same-origin',signal:controller.signal});
            if (!response.ok) throw Error('HTTP '+response.status);
            const html = await response.text();
            if (!response.headers.get('content-type')?.includes('text/html') || !/<html[\s>]/i.test(html)) throw Error('页面内容无效');
            if (active) setPage({state:'ready',error:''});
          } catch (error) {
            if (active) setPage({state:'error',error:controller.signal.aborted?'页面请求超时':String(error?.message||'连接失败')});
          } finally {clearTimeout(timer);}
        })();
        return () => {active=false;clearTimeout(timer);controller.abort();};
      }, [attempt]);

      React.useEffect(() => {
        const measure = () => {
          try {
            const viewport = window.visualViewport?.height || window.innerHeight || 900;
            const top = Math.max(0, frame.current?.getBoundingClientRect().top || 90);
            setHeight(Math.max(48, Math.floor(viewport - top - 16)));
          } catch {
            /* keep the default */
          }
        };
        measure();
        window.addEventListener('resize', measure);
        window.addEventListener('scroll', measure, true);
        window.visualViewport?.addEventListener('resize', measure);
        const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
        if (frame.current?.parentElement) observer?.observe(frame.current.parentElement);
        return () => {window.removeEventListener('resize', measure);window.removeEventListener('scroll', measure, true);window.visualViewport?.removeEventListener('resize', measure);observer?.disconnect();};
      }, [page.state]);

      return h('div', { style: { width: '100%', maxWidth: '100%', minWidth: 0 } }, [
        h(
          'div',
          { key: 'hint', style: { fontSize: 12, opacity: 0.6, marginBottom: 8 } },
          'QQ、人设、记忆与媒体管理 · 支持手机与电脑切换、数据线同步。',
        ),
        page.state !== 'ready' ? h('div', {key:'status',role:'status',style:{padding:24,border:'1px solid rgba(128,128,128,.3)',borderRadius:12}}, [
          h('strong',{key:'title'},page.state==='loading'?'正在加载 QQ 桥接…':'QQ 桥接页面暂时不可用'),
          h('p',{key:'detail'},page.state==='loading'?'正在检查页面服务。':'页面服务未正常响应（'+page.error+'）。这不等于 QQ 已退出，也不需要重新扫码。'),
          page.state==='error'?h('button',{key:'retry',type:'button',onClick:()=>setAttempt(value=>value+1)},'重新加载页面'):null,
        ]) : h('iframe', {
          key: 'frame-'+attempt,
          ref: frame,
          src: '/im-bridge/console',
          title: 'QQ 桥接 · 手机与电脑',
          style: {
            width: '100%',
            maxWidth: '100%',
            minWidth: 0,
            display: 'block',
            boxSizing: 'border-box',
            height,
            border: '1px solid rgba(128,128,128,.18)',
            borderRadius: 12,
            background: 'transparent',
          },
        }),
      ]);
    }

    function apply(ctx) {
      if (!ctx || !ctx.slots || typeof ctx.slots.inject !== 'function') return;
      ctx.slots.inject('settings.section', () =>
        ctx.slots.register(
          { name: 'settings.section', id: 'im-bridge', order: 600, label: () => 'QQ 桥接' },
          () => h(Panel),
        ),
      );
    }

    exports.apply = apply;
    exports.inject = inject;
    return module.exports;
  },
});
