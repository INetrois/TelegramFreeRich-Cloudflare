import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { packName, normalizePack } from '../lib/emoji-packs.js';

const KEY='tfr-emoji-packs';
const PAGE=12;
function loadPacks() {
  try { const list=JSON.parse(localStorage.getItem(KEY)||'[]'); return Array.isArray(list)?list:[]; }
  catch { return []; }
}
function EmojiTile({item,onChoose}) {
  const [image,setImage]=useState('');
  useEffect(()=>{
    let cancelled=false;
    if(item.thumbnail) window.app.emojiPreview(item.thumbnail).then(result=>{
      if(!cancelled && result.ok) setImage(result.result);
    }).catch(()=>{});
    return()=>{cancelled=true;};
  },[item.thumbnail]);
  return <button className="emoji-tile" type="button" title={item.emoji+' · '+item.id} onClick={()=>onChoose(item)}>
    {image?<img src={image} alt={item.emoji}/>:<span>{item.emoji}</span>}
  </button>;
}
export default function EmojiPicker({editor,onClose}) {
  const [packs,setPacks]=useState(loadPacks);
  const [selected,setSelected]=useState(()=>loadPacks()[0]?.name||'');
  const [link,setLink]=useState('');
  const [status,setStatus]=useState('');
  const [busy,setBusy]=useState(false);
  const [page,setPage]=useState(0);
  const current=packs.find(p=>p.name===selected);
  function save(next) {
    setPacks(next);
    localStorage.setItem(KEY,JSON.stringify(next));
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
      save([pack,...packs.filter(p=>p.name!==pack.name)].slice(0,10));
      setSelected(pack.name);setLink('');setPage(0);
    } catch {setStatus('Could not load custom emoji pack.');}
    finally {setBusy(false);}
  }
  function choose(item) {
    editor.chain().focus().insertContent({type:'customEmoji',attrs:{emojiId:item.id,emoji:item.emoji}}).run();
    onClose();
  }
  return createPortal(<div className="overlay" onMouseDown={e=>e.target===e.currentTarget&&onClose()}>
    <div className="sheet" role="dialog" aria-label="Custom emoji">
      <div className="sheet-head"><h3>Custom emoji</h3><button className="sheet-close" onClick={onClose} aria-label="Close">×</button></div>
      <div className="sheet-body">
        <label htmlFor="emoji-pack-link">Emoji pack link</label>
        <input id="emoji-pack-link" value={link} onChange={e=>setLink(e.target.value)} placeholder="https://t.me/addemoji/PackName"/>
        <button className="dialog-btn primary" disabled={busy} onClick={add}>{busy?'Loading…':'Add pack'}</button>
        {status&&<p className="sheet-status error" role="status">{status}</p>}
        {!!packs.length&&<><label htmlFor="emoji-pack-select">Saved packs</label><select id="emoji-pack-select" value={selected} onChange={e=>{setSelected(e.target.value);setPage(0);}}>
          {packs.map(p=><option key={p.name} value={p.name}>{p.title}</option>)}
        </select></>}
        {current&&<>
          <div className="emoji-grid">{current.stickers.slice(page*PAGE,(page+1)*PAGE).map(item=><EmojiTile key={item.id} item={item} onChoose={choose}/>)}</div>
          <div className="sheet-actions">
            <button className="dialog-btn" disabled={page===0} onClick={()=>setPage(p=>p-1)}>‹</button>
            <span>{page+1} / {Math.ceil(current.stickers.length/PAGE)}</span>
            <button className="dialog-btn" disabled={(page+1)*PAGE>=current.stickers.length} onClick={()=>setPage(p=>p+1)}>›</button>
          </div>
          <button className="dialog-btn" onClick={()=>{const next=packs.filter(p=>p.name!==selected);save(next);setSelected(next[0]?.name||'');setPage(0);}}>Remove pack</button>
        </>}
        <p className="sheet-note">Importing a pack does not grant sending rights. Telegram may replace custom emoji with standard emoji depending on the bot, its owner’s Premium status, Fragment username and destination chat. Static thumbnails are previews only.</p>
      </div>
    </div>
  </div>,document.body);
}
