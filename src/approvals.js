// 每人同意紀錄與每卡流程進度
// 同意由伺服器算：所屬／符合資格的人類回覆請示才記；同一人回幾次都只算 1 位；綁動作、程式庫、SHA。AI 不能代人同意。
import { BUILTIN_COMPLETION } from './workflow.js';

const ACTION = { push: 'pushMain', 部署: 'deploy', 正式庫遷移: 'migrate' };
// 請示一動作一行：「請同意 push：<40 碼 SHA>（程式庫名稱）」；程式庫可省略（專案只有一個庫時）
const ASK_RE = /^[ \t]*(?:[-*•][ \t]*)?請同意[ \t]*(push|部署|正式庫遷移)[ \t]*[:：][ \t]*`?([0-9a-f]{40})`?[ \t]*(?:[（(][ \t]*([^）)\n]{1,80}?)[ \t]*[）)])?[ \t]*$/gm;
// 回覆逐行看、整行要完全符合：「同意 push：<40 碼 SHA>（程式庫）」；只有第一行可以帶 [回覆]／代答前綴。引用、否定、SHA 多一碼都不算
const LINE_RE = /^同意[ \t]*(push|部署|正式庫遷移)[ \t]*[:：][ \t]*`?([0-9a-f]{40})`?(?:[ \t]*[（(][ \t]*([^）)\n]{1,80}?)[ \t]*[）)])?[ \t]*$/;
const PREFIX_RE = /^\[回覆\][ \t]*(?:(?:代答|代為暫緩)（[^）\n]{1,30}）[:：]?[ \t]*)?/;
const replyLines = text => { const lines = String(text || '').split(/\r?\n/).map(l => l.trim()); if (lines.length) lines[0] = lines[0].replace(PREFIX_RE, ''); return lines; };
// 真的是打字回「同意照辦」：第一行就是這四個字（後面可以接句號再寫想法）
export const typedOk = text => /^同意照辦(?:$|[。．.，,；;！!\s])/.test(replyLines(text)[0] || '');
const isAsk = text => /^\s*\[需確認\]/.test(text || '');
const SHA_BOUND = new Set(['pushMain', 'deploy', 'migrate']); // 要綁確切版本的動作（執行授權）
const TYPED_OK = 'typedOk'; // approvals 裡的提示列：打字「同意照辦」碰到上線三項（不算同意，target＝那則回覆）
const norm = url => String(url || '').trim().replace(/\/+$/, '').toLowerCase();
const BUILTIN = new Set(BUILTIN_COMPLETION);
const SHA40 = /^[0-9a-f]{40}$/;

// 一則請示要同意的項目：push／部署／遷移各一行；沒有這些行、也不是選項題，寫到 commit／提交就是請同意 commit
export function askItems(text, repos = []) {
  if (!isAsk(text)) return [];
  const out = [], seen = new Set();
  for (const x of String(text).matchAll(ASK_RE)) {
    const label = (x[3] || '').trim();
    const repo = label ? repos.find(r => r.name === label || norm(r.url) === norm(label)) : repos.length === 1 ? repos[0] : null;
    const item = { act: x[1], action: ACTION[x[1]], sha: x[2], repo: repo ? repo.url : '', repoName: repo ? repo.name || repo.url : label };
    const key = item.action + '|' + item.repo + '|' + item.sha;
    if (!seen.has(key)) { seen.add(key); out.push(item); }
  }
  if (!out.length && !/選項[:：]/.test(text) && /commit|提交/i.test(text)) out.push({ act: 'commit', action: 'commit', sha: '', repo: '', repoName: '' });
  return out;
}

