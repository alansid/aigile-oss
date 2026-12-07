import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { runLocalDialog, dialogLanguage } from './local-dialog.js';

// A grant belongs to this site profile, AI, canonical folder, and tool. The
// server can request one but only a successful local dialog can create it.
export async function ensureLocalBinding({ home, base, aiId, aiName = '', agent, folder, tool, generation, confirm = runLocalDialog, stillValid }) {
  if (typeof base !== 'string' || typeof aiId !== 'string' || !/^p_[A-Za-z0-9_-]+$/.test(aiId) ||
      typeof agent !== 'string' || !/^[A-Z0-9]+_[A-Z0-9]+$/.test(agent) ||
      !['codex','claude','antigravity'].includes(tool) || typeof generation !== 'string' || !generation || typeof folder !== 'string' || !path.isAbsolute(folder)) return {ok:false,reason:'invalid_request'};
  let canonical;
  try { canonical = fs.realpathSync(folder); if (!fs.statSync(canonical).isDirectory()) throw new Error(); } catch { return {ok:false,reason:'folder_missing'}; }
  const tuple = [base, aiId, agent, canonical, tool, generation];
  const key = createHash('sha256').update(JSON.stringify(tuple)).digest('hex');
  const file = path.join(home, 'bindings', key + '.json');
  try { const saved = JSON.parse(fs.readFileSync(file, 'utf8')); if (JSON.stringify(saved.tuple) === JSON.stringify(tuple)) return {ok:true,existing:true}; } catch {}
  const displayName = String(aiName).replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 100);
  const subject = displayName ? displayName + ' (' + agent + ')' : agent;
  const prompt = dialogLanguage() === 'en'
    ? `Site: ${base}\nAI: ${subject}\nTool: ${tool}\nFolder: ${canonical}\n\nAllow this AI to start in this folder?`
    : `\u7ad9\u53f0\uff1a${base}\nAI\uff1a${subject}\n\u5de5\u5177\uff1a${tool}\n\u8cc7\u6599\u593e\uff1a${canonical}\n\n\u5141\u8a31\u5728\u9019\u500b\u8cc7\u6599\u593e\u555f\u52d5\u6b64 AI \u55ce\uff1f`;

  if (typeof stillValid !== 'function') return {ok:false,reason:'invalid_request'};
  const answer = await confirm('confirm', prompt);
  if (!answer?.ok) return {ok:false,reason:answer?.reason || 'denied'};
  try { if (!await stillValid()) return {ok:false,reason:'request_expired'}; } catch { return {ok:false,reason:'request_expired'}; }
  try { if (fs.realpathSync(folder) !== canonical || !fs.statSync(canonical).isDirectory()) return {ok:false,reason:'folder_changed'}; }
  catch { return {ok:false,reason:'folder_changed'}; }
  fs.mkdirSync(path.dirname(file), {recursive:true, mode:0o700});
  fs.writeFileSync(file, JSON.stringify({tuple}) + '\n', {mode:0o600});
  return {ok:true,existing:false};
}
