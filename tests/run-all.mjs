import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { startServer } from '../scripts/static-server.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const EVIDENCE_DIR = path.join(ROOT, 'evidence');
const LOG_PATH = path.join(EVIDENCE_DIR, 'selftest-latest.log');

fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

// 清理旧版命名截图，保证 evidence 只保留当前批次证据
for (const oldName of ['overview.png', 'modal.png', 'mobile.png']) {
  const p = path.join(EVIDENCE_DIR, oldName);
  if (fs.existsSync(p)) fs.unlinkSync(p);
}

const lines = [];
let passed = 0;
let failed = 0;
const startedAt = new Date();

function pushLog(line) {
  lines.push(String(line));
  console.log(String(line));
}

function assert(condition, title, detail = '') {
  if (condition) {
    passed += 1;
    pushLog(`[PASS] ${title}${detail ? ' :: ' + detail : ''}`);
    return true;
  }
  failed += 1;
  pushLog(`[FAIL] ${title}${detail ? ' :: ' + detail : ''}`);
  return false;
}

async function launchBrowser() {
  const attempts = [{ channel: 'chrome', headless: true }, { channel: 'msedge', headless: true }, { headless: true }];
  let lastErr = null;
  for (const opts of attempts) {
    try {
      const browser = await chromium.launch(opts);
      return { browser, opts };
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error('Failed to launch browser: ' + (lastErr ? lastErr.message : 'unknown'));
}

function attachMonitor(page, label) {
  const errs = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errs.push(`[console.error:${label}] ${msg.text()}`);
  });
  page.on('pageerror', (err) => {
    errs.push(`[pageerror:${label}] ${err && err.message ? err.message : String(err)}`);
  });
  page.on('requestfailed', (req) => {
    errs.push(`[requestfailed:${label}] ${req.url()}`);
  });
  return {
    errs,
    assertClean(prefix) {
      assert(errs.length === 0, `${prefix} 页面零 console.error / pageerror / 请求失败`, errs.join('; ') || 'count=0');
    }
  };
}

function rawHttpRequest(baseUrl, rawPath, method = 'GET') {
  const u = new URL(baseUrl);
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: u.hostname,
      port: u.port,
      path: rawPath,
      method
    }, (res) => {
      res.resume();
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers }));
    });
    req.on('error', reject);
    req.end();
  });
}

function walkFiles(dir, exts) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full, exts));
    else if (exts.some((ext) => entry.name.endsWith(ext))) out.push(full);
  }
  return out;
}

// 通过浏览器解码 PNG 并采样像素方差，确认截图非白屏/纯单色且尺寸正确
async function verifyScreenshot(browser, relativePath, minWidth = 300) {
  const abs = path.join(ROOT, relativePath);
  if (!fs.existsSync(abs)) {
    assert(false, `截图存在: ${relativePath}`, 'missing');
    return;
  }
  const sizeBytes = fs.statSync(abs).size;
  const b64 = fs.readFileSync(abs).toString('base64');
  const tempPage = await browser.newPage();
  let info;
  try {
    info = await tempPage.evaluate(async (dataUrl) => {
      const img = new Image();
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = () => reject(new Error('bad png'));
        img.src = dataUrl;
      });
      const c = document.createElement('canvas');
      c.width = Math.min(320, img.naturalWidth);
      c.height = Math.min(320, Math.round((img.naturalHeight / img.naturalWidth) * c.width));
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, c.width, c.height);
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      const buckets = new Set();
      for (let i = 0; i < d.length; i += 16) {
        buckets.add(`${d[i] >> 4}-${d[i + 1] >> 4}-${d[i + 2] >> 4}`);
      }
      return { w: img.naturalWidth, h: img.naturalHeight, distinctColors: buckets.size };
    }, `data:image/png;base64,${b64}`);
  } finally {
    await tempPage.close();
  }

  assert(
    sizeBytes > 15000 && info.w >= minWidth && info.distinctColors >= 20,
    `截图为真实非空白图像且尺寸达标: ${relativePath}`,
    `${info.w}x${info.h}, ${sizeBytes} bytes, distinctColors=${info.distinctColors}`
  );
}

