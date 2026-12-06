// 附件依 key 保存（切換畫面、重畫都還在）：輸入框、卡片回覆、決策回覆、交接都用這一份
import { useSyncExternalStore, type ClipboardEvent } from 'react';
import { ApiError } from '../api/api';
import { getToken } from '../auth/session';
import { workspaceHeaders } from '../auth/store';
import { L, t } from '../i18n';
import { fileProblem, isImage, MAX_FILES, screenshotName, uniqueName } from './logic';

export interface Attachment {
  file: File;
  /** 圖片的本機預覽網址 */
  url: string;
  problem: string;
  fileId: string;
  docId?: string;
}
export interface Attachments {
  items: Attachment[];
  /** 超過上限、有幾個沒加進來 */
  limit: string;
  busy: boolean;
}
const EMPTY: Attachments = { items: [], limit: '', busy: false };
const all = new Map<string, Attachments>();
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
function put(key: string, next: Attachments | null) {
  if (next) all.set(key, next);
  else all.delete(key);
  listeners.forEach(fn => fn());
}
export const attachmentsOf = (key: string) => all.get(key) ?? EMPTY;
export const useAttachments = (key: string) => useSyncExternalStore(subscribe, () => attachmentsOf(key));

export function addFiles(key: string, files: File[]) {
  const state = attachmentsOf(key);
  const items = [...state.items];
  let over = 0;
  for (const raw of files) {
    if (items.length >= MAX_FILES) {
      over++;
      continue;
    }
    const name = uniqueName(
      items.map(x => x.file.name),
      raw.name,
    );
    const file = name === raw.name ? raw : new File([raw], name, { type: raw.type });
    items.push({
      file,
      url: isImage(file) ? URL.createObjectURL(file) : '',
      problem: fileProblem(file.name, file.size),
      fileId: '',
    });
  }
  const limit = over ? t(`最多 ${MAX_FILES} 張，有 ${over} 張沒有加進來`) : '';
  put(key, { ...state, items, limit });
}
export function removeFile(key: string, index: number) {
  const state = attachmentsOf(key);
  const url = state.items[index]?.url;
  if (url) URL.revokeObjectURL(url);
  const items = state.items.filter((_, i) => i !== index);
  put(key, items.length ? { ...state, items, limit: '' } : null);
}
export function clearAttachments(key: string) {
  for (const x of attachmentsOf(key).items) if (x.url) URL.revokeObjectURL(x.url);
  put(key, null);
}
export function setBusy(key: string, busy: boolean) {
  if (all.has(key)) put(key, { ...attachmentsOf(key), busy });
}

/** 開檔案選擇框 */
export function pickFiles(key: string) {
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = true;
  input.accept = '.pdf,.docx,.xlsx,.pptx,.md,.txt,.png,.jpg,.jpeg';
  input.onchange = () => addFiles(key, [...(input.files ?? [])]);
  input.click();
}
/** 掛在文字框的 onPaste：貼上的截圖加進附件格，純文字照舊貼上 */
export function pasteInto(key: string, event: ClipboardEvent) {
  const images = [...event.clipboardData.items]
    .filter(i => i.kind === 'file' && /^image\/(png|jpeg)$/.test(i.type))
    .map(i => i.getAsFile())
    .filter(f => !!f)
    .map(f => new File([f], screenshotName(f.type, new Date()), { type: f.type }));
  if (!images.length) return;
  event.preventDefault();
  if (!attachmentsOf(key).busy) addFiles(key, images);
}

/** 送出前檢查；沒問題回空字串 */
export function attachmentProblem(key: string) {
  const { items } = attachmentsOf(key);
  if (!items.length || items.some(x => !x.problem)) return '';
  return t('附件都不能上傳（超過 2 MB 或格式不支援），請拿掉或換一張');
}
/** 先逐個存檔（不發文）回 fileIds；重試時已上傳的不再傳。沒有附件回 null */
export async function uploadAttachments(
  key: string,
  project: string,
  onStep: (index: number, total: number) => void = () => {},
) {
  const { items } = attachmentsOf(key);
  if (!items.length) return null;
  const list = items.filter(x => !x.problem);
  for (const [i, item] of list.entries()) {
    if (item.fileId) continue;
    onStep(i + 1, list.length);
    const query = new URLSearchParams({ name: item.file.name, project: project || 'all', post: 'false' });
    const response = await fetch(`/api/files?${query}`, {
      method: 'POST',
      headers: { ...workspaceHeaders(), Authorization: `Bearer ${getToken()}` },
      body: item.file,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok)
      throw new ApiError(
        `${item.file.name}${L('：', ': ')}${data?.error?.message || `HTTP ${response.status}`}`,
      );
    item.fileId = data.file.fileId;
  }
  return list.map(x => x.fileId);
}

/** 卡片回覆／交接：逐個上傳成永久卡片附件 */
export async function uploadCardAttachments(key: string, project: string, cardId: string) {
  const { items } = attachmentsOf(key);
  if (!items.length) return 0;
  const list = items.filter(x => !x.problem);
  for (const item of list) {
    if (item.docId) continue;
    const query = new URLSearchParams({ name: item.file.name, cardId });
    const response = await fetch(`/api/projects/${encodeURIComponent(project)}/docs?${query}`, {
      method: 'POST',
      headers: { ...workspaceHeaders(), Authorization: `Bearer ${getToken()}` },
      body: item.file,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok)
      throw new ApiError(
        `${item.file.name}${L('：', ': ')}${data?.error?.message || `HTTP ${response.status}`}`,
      );
    item.docId = data?.doc?.docId || 'ok';
  }
  return list.length;
}
