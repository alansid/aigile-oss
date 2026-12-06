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
