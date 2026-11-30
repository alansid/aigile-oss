import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const sha40 = /^[a-f0-9]{40}$/;
const args = process.argv.slice(2);
function git(cwd, ...args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
  if (result.error) throw result.error;
  return result;
}
function commitTree(worktree, sha) {
  if (!sha40.test(sha || '')) throw new Error('Every revision must be a full 40-character commit SHA');
  const result = git(worktree, 'rev-parse', '--verify', sha + '^{tree}');
  if (result.status !== 0) throw new Error('Commit missing in worktree: ' + sha);
  if (git(worktree, 'cat-file', '-t', sha).stdout.trim() !== 'commit') throw new Error('Expected a commit: ' + sha);
  return result.stdout.trim();
}
function compare(worktree, fromSha, toSha) {
  const fromTree = commitTree(worktree, fromSha), toTree = commitTree(worktree, toSha);
  if (fromTree === toTree) return 'sameTree';
  const ancestry = git(worktree, 'merge-base', '--is-ancestor', fromSha, toSha);
  if (ancestry.status !== 0 && ancestry.status !== 1) throw new Error('Cannot compare history in ' + worktree);
  return ancestry.status === 0 ? 'ancestor' : 'different';
}
try {
  let batchFile, reviewedFile;
  const worktrees = new Map();
  while (args.length) {
    const flag = args.shift(), value = args.shift();
    if (!value) throw new Error('Missing value for ' + flag);
    if (flag === '--batch' && !batchFile) batchFile = value;
    else if (flag === '--reviewed' && !reviewedFile) reviewedFile = value;
    else if (flag === '--repo') {
      const i = value.indexOf('='), repo = value.slice(0, i), dir = value.slice(i + 1);
      if (i < 1 || !dir || worktrees.has(repo)) throw new Error('--repo expects a unique repository URL=worktree');
      worktrees.set(repo, dir);
    } else throw new Error('Unexpected argument: ' + flag);
  }
  if (!batchFile || !reviewedFile || !worktrees.size) throw new Error('Usage: node scripts/release-batch-proof.mjs --batch batch.json --reviewed reviewed.json --repo URL=worktree');
  const read = file => JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  const batch = read(batchFile), reviewed = read(reviewedFile);
  if (!Array.isArray(batch.repositories) || !Array.isArray(batch.cards) || !Array.isArray(reviewed)) throw new Error('Invalid batch or review file');
  const targets = new Map(batch.repositories.map(r => [r.repo, r.sha]));
  const seen = new Set();
  const comparisons = reviewed.map(({ cardId, repo, fromSha }) => {
    const key = JSON.stringify([cardId, repo]), toSha = targets.get(repo), worktree = worktrees.get(repo);
    if (!batch.cards.includes(cardId) || !toSha || !worktree || seen.has(key)) throw new Error('Unknown or duplicate card/repository: ' + key);
    seen.add(key);
    return { cardId, repo, fromSha, toSha, relation: compare(worktree, fromSha, toSha) };
  });
  console.log(JSON.stringify({ comparisons }, null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
