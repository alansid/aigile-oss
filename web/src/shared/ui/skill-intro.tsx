// 「技能是什麼」的一次性說明（舊版 skillIntroHtml）；技能庫放長版，我的 AI › 技能放一行版
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { store } from '../auth/store';
import { t } from '../i18n';

const KEY = 'aigile-skill-intro-dismissed';

export function SkillIntro({ short = false }: { short?: boolean }) {
  const [gone, setGone] = useState(() => store.get(KEY) === '1');
  if (gone) return null;
  return (
    <div className={short ? 'sk-intro one' : 'sk-intro'} role="note">
      <span className="sk-intro-ic" aria-hidden="true">
        🧩
      </span>
      <span className="sk-intro-tx">
        {short ? (
          t('技能是給 AI 的做事說明書，掛在角色上。')
        ) : (
          <>
            <b>{t('技能是給 AI 的做事說明書。')}</b>
            {t('掛在角色上，那個角色的 AI 按「同步」後就會照著做。含腳本的要管理員核准、AI 主人允許。')}
          </>
        )}
        <Link to="/help/7" className="sk-intro-link">
          {t('看說明 ›')}
        </Link>
      </span>
      <button
        type="button"
        className="btn icon sk-intro-x"
        data-sk-intro-x
        aria-label={t('關閉說明')}
        title={t('關閉說明')}
        onClick={() => {
          store.set(KEY, '1');
          setGone(true);
        }}
      >
        ✕
      </button>
    </div>
  );
}
