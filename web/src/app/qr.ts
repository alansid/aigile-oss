// ?login=<登入碼>（掃 QR Code）。已經登入時不直接換帳號（別人寄來的連結可能讓你登進他的帳號），先問
import { store, TOKEN_KEY } from '../shared/auth/store';

const code = new URLSearchParams(location.search).get('login');
const old = store.get(TOKEN_KEY);
const askSwitch = !!code && !!old && old !== code;
if (code) {
  if (!old) store.set(TOKEN_KEY, code);
  history.replaceState(null, '', '/');
}
/** 要先問才換的登入碼 */
export const switchCode = askSwitch ? code : null;
/** 直接拿來登入的登入碼（失敗時帶回登入頁） */
export const loginCode = code && !askSwitch ? code : '';
