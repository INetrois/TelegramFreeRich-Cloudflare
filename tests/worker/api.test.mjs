import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../../src/worker/index.mjs';
const KEY='a'.repeat(48);
const TOKEN='123456:'+ 'x'.repeat(35);
const env={EDITOR_ACCESS_KEY:KEY,TELEGRAM_BOT_TOKEN:TOKEN,ASSETS:{fetch:()=>new Response('editor')}};
const req=(method='getMe',body={},key=KEY,origin='https://test.example',path='/api/telegram')=>new Request('https://test.example'+path,{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json',Origin:origin},body:JSON.stringify({method,body})});
test('static assets',async()=>assert.equal(await (await worker.fetch(new Request('https://test.example/'),env)).text(),'editor'));
test('requires secrets',async()=>assert.equal((await worker.fetch(req(),{})).status,503));
test('requires correct key',async()=>assert.equal((await worker.fetch(req('getMe',{},'wrong'),env)).status,401));
test('cross origin blocked',async()=>assert.equal((await worker.fetch(req('getMe',{},KEY,'https://evil.example'),env)).status,403));
test('only approved methods',async()=>assert.equal((await worker.fetch(req('setWebhook'),env)).status,400));
test('paid broadcast blocked',async()=>assert.equal((await worker.fetch(req('sendRichMessage',{chat_id:'@channel',allow_paid_broadcast:true}),env)).status,400));
test('invalid chat rejected',async()=>assert.equal((await worker.fetch(req('sendRichMessage',{chat_id:'https://bad.example'}),env)).status,400));
test('oversized payload rejected',async()=>assert.equal((await worker.fetch(req('sendRichMessage',{chat_id:'@channel',rich_message:{html:'x'.repeat(530000)}}),env)).status,400));
test('only known API path',async()=>assert.equal((await worker.fetch(req('getMe',{},KEY,'https://test.example','/api/other'),env)).status,404));
test('authorized rich message forwarded without exposing token',async(t)=>{
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,'https://api.telegram.org/bot'+TOKEN+'/sendRichMessage');
    assert.deepEqual(JSON.parse(options.body),{chat_id:'@channel',rich_message:{html:'<h1>Test</h1>'}});
    return Response.json({ok:true,result:{message_id:22,redaction: TOKEN}});
  });
  const result=await worker.fetch(req('sendRichMessage',{chat_id:'@channel',rich_message:{html:'<h1>Test</h1>'}}),env);
  assert.equal(result.status,200);
  assert.equal(result.headers.get('cache-control'),'no-store');
  assert.equal((await result.json()).result.redaction,'[redacted]');
});
test('emoji pack lookup requires validated name and no chat ID',async(t)=>{
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,'https://api.telegram.org/bot'+TOKEN+'/getStickerSet');
    assert.deepEqual(JSON.parse(options.body),{name:'Example_pack'});
    return Response.json({ok:true,result:{sticker_type:'custom_emoji',stickers:[]}});
  });
  assert.equal((await worker.fetch(req('getStickerSet',{name:'https://example.org'}),env)).status,400);
  const res=await worker.fetch(req('getStickerSet',{name:'Example_pack'}),env);
  assert.equal(res.status,200);
});
test('emoji preview does not expose bot token or accept unrelated file path',async(t)=>{
  t.mock.method(globalThis,'fetch',async()=>Response.json({ok:true,result:{file_path:'documents/secret.pdf'}}));
  assert.equal((await worker.fetch(req('emojiPreview',{file_id:'invalid file'}),env)).status,400);
  assert.equal((await worker.fetch(req('emojiPreview',{file_id:'fileId_123'}),env)).status,404);
});
test('valid static emoji thumbnail returned as an image data URI',async(t)=>{
  let calls=0;
  t.mock.method(globalThis,'fetch',async(url)=>{
    calls++;
    if(calls===1) return Response.json({ok:true,result:{file_path:'stickers/file_1.webp',file_size:3}});
    assert.equal(url,'https://api.telegram.org/file/bot'+TOKEN+'/stickers/file_1.webp');
    return new Response(new Uint8Array([1,2,3]));
  });
  const result=await (await worker.fetch(req('emojiPreview',{file_id:'fileId_123'}),env)).json();
  assert.deepEqual(result,{ok:true,result:'data:image/webp;base64,AQID'});
});

test('animated emoji media stays behind authenticated API and supports TGS files',async(t)=>{
  t.mock.method(globalThis,'fetch',async(url)=>{
    if(url.endsWith('/getFile'))return Response.json({ok:true,result:{file_path:'stickers/file_1.tgs',file_size:3}});
    return new Response(new Uint8Array([1,2,3]));
  });
  assert.equal((await worker.fetch(req('emojiPreview',{file_id:'fileId_123'}),env)).status,404);
  const response=await worker.fetch(req('emojiMedia',{file_id:'fileId_123'}),env);
  assert.deepEqual(await response.json(),{ok:true,result:'data:application/x-tgsticker;base64,AQID'});
  assert.equal((await worker.fetch(req('emojiMedia',{file_id:'fileId_123'},'bad'),env)).status,401);
});
test('configureMenu only configures the fixed web app on production',async(t)=>{
  let calls=0;
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    calls++;
    if(url.endsWith('setChatMenuButton')){
      assert.deepEqual(JSON.parse(opts.body),{menu_button:{type:'web_app',text:'Редактор',web_app:{url:'https://telegramfreerich-cloudflare.netrois.workers.dev/'}}});
      return Response.json({ok:true,result:true});
    }
    assert.ok(url.endsWith('getChatMenuButton'));
    return Response.json({ok:true,result:{type:'web_app',text:'Редактор',web_app:{url:'https://telegramfreerich-cloudflare.netrois.workers.dev/'}}});
  });
  const make=(body={},key=KEY)=>new Request('https://telegramfreerich-cloudflare.netrois.workers.dev/api/telegram',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},body:JSON.stringify({method:'configureMenu',body})});
  assert.equal((await worker.fetch(req('configureMenu'),env)).status,400);
  assert.equal((await worker.fetch(make({url:'https://evil.example'}),env)).status,400);
  assert.equal((await worker.fetch(make({},'wrong'),env)).status,401);
  assert.equal((await worker.fetch(make(),env)).status,200);
  assert.equal(calls,2);
});
