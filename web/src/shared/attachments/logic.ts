// 附件格的規則：最多 4 個、每個 2 MB、限定格式；同名自動加序號
export const MAX_FILES = 4;
export const MAX_SIZE = 2 * 1024 * 1024;
export const FILE_EXTS = ['pdf', 'docx', 'xlsx', 'pptx', 'md', 'txt', 'png', 'jpg', 'jpeg'];

export const extOf = (name: string) => (name.split('.').pop() || '').toLowerCase();
export const isImage = (f: { name: string; type?: string }) =>
  /^image\/(png|jpeg)$/.test(f.type ?? '') || /\.(png|jpe?g)$/i.test(f.name);
export const fileIcon = (ext: string) =>
  (
    ({ pdf: '📕', docx: '📘', xlsx: '📗', pptx: '📙', png: '🖼️', jpg: '🖼️', jpeg: '🖼️' }) as Record<
      string,
      string
    >
  )[ext] || '📄';
export const fmtBytes = (n: number) =>
  n < 1024
    ? `${n} B`
    : n < 1048576
      ? `${(n / 1024).toFixed(1)} KB`
      : n < 1073741824
        ? `${(n / 1048576).toFixed(1)} MB`
        : `${(n / 1073741824).toFixed(1)} GB`;
/** 不能上傳的原因（字典的 key）；沒問題回空字串 */
export const fileProblem = (name: string, size: number) =>
  !FILE_EXTS.includes(extOf(name))
    ? '不支援這種檔案，不會上傳'
    : size > MAX_SIZE
      ? '超過 2 MB，不會上傳'
      : '';
export function uniqueName(taken: string[], name: string) {
  if (!taken.includes(name)) return name;
  const dot = name.lastIndexOf('.');
  for (let k = 2; ; k++) {
    const next = `${name.slice(0, dot)}-${k}${name.slice(dot)}`;
    if (!taken.includes(next)) return next;
  }
}
const two = (n: number) => String(n).padStart(2, '0');
export const screenshotName = (type: string, d: Date) =>
  `截圖-${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}.${type === 'image/jpeg' ? 'jpg' : 'png'}`;
