// 技能詳情的檔案區：全文、跟上一版的差異；技能包另列會執行的腳本（舊版 skFileHtml、skPackFilesHtml）
import { useState } from 'react';
import { L, t } from '../i18n';
import { diffLines, isScript } from './skill-files';
import { purposeOf, runs } from './skill-read';
import type { SkillDetail, SkillFile } from './skill-types';

type Previous = SkillDetail['previous'];

function FileView({ file, previous }: { file: SkillFile; previous?: Previous }) {
  const old = previous?.files.find(o => o.path === file.path);
  const changed = !!old && old.text !== file.text;
  const diff = changed ? diffLines(old.text, file.text) : null;
  const script = isScript(file.path);
  const kb = (new TextEncoder().encode(file.text).length / 1024).toFixed(1);
  return (
    <details className="sk-file" open={script && (!previous || !old || changed)}>
      <summary>
        <span className="sk-fn">
          <code>{file.path}</code>
          {script && <span className="pill-tag purple">{t('腳本')}</span>}{' '}
          {previous &&
            (!old ? (
              <span className="pill-tag green">{t('新增')}</span>
            ) : changed ? (
              <span className="pill-tag yellow">{t('有改')}</span>
            ) : (
              <span className="pill-tag grey">{t('沒變')}</span>
            ))}
        </span>
        <span className="muted small">
          {kb} KB · {t('看全文')}
        </span>
      </summary>
      <pre className="sk-pre">
        {diff
          ? diff.map(([kind, line], i) => (
              <span key={i} className={`sk-${kind === '+' ? 'add' : kind === '-' ? 'del' : 'same'}`}>
                {`${kind} ${line}\n`}
              </span>
            ))
          : file.text}
      </pre>
    </details>
  );
}

function Gone({ skill }: { skill: SkillDetail }) {
  const gone = skill.previous?.files.filter(o => !skill.files.some(f => f.path === o.path)) ?? [];
  return gone.map(o => (
    <p key={o.path} className="small">
      <code>{o.path}</code> <span className="pill-tag red">{t('刪除')}</span>
    </p>
  ));
}

const compared = (skill: SkillDetail) =>
  skill.previous
    ? L(`（跟 v${skill.previous.version} 比較）`, ` (compared with v${skill.previous.version})`)
    : '';

/** 技能包：數量摘要、會執行的腳本、其他檔打開才畫（幾百個檔不一次塞進畫面） */
function PackFiles({ skill }: { skill: SkillDetail }) {
  const [opened, setOpened] = useState(false);
  const run = skill.files.filter(f => runs(f.path));
  const others = skill.files.filter(f => !runs(f.path));
  const skills = skill.pack?.skills ?? 0;
  const agents = skill.pack?.agents ?? 0;
  const testData = Math.max(0, (skill.scripts ?? 0) - run.length);
  return (
    <>
      <div className="sk-sec">
        <b className="sk-h">{t('技能包內容')}</b>
        <p className="small">
          {L(
            `技能 ${skills} 個${agents ? `、agent ${agents} 個` : ''} · 文字 ${skill.files.length} 個檔 · 會執行的腳本 ${run.length} 個 · 測試資料 ${testData} 個（不會執行）`,
            `${skills} skills${agents ? `, ${agents} agents` : ''} · ${skill.files.length} text files · ${run.length} scripts that run · ${testData} test data files (not run)`,
          )}
        </p>
      </div>
      <div className="sk-sec">
        <b className="sk-h">
          {t('會執行的腳本')}
          {compared(skill)}
        </b>
        {run.map(f => (
          <div key={f.path} className="sk-run">
            <span className="muted small">{purposeOf(f.text) || t('（檔案開頭沒有說明）')}</span>
            <FileView file={f} previous={skill.previous} />
          </div>
        ))}
        {!run.length && <p className="muted small">{t('沒有')}</p>}
      </div>
      <div className="sk-sec">
        <details
          className="ui-fold sk-more-files"
          data-sk-lazy
          onToggle={e => e.currentTarget.open && setOpened(true)}
        >
          <summary>
            {L(
              `其他 ${others.length} 個檔（說明、測試資料）`,
              `${others.length} other files (docs, test data)`,
            )}
          </summary>
          <div className="sk-lazy">
            {opened && others.map(f => <FileView key={f.path} file={f} previous={skill.previous} />)}
          </div>
        </details>
        <Gone skill={skill} />
      </div>
    </>
  );
}

export function SkillFiles({ skill }: { skill: SkillDetail }) {
  if (skill.kind === 'pack') return <PackFiles skill={skill} />;
  return (
    <div className="sk-sec">
      <b className="sk-h">
        {t('檔案')}
        <span>{compared(skill)}</span>
      </b>
      {skill.files.map(f => (
        <FileView key={f.path} file={f} previous={skill.previous} />
      ))}
      <Gone skill={skill} />
    </div>
  );
}
