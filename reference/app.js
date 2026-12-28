(function () {
  const seed = window.FINANCE_8541_DATA;
  if (!seed) return;

  const STORAGE_KEY = 'finance8541:v1';
  const STORAGE_VERSION = 1;
  const MAX_AMOUNT_CENTS = 1000000000; // ¥10,000,000.00
  const AS_OF_DATE = '2026-12-28';
  const FIXED_CATEGORIES = new Set(['住房', '通讯']);
  const $ = (sel) => document.querySelector(sel);

  function escapeHtml(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // M6: 纯字符串拆整数/小数位转分，不依赖浮点乘 100
  function parseYuanToCents(raw, allowZero) {
    const str = String(raw ?? '').trim();
    if (!/^\d+(\.\d{1,2})?$/.test(str)) return null;
    const parts = str.split('.');
    const intPart = parts[0];
    const fracPart = (parts[1] || '').padEnd(2, '0');
    const cents = Number.parseInt(intPart, 10) * 100 + Number.parseInt(fracPart, 10);
    if (!Number.isSafeInteger(cents) || cents > MAX_AMOUNT_CENTS) return null;
    if (!allowZero && cents < 1) return null;
    return cents;
  }

  function formatCents(cents) {
    const val = Number(cents);
    const safe = Number.isFinite(val) ? val : 0;
    const sign = safe < 0 ? '-' : '';
    const abs = Math.abs(Math.round(safe));
    const yuan = Math.floor(abs / 100);
    const fen = String(abs % 100).padStart(2, '0');
    return `${sign}${seed.meta.currency}${yuan.toLocaleString('zh-CN')}.${fen}`;
  }

  function addMonths(ym, delta) {
    const parts = ym.split('-').map(Number);
    const total = parts[0] * 12 + (parts[1] - 1) + delta;
    return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
  }

  function diffMonths(fromYm, toYm) {
    const f = fromYm.split('-').map(Number);
    const t = String(toYm || '').split('-').map(Number);
    if (t.length < 2 || !Number.isFinite(t[0]) || !Number.isFinite(t[1])) return NaN;
    return (t[0] - f[0]) * 12 + (t[1] - f[1]);
  }

  function cloneSeedPayload() {
    return {
      version: STORAGE_VERSION,
      transactions: seed.transactions.map((t) => ({ ...t })),
      goals: seed.savingsGoals.map((g) => ({ ...g })),
      budgets: seed.budgets.map((b) => ({ category: b.category, limitCents: b.limitCents, color: b.color })),
      nextSeq: seed.transactions.length + 1,
      anchorMonth: seed.meta.anchorMonth,
      clearedOnly: false
    };
  }

  function isValidMonthStr(v) {
    return typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
  }

  function validatePayload(obj) {
    if (!obj || typeof obj !== 'object' || obj.version !== STORAGE_VERSION) return false;
    if (!Array.isArray(obj.transactions) || !Array.isArray(obj.goals)) return false;
    if (!isValidMonthStr(obj.anchorMonth)) return false;
    const txOk = obj.transactions.every((t) =>
      t && typeof t.id === 'string' && typeof t.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.date) &&
      typeof t.title === 'string' && t.title.length > 0 && t.title.length <= 40 &&
      (t.type === 'income' || t.type === 'expense') && (t.status === 'cleared' || t.status === 'pending') &&
      typeof t.category === 'string' && typeof t.note === 'string' &&
      Number.isSafeInteger(t.amountCents) && t.amountCents > 0
    );
    const goalOk = obj.goals.every((g) =>
      g && typeof g.id === 'string' && typeof g.name === 'string' &&
      Number.isSafeInteger(g.targetCents) && g.targetCents >= 0 &&
      Number.isSafeInteger(g.savedCents) && g.savedCents >= 0 &&
      Number.isSafeInteger(g.monthlyCents) && g.monthlyCents >= 0
    );
    const budgetsOk = obj.budgets === undefined || (Array.isArray(obj.budgets) && obj.budgets.every((b) =>
      b && typeof b.category === 'string' &&
      (b.limitCents === null || (Number.isSafeInteger(b.limitCents) && b.limitCents >= 0))
    ));
    return txOk && goalOk && budgetsOk;
  }

  let storageAvailable = true;
  let initialNotice = '';

  function loadInitialState() {
    const fallback = cloneSeedPayload();
    let raw = null;
    try {
      raw = window.localStorage.getItem(STORAGE_KEY);
    } catch {
      storageAvailable = false;
      initialNotice = '当前浏览器环境禁止本地存储，已降级为内存模式（刷新后修改不会保留）。';
      return fallback;
    }
    if (!raw) return fallback;
    try {
      const parsed = JSON.parse(raw);
      if (!validatePayload(parsed)) {
        initialNotice = '本地缓存结构不符，已自动回退为初始演示数据。';
        return fallback;
      }
      return {
        ...fallback,
        ...parsed,
        budgets: Array.isArray(parsed.budgets) && parsed.budgets.length
          ? parsed.budgets.map((b) => ({ ...b }))
          : fallback.budgets,
        nextSeq: Number.isInteger(parsed.nextSeq) && parsed.nextSeq > 0 ? parsed.nextSeq : parsed.transactions.length + 1
      };
    } catch {
      initialNotice = '本地缓存 JSON 已损坏，已自动回退为初始演示数据。';
      return fallback;
    }
  }

  const loaded = loadInitialState();
  const state = {
    transactions: loaded.transactions.map((t) => ({ ...t })),
    goals: loaded.goals.map((g) => ({ ...g })),
    budgets: loaded.budgets.map((b) => ({ ...b })),
    nextSeq: loaded.nextSeq,
    anchorMonth: loaded.anchorMonth || seed.meta.anchorMonth,
    clearedOnly: Boolean(loaded.clearedOnly),
    editingId: null,
    highlightId: null,
    search: '',
    category: 'all',
    status: 'all',
    sortKey: 'date',
    sortDir: 'desc',
    lastFocused: null,
    toastTimer: null,
    toastAction: null,
    restoreConfirmTimer: null
  };

  function snapshotData() {
    return JSON.parse(JSON.stringify({
      transactions: state.transactions,
      goals: state.goals,
      budgets: state.budgets,
      nextSeq: state.nextSeq
    }));
  }

  function restoreSnapshot(snap) {
    state.transactions = snap.transactions.map((t) => ({ ...t }));
    state.goals = snap.goals.map((g) => ({ ...g }));
    state.budgets = snap.budgets.map((b) => ({ ...b }));
    state.nextSeq = snap.nextSeq;
    state.editingId = null;
    resetTxForm(false);
    persistState();
    renderAll();
  }

  function updateSaveStatus(text, isWarn) {
    const el = $('#save-status');
    el.textContent = text;
    el.className = `save-status${isWarn ? ' warn' : ''}`;
  }

  function persistState(silent) {
    if (!storageAvailable) {
      updateSaveStatus('当前环境无法保存 · 内存模式（刷新不保留）', true);
      return false;
    }
    const payload = {
      version: STORAGE_VERSION,
      transactions: state.transactions,
      goals: state.goals,
      budgets: state.budgets,
      nextSeq: state.nextSeq,
      anchorMonth: state.anchorMonth,
      clearedOnly: state.clearedOnly
    };
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      if (!silent) {
        updateSaveStatus('已保存在此浏览器 · 本地留存开启', false);
      } else if ($('#save-status').textContent.includes('正在加载')) {
        updateSaveStatus('已保存在此浏览器 · 本地留存开启', false);
      }
      return true;
    } catch {
      storageAvailable = false;
      updateSaveStatus('当前环境无法保存 · 内存模式（刷新不保留）', true);
      return false;
    }
  }

  function showToast(message, actionLabel, onAction, duration) {
    const ms = duration || 7000;
    clearTimeout(state.toastTimer);
    state.toastAction = typeof onAction === 'function' ? onAction : null;
    $('#toast-text').textContent = message;
    const btn = $('#btn-toast-action');
    if (actionLabel && state.toastAction) {
      btn.textContent = actionLabel;
      btn.hidden = false;
    } else {
      btn.textContent = '';
      btn.hidden = true;
    }
    $('#app-toast').hidden = false;
    state.toastTimer = setTimeout(() => {
      $('#app-toast').hidden = true;
      state.toastAction = null;
    }, ms);
  }

  function getMonthPaceInfo(ym) {
    const parts = ym.split('-').map(Number);
    const totalDays = new Date(parts[0], parts[1], 0).getDate();
    if (ym === seed.meta.anchorMonth) {
      const asOfDay = Number(AS_OF_DATE.split('-')[2]);
      return {
        totalDays,
        elapsedDays: asOfDay,
        remainingDays: Math.max(1, totalDays - asOfDay + 1),
        pacePct: (asOfDay / totalDays) * 100
      };
    }
    if (ym > seed.meta.anchorMonth) {
      return { totalDays, elapsedDays: 0, remainingDays: totalDays, pacePct: 0 };
    }
    return { totalDays, elapsedDays: totalDays, remainingDays: 1, pacePct: 100 };
  }

  function computeSummary() {
    const monthTxs = state.transactions.filter((t) => t.date.slice(0, 7) === state.anchorMonth);
    const pendingExpenseCents = monthTxs
      .filter((t) => t.status === 'pending' && t.type === 'expense')
      .reduce((s, t) => s + t.amountCents, 0);
    const pendingIncomeCents = monthTxs
      .filter((t) => t.status === 'pending' && t.type === 'income')
      .reduce((s, t) => s + t.amountCents, 0);
    const activeTxs = state.clearedOnly ? monthTxs.filter((t) => t.status === 'cleared') : monthTxs;

    let incomeCents = 0;
    let expenseCents = 0;
    const spentByCat = Object.fromEntries(seed.expenseCategories.map((c) => [c, 0]));

    activeTxs.forEach((tx) => {
      if (tx.type === 'income') incomeCents += tx.amountCents;
      else {
        expenseCents += tx.amountCents;
        if (Object.prototype.hasOwnProperty.call(spentByCat, tx.category)) {
          spentByCat[tx.category] += tx.amountCents;
        }
      }
    });

    const pace = getMonthPaceInfo(state.anchorMonth);
    const budgetRows = state.budgets.map((b) => {
      const colorInfo = seed.budgets.find((sb) => sb.category === b.category);
      const spentCents = spentByCat[b.category] || 0;
      const limitCents = b.limitCents === null || b.limitCents === undefined ? null : Number(b.limitCents);
      let ratio = 0;
      let level = 'normal';
      let label = '正常';
      if (limitCents === null) {
        level = 'unset';
        label = '未设预算';
        ratio = 0;
      } else if (limitCents === 0) {
        level = spentCents > 0 ? 'exceeded' : 'normal';
        label = spentCents > 0 ? '预算为0且有支出' : '预算为0';
        ratio = spentCents > 0 ? 2 : 0;
      } else {
        ratio = spentCents / limitCents;
        level = ratio > 1 ? 'exceeded' : ratio >= 0.8 ? 'warning' : 'normal';
        label = level === 'exceeded' ? '已超支' : level === 'warning' ? '接近上限' : '正常';
      }
      const remaining = limitCents !== null ? limitCents - spentCents : 0;
      const dailySafeCents = limitCents !== null ? Math.floor(Math.max(0, remaining) / pace.remainingDays) : null;
      return {
        category: b.category,
        color: b.color || (colorInfo ? colorInfo.color : '#0f766e'),
        limitCents,
        spentCents,
        remainingCents: remaining,
        dailySafeCents,
        ratio,
        level,
        label,
        fixed: FIXED_CATEGORIES.has(b.category)
      };
    });

    const totalBudgetCents = budgetRows.reduce((s, b) => s + (b.limitCents !== null ? b.limitCents : 0), 0);
    const remainingBudgetCents = totalBudgetCents - expenseCents;
    const safePerDayCents = Math.floor(Math.max(0, remainingBudgetCents) / pace.remainingDays);

    return {
      anchorMonth: state.anchorMonth,
      monthCount: monthTxs.length,
      activeCount: activeTxs.length,
      incomeCents,
      expenseCents,
      surplusCents: incomeCents - expenseCents,
      pendingExpenseCents,
      pendingIncomeCents,
      totalBudgetCents,
      remainingBudgetCents,
      safePerDayCents,
      pace,
      budgetRows,
      exceeded: budgetRows.filter((b) => b.level === 'exceeded'),
      warnings: budgetRows.filter((b) => b.level === 'warning')
    };
  }

  function renderMonthSelector() {
    const months = new Set([seed.meta.anchorMonth, state.anchorMonth]);
    state.transactions.forEach((t) => {
      if (isValidMonthStr(t.date.slice(0, 7))) months.add(t.date.slice(0, 7));
    });
    const sorted = Array.from(months).sort().reverse();
    const sel = $('#month-select');
    sel.innerHTML = sorted.map((m) => `<option value="${m}">${m}</option>`).join('');
    sel.value = state.anchorMonth;
    $('#toggle-cleared-only').checked = state.clearedOnly;
  }

  function renderHeroAndKpis(summary) {
    $('#mock-banner').textContent = seed.meta.disclaimer;
    $('#app-title').textContent = seed.meta.title;
    $('#app-subtitle').textContent = `${state.anchorMonth} 模拟账期 · 整数分精确记账 · 数据仅存于当前浏览器`;
    $('#as-of-label').textContent = state.anchorMonth === seed.meta.anchorMonth ? `截至 ${AS_OF_DATE}` : `历史/未来模拟月 ${state.anchorMonth}`;

    const pendingTotal = summary.pendingExpenseCents + summary.pendingIncomeCents;
    $('#pending-disclosure').textContent = state.clearedOnly
      ? `已排除待核销（支出 ${formatCents(summary.pendingExpenseCents)} / 收入 ${formatCents(summary.pendingIncomeCents)}）`
      : `当前口径含待核销（支出 ${formatCents(summary.pendingExpenseCents)}${summary.pendingIncomeCents ? ' / 收入 ' + formatCents(summary.pendingIncomeCents) : ''}）`;

    $('#safe-spend-label').textContent = `今日安全可花（剩余预算 ${formatCents(Math.max(0, summary.remainingBudgetCents))} ÷ 含今天剩余 ${summary.pace.remainingDays} 天）`;
    $('#safe-spend-value').textContent = formatCents(summary.safePerDayCents);

    const worst = summary.exceeded[0] || summary.warnings[0];
    const budgetUsedPct = summary.totalBudgetCents > 0 ? Math.round((summary.expenseCents / summary.totalBudgetCents) * 100) : 0;
    if (summary.remainingBudgetCents < 0) {
      $('#hero-insight').textContent = `${state.anchorMonth} 支出已超总预算 ${formatCents(Math.abs(summary.remainingBudgetCents))}（已用 ${budgetUsedPct}%）。`;
    } else {
      $('#hero-insight').textContent = `${state.anchorMonth} 总预算 ${formatCents(summary.totalBudgetCents)}，已用 ${budgetUsedPct}%；净结余 ${formatCents(summary.surplusCents)}。`;
    }

    const notes = [];
    if (summary.exceeded.length) {
      notes.push(`已超支：${summary.exceeded.map((b) => `${b.category}（超 ${formatCents(Math.abs(b.remainingCents))}）`).join('、')}`);
    }
    if (summary.warnings.length) {
      notes.push(`接近上限：${summary.warnings.map((b) => `${b.category}（${Math.round(b.ratio * 100)}%）`).join('、')}`);
    }
    if (pendingTotal > 0 && !state.clearedOnly) {
      notes.push(`待核销提示：本月含待核销记录，可勾选右上角“仅统计已入账”`);
    }
    if (!notes.length) notes.push('本月 8 大类目预算均在安全区间内。');
    $('#attention-list').innerHTML = notes.map((n) => `<li>${escapeHtml(n)}</li>`).join('');

    const kpis = [
      { label: `${state.anchorMonth} 模拟总收入`, value: formatCents(summary.incomeCents), meta: state.clearedOnly ? '仅已入账口径' : '含待核销收入口径' },
      { label: `${state.anchorMonth} 模拟总支出`, value: formatCents(summary.expenseCents), meta: `计入 ${summary.activeCount} 笔当月记录` },
      { label: `${state.anchorMonth} 模拟净结余`, value: formatCents(summary.surplusCents), meta: summary.surplusCents >= 0 ? '月度现金流为正' : '本月入不敷出' },
      { label: '预算预警概况', value: `${summary.exceeded.length} 超支 / ${summary.warnings.length} 接近`, meta: '阈值：<80% 正常 · 80–100% 接近 · >100% 超支' }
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
      idx === seed.trendSeries.length - 1
        ? { label: `${state.anchorMonth.slice(5)}月(实时)`, surplusCents: summary.surplusCents }
        : { ...pt }
    );
    const w = 600;
    const h = 220;
    const pad = { top: 22, right: 24, bottom: 32, left: 70 };
    const vals = series.map((d) => d.surplusCents);
    const minVal = Math.min(0, ...vals);
    const maxVal = Math.max(100000, ...vals) * 1.12;
    const span = Math.max(100, maxVal - minVal);
    const innerW = w - pad.left - pad.right;
    const innerH = h - pad.top - pad.bottom;

    const pts = series.map((d, i) => ({
      ...d,
      x: series.length === 1 ? pad.left + innerW / 2 : pad.left + (i * innerW) / (series.length - 1),
      y: h - pad.bottom - ((d.surplusCents - minVal) / span) * innerH
    }));

    const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const baseY = h - pad.bottom - ((0 - minVal) / span) * innerH;
    const areaPath = `${linePath} L${pts[pts.length - 1].x.toFixed(1)},${baseY.toFixed(1)} L${pts[0].x.toFixed(1)},${baseY.toFixed(1)} Z`;

    const grids = [0, 0.5, 1].map((r) => {
      const y = pad.top + r * innerH;
      const yuan = Math.round((maxVal - r * span) / 100);
      return `
        <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${w - pad.right}" y2="${y.toFixed(1)}" stroke="#cbd5e1" stroke-dasharray="4 4" />
        <text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#475569">¥${yuan.toLocaleString('zh-CN')}</text>
      `;
    }).join('');

    container.innerHTML = `
      <svg viewBox="0 0 ${w} ${h}" width="100%" height="220" role="group" aria-label="近6个月模拟净结余走势图">
        <defs>
          <linearGradient id="surplusGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#0f766e" stop-opacity="0.22" />
            <stop offset="100%" stop-color="#0f766e" stop-opacity="0.02" />
          </linearGradient>
        </defs>
        ${grids}
        <path d="${areaPath}" fill="url(#surplusGrad)" />
        <path d="${linePath}" fill="none" stroke="#0f766e" stroke-width="2.5" stroke-linejoin="round" />
        ${pts.map((p) => `<text x="${p.x.toFixed(1)}" y="${h - 8}" text-anchor="middle" font-size="11" fill="#475569">${escapeHtml(p.label.slice(0, 3))}</text>`).join('')}
        <g role="list" aria-label="逐月结余数据点">
          ${pts.map((p, i) => `
            <g class="chart-dot" tabindex="0" role="listitem" data-idx="${i}" aria-label="${escapeHtml(`${p.label} 结余 ${formatCents(p.surplusCents)}`)}">
              <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="14" fill="transparent" />
              <circle class="dot-core" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="5" fill="#0f766e" stroke="#ffffff" stroke-width="2" />
            </g>
          `).join('')}
        </g>
      </svg>
      <div class="svg-tooltip" id="svg-tooltip" role="tooltip"></div>
    `;

    const tip = $('#svg-tooltip');
    const showTip = (el) => {
      const p = pts[Number(el.dataset.idx)];
      if (!p) return;
      tip.textContent = `${p.label} 结余 ${formatCents(p.surplusCents)}`;
      const cRect = container.getBoundingClientRect();
      const dRect = el.getBoundingClientRect();
      const rawLeft = dRect.left - cRect.left + dRect.width / 2;
      const half = (tip.offsetWidth || 120) / 2;
      tip.style.left = `${Math.max(half + 8, Math.min(cRect.width - half - 8, rawLeft)).toFixed(1)}px`;
      tip.style.top = `${Math.max(36, dRect.top - cRect.top).toFixed(1)}px`;
      tip.classList.add('visible');
    };
    const hideTip = () => {
      tip.classList.remove('visible');
      tip.style.left = '';
      tip.style.top = '';
    };

    container.querySelectorAll('.chart-dot').forEach((el) => {
      el.addEventListener('mouseenter', () => showTip(el));
      el.addEventListener('focus', () => showTip(el));
      el.addEventListener('mouseleave', hideTip);
      el.addEventListener('blur', hideTip);
    });

    const first = series[0];
    const last = series[series.length - 1];
    const delta = last.surplusCents - first.surplusCents;
    $('#trend-insight').textContent = `走势结论：${last.label}模拟净结余 ${formatCents(last.surplusCents)}，较 ${first.label}（${formatCents(first.surplusCents)}）${delta >= 0 ? '增加' : '减少'} ${formatCents(Math.abs(delta))}。前 5 月为固定模拟参考值。`;
    $('#trend-table').innerHTML = `
      <thead><tr>${series.map((s) => `<th scope="col">${escapeHtml(s.label.slice(0, 3))}</th>`).join('')}</tr></thead>
      <tbody><tr>${series.map((s) => `<td class="num">${escapeHtml(formatCents(s.surplusCents))}</td>`).join('')}</tr></tbody>
    `;
  }

  function renderAllocationCanvas(summary) {
    const canvas = $('#allocation-canvas');
    const legend = $('#allocation-legend');
    const sorted = [...summary.budgetRows].sort((a, b) => b.spentCents - a.spentCents);
    const total = sorted.reduce((s, r) => s + r.spentCents, 0);
    $('#donut-center-total').textContent = formatCents(total);

    const top = sorted[0];
    const topPct = total > 0 && top ? ((top.spentCents / total) * 100).toFixed(1) : '0.0';
    canvas.setAttribute('aria-label', total > 0
      ? `8大类目支出占比图：${state.anchorMonth} 总支出 ${formatCents(total)}，占比最高为${top.category}（${topPct}%），完整金额与百分比见右侧图例。`
      : `8大类目支出占比图：${state.anchorMonth} 当前统计口径下暂无支出数据。`);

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
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 22;
      ctx.stroke();
      legend.innerHTML = '<li class="legend-item"><span>当前统计口径下暂无支出</span></li>';
      return;
    }

    let angle = -Math.PI / 2;
    legend.innerHTML = '';
    sorted.forEach((seg) => {
      const slice = (seg.spentCents / total) * Math.PI * 2;
      if (slice > 0) {
        ctx.beginPath();
        ctx.arc(cx, cy, radius, angle, angle + slice);
        ctx.strokeStyle = seg.color;
        ctx.lineWidth = 22;
        ctx.stroke();
        // 白色分隔线提升小扇区辨识度
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(angle) * (radius - 12), cy + Math.sin(angle) * (radius - 12));
        ctx.lineTo(cx + Math.cos(angle) * (radius + 12), cy + Math.sin(angle) * (radius + 12));
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.2;
        ctx.stroke();
        angle += slice;
      }
      const pct = ((seg.spentCents / total) * 100).toFixed(1);
      const li = document.createElement('li');
      li.className = 'legend-item';
      li.innerHTML = `
        <span class="legend-left"><i class="legend-dot" style="background:${escapeHtml(seg.color)}"></i>${escapeHtml(seg.category)}</span>
        <span class="num">${escapeHtml(formatCents(seg.spentCents))} (${pct}%)</span>
      `;
      legend.appendChild(li);
    });
  }

  function renderBudgets(summary) {
    const pacePct = Math.min(100, Math.max(0, summary.pace.pacePct));
    $('#budget-grid').innerHTML = summary.budgetRows.map((b) => {
      const pct = b.limitCents === null ? 0 : Math.round(b.ratio * 100);
      const barWidth = Math.min(100, Math.max(0, pct));
      const limitDisplay = b.limitCents === null ? '未设预算' : formatCents(b.limitCents);
      const limitInputVal = b.limitCents === null ? '' : (b.limitCents / 100).toFixed(2);
      const remainText = b.limitCents === null
        ? '留空可设为未设预算；0 表示预算为 0'
        : b.remainingCents >= 0
          ? `剩余 ${formatCents(b.remainingCents)}`
          : `已超支 ${formatCents(Math.abs(b.remainingCents))}`;
      const dailyText = b.limitCents === null
        ? '设置预算后可估算每日安全可花'
        : b.fixed
          ? '固定账单类 · 不按日均节奏判断'
          : `剩余安全可花 ${formatCents(b.dailySafeCents)}/天`;
      return `
        <div class="budget-item" data-budget-cat="${escapeHtml(b.category)}" data-level="${b.level}">
          <div class="budget-top">
            <strong>${escapeHtml(b.category)}${b.fixed ? '<span class="tag-fixed">固定账单</span>' : ''}</strong>
            <span class="pill pill-${b.level}">${escapeHtml(b.label)}${b.limitCents !== null && b.limitCents > 0 ? ` (${pct}%)` : ''}</span>
          </div>
          <div class="progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100, Math.max(0, pct))}" aria-label="${escapeHtml(`${b.category} 预算使用率 ${pct}%，状态${b.label}`)}">
            <div class="progress-fill fill-${b.level}" style="width:${barWidth}%"></div>
            <span class="pace-tick" style="left:${pacePct.toFixed(1)}%" title="本月时间进度 ${Math.round(pacePct)}%"></span>
          </div>
          <div class="card-sub num" style="margin-top:6px;">已用 ${escapeHtml(formatCents(b.spentCents))} / 预算 ${escapeHtml(limitDisplay)}</div>
          <div class="card-sub">${escapeHtml(remainText)}</div>
          <div class="card-sub">${escapeHtml(dailyText)}</div>
          <div class="budget-limit-row">
            <label for="limit-input-${escapeHtml(b.category)}">预算上限(元)：</label>
            <input id="limit-input-${escapeHtml(b.category)}" class="budget-limit-input" type="text" inputmode="decimal" data-budget-cat="${escapeHtml(b.category)}" value="${limitInputVal}" placeholder="留空=未设" aria-label="${escapeHtml(b.category)} 预算上限(元)" />
          </div>
        </div>
      `;
    }).join('');
  }

  function computeGoalProjection(goal, rawInput) {
    const remaining = Math.max(0, goal.targetCents - goal.savedCents);
    if (remaining === 0) return { warn: false, text: '已达成目标（0 个月）' };
    const str = String(rawInput ?? '').trim();
    if (str === '') return { warn: true, text: '请输入月存金额以估算达成时间' };
    if (str.startsWith('-')) return { warn: true, text: '月存金额不能为负数' };
    if (!/^\d+(\.\d{1,2})?$/.test(str)) return { warn: true, text: '请输入有效金额（最多两位小数）' };
    const cents = parseYuanToCents(str, true);
    if (cents === null) return { warn: true, text: '金额超出单笔上限 ¥10,000,000' };
    if (cents === 0) return { warn: true, text: '月存为 ¥0.00，无法预计达成时间' };
    const months = Math.ceil(remaining / cents);
    if (months > 600) return { warn: true, text: `周期过长（约需 ${months} 个月，超过 50 年），建议提高月存` };
    return { warn: false, text: `预计还需 ${months} 个月（约 ${addMonths(seed.meta.anchorMonth, months)} 达成）` };
  }

  function computeReverseMonthly(goal, targetMonth) {
    const remaining = Math.max(0, goal.targetCents - goal.savedCents);
    if (remaining === 0) return '';
    if (!targetMonth) return '';
    const months = diffMonths(seed.meta.anchorMonth, targetMonth);
    if (!Number.isFinite(months) || months <= 0) return '目标月份需晚于 2026-12';
    return `目标月份 ${targetMonth}（${months} 个月）需每月存 ${formatCents(Math.ceil(remaining / months))}`;
  }

  function renderGoals() {
    $('#goals-list').innerHTML = state.goals.map((g) => {
      const remaining = Math.max(0, g.targetCents - g.savedCents);
      const done = remaining === 0;
      const pct = g.targetCents > 0 ? Math.min(100, Math.round((g.savedCents / g.targetCents) * 100)) : 100;
      const inputVal = (g.monthlyCents / 100).toFixed(2);
      const proj = computeGoalProjection(g, inputVal);
      return `
        <div class="goal-card" data-goal-id="${escapeHtml(g.id)}">
          <div class="budget-top">
            <strong>${escapeHtml(g.name)}</strong>
            <span class="pill ${done ? 'pill-normal' : 'pill-income'}">${done ? '已达成' : '进行中'} · ${pct}%</span>
          </div>
          <div class="progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="${escapeHtml(`${g.name} 储蓄进度 ${pct}%`)}">
            <div class="progress-fill fill-normal" style="width:${pct}%"></div>
          </div>
          <div class="card-sub num">已存 ${escapeHtml(formatCents(g.savedCents))} / 目标 ${escapeHtml(formatCents(g.targetCents))} · 剩余 ${escapeHtml(formatCents(remaining))}</div>
          <div class="card-sub" style="margin-top:3px;">${escapeHtml(g.note)}</div>
          <div class="goal-calc">
            <label for="goal-input-${escapeHtml(g.id)}">月存(元)：</label>
            <input id="goal-input-${escapeHtml(g.id)}" class="goal-monthly-input" data-goal-id="${escapeHtml(g.id)}" type="text" inputmode="decimal" value="${inputVal}" ${done ? 'disabled' : ''} aria-label="${escapeHtml(g.name)} 月存金额(元)" />
            <span class="goal-result ${proj.warn ? 'warn' : ''}" id="goal-result-${escapeHtml(g.id)}" aria-live="polite">${escapeHtml(proj.text)}</span>
          </div>
          <div class="goal-calc" style="margin-top:6px;">
            <label for="goal-month-${escapeHtml(g.id)}" style="font-size:12px;">目标月份：</label>
            <input id="goal-month-${escapeHtml(g.id)}" class="goal-target-month" data-goal-id="${escapeHtml(g.id)}" type="month" value="" min="${addMonths(seed.meta.anchorMonth, 1)}" ${done ? 'disabled' : ''} />
          </div>
          <div class="goal-reverse" id="goal-reverse-${escapeHtml(g.id)}" aria-live="polite"></div>
        </div>
      `;
    }).join('');
  }

  function populateCategoryOptions() {
    const filterSelect = $('#filter-category');
    const current = state.category;
    filterSelect.innerHTML = '<option value="all">全部类目</option>';
    [...seed.expenseCategories, ...seed.incomeCategories].forEach((cat) => {
      const opt = document.createElement('option');
      opt.value = cat;
      opt.textContent = cat;
      filterSelect.appendChild(opt);
    });
    filterSelect.value = [...seed.expenseCategories, ...seed.incomeCategories].includes(current) ? current : 'all';
  }

  function populateTxCategorySelect(type, selected) {
    const select = $('#tx-category');
    const cats = type === 'income' ? seed.incomeCategories : seed.expenseCategories;
    select.innerHTML = cats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
    if (selected && cats.includes(selected)) select.value = selected;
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

  function signedAmountCents(tx) {
    return tx.type === 'income' ? tx.amountCents : -tx.amountCents;
  }

  function numericIdVal(id) {
    const m = String(id).match(/(\d+)$/);
    return m ? Number(m[1]) : 0;
  }

  function getFilteredTransactions() {
    const q = state.search.trim().toLowerCase();
    const filtered = state.transactions.filter((tx) => {
      const signedStr = `${signedAmountCents(tx) / 100}`.toLowerCase();
      const plainAmount = (tx.amountCents / 100).toFixed(2).toLowerCase();
      const typeText = tx.type === 'income' ? '收入' : '支出';
      const matchQuery = !q ||
        tx.id.toLowerCase().includes(q) ||
        tx.title.toLowerCase().includes(q) ||
        tx.category.toLowerCase().includes(q) ||
        (tx.note || '').toLowerCase().includes(q) ||
        tx.date.includes(q) ||
        typeText.includes(q) ||
        signedStr.includes(q) ||
        plainAmount.includes(q);
      const matchCat = state.category === 'all' || tx.category === state.category;
      const matchStatus = state.status === 'all' || tx.status === state.status;
      return matchQuery && matchCat && matchStatus;
    });

    const dir = state.sortDir === 'asc' ? 1 : -1;
    return filtered.sort((a, b) => {
      if (state.sortKey === 'amountCents') {
        return (signedAmountCents(a) - signedAmountCents(b)) * dir;
      }
      if (state.sortKey === 'id') {
        return (numericIdVal(a.id) - numericIdVal(b.id)) * dir;
      }
      const va = a[state.sortKey];
      const vb = b[state.sortKey];
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
      return String(va).localeCompare(String(vb), 'zh-CN') * dir;
    });
  }

  function renderLedger() {
    const tbody = $('#tx-tbody');
    const rows = getFilteredTransactions();
    $('#result-count').textContent = `显示 ${rows.length} / ${state.transactions.length} 笔（Mock）`;

    let subIncome = 0;
    let subExpense = 0;
    rows.forEach((r) => {
      if (r.type === 'income') subIncome += r.amountCents;
      else subExpense += r.amountCents;
    });
    $('#filter-summary').textContent = `当前筛选结果：${rows.length} 笔 · 收入合计 ${formatCents(subIncome)} · 支出合计 ${formatCents(subExpense)} · 净额 ${formatCents(subIncome - subExpense)}`;

    if (!state.transactions.length) {
      tbody.innerHTML = `
        <tr class="empty-row"><td colspan="7" class="empty-cell">
          <div class="empty-box">
            <p>当前没有任何记账记录。可以新增第一笔交易，或恢复初始 24 笔演示数据。</p>
            <div class="empty-actions">
              <button type="button" class="btn btn-primary" id="empty-add-first">添加第一笔</button>
              <button type="button" class="btn" id="empty-restore-demo">恢复演示数据</button>
            </div>
          </div>
        </td></tr>`;
      $('#empty-add-first')?.addEventListener('click', () => {
        $('#tx-form-details').open = true;
        $('#tx-title').focus();
      });
      $('#empty-restore-demo')?.addEventListener('click', () => triggerRestoreDemo(true));
      return;
    }

    if (!rows.length) {
      tbody.innerHTML = `
        <tr class="empty-row"><td colspan="7" class="empty-cell">
          <div class="empty-box">
            <p>没有符合当前搜索与筛选条件的交易记录（台账中共 ${state.transactions.length} 笔）。</p>
            <div class="empty-actions">
              <button type="button" class="btn btn-primary" id="empty-clear-filters">清除筛选条件</button>
            </div>
          </div>
        </td></tr>`;
      $('#empty-clear-filters')?.addEventListener('click', resetFiltersAndSort);
      return;
    }

    tbody.innerHTML = rows.map((tx) => {
      const isIncome = tx.type === 'income';
      const sign = isIncome ? '+' : '-';
      const amountCls = isIncome ? 'amount-income' : 'amount-expense';
      const statusLabel = tx.status === 'pending' ? '待核销' : '已入账';
      const rowCls = tx.id === state.editingId ? ' class="is-editing"' : (tx.id === state.highlightId ? ' class="is-highlighted"' : '');
      return `
        <tr data-id="${escapeHtml(tx.id)}"${rowCls}>
          <td class="num" data-label="编号">${escapeHtml(tx.id)}</td>
          <td class="num" data-label="日期">${escapeHtml(tx.date)}</td>
          <td data-label="摘要"><span class="title-cell" title="${escapeHtml(tx.title)}">${escapeHtml(tx.title)}</span></td>
          <td data-label="类目">${escapeHtml(tx.category)}</td>
          <td data-label="状态"><span class="pill pill-${escapeHtml(tx.status)}">${statusLabel}</span></td>
          <td class="num ${amountCls}" data-label="金额">${sign}${escapeHtml(formatCents(tx.amountCents))}</td>
          <td class="action-td" data-label="操作">
            <div class="action-group">
              <button type="button" class="btn btn-detail" data-detail-id="${escapeHtml(tx.id)}">详情</button>
              <button type="button" class="btn btn-edit-tx" data-edit-id="${escapeHtml(tx.id)}">编辑</button>
              <button type="button" class="btn btn-danger btn-delete-tx" data-delete-id="${escapeHtml(tx.id)}" aria-label="删除 ${escapeHtml(tx.id)} ${escapeHtml(tx.title)}">删除</button>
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
    $('#modal-note').textContent = tx.note ? `备注：${tx.note}` : '备注：（未填写）';
    $('#detail-modal').hidden = false;
    document.body.style.overflow = 'hidden';
    $('#modal-close').focus();
  }

  function closeModal() {
    const modal = $('#detail-modal');
    if (modal.hidden) return;
    modal.hidden = true;
    document.body.style.overflow = '';
    if (state.lastFocused && document.contains(state.lastFocused) && typeof state.lastFocused.focus === 'function') {
      state.lastFocused.focus();
    } else {
      $('#ledger-heading')?.focus();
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

  function clearFieldErrors() {
    ['date', 'title', 'category', 'amount', 'note'].forEach((k) => {
      const err = $(`#err-${k}`);
      if (err) err.textContent = '';
    });
    ['#tx-date', '#tx-title', '#tx-category', '#tx-amount', '#tx-note'].forEach((s) => {
      $(s)?.removeAttribute('aria-invalid');
    });
  }

  function resetTxForm(render) {
    state.editingId = null;
    $('#tx-form').reset();
    $('#tx-date').value = `${state.anchorMonth}-25`;
    $('#tx-type').value = 'expense';
    populateTxCategorySelect('expense');
    $('#tx-status').value = 'cleared';
    $('#btn-save-tx').textContent = '新增记录';
    $('#btn-cancel-edit').hidden = true;
    $('#edit-banner').hidden = true;
    clearFieldErrors();
    updateDateWarning();
    if (render !== false) renderLedger();
  }

  function updateDateWarning() {
    const d = $('#tx-date').value.trim();
    const warnEl = $('#warn-date');
    if (d && d.slice(0, 7) !== state.anchorMonth) {
      warnEl.textContent = `提示：该日期属于 ${d.slice(0, 7)}，不计入当前统计月 ${state.anchorMonth} 的 KPI 与预算（可在统计月份下拉切换查看）。`;
    } else {
      warnEl.textContent = '';
    }
  }

  function startEdit(txId) {
    const tx = state.transactions.find((x) => x.id === txId);
    if (!tx) return;
    state.editingId = txId;
    $('#tx-form-details').open = true;
    $('#tx-date').value = tx.date;
    $('#tx-title').value = tx.title;
    $('#tx-type').value = tx.type;
    populateTxCategorySelect(tx.type, tx.category);
    $('#tx-amount').value = (tx.amountCents / 100).toFixed(2);
    $('#tx-status').value = tx.status;
    $('#tx-note').value = tx.note || '';
    $('#btn-save-tx').textContent = '保存修改';
    $('#btn-cancel-edit').hidden = false;
    $('#edit-banner').hidden = false;
    $('#edit-banner-text').textContent = `正在编辑 ${tx.id}「${tx.title}」 · 保存后写回本条记录`;
    clearFieldErrors();
    updateDateWarning();
    renderLedger();
    $('#tx-title').focus();
  }

  function setFieldError(fieldId, errId, msg) {
    const field = $(fieldId);
    const err = $(errId);
    if (err) err.textContent = msg || '';
    if (field) {
      if (msg) field.setAttribute('aria-invalid', 'true');
      else field.removeAttribute('aria-invalid');
    }
  }

  function handleTxSubmit(e) {
    e.preventDefault();
    clearFieldErrors();
    const date = $('#tx-date').value.trim();
    const titleRaw = $('#tx-title').value;
    const title = titleRaw.trim();
    const type = $('#tx-type').value === 'income' ? 'income' : 'expense';
    const category = $('#tx-category').value;
    const rawAmount = $('#tx-amount').value.trim();
    const status = $('#tx-status').value === 'pending' ? 'pending' : 'cleared';
    const noteRaw = $('#tx-note').value;
    const note = noteRaw.trim();

    let firstInvalid = null;
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setFieldError('#tx-date', '#err-date', '请选择有效的交易日期。');
      firstInvalid = firstInvalid || '#tx-date';
    }
    if (title.length < 2 || title.length > 40 || titleRaw.length > 40) {
      setFieldError('#tx-title', '#err-title', '摘要长度需为 2–40 个字符。');
      firstInvalid = firstInvalid || '#tx-title';
    }
    const amountCents = parseYuanToCents(rawAmount, false);
    if (amountCents === null) {
      const msg = /^\d+(\.\d{3,})$/.test(rawAmount)
        ? '金额最多保留两位小数，请精确到分（如 12.34）。'
        : '请输入 0.01 至 10,000,000.00 之间的有效金额。';
      setFieldError('#tx-amount', '#err-amount', msg);
      firstInvalid = firstInvalid || '#tx-amount';
    }
    const validCats = type === 'income' ? seed.incomeCategories : seed.expenseCategories;
    if (!validCats.includes(category)) {
      setFieldError('#tx-category', '#err-category', '所选类目与收支类型不匹配。');
      firstInvalid = firstInvalid || '#tx-category';
    }
    if (noteRaw.length > 100) {
      setFieldError('#tx-note', '#err-note', '备注不能超过 100 个字符。');
      firstInvalid = firstInvalid || '#tx-note';
    }

    if (firstInvalid) {
      $(firstInvalid)?.focus();
      return;
    }

    let savedId = state.editingId;
    if (state.editingId) {
      const idx = state.transactions.findIndex((t) => t.id === state.editingId);
      if (idx >= 0) {
        state.transactions[idx] = {
          ...state.transactions[idx],
          date, title, type, category, status, amountCents, note
        };
      }
    } else {
      savedId = `TX-${String(state.nextSeq).padStart(3, '0')}`;
      state.nextSeq += 1;
      state.transactions.push({
        id: savedId, date, title, type, category, status, amountCents, note
      });
    }

    // 若新增/编辑的记录不属于当前统计月且属于当月以外的月份，明确提示口径
    const savedMonth = date.slice(0, 7);
    const crossMonth = savedMonth !== state.anchorMonth;
    resetTxForm(false);
    persistState();
    renderAll();

    const rowBtn = document.querySelector(`#tx-tbody tr[data-id="${savedId}"] .btn-detail`);
    if (rowBtn) rowBtn.focus();
    else $('#ledger-heading')?.focus();

    const scopeNote = crossMonth ? `（属 ${savedMonth}，不计入当前 ${state.anchorMonth} KPI）` : '';
    showToast(
      `已保存 ${savedId}「${title}」 ${formatCents(amountCents)}${scopeNote}`,
      '查看该记录',
      () => {
        state.search = '';
        state.category = 'all';
        state.status = 'all';
        $('#filter-search').value = '';
        $('#filter-category').value = 'all';
        $('#filter-status').value = 'all';
        state.highlightId = savedId;
        renderLedger();
        const targetBtn = document.querySelector(`#tx-tbody tr[data-id="${savedId}"] .btn-detail`);
        if (targetBtn) {
          targetBtn.scrollIntoView({ block: 'center' });
          targetBtn.focus();
        }
      },
      7000
    );
  }

  function deleteTx(txId, triggerBtn) {
    const index = state.transactions.findIndex((t) => t.id === txId);
    if (index < 0) return;
    const removed = { ...state.transactions[index] };
    // 删除前捕获相邻行定位（用于不撤销时焦点移动）
    const visibleBefore = getFilteredTransactions();
    const visIndex = visibleBefore.findIndex((t) => t.id === txId);
    const neighborCandidate = visibleBefore[visIndex + 1] || visibleBefore[visIndex - 1] || null;

    state.transactions.splice(index, 1);
    if (state.editingId === txId) resetTxForm(false);
    persistState();
    renderAll();

    const focusNeighborDelete = () => {
      const rowsNow = getFilteredTransactions();
      if (rowsNow.length) {
        const target = neighborCandidate && rowsNow.some((r) => r.id === neighborCandidate.id)
          ? neighborCandidate.id
          : rowsNow[Math.min(Math.max(0, visIndex - 1), rowsNow.length - 1)].id;
        const btn = document.querySelector(`#tx-tbody tr[data-id="${target}"] .btn-delete-tx`)
          || document.querySelector(`#tx-tbody tr[data-id="${target}"] .btn-detail`);
        if (btn) {
          btn.focus();
          return;
        }
      }
      $('#ledger-heading')?.focus();
    };
    focusNeighborDelete();

    showToast(
      `已删除 ${removed.id}「${removed.title}」${formatCents(removed.amountCents)}，可撤销`,
      '撤销删除',
      () => {
        state.transactions.splice(Math.min(index, state.transactions.length), 0, removed);
        persistState();
        renderAll();
        state.highlightId = removed.id;
        renderLedger();
        const restoredBtn = document.querySelector(`#tx-tbody tr[data-id="${removed.id}"] .btn-detail`);
        if (restoredBtn) {
          restoredBtn.scrollIntoView({ block: 'center' });
          restoredBtn.focus();
        } else {
          $('#ledger-heading')?.focus();
        }
        $('#app-toast').hidden = true;
      },
      7000
    );
  }

  function resetFiltersAndSort() {
    state.search = '';
    state.category = 'all';
    state.status = 'all';
    state.sortKey = 'date';
    state.sortDir = 'desc';
    $('#filter-search').value = '';
    $('#filter-category').value = 'all';
    $('#filter-status').value = 'all';
    syncSortHeaders();
    renderLedger();
  }

  function triggerRestoreDemo(skipConfirm) {
    const btn = $('#btn-restore-demo');
    if (!skipConfirm && btn.dataset.confirming !== '1') {
      btn.dataset.confirming = '1';
      btn.textContent = '确认覆盖本地修改？再次点击确认';
      btn.classList.add('btn-danger');
      clearTimeout(state.restoreConfirmTimer);
      state.restoreConfirmTimer = setTimeout(() => {
        btn.dataset.confirming = '0';
        btn.textContent = '恢复演示数据';
        btn.classList.remove('btn-danger');
      }, 5000);
      return;
    }

    clearTimeout(state.restoreConfirmTimer);
    btn.dataset.confirming = '0';
    btn.textContent = '恢复演示数据';
    btn.classList.remove('btn-danger');

    const beforeSnap = snapshotData();
    const fresh = cloneSeedPayload();
    state.transactions = fresh.transactions;
    state.goals = fresh.goals;
    state.budgets = fresh.budgets;
    state.nextSeq = fresh.nextSeq;
    state.editingId = null;
    state.highlightId = null;
    resetFiltersAndSort();
    resetTxForm(false);
    persistState();
    renderAll();

    showToast('已恢复初始 24 笔演示数据、8 项预算与 3 个储蓄目标', '撤销恢复', () => {
      restoreSnapshot(beforeSnap);
      $('#app-toast').hidden = true;
    }, 8000);
  }

  function bindEvents() {
    $('#tx-type').addEventListener('change', (e) => populateTxCategorySelect(e.target.value));
    $('#tx-date').addEventListener('input', updateDateWarning);
    $('#tx-form').addEventListener('submit', handleTxSubmit);
    $('#btn-cancel-edit').addEventListener('click', () => resetTxForm());
    $('#btn-banner-cancel').addEventListener('click', () => resetTxForm());
    $('#btn-restore-demo').addEventListener('click', () => triggerRestoreDemo(false));

    $('#month-select').addEventListener('change', (e) => {
      state.anchorMonth = e.target.value;
      resetTxForm(false);
      persistState();
      renderAll();
    });
    $('#toggle-cleared-only').addEventListener('change', (e) => {
      state.clearedOnly = e.target.checked;
      persistState();
      renderAll();
    });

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
    $('#btn-reset').addEventListener('click', resetFiltersAndSort);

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
      if (detailBtn) { openModal(detailBtn.dataset.detailId); return; }
      const editBtn = e.target.closest('.btn-edit-tx');
      if (editBtn) { startEdit(editBtn.dataset.editId); return; }
      const delBtn = e.target.closest('.btn-delete-tx');
      if (delBtn) { deleteTx(delBtn.dataset.deleteId, delBtn); }
    });

    $('#budget-grid').addEventListener('change', (e) => {
      const input = e.target.closest('.budget-limit-input');
      if (!input) return;
      const cat = input.dataset.budgetCat;
      const b = state.budgets.find((x) => x.category === cat);
      if (!b) return;
      const raw = input.value.trim();
      if (raw === '') {
        b.limitCents = null; // 区分未设预算
      } else {
        const cents = parseYuanToCents(raw, true);
        if (cents === null) {
          showToast(`预算上限输入无效（请输入 0 至 10,000,000 之间的金额或留空）`, '', null, 4000);
          renderBudgets(computeSummary());
          return;
        }
        b.limitCents = cents;
      }
      persistState();
      renderAll();
    });

    $('#goals-list').addEventListener('input', (e) => {
      const monthlyInput = e.target.closest('.goal-monthly-input');
      if (monthlyInput) {
        const goal = state.goals.find((g) => g.id === monthlyInput.dataset.goalId);
        if (!goal) return;
        const cents = parseYuanToCents(monthlyInput.value.trim(), true);
        goal.monthlyCents = cents !== null && cents >= 0 ? cents : 0;
        const outEl = document.getElementById(`goal-result-${goal.id}`);
        const proj = computeGoalProjection(goal, monthlyInput.value);
        if (outEl) {
          outEl.textContent = proj.text;
          outEl.classList.toggle('warn', proj.warn);
        }
        persistState(true);
        return;
      }
      const monthInput = e.target.closest('.goal-target-month');
      if (monthInput) {
        const goal = state.goals.find((g) => g.id === monthInput.dataset.goalId);
        if (!goal) return;
        const revEl = document.getElementById(`goal-reverse-${goal.id}`);
        if (revEl) revEl.textContent = computeReverseMonthly(goal, monthInput.value);
      }
    });

    $('#btn-toast-action').addEventListener('click', () => {
      const action = state.toastAction;
      if (action) action();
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
      clearTimeout(state.toastTimer);
      clearTimeout(state.restoreConfirmTimer);
      document.body.style.overflow = '';
    });
  }

  function renderAll() {
    renderMonthSelector();
    const summary = computeSummary();
    renderHeroAndKpis(summary);
    renderTrendSvg(summary);
    renderAllocationCanvas(summary);
    renderBudgets(summary);
    renderGoals();
    populateCategoryOptions();
    renderLedger();
    syncSortHeaders();
  }

  resetTxForm(false);
  renderAll();
  bindEvents();
  persistState(true);

  if (initialNotice) {
    updateSaveStatus(initialNotice, true);
    showToast(initialNotice, '', null, 8000);
  }

  window.FINANCE_8541_APP = {
    STORAGE_KEY,
    getState: () => {
      const s = computeSummary();
      return {
        transactionCount: state.transactions.length,
        anchorMonth: state.anchorMonth,
        clearedOnly: state.clearedOnly,
        monthCount: s.monthCount,
        incomeCents: s.incomeCents,
        expenseCents: s.expenseCents,
        surplusCents: s.surplusCents,
        pendingExpenseCents: s.pendingExpenseCents,
        exceededCount: s.exceeded.length,
        warningCount: s.warnings.length,
        safePerDayCents: s.safePerDayCents,
        editingId: state.editingId,
        storageAvailable
      };
    },
    computeSummary,
    formatCents,
    parseYuanToCents,
    validatePayload
  };
})();
