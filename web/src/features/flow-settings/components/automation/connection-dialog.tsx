// 新增／修改連線：四步（想接什麼 → 連到哪裡 → 什麼時候送 → 送什麼內容）；只改一段時只開那一步
import { useState } from 'react';
import { api } from '../../../../shared/api/api';
import { L, t } from '../../../../shared/i18n';
import { confirmDialog } from '../../../../shared/ui/confirm';
import { Modal } from '../../../../shared/ui/modal';
import { toast } from '../../../../shared/ui/toast';
import {
  applyTemplate,
  bodyError,
  checkWhere,
  dialogName,
  hasUrl,
  initForm,
  presets,
  requestBody,
  serverErrors,
  type ConnForm,
  type FormErrors,
  type PresetKey,
} from './connection-form';
import { LinkIcon } from './icons';
import { isHttp, kindText, purposeText } from './labels';
import { StepContent } from './step-content';
import { StepWhen } from './step-when';
import { StepWhere } from './step-where';
import type { FlowAutomationResponse, FlowConnection, FlowTemplate, TestResult, UsageFlow } from './types';

export interface DialogRequest {
  conn?: FlowConnection | null;
  preset?: PresetKey | null;
  only?: 2 | 3 | 4 | null;
  upgrade?: FlowTemplate | null;
}

interface Props extends DialogRequest {
  base: string;
  data: FlowAutomationResponse;
  flows: UsageFlow[];
  onClose: () => void;
  onSaved: (next: FlowAutomationResponse) => void;
  forStep?: { name: string; mode?: 'auto' | 'notify' };
}

