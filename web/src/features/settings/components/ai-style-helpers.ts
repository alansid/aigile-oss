import type { CustomStyle } from '../../../shared/api/types';
import { L } from '../../../shared/i18n';

export const CLOUD_AI_ID = '__cloud__';
export const INITIAL_TIMEOUT_SEC = 180;

export interface ContrastReport {
  text: number;
  muted: number;
  primary: number;
  mention: number;
}

export interface AdjustedDetail {
  mode: 'light' | 'dark';
  slot: string;
  key: string;
  label: string;
  from: string;
  to: string;
  ratio: number;
}

export interface GeneratedDraft {
  mode?: 'cloud' | 'ai';
  name: string;
  description: string;
  prompt: string;
  light: Record<string, string>;
  dark: Record<string, string>;
  radius: string;
  contrast: ContrastReport;
  adjusted: boolean;
  adjustedDetails?: AdjustedDetail[];
  passed: boolean;
  byAiId?: string;
  byAiName?: string;
  durationSec?: number;
}

export interface AiCandidate {
  id: string;
  name: string;
  role: string;
  tool?: string | null;
  toolLabel?: string;
  shortCode: string;
  online: boolean;
  lastSeenAt: number | null;
}

export interface ThemeJobError {
  code?: string;
  message: string;
  missing?: string[];
  invalid?: string[];
}

export interface ThemeJob {
  jobId: string;
  aiId: string;
  aiName: string;
  prompt: string;
  refinePrompt?: string;
  status: 'sent' | 'received' | 'done' | 'error' | 'cancelled';
  createdAt: string;
  receivedAt: string | null;
  completedAt: string | null;
  elapsedSec: number;
  durationSec: number | null;
  aiOnline?: boolean;
  result: GeneratedDraft | null;
  error: ThemeJobError | null;
}

export interface CustomStylesMeta {
  style: string;
  customStyles: CustomStyle[];
  aiThemeReady: boolean;
  hasOwnAi?: boolean;
  hasCloudAi?: boolean;
  lastThemeAiId?: string | null;
  ais?: AiCandidate[];
  activeJob?: ThemeJob | null;
}

export type GenerateResponse =
  ({ mode: 'ai'; job: ThemeJob } & Partial<GeneratedDraft>) | ({ mode?: 'cloud' } & GeneratedDraft);

export const EXAMPLES = [
  { zh: '森林系淺綠護眼，側欄深綠', en: 'Forest sage light with deep green sidebar' },
  { zh: '深夜海軍藍搭配琥珀重點', en: 'Midnight navy with warm amber accent' },
  { zh: '暖秋奶茶配焦糖按鈕', en: 'Warm autumn milk tea with caramel buttons' },
];

export function formatElapsed(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatSeenAgo(lastSeenAt: number | null, online: boolean): string {
  if (!lastSeenAt) return online ? L('在線', 'Online') : L('未曾上線', 'Never online');
  const diffSec = Math.max(0, Math.floor((Date.now() - lastSeenAt) / 1000));
  if (diffSec < 60)
    return online ? L('在線 · 剛剛', 'Online · just now') : L('不在線 · 剛剛', 'Offline · just now');
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return online
      ? L(`在線 · ${diffMin} 分前`, `Online · ${diffMin}m ago`)
      : L(`不在線 · ${diffMin} 分前`, `Offline · ${diffMin}m ago`);
  }
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) {
    return online
      ? L(`在線 · ${diffHr} 小時前`, `Online · ${diffHr}h ago`)
      : L(`不在線 · ${diffHr} 小時前`, `Offline · ${diffHr}h ago`);
  }
  const diffDay = Math.floor(diffHr / 24);
  return online
    ? L(`在線 · ${diffDay} 天前`, `Online · ${diffDay}d ago`)
    : L(`不在線 · ${diffDay} 天前`, `Offline · ${diffDay}d ago`);
}

export function pickDefaultAi(
  ais: AiCandidate[],
  hasCloudAi: boolean,
  lastThemeAiId: string | null | undefined,
): string {
  const onlineAis = ais.filter(a => a.online);
  if (lastThemeAiId === CLOUD_AI_ID && hasCloudAi) return CLOUD_AI_ID;
  if (lastThemeAiId && onlineAis.some(a => a.id === lastThemeAiId)) return lastThemeAiId;
  if (onlineAis.length > 0) return onlineAis[0]!.id;
  if (hasCloudAi) return CLOUD_AI_ID;
  return '';
}
