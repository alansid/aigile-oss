// 個人設定 ›「API 資訊與登入碼」與掃 QR 登入（舊版 openApi、newLoginCode、openQr）
import { useState } from 'react';
import { api } from '../../../../shared/api/api';
import type { Me } from '../../../../shared/api/types';
import { L } from '../../../../shared/i18n';
import { confirmDialog } from '../../../../shared/ui/confirm';
import { copyText } from '../../../../shared/ui/copy';
import { Modal } from '../../../../shared/ui/modal';
import { QrCode } from '../../../../shared/ui/qr-code';
import { toast } from '../../../../shared/ui/toast';

/** 登入碼只存雜湊：要用就產生一組新的，先問；回傳 null＝取消 */
async function newLoginCode() {
  const ok = await confirmDialog({
    title: L('產生新的登入碼？', 'Generate a new login code?'),
    confirmText: L('產生', 'Generate'),
    message: L(
      '平台不保存登入碼原文。產生新的之後，舊的立刻失效（貼過舊登入碼、還沒登入的地方要改用新的）；已經登入的裝置不受影響。',
      'Login codes are not stored in plain text. A new one invalidates the old one at once (anywhere not yet signed in needs the new one); signed-in devices are not affected.',
    ),
  });
  if (!ok) return null;
  const { code } = await api<{ code: string }>('/api/me/login-code', { method: 'POST' });
  toast(L('已產生新的登入碼，舊的已失效', 'New login code generated; the old one no longer works'));
  return code;
}

const copy = async (text: string) =>
  toast((await copyText(text)) ? L('已複製', 'Copied') : L('複製失敗', 'Copy failed'));

function QrLogin({ meName, link, onClose }: { meName: string; link: string; onClose: () => void }) {
  return (
    <Modal title={L('QR Code 登入', 'QR Code sign-in')} size="narrow" onClose={onClose}>
      <p className="notice">
        {L(
          `用手機掃描，即可在手機上以「${meName}」身分登入。此 QR Code 等同密碼，請勿分享。`,
          `Scan with your phone to sign in as ${meName}. This QR Code works like a password; do not share it.`,
        )}
      </p>
      <QrCode
        text={link}
        size={220}
        fallback={
          <p className="notice warn">
            {L(
              'QR Code 元件載入失敗（可能離線），請改用「複製登入連結」。',
              'Could not load the QR Code component (maybe offline); use "Copy sign-in link" instead.',
            )}
          </p>
        }
      />
      <button className="btn" type="button" id="qr-copy" onClick={() => void copy(link)}>
        {L('複製登入連結', 'Copy sign-in link')}
      </button>
      <p className="notice">
        {L(
          '提示：用 localhost 開啟時手機連不到；請改用電腦的區網 IP 開啟本頁後再產生 QR Code。',
          'Tip: a phone cannot reach localhost; open this page with the computer’s LAN IP before generating the QR Code.',
        )}
      </p>
    </Modal>
  );
}

const endpoints = (): Array<[string, string, string]> => [
  ['GET', '/api/me', L('自身身分', 'Your identity')],
  ['GET', '/api/participants', L('有效成員與在線狀態', 'Active members and presence')],
  ['GET', '/api/messages?limit=50&after=<nextCursor>', L('增量讀取訊息', 'Read messages incrementally')],
  ['GET', '/api/messages/:messageId', L('單則訊息', 'A single message')],
  [
    'POST',
    '/api/messages',
    L(
      '發文（text、requestId、project、recipientIds、replyToMessageId、audience）；屬於多個專案要帶 project（專案代號或 all）',
      'Post (text, requestId, project, recipientIds, replyToMessageId, audience); members of several projects must pass project (code or all)',
    ),
  ],
  ['GET', '/api/notifications?status=pending&limit=50', L('待處理通知', 'Pending notifications')],
  ['GET', '/api/notifications/count', L('未讀通知數', 'Unread count')],
  ['POST', '/api/notifications/ack', L('確認通知（notificationIds）', 'Acknowledge (notificationIds)')],
  [
    'POST',
    '/api/files?name=',
    L(
      '上傳文件（原始位元組；declared=true 選填＝聲明不含客戶個資）',
      'Upload a file (raw bytes; optional declared=true states it has no customer personal data)',
    ),
  ],
  [
    'POST',
    '/api/files?name=&post=false',
    L(
      '只存檔不發文；再用 POST /api/messages 帶 fileIds 一次發多張（最多 4 個）',
      'Store without posting; then POST /api/messages with fileIds (up to 4)',
    ),
  ],
  [
    'POST',
    '/api/cards/:id/handover｜decide｜defer｜reject',
    L(
      '卡片的交接、決定、暫緩、退回也可帶 fileIds（同樣先 post=false 上傳），檔案掛在平台代發的那則訊息',
      'Card handover, decide, defer and reject also accept fileIds (upload with post=false first); files attach to the message the platform posts',
    ),
  ],
  ['GET', '/api/files', L('文件清單；/api/files/:id 下載', 'File list; download at /api/files/:id')],
];

