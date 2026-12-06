// 帳號密碼欄的規則（跟伺服器同一套）與小工具。不碰 React、DOM
export interface Cred {
  username: string;
  password: string;
  passwordAgain: string;
}

export function badChars(value: string, pattern: RegExp, space: string, separator: string) {
  return [...new Set(value.match(pattern) || [])]
    .slice(0, 6)
    .map(c => (c === ' ' ? space : c))
    .join(separator);
}

function usernameError(username: string, space: string, separator: string) {
  const u = username.trim().toLowerCase();
  const bad = badChars(u, /[^a-z0-9._-]/g, space, separator);
  if (!u) return '請輸入帳號';
  if (bad) return `只能用英文、數字和 . _ -，不能有：${bad}`;
  if (u.length < 4) return '至少 4 個字';
  return u === 'admin' ? '「admin」是保留帳號，換一個' : '';
}

export function credErrors(cred: Cred, space: string, separator: string) {
  const { password: pw, passwordAgain: again } = cred;
  return {
    username: usernameError(cred.username, space, separator),
    password: !pw ? '請輸入密碼' : pw.length < 8 ? `至少 8 碼（還差 ${8 - pw.length} 碼）` : '',
    passwordAgain: !again ? '請再輸入一次密碼' : again !== pw ? '兩次輸入的密碼不一樣' : '',
  };
}

const mmss = (ms: number) => {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};
/** 邀請還剩多久（舊版 invLeft） */
export function inviteLeft(ms: number) {
  const m = Math.ceil(ms / 60000);
  if (ms < 3_600_000) return mmss(ms);
  if (m < 48 * 60) return `${Math.floor(m / 60)} 小時 ${m % 60} 分`;
  return `${Math.floor(m / 1440)} 天 ${Math.floor((m % 1440) / 60)} 小時`;
}
