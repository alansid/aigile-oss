const fields = ['card', 'step', 'event', 'status', 'link', 'at'];
const defaults = { scope: 'builtin', revision: 1, kind: 'any', auth: 'none', allowBodyEdit: false, body: { mode: 'fields', fields } };
const line = '{{card}}「{{step}}」{{event}} {{link}}';

export const BUILTIN_CONNECTION_TEMPLATES = [
  { ...defaults, id: 'slack', name: 'Slack', kind: 'notify', url: 'https://hooks.slack.com/services/{工作區}/{應用程式}/{金鑰}', body: { mode: 'text', text: line } },
  { ...defaults, id: 'discord', name: 'Discord', kind: 'notify', url: 'https://discord.com/api/webhooks/{Webhook編號}/{金鑰}', body: { mode: 'text', text: line } },
  { ...defaults, id: 'teams', name: 'Teams', kind: 'notify', url: '', body: { mode: 'json', text: JSON.stringify({ type: 'message', attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', content: { type: 'AdaptiveCard', version: '1.2', body: [{ type: 'TextBlock', text: line, wrap: true }] } }] }) } },
  { ...defaults, id: 'n8n', name: 'n8n', url: '', auth: 'header' },
  { ...defaults, id: 'webhook', name: '通用 webhook', url: '', auth: 'any', allowBodyEdit: true },
];

const SLOT = /\{([\p{L}\p{N}_-]{1,24})\}/gu;

export const templateSlots = url => [...new Set([...url.matchAll(SLOT)].map(m => m[1]))];

export function expandTemplateUrl(url, values) {
  return url.replace(SLOT, (_, key) => {
    const value = typeof values?.[key] === 'string' && Object.hasOwn(values, key) ? values[key].trim() : '';
    // Encode interpolation as one path segment or query value and reject dot segments.
    if (!value || value.length > 500 || value === '.' || value === '..') throw new Error(`請填寫 ${key}（1～500 字）`);
    return encodeURIComponent(value);
  });
}

export function readTemplateUrl(input, checkUrl, invalid) {
  if (typeof input !== 'string' || input.length > 1000) throw invalid('網址格式最多 1000 字');
  const url = input.trim();
  const prefix = /^https:\/\/([^/?#]+)(.*)$/i.exec(url);
  if (!prefix || /[{}]/.test(prefix[1]) || /[\\#]/.test(url)) throw invalid('網址格式要用 https://，主機固定，不可有片段');
  const outside = url.replace(SLOT, 'sample');
  if (/[{}]/.test(outside) || templateSlots(url).length > 12) throw invalid('填寫格請用 {名稱}，最多 12 個');
  const query = prefix[2].split('?').slice(1).join('?');
  for (const part of query.split('&')) {
    const [key, ...parts] = part.split('=');
    if (/[{}]/.test(key)) throw invalid('網址填寫格只能放在路徑或查詢值');
    const value = parts.join('=');
    if (/(?:token|secret|password|api[_-]?key|sig(?:nature)?)$/i.test(key) && value && !templateSlots(value).length) {
      throw invalid('網址中的金鑰或簽章請用填寫格');
    }
  }
  const checked = checkUrl(outside);
  if (!checked.ok) throw invalid(checked.error);
  return { url, host: checked.host };
}
