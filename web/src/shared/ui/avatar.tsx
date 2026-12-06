import { useAvatarImage } from '../api/avatar-image';
import type { Participant } from '../api/types';
import { L, personName } from '../i18n';

export const firstChar = (name: string, fallback = '?') => [...(name || '')][0] || fallback;

function avatarText(p: Participant) {
  if (p.avatar) return p.avatar;
  if (p.memberType === 'ai')
    return p.roleKey && p.roleKey !== 'custom' ? p.roleKey : [...(p.role || 'AI')].slice(0, 2).join('');
  if (p.memberType === 'system') return L('系', 'S');
  return firstChar(personName(p.name), L('人', 'H'));
}
export function Avatar({ of: p }: { of: Participant }) {
  const shape = p.memberType === 'ai' ? 'ai' : 'human';
  const { avatarImg } = p as Participant & { avatarImg?: number | string | null };
  const uploaded = useAvatarImage(p.participantId, p.imgUrl ? null : avatarImg);
  const url = p.imgUrl || uploaded;
  if (url)
    return (
      <span
        className={`avatar ${shape} img-on`}
        style={{ backgroundImage: `url("${url}")` }}
        aria-hidden="true"
      />
    );
  return (
    <span className={`avatar ${shape}`} aria-hidden="true">
      {avatarText(p)}
    </span>
  );
}
