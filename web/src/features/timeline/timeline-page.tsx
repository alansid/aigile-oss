import { useEffect, useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../shared/api/api';
import { useProjects } from '../../shared/api/queries';
import { store } from '../../shared/auth/store';
import { L, lang } from '../../shared/i18n';
import { statusName } from '../board/work/context';
import { DatePicker } from '../../shared/ui/date-picker';
import { toast } from '../../shared/ui/toast';
import {
  closed,
  day,
  hour,
  layoutReleases,
  localDay,
  rangeTicks,
  timeline,
  type Card,
  type Scale,
  type SortOrder,
} from './model';
import './timeline.css';

const labelWidth = 350;
const tailWidth = 158;
const dateHeight = 46;
const releaseRowHeight = 16;
const rowHeight = 36;
const colors: Record<string, string> = {
  進行中: '#377cf3',
  待確認: '#f59e0b',
  受阻: '#ef4444',
  已完成: '#9ad9b4',
  已封存: '#9ad9b4',
  waiting: '#137c3d',
};
const fill = (status: string) => colors[status] ?? '#c7d0dd';
const label = (status: string) =>
  status === 'waiting' ? L('等上版', 'Awaiting release') : statusName(status);
const formatDate = (at: number, time = false) =>
  new Intl.DateTimeFormat(lang() === 'en' ? 'en' : 'zh-TW', {
    month: 'numeric',
    day: 'numeric',
    ...(time ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : {}),
  }).format(at);
const duration = (ms: number) => {
  const minutes = Math.max(0, Math.floor(ms / 60000));
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (days) return L(`${days} 天 ${hours % 24} 時`, `${days}d ${hours % 24}h`);
  return hours ? L(`${hours} 小時`, `${hours}h`) : L(`${minutes} 分`, `${minutes}m`);
};
const fieldDate = (at: number) => {
  const d = new Date(at);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-');
};
const trimLabel = (value: string, max: number) => {
  const chars = [...value];
  return chars.length > max ? `${chars.slice(0, max).join('')}…` : value;
};
const legend = ['進行中', '待確認', '受阻', '待處理', '已完成', 'waiting'];

function png(svg: SVGSVGElement, title: string, from: number, to: number, now: number) {
  const ns = 'http://www.w3.org/2000/svg';
  const outer = document.createElementNS(ns, 'svg');
  const width = svg.width.baseVal.value,
    height = svg.height.baseVal.value;
  outer.setAttribute('width', String(width));
  outer.setAttribute('height', String(height + 106));
  outer.setAttribute('font-family', 'system-ui, sans-serif');
  outer.setAttribute('fill', '#172338');
  const bg = document.createElementNS(ns, 'rect');
  bg.setAttribute('width', '100%');
  bg.setAttribute('height', '100%');
  bg.setAttribute('fill', 'white');
  outer.append(bg);
  const addText = (x: number, y: number, message: string, size: number, color = '#172338') => {
    const node = document.createElementNS(ns, 'text');
    node.setAttribute('x', String(x));
    node.setAttribute('y', String(y));
    node.setAttribute('font-size', String(size));
    node.setAttribute('fill', color);
    node.textContent = message;
    outer.append(node);
  };
  addText(16, 25, title, 20);
  addText(16, 46, `${formatDate(from)} – ${formatDate(to - 1)}`, 13);
  legend.forEach((status, i) => addText(16 + i * 115, 68, `■ ${label(status)}`, 12, fill(status)));
  const chart = svg.cloneNode(true) as SVGSVGElement;
  chart.setAttribute('y', '78');
  chart.querySelectorAll('[data-timeline-label]').forEach(node => node.removeAttribute('transform'));
  chart.querySelector('[data-timeline-clip]')?.setAttribute('x', String(labelWidth));
  outer.append(chart);
  addText(16, height + 97, `Aigile · ${formatDate(now, true)}`, 12);
  const url = URL.createObjectURL(
    new Blob([new XMLSerializer().serializeToString(outer)], { type: 'image/svg+xml;charset=utf-8' }),
  );
  const picture = new Image();
  picture.onload = () => {
    URL.revokeObjectURL(url);
    const canvas = document.createElement('canvas');
    const ratio = Math.min(
      1,
      8192 / Math.max(width, height + 106),
      Math.sqrt(28_000_000 / (width * (height + 106))),
    );
    canvas.width = Math.ceil(width * ratio);
    canvas.height = Math.ceil((height + 106) * ratio);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(blob => {
      if (!blob) return toast(L('無法匯出時程', 'Could not export the timeline'));
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `${title}-${fieldDate(from)}-${fieldDate(to - 1)}.png`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    }, 'image/png');
  };
  picture.onerror = () => {
    URL.revokeObjectURL(url);
    toast(L('無法匯出時程', 'Could not export the timeline'));
  };
  picture.src = url;
}

interface Props {
  project: string;
  meId: string;
  openCard: (id: string) => void;
  projectControl?: React.ReactNode;
}

export function TimelinePage({ project, meId, openCard, projectControl }: Props) {
  const name = useProjects().data?.items.find(item => item.id === project)?.name || project;
  const [now] = useState(Date.now);
  const [range, setRange] = useState(() => ({ from: localDay(now, -13), to: localDay(now, 1) }));
  const [preset, setPreset] = useState(14);
  const [scale, setScale] = useState<Scale>('day');
  const [pan, setPan] = useState(0);
  const [parent, setParent] = useState('');
  const [parentSearch, setParentSearch] = useState('');
  const [parentsOnly, setParentsOnly] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const sortKey = `aigile-timeline-sort:${meId}`;
  const [sort, setSort] = useState<SortOrder>(() => (store.get(sortKey) === 'oldest' ? 'oldest' : 'newest'));
  const storageKey = `aigile-timeline-folded:${project}`;
  const [folded, setFolded] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(store.get(storageKey) || '{}') || {};
    } catch {
      return {};
    }
  });
  const chart = useRef<SVGSVGElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const id = useId();
  const query = useQuery({
    queryKey: ['project-timeline', project, range.from, range.to],
    queryFn: () =>
      api<{ items: Card[] }>(
        `/api/projects/${encodeURIComponent(project)}/timeline?from=${new Date(range.from).toISOString()}&to=${new Date(range.to).toISOString()}`,
      ),
  });
  const { rows, parents, releases } = timeline(
    query.data?.items ?? [],
    now,
    range.from,
    range.to,
    parent,
    parentsOnly,
    folded,
    showArchived,
    sort,
  );
  const ticks = rangeTicks(range.from, range.to, scale);
  const density = scale === 'hour' ? 28 / hour : scale === 'day' ? 96 / day : 20 / day;
  const width = Math.max(510, Math.round((range.to - range.from) * density));
  const pos = (at: number) => labelWidth + ((at - range.from) / (range.to - range.from)) * width;
  const releaseLabels = layoutReleases(releases, pos, labelWidth, labelWidth + width + tailWidth);
  const releaseLanes = Math.max(2, ...releaseLabels.map(label => label.lane + 1));
  const headerHeight = dateHeight + releaseLanes * releaseRowHeight;
  const height = headerHeight + Math.max(rows.length, 1) * rowHeight;
  const within = (at: number) => at >= range.from && at < range.to;
  const todayX = pos(now);
  useEffect(() => {
    if (scroll.current && todayX > labelWidth && todayX < labelWidth + width) {
      scroll.current.scrollLeft = Math.max(0, todayX - scroll.current.clientWidth + tailWidth);
    }
  }, [todayX, width, query.isSuccess]);
  const chooseDays = (days: number) => {
    setPreset(days);
    setRange({ from: localDay(now, 1 - days), to: localDay(now, 1) });
  };
  const chooseParent = (card: Card | undefined) => {
    setParent(card?.id ?? '');
    if (!card) return;
    const start = Date.parse(card.createdAt);
    const end = closed(card) && card.doneAt ? Date.parse(card.doneAt) : now;
    setRange({ from: localDay(start), to: localDay(end, 1) });
    setPreset(0);
    setScale(end - start <= 2 * day ? 'hour' : end - start <= 16 * day ? 'day' : 'week');
  };
  const setDates = (from: string, to: string) => {
    const start = Date.parse(`${from}T00:00:00`);
    const end = Date.parse(`${to || from}T00:00:00`);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return;
    const next = { from: Math.min(start, end), to: localDay(Math.max(start, end), 1) };
    if (next.from >= next.to || next.to - next.from > 366 * day) {
      toast(L('請選擇一年內的有效日期範圍', 'Choose a valid range of at most one year'));
      return;
    }
    setRange(next);
  };
  return (
    <section className="timeline-page" data-testid="timeline-page">
      <h1>{L('時程', 'Timeline')}</h1>
      <div className="timeline-controls">
        {projectControl}
        <div className="timeline-group">
          {[14, 30, 0].map(days => (
            <button
              type="button"
              key={days}
              aria-pressed={preset === days}
              onClick={() => (days ? chooseDays(days) : setPreset(0))}
            >
              {days === 14
                ? L('近 2 週', 'Last 2 weeks')
                : days === 30
                  ? L('近 1 個月', 'Last month')
                  : L('自訂…', 'Custom…')}
            </button>
          ))}
        </div>
        {preset === 0 && (
          <DatePicker
            mode="range"
            maxDate="today"
            presets="none"
            from={fieldDate(range.from)}
            to={fieldDate(range.to - 1)}
            ariaLabel={L('日期範圍', 'Date range')}
            onRangeChange={setDates}
          />
        )}
        <details className="timeline-parent">
          <summary>
            {L('母卡', 'Parent')} · {parents.find(card => card.id === parent)?.title ?? L('全部', 'All')}
          </summary>
          <div>
            <input
              aria-label={L('搜尋母卡', 'Search parent cards')}
              value={parentSearch}
              onChange={e => setParentSearch(e.target.value)}
            />
            <button
              type="button"
              onClick={e => {
                chooseParent(undefined);
                e.currentTarget.closest('details')?.removeAttribute('open');
              }}
            >
              {L('全部卡片', 'All cards')}
            </button>
            {parents
              .filter(card =>
                `${card.id} ${card.title}`.toLowerCase().includes(parentSearch.trim().toLowerCase()),
              )
              .map(card => (
                <button
                  type="button"
                  key={card.id}
                  onClick={e => {
                    chooseParent(card);
                    e.currentTarget.closest('details')?.removeAttribute('open');
                  }}
                >
                  {card.id} · {card.title}
                </button>
              ))}
          </div>
        </details>
        <label className="timeline-check">
          <input type="checkbox" checked={parentsOnly} onChange={e => setParentsOnly(e.target.checked)} />
          {L('只看母卡', 'Parents only')}
        </label>
        <label className="timeline-check">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={e => {
              const show = e.target.checked;
              setShowArchived(show);
              if (!show && query.data?.items.find(card => card.id === parent)?.status === '已封存') {
                chooseParent(undefined);
              }
            }}
          />
          {L('顯示封存', 'Show archived')}
        </label>
        <select
          aria-label={L('排序', 'Sort')}
          value={sort}
          onChange={e => {
            const next = e.target.value === 'oldest' ? 'oldest' : 'newest';
            setSort(next);
            store.set(sortKey, next);
          }}
        >
          <option value="newest">{L('新的在上', 'Newest first')}</option>
          <option value="oldest">{L('舊的在上', 'Oldest first')}</option>
        </select>
        <div className="timeline-group">
          {(['hour', 'day', 'week'] as const).map(mode => (
            <button type="button" key={mode} aria-pressed={mode === scale} onClick={() => setScale(mode)}>
              {{ hour: L('時', 'Hour'), day: L('日', 'Day'), week: L('週', 'Week') }[mode]}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => {
            if (!within(now)) chooseDays(14);
            else
              scroll.current?.scrollTo({
                left: Math.max(0, todayX - scroll.current.clientWidth + tailWidth),
              });
          }}
        >
          {L('今天', 'Today')}
        </button>
        <button
          type="button"
          className="btn primary timeline-export"
          disabled={!rows.length && !releases.length}
          onClick={() => {
            if (chart.current)
              png(chart.current, `${name} · ${L('時程', 'Timeline')}`, range.from, range.to, now);
          }}
        >
          {L('匯出圖片', 'Export PNG')}
        </button>
      </div>
      <div className="timeline-legend">
        {legend.map(status => (
          <span key={status}>
            <i
              style={
                status === 'waiting'
                  ? { borderColor: fill(status), borderStyle: 'dashed' }
                  : { background: fill(status) }
              }
            />
            {label(status)}
          </span>
        ))}
      </div>
      {query.isPending ? (
        <p role="status">{L('載入中…', 'Loading…')}</p>
      ) : query.isError ? (
        <p role="alert">
          {query.error.message}{' '}
          <button type="button" onClick={() => void query.refetch()}>
            {L('重試', 'Retry')}
          </button>
        </p>
      ) : !rows.length && !releases.length ? (
        <p>{L('這段期間沒有卡片', 'No cards in this range')}</p>
      ) : (
        <div className="timeline-scroll" ref={scroll} onScroll={e => setPan(e.currentTarget.scrollLeft)}>
          <svg
            ref={chart}
            width={labelWidth + width + tailWidth}
            height={height}
            xmlns="http://www.w3.org/2000/svg"
            fontFamily="system-ui, sans-serif"
            fontSize="13"
            fill="var(--text, #172338)"
            aria-label={L('卡片時程', 'Card timeline')}
          >
            <defs>
              <clipPath id={id}>
                <rect
                  data-timeline-clip
                  x={labelWidth + pan}
                  y={0}
                  width={width + tailWidth}
                  height={height}
                />
              </clipPath>
            </defs>
            <rect width="100%" height="100%" fill="var(--surface, #ffffff)" />
            <rect width="100%" height={dateHeight} fill="var(--surface-2, #eef2f8)" />
            <g data-timeline-label transform={`translate(${pan} 0)`}>
              <rect width={labelWidth} height={dateHeight} fill="var(--surface-2, #eef2f8)" />
              <rect
                y={dateHeight}
                width={labelWidth}
                height={headerHeight - dateHeight}
                fill="var(--surface, #ffffff)"
              />
              <text x={16} y={27} fontWeight="600">
                {L('卡片', 'Card')}
              </text>
              <text x={253} y={27} fontWeight="600">
                {L('負責人', 'Assignee')}
              </text>
              <text x={16} y={65} fill="#377cf3" fontWeight="600">
                {L('上版', 'Release')}
              </text>
            </g>
            <g clipPath={`url(#${id})`}>
              {ticks.map((at, index) => {
                const date = new Date(at);
                const show = scale !== 'hour' || date.getHours() % 3 === 0;
                const weekend = date.getDay() === 6 || date.getDay() === 0;
                return (
                  <g key={at}>
                    {weekend && scale !== 'week' && (
                      <rect
                        x={pos(at)}
                        y={headerHeight}
                        width={pos(ticks[index + 1] ?? range.to) - pos(at)}
                        height={height - headerHeight}
                        fill="#8998ad"
                        opacity=".09"
                      />
                    )}
                    <line
                      x1={pos(at)}
                      x2={pos(at)}
                      y1={headerHeight}
                      y2={height}
                      stroke="#a4afbf"
                      opacity=".35"
                    />
                    {show && (
                      <text
                        x={pos(at) + 5}
                        y={27}
                        fontWeight="600"
                        onClick={() => {
                          if (scale !== 'hour') {
                            setScale('hour');
                            setRange({ from: localDay(at), to: localDay(at, 1) });
                            setPreset(0);
                          }
                        }}
                      >
                        {scale === 'hour' ? `${String(date.getHours()).padStart(2, '0')}:00` : formatDate(at)}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
            {rows.map((row, index) => {
              const y = headerHeight + index * rowHeight;
              const last = row.spans.at(-1);
              const event = row.waiting ?? last;
              const unscheduled =
                row.card.canScheduleRelease && !row.card.isRelease && !row.card.releaseCardId;
              const details = [
                `${row.card.id} ${row.card.title}`,
                `${L('開卡', 'Created')} ${formatDate(Date.parse(row.card.createdAt), true)}`,
                ...(row.finished && last ? [`${L('完成', 'Completed')} ${formatDate(last.end, true)}`] : []),
                `${L('負責人', 'Assignee')} ${row.owner ?? '—'}`,
                ...(unscheduled ? [L('未排版本', 'Unscheduled')] : []),
                ...[...row.spans, ...(row.waiting ? [row.waiting] : [])].map(
                  span => `${label(span.status)}: ${duration(span.end - span.start)}`,
                ),
              ].join('\n');
              const unscheduledX = event ? pos(Math.min(event.end, range.to)) + 8 : labelWidth;
              const unscheduledWidth = lang() === 'zh' ? 60 : 93;
              const tail =
                event && within(event.end) && (!row.finished || (row.waiting && row.waiting.end === now))
                  ? `${label(event.status)} · ${duration(event.end - event.start)}`
                  : '';
              return (
                <g key={row.card.id} className="timeline-row">
                  <g data-timeline-label transform={`translate(${pan} 0)`}>
                    <rect x={0} y={y} width={labelWidth} height={rowHeight} fill="var(--surface, #ffffff)" />
                  </g>
                  <line
                    x1={0}
                    x2="100%"
                    y1={y + rowHeight}
                    y2={y + rowHeight}
                    stroke="#a4afbf"
                    opacity=".32"
                  />
                  {row.childCount > 0 && !parentsOnly && (
                    <g
                      data-timeline-label
                      transform={`translate(${pan} 0)`}
                      role="button"
                      tabIndex={0}
                      aria-label={
                        row.collapsed ? L('展開子卡', 'Expand children') : L('收合子卡', 'Collapse children')
                      }
                      aria-expanded={!row.collapsed}
                      onClick={() => {
                        const next = { ...folded, [row.card.id]: !row.collapsed };
                        setFolded(next);
                        store.set(storageKey, JSON.stringify(next));
                      }}
                      onKeyDown={e => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          e.currentTarget.dispatchEvent(new MouseEvent('click', { bubbles: true }));
                        }
                      }}
                    >
                      <rect x={2 + row.depth * 14} y={y + 6} width={23} height={24} fill="transparent" />
                      <text x={9 + row.depth * 14} y={y + 23}>
                        {row.collapsed ? '▸' : '▾'}
                      </text>
                    </g>
                  )}
                  <g
                    role="button"
                    tabIndex={0}
                    aria-label={`${row.card.id} ${row.card.title}`}
                    onClick={() => openCard(row.card.id)}
                    onKeyDown={e => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openCard(row.card.id);
                      }
                    }}
                  >
                    <title>{details}</title>
                    <g data-timeline-label transform={`translate(${pan} 0)`}>
                      <rect x={26} y={y} width={labelWidth - 26} height={rowHeight} fill="transparent" />
                      <text x={28 + row.depth * 14} y={y + 23}>
                        {trimLabel(`${row.card.id}  ${row.card.title}`, Math.max(5, 21 - row.depth))}
                      </text>
                      {row.owner && (
                        <rect x={250} y={y + 8} width={92} height={21} rx={10} fill="#377cf3" opacity=".12" />
                      )}
                      <text x={257} y={y + 23} fill="#377cf3">
                        {trimLabel(row.owner ?? '—', 6)}
                      </text>
                    </g>
                    <g clipPath={`url(#${id})`}>
                      <rect x={labelWidth} y={y} width={width} height={rowHeight} fill="transparent" />
                      {[...row.spans, ...(row.waiting ? [row.waiting] : [])]
                        .filter(span => span.end >= range.from && span.start < range.to)
                        .map((span, i) => {
                          const x = pos(Math.max(range.from, span.start));
                          const w = Math.max(6, pos(Math.min(range.to, span.end)) - x);
                          return (
                            <rect
                              key={i}
                              x={x}
                              y={y + 10}
                              width={w}
                              height={row.childCount && !row.collapsed ? 10 : 16}
                              rx={4}
                              fill={span.status === 'waiting' ? 'none' : fill(span.status)}
                              stroke={
                                span.status === 'waiting' || row.childCount ? fill(span.status) : undefined
                              }
                              strokeDasharray={span.status === 'waiting' ? '4 3' : undefined}
                            />
                          );
                        })}
                      {row.childCount > 0 && row.collapsed && last && (
                        <text
                          x={pos(Math.max(range.from, last.start)) + 5}
                          y={y + 22}
                          fill="#172338"
                          fontWeight="700"
                        >
                          {row.doneCount}/{row.childCount}
                        </text>
                      )}
                      {row.finished && !row.childCount && last && within(last.end) && (
                        <text
                          x={Math.max(pos(last.start), pos(last.end) - 14)}
                          y={y + 23}
                          fill="#137c3d"
                          fontWeight="700"
                        >
                          ✓
                        </text>
                      )}
                      {unscheduled && event && (
                        <g data-timeline-unscheduled>
                          <rect
                            x={unscheduledX}
                            y={y + 8}
                            width={unscheduledWidth}
                            height={20}
                            rx={5}
                            fill="#fff2df"
                            stroke="#bf751d"
                            strokeDasharray="3 2"
                          />
                          <text
                            x={unscheduledX + unscheduledWidth / 2}
                            y={y + 22}
                            fill="#854608"
                            textAnchor="middle"
                            fontSize="12"
                            fontWeight="600"
                          >
                            {L('未排版本', 'Unscheduled')}
                          </text>
                        </g>
                      )}
                      {!unscheduled && tail && event && (
                        <text
                          x={pos(event.end) + 8}
                          y={y + 23}
                          fill={
                            event.status === '待處理' || event.status === '待整理'
                              ? 'var(--muted, #475569)'
                              : fill(event.status)
                          }
                          fontWeight="600"
                        >
                          {tail}
                        </text>
                      )}
                    </g>
                  </g>
                </g>
              );
            })}
            <line
              data-timeline-label
              transform={`translate(${pan} 0)`}
              x1={labelWidth}
              x2={labelWidth}
              y1={0}
              y2={height}
              stroke="#a4afbf"
              opacity=".48"
            />
            <g clipPath={`url(#${id})`} pointerEvents="none">
              {releases.map(release => {
                const x = pos(release.at);
                return (
                  <line
                    key={release.id}
                    x1={x}
                    x2={x}
                    y1={headerHeight}
                    y2={height}
                    stroke="#377cf3"
                    strokeDasharray="4 3"
                  />
                );
              })}
              {within(now) && (
                <g>
                  <line
                    x1={todayX}
                    x2={todayX}
                    y1={headerHeight}
                    y2={height}
                    stroke="#e3222b"
                    strokeWidth={2}
                  />
                  <text
                    x={Math.min(labelWidth + width + tailWidth - 85, todayX + 4)}
                    y={42}
                    fill="#e3222b"
                    fontWeight="700"
                  >
                    {L('今天', 'Today')} {formatDate(now, true).split(' ').at(-1)}
                  </text>
                </g>
              )}
            </g>
            <g clipPath={`url(#${id})`}>
              {releaseLabels.map(({ x, lane, width, releases: group }) => {
                const y = dateHeight + lane * releaseRowHeight;
                const caption =
                  group.length === 1
                    ? group[0].version
                    : L(`${group.length} 個版本`, `${group.length} releases`);
                const details = group
                  .map(release => `${release.title} · ${formatDate(release.at, true)}`)
                  .join('\n');
                return (
                  <g
                    key={group[0].id}
                    data-timeline-release-label
                    role="img"
                    aria-label={details}
                    tabIndex={0}
                  >
                    <title>{details}</title>
                    <rect x={x} y={y + 1} width={width} height={15} rx={4} fill="var(--surface-2, #eef2f8)" />
                    <text
                      x={x + 5}
                      y={y + 12}
                      fill="var(--primary, #255ee8)"
                      fontSize="12"
                      fontWeight="700"
                      textLength={caption.length > 12 ? width - 10 : undefined}
                      lengthAdjust="spacingAndGlyphs"
                    >
                      {caption}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>
        </div>
      )}
    </section>
  );
}
