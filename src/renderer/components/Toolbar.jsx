/**
 * Toolbar — the rounded strip above the editor:
 *
 *   ( ↶ )( ↷ )   ( Aa )( B )( list )( table )( link )( media )( Σ )
 *
 * History sits in its own group; the seven formatting buttons follow.
 *
 * Aa, B, list and media open a vertical menu; table, link and Σ act straight
 * away (insert a table, open the "Create link" panel, ask for a formula).
 * The web edition also supports importing Telegram custom emoji packs.
 *
 * @module components/Toolbar
 */

import { useCallback, useRef, useState } from 'react';
import ActionMenu from './ActionMenu.jsx';
import Popover from './Popover.jsx';
import ButtonPicker from './ButtonPicker.jsx';
import EmojiPicker from './EmojiPicker.jsx';
import {
  BoldIcon,
  BulletListIcon,
  FormulaIcon,
  ImageIcon,
  LinkIcon,
  RedoIcon,
  TableIcon,
  TextStyleIcon,
  UndoIcon,
} from './Icons.jsx';
import {
  FORMAT_ACTIONS,
  LIST_ACTIONS,
  MEDIA_ACTIONS,
  TEXT_STYLE_ACTIONS,
  insertFormula,
  insertLink,
  insertTable,
} from '../lib/editor-actions.js';
import { insertSelectedPhotos } from '../lib/photo-picker.js';
import { MAX_PHOTOS } from '../../shared/local-photos.js';
import { useI18n } from '../i18n/index.js';

/**
 * A single outlined toolbar pill.
 * @param {{
 *   icon: Function,
 *   label: string,
 *   onClick: (event: React.MouseEvent) => void,
 *   active?: boolean,
 *   disabled?: boolean,
 *   wide?: boolean,
 *   buttonRef?: React.Ref<HTMLButtonElement>,
 * }} props
 */
function TbButton({
  icon: Icon,
  label,
  onClick,
  active = false,
  disabled = false,
  wide = false,
  buttonRef,
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      className={`tb-btn${wide ? ' wide' : ''}${active ? ' active' : ''}`}
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
    >
      <Icon size={20} />
    </button>
  );
}

/**
 * @param {{ editor: object|null, ctx: object }} props
 */
