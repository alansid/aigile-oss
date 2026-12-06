// 目前的登入碼。改變時畫面跟著重畫
import { useSyncExternalStore } from 'react';
import { api, setApiHooks } from '../api/api';
import type { DeviceToken } from '../api/types';
import { t } from '../i18n';
import { confirmDialog } from '../ui/confirm';
import { toast } from '../ui/toast';
import { store, sessionStore, TOKEN_KEY, WORKSPACE_KEY, workspaceId } from './store';

let token: string | null = store.get(TOKEN_KEY);
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export const getToken = () => token;
export const useToken = () => useSyncExternalStore(subscribe, getToken);
/** 只換記憶體裡的登入碼（不存） */
export function setToken(next: string | null) {
  token = next;
  listeners.forEach(fn => fn());
}
export function forgetDevice() {
  store.del(TOKEN_KEY);
  setToken(null);
}
/** 登入成功：記住這台裝置 */
export function rememberDevice(next: string) {
  const switchingAccount = workspaceId && store.get(TOKEN_KEY) !== next;
  store.set(TOKEN_KEY, next);
  if (switchingAccount) {
    sessionStore.del(WORKSPACE_KEY);
    location.replace('/hub');
    return;
  }
  setToken(next);
}

export async function logout(confirmFirst = true) {
  const ok =
    !confirmFirst ||
    (await confirmDialog({
      title: t('登出這台裝置？'),
      confirmText: t('登出'),
      message: t(
        '登出後，這台裝置要重新配對（在其他已登入的裝置點頭像 ▸「我的裝置」▸「＋配對新裝置」）或用登入碼才能再登入。其他裝置不受影響。',
      ),
    }));
  if (!ok) return;
  const old = token;
  token = null; // 先清掉，避免登出請求失敗時又觸發登出
  if (old) {
    const headers = { Authorization: `Bearer ${old}` };
    // 伺服器登出失敗也照樣忘掉這台裝置
    fetch('/api/auth/logout', { method: 'POST', keepalive: true, headers }).catch(() => {});
  }
  store.del(TOKEN_KEY);
  sessionStore.del(WORKSPACE_KEY);
  location.replace('/');
}

/** 帳密、配對碼、登入碼、公司帳號共用 */
export async function authLogin(method: string, body: Record<string, unknown>) {
  const result = await api<DeviceToken>('/api/auth/' + method, { method: 'POST', body });
  rememberDevice(result.token);
}

setApiHooks({ token: getToken, warn: message => toast(message, 8000) });
