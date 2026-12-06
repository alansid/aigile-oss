import { useEffect, useState } from 'react';
import { L, t } from '../../../shared/i18n';
import { Trans } from '../../../shared/i18n/trans';
import { inviteLeft } from '../logic';
import type { Invite } from '../types';

const ROLES: Record<string, [string, string]> = {
  admin: ['管理員', 'Admin'],
  member: ['成員', 'Member'],
  viewer: ['唯讀', 'Viewer'],
  none: ['無', 'None'],
};
const roleName = (role?: string) => (role && ROLES[role] ? L(...ROLES[role]) : role);

export function InviteHeader({ invite }: { invite: Invite }) {
  const projects = invite.projects ?? [];
  const label = (id: string, name: string) => {
    const preset = invite.presets?.find(p => p.project === id);
    return [name, preset && roleName(preset.role), preset?.title].filter(Boolean).join(' · ');
  };
  return (
    <>
      <p className="inv-from">
        <Trans
          k="<0>{name}</0> 邀請你加入"
          vars={{ name: invite.inviterName || '' }}
          tags={[c => <b>{c}</b>]}
        />
      </p>
      <h1 className="inv-group">{invite.groupName}</h1>
      <dl className="inv-meta">
        <dt>{t('專案')}</dt>
        <dd>
          {projects.length ? (
            projects.map(p => label(p.id, p.name)).join('、')
          ) : (
            <span className="muted">{t('還沒有（加入後由管理員指派）')}</span>
          )}
        </dd>
        <dt>{t('角色')}</dt>
        <dd>{invite.role || '—'}</dd>
      </dl>
    </>
  );
}

/** 剩多久；到了就通知外層 */
export function InviteCountdown({ expiresAt, onExpired }: { expiresAt: string; onExpired: () => void }) {
  const [left, setLeft] = useState(() => Date.parse(expiresAt) - Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      const next = Date.parse(expiresAt) - Date.now();
      setLeft(next);
      if (next <= 0) onExpired();
    }, 1000);
    return () => clearInterval(timer);
  }, [expiresAt, onExpired]);
  return (
    <p className="muted small inv-left">
      <Trans
        k="這個連結 <0>{time}</0> 後失效，只能用一次。"
        vars={{ time: t(inviteLeft(left)) }}
        tags={[c => <b id="inv-cd">{c}</b>]}
      />
    </p>
  );
}
