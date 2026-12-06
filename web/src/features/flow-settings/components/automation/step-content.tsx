// 對話框第四步「送什麼內容」：勾欄位、一行文字或 JSON，附「對方會收到」
import { L } from '../../../../shared/i18n';
import { bodyError, chatText, jsonSize, previewOf, type ConnForm, type FormErrors } from './connection-form';
import { DEF_FIELDS, FIELDS, fieldText } from './labels';
import { FieldError } from './step-where';
import type { FlowConnection, PayloadBody, UsageFlow } from './types';

interface Props {
  form: ConnForm;
  conn: FlowConnection | null;
  flows: UsageFlow[];
  errors: FormErrors;
  /** 只改這一段（不顯示名稱） */
  only: boolean;
  patch: (next: Partial<ConnForm>) => void;
}

export function StepContent({ form: f, conn, flows, errors, only, patch }: Props) {
  const b = f.body;
  const locked = f.chosen ?? conn?.template ?? null;
  const problem = bodyError(f);
  const fields = b.fields ?? [];
  const modes: Array<[PayloadBody['mode'], string]> = [['fields', L('勾欄位', 'Pick fields')]];
  if (f.kind !== 'act') modes.push(['text', L('一行文字', 'One line of text')]);
  modes.push(['json', L('自己寫 JSON', 'Write JSON')]);
  const toggle = (key: string, on: boolean) =>
    patch({ body: { ...b, fields: FIELDS.filter(x => (x === key ? on : fields.includes(x))) } });
  // 兩邊各自留著，切回來不會不見
  const pick = (mode: PayloadBody['mode']) =>
    patch({ body: { ...b, fields: b.fields ?? [...DEF_FIELDS], text: b.text ?? chatText(), mode } });
  return (
    <>
      {locked && !locked.allowBodyEdit ? (
        <p className="muted small">{L('送出內容由範本指定。', 'Content comes from the template.')}</p>
      ) : (
        <>
          <div className="fa-seg" role="radiogroup">
            {modes.map(([mode, name]) => (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={b.mode === mode}
                data-fa-mode={mode}
                onClick={() => pick(mode)}
              >
                {name}
              </button>
            ))}
          </div>
          {b.mode === 'fields' ? (
            <>
              <div className="fa-fields">
                {FIELDS.map(k => (
                  <label key={k} className="chk">
                    <input
                      type="checkbox"
                      data-ffield={k}
                      checked={fields.includes(k)}
                      onChange={e => toggle(k, e.target.checked)}
                    />{' '}
                    {fieldText(k)}
                  </label>
                ))}
              </div>
              <p className="muted small">
                {L(
                  '標題、負責人、誰做的預設不送；卡號一定要的話別拿掉。',
                  'Title, owner and done-by are off by default.',
                )}
              </p>
            </>
          ) : (
            <>
              <label>
                {b.mode === 'json' ? L('JSON 範本', 'JSON template') : L('要送的文字', 'Text to send')}
                {b.mode === 'json' ? (
                  <textarea
                    data-ff="json"
                    rows={5}
                    spellCheck={false}
                    aria-invalid={!!problem}
                    value={f.json}
                    onChange={e => patch({ json: e.target.value })}
                  />
                ) : (
                  <input
                    data-ff="text"
                    spellCheck={false}
                    aria-invalid={!!problem}
                    value={b.text ?? ''}
                    onChange={e => patch({ body: { ...b, text: e.target.value } })}
                  />
                )}
              </label>
              <FieldError text={problem} />
              {b.mode === 'json' && (
                <span className="muted small" data-fa-json-size="">
                  {jsonSize(f.json)} / 8192 B
                </span>
              )}
              <p className="muted small">
                {L('可以用：', 'You can use: ')}
                {FIELDS.map(k => (
                  <span key={k}>
                    <code>{`{{${k}}}`}</code>{' '}
                  </span>
                ))}
              </p>
            </>
          )}
        </>
      )}
      <div className="fa-pv">
        <span className="muted small">
          {L(
            '對方會收到（用 DEMO-1「開發 做完」當例子）',
            'They will receive (example: DEMO-1 "Develop done")',
          )}
        </span>
        <pre data-nt="">{previewOf(f, conn, flows)}</pre>
      </div>
      {!only && (
        <>
          <label>
            {L('名稱（流程裡看到的）', 'Name (shown in the flow)')}
            <input
              data-ff="name"
              maxLength={40}
              value={f.name}
              onChange={e => patch({ name: e.target.value, nameTouched: true })}
            />
          </label>
          <FieldError text={errors.name} />
        </>
      )}
      <FieldError text={errors.save} />
    </>
  );
}
