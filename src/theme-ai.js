import crypto from 'node:crypto';

// 只收白名單 CSS 變數，避免 AI 回任意 CSS
export const COLOR_VARS = [
  '--bg', '--surface', '--surface-2', '--border', '--text', '--muted',
  '--primary', '--primary-text', '--human-bg', '--human-text', '--human-border',
  '--mention', '--quote-bg',
  '--sb-bg', '--sb-card', '--sb-line', '--sb-text', '--sb-muted', '--sb-active', '--sb-bar',
];

const DEFAULT_LIGHT = {
  '--bg': '#f5f7fb', '--surface': '#ffffff', '--surface-2': '#f1f4f9', '--border': '#dde3ec',
  '--text': '#111827', '--muted': '#5b6475', '--primary': '#2563eb', '--primary-text': '#ffffff',
  '--human-bg': '#e0f2fe', '--human-text': '#0369a1', '--human-border': '#bae6fd',
  '--mention': '#1d4ed8', '--quote-bg': '#f1ead2',
  '--sb-bg': '#f1f4f9', '--sb-card': '#ffffff', '--sb-line': '#dde3ec', '--sb-text': '#111827',
  '--sb-muted': '#5b6475', '--sb-active': '#e0f2fe', '--sb-bar': '#dde3ec',
};

const DEFAULT_DARK = {
  '--bg': '#0f1420', '--surface': '#171e2c', '--surface-2': '#1f2838', '--border': '#2c3647',
  '--text': '#e8ecf3', '--muted': '#9aa5b8', '--primary': '#4f86f7', '--primary-text': '#0b1020',
  '--human-bg': '#10304a', '--human-text': '#7dd3fc', '--human-border': '#1e4b6e',
  '--mention': '#93b4ff', '--quote-bg': '#2e2a1c',
  '--sb-bg': '#131926', '--sb-card': '#171e2c', '--sb-line': '#2c3647', '--sb-text': '#e8ecf3',
  '--sb-muted': '#9aa5b8', '--sb-active': '#1f2838', '--sb-bar': '#2c3647',
};

const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const SHORT_HEX_RE = /^#[0-9a-fA-F]{3}$/;

