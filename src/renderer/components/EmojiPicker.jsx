import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import EmojiVisual from './EmojiVisual.jsx';
import { packName, normalizePack } from '../lib/emoji-packs.js';
import { readPacks,savePacks,restorePacks,refreshPack,cachePacks } from '../lib/emoji-library.js';

const PAGE=12;
function EmojiTile({item,onChoose}) {
  return <button className="emoji-tile" type="button" title={item.emoji+' · '+item.id} onClick={()=>onChoose(item)}>
    <EmojiVisual item={item}/>
  </button>;
}
export default function EmojiPicker({editor,onClose}) {
  const [packs,setPacks]=useState(readPacks);
  const [selected,setSelected]=useState(()=>readPacks()[0]?.name||'');
  const [link,setLink]=useState('');
  const [status,setStatus]=useState('');
  const [busy,setBusy]=useState(false);
  const [restoring,setRestoring]=useState(true);
  const [page,setPage]=useState(0);
  const current=packs.find(p=>p.name===selected);
  useEffect(()=>{
    let active=true;
    async function restore(){
      setRestoring(true);
      const restored=await restorePacks(readPacks());
      if(!active)return;
      setPacks(restored);setSelected(prev=>restored.some(p=>p.name===prev)?prev:restored[0]?.name||'');
      // Fetch fresh file IDs (bot migrations and old metadata can become stale).
      const refreshed=await Promise.all(restored.map(p=>refreshPack(p,window.app.emojiPack)));
      if(!active)return;
      cachePacks(refreshed);setPacks(refreshed);setPage(0);setRestoring(false);
      if(refreshed.some((p,i)=>p===restored[i]))setStatus('Не вдалося оновити деякі паки. Якщо емодзі не відображаються, введи Access Key у Settings один раз.');
    }
    restore().catch(()=>{if(active)setRestoring(false);});
    return()=>{active=false;};
  },[]);
  async function save(next) {
    setPacks(next);
    await savePacks(next);
  }
  async function add() {
    const name=packName(link);
    if(!name){setStatus('Paste a t.me/addemoji/... link or emoji pack name.');return;}
    setBusy(true);setStatus('');
    try {
      const result=await window.app.emojiPack(name);
      if(!result.ok){setStatus(result.description||'Could not load pack. Unlock Settings first.');return;}
      const pack=normalizePack(result.result);
      if(!pack || !pack.stickers.length){setStatus('This is not a custom emoji pack.');return;}
      await save([pack,...packs.filter(p=>p.name!==pack.name)].slice(0,10));
      setSelected(pack.name);setLink('');setPage(0);
    } catch {setStatus('Could not load custom emoji pack.');}
    finally {setBusy(false);}
  }
  function choose(item) {
    editor.chain().focus().insertContent({type:'customEmoji',attrs:{emojiId:item.id,emoji:item.emoji,thumbnail:item.thumbnail||'',fileId:item.fileId||'',format:item.format||''}}).run();
    onClose();
  }
  return createPortal(<div className="overlay" onMouseDown={e=>e.target===e.currentTarget&&onClose()}>
    <div className="sheet" role="dialog" aria-label="Custom emoji">
      <div className="sheet-head"><h3>Custom emoji</h3><button className="sheet-close" onClick={onClose} aria-label="Close">×</button></div>
      <div className="sheet-body">
        <label htmlFor="emoji-pack-link">Emoji pack link</label>
        <input id="emoji-pack-link" value={link} onChange={e=>setLink(e.target.value)} placeholder="https://t.me/addemoji/PackName"/>
        <button className="dialog-btn primary" disabled={busy||restoring} onClick={add}>{busy||restoring?'Завантаження…':'Add pack'}</button>
        {restoring&&<p className="sheet-note">Відновлення збережених паків…</p>}
        {status&&<p className="sheet-status error" role="status">{status}</p>}
        {!!packs.length&&<><label htmlFor="emoji-pack-select">Saved packs</label><select id="emoji-pack-select" value={selected} onChange={e=>{setSelected(e.target.value);setPage(0);}}>
          {packs.map(p=><option key={p.name} value={p.name}>{p.title}</option>)}
        </select></>}
        {current&&<>
          <div className="emoji-grid">{current.stickers.slice(page*PAGE,(page+1)*PAGE).map(item=><EmojiTile key={item.id} item={item} onChoose={choose}/>)}</div>
          <div className="sheet-actions">
            <button className="dialog-btn" disabled={page===0} onClick={()=>setPage(p=>p-1)}>‹</button>
            <span>{current.stickers.length ? page+1 : 0} / {Math.ceil(current.stickers.length/PAGE)}</span>
            <button className="dialog-btn" disabled={(page+1)*PAGE>=current.stickers.length} onClick={()=>setPage(p=>p+1)}>›</button>
          </div>
          <button className="dialog-btn" disabled={restoring||busy} onClick={async()=>{setBusy(true);const updated=await refreshPack(current,window.app.emojiPack);if(updated===current)setStatus('Не вдалося оновити пак. Перевір Access Key у Settings.');else {await save(packs.map(p=>p.name===current.name?updated:p));setPage(0);setStatus('');}setBusy(false);}}>Оновити пак</button>
          <button className="dialog-btn" disabled={restoring||busy} onClick={async()=>{setBusy(true);const next=packs.filter(p=>p.name!==selected);setSelected(next[0]?.name||'');setPage(0);await save(next);setBusy(false);}}>Remove pack</button>
        </>}
        <p className="sheet-note">Importing a pack does not grant sending rights. Telegram may replace custom emoji with standard emoji depending on the bot, its owner’s Premium status, Fragment username and destination chat. Animation is previewed when available; a static thumbnail is used as a fallback.</p>
      </div>
    </div>
  </div>,document.body);
}
