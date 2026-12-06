// 表單狀態與送出（舊版 openAiForm 的行為）
import { useRef, useState, type FormEvent } from 'react';
import { api, ApiError } from '../../shared/api/api';
import { L, lang, t } from '../../shared/i18n';
import type { MyProjects } from '../../shared/permissions/projects';
import { confirmDialog } from '../../shared/ui/confirm';
import { toast } from '../../shared/ui/toast';
import { autoAiName, errorField, fillFrom, nextProjects, type FormValues, type RoleDef } from './form-logic';
import type { MyAiItem } from './types';
import type { CloudPick } from './use-cloud-options';

export interface SavedAi {
  participantId: string;
  name: string;
  token?: string;
  expiresAt?: string;
}
export interface RoleField {
  key: string;
  label: string;
}
export interface AiFormProps {
  ai: MyAiItem | null;
  roles: RoleDef[];
  fields: RoleField[];
  owner: string;
  projects: MyProjects;
  here: string | null;
  cross: boolean;
}
interface SubmitDeps {
  pick: CloudPick;
  saveAvatar: (id: string) => Promise<void>;
  onSaved: (saved: SavedAi, where: 'local' | 'cloud') => void | Promise<void>;
}

const EMPTY: FormValues = {
  role: '',
  name: '',
  duties: '',
  style: '',
  autonomy: '',
  mustConfirm: '',
  handoff: '',
};

function initialValues({ ai, roles, owner }: AiFormProps) {
  if (ai)
    return { roleKey: ai.roleKey || 'custom', values: fillFrom({ ...ai, role: ai.role }, EMPTY, false) };
  const first = roles[0]!;
  const name = autoAiName(first, owner, lang() === 'en');
  return { roleKey: first.key, values: fillFrom({ ...first, name }, EMPTY, false) };
}
const initialProjects = ({ ai, projects, here }: AiFormProps) =>
  ai
    ? (ai.projects ?? []).filter(p => projects.mine.includes(p))
    : projects.mine.filter(p => projects.mine.length === 1 || p === here);

/** 移出專案要先看影響再確認；回 false＝使用者取消 */
async function confirmRemoval(ai: MyAiItem, next: string[], name: (id: string) => string) {
  const d = await api<{ impact?: { removed: string[]; returnedCards: string[] }[] }>(
    `/api/my-ais/${ai.participantId}`,
    { method: 'PATCH', body: { projects: next, dryRun: true } },
  );
  const impact = d.impact?.[0];
  if (!impact?.removed.length) return true;
  const cards = impact.returnedCards;
  const gone = impact.removed.map(name);
  const tail = cards.length
    ? L(
        `，它負責的 ${cards.length} 張卡（${cards.join('、')}）會退回待處理、改為未指派`,
        `. Its ${cards.length} cards (${cards.join(', ')}) go back to To do, unassigned`,
      )
    : L('，它在那邊沒有負責的卡', '. It owns no cards there');
  return confirmDialog({
    title: t('移出專案？'),
    confirmText: t('確定移出'),
    danger: true,
    message: L(
      `${ai.name} 將移出「${gone.join('、')}」${tail}。之後可以再加回專案，但退回的卡不會自動還給它。`,
      `${ai.name} will leave ${gone.join(', ')}${tail}. You can add it back later, but returned cards are not given back automatically.`,
    ),
  });
}

