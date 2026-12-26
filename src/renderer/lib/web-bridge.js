// Browser adapter for the original Electron IPC interface. The BotFather token
// stays on the server; the full editor access key is held only in memory.
import {cloudGet,cloudSet,localGet,localSet,loadTelegramSdk} from './telegram-storage.js';
let accessKey='';
const PREFS='tfr-web-preferences';
const GRANT='tfr_emoji_read_v1';
const EMOJI_METHODS=new Set(['getStickerSet','emojiMedia','emojiPreview']);
let grant='';
let grantLoad;
function initData() {
  return window.Telegram?.WebApp?.initData ||
    new URLSearchParams(window.location.hash.slice(1).replace(/^\?/, '')).get('tgWebAppData') || '';
}
function prefs() { try { return JSON.parse(localGet(PREFS)||'{}'); } catch { return {}; } }
function isGrant(value) {return typeof value==='string' && /^\d{10}\.[a-f0-9]{64}$/.test(value) && Number(value.split('.')[0])>Date.now()/1000;}
async function getGrant() {
  if(!initData())return '';
  if(isGrant(grant))return grant;
  if(!grantLoad)grantLoad=(async()=>{
    const cloud=await cloudGet(GRANT);
    if(isGrant(cloud)) {grant=cloud;localSet(GRANT,cloud);}
    else if(isGrant(localGet(GRANT))) grant=localGet(GRANT);
    return grant;
  })();
  return grantLoad;
}
async function rememberGrant(value) {
  if(!isGrant(value))return;
  grant=value;localSet(GRANT,value);
  grantLoad=Promise.resolve(value);
  await cloudSet(GRANT,value);
}
async function api(method,body={},key=accessKey) {
  try {
    const telegramData=initData();
    const emojiGrant=EMOJI_METHODS.has(method)&&!key?await getGrant():'';
    const response=await fetch('/api/telegram',{
      method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+key},
      body:JSON.stringify({method,body,...(telegramData&&(method==='getMe'||method==='lookupMessage'||emojiGrant||body.chat_id===''||body.chat_id===null)?{initData:telegramData}:{}),...(emojiGrant?{emojiGrant}:{})}),cache:'no-store',credentials:'same-origin'
    });
    return await response.json();
  } catch { return {ok:false,description:'Could not reach the editor API'}; }
}
export function installWebBridge() {
  if(window.app) return;
  document.documentElement.dataset.webEditor = 'true';
  if(initData())loadTelegramSdk();
  window.app={
    platform:'web',
    canAutoChat:()=>Boolean(initData()),
    historyScope:()=>{try{return String(JSON.parse(new URLSearchParams(initData()).get('user')).id||'web');}catch{return 'web';}},
    api,
    lookupMessage:body=>api('lookupMessage',body),
    configureCommands:()=>api('configureCommands',{}),
    apiWithPhotos:async(method,body,photos)=>{
      try {
        const telegramData=initData();
        const form=new FormData();
        form.set('payload',JSON.stringify({method,body,...(telegramData?{initData:telegramData}:{})}));
        for(const photo of photos)form.append('photo_'+photo.id,photo.blob,photo.id+'.jpg');
        const response=await fetch('/api/telegram',{method:'POST',headers:{Authorization:'Bearer '+accessKey},body:form,cache:'no-store',credentials:'same-origin'});
        return await response.json();
      }catch{return {ok:false,description:'Не вдалося завантажити фото.'};}
    },
    emojiPack:name=>api('getStickerSet',{name}),
    emojiPreview:file_id=>api('emojiPreview',{file_id}),
    emojiMedia:file_id=>api('emojiMedia',{file_id}),
    loadSettings:async()=>({...prefs(),tokenSet:!!accessKey}),
    saveSettings:async(settings)=>{
      if(settings.token) {
        const result=await api('getMe',{},settings.token.trim());
        if(!result.ok) return result;
        accessKey=settings.token.trim();
        await rememberGrant(result.emoji_grant);
        window.dispatchEvent(new Event('tfr-emoji-access'));
        // Authenticated, fixed-purpose setup. A foreign webhook is never replaced.
        // Do not block loading the editor on Telegram's webhook management calls.
        api('configureCommands',{}).then(result=>window.dispatchEvent(new CustomEvent('tfr-commands-status',{detail:result})));
      }
      const updated={...prefs()};
      for(const k of ['chatId','lang','businessConnectionId']) if(typeof settings[k]==='string') updated[k]=settings[k].trim();
      localSet(PREFS,JSON.stringify(updated));
      return {ok:true};
    },
    testConnection:()=>api('getMe'),
    lock:()=>{accessKey=''; location.reload();}
  };
}
