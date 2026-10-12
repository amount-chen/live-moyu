const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm'), fs = require('node:fs');
const {Controller} = require('../desktop/controller.cjs');
const {chunks} = require('../full-extension/emote-wire.js');
const {encode, decoder} = require('../desktop/framing.cjs');
const tick = () => new Promise(resolve => setImmediate(resolve));
const item = i => ({id: 'official_' + i, name: '表情' + i, image: `https://i0.hdslb.com/bfs/live/${i}.png`, available: true});
const catalog = (count = 8) => ({packages: [{name: '图片表情', type: 1, index: 0, items: Array.from({length: count}, (_, i) => item(i))}]});
function deliver(controller, request, data) {
  const parts = chunks(data);
  parts.forEach((items, part) => controller.receive({type: 'emote-list-part', id: request.id, revision: request.revision, part, total: parts.length, items}));
}
test('large emote catalog travels below native frame limit and assembles before selection', async () => {
  const sent = [], c = new Controller(m => sent.push(m), () => {});
  c.receive({type: 'state', ready: true, revision: 'room1', emotes: true});
  const p = c.loadEmotes(), parts = chunks(catalog(1000)); assert.ok(parts.length > 1);
  const parse = decoder(m => c.receive(m.payload));
  for (let part = parts.length - 1; part >= 0; part--) {
    const bytes = encode({scope: 'browser', payload: {type: 'emote-list-part', id: sent[0].id, revision: 'room1', part, total: parts.length, items: parts[part]}});
    assert.ok(bytes.length < 65536); parse(bytes);
  }
  assert.equal((await p).items.length, 1000);
  const sending = c.sendEmote('official_5', 'room1'); assert.equal(sent[1].kind, 'emote');
  assert.equal((await c.send('simultaneous text')).status, 'failed');
  c.receive({type: 'result', id: sent[1].id, status: 'accepted'}); assert.equal((await sending).status, 'accepted');
});
test('navigation/disconnect discard cached and in-flight catalog without a send-uncertainty lock', async () => {
  for (const change of [c => c.disconnect(), c => c.receive({type: 'state', ready: true, revision: 'new', emotes: true})]) {
    const sent = [], c = new Controller(m => sent.push(m), () => {});
    c.receive({type: 'state', ready: true, revision: 'old', emotes: true});
    const pending = c.loadEmotes(), rejected = assert.rejects(pending); change(c); await rejected;
    deliver(c, sent[0], catalog()); assert.equal(c.catalog, null); assert.equal(c.uncertain, false);
    assert.equal((await c.sendEmote('official_1', 'old')).status, 'failed');
  }
});
test('catalog rejects invalid images/duplicates/stale packets and sending honors permissions', async () => {
  const sent = [], c = new Controller(m => sent.push(m), () => {});
  c.receive({type: 'state', ready: true, revision: 'r', emotes: true});
  const p = c.loadEmotes(), data = catalog(); data.packages[0].items[0].available = false; deliver(c, sent.at(-1), data); await p;
  assert.equal((await c.sendEmote('official_0', 'r')).status, 'failed');
  assert.equal((await c.sendEmote('official_1', 'stale')).status, 'failed');
  const bad = c.loadEmotes(), rejection = assert.rejects(bad); const request = sent.at(-1);
  c.receive({type: 'emote-list-part', id: request.id, revision: 'r', part: 0, total: 1, items: [{...item(0), group: 'g', groupIndex: 0, image: 'file:///secret'}]});
  await rejection; assert.equal(c.catalog, null);
  const dup = c.loadEmotes(), dupRejection = assert.rejects(dup); const r = sent.at(-1);
  const packet = {type: 'emote-list-part', id: r.id, revision: 'r', part: 0, total: 2, items: []};
  c.receive(packet); c.receive(packet); await dupRejection;
});
test('legacy connector provides actionable error and emote timeout blocks text retransmission', async () => {
  const sent = [], c = new Controller(m => sent.push(m), () => {});
  c.receive({type: 'state', ready: true, revision: 'r'}); await assert.rejects(c.loadEmotes(), /0.3.0/);
  c.receive({type: 'state', ready: true, revision: 'r', emotes: true});
  const list = c.loadEmotes(); deliver(c, sent.at(-1), catalog()); await list;
  const pending = c.sendEmote('official_1', 'r'); c.disconnect(); assert.equal((await pending).status, 'unknown');
  c.receive({type: 'state', ready: true, revision: 'r', emotes: true}); assert.equal((await c.send('retry')).status, 'unknown');
});
async function extensionFixture() {
  const storage = {}, forwarded = []; let native, popup, navigate, documentToken = 'doc', listGate = null;
  const tab = {id: 42, url: 'https://live.bilibili.com/14047', title: '模拟房间'};
  const c = new Controller(m => native(m), () => {});
  const port = {postMessage: m => c.receive(m), onMessage: {addListener: f => {native = f;}}, onDisconnect: {addListener() {}}};
  const chrome = {runtime: {id: 'ours', getURL: f => 'chrome-extension://ours/' + f, connectNative: () => port, onMessage: {addListener: f => {popup = f;}}},
    storage: {session: {get: async () => ({...storage}), set: async v => Object.assign(storage, v), remove: async key => {delete storage[key];}}},
    tabs: {get: async () => tab, query: async () => [tab], onRemoved: {addListener() {}}, onUpdated: {addListener: f => {navigate = f;}}, sendMessage: async (_id, m) => {
      forwarded.push(m);
      if (m.type === 'hello') return {ok: true, token: documentToken, url: tab.url};
      if (m.type === 'emote-list') {if (listGate) await listGate; return {ok: true, catalog: catalog(400)};}
      return {ok: true, status: 'accepted', message: '接受'};
    }}, alarms: {create() {}, onAlarm: {addListener() {}}}};
  const context = vm.createContext({chrome, URL, TextEncoder, crypto: require('node:crypto').webcrypto, Date, setTimeout, clearTimeout});
  context.importScripts = name => vm.runInContext(fs.readFileSync('full-extension/' + name, 'utf8'), context);
  vm.runInContext(fs.readFileSync('full-extension/background.js', 'utf8'), context); await tick();
  await new Promise(resolve => popup({type: 'bind'}, {id: 'ours', url: 'chrome-extension://ours/popup.html'}, resolve)); await tick();
  return {c, forwarded, tab, native, navigate, delayList: gate => {listGate = gate;}};
}
test('production bridge routes list/image/text separately and rejects old-room catalogs', async () => {
  const f = await extensionFixture(); const data = await f.c.loadEmotes(); assert.equal(data.items.length, 400);
  assert.equal((await f.c.sendEmote('official_2', data.revision)).status, 'accepted');
  assert.equal(f.forwarded.find(m => m.type === 'emote-send').emoteId, 'official_2');
  assert.equal((await f.c.send('文字回归')).status, 'accepted'); assert.equal(f.forwarded.find(m => m.type === 'send').text, '文字回归');
  let release; f.delayList(new Promise(r => {release = r;})); const pending = f.c.loadEmotes(), rejection = assert.rejects(pending);
  await tick(); f.tab.url = 'https://live.bilibili.com/456'; f.navigate(42, {url: f.tab.url}); await rejection; release(); await tick();
  assert.equal(f.c.catalog, null);
});
