// 新增／修改連線的表單狀態與檢查（照舊版 flow-automation.js 的 dialog）
import type { ApiError } from '../../../../shared/api/api';
import { L } from '../../../../shared/i18n';
import { DEF_FIELDS, FIELDS, eventName, hostOf, stepName } from './labels';
import type {
  AuthType,
  ConnKind,
  FlowConnection,
  FlowTemplate,
  PayloadBody,
  StepEvent,
  UsageFlow,
} from './types';

export type PresetKey = 'chat' | 'tool' | 'act' | 'custom';

const BAD_HEADERS = [
  'host',
  'content-length',
  'content-type',
  'transfer-encoding',
  'connection',
  'cookie',
  'set-cookie',
  'authorization',
  'proxy-authorization',
  'upgrade',
  'te',
  'trailer',
  'keep-alive',
  'expect',
  'x-aigile-run',
  'x-aigile-signature',
  'x-aigile-timestamp',
];
const URL_CODES = new Set([
  'BAD_URL',
  'NEED_HTTPS',
  'BLOCKED',
  'HOSTED_PRIVATE',
  'SELF_URL',
  'HTTP_CONFIRM',
  'UNREACHABLE_HOST',
]);

export const chatText = () =>
  L('{{card}}「{{step}}」{{event}} {{link}}', '{{card}} "{{step}}" {{event}} {{link}}');

export function presets(): Record<
  PresetKey,
  { kind: ConnKind; name: string; note: string; body: PayloadBody }
> {
  const fields = (): PayloadBody => ({ mode: 'fields', fields: [...DEF_FIELDS] });
  return {
    chat: {
      kind: 'notify',
      name: L('聊天軟體通知', 'Chat notifications'),
      note: 'Slack、Discord', // i18n-ok
      body: { mode: 'text', text: chatText() },
    },
    tool: {
      kind: 'notify',
      name: L('自動化工具', 'Automation tools'),
      note: 'n8n、Zapier、Make', // i18n-ok
      body: fields(),
    },
    act: {
      kind: 'act',
      name: L('請外面的系統做事', 'Ask a system to do work'),
      note: L('CI、部署、測試機', 'CI, deploys, test rigs'),
      body: fields(),
    },
    custom: {
      kind: 'notify',
      name: L('全部自己設定', 'Set up everything'),
      note: L('任何 webhook 或 API', 'Any webhook or API'),
      body: fields(),
    },
  };
}

export interface ConnForm {
  name: string;
  nameTouched: boolean;
  kind: ConnKind;
  url: string;
  method: string;
  auth: { type: AuthType; user: string; header: string; secret: string };
  headers: Array<{ name: string; value: string }>;
  events: StepEvent[];
  subscriptions: string[];
  cardTypes: string[];
  body: PayloadBody;
  json: string;
  chosen: FlowTemplate | null;
  values: Record<string, string>;
}

export function initForm(conn: FlowConnection | null, preset: PresetKey | null): ConnForm {
  const p = preset ? presets()[preset] : null;
  const body: PayloadBody = structuredClone(
    conn?.body ?? p?.body ?? { mode: 'fields', fields: [...DEF_FIELDS] },
  );
  const json = body.mode === 'json' ? (body.text ?? '') : '{"card":"{{card}}","event":"{{event}}"}';
  if (body.mode === 'json') body.text = chatText();
  return {
    name: conn?.name ?? '',
    nameTouched: !!conn,
    kind: conn?.kind ?? p?.kind ?? 'notify',
    url: '',
    method: conn?.method || 'POST',
    auth: {
      type: conn?.auth?.type || 'none',
      user: conn?.auth?.user || '',
      header: conn?.auth?.header || '',
      secret: '',
    },
    headers: (conn?.headers ?? []).map(h => ({ name: h.name, value: '' })),
    events: (conn?.events ?? []).map(e => ({ ...e })),
    subscriptions: [...(conn?.subscriptions ?? [])],
    cardTypes: [...(conn?.cardTypes ?? [])],
    body,
    json,
    chosen: null,
    values: {},
  };
}

export function applyTemplate(f: ConnForm, t: FlowTemplate, conn: FlowConnection | null): ConnForm {
  const body = structuredClone(t.body);
  const json = body.mode === 'json' ? (body.text ?? '') : '{"card":"{{card}}"}';
  if (body.mode === 'json') body.text = chatText();
  return {
    ...f,
    chosen: t,
    values: {},
    kind: t.kind === 'any' ? f.kind : t.kind,
    body,
    json,
    auth: {
      type: t.auth === 'any' ? 'none' : t.auth,
      user: conn?.auth?.user || '',
      header: t.header || conn?.auth?.header || '',
      secret: '',
    },
    url: '',
    name: conn ? f.name : t.name,
    nameTouched: conn ? f.nameTouched : true,
  };
}

