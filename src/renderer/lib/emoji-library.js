import {packName,normalizePack} from './emoji-packs.js';
import {cloudGet,cloudSet,localGet,localSet} from './telegram-storage.js';
const LOCAL='tfr-emoji-packs';
const CLOUD='tfr_emoji_packs_v1';
export function readPacks() {
  try {
    const list=JSON.parse(localGet(LOCAL)||'[]');
    return Array.isArray(list)?list.filter(p=>p && typeof p.name==='string' && packName(p.name)===p.name && Array.isArray(p.stickers)).slice(0,10):[];
  } catch{return [];}
}
export function packNames(raw) {
  try {
    const list=JSON.parse(raw);
    if(!Array.isArray(list))return null;
    return [...new Set(list.filter(n=>typeof n==='string'&&packName(n)===n))].slice(0,10);
  } catch{return null;}
}
export function cachePacks(packs) {localSet(LOCAL,JSON.stringify(packs));}
export async function savePacks(packs) {
  cachePacks(packs);
  return cloudSet(CLOUD,JSON.stringify(packs.map(p=>p.name)));
}
export async function restorePacks(cached) {
  const remote=await cloudGet(CLOUD);
  const names=packNames(remote);
  // Migrate the old local library only if a cloud library hasn't been created.
  if(names===null) {
    if(remote==='' && cached.length)await savePacks(cached);
    return cached;
  }
  return names.map(name=>cached.find(p=>p.name===name)||{name,title:name,stickers:[]});
}
export async function refreshPack(pack,lookup) {
  try {
    const result=await lookup(pack.name);
    const fresh=normalizePack(result?.result);
    return result?.ok&&fresh?.stickers.length?fresh:pack;
  } catch{return pack;}
}
