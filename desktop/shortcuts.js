(function(root) {
  function normalize(value) {
    const invalid = () => new Error('快捷键格式示例：Ctrl+Shift+E；使用 Ctrl / Alt / Shift 加字母、数字或 F1–F24。');
    if (typeof value !== 'string' || value.length > 70) throw invalid();
    const parts = value.trim().split('+').map(part => part.trim().toUpperCase());
    const key = parts.pop(), modifiers = parts.map(part => ({CTRL:'Control',CONTROL:'Control',ALT:'Alt',SHIFT:'Shift'})[part]);
    if (!/^(?:[A-Z0-9]|F(?:[1-9]|1[0-9]|2[0-4]))$/.test(key) || !modifiers.length ||
        modifiers.some(part => !part) || new Set(modifiers).size !== modifiers.length) throw invalid();
    return [...['Control', 'Alt', 'Shift'].filter(part => modifiers.includes(part)), key].join('+');
  }
  function matches(event, shortcut) {
    let parts;
    try {parts = normalize(shortcut).split('+');} catch {return false;}
    const key = parts.pop();
    if (event.isComposing || event.keyCode === 229 || event.metaKey || event.getModifierState?.('AltGraph')) return false;
    const eventKey = /^(?:Key[A-Z]|Digit[0-9])$/.test(event.code || '') ? event.code.replace(/^(Key|Digit)/, '') : String(event.key || '').toUpperCase();
    return eventKey === key && !!event.ctrlKey === parts.includes('Control') &&
      !!event.altKey === parts.includes('Alt') && !!event.shiftKey === parts.includes('Shift');
  }
  root.LiveMoyuShortcuts = {normalize, matches};
  if (typeof module !== 'undefined') module.exports = {normalize, matches};
})(globalThis);
