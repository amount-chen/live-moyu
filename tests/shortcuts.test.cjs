const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const {normalize, matches} = require('../desktop/shortcuts.js');

test('shortcut matching normalizes aliases and requires exact modifiers without intercepting IME input', () => {
  assert.equal(normalize(' shift + ctrl + e '), 'Control+Shift+E');
  assert.equal(normalize('Alt+f12'), 'Alt+F12');
  const event = {key:'E', code:'KeyE', ctrlKey:true, shiftKey:true};
  assert.equal(matches(event, 'Shift+Ctrl+E'), true);
  assert.equal(matches(event, 'Control+E'), false);
  assert.equal(matches({...event, altKey:true}, 'Control+Shift+E'), false);
  assert.equal(matches({...event, metaKey:true}, 'Control+Shift+E'), false);
  assert.equal(matches({...event, isComposing:true}, 'Control+Shift+E'), false);
  assert.equal(matches({...event, keyCode:229}, 'Control+Shift+E'), false);
  assert.equal(matches({...event, getModifierState: () => true}, 'Control+Shift+E'), false);
  assert.equal(matches({key:'!', code:'Digit1', ctrlKey:true, shiftKey:true}, 'Ctrl+Shift+1'), true);
  assert.equal(matches({key:'F12', altKey:true}, 'Alt+F12'), true);
  for (const value of ['', 'E', 'Ctrl+Ctrl+E', 'Ctrl+Control+E', 'Win+E', 'Ctrl+Enter', 'Alt+F25', {}, null]) assert.throws(() => normalize(value));
});

function fixture(savedConfig = {shortcut:'Control+Alt+B'}) {
  let disk = JSON.stringify(savedConfig), writeFails = false;
  const registered = new Set();
  const context = vm.createContext({__dirname:path.resolve('desktop'), process, setTimeout, clearTimeout, Buffer, require: name => {
    if (name === 'electron') return {app:{requestSingleInstanceLock: () => false, quit() {}, on() {}}, globalShortcut: {
      isRegistered: value => registered.has(normalize(value)),
      register: value => {registered.add(normalize(value)); return true;},
      unregister: value => registered.delete(normalize(value))
    }};
    if (name === 'node:fs') return {...fs, writeFileSync: (_file, text) => {if(writeFails) throw new Error('disk full'); disk=text;}, readFileSync: () => disk};
    if (name.startsWith('./')) return require(path.resolve('desktop', name));
    return require(name);
  }});
  vm.runInContext(fs.readFileSync('desktop/main.cjs','utf8'), context);
  const run = code => vm.runInContext(code, context);
  run('configFile="settings.json";config=JSON.parse(fs.readFileSync(configFile,"utf8"));');
  return {run, registered, saved:()=>JSON.parse(disk), failWrites:()=>{writeFails=true;}};
}

test('emote shortcut persists, loads after restart and preserves other preferences', () => {
  const f = fixture({shortcut:'Control+Alt+B', theme:'dark', compact:true});
  assert.equal(f.run('state().emoteShortcut'), 'Control+E');
  f.run('saveEmoteShortcut("shift+ctrl+j")');
  assert.equal(f.saved().emoteShortcut, 'Control+Shift+J');
  assert.equal(f.saved().theme, 'dark'); assert.equal(f.saved().compact, true);
  assert.equal(f.registered.size, 0, 'local emote shortcut must not register a global shortcut');
  const restarted = fixture(f.saved());
  assert.equal(restarted.run('state().emoteShortcut'), 'Control+Shift+J');
  assert.equal(matches({key:'e',ctrlKey:true}, restarted.run('state().emoteShortcut')), false);
  assert.equal(matches({key:'j',ctrlKey:true,shiftKey:true}, restarted.run('state().emoteShortcut')), true);
});

test('conflicting, reserved or unsaved shortcuts leave the previous effective setting intact', () => {
  const f = fixture();
  f.run('registerShortcut("Control+Alt+B")');
  for (const value of ['Alt+Ctrl+B', 'ctrl+r', 'Alt+F4', 'E']) {
    assert.throws(() => f.run(`saveEmoteShortcut(${JSON.stringify(value)})`));
    assert.equal(f.run('state().emoteShortcut'), 'Control+E');
  }
  f.run('saveEmoteShortcut("Ctrl+Shift+J")');
  assert.throws(() => f.run('registerShortcut("Shift+Ctrl+J")'), /不能与表情/);
  assert.deepEqual([...f.registered], ['Control+Alt+B']);
  const original = f.saved(); f.failWrites();
  assert.throws(() => f.run('saveEmoteShortcut("Ctrl+K")'), /保存失败/);
  assert.equal(f.run('state().emoteShortcut'), 'Control+Shift+J');
  assert.throws(() => f.run('registerShortcut("Control+Alt+N")'), /保存失败/);
  assert.equal(f.run('state().shortcut'), 'Control+Alt+B');
  assert.deepEqual([...f.registered], ['Control+Alt+B']);
  assert.deepEqual(f.saved(), original);
});

test('saving an alias of the current global shortcut keeps its registration', () => {
  const f = fixture({shortcut:'Ctrl+Alt+B'});
  f.registered.add('Control+Alt+B');
  f.run('registerShortcut("Control+Alt+B")');
  assert.deepEqual([...f.registered], ['Control+Alt+B']);
  assert.equal(f.saved().shortcut, 'Control+Alt+B');
});
