import {APP_URL,webhookSecret,configureCommands,handleCommand} from './commands.mjs';
const METHODS = new Set(['getMe', 'sendRichMessage', 'sendRichMessageDraft', 'editMessageText', 'sendChecklist', 'getStickerSet', 'emojiPreview', 'emojiMedia', 'configureMenu','lookupMessage','historyPhoto','historyEmoji','configureCommands']);
const MAX_BODY = 512 * 1024;
const headers = {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const emojiMethods = new Set(['getStickerSet','emojiPreview','emojiMedia']);
const readOnly = new Set(['getMe',...emojiMethods]);
const answer = (description, status) => Response.json({ok:false, description}, {status,headers});
// Keep Telegram credentials confined to the intended host, and bound fetch time.
async function telegramFetch(url, options={}, timeout=25000) {
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),timeout);
  try {
    return await fetch(url,{...options,redirect:'manual',signal:controller.signal});
  } finally {
    clearTimeout(timer);
  }
}
async function matches(a,b) {
  const enc = new TextEncoder();
  const [x,y] = await Promise.all([a,b].map(v=>crypto.subtle.digest('SHA-256',enc.encode(v))));
  const u=new Uint8Array(x), v=new Uint8Array(y);
  let diff=0;
  for(let i=0;i<u.length;i++) diff |= u[i]^v[i];
  return diff===0;
}
// Never trust initDataUnsafe or a user id supplied by the browser.
async function verifiedTelegramUser(initData, token) {
  if (typeof initData !== 'string' || !initData || initData.length > 16000) return null;
  try {
    const params = new URLSearchParams(initData);
    const entries = [...params];
    if (new Set(entries.map(([key])=>key)).size !== entries.length) return null;
    const hash = params.get('hash') || '';
    const authDate = Number(params.get('auth_date'));
    const now = Math.floor(Date.now()/1000);
    if (!/^[a-f0-9]{64}$/.test(hash) || !Number.isSafeInteger(authDate) ||
        authDate < now-86400 || authDate > now+60) return null;
    const check = entries.filter(([key])=>key!=='hash').sort(([a],[b])=>a<b?-1:a>b?1:0).map(([key,value])=>key+'='+value).join('\n');
    const enc = new TextEncoder();
    async function hmac(key, value) {
      const imported = await crypto.subtle.importKey('raw',key,{name:'HMAC',hash:'SHA-256'},false,['sign']);
      return new Uint8Array(await crypto.subtle.sign('HMAC',imported,enc.encode(value)));
    }
    const secret = await hmac(enc.encode('WebAppData'),token);
    const digest = await hmac(secret,check);
    const expected = Array.from(digest,v=>v.toString(16).padStart(2,'0')).join('');
    if (!await matches(hash,expected)) return null;
    const id=JSON.parse(params.get('user')||'null')?.id;
    return Number.isSafeInteger(id) && id>0 ? id : null;
  } catch { return null; }
}
// A separate, read-only grant survives Mini App relaunches. It cannot send
// messages, configure the bot or unlock the editor. Rotation invalidates it.
async function emojiGrantSignature(id,expires,env) {
  const enc=new TextEncoder();
  const key=await crypto.subtle.importKey('raw',enc.encode(env.EDITOR_ACCESS_KEY),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const sig=await crypto.subtle.sign('HMAC',key,enc.encode('emoji-read-v1:'+id+':'+expires+':'+env.TELEGRAM_BOT_TOKEN));
  return Array.from(new Uint8Array(sig),v=>v.toString(16).padStart(2,'0')).join('');
}
async function createEmojiGrant(id,env) {
  const expires=Math.floor(Date.now()/1000)+30*86400;
  return expires+'.'+await emojiGrantSignature(id,expires,env);
}
async function validEmojiGrant(data,env) {
  if(typeof data.emojiGrant!=='string'||!/^\d{10}\.[a-f0-9]{64}$/.test(data.emojiGrant))return false;
  const [expiration,sig]=data.emojiGrant.split('.');
  const expires=Number(expiration);
  if(expires<=Math.floor(Date.now()/1000))return false;
  const id=await verifiedTelegramUser(data.initData,env.TELEGRAM_BOT_TOKEN);
  return !!id && await matches(sig,await emojiGrantSignature(id,expires,env));
}
async function readLimited(request) {
  if (Number(request.headers.get('content-length')) > MAX_BODY) throw new Error('Too large');
  const reader=request.body?.getReader();
  if (!reader) throw new Error('Missing body');
  let size=0;
  const decoder=new TextDecoder();
  let text='';
  while(true) {
    const {done,value}=await reader.read();
    if(done) break;
    size+=value.byteLength;
    if(size>MAX_BODY) { await reader.cancel(); throw new Error('Too large'); }
    text+=decoder.decode(value,{stream:true});
  }
  return JSON.parse(text+decoder.decode());
}
const MAX_PHOTO_BYTES=2*1024*1024;
const MAX_PHOTO_TOTAL=12*1024*1024;
// Bound the actual incoming stream before parsing multipart data, even when
// Content-Length is absent. The worker never stores or publicly hosts photos.
async function readPhotoForm(request) {
  const limit=MAX_PHOTO_TOTAL+MAX_BODY;
  if(Number(request.headers.get('content-length'))>limit)throw Error('Too large');
  const reader=request.body?.getReader();
  if(!reader)throw Error('Missing body');
  let size=0;const chunks=[];
  while(true){
    const {done,value}=await reader.read();if(done)break;
    size+=value.byteLength;
    if(size>limit){await reader.cancel();throw Error('Too large');}
    chunks.push(value);
  }
  const form=await new Response(new Blob(chunks),{headers:{'Content-Type':request.headers.get('Content-Type')}}).formData();
  const payload=form.get('payload');
  if(form.getAll('payload').length!==1||typeof payload!=='string'||new TextEncoder().encode(payload).length>MAX_BODY)throw Error('Invalid payload');
  const data=JSON.parse(payload);
  if(!['sendRichMessage','editMessageText'].includes(data?.method)||typeof data?.body?.rich_message?.html!=='string'||data.body.rich_message.markdown!==undefined||data.body.rich_message.blocks!==undefined)throw Error('Invalid photo request');
  const existing=data.body.rich_message.media;
  if(existing!==undefined&&(!Array.isArray(existing)||existing.length>50||existing.some(m=>!/^media_[1-9]\d*$/.test(m?.id||'')||!['video','animation','audio','voice_note'].includes(m.media?.type)||!(/^[A-Za-z0-9_-]{8,256}$/).test(m.media?.media||''))))throw Error('Invalid stored media');
  const photos=new Map();let total=0;
  for(const [key,file] of form) {
    if(key==='payload')continue;
    const match=/^photo_([a-f0-9]{32})$/.exec(key);
    if(!match||photos.has(match[1])||!(file instanceof Blob)||file.type!=='image/jpeg'||file.size<4||file.size>MAX_PHOTO_BYTES)throw Error('Invalid photo');
    const magic=new Uint8Array(await file.slice(0,3).arrayBuffer());
    if(magic[0]!==255||magic[1]!==216||magic[2]!==255)throw Error('Invalid JPEG');
    total+=file.size;
    if(total>MAX_PHOTO_TOTAL||photos.size>=10)throw Error('Too many photos');
    photos.set(match[1],file);
  }
  const ids=new Set([...data.body.rich_message.html.matchAll(/<img src="tg:\/\/photo\?id=([a-f0-9]{32})"\/>/g)].map(m=>m[1]));
  if(!photos.size||ids.size!==photos.size||[...photos.keys()].some(id=>!ids.has(id)))throw Error('Photo missing from message');
  return {data,photos};
}
function telegramPhotoForm(body,photos) {
  const form=new FormData();
  const media=[...(body.rich_message.media||[]),...[...photos.keys()].map(id=>({id,media:{type:'photo',media:'attach://photo_'+id}}))];
  for(const [key,value] of Object.entries({...body,rich_message:{...body.rich_message,media}})){
    form.set(key,typeof value==='string'?value:JSON.stringify(value));
  }
  for(const [id,file] of photos)form.append('photo_'+id,file,id+'.jpg');
  return form;
}
async function telegramCall(env,method,body){
  return (await telegramFetch('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/'+method,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})).json();
}
export default {
  // Bootstrap a newly deployed bot without exposing a public setup endpoint.
  // A foreign webhook is never replaced; the authenticated settings button
  // also allows immediate setup or reconfiguration after key rotation.
  async scheduled(_event,env){
    if(!env.EDITOR_ACCESS_KEY||env.EDITOR_ACCESS_KEY.length<32||!env.TELEGRAM_BOT_TOKEN)return;
    try{await configureCommands((method,body)=>telegramCall(env,method,body),env,{onlyMissing:true});}
    catch{console.warn('Telegram command webhook setup failed');}
  },
  async fetch(request,env) {
    const url=new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    if(url.pathname==='/api/webhook') {
      if(request.method!=='POST')return answer('Method not allowed',405);
      if(!env.EDITOR_ACCESS_KEY||env.EDITOR_ACCESS_KEY.length<32||!env.TELEGRAM_BOT_TOKEN)return answer('Server secrets are not configured',503);
      const secret=request.headers.get('X-Telegram-Bot-Api-Secret-Token')||'';
      if(secret.length!==64||!await matches(secret,await webhookSecret(env)))return answer('Unauthorized webhook',403);
      let update;
      try{update=await readLimited(request);}catch{return answer('Invalid update',400);}
      try{await handleCommand(update,env,(method,body)=>telegramCall(env,method,body));return Response.json({ok:true},{headers});}
      catch{return answer('Could not handle Telegram update',502);}
    }
    if(url.pathname!=='/api/telegram') return answer('Not found',404);
    if(request.method!=='POST') return answer('Method not allowed',405);
    if(!env.EDITOR_ACCESS_KEY || env.EDITOR_ACCESS_KEY.length < 32 || !env.TELEGRAM_BOT_TOKEN) return answer('Server secrets are not configured',503);
    const origin=request.headers.get('Origin');
    if(origin && origin!==url.origin) return answer('Cross-origin requests forbidden',403);
    const key=request.headers.get('Authorization') || '';
    const keyValid=key.startsWith('Bearer ') && key.length<=1024 && await matches(key.slice(7),env.EDITOR_ACCESS_KEY);
    const contentType=request.headers.get('Content-Type')||'';
    const multipart=contentType.startsWith('multipart/form-data;');
    if(!multipart&&!contentType.startsWith('application/json'))return answer('JSON or multipart form required',415);
    if(multipart&&!keyValid)return answer('Invalid access key',401);
    let data,photos;
    try {
      if(multipart)({data,photos}=await readPhotoForm(request));
      else data=await readLimited(request);
    } catch {return answer(multipart?'Invalid photo upload (up to 10 JPEG photos, 12 MB total)':'Invalid or oversized JSON body',400);}
    if(!data || !METHODS.has(data.method) || !data.body || typeof data.body!=='object' || Array.isArray(data.body)) return answer('Invalid method or body',400);
    if(!keyValid && !(emojiMethods.has(data.method) && await validEmojiGrant(data,env))) return answer('Invalid access key; unlock Settings to restore emoji access',401);
    // Older messages cannot be fetched directly using the Bot API. A silent
    // temporary forward is made only into the verified user's private chat.
    if(data.method==='lookupMessage') {
      const user=await verifiedTelegramUser(data.initData,env.TELEGRAM_BOT_TOKEN);
      if(!user)return answer('Open the editor inside Telegram to retrieve older messages.',403);
      const from=String(data.body.chat_id||user);
      const id=Number(data.body.message_id);
      if(!/^(?:-?\d+|@[A-Za-z0-9_]{5,})$/.test(from)||!Number.isSafeInteger(id)||id<1)return answer('Invalid chat or message ID',400);
      const endpoint='https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/';
      const call=async(method,body)=>(await telegramFetch(endpoint+method,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})).json();
      let forwarded;
      try {
        forwarded=await call('forwardMessage',{chat_id:user,from_chat_id:from,message_id:id,disable_notification:true});
        if(!forwarded.ok||!forwarded.result?.message_id)return answer(String(forwarded.description||'Message not available').split(env.TELEGRAM_BOT_TOKEN).join('[redacted]'),404);
        let cleaned=false;
        try {cleaned=!!(await call('deleteMessage',{chat_id:user,message_id:forwarded.result.message_id})).ok;}catch{}
        const safe=JSON.stringify({ok:true,result:{message:forwarded.result,chatId:from,messageId:id,cleaned}}).split(env.TELEGRAM_BOT_TOKEN).join('[redacted]');
        return new Response(safe,{headers});
      }catch{return answer('Unable to retrieve message from Telegram',502);}
    }
    if(data.method==='historyEmoji') {
      const ids=data.body.ids;
      if(!Array.isArray(ids)||!ids.length||ids.length>200||ids.some(id=>typeof id!=='string'||!/^\d{1,24}$/.test(id)))return answer('Invalid emoji IDs',400);
      try{
        const res=await telegramFetch('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/getCustomEmojiStickers',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({custom_emoji_ids:ids})});
        const result=await res.json();
        return new Response(JSON.stringify(result).split(env.TELEGRAM_BOT_TOKEN).join('[redacted]'),{headers,status:res.status});
      }catch{return answer('Emoji lookup failed',502);}
    }
    if(data.method==='historyPhoto') {
      if(!/^[A-Za-z0-9_-]{8,256}$/.test(data.body.file_id||''))return answer('Invalid photo ID',400);
      try {
        const file=await (await telegramFetch('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/getFile',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({file_id:data.body.file_id})})).json();
        const path=file.result?.file_path||'';
        const limit=2*1024*1024;
        if(!file.ok||!/^photos\/[A-Za-z0-9_.-]+\.jpe?g$/i.test(path)||(file.result.file_size||0)>limit)return answer('Photo not available',404);
        const res=await telegramFetch('https://api.telegram.org/file/bot'+env.TELEGRAM_BOT_TOKEN+'/'+path);
        if(!res.ok||Number(res.headers.get('content-length'))>limit)return answer('Photo too large',400);
        const bytes=new Uint8Array(await res.arrayBuffer());
        if(bytes.length>limit||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255)return answer('Invalid photo',400);
        let chars='';for(let i=0;i<bytes.length;i+=8192)chars+=String.fromCharCode(...bytes.subarray(i,i+8192));
        return Response.json({ok:true,result:btoa(chars)},{headers});
      }catch{return answer('Photo download failed',502);}
    }
    if(data.method==='configureCommands'){
      if(url.origin!==new URL(APP_URL).origin||Object.keys(data.body).length)return answer('Invalid command configuration',400);
      try{await configureCommands((method,body)=>telegramCall(env,method,body),env);return Response.json({ok:true,result:true},{headers});}
      catch(e){return answer(String(e.message||'Command configuration failed').split(env.TELEGRAM_BOT_TOKEN).join('[redacted]'),502);}
    }
    if(data.method==='configureMenu') {
      if(url.hostname!=='telegramfreerich-cloudflare.netrois.workers.dev' || Object.keys(data.body).length) return answer('Invalid menu configuration',400);
      const menu={type:'web_app',text:'Редактор',web_app:{url:'https://telegramfreerich-cloudflare.netrois.workers.dev/'}};
      try {
        const endpoint='https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/';
        const set=await telegramFetch(endpoint+'setChatMenuButton',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({menu_button:menu})});
        if(!(await set.json()).ok) return answer('Telegram rejected menu configuration',502);
        const verify=await telegramFetch(endpoint+'getChatMenuButton',{method:'GET'});
        const result=await verify.json();
        if(!result.ok||result.result?.type!==menu.type||result.result?.text!==menu.text||result.result?.web_app?.url!==menu.web_app.url) return answer('Menu saved but not verified',502);
        return Response.json({ok:true,result:menu},{headers});
      } catch {return answer('Unable to verify Telegram menu',502);}
    }
    if(!readOnly.has(data.method)) {
      if(data.body.chat_id===undefined || data.body.chat_id===null || data.body.chat_id==='') {
        const id=await verifiedTelegramUser(data.initData,env.TELEGRAM_BOT_TOKEN);
        if(!id) return answer('Open the editor from the bot menu or enter a Chat ID. Telegram session missing or expired.',400);
        data.body.chat_id=id;
      }
      if(!/^(?:-?\d+|@[A-Za-z0-9_]{5,})$/.test(String(data.body.chat_id))) return answer('Invalid chat ID',400);
    }
    if(data.method==='getStickerSet' && !/^[A-Za-z0-9_]{1,64}$/.test(data.body.name || '')) return answer('Invalid emoji pack',400);
    if(data.method==='emojiPreview' || data.method==='emojiMedia') {
      if(!/^[A-Za-z0-9_-]{8,256}$/.test(data.body.file_id || '')) return answer('Invalid file ID',400);
      try {
        const fileResponse=await telegramFetch('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/getFile',{
          method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({file_id:data.body.file_id}),
        },15000);
        const file=await fileResponse.json();
        const path=file.result?.file_path || '';
        const media=data.method==='emojiMedia';
        const allowed=media ? /^(?:stickers|thumbnails)\/[A-Za-z0-9_.-]+\.(?:webp|png|jpg|jpeg|tgs|webm)$/i : /^(?:stickers|thumbnails)\/[A-Za-z0-9_.-]+\.(?:webp|png|jpg|jpeg)$/i;
        if(!file.ok || !allowed.test(path) || (file.result.file_size||0)>256*1024) return answer('Preview unavailable',404);
        const image=await telegramFetch('https://api.telegram.org/file/bot'+env.TELEGRAM_BOT_TOKEN+'/'+path,{},15000);
        if(!image.ok || Number(image.headers.get('content-length'))>256*1024) return answer('Preview unavailable',404);
        const buffer=new Uint8Array(await image.arrayBuffer());
        if(buffer.length>256*1024) return answer('Preview unavailable',404);
        const ext=path.split('.').pop().toLowerCase();
        const mime=ext==='tgs'?'application/x-tgsticker':ext==='webm'?'video/webm':ext==='jpg'||ext==='jpeg'?'image/jpeg':'image/'+ext;
        let chars='';
        for(let i=0;i<buffer.length;i++) chars+=String.fromCharCode(buffer[i]);
        return Response.json({ok:true,result:'data:'+mime+';base64,'+btoa(chars)},{headers});
      } catch { return answer('Preview unavailable',502); }
    }
    if (data.body.allow_paid_broadcast) return answer('Paid broadcasts are disabled',400);
    try {
      const tg=await telegramFetch('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/'+data.method,{
        method:data.method==='getMe'?'GET':'POST',
        ...(photos?{body:telegramPhotoForm(data.body,photos)}:{headers:{'Content-Type':'application/json'},
        ...(data.method==='getMe'?{}:{body:JSON.stringify(data.method==='getStickerSet'?{name:data.body.name}:data.body)})})
      });
      if(tg.status>=300 && tg.status<400) return answer('Unexpected redirect from Telegram API',502);
      let result;
      try {result=await tg.json();} catch {return answer('Telegram returned a non-JSON response (HTTP '+tg.status+')',502);}
      if(data.method==='getMe' && result.ok && keyValid) {
        const id=await verifiedTelegramUser(data.initData,env.TELEGRAM_BOT_TOKEN);
        if(id)result.emoji_grant=await createEmojiGrant(id,env);
      }
      // Never return the server token, including in exceptional upstream errors.
      const safe=JSON.stringify(result).split(env.TELEGRAM_BOT_TOKEN).join('[redacted]');
      return new Response(safe,{status:tg.status,headers});
    } catch (err) {
      const name=err?.name;
      const detail=name==='AbortError'||name==='TimeoutError'?'request timed out':name==='TypeError'?'network request failed':'upstream request failed';
      return answer('Telegram API: '+detail,502);
    }
  }
};
