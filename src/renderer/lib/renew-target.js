// A launch URL is only a target selector, never authorization to read/edit.
export function parseRenewTarget(search){
  const params=new URLSearchParams(search);
  if(params.getAll('renew_chat').length!==1||params.getAll('renew_id').length!==1)return null;
  const chat=params.get('renew_chat'),id=params.get('renew_id');
  if(!/^-?\d{1,16}$/.test(chat)||!/^\d{1,16}$/.test(id)||!Number.isSafeInteger(Number(chat))||!Number(chat)||!Number.isSafeInteger(Number(id))||Number(id)<1)return null;
  return {chatId:String(Number(chat)),messageId:String(Number(id))};
}