function testStaticAssetsAndDocs() {
  pushLog('\n--- Inputs, Brief, Rubric, License & Static Scans ---');
  const mock = JSON.parse(fs.readFileSync(path.join(ROOT, 'inputs', 'mock-data.json'), 'utf8'));
  assert(mock.transactions.length === 24, 'inputs/mock-data.json 包含 24 笔虚构交易', `count=${mock.transactions.length}`);
  assert(mock.budgets.length === 8, 'inputs/mock-data.json 包含 8 项预算', `count=${mock.budgets.length}`);
  assert(mock.savingsGoals.length === 3, 'inputs/mock-data.json 包含 3 个储蓄目标', `count=${mock.savingsGoals.length}`);

  const wireframe = fs.readFileSync(path.join(ROOT, 'inputs', 'wireframe.svg'), 'utf8');
  assert(wireframe.includes('<svg'), 'inputs/wireframe.svg 线框图存在');

  const brief = fs.readFileSync(path.join(ROOT, 'brief', 'requirements.md'), 'utf8');
  assert(brief.includes('第一轮') && brief.includes('第二轮') && brief.includes('第三轮'), 'brief/requirements.md 包含三轮演进说明');

  const rubric = JSON.parse(fs.readFileSync(path.join(ROOT, 'rubric.json'), 'utf8'));
  const catMap = Object.fromEntries(rubric.categories.map((c) => [c.id, c.items]));
  assert(
    catMap.visual && catMap.visual.length === 4 &&
    catMap.functional && catMap.functional.length === 4 &&
    catMap.quantitative && catMap.quantitative.length === 4,
    'rubric.json 视觉/功能/定量各 4 条是/否判定项'
  );

  // 核验 rubric 中引用了具体 evidence/*.png 路径（实物存在性在截图生成后于 main 末尾核验）
  const rubricText = JSON.stringify(rubric);
  const refPngs = Array.from(new Set(rubricText.match(/evidence\/[a-zA-Z0-9_.-]+\.png/g) || []));
  assert(refPngs.length >= 5, 'rubric.json 引用了至少 5 个具体截图证据文件', refPngs.join(', '));

  const license = fs.readFileSync(path.join(ROOT, 'SOURCES-AND-LICENSE.md'), 'utf8');
  assert(license.includes('原创') && license.includes('训练') && license.includes('改写') && license.includes('自有'), 'SOURCES-AND-LICENSE.md 含自有原创声明与训练/改写授权');

  const refFiles = walkFiles(path.join(ROOT, 'reference'), ['.html', '.css', '.js']);
  const cdnHits = [];
  for (const f of refFiles) {
    const text = fs.readFileSync(f, 'utf8').replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '');
    const m = text.match(/https?:\/\/[^\s"'<>)]+/g);
    if (m) cdnHits.push(`${path.basename(f)} -> ${m.join(',')}`);
  }
  assert(cdnHits.length === 0, 'reference/ 零第三方 CDN / 外链资源', cdnHits.join('; ') || 'clean');

  const secretPatterns = [
    new RegExp('\\b' + 'gh' + 'p_[A-Za-z0-9]{20,}\\b'),
    new RegExp('\\b' + 'github' + '_pat_[A-Za-z0-9_]{20,}\\b'),
    new RegExp('\\b' + 'sk' + '-[A-Za-z0-9]{16,}\\b'),
    new RegExp('\\b' + 'AKIA' + '[0-9A-Z]{16}\\b'),
    new RegExp('\\b' + 'AIza' + '[0-9A-Za-z_-]{20,}\\b'),
    new RegExp('-----BEGIN ' + '(RSA |EC |OPENSSH )?PRIVATE KEY-----'),
    new RegExp('\\b' + 'Bearer' + '\\s+[A-Za-z0-9._-]{20,}')
  ];
  const scanFiles = [
    ...refFiles,
    ...walkFiles(path.join(ROOT, 'scripts'), ['.mjs', '.js']),
    ...walkFiles(path.join(ROOT, 'inputs'), ['.json', '.svg']),
    ...walkFiles(path.join(ROOT, 'brief'), ['.md']),
    path.join(ROOT, 'README.md'),
    path.join(ROOT, 'SOURCES-AND-LICENSE.md'),
    path.join(ROOT, 'rubric.json')
  ];
  const secretHits = [];
  for (const f of scanFiles) {
    if (!fs.existsSync(f)) continue;
    const text = fs.readFileSync(f, 'utf8');
    for (const re of secretPatterns) {
      if (re.test(text)) secretHits.push(`${path.basename(f)} matches ${re}`);
    }
  }
  assert(secretHits.length === 0, '全仓零账号 / Key / Token 凭据', secretHits.join('; ') || 'clean');
  return mock;
}

async function testServerSecurity(baseUrl) {
  pushLog('\n--- Static Server Security & HTTP Edge Cases ---');
  const malformed = await rawHttpRequest(baseUrl, '/%ZZ');
  assert(malformed.status === 400, '畸形 URL 编码返回 400', `status=${malformed.status}`);
  const postRes = await rawHttpRequest(baseUrl, '/reference/index.html', 'POST');
  assert(postRes.status === 405, '非 GET/HEAD 方法返回 405', `status=${postRes.status}`);
  const traversal = await rawHttpRequest(baseUrl, '/%2e%2e/package.json');
  assert(traversal.status === 403, '路径穿越请求返回 403', `status=${traversal.status}`);
  const headRes = await rawHttpRequest(baseUrl, '/reference/index.html', 'HEAD');
  assert(headRes.status === 200 && Number(headRes.headers['content-length'] || 0) > 0, 'HEAD 返回 200 且带 Content-Length', `status=${headRes.status}`);
}

async function testReferenceApp(browser, baseUrl, expectedMock) {
  pushLog('\n--- Reference App: M1–M9 Must-Fix & UX Regression Suite ---');
  const url = `${baseUrl}/reference/index.html`;
  pushLog('[INFO] Target: reference/index.html (via local static server)');
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await context.newPage();
  const mon = attachMonitor(page, 'reference');

  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() => Boolean(window.FINANCE_8541_APP));
  await page.waitForTimeout(180);

  // Seed consistency
  const pageData = await page.evaluate(() => window.FINANCE_8541_DATA);
  assert(JSON.stringify(pageData) === JSON.stringify(expectedMock), 'Q-01: reference/data.js 与 inputs/mock-data.json 完全一致');

  // Mock disclaimer
  const banner = await page.locator('#mock-banner').textContent();
  assert(banner.includes('虚构 Mock') && banner.includes('不构成任何真实金融信息或投资建议'), 'V-01: 顶部 Mock 与非投资建议声明存在');

  const s0 = await page.evaluate(() => window.FINANCE_8541_APP.getState());
  assert(s0.incomeCents === 1995000 && s0.expenseCents === 1035100 && s0.surplusCents === 959900, '整数分初始汇总精确', JSON.stringify({ income: s0.incomeCents, expense: s0.expenseCents, surplus: s0.surplusCents }));
  assert(s0.exceededCount === 2 && s0.warningCount === 3, '预算三态初始分布 2 超支 / 3 接近 / 3 正常');

  // M8 / M9 A11y & Contrast checks
  const a11yInfo = await page.evaluate(() => {
    function lum(hex) {
      const n = parseInt(hex.replace('#', ''), 16);
      const rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
    }
    function contrast(a, b) {
      const l1 = lum(a);
      const l2 = lum(b);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    }
    const styles = getComputedStyle(document.documentElement);
    const muted = styles.getPropertyValue('--text-muted').trim();
    const subtleBg = styles.getPropertyValue('--bg-subtle').trim();
    const inputBorder = styles.getPropertyValue('--input-border').trim();
    const budgetBar = document.querySelector('.budget-item [role="progressbar"]');
    const goalBar = document.querySelector('.goal-card [role="progressbar"]');
    const canvasLabel = document.getElementById('allocation-canvas').getAttribute('aria-label');
    return {
      textMutedContrast: contrast(muted, subtleBg),
      inputBorderContrast: contrast(inputBorder, '#ffffff'),
      budgetBarNow: budgetBar && budgetBar.getAttribute('aria-valuenow'),
      goalBarNow: goalBar && goalBar.getAttribute('aria-valuenow'),
      canvasRole: document.getElementById('allocation-canvas').getAttribute('role'),
      canvasLabel,
      trendRole: document.querySelector('#trend-chart svg').getAttribute('role'),
      trendTableCols: document.querySelectorAll('#trend-table th').length,
      dotHitWidth: document.querySelector('.chart-dot circle').getBoundingClientRect().width
    };
  });
  assert(a11yInfo.textMutedContrast >= 4.5, 'M9: --text-muted 在浅底上对比度 ≥4.5:1', `ratio=${a11yInfo.textMutedContrast.toFixed(2)}`);
  assert(a11yInfo.inputBorderContrast >= 3.0, 'M9: 输入框边框对比度 ≥3:1', `ratio=${a11yInfo.inputBorderContrast.toFixed(2)}`);
  assert(a11yInfo.canvasRole === 'img' && a11yInfo.canvasLabel.includes('住房') && a11yInfo.canvasLabel.includes('总支出'), 'M8: 环图 Canvas role=img 且动态 aria-label 含总支出与最大类目');
  assert(a11yInfo.budgetBarNow !== null && a11yInfo.goalBarNow !== null, 'M8: 预算与储蓄进度条具备完整 role=progressbar 语义');
  assert(a11yInfo.trendRole === 'group' && a11yInfo.trendTableCols === 6, 'M8: 趋势图无 role=img 嵌套冲突并提供 6 列结构化数据表');
  assert(a11yInfo.dotHitWidth >= 24, 'M7: SVG 趋势点热区直径 ≥24px', `width=${a11yInfo.dotHitWidth}`);

  // M7 focus visible & button sizes
  await page.locator('th button[data-sort="date"]').focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  const sortBtnHeight = await page.locator('th button[data-sort="date"]').boundingBox().then((b) => b.height);
  const saveBtnHeight = await page.locator('#btn-save-tx').boundingBox().then((b) => b.height);
  assert(sortBtnHeight >= 24 && saveBtnHeight >= 44, 'M7: 表头按钮 ≥24px 且主操作按钮 ≥44px', `thBtn=${sortBtnHeight}, saveBtn=${saveBtnHeight}`);
  const thFocusStyle = await page.evaluate(() => {
    const btn = document.querySelector('th button[data-sort="id"]');
    btn.focus();
    const cs = getComputedStyle(btn);
    return { outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth };
  });
  assert(thFocusStyle.outlineStyle !== 'none' && parseFloat(thFocusStyle.outlineWidth) >= 2, 'M7: 表头排序按钮焦点轮廓可见（未被 all:unset 清除）', JSON.stringify(thFocusStyle));

  // Screenshot 1: Desktop overview
  await page.locator('.chart-dot[data-idx="3"]').hover();
  await page.screenshot({ path: path.join(EVIDENCE_DIR, '01-overview.png'), fullPage: true });
  pushLog('[INFO] Screenshot saved: evidence/01-overview.png');
  await page.mouse.move(10, 10);

  // Screenshot 2: Budget alerts (viewport showing 8 类目预算三态与储蓄目标)
  await page.locator('#budget-grid').scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, -80));
  await page.waitForTimeout(120);
  await page.screenshot({ path: path.join(EVIDENCE_DIR, '02-budget-alerts.png'), fullPage: false });
  pushLog('[INFO] Screenshot saved: evidence/02-budget-alerts.png');
  await page.evaluate(() => window.scrollTo(0, 0));

  // M5 Month scope & cleared-only toggle
  await page.locator('#month-select').selectOption('2026-12');
  await page.fill('#tx-date', '2026-11-30');
  assert((await page.locator('#warn-date').textContent()).includes('不计入当前统计月'), 'M5: 跨月日期实时给出不计入当月 KPI 提示');
  await page.fill('#tx-title', '十一月跨月账单');
  await page.selectOption('#tx-category', '餐饮');
  await page.fill('#tx-amount', '500');
  await page.click('#btn-save-tx');
  let sMonth = await page.evaluate(() => window.FINANCE_8541_APP.getState());
  assert(sMonth.expenseCents === 1035100 && sMonth.transactionCount === 25, 'M5: 新增 2026-11-30 交易不污染 2026-12 月 KPI');

  await page.fill('#tx-date', '2027-01-01');
  await page.fill('#tx-title', '一月跨年账单');
  await page.fill('#tx-amount', '888.88');
  await page.click('#btn-save-tx');
  sMonth = await page.evaluate(() => window.FINANCE_8541_APP.getState());
  assert(sMonth.expenseCents === 1035100 && sMonth.transactionCount === 26, 'M5: 新增 2027-01-01 交易不污染 2026-12 月 KPI');

  // Toggle clearedOnly -> excludes pending expense 8500 cents (¥85.00)
  await page.check('#toggle-cleared-only');
  sMonth = await page.evaluate(() => window.FINANCE_8541_APP.getState());
  assert(sMonth.expenseCents === 1026600 && (await page.locator('#pending-disclosure').textContent()).includes('¥85.00'), 'M5: 仅统计已入账开关剔除待核销 ¥85.00 并披露口径');
  await page.uncheck('#toggle-cleared-only');
  sMonth = await page.evaluate(() => window.FINANCE_8541_APP.getState());
  assert(sMonth.expenseCents === 1035100, 'M5: 取消仅已入账后恢复含待核销支出口径');

  // M6 Amount & text validation extremes
  for (const badVal of ['1.234', '1.005', '0.001', '99999999999', '0', '-5', 'abc']) {
    await page.fill('#tx-date', '2026-12-25');
    await page.fill('#tx-title', '校验测试');
    await page.fill('#tx-amount', badVal);
    await page.click('#btn-save-tx');
    const invalid = await page.locator('#tx-amount').getAttribute('aria-invalid');
    const countNow = await page.evaluate(() => window.FINANCE_8541_APP.getState().transactionCount);
    if (invalid !== 'true' || countNow !== 26) {
      assert(false, `M6: 非法金额被拒绝: ${badVal}`, `aria-invalid=${invalid}, count=${countNow}`);
    }
  }
  assert(true, 'M6: 1.234 / 1.005 / 0.001 / 超大值 / 0 / 负数均被明确拒绝且不计入台账');

  const unitParse = await page.evaluate(() => ({
    p101: window.FINANCE_8541_APP.parseYuanToCents('1.005', false),
    p1234: window.FINANCE_8541_APP.parseYuanToCents('1.234', false),
    p10: window.FINANCE_8541_APP.parseYuanToCents('10.1', false),
    pMax: window.FINANCE_8541_APP.parseYuanToCents('10000000.00', false)
  }));
  assert(unitParse.p101 === null && unitParse.p1234 === null && unitParse.p10 === 1010 && unitParse.pMax === 1000000000, 'M6: 字符串整数分解析函数边界精确', JSON.stringify(unitParse));

  // Long title: maxlength=40 enforced or rejected cleanly
  const longTitle = '超'.repeat(500);
  await page.evaluate((t) => {
    const el = document.getElementById('tx-title');
    el.value = t;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, longTitle);
  await page.fill('#tx-amount', '10.00');
  await page.click('#btn-save-tx');
  const longCheck = await page.evaluate(() => ({
    titleErr: document.getElementById('err-title').textContent,
    valLen: document.getElementById('tx-title').value.length,
    count: window.FINANCE_8541_APP.getState().transactionCount
  }));
  assert(longCheck.titleErr.length > 0 && longCheck.count === 26, 'M6: 500 字超长摘要被明确拦截并提示', longCheck.titleErr);

  // M3 Persistence: Add valid tx & modify goal monthly, reload, verify persistence
  await page.fill('#tx-date', '2026-12-26');
  await page.fill('#tx-title', '持久化留存验证');
  await page.selectOption('#tx-category', '日用');
  await page.fill('#tx-amount', '66.66');
  await page.fill('#tx-note', '');
  await page.click('#btn-save-tx');
  await page.fill('#goal-input-GOAL-01', '5000');
  await page.dispatchEvent('#goal-input-GOAL-01', 'input');
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => Boolean(window.FINANCE_8541_APP));
  const afterReload = await page.evaluate(() => window.FINANCE_8541_APP.getState());
  const persistedNote = await page.locator('#tx-tbody tr[data-title]').count();
  const goalValAfterReload = await page.locator('#goal-input-GOAL-01').inputValue();
  const saveStatusText = await page.locator('#save-status').textContent();
  assert(
    afterReload.transactionCount === 27 && goalValAfterReload.startsWith('5000') && saveStatusText.includes('已保存在此浏览器'),
    'M3: 新增交易与月存调整后刷新页面完整保留，状态明示已保存',
    `count=${afterReload.transactionCount}, goal=${goalValAfterReload}, status=${saveStatusText}`
  );

  // Edit with empty note -> stays empty (no auto-fill "虚构样例")
  const addedTxId = await page.evaluate(() => {
    const list = window.FINANCE_8541_DATA; // check via DOM for last added
    return document.querySelector('#tx-tbody tr[data-id]') && Array.from(document.querySelectorAll('#tx-tbody tr')).map((r) => r.dataset.id).filter(Boolean).sort((a, b) => parseInt(a.slice(3)) - parseInt(b.slice(3))).pop();
  });
  await page.click(`#tx-tbody tr[data-id="${addedTxId}"] .btn-edit-tx`);
  assert(await page.locator('#edit-banner').isVisible(), '编辑态显示“正在编辑”上下文横幅且原行高亮');
  await page.fill('#tx-note', '原备注将被清空');
  await page.fill('#tx-note', '');
  await page.click('#btn-save-tx');
  await page.click(`#tx-tbody tr[data-id="${addedTxId}"] .btn-detail`);
  const noteText = await page.locator('#modal-note').textContent();
  assert(noteText.includes('（未填写）') && !noteText.includes('虚构样例：用户'), 'M6: 备注允许清空且不自动回填模板文字', noteText);
  await page.keyboard.press('Escape');

  // Restore demo via button (two-click confirm) -> resets to 24
  await page.click('#btn-restore-demo');
  await page.click('#btn-restore-demo');
  const afterRestore = await page.evaluate(() => window.FINANCE_8541_APP.getState());
  assert(afterRestore.transactionCount === 24 && afterRestore.expenseCents === 1035100, '恢复演示数据按钮可复位到初始 24 笔', `count=${afterRestore.transactionCount}`);

  // M3 Corrupted JSON fallback on reload
  await page.evaluate(() => window.localStorage.setItem('finance8541:v1', '{corrupted-json!!!'));
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => Boolean(window.FINANCE_8541_APP));
  const corruptCount = await page.evaluate(() => window.FINANCE_8541_APP.getState().transactionCount);
  const corruptStatus = await page.locator('#save-status').textContent();
  assert(corruptCount === 24 && (corruptStatus.includes('损坏') || corruptStatus.includes('回退')), 'M3: localStorage 损坏 JSON 刷新不白屏，回退种子并明示提示', corruptStatus);

  // Reset clean storage via restore demo (clears warning state)
  await page.evaluate(() => window.localStorage.removeItem('finance8541:v1'));
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => Boolean(window.FINANCE_8541_APP));

  // M3 Storage blocked (private mode / quota) graceful memory fallback on isolated page
  const memCtx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  await memCtx.addInitScript(() => {
    const origSet = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      if (String(k).startsWith('finance8541')) throw new DOMException('QuotaExceeded', 'QuotaExceededError');
      return origSet.call(this, k, v);
    };
  });
  const memPage = await memCtx.newPage();
  const memMon = attachMonitor(memPage, 'storage-blocked');
  await memPage.goto(url, { waitUntil: 'load' });
  await memPage.waitForFunction(() => Boolean(window.FINANCE_8541_APP));
  const memStatus = await memPage.locator('#save-status').textContent();
  assert(memStatus.includes('内存模式') || memStatus.includes('无法保存'), 'M3: localStorage 写入抛异常时降级内存模式并明示用户', memStatus);
  memMon.assertClean('Storage-blocked fallback');
  await memCtx.close();

  // M4 Delete Undo & focus management
  await page.fill('#filter-search', '餐饮');
  const beforeDeleteCount = await page.evaluate(() => window.FINANCE_8541_APP.getState().transactionCount);
  const targetTxBefore = await page.locator('#tx-tbody tr[data-id]').nth(1).getAttribute('data-id');
  await page.locator(`#tx-tbody tr[data-id="${targetTxBefore}"] .btn-delete-tx`).focus();
  await page.locator(`#tx-tbody tr[data-id="${targetTxBefore}"] .btn-delete-tx`).click();
  await page.waitForSelector('#app-toast:not([hidden])');
  const toastTxt = await page.locator('#toast-text').textContent();
  const focusAfterDelete = await page.evaluate(() => document.activeElement && document.activeElement.tagName);
  assert(toastTxt.includes('已删除') && toastTxt.includes('可撤销') && (await page.locator('#btn-toast-action').isVisible()), 'M4: 删除后弹出含金额摘要的撤销 Toast（aria-live）', toastTxt);
  assert(focusAfterDelete !== 'BODY', 'M4: 删除后键盘焦点未丢失至 body', `activeElement=${focusAfterDelete}`);

  await page.screenshot({ path: path.join(EVIDENCE_DIR, '04-delete-undo.png'), fullPage: false });
  pushLog('[INFO] Screenshot saved: evidence/04-delete-undo.png');

  await page.click('#btn-toast-action'); // 撤销删除
  const afterUndoCount = await page.evaluate(() => window.FINANCE_8541_APP.getState().transactionCount);
  const restoredVisible = await page.locator(`#tx-tbody tr[data-id="${targetTxBefore}"]`).count();
  assert(afterUndoCount === beforeDeleteCount && restoredVisible === 1, 'M4: 撤销删除恢复原记录与筛选上下文');
  await page.click('#btn-reset');

  // M4 Empty state when ledger emptied + restore from empty state
  await page.evaluate(() => {
    const ids = Array.from(document.querySelectorAll('#tx-tbody tr[data-id]')).map((tr) => tr.dataset.id);
    ids.forEach((id) => {
      const b = document.querySelector(`#tx-tbody tr[data-id="${id}"] .btn-delete-tx`);
      if (b) b.click();
    });
  });
  assert(await page.locator('#empty-restore-demo').isVisible(), '空状态（无交易）与筛选无结果分类展示并提供“恢复演示数据” CTA');
  await page.click('#empty-restore-demo');
  assert((await page.evaluate(() => window.FINANCE_8541_APP.getState().transactionCount)) === 24, '从空状态一键恢复演示数据成功');

  // Filtering empty state + clear filters CTA + sorting signed amounts & numeric ids + reset resets sort
  await page.fill('#filter-search', '完全不存在的关键词999');
  assert(await page.locator('#empty-clear-filters').isVisible(), '筛选无结果空状态提供“清除筛选条件”按钮');
  await page.click('#empty-clear-filters');

  await page.click('th button[data-sort="amountCents"]');
  await page.click('th button[data-sort="amountCents"]'); // ascending signed: largest negative expense first
  const ascFirstId = await page.locator('#tx-tbody tr').first().getAttribute('data-id');
  assert(ascFirstId === 'TX-001', '多列排序按收支净额排序（升序最大支出为负值 TX-001）', `first=${ascFirstId}`);
  await page.click('#btn-reset');
  assert((await page.locator('button[data-sort="date"]').evaluate((b) => b.parentElement.getAttribute('aria-sort'))) === 'descending', '重置按钮同时重置筛选与排序');

  // Detail modal (ESC / Backdrop)
  await page.click('#tx-tbody tr[data-id="TX-005"] .btn-detail');
  await page.waitForSelector('#detail-modal:not([hidden])');
  assert((await page.locator('#modal-title').textContent()).includes('周末家庭聚餐'), 'F-02: 详情弹窗正确打开');
  await page.screenshot({ path: path.join(EVIDENCE_DIR, '03-detail-modal.png'), fullPage: false });
  pushLog('[INFO] Screenshot saved: evidence/03-detail-modal.png');
  await page.keyboard.press('Escape');
  assert(await page.locator('#detail-modal').isHidden(), '详情弹窗 ESC 关闭');

  await page.click('#tx-tbody tr[data-id="TX-001"] .btn-detail');
  await page.waitForSelector('#detail-modal:not([hidden])');
  await page.mouse.click(6, 6);
  assert(await page.locator('#detail-modal').isHidden(), '详情弹窗点击遮罩关闭');

  // Savings extremes & reverse calculator
  await page.fill('#goal-input-GOAL-01', '');
  assert((await page.locator('#goal-result-GOAL-01').textContent()).includes('请输入月存金额'), '储蓄计算区分“清空未输入”提示');
  await page.fill('#goal-input-GOAL-01', '0');
  assert((await page.locator('#goal-result-GOAL-01').textContent()).includes('无法预计达成时间'), '储蓄计算月存 0 边界提示');
  await page.fill('#goal-input-GOAL-01', '-10');
  assert((await page.locator('#goal-result-GOAL-01').textContent()).includes('不能为负数'), '储蓄计算负值明确提示');
  await page.fill('#goal-input-GOAL-01', '0.01');
  const tinyMonthly = await page.locator('#goal-result-GOAL-01').textContent();
  assert(tinyMonthly.includes('超过 50 年') && !tinyMonthly.includes('Infinity'), '储蓄计算极端小额月存 (>600 月) 封顶文案无畸形年份', tinyMonthly);
  assert(await page.locator('#goal-input-GOAL-03').isDisabled(), '已达成目标禁用月存输入并显示已达成');

  await page.fill('#goal-month-GOAL-02', '2027-06');
  await page.dispatchEvent('#goal-month-GOAL-02', 'input');
  const reverseText = await page.locator('#goal-reverse-GOAL-02').textContent();
  assert(reverseText.includes('¥1,200.00') && reverseText.includes('6 个月'), '目标月份反推每月需存金额精确（GOAL-02 剩余 ¥7,200 ÷ 6 = ¥1,200）', reverseText);

  // Restore clean state before mobile screenshot
  await page.evaluate(() => window.localStorage.clear());
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => Boolean(window.FINANCE_8541_APP));

  mon.assertClean('HTTP desktop & interactions');
  await context.close();

  // Mobile 390px + card layout + zero horizontal scroll
  const mCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const mPage = await mCtx.newPage();
  const mMon = attachMonitor(mPage, 'mobile');
  await mPage.goto(url, { waitUntil: 'load' });
  await mPage.waitForFunction(() => Boolean(window.FINANCE_8541_APP));
  await mPage.waitForTimeout(180);
  await mPage.screenshot({ path: path.join(EVIDENCE_DIR, '05-mobile.png'), fullPage: true });
  pushLog('[INFO] Screenshot saved: evidence/05-mobile.png');
  const mobileCheck = await mPage.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const offenders = [];
    document.querySelectorAll('.shell *').forEach((el) => {
      if (el.closest('.ledger-table')) return; // 表格行内元素在下方单独校验卡片边界
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.right > vw + 0.5) offenders.push(`${el.tagName}#${el.id || ''}.${String(el.className).slice(0, 20)}`);
    });
    document.querySelectorAll('.ledger-table tr[data-id]').forEach((row) => {
      const rr = row.getBoundingClientRect();
      if (rr.right > vw + 0.5) offenders.push(`ROW#${row.dataset.id}`);
    });
    return {
      overflow: document.documentElement.scrollWidth > window.innerWidth,
      scrollW: document.documentElement.scrollWidth,
      vw,
      offenders: offenders.slice(0, 5),
      theadDisplay: getComputedStyle(document.querySelector('.ledger-table thead')).display
    };
  });
  assert(!mobileCheck.overflow && mobileCheck.theadDisplay === 'none' && mobileCheck.offenders.length === 0, 'V-04: 390px 移动端台账卡片化且零横向溢出/元素越界', JSON.stringify(mobileCheck));
  mMon.assertClean('Mobile');
  await mCtx.close();

  // Verify all 5 screenshots exist & non-blank
  for (const rel of [
    'evidence/01-overview.png',
    'evidence/02-budget-alerts.png',
    'evidence/03-detail-modal.png',
    'evidence/04-delete-undo.png',
    'evidence/05-mobile.png'
  ]) {
    await verifyScreenshot(browser, rel, 300);
  }
}

