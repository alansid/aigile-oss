(() => {
  const operations = [
    ['commit', '提交', 'Commit'],
    ['pushMain', '推主分支', 'Push to main'],
    ['deploy', '部署', 'Deploy'],
    ['migrate', '正式資料庫遷移', 'Production database migration'],
    ['deleteData', '刪資料', 'Delete data'],
    ['publishOrPay', '對外發布與付費', 'Publish externally or pay'],
    ['personalData', '上傳個資', 'Upload personal data'],
    ['otherCards', '改別人的卡', 'Change another member’s card'],
  ];
  const methods = [
    ['existing', '照目前規則', 'Keep existing rules'],
    ['card', '在卡片流程按', 'Approve in the card workflow'],
    ['group', '在群組請示按', 'Approve in the group request'],
    ['agent', '在 AI 視窗問', 'Ask in the AI session'],
    ['announce', '先公告', 'Announce first'],
    ['notify', '不用先問，做完通知', 'Notify afterward'],
  ];
  const templates = [
    ['existing', '照現在', 'Keep current rules'],
    ['platform', '都在平台按', 'Approve in Aigile'],
    ['quiet', '少打擾', 'Fewer interruptions'],
    ['strict', '最嚴', 'Strictest'],
  ];

  const defaultMethod = (id, flowV2) => id === 'commit' && flowV2 ? 'card' : 'existing';
  const strictness = { existing: 4, card: 4, group: 4, agent: 3, announce: 2, notify: 1 };
  const isLooser = (before, after) => strictness[after] < strictness[before];

  function render(host, { text, escape, editable, config, persist }) {
    const operationName = ([, zh, en]) => text(zh, en);
    const methodName = method => operationName(methods.find(([id]) => id === method) || methods[0]);
    const cards = new Set(operations.slice(0, 4).map(([id]) => id));
    const flowV2 = config.flowV2;
    const existing = id => defaultMethod(id, flowV2);
    let original = [...config.rules, ...config.custom].map(row => ({ ...row }));
    let rules = original.map(row => ({ ...row }));
    let history = config.history;
    let revision = config.revision;
    const disabled = editable ? '' : ' disabled';
    host.innerHTML = `<div class="approval-rules">
      <h3>${text('起點範本', 'Starting templates')}</h3>
      <div class="approval-rule-templates">${templates.map(([id, zh, en]) => `<button type="button" class="btn" data-rule-template="${id}"${disabled}>${text(zh, en)}</button>`).join('')}</div>
      <h3>${text('平常怎麼問', 'How to ask')}</h3>
      <div data-rule-list></div>
      ${editable ? `<button class="btn small" type="button" data-rule-add>${text('新增事項', 'Add an action')}</button>` : ''}
      <p class="muted small">${text('未設定的專案沿用原本的規則。新版流程的提交由卡片同意。', 'Projects without settings keep their existing rules. New workflows use card approval for commits.')}</p>
      <label class="field approval-rule-confirm" hidden><span>${text('放寬規則前，輸入完整專案名稱', 'Enter the full project name to confirm less restrictive rules')}</span><input data-rule-confirm autocomplete="off"></label>
      <h3>${text('AI 會讀到的規則', 'Rules the AI will read')}</h3>
      <ul data-rule-preview></ul>
      <h3>${text('修改紀錄', 'Change history')}</h3>
      <ul data-rule-history></ul>
    </div>`;

    const list = host.querySelector('[data-rule-list]');
    const confirm = host.querySelector('[data-rule-confirm]');
    const clean = all => all.map(rule => rule.id ? { id: rule.id, method: rule.method } : { name: rule.name.trim(), method: rule.method });
    const key = rule => rule.id ?? rule.name.trim();
    const changed = () => JSON.stringify(clean(rules)) !== JSON.stringify(clean(original));
    const loosens = () => {
      const before = new Map(original.map(rule => [key(rule), rule.method]));
      return rules.some(rule => isLooser(before.get(key(rule)) || 'existing', rule.method)) ||
        original.some(rule => !rule.id && rule.method !== 'existing' && !rules.some(next => key(next) === key(rule)));
    };
    const updatePreview = () => {
      host.querySelector('[data-rule-preview]').innerHTML = rules.flatMap(rule => {
        const label = operations.find(([id]) => id === rule.id);
        const name = label ? operationName(label) : rule.name.trim();
        return name ? [`<li><strong>${escape(name)}</strong> · ${escape(methodName(rule.method))}</li>`] : [];
      }).join('');
      confirm.closest('label').hidden = !editable || !loosens();
      host.querySelector('[data-rule-history]').innerHTML = history.length ? history.map(entry => `<li>${escape(text(`第 ${entry.revision} 版`, `Revision ${entry.revision}`))} · ${escape(entry.by)} · ${escape(new Date(entry.at).toLocaleString(text('zh-TW', 'en')))}</li>`).join('')
        : `<li>${text('目前沒有修改紀錄。', 'No changes yet.')}</li>`;
    };
    const paint = () => {
      list.innerHTML = rules.map((rule, i) => {
        const op = operations.find(([id]) => id === rule.id);
        const name = op ? operationName(op) : text('自訂事項', 'Custom action');
        const choices = methods.filter(([id]) => id !== 'card' || cards.has(rule.id));
        return `<div class="approval-rule-row" data-rule-row="${i}">
          ${op ? `<label for="approval-method-${i}">${escape(name)}</label>` : `<input data-rule-name aria-label="${escape(name)}" maxlength="80" value="${escape(rule.name)}"${disabled}>`}
          <select id="approval-method-${i}" data-rule-method${op ? '' : ` aria-label="${text('怎麼問', 'How to ask')}"`}${disabled}>${choices.map(([id, zh, en]) => `<option value="${id}"${id === rule.method ? ' selected' : ''}>${text(zh, en)}</option>`).join('')}</select>
          ${!op && editable ? `<button class="btn small" type="button" data-rule-remove>${text('移除', 'Remove')}</button>` : ''}
        </div>`;
      }).join('');
      updatePreview();
    };
    host.addEventListener('input', event => {
      const row = event.target.closest('[data-rule-row]');
      if (!row || !editable) return;
      const rule = rules[row.dataset.ruleRow];
      if (event.target.matches('[data-rule-method]')) rule.method = event.target.value;
      if (event.target.matches('[data-rule-name]')) rule.name = event.target.value;
      updatePreview();
    });
    host.addEventListener('click', event => {
      if (!editable) return;
      const template = event.target.closest('[data-rule-template]')?.dataset.ruleTemplate;
      if (template) {
        const chosen = rule => {
          if (template === 'existing') return existing(rule.id);
          if (template === 'platform') return 'group';
          if (template === 'strict') return cards.has(rule.id) ? 'card' : 'group';
          return rule.id === 'commit' && flowV2 ? 'card' : 'announce';
        };
        rules = rules.map(rule => ({ ...rule, method: chosen(rule) }));
        paint();
      } else if (event.target.closest('[data-rule-add]')) {
        rules.push({ name: '', method: 'existing' });
        paint();
        list.querySelector('[data-rule-row]:last-child [data-rule-name]')?.focus();
      } else if (event.target.closest('[data-rule-remove]')) {
        rules.splice(Number(event.target.closest('[data-rule-row]').dataset.ruleRow), 1);
        paint();
      }
    });
    paint();
    return {
      count: () => Number(changed()),
      async submit() {
        const current = clean(rules);
        const result = await persist({ revision, rules: current.filter(rule => rule.id), custom: current.filter(rule => !rule.id), confirmProjectName: confirm.value });
        revision = result.revision;
        history = result.history;
        original = [...result.rules, ...result.custom].map(rule => ({ ...rule }));
        rules = original.map(rule => ({ ...rule }));
        confirm.value = '';
        paint();
      },
    };
  }

  globalThis.AigileProjectApprovalRules = { render, operations, methods, defaultMethod, isLooser };
})();
