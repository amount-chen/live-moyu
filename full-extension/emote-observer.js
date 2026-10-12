(() => {
  if (window.__liveMoyuEmotes) return;
  window.__liveMoyuEmotes = true;
  const P = MoyuEmoteProtocol;
  const OUT = 'live-moyu-emote-observer', IN = 'live-moyu-emote-page';
  let catalog = null, pending = null;
  const post = value => window.postMessage({source: OUT, ...value}, location.origin);
  window.addEventListener('message', event => {
    if (event.source !== window || event.origin !== location.origin || event.data?.source !== IN) return;
    const m = event.data;
    if (m.type === 'catalog') post({type: 'catalog', id: m.id, catalog});
    else if (m.type === 'arm' && typeof m.id === 'string' && typeof m.emoteId === 'string' && typeof m.roomId === 'string') {
      if (pending && Date.now() < pending.expires) return;
      pending = {id: m.id, emoteId: m.emoteId, roomId: m.roomId, expires: Date.now() + 12000, claimed: false};
      post({type: 'armed', id: m.id});
    } else if (m.type === 'disarm' && pending?.id === m.id) pending = null;
  });
  function route(raw) {
    try {
      const u = new URL(raw, location.href);
      if (u.origin !== 'https://api.live.bilibili.com') return {};
      return {catalog: u.pathname === '/xlive/web-ucenter/v2/emoticon/GetEmoticons', roomId: u.searchParams.get('room_id'), send: /^\/msg\/send\/?$/.test(u.pathname)};
    } catch {return {};}
  }
  function claim(r, body) {
    if (!r.send || !pending || pending.claimed || Date.now() >= pending.expires || !P.matches(body, pending)) return null;
    pending.claimed = true; return pending.id;
  }
  function result(r, id, status, data) {
    if (r.catalog) catalog = P.catalogue(data, r.roomId); // Only whitelisted display metadata crosses worlds.
    if (id && pending?.id === id) {post({type: 'result', id, ...P.classify(status, data)}); pending = null;}
  }
  const fetch = window.fetch;
  window.fetch = function(input, init) {
    const r = route(typeof input === 'string' || input instanceof URL ? String(input) : input?.url);
    // Clone Request bodies without consuming the original stream.
    let body = Promise.resolve(undefined);
    if (r.send) try {body = init?.body !== undefined ? Promise.resolve(init.body) : input instanceof Request ? input.clone().text() : body;} catch {}
    const id = body.then(b => claim(r, b), () => null);
    const response = fetch.apply(this, arguments);
    if (r.catalog || r.send) response.then(async res => {
      const requestId = await id;
      if (!r.catalog && !requestId) return;
      let data = null; try {data = await res.clone().json();} catch {}
      result(r, requestId, res.status, data);
    }, async () => result(r, await id, 0, null)).catch(() => {});
    return response;
  };
  const open = XMLHttpRequest.prototype.open, send = XMLHttpRequest.prototype.send, routes = new WeakMap();
  XMLHttpRequest.prototype.open = function(method, url) {routes.set(this, route(url)); return open.apply(this, arguments);};
  XMLHttpRequest.prototype.send = function(body) {
    const r = routes.get(this) || {}, id = claim(r, body);
    if (r.catalog || id) this.addEventListener('loadend', () => {
      let data = null; try {data = this.responseType === 'json' ? this.response : JSON.parse(this.responseText);} catch {}
      result(r, id, this.status, data);
    }, {once: true});
    return send.apply(this, arguments);
  };
})();
