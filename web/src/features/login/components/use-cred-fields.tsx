import { useRef, useState } from 'react';
import { L, t } from '../../../shared/i18n';
import { credErrors, type Cred } from '../logic';
import { PasswordInput } from './password-input';

const FIELDS = [
  { name: 'username', id: 'user', label: '帳號', hint: '4～30 字，英文、數字、. _ -；之後登入用' },
  { name: 'password', id: 'pwd', label: '密碼', hint: '至少 8 碼' },
  { name: 'passwordAgain', id: 'again', label: '再輸入一次密碼', hint: '' },
] as const;
type Field = (typeof FIELDS)[number]['name'];

/** 帳號密碼三欄（自己註冊、邀請、必改密碼共用）：欄位下即時說哪裡不對 */
export function useCredFields(prefix: string) {
  const [values, setValues] = useState<Cred>({ username: '', password: '', passwordAgain: '' });
  const [touched, setTouched] = useState<Partial<Record<Field, boolean>>>({});
  const [server, setServer] = useState<{ field: Field; message: string } | null>(null);
  const inputs = useRef<Partial<Record<Field, HTMLInputElement | null>>>({});
  const errors = credErrors(values, L('空白', 'space'), L('、', ', '));

  function change(name: Field, value: string) {
    setValues(v => ({ ...v, [name]: value }));
    const again = name === 'password' && !!values.passwordAgain;
    setTouched(s => ({ ...s, [name]: true, ...(again && { passwordAgain: true }) }));
    setServer(null);
  }
  const messageOf = (name: Field) => {
    if (server?.field === name) return server.message;
    return touched[name] && errors[name] ? t(errors[name]) : '';
  };

  const fields = FIELDS.map(({ name, id, label, hint }) => {
    const message = messageOf(name);
    const props = {
      id: `${prefix}-${id}`,
      name,
      required: true,
      maxLength: name === 'username' ? 30 : 128,
      value: values[name],
      'aria-describedby': `${prefix}-${id}-hint`,
      'aria-invalid': message ? true : undefined,
      'data-testid': `cred-${name}`,
      onChange: (e: { target: { value: string } }) => change(name, e.target.value),
    };
    const ref = (el: HTMLInputElement | null) => {
      inputs.current[name] = el;
    };
    return (
      <div key={name} style={{ display: 'contents' }}>
        <label>
          {t(label)}
          {name === 'username' ? (
            <input {...props} ref={ref} autoComplete="username" autoCapitalize="none" spellCheck={false} />
          ) : (
            <PasswordInput {...props} inputRef={ref} autoComplete="new-password" />
          )}
        </label>
        <p className={`field-hint cred-hint${message ? ' cred-err' : ''}`} id={`${prefix}-${id}-hint`}>
          {message || (hint && t(hint))}
        </p>
      </div>
    );
  });

  return {
    fields,
    values: { ...values, username: values.username.trim() },
    /** 有錯就標出來並把焦點移過去 */
    check() {
      setTouched({ username: true, password: true, passwordAgain: true });
      const bad = FIELDS.find(f => errors[f.name]);
      if (bad) inputs.current[bad.name]?.focus();
      return !bad;
    },
    /** 伺服器指出是哪一欄就顯示在那一欄 */
    serverError(field: string | undefined, message: string) {
      const found = FIELDS.find(f => f.name === field);
      if (!found) return false;
      setServer({ field: found.name, message });
      inputs.current[found.name]?.focus();
      return true;
    },
  };
}
