/**
 * App — application shell.
 *
 *   ┌ titlebar ──────────────────────────────────── ─ □ ✕ ┐
 *   │ [Aa][B][list][table][link][media][Σ]                  │
 *   │                                                       │
 *   │  editor                              │  preview       │
 *   │                                                       │
 *   │ (✦A)                        chars   (🗑)         (➤)  │
 *   └───────────────────────────────────────────────────────┘
 *
 * @module App
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EditorContent } from '@tiptap/react';

import { parseRenewTarget } from './lib/renew-target.js';
import HistoryDialog from './components/HistoryDialog.jsx';
import { captureSnapshot,saveMessage } from './lib/message-history.js';
import BottomBar from './components/BottomBar.jsx';
import { DialogProvider, useDialogs } from './components/Dialog.jsx';
import Preview, { MessageButtonRow } from './components/Preview.jsx';
import Settings from './components/Settings.jsx';
import TitleBar from './components/TitleBar.jsx';
import { ToastProvider, useToast } from './components/Toast.jsx';
import TableBubble from './components/TableBubble.jsx';
import Toolbar from './components/Toolbar.jsx';
import useTfrEditor from './components/useTfrEditor.js';
import { I18nProvider, useI18n } from './i18n/index.js';
import {
  buildChecklistBody,
  buildDraftBody,
  buildEditBody,
  buildRichMessageBody,
  checkChecklist,
  checkLimits,
  isPrivateChatId,
  serializeEditorHtml,
} from '../shared/html-serializer.js';
import { DEFAULT_LANG, DEFAULT_THEME } from '../shared/constants.js';
import { insertLink } from './lib/editor-actions.js';
import { emojiDelivery } from './lib/emoji-packs.js';

const THEME_KEY = 'tfr-theme';
const LANG_KEY = 'tfr-lang';
const EDIT_ID_KEY = 'tfr-edit-id';
const RTL_KEY = 'tfr-rtl';

/** Draft streaming needs a stable non-zero id so updates animate in place. */
const DRAFT_ID = 1;

/**
 * @param {{ lang: string, onLangChange: (lang: string) => void }} props
 */
