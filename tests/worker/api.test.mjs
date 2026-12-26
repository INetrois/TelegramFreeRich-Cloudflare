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

test('verified Telegram session resolves empty chat ID; unsigned and stale sessions fail',async(t)=>{
  const {createHmac}=await import('node:crypto');
  const sign=(date,id=123456789)=>{
    const params=new URLSearchParams({auth_date:String(date),user:JSON.stringify({id,first_name:'Test'}),query_id:'abc'});
    const secret=createHmac('sha256','WebAppData').update(TOKEN).digest();
    const check=[...params].sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>k+'='+v).join('\n');
    params.set('hash',createHmac('sha256',secret).update(check).digest('hex'));
    return params.toString();
  };
  const make=(initData,chat_id='')=>new Request('https://test.example/api/telegram',{method:'POST',headers:{Authorization:'Bearer '+KEY,'Content-Type':'application/json'},body:JSON.stringify({method:'sendRichMessage',body:{chat_id,rich_message:{html:'<p>Test</p>'}},initData})});
  let calls=0;
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    calls++;
    assert.equal(JSON.parse(opts.body).chat_id,123456789);
    assert.ok(!('initData' in JSON.parse(opts.body)));
    return Response.json({ok:true});
  });
  const now=Math.floor(Date.now()/1000), valid=sign(now);
  assert.equal((await worker.fetch(make(valid),env)).status,200);
  assert.equal((await worker.fetch(make(valid.replace('123456789','123456780')),env)).status,400);
  assert.equal((await worker.fetch(make(sign(now-90000)),env)).status,400);
  assert.equal((await worker.fetch(make(''),env)).status,400);
  assert.equal((await worker.fetch(make(valid+'&user=%7B%22id%22%3A42%7D'),env)).status,400);
  assert.equal(calls,1);
});

test('emoji-only grant survives relaunch but cannot send, configure or authorize another user',async(t)=>{
  const {createHmac}=await import('node:crypto');
  const sign=(id,date=Math.floor(Date.now()/1000))=>{
    const params=new URLSearchParams({auth_date:String(date),user:JSON.stringify({id}),query_id:'abc'});
    const secret=createHmac('sha256','WebAppData').update(TOKEN).digest();
    const check=[...params].sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>k+'='+v).join('\n');
    params.set('hash',createHmac('sha256',secret).update(check).digest('hex'));
    return params.toString();
  };
  const make=(method,body,initData,emojiGrant='',key='')=>new Request('https://test.example/api/telegram',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({method,body,initData,emojiGrant})});
  t.mock.method(globalThis,'fetch',async(url)=>{
    if(url.endsWith('/getMe'))return Response.json({ok:true,result:{username:'testbot'}});
    if(url.endsWith('/getStickerSet'))return Response.json({ok:true,result:{stickers:[]}});
    if(url.endsWith('/getFile'))return Response.json({ok:true,result:{file_path:'stickers/file.tgs',file_size:3}});
    if(url.includes('/file/bot'))return new Response(new Uint8Array([1,2,3]));
    assert.fail('Unexpected Telegram method '+url);
  });
  const first=sign(111);
  const unlocked=await (await worker.fetch(make('getMe',{},first,'',KEY),env)).json();
  assert.match(unlocked.emoji_grant,/^\d{10}\.[a-f0-9]{64}$/);
  const grant=unlocked.emoji_grant;
  const reopened=sign(111,Math.floor(Date.now()/1000)-5);
  const pack=()=>make('getStickerSet',{name:'Example'},reopened,grant);
  assert.equal((await worker.fetch(pack(),env)).status,200);
  assert.equal((await worker.fetch(make('emojiMedia',{file_id:'fileId_123'},reopened,grant),env)).status,200);
  assert.equal((await worker.fetch(make('sendRichMessage',{chat_id:'111'},reopened,grant),env)).status,401);
  assert.equal((await worker.fetch(make('configureMenu',{},reopened,grant),env)).status,401);
  assert.equal((await worker.fetch(make('getMe',{},reopened,grant),env)).status,401);
  assert.equal((await worker.fetch(make('getStickerSet',{name:'Example'},sign(222),grant),env)).status,401);
  assert.equal((await worker.fetch(make('getStickerSet',{name:'Example'},'',grant),env)).status,401);
  assert.equal((await worker.fetch(make('getStickerSet',{name:'Example'},sign(111,Math.floor(Date.now()/1000)-90000),grant),env)).status,401);
  assert.equal((await worker.fetch(make('getStickerSet',{name:'Example'},reopened,grant.slice(0,-1)+(grant.endsWith('a')?'b':'a')),env)).status,401);
  assert.equal((await worker.fetch(pack(),{...env,EDITOR_ACCESS_KEY:'b'.repeat(48)})).status,401);
  assert.equal((await (await worker.fetch(make('getMe',{},'','',KEY),env)).json()).emoji_grant,undefined);
});

