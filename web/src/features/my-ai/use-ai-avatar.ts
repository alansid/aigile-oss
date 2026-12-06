// 表單裡的頭像：existing＝沿用已上傳的、new＝這次新選的、none＝不用圖片；存檔後才上傳
import { useEffect, useState } from 'react';
import { api, ApiError } from '../../shared/api/api';
import { t } from '../../shared/i18n';
import { workspaceHeaders } from '../../shared/auth/store';
import type { AvatarResult } from '../../shared/ui/avatar-dialog';
import { toast } from '../../shared/ui/toast';
import type { MyAiItem } from './types';

interface Img {
  state: 'existing' | 'new' | 'none';
  blob: Blob | null;
  url: string | null;
}
const auth = (token: string) => ({ ...workspaceHeaders(), Authorization: `Bearer ${token}` });

async function avatarUrl(id: string, version: number | string, token: string) {
  const res = await fetch(`/api/avatars/${encodeURIComponent(id)}?v=${version}`, { headers: auth(token) });
  return res.ok ? URL.createObjectURL(await res.blob()) : null;
}

export function useAiAvatar(ai: MyAiItem | null, token: string, onReverted: () => void) {
  const [text, setText] = useState(ai?.avatar ?? '');
  const [img, setImg] = useState<Img>({ state: ai?.avatarImg ? 'existing' : 'none', blob: null, url: null });
  const [existing, setExisting] = useState<string | null>(null);
  const id = ai?.participantId;
  const version = ai?.avatarImg;
  useEffect(() => {
    if (id && version)
      avatarUrl(id, version, token)
        .then(setExisting)
        .catch(() => {}); // 圖讀不到就顯示文字頭像
  }, [id, version, token]);
  const url = img.state === 'new' ? img.url : img.state === 'existing' ? existing : null;

  async function revert() {
    try {
      const v = await api<{ avatar?: string; avatarImg?: number }>(
        `/api/my-ais/${encodeURIComponent(id!)}/avatar/revert`,
        { method: 'POST' },
      );
      setText(v.avatar ?? '');
      setImg({ state: v.avatarImg ? 'existing' : 'none', blob: null, url: null });
      if (v.avatarImg) setExisting(await avatarUrl(id!, v.avatarImg, token));
      onReverted();
      toast(t('已換回上一張頭像'));
    } catch (e) {
      toast((e as Error).message);
    }
  }
  function apply(result: AvatarResult | null) {
    if (result?.kind === 'revert') return void revert();
    if (result?.kind === 'img') setImg({ state: 'new', blob: result.blob, url: result.url });
    if (result?.kind === 'text') {
      setText(result.text);
      setImg({ state: 'none', blob: null, url: null });
    }
  }
  /** AI 存好之後：新圖上傳、改回文字就刪圖 */
  async function save(savedId: string) {
    const path = `/api/my-ais/${encodeURIComponent(savedId)}/avatar`;
    if (img.state === 'new' && img.blob) {
      const res = await fetch(path, {
        method: 'PUT',
        headers: { ...auth(token), 'Content-Type': img.blob.type },
        body: img.blob,
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
        throw new ApiError(body.error?.message || t('頭像上傳失敗'));
      }
    } else if (img.state === 'none' && ai?.avatarImg) {
      await api(path, { method: 'DELETE' });
    }
  }
  return { text, url, apply, save };
}