function Shell({ lang, onLangChange }) {
  const { t, dir } = useI18n();
  const toast = useToast();
  const { askText, askLink, confirm } = useDialogs();

  const [theme, setTheme] = useState(() => localStorage.getItem(THEME_KEY) || DEFAULT_THEME);
  const [settings, setSettings] = useState(() => ({
    tokenSet: false,
    chatId: '',
    editId: localStorage.getItem(EDIT_ID_KEY) || '',
    lang,
  }));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [historyOpen,setHistoryOpen]=useState(false);
  const [historyInitial,setHistoryInitial]=useState('');
  const [historyChat,setHistoryChat]=useState(undefined);
  const [settingsReady,setSettingsReady]=useState(false);
  const renewTarget=useRef(window.app?.platform==='web'?parseRenewTarget(window.location.search):null);
  const renewStarted=useRef(false);
  const renewUnlock=useRef(false);
  const [importWarning,setImportWarning]=useState('');
  const [keyboardUnknown,setKeyboardUnknown]=useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [isRtl, setIsRtl] = useState(() => localStorage.getItem(RTL_KEY) === '1');
  const [html, setHtml] = useState('');
  const [charCount, setCharCount] = useState(0);
  const [mode, setMode] = useState('rich');
  const [keyboard,setKeyboard] = useState([]);
  const [sending, setSending] = useState(false);

  const tRef = useRef(t);
  tRef.current = t;

  const handleUpdate = useCallback((nextHtml, text) => {
    setHtml(nextHtml);
    setCharCount(text.length);
  }, []);

  const editor = useTfrEditor({
    placeholder: () => tRef.current('editor.placeholder'),
    onUpdate: handleUpdate,
    // Read through the ref so the gallery labels follow a language change.
    t: (key) => tRef.current(key),
  });

  /* ── persisted preferences ── */

  useEffect(() => {
    document.body.classList.toggle('light', theme === 'light');
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem(LANG_KEY, lang);
    document.documentElement.lang = lang;
    document.documentElement.dir = dir;
  }, [lang, dir]);

  useEffect(() => {
    localStorage.setItem(RTL_KEY, isRtl ? '1' : '0');
  }, [isRtl]);

  // Removed, not skipped, when it is cleared. Only writing on a non-empty value
  // meant an emptied field came back on the next launch, and "Edit" mode then
  // silently rewrote whichever message that stale ID pointed at.
  useEffect(() => {
    if (settings.editId) localStorage.setItem(EDIT_ID_KEY, settings.editId);
    else localStorage.removeItem(EDIT_ID_KEY);
  }, [settings.editId]);

  // Load chat ID / token presence / language from the main process on mount.
  useEffect(() => {
    if (!window.app || !window.app.loadSettings) {setSettingsReady(true);return;}
    window.app
      .loadSettings()
      .then((loaded) => {
        setSettings((prev) => ({ ...prev, ...loaded }));
        if (loaded.lang && loaded.lang !== lang) onLangChange(loaded.lang);
      })
      .catch(() => {}).finally(()=>setSettingsReady(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A Telegram /renew button contains both IDs. Wait for editor and preferences
  // before opening the target; never inherit the last selected channel.
  useEffect(()=>{
    if(!settingsReady||!editor||!renewTarget.current||renewStarted.current)return;
    renewStarted.current=true;
    setHistoryChat(renewTarget.current.chatId);
    setHistoryInitial(renewTarget.current.messageId);
    setHistoryOpen(true);
  },[settingsReady,editor]);

  /* ── services handed to the action registry ── */

  const notify = useCallback((key, type) => toast(tRef.current(key), type), [toast]);

  const toggleRtl = useCallback(() => {
    setIsRtl((prev) => {
      notify(prev ? 'toast.rtlOff' : 'toast.rtlOn');
      return !prev;
    });
  }, [notify]);

  const ctx = useMemo(() => ({ askText, askLink, notify, photoNotice:toast }), [askText, askLink, notify, toast]);

  /* ── send ── */

  const handleSend = useCallback(async () => {
    if (!settings.tokenSet) {
      if (window.app?.platform === 'web') toast('Unlock the editor in Settings.', 'error');
      else notify('toast.configureToken', 'error');
      setSettingsOpen(true);
      return;
    }
    const automatic = !settings.chatId && !!window.app?.canAutoChat?.();
    if (!settings.chatId && !automatic) {
      notify('toast.setChatId', 'error');
      setSettingsOpen(true);
      return;
    }
    // Not `charCount === 0`: a message of nothing but a photo, a gallery or a
    // map has no characters at all and is still perfectly sendable. Whether
    // anything survived serialization is checked below instead.
    if (!html.trim()) {
      notify('toast.nothingToSend', 'error');
      return;
    }
    if (mode === 'edit' && !settings.editId) {
      notify('toast.needEditId', 'error');
      setSettingsOpen(true);
      return;
    }

    if (mode === 'draft' && keyboard.length) {
      toast('Кнопки під повідомленням доступні в режимі надсилання або редагування.', 'error');
      return;
    }

    // Drafts stream into a private chat only, and need a non-zero draft_id.
    if (mode === 'draft' && !automatic && !isPrivateChatId(settings.chatId)) {
      notify('toast.draftPrivateOnly', 'error');
      return;
    }

    setSending(true);
    try {
      // A task list normally rides inside the message as Rich HTML's own
      // `<input type="checkbox">` list, which works in any chat. Telegram's
      // *interactive* checklist is a separate method, and it only works for a
      // bot acting for a connected business account in a private chat — so it
      // is used exactly when both of those hold.
      const businessId = settings.businessConnectionId || '';
      const asChecklist = !!businessId && (automatic || isPrivateChatId(settings.chatId));
      const message = serializeEditorHtml(html, { inlineChecklist: !asChecklist });
      if (message.uploads?.length && mode === 'draft') {
        toast('Фото з галереї доступні в режимі Rich або Edit, а не Draft.', 'error');setSending(false);return;
      }
      if (message.uploads?.length && (message.uploads.length>10 || message.uploads.reduce((n,p)=>n+p.blob.size,0)>12*1024*1024)) {
        toast('До 10 фото, сумарно до 12 МБ.', 'error');setSending(false);return;
      }
      const limits = checkLimits(message);
      if (!limits.ok) {
        notify(`toast.limit.${limits.reason}`, 'error');
        setSending(false);
        return;
      }

      // Only worth a word when the user configured a business connection and
      // still did not get the interactive form: the chat is the reason.
      if (message.inlinedChecklist && businessId) {
        notify('toast.checklistPrivateOnly', 'info');
      }

      if (asChecklist && message.checklist.length > 0) {
        if (keyboard.length) { toast('Кнопки під повідомленням несумісні з інтерактивним чеклістом.', 'error'); setSending(false); return; }
        const valid = checkChecklist(message.checklist);
        if (!valid.ok) {
          notify(`toast.checklist.${valid.reason}`, 'error');
          setSending(false);
          return;
        }
        // Telegram takes a title above the tasks, and there is no way to send a
        // task pre-ticked — only markChecklistTasksAsDone can do that later.
        const title = await askText({
          titleKey: 'dialog.checklistTitle',
          placeholder: tRef.current('dialog.checklistTitlePlaceholder'),
        });
        if (title === null) {
          setSending(false);
          return;
        }
        if (message.checklist.some((item) => item.done)) {
          notify('toast.checklistDoneIgnored', 'info');
        }
        const result = await window.app.api(
          'sendChecklist',
          buildChecklistBody(message.checklist, settings.chatId, {
            title: title.trim() || tRef.current('dialog.checklistTitleFallback'),
            businessConnectionId: businessId,
          }),
        );
        if (!result.ok) {
          toast(`${tRef.current('toast.networkError')}: ${result.description}`, 'error');
        } else if (!message.html) {
          notify('toast.checklistSent', 'success');
        }
      }

      if (message.html) {
        const options = { isRtl,storedMedia:message.storedMedia, ...(window.app?.platform === 'web' && !(mode==='edit'&&keyboardUnknown&&!keyboard.length) ? {keyboard} : {}) };
        const send=(method,body)=>message.uploads?.length?window.app.apiWithPhotos(method,body,message.uploads):window.app.api(method,body);
        let result;
        if (mode === 'draft') {
          result = await send(
            'sendRichMessageDraft',
            buildDraftBody(message.html, settings.chatId, DRAFT_ID, options),
          );
        } else if (mode === 'edit') {
          result = await send(
            'editMessageText',
            buildEditBody(message.html, settings.chatId, settings.editId, options),
          );
        } else {
          result = await send(
            'sendRichMessage',
            buildRichMessageBody(message.html, settings.chatId, options),
          );
        }

        if (result.ok) {
          // Store what the user composed, not a lossy Telegram representation.
          if(window.app?.platform==='web'&&mode!=='draft'&&result.result?.message_id&&result.result?.chat?.id){
            const snapshot=captureSnapshot(html,keyboard,isRtl);
            try{if(!await saveMessage({chatId:result.result.chat.id,messageId:result.result.message_id,alias:settings.chatId||'',snapshot}))toast('Повідомлення надіслано, але історію не збережено.','error');}catch{toast('Повідомлення надіслано, але історію не збережено.','error');}
          }
          const emojiStatus = emojiDelivery(message.html, result.result);
          if (emojiStatus && emojiStatus.kept < emojiStatus.requested) {
            toast(`Message sent, but Telegram returned only ${emojiStatus.kept}/${emojiStatus.requested} custom emoji. Check the bot's Telegram Premium / Fragment eligibility and target chat.`, 'error');
          } else {
            notify(
              mode === 'draft' ? 'toast.draftSent' : mode === 'edit' ? 'toast.edited' : 'toast.sent',
              'success',
            );
          }
        } else {
          toast(`${tRef.current('toast.networkError')}: ${result.description}`, 'error');
        }
      } else if (message.checklist.length === 0) {
        notify('toast.nothingToSend', 'error');
      }
    } catch {
      notify('toast.networkError', 'error');
    }
    setSending(false);
  }, [settings, html, mode, isRtl, notify, toast, askText, keyboard, keyboardUnknown]);

  const openHistory=()=>{renewTarget.current=null;setHistoryChat(undefined);setHistoryInitial('');setHistoryOpen(true);};
  async function loadHistory(record,copy){
    if(!editor)return;
    if(!editor.isEmpty||keyboard.length){
      const ok=await confirm({titleKey:'dialog.clearTitle',bodyKey:'dialog.clearBody',confirmKey:'dialog.clearConfirm',danger:true});
      if(!ok)return;
    }
    editor.commands.setContent(record.html);
    setHtml(editor.getHTML());setCharCount(editor.getText().length);
    setKeyboard(record.keyboard||[]);setIsRtl(!!record.isRtl);
    setSettings(prev=>({...prev,chatId:record.chatId||'',editId:copy?'':String(record.messageId)}));
    setMode(copy?'rich':'edit');setKeyboardUnknown(!copy&&!!record.keyboardUnknown);setImportWarning((record.warnings||[]).join(' '));setHistoryOpen(false);renewTarget.current=null;renewUnlock.current=false;
    toast(copy?'Повідомлення відкрито як нове.':'Повідомлення завантажено для редагування.','success');
  }
  const handleClear = useCallback(async () => {
    if (charCount === 0 && !html.trim() && !keyboard.length) return;
    const ok = await confirm({
      titleKey: 'dialog.clearTitle',
      bodyKey: 'dialog.clearBody',
      confirmKey: 'dialog.clearConfirm',
      danger: true,
    });
    if (!ok || !editor) return;
    editor.chain().focus().clearContent(true).run();
    setHtml('');
    setKeyboard([]);
    setCharCount(0);
    notify('toast.cleared');
  }, [charCount, html, confirm, editor, notify, keyboard]);

  /* ── shortcuts ── */

  useEffect(() => {
    const onKeyDown = (event) => {
      const mod = event.ctrlKey || event.metaKey;
      if (!mod) return;
      if (event.key === 'Enter') {
        // Inside a code block Ctrl+Enter belongs to the editor (exit code block).
        if (editor && editor.isActive('codeBlock')) return;
        event.preventDefault();
        handleSend();
      } else if (event.key === ',') {
        event.preventDefault();
        setSettingsOpen(true);
      } else if (!event.shiftKey && event.key.toLowerCase() === 'p') {
        // Ctrl+Shift+P stays with the editor (spoiler).
        event.preventDefault();
        setPreviewOpen((v) => !v);
      } else if (event.key.toLowerCase() === 'k' && editor) {
        event.preventDefault();
        insertLink(editor, ctx);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSend, editor, ctx]);

  return (
    <>
      <TitleBar
        tokenSet={settings.tokenSet}
        previewOpen={previewOpen}
        isRtl={isRtl}
        onToggleRtl={toggleRtl}
        onTogglePreview={() => setPreviewOpen((v) => !v)}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenHistory={openHistory}
      />

      {window.app?.platform==='web'&&mode==='edit'&&settings.editId&&<div className="edit-target"><span>Редагування #{settings.editId} · {settings.chatId||'особистий чат'}</span><button type="button" onClick={()=>{setMode('rich');setSettings(prev=>({...prev,editId:''}));setImportWarning('');setKeyboardUnknown(false);}}>Як нове</button></div>}
      {importWarning&&<div className="import-warning" role="status">{importWarning}<button type="button" onClick={()=>setImportWarning('')}>×</button></div>}
      <Toolbar editor={editor} ctx={ctx} keyboard={keyboard} setKeyboard={setKeyboard} />

      <main className={`workspace${previewOpen ? ' with-preview' : ''}`}>
        <div className="editor-pane" dir={isRtl ? 'rtl' : 'ltr'}>
          <EditorContent editor={editor} />
          <TableBubble editor={editor} />
          {!!keyboard.length && <div className="editor-keyboard"><small>Кнопки під повідомленням</small>{keyboard.map((buttons,i)=><MessageButtonRow key={i} buttons={buttons}/>)}</div>}
        </div>
        {previewOpen && <Preview html={html} keyboard={keyboard} isRtl={isRtl} onClose={() => setPreviewOpen(false)} />}
      </main>

      <BottomBar
        editor={editor}
        ctx={ctx}
        charCount={charCount}
        mode={mode}
        onModeChange={setMode}
        sending={sending}
        onSend={handleSend}
        onClear={handleClear}
      />

      {historyOpen&&<HistoryDialog settings={settings} initialId={historyInitial} initialChat={historyChat} onLoad={loadHistory} onClose={()=>{setHistoryOpen(false);renewTarget.current=null;renewUnlock.current=false;}} onUnlock={()=>{renewUnlock.current=!!renewTarget.current;setHistoryOpen(false);setSettingsOpen(true);}}/>}
      <Settings
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onSaved={(next, { announce = true } = {}) => {
          setSettings(next);
          if(renewUnlock.current&&renewTarget.current&&next.tokenSet){
            renewUnlock.current=false;
            setHistoryChat(renewTarget.current.chatId);setHistoryInitial(renewTarget.current.messageId);
            setSettingsOpen(false);setHistoryOpen(true);
          }else if(window.app?.platform==='web'&&next.editId&&(next.editId!==settings.editId||next.chatId!==settings.chatId)){
            setMode('rich');setHistoryChat(undefined);setHistoryInitial(next.editId);setHistoryOpen(true);
          }
          if (announce) notify('toast.settingsSaved', 'success');
        }}
        theme={theme}
        onThemeChange={setTheme}
        lang={lang}
        onLangChange={onLangChange}
      />
    </>
  );
}

export default function App() {
  const [lang, setLang] = useState(() => localStorage.getItem(LANG_KEY) || DEFAULT_LANG);

  return (
    <I18nProvider lang={lang}>
      <ToastProvider>
        <DialogProvider>
          <Shell lang={lang} onLangChange={setLang} />
        </DialogProvider>
      </ToastProvider>
    </I18nProvider>
  );
}
