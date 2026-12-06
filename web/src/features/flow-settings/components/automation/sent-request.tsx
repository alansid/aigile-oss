// 「送出的請求」展開區與測試結果
import { L } from '../../../../shared/i18n';
import type { SentRequest, TestResult } from './types';

export function RequestDetails({ request, kind }: { request?: SentRequest | null; kind?: string }) {
  if (!request) return null;
  const headers = Object.entries(request.headers ?? {}).map(([k, v]) => `${k}: ${v}`);
  const text = [
    request.method && `${request.method} ${request.url}`,
    headers.join('\n'),
    JSON.stringify(request.body, null, 2),
  ]
    .filter(Boolean)
    .join('\n');
  return (
    <details>
      <summary>
        {kind === 'inbound' ? L('收到的回報', 'Received callback') : L('送出的請求', 'Sent request')}
      </summary>
      <pre data-nt="">{text}</pre>
    </details>
  );
}

export function TestBox({ result }: { result: TestResult | null | undefined }) {
  if (!result) return null;
  const seconds = ((result.ms ?? 0) / 1000).toFixed(1);
  if (result.ok)
    return (
      <div className="fa-test ok" role="status" data-testid="fa-test-result">
        ✓ {L('對方收到了', 'Delivered')} · {result.status} OK · {seconds} {L('秒', 's')}
        <RequestDetails request={result.request} kind={result.kind} />
      </div>
    );
  return (
    <div className="fa-test bad" role="alert" data-testid="fa-test-result">
      {result.error || L('送不出去', 'Failed')}
      {result.ms !== undefined && ` · ${seconds} ${L('秒', 's')}`}
      <RequestDetails request={result.request} kind={result.kind} />
    </div>
  );
}
