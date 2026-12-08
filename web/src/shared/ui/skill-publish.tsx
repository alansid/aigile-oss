// 上傳技能、套用範本、上架後同步（舊版 skOpenUpload、skOpenApply、skUploaded）；技能庫與技能詳情共用
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { api } from '../api/api';
import { L, t } from '../i18n';
import { Modal } from './modal';
import { Select } from './select';
import {
  limitOf,
  NAME_RE,
  previewBad,
  previewSkill,
  readFolder,
  readZip,
  SkillZipError,
  skillNameOf,
  stripTop,
  type Preview,
  type ReadFile,
} from './skill-read';
import { SkillSyncDialog } from './skill-sync-dialog';
import { SkillTargetPicker, useSkillTarget } from './skill-target';
import type { SkillDetail, SkillLibrary, SkillProject, SkillTemplate } from './skill-types';
import { toast } from './toast';

interface Published {
  skillId: string;
  name: string;
  version: number;
  status: string;
}

export function useSkillLibrary() {
  return useQuery({ queryKey: ['skill-library'] as const, queryFn: () => api<SkillLibrary>('/api/skills') });
}

const zipMessage = (e: unknown) => {
  if (!(e instanceof SkillZipError)) return (e as Error).message;
  if (e.detail.kind === 'method')
    return L(
      `${e.detail.name} 用了不支援的壓縮方式`,
      `${e.detail.name} uses an unsupported compression method`,
    );
  return t(e.detail.kind === 'notZip' ? '不是 zip 檔' : 'zip 目錄壞了');
};