export function useAiForm(props: AiFormProps) {
  const { ai, roles, fields, owner, projects } = props;
  const [start] = useState(() => initialValues(props));
  const [roleKey, setRoleKey] = useState(start.roleKey);
  const [values, setValues] = useState(start.values);
  const [checked, setChecked] = useState(() => initialProjects(props));
  const [where, setWhere] = useState<'local' | 'cloud'>('local');
  const [error, setError] = useState({ field: '', text: '' });
  const [busy, setBusy] = useState(false);
  const lastAutoName = useRef(start.values.name);
  const projectsAuto = useRef(false);

  function set(key: keyof FormValues, value: string) {
    setValues(v => ({ ...v, [key]: value }));
    setError({ field: '', text: '' });
  }
  /** 切換範本：六題覆蓋；名稱若還是自動產生的才跟著換 */
  function pickRole(key: string) {
    const role = roles.find(r => r.key === key);
    if (!role) return;
    setRoleKey(key);
    const name = autoAiName(role, owner, lang() === 'en');
    const keepName = !!ai || values.name !== lastAutoName.current;
    setValues(fillFrom({ ...role, name }, values, keepName));
    if (!keepName) lastAutoName.current = name;
    // 範本帶預設專案（試用者只勾平台）；換回沒有預設專案的範本時恢復原本的勾選
    if (ai || (!role.projects && !projectsAuto.current)) return;
    setChecked(projects.mine.filter(p => role.projects?.includes(p) ?? projects.mine.length === 1));
    projectsAuto.current = !!role.projects;
  }
  function fail(field: string, text: string, form: HTMLFormElement) {
    setError({ field, text });
    setTimeout(() => {
      const el =
        form.querySelector<HTMLElement>(`[data-field="${field}"]`) ??
        form.querySelector<HTMLElement>('#ai-error');
      el?.scrollIntoView({ block: 'center' });
      el?.querySelector<HTMLElement>('input:not(:disabled), textarea, button')?.focus({
        preventScroll: true,
      });
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>, deps: SubmitDeps) {
    event.preventDefault();
    const form = event.currentTarget;
    setError({ field: '', text: '' });
    const data: Record<string, unknown> = {
      roleKey,
      avatar: String(new FormData(form).get('avatar')).trim(),
    };
    for (const [key, value] of Object.entries(values)) data[key] = value.trim();
    if (where === 'cloud') {
      const pj = deps.pick.current?.project;
      const choice = deps.pick.current?.choices[deps.pick.choice];
      if (!pj || !choice) return fail('cloudChoice', t('請選一個模型'), form);
      const number = (name: string) => Number(new FormData(form).get(name));
      Object.assign(data, {
        runtime: 'cloud',
        project: pj,
        connectionId: choice.connectionId,
        model: choice.model,
        maxTools: number('maxTools'),
        maxTokens: number('maxTokens'),
      });
    }
    const need = () => fail('proj', t('請至少選一個所屬專案'), form);
    setBusy(true);
    try {
      if (!ai) {
        data.projects = where === 'cloud' ? [data.project] : checked;
        if (!(data.projects as unknown[]).length) return need();
      } else if (!props.cross && !ai.cloud && projects.mine.length) {
        const before = (ai.projects ?? []).filter(p => projects.all.some(x => x.id === p));
        const { next, changed } = nextProjects(before, checked, projects.mine);
        if (!next.length) return need();
        if (changed) {
          if (!(await confirmRemoval(ai, next, projects.name))) return;
          data.projects = next;
        }
      }
      const saved = ai
        ? await api<SavedAi>(`/api/my-ais/${ai.participantId}`, { method: 'PATCH', body: data })
        : await api<SavedAi>('/api/my-ais', { method: 'POST', body: data });
      await deps.saveAvatar(saved.participantId);
      await deps.onSaved(saved, where);
      if (ai) toast(t('已儲存'));
      else if (where === 'cloud') toast(t('已建立。雲端 AI 建好就能用，在群組 @ 它試試'));
    } catch (e) {
      const err = e as ApiError;
      fail(errorField(err.raw || err.message, err.code, fields), err.message, form);
    } finally {
      setBusy(false);
    }
  }

  return {
    roleKey,
    pickRole,
    values,
    set,
    checked,
    setChecked,
    where,
    setWhere,
    error,
    busy,
    submit,
    errorOf: (field: string) => (error.field === field ? error.text : ''),
  };
}