test('gallery photos are forwarded as Telegram multipart attachments for rich send and edit',async(t)=>{
  const id='a'.repeat(32);
  const jpeg=new Uint8Array([255,216,255,224,1,2,255,217]);
  const html='<p>Photo</p><img src="tg://photo?id='+id+'"/>';
  const make=(method='sendRichMessage',key=KEY,body={chat_id:'@channel',rich_message:{html}},file=new Blob([jpeg],{type:'image/jpeg'}),field='photo_'+id)=>{
    const form=new FormData();
    form.set('payload',JSON.stringify({method,body}));
    form.append(field,file,'photo.jpg');
    return new Request('https://test.example/api/telegram',{method:'POST',headers:{Authorization:'Bearer '+key},body:form});
  };
  let calls=0;
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    calls++;
    assert.ok(url.endsWith('/sendRichMessage')||url.endsWith('/editMessageText'));
    const form=options.body;
    assert.ok(form instanceof FormData);
    assert.equal(form.get('chat_id'),'@channel');
    assert.deepEqual(JSON.parse(form.get('rich_message')),{html,media:[{id,media:{type:'photo',media:'attach://photo_'+id}}]});
    assert.deepEqual(new Uint8Array(await form.get('photo_'+id).arrayBuffer()),jpeg);
    return Response.json({ok:true,result:{message_id:123}});
  });
  assert.equal((await worker.fetch(make(),env)).status,200);
  assert.equal((await worker.fetch(make('editMessageText',KEY,{chat_id:'@channel',message_id:123,rich_message:{html}}),env)).status,200);
  assert.equal((await worker.fetch(make('sendRichMessage','wrong'),env)).status,401);
  assert.equal((await worker.fetch(make('sendRichMessageDraft'),env)).status,400);
  assert.equal((await worker.fetch(make('sendRichMessage',KEY,{chat_id:'@channel',rich_message:{html:'<p>Missing photo</p>'}}),env)).status,400);
  assert.equal((await worker.fetch(make('sendRichMessage',KEY,undefined,new Blob(['not jpeg'],{type:'image/jpeg'})),env)).status,400);
  assert.equal((await worker.fetch(make('sendRichMessage',KEY,undefined,new Blob([new Uint8Array(2*1024*1024+1)],{type:'image/jpeg'})),env)).status,400);
  assert.equal((await worker.fetch(make('sendRichMessage',KEY,undefined,undefined,'unexpected'),env)).status,400);
  assert.equal(calls,2);
});

test('lookup by ID forwards only to the verified private chat, then deletes only the temporary copy',async(t)=>{
  const {createHmac}=await import('node:crypto');
  const params=new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)),user:JSON.stringify({id:123456789})});
  const secret=createHmac('sha256','WebAppData').update(TOKEN).digest();
  params.set('hash',createHmac('sha256',secret).update([...params].sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>k+'='+v).join('\n')).digest('hex'));
  const make=(initData=params.toString(),key=KEY,body={chat_id:'@channel',message_id:42})=>new Request('https://test.example/api/telegram',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({method:'lookupMessage',body,initData})});
  let calls=[];
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    const body=JSON.parse(opts.body);calls.push([url.split('/').pop(),body]);
    if(url.endsWith('/forwardMessage'))return Response.json({ok:true,result:{message_id:901,chat:{id:123456789},rich_message:{blocks:[{type:'paragraph',text:'Hello'}]}}});
    if(url.endsWith('/deleteMessage'))return Response.json({ok:true,result:true});
    assert.fail('Unexpected API call');
  });
  assert.equal((await worker.fetch(make(''),env)).status,403);
  assert.equal((await worker.fetch(make(undefined,'wrong'),env)).status,401);
  assert.equal((await worker.fetch(make(undefined,KEY,{chat_id:'@channel',message_id:-1}),env)).status,400);
  const result=await (await worker.fetch(make(),env)).json();
  assert.equal(result.result.chatId,'@channel');assert.equal(result.result.messageId,42);assert.equal(result.result.cleaned,true);
  assert.deepEqual(calls,[['forwardMessage',{chat_id:123456789,from_chat_id:'@channel',message_id:42,disable_notification:true}],['deleteMessage',{chat_id:123456789,message_id:901}]]);
});
