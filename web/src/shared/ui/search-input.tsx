// 搜尋框（舊版全站 type="search" 的 IME 守門）：注音、拼音還在選字時只更新框裡的字，選完才送出去篩
// 有的輸入法組字中送的 input 沒標 isComposing，所以另外記 compositionstart／end
import { useRef, useState, type InputHTMLAttributes, type Ref } from 'react';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'> & {
  value: string;
  onValue: (value: string) => void;
  ref?: Ref<HTMLInputElement>;
};

export function SearchInput({ value, onValue, ...rest }: Props) {
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  const composing = useRef(false);
  // 外面改了值（清除篩選）：框跟著換
  if (seen !== value) {
    setSeen(value);
    setDraft(value);
  }
  return (
    <input
      {...rest}
      type="search"
      value={draft}
      onCompositionStart={() => {
        composing.current = true;
      }}
      onCompositionEnd={e => {
        composing.current = false;
        onValue(e.currentTarget.value);
      }}
      onChange={e => {
        setDraft(e.target.value);
        const native = e.nativeEvent as InputEvent;
        if (composing.current || native.isComposing || native.inputType === 'insertCompositionText') return;
        onValue(e.target.value);
      }}
    />
  );
}
