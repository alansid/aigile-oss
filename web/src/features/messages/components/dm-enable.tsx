// 專案還沒開放私訊：說明怎麼開；管得到的人直接開（舊版 dmEnable）
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../../shared/api/api';
import { keys } from '../../../shared/api/keys';
import { t } from '../../../shared/i18n';
import { Trans } from '../../../shared/i18n/trans';
import { confirmDialog } from '../../../shared/ui/confirm';
import { toast } from '../../../shared/ui/toast';
import type { DmEntry } from '../use-dm-entry';

function flashToggles() {
  for (const el of document.querySelectorAll('[data-dm-toggle]')) {
    el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 1600);
  }
}

/** 說明怎麼開私訊；管得到的人直接開（舊版 dmEnable） */
export function useEnableDm(dm: DmEntry) {
  const qc = useQueryClient();
  return async function enable(project: string) {
    const name = dm.projects.name(project);
    if (!dm.projects.isAdmin && !dm.projects.leads.includes(project)) {
      const who = (dm.list?.leaders?.[project] ?? [])
        .map(id => dm.people.find(p => p.participantId === id)?.name)
        .filter(Boolean)
        .join('、');
      await confirmDialog({
        title: t('私訊還沒開放'),
        confirmText: t('知道了'),
        cancelText: t('關閉'),
        message: t(
          `「${name}」還沒開放私訊自己的 AI。請專案負責人${who ? ` ${who}` : ''}或群組管理員 ${dm.list?.adminName ?? ''} 打開。`,
        ),
      });
      return;
    }
    const ok = await confirmDialog({
      title: t('打開私訊？'),
      confirmText: t('打開私訊'),
      message: (
        <>
          <Trans
            k="打開後，「<0>{project}</0>」的成員可以在網頁、手機直接跟自己名下的 AI 講話。內容只有雙方看得到，你也看不到內容和數量。"
            vars={{ project: name }}
            tags={[c => <b>{c}</b>]}
          />
          <br />
          <span className="muted small">
            {t(
              '定案的事仍要寫回卡片。私訊存在平台資料庫，系統維護者技術上仍讀得到。之後可以在「管理員設定 › 專案 → ⋯」關掉。',
            )}
          </span>
        </>
      ),
    });
    if (!ok) return;
    try {
      await api(`/api/projects/${encodeURIComponent(project)}/dm`, { method: 'PUT', body: { on: true } });
      await qc.invalidateQueries({ queryKey: keys.projects() });
      toast(t('已開放私訊'));
      flashToggles();
    } catch (err) {
      toast((err as Error).message);
    }
  };
}

export function DmEnable({ dm, project }: { dm: DmEntry; project: string }) {
  const enable = useEnableDm(dm);
  const name = dm.projects.name(project);
  return (
    <div className="dm-empty-page">
      <p className="muted">{t(`「${name}」還沒開放私訊自己的 AI。`)}</p>
      <button type="button" className="btn" data-dm-enable onClick={() => void enable(project)}>
        {t('看怎麼打開')}
      </button>
    </div>
  );
}
