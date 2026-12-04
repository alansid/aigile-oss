import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

const files = { claude: 'CLAUDE.md', codex: 'AGENTS.md', antigravity: '.agents/rules/aigile-project-approvals.md' };
const operations = {
  commit: '本機提交', pushMain: '推主分支', deploy: '部署', migrate: '正式資料庫遷移',
  deleteData: '刪資料', publishOrPay: '對外發布與付費', personalData: '上傳個資', otherCards: '改別人的卡',
};
const methods = {
  existing: '照原本的核准規則', card: '在卡片流程按同意', group: '在群組請示按同意',
  agent: '在 AI 視窗取得所屬人類明確同意', announce: '先公告', notify: '完成後通知',
};
const readIfPresent = file => {
  try { return fs.readFileSync(file, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return ''; throw error; }
};
const digest = text => createHash('sha256').update(text).digest('hex');
const validVersion = value => typeof value === 'string' && /^(?:0|[1-9]\d*):[01]$/.test(value);
const label = value => String(value).replace(/[\p{Cc}<>`]/gu, ' ').trim().slice(0, 120);
const fallback = '目前無法確認專案的接入核准規則。執行受保護事項之前，請在 AI 視窗問所屬人類，並照平台保護核對版本與核准。';

function rulesText(project, data, stamp) {
  if (!Number.isInteger(data.revision) || typeof data.flowV2 !== 'boolean' || `${data.revision}:${Number(data.flowV2)}` !== stamp ||
      !Array.isArray(data.rules) || data.rules.length !== Object.keys(operations).length) {
    throw new Error('Approval rules version changed');
  }
  const rules = new Map(data.rules.map(row => [row.id, row.method]));
  if (Object.keys(operations).some(id => !Object.hasOwn(methods, rules.get(id)))) throw new Error('Invalid project approval rules');
  const heading = label(data.projectName || project);
  const rows = Object.entries(operations).map(([id, name]) => `- ${name}：${methods[rules.get(id)]}`);
  if (rules.get('commit') === 'card') rows.push(
    '- 本機提交如需核准，先交暫存樹（git write-tree），再以 aigile_card_get 重讀當前「提交」步驟。平台保護須已通過且未被擋住，approval.done 須為 true。只計 approval.by 中來自卡片（via: card）的合資格人類核准，達到門檻且包含所屬人類，核對卡上綁定版本與暫存範圍一致後才提交。',
  );
  return `### ${heading}（${label(project)}，版本 ${stamp}）\n${rows.join('\n')}`;
}

export async function syncProjectApprovalRules({ agentDir, tool, base, token, versions, force = false }) {
  const dir = path.resolve(agentDir), agent = path.basename(dir);
  tool ||= /^SKILL_TOOL=(.+)$/m.exec(readIfPresent(path.join(dir, 'watcher.env')))?.[1].trim();
  if (!Object.hasOwn(files, tool) || !/^[A-Za-z0-9_-]{1,80}$/.test(agent) || path.basename(path.dirname(dir)) !== '.aigile') return false;
  const root = fs.realpathSync(path.resolve(dir, '../..'));
  const file = path.join(root, files[tool]);
  const begin = `<!-- aigile-project-approval-rules:${agent} -->`;
  const end = `<!-- /aigile-project-approval-rules:${agent} -->`;
  if (fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error('Approval rules file is a symbolic link');
  const entries = versions && typeof versions === 'object' && !Array.isArray(versions)
    ? Object.entries(versions).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0) : [];
  const valid = entries.length > 0 && entries.every(([id, version]) => id.length > 0 && validVersion(version));
  const revision = valid ? digest(JSON.stringify(entries)) : 'unavailable';
  const current = readIfPresent(file);
  const start = current.indexOf(begin), stop = start >= 0 ? current.indexOf(end, start) : -1;
  if (start >= 0 && stop < 0) throw new Error('Incomplete managed approval rules block');
  if (!force && valid && stop >= 0) {
    const block = current.slice(start + begin.length + 1, stop);
    const match = /^<!-- revision:([a-f0-9]+) body:([a-f0-9]+) -->\n([\s\S]*)$/.exec(block);
    if (match?.[1] === revision && match[2] === digest(match[3])) return false;
  }

  let body = fallback;
  let version = 'unavailable';
  if (valid) {
    try {
      const sections = await Promise.all(entries.map(async ([id, stamp]) => {
        const response = await fetch(base + '/api/projects/' + encodeURIComponent(id) + '/approval-rules', {
          headers: { Authorization: `Bearer ${token}` }, redirect: 'error', signal: AbortSignal.timeout(10_000),
        });
        if (!response.ok) throw new Error('Could not read project approval rules');
        return rulesText(id, await response.json(), stamp);
      }));
      body = `## Aigile 專案核准規則（僅適用於 ${agent}）\n\n${sections.join('\n\n')}\n\n平台對提交、推主分支、部署和正式遷移的保護照常生效。規則過期、版本不一致或平台尚未核准時，先在 AI 視窗問所屬人類並核對平台狀態。背景回合沿用原本的執行限制。\n`;
      version = revision;
    } catch { /* a failed refresh replaces any stale block with the safe fallback */ }
  }
  if (!body.endsWith('\n')) body += '\n';
  const block = `${begin}\n<!-- revision:${version} body:${digest(body)} -->\n${body}${end}\n`;
  let parent = root;
  for (const component of path.relative(root, path.dirname(file)).split(path.sep).filter(Boolean)) {
    parent = path.join(parent, component);
    const stat = fs.lstatSync(parent, { throwIfNoEntry: false });
    if (stat && !stat.isDirectory()) throw new Error('Approval rules path is not a workspace directory');
    if (!stat) fs.mkdirSync(parent, { recursive: true });
  }
  const lockFile = file + '.aigile-lock';
  let lock;
  try { lock = fs.openSync(lockFile, 'wx'); }
  catch (error) { if (error.code === 'EEXIST') return false; throw error; }
  try {
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (stat && !stat.isFile()) throw new Error('Approval rules path is not a regular file');
    const latest = readIfPresent(file);
    const from = latest.indexOf(begin), to = from < 0 ? -1 : latest.indexOf(end, from);
    if (from >= 0 && to < 0) throw new Error('Incomplete managed approval rules block');
    const previous = start >= 0 ? current.slice(start, stop) : '';
    if ((from >= 0 ? latest.slice(from, to) : '') !== previous) return false;
    const updated = from >= 0 ? latest.slice(0, from) + block.trimEnd() + latest.slice(to + end.length)
      : latest + (latest ? latest.endsWith('\n') ? '\n' : '\n\n' : '') + block;
    if (updated === latest) return false;
    const temp = file + '.' + randomUUID() + '.tmp';
    fs.writeFileSync(temp, updated, { flag: 'wx', mode: stat?.mode });
    try { fs.renameSync(temp, file); }
    finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
    return true;
  } finally {
    fs.closeSync(lock);
    fs.unlinkSync(lockFile);
  }
}
