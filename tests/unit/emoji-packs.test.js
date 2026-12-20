import { describe, it, expect } from 'vitest';
import { packName, normalizePack, emojiDelivery } from '../../src/renderer/lib/emoji-packs.js';
import { serializeEditorHtml } from '../../src/shared/html-serializer.js';
describe('custom emoji',()=>{
  it('accepts only real Telegram emoji pack links and names',()=>{
    expect(packName('https://t.me/addemoji/Pack_1')).toBe('Pack_1');
    expect(packName('t.me/addemoji/Pack_1')).toBe('Pack_1');
    expect(packName('https://evil.example/addemoji/Pack_1')).toBeNull();
    expect(packName('https://t.me/addstickers/Pack_1')).toBeNull();
  });
  it('keeps only custom emoji with valid ID and alternative',()=>{
    expect(normalizePack({sticker_type:'regular',stickers:[]})).toBeNull();
    const p=normalizePack({sticker_type:'custom_emoji',name:'test',stickers:[{custom_emoji_id:'123',emoji:'🙂',thumbnail:{file_id:'thumbnail1'}},{custom_emoji_id:'bad',emoji:'😎'}]});
    expect(p.stickers).toEqual([{id:'123',emoji:'🙂',thumbnail:'thumbnail1'}]);
  });
  it('preserves valid emoji ID without treating it as markup',()=>{
    expect(serializeEditorHtml('<p><tg-emoji emoji-id="123">🙂</tg-emoji></p>').html).toContain('<tg-emoji emoji-id="123">🙂</tg-emoji>');
    expect(serializeEditorHtml('<p><tg-emoji emoji-id="bad">🙂</tg-emoji></p>').html).not.toContain('emoji-id');
  });
});

import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { CustomEmoji } from '../../src/renderer/components/extensions.js';
it('inserts and serializes a Telegram custom emoji as a real editor node',()=>{
  const editor=new Editor({extensions:[StarterKit,CustomEmoji],content:'<p>hello</p>'});
  try {
    expect(editor.commands.insertContentAt(6,{type:'customEmoji',attrs:{emojiId:'1234',emoji:'🙂'}})).toBe(true);
    const html=editor.getHTML();
    expect(html).toContain('emoji-id="1234"');
    expect(serializeEditorHtml(html).html).toContain('<tg-emoji emoji-id="1234">🙂</tg-emoji>');
  } finally {editor.destroy();}
});

it('detects when a sent message returned fallback emoji instead of custom IDs',()=>{
  const html='<p><tg-emoji emoji-id="123">🙂</tg-emoji><tg-emoji emoji-id="123">🙂</tg-emoji><tg-emoji emoji-id="456">😎</tg-emoji></p>';
  expect(emojiDelivery(html,{rich_message:{blocks:[{type:'paragraph',text:[{type:'custom_emoji',custom_emoji_id:'123',alternative_text:'🙂'},'🙂',{type:'custom_emoji',custom_emoji_id:'456',alternative_text:'😎'}]}]}})).toEqual({requested:3,kept:2});
  expect(emojiDelivery(html,{rich_message:{blocks:[{type:'paragraph',text:'🙂🙂😎'}]}})).toEqual({requested:3,kept:0});
  expect(emojiDelivery(html,true)).toBeNull();
  expect(emojiDelivery('<p>hello</p>',{text:'hello'})).toBeNull();
});

import { parseInlineSegments, hasFormatting } from '../../src/shared/inline-parser.js';
it('keeps custom emoji preview metadata separate from message markup',()=>{
  const html='<p>before <tg-emoji emoji-id="123" data-emoji-file="abc123xyz" data-emoji-format="tgs" data-emoji-thumbnail="thumb12345">🙂</tg-emoji> after</p>';
  const root=new DOMParser().parseFromString(html,'text/html').querySelector('p');
  const segments=parseInlineSegments(root);
  expect(hasFormatting(segments)).toBe(true);
  expect(segments[1].customEmoji).toEqual({id:'123',emoji:'🙂',thumbnail:'thumb12345',fileId:'abc123xyz',format:'tgs'});
  expect(serializeEditorHtml(html).html).toBe('<p>before <tg-emoji emoji-id="123">🙂</tg-emoji> after</p>');
});
