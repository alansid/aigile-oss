// 技能詳情與技能庫的資料形狀
export interface SkillFile {
  path: string;
  text: string;
}
export interface SkillDetail {
  skillId?: string;
  project: string;
  name: string;
  version: number;
  status: string;
  description: string;
  files: SkillFile[];
  previous?: { version: number; files: SkillFile[] } | null;
  roles?: string[];
  aiIds?: string[];
  ais?: { name: string; gone?: boolean }[];
  installs: { aiId: string; name: string; owner: string; mine: boolean; state: string }[];
  uploadedAt: string;
  uploadedBy: { name: string };
  reviewedBy?: { name: string } | null;
  reviewNote?: string | null;
  canReview?: boolean;
  canManage?: boolean;
  kind?: string;
  pack?: { skills: number; agents?: number } | null;
  scripts?: number;
  template?: { name: string; version: number; latest?: number; outdated?: boolean } | null;
  /** 這個專案選用的平台共用技能（引用）；scope=platform＝共用區本身 */
  shared?: boolean;
  scope?: 'platform';
}
export interface SkillProject {
  canUpload?: boolean;
  canManage?: boolean;
  id: string;
  name: string;
  roles?: { key: string; label: string }[];
  ais?: { participantId: string; name: string; roleKey: string; owner?: string }[];
}
export interface SkillLibrary {
  projects: SkillProject[];
  shared?: { canUpload?: boolean; canManage?: boolean };
  items: { skillId: string; project: string; name: string; status: string }[];
}
export interface SkillTemplate {
  name: string;
  title: string;
  version: number;
  text: string;
}
