// 電腦上的腳本：只看不能新增，附登記指令
import { useState } from 'react';
import { L } from '../../../../shared/i18n';
import { copyText } from '../../../../shared/ui/copy';
import { toast } from '../../../../shared/ui/toast';
import { PcIcon } from './icons';
import { fmtTime } from './labels';
import type { FlowScript } from './types';

export function ScriptsTab({ project, scripts }: { project: string; scripts: FlowScript[] }) {
  const [open, setOpen] = useState(!scripts.length);
  const pj = /\s/.test(project) ? `"${project}"` : project;
  const name = L('全套測試', 'full-test');
  const cmd = `npx aigile-cli script add ${name} --project ${pj} --site ${location.origin} node scripts/run-all.js`;
  return (
    <>
      <p className="muted small">
        {L(
          '腳本只能由電腦的主人在那台電腦登記，網頁不能新增，指令也不會傳上來。',
          'Scripts can only be registered on the computer by its owner. Commands never leave that computer.',
        )}
      </p>
      {scripts.length ? (
        <ul className="fa-list ro">
          {scripts.map(s => (
            <li key={s.id} className="fa-row">
              <div className="fa-main">
                <span className="fa-ic">
                  <PcIcon />
                </span>
                <div>
                  <b data-nt="">{s.name}</b>
                  <div className="muted small" data-nt="">
                    {`${s.launcherName ?? ''} (${s.ownerName ?? ''})`}
                  </div>
                </div>
              </div>
              <div className={`fa-st ${s.online ? 'ok' : 'off'}`}>
                <span>{s.online ? L('在線', 'Online') : L('離線', 'Offline')}</span>
                {!s.online && !!s.lastSeenAt && (
                  <span className="muted small">{L('最後 ', 'last ') + fmtTime(s.lastSeenAt)}</span>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="fa-empty">
          {L(
            '還沒有腳本。請電腦的主人在那台電腦登記。',
            'No scripts yet. Ask the computer owner to register one there.',
          )}
        </p>
      )}
      <details className="fa-how" open={open} onToggle={e => setOpen(e.currentTarget.open)}>
        <summary>{L('怎麼登記', 'How to register')}</summary>
        <p>
          {L(
            '那台電腦要先用啟動器跟這個站台配對。主人自己開終端機，到要跑的資料夾，照這樣打（名稱、程式換成自己的）：',
            'Pair that computer with this site first. The owner opens a terminal in the folder and runs (change the name and program):',
          )}
        </p>
        <div className="fa-cmd">
          <code data-nt="">{cmd}</code>
          <button
            type="button"
            className="btn small"
            onClick={() => void copyText(cmd).then(ok => ok && toast(L('已複製', 'Copied')))}
          >
            {L('複製', 'Copy')}
          </button>
        </div>
        <p className="muted small">
          {L(
            '跑的是資料夾裡當下的程式：能改那個資料夾的人或 AI，等於能決定跑什麼。',
            'It runs whatever is in that folder at the time: anyone who can edit the folder decides what runs.',
          )}
        </p>
      </details>
    </>
  );
}