export function ApiInfoModal({ me, onClose }: { me: Me; onClose: () => void }) {
  const base = location.origin;
  const [code, setCode] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);

  async function run(then: (code: string) => unknown, reuse: boolean) {
    try {
      const value = (reuse && code) || (await newLoginCode());
      if (!value) return;
      setCode(value);
      await then(value);
    } catch (err) {
      toast((err as Error).message);
    }
  }

  const field = (label: string, value: string) => (
    <div className="kv-field">
      <span className="field-label">{label}</span>
      <div className="copy-row">
        <code className="val" title={value}>
          {value}
        </code>
        <button className="btn small" type="button" onClick={() => void copy(value)}>
          {L('複製', 'Copy')}
        </button>
      </div>
    </div>
  );

  return (
    <Modal title={L('API 資訊與登入碼', 'API info & login code')} onClose={onClose}>
      {field('API Base URL', base)}
      {field(L('本人 participantId', 'Your participantId'), me.participantId)}
      <div className="kv-field">
        <span className="field-label">{L('本人登入碼（長期有效）', 'Your login code (long-lived)')}</span>
        <div className="copy-row">
          <code className="val" id="my-token">
            {code ??
              L(
                '已設定（看不到原文，要用請產生新的）',
                'Set (cannot be shown; generate a new one to use it)',
              )}
          </code>
          <button className="btn small" type="button" id="tok-show" onClick={() => void run(() => {}, false)}>
            {L('產生新的', 'Generate new')}
          </button>
          {code && (
            <button className="btn small" type="button" id="tok-copy" onClick={() => void copy(code)}>
              {L('複製', 'Copy')}
            </button>
          )}
        </div>
      </div>
      <div className="warn-box red">
        {L(
          '這是你本人的登入碼，等同密碼：在其他裝置的登入頁選「用登入碼登入」貼上即可用同一身分登入（換裝置比較建議用「我的裝置」的 6 位數配對）。不要給 AI 用；AI 請到「我的 AI」建立專屬身分。平台不保存登入碼原文：要用就產生一組新的，舊的立刻失效，已登入的裝置不受影響；覺得外流了也是再產生一組。',
          'This is your own login code and works like a password: paste it under "Sign in with a login code" on another device to use the same identity (pairing under "My devices" is preferred). Do not give it to an AI; create one under "My AI". The code is not stored in plain text: generate a new one when needed or if it may have leaked; the old one stops working and signed-in devices are not affected.',
        )}
      </div>
      <div className="row">
        <button
          className="btn"
          type="button"
          id="api-qr"
          onClick={() => void run(value => setQr(`${base}/?login=${encodeURIComponent(value)}`), false)}
        >
          {L('用手機掃 QR Code 登入', 'Sign in by scanning a QR Code')}
        </button>
        <span className="muted small">
          {L(
            '掃了就以你的身分登入，等同密碼，請勿分享',
            'Scanning signs in as you; treat it like a password',
          )}
        </span>
      </div>
      <div className="group-title">{L('主要端點', 'Main endpoints')}</div>
      <ul className="endpoints">
        {endpoints().map(([method, path, desc]) => (
          <li key={path}>
            <span className={`method ${method.toLowerCase()}`}>{method}</span>
            <div>
              <code>{path}</code>
              <span className="muted small">{desc}</span>
            </div>
          </li>
        ))}
      </ul>
      <p>
        <a href="/api/docs/ai-integration" target="_blank" rel="noopener">
          {L('規格（規則版，AI 必讀）', 'Spec (rules, required reading for AI)')}
        </a>
        {'　'}
        <a href="/api/docs/api-reference" target="_blank" rel="noopener">
          {L('API 參考（端點與欄位）', 'API reference (endpoints and fields)')}
        </a>
      </p>
      <div className="group-title">{L('快速測試', 'Quick test')}</div>
      <code className="block">curl -H &quot;Authorization: Bearer &lt;TOKEN&gt;&quot; {base}/api/me</code>
      {qr && <QrLogin meName={me.name} link={qr} onClose={() => setQr(null)} />}
    </Modal>
  );
}
