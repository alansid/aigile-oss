globalThis.createCardTimingView = function ({ t, esc, api, openCard }) {
  const { cardTiming, closed, time } = globalThis.AigileCardTiming;
  const labels = {
    total: ['整張卡', 'Overall'], claim: ['開卡到接單', 'Created to claimed'],
    submit: ['接單到提交', 'Claimed to submitted'],
    approval: ['等人同意（含晚上／週末）', 'Waiting for approval (including nights and weekends)'],
    acceptance: ['驗收', 'Acceptance'], release: ['測試部署', 'Testing and deployment'],
  };
  const label = id => t(...labels[id]);
  const missing = () => t('沒有紀錄', 'No record');
  const duration = ms => {
    if (ms === null || ms === undefined) return missing();
    const minutes = Math.floor(ms / 60000), days = Math.floor(minutes / 1440), hours = Math.floor(minutes / 60) % 24;
    if (days) return t(days + ' 天' + (hours ? ' ' + hours + ' 小時' : ''), days + 'd' + (hours ? ' ' + hours + 'h' : ''));
    if (hours) return t(hours + ' 小時' + (minutes % 60 ? ' ' + minutes % 60 + ' 分' : ''), hours + 'h' + (minutes % 60 ? ' ' + minutes % 60 + 'm' : ''));
    return minutes ? t(minutes + ' 分', minutes + 'm') : t('少於 1 分', '<1m');
  };
  const stamp = at => at == null ? '—' : new Date(at).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' });
  const note = () => '<p class="ct-note">' + esc(t('這是經過的時間，不是 AI 真正動手的時間。', 'This is elapsed time, not time the AI spent actively working.')) + '</p>';
  const number = n => n == null ? missing() : n.toLocaleString(undefined, { maximumFractionDigits: 1 });
  const link = (id, name) => id ? '<button type="button" class="link" data-ct-card="' + esc(id) + '">' + esc(id + ' ' + name) + '</button>' : esc(name);
  const live = phase => phase.live ? ' · ' + t('計時中', 'In progress') : '';
  const h = (zh, en) => '<th scope="col">' + esc(t(zh, en)) + '</th>';

  function phaseBars(timing) {
    const { elapsed } = timing;
    if (!(elapsed.ms > 0)) return '';
    const spans = timing.phases.flatMap(p => p.spans.map(span => ({
      id: p.id, from: Math.max(elapsed.from, span.from), to: Math.min(elapsed.to, span.to),
    }))).filter(span => span.from < span.to);
    const edges = [...new Set([elapsed.from, elapsed.to, ...spans.flatMap(span => [span.from, span.to])])].sort((a, b) => a - b);
    const segments = edges.slice(1).map((to, i) => {
      const from = edges[i], active = spans.filter(span => span.from <= from && span.to >= to);
      const id = active.find(span => span.id === 'approval')?.id ?? active.at(-1)?.id;
      const tooltip = (id ? label(id) : missing()) + ' · ' + duration(to - from);
      return '<i class="ct-segment ct-' + (id || 'gap') + '" style="width:' + ((to - from) / elapsed.ms * 100) +
        '%" title="' + esc(tooltip) + '"></i>';
    }).join('');
    return '<div class="ct-track" aria-hidden="true">' + segments + '</div>';
  }

  function notesFor(timing, phase, overlap) {
    const detailPhase = timing.phases.some(p => p.id === 'submit') ? 'submit' : 'claim';
    if (phase.id === 'approval') return esc(t('含晚上和週末', 'Includes nights and weekends'));
    if (phase.id !== detailPhase) return '—';
    const concurrent = overlap.length ? '<details class="ct-overlap"><summary title="' +
      esc(overlap.map(c => c.cardId + ' ' + c.title).join('\n')) + '">' +
      esc(t('同時接 ' + (1 + overlap.length) + ' 張', (1 + overlap.length) + ' concurrent cards')) + '</summary><ul>' +
      overlap.map(c => '<li>' + esc(c.cardId + ' ' + c.title) + '</li>').join('') + '</ul></details>' : '';
    return returns(timing) + concurrent || '—';
  }

  function phases(timing, overlap, withBars = true) {
    return (withBars ? phaseBars(timing) : '') +
      '<div class="ct-table"><table><thead><tr>' + h('階段', 'Stage') + h('開始', 'Start') + h('結束', 'End') + h('經過', 'Elapsed') + h('備註', 'Notes') + '</tr></thead><tbody>' +
      timing.phases.map(p => '<tr><th scope="row"><i class="ct-key ct-' + p.id + '" aria-hidden="true"></i>' + esc(label(p.id)) +
        '</th><td>' + esc(stamp(p.from)) + '</td><td>' + esc(p.live ? '—' : stamp(p.to)) + '</td><td>' +
        esc(duration(p.ms) + live(p)) + '</td><td class="ct-stage-note">' + notesFor(timing, p, overlap) + '</td></tr>').join('') +
      '</tbody></table></div>';
  }

  function returns(timing) {
    if (!timing.returned.length) return '';
    return '<details class="ct-returns"><summary title="' + esc(timing.returned.map(row => stamp(row.at) + ' ' + row.reason).join('\n')) +
      '">' + esc(t('退回 ' + timing.returned.length + ' 次', 'Returns ' + timing.returned.length)) + '</summary><ul>' +
      timing.returned.map(row => '<li><time datetime="' + esc(row.at) + '">' + esc(stamp(row.at)) + '</time> ' + esc(row.reason) + '</li>').join('') + '</ul></details>';
  }

  function card(d, cards) {
    if (!['工作', '阻塞', '決策'].includes(d.type)) return '';
    const timing = cardTiming(d), waiting = timing.phases.find(p => p.id === 'approval'), who = d.claim?.by?.participantId;
    const overlap = who && !closed.has(d.status) ? [...cards].filter(other => other.cardId !== d.cardId && other.project === d.project &&
      !closed.has(other.status) && other.claim?.by?.participantId === who && time(other.claim.at) !== null) : [];
    const summary = [duration(timing.elapsed.ms) + live(timing.elapsed), waiting && t('等人 ', 'Waiting ') + duration(waiting.ms),
      timing.returned.length ? t('退回 ' + timing.returned.length + ' 次', 'Returns ' + timing.returned.length) : null].filter(Boolean).join(' · ');
    return '<details class="ct-card"><summary><strong>◷ ' + esc(t('時間', 'Timing')) + '</strong><span>' + esc(summary) + '</span></summary>' +
      '<div class="ct-body">' + note() + phases(timing, overlap) + '</div></details>';
  }

  function counts(summary, concurrent) {
    const headline = concurrent ? [t('同時在做 · 平均／最高', 'Concurrent · average / peak'),
      number(concurrent.average) + ' / ' + number(concurrent.max)] :
      [t('開卡到結案 · 中位數', 'Created to closed · median'), duration(summary.stages.find(stage => stage.id === 'total')?.median)];
    const cells = [
      [t('結案／進行中', 'Closed / in progress'), summary.completed + ' / ' + (summary.count - summary.completed)],
      headline, [t('退回次數／受影響卡片', 'Returns / cards affected'), summary.returns + ' / ' + summary.returnedCards],
      [t('紀錄不齊', 'Incomplete records'), summary.incomplete],
    ];
    return '<dl class="ct-counts">' + cells.map(([name, value]) => '<div><dt>' + esc(name) + '</dt><dd>' + esc(value) + '</dd></div>').join('') + '</dl>';
  }

  function stageTable(current, previous) {
    const now = new Map(current.stages.map(s => [s.id, s])), before = new Map((previous?.stages || []).map(s => [s.id, s]));
    return '<div class="ct-table"><table><thead><tr>' + h('階段', 'Stage') + h('中位數', 'Median') +
      (previous ? h('上期中位數', 'Previous median') : '') + h('區間', 'Range') + h('樣本', 'Samples') +
      (previous ? '' : h('分布', 'Distribution')) + '</tr></thead><tbody>' +
      Object.keys(labels).filter(id => now.has(id) || before.has(id)).map(id => {
        const s = now.get(id);
        const distributionLabel = s ? t('由短到長各區間的張數', 'Cards per duration range, shortest to longest') + ' · ' + s.bins.join(' / ') : '';
        const points = s ? '<span class="ct-distribution" role="img" title="' + esc(distributionLabel) + '" aria-label="' + esc(distributionLabel) + '">' +
          s.bins.map(count => '<i style="height:' + (15 * count / Math.max(...s.bins)) + 'px"></i>').join('') + '</span>' : '—';
        return '<tr><th scope="row">' + esc(label(id)) + '</th><td>' + esc(duration(s?.median)) + '</td>' +
          (previous ? '<td>' + esc(duration(before.get(id)?.median)) + '</td>' : '') + '<td>' +
          esc(s ? duration(s.min) + ' – ' + duration(s.max) : '—') + '</td><td>' + (s?.count ?? 0) + '</td>' +
          (previous ? '' : '<td>' + points + '</td>') + '</tr>';
      }).join('') + '</tbody></table></div>';
  }

  function range(days) {
    return '<label>' + esc(t('期間', 'Period')) + '<select name="days">' +
      [7, 30, 90].map(n => '<option value="' + n + '"' + (n === days ? ' selected' : '') + '>' + esc(t('近 ' + n + ' 天', 'Last ' + n + ' days')) + '</option>').join('') +
      '</select></label>';
  }

  function report(host, config) {
    host.innerHTML = '<section class="ct-report"><form class="ct-filters">' + range(30) + config.filters + '</form>' + note() +
      (config.context ? '<p class="muted small">' + esc(config.context) + '</p>' : '') +
      '<div data-ct-results aria-live="polite"></div></section>';
    const form = host.querySelector('.ct-filters'), out = host.querySelector('[data-ct-results]');
    out.onclick = e => {
      const b = e.target.closest('[data-ct-card]');
      if (b) openCard(b.dataset.ctCard);
    };
    let request = 0;
    async function refresh() {
      const id = ++request;
      out.textContent = t('讀取中…', 'Loading…');
      const params = new URLSearchParams(new FormData(form));
      try {
        const data = await api(config.url + '?' + params);
        if (id !== request || !host.isConnected) return;
        config.onData?.(data, form);
        out.innerHTML = '<p class="ct-period">' + esc(stamp(data.from) + ' – ' + stamp(data.until)) + '</p>' + counts(data.current, data.concurrent) +
          (data.current.count || data.previous?.count ? stageTable(data.current, data.previous) : '<p>' + esc(t('這段期間沒有符合的卡片。', 'No matching cards in this period.')) + '</p>') + config.details(data);
      } catch (error) {
        if (id === request && host.isConnected) out.textContent = error.message;
      }
    }
    form.onchange = refresh;
    return refresh();
  }

  function project(host, project) {
    const all = () => esc(t('全部', 'All'));
    const types = [['工作', 'Work'], ['阻塞', 'Blocker'], ['決策', 'Decision']];
    return report(host, {
      url: '/api/projects/' + encodeURIComponent(project) + '/card-timing',
      filters: '<label>' + esc(t('流程', 'Workflow')) + '<select name="flow"><option value="">' + all() + '</option></select></label>' +
        '<label>' + esc(t('卡片類型', 'Card type')) + '<select name="type"><option value="">' + all() + '</option>' +
        types.map(([zh, en]) => '<option value="' + zh + '">' + esc(t(zh, en)) + '</option>').join('') + '</select></label>',
      onData(data, form) {
        if (form.elements.flow.value) return;
        const select = form.elements.flow;
        for (const { id, name } of data.flows) if (![...select.options].some(o => o.value === id)) select.add(new Option(name, id));
      },
      details: data => '<h3>' + esc(t('等待最久的卡片', 'Longest-waiting cards')) + '</h3>' + (data.stuck.length ?
        '<ul class="ct-items">' + data.stuck.map(c => '<li>' + link(c.cardId, c.title) + '<small>' + esc(c.step) + '</small></li>').join('') + '</ul>' :
        '<p>' + esc(t('沒有可列的等待步驟。', 'No recorded waiting steps.')) + '</p>'),
    });
  }

  function member(host, id, project, projects) {
    return report(host, {
      url: '/api/participants/' + encodeURIComponent(id) + '/card-timing',
      context: t('只看自己的變化，不跟別隻比。', 'Track this AI over time without comparing it to other AIs.'),
      filters: '<label>' + esc(t('專案', 'Project')) + '<select name="project">' + projects.map(({ id, name }) =>
        '<option value="' + esc(id) + '"' + (id === project ? ' selected' : '') + '>' + esc(name) + '</option>').join('') + '</select></label>',
      details: data => '<ul class="ct-items">' + data.items.map(item => '<li><details><summary>' +
          esc((item.cardId ? item.cardId + ' ' : '') + item.title + ' · ' + duration(item.timing.elapsed.ms) + live(item.timing.elapsed)) +
          (item.timing.returned.length ? ' · ' + esc(t('退回 ' + item.timing.returned.length + ' 次', 'Returns ' + item.timing.returned.length)) : '') +
          (item.timing.incomplete ? ' · ' + esc(t('紀錄不齊', 'Incomplete')) : '') + '</summary>' + phaseBars(item.timing) +
          link(item.cardId, item.title) + phases(item.timing, item.concurrent, false) +
          '</details></li>').join('') + '</ul>',
    });
  }

  return { card, project, member };
};
