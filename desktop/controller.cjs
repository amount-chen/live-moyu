const {randomUUID} = require('node:crypto');
class Controller {
  constructor(transport, changed, timers = globalThis) {
    this.transport = transport; this.changed = changed; this.timers = timers;
    this.state = {connected: false, ready: false, title: '', room: '', message: '请启动 Edge 并绑定直播间'};
    this.pending = null; this.uncertain = false;
    this.catalogRequest = null; this.catalog = null;
  }
  update(state) {this.state = {...this.state, ...state}; this.changed();}
  receive(message) {
    if (message.type === 'state') {
      if (message.ready !== true || String(message.revision || '') !== this.state.revision) {
        this.catalog = null; this.finishCatalog(new Error('直播间或页面已变化，请重新读取表情'));
      }
      this.update({connected: true, ready: message.ready === true, title: String(message.title || '').slice(0, 200),
        room: String(message.room || ''), revision: String(message.revision || ''), emotes: message.emotes === true, message: String(message.message || '').slice(0, 250)});
    } else if (message.type === 'result' && message.id === this.pending?.id) {
      const status = ['accepted', 'failed', 'unknown'].includes(message.status) ? message.status : 'unknown';
      this.finish({status, message: String(message.message || '发送结果未确认').slice(0, 250)});
    } else if (message.id === this.catalogRequest?.id && message.type === 'emote-list-error') {
      this.finishCatalog(new Error(String(message.message || '读取表情失败').slice(0, 250)));
    } else if (message.id === this.catalogRequest?.id && message.type === 'emote-list-part') {
      this.catalogPart(message);
    }
  }
  finish(result) {
    if (!this.pending) return;
    const pending = this.pending; this.pending = null;
    this.timers.clearTimeout(pending.timer);
    this.uncertain = result.status === 'unknown';
    this.changed(); pending.resolve(result);
  }
  disconnect() {
    this.catalog = null; this.finishCatalog(new Error('连接已断开，请重新读取表情'));
    this.update({connected: false, ready: false, message: '连接已断开，请打开 Edge 并重新连接'});
    this.finish({status: 'unknown', message: '连接中断，发送结果未确认。请核对直播间后再发送。'});
  }
  loadEmotes() {
    if (!this.state.connected || !this.state.ready) return Promise.reject(new Error('直播间未连接'));
    if (!this.state.emotes) return Promise.reject(new Error('请更新 Edge 连接器至 0.3.0，并刷新直播页后重新绑定'));
    if (this.pending || this.catalogRequest) return Promise.reject(new Error('已有操作正在进行，请稍候'));
    this.catalog = null;
    return new Promise((resolve, reject) => {
      const id = randomUUID();
      this.catalogRequest = {id, revision: this.state.revision, resolve, reject, parts: new Map(), count: 0,
        timer: this.timers.setTimeout(() => this.finishCatalog(new Error('读取表情超时，请重试')), 16000)};
      this.changed();
      try {this.transport({type: 'emote-list', id, revision: this.state.revision});} catch {this.disconnect();}
    });
  }
  finishCatalog(error, result) {
    const p = this.catalogRequest; if (!p) return;
    this.catalogRequest = null; this.timers.clearTimeout(p.timer);
    if (error) p.reject(error); else {this.catalog = result; p.resolve(result);}
    this.changed();
  }
  catalogPart(m) {
    const p = this.catalogRequest;
    try {
      if (m.revision !== p.revision || m.revision !== this.state.revision || !Number.isInteger(m.total) || m.total < 1 || m.total > 100 ||
        !Number.isInteger(m.part) || m.part < 0 || m.part >= m.total || (p.total && p.total !== m.total) || p.parts.has(m.part) || !Array.isArray(m.items)) throw new Error('表情列表发生变化，请重新读取');
      p.total = m.total; p.count += m.items.length;
      if (p.count > 2000) throw new Error('表情列表过大');
      const items = m.items.map(e => {
        if (typeof e.id !== 'string' || !e.id || e.id.length > 160 || typeof e.name !== 'string' || e.name.length > 100 ||
          typeof e.group !== 'string' || e.group.length > 80 || !Number.isInteger(e.groupIndex) || e.groupIndex < 0 || e.groupIndex >= 40 ||
          typeof e.image !== 'string' || e.image.length > 2048) throw new Error('表情数据格式无效');
        const u = new URL(e.image);
        if (u.protocol !== 'https:' || !u.hostname.endsWith('.hdslb.com') || u.username || u.password) throw new Error('表情图片地址无效');
        return {id: e.id, name: e.name, group: e.group, groupIndex: e.groupIndex, image: u.href, available: e.available === true};
      });
      p.parts.set(m.part, items);
      if (p.parts.size === m.total) {
        const all = [...p.parts.entries()].sort((a,b) => a[0]-b[0]).flatMap(([, items]) => items);
        this.finishCatalog(null, {revision: p.revision, items: all});
      }
    } catch (error) {this.catalog = null; this.finishCatalog(error);}
  }
  sendEmote(id, revision) {
    if (!this.catalog || this.catalog.revision !== revision || revision !== this.state.revision ||
      this.catalog.items.filter(e => e.id === id && e.available).length !== 1) return Promise.resolve({status: 'failed', message: '表情选择已失效，请重新读取'});
    return this.submit({kind: 'emote', emoteId: id});
  }
  send(text) {
    if (typeof text !== 'string' || !text.trim() || text.length > 500) return Promise.resolve({status: 'failed', message: '请输入 1–500 个字符'});
    return this.submit({text});
  }
  submit(payload) {
    if (this.pending) return Promise.resolve({status: 'failed', message: '正在发送，请稍候'});
    if (this.catalogRequest) return Promise.resolve({status: 'failed', message: '正在读取表情，请稍候'});
    if (this.uncertain) return Promise.resolve({status: 'unknown', message: '请先核对上次发送结果'});
    if (!this.state.connected || !this.state.ready) return Promise.resolve({status: 'failed', message: '直播间未连接'});
    return new Promise(resolve => {
      const id = randomUUID();
      this.pending = {id, resolve, timer: this.timers.setTimeout(() => this.finish({status: 'unknown', message: '等待结果超时，请核对直播间。不会自动重发。'}), payload.kind === 'emote' ? 24000 : 16000)};
      this.changed();
      try {this.transport({type: 'send', id, ...payload, revision: this.state.revision});}
      catch {this.disconnect();}
    });
  }
}
module.exports = {Controller};
