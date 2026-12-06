// 登入狀態與這台裝置的偏好。鍵名與工作區前綴跟舊版完全一樣，換版不用重新登入
export const TOKEN_KEY = 'aigile-switch-token';
export const THEME_KEY = 'aigile-switch-theme';
export const STYLE_KEY = 'aigile-switch-style';
export const WORKSPACE_KEY = 'aigile-workspace';

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback; // 瀏覽器擋 storage：當作沒存過
  }
}

export const workspaceId = safe(() => sessionStorage.getItem(WORKSPACE_KEY) || '', '');
export const secondaryWorkspace = !!workspaceId && workspaceId !== 'default';
export const workspaceHeaders = (): Record<string, string> =>
  workspaceId ? { 'X-Aigile-Workspace': workspaceId } : {};

const storedKey = (key: string) =>
  workspaceId && ![TOKEN_KEY, THEME_KEY].includes(key)
    ? 'ws:' + encodeURIComponent(workspaceId) + ':' + key
    : key;

export const store = {
  get: (key: string) => safe(() => localStorage.getItem(storedKey(key)), null),
  set: (key: string, value: string) => safe(() => localStorage.setItem(storedKey(key), value), undefined),
  del: (key: string) => safe(() => localStorage.removeItem(storedKey(key)), undefined),
};
export const sessionStore = {
  get: (key: string) => safe(() => sessionStorage.getItem(key), null),
  set: (key: string, value: string) => safe(() => sessionStorage.setItem(key, value), undefined),
  del: (key: string) => safe(() => sessionStorage.removeItem(key), undefined),
};

export function applyTheme(theme: string | null) {
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
}
export function applyStyle(style: string | null | undefined) {
  if (style === 'b' || style === 'c') document.documentElement.dataset.style = style;
  else delete document.documentElement.dataset.style;
}
/** 風格以帳號為準；這台裝置先記著，開頁不會閃 */
export function rememberStyle(style: string) {
  applyStyle(style);
  if (style === 'b' || style === 'c') store.set(STYLE_KEY, style);
  else store.del(STYLE_KEY);
}