export const isSecretSlot = (key: string) => /金鑰|密碼|token|secret|password|key/i.test(key); // i18n-ok
const templateUrl = (f: ConnForm) => f.chosen?.url ?? '';
export const slotsOf = (f: ConnForm) => f.chosen?.slots ?? [];
export const slotUrl = (f: ConnForm) =>
  templateUrl(f).replace(/\{([^{}]+)\}/g, (_, key: string) =>
    f.values[key] ? (isSecretSlot(key) ? '••••' : f.values[key]) : `{${key}}`,
  );

export const hasUrl = (f: ConnForm, conn: FlowConnection | null, upgrading: boolean) =>
  templateUrl(f) ? slotsOf(f).every(k => (f.values[k] ?? '').trim()) : !!f.url || (!!conn && !upgrading);

/** 換了主機：金鑰和其他標頭要重填，舊的不帶過去 */
export function moved(f: ConnForm, conn: FlowConnection | null) {
  const host = hostOf(templateUrl(f) || f.url);
  return !!conn && !!host && host !== conn.host;
}

export const jsonSize = (v: string) => new TextEncoder().encode(v).length;

function distance(a: string, b: string) {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let p = d[0]!;
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const old = d[j]!;
      d[j] = Math.min(d[j]! + 1, d[j - 1]! + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1));
      p = old;
    }
  }
  return d[b.length]!;
}

function textError(text: string) {
  for (const m of text.matchAll(/\{\{\s*([^}\s]*)\s*\}\}/g)) {
    const name = m[1] ?? '';
    if (FIELDS.includes(name)) continue;
    const [near, d] = FIELDS.map(x => [x, distance(x, name)] as const).sort((a, b) => a[1] - b[1])[0]!;
    return (
      L(`沒有 {{${name}}} 這個欄位`, `There is no {{${name}}} field`) +
      (d <= 2 ? L(`，是不是 {{${near}}}？`, `; did you mean {{${near}}}?`) : '')
    );
  }
  return text.trim() ? '' : L('寫一行要送的文字', 'Write the line to send');
}

function templateJson(json: string, values: Record<string, string>): Record<string, unknown> {
  const raw = json.replace(
    /"(?:[^"\\]|\\[\s\S])*"|\{\{\s*([a-z]+)\s*\}\}/g,
    (token: string, bare: string | undefined) => {
      if (bare) return JSON.stringify(values[bare] ?? '');
      return JSON.stringify(
        (JSON.parse(token) as string).replace(/\{\{\s*([a-z]+)\s*\}\}/g, (_, name: string) =>
          String(values[name] ?? ''),
        ),
      );
    },
  );
  const value: unknown = JSON.parse(raw);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('not an object');
  return value as Record<string, unknown>;
}

export function bodyError(f: ConnForm) {
  if (f.body.mode === 'fields') return '';
  if (f.body.mode === 'text') return textError(f.body.text ?? '');
  if (jsonSize(f.json) > 8192) return L('JSON 範本上限 8 KB', 'The JSON template is limited to 8 KB');
  const err = textError(f.json);
  if (err && f.json.trim()) return err;
  try {
    templateJson(f.json, {});
    return '';
  } catch {
    return L(
      '不是合法的 JSON 物件，請檢查括號、引號與逗號',
      'Enter a JSON object and check its braces, quotes and commas',
    );
  }
}

/** 「對方會收到」的例子 */
export function previewOf(f: ConnForm, conn: FlowConnection | null, flows: UsageFlow[]) {
  const sample: Record<string, string> = {
    id: 'run_…',
    type: f.kind === 'act' ? 'api' : 'notify',
    card: 'DEMO-1',
    step: L('開發', 'Develop'),
    event: 'done',
    status: L('進行中', 'In progress'),
    link: `${location.origin}/#card/DEMO-1`,
    at: new Date().toISOString(),
    title: L('（範例）登入頁加上忘記密碼', '(example) Forgot-password link'),
    owner: L('小美', 'Mei'),
    doer: L('小明', 'Ming'),
    message: L('（範例）請確認這張卡。', '(Example) Please check this card.'),
  };
  const first = f.events[0];
  if (first) {
    if (first.step !== '*') sample.step = stepName(flows, first.step, first.flow);
    sample.event = first.ev;
  } else if (f.subscriptions[0])
    Object.assign(sample, { type: 'event', step: '', event: f.subscriptions[0] });
  if (f.body.mode === 'text') {
    const text = (f.body.text ?? '').replace(/\{\{\s*([a-z]+)\s*\}\}/g, (_, k: string) =>
      k === 'event' ? eventName(sample.event!) : String(sample[k] ?? ''),
    );
    const host = (hostOf(f.url) || conn?.host || '').split(':')[0]!;
    return JSON.stringify(/(^|\.)discord(app)?\.com$/i.test(host) ? { content: text } : { text }, null, 2);
  }
  if (f.body.mode === 'json') {
    try {
      return JSON.stringify(templateJson(f.json, sample), null, 2);
    } catch {
      return '';
    }
  }
  const picked = Object.fromEntries((f.body.fields ?? []).map(k => [k, sample[k]]));
  return JSON.stringify({ id: sample.id, type: sample.type, ...picked }, null, 2);
}

