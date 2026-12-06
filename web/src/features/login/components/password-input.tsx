import { useState, type InputHTMLAttributes, type Ref } from 'react';
import { t } from '../../../shared/i18n';

type Props = InputHTMLAttributes<HTMLInputElement> & { inputRef?: Ref<HTMLInputElement> };

export function PasswordInput({ inputRef, ...props }: Props) {
  const [show, setShow] = useState(false);
  return (
    <span className="pwd-wrap">
      <input {...props} ref={inputRef} type={show ? 'text' : 'password'} />
      <button
        type="button"
        className="pwd-eye"
        aria-pressed={show}
        aria-label={t('顯示密碼')}
        onClick={() => setShow(!show)}
      >
        {show ? t('隱藏') : t('顯示')}
      </button>
    </span>
  );
}
