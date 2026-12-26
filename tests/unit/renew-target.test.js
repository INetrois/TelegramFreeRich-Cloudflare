import {it,expect} from 'vitest';
import {parseRenewTarget} from '../../src/renderer/lib/renew-target.js';
it('reads the exact target rather than last selected chat',()=>{
  expect(parseRenewTarget('?renew_chat=-100123&renew_id=42')).toEqual({chatId:'-100123',messageId:'42'});
  expect(parseRenewTarget('?renew_chat=777&renew_id=42')).toEqual({chatId:'777',messageId:'42'});
});
it('rejects missing, duplicate, invalid and unsafe IDs',()=>{
  for(const query of ['','?renew_chat=2','?renew_chat=1&renew_id=0','?renew_chat=1&renew_id=2&renew_id=3','?renew_chat=evil&renew_id=2','?renew_chat=1&renew_id=9999999999999999','?renew_chat=0&renew_id=2'])expect(parseRenewTarget(query)).toBeNull();
});
