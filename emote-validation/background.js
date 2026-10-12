const TEST_URL = chrome.runtime.getURL('test.html');
const read = () => chrome.storage.session.get(['binding', 'catalog', 'job', 'reports', 'notice']);
const write = value => chrome.storage.session.set(value);
let timer, serial = Promise.resolve();
const active = job => ['scheduled', 'sending'].includes(job?.status);
const outstanding = job => job && job.status !== 'cancelled';
function room(raw) {
  const u = new URL(raw);
  if (u.origin !== 'https://live.bilibili.com' || !/^\/\d+\/?$/.test(u.pathname)) throw new Error('请在具体 B 站直播间点击扩展。');
  return u.origin + u.pathname.replace(/\/$/, '');
}
function enqueue(fn) {const next = serial.then(fn, fn); serial = next.catch(() => {}); return next;}
async function page(binding, message) {
  if (!binding) throw new Error('请先在直播间点击扩展绑定。');
  const tab = await chrome.tabs.get(binding.tabId);
  if (room(tab.url) !== binding.url) throw new Error('直播间已跳转，请重新绑定。');
  let timeout;
  try {
    const r = await Promise.race([
      chrome.tabs.sendMessage(binding.tabId, {...message, token: binding.token, url: binding.url, expiresAt: Date.now() + 8000}),
      new Promise((_, reject) => {timeout = setTimeout(() => reject(new Error('直播页响应超时，请核对结果。')), 15000);})
    ]);
    if (!r?.ok) throw new Error(r?.error || '页面未响应，请刷新直播页后重新绑定。');
    return r;
  } finally {clearTimeout(timeout);}
}
async function bind(tab) {
  const s = await read();
  if (outstanding(s.job)) throw new Error('请先取消测试，或记录上一次的人工核对结果。');
  const binding = {tabId: tab.id, url: room(tab.url), title: String(tab.title || '').slice(0, 200)};
  const hello = await page(binding, {type: 'hello'});
  if (hello.url !== binding.url) throw new Error('页面已变化，请重试。');
  binding.token = hello.token;
  await write({binding, catalog: null, job: null, notice: ''});
}
chrome.action.onClicked.addListener(tab => enqueue(async () => {
  try {await bind(tab);} catch (error) {await write({notice: error.message});}
  await chrome.windows.create({url: TEST_URL, type: 'popup', width: 590, height: 850});
}));
async function fire(id) {
  const {binding, job} = await read();
  if (job?.id !== id || job.status !== 'scheduled') return;
  if (Date.now() > job.dueAt + 15000) {await write({job: {...job, status: 'failed', message: '倒计时延误，已取消发送。'}}); return;}
  await write({job: {...job, status: 'sending'}});
  let result;
  try {result = await page(binding, {type: 'send', id, emoteId: job.emoteId});}
  catch (error) {result = {status: 'unknown', message: error.message};}
  await write({job: {...job, status: ['accepted', 'failed', 'unknown'].includes(result.status) ? result.status : 'unknown',
    message: result.message || '发送结果未确认', evidence: result.evidence || null, finishedAt: Date.now()}});
}
async function command(m) {
  const s = await read();
  if (m.type === 'state') return s;
  if (m.type === 'list') {
    if (active(s.job)) throw new Error('测试正在进行，请稍候。');
    const r = await page(s.binding, {type: 'list'});
    await write({catalog: r.catalog, notice: ''}); return {catalog: r.catalog};
  }
  if (m.type === 'schedule') {
    if (outstanding(s.job)) throw new Error('请先完成或记录上一次测试，不会重复发送。');
    const emote = s.catalog?.packages.flatMap(p => p.items).filter(e => e.available && e.id === m.emoteId);
    if (emote?.length !== 1) throw new Error('请先读取列表，选择一个可用图片表情。');
    if (!['background', 'covered', 'minimized'].includes(m.scenario)) throw new Error('请选择测试场景。');
    const hello = await page(s.binding, {type: 'hello'});
    if (hello.token !== s.binding.token || hello.url !== s.binding.url) throw new Error('页面已刷新，请重新绑定并读取表情。');
    const job = {id: crypto.randomUUID(), emoteId: m.emoteId, name: emote[0].name, status: 'scheduled',
      room: s.binding.url, dueAt: Date.now() + 10000, scenario: m.scenario, createdAt: Date.now()};
    await write({job}); timer = setTimeout(() => enqueue(() => fire(job.id)), 10000); return {job};
  }
  if (m.type === 'cancel') {
    if (s.job?.status !== 'scheduled') throw new Error('已进入发送阶段，无法保证取消，请核对直播间。');
    clearTimeout(timer); await write({job: {...s.job, status: 'cancelled', message: '已取消，未发送。'}}); return {};
  }
  if (m.type === 'verdict') {
    if (!s.job || !['accepted', 'failed', 'unknown'].includes(s.job.status)) throw new Error('当前没有待核对结果。');
    if (!['confirmed', 'not-seen', 'uncertain'].includes(m.verdict)) throw new Error('无效结果');
    await write({reports: [...(s.reports || []), {...s.job, verdict: m.verdict, reviewedAt: Date.now()}].slice(-30), job: null}); return {};
  }
  throw new Error('未知操作');
}
serial = read().then(async s => {
  if (active(s.job)) await write({job: {...s.job, status: 'unknown', message: '扩展后台重启，不会补发；请人工核对。'}});
});
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (sender.id !== chrome.runtime.id || sender.url !== TEST_URL) return;
  enqueue(() => command(m)).then(data => reply({ok: true, data}), error => reply({ok: false, error: error.message}));
  return true;
});
