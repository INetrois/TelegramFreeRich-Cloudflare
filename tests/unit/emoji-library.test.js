import {beforeEach,it,expect,vi} from 'vitest';
import {packNames,readPacks,restorePacks,savePacks,refreshPack} from '../../src/renderer/lib/emoji-library.js';
const cloud={};
const sample={name:'Example',title:'Example pack',stickers:[{id:'123',emoji:'🙂',thumbnail:'fileId123'}]};
beforeEach(()=>{
  localStorage.clear();
  for(const key of Object.keys(cloud))delete cloud[key];
  window.Telegram={WebApp:{CloudStorage:{
    getItem:(key,cb)=>cb(null,cloud[key]||''),
    setItem:(key,value,cb)=>{cloud[key]=value;cb(null,true);}
  }}};
});
it('migrates existing local packs to Telegram CloudStorage',async()=>{
  localStorage.setItem('tfr-emoji-packs',JSON.stringify([sample]));
  expect(await restorePacks(readPacks())).toEqual([sample]);
  expect(cloud.tfr_emoji_packs_v1).toBe('["Example"]');
});
it('restores names even after WebView local storage is wiped, then fetches metadata',async()=>{
  await savePacks([sample]);localStorage.clear();
  const list=await restorePacks(readPacks());
  expect(list).toEqual([{name:'Example',title:'Example',stickers:[]}]);
  const lookup=vi.fn(async()=>({ok:true,result:{name:'Example',title:'Example pack',sticker_type:'custom_emoji',stickers:[{custom_emoji_id:'123',emoji:'🙂',thumbnail:{file_id:'fileId123'}}]}}));
  expect(await refreshPack(list[0],lookup)).toEqual(sample);
  expect(lookup).toHaveBeenCalledWith('Example');
});
it('does not resurrect packs removed on another device',async()=>{
  await savePacks([sample]);
  cloud.tfr_emoji_packs_v1='[]';
  expect(await restorePacks(readPacks())).toEqual([]);
});
it('preserves cached metadata if lookup fails and rejects malformed names',async()=>{
  expect(await refreshPack(sample,async()=>({ok:false}))).toEqual(sample);
  expect(packNames('["Example","https://t.me/addemoji/Invalid","Example",null]')).toEqual(['Example']);
  expect(packNames('bad')).toBeNull();
});
