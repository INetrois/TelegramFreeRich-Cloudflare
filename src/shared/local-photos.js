// In-memory photo registry. Blob URLs are only accepted if created here;
// arbitrary blob/file URLs from pasted HTML cannot become attachments.
const photos=new Map();
let totalBytes=0;
export const MAX_PHOTO_BYTES=2*1024*1024;
export const MAX_PHOTOS=10;
export const MAX_UPLOAD_BYTES=12*1024*1024;
export function registerPhoto(blob) {
  if(!(blob instanceof Blob)||blob.type!=='image/jpeg'||!blob.size||blob.size>MAX_PHOTO_BYTES)throw Error('Invalid photo');
  if(totalBytes+blob.size>40*1024*1024)throw Error('Ліміт фотографій у редакторі. Перевідкрий редактор.');
  const url=URL.createObjectURL(blob);
  photos.set(url,{id:crypto.randomUUID().replace(/-/g,''),blob});
  totalBytes+=blob.size;
  return url;
}
export function localPhoto(url) {return photos.get(url);}
export function discardPhoto(url) {
  const photo=photos.get(url);
  if(!photo)return;
  totalBytes-=photo.blob.size;
  photos.delete(url);
  URL.revokeObjectURL(url);
}
