import { useState } from 'react';
import { version as appVersion } from '../../../../../package.json';
import { L } from '../../../shared/i18n';
import { Modal } from '../../../shared/ui/modal';
import { toast } from '../../../shared/ui/toast';

interface IssueFeedbackModule {
  buildIssueUrl: (
    repo: string,
    type: 'bug' | 'feature',
    fields: Record<string, string>,
  ) => { href: string; truncated: boolean };
  issueEnvironment: (ua: string, width: number) => { browser?: string; system?: string; width: number };
}

export function IssueFeedbackModal({
  type,
  repo,
  onClose,
}: {
  type: 'bug' | 'feature';
  repo: string;
  onClose: () => void;
}) {
  const bug = type === 'bug';
  const [title, setTitle] = useState('');
  const [field1, setField1] = useState('');
  const [field2, setField2] = useState('');
  const [includeEnv, setIncludeEnv] = useState(true);
  const [acceptedHref, setAcceptedHref] = useState('');
  const [truncatedMsg, setTruncatedMsg] = useState('');

  const envSummary = `${L('版本', 'Version')}: ${appVersion}\n${L('畫面寬度', 'Viewport width')}: ${Math.round(window.innerWidth)} px`;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !field1.trim() || !field2.trim()) return;
    try {
      const url = '/issue-feedback.js';
      const mod = (await import(/* @vite-ignore */ url)) as IssueFeedbackModule;
      const env = mod.issueEnvironment(navigator.userAgent, Math.round(window.innerWidth));
      const extra = [
        ...(bug ? [] : [`${L('版本', 'Version')}: ${appVersion}`]),
        `${L('瀏覽器', 'Browser')}: ${env.browser || L('未知', 'Unknown')}`,
        `${L('作業系統', 'Operating system')}: ${env.system || L('未知', 'Unknown')}`,
        `${L('畫面寬度', 'Viewport width')}: ${env.width} px`,
      ].join('\n');

      const fields: Record<string, string> = {
        title: title.trim(),
        ...(bug
          ? { steps: field1.trim(), expected: field2.trim() }
          : { problem: field1.trim(), idea: field2.trim() }),
      };
      if (includeEnv) {
        if (bug) fields.version = appVersion;
        fields.extra = extra;
      }

      const { href, truncated } = mod.buildIssueUrl(repo, type, fields);
      if (truncated && acceptedHref !== href) {
        setAcceptedHref(href);
        setTruncatedMsg(
          L(
            '內容超過網址長度上限。可以縮短內容，或連同截短的草稿繼續並在 GitHub 補上。',
            'The draft is too long for the link. Shorten it or continue with the shortened draft and add the rest on GitHub.',
          ),
        );
        return;
      }
      window.open(href, '_blank', 'noopener,noreferrer');
      onClose();
    } catch {
      toast(L('回報表單載入失敗，請重試。', 'Could not load the feedback form. Try again.'));
    }
  }

  return (
    <Modal
      onClose={onClose}
      title={bug ? L('回報問題', 'Report a bug') : L('許願', 'Request a feature')}
      size="form"
    >
      <form className="issue-feedback stack" onSubmit={e => void submit(e)}>
        <p className="issue-feedback-warning">
          {L(
            'GitHub issue 可能公開。請先移除機密和個資，再到 GitHub 檢查並送出。',
            'GitHub issues may be public. Remove private information, then review and submit on GitHub.',
          )}
        </p>
        <label>
          {L('標題', 'Title')}
          <input
            required
            maxLength={256}
            value={title}
            onChange={e => {
              setTitle(e.target.value);
              setAcceptedHref('');
              setTruncatedMsg('');
            }}
          />
        </label>
        <label>
          {bug ? L('重現步驟', 'Steps to reproduce') : L('想解決的問題', 'Problem to solve')}
          <textarea
            required
            rows={3}
            value={field1}
            onChange={e => {
              setField1(e.target.value);
              setAcceptedHref('');
              setTruncatedMsg('');
            }}
          />
        </label>
        <label>
          {bug ? L('預期與實際結果', 'Expected and actual results') : L('希望怎麼改', 'Suggested change')}
          <textarea
            required
            rows={3}
            value={field2}
            onChange={e => {
              setField2(e.target.value);
              setAcceptedHref('');
              setTruncatedMsg('');
            }}
          />
        </label>
        <label className="issue-env-toggle">
          <input type="checkbox" checked={includeEnv} onChange={e => setIncludeEnv(e.target.checked)} />
          {L('附上環境資訊', 'Include environment details')}
        </label>
        {includeEnv && <pre className="issue-env-preview">{envSummary}</pre>}
        {truncatedMsg && (
          <p className="issue-feedback-notice" role="status">
            {truncatedMsg}
          </p>
        )}
        <div className="issue-feedback-actions">
          <p className="muted small">
            {L(
              '會開新分頁，需要 GitHub 帳號。在 GitHub 按 Submit 才會送出。',
              'Opens a new tab and requires a GitHub account. Select Submit on GitHub to send it.',
            )}
          </p>
          <button type="submit" className="btn primary">
            {acceptedHref
              ? L('開啟截短的草稿 ↗', 'Open shortened draft ↗')
              : L('在 GitHub 開啟 ↗', 'Open on GitHub ↗')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
