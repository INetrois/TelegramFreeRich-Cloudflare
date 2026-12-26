import {it,expect,vi} from 'vitest';
import {mergeHistory,captureSnapshot,restoreSnapshot,validMessageId} from '../../src/renderer/lib/message-history.js';
import {importMessage,richText} from '../../src/renderer/lib/message-import.js';
import {registerPhoto,discardPhoto,localPhoto} from '../../src/shared/local-photos.js';
import {serializeEditorHtml} from '../../src/shared/html-serializer.js';

it('deduplicates by chat and ID and prefers newest revision, not an older local snapshot',()=>{
  const a={chatId:'12345',messageId:8,date:1,snapshot:{html:'old'}},b={chatId:'12345',messageId:8,date:2},c={chatId:'98765',messageId:8,date:1};
  expect(mergeHistory([a],[b,c])).toEqual([b,c]);
  expect(mergeHistory([{...a,date:2}],[b,c])[0].snapshot.html).toBe('old');
  expect(validMessageId('1e3')).toBe(false);
});
it('restores original photo bytes and keyboard after a blob URL changes',()=>{
  const prev=URL.createObjectURL,rev=URL.revokeObjectURL;
  URL.createObjectURL=vi.fn().mockReturnValueOnce('blob:old').mockReturnValueOnce('blob:new');URL.revokeObjectURL=vi.fn();
  let old,newUrl;
  try{
    const blob=new Blob([new Uint8Array([255,216,255,217])],{type:'image/jpeg'});old=registerPhoto(blob);
    const keyboard=[[{label:'Site',type:'url',value:'https://example.com',style:''}]];
    const snapshot=captureSnapshot('<p>Hi</p><img src="'+old+'">',keyboard,true);
    discardPhoto(old);const restored=restoreSnapshot(snapshot);newUrl='blob:new';
    expect(restored.html).toContain('blob:new');expect(restored.keyboard).toEqual(keyboard);expect(restored.isRtl).toBe(true);
    expect(localPhoto(newUrl).blob).toBe(blob);
  }finally{if(old)discardPhoto(old);if(newUrl)discardPhoto(newUrl);URL.createObjectURL=prev;URL.revokeObjectURL=rev;}
});
it('imports Telegram rich blocks, emoji, formatting and both button placements',async()=>{
  const raw={rich_message:{blocks:[{type:'heading',size:2,text:'Title'},{type:'paragraph',text:[{type:'bold',text:'Hi & hi'},{type:'custom_emoji',custom_emoji_id:'123',alternative_text:'🙂'}]},{type:'buttons',buttons:[{text:'Open',url:'https://example.com',style:'primary'}]}]},reply_markup:{inline_keyboard:[[{text:'Copy',copy_text:{text:'test'}}]]}};
  const result=await importMessage(raw,async()=>({ok:true,result:[{custom_emoji_id:'123',file_id:'file123456',emoji:'🙂'}]}));
  expect(result.html).toContain('<h2>Title</h2>');expect(result.html).toContain('<strong>Hi &amp; hi</strong>');
  expect(result.html).toContain('emoji-id="123"');expect(result.html).toContain('data-button-row');
  expect(result.keyboard[0][0].value).toBe('test');
  expect(serializeEditorHtml(result.html).html).toContain('<tg-button-row>');
  expect(richText({type:'url',text:'bad',url:'javascript:alert(1)'})).toBe('bad');
});
it('does not silently discard unknown media when importing older messages',async()=>{
  await expect(importMessage({rich_message:{blocks:[{type:'document'}]}},async()=>({ok:true,result:[]}))).rejects.toThrow('document');
});

it('reuses older Telegram video file IDs in the rich media payload',async()=>{
  const imported=await importMessage({rich_message:{blocks:[{type:'video',video:{file_id:'video123456'}}]}},vi.fn());
  const parsed=serializeEditorHtml(imported.html);
  expect(parsed.html).toBe('<video src="tg://video?id=media_1"></video>');
  expect(parsed.storedMedia).toEqual([{id:'media_1',media:{type:'video',media:'video123456'}}]);
});
