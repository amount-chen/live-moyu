(function(root) {
  // Keep every wrapped native message below the existing 64 KiB transport limit.
  function chunks(catalog) {
    const parts = [[]]; let bytes = 2, count = 0;
    if (!Array.isArray(catalog?.packages)) throw new Error('表情列表格式无效');
    for (const p of catalog.packages) {
      if (p.type === 3) continue;
      for (const e of p.items || []) {
        if (++count > 2000) throw new Error('表情列表过大，请减少网页表情包后重试');
        const item = {id: e.id, name: e.name, image: e.image, available: e.available === true, group: p.name, groupIndex: p.index};
        const size = new TextEncoder().encode(JSON.stringify(item)).length + 1;
        if (size > 12000) throw new Error('表情数据格式异常');
        if (bytes + size > 24000) {parts.push([]); bytes = 2;}
        parts.at(-1).push(item); bytes += size;
      }
    }
    if (parts.length > 100) throw new Error('表情列表过大');
    return parts;
  }
  root.LiveMoyuEmoteWire = {chunks};
  if (typeof module !== 'undefined') module.exports = {chunks};
})(globalThis);
