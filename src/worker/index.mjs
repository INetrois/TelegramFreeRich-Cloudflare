const METHODS = new Set(['getMe', 'sendRichMessage', 'sendRichMessageDraft', 'editMessageText', 'sendChecklist', 'getStickerSet', 'emojiPreview']);
const MAX_BODY = 512 * 1024;
const headers = {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const readOnly = new Set(['getMe','getStickerSet','emojiPreview']);
const answer = (description, status) => Response.json({ok:false, description}, {status,headers});
async function matches(a,b) {
  const enc = new TextEncoder();
  const [x,y] = await Promise.all([a,b].map(v=>crypto.subtle.digest('SHA-256',enc.encode(v))));
  const u=new Uint8Array(x), v=new Uint8Array(y);
  let diff=0;
  for(let i=0;i<u.length;i++) diff |= u[i]^v[i];
  return diff===0;
}
async function readLimited(request) {
  if (Number(request.headers.get('content-length')) > MAX_BODY) throw new Error('Too large');
  const reader=request.body?.getReader();
  if (!reader) throw new Error('Missing body');
  let size=0;
  const decoder=new TextDecoder();
  let text='';
  while(true) {
    const {done,value}=await reader.read();
    if(done) break;
    size+=value.byteLength;
    if(size>MAX_BODY) { await reader.cancel(); throw new Error('Too large'); }
    text+=decoder.decode(value,{stream:true});
  }
  return JSON.parse(text+decoder.decode());
}
export default {
  async fetch(request,env) {
    const url=new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    if(url.pathname!=='/api/telegram') return answer('Not found',404);
    if(request.method!=='POST') return answer('Method not allowed',405);
    if(!env.EDITOR_ACCESS_KEY || env.EDITOR_ACCESS_KEY.length < 32 || !env.TELEGRAM_BOT_TOKEN) return answer('Server secrets are not configured',503);
    const origin=request.headers.get('Origin');
    if(origin && origin!==url.origin) return answer('Cross-origin requests forbidden',403);
    const key=request.headers.get('Authorization') || '';
    if(!key.startsWith('Bearer ') || key.length>1024 || !await matches(key.slice(7),env.EDITOR_ACCESS_KEY)) return answer('Invalid access key',401);
    if(!(request.headers.get('Content-Type')||'').startsWith('application/json')) return answer('JSON required',415);
    let data;
    try { data=await readLimited(request); } catch { return answer('Invalid or oversized JSON body',400); }
    if(!data || !METHODS.has(data.method) || !data.body || typeof data.body!=='object' || Array.isArray(data.body)) return answer('Invalid method or body',400);
    if(!readOnly.has(data.method) && !/^(?:-?\d+|@[A-Za-z0-9_]{5,})$/.test(String(data.body.chat_id??''))) return answer('Invalid chat ID',400);
    if(data.method==='getStickerSet' && !/^[A-Za-z0-9_]{1,64}$/.test(data.body.name || '')) return answer('Invalid emoji pack',400);
    if(data.method==='emojiPreview') {
      if(!/^[A-Za-z0-9_-]{8,256}$/.test(data.body.file_id || '')) return answer('Invalid file ID',400);
      try {
        const fileResponse=await fetch('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/getFile',{
          method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({file_id:data.body.file_id}),
          redirect:'error',signal:AbortSignal.timeout(15000)
        });
        const file=await fileResponse.json();
        const path=file.result?.file_path || '';
        if(!file.ok || !/^(?:stickers|thumbnails)\/[A-Za-z0-9_.-]+\.(?:webp|png|jpg|jpeg)$/i.test(path) || (file.result.file_size||0)>256*1024) return answer('Preview unavailable',404);
        const image=await fetch('https://api.telegram.org/file/bot'+env.TELEGRAM_BOT_TOKEN+'/'+path,{redirect:'error',signal:AbortSignal.timeout(15000)});
        if(!image.ok || Number(image.headers.get('content-length'))>256*1024) return answer('Preview unavailable',404);
        const buffer=new Uint8Array(await image.arrayBuffer());
        if(buffer.length>256*1024) return answer('Preview unavailable',404);
        const ext=path.split('.').pop().toLowerCase();
        const mime=ext==='jpg'||ext==='jpeg'?'image/jpeg':'image/'+ext;
        let chars='';
        for(let i=0;i<buffer.length;i++) chars+=String.fromCharCode(buffer[i]);
        return Response.json({ok:true,result:'data:'+mime+';base64,'+btoa(chars)},{headers});
      } catch { return answer('Preview unavailable',502); }
    }
    if (data.body.allow_paid_broadcast) return answer('Paid broadcasts are disabled',400);
    try {
      const tg=await fetch('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/'+data.method,{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data.method==='getMe'?{}:data.method==='getStickerSet'?{name:data.body.name}:data.body),
        redirect:'error',signal:AbortSignal.timeout(25000)
      });
      const result=await tg.json();
      // Never return the server token, including in exceptional upstream errors.
      const safe=JSON.stringify(result).split(env.TELEGRAM_BOT_TOKEN).join('[redacted]');
      return new Response(safe,{status:tg.status,headers});
    } catch { return answer('Telegram API unavailable or timed out',502); }
  }
};