export function normalizeHex(v) {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (HEX_RE.test(s)) return s.toLowerCase();
  if (SHORT_HEX_RE.test(s)) {
    return ('#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]).toLowerCase();
  }
  return null;
}

export function normalizeRadius(v) {
  if (typeof v === 'number' && Number.isFinite(v)) {
    const px = Math.min(16, Math.max(6, Math.round(v)));
    return `${px}px`;
  }
  if (typeof v === 'string') {
    const m = v.trim().match(/^(\d{1,2})(?:px)?$/i);
    if (m) {
      const px = Math.min(16, Math.max(6, Number(m[1])));
      return `${px}px`;
    }
  }
  return '12px';
}

function hexToRgb(hex) {
  const n = normalizeHex(hex);
  if (!n) return [0, 0, 0];
  return [parseInt(n.slice(1, 3), 16), parseInt(n.slice(3, 5), 16), parseInt(n.slice(5, 7), 16)];
}

function rgbToHex(r, g, b) {
  const c = n => Math.min(255, Math.max(0, Math.round(n))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

export function relativeLuminance(hex) {
  const [r, g, b] = hexToRgb(hex).map(v => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(hex1, hex2) {
  const l1 = relativeLuminance(hex1);
  const l2 = relativeLuminance(hex2);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

function mixToward(fgHex, targetRgb, t) {
  const [r, g, b] = hexToRgb(fgHex);
  return rgbToHex(r + (targetRgb[0] - r) * t, g + (targetRgb[1] - g) * t, b + (targetRgb[2] - b) * t);
}

function adjustForeground(fgHex, bgHexes, targetRatio = 4.55) {
  const minNow = Math.min(...bgHexes.map(bg => contrastRatio(fgHex, bg)));
  if (minNow >= 4.5) return { hex: fgHex, changed: false };
  // Try both toward white and toward dark, pick whichever reaches >= targetRatio with smallest step
  let best = null;
  for (const target of [[255, 255, 255], [15, 23, 42], [0, 0, 0]]) {
    for (let step = 1; step <= 25; step++) {
      const candidate = mixToward(fgHex, target, step / 25);
      const r = Math.min(...bgHexes.map(bg => contrastRatio(candidate, bg)));
      if (r >= targetRatio) {
        if (!best || step < best.step) best = { hex: candidate, step, ratio: r };
        break;
      }
    }
  }
  if (best) return { hex: best.hex, changed: true };
  // Pick highest achievable if neither reached targetRatio
  const whiteR = Math.min(...bgHexes.map(bg => contrastRatio('#ffffff', bg)));
  const blackR = Math.min(...bgHexes.map(bg => contrastRatio('#000000', bg)));
  const fallback = whiteR >= blackR ? '#ffffff' : '#000000';
  return { hex: fallback, changed: fallback !== fgHex };
}

export function sanitizeTokenMap(raw, defaults) {
  const out = {};
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  for (const key of COLOR_VARS) {
    out[key] = normalizeHex(src[key]) || defaults[key];
  }
  return out;
}

export function evaluateModeContrast(tokens) {
  const pairs = {
    text: Math.min(contrastRatio(tokens['--text'], tokens['--bg']), contrastRatio(tokens['--text'], tokens['--surface'])),
    muted: contrastRatio(tokens['--muted'], tokens['--surface']),
    primary: contrastRatio(tokens['--primary-text'], tokens['--primary']),
    mention: contrastRatio(tokens['--mention'], tokens['--surface']),
  };
  return pairs;
}

export function checkAndAdjustTheme({ light, dark, radius }) {
  const cleanLight = sanitizeTokenMap(light, DEFAULT_LIGHT);
  const cleanDark = sanitizeTokenMap(dark, DEFAULT_DARK);
  const cleanRadius = normalizeRadius(radius);
  const adjustedItems = new Set();

  for (const [modeName, tokens] of [['light', cleanLight], ['dark', cleanDark]]) {
    const t = adjustForeground(tokens['--text'], [tokens['--bg'], tokens['--surface']]);
    if (t.changed) { tokens['--text'] = t.hex; adjustedItems.add(`text:${modeName}`); }
    const m = adjustForeground(tokens['--muted'], [tokens['--surface']]);
    if (m.changed) { tokens['--muted'] = m.hex; adjustedItems.add(`muted:${modeName}`); }
    const p = adjustForeground(tokens['--primary-text'], [tokens['--primary']]);
    if (p.changed) { tokens['--primary-text'] = p.hex; adjustedItems.add(`primary:${modeName}`); }
    const l = adjustForeground(tokens['--mention'], [tokens['--surface']]);
    if (l.changed) { tokens['--mention'] = l.hex; adjustedItems.add(`mention:${modeName}`); }
  }

  const lightC = evaluateModeContrast(cleanLight);
  const darkC = evaluateModeContrast(cleanDark);
  const contrast = {
    text: Number(Math.min(lightC.text, darkC.text).toFixed(2)),
    muted: Number(Math.min(lightC.muted, darkC.muted).toFixed(2)),
    primary: Number(Math.min(lightC.primary, darkC.primary).toFixed(2)),
    mention: Number(Math.min(lightC.mention, darkC.mention).toFixed(2)),
  };
  const passed = Object.values(contrast).every(v => v >= 4.5);
  return {
    light: cleanLight,
    dark: cleanDark,
    radius: cleanRadius,
    contrast,
    adjusted: adjustedItems.size > 0,
    passed,
  };
}

function extractJsonObject(text) {
  if (typeof text !== 'string') return null;
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : text).trim();
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch {
    return null;
  }
}

const SYSTEM_PROMPT = [
  '你是一個介面配色設計師。根據使用者的描述，設計一套同時包含「淺色模式 (light)」與「深色模式 (dark)」的 UI 主題配色，並給它一個簡短有特色的中文名稱（最多 8 個字）和一句描述（最多 36 個字）。',
  '只輸出純 JSON，不要輸出任何額外說明或 markdown。格式如下：',
  '{',
  '  "name": "森林晨霧",',
  '  "description": "柔和鼠尾草綠搭配深森側欄",',
  '  "radius": "12px",',
  '  "light": { "--bg": "#...", "--surface": "#...", "--surface-2": "#...", "--border": "#...", "--text": "#...", "--muted": "#...", "--primary": "#...", "--primary-text": "#...", "--human-bg": "#...", "--human-text": "#...", "--human-border": "#...", "--mention": "#...", "--quote-bg": "#...", "--sb-bg": "#...", "--sb-card": "#...", "--sb-line": "#...", "--sb-text": "#...", "--sb-muted": "#...", "--sb-active": "#...", "--sb-bar": "#..." },',
  '  "dark": { ...同樣 20 個 #rrggbb 鍵... }',
  '}',
  '嚴格要求：',
  '1. 所有顏色必須是 6 位數 #rrggbb 十六進位格式。',
  '2. 淺色與深色兩套都要確保文字對比度 >= 4.5:1：--text 對 --bg/--surface、--muted 對 --surface、--primary-text 對 --primary、--mention 對 --surface。',
  '3. radius 介於 6px 到 16px。',
].join('\n');

export function sanitizeStoredCustomStyles(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw) {
    if (out.length >= 3) break;
    if (!item || typeof item !== 'object') continue;
    const id = typeof item.id === 'string' && /^custom:[a-zA-Z0-9_-]{4,24}$/.test(item.id) ? item.id : null;
    if (!id) continue;
    const name = typeof item.name === 'string' ? item.name.trim().slice(0, 8) : '';
    if (!name) continue;
    const description = typeof item.description === 'string' ? item.description.trim().slice(0, 40) : '';
    const checked = checkAndAdjustTheme({ light: item.light, dark: item.dark, radius: item.radius });
    out.push({ id, name, description, light: checked.light, dark: checked.dark, radius: checked.radius });
  }
  return out;
}

export function registerThemeAi({
  db, route, readJson, cloud, projectsOf, isAdmin, rawPrefs, setJson, prefsOf, onboardOf, ApiError, ModelError,
}) {
  async function findUsableModel(ctx, me) {
    const tried = new Set();
    const candidateProjects = [...projectsOf(me)];
    if (await isAdmin(ctx, me)) {
      const rows = await db.all("SELECT DISTINCT project FROM model_connections WHERE project <> '' ORDER BY project");
      for (const r of rows) candidateProjects.push(r.project);
    }
    for (const pj of candidateProjects) {
      if (!pj || tried.has(pj)) continue;
      tried.add(pj);
      const models = await cloud().usableModels(pj);
      if (models.length) return { project: pj, ...models[0] };
    }
    return null;
  }

  async function themeMeta(ctx, me) {
    const p = await rawPrefs(me);
    const customStyles = sanitizeStoredCustomStyles(p.customStyles);
    const pick = await findUsableModel(ctx, me);
    return { customStyles, aiThemeReady: !!pick };
  }

  route('GET', '/api/me/custom-styles', async ({ ctx, me }) => {
    if (me.kind !== 'human') throw new ApiError(403, 'FORBIDDEN', '只有真人帳號可以使用自訂風格');
    const prefs = await prefsOf(me, ctx);
    return { style: prefs.style, customStyles: prefs.customStyles || [], aiThemeReady: !!prefs.aiThemeReady };
  });

  route('POST', '/api/me/custom-styles/generate', async ({ ctx, me, req }) => {
    if (me.kind !== 'human') throw new ApiError(403, 'FORBIDDEN', '只有真人帳號可以請 AI 設計風格');
    const body = await readJson(req);
    const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
    const refinePrompt = typeof body?.refinePrompt === 'string' ? body.refinePrompt.trim() : '';
    if (!prompt || prompt.length > 200) throw new ApiError(400, 'INVALID', '請輸入 1 到 200 字的風格描述');
    if (refinePrompt.length > 200) throw new ApiError(400, 'INVALID', '補充修改描述最多 200 字');
    const pick = await findUsableModel(ctx, me);
    if (!pick) throw new ApiError(409, 'NO_CLOUD_AI', '站台還沒設定雲端 AI，請找管理員設定。');

    const userMsg = refinePrompt
      ? `原本風格描述：${prompt}\n${body?.previous ? `上一版結果：${JSON.stringify({ name: body.previous.name, light: body.previous.light, dark: body.previous.dark, radius: body.previous.radius }).slice(0, 1500)}\n` : ''}請依這句調整：${refinePrompt}`
      : `風格描述：${prompt}`;

    let out;
    try {
      out = await cloud().complete(pick.project, {
        connectionId: pick.connectionId,
        model: pick.model,
        system: SYSTEM_PROMPT,
        convo: [{ role: 'user', text: userMsg }],
        maxOut: 1400,
      });
    } catch (e) {
      if (e instanceof ModelError && e.kind === 'quota') {
        throw new ApiError(429, 'QUOTA_EXCEEDED', e.message || '雲端 AI 額度已用完，請稍後再試');
      }
      if (e instanceof ModelError) {
        throw new ApiError(502, 'MODEL_ERROR', `雲端 AI 無法產生風格：${e.message}`);
      }
      throw e;
    }

    const parsed = extractJsonObject(out?.text);
    if (!parsed || typeof parsed !== 'object') {
      throw new ApiError(502, 'AI_PARSE_ERROR', 'AI 回傳的配色格式無法解析，請再試一次');
    }

    const name = (typeof parsed.name === 'string' ? parsed.name.trim() : '').slice(0, 8) || prompt.slice(0, 8);
    const description = (typeof parsed.description === 'string' ? parsed.description.trim() : '').slice(0, 40) || prompt.slice(0, 40);
    const checked = checkAndAdjustTheme({ light: parsed.light, dark: parsed.dark, radius: parsed.radius });

    return {
      name,
      description,
      prompt,
      light: checked.light,
      dark: checked.dark,
      radius: checked.radius,
      contrast: checked.contrast,
      adjusted: checked.adjusted,
      passed: checked.passed,
    };
  });

  route('POST', '/api/me/custom-styles', async ({ ctx, me, req }) => {
    if (me.kind !== 'human') throw new ApiError(403, 'FORBIDDEN', '只有真人帳號可以儲存自訂風格');
    const body = await readJson(req);
    const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 8) : '';
    if (!name) throw new ApiError(400, 'INVALID', '請填寫風格名稱（最多 8 字）');
    const description = typeof body?.description === 'string' ? body.description.trim().slice(0, 40) : '';
    const checked = checkAndAdjustTheme({ light: body?.light, dark: body?.dark, radius: body?.radius });
    if (!checked.passed) {
      throw new ApiError(422, 'CONTRAST_FAILED', '文字對比度不足 4.5:1，無法儲存套用');
    }

    const p = await rawPrefs(me);
    const current = sanitizeStoredCustomStyles(p.customStyles);
    if (current.length >= 3) {
      throw new ApiError(409, 'LIMIT_REACHED', '已存 3 套，是上限。刪掉一套才能再請 AI 設計。');
    }

    const item = {
      id: 'custom:' + crypto.randomUUID().replaceAll('-', '').slice(0, 8),
      name,
      description,
      light: checked.light,
      dark: checked.dark,
      radius: checked.radius,
    };
    const nextList = [...current, item];
    await setJson('prefs:' + me.id, { ...p, style: item.id, customStyles: nextList });
    return { item, prefs: await prefsOf(me, ctx), onboard: await onboardOf(me) };
  });

  route('DELETE', '/api/me/custom-styles/:id', async ({ ctx, me, params }) => {
    if (me.kind !== 'human') throw new ApiError(403, 'FORBIDDEN', '只有真人帳號可以刪除自訂風格');
    const p = await rawPrefs(me);
    const current = sanitizeStoredCustomStyles(p.customStyles);
    const nextList = current.filter(s => s.id !== params.id);
    if (nextList.length === current.length) throw new ApiError(404, 'NOT_FOUND', '找不到這套風格');
    const nextStyle = p.style === params.id ? 'a' : (p.style || 'a');
    await setJson('prefs:' + me.id, { ...p, style: nextStyle, customStyles: nextList });
    return { prefs: await prefsOf(me, ctx), onboard: await onboardOf(me) };
  });

  return { themeMeta, sanitizeStoredCustomStyles };
}