export default function Toolbar({ editor, ctx, keyboard, setKeyboard }) {
  const { t } = useI18n();
  const [menu, setMenu] = useState(null);
  const [buttonOpen,setButtonOpen] = useState(false);
  const [emojiOpen,setEmojiOpen] = useState(false);
  const formattingRef = useRef(null);
  const styleRef = useRef(null);
  const listRef = useRef(null);
  const mediaRef = useRef(null);
  const photoInput = useRef(null);
  const [photoBusy,setPhotoBusy]=useState(false);
  const choosePhotos=async(event)=>{
    const files=Array.from(event.target.files||[]);event.target.value='';
    if(!files.length||!editor)return;
    if(files.length>MAX_PHOTOS){ctx.photoNotice('Максимум 10 фото за раз.', 'error');return;}
    setPhotoBusy(true);
    try{await insertSelectedPhotos(editor,files);}
    catch(error){ctx.photoNotice(error.message||'Не вдалося додати фото.', 'error');}
    finally{setPhotoBusy(false);}
  };

  const close = useCallback(() => setMenu(null), []);
  const toggle = useCallback((id) => setMenu((prev) => (prev === id ? null : id)), []);

  /** Run a menu action, closing the menu first. */
  const run = useCallback(
    (action) => {
      close();
      if (!editor) return;
      Promise.resolve(action.run(editor, ctx)).catch(() =>
        ctx.notify('toast.networkError', 'error'),
      );
    },
    [editor, ctx, close],
  );

  /** Run a direct (menu-less) toolbar command. */
  const direct = useCallback(
    (fn) => {
      close();
      if (!editor) return;
      Promise.resolve(fn(editor, ctx)).catch(() => ctx.notify('toast.networkError', 'error'));
    },
    [editor, ctx, close],
  );

  const menus = [
    { id: 'formatting', actions: TEXT_STYLE_ACTIONS, anchor: formattingRef, align: 'start' },
    { id: 'style', actions: FORMAT_ACTIONS, anchor: styleRef, align: 'start' },
    { id: 'list', actions: LIST_ACTIONS, anchor: listRef, align: 'start' },
    { id: 'media', actions: MEDIA_ACTIONS, anchor: mediaRef, align: 'center' },
  ];

  const canUndo = !!editor && editor.can().undo();
  const canRedo = !!editor && editor.can().redo();

  return (
    <div className="tfr-toolbar">
      <div className="tb-group">
        <TbButton
          icon={UndoIcon}
          label={t('toolbar.undo')}
          disabled={!canUndo}
          onClick={() => editor && editor.chain().focus().undo().run()}
        />
        <TbButton
          icon={RedoIcon}
          label={t('toolbar.redo')}
          disabled={!canRedo}
          onClick={() => editor && editor.chain().focus().redo().run()}
        />
      </div>

      <div className="tb-group">
      {window.app?.platform === 'web' && <><input ref={photoInput} type="file" accept="image/*" multiple hidden onChange={choosePhotos}/><TbButton icon={ImageIcon} label={photoBusy?'Обробка фото…':'Фото з галереї'} disabled={photoBusy||!editor} onClick={()=>{close();photoInput.current?.click();}}/></>}
      {window.app?.platform === 'web' && <button type="button" className="tb-btn" aria-label="Custom emoji" title="Custom emoji" onClick={()=>{close();setEmojiOpen(true);}} disabled={!editor}>☺</button>}
      {window.app?.platform === 'web' && <button type="button" className="tb-btn" aria-label="Кнопки" title="Кнопки" onClick={()=>{close();setButtonOpen(true);}} disabled={!editor}>▣</button>}
      </div>

      <div className="tb-group">
        <TbButton
          buttonRef={formattingRef}
          icon={TextStyleIcon}
          label={t('toolbar.formatting')}
          wide
          active={menu === 'formatting'}
          onClick={() => toggle('formatting')}
        />
        <TbButton
          buttonRef={styleRef}
          icon={BoldIcon}
          label={t('toolbar.textStyle')}
          active={menu === 'style'}
          onClick={() => toggle('style')}
        />
        <TbButton
          buttonRef={listRef}
          icon={BulletListIcon}
          label={t('toolbar.lists')}
          active={menu === 'list'}
          onClick={() => toggle('list')}
        />
        <TbButton
          icon={TableIcon}
          label={t('toolbar.table')}
          active={!!editor && editor.isActive('table')}
          onClick={() => direct(insertTable)}
        />
        <TbButton
          icon={LinkIcon}
          label={t('toolbar.link')}
          active={!!editor && editor.isActive('link')}
          onClick={() => direct(insertLink)}
        />
        <TbButton
          buttonRef={mediaRef}
          icon={ImageIcon}
          label={window.app?.platform==='web'?'Медіа за посиланням':t('toolbar.media')}
          active={menu === 'media'}
          onClick={() => toggle('media')}
        />
        <TbButton
          icon={FormulaIcon}
          label={t('toolbar.formula')}
          onClick={() => direct(insertFormula)}
        />
      </div>

      {buttonOpen && <ButtonPicker editor={editor} keyboard={keyboard} setKeyboard={setKeyboard} onClose={()=>setButtonOpen(false)}/>}
      {emojiOpen && <EmojiPicker editor={editor} onClose={()=>setEmojiOpen(false)}/>}

      {menus.map((config) => (
        <Popover
          key={config.id}
          open={menu === config.id}
          anchorEl={config.anchor.current}
          align={config.align}
          onClose={close}
        >
          <ActionMenu actions={config.actions} editor={editor} ctx={ctx} onRun={run} />
        </Popover>
      ))}
    </div>
  );
}