// 人類的回覆同意了哪幾項：「同意照辦」＝這則列出的 commit 等沒有版本的項目；「同意 push：SHA（程式庫）」只同意那一行；「同意 commit」同意 commit
// 同意行要對到動作、完整 SHA 與程式庫：寫了程式庫就要是同一個；沒寫只有在這則請示裡這個動作＋SHA 只有一項時才算，多庫分不出來就不入帳
export function repliedItems(replyText, items, repos = []) {
  const all = typedOk(replyText);
  const first = replyLines(replyText)[0] || '';
  const repoOf = label => repos.find(r => r.name === label || norm(r.url) === norm(label))?.url || null;
  const lines = replyLines(replyText).map(l => LINE_RE.exec(l)).filter(Boolean).map(x => ({ action: ACTION[x[1]], sha: x[2], label: (x[3] || '').trim() }));
  const same = (l, i) => l.action === i.action && l.sha === i.sha;
  // 請示這一項要認得出是哪個庫（單庫用預設）；多庫沒寫庫名、寫了認不出的庫都不入帳。專案沒設程式庫時只認沒寫庫名的請示
  const known = i => !!i.repo || (!repos.length && !i.repoName);
  // 寫了庫名就要認得出是專案裡的哪個庫，而且跟這一項同一個；沒寫只有這個動作＋SHA 在請示裡只有一項時才算
  const hit = i => known(i) && lines.some(l => same(l, i) && (l.label
    ? !!repoOf(l.label) && repoOf(l.label) === i.repo
    : items.filter(j => same(l, j)).length === 1));
  // push／部署／遷移是執行授權：只認寫明的同意行（按鈕送的就是），打字的「同意照辦」不算
  return items.filter(i => i.action === 'commit' ? all || /^同意[ \t]*commit(?![a-z])/i.test(first) : SHA_BOUND.has(i.action) ? hit(i) : all || hit(i));
}

