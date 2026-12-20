// Browser adapter for the original Electron IPC interface.
// The BotFather token never enters the browser. The editor access key is
// intentionally kept only in memory, and a reload requires unlocking again.
let accessKey='';
const PREFS='tfr-web-preferences';
// The launch fragment is available immediately, including before the SDK loads.
function initData() {
  return window.Telegram?.WebApp?.initData ||
    new URLSearchParams(window.location.hash.slice(1).replace(/^\?/, '')).get('tgWebAppData') || '';
}
function prefs() { try { return JSON.parse(localStorage.getItem(PREFS)||'{}'); } catch { return {}; } }
async function api(method,body={},key=accessKey) {
  try {
    const response=await fetch('/api/telegram',{
      method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+key},
      body:JSON.stringify({method,body,...((body.chat_id==='' || body.chat_id===null) && initData() ? {initData:initData()} : {})}),cache:'no-store',credentials:'same-origin'
    });
    return await response.json();
  } catch { return {ok:false,description:'Could not reach the editor API'}; }
}
export function installWebBridge() {
  if(window.app) return;
  document.documentElement.dataset.webEditor = 'true';
  // Load the official SDK only in the browser, never in the Electron app.
  if (initData()) {
    const script=document.createElement('script');
    script.src='https://telegram.org/js/telegram-web-app.js';
    script.onload=()=>window.Telegram?.WebApp?.ready();
    document.head.appendChild(script);
  }
  window.app={
    platform:'web',
    canAutoChat:()=>Boolean(initData()),
    api,
    emojiPack:name=>api('getStickerSet',{name}),
    emojiPreview:file_id=>api('emojiPreview',{file_id}),
    emojiMedia:file_id=>api('emojiMedia',{file_id}),
    loadSettings:async()=>({...prefs(),tokenSet:!!accessKey}),
    saveSettings:async(settings)=>{
      if(settings.token) {
        const result=await api('getMe',{},settings.token.trim());
        if(!result.ok) return result;
        accessKey=settings.token.trim();
      }
      const updated={...prefs()};
      for(const k of ['chatId','lang','businessConnectionId']) if(typeof settings[k]==='string') updated[k]=settings[k].trim();
      localStorage.setItem(PREFS,JSON.stringify(updated));
      return {ok:true};
    },
    testConnection:()=>api('getMe'),
    lock:()=>{accessKey=''; location.reload();}
  };
}
