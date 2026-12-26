import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../../src/worker/index.mjs';
import {APP_URL,WEBHOOK_URL,webhookSecret} from '../../src/worker/commands.mjs';
const env={TELEGRAM_BOT_TOKEN:'123456:'+ 'x'.repeat(35),EDITOR_ACCESS_KEY:'a'.repeat(48)};
const privateMessage={message_id:9,chat:{id:777,type:'private'},from:{id:777},reply_to_message:{message_id:42,from:{id:123456,is_bot:true},text:'Original'}};
async function webhook(message,secret){
  return worker.fetch(new Request(WEBHOOK_URL,{method:'POST',headers:{'Content-Type':'application/json','X-Telegram-Bot-Api-Secret-Token':secret??await webhookSecret(env)},body:JSON.stringify({update_id:10,message})}),env);
}
const config=(key=env.EDITOR_ACCESS_KEY)=>new Request(APP_URL+'api/telegram',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},body:JSON.stringify({method:'configureCommands',body:{}})});
test('forged webhook cannot invoke Telegram API',async t=>{
  t.mock.method(globalThis,'fetch',()=>assert.fail('Unexpected fetch'));
  assert.equal((await webhook({...privateMessage,text:'/id'},'0'.repeat(64))).status,403);
});
test('/id returns replied-to message and chat, not command ID',async t=>{
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    assert.ok(url.endsWith('/sendMessage'));
    const body=JSON.parse(opts.body);
    assert.equal(body.chat_id,777);assert.equal(body.text,'Message ID: 42\nChat ID: 777');assert.equal(body.reply_parameters.message_id,9);
    return Response.json({ok:true});
  });
  assert.equal((await webhook({...privateMessage,text:'/id'})).status,200);
});
test('/renew creates a mini app button for the exact original target',async t=>{
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    assert.ok(url.endsWith('/sendMessage'));
    const button=JSON.parse(opts.body).reply_markup.inline_keyboard[0][0];
    const target=new URL(button.web_app.url);
    assert.equal(target.origin,new URL(APP_URL).origin);assert.equal(target.searchParams.get('renew_chat'),'777');assert.equal(target.searchParams.get('renew_id'),'42');
    assert.ok(!button.web_app.url.includes(env.EDITOR_ACCESS_KEY));
    return Response.json({ok:true});
  });
  assert.equal((await webhook({...privateMessage,text:'/renew'})).status,200);
});
test('group /renew links to private bot then /start opens original group target',async t=>{
  let stage=0;
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    if(url.endsWith('/getMe'))return Response.json({ok:true,result:{username:'writermdbot'}});
    const body=JSON.parse(opts.body);
    const button=body.reply_markup.inline_keyboard[0][0];
    if(stage++===0)assert.equal(button.url,'https://t.me/writermdbot?start=r_-100123_42');
    else assert.equal(button.web_app.url,APP_URL+'?renew_chat=-100123&renew_id=42');
    return Response.json({ok:true});
  });
  await webhook({...privateMessage,chat:{id:-100123,type:'supergroup'},text:'/renew@writermdbot'});
  await webhook({...privateMessage,text:'/start r_-100123_42',reply_to_message:undefined});
  assert.equal(stage,2);
});
test('missing reply or other author is rejected; unrelated updates ignored',async t=>{
  let replies=0;
  t.mock.method(globalThis,'fetch',async(url,opts)=>{replies++;const body=JSON.parse(opts.body);assert.ok(!body.reply_markup);return Response.json({ok:true});});
  await webhook({...privateMessage,text:'/renew',reply_to_message:undefined});
  await webhook({...privateMessage,text:'/renew',reply_to_message:{message_id:42,from:{id:888}}});
  await webhook({...privateMessage,text:'hello'});
  assert.equal(replies,2);
});
test('authenticated setup fixes webhook destination and keeps pending updates',async t=>{
  let checks=0,installed=false;
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    const b=JSON.parse(opts.body);
    if(url.endsWith('/getWebhookInfo')){checks++;return Response.json({ok:true,result:{url:installed?WEBHOOK_URL:''}});}
    if(url.endsWith('/setWebhook')){assert.equal(b.url,WEBHOOK_URL);assert.equal(b.secret_token,await webhookSecret(env));assert.equal(b.drop_pending_updates,false);installed=true;return Response.json({ok:true});}
    assert.ok(url.endsWith('/setMyCommands'));assert.deepEqual(b.commands.map(x=>x.command),['start','id','renew']);return Response.json({ok:true});
  });
  assert.equal((await worker.fetch(config('wrong'),env)).status,401);
  assert.equal((await worker.fetch(config(),env)).status,200);
  assert.equal(checks,2);
});
test('setup refuses to replace another existing webhook',async t=>{
  t.mock.method(globalThis,'fetch',async(url)=>{assert.ok(url.endsWith('/getWebhookInfo'));return Response.json({ok:true,result:{url:'https://other.example/hook'}});});
  assert.equal((await worker.fetch(config(),env)).status,502);
});
test('scheduled bootstrap never replaces an existing webhook',async t=>{
  t.mock.method(globalThis,'fetch',async(url)=>{assert.ok(url.endsWith('/getWebhookInfo'));return Response.json({ok:true,result:{url:'https://other.example/hook'}});});
  await worker.scheduled({},env);
});
test('scheduled bootstrap installs a missing webhook',async t=>{
  let installed=false;
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    if(url.endsWith('/getWebhookInfo'))return Response.json({ok:true,result:{url:installed?WEBHOOK_URL:''}});
    if(url.endsWith('/setWebhook')){assert.equal(JSON.parse(opts.body).url,WEBHOOK_URL);installed=true;}
    else assert.ok(url.endsWith('/setMyCommands'));
    return Response.json({ok:true});
  });
  await worker.scheduled({},env);assert.equal(installed,true);
});