export function registerApprovals({ releaseBatches, db, route, peopleMap, projectsOf, roIn, roleNamesIn = p => [p.role_key, p.role].filter(Boolean), memberReady = async () => {}, reposMap, workflowOf, reviewOf, cardSeqByKey, cardKey = c => 'C-' + (c.seq + 100), agentDir = p => `${p.role_key || 'AI'}_${p.code}`, assertWritable, ApiError, invalid, readJson, nowIso, isManager }) {
  const humansOf = (people, project) => [...people.values()].filter(p => p.kind === 'human' && p.status === 'active' && projectsOf(p).includes(project) && !roIn(p, project)).map(p => p.id);
  const repoItems = async project => (await reposMap())[project]?.items || [];
  const nameOf = (people, id) => ({ participantId: id, name: people.get(id)?.name || '?' });

  // 誰的同意算數、要幾位：照設定的流程就看該動作那一步；沒套流程照舊只認發請示的 AI 的所屬人類
  function ruleOf(definition, card, action, author, people, project, exceptions = []) {
    const flow = definition?.mode === 'configured' ? releaseBatches.flowFor(definition, card || {}, exceptions) : null;
    const step = flow?.steps.find(s => s.action === action);
    if (!step) {
      const owner = author?.kind === 'ai' ? author.owner_id : null;
      return { need: 1, eligible: owner ? [owner] : humansOf(people, project), stepId: null };
    }
    const a = step.approval;
    const authors = new Set([card?.owner_id, ...flow.steps.filter(s => s.action === 'develop' && s.assignee.kind === 'person').map(s => s.assignee.id)].filter(Boolean));
    const members = humansOf(people, project); // 每次重算：設定後離開專案、停用或變唯讀的人不算
    const pool = (a.eligibleIds.length ? a.eligibleIds.filter(id => members.includes(id)) : members)
      .filter(id => a.allowAuthor || !authors.has(id));
    return { need: a.required ? a.count : 0, eligible: pool, stepId: step.id, allowAuthor: a.allowAuthor };
  }

  function summary(item, rule, rows, people) {
    // item.any：卡片這一步的同意，掛在這張卡的請示裡同意過這個動作就算（不分哪個 SHA）
    const mine = rows.filter(r => r.action === item.action && (item.any || (r.repo === item.repo && r.target === item.sha)));
    const ids = [...new Set(mine.map(r => r.participant_id))];
    const counted = ids.filter(id => rule.eligible.includes(id));
    const have = counted.length;
    return {
      action: item.action, ...(item.sha ? { sha: item.sha } : {}), ...(item.repo || item.repoName ? { repo: item.repo, repoName: item.repoName } : {}),
      have, need: rule.need, done: have >= rule.need,
      by: counted.map(id => nameOf(people, id)),
      ...(ids.length > counted.length ? { notCounted: ids.filter(id => !counted.includes(id)).map(id => nameOf(people, id)) } : {}),
      missing: have >= rule.need ? [] : rule.eligible.filter(id => !counted.includes(id)).slice(0, 10).map(id => nameOf(people, id)),
    };
  }

  // 一批訊息裡的請示附上 approvals（只算 [需確認]，其他訊息不多查）
  async function forMessages(ctx, rows) {
    const asks = rows.filter(m => isAsk(m.text));
    if (!asks.length) return new Map();
    await memberReady(); // 誰能同意要排除唯讀的人
    const ids = JSON.stringify(asks.map(m => m.id));
    const [recs, links, batches] = await Promise.all([
      db.all('SELECT message_id, action, repo, target, participant_id FROM approvals WHERE message_id IN (SELECT value FROM json_each(?))', ids),
      db.all('SELECT cm.message_id, c.seq, c.type, c.owner_id FROM card_msgs cm JOIN cards c ON c.seq = cm.card_seq WHERE cm.message_id IN (SELECT value FROM json_each(?))', ids),
      releaseBatches.batchRows(asks),
    ]);
    const people = await peopleMap(ctx);
    const cardOf = new Map(links.map(l => [l.message_id, l]));
    const [defs, repos] = await Promise.all([workflowOf([...new Set(asks.map(m => m.project).filter(Boolean))]), reposMap()]); // 程式庫設定整批讀一次
    const seqs = [...new Set(links.filter(l => defs[asks.find(a => a.id === l.message_id)?.project]?.mode === 'configured').map(l => l.seq))];
    const exceptions = new Map(await Promise.all(seqs.map(async seq => [seq, await releaseBatches.except(seq)])));
    const out = new Map();
    for (const m of asks) {
      const items = askItems(m.text, repos[m.project]?.items || []);
      if (!items.length) continue;
      const author = people.get(m.author_id);
      if (author?.kind !== 'ai') continue; // 只算 AI 的請示：人類之間的 [需確認] 不是授權
      const mine = recs.filter(r => r.message_id === m.id);
      // 打字回「同意照辦」但沒寫同意行：上線三項不算，標出是哪則回覆，網頁在那則回覆下提示要按按鈕
      const typed = mine.filter(r => r.action === TYPED_OK).map(r => ({ replyId: r.target, by: nameOf(people, r.participant_id) }));
      const batch = releaseBatches.approvalState(m.text, m.project, batches, items);
      const card = cardOf.get(m.id);
      out.set(m.id, items.map(i => {
        const x = summary(i, ruleOf(defs[m.project], card, i.action, author, people, m.project, exceptions.get(card?.seq)), batch?.valid === false ? [] : mine, people);
        if (batch) {
          x.batch = batch;
          if (!batch.valid) return { ...x, done: false };
        }
        return SHA_BOUND.has(i.action) && !x.done && typed.length ? { ...x, typedOkIgnored: typed } : x;
      }));
    }
    return out;
  }

  // 人類回覆請示：照回覆內容記同意（按鈕送的、自己打的都算）。誰都能回，但只有符合資格的人才算進 have
  async function assertBatchReply(askRow, text) {
    if (!releaseBatches.hasReference(askRow.text) || !replyLines(text).some(line => LINE_RE.test(line))) return;
    const rows = await releaseBatches.batchRows([askRow]);
    const refs = askItems(askRow.text, await repoItems(askRow.project));
    const batch = releaseBatches.approvalState(askRow.text, askRow.project, rows, refs);
    if (batch?.valid === false) throw new ApiError(409, 'BATCH_APPROVAL_VOID', '批次請示已作廢，請等最新版本重新請示');
  }
  async function recordReply(me, reply, askRow) {
    if (me.kind !== 'human' || !askRow || !isAsk(askRow.text) || askRow.author_id === me.id) return;
    const repos = await repoItems(askRow.project);
    const asked = askItems(askRow.text, repos);
    const batch = releaseBatches.approvalState(askRow.text, askRow.project, await releaseBatches.batchRows([askRow]), asked);
    if (batch?.valid === false) return;
    const items = repliedItems(reply.text, asked, repos);
    // 打字「同意照辦」碰到上線三項：不入帳，但記下這則回覆，讓請示與網頁明白顯示「沒算」
    const typed = typedOk(reply.text) && asked.some(i => SHA_BOUND.has(i.action) && !items.includes(i));
    const rows = [...items.map(i => [i.action, i.repo, i.sha]), ...(typed ? [[TYPED_OK, '', reply.messageId]] : [])];
    if (!rows.length) return;
    await db.batch(rows.map(([action, repo, target]) => ['INSERT OR IGNORE INTO approvals (message_id, reply_id, project, action, repo, target, participant_id, at) VALUES (?,?,?,?,?,?,?,?)',
      [askRow.id, reply.messageId, askRow.project || null, action, repo, target, me.id, reply.createdAt]]));
  }

  // 這張卡流程要用的資料一次讀齊（進度顯示與標記步驟共用，判斷才會一致）
  async function loadFlow(c, ctx) {
    await memberReady(); // 唯讀名單、專案角色先載入
    const [definitions, exceptions] = await Promise.all([workflowOf([c.project]), releaseBatches.except(c.seq)]);
    const definition = definitions[c.project];
    const flow = definition?.mode === 'configured' ? releaseBatches.flowFor(definition, c, exceptions) : null;
    if (!flow) return { definition, flow: null, exceptions };
    const needDiff = flow.steps.some(s => BUILTIN.has(s.completion)); // 有內建動作才讀送審比較，其他卡不多讀
    const [people, marks, recs, asks, repos, review, sets, requests] = await Promise.all([
      peopleMap(ctx),
      db.all('SELECT step_id, name, status, revision, reason, sha, by_id, at FROM card_steps WHERE card_seq = ? AND flow_id = ?', c.seq, flow.id),
      db.all('SELECT a.message_id, a.action, a.repo, a.target, a.participant_id FROM approvals a JOIN card_msgs cm ON cm.message_id = a.message_id WHERE cm.card_seq = ?', c.seq),
      db.all("SELECT m.id, m.text FROM card_msgs cm JOIN messages m ON m.id = cm.message_id WHERE cm.card_seq = ? AND m.text LIKE '%[需確認]%' ORDER BY m.seq DESC LIMIT 30", c.seq),
      reposMap(),
      reviewOf(c, ctx).catch(() => null),
      needDiff ? db.all('SELECT round_id, version, manifest FROM review_change_sets WHERE card_seq = ?', c.seq) : [],
      needDiff ? db.all("SELECT DISTINCT message_id, version, actor_id, at FROM card_reviews WHERE card_seq = ? AND ev = 'request' ORDER BY at DESC", c.seq) : [],
    ]);
    const batches = await releaseBatches.batchRows(asks);
    return { definition, flow, people, marks, recs, asks, repos: repos[c.project]?.items || [], review, sets, requests, batches, exceptions };
  }

  // 內建動作「比較已上傳（腳本）」：平台收到這版的比較（aigile-review.mjs 附上的差異；專案沒開上傳 diff 時只有檔名與行數也算）才算完成。
  // 要比的版本：前置步驟（含間接）裡「回報 SHA」標完成時帶的 SHA，取最近的；沒有才用卡上最新一次送審的版本
  function diffUploaded(step, f) {
    const byId = new Map(f.flow.steps.map(s => [s.id, s])), before = new Set();
    const walk = id => { for (const d of byId.get(id)?.dependsOn || []) if (!before.has(d)) { before.add(d); walk(d); } };
    walk(step.id);
    const reported = f.marks.filter(m => before.has(m.step_id) && m.status === 'done' && m.sha && byId.get(m.step_id)?.completion === 'shaReported')
      .sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];
    const latest = f.requests[0];
    const target = reported?.sha || latest?.version || null;
    const reqs = new Map(f.requests.map(r => [r.message_id, r]));
    const sets = f.sets.map(x => {
      let m = {};
      try { m = JSON.parse(x.manifest); } catch {}
      if (m.source !== 'local') return null; // 平台自己從 Git 主機抓的差異不算「腳本上傳」
      const r = reqs.get(x.round_id), files = Array.isArray(m.files) ? m.files : [], repos = Array.isArray(m.repositories) ? m.repositories : [];
      return { roundId: x.round_id, version: x.version, shas: [m.sha, ...repos.map(p => p.sha)].filter(Boolean), at: r?.at || '', by: r?.actor_id,
        repositories: repos.length || 1, files: files.length, added: files.reduce((n, p) => n + (p.added || 0), 0), removed: files.reduce((n, p) => n + (p.removed || 0), 0) };
    }).filter(Boolean).sort((a, b) => String(b.at).localeCompare(String(a.at)));
    const hit = target ? sets.find(x => x.version === target || x.shas.includes(target)) : null;
    const shown = hit || sets[0];
    return { kind: 'diffUploaded', state: hit ? 'done' : sets.length ? 'stale' : 'waiting', target, targetFrom: reported ? 'step' : latest ? 'review' : null,
      ...(reported ? { targetStep: byId.get(reported.step_id)?.name || reported.step_id } : {}),
      ...(shown ? { uploaded: { roundId: shown.roundId, version: shown.version, repositories: shown.repositories, files: shown.files, added: shown.added, removed: shown.removed, at: shown.at, ...(shown.by ? { by: nameOf(f.people, shown.by) } : {}) } } : {}) };
  }
  // AI 照著做就會跑腳本的那一句：平台帶入代號、卡號、要比的版本。步驟名稱等網頁上填的字不放進來，免得變成 AI 會照跑的指令
  function diffInstruction(c, f, d, me) {
    const code = me?.kind === 'ai' ? agentDir(me) : '<你的 AI 代號>';
    const primary = f.repos.find(r => r.primary) || f.repos[0];
    const base = /^[\w./-]{1,100}$/.test(primary?.branch || '') ? primary.branch : 'main';
    // target 可能是兩庫一起送審的指紋（64 碼，只用來比對送審紀錄），不能當 commit SHA 放進指令
    const sha = SHA40.test(d.target || '') ? d.target : '<這個工作樹要送審的 40 碼 commit SHA>';
    const how = SHA40.test(d.target || '') ? '' : d.target
      ? '\n要比的版本 ' + d.target.slice(0, 12) + '… 是兩個程式庫一起送審的指紋，不是 commit SHA：每個 --repo 填各自工作樹要送審的 40 碼 commit SHA（在那個工作樹跑 git rev-parse HEAD）。'
      : '\n還沒有要比的版本：每個 --repo 填各自工作樹要送審的 40 碼 commit SHA（在那個工作樹跑 git rev-parse HEAD）。';
    return `這一步要「送審附比較」：在工作資料夾跑\nnode .aigile/watcher/aigile-review.mjs --agent ${code} --card ${cardKey(c)} --repo <工作樹>=${base}..${sha} --note "改了什麼、怎麼驗證"${how}\n改到第二個程式庫就再加一個 --repo（另一個工作樹）。平台收到這版的比較會自動把這步打勾，不用手動標；不要自己寫 diff。跑失敗就把錯誤訊息貼到群組 [受阻]。`;
  }
  // 這一步的同意：照這一步的規則算。commit 等沒有版本的動作，這張卡的請示裡同意過就算；
  // push／部署／遷移是執行授權，只看這張卡最新一則請這個動作的請示，逐項對程式庫＋確切 SHA，不同 SHA 或舊請示的人數不合算
  function stepApproval(c, f, step) {
    const rule = ruleOf(f.definition, c, step.action, f.people.get(c.owner_id), f.people, c.project, f.exceptions);
    if (!rule.need) return null;
    if (!SHA_BOUND.has(step.action)) return summary({ action: step.action, sha: '', repo: '', any: true }, rule, f.recs, f.people);
    for (const a of f.asks) {
      const items = askItems(a.text, f.repos).filter(i => i.action === step.action);
      if (!items.length) continue;
      const batch = releaseBatches.approvalState(a.text, c.project, f.batches, askItems(a.text, f.repos));
      const rows = batch?.valid === false ? [] : f.recs.filter(r => r.message_id === a.id);
      const per = items.map(i => summary(i, rule, rows, f.people));
      return { ...per[0], messageId: a.id, done: batch?.valid !== false && per.every(p => p.done),
        ...(batch ? { batch } : {}), ...(per.length > 1 ? { items: per } : {}) };
    }
    return { action: step.action, have: 0, need: rule.need, done: false, by: [], missing: rule.eligible.slice(0, 10).map(id => nameOf(f.people, id)), note: '還沒有請示' };
  }

  // 每張卡的流程進度：每一步完成／跳過（記在哪個 revision）、可以做的下一步、誰負責、要不要人同意
  async function cardWorkflow(c, ctx, loaded = null, me = null) {
    const f = loaded || await loadFlow(c, ctx);
    const metadata = await releaseBatches.workflowMetadata(c, ctx, f);
    if (!f.flow) {
      if (f.definition?.mode !== 'configured' && !Object.keys(metadata).length) return null;
      return { flowId: null, note: '這張卡沒套流程，照 AI 自己判斷', ...metadata };
    }
    const { definition, flow, people, marks, review } = f;
    const mark = new Map(marks.map(m => [m.step_id, m]));
    const builtin = new Map(flow.steps.filter(s => s.completion === 'diffUploaded').map(s => [s.id, diffUploaded(s, f)]));
    const auto = s => (s.completion === 'reviewPassed' && review?.state === 'passed' && (!metadata.batch || metadata.batch.reviewChecks.every(c => c.state === 'passed'))) || (s.completion === 'acceptancePassed' && !!c.verified_at) || builtin.get(s.id)?.state === 'done';
    // 負責人顯示名字：指定角色就列專案裡擔任這個角色的成員（找不到人才只給角色）
    const roleNames = id => [...people.values()].filter(p => p.status === 'active' && projectsOf(p).includes(c.project) && !roIn(p, c.project) && roleNamesIn(p, c.project).includes(id)).map(p => p.name); // 人類看專案角色
    const who = a => a.kind === 'person' ? nameOf(people, a.id) : { role: a.id, names: roleNames(a.id) };
    const steps = flow.steps.map(s => {
      const m = mark.get(s.id);
      const status = m ? m.status : auto(s) ? 'done' : 'pending';
      return { stepId: s.id, name: s.name, action: s.action, scope: s.scope, assignee: who(s.assignee), completion: s.completion, status,
        ...(builtin.has(s.id) ? { builtin: builtin.get(s.id) } : {}),
        ...(m ? { revision: m.revision, at: m.at, by: nameOf(people, m.by_id), ...(m.reason ? { reason: m.reason } : {}), ...(m.sha ? { sha: m.sha } : {}) } : {}) };
    });
    const closed = new Set(steps.filter(s => s.status !== 'pending').map(s => s.stepId));
    const next = flow.steps.filter(s => !closed.has(s.id) && s.dependsOn.every(d => closed.has(d))).map(s => {
      const approval = stepApproval(c, f, s);
      const d = builtin.get(s.id);
      return { stepId: s.id, name: s.name, action: s.action, scope: s.scope, assignee: who(s.assignee),
        needsApproval: !!approval, ...(approval ? { approval } : {}), ...(s.scope === 'batch' ? { note: '專案層級批次步驟：由負責人整批處理' } : {}),
        ...(d ? { builtin: d, instruction: diffInstruction(c, f, d, me) } : {}) };
    });
    for (const s of steps) if (next.some(n => n.stepId === s.stepId)) s.status = 'ready';
    // 改流程拿掉的步驟：先前已完成／跳過的紀錄照樣列出，標 removed，不讓「已跳過」整格消失
    const live = new Set(flow.steps.map(s => s.id));
    const removed = marks.filter(m => !live.has(m.step_id)).map(m => ({ stepId: m.step_id, name: m.name || m.step_id, status: m.status, revision: m.revision, at: m.at, by: nameOf(people, m.by_id), ...(m.reason ? { reason: m.reason } : {}), removed: true }));
    return { flowId: flow.id, flowName: flow.name, revision: definition.revision, steps, next, ...metadata, ...(removed.length ? { removed } : {}) };
  }

  // 標記步驟完成或跳過：卡片負責人、該步負責的人或專案負責人。審查／驗收的完成由平台算；設了「沒改畫面／資料庫就跳過」的可以寫原因跳過
  route('POST', '/api/cards/:id/steps', async ({ ctx, me, params, req }) => {
    const body = await readJson(req);
    const seq = await cardSeqByKey(params.id);
    const c = seq ? await db.get('SELECT * FROM cards WHERE seq = ?', seq) : null;
    if (!c || !projectsOf(me).includes(c.project)) throw new ApiError(404, 'NOT_FOUND', '找不到這張卡');
    const loaded = await loadFlow(c, ctx);
    const { definition, flow } = loaded;
    if (!flow) throw new ApiError(409, 'NO_WORKFLOW', '這張卡沒套流程，不用標步驟');
    const step = flow.steps.find(s => s.id === body?.stepId);
    if (!step) throw invalid('stepId 不在這張卡的流程裡；可用的見 GET /api/cards/:id 的 workflow.steps');
    if (!['done', 'skipped'].includes(body.status)) throw invalid('status 只能是 done 或 skipped');
    if (body.status === 'done' && ['reviewPassed', 'acceptancePassed'].includes(step.completion)) throw invalid('這一步由平台依審查／驗收結果判斷，不能手動標完成');
    if (body.status === 'done' && BUILTIN.has(step.completion)) throw invalid('這一步是內建動作，由平台收到腳本結果後自動完成，不能手動標完成');
    // 「回報 SHA」的步驟標完成時可以帶 sha（40 碼），後面「比較已上傳」就比這一版
    const sha = body.sha === undefined || body.sha === null || body.sha === '' ? null : String(body.sha).trim().toLowerCase();
    if (sha && (!SHA40.test(sha) || step.completion !== 'shaReported' || body.status !== 'done')) throw invalid(step.completion !== 'shaReported' || body.status !== 'done' ? 'sha 只能在「回報 SHA」的步驟標完成時帶' : 'sha 要是 40 碼的 commit SHA');
    const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 300) : '';
    if (body.status === 'skipped' && (step.skipWhen === 'never' || !reason)) throw invalid(step.skipWhen === 'never' ? '這一步設定為不能跳過' : '跳過要寫 reason');
    const mine = c.owner_id === me.id || (step.assignee.kind === 'person' ? step.assignee.id === me.id : roleNamesIn(me, c.project).includes(step.assignee.id));
    if (!mine && !await isManager(ctx, me, c.project)) throw new ApiError(403, 'FORBIDDEN', '只有卡片負責人、這一步的負責人或專案負責人能標');
    await assertWritable(me, c.project); // 唯讀成員跟一般卡片寫入一樣擋
    // 門檻：前置步驟都過了才能標；要人同意的步驟，同意人數夠了才能標完成。已標過的可以改（例如跳過改完成）
    const now = await cardWorkflow(c, ctx, loaded);
    const cur = now.steps.find(s => s.stepId === step.id);
    if (cur.status === 'pending') throw new ApiError(409, 'STEP_NOT_READY', `前置步驟還沒完成：${step.dependsOn.filter(d => now.steps.find(s => s.stepId === d)?.status === 'pending').join('、')}`);
    const gate = body.status === 'done' ? stepApproval(c, loaded, step) : null; // 照這一步的規則算，不看畫面的下一步清單（跳過改完成也要過）
    if (gate && !gate.done) throw new ApiError(409, 'APPROVAL_REQUIRED', `這一步要 ${gate.need} 位同意，目前 ${gate.have} 位${gate.missing.length ? '，還差 ' + gate.missing.map(p => p.name).join('、') : ''}`);
    const at = nowIso();
    await db.run('INSERT INTO card_steps (card_seq, flow_id, step_id, name, status, revision, reason, sha, by_id, at) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT (card_seq, flow_id, step_id) DO UPDATE SET name = excluded.name, status = excluded.status, revision = excluded.revision, reason = excluded.reason, sha = excluded.sha, by_id = excluded.by_id, at = excluded.at',
      c.seq, flow.id, step.id, step.name, body.status, definition.revision, reason || null, sha, me.id, at);
    await db.run('INSERT INTO card_log (card_seq, at, by_id, via, text) VALUES (?,?,?,?,?)', c.seq, at, me.id, 'API', `流程「${step.name}」${body.status === 'done' ? '完成' + (sha ? ' ' + sha.slice(0, 7) : '') : '跳過：' + reason}（v${definition.revision}）`);
    return cardWorkflow(c, ctx, null, me);
  });

  return { forMessages, assertBatchReply, recordReply, cardWorkflow };
}
