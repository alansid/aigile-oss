import { useRef, useState, type CSSProperties } from 'react';
import { api } from '../../../shared/api/api';
import type { CustomStyle } from '../../../shared/api/types';
import { rememberStyle } from '../../../shared/auth/store';
import { L } from '../../../shared/i18n';
import { Modal } from '../../../shared/ui/modal';
import { toast } from '../../../shared/ui/toast';

interface ContrastReport {
  text: number;
  muted: number;
  primary: number;
  mention: number;
}

interface GeneratedDraft {
  name: string;
  description: string;
  prompt: string;
  light: Record<string, string>;
  dark: Record<string, string>;
  radius: string;
  contrast: ContrastReport;
  adjusted: boolean;
  passed: boolean;
}

interface Props {
  onClose: () => void;
  onSaved: (prefs: { style?: string; customStyles?: CustomStyle[]; aiThemeReady?: boolean }) => void;
}

const EXAMPLES = [
  { zh: '森林系淺綠護眼，側欄深綠', en: 'Forest sage light with deep green sidebar' },
  { zh: '深夜海軍藍搭配琥珀重點', en: 'Midnight navy with warm amber accent' },
  { zh: '暖秋奶茶配焦糖按鈕', en: 'Warm autumn milk tea with caramel buttons' },
];

