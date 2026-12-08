// 專案技能頁「從共用區選用」：① 挑共用技能 → ② 發給誰（選用是引用，共用區更新時自動拿新版）
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../../shared/api/api';
import { L, t } from '../../../shared/i18n';
import { Modal } from '../../../shared/ui/modal';
import { SearchInput } from '../../../shared/ui/search-input';
import { SkillTargetPicker, useSkillTarget } from '../../../shared/ui/skill-target';
import { toast } from '../../../shared/ui/toast';
import type { SkillProject } from '../../../shared/ui/skill-types';
import type { SkillItem, SkillsLibraryResponse } from '../types';

type Project = SkillsLibraryResponse['projects'][number];

export function SharedPicker({
  project,
  shared,
  items,
  onClose,
}: {
  project: Project;
  /** 共用區現在上架中的 */
  shared: SkillItem[];
  /** 這個專案現有的技能（看已選用、同名） */
  items: SkillItem[];
  onClose: () => void;
}) {
  const client = useQueryClient();
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<SkillItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const target = useSkillTarget(project as unknown as SkillProject);
  const mine = items.filter(s => s.project === project.id && s.status !== 'removed');
  const used = new Set(mine.filter(s => s.shared).map(s => s.name));
  const clash = (name: string) => mine.some(s => s.name === name && !s.shared);
  const q = query.trim().toLowerCase();
  const list = shared.filter(
    s => s.status === 'published' && (!q || `${s.name} ${s.description}`.toLowerCase().includes(q)),
  );

  async function use() {
    if (!picked) return;
    setBusy(true);
    setError('');
    try {
      await api(
        `/api/projects/${encodeURIComponent(project.id)}/skills/shared/${encodeURIComponent(picked.name)}/use`,
        { method: 'POST', body: target.body },
      );
      for (const key of ['skills-library', 'skill-library', 'ai-skills'])
        void client.invalidateQueries({ queryKey: [key] });
      toast(L(`已選用「${picked.name}」`, `Picked "${picked.name}"`));
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={picked ? L('② 發給誰', '② Who gets it') : L('① 從共用區選用', '① Pick from the shared library')}
      sub={L(
        '選用是引用，不是複製：共用區更新時，這個專案會自動拿新版。',
        'Picking is a reference, not a copy: the project gets new versions automatically.',
      )}
      size="sk-up"
      onClose={onClose}
      foot={
        <>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="sk-up-bar">
            {picked ? (
              <button type="button" className="btn" data-sk-back onClick={() => setPicked(null)}>
                {L('上一步', 'Back')}
              </button>
            ) : (
              <button type="button" className="btn" data-skcancel onClick={onClose}>
                {t('關閉')}
              </button>
            )}
            {picked && (
              <button
                type="button"
                className="btn primary"
                data-sk-use
                disabled={busy || !target.valid}
                onClick={() => void use()}
              >
                {busy ? L('選用中…', 'Picking…') : L('選用', 'Pick')}
              </button>
            )}
          </div>
        </>
      }
    >
      {!picked ? (
        <div data-testid="shared-picker">
          <SearchInput
            className="sk-q"
            placeholder={L('找共用技能', 'Find a shared skill')}
            aria-label={L('找共用技能', 'Find a shared skill')}
            value={query}
            onValue={setQuery}
          />
          {list.map(s => (
            <div className="sk-pick" key={s.skillId} data-sk-pick={s.name}>
              <span className="sk-tt">
                <b className="sk-nm">{s.name}</b>
                <span className="muted small">
                  v{s.version} · {L(`被 ${s.usedBy ?? 0} 個專案選用`, `used by ${s.usedBy ?? 0} projects`)}
                </span>
                {clash(s.name) && (
                  <span className="warn-text small">
                    ⚠{' '}
                    {L(
                      `本專案已有同名技能「${s.name}」：發給同一隻 AI 會被擋，下一步會檢查。`,
                      `This project already has a skill named "${s.name}"; giving both to one AI is blocked.`,
                    )}
                  </span>
                )}
              </span>
              {used.has(s.name) ? (
                <span className="pill-tag grey">{L('已選用 ✓', 'Picked ✓')}</span>
              ) : (
                <button
                  type="button"
                  className="btn small primary"
                  data-sk-pick-btn
                  onClick={() => setPicked(s)}
                >
                  {L('選用', 'Pick')}
                </button>
              )}
            </div>
          ))}
          {!list.length && (
            <p className="muted small">{L('沒有符合的共用技能。', 'No shared skills match.')}</p>
          )}
        </div>
      ) : (
        <div>
          <p className="note">
            {L(
              `選用「${picked.name}」v${picked.version}。選好後照專案技能的方式設定。`,
              `Picking "${picked.name}" v${picked.version}. Set who gets it like any project skill.`,
            )}
          </p>
          <SkillTargetPicker target={target} />
        </div>
      )}
    </Modal>
  );
}
