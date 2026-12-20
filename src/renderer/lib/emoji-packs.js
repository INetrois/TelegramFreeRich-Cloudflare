export function packName(input) {
  const value = String(input || '').trim();
  if (/^[A-Za-z0-9_]{1,64}$/.test(value)) return value;
  try {
    const url = new URL(value.startsWith('https://') ? value : 'https://' + value);
    if (!['t.me', 'telegram.me'].includes(url.hostname) || url.username || url.password || url.port) return null;
    const match = url.pathname.match(/^\/addemoji\/([A-Za-z0-9_]{1,64})\/?$/);
    return match ? match[1] : null;
  } catch { return null; }
}
export function normalizePack(result) {
  if (!result || result.sticker_type !== 'custom_emoji' || !Array.isArray(result.stickers)) return null;
  const stickers = result.stickers.filter(s => /^\d{1,24}$/.test(s.custom_emoji_id || '') && s.emoji)
    .slice(0,200).map(s => ({
      id: s.custom_emoji_id, emoji: s.emoji,
      thumbnail: s.thumbnail?.file_id || (!s.is_animated && !s.is_video ? s.file_id : ''),
      ...(s.is_animated || s.is_video ? {fileId:s.file_id,format:s.is_animated?'tgs':'webm'} : {}),
    }));
  return { name: result.name, title: result.title || result.name, stickers };
}

// Telegram may accept a rich message but remove custom emoji in the returned
// message. Compare IDs instead of assuming a successful send kept the emojis.
export function emojiDelivery(html, result) {
  const wanted = [...String(html || '').matchAll(/<tg-emoji emoji-id="(\d{1,24})">/g)].map(m => m[1]);
  if (!wanted.length || !result || typeof result !== 'object') return null;
  // Some methods return true instead of a Message, so there is nothing to verify.
  if (!result.rich_message && !('text' in result) && !('entities' in result)) return null;
  const received = new Map();
  function walk(value) {
    if (!value || typeof value !== 'object') return;
    if (value.type === 'custom_emoji' && typeof value.custom_emoji_id === 'string') {
      const id = value.custom_emoji_id;
      received.set(id, (received.get(id) || 0) + 1);
    }
    for (const child of Object.values(value)) walk(child);
  }
  // Prefer rich content so a conventional text representation isn't double-counted.
  walk(result.rich_message || result.entities || []);
  let kept = 0;
  for (const id of wanted) {
    const count = received.get(id) || 0;
    if (count) { kept++; received.set(id, count - 1); }
  }
  return { requested: wanted.length, kept };
}