export function ConnectionDialog(props: Props) {
  const { conn = null, preset = null, only = null, upgrade = null, base, data, flows } = props;
  const [form, setForm] = useState<ConnForm>(() => {
    const f = initForm(conn, preset);
    return upgrade ? applyTemplate(f, upgrade, conn) : f;
  });
  const [step, setStep] = useState<number>(only ?? (conn || preset || upgrade ? 2 : 1));
  const [kindName, setKindName] = useState(
    upgrade?.name ?? (preset ? presets()[preset].name : conn ? kindText(conn) : ''),
  );
  const [errors, setErrors] = useState<FormErrors>({});
  const [tested, setTested] = useState<TestResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [busy, setBusy] = useState(false);

  function patch(next: Partial<ConnForm>, clear?: string) {
    setForm(f => ({ ...f, ...next }));
    if (upgrade) setTested(null);
    const cleared = (k: string) => (clear === 'headers' ? /^h\d/.test(k) : k === clear);
    if (clear) setErrors(e => Object.fromEntries(Object.entries(e).filter(([k]) => !cleared(k))));
  }

  function check() {
    const found = checkWhere(form, conn, !!upgrade);
    setErrors(found);
    return !Object.keys(found).length;
  }

  async function test() {
    if (!check()) return;
    setTesting(true);
    try {
      const body = { ...requestBody(form, conn, tested?.templateTest), ...(conn ? { connId: conn.id } : {}) };
      setTested(await api<TestResult>(`${base}/test`, { method: 'POST', body }));
    } catch (error) {
      setErrors(serverErrors(error, form));
      setTested({ ok: false, error: (error as Error).message });
    }
    setTesting(false);
  }

  async function save() {
    if (!check()) {
      if (!only) setStep(2);
      return;
    }
    const body = requestBody(form, conn, tested?.templateTest);
    if (!only || only === 4) body.name = dialogName(form, conn);
    if (isHttp(form.url)) {
      const ok = await confirmDialog({
        title: L('用 http 連線？', 'Use http?'),
        message: L(
          '這條沒有加密，金鑰會被看到。能用 https 就用 https。',
          'This is not encrypted; keys can be seen. Use https when you can.',
        ),
        confirmText: L('還是用 http', 'Use http anyway'),
      });
      if (!ok) return;
      body.allowHttp = true;
    }
    if (!conn) body.turnOn = true;
    setBusy(true);
    try {
      const next = await api<FlowAutomationResponse>(
        `${base}/connections${conn ? `/${encodeURIComponent(conn.id)}` : ''}`,
        { method: conn ? 'PUT' : 'POST', body },
      );
      toast(
        conn
          ? L('已儲存', 'Saved')
          : props.forStep?.mode === 'notify'
            ? L(
                '已帶入剛建好的連線，預設「做完」。按存流程才生效。',
                'Added the new connection (default: Done). Save the workflow to apply.',
              )
            : props.forStep
              ? L('已建立連線，請儲存流程以套用綁定', 'Connection created. Save the workflow to apply it.')
              : L('已打開，流程走到勾的地方就會送', 'Turned on; it sends when the flow gets there'),
      );
      props.onSaved(next);
    } catch (error) {
      const found = serverErrors(error, form);
      setErrors(found);
      if (!only && Object.keys(found).some(k => /^(url|secret|user|header|h\d)/.test(k))) setStep(2);
      setBusy(false);
    }
  }

  const onlyTitle = {
    2: L('連到哪裡', 'Where'),
    3: form.kind === 'act' ? L('哪一步用它', 'Used by') : L('什麼時候送', 'Sends when'),
    4: L('送什麼內容', 'Content'),
  };
  const title = !conn
    ? `${L('新增連線', 'Add connection')}${kindName ? ` · ${kindName}` : ''}`
    : `${only ? onlyTitle[only] : L('修改連線', 'Edit connection')} · ${conn.name}`;
  const noSave = busy || (step === 4 && !!bodyError(form)) || (!!upgrade && !tested?.templateTest);
  const urlReady = hasUrl(form, conn, !!upgrade);

  function back() {
    if (step === 2) {
      setForm(f => ({ ...f, chosen: null }));
      setKindName('');
    }
    setStep(step - 1);
  }

  const cancel = (
    <button className="btn" type="button" data-close="" onClick={props.onClose}>
      {t('取消')}
    </button>
  );
  const saveButton = (label: string) => (
    <button
      className="btn primary"
      type="button"
      data-fa-go="save"
      disabled={noSave}
      onClick={() => void save()}
    >
      {label}
    </button>
  );
  const foot = (
    <div className="fa-dfoot" data-fa-dfoot="">
      {only ? (
        <>
          {cancel}
          {saveButton(upgrade ? L('換新版', 'Upgrade') : L('儲存', 'Save'))}
        </>
      ) : (
        <>
          {step > (conn || preset ? 2 : 1) ? (
            <button className="btn" type="button" data-fa-go="back" onClick={back}>
              {L('上一步', 'Back')}
            </button>
          ) : (
            cancel
          )}
          {step === 1 ? null : step < 4 ? (
            <button
              className="btn primary"
              type="button"
              data-fa-go="next"
              disabled={step === 2 && !urlReady}
              onClick={() => {
                if (step === 2 && !check()) return;
                setStep(step + 1);
              }}
            >
              {step === 2 && !tested ? L('先不測，下一步', 'Skip the test, next') : L('下一步', 'Next')}
            </button>
          ) : (
            saveButton(
              conn
                ? L('儲存', 'Save')
                : props.forStep?.mode === 'notify'
                  ? L('建立並帶入', 'Create and use')
                  : L('完成並打開', 'Finish and turn on'),
            )
          )}
        </>
      )}
    </div>
  );

  return (
    <Modal title={title} size="form" onClose={props.onClose} foot={foot}>
      <div className="fa-dlg" data-fa-dlg="">
        {props.forStep?.mode === 'notify' && !conn && (
          <p className="muted small" data-fa-forstep-notify="">
            {L(
              `為「${props.forStep.name}」新增。建好後會回到這一步，自動帶入。`,
              `Created for "${props.forStep.name}". When saved, you come back to this step with it filled in.`,
            )}
          </p>
        )}
        {!only && (
          <>
            <div className="fa-steps" aria-hidden="true">
              {[1, 2, 3, 4].map(i => (
                <span key={i} className={i <= step ? 'on' : ''} />
              ))}
            </div>
            <p className="muted small">
              {L(`第 ${step} 步，共 4 步`, `Step ${step} of 4`)}
              {kindName && ` · ${kindName}`}
            </p>
          </>
        )}
        {step === 1 ? (
          <Choose
            templates={(data.templates ?? []).filter(tpl =>
              !props.forStep
                ? true
                : props.forStep.mode === 'notify'
                  ? tpl.kind !== 'act'
                  : tpl.kind !== 'notify',
            )}
            onPick={tpl => {
              const forcedKind = props.forStep?.mode === 'notify' ? 'notify' : props.forStep ? 'act' : null;
              setForm(f => applyTemplate(forcedKind ? { ...f, kind: forcedKind } : f, tpl, conn));
              setKindName(tpl.name);
              setTested(null);
              setErrors({});
              setStep(2);
            }}
          />
        ) : step === 2 ? (
          <StepWhere
            form={form}
            conn={conn}
            upgrade={upgrade}
            errors={errors}
            tested={tested}
            testing={testing}
            canTest={urlReady}
            patch={patch}
            onTest={() => void test()}
          />
        ) : step === 3 && props.forStep ? (
          <p>
            {L('目前的步驟', 'Current step')} · <b>{props.forStep.name}</b>
          </p>
        ) : step === 3 ? (
          <StepWhen
            form={form}
            conn={conn}
            flows={flows}
            projectEvents={Object.keys(data.projectEvents ?? {})}
            cardTypes={data.cardTypes ?? []}
            patch={patch}
          />
        ) : (
          <StepContent form={form} conn={conn} flows={flows} errors={errors} only={!!only} patch={patch} />
        )}
      </div>
    </Modal>
  );
}

function Choose({ templates, onPick }: { templates: FlowTemplate[]; onPick: (t: FlowTemplate) => void }) {
  return (
    <>
      <p>{L('選一個連線範本', 'Choose a connection template')}</p>
      {[['project', 'platform'], ['builtin']].map(scopes => {
        const list = templates.filter(x => scopes.includes(x.scope));
        if (!list.length) return null;
        return (
          <div key={scopes[0]}>
            <h4>
              {scopes.length === 1
                ? L('內建', 'Built in')
                : L('專案與平台範本', 'Project and platform templates')}
            </h4>
            <div className="fa-presets">
              {list.map(x => (
                <button
                  key={x.id}
                  type="button"
                  className="fa-preset"
                  data-fa-template={x.id}
                  onClick={() => onPick(x)}
                >
                  <span className="fa-ic">
                    <LinkIcon />
                  </span>
                  <b data-nt="">{x.name}</b>
                  <span className="muted small">{purposeText(x.kind)}</span>
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </>
  );
}
