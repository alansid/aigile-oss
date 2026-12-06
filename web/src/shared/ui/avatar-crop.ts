// 頭像裁切的算法：預覽框 240，圓形取景直徑 200，輸出 256 × 256
export interface CropState {
  w: number;
  h: number;
  zoom: number;
  ox: number;
  oy: number;
}
const D = 200;
const BOX = 240;
export const OUT = 256;

/** 圖片在預覽框的位置；位移夾在「取景圓裡不露白」的範圍 */
export function cropGeometry(s: CropState) {
  const sc = (D / Math.min(s.w, s.h)) * s.zoom;
  const W = s.w * sc;
  const H = s.h * sc;
  const mx = (W - D) / 2;
  const my = (H - D) / 2;
  const ox = Math.max(-mx, Math.min(mx, s.ox));
  const oy = Math.max(-my, Math.min(my, s.oy));
  return {
    sc,
    W,
    H,
    ox,
    oy,
    left: BOX / 2 - W / 2 + ox,
    top: BOX / 2 - H / 2 + oy,
    /** 原圖上要取的正方形 */
    source: { x: (W / 2 - ox - D / 2) / sc, y: (H / 2 - oy - D / 2) / sc, size: D / sc },
  };
}

/** 不能用的檔案回錯誤字，可以用回 null */
export function fileProblem(file: { name: string; type: string; size: number }) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type))
    return `不支援「${file.name.split('.').pop()}」格式，請改用 png、jpg 或 webp。`;
  if (file.size > 5 * 1024 * 1024) return `檔案 ${(file.size / 1048576).toFixed(1)} MB，超過 5 MB 上限。`;
  return null;
}
