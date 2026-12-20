import {it,expect,vi} from 'vitest';
it('restores emoji-only grant after module relaunch while sending remains locked',async()=>{
  const grant=(Math.floor(Date.now()/1000)+86400)+'.'+'a'.repeat(64);
  const cloud={};
  localStorage.clear();
  window.Telegram={WebApp:{initData:'test-init',CloudStorage:{
    getItem:(k,cb)=>cb(null,cloud[k]||''),
    setItem:(k,v,cb)=>{cloud[k]=v;cb(null,true);}
  }}};
  const fetchMock=vi.fn(async(_url,options)=>{
    const data=JSON.parse(options.body);
    if(data.method==='getMe')return {json:async()=>({ok:true,emoji_grant:grant})};
    expect(data.emojiGrant).toBe(grant);
    expect(data.initData).toBe('test-init');
    expect(options.headers.Authorization).toBe('Bearer ');
    return {json:async()=>({ok:true,result:'emoji'})};
  });
  vi.stubGlobal('fetch',fetchMock);
  try{
    delete window.app;
    let bridge=await import('../../src/renderer/lib/web-bridge.js');
    bridge.installWebBridge();
    expect(await window.app.saveSettings({token:'test-key'})).toEqual({ok:true});
    expect(cloud.tfr_emoji_read_v1).toBe(grant);
    expect(JSON.stringify(cloud)).not.toContain('test-key');
    localStorage.clear();
    delete window.app;vi.resetModules();
    bridge=await import('../../src/renderer/lib/web-bridge.js');
    bridge.installWebBridge();
    expect((await window.app.loadSettings()).tokenSet).toBe(false);
    expect(await window.app.emojiMedia('file123456')).toEqual({ok:true,result:'emoji'});
  }finally{vi.unstubAllGlobals();delete window.app;delete window.Telegram;}
});
