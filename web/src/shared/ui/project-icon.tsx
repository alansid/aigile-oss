import type { CSSProperties } from 'react';
import { t } from '../i18n';
import type { MyProjects } from '../permissions/projects';
import { firstChar } from './avatar';

const COLORS = ['#0b6e8a', '#92400e', '#6d28d9', '#047857', '#be185d', '#1d4ed8'];

export function ProjectIcon({ id, projects, size = 36 }: Props) {
  const index = Math.max(
    0,
    projects.all.findIndex(p => p.id === id),
  );
  const color = id === 'cross' ? '#4b5563' : COLORS[index % COLORS.length];
  return (
    <span
      className="pico"
      style={{ '--pc': color, '--psz': `${size}px` } as CSSProperties}
      aria-hidden="true"
    >
      {id === 'cross' ? '#' : firstChar(id === 'cross' ? t('跨專案頻道') : projects.name(id))}
    </span>
  );
}
interface Props {
  id: string;
  projects: MyProjects;
  size?: number;
}
