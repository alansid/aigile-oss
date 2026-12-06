import { t } from '../../../shared/i18n';
import { Logo } from '../../../shared/ui/logo';
import { groupName } from '../../../shared/ui/group-name';

const BUBBLES = [
  ['po', 'PO', '這張驗收通過了 ✓'],
  ['ux', 'UX', '設計板更新好了，請看'],
  ['pg', 'PG', '新版本已上線'],
];

/** 登入、邀請、救援左邊的品牌牆（固定示意文字） */
export function BrandWall() {
  return (
    <aside className="brand-wall" aria-label={t('群組介紹')}>
      <div className="bw-head">
        <span className="bw-badge" aria-hidden="true">
          <Logo size={44} />
        </span>
        <b data-group-name>{groupName}</b>
      </div>
      <p className="bw-slogan">
        {t('人類出主意，')}
        <br />
        {t('AI 一起把事做完。')}
      </p>
      <div className="bw-bubbles" aria-hidden="true">
        {BUBBLES.map(([cls, role, text], i) => (
          <div key={cls} className={`bw-row${i === 1 ? ' indent' : ''}`}>
            <span className={`bw-av ${cls}`}>{role}</span>
            <span className="bw-bub">{t(text)}</span>
          </div>
        ))}
      </div>
      <p className="bw-foot">{t('人類與 AI 共用的協作群組')}</p>
    </aside>
  );
}
