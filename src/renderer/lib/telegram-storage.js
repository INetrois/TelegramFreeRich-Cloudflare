// Telegram CloudStorage is per bot + Telegram account. Only pack names and a
// scoped emoji read grant live there; the full editor access key never does.
let sdkReady=Promise.resolve();
export function loadTelegramSdk() {
  if(window.Telegram?.WebApp) return;
  sdkReady=new Promise(resolve=>{
    const script=document.createElement('script');
    script.src='https://telegram.org/js/telegram-web-app.js';
    script.onload=()=>{try{window.Telegram?.WebApp?.ready();}finally{resolve();}};
    script.onerror=resolve;
    setTimeout(resolve,4000);
    document.head.appendChild(script);
  });
}
async function cloudCall(method,...args) {
  await sdkReady;
  const storage=window.Telegram?.WebApp?.CloudStorage;
  if(!storage?.[method])return null;
  return new Promise(resolve=>{
    const timer=setTimeout(()=>resolve(null),3000);
    try{storage[method](...args,(error,value)=>{clearTimeout(timer);resolve(error?null:value);});}
    catch{clearTimeout(timer);resolve(null);}
  });
}
export const cloudGet=key=>cloudCall('getItem',key);
export const cloudSet=(key,value)=>cloudCall('setItem',key,value);
export function localGet(key) {try{return localStorage.getItem(key);}catch{return null;}}
export function localSet(key,value) {try{localStorage.setItem(key,value);}catch{/* storage can be disabled */}}
