import { useEffect, useRef, useState } from 'react';
import { NodeViewWrapper } from '@tiptap/react';
const cache=new Map();
function media(id,method) {
  if(!/^[A-Za-z0-9_-]{8,256}$/.test(id||'')||!window.app?.[method]) return Promise.resolve('');
  const key=method+':'+id;
  if(!cache.has(key)){
    if(cache.size>=200)cache.delete(cache.keys().next().value);
    cache.set(key,window.app[method](id).then(r=>{
      if(!r.ok || typeof r.result!=='string'|| !/^data:(?:image\/(?:webp|png|jpeg)|video\/webm|application\/x-tgsticker);base64,[A-Za-z0-9+/=]+$/.test(r.result)){cache.delete(key);return '';}
      return r.result;
    }).catch(()=>{cache.delete(key);return '';}));
  }
  return cache.get(key);
}
async function tgsJson(uri) {
  const bytes=Uint8Array.from(atob(uri.split(',')[1]),c=>c.charCodeAt(0));
  const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  let size=0;const chunks=[];
  while(true){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>2*1024*1024){await reader.cancel();throw Error('Oversized animation');}chunks.push(value);}
  return JSON.parse(await new Blob(chunks).text());
}
export default function EmojiVisual({item}) {
  const [thumb,setThumb]=useState('');const [animation,setAnimation]=useState('');const [ready,setReady]=useState(false);const host=useRef(null);
  const [accessVersion,setAccessVersion]=useState(0);
  useEffect(()=>{
    const refresh=()=>setAccessVersion(v=>v+1);
    window.addEventListener('tfr-emoji-access',refresh);
    return()=>window.removeEventListener('tfr-emoji-access',refresh);
  },[]);
  useEffect(()=>{
    let active=true;setThumb('');setAnimation('');setReady(false);
    if(item.thumbnail)media(item.thumbnail,'emojiPreview').then(v=>active&&setThumb(v));
    if(item.fileId)media(item.fileId,'emojiMedia').then(v=>active&&setAnimation(v));
    return()=>{active=false;};
  },[item.thumbnail,item.fileId,accessVersion]);
  useEffect(()=>{
    if(!animation.startsWith('data:application/x-tgsticker;')||!host.current)return;
    let mounted=true;let player;
    Promise.all([tgsJson(animation),import('lottie-web/build/player/lottie_light')]).then(([data,module])=>{if(!mounted)return;player=module.default.loadAnimation({container:host.current,renderer:'svg',loop:true,autoplay:true,animationData:data});player.addEventListener('DOMLoaded',()=>{if(mounted)setReady(true);});}).catch(()=>{});
    return()=>{mounted=false;player?.destroy();};
  },[animation]);
  return <span className="tfr-custom-emoji" title={'Custom emoji · '+item.id} aria-label={item.emoji}>
    {animation.startsWith('data:video/webm;')?<video src={animation} autoPlay muted loop playsInline onError={()=>setAnimation('')}/>:
      <>{animation.startsWith('data:application/x-tgsticker;')&&<span className="emoji-animation" ref={host} style={{display:ready?'inline-block':'none'}}/>}{!ready&&(thumb?<img src={thumb} alt={item.emoji}/>:<span>{item.emoji}</span>)}</>}
  </span>;
}
export function EmojiNodeView({node}) {
  return <NodeViewWrapper as="span" contentEditable={false}><EmojiVisual item={{...node.attrs,id:node.attrs.emojiId}}/></NodeViewWrapper>;
}
