import { useSyncExternalStore } from 'react';

let message = '';
let action: ToastAction | undefined;
let timer = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(fn => fn());
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export interface ToastAction {
  label: string;
  run: () => void;
}

function hide() {
  clearTimeout(timer);
  message = '';
  action = undefined;
  emit();
}

/** act：附一顆按鈕（例如復原），按了就收起提示 */
export function toast(text: string, ms = 2400, act?: ToastAction) {
  message = text;
  action = act;
  clearTimeout(timer);
  timer = window.setTimeout(hide, ms);
  emit();
}

export function ToastHost() {
  const text = useSyncExternalStore(subscribe, () => message);
  return (
    <div id="toast" className="toast" role="status" hidden={!text} data-testid="toast">
      {text}
      {text && action && (
        <>
          {' '}
          <button
            type="button"
            className="link toast-undo"
            id="toast-act"
            onClick={() => {
              const run = action?.run;
              hide();
              run?.();
            }}
          >
            {action.label}
          </button>
        </>
      )}
    </div>
  );
}