export function AskAiStyleModal({ onClose, onSaved }: Props) {
  const [prompt, setPrompt] = useState('');
  const [refineOpen, setRefineOpen] = useState(false);
  const [refineText, setRefineText] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<GeneratedDraft | null>(null);
  const [name, setName] = useState('');
  const [editingName, setEditingName] = useState(false);
  const [previewMode, setPreviewMode] = useState<'light' | 'dark'>('light');
  const reqSeq = useRef(0);

  async function generate(isRefine = false) {
    const trimmed = prompt.trim();
    const refineTrimmed = isRefine ? refineText.trim() : '';
    if (!trimmed) return;
    if (isRefine && !refineTrimmed) return;
    const seq = ++reqSeq.current;
    setLoading(true);
    setError('');
    try {
      const res = await api<GeneratedDraft>('/api/me/custom-styles/generate', {
        method: 'POST',
        body: {
          prompt: trimmed,
          ...(isRefine ? { refinePrompt: refineTrimmed, previous: draft } : {}),
        },
      });
      if (reqSeq.current !== seq) return;
      setDraft(res);
      setName(res.name.slice(0, 8));
      setEditingName(false);
      if (isRefine) {
        setRefineText('');
        setRefineOpen(false);
      }
    } catch (err) {
      if (reqSeq.current !== seq) return;
      setError((err as Error).message || L('產生失敗，請再試一次', 'Generation failed. Please try again.'));
    } finally {
      if (reqSeq.current === seq) setLoading(false);
    }
  }

  function cancelGenerate() {
    reqSeq.current += 1;
    setLoading(false);
  }

  async function saveAndApply() {
    if (!draft || !draft.passed || saving) return;
    const finalName = name.trim().slice(0, 8) || draft.name.slice(0, 8);
    if (!finalName) return;
    setSaving(true);
    setError('');
    try {
      const res = await api<{
        item: CustomStyle;
        prefs: { style?: string; customStyles?: CustomStyle[]; aiThemeReady?: boolean };
      }>('/api/me/custom-styles', {
        method: 'POST',
        body: {
          name: finalName,
          description: draft.description,
          light: draft.light,
          dark: draft.dark,
          radius: draft.radius,
        },
      });
      rememberStyle(res.item.id, res.prefs.customStyles);
      onSaved(res.prefs);
      toast(L(`已換成「${finalName}」風格`, `Switched to "${finalName}" style`));
      onClose();
    } catch (err) {
      setError((err as Error).message || L('儲存失敗', 'Save failed'));
    } finally {
      setSaving(false);
    }
  }

  const previewTokens = draft ? (previewMode === 'dark' ? draft.dark : draft.light) : null;
  const previewVars = (
    previewTokens ? { ...previewTokens, '--radius': draft?.radius || '12px' } : {}
  ) as CSSProperties;

  const contrastItems = draft
    ? [
        { key: 'text', label: L('一般文字', 'Body text'), ratio: draft.contrast.text },
        { key: 'muted', label: L('次要文字', 'Muted text'), ratio: draft.contrast.muted },
        { key: 'primary', label: L('按鈕文字', 'Button text'), ratio: draft.contrast.primary },
        { key: 'mention', label: L('連結／強調字', 'Accent / link'), ratio: draft.contrast.mention },
      ]
    : [];

  return (
    <Modal
      onClose={onClose}
      className="ai-style-dialog"
      title={L('請 AI 設計風格', 'Ask AI to design a style')}
    >
      <div className="ai-style-body">
        <label className="ai-style-label">
          <span>{L('描述你想要的風格', 'Describe your desired style')}</span>
          <span className="muted small">{prompt.length} / 200</span>
        </label>
        <textarea
          rows={2}
          maxLength={200}
          value={prompt}
          disabled={loading}
          placeholder={L(
            '例如：森林系淺綠護眼、深夜海軍藍、暖秋奶茶…',
            'e.g., Forest sage light, midnight navy, warm milk tea...',
          )}
          onChange={e => setPrompt(e.target.value)}
        />
        <div className="ai-style-pills" aria-label={L('範例風格', 'Example prompts')}>
          {EXAMPLES.map((ex, i) => (
            <button
              key={i}
              type="button"
              className="ghost sm ai-style-pill"
              disabled={loading}
              onClick={() => setPrompt(L(ex.zh, ex.en))}
            >
              {L(ex.zh, ex.en)}
            </button>
          ))}
        </div>

        <div className="ai-style-gen-row">
          <button
            type="button"
            className="btn primary"
            disabled={loading || !prompt.trim()}
            onClick={() => void generate(false)}
          >
            {loading ? L('AI 設計中…', 'AI designing...') : L('產生', 'Generate')}
          </button>
          {loading && (
            <button type="button" className="btn" onClick={cancelGenerate}>
              {L('取消', 'Cancel')}
            </button>
          )}
        </div>

        {error && (
          <div className="ai-style-error" role="alert">
            <span>{error}</span>
            <button
              type="button"
              className="btn small"
              disabled={loading}
              onClick={() => void generate(refineOpen)}
            >
              {L('再試一次', 'Try again')}
            </button>
          </div>
        )}

        {loading && !draft && (
          <div className="ai-style-skeleton" aria-busy="true">
            <div className="ai-style-sk-bar" />
            <div className="ai-style-sk-box" />
          </div>
        )}

        {draft && (
          <div className="ai-style-result">
            <div className="ai-style-result-head">
              <div className="ai-style-name-wrap">
                {editingName ? (
                  <input
                    type="text"
                    maxLength={8}
                    value={name}
                    autoFocus
                    aria-label={L('風格名稱', 'Style name')}
                    onChange={e => setName(e.target.value)}
                    onBlur={() => setEditingName(false)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') setEditingName(false);
                    }}
                  />
                ) : (
                  <>
                    <strong className="ai-style-name">{name || draft.name}</strong>
                    <button
                      type="button"
                      className="btn small"
                      title={L('改名稱', 'Rename')}
                      onClick={() => setEditingName(true)}
                    >
                      ✎
                    </button>
                  </>
                )}
              </div>
              <div className="ai-style-mode-tabs" role="group" aria-label={L('預覽模式', 'Preview mode')}>
                <button
                  type="button"
                  className={previewMode === 'light' ? 'btn small primary' : 'btn small'}
                  aria-pressed={previewMode === 'light'}
                  onClick={() => setPreviewMode('light')}
                >
                  {L('淺色', 'Light')}
                </button>
                <button
                  type="button"
                  className={previewMode === 'dark' ? 'btn small primary' : 'btn small'}
                  aria-pressed={previewMode === 'dark'}
                  onClick={() => setPreviewMode('dark')}
                >
                  {L('深色', 'Dark')}
                </button>
              </div>
            </div>

            <div className="ai-style-preview" style={previewVars}>
              <div className="ai-pv-sb">
                <div className="ai-pv-sb-title">{L('工作區', 'Workspace')}</div>
                <div className="ai-pv-sb-item is-active">{L('設計討論', 'Design')}</div>
                <div className="ai-pv-sb-item">{L('待辦看板', 'Board')}</div>
              </div>
              <div className="ai-pv-main">
                <div className="ai-pv-msg">
                  <div className="ai-pv-msg-who">{L('設計師', 'Designer')}</div>
                  <div>
                    {L('這套配色看來很清爽！', 'This palette looks crisp!')}{' '}
                    <span className="ai-pv-mention">@AI</span>
                  </div>
                </div>
                <div className="ai-pv-msg">
                  <div className="ai-pv-msg-who muted">{L('剛剛', 'Just now')}</div>
                  <div className="muted">
                    {L('文字與按鈕對比度已同步檢查。', 'Contrast checked for text and buttons.')}
                  </div>
                </div>
                <div className="ai-pv-compose">
                  <span className="ai-pv-input muted">{L('輸入訊息…', 'Type a message...')}</span>
                  <span className="ai-pv-send">{L('送出', 'Send')}</span>
                </div>
              </div>
            </div>

            <div className="ai-style-contrast">
              <div className="ai-style-contrast-grid">
                {contrastItems.map(item => (
                  <div key={item.key} className={`ai-c-item ${item.ratio >= 4.5 ? 'is-ok' : 'is-bad'}`}>
                    <span>{item.label}</span>
                    <b>{item.ratio.toFixed(1)}:1</b>
                  </div>
                ))}
              </div>
              {draft.adjusted && draft.passed && (
                <p className="ai-c-note is-info">
                  {L(
                    '已自動微調部分顏色，淺色與深色對比度皆達 4.5:1 以上。',
                    'Adjusted colors automatically so both light and dark modes pass >= 4.5:1.',
                  )}
                </p>
              )}
              {!draft.passed && (
                <p className="ai-c-note is-err">
                  {L(
                    '自動調整後仍有項目未達 4.5:1 對比度，請「再改一下」後再套用。',
                    'Some colors are still below 4.5:1 after adjustment. Please refine before applying.',
                  )}
                </p>
              )}
            </div>

            {refineOpen && (
              <div className="ai-style-refine">
                <input
                  type="text"
                  maxLength={200}
                  value={refineText}
                  disabled={loading}
                  placeholder={L(
                    '想怎麼微調？（例如：主色再深一點、背景偏米白）',
                    'How to refine? (e.g., darker primary, warmer bg)',
                  )}
                  onChange={e => setRefineText(e.target.value)}
                />
                <button
                  type="button"
                  className="btn small primary"
                  disabled={loading || !refineText.trim()}
                  onClick={() => void generate(true)}
                >
                  {L('再產生', 'Regenerate')}
                </button>
              </div>
            )}

            <div className="ai-style-actions">
              <button
                type="button"
                className="btn"
                disabled={loading || saving}
                onClick={() => setRefineOpen(v => !v)}
              >
                {L('再改一下', 'Refine')}
              </button>
              <button
                type="button"
                className="btn primary"
                disabled={loading || saving || !draft.passed}
                onClick={() => void saveAndApply()}
              >
                {saving ? L('儲存中…', 'Saving...') : L('套用並儲存', 'Apply & Save')}
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
