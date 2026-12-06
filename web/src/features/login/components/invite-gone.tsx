import { useNavigate } from 'react-router-dom';
import { t } from '../../../shared/i18n';
import { groupName } from '../../../shared/ui/group-name';

export function InviteGone({ adminName }: { adminName?: string }) {
  const navigate = useNavigate();
  return (
    <>
      <h1 data-group-name>{groupName}</h1>
      <p className="inv-gone" data-testid="invite-gone">
        {t(`這個邀請連結已過期或已作廢（也可能已經用過了）。請找${adminName || '管理員'}重新產生一個給你。`)}
      </p>
      <p>
        <a
          href="/"
          className="link"
          id="inv-pair"
          onClick={e => {
            e.preventDefault();
            navigate('/', { replace: true, state: { pair: true } });
          }}
        >
          {t('已經加入過？用原本的裝置配對')}
        </a>
      </p>
    </>
  );
}
