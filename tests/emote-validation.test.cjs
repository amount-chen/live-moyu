const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const P = require('../emote-validation/protocol.js');
const tick = () => new Promise(resolve => setImmediate(resolve));
const image = 'https://i0.hdslb.com/bfs/live/example.png';
const response = () => ({code: 0, data: {data: [{pkg_name: '通用', pkg_type: 1, emoticons: [{emoticon_unique: 'official_1', emoji: '测试表情', url: image, perm: 1}]}]}});
test('emote catalogue whitelists display metadata and preserves permission/type boundaries', () => {
  const raw = response(); raw.cookie = 'private'; raw.data.data[0].emoticons[0].user = 'private';
  raw.data.data.push({pkg_type: 3, emoticons: [{emoticon_unique: 'emoji_1', emoji: '小表情', url: image, perm: 1}]});
  const c = P.catalogue(raw, '14047');
  assert.equal(c.packages[0].items[0].available, true); assert.equal(c.packages[1].items[0].available, false);
  assert.equal(JSON.stringify(c).includes('private'), false);
  assert.equal(P.picture('https://evil.example/pic.png'), '');
  assert.equal(P.picture('http://i0.hdslb.com/bfs/live/example.png@65w_65h.webp'), image);
  assert.equal(P.catalogue({code: -101}, '14047'), null);
});
test('emote response correlation requires exact image id, room and dm_type for form/JSON', () => {
  const e = {emoteId: 'official_1', roomId: '14047'};
  assert.equal(P.matches('msg=official_1&roomid=14047&dm_type=1', e), true);
  assert.equal(P.matches(JSON.stringify({msg: 'official_1', roomid: 14047, dm_type: 1}), e), true);
  for (const body of ['msg=official_1&roomid=123&dm_type=1', 'msg=official_1&roomid=14047&dm_type=0', 'msg=other&roomid=14047&dm_type=1']) assert.equal(P.matches(body, e), false);
  assert.equal(P.classify(502, {code: 0}).status, 'unknown');
  assert.equal(P.classify(200, {code: 0, message: ''}).status, 'accepted');
  assert.equal(P.classify(200, {code: -101, message: '请登录'}).status, 'failed');
});
async function pageFixture(options = {}) {
  const listeners = new Set(), timers = new Map(), receivers = []; let clicks = 0, opened = 0, id = 0;
  const location = {origin: 'https://live.bilibili.com', pathname: '/14047', href: 'https://live.bilibili.com/14047'};
  let hasPanel = !options.closed;
  const visible = {getClientRects: () => [1]};
  const tab = {...visible, classList: {contains: () => true}, click() {}};
  const input = {...visible, value: options.draft || ''};
  const node = {...visible, isConnected: true, classList: {contains: c => c === 'lock' && options.locked}, closest: () => options.small ? {} : null,
    getAttribute: () => '测试表情', querySelector: () => ({getAttribute: () => image + '@65w.webp'}),
    click: () => {clicks++; const x = new XHR(); x.open('POST', 'https://api.live.bilibili.com/msg/send'); x.send(`msg=official_1&dm_type=${options.wrongType ? 0 : 1}&roomid=14047`);}};
  const window = {addEventListener: (_t, fn) => listeners.add(fn), removeEventListener: (_t, fn) => listeners.delete(fn),
    postMessage: data => queueMicrotask(() => [...listeners].forEach(fn => fn({source: window, origin: location.origin, data}))), fetch() {return Promise.resolve({status: 200, clone: () => ({json: async () => options.result || {code: 0, message: ''}})});}};
  class XHR {
    open(_method, url) {this.url = url;}
    addEventListener(_t, fn) {this.done = fn;}
    send() {this.status = 200; this.responseText = JSON.stringify(this.url.includes('GetEmoticons') ? response() : options.result || {code: 0, message: ''}); if (!options.noResponse || this.url.includes('GetEmoticons')) queueMicrotask(() => this.done?.());}
  }
  const document = {hidden: true, hasFocus: () => false, querySelectorAll: selector => {
    if (selector === '.emoticons-pane') return hasPanel ? [visible] : [];
    if (selector.includes('.mask-pane-free')) return [];
    if (selector.includes('[title="表情包"]')) return [{...visible, click() {opened++; hasPanel = true;}}];
    if (selector.includes('textarea')) return [input];
    if (selector.includes('.tab-pane-item')) return [tab];
    if (selector.includes('.emoticon-item')) return options.ambiguous ? [node, node] : [node];
    return [];
  }};
  const context = vm.createContext({window, document, location, getComputedStyle: () => ({visibility: 'visible'}),
    XMLHttpRequest: XHR, URL, URLSearchParams, FormData, Request, Date, crypto: {randomUUID: () => 'id-' + ++id},
    setTimeout: (fn, ms) => {const n = ++id; if (ms === 100) queueMicrotask(fn); else timers.set(n, fn); return n;}, clearTimeout: n => timers.delete(n),
    chrome: {runtime: {id: 'ours', onMessage: {addListener: fn => {receivers.push(fn);}}}}});
  const files = options.production ? ['response', 'observer', 'page', 'emote-protocol', 'emote-observer', 'emote-page'].map(n => `full-extension/${n}.js`) : ['protocol', 'observer', 'page'].map(n => `emote-validation/${n}.js`);
  for (const file of files) vm.runInContext(fs.readFileSync(file, 'utf8'), context);
  const catalogXHR = new XHR(); catalogXHR.open('GET', 'https://api.live.bilibili.com/xlive/web-ucenter/v2/emoticon/GetEmoticons?room_id=14047'); catalogXHR.send(); await tick();
  const call = (type, extras = {}) => new Promise(resolve => receivers.forEach(receive => receive({type: options.production && ['list', 'send'].includes(type) ? 'emote-' + type : type, id: 'send-1', emoteId: 'official_1', url: location.origin + '/14047', token: 'id-1', expiresAt: Date.now() + 8000, ...extras}, {id: 'ours'}, resolve)));
  return {call, location, context, input, clicks: () => clicks, opened: () => opened, timeout: () => [...timers.values()].forEach(fn => fn())};
}
test('emote page reads without sending, reopens panel in background and confirms one exact response', async () => {
  const f = await pageFixture({closed: true});
  const list = await f.call('list'); assert.equal(list.catalog.packages.length, 1); assert.equal(f.clicks(), 0); assert.equal(f.opened(), 1);
  const result = await f.call('send'); assert.equal(result.status, 'accepted'); assert.equal(f.clicks(), 1);
  assert.equal(result.evidence.hidden, true); assert.equal((await f.call('send')).ok, false); assert.equal(f.clicks(), 1);
});
test('production text and emote listeners share document binding without intercepting each other', async () => {
  const f = await pageFixture({production: true, closed: true});
  assert.equal((await f.call('hello')).token, 'id-1');
  assert.equal((await f.call('list')).catalog.packages.length, 1);
  assert.equal((await f.call('send')).status, 'accepted'); assert.equal(f.clicks(), 1);
});
test('emote page refuses stale, expired, locked, ambiguous, text-emote and draft targets', async () => {
  for (const options of [{draft: '原草稿'}, {locked: true}, {ambiguous: true}, {small: true}]) {
    const f = await pageFixture(options); assert.equal((await f.call('send')).ok, false); assert.equal(f.clicks(), 0);
    if (options.draft) assert.equal(f.input.value, options.draft);
  }
  for (const extra of [{token: 'stale'}, {url: 'https://live.bilibili.com/456'}, {expiresAt: 0}]) {
    const f = await pageFixture(); assert.equal((await f.call('send', extra)).ok, false); assert.equal(f.clicks(), 0);
  }
});
test('emote page preserves server rejection and never treats click or unrelated response as accepted', async () => {
  const reject = await pageFixture({result: {code: -101, message: '未登录'}});
  assert.equal((await reject.call('send')).status, 'failed');
  for (const options of [{wrongType: true}, {noResponse: true}]) {
    const f = await pageFixture(options), p = f.call('send'); await tick(); f.timeout();
    assert.equal((await p).status, 'unknown'); assert.equal(f.clicks(), 1);
  }
});
test('fetch Request-body observation preserves original response and correlates matching image', async () => {
  const f = await pageFixture(); const w = f.context.window; let result;
  w.addEventListener('message', e => {if (e.data.type === 'result') result = e.data;});
  w.postMessage({source: 'moyu-emote-page', type: 'arm', id: 'fetch-test', emoteId: 'official_1', roomId: '14047'}); await tick();
  const res = await w.fetch(new Request('https://api.live.bilibili.com/msg/send', {method: 'POST', body: 'msg=official_1&dm_type=1&roomid=14047'}));
  assert.equal(res.status, 200); await tick(); assert.equal(result.status, 'accepted'); assert.equal(result.id, 'fetch-test');
});
async function backgroundFixture(initial = {}) {
  const state = structuredClone(initial), timers = new Map(); let receive, click, id = 0, sends = 0, token = 'doc';
  const tab = {id: 10, url: 'https://live.bilibili.com/14047?live_from=84002', title: '测试房间'};
  const chrome = {runtime: {id: 'ours', getURL: p => 'chrome-extension://ours/' + p, onMessage: {addListener: f => {receive = f;}}},
    storage: {session: {get: async () => structuredClone(state), set: async v => Object.assign(state, structuredClone(v))}},
    action: {onClicked: {addListener: f => {click = f;}}}, windows: {create: async () => {}},
    tabs: {get: async () => tab, sendMessage: async (_id, m) => {
      if (m.type === 'hello') return {ok: true, token, url: 'https://live.bilibili.com/14047'};
      if (m.type === 'list') return {ok: true, catalog: P.catalogue(response(), '14047')};
      sends++; return {ok: true, status: 'accepted', message: '接受'};
    }}};
  const context = vm.createContext({chrome, URL, Date, crypto: {randomUUID: () => 'req-' + ++id}, setTimeout: (fn, ms) => {const n = ++id; timers.set(n, {fn, ms}); return n;}, clearTimeout: n => timers.delete(n)});
  vm.runInContext(fs.readFileSync('emote-validation/background.js', 'utf8'), context); await tick();
  const call = (type, extra = {}) => new Promise(resolve => receive({type, ...extra}, {id: 'ours', url: 'chrome-extension://ours/test.html'}, resolve));
  return {state, tab, call, sends: () => sends, bind: async () => {click(tab); await tick();}, refreshPage: () => {token = 'new';},
    fire: async () => {const t = [...timers.values()].find(t => t.ms === 10000); if (t) {t.fn(); await tick();}}};
}
test('emote validation serializes scheduling, blocks new jobs until review, and supports cancellation', async () => {
  const f = await backgroundFixture(); await f.bind(); await f.call('list'); const params = {emoteId: 'official_1', scenario: 'covered'};
  assert.equal((await f.call('schedule', params)).ok, true); assert.equal((await f.call('schedule', params)).ok, false);
  await f.fire(); assert.equal(f.sends(), 1); assert.equal(f.state.job.status, 'accepted');
  assert.equal((await f.call('schedule', params)).ok, false); await f.call('verdict', {verdict: 'confirmed'});
  await f.call('schedule', params); await f.call('cancel'); await f.fire(); assert.equal(f.sends(), 1); assert.equal(f.state.reports.length, 1);
});
test('emote validation refuses navigation and refresh, and never replays after worker restart', async () => {
  const f = await backgroundFixture(); await f.bind(); await f.call('list'); const params = {emoteId: 'official_1', scenario: 'minimized'};
  await f.call('schedule', params); f.tab.url = 'https://live.bilibili.com/456'; await f.fire(); assert.equal(f.sends(), 0);
  const g = await backgroundFixture(); await g.bind(); await g.call('list'); g.refreshPage(); assert.equal((await g.call('schedule', params)).ok, false);
  const h = await backgroundFixture({job: {id: 'old', status: 'scheduled'}}); assert.equal(h.state.job.status, 'unknown'); assert.equal(h.sends(), 0);
});
