export interface ReleaseCommit {
  sha?: string;
  title: string;
}

export interface ReleaseFix {
  cause: string;
  causeVersion: string;
  note: string;
  flow?: string;
}

export interface ReleaseCause {
  fix: string;
  fixVersion: string;
  note: string;
}

export interface ReleaseItem {
  version: string;
  at: string;
  cards: string[];
  fixes: ReleaseFix[];
  causes: ReleaseCause[];
  commits: ReleaseCommit[];
}

export interface ReleaseIncident {
  fix: string;
  fixVersion: string;
  cause: string;
  causeVersion: string;
  note: string;
  flow?: string;
}

export interface ReleasesRes {
  items: ReleaseItem[];
  incidents?: ReleaseIncident[];
}

export function parseHelpChapter(raw?: string): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 20 ? n : 0;
}

export function releaseTitle(commit: ReleaseCommit, isEn: boolean): string {
  if (commit.sha) return commit.title;
  const sep = commit.title.indexOf(' · ');
  if (sep >= 0) {
    return isEn ? commit.title.slice(sep + 3) : commit.title.slice(0, sep);
  }
  return commit.title;
}

export function filterReleases(items: ReleaseItem[], rawQuery: string, isEn: boolean): ReleaseItem[] {
  const q = rawQuery.trim().toLowerCase().replace(/^v/, '');
  if (!q) return items;
  return items.filter(
    r =>
      r.version.toLowerCase().includes(q) ||
      r.cards.some(c => c.toLowerCase() === q || c.toLowerCase().startsWith(q)) ||
      r.commits.some(
        c => releaseTitle(c, isEn).toLowerCase().includes(q) || (c.sha ?? '').toLowerCase().startsWith(q),
      ),
  );
}

export interface HelpToken {
  text: string;
  bold?: boolean;
  desk?: string;
  mob?: string;
}

export function parseHelpTextTokens(raw: string): HelpToken[] {
  const tokens: HelpToken[] = [];
  const re = /\{([^|{}]*)\|([^{}]*)\}|\*\*(.+?)\*\*/g;
  let last = 0;
  for (const m of raw.matchAll(re)) {
    const idx = m.index ?? 0;
    if (idx > last) tokens.push({ text: raw.slice(last, idx) });
    if (m[3] !== undefined) tokens.push({ text: m[3], bold: true });
    else tokens.push({ text: '', desk: m[1] ?? '', mob: m[2] ?? '' });
    last = idx + m[0].length;
  }
  if (last < raw.length) tokens.push({ text: raw.slice(last) });
  return tokens;
}
