// Telegram button data shared by editor, preview and API serializer.
export function normalizeButtonRow(input) {
  if (!Array.isArray(input) || !input.length || input.length > 4) return [];
  const row = [];
  for (const b of input) {
    if (!b || typeof b.label !== 'string' || typeof b.value !== 'string') return [];
    const label = b.label.trim(), value = b.value.trim();
    if (!label || label.length > 64 || !value) return [];
    if (b.type === 'url') {
      try {
        const url = new URL(value);
        if (!['https:', 'http:', 'tg:'].includes(url.protocol) || !url.hostname || value.length > 2048 || /[\s\u0000-\u001f]/.test(value)) return [];
      } catch { return []; }
    } else if (b.type !== 'copy_text' || value.length > 256) return [];
    row.push({label, value, type:b.type, style:['primary','success','danger'].includes(b.style)?b.style:''});
  }
  return row;
}
export function readButtonRow(raw) {
  try { return normalizeButtonRow(JSON.parse(raw)); } catch { return []; }
}
export function buildKeyboard(rows) {
  const inline_keyboard = (rows || []).map(normalizeButtonRow).filter(row=>row.length).map(row=>row.map(b=>({
    text:b.label, ...(b.style?{style:b.style}:{}),
    ...(b.type==='url'?{url:b.value}:{copy_text:{text:b.value}})
  })));
  return {inline_keyboard};
}
