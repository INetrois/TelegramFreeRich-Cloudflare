import {it,expect,vi} from 'vitest';
import {Editor} from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import {registerPhoto,localPhoto,discardPhoto} from '../../src/shared/local-photos.js';
import {serializeEditorHtml} from '../../src/shared/html-serializer.js';
import {parseAllBlocks} from '../../src/shared/block-parser.js';

it('previews a real registered gallery photo and serializes an attachment reference, never a blob URL',()=>{
  const oldCreate=URL.createObjectURL,oldRevoke=URL.revokeObjectURL;
  URL.createObjectURL=vi.fn(()=> 'blob:https://example.test/gallery-photo');
  URL.revokeObjectURL=vi.fn();
  const blob=new Blob([new Uint8Array([255,216,255,217])],{type:'image/jpeg'});
  const url=registerPhoto(blob);
  const editor=new Editor({extensions:[StarterKit,Image],content:'<p>caption</p>'});
  try {
    const photo=localPhoto(url);
    expect(editor.commands.insertContent({type:'image',attrs:{src:url}})).toBe(true);
    const html=editor.getHTML();
    const msg=serializeEditorHtml(html);
    expect(msg.html).toContain('<img src="tg://photo?id='+photo.id+'"/>');
    expect(msg.html).not.toContain('blob:');
    expect(msg.uploads).toEqual([photo]);
    expect(msg.media).toBe(1);
    expect(parseAllBlocks(new DOMParser().parseFromString(html,'text/html').body)).toContainEqual(expect.objectContaining({url}));
    expect(serializeEditorHtml('<img src="blob:https://example.test/unregistered"/>').html).toBe('');
    expect(serializeEditorHtml('<img src="data:image/jpeg;base64,AA=="/>').html).toBe('');
  } finally {
    editor.destroy();discardPhoto(url);
    URL.createObjectURL=oldCreate;URL.revokeObjectURL=oldRevoke;
  }
});
