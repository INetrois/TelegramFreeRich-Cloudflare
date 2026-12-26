import {storedMedia} from '../../shared/stored-media.js';
import {escapeText,safeUrl} from '../../shared/html-serializer.js';
import {normalizeButtonRow} from '../../shared/message-buttons.js';
import {registerPhoto,discardPhoto} from '../../shared/local-photos.js';
import {captureSnapshot} from './message-history.js';
const esc=v=>escapeText(String(v??''));
const attr=v=>esc(v).replace(/"/g,'&quot;');
const plain=x=>typeof x==='string'?x:Array.isArray(x)?x.map(plain).join(''):x?.alternative_text||plain(x?.text||x?.expression||'');
const marks={bold:'strong',italic:'em',underline:'u',strikethrough:'s',subscript:'sub',superscript:'sup',marked:'mark',code:'code'};
function link(text,url){const clean=safeUrl(url);return clean?'<a href="'+attr(clean)+'">'+text+'</a>':text;}
export function richText(x,emoji=new Map(),warnings=new Set()){
  if(typeof x==='string')return esc(x).replace(/\n/g,'<br>');
  if(Array.isArray(x))return x.map(v=>richText(v,emoji,warnings)).join('');
  if(!x||typeof x!=='object')return '';
  const inner=()=>richText(x.text,emoji,warnings),mark=marks[x.type];
  if(mark)return '<'+mark+'>'+inner()+'</'+mark+'>';
  if(x.type==='custom_emoji'&&/^\d{1,24}$/.test(x.custom_emoji_id||'')){
    const s=emoji.get(x.custom_emoji_id);
    return '<tg-emoji emoji-id="'+attr(x.custom_emoji_id)+'" data-emoji-thumbnail="'+attr(s?.thumbnail?.file_id||(!s?.is_animated&&!s?.is_video?s?.file_id:''))+'" data-emoji-file="'+attr(s?.is_animated||s?.is_video?s.file_id:'')+'" data-emoji-format="'+(s?.is_animated?'tgs':s?.is_video?'webm':'')+'">'+esc(x.alternative_text||s?.emoji||'🙂')+'</tg-emoji>';
  }
  if(x.type==='spoiler')return '<span data-spoiler="">'+inner()+'</span>';
  if(x.type==='mathematical_expression')return '<span data-inline-math="">'+esc(x.expression)+'</span>';
  if(x.type==='url'||x.type==='text_link')return link(inner(),x.url);
  if(x.type==='text_mention')return link(inner(),'tg://user?id='+x.user?.id);
  if(x.type==='email_address')return link(inner(),'mailto:'+x.email_address);
  if(x.type==='phone_number')return link(inner(),'tel:'+x.phone_number);
  if(['date_time','button','anchor','anchor_link','reference','reference_link'].includes(x.type))warnings.add('Деякі спеціальні текстові елементи спрощено.');
  return inner();
}
function keyboardRow(row,warnings){
  const buttons=(row||[]).map(b=>({label:plain(b.text),type:b.url?'url':b.copy_text?'copy_text':'unsupported',value:b.url||b.copy_text?.text||'',style:b.style||''}));
  const valid=normalizeButtonRow(buttons);
  if(!valid.length&&buttons.length)warnings.add('Деякі кнопки не підтримуються редактором.');
  return valid;
}
// Telegram entity offsets use UTF-16 units, as JavaScript strings do.
function ordinaryText(text,entities,emoji,warnings){
  const sorted=(entities||[]).filter(e=>Number.isInteger(e.offset)&&Number.isInteger(e.length)&&e.length>0&&e.offset>=0&&e.offset+e.length<=text.length).sort((a,b)=>a.offset-b.offset||b.length-a.length);
  function segment(start,end,items){
    let out='',pos=start;
    for(let i=0;i<items.length;i++){
      const e=items[i],stop=e.offset+e.length;
      if(e.offset<pos||stop>end)continue;
      out+=esc(text.slice(pos,e.offset)).replace(/\n/g,'<br>');
      const nested=items.slice(i+1).filter(v=>v.offset>=e.offset&&v.offset+v.length<=stop);
      const content=segment(e.offset,stop,nested);
      if(e.type==='custom_emoji')out+=richText({...e,alternative_text:text.slice(e.offset,stop)},emoji,warnings);
      else if(marks[e.type])out+='<'+marks[e.type]+'>'+content+'</'+marks[e.type]+'>';
      else if(e.type==='spoiler')out+='<span data-spoiler="">'+content+'</span>';
      else if(e.type==='text_link')out+=link(content,e.url);
      else if(e.type==='text_mention')out+=link(content,'tg://user?id='+e.user?.id);
      else if(e.type==='pre'){out+='<code>'+content+'</code>';warnings.add('Кодовий блок імпортовано як звичайний код.');}
      else out+=content;
      pos=stop;
    }
    return out+esc(text.slice(pos,end)).replace(/\n/g,'<br>');
  }
  return '<p>'+segment(0,text.length,sorted)+'</p>';
}
export async function importMessage(message,api){
  const warnings=new Set(),emoji=new Map(),ids=new Set(),urls=[];
  function scan(v){if(!v||typeof v!=='object')return;if(v.type==='custom_emoji'&&v.custom_emoji_id)ids.add(v.custom_emoji_id);for(const child of Object.values(v))scan(child);}
  scan(message);
  for(let i=0;i<ids.size;i+=200){
    const result=await api('historyEmoji',{ids:[...ids].slice(i,i+200)});
    if(result.ok)for(const s of result.result||[])emoji.set(s.custom_emoji_id,s);
  }
  const rt=v=>richText(v,emoji,warnings);
  const caption=b=>' data-caption="'+attr(plain(b.caption?.text))+'" data-credit="'+attr(plain(b.caption?.credit))+'"';
  async function photoUrl(sizes){
    const sorted=(sizes||[]).filter(s=>s.file_id&&(!s.file_size||s.file_size<=2*1024*1024)).sort((a,b)=>b.width*b.height-a.width*a.height);
    if(!sorted.length)throw Error('Telegram не повернув доступний розмір фото.');
    const res=await api('historyPhoto',{file_id:sorted[0].file_id});
    if(!res.ok)throw Error(res.description||'Не вдалося отримати фото.');
    const url=registerPhoto(new Blob([Uint8Array.from(atob(res.result),c=>c.charCodeAt(0))],{type:'image/jpeg'}));urls.push(url);return url;
  }
  async function blocks(list){let html='';for(const b of list||[])html+=await block(b);return html;}
  async function block(b){
    if(!b||typeof b!=='object')return '';
    switch(b.type){
      case 'paragraph':return '<p>'+rt(b.text)+'</p>';
      case 'heading':{const n=Math.max(1,Math.min(6,Number(b.size)||2));return '<h'+n+'>'+rt(b.text)+'</h'+n+'>';}
      case 'pre':return '<pre><code class="language-'+attr(b.language||'')+'">'+esc(plain(b.text))+'</code></pre>';
      case 'footer':return '<footer>'+rt(b.text)+'</footer>';
      case 'divider':return '<hr>';
      case 'mathematical_expression':return '<div class="tg-math" data-formula="'+attr(b.expression)+'"></div>';
      case 'blockquote':case 'expandable_blockquote':case 'pullquote':return '<blockquote '+(b.type==='pullquote'?'data-pullquote="" ':'')+'data-attribution="'+attr(plain(b.credit))+'">'+(b.blocks?await blocks(b.blocks):'<p>'+rt(b.text)+'</p>')+'</blockquote>';
      case 'details':return '<details><summary>'+esc(plain(b.summary))+'</summary>'+await blocks(b.blocks)+'</details>';
      case 'list':{
        const items=b.items||[],tasks=items.some(i=>i.has_checkbox),tag=!tasks&&items.some(i=>i.value!==undefined||i.type)?'ol':'ul';
        let html='<'+tag+(tasks?' data-type="taskList"':'')+'>';
        for(const item of items)html+='<li'+(tasks?' data-type="taskItem" data-checked="'+!!item.is_checked+'"':'')+'>'+await blocks(item.blocks)+'</li>';
        return html+'</'+tag+'>';
      }
      case 'table':return '<table>'+((b.cells||[]).map(row=>'<tr>'+row.map(c=>{const tag=c.is_header?'th':'td';return '<'+tag+' colspan="'+Math.max(1,Math.min(20,Number(c.colspan)||1))+'" rowspan="'+Math.max(1,Math.min(20,Number(c.rowspan)||1))+'"><p>'+rt(c.text)+'</p></'+tag+'>';}).join('')+'</tr>').join(''))+'</table>';
      case 'map':return '<div class="tg-map" data-lat="'+attr(b.location?.latitude)+'" data-lon="'+attr(b.location?.longitude)+'"></div>';
      case 'buttons':{const row=keyboardRow(b.buttons,warnings);return row.length?'<div data-button-row="'+attr(JSON.stringify(row))+'"></div>':'';}
      case 'photo':if(b.has_spoiler)warnings.add('Фото зі спойлером імпортовано без спойлеру.');return '<img src="'+attr(await photoUrl(b.photo))+'"'+caption(b)+'>';
      case 'video':case 'animation':case 'audio':case 'voice_note':{
        const m=storedMedia(b.type,b[b.type]?.file_id);
        if(!m)throw Error('Telegram не повернув ідентифікатор медіа.');
        warnings.add('Відео й аудіо збережені за file ID; у редакторі показується заглушка.');
        return '<div data-telegram-media="" data-kind="'+m.kind+'" data-file-id="'+attr(m.fileId)+'"'+caption(b)+'></div>';
      }
      case 'collage':case 'slideshow':{
        if(!(b.blocks||[]).every(i=>i.type==='photo'))throw Error('У повідомленні є галерея з непідтримуваним медіа.');
        const images=[];for(const item of b.blocks||[])images.push(await photoUrl(item.photo));
        return '<div class="tg-gallery" data-kind="'+b.type+'" data-images="'+attr(images.join(','))+'"'+caption(b)+'>'+images.map(src=>'<img src="'+attr(src)+'">').join('')+'</div>';
      }
      default:throw Error('Редактор поки не підтримує відновлення блоку: '+String(b.type));
    }
  }
  try{
    let html;
    if(Array.isArray(message.rich_message?.blocks))html=await blocks(message.rich_message.blocks);
    else if(message.photo){html='<img src="'+attr(await photoUrl(message.photo))+'">'+ordinaryText(message.caption||'',message.caption_entities,emoji,warnings);warnings.add('Звичайне фотоповідомлення перетворено на Rich.');}
    else if(typeof message.text==='string')html=ordinaryText(message.text,message.entities,emoji,warnings);
    else throw Error('Цей тип повідомлення не підтримується.');
    const keyboard=(message.reply_markup?.inline_keyboard||[]).map(row=>keyboardRow(row,warnings)).filter(row=>row.length);
    if(!html.trim())throw Error('Не знайдено вмісту для редагування.');
    return {snapshot:captureSnapshot(html,keyboard,!!message.rich_message?.is_rtl),warnings:[...warnings],html,keyboard,isRtl:!!message.rich_message?.is_rtl};
  }catch(e){urls.forEach(discardPhoto);throw e;}
}
