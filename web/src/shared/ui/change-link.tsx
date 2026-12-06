// 「看程式變更」：手機不開（舊版同樣在窄畫面不開）
import { L } from '../i18n';

export function ChangeLink({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="link small change-link" onClick={onClick}>
      {L('看程式變更 ›', 'View code changes ›')}
    </button>
  );
}
