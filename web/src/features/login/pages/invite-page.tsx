import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../../shared/api/api';
import { keys } from '../../../shared/api/keys';
import { sessionStore } from '../../../shared/auth/store';
import { t } from '../../../shared/i18n';
import { BrandWall } from '../components/brand-wall';
import { InviteForm } from '../components/invite-form';
import { InviteGone } from '../components/invite-gone';
import type { Invite } from '../types';

const INVITE_KEY = 'aigile-switch-invite';

/** /invite/<連結>：連結先收進這個分頁，網址列只留 /invite，重新整理也還在 */
function takeToken() {
  const fromUrl = decodeURIComponent(location.pathname.replace(/^\/invite\/?/, ''));
  if (!fromUrl) return sessionStore.get(INVITE_KEY) || '';
  sessionStore.set(INVITE_KEY, fromUrl);
  history.replaceState(null, '', '/invite');
  return fromUrl;
}
const peek = (token: string) =>
  api<Invite>('/api/auth/invite/peek', { method: 'POST', body: { token } }).catch(
    () => ({ valid: false }) as Invite,
  );

export function InvitePage() {
  const [token] = useState(takeToken);
  const invite = useQuery({ queryKey: keys.invite(token), queryFn: () => peek(token), staleTime: Infinity });
  const [gone, setGone] = useState(false);
  const data = invite.data;
  const dead = gone || data?.valid === false;
  useEffect(() => {
    if (dead) sessionStore.del(INVITE_KEY);
  }, [dead]);

  const content = () => {
    if (!data) return <p className="muted">{t('讀取邀請中…')}</p>;
    if (dead) return <InviteGone adminName={data.adminName || data.inviterName} />;
    return (
      <InviteForm
        token={token}
        invite={data}
        onGone={() => setGone(true)}
        onJoined={() => sessionStore.del(INVITE_KEY)}
      />
    );
  };
  return (
    <section id="invite" className="join" data-testid="invite">
      <BrandWall />
      <div className="join-card" id="invite-card" aria-live="polite">
        {content()}
      </div>
    </section>
  );
}
