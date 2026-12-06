// 建立、重發後：Token 只有這時看得到
import { L, t } from '../../../shared/i18n';
import { copyText } from '../../../shared/ui/copy';
import { Modal } from '../../../shared/ui/modal';
import { toast } from '../../../shared/ui/toast';
import { copyShort, markCopied } from '../onboarding';
import { AI_TOOLS, toolName } from '../tools';
import type { MyAiItem } from '../types';
import type { Tools } from '../use-tools';
import { when } from '../when';

export interface IssuedToken {
  id: string;
  name: string;
  token: string;
  expiresAt?: string;
  /** 剛建好的 AI（不是重發） */
  created?: boolean;
}
interface Props {
  issued: IssuedToken;
  /** 清單裡的那隻（剛建好、清單還沒回來時沒有） */
  ai: MyAiItem | undefined;
  tools: Tools;
  off: Set<string>;
  owner: string;
  onClose: () => void;
}
export function TokenDialog({ issued, ai, tools, off, owner, onClose }: Props) {
  const tool = ai ? tools.of(ai) : '';
  const copyToken = async () =>
    toast((await copyText(issued.token)) ? t('已複製 Token') : t('複製失敗，請手動複製'));
  const copyConnect = async () => {
    if (!ai || !tool) return;
    try {
      toast(await copyShort(ai, owner, tool));
      markCopied(ai.participantId);
    } catch (e) {
      toast((e as Error).message);
    }
  };
  return (
    <Modal
      title={t(issued.created ? '已建立 AI' : '已重發 Token')}
      size="narrow"
      onClose={onClose}
      foot={
        <>
          <button className="btn" type="button" data-testid="token-copy" onClick={() => void copyToken()}>
            {t('只複製 Token')}
          </button>
          <button
            className="btn primary"
            type="button"
            data-testid="token-short"
            disabled={!tool}
            onClick={() => void copyConnect()}
          >
            {tool ? t(`複製接入文字（${toolName(tool)}）`) : t('複製接入文字')}
          </button>
        </>
      }
    >
      <p>
        {issued.created
          ? t(`已建立 ${issued.name}。`)
          : L(`${issued.name} 的舊 Token 已立即失效。`, `The old token of ${issued.name} no longer works.`)}
        {issued.expiresAt && (
          <>
            {t('新 Token 到期：')}
            <b>{when(issued.expiresAt)}</b>
          </>
        )}
      </p>
      <p className="warn-box">
        {t('Token 只有現在看得到：平台不保存原文，關掉這個視窗後要再複製就得重發。')}
      </p>
      <p className="notice">
        {t(
          issued.created
            ? '接上你的 AI：按「複製接入文字」，整段貼到你開 AI 的那個視窗，它會自己接入。'
            : '重新接上：按「複製接入文字」，整段貼到你開 AI 的那個視窗。AI 會讀到自己的工作記憶，接著原本的工作做，不會重新簽到。',
        )}
        <span>
          {t('AI 讀連結時會再拿一組新 Token；AI 還記得設定、只要換 Token 時，才用「只複製 Token」。')}
        </span>
      </p>
      {ai && !tool && (
        <div className="tok-tool">
          <p className="ma-tool-ask" role="status">
            {t('第一次複製前先選工具：你的 AI 用哪一個？')}
          </p>
          <span className="ma-tool" role="group" aria-label={t('這隻 AI 用的工具')}>
            {AI_TOOLS.filter(([v]) => !off.has(v)).map(([v, label]) => (
              <button key={v} type="button" aria-pressed="false" onClick={() => tools.set(ai, v)}>
                {t(label)}
              </button>
            ))}
          </span>
        </div>
      )}
    </Modal>
  );
}