/** 欄位名稱 → 紅字；h0、h1… 是第幾個自訂標頭 */
export type FormErrors = Record<string, string>;

/** 欄位底下的紅字：網址和保留標頭先在這裡擋一次 */
export function checkWhere(f: ConnForm, conn: FlowConnection | null, upgrading: boolean): FormErrors {
  const err: FormErrors = {};
  const url = f.url.trim();
  if (f.chosen && !hasUrl(f, conn, upgrading))
    err.url = L('請補齊範本要求的網址欄位。', 'Fill all URL fields required by the template.');
  if (f.chosen && url && !/^https:\/\//i.test(url))
    err.url = L('範本連線的網址要從 https:// 開始。', 'Template connection URLs must start with https://.');
  if (url && !/^https?:\/\//i.test(url))
    err.url = L('網址要從 https:// 開始。', 'The URL must start with https://.');
  const names = [f.auth.type === 'header' ? f.auth.header : '', ...f.headers.map(h => h.name)];
  const bad = names.findIndex(
    n =>
      n && (BAD_HEADERS.includes(n.trim().toLowerCase()) || /^(cf-|x-forwarded-|x-aigile-)/i.test(n.trim())),
  );
  if (bad >= 0) {
    const name = names[bad]!.trim();
    err[bad === 0 ? 'header' : `h${bad - 1}`] = L(
      `「${name}」不能自己加，這個由平台處理。`,
      `"${name}" is managed by the platform.`,
    );
  }
  return err;
}

/** 伺服器回的錯誤放到對應欄位 */
export function serverErrors(error: unknown, f: ConnForm): FormErrors {
  const e = error as ApiError;
  const message = e.message || '';
  const raw = e.raw || message;
  if (e.code && URL_CODES.has(e.code)) {
    if (e.code === 'HOSTED_PRIVATE')
      return {
        url: L(
          '這是內網網址，平台連不到。要接公司內網的系統，請用「電腦上的腳本」。',
          'This is an internal address the platform cannot reach. Use a script on a computer in that network.',
        ),
      };
    return {
      url:
        e.code === 'BAD_URL' ? L('網址要從 https:// 開始。', 'The URL must start with https://.') : message,
    };
  }
  if (/金鑰|密碼/.test(raw)) return { secret: message }; // i18n-ok：認伺服器原文
  if (/帳號/.test(raw)) return { user: message }; // i18n-ok
  const aboutHeader = /標頭/.test(raw); // i18n-ok
  if (aboutHeader) {
    const i = f.headers.findIndex(h => h.name && raw.includes(h.name));
    return { [i >= 0 ? `h${i}` : f.auth.type === 'header' ? 'header' : 'save']: message };
  }
  if (/名稱/.test(raw)) return { name: message }; // i18n-ok
  return { save: message };
}

export function requestBody(f: ConnForm, conn: FlowConnection | null, templateTest?: string) {
  const a = f.auth;
  const out: Record<string, unknown> = { method: f.method, kind: f.kind };
  if (f.url) out.url = f.url.trim();
  if (f.chosen)
    Object.assign(out, {
      templateId: f.chosen.id,
      templateRevision: f.chosen.revision,
      templateValues: f.values,
      ...(templateTest ? { templateTest } : {}),
    });
  const changed =
    !!a.secret ||
    a.type !== conn?.auth?.type ||
    moved(f, conn) ||
    a.user !== (conn?.auth?.user || '') ||
    a.header !== (conn?.auth?.header || '');
  if (a.type === 'none') out.auth = { type: 'none' };
  else if (changed)
    out.auth = {
      type: a.type,
      ...(a.type === 'basic' ? { user: a.user.trim() } : {}),
      ...(a.type === 'header' ? { header: a.header.trim() } : {}),
      ...(a.secret ? { secret: a.secret.trim() } : {}),
    };
  out.headers = f.headers
    .filter(h => h.name.trim())
    .map(h => ({ name: h.name.trim(), ...(h.value ? { value: h.value } : {}) }));
  if (f.kind !== 'act')
    Object.assign(out, { events: f.events, subscriptions: f.subscriptions, cardTypes: f.cardTypes });
  out.body =
    f.body.mode === 'fields'
      ? { mode: 'fields', fields: f.body.fields }
      : { mode: f.body.mode, text: ((f.body.mode === 'json' ? f.json : f.body.text) ?? '').trim() };
  return out;
}

export const dialogName = (f: ConnForm, conn: FlowConnection | null) =>
  (f.name || hostOf(f.url) || conn?.host || '').trim().slice(0, 40);
