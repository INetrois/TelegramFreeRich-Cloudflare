import {MAX_PHOTO_BYTES,registerPhoto,discardPhoto} from '../../shared/local-photos.js';

// Normalize gallery images to JPEG and bound their dimensions/file size.
// The image stays in memory until the user presses Send.
export async function preparePhoto(file) {
  if(!file?.size || file.size>30*1024*1024 || !/^(image\/(jpeg|png|webp|heic|heif|bmp|gif|avif)|)$/.test(file.type))throw Error('Обери фото розміром до 30 МБ.');
  const objectUrl=URL.createObjectURL(file);
  try {
    const img=new Image();
    await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(Error('Не вдалося відкрити фото. Спробуй JPG або PNG.'));img.src=objectUrl;});
    const w=img.naturalWidth,h=img.naturalHeight;
    if(!w||!h||Math.max(w,h)/Math.min(w,h)>20)throw Error('Непідтримувані пропорції фото.');
    const scale=Math.min(1,2048/Math.max(w,h));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
    const ctx=canvas.getContext('2d');
    if(!ctx)throw Error('Не вдалося обробити фото.');
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(img,0,0,canvas.width,canvas.height);
    for(const quality of [.90,.78,.60,.40]) {
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
      if(blob?.type==='image/jpeg'&&blob.size<=MAX_PHOTO_BYTES)return blob;
    }
    throw Error('Не вдалося стиснути фото.');
  }finally{URL.revokeObjectURL(objectUrl);}
}

export async function insertSelectedPhotos(editor,files) {
  const urls=[];
  try {
    for(const file of files)urls.push(registerPhoto(await preparePhoto(file)));
    const nodes=urls.map(src=>({type:'image',attrs:{src}}));
    if(!editor.chain().focus().insertContent(nodes).run())throw Error('Не вдалося вставити фото.');
  }catch(error){urls.forEach(discardPhoto);throw error;}
  return urls.length;
}
