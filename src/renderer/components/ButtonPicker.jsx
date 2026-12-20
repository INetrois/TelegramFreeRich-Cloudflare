import { useState } from 'react';
import { createPortal } from 'react-dom';
import { normalizeButtonRow } from '../../shared/message-buttons.js';
import { MessageButtonRow } from './Preview.jsx';

const blank=()=>({label:'',type:'url',value:'',style:''});
export default function ButtonPicker({editor,keyboard,setKeyboard,onClose}) {
  const [placement,setPlacement]=useState('inside');
  const [row,setRow]=useState([blank()]);
  const [editing,setEditing]=useState(-1);
  const [error,setError]=useState('');
  function update(i,patch){setRow(old=>old.map((b,j)=>i===j?{...b,...patch}:b));setError('');}
  function save(){
    const buttons=normalizeButtonRow(row);
    if(!buttons.length){setError('Вкажи текст і дійсне https://, http:// або tg:// посилання чи текст для копіювання.');return;}
    if(placement==='inside'){
      if(!editor.chain().focus().insertContent({type:'buttonRow',attrs:{buttons}}).run()){setError('Не вдалося вставити кнопки в цьому місці.');return;}
    } else {
      if(editing<0 && keyboard.length>=10){setError('Максимум 10 рядів під повідомленням.');return;}
      setKeyboard(old=>editing<0?[...old,buttons]:old.map((r,i)=>i===editing?buttons:r));
    }
    onClose();
  }
  return createPortal(<div className="overlay" onMouseDown={e=>e.target===e.currentTarget&&onClose()}>
    <div className="sheet" role="dialog" aria-label="Кнопки повідомлення">
      <div className="sheet-head"><h3>Кнопки</h3><button className="sheet-close" onClick={onClose} aria-label="Закрити">×</button></div>
      <div className="sheet-body">
        <label htmlFor="button-placement">Розташування</label>
        <select id="button-placement" value={placement} onChange={e=>{setPlacement(e.target.value);setEditing(-1);setRow([blank()]);setError('');}}>
          <option value="inside">У повідомленні</option><option value="below">Під повідомленням</option>
        </select>
        {placement==='below'&&keyboard.map((buttons,i)=><div key={i} className="button-existing"><MessageButtonRow buttons={buttons}/><button className="dialog-btn" onClick={()=>{setEditing(i);setRow(buttons.map(b=>({...b})));setError('');}}>✎</button><button className="dialog-btn" aria-label="Видалити ряд" onClick={()=>{setKeyboard(old=>old.filter((_,j)=>j!==i));setEditing(-1);setRow([blank()]);}}>×</button></div>)}
        {row.map((b,i)=><div className="button-fields" key={i}>
          <div className="button-field-head"><label htmlFor={'button-label-'+i}>Текст кнопки</label>{row.length>1&&<button className="dialog-btn" onClick={()=>setRow(old=>old.filter((_,j)=>i!==j))}>×</button>}</div>
          <input id={'button-label-'+i} value={b.label} maxLength={64} onChange={e=>update(i,{label:e.target.value})} placeholder="Наприклад, Відкрити"/>
          <select aria-label="Дія кнопки" value={b.type} onChange={e=>update(i,{type:e.target.value,value:''})}><option value="url">Відкрити посилання</option><option value="copy_text">Скопіювати текст</option></select>
          <input aria-label={b.type==='url'?'Посилання':'Текст для копіювання'} value={b.value} onChange={e=>update(i,{value:e.target.value})} maxLength={b.type==='url'?2048:256} placeholder={b.type==='url'?'https://t.me/…':'Текст для копіювання'}/>
          <select aria-label="Колір кнопки" value={b.style} onChange={e=>update(i,{style:e.target.value})}><option value="">Стандартний</option><option value="primary">Синій</option><option value="success">Зелений</option><option value="danger">Червоний</option></select>
        </div>)}
        <button className="dialog-btn" disabled={row.length>=4} onClick={()=>setRow(old=>[...old,blank()])}>+ Кнопка в цей ряд</button>
        {error&&<p className="sheet-status error" role="alert">{error}</p>}
        <button className="dialog-btn primary" onClick={save}>{editing<0?'Додати ряд':'Зберегти ряд'}</button>
      </div>
    </div>
  </div>,document.body);
}
