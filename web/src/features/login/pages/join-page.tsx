import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, ApiError } from '../../../shared/api/api';
import { keys } from '../../../shared/api/keys';
import type { Health } from '../../../shared/api/types';
import { t } from '../../../shared/i18n';
import { BrandWall } from '../components/brand-wall';
import { RegisterForm } from '../components/register-form';
import { LoginMethods } from '../components/login-methods';

async function fetchHealth() {
  const data = await api<Health>('/api/health', { timeoutMs: 10000 });
  if (data?.ok !== true || typeof data.setup !== 'boolean') throw new Error('Invalid health response');
  return data;
}
function startupText(checking: boolean, error: ApiError | null) {
  if (checking || !error) return t('正在檢查登入服務…');
  return error.code === 'ADMIN_SETUP_FAILED'
    ? t('無法初始化預設管理員。請主機管理員檢查資料庫連線、寫入權限與伺服器日誌，再按重試。')
    : t('無法確認登入服務狀態。請確認伺服器已啟動且連線正常，再按重試。');
}

export function JoinPage({ tokenError = '', code = '' }: { tokenError?: string; code?: string }) {
  const health = useQuery({ queryKey: keys.health(), queryFn: fetchHealth, gcTime: 0 });
  const [register, setRegister] = useState(false);
  const mode = health.data?.setup ? 'setup' : register ? 'register' : 'login';
  const title = mode === 'setup' ? '建立群組' : mode === 'register' ? '註冊' : '歡迎回來';

  const body = () => {
    if (!health.data)
      return (
        <div id="join-startup" className="join-pane">
          <p id="join-startup-message" role="status">
            {startupText(health.isFetching, health.error as ApiError | null)}
          </p>
          {health.isError && !health.isFetching && (
            <button
              type="button"
              className="btn primary"
              id="join-retry"
              autoFocus
              onClick={() => health.refetch()}
            >
              {t('重試')}
            </button>
          )}
        </div>
      );
    if (mode === 'login')
      return (
        <LoginMethods
          health={health.data}
          tokenError={tokenError}
          code={code}
          onRegister={() => setRegister(true)}
        />
      );
    return <RegisterForm health={health.data} mode={mode} onBack={() => setRegister(false)} />;
  };

  return (
    <section id="join" className="join" data-testid="join">
      <BrandWall />
      <div className="join-card">
        <h1 id="join-title">{t(title)}</h1>
        {body()}
      </div>
    </section>
  );
}