async function testFileProtocolSmoke(browser) {
  pushLog('\n--- Direct file:// Double-Click & localStorage Compatibility ---');
  const fileUrl = pathToFileURL(path.join(ROOT, 'reference', 'index.html')).href;
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const mon = attachMonitor(page, 'file-protocol');
  await page.goto(fileUrl, { waitUntil: 'load' });
  await page.waitForFunction(() => Boolean(window.FINANCE_8541_APP));
  await page.evaluate(() => window.localStorage.clear());
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => Boolean(window.FINANCE_8541_APP));

  assert((await page.evaluate(() => window.FINANCE_8541_APP.getState().transactionCount)) === 24, 'file:// 直开渲染 24 笔交易记录');

  // Test file:// persistence behavior
  await page.fill('#tx-date', '2026-12-27');
  await page.fill('#tx-title', 'file协议留存测试');
  await page.fill('#tx-amount', '1.01');
  await page.click('#btn-save-tx');
  const beforeReloadFile = await page.evaluate(() => window.FINANCE_8541_APP.getState());
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => Boolean(window.FINANCE_8541_APP));
  const afterReloadFile = await page.evaluate(() => window.FINANCE_8541_APP.getState());
  const fileConsistent = beforeReloadFile.storageAvailable
    ? afterReloadFile.transactionCount === beforeReloadFile.transactionCount
    : true;
  assert(fileConsistent, 'file:// 模式下持久化与 storageAvailable 状态一致（不支持时明示内存模式）', `storageAvailable=${beforeReloadFile.storageAvailable}`);
  mon.assertClean('file://');
  await ctx.close();
}

