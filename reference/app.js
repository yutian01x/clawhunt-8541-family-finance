(function () {
  const seed = window.FINANCE_8541_DATA;
  if (!seed) return;

  const $ = (sel) => document.querySelector(sel);

  function escapeHtml(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatCents(cents) {
    const sign = cents < 0 ? '-' : '';
    const abs = Math.abs(Math.round(Number(cents) || 0));
    const yuan = Math.floor(abs / 100);
    const fen = String(abs % 100).padStart(2, '0');
    return `${sign}${seed.meta.currency}${yuan.toLocaleString('zh-CN')}.${fen}`;
  }

  function parseYuanToCents(raw) {
    if (raw === '' || raw === null || raw === undefined) return NaN;
    const num = Number(raw);
    if (!Number.isFinite(num)) return NaN;
    return Math.round(num * 100);
  }

  function addMonths(ym, delta) {
    const [y, m] = ym.split('-').map(Number);
    const total = (y * 12 + (m - 1)) + delta;
    const ny = Math.floor(total / 12);
    const nm = String((total % 12) + 1).padStart(2, '0');
    return `${ny}-${nm}`;
  }

  const state = {
    transactions: seed.transactions.map((t) => ({ ...t })),
    goals: seed.savingsGoals.map((g) => ({ ...g })),
    editingId: null,
    nextSeq: seed.transactions.length + 1,
    search: '',
    category: 'all',
    status: 'all',
    sortKey: 'date',
    sortDir: 'desc',
    lastFocused: null
  };

  function computeSummary() {
    let incomeCents = 0;
    let expenseCents = 0;
    const spentByCat = Object.fromEntries(seed.expenseCategories.map((c) => [c, 0]));

    state.transactions.forEach((tx) => {
      if (tx.type === 'income') {
        incomeCents += tx.amountCents;
      } else {
        expenseCents += tx.amountCents;
        if (Object.prototype.hasOwnProperty.call(spentByCat, tx.category)) {
          spentByCat[tx.category] += tx.amountCents;
        }
      }
    });

    const budgetRows = seed.budgets.map((b) => {
      const spentCents = spentByCat[b.category] || 0;
      const ratio = b.limitCents > 0 ? spentCents / b.limitCents : (spentCents > 0 ? 2 : 0);
      const level = ratio > 1 ? 'exceeded' : ratio >= 0.8 ? 'warning' : 'normal';
      const label = level === 'exceeded' ? '已超支' : level === 'warning' ? '接近上限' : '正常';
      return { ...b, spentCents, ratio, level, label };
    });

    const exceededCount = budgetRows.filter((b) => b.level === 'exceeded').length;
    const warningCount = budgetRows.filter((b) => b.level === 'warning').length;
    return {
      incomeCents,
      expenseCents,
      surplusCents: incomeCents - expenseCents,
      budgetRows,
      exceededCount,
      warningCount
    };
  }

  function renderKpis(summary) {
    $('#mock-banner').textContent = seed.meta.disclaimer;
    $('#app-title').textContent = seed.meta.title;
    $('#app-subtitle').textContent = seed.meta.subtitle;

    const kpis = [
      { label: '月度模拟总收入', value: formatCents(summary.incomeCents), meta: '整数分精确累计' },
      { label: '月度模拟总支出', value: formatCents(summary.expenseCents), meta: `共 ${state.transactions.filter((t) => t.type === 'expense').length} 笔支出` },
      { label: '月度模拟净结余', value: formatCents(summary.surplusCents), meta: summary.surplusCents >= 0 ? '现金流为正' : '本月入不敷出' },
      { label: '预算预警概况', value: `${summary.exceededCount} 超支 / ${summary.warningCount} 接近`, meta: '共 8 个家庭预算类目' }
    ];

    $('#kpi-grid').innerHTML = kpis.map((k) => `
      <article class="card kpi-card">
        <div class="kpi-label">${escapeHtml(k.label)}</div>
        <div class="kpi-value">${escapeHtml(k.value)}</div>
        <div class="kpi-meta">${escapeHtml(k.meta)}</div>
      </article>
    `).join('');
  }

  function renderTrendSvg(summary) {
    const container = $('#trend-chart');
    const series = seed.trendSeries.map((pt, idx) =>
      idx === seed.trendSeries.length - 1 ? { ...pt, surplusCents: summary.surplusCents } : pt
    );
    const w = 600;
    const h = 220;
    const pad = { top: 20, right: 24, bottom: 32, left: 58 };
    const vals = series.map((d) => d.surplusCents);
    const minRaw = Math.min(...vals);
    const maxRaw = Math.max(...vals);
    const padSpan = Math.max(80000, Math.round((maxRaw - minRaw) * 0.15));
    const minVal = minRaw - padSpan;
    const maxVal = maxRaw + padSpan;
    const span = Math.max(100, maxVal - minVal);
    const innerW = w - pad.left - pad.right;
    const innerH = h - pad.top - pad.bottom;

    const pts = series.map((d, idx) => {
      const x = series.length === 1 ? pad.left + innerW / 2 : pad.left + (idx * innerW) / Math.max(1, series.length - 1);
      const y = h - pad.bottom - ((d.surplusCents - minVal) / span) * innerH;
      return { ...d, x, y };
    });

    const linePath = pts.length > 1
      ? pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
      : '';
    const areaPath = pts.length > 1
      ? `${linePath} L${pts[pts.length - 1].x.toFixed(1)},${h - pad.bottom} L${pts[0].x.toFixed(1)},${h - pad.bottom} Z`
      : '';

    const grids = [0, 0.5, 1].map((r) => {
      const y = pad.top + r * innerH;
      const val = Math.round((maxVal - r * span) / 100);
      return `
        <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${w - pad.right}" y2="${y.toFixed(1)}" stroke="#e2e8f0" stroke-dasharray="4 4" />
        <text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#64748b">¥${val}</text>
      `;
    }).join('');

    container.innerHTML = `
      <svg viewBox="0 0 ${w} ${h}" width="100%" height="220" role="img" aria-label="近6个月模拟结余趋势图">
        <defs>
          <linearGradient id="surplusGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#0f766e" stop-opacity="0.22" />
            <stop offset="100%" stop-color="#0f766e" stop-opacity="0.01" />
          </linearGradient>
        </defs>
        ${grids}
        ${areaPath ? `<path d="${areaPath}" fill="url(#surplusGrad)" />` : ''}
        ${linePath ? `<path d="${linePath}" fill="none" stroke="#0f766e" stroke-width="2.5" stroke-linejoin="round" />` : ''}
        ${pts.map((p) => `<text x="${p.x.toFixed(1)}" y="${h - 8}" text-anchor="middle" font-size="11" fill="#64748b">${escapeHtml(p.label)}</text>`).join('')}
        ${pts.map((p, i) => `<circle class="chart-dot" tabindex="0" role="button" aria-label="${escapeHtml(`${p.label} ${formatCents(p.surplusCents)}`)}" data-idx="${i}" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="5.5" fill="#0f766e" stroke="#ffffff" stroke-width="2" style="cursor:pointer;outline:none;" />`).join('')}
      </svg>
      <div class="svg-tooltip" id="svg-tooltip" role="tooltip"></div>
    `;

    const tip = $('#svg-tooltip');
    const showTip = (dot) => {
      const p = pts[Number(dot.dataset.idx)];
      if (!p) return;
      tip.textContent = `${p.label} 结余 ${formatCents(p.surplusCents)}`;
      const cRect = container.getBoundingClientRect();
      const dRect = dot.getBoundingClientRect();
      const rawLeft = dRect.left - cRect.left + dRect.width / 2;
      const half = (tip.offsetWidth || 110) / 2;
      tip.style.left = `${Math.max(half + 8, Math.min(cRect.width - half - 8, rawLeft)).toFixed(1)}px`;
      tip.style.top = `${Math.max(36, dRect.top - cRect.top).toFixed(1)}px`;
      tip.classList.add('visible');
    };
    const hideTip = () => {
      tip.classList.remove('visible');
      tip.style.left = '';
      tip.style.top = '';
    };

    container.querySelectorAll('.chart-dot').forEach((dot) => {
      dot.addEventListener('mouseenter', () => showTip(dot));
      dot.addEventListener('focus', () => showTip(dot));
      dot.addEventListener('mouseleave', hideTip);
      dot.addEventListener('blur', hideTip);
    });
  }

  function renderAllocationCanvas(summary) {
    const canvas = $('#allocation-canvas');
    const legend = $('#allocation-legend');
    const validRows = summary.budgetRows.filter((r) => r.spentCents > 0);
    const total = validRows.reduce((s, r) => s + r.spentCents, 0);
    const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    const size = 180;
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    const cx = size / 2;
    const cy = size / 2;
    const radius = 66;

    if (total <= 0) {
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 22;
      ctx.stroke();
      ctx.fillStyle = '#64748b';
      ctx.font = '600 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('暂无支出数据', cx, cy);
      legend.innerHTML = '<li class="legend-item"><span>暂无支出数据</span></li>';
      return;
    }

    let angle = -Math.PI / 2;
    legend.innerHTML = '';
    validRows.forEach((row) => {
      const slice = (row.spentCents / total) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, angle, angle + slice);
      ctx.strokeStyle = row.color || '#0f766e';
      ctx.lineWidth = 22;
      ctx.stroke();
      angle += slice;

      const pct = ((row.spentCents / total) * 100).toFixed(1);
      const li = document.createElement('li');
      li.className = 'legend-item';
      li.innerHTML = `
        <span class="legend-left"><i class="legend-dot" style="background:${escapeHtml(row.color || '#0f766e')}"></i>${escapeHtml(row.category)}</span>
        <span class="num">${escapeHtml(formatCents(row.spentCents))} (${pct}%)</span>
      `;
      legend.appendChild(li);
    });

    ctx.fillStyle = '#0f172a';
    ctx.font = '700 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('8 类目支出', cx, cy - 6);
    ctx.fillStyle = '#64748b';
    ctx.font = '500 11px sans-serif';
    ctx.fillText(formatCents(total), cx, cy + 12);
  }

  function renderBudgets(summary) {
    const grid = $('#budget-grid');
    grid.innerHTML = summary.budgetRows.map((b) => {
      const pct = Math.round(b.ratio * 100);
      const widthPct = Math.max(0, Math.min(100, pct));
      const diffCents = b.spentCents - b.limitCents;
      const diffText = diffCents > 0
        ? `超支 ${formatCents(diffCents)}`
        : `剩余 ${formatCents(Math.abs(diffCents))}`;
      return `
        <div class="budget-item" data-budget-cat="${escapeHtml(b.category)}" data-level="${b.level}">
          <div class="budget-top">
            <strong>${escapeHtml(b.category)}</strong>
            <span class="pill pill-${b.level}">${escapeHtml(b.label)}</span>
          </div>
          <div class="progress-track" aria-label="${escapeHtml(b.category)} 预算使用率 ${pct}%">
            <div class="progress-fill fill-${b.level}" style="width:${widthPct}%"></div>
          </div>
          <div class="card-sub num" style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;">
            <span>${escapeHtml(formatCents(b.spentCents))} / ${escapeHtml(formatCents(b.limitCents))} (${pct}%)</span>
            <span>${escapeHtml(diffText)}</span>
          </div>
        </div>
      `;
    }).join('');
  }

  function calcGoalResult(goal) {
    const remainingCents = Math.max(0, goal.targetCents - goal.savedCents);
    if (remainingCents === 0) {
      return { text: '已达成目标（0 个月）', warn: false };
    }
    const monthlyCents = Number.isFinite(goal.monthlyCents) && goal.monthlyCents > 0 ? Math.round(goal.monthlyCents) : 0;
    if (monthlyCents <= 0) {
      return { text: '月存为 ¥0.00，无法预计达成时间', warn: true };
    }
    const months = Math.ceil(remainingCents / monthlyCents);
    const estYm = addMonths(seed.meta.anchorMonth, months);
    return { text: `预计 ${months} 个月后（${estYm}）达成`, warn: false };
  }

  function renderGoals() {
    const list = $('#goals-list');
    list.innerHTML = state.goals.map((g) => {
      const remainingCents = Math.max(0, g.targetCents - g.savedCents);
      const pct = g.targetCents > 0 ? Math.min(100, Math.round((g.savedCents / g.targetCents) * 100)) : 100;
      const done = remainingCents === 0;
      const result = calcGoalResult(g);
      return `
        <div class="goal-card" data-goal-id="${escapeHtml(g.id)}">
          <div class="budget-top">
            <strong>${escapeHtml(g.name)}</strong>
            <span class="pill ${done ? 'pill-normal' : 'pill-income'}">${done ? '已达成' : '进行中'}</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill ${done ? 'fill-normal' : 'fill-warning'}" style="width:${pct}%;background:var(--brand-primary);"></div>
          </div>
          <div class="card-sub num">已存 ${escapeHtml(formatCents(g.savedCents))} / 目标 ${escapeHtml(formatCents(g.targetCents))} (${pct}%) · 剩余 ${escapeHtml(formatCents(remainingCents))}</div>
          <div class="card-sub" style="margin-top:4px;">${escapeHtml(g.note)}</div>
          <div class="goal-calc">
            <label for="goal-input-${escapeHtml(g.id)}">月存金额 (元)：</label>
            <input id="goal-input-${escapeHtml(g.id)}" class="goal-monthly-input" type="number" step="0.01" min="0" data-goal-id="${escapeHtml(g.id)}" value="${(g.monthlyCents / 100).toFixed(2)}" aria-label="${escapeHtml(g.name)} 月存金额(元)" />
            <span class="goal-result ${result.warn ? 'warn' : ''}" id="goal-result-${escapeHtml(g.id)}">${escapeHtml(result.text)}</span>
          </div>
        </div>
      `;
    }).join('');
  }

  function populateCategoryOptions() {
    const filterSelect = $('#filter-category');
    filterSelect.innerHTML = '<option value="all">全部类目</option>';
    const allCats = [...seed.expenseCategories, ...seed.incomeCategories];
    allCats.forEach((cat) => {
      const opt = document.createElement('option');
      opt.value = cat;
      opt.textContent = cat;
      filterSelect.appendChild(opt);
    });
  }

  function populateTxCategorySelect(type, selected) {
    const select = $('#tx-category');
    const cats = type === 'income' ? seed.incomeCategories : seed.expenseCategories;
    select.innerHTML = cats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
    if (selected && cats.includes(selected)) {
      select.value = selected;
    }
  }

  function syncSortHeaders() {
    document.querySelectorAll('th button[data-sort]').forEach((btn) => {
      const th = btn.closest('th');
      const baseLabel = btn.dataset.label || btn.textContent.replace(/\s*[↑↓]$/, '').trim();
      btn.dataset.label = baseLabel;
      if (btn.dataset.sort === state.sortKey) {
        if (th) th.setAttribute('aria-sort', state.sortDir === 'asc' ? 'ascending' : 'descending');
        btn.textContent = `${baseLabel} ${state.sortDir === 'asc' ? '↑' : '↓'}`;
      } else {
        if (th) th.removeAttribute('aria-sort');
        btn.textContent = baseLabel;
      }
    });
  }

  function getFilteredTransactions() {
    const q = state.search.trim().toLowerCase();
    const filtered = state.transactions.filter((tx) => {
      const matchQuery = !q ||
        tx.id.toLowerCase().includes(q) ||
        tx.title.toLowerCase().includes(q) ||
        tx.category.toLowerCase().includes(q) ||
        (tx.note || '').toLowerCase().includes(q);
      const matchCat = state.category === 'all' || tx.category === state.category;
      const matchStatus = state.status === 'all' || tx.status === state.status;
      return matchQuery && matchCat && matchStatus;
    });

    const dir = state.sortDir === 'asc' ? 1 : -1;
    return filtered.sort((a, b) => {
      const va = a[state.sortKey];
      const vb = b[state.sortKey];
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
      return String(va).localeCompare(String(vb), 'zh-CN') * dir;
    });
  }

  function renderLedger() {
    const tbody = $('#tx-tbody');
    const rows = getFilteredTransactions();
    $('#result-count').textContent = `共 ${rows.length} 条（Mock）`;

    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="7" class="empty-state">没有匹配的记账记录，请调整筛选条件。</td></tr>';
      return;
    }

    tbody.innerHTML = rows.map((tx) => {
      const isIncome = tx.type === 'income';
      const sign = isIncome ? '+' : '-';
      const amountCls = isIncome ? 'amount-income' : 'amount-expense';
      const statusLabel = tx.status === 'pending' ? '待核销' : '已入账';
      return `
        <tr data-id="${escapeHtml(tx.id)}">
          <td class="num">${escapeHtml(tx.id)}</td>
          <td class="num">${escapeHtml(tx.date)}</td>
          <td><strong>${escapeHtml(tx.title)}</strong></td>
          <td>${escapeHtml(tx.category)}</td>
          <td><span class="pill pill-${escapeHtml(tx.status)}">${statusLabel}</span></td>
          <td class="num ${amountCls}">${sign}${escapeHtml(formatCents(tx.amountCents))}</td>
          <td>
            <div class="action-group">
              <button type="button" class="btn btn-detail" data-detail-id="${escapeHtml(tx.id)}">详情</button>
              <button type="button" class="btn btn-edit-tx" data-edit-id="${escapeHtml(tx.id)}">编辑</button>
              <button type="button" class="btn btn-danger btn-delete-tx" data-delete-id="${escapeHtml(tx.id)}">删除</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  function openModal(txId) {
    const tx = state.transactions.find((x) => x.id === txId);
    if (!tx) return;
    state.lastFocused = document.activeElement;
    const typeLabel = tx.type === 'income' ? '收入' : '支出';
    const statusLabel = tx.status === 'pending' ? '待核销' : '已入账';
    $('#modal-title').textContent = `${tx.title} (${tx.id})`;
    $('#modal-kv-grid').innerHTML = `
      <div class="modal-kv"><span>交易日期</span><strong>${escapeHtml(tx.date)}</strong></div>
      <div class="modal-kv"><span>收支类型</span><strong>${escapeHtml(typeLabel)}</strong></div>
      <div class="modal-kv"><span>所属类目</span><strong>${escapeHtml(tx.category)}</strong></div>
      <div class="modal-kv"><span>入账状态</span><strong>${escapeHtml(statusLabel)}</strong></div>
      <div class="modal-kv"><span>金额 (元)</span><strong>${escapeHtml(formatCents(tx.amountCents))}</strong></div>
      <div class="modal-kv"><span>整数分 (分)</span><strong>${tx.amountCents} 分</strong></div>
    `;
    $('#modal-note').textContent = tx.note || '（无备注）';
    $('#detail-modal').hidden = false;
    document.body.style.overflow = 'hidden';
    $('#modal-close').focus();
  }

  function closeModal() {
    const modal = $('#detail-modal');
    if (modal.hidden) return;
    modal.hidden = true;
    document.body.style.overflow = '';
    if (state.lastFocused && typeof state.lastFocused.focus === 'function') {
      state.lastFocused.focus();
    }
    state.lastFocused = null;
  }

  function trapModalFocus(e) {
    const modal = $('#detail-modal');
    if (modal.hidden || e.key !== 'Tab') return;
    const focusables = modal.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  function resetTxForm() {
    state.editingId = null;
    const form = $('#tx-form');
    form.reset();
    $('#tx-date').value = '2026-12-25';
    $('#tx-type').value = 'expense';
    populateTxCategorySelect('expense');
    $('#tx-status').value = 'cleared';
    $('#btn-save-tx').textContent = '新增记录';
    $('#btn-cancel-edit').hidden = true;
    $('#tx-form-msg').textContent = '';
  }

  function startEdit(txId) {
    const tx = state.transactions.find((x) => x.id === txId);
    if (!tx) return;
    state.editingId = txId;
    $('#tx-date').value = tx.date;
    $('#tx-title').value = tx.title;
    $('#tx-type').value = tx.type;
    populateTxCategorySelect(tx.type, tx.category);
    $('#tx-amount').value = (tx.amountCents / 100).toFixed(2);
    $('#tx-status').value = tx.status;
    $('#tx-note').value = tx.note || '';
    $('#btn-save-tx').textContent = '保存修改';
    $('#btn-cancel-edit').hidden = false;
    $('#tx-form-msg').textContent = '';
    $('#tx-title').focus();
  }

  function handleTxSubmit(e) {
    e.preventDefault();
    const msgEl = $('#tx-form-msg');
    const date = $('#tx-date').value.trim();
    const title = $('#tx-title').value.trim();
    const type = $('#tx-type').value === 'income' ? 'income' : 'expense';
    const category = $('#tx-category').value;
    const rawAmount = $('#tx-amount').value.trim();
    const status = $('#tx-status').value === 'pending' ? 'pending' : 'cleared';
    const note = $('#tx-note').value.trim();

    if (!date) {
      msgEl.textContent = '请选择交易日期。';
      $('#tx-date').focus();
      return;
    }
    if (title.length < 2) {
      msgEl.textContent = '摘要至少需要 2 个字符。';
      $('#tx-title').focus();
      return;
    }
    const amountCents = parseYuanToCents(rawAmount);
    if (!Number.isFinite(amountCents) || amountCents <= 0) {
      msgEl.textContent = '请输入大于 0 的有效金额（单位：元，最多两位小数）。';
      $('#tx-amount').focus();
      return;
    }
    const validCats = type === 'income' ? seed.incomeCategories : seed.expenseCategories;
    if (!validCats.includes(category)) {
      msgEl.textContent = '请选择有效的类目。';
      return;
    }

    if (state.editingId) {
      const idx = state.transactions.findIndex((t) => t.id === state.editingId);
      if (idx >= 0) {
        state.transactions[idx] = {
          ...state.transactions[idx],
          date,
          title,
          type,
          category,
          status,
          amountCents,
          note: note || '虚构样例：用户编辑更新。'
        };
      }
    } else {
      const id = `TX-${String(state.nextSeq).padStart(3, '0')}`;
      state.nextSeq += 1;
      state.transactions.push({
        id,
        date,
        title,
        type,
        category,
        status,
        amountCents,
        note: note || '虚构样例：用户新增记录。'
      });
    }

    resetTxForm();
    renderAll();
  }

  function deleteTx(txId) {
    const idx = state.transactions.findIndex((t) => t.id === txId);
    if (idx < 0) return;
    state.transactions.splice(idx, 1);
    if (state.editingId === txId) resetTxForm();
    renderAll();
  }

  function bindEvents() {
    $('#tx-type').addEventListener('change', (e) => {
      populateTxCategorySelect(e.target.value);
    });
    $('#tx-form').addEventListener('submit', handleTxSubmit);
    $('#btn-cancel-edit').addEventListener('click', resetTxForm);

    $('#filter-search').addEventListener('input', (e) => {
      state.search = e.target.value;
      renderLedger();
    });
    $('#filter-category').addEventListener('change', (e) => {
      state.category = e.target.value;
      renderLedger();
    });
    $('#filter-status').addEventListener('change', (e) => {
      state.status = e.target.value;
      renderLedger();
    });
    $('#btn-reset').addEventListener('click', () => {
      state.search = '';
      state.category = 'all';
      state.status = 'all';
      $('#filter-search').value = '';
      $('#filter-category').value = 'all';
      $('#filter-status').value = 'all';
      renderLedger();
    });

    document.querySelectorAll('th button[data-sort]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.sort;
        if (state.sortKey === key) {
          state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
        } else {
          state.sortKey = key;
          state.sortDir = 'desc';
        }
        syncSortHeaders();
        renderLedger();
      });
    });

    $('#tx-tbody').addEventListener('click', (e) => {
      const detailBtn = e.target.closest('.btn-detail');
      if (detailBtn) {
        openModal(detailBtn.dataset.detailId);
        return;
      }
      const editBtn = e.target.closest('.btn-edit-tx');
      if (editBtn) {
        startEdit(editBtn.dataset.editId);
        return;
      }
      const delBtn = e.target.closest('.btn-delete-tx');
      if (delBtn) {
        deleteTx(delBtn.dataset.deleteId);
      }
    });

    $('#goals-list').addEventListener('input', (e) => {
      const input = e.target.closest('.goal-monthly-input');
      if (!input) return;
      const goalId = input.dataset.goalId;
      const goal = state.goals.find((g) => g.id === goalId);
      if (!goal) return;
      const cents = parseYuanToCents(input.value.trim());
      goal.monthlyCents = Number.isFinite(cents) && cents > 0 ? cents : 0;
      const result = calcGoalResult(goal);
      const outEl = document.getElementById(`goal-result-${goalId}`);
      if (outEl) {
        outEl.textContent = result.text;
        outEl.classList.toggle('warn', result.warn);
      }
    });

    $('#modal-close').addEventListener('click', closeModal);
    $('#detail-modal').addEventListener('click', (e) => {
      if (e.target === e.currentTarget) closeModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeModal();
      trapModalFocus(e);
    });

    let resizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        const summary = computeSummary();
        renderAllocationCanvas(summary);
        renderTrendSvg(summary);
      }, 120);
    });
    window.addEventListener('beforeunload', () => {
      clearTimeout(resizeTimer);
      document.body.style.overflow = '';
    });
  }

  function renderAll() {
    const summary = computeSummary();
    renderKpis(summary);
    renderTrendSvg(summary);
    renderAllocationCanvas(summary);
    renderBudgets(summary);
    renderGoals();
    renderLedger();
    syncSortHeaders();
  }

  populateCategoryOptions();
  populateTxCategorySelect('expense');
  resetTxForm();
  renderAll();
  bindEvents();

  window.FINANCE_8541_APP = {
    getState: () => {
      const s = computeSummary();
      return {
        transactionCount: state.transactions.length,
        incomeCents: s.incomeCents,
        expenseCents: s.expenseCents,
        surplusCents: s.surplusCents,
        exceededCount: s.exceededCount,
        warningCount: s.warningCount,
        editingId: state.editingId
      };
    },
    computeSummary,
    formatCents,
    parseYuanToCents
  };
})();
