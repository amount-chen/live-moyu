(() => {
  const P = MoyuEmoteProtocol, token = globalThis.__liveMoyuDocumentToken ||= crypto.randomUUID(), seen = new Set();
  let busy = false;
  const room = () => location.origin + location.pathname.replace(/\/$/, '');
  const visible = n => !!n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden';
  const all = selector => [...document.querySelectorAll(selector)].filter(visible);
  const pause = () => new Promise(resolve => setTimeout(resolve, 100));
  function valid(m) {
    if (m.token !== token || m.url !== room()) throw new Error('直播间或页面已变化，请重新绑定。');
    if (Date.now() >= m.expiresAt || !Number.isFinite(m.expiresAt)) throw new Error('请求已过期，未发送。');
  }
  function drafts() {
    if (all('#chat-control-panel-vm textarea').some(n => n.value)) throw new Error('直播页有文字草稿，请先处理。');
  }
  function catalog() {
    return new Promise((resolve, reject) => {
      const id = crypto.randomUUID();
      const done = data => {clearTimeout(timer); window.removeEventListener('message', receive); resolve(data);};
      const receive = e => {if (e.source === window && e.origin === location.origin && e.data?.source === 'live-moyu-emote-observer' && e.data.id === id && e.data.type === 'catalog') done(e.data.catalog);};
      const timer = setTimeout(() => {window.removeEventListener('message', receive); reject(new Error('页面监听尚未连接，请刷新直播页后重新绑定。'));}, 1200);
      window.addEventListener('message', receive);
      window.postMessage({source: 'live-moyu-emote-page', type: 'catalog', id}, location.origin);
    });
  }
  async function panel(m) {
    valid(m);
    if (all('.emoticons-pane').length !== 1) {
      const buttons = all('#chat-control-panel-vm .emoticons-panel[title="表情包"]');
      if (buttons.length !== 1) throw new Error('未找到唯一的表情包入口，请确认登录并使用常规直播页布局。');
      buttons[0].click(); // Opening the panel never selects an emote.
    }
    for (let i = 0; i < 45; i++) {
      valid(m);
      if (all('.emoticons-pane .mask-pane-free').length) throw new Error('网页有表情解锁提示，请手动处理后重新读取。');
      const data = await catalog();
      if (all('.emoticons-pane').length === 1 && data?.packages?.length) return data;
      await pause();
    }
    throw new Error('未读取到表情列表，请刷新直播页、重新绑定并打开表情面板。');
  }
  function entry(data, id) {
    const found = data.packages.flatMap(p => p.items.filter(e => e.id === id && e.available).map(e => ({...e, packageIndex: p.index})));
    if (found.length !== 1) throw new Error('表情不可用或无法唯一定位，请重新读取列表。');
    return found[0];
  }
  async function target(m, data) {
    const emote = entry(data, m.emoteId);
    const tabs = all('.emoticons-pane .tab-pane-item');
    if (tabs.length !== data.packages.length || !tabs[emote.packageIndex]) throw new Error('网页表情分组发生变化，未发送。');
    if (!tabs[emote.packageIndex].classList.contains('active')) {tabs[emote.packageIndex].click(); await pause();}
    valid(m);
    const candidates = all('.emoticons-pane .img-pane .emoticon-item').filter(n =>
      !n.closest('.emoji-wrap') && n.getAttribute('title') === emote.name && P.picture(n.querySelector('img')?.getAttribute('src')) === emote.image);
    if (candidates.length !== 1 || candidates[0].classList.contains('lock')) throw new Error('无法定位可用表情，或表情已锁定，未发送。');
    return candidates[0];
  }
  async function send(m) {
    if (typeof m.id !== 'string' || !m.id || m.id.length > 80) throw new Error('无效请求标识。');
    if (busy || seen.has(m.id)) throw new Error('已有操作正在进行或请求重复。');
    busy = true; seen.add(m.id);
    try {
      valid(m); drafts();
      const data = await panel(m), node = await target(m, data);
      return await new Promise(resolve => {
        let clicked = false, finished = false, evidence = null;
        const finish = result => {
          if (finished) return; finished = true; clearTimeout(timer); window.removeEventListener('message', receive);
          window.postMessage({source: 'live-moyu-emote-page', type: 'disarm', id: m.id}, location.origin);
          resolve({...result, evidence: evidence || {clicked: false}});
        };
        const timer = setTimeout(() => finish({status: clicked ? 'unknown' : 'failed', message: clicked ? '发送结果未确认，不会自动重发。' : '结果监听未就绪，未发送。'}), 12000);
        const receive = e => {
          if (e.source !== window || e.origin !== location.origin || e.data?.source !== 'live-moyu-emote-observer' || e.data.id !== m.id) return;
          if (e.data.type === 'result' && clicked) finish({status: ['accepted', 'failed', 'unknown'].includes(e.data.status) ? e.data.status : 'unknown', message: String(e.data.message || '').slice(0, 250)});
          if (e.data.type !== 'armed' || clicked) return;
          try {
            valid(m); drafts();
            if (!node.isConnected || !visible(node) || node.classList.contains('lock') || node.closest('.emoji-wrap')) throw new Error('表情面板状态变化，未发送。');
            clicked = true; evidence = {clicked: true, hidden: document.hidden, focused: document.hasFocus()}; node.click();
          } catch (error) {finish({status: clicked ? 'unknown' : 'failed', message: error.message});}
        };
        window.addEventListener('message', receive);
        window.postMessage({source: 'live-moyu-emote-page', type: 'arm', id: m.id, emoteId: m.emoteId, roomId: data.roomId}, location.origin);
      });
    } finally {busy = false;}
  }
  chrome.runtime.onMessage.addListener((m, sender, reply) => {
    if (sender.id !== chrome.runtime.id || !['emote-list', 'emote-send'].includes(m.type)) return;
    (async () => {
      if (m.type === 'emote-list') {
        if (busy) throw new Error('正在发送，请稍候。');
        busy = true; try {return {catalog: await panel(m)};} finally {busy = false;}
      }
      if (m.type === 'emote-send') return await send(m);
      throw new Error('未知指令');
    })().then(data => reply({ok: true, ...data}), error => reply({ok: false, error: error.message}));
    return true;
  });
})();
