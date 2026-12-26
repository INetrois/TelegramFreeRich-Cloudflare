import {useEffect,useState} from 'react';
import {createPortal} from 'react-dom';
import {recentMessages,findMessage,restoreSnapshot,validChat,validMessageId} from '../lib/message-history.js';
import {importMessage} from '../lib/message-import.js';

export default function HistoryDialog({settings,initialId='',initialChat,onLoad,onClose,onUnlock}){
  const [rows,setRows]=useState([]);
  const [chat,setChat]=useState(initialChat??settings.chatId??'');
  const [id,setId]=useState(initialId);
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState('');
  const [loading,setLoading]=useState(true);
  async function open(row,copy=false){
    setBusy(true);setStatus('');
    try{
      if(row.snapshot){
        const restored=restoreSnapshot(row.snapshot);
        await onLoad({...row,...restored},copy);
        return;
      }
      if(!settings.tokenSet){setStatus('Введи Access Key у налаштуваннях для завантаження старого повідомлення.');return;}
      if(!window.app.canAutoChat?.()){setStatus('Для отримання старих повідомлень відкрий редактор у Telegram.');return;}
      const result=await window.app.lookupMessage({chat_id:row.chatId,message_id:Number(row.messageId)});
      if(!result.ok)throw Error(result.description||'Повідомлення не знайдено.');
      const remote=result.result;
      const imported=await importMessage(remote.message,window.app.api);
      const warnings=[...imported.warnings,'Перевір кнопки під повідомленням: Telegram може не повернути їх під час пересилання.'];
      if(!remote.cleaned)warnings.push('Не вдалося видалити тимчасову копію в особистому чаті.');
      await onLoad({...imported,chatId:remote.chatId,messageId:remote.messageId,warnings,keyboardUnknown:!remote.message.reply_markup},copy);
    }catch(e){setStatus(e.message||'Не вдалося відкрити повідомлення.');}
    finally{setBusy(false);}
  }
  async function lookup(){
    const target=chat.trim();
    if(!validChat(target)||!validMessageId(id.trim())){setStatus('Вкажи правильний Chat ID та числовий Message ID.');return;}
    setBusy(true);setStatus('');
    try{
      const cached=await findMessage(target,id.trim());
      // Blank target means the current Telegram user's private chat.
      await open(cached||{chatId:target,messageId:Number(id.trim())});
    }catch(e){setStatus(e.message||'Не вдалося завантажити повідомлення.');setBusy(false);}
  }
  useEffect(()=>{
    let live=true;
    recentMessages().then(list=>{if(live){setRows(list);setLoading(false);}}).catch(()=>{if(live)setLoading(false);});
    if(initialId)lookup();
    return()=>{live=false;};
  },[]);
  return createPortal(<div className="overlay history-overlay" onMouseDown={e=>{if(!busy&&e.target===e.currentTarget)onClose();}}>
    <div className="sheet history-sheet" role="dialog" aria-label="Історія повідомлень">
      <div className="sheet-head"><h3>Повідомлення</h3><button className="sheet-close" aria-label="Закрити" onClick={onClose} disabled={busy}>×</button></div>
      <div className="sheet-body">
        <form onSubmit={e=>{e.preventDefault();lookup();}} className="history-lookup">
          <label htmlFor="history-chat">Chat ID або @канал</label>
          <input id="history-chat" value={chat} onChange={e=>setChat(e.target.value)} placeholder="Особистий чат (порожньо)" disabled={busy}/>
          <label htmlFor="history-id">Message ID</label>
          <input id="history-id" inputMode="numeric" value={id} onChange={e=>setId(e.target.value)} placeholder="123" disabled={busy}/>
          <button className="dialog-btn primary" type="submit" disabled={busy||!id.trim()}>{busy?'Завантаження…':'Завантажити та редагувати'}</button>
        </form>
        <p className="sheet-note">Старі повідомлення бот отримує через тимчасове пересилання у твій особистий чат. Захищені повідомлення можуть бути недоступні.</p>
        {status&&<p className="sheet-status error" role="alert">{status}</p>}
        {!settings.tokenSet&&<button className="dialog-btn" onClick={onUnlock} disabled={busy}>Відкрити налаштування доступу</button>}
        <h4>Останні повідомлення</h4>
        {loading?<p className="sheet-note">Завантаження…</p>:!rows.length?<p className="sheet-note">Нові надіслані повідомлення зʼявлятимуться тут.</p>:rows.map(row=><div className="history-entry" key={row.chatId+':'+row.messageId}>
          <strong>{row.summary||'Повідомлення #'+row.messageId}</strong>
          <small>{row.alias||row.chatId} · #{row.messageId} · {new Date(row.date).toLocaleString('uk-UA',{dateStyle:'short',timeStyle:'short'})}</small>
          <div className="history-actions"><button className="dialog-btn primary" disabled={busy} onClick={()=>open(row)}>Редагувати</button><button className="dialog-btn" disabled={busy} onClick={()=>open(row,true)}>Як нове</button></div>
        </div>)}
      </div>
    </div>
  </div>,document.body);
}
