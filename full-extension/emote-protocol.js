(function(root) {
  function picture(raw) {
    try {
      const u = new URL(raw, 'https://live.bilibili.com');
      if (!['https:', 'http:'].includes(u.protocol) || !u.hostname.endsWith('.hdslb.com') || u.username || u.password) return '';
      u.protocol = 'https:'; u.search = ''; u.hash = ''; u.pathname = u.pathname.split('@')[0];
      return u.href.length <= 2048 ? u.href : '';
    } catch {return '';}
  }
  function catalogue(data, roomId) {
    if (data?.code !== 0 || !Array.isArray(data.data?.data) || !/^\d+$/.test(roomId)) return null;
    const packages = data.data.data.slice(0, 40).map((p, index) => ({
      index, name: String(p.pkg_name || '表情包').slice(0, 80), type: Number(p.pkg_type),
      items: (Array.isArray(p.emoticons) ? p.emoticons : []).slice(0, 300).map(e => ({
        id: String(e.emoticon_unique || '').slice(0, 160), name: String(e.emoji || '').slice(0, 100),
        image: picture(e.url), available: Number(e.perm) === 1 && Number(p.pkg_type) !== 3
      })).filter(e => e.id && e.name && e.image)
    }));
    return {roomId, packages};
  }
  function fields(body) {
    try {
      if (typeof body === 'string' && body.trim().startsWith('{')) return JSON.parse(body);
      if (typeof body === 'string') body = new URLSearchParams(body);
      if (body instanceof URLSearchParams || body instanceof FormData) return Object.fromEntries(['msg', 'dm_type', 'roomid'].map(k => [k, body.get(k)]));
    } catch {}
    return null;
  }
  function matches(body, expected) {
    const f = fields(body);
    return !!f && String(f.dm_type) === '1' && f.msg === expected.emoteId && String(f.roomid) === expected.roomId;
  }
  function classify(status, data) {
    if (!status || status < 200 || status >= 300) return {status: 'unknown', message: `网络或 HTTP 响应异常（${status || 0}），请人工核对。`};
    if (!data || typeof data.code !== 'number') return {status: 'unknown', message: '服务器返回格式无法识别，请人工核对。'};
    const msg = typeof data.message === 'string' ? data.message : typeof data.msg === 'string' ? data.msg : '';
    if (data.code !== 0) return {status: 'failed', message: msg.slice(0, 250) || `服务器拒绝（${data.code}）`};
    if (msg.trim()) return {status: 'unknown', message: `服务器提示：${msg.slice(0, 200)}；请人工核对。`};
    return {status: 'accepted', message: '服务器已接受，请返回直播间确认图片表情显示。'};
  }
  root.MoyuEmoteProtocol = {picture, catalogue, fields, matches, classify};
  if (typeof module !== 'undefined') module.exports = root.MoyuEmoteProtocol;
})(globalThis);
