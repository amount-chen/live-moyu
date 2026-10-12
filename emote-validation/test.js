const $ = id => document.getElementById(id);
let state = {}, selected = null, catalogJSON = '', working = false, polling = false;
async function call(type, extra = {}) {
  const r = await chrome.runtime.sendMessage({type, ...extra});
  if (!r?.ok) throw new Error(r?.error || '扩展未响应');
  return r.data;
}
function grid() {
  $('grid').replaceChildren();
  const p = state.catalog?.packages[Number($('group').value)];
  for (const e of p?.items || []) {
    const button = document.createElement('button'); button.className = 'emote'; button.type = 'button';
    button.disabled = !e.available || working || !!state.job && state.job.status !== 'cancelled';
    button.title = e.available ? e.name : p.type === 3 ? '文字小表情暂不纳入此次验证' : '当前账号无使用权限';
    const img = document.createElement('img'); img.src = e.image; img.alt = e.name; img.referrerPolicy = 'no-referrer'; img.crossOrigin = 'anonymous'; img.loading = 'lazy';
    const label = document.createElement('span'); label.textContent = e.name;
    button.append(img, label); button.classList.toggle('selected', selected?.id === e.id);
    button.onclick = () => {selected = e; grid(); render();}; $('grid').append(button);
  }
}
function render() {
  $('room').textContent = state.binding?.title || '尚未绑定'; $('url').textContent = state.binding?.url || '';
  const j = state.job, active = ['scheduled', 'sending'].includes(j?.status), blocked = j && j.status !== 'cancelled';
  $('list').disabled = working || active || !state.binding;
  $('group').disabled = working || !!blocked; $('scenario').disabled = working || !!blocked;
  $('send').disabled = working || !!blocked || !selected || !state.binding;
  $('cancel').disabled = working || j?.status !== 'scheduled';
  $('selection').textContent = selected ? `已选：${selected.name}。点击下方测试按钮才会发送。` : '请选择一个表情；点击这里只会选中，不会发送。';
  $('preview').hidden = !selected; if (selected && $('preview').getAttribute('src') !== selected.image) $('preview').src = selected.image;
  const status = {sending: '正在发送，请勿重复操作…', accepted: '服务器已接受', failed: '未发送或被拒绝', unknown: '发送结果未确认', cancelled: '已取消'};
  $('result').textContent = j ? (j.status === 'scheduled' ? `约 ${Math.max(0, Math.ceil((j.dueAt-Date.now())/1000))} 秒后发送「${j.name}」` : `${status[j.status] || j.status}\n${j.message || ''}`) : '尚无待核对测试。';
  $('verdict').hidden = !['accepted', 'failed', 'unknown'].includes(j?.status);
  document.querySelectorAll('[data-verdict]').forEach(b => {b.disabled = working;});
  $('count').textContent = `${state.reports?.length || 0} 条记录`;
  $('export').disabled = working;
}
async function refresh() {
  const next = await call('state'), json = JSON.stringify(next.catalog || null), jobChanged = next.job?.id !== state.job?.id || next.job?.status !== state.job?.status;
  state = next;
  if (json !== catalogJSON) {
    catalogJSON = json; selected = null; $('group').replaceChildren();
    for (const p of state.catalog?.packages || []) {const o = document.createElement('option'); o.value = p.index; o.textContent = p.name + (p.type === 3 ? '（本次不测试）' : ''); $('group').append(o);}
    grid();
  } else if (jobChanged) grid();
  render();
}
async function act(fn) {
  if (working) return; working = true; render(); grid(); $('notice').textContent = '';
  try {await fn(); await refresh();} catch (error) {$('notice').textContent = error.message;}
  finally {working = false; render(); grid();}
}
$('group').onchange = () => {selected = null; grid(); render();};
$('list').onclick = () => act(() => call('list'));
$('send').onclick = () => act(() => call('schedule', {emoteId: selected?.id, scenario: $('scenario').value}));
$('cancel').onclick = () => act(() => call('cancel'));
document.querySelectorAll('[data-verdict]').forEach(b => {b.onclick = () => act(() => call('verdict', {verdict: b.dataset.verdict}));});
$('export').onclick = () => act(async () => {
  await refresh();
  const data = {version: chrome.runtime.getManifest().version, reports: state.reports || [], pending: state.job || null};
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], {type: 'application/json'}));
  const a = document.createElement('a'); a.href = url; a.download = 'live-moyu-emote-validation.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10000);
});
refresh().then(() => {$('notice').textContent = state.notice || '';}).catch(e => {$('notice').textContent = e.message;});
setInterval(async () => {if (working || polling) return; polling = true; try {await refresh();} catch (e) {$('notice').textContent = e.message;} finally {polling = false;}}, 1000);
