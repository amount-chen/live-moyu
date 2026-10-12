const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
function fixture() {
  let bounds = {x: 1580, y: 996, width: 320, height: 64}, hidden = false;
  const area = {x: 0, y: 0, width: 1920, height: 1080};
  const mockWin = {getBounds: () => ({...bounds}), setBounds: b => {bounds = {...b};}, webContents: {send() {}},
    isDestroyed: () => false, isFocused: () => false, hide: () => {hidden = true;}};
  const context = vm.createContext({__dirname: path.resolve('desktop'), process, setTimeout, clearTimeout, Buffer,
    mockWin, require: name => {
      if (name === 'electron') return {app: {requestSingleInstanceLock: () => false, quit() {}, on() {}}, screen: {getDisplayMatching: () => ({workArea: area})}};
      if (name === 'node:fs') return {...fs, writeFileSync() {}};
      if (name.startsWith('./')) return require(path.resolve('desktop', name));
      return require(name);
    }});
  vm.runInContext(fs.readFileSync('desktop/main.cjs', 'utf8'), context);
  vm.runInContext('win=mockWin;config={compact:true};', context);
  return {run: s => vm.runInContext(s, context), bounds: () => bounds, move: (x,y) => {bounds.x += x; bounds.y += y;}, hidden: () => hidden};
}
test('actual main-window emote expansion clamps to screen and restores compact position without changing preference', () => {
  const f = fixture(), original = {...f.bounds()};
  f.run('setEmotePanel(true)'); assert.equal(f.run('config.compact'), true);
  assert.ok(f.bounds().x+f.bounds().width<=1920); assert.ok(f.bounds().y+f.bounds().height<=1080);
  f.run('setEmotePanel(false)'); assert.deepEqual(f.bounds(), original);
});
test('moving emote panel carries position delta back and hide restores compact dimensions', async () => {
  const f = fixture(); f.run('setEmotePanel(true)'); f.move(-200,-100);
  await f.run('hide()'); assert.equal(f.hidden(), true);
  assert.deepEqual(f.bounds(), {x:1380,y:896,width:320,height:64}); assert.equal(f.run('emotePanelOpen'), false);
});
