// 訊息頁篩選鈕與單排 48px 篩選窄列
import { L } from '../../../shared/i18n';
import { Select, type SelectOption } from '../../../shared/ui/select';
import { MSG_TAGS } from '../logic';

export interface MsgTimeRange {
  time: string;
  dateFrom: string;
  dateTo: string;
}

export function MsgFilterButton({
  open,
  activeCount,
  onToggle,
}: {
  open: boolean;
  activeCount: number;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className={`tb-filter-btn${activeCount ? ' active' : open ? ' open' : ''}`}
      aria-expanded={open}
      aria-controls="msg-flt-drawer"
      onClick={onToggle}
    >
      {L('篩選', 'Filter')}{' '}
      {activeCount > 0 && (
        <>
          <span className="tb-flt-badge">{activeCount}</span>{' '}
        </>
      )}
      {open ? '▴' : '▾'}
    </button>
  );
}

export function MsgFilterDrawer({
  open,
  member,
  memberOptions,
  onMemberChange,
  tag,
  onTagChange,
  range,
  hasTimeFilter,
  onRangeChange,
  slim,
  onViewModeChange,
  aiVisible,
  onAiVisibleChange,
  activeFilterCount,
  onClearFilters,
  onClose,
}: {
  open: boolean;
  member: string;
  memberOptions: SelectOption[];
  onMemberChange: (v: string) => void;
  tag: string;
  onTagChange: (v: string) => void;
  range: MsgTimeRange;
  hasTimeFilter: boolean;
  onRangeChange: (next: MsgTimeRange) => void;
  slim: boolean;
  onViewModeChange: (mode: 'slim' | 'full') => void;
  aiVisible: boolean;
  onAiVisibleChange: (visible: boolean) => void;
  activeFilterCount: number;
  onClearFilters: () => void;
  onClose: () => void;
}) {
  return (
    <div id="msg-flt-drawer" className="flt-drawer msg-flt-drawer" hidden={!open}>
      <Select
        className={`msg-flt-sel${member ? ' on' : ''}`}
        prefix={L('成員', 'Member')}
        label={L('\u6210\u54e1\u7be9\u9078', 'Filter by member')}
        value={member}
        options={[{ value: '', label: L('\u6240\u6709\u6210\u54e1', 'All members') }, ...memberOptions]}
        member
        testId="message-member-filter"
        onChange={onMemberChange}
      />

      <Select
        className={`msg-flt-sel${tag ? ' on' : ''}`}
        prefix={L('類型', 'Type')}
        label={L('類型篩選', 'Filter by tag')}
        value={tag}
        options={MSG_TAGS.map(([k, , en]) => ({
          value: k,
          label: k ? L(k, en) : L('全部類型', 'All types'),
          keep: true,
        }))}
        onChange={onTagChange}
      />

      <Select
        className={`msg-flt-sel${hasTimeFilter ? ' on' : ''}`}
        prefix={L('時間', 'Time')}
        label={L('時間', 'Time')}
        value={range.time}
        options={[
          { value: '', label: L('不限時間', 'Any time'), keep: true },
          { value: 'today', label: L('今天', 'Today'), keep: true },
          { value: '3d', label: L('最近 3 天', 'Last 3 days'), keep: true },
          { value: '7d', label: L('最近 7 天', 'Last 7 days'), keep: true },
          { value: 'custom', label: L('自訂日期', 'Custom range'), keep: true },
        ]}
        onChange={time => onRangeChange({ ...range, time })}
      />
      {range.time === 'custom' && (
        <span className="msg-flt-dates">
          <input
            type="datetime-local"
            className="msg-flt-date"
            data-flt-m-from
            aria-label={L('開始時間', 'Start time')}
            value={range.dateFrom}
            onChange={e => onRangeChange({ ...range, dateFrom: e.target.value })}
          />
          <span className="muted" aria-hidden="true">
            –
          </span>
          <input
            type="datetime-local"
            className="msg-flt-date"
            data-flt-m-to
            aria-label={L('結束時間', 'End time')}
            value={range.dateTo}
            onChange={e => onRangeChange({ ...range, dateTo: e.target.value })}
          />
        </span>
      )}

      <span className="flt-div" aria-hidden="true" />
      <div className="flt-row-opts">
        <div className="seg-scope flt-seg" role="group" aria-label={L('顯示', 'View')}>
          <button
            type="button"
            data-msg-view="slim"
            aria-pressed={slim}
            onClick={() => onViewModeChange('slim')}
          >
            {L('精簡', 'Compact')}
          </button>
          <button
            type="button"
            data-msg-view="full"
            aria-pressed={!slim}
            onClick={() => onViewModeChange('full')}
          >
            {L('完整', 'Full')}
          </button>
        </div>
        <label className="chk flt-chk">
          <input type="checkbox" checked={aiVisible} onChange={e => onAiVisibleChange(e.target.checked)} />{' '}
          <span>{L('AI 現況', 'AI status')}</span>
        </label>
      </div>
      {activeFilterCount > 0 && (
        <button type="button" className="link small msg-flt-clear" data-flt-clear onClick={onClearFilters}>
          {L('清除篩選', 'Clear filters')}
        </button>
      )}
      <div className="flt-actions">
        <button type="button" className="flt-hide-btn" data-flt-hide onClick={onClose}>
          {L('收起 ▴', 'Hide ▴')}
        </button>
      </div>
    </div>
  );
}
