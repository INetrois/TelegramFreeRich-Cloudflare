// Webhook receives only Telegram-authenticated updates. No editor credential
// is ever included in links or returned by these commands.
export const APP_URL='https://telegramfreerich-cloudflare.netrois.workers.dev/';
export const WEBHOOK_URL=APP_URL+'api/webhook';
export async function webhookSecret(env){
  const enc=new TextEncoder();
  const key=await crypto.subtle.importKey('raw',enc.encode(env.EDITOR_ACCESS_KEY),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode('telegram-webhook-v1:'+env.TELEGRAM_BOT_TOKEN))),v=>v.toString(16).padStart(2,'0')).join('');
}
const validChat=id=>Number.isSafeInteger(id)&&id!==0;
const validMessage=id=>Number.isSafeInteger(id)&&id>0;
function editorButton(chat,id){
  const url=new URL(APP_URL);
  url.searchParams.set('renew_chat',String(chat));
  url.searchParams.set('renew_id',String(id));
  return {inline_keyboard:[[{text:'Редагувати повідомлення',web_app:{url:url.href}}]]};
}
export async function configureCommands(call,env,{onlyMissing=false}={}){
  const info=await call('getWebhookInfo',{});
  if(!info.ok)throw Error('Не вдалося перевірити webhook.');
  if(onlyMissing&&info.result?.url)return false;
  if(info.result?.url&&info.result.url!==WEBHOOK_URL)throw Error('У бота вже налаштовано інший webhook. Його не змінено.');
  const set=await call('setWebhook',{url:WEBHOOK_URL,secret_token:await webhookSecret(env),allowed_updates:['message','channel_post'],drop_pending_updates:false});
  if(!set.ok)throw Error('Telegram не прийняв webhook.');
  const commands=await call('setMyCommands',{commands:[{command:'start',description:'Відкрити редактор'},{command:'id',description:'Дізнатися ID повідомлення (у відповідь)'},{command:'renew',description:'Редагувати повідомлення (у відповідь)'}]});
  if(!commands.ok)throw Error('Webhook встановлено, але список команд не оновлено.');
  const verified=await call('getWebhookInfo',{});
  if(!verified.ok||verified.result?.url!==WEBHOOK_URL)throw Error('Не вдалося підтвердити webhook.');
  return true;
}
export async function handleCommand(update,env,call){
  const msg=update?.message||update?.channel_post;
  if(!msg||msg.from?.is_bot||!validChat(msg.chat?.id)||!validMessage(msg.message_id)||typeof msg.text!=='string')return;
  const match=/^\/(id|renew|start)(?:@([A-Za-z0-9_]+))?(?:\s+([^\s]+))?\s*$/i.exec(msg.text);
  if(!match)return;
  const command=match[1].toLowerCase(),suffix=match[2],arg=match[3];
  if(command!=='start'&&arg)return;
  const botId=Number(env.TELEGRAM_BOT_TOKEN.split(':')[0]);
  const privateChat=msg.chat.type==='private';
  let bot;
  if(suffix||(!privateChat&&command==='renew')){
    const me=await call('getMe',{});
    if(!me.ok||!me.result?.username)return;
    bot=me.result;
    if(suffix&&suffix.toLowerCase()!==bot.username.toLowerCase())return;
  }
  const reply=async(text,reply_markup)=>{
    const sent=await call('sendMessage',{chat_id:msg.chat.id,text,reply_parameters:{message_id:msg.message_id,allow_sending_without_reply:true},...(reply_markup?{reply_markup}:{})});
    if(!sent.ok)throw Error('Telegram rejected command reply');
  };
  if(command==='start'){
    if(!privateChat)return;
    const target=/^r_(-?\d{1,16})_(\d{1,16})$/.exec(arg||'');
    if(arg&&!target)return;
    if(target){
      const chat=Number(target[1]),id=Number(target[2]);
      if(validChat(chat)&&validMessage(id))return reply('Відкрий редактор: повідомлення #'+id+' завантажиться автоматично.',editorButton(chat,id));
      return;
    }
    return reply('Надішли /id або /renew у відповідь на моє повідомлення.',{inline_keyboard:[[{text:'Редактор',web_app:{url:APP_URL}}]]});
  }
  const original=msg.reply_to_message;
  if(!original||!validMessage(original.message_id))return reply('Надішли /'+command+' у відповідь на повідомлення бота.');
  // Channel posts do not expose which admin or bot published them. Allow
  // the channel's own posts; Telegram itself enforces actual edit rights.
  const channelPost=msg.chat.type==='channel'&&original.sender_chat?.id===msg.chat.id;
  if(original.from?.id!==botId&&!channelPost)return reply('Ця команда працює лише з повідомленнями цього бота.');
  const chat=msg.chat.id,id=original.message_id;
  if(command==='id')return reply('Message ID: '+id+'\nChat ID: '+chat);
  if(privateChat)return reply('Повідомлення #'+id+' готове до редагування.',editorButton(chat,id));
  return reply('Відкрий особистий чат із ботом, щоб редагувати повідомлення #'+id+'.',{inline_keyboard:[[{text:'Редагувати повідомлення',url:'https://t.me/'+bot.username+'?start=r_'+chat+'_'+id}]]});
}
