export type AdminSectionKey =
  | 'todo'
  | 'group'
  | 'invites'
  | 'members'
  | 'roster'
  | 'roles'
  | 'skills'
  | 'accounts'
  | 'projects'
  | 'models'
  | 'tools'
  | 'audit'
  | 'system'
  | 'platform';

export interface AdminSectionMeta {
  key: AdminSectionKey;
  icon: string;
  zh: string;
  en: string;
  descZh: string;
  descEn: string;
}

export const ADM_SECS: AdminSectionMeta[] = [
  {
    key: 'todo',
    icon: '📋',
    zh: '待處理',
    en: 'To do',
    descZh: '加入申請、建案申請、技能核准、邀請到期',
    descEn: 'Join requests, project requests, skill approvals, expiring invites',
  },
  {
    key: 'group',
    icon: '🏷️',
    zh: '工作區設定',
    en: 'Workspace settings',
    descZh: '工作區名稱、開放註冊、工作區密碼、建案政策',
    descEn: 'Workspace name, open registration, workspace passcode, project policy',
  },
  {
    key: 'invites',
    icon: '✉️',
    zh: '邀請',
    en: 'Invites',
    descZh: '邀請新的人、重發、作廢',
    descEn: 'Invite people, resend, revoke',
  },
  {
    key: 'members',
    icon: '👥',
    zh: '成員',
    en: 'Members',
    descZh: '依專案或成員檢視',
    descEn: 'View by project or member',
  },
  {
    key: 'roster',
    icon: '🪪',
    zh: '工作區成員',
    en: 'Workspace members',
    descZh: '這個工作區有哪些人、各是什麼角色',
    descEn: 'Who is in this workspace and their roles',
  },
  {
    key: 'roles',
    icon: '🏷️',
    zh: '角色',
    en: 'Roles',
    descZh: '管理本專案的角色',
    descEn: 'Manage project roles',
  },
  {
    key: 'skills',
    icon: '🧩',
    zh: '技能',
    en: 'Skills',
    descZh: '檢視及管理專案技能',
    descEn: 'View and manage project skills',
  },
  {
    key: 'accounts',
    icon: '🔑',
    zh: '帳號與權限',
    en: 'Accounts & permissions',
    descZh: '設定管理員、跨專案角色、重設登入、停用帳號、救援指令。',
    descEn: 'Admins, cross-project roles, reset login, disable account, rescue command.',
  },
  {
    key: 'projects',
    icon: '📁',
    zh: '專案清單',
    en: 'Project list',
    descZh: '新增、改名、程式庫、封存與復原',
    descEn: 'Create, rename, repositories, archive & restore',
  },
  {
    key: 'models',
    icon: '☁️',
    zh: '各專案模型用量',
    en: 'Model usage by project',
    descZh: '檢視模型用量，金鑰在各專案設定管理',
    descEn: 'View usage; keys are managed in project settings',
  },
  {
    key: 'tools',
    icon: '🤖',
    zh: 'AI 工具',
    en: 'AI tools',
    descZh: '可以用的 AI 工具開關',
    descEn: 'Enabled AI tools',
  },
  {
    key: 'audit',
    icon: '🔍',
    zh: '稽核與儲存',
    en: 'Audit & storage',
    descZh: '全站稽核紀錄、儲存空間、附件保存',
    descEn: 'Audit log, storage usage, attachment retention',
  },
  {
    key: 'system',
    icon: '🛠️',
    zh: '系統與備份',
    en: 'System & backup',
    descZh: '版本更新、範例資料、備份與匯入',
    descEn: 'Updates, demo data, backup & import',
  },
  {
    key: 'platform',
    icon: '⚙',
    zh: '平台設定',
    en: 'Platform settings',
    descZh: '版本、平台預設與備份',
    descEn: 'Version, platform defaults & backup',
  },
];

