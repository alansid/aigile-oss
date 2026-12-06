// 負責人下拉：人與 AI 分組、打字找；打字找時「全選」只選看得到的
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Participant } from '../../../../shared/api/types';
import { L } from '../../../../shared/i18n';
import { useWork } from '../../work/context';
import { NONE_OWNER } from '../../work/logic';
import { setFilters } from '../../work/store';
import { nameWithCode, roleText, useFilterPeople, useOptionCount } from './filter-options';
import { FilterOption, FilterPopup, PickAll } from './filter-popup';
import { useOwnerName } from './use-chips';
import { SearchInput } from '../../../../shared/ui/search-input';

export function OwnerFilter() {
  const { state } = useWork();
  const ownerName = useOwnerName();
  return (
    <FilterPopup column="owner" title={L('負責人', 'Assignee')} chosen={state.owners.map(ownerName)}>
      <OwnerList />
    </FilterPopup>
  );
}

function OwnerOption({ value, children }: { value: string; children: ReactNode }) {
  const { state } = useWork();
  const count = useOptionCount();
  return (
    <FilterOption
      column="owner"
      value={value}
      checked={state.owners.includes(value)}
      count={count('owner', value)}
      onChange={on => {
        const rest = state.owners.filter(x => x !== value);
        setFilters({ owners: on ? [...rest, value] : rest });
      }}
    >
      {children}
    </FilterOption>
  );
}

function Group({ label, list, all }: { label: string; list: Participant[]; all: Participant[] }) {
  const { project } = useWork();
  if (!list.length) return null;
  return (
    <div className="wf-grp" data-wf-grp>
      <b>{label}</b>
      {list.map(p => {
        const role = p.memberType !== 'human' ? roleText(p, project) : '';
        return (
          <OwnerOption key={p.participantId} value={p.participantId}>
            <span>{nameWithCode(p, all)}</span>
            {role && (
              <>
                {' '}
                <small>
                  <span>{role}</span>
                </small>
              </>
            )}
          </OwnerOption>
        );
      })}
    </div>
  );
}

function OwnerList() {
  const { state, project } = useWork();
  const [find, setFind] = useState('');
  // 每次打開下拉：找的字清掉、游標放進去
  const open = state.wfOpen === 'owner';
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setFind('');
  }
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);
  const people = useFilterPeople();
  const q = find.trim().toLowerCase();
  const text = (p: Participant) =>
    nameWithCode(p, people) + (p.memberType !== 'human' ? ` ${roleText(p, project)}` : '');
  const seen = people.filter(p => !q || text(p).toLowerCase().includes(q));
  const noOwner = L('沒有負責人', 'No assignee');
  const showNone = !q || noOwner.toLowerCase().includes(q);
  const visible = [...seen.map(p => p.participantId), ...(showNone ? [NONE_OWNER] : [])];
  return (
    <>
      <SearchInput
        className="wf-find"
        data-wf-find
        ref={input}
        placeholder={L('找成員…', 'Find a member…')}
        aria-label={L('找成員', 'Find a member')}
        value={find}
        onValue={setFind}
      />
      <div className="wf-list">
        <Group label={L('人', 'People')} list={seen.filter(p => p.memberType === 'human')} all={people} />
        <Group label="AI" list={seen.filter(p => p.memberType !== 'human')} all={people} />
        {showNone && (
          <OwnerOption value={NONE_OWNER}>
            <span>{noOwner}</span>
          </OwnerOption>
        )}
      </div>
      <PickAll
        column="owner"
        onAll={() => setFilters({ owners: [...new Set([...state.owners, ...visible])] })}
        onNone={() => setFilters({ owners: [] })}
      />
    </>
  );
}
