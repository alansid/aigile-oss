// 登入狀態與這台裝置的偏好。鍵名與工作區前綴跟舊版完全一樣，換版不用重新登入
export const TOKEN_KEY = 'aigile-switch-token';
export const THEME_KEY = 'aigile-switch-theme';
export const STYLE_KEY = 'aigile-switch-style';
export const CUSTOM_STYLES_KEY = 'aigile-switch-custom-styles';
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
import type { CustomStyle } from '../api/types';

const CUSTOM_STYLE_TAG_ID = 'aigile-custom-style';
const SAFE_HEX_RE = /^#[0-9a-fA-F]{6}$/;
const SAFE_RADIUS_RE = /^\d{1,2}px$/;

function readCachedCustomStyles(): CustomStyle[] {
  const raw = store.get(CUSTOM_STYLES_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function cssVarsBlock(tokens: Record<string, string> | undefined, radius?: string) {
  const parts: string[] = [];
  if (tokens && typeof tokens === 'object') {
    for (const [k, v] of Object.entries(tokens)) {
      if (k.startsWith('--') && typeof v === 'string' && SAFE_HEX_RE.test(v)) parts.push(`${k}: ${v};`);
    }
  }
  if (radius && SAFE_RADIUS_RE.test(radius)) parts.push(`--radius: ${radius};`);
  return parts.join(' ');
}

function syncCustomStyleTag(style: string | null | undefined, customStyles?: CustomStyle[]) {
  if (typeof document === 'undefined') return;
  const existing = document.getElementById(CUSTOM_STYLE_TAG_ID);
  if (!style || !style.startsWith('custom:')) {
    if (existing) existing.remove();
    return;
  }
  const list = customStyles ?? readCachedCustomStyles();
  const found = list.find(s => s.id === style);
  if (!found) {
    if (existing) existing.remove();
    return;
  }
  const lightCss = cssVarsBlock(found.light, found.radius);
  const darkCss = cssVarsBlock(found.dark, found.radius);
  const sel = `:root[data-style="${style.replace(/"/g, '')}"]`;
  const css = [
    `${sel} { ${lightCss} }`,
    `@media (prefers-color-scheme: dark) { ${sel}:not([data-theme="light"]) { ${darkCss} } }`,
    `${sel}[data-theme="dark"] { ${darkCss} }`,
  ].join('\n');
  const tag = existing || Object.assign(document.createElement('style'), { id: CUSTOM_STYLE_TAG_ID });
  tag.textContent = css;
  if (!existing) document.head.appendChild(tag);
}

export function applyStyle(style: string | null | undefined, customStyles?: CustomStyle[]) {
  syncCustomStyleTag(style, customStyles);
  if (style === 'b' || style === 'c' || (style && style.startsWith('custom:'))) {
    document.documentElement.dataset.style = style;
  } else {
    delete document.documentElement.dataset.style;
  }
}
/** 風格以帳號為準；這台裝置先記著，開頁不會閃 */
export function rememberStyle(style: string, customStyles?: CustomStyle[]) {
  if (customStyles) store.set(CUSTOM_STYLES_KEY, JSON.stringify(customStyles));
  applyStyle(style, customStyles);
  if (style === 'b' || style === 'c' || style.startsWith('custom:')) store.set(STYLE_KEY, style);
  else store.del(STYLE_KEY);
}
