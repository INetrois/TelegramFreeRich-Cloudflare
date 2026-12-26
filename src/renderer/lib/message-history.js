// Snapshots retain original editor HTML, keyboard and local photo blobs.
// IndexedDB persists across Mini App launches. Telegram CloudStorage stores only
// a compact index of message/chat IDs, so the list can be recovered on a new device.
import {cloudGet,cloudSet} from './telegram-storage.js';
import {localPhoto,registerPhoto,discardPhoto} from '../../shared/local-photos.js';
const LIMIT=30, CLOUD='tfr_message_history_v1';
const scope=()=>window.app?.historyScope?.()||'web';
export const validChat=value=>value===''||/^(?:-?\d+|@[A-Za-z0-9_]{5,})$/.test(String(value));
export const validMessageId=value=>/^\d+$/.test(String(value))&&Number.isSafeInteger(Number(value))&&Number(value)>0;
export const historyKey=(chat,id)=>String(chat).toLowerCase()+':'+Number(id);
const dbKey=(chat,id)=>scope()+':'+historyKey(chat,id);
function database(){
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('tfr-message-history',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('messages',{keyPath:'key'});
    request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
  });
}
async function operation(mode,fn){
  const db=await database();
  try{return await new Promise((resolve,reject)=>{
    const tx=db.transaction('messages',mode),request=fn(tx.objectStore('messages'));
    tx.oncomplete=()=>resolve(request.result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
  });}finally{db.close();}
}
function localRecords(){return operation('readonly',store=>store.getAll()).then(rows=>rows.filter(r=>r.owner===scope())).catch(()=>[]);}
export function captureSnapshot(html,keyboard,isRtl){
  const doc=new DOMParser().parseFromString(html,'text/html');
  const photos=new Map();
  for(const img of doc.querySelectorAll('img[src]')){
    const url=img.getAttribute('src'),photo=localPhoto(url);
    if(photo)photos.set(url,photo.blob);
  }
  return {html,keyboard,isRtl,photos:[...photos].map(([url,blob])=>({url,blob}))};
}
export function restoreSnapshot(snapshot){
  const doc=new DOMParser().parseFromString(snapshot.html,'text/html'),urls=[];
  try{
    const mapping=new Map();
    for(const photo of snapshot.photos||[]){const url=registerPhoto(photo.blob);urls.push(url);mapping.set(photo.url,url);}
    for(const img of doc.querySelectorAll('img[src]')){
      const old=img.getAttribute('src');
      if(mapping.has(old))img.setAttribute('src',mapping.get(old));
      else if(old.startsWith('blob:'))throw Error('Не вдалося відновити фото.');
    }
    for(const gallery of doc.querySelectorAll('[data-images]'))gallery.setAttribute('data-images',gallery.getAttribute('data-images').split(',').map(src=>mapping.get(src)||src).join(','));
    return {...snapshot,html:doc.body.innerHTML};
  }catch(e){urls.forEach(discardPhoto);throw e;}
}
function compact(row){return {chatId:row.chatId,messageId:row.messageId,date:row.date,alias:row.alias||''};}
export function mergeHistory(local,remote){
  const map=new Map();
  for(const row of [...remote,...local]){
    if(!row||!validChat(row.chatId)||!row.chatId||!validMessageId(row.messageId))continue;
    const key=historyKey(row.chatId,row.messageId),prev=map.get(key);
    if(!prev||row.date>prev.date||(row.date===prev.date&&row.snapshot))map.set(key,row);
  }
  return [...map.values()].sort((a,b)=>b.date-a.date).slice(0,LIMIT);
}
async function cloudHistory(){
  try {const list=JSON.parse(await cloudGet(CLOUD)||'[]');return Array.isArray(list)?list:[];}catch{return [];}
}
export async function recentMessages(){return mergeHistory(await localRecords(),await cloudHistory());}
export async function saveMessage({chatId,messageId,alias='',snapshot,date=Date.now()}){
  if(!validChat(chatId)||!chatId||!validMessageId(messageId))return false;
  const key=dbKey(chatId,messageId);
  const summary=new DOMParser().parseFromString(snapshot.html,'text/html').body.textContent.trim().slice(0,150)||'Медіаповідомлення';
  const row={key,owner:scope(),chatId:String(chatId),messageId:Number(messageId),alias:String(alias),date,summary,snapshot};
  let localSaved=false;
  try{
    await operation('readwrite',store=>store.put(row));localSaved=true;
    const rows=(await localRecords()).sort((a,b)=>b.date-a.date);
    for(const old of rows.slice(LIMIT))await operation('readwrite',store=>store.delete(old.key));
  }catch{}
  const old=await cloudHistory();
  const remote=mergeHistory([row],old).map(compact);
  // Keep each cloud value below Telegram's 4096-character limit.
  while(JSON.stringify(remote).length>3900)remote.pop();
  const synced=await cloudSet(CLOUD,JSON.stringify(remote));
  return localSaved||synced===true;
}
export async function findMessage(chat,id){
  const rows=await recentMessages();
  const target=String(chat||scope()).toLowerCase();
  return rows.find(row=>row.messageId===Number(id)&&(String(row.chatId).toLowerCase()===target||(row.alias&&String(row.alias).toLowerCase()===target)));
}