export const ADM_GROUPS: { group: string; zh: string; en: string; keys: AdminSectionKey[] }[] = [
  { group: 'group', zh: '工作區', en: 'Workspace', keys: ['todo', 'group', 'invites'] },
  { group: 'people', zh: '人', en: 'People', keys: ['members', 'roster', 'roles', 'skills', 'accounts'] },
  { group: 'projects', zh: '專案', en: 'Projects', keys: ['projects', 'models'] },
  { group: 'system', zh: 'AI 與系統', en: 'AI and system', keys: ['tools', 'audit', 'system', 'platform'] },
];

const PEOPLE_SECS: AdminSectionKey[] = ['members', 'roles', 'skills'];

export function canOpenAdminSection(
  sec: AdminSectionKey,
  opts: {
    isAdmin: boolean;
    leadCount: number;
    workspaceAdmin: boolean;
    canCreateWorkspace: boolean;
    secondaryWorkspace: boolean;
  },
): boolean {
  if (sec === 'platform') return opts.canCreateWorkspace && !opts.secondaryWorkspace;
  if (sec === 'todo' && opts.workspaceAdmin) return true;
  if (opts.isAdmin) return true;
  // 專案負責人在預設工作區看不到工作區名冊
  if (sec === 'roster') return opts.leadCount > 0 && opts.secondaryWorkspace;
  return opts.leadCount > 0 && (PEOPLE_SECS.includes(sec) || sec === 'projects');
}

export function resolveAdminSection(
  requested: string | undefined,
  opts: Parameters<typeof canOpenAdminSection>[1],
): AdminSectionKey {
  const found = ADM_SECS.find(s => s.key === requested);
  if (found && canOpenAdminSection(found.key, opts)) return found.key;
  return opts.isAdmin || opts.workspaceAdmin ? 'todo' : 'members';
}

export function validateProjectSlug(raw: string): { ok: true; slug: string } | { ok: false; error: string } {
  const slug = raw.trim().toLowerCase();
  if (!slug) return { ok: true, slug: '' };
  if (slug.length < 2 || slug.length > 30) {
    return { ok: false, error: 'slug-length' };
  }
  if (!/^[a-z][a-z0-9-]*[a-z0-9]$/.test(slug)) {
    return { ok: false, error: 'slug-format' };
  }
  return { ok: true, slug };
}

export function wizardSlugPreview(raw: string, name: string, used: Set<string>) {
  const slug = raw.trim().toLowerCase();
  const clean = (value: string) =>
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40)
      .replace(/-+$/, '');
  const valid = (value: string) =>
    /^[a-z0-9][a-z0-9-]{1,39}$/.test(value) &&
    !['cross', 'p', 'api', 'hub'].includes(value) &&
    !used.has(value);
  const free = (base: string) => {
    if (valid(base)) return base;
    for (let n = 2; ; n++) {
      const suffix = `-${n}`;
      const candidate = base.slice(0, 40 - suffix.length) + suffix;
      if (valid(candidate)) return candidate;
    }
  };
  const fromName = /^[a-z0-9 _.-]+$/i.test(name.trim()) ? clean(name) : '';
  const automatic = () => {
    if (fromName.length >= 2) return free(fromName);
    for (let n = 1; ; n++) {
      const candidate = `project-${n}`;
      if (!used.has(candidate)) return candidate;
    }
  };
  if (!slug) return { slug: automatic(), suggestion: '' };
  if (valid(slug)) return { slug, suggestion: '' };
  const candidate = clean(slug);
  return { slug, suggestion: candidate.length >= 2 ? free(candidate) : automatic() };
}

export function formatRemainingTime(
  purgeAt: string,
  now = Date.now(),
): {
  expired: boolean;
  days: number;
  hours: number;
  minutes: number;
} {
  const ms = Date.parse(purgeAt) - now;
  const totalMins = Math.max(0, Math.ceil(ms / 60000));
  return {
    expired: totalMins === 0,
    days: Math.floor(totalMins / 1440),
    hours: Math.floor((totalMins % 1440) / 60),
    minutes: totalMins % 60,
  };
}
