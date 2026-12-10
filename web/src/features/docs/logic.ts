import type { DocFolder, DocItem, DocsPageRes, DocsRes } from './types';

export const ALLOWED_DOC_EXTS = ['pdf', 'docx', 'xlsx', 'pptx', 'md', 'txt', 'png', 'jpg', 'jpeg'];

export function fmtBytes(bytes: number): string {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${(bytes / 1073741824).toFixed(1)} GB`;
}

export function extOfFile(name: string): string {
  return (name.includes('.') ? name.split('.').pop() : '')?.toLowerCase() ?? '';
}

export function validateDocFile(
  file: { name: string; size: number },
  maxBytes: number,
): 'ext' | 'empty' | 'size' | null {
  const ext = extOfFile(file.name);
  if (!ALLOWED_DOC_EXTS.includes(ext)) return 'ext';
  if (!file.size) return 'empty';
  if (file.size > maxBytes) return 'size';
  return null;
}

export function docFolderPath(folders: DocFolder[], id: string | null): DocFolder[] {
  if (!id) return [];
  const f = folders.find(x => x.folderId === id);
  if (!f) return [];
  const p = f.parentId ? folders.find(x => x.folderId === f.parentId) : null;
  return p ? [p, f] : [f];
}

export function folderChildCount(data: Pick<DocsRes, 'folderCounts' | 'folders'>, folderId: string): number {
  return (data.folderCounts[folderId] ?? 0) + data.folders.filter(f => f.parentId === folderId).length;
}

/** 把載入過的各頁接起來：資料夾、權限、總數以最後一頁為準；翻頁之間清單有變動時同一份只留一次 */
export function mergeDocPages(pages: DocsPageRes[]): DocsRes {
  const items = new Map<string, DocItem>();
  for (const page of pages) {
    for (const x of page.items) {
      items.set(x.docId, { ...x, uploader: x.uploaderId ? page.uploaders[x.uploaderId] : x.uploader });
    }
  }
  return { ...pages[pages.length - 1]!, items: [...items.values()] };
}