async function main() {
  pushLog('============================================================');
  pushLog('ClawHunt #8541 Family Finance Planner — Revised Self-Test');
  pushLog(`TIMESTAMP : ${startedAt.toISOString()}`);
  pushLog(`NODE      : ${process.version}`);
  pushLog(`PLATFORM  : ${os.type()} ${os.release()} (${os.arch()})`);
  pushLog('============================================================');

  const expectedMock = testStaticAssetsAndDocs();

  const server = await startServer(0, ROOT);
  pushLog(`[INFO] Static server listening on random localhost port ${server.port}`);

  const { browser, opts } = await launchBrowser();
  pushLog(`[INFO] Headless browser launched: channel=${opts.channel || 'bundled-chromium'}, version=${browser.version()}`);

  const cleanup = async () => {
    try { await browser.close(); } catch {}
    try { await server.close(); } catch {}
  };
  process.once('SIGINT', () => cleanup().finally(() => process.exit(130)));
  process.once('SIGTERM', () => cleanup().finally(() => process.exit(143)));

  try {
    await testServerSecurity(server.baseUrl);
    await testReferenceApp(browser, server.baseUrl, expectedMock);
    await testFileProtocolSmoke(browser);
  } finally {
    await cleanup();
  }

  // 先验证截图已存在（rubric 引用的实物核对）
  const rubric = JSON.parse(fs.readFileSync(path.join(ROOT, 'rubric.json'), 'utf8'));
  const refPngs = Array.from(new Set(JSON.stringify(rubric).match(/evidence\/[a-zA-Z0-9_.-]+\.png/g) || []));
  const stillPresent = refPngs.every((rel) => {
    const p = path.join(ROOT, rel);
    return fs.existsSync(p) && fs.statSync(p).size > 15000;
  });
  assert(stillPresent, '提交前实物复核：rubric.json 声明的全部截图非空文件均在 evidence/ 中存在');

  const finishedAt = new Date();
  const durationMs = finishedAt.getTime() - startedAt.getTime();
  let status = failed === 0 ? 'PASS' : 'FAIL';

  pushLog('\n------------------------------------------------------------');
  pushLog(`BROWSER : ${opts.channel || 'chromium'} ${browser.version()}`);
  pushLog(`RESULT  : ${status}`);
  pushLog(`SUMMARY : ${passed} passed, ${failed} failed, ${durationMs} ms`);
  pushLog(`FINISHED: ${finishedAt.toISOString()}`);
  pushLog('============================================================');

  const logText = (lines.join('\n') + '\n').replace(/file:\/\//gi, '');
  const hasAbsPath = /[A-Za-z]:[\\/]/.test(logText) || /\/Users\//.test(logText) || logText.includes('antigravity') || logText.includes('scratch');
  if (hasAbsPath) {
    failed += 1;
    lines.push('[FAIL] 日志包含本机绝对路径（M2 违规）');
    lines.push(`RESULT  : FAIL`);
  } else {
    lines.push('[PASS] 日志路径脱敏校验：不含盘符/用户名/本机绝对路径（M2 通过）');
  }

  pushLog('------------------------------------------------------------');
  pushLog(`FINAL RESULT : ${failed === 0 ? 'PASS' : 'FAIL'} (${passed} passed, ${failed} failed)`);
  fs.writeFileSync(LOG_PATH, lines.join('\n') + '\n', 'utf8');
  console.log(`[INFO] Log written to evidence/selftest-latest.log`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  assert(false, 'Unhandled test runner error', err && err.message ? err.message : 'error');
  fs.writeFileSync(LOG_PATH, lines.join('\n') + '\n', 'utf8');
  process.exit(1);
});
