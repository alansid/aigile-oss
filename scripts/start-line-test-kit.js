import { execFile } from 'node:child_process';

export function parseStartLine(line) {
  const match = /^AIGILE_SETUP_URL='([^']+)' node -e "([^"]+)"$/.exec(line || '');
  if (!match) throw new Error('Invalid startup command');
  return { input: match[1], code: match[2] };
}

export function runStartLine(cwd, line, env = {}, timeout = 180_000) {
  const { input, code } = parseStartLine(line);
  return new Promise(resolve => {
    const child = execFile(process.execPath, ['-e', code], { cwd, timeout, env: { ...process.env, ...env, AIGILE_SETUP_URL: input } },
      (e, out, err) => resolve({ code: e ? (e.code ?? 1) : 0, out: String(out) + String(err) }));
    child.stdin.end();
  });
}
