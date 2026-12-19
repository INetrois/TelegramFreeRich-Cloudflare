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
    }));
  return { name: result.name, title: result.title || result.name, stickers };
}
