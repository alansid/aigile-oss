// 單一欄位的小視窗（舊版 promptName）
import { useState } from 'react';
import { t } from '../i18n';
import { Modal } from './modal';

export function PromptModal(props: {
  title: string;
  label: string;
  value: string;
  max: number;
  hint?: string;
  onDone: (value: string | null) => void;
}) {
  const [value, setValue] = useState(props.value);
  const done = () => props.onDone(value.trim());
  return (
    <Modal
      title={props.title}
      size="narrow"
      onClose={() => props.onDone(null)}
      foot={
        <>
          <button className="btn" type="button" onClick={() => props.onDone(null)}>
            {t('取消')}
          </button>
          <button className="btn primary" type="button" data-pn="1" onClick={done}>
            {t('確定')}
          </button>
        </>
      }
    >
      <label className="field">
        <span className="field-label">{props.label}</span>
        <input
          id="pn-input"
          autoFocus
          maxLength={props.max}
          value={value}
          onChange={e => setValue(e.target.value)}
          onFocus={e => e.target.select()}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) done();
          }}
        />
        {props.hint && <span className="field-hint">{props.hint}</span>}
      </label>
    </Modal>
  );
}
