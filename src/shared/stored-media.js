// A Telegram file ID is reusable by the same bot without downloading or
// re-encoding a video/audio file. Never put a bot token or file URL in HTML.
export function storedMedia(kind,fileId){
  if(!['video','animation','audio','voice_note'].includes(kind)||typeof fileId!=='string'||!/^[A-Za-z0-9_-]{8,256}$/.test(fileId))return null;
  return {kind,fileId,tag:kind==='video'||kind==='animation'?'video':'audio'};
}
