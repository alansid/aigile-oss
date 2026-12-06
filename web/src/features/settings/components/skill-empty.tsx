// 沒有技能的專案：從範本開始或上傳（舊版 skEmptyHtml）
import { L, t } from '../../../shared/i18n';
import { rankTemplates } from '../skill-library-logic';
import type { SkillTemplateItem, SkillsLibraryResponse } from '../types';

type Project = SkillsLibraryResponse['projects'][number];

interface Props {
  project: Project;
  /** 「全部」時其他沒有技能的專案：只出一張卡，其餘列名字 */
  more: Project[];
  templates: SkillTemplateItem[];
  onTemplate: (template: SkillTemplateItem) => void;
  onUpload: () => void;
  onBrowse: () => void;
  onFilter: (projectId: string) => void;
}

function Others({ more, onFilter }: Pick<Props, 'more' | 'onFilter'>) {
  if (!more.length) return null;
  return (
    <span className="small sk-empty-more">
      {L(`還有 ${more.length} 個專案沒有技能：`, `${more.length} more projects without skills: `)}
      {more.map((x, i) => (
        <span key={x.id}>
          {i > 0 && L('、', ', ')}
          <button type="button" className="link small" data-skf={x.id} onClick={() => onFilter(x.id)}>
            {x.name}
          </button>
        </span>
      ))}
    </span>
  );
}

export function SkillEmpty(props: Props) {
  const { project: p, templates, onTemplate, onUpload, onBrowse } = props;
  const ranked = p.canManage ? rankTemplates(templates, p) : [];
  return (
    <div className="sk-empty">
      <span className="sk-empty-ic" aria-hidden="true">
        🧩
      </span>
      <b>{L(`${p.name}還沒有技能`, `${p.name} has no skills yet`)}</b>
      {!ranked.length ? (
        <>
          <span>{t('把團隊的做事方法寫成 SKILL.md，該角色的 AI 就照同一套做。')}</span>
          <button type="button" className="btn small" data-skup={p.id} onClick={onUpload}>
            {L(`＋ 上傳到${p.name}`, `+ Upload to ${p.name}`)}
          </button>
        </>
      ) : (
        <>
          <span>
            {L(
              `從範本開始，一鍵複製到${p.name}，之後可以改：`,
              `Start from a template; copy it to ${p.name} and edit later:`,
            )}
          </span>
          <span className="sk-empty-tpls">
            {ranked.slice(0, 3).map(x => (
              <button
                key={x.name}
                type="button"
                className="sk-tpl-chip"
                data-sktpl={x.name}
                data-sktpl-pj={p.id}
                title={x.description}
                onClick={() => onTemplate(x)}
              >
                {x.title}
              </button>
            ))}
          </span>
          {ranked.length > 3 && (
            <button type="button" className="link small" data-sknew-all onClick={onBrowse}>
              {t('看全部範本 ›')}
            </button>
          )}
          <span className="small">
            {t('或')}{' '}
            <button type="button" className="link small" data-skup={p.id} onClick={onUpload}>
              {t('上傳自己的 SKILL.md ›')}
            </button>
          </span>
        </>
      )}
      <Others {...props} />
    </div>
  );
}
