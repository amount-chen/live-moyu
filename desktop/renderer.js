const $ = id => document.getElementById(id);
const shortcutLabel = value => String(value).replace(/\bControl\b/gi, 'Ctrl');
let state = {}, busy = false, composing = false, compositionEnded = -Infinity, lastOutcome = '';
let emoteCatalog = [], catalogRevision = '', selectedEmote = null, selectedGroup = null, loadingEmotes = false;
function emoteNotice(text = '', retry = false) {
  $('emoteResult').textContent = text; $('reloadEmotes').hidden = !retry;
}
function resultText(text) {$('result').textContent = text; emoteNotice(text);}
function render(value) {
  const panelWasOpen = !!state.emotePanel;
  state = value;
  document.documentElement.dataset.compact = String(value.compact === true && !value.emotePanel);
  document.documentElement.dataset.emotes = String(!!value.emotePanel);
  if (catalogRevision && (catalogRevision !== value.revision || !value.connected || !value.ready)) {
    emoteCatalog = []; catalogRevision = ''; selectedEmote = null; fillGroups();
    emoteNotice('连接或直播间已变化，请重新读取表情。', true);
  }
  $('emotePanel').hidden = !value.emotePanel;
  if (value.emotePanel) {$('composer').hidden = true; $('preferences').hidden = true; $('settings').textContent = '设置';}
  else if (panelWasOpen) {$('composer').hidden = false; $('preferences').hidden = true;}
  $('settings').disabled = !!value.emotePanel; $('compact').disabled = !!value.emotePanel;
  const issue = value.uncertain || !value.connected || !value.ready || ['failed', 'unknown'].includes(lastOutcome);
  document.documentElement.dataset.attention = String(!!issue);
  const hint = value.uncertain ? '发送结果未确认，展开核对后再发送' :
    (!value.connected || !value.ready) ? '直播间未连接' :
    (['failed', 'unknown'].includes(lastOutcome) ? $('result').textContent : '');
  const emoteKey = shortcutLabel(value.emoteShortcut || 'Ctrl+E');
  $('draft').title = hint || (value.compact ? `回车发送 · ${emoteKey} 表情 · Esc 收起 · 拖动边缘移动` : `${emoteKey} 选择图片表情`);
  $('emotes').title = `选择图片表情（${emoteKey}）`;
  $('draft').placeholder = value.compact ? (hint || '输入…') : '想说点什么？';
  $('expand').title = hint ? `${hint}；点击恢复完整窗口` : '恢复完整窗口';
  const dark = value.theme === 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('theme').textContent = dark ? '白色' : '深色'; $('theme').title = dark ? '切换到白色模式' : '切换到深色模式';
  $('theme').setAttribute('aria-label', $('theme').title); $('theme').setAttribute('aria-pressed', String(dark));
  $('room').textContent = value.title || '尚未绑定直播间'; $('room').title = value.room || '';
  $('connection').textContent = value.shortcutError || value.message || '请先连接直播间';
  $('dot').classList.toggle('online', !!(value.connected && value.ready));
  $('send').disabled = busy || value.busy || value.catalogLoading || loadingEmotes || value.uncertain || !value.connected || !value.ready;
  $('draft').disabled = busy || !!value.busy;
  $('acknowledge').hidden = !value.uncertain; $('emoteAcknowledge').hidden = !value.uncertain;
  $('shortcutHint').textContent = `${shortcutLabel(value.shortcut || 'Ctrl+Alt+B')} 唤起 · Esc 收起`;
  if (document.activeElement !== $('shortcut')) $('shortcut').value = shortcutLabel(value.shortcut || 'Ctrl+Alt+B');
  if (document.activeElement !== $('emoteShortcut')) $('emoteShortcut').value = shortcutLabel(value.emoteShortcut || 'Ctrl+E');
  updateEmoteControls();
}
function updateEmoteControls() {
  const working = busy || state.busy || loadingEmotes || state.catalogLoading;
  const offline = !state.connected || !state.ready;
  $('emotes').disabled = !!working;
  $('reloadEmotes').disabled = !!working || offline;
  document.querySelectorAll('.emote-group').forEach(b => {b.disabled = !!working || offline;});
  $('sendEmote').disabled = !!working || offline || state.uncertain || !selectedEmote || catalogRevision !== state.revision;
  $('sendEmote').textContent = busy || state.busy ? '发送中…' : '发送';
  $('emotePreview').hidden = !selectedEmote;
  if (selectedEmote && $('emotePreview').getAttribute('src') !== selectedEmote.image) $('emotePreview').src = selectedEmote.image;
  document.querySelectorAll('.emote-item').forEach(b => {
    const e = emoteCatalog[Number(b.dataset.index)]; b.disabled = !!working || offline || !e?.available;
    b.setAttribute('aria-pressed', String(e?.id === selectedEmote?.id));
  });
}
function chooseEmote(e) {if (!e?.available || busy || state.busy || loadingEmotes) return; selectedEmote = e; updateEmoteControls();}
function fillGrid() {
  $('emoteGrid').replaceChildren();
  emoteCatalog.forEach((e, index) => {
    if (e.groupIndex !== selectedGroup) return;
    const button = document.createElement('button'); button.className = 'emote-item'; button.dataset.index = index; button.type = 'button';
    button.title = e.name + (e.available ? '' : '（当前账号未解锁）'); button.setAttribute('aria-label', button.title);
    const img = document.createElement('img'); img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer'; img.crossOrigin = 'anonymous'; img.src = e.image;
    button.append(img);
    button.onclick = () => chooseEmote(e); button.onfocus = () => chooseEmote(e);
    $('emoteGrid').append(button);
  });
  $('emoteGrid').scrollTop = 0;
  updateEmoteControls();
}
function selectGroup(index) {
  if (busy || state.busy || loadingEmotes || state.catalogLoading || !state.connected || !state.ready) return;
  if (selectedGroup !== index) {selectedGroup = index; selectedEmote = null; fillGrid();}
  document.querySelectorAll('.emote-group').forEach(button => {
    const active = Number(button.dataset.group) === index;
    button.setAttribute('aria-selected', String(active)); button.tabIndex = active ? 0 : -1;
    if (active) {button.scrollIntoView({block: 'nearest', inline: 'nearest'}); $('emoteGrid').setAttribute('aria-labelledby', button.id);}
  });
}
function fillGroups() {
  $('emoteGroups').replaceChildren(); $('emoteGrid').removeAttribute('aria-labelledby');
  const groups = new Map(); emoteCatalog.forEach(e => {if (!groups.has(e.groupIndex)) groups.set(e.groupIndex, e);});
  if (!groups.has(selectedGroup)) selectedGroup = groups.keys().next().value ?? null;
  for (const [index, e] of groups) {
    const button = document.createElement('button'); button.className = 'emote-group'; button.type = 'button';
    button.id = `emote-group-${index}`; button.dataset.group = index; button.title = e.group;
    button.setAttribute('role', 'tab'); button.setAttribute('aria-label', e.group); button.setAttribute('aria-controls', 'emoteGrid');
    button.setAttribute('aria-selected', String(index === selectedGroup)); button.tabIndex = index === selectedGroup ? 0 : -1;
    if (index === selectedGroup) $('emoteGrid').setAttribute('aria-labelledby', button.id);
    const img = document.createElement('img'); img.alt = ''; img.referrerPolicy = 'no-referrer'; img.crossOrigin = 'anonymous'; img.src = e.image;
    button.append(img); button.onclick = () => selectGroup(index); $('emoteGroups').append(button);
  }
  fillGrid();
}
async function loadEmotes() {
  if (loadingEmotes || busy || state.busy) return;
  loadingEmotes = true; selectedEmote = null; emoteCatalog = []; catalogRevision = ''; fillGroups();
  emoteNotice('正在读取直播间表情…'); render(state);
  try {
    const catalog = await window.moyu.loadEmotes();
    if (catalog.revision !== state.revision || !state.connected || !state.ready) throw new Error('连接或直播间已变化，请重新读取。');
    emoteCatalog = catalog.items; catalogRevision = catalog.revision; fillGroups();
    emoteNotice(state.uncertain ? '发送结果未确认，请核对直播间后解锁。' : emoteCatalog.length ? '' : '当前直播间没有可用的图片表情列表。', !emoteCatalog.length);
  } catch (error) {emoteNotice(error.message, true);}
  finally {loadingEmotes = false; render(state); if (state.emotePanel) focusEmotes();}
}
function focusEmotes() {
  const button = $('emoteGrid').querySelector('[aria-pressed="true"]:not(:disabled)') || $('emoteGrid').querySelector('button:not(:disabled)');
  if (button) chooseEmote(emoteCatalog[Number(button.dataset.index)]);
  (button || $('emoteGroups').querySelector('[aria-selected="true"]:not(:disabled)') || $('emotePanel')).focus();
}
async function openEmotes() {
  if (busy || state.busy) return;
  try {
    render(await window.moyu.emotePanel(true));
    if (!catalogRevision || catalogRevision !== state.revision) await loadEmotes(); else focusEmotes();
  } catch (error) {resultText(error.message);}
}
async function closeEmotes() {
  try {render(await window.moyu.emotePanel(false)); $('draft').focus();} catch (error) {resultText(error.message);}
}
async function send(emote = false) {
  if (busy || state.busy || state.catalogLoading || loadingEmotes || state.uncertain || !state.connected || !state.ready) return;
  if (emote ? !selectedEmote || catalogRevision !== state.revision : !$('draft').value.trim()) return;
  const selection = selectedEmote;
  lastOutcome = ''; busy = true; render(state); resultText('正在发送…');
  try {
    const result = emote ? await window.moyu.sendEmote(selection.id, catalogRevision) : await window.moyu.send($('draft').value);
    lastOutcome = result.status; resultText(result.message);
    if (result.status === 'accepted') {
      if (emote) selectedEmote = null; else $('draft').value = '';
      emoteNotice();
      await window.moyu.hide();
    }
  } catch {lastOutcome = 'unknown'; resultText('本地通信发生异常，内容已保留，请核对直播间。');}
  finally {busy = false; render(await window.moyu.state()); if (state.emotePanel) focusEmotes(); else $('draft').focus();}
}
document.addEventListener('compositionstart', () => {composing = true;});
document.addEventListener('compositionend', () => {composing = false; compositionEnded = performance.now();});
$('draft').addEventListener('keydown', event => {
  if (!state.emotePanel && LiveMoyuInput.shouldSend(event, composing, compositionEnded, performance.now())) {event.preventDefault(); send();}
});
document.addEventListener('keydown', event => {
  if (event.isComposing || event.keyCode === 229 || composing || performance.now() - compositionEnded <= 80) return;
  if ($('preferences').hidden && LiveMoyuShortcuts.matches(event, state.emoteShortcut || 'Control+E')) {
    event.preventDefault(); if (!event.repeat) {if (state.emotePanel) closeEmotes(); else openEmotes();} return;
  }
  if (event.key === 'Escape') {event.preventDefault(); if (!event.repeat) {if (state.emotePanel) closeEmotes(); else window.moyu.hide();} return;}
  if (!state.emotePanel) return;
  if (event.ctrlKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'r') {
    event.preventDefault(); if (!event.repeat && !$('reloadEmotes').disabled) loadEmotes(); return;
  }
  if (event.target.closest?.('.emote-group')) {
    const tabs = [...$('emoteGroups').querySelectorAll('button')];
    const current = tabs.indexOf(event.target.closest('.emote-group'));
    const next = {ArrowLeft: (current + tabs.length - 1) % tabs.length, ArrowRight: (current + 1) % tabs.length, Home: 0, End: tabs.length - 1}[event.key];
    if (next !== undefined) {event.preventDefault(); if (!tabs[next].disabled) {selectGroup(Number(tabs[next].dataset.group)); tabs[next].focus();} return;}
    if (event.key === 'ArrowDown') {event.preventDefault(); focusEmotes(); return;}
  }
  if (event.target.id === 'emoteGrid' && event.key === 'ArrowDown') {event.preventDefault(); focusEmotes(); return;}
  if (event.target.closest?.('.emote-item') && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
    event.preventDefault(); const buttons = [...$('emoteGrid').querySelectorAll('button')];
    const step = {ArrowLeft:-1,ArrowRight:1,ArrowUp:-6,ArrowDown:6}[event.key];
    let next = buttons.indexOf(event.target.closest('.emote-item')) + step;
    while (next >= 0 && next < buttons.length) {if (!buttons[next].disabled) {chooseEmote(emoteCatalog[Number(buttons[next].dataset.index)]); buttons[next].focus(); break;} next += step;}
  }
  if (event.key === 'Enter' && (event.target.closest?.('.emote-item') || event.target.id === 'sendEmote')) {
    event.preventDefault(); if (LiveMoyuInput.shouldSend(event, composing, compositionEnded, performance.now())) send(true);
  }
});
$('emotes').onclick = openEmotes; $('reloadEmotes').onclick = loadEmotes;
$('emoteGroups').addEventListener('wheel', event => {
  const strip = $('emoteGroups');
  if (strip.scrollWidth <= strip.clientWidth || event.ctrlKey) return;
  event.preventDefault(); strip.scrollLeft += Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
}, {passive: false});
$('sendEmote').onclick = () => send(true); $('send').onclick = () => send(); $('hide').onclick = () => window.moyu.hide();
async function toggleCompact() {
  try {render(await window.moyu.toggleCompact()); $('draft').focus();} catch {resultText('窗口切换失败，请稍后重试。');}
}
$('compact').onclick = toggleCompact; $('expand').onclick = toggleCompact;
$('theme').onclick = async () => {try {render(await window.moyu.toggleTheme());} catch {resultText('主题保存失败，请稍后重试。');}};
async function acknowledge() {
  lastOutcome = ''; render(await window.moyu.acknowledge()); resultText('已解除发送锁定，请检查内容后自行发送。');
  emoteNotice();
  if (state.emotePanel) focusEmotes(); else $('draft').focus();
}
$('acknowledge').onclick = acknowledge; $('emoteAcknowledge').onclick = acknowledge;
$('settings').onclick = () => {
  const open = $('preferences').hidden; $('preferences').hidden = !open; $('composer').hidden = open;
  $('settings').textContent = open ? '返回' : '设置'; if (open) {$('settingResult').textContent = state.appMessage || ''; $('shortcutResult').textContent = '';} else $('draft').focus();
};
async function saveShortcut(field, button, saveValue) {
  button.disabled = true;
  try {
    const result = await saveValue(field.value.trim());
    $('shortcutResult').textContent = result.ok ? '快捷键已保存，立即生效。' : result.message;
    if (result.ok) {render(await window.moyu.state()); field.value = shortcutLabel(result.value || field.value);}
  } catch {$('shortcutResult').textContent = '快捷键保存失败，请稍后重试。';}
  finally {button.disabled = false;}
}
$('saveShortcut').onclick = () => saveShortcut($('shortcut'), $('saveShortcut'), window.moyu.shortcut);
$('saveEmoteShortcut').onclick = () => saveShortcut($('emoteShortcut'), $('saveEmoteShortcut'), window.moyu.emoteShortcut);
$('openExtension').onclick = async () => {const error = await window.moyu.openExtension(); if (error) $('settingResult').textContent = error;};
$('repair').onclick = async () => {$('settingResult').textContent = (await window.moyu.installBridge()).message;};
window.moyu.onState(render);
window.moyu.onFocus(() => {if (state.emotePanel) {focusEmotes(); return;} $('preferences').hidden = true; $('composer').hidden = false; $('settings').textContent = '设置'; $('draft').focus();});
window.moyu.state().then(render);
