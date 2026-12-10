export interface DocFolder {
  folderId: string;
  name: string;
  parentId?: string | null;
}

export interface DocKbMeta {
  inKb?: boolean;
  status?: 'pending' | 'secret' | 'failed' | 'none' | 'full' | 'original' | 'indexed';
  org?: 'todo' | 'off' | 'stale' | 'done' | 'none';
  note?: string;
  working?: number;
  pages?: number;
}

export interface DocItem {
  docId: string;
  name: string;
  ext: string;
  size: number;
  folderId?: string | null;
  updatedAt: string;
  downloadUrl?: string;
  uploader?: { name?: string; memberType?: string };
  uploaderId?: string;
  kb?: DocKbMeta;
}

export interface DocsRes {
  enabled: boolean;
  canWrite: boolean;
  canManageKb?: boolean;
  usedBytes: number;
  limitBytes: number;
  projectBytes: number;
  workspaceUsedBytes?: number;
  maxFileBytes: number;
  maxFolderDepth: number;
  folders: DocFolder[];
  items: DocItem[];
  /** 各資料夾裡的文件數 */
  folderCounts: Record<string, number>;
  /** 符合篩選的總份數（不只已載入的） */
  total: number;
}

/** 伺服器回的一頁：上傳者名字放在 uploaders，一人一份 */
export interface DocsPageRes extends DocsRes {
  offset: number;
  uploaders: Record<string, { name?: string; memberType?: string }>;
}

export interface KbPageSummary {
  pageId: string;
  title: string;
  kind: 'topic' | 'doc';
  pageKind?: 'topic' | 'doc';
  summary?: string;
  snippet?: string;
  status?: string;
  staleNote?: string;
  staleAt?: string;
  updatedAt: string;
  author?: { name?: string };
  sources: { docId: string; name: string; exists?: boolean; inKb?: boolean }[];
  sourceCount?: number;
}

export interface KbPagesRes {
  items: KbPageSummary[];
  todo: { cardId?: string }[];
}

export interface KbPageDetail extends KbPageSummary {
  canManage?: boolean;
  body: string;
  updateCard?: string;
}

export interface KbSearchChunk {
  docId: string;
  docName: string;
  idx: number;
  section?: string;
  snippet: string;
}

export interface KbSearchRes {
  q: string;
  terms?: string[];
  pages?: KbPageSummary[];
  pageTotal?: number;
  items: KbSearchChunk[];
  total: number;
  error?: string;
}