/** 送出、上架後換成完成畫面；含腳本又不能直接上架的送審 */
function usePublish(onClose: () => void) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<Published | null>(null);
  async function send(projectId: string, body: object, shared = false) {
    setBusy(true);
    setError('');
    try {
      const result = await api<Published>(
        shared ? '/api/skills/shared' : `/api/projects/${encodeURIComponent(projectId)}/skills`,
        { method: 'POST', body },
      );
      for (const key of ['skill-library', 'skills-library', 'ai-skills'])
        void client.invalidateQueries({ queryKey: [key] });
      if (shared) {
        toast(
          result.status === 'published'
            ? L(`「${result.name}」已上架到平台共用區`, `"${result.name}" is live in the shared library`)
            : L(
                `「${result.name}」已送出，等平台管理員核准`,
                `"${result.name}" was sent; a platform admin has to approve it`,
              ),
        );
        onClose();
      } else if (result.status === 'published') setDone(result);
      else {
        toast(
          L(
            `「${result.name}」含腳本，等專案負責人或管理員核准`,
            `"${result.name}" has scripts and waits for approval`,
          ),
        );
        onClose();
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, setError, done, send };
}

function PublishedView({
  title,
  result,
  project,
  onClose,
}: {
  title: string;
  result: Published;
  project: SkillProject;
  onClose: () => void;
}) {
  const [run, setRun] = useState<string[] | null>(null);
  const [token, setToken] = useState<{ name: string; token: string } | null>(null);
  const mine = useQuery({
    queryKey: ['skill-sync-after', result.skillId] as const,
    queryFn: async () => {
      const list = await api<{ items: { aiId: string; needs: boolean; skills: { skillId: string }[] }[] }>(
        '/api/skill-sync',
      );
      return list.items
        .filter(a => a.needs && a.skills.some(s => s.skillId === result.skillId))
        .map(a => a.aiId);
    },
    gcTime: 0,
  });
  const ids = mine.data ?? [];
  return (
    <Modal title={title} size="sk-up" onClose={onClose}>
      <p className="sk-ok">
        {L(
          `✓「${result.name}」第 ${result.version} 版已上架，已通知各 AI 的主人（每位主人一則）。`,
          `✓ "${result.name}" version ${result.version} is published. Each AI owner has been told once.`,
        )}
      </p>
      {mine.isLoading ? (
        <p className="muted small">{t('看你的 AI 有沒有用到…')}</p>
      ) : ids.length ? (
        <div className="sy-banner">
          <b>{L(`你有 ${ids.length} 隻 AI 會用到`, `${ids.length} of your AIs use it`)}</b>
          <span className="grow" />
          <button type="button" className="btn small primary" onClick={() => setRun(ids)}>
            {t('全部同步')}
          </button>
        </div>
      ) : (
        <p className="muted small">{t('你名下沒有要裝這個技能的 AI。')}</p>
      )}
      {token && (
        <label className="field">
          {L(`${token.name} 的新 Token（只顯示這一次）`, `New token for ${token.name} (shown once)`)}
          <input readOnly value={token.token} onFocus={e => e.target.select()} />
        </label>
      )}
      <div className="row">
        <button type="button" className="btn" data-sk-fin onClick={onClose}>
          {t('完成')}
        </button>
      </div>
      {run && (
        <SkillSyncDialog
          run={run}
          projects={[project.id]}
          projectName={() => project.name}
          onReissued={setToken}
          onClose={() => setRun(null)}
        />
      )}
    </Modal>
  );
}

function Tag({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <span className={`sk-up-tag ${ok ? 'ok' : 'bad'}`}>
      {ok ? '✓' : '✗'} {children}
    </span>
  );
}

function metaLine(view: Preview) {
  const n = view.files.length;
  if (view.pack) {
    const mb = (view.size / 1048576).toFixed(2);
    return L(
      `讀自 .claude-plugin/plugin.json · 文字 ${n} 個檔 · ${mb} MB`,
      `Read from .claude-plugin/plugin.json · ${n} text files · ${mb} MB`,
    );
  }
  const kb = Math.max(1, Math.round(view.size / 1024));
  return L(`讀自 SKILL.md · ${n} 個檔 · ${kb} KB`, `Read from SKILL.md · ${n} files · ${kb} KB`);
}

/** 技能包的檢查標籤：技能與 agent 數、會執行的腳本、測試資料、略過的檔 */
function PackTags({ view }: { view: Extract<Preview, { pack: true }> }) {
  return (
    <>
      <Tag ok={view.metaOk && !!view.name}>
        {t(view.metaOk && view.name ? '有 .claude-plugin/plugin.json' : 'plugin.json 要是 JSON，寫 name')}
      </Tag>
      <Tag ok={view.hasSkill}>
        {view.hasSkill
          ? L(
              `技能 ${view.skills} 個${view.agents ? `、agent ${view.agents} 個` : ''}`,
              `${view.skills} skills${view.agents ? `, ${view.agents} agents` : ''}`,
            )
          : t('skills/ 底下要有技能（skills/<名稱>/SKILL.md）')}
      </Tag>
      {view.runs.length ? (
        <span className="sk-up-tag warn">
          {L(`會執行的腳本 ${view.runs.length} 個`, `${view.runs.length} scripts that run`)}
        </span>
      ) : (
        <Tag ok>{t('沒有會執行的腳本')}</Tag>
      )}
      {!!view.testData && (
        <span className="sk-up-tag">
          {L(`測試資料 ${view.testData} 個（不會執行）`, `${view.testData} test data files (not run)`)}
        </span>
      )}
      {!!view.skipped.length && (
        <span className="sk-up-tag" title={view.skipped.join(L('、', ', '))}>
          {L(`略過非文字檔 ${view.skipped.length} 個`, `${view.skipped.length} non-text files skipped`)}
        </span>
      )}
    </>
  );
}

function PreviewCard({ view, onRepick }: { view: Preview; onRepick: () => void }) {
  const limit = limitOf(view);
  const scripts = view.scripts.map(f => f.path).join(L('、', ', '));
  return (
    <div className="sk-up-card">
      <div className="sk-up-head">
        <b className="sk-up-name">
          {view.name || t(view.pack ? '（plugin.json 沒寫 name）' : '（SKILL.md 沒寫 name）')}
        </b>
        {view.pack && <span className="pill-tag blue">{t('技能包')}</span>}
        <button type="button" className="btn small" data-skrepick onClick={onRepick}>
          {t('重新選')}
        </button>
      </div>
      <div className="sk-up-meta">{metaLine(view)}</div>
      <div className="sk-up-tags">
        {view.pack ? (
          <PackTags view={view} />
        ) : (
          <>
            <Tag ok={view.hasSkill}>{t(view.hasSkill ? '有 SKILL.md' : '最上層要有 SKILL.md')}</Tag>
            {!!view.binary.length && (
              <Tag ok={false}>
                {L(
                  `${view.binary.join('、')} 不是文字檔（技能只收文字）`,
                  `${view.binary.join(', ')} is not a text file`,
                )}
              </Tag>
            )}
            {view.hasSkill && !view.name && <Tag ok={false}>{t('SKILL.md 沒寫 name')}</Tag>}
            {view.hasSkill && !view.description && <Tag ok={false}>{t('SKILL.md 沒寫 description')}</Tag>}
          </>
        )}
        {!!view.name && !NAME_RE.test(view.name) && <Tag ok={false}>{t('name 只能用小寫英數與連字號')}</Tag>}
        {view.size > limit.bytes && <Tag ok={false}>{t(view.pack ? '文字超過 5 MB' : '超過 1 MB')}</Tag>}
        {view.files.length > limit.files && (
          <Tag ok={false}>{t(view.pack ? '超過 800 個檔' : '超過 100 個檔')}</Tag>
        )}
        {view.pack ? null : view.scripts.length ? (
          <span className="sk-up-tag warn" title={scripts}>
            {L(`含腳本 ${view.scripts.length} 個：${scripts}`, `${view.scripts.length} scripts: ${scripts}`)}
          </span>
        ) : (
          <Tag ok>{t('純文字，沒有腳本')}</Tag>
        )}
        {view.keys.length ? (
          <Tag ok={false}>
            {L(
              `${view.keys.join('、')} 裡有像金鑰的內容，請拿掉`,
              `${view.keys.join(', ')} looks like it contains a key; remove it`,
            )}
          </Tag>
        ) : (
          <Tag ok>{t('沒看到 Token／金鑰')}</Tag>
        )}
      </div>
      {view.pack && !!view.runs.length && (
        <details className="ui-fold sk-runs" open>
          <summary>
            {L(
              `會執行的腳本 ${view.runs.length} 個（檔名＋一行用途）`,
              `${view.runs.length} scripts that run`,
            )}
          </summary>
          <ul>
            {view.runs.map(x => (
              <li key={x.path}>
                <code>{x.path}</code>
                <span className="muted">{x.purpose || t('（檔案開頭沒有說明）')}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {view.pack && !!view.skipped.length && (
        <p className="muted small sk-skip">
          {L(
            `略過（不是文字檔，不會上傳）：${view.skipped.join('、')}`,
            `Skipped (not text, not uploaded): ${view.skipped.join(', ')}`,
          )}
        </p>
      )}
    </div>
  );
}

function ProjectSelect({
  label,
  projects,
  value,
  onChange,
}: {
  label: string;
  projects: SkillProject[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="field sk-up-step">
      <span>{label}</span>
      <Select
        label={label}
        value={value}
        options={projects.map(p => ({ value: p.id, label: p.name, keep: true }))}
        onChange={onChange}
      />
    </div>
  );
}

export function SkillUpload({
  initialProject,
  shared = false,
  onClose,
}: {
  initialProject?: string;
  /** 上傳到平台共用區（不選專案、不選發給誰；管理員直接上架，其他人送核准） */
  shared?: boolean;
  onClose: () => void;
}) {
  const library = useSkillLibrary().data;
  const projects = (library?.projects ?? []).filter(p => p.canUpload);
  const [chosen, setChosen] = useState(initialProject ?? '');
  const project = projects.find(p => p.id === chosen) ?? projects[0];
  const [files, setFiles] = useState<ReadFile[] | null>(null);
  const target = useSkillTarget(project);
  const publish = usePublish(onClose);
  const view = files ? previewSkill(files) : null;
  const direct = shared ? !!library?.shared?.canManage : !view?.scripts.length || !!project?.canManage;
  const bad = !view || previewBad(view);

  if (publish.done && project)
    return <PublishedView title={t('上傳技能')} result={publish.done} project={project} onClose={onClose} />;

  async function read(list: FileList | null, zip: boolean) {
    const first = list?.[0];
    if (!list || !first) return;
    try {
      setFiles(stripTop(zip ? await readZip(first) : await readFolder(list)));
      publish.setError('');
    } catch (e) {
      publish.setError(zipMessage(e));
    }
  }
  const note = !view
    ? t('先選檔案')
    : bad
      ? t('檢查沒過，改好再重新選')
      : !shared && !target.valid
        ? t('先選要發給誰')
        : shared
          ? L(
              direct ? '平台管理員傳的，直接上架' : '送平台管理員核准後才能被選用',
              direct
                ? 'Admin uploads go live at once'
                : 'A platform admin approves it before projects can use it',
            )
          : !view.scripts.length
            ? t('純文字，按下就上架')
            : t(direct ? '含腳本，你能直接上架；每台電腦還要 AI 主人允許才裝' : '含腳本，要管理員核准');

  return (
    <Modal
      title={shared ? L('上傳共用技能', 'Upload a shared skill') : t('上傳技能')}
      sub={
        shared
          ? L(
              '上架後，各專案可以在技能頁「從共用區選用」。',
              'Once live, projects can pick it under Skills › Pick from shared.',
            )
          : t('上架後，選到的 AI 會收到。')
      }
      size="sk-up"
      footClass="sk-up-foot"
      onClose={onClose}
      foot={
        <>
          {publish.error && (
            <p className="error" role="alert">
              {publish.error}
            </p>
          )}
          <div className="sk-up-bar">
            <span className="sk-up-note">{note}</span>
            <button type="button" className="btn" data-skcancel onClick={onClose}>
              {t('取消')}
            </button>
            <button
              type="button"
              className="btn primary"
              data-sksend
              disabled={publish.busy || bad || (!shared && (!target.valid || !project))}
              onClick={() =>
                void (shared
                  ? publish.send('', { files: view!.files }, true)
                  : publish.send(project!.id, { files: view!.files, ...target.body }))
              }
            >
              {publish.busy
                ? t(view && !direct ? '送出中…' : '上架中…')
                : t(view && !direct ? '送出核准' : '上架')}
            </button>
          </div>
        </>
      }
    >
      {!shared && (
        <ProjectSelect
          label={t('1. 上傳到')}
          projects={projects}
          value={project?.id ?? ''}
          onChange={setChosen}
        />
      )}
      <div className="sk-up-sec">
        <b className="sk-up-step">{shared ? t('檔案') : t('2. 檔案')}</b>
        {view ? (
          <PreviewCard view={view} onRepick={() => setFiles(null)} />
        ) : (
          <div className="sk-up-pick">
            <label className="btn">
              {t('選資料夾')}
              <input
                type="file"
                data-sk-dir
                multiple
                hidden
                ref={el => el?.setAttribute('webkitdirectory', '')}
                onChange={e => void read(e.target.files, false)}
              />
            </label>
            <label className="btn">
              {t('選 zip')}
              <input
                type="file"
                data-sk-zip
                accept=".zip,application/zip"
                hidden
                onChange={e => void read(e.target.files, true)}
              />
            </label>
          </div>
        )}
        <p className="field-hint">
          {t('資料夾或 zip，最上層要有 SKILL.md；1 MB 內、只收文字檔。')}
          <br />
          {t(
            '技能包（Claude Code 外掛）：最上層要有 .claude-plugin/plugin.json；文字 5 MB、800 個檔內，圖片等非文字檔會略過。會寫使用者層級設定（~/.claude 等）的技能可以留在包裡，但 AI 不要執行。',
          )}
        </p>
      </div>
      {!shared && (
        <div className="sk-up-sec">
          <b className="sk-up-step">{t('3. 發給誰')}</b>
          <SkillTargetPicker target={target} />
        </div>
      )}
    </Modal>
  );
}

export function SkillApply({
  template,
  initialProject,
  onClose,
}: {
  template: SkillTemplate;
  initialProject?: string;
  onClose: () => void;
}) {
  const library = useSkillLibrary().data;
  const projects = (library?.projects ?? []).filter(p => p.canManage);
  const [chosen, setChosen] = useState(initialProject ?? '');
  const project = projects.find(p => p.id === chosen) ?? projects[0];
  const [text, setText] = useState(template.text);
  // 放在外層：上架後技能庫重讀會讓表單換 key 重掛，完成畫面不能跟著消失
  const publish = usePublish(onClose);
  const name = skillNameOf(text);
  // 專案已有同名技能：顯示目前內容對照，發給誰沿用，其他檔照留
  const hit = library?.items.find(
    x => x.project === project?.id && x.name === name && ['published', 'pending'].includes(x.status),
  );
  const current = useQuery({
    queryKey: ['skill', hit?.skillId] as const,
    queryFn: () => api<SkillDetail>(`/api/skills/${encodeURIComponent(hit!.skillId)}`),
    enabled: !!hit,
    gcTime: 0,
  });
  const old = hit && current.data?.kind !== 'pack' ? current.data : undefined;
  if (publish.done && project)
    return <PublishedView title={t('套用範本')} result={publish.done} project={project} onClose={onClose} />;
  if (!library || (hit && current.isLoading))
    return (
      <Modal title={t('套用範本')} size="sk-up" onClose={onClose}>
        <p className="muted small">{t('載入中…')}</p>
      </Modal>
    );
  return (
    <ApplyForm
      key={`${project?.id}:${old ? name : ''}`}
      {...{ template, projects, project, text, name, old, publish, onClose }}
      onProject={setChosen}
      onText={setText}
    />
  );
}

function ApplyForm({
  template,
  projects,
  project,
  text,
  name,
  old,
  publish,
  onProject,
  onText,
  onClose,
}: {
  template: SkillTemplate;
  projects: SkillProject[];
  project: SkillProject | undefined;
  text: string;
  name: string;
  old: SkillDetail | undefined;
  publish: ReturnType<typeof usePublish>;
  onProject: (id: string) => void;
  onText: (text: string) => void;
  onClose: () => void;
}) {
  const target = useSkillTarget(project, old);
  const ok = NAME_RE.test(name);
  const main = old?.files.find(f => f.path === 'SKILL.md')?.text;
  const note = !ok
    ? t('SKILL.md 開頭要有 name（小寫英數與連字號）')
    : !target.valid
      ? t('先選要發給誰')
      : old
        ? L(`會成為「${name}」第 ${old.version + 1} 版`, `Becomes "${name}" version ${old.version + 1}`)
        : t('純文字，按下就上架');
  const files = [{ path: 'SKILL.md', text }, ...(old?.files.filter(f => f.path !== 'SKILL.md') ?? [])];
  return (
    <Modal
      title={t('套用範本')}
      size="sk-up"
      footClass="sk-up-foot"
      onClose={onClose}
      foot={
        <>
          {publish.error && (
            <p className="error" role="alert">
              {publish.error}
            </p>
          )}
          <div className="sk-up-bar">
            <span className="sk-up-note">{note}</span>
            <button type="button" className="btn" data-skcancel onClick={onClose}>
              {t('取消')}
            </button>
            <button
              type="button"
              className="btn primary"
              data-sksend
              disabled={publish.busy || !ok || !target.valid || !project}
              onClick={() => void publish.send(project!.id, { files, ...target.body })}
            >
              {t(publish.busy ? '上架中…' : '上架')}
            </button>
          </div>
        </>
      }
    >
      <p className="muted small">
        {L(
          `範本「${template.title}」第 ${template.version} 版`,
          `Template "${template.title}", version ${template.version}`,
        )}
      </p>
      <ProjectSelect
        label={t('1. 套用到')}
        projects={projects}
        value={project?.id ?? ''}
        onChange={onProject}
      />
      <div className="sk-up-sec">
        <b className="sk-up-step">{t('2. 內容（SKILL.md）')}</b>
        {old && (
          <>
            <div className="sk-alert" role="status">
              {L(
                `這個專案已經有「${old.name}」第 ${old.version} 版。上架後會成為第 ${old.version + 1} 版、取代原本的 SKILL.md，其他檔照留；改過的地方請先對照。`,
                `This project already has "${old.name}" version ${old.version}. Publishing makes version ${old.version + 1} and replaces SKILL.md; other files stay.`,
              )}
            </div>
            {main && (
              <details className="ui-fold sk-file sk-ap-old">
                <summary>
                  {L(
                    `看目前的 SKILL.md（第 ${old.version} 版）`,
                    `Current SKILL.md (version ${old.version})`,
                  )}
                </summary>
                <pre className="sk-pre">{main}</pre>
              </details>
            )}
          </>
        )}
        <textarea
          className="sk-ap-text"
          rows={14}
          spellCheck={false}
          aria-label={t('SKILL.md 內容')}
          value={text}
          onChange={e => onText(e.target.value)}
        />
        <p className="field-hint">
          {t(
            '可以先改內容再上架。最上面幾行請保留，平台靠它知道這個技能來自哪個範本，有新版時才提醒得到你。',
          )}
        </p>
      </div>
      <div className="sk-up-sec">
        <b className="sk-up-step">{t('3. 發給誰')}</b>
        <SkillTargetPicker target={target} />
      </div>
    </Modal>
  );
}
