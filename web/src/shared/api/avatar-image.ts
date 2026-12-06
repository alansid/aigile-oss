// 成員上傳過的頭像圖：要帶 Token 抓，轉成本機網址；同一版只抓一次（舊版 avatarUrl／hydrateAvatars）
import { useQuery } from '@tanstack/react-query';
import { getToken } from '../auth/session';
import { workspaceHeaders } from '../auth/store';

async function fetchAvatar(id: string, version: number | string) {
  const res = await fetch(`/api/avatars/${encodeURIComponent(id)}?v=${version}`, {
    headers: { ...workspaceHeaders(), Authorization: `Bearer ${getToken()}` },
  });
  return res.ok ? URL.createObjectURL(await res.blob()) : null;
}

/** 沒有上傳過（version 空）回 null；圖讀不到也回 null，畫面顯示文字頭像 */
export function useAvatarImage(id: string, version: number | string | null | undefined) {
  const image = useQuery({
    queryKey: ['avatar-image', JSON.stringify(workspaceHeaders()), id, version],
    queryFn: () => fetchAvatar(id, version!),
    enabled: !!version,
    staleTime: Infinity,
    gcTime: Infinity,
  });
  return version ? (image.data ?? null) : null;
}
