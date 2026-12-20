import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { ButtonRow } from '../../src/renderer/components/extensions.js';
import { normalizeButtonRow, buildKeyboard } from '../../src/shared/message-buttons.js';
import { serializeEditorHtml, buildRichMessageBody, buildEditBody, buildDraftBody } from '../../src/shared/html-serializer.js';
import { parseAllBlocks } from '../../src/shared/block-parser.js';

const row=[
  {label:'Open & go',type:'url',value:'https://t.me/test?a=1&b=2',style:'success'},
  {label:'Copy',type:'copy_text',value:'"Hello"',style:'primary'}
];
describe('message buttons',()=>{
  it('serializes an actual TipTap row and parses its preview',()=>{
    const editor=new Editor({extensions:[StarterKit,ButtonRow],content:'<p>Hello</p>'});
    editor.commands.setTextSelection(6);
    expect(editor.commands.insertContent({type:'buttonRow',attrs:{buttons:row}})).toBe(true);
    const html=editor.getHTML();
    const {html:rich}=serializeEditorHtml(html);
    expect(rich).toContain('<tg-button-row><tg-button type="url" style="success" url="https://t.me/test?a=1&amp;b=2">Open &amp; go</tg-button><tg-button type="copy_text" style="primary" text="&quot;Hello&quot;">Copy</tg-button></tg-button-row>');
    const doc=new DOMParser().parseFromString(html,'text/html');
    expect(parseAllBlocks(doc.body)).toContainEqual({type:'buttonRow',buttons:row});
    editor.destroy();
  });
  it('builds Telegram inline keyboard for send and edit',()=>{
    const reply_markup={inline_keyboard:[[{text:'Open & go',style:'success',url:row[0].value},{text:'Copy',style:'primary',copy_text:{text:'"Hello"'}}]]};
    expect(buildKeyboard([row])).toEqual(reply_markup);
    expect(buildRichMessageBody('<p>hi</p>','',{keyboard:[row]})).toEqual({chat_id:'',rich_message:{html:'<p>hi</p>'},reply_markup});
    expect(buildEditBody('<p>hi</p>','',1,{keyboard:[row]}).reply_markup).toEqual(reply_markup);
    expect(buildDraftBody('<p>hi</p>','',1).chat_id).toBe('');
  });
  it('rejects executable URLs, empty labels, invalid copy text and oversized rows',()=>{
    for(const value of ['javascript:alert(1)','data:text/html,hi','https://','file:///secret','https://evil.com/a b']) expect(normalizeButtonRow([{...row[0],value}])).toEqual([]);
    expect(normalizeButtonRow([{...row[0],label:''}])).toEqual([]);
    expect(normalizeButtonRow([{...row[1],value:'x'.repeat(257)}])).toEqual([]);
    expect(normalizeButtonRow(Array(5).fill(row[0]))).toEqual([]);
  });
});
