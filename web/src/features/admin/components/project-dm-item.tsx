// 專案 ⋯ 選單的「開放成員私訊自己的 AI…／關閉私訊…」（舊版 data-pp="dm"）
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../../shared/api/api';
import { keys } from '../../../shared/api/keys';
import { t } from '../../../shared/i18n';
import { Trans } from '../../../shared/i18n/trans';
import { confirmDialog } from '../../../shared/ui/confirm';
import { toast } from '../../../shared/ui/toast';
import type { AdminProject } from '../types';

function monthDay(iso: string) {
  const d = new Date(iso);
  return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
}

export function ProjectDmItem({ project: p, onPick }: { project: AdminProject; onPick: () => void }) {
  const qc = useQueryClient();
  const on = !!p.dm?.on;

  async function toggle() {
    onPick();
    const ok = await confirmDialog(
      on
        ? {
            title: t('關閉私訊？'),
            confirmText: t('關閉私訊'),
            danger: true,
            message: t('關掉後成員不能再送私訊，舊的私訊雙方還看得到。之後可以再打開。'),
          }
        : {
            title: t('開放私訊？'),
            confirmText: t('開放'),
            message: (
              <>
                <Trans
                  k="打開後，「<0>{project}</0>」的成員可以在網頁、手機直接跟自己名下的 AI 講話。內容只有雙方看得到，你也看不到內容和數量。"
                  vars={{ project: p.name }}
                  tags={[c => <b>{c}</b>]}
                />
                <br />
                <span className="muted small">
                  {t('定案的事仍要寫回卡片。私訊存在平台資料庫，系統維護者技術上仍讀得到。')}
                </span>
              </>
            ),
          },
    );
    if (!ok) return;
    try {
      await api(`/api/projects/${encodeURIComponent(p.id)}/dm`, { method: 'PUT', body: { on: !on } });
      await qc.invalidateQueries({ queryKey: keys.projects() });
      toast(t(on ? '已關閉私訊' : '已開放私訊'));
    } catch (err) {
      toast((err as Error).message);
    }
  }

  const date = p.dm?.at ? ` · ${monthDay(p.dm.at)}` : '';
  const by = p.dm?.byName ? ` ${t(`${p.dm.byName} 打開`)}` : '';
  return (
    <button type="button" role="menuitem" data-pp="dm" onClick={() => void toggle()}>
      {t(on ? '關閉私訊…' : '開放成員私訊自己的 AI…')}
      <span className="pm-sub">{on ? t(`已開放${date}${by}`) : t('預設關')}</span>
    </button>
  );
}
