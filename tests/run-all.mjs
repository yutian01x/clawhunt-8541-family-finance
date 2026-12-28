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

const lines = [];
let passed = 0;
let failed = 0;
const startedAt = new Date();

function pushLog(line) {
  lines.push(line);
  console.log(line);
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

function testStaticAssetsAndDocs() {
  pushLog('\n--- Inputs, Brief, Rubric & License Verification ---');
  const mockPath = path.join(ROOT, 'inputs', 'mock-data.json');
  const mock = JSON.parse(fs.readFileSync(mockPath, 'utf8'));
  assert(mock.transactions.length === 24, 'inputs/mock-data.json 包含 24 笔虚构交易', `count=${mock.transactions.length}`);
  assert(mock.budgets.length === 8, 'inputs/mock-data.json 包含 8 项预算', `count=${mock.budgets.length}`);
  assert(mock.savingsGoals.length === 3, 'inputs/mock-data.json 包含 3 个储蓄目标', `count=${mock.savingsGoals.length}`);
  assert(mock.expenseCategories.length === 8, '定义 8 个固定支出类目', mock.expenseCategories.join('/'));

  const wireframe = fs.readFileSync(path.join(ROOT, 'inputs', 'wireframe.svg'), 'utf8');
  assert(wireframe.includes('<svg') && wireframe.includes('Mock'), 'inputs/wireframe.svg 线框图存在且有效');

  const brief = fs.readFileSync(path.join(ROOT, 'brief', 'requirements.md'), 'utf8');
  assert(brief.includes('第一轮') && brief.includes('第二轮') && brief.includes('第三轮'), 'brief/requirements.md 包含三轮演进说明');

  const rubric = JSON.parse(fs.readFileSync(path.join(ROOT, 'rubric.json'), 'utf8'));
  const catMap = Object.fromEntries(rubric.categories.map((c) => [c.id, c.items]));
  assert(
    catMap.visual && catMap.visual.length === 4 &&
    catMap.functional && catMap.functional.length === 4 &&
    catMap.quantitative && catMap.quantitative.length === 4,
    'rubric.json 视觉/功能/定量各 4 条是/否判定项',
    `visual=${catMap.visual?.length}, functional=${catMap.functional?.length}, quantitative=${catMap.quantitative?.length}`
  );
  const allYes = rubric.categories.every((c) => c.items.every((it) => it.answer === 'yes'));
  assert(allYes, 'rubric.json 全部 12 条判定项均为 yes');

  const license = fs.readFileSync(path.join(ROOT, 'SOURCES-AND-LICENSE.md'), 'utf8');
  assert(license.includes('原创') && license.includes('训练') && license.includes('改写'), 'SOURCES-AND-LICENSE.md 含原创声明与训练/改写授权');

  // Zero CDN scan in reference/
  const refFiles = walkFiles(path.join(ROOT, 'reference'), ['.html', '.css', '.js']);
  const cdnHits = [];
  for (const f of refFiles) {
    const text = fs.readFileSync(f, 'utf8').replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '');
    const m = text.match(/https?:\/\/[^\s"'<>)]+/g);
    if (m) cdnHits.push(`${path.relative(ROOT, f)} -> ${m.join(',')}`);
  }
  assert(cdnHits.length === 0, 'reference/ 零第三方 CDN / 外链资源', cdnHits.join('; ') || 'clean');

  // Zero secret scan across repo (patterns assembled to avoid self-matching in git grep)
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
    ...walkFiles(path.join(ROOT, 'tests'), ['.mjs', '.js']),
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
      if (re.test(text)) secretHits.push(`${path.relative(ROOT, f)} matches ${re}`);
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
  pushLog('\n--- Reference App (#8541 Family Finance Planner) ---');
  const url = `${baseUrl}/reference/index.html`;
  pushLog(`[INFO] URL: ${url}`);
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await context.newPage();
  const mon = attachMonitor(page, 'reference');

  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() => Boolean(window.FINANCE_8541_DATA && window.FINANCE_8541_APP));
  await page.waitForTimeout(220);

  // 1. Data consistency
  const pageData = await page.evaluate(() => window.FINANCE_8541_DATA);
  assert(JSON.stringify(pageData) === JSON.stringify(expectedMock), 'reference/data.js 与 inputs/mock-data.json 完全一致');

  // 2. Mock disclaimer & KPIs
  const bannerText = await page.locator('#mock-banner').textContent();
  assert(bannerText.includes('虚构 Mock') && bannerText.includes('不构成任何真实金融信息或投资建议'), '顶部醒目 Mock 声明与非投资建议横幅存在');
  assert((await page.locator('.badge-mock').textContent()).includes('非投资建议'), '顶部徽章标注非投资建议');
  assert((await page.locator('.kpi-card').count()) === 4, '4 张核心 KPI 卡片已渲染');

  const initState = await page.evaluate(() => window.FINANCE_8541_APP.getState());
  assert(
    initState.incomeCents === 1995000 &&
    initState.expenseCents === 1035100 &&
    initState.surplusCents === 959900,
    '整数分初始汇总精确（收入 1995000 / 支出 1035100 / 结余 959900 分）',
    JSON.stringify({ incomeCents: initState.incomeCents, expenseCents: initState.expenseCents, surplusCents: initState.surplusCents })
  );
  const kpiText = await page.locator('#kpi-grid').textContent();
  assert(kpiText.includes('¥19,950.00') && kpiText.includes('¥10,351.00') && kpiText.includes('¥9,599.00') && kpiText.includes('2 超支 / 3 接近'), 'KPI 展示金额与预算预警概况正确');

  // 3. SVG trend + Canvas donut
  assert((await page.locator('#trend-chart svg').count()) === 1, '原生 SVG 6 个月结余趋势图已渲染');
  await page.hover('.chart-dot[data-idx="3"]');
  const tipInfo = await page.evaluate(() => {
    const tip = document.getElementById('svg-tooltip');
    const dot = document.querySelector('.chart-dot[data-idx="3"]');
    const t = tip.getBoundingClientRect();
    const d = dot.getBoundingClientRect();
    return {
      visible: tip.classList.contains('visible'),
      text: tip.textContent,
      diff: Math.abs((t.left + t.width / 2) - (d.left + d.width / 2))
    };
  });
  assert(tipInfo.visible && tipInfo.text.includes('10月') && tipInfo.text.includes('¥8,640.00'), 'SVG 悬停 Tooltip 内容正确', tipInfo.text);
  assert(tipInfo.diff <= 4, 'SVG Tooltip 水平像素对齐', `diff=${tipInfo.diff.toFixed(2)}px`);
  await page.focus('.chart-dot[data-idx="5"]');
  assert(await page.locator('#svg-tooltip').evaluate((el) => el.classList.contains('visible') && el.textContent.includes('12月')), 'SVG 键盘聚焦显示 12 月 Tooltip');
  await page.locator('.chart-dot[data-idx="5"]').blur();

  const canvasDrawn = await page.evaluate(() => {
    const c = document.getElementById('allocation-canvas');
    const ctx = c.getContext('2d');
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let count = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) count += 1;
    return count > 500;
  });
  assert(canvasDrawn, 'Canvas 8 类目支出占比环图已实际绘制像素');
  assert((await page.locator('#allocation-legend .legend-item').count()) === 8, '8 类目支出占比图例完整渲染');

  // 4. Budget three-state warnings
  assert((await page.locator('.budget-item').count()) === 8, '8 个预算类目卡片渲染完成');
  const budgetStats = await page.evaluate(() => {
    const items = [...document.querySelectorAll('.budget-item')];
    return {
      exceeded: items.filter((el) => el.dataset.level === 'exceeded').length,
      warning: items.filter((el) => el.dataset.level === 'warning').length,
      normal: items.filter((el) => el.dataset.level === 'normal').length,
      allHaveTextPill: items.every((el) => {
        const pill = el.querySelector('.pill');
        return pill && pill.textContent.trim().length > 0 && /pill-(normal|warning|exceeded)/.test(pill.className);
      })
    };
  });
  assert(budgetStats.exceeded === 2 && budgetStats.warning === 3 && budgetStats.normal === 3, '预算三态分布正确（2 超支 / 3 接近 / 3 正常）', JSON.stringify(budgetStats));
  assert(budgetStats.allHaveTextPill, '每个预算项均具备颜色类与文字双提示');

  // 5. Savings goals & calculator boundary
  assert((await page.locator('.goal-card').count()) === 3, '3 个储蓄目标卡片渲染完成');
  const goal1Default = await page.locator('#goal-result-GOAL-01').textContent();
  assert(goal1Default.includes('12 个月') && goal1Default.includes('2027-12'), 'GOAL-01 默认月存 ¥4,000 预计 12 个月（2027-12）达成', goal1Default);
  const goal3Default = await page.locator('#goal-result-GOAL-03').textContent();
  assert(goal3Default.includes('已达成') && goal3Default.includes('0 个月'), 'GOAL-03 已达成边界显示 0 个月', goal3Default);

  await page.fill('#goal-input-GOAL-01', '0');
  const goalZero = await page.locator('#goal-result-GOAL-01').textContent();
  assert(goalZero.includes('无法预计达成时间') && !goalZero.includes('Infinity') && !goalZero.includes('NaN'), '月存 0 边界提示无法预计且无 Infinity/NaN', goalZero);

  await page.fill('#goal-input-GOAL-01', '-50');
  const goalNeg = await page.locator('#goal-result-GOAL-01').textContent();
  assert(goalNeg.includes('无法预计达成时间') && !goalNeg.includes('NaN'), '月存负值边界提示无法预计且无 NaN', goalNeg);

  await page.fill('#goal-input-GOAL-01', '10000');
  const goalFast = await page.locator('#goal-result-GOAL-01').textContent();
  assert(goalFast.includes('5 个月') && goalFast.includes('2027-05'), '月存 ¥10,000 动态重算为 5 个月（2027-05）达成', goalFast);
  await page.fill('#goal-input-GOAL-01', '4000');

  // Screenshot 1: overview
  const shot1 = path.join(EVIDENCE_DIR, 'overview.png');
  await page.screenshot({ path: shot1, fullPage: true });
  pushLog(`[INFO] Screenshot saved: ${shot1}`);

  // 6. Ledger CRUD (integer cents)
  assert((await page.locator('#tx-tbody tr').count()) === 24, '初始 24 笔虚构交易渲染完成');

  // Add expense 123.45
  await page.fill('#tx-date', '2026-12-26');
  await page.fill('#tx-title', '测试新增采购');
  await page.selectOption('#tx-type', 'expense');
  await page.selectOption('#tx-category', '餐饮');
  await page.fill('#tx-amount', '123.45');
  await page.selectOption('#tx-status', 'cleared');
  await page.fill('#tx-note', '整数分精确验证');
  await page.click('#btn-save-tx');
  const afterAdd = await page.evaluate(() => window.FINANCE_8541_APP.getState());
  assert((await page.locator('#tx-tbody tr').count()) === 25, '新增交易后列表增至 25 条');
  assert(afterAdd.expenseCents === 1047445, '新增 ¥123.45 精确累加 12345 分（1035100 -> 1047445）', `expenseCents=${afterAdd.expenseCents}`);
  assert((await page.locator('#tx-tbody tr[data-id="TX-025"]').textContent()).includes('¥123.45'), '新增交易行正确展示格式化金额');

  // Integer-cent float edge: add 0.10 income then delete
  await page.fill('#tx-date', '2026-12-26');
  await page.fill('#tx-title', '浮点边界收入');
  await page.selectOption('#tx-type', 'income');
  await page.selectOption('#tx-category', '其他收入');
  await page.fill('#tx-amount', '0.10');
  await page.click('#btn-save-tx');
  const afterTiny = await page.evaluate(() => window.FINANCE_8541_APP.getState());
  assert(afterTiny.incomeCents === 1995010, '收入 +¥0.10 精确加 10 分（无浮点误差）', `incomeCents=${afterTiny.incomeCents}`);
  await page.click('#tx-tbody tr[data-id="TX-026"] .btn-delete-tx');
  assert((await page.locator('#tx-tbody tr').count()) === 25, '删除 TX-026 后恢复 25 条');

  // Edit TX-025
  await page.click('#tx-tbody tr[data-id="TX-025"] .btn-edit-tx');
  assert((await page.locator('#btn-cancel-edit').isVisible()) && (await page.locator('#btn-save-tx').textContent()).includes('保存修改'), '点击编辑进入编辑态并显示取消按钮');
  assert((await page.locator('#tx-title').inputValue()) === '测试新增采购', '编辑态表单回填原摘要');
  await page.fill('#tx-title', '测试编辑采购');
  await page.fill('#tx-amount', '200.00');
  await page.click('#btn-save-tx');
  const afterEdit = await page.evaluate(() => window.FINANCE_8541_APP.getState());
  assert(afterEdit.expenseCents === 1055100 && afterEdit.editingId === null, '编辑后支出精确更新为 1055100 分并退出编辑态', `expenseCents=${afterEdit.expenseCents}`);
  assert((await page.locator('#tx-tbody tr[data-id="TX-025"]').textContent()).includes('测试编辑采购'), '编辑后列表摘要同步更新');

  // Delete TX-025 -> restore baseline
  await page.click('#tx-tbody tr[data-id="TX-025"] .btn-delete-tx');
  const afterDelete = await page.evaluate(() => window.FINANCE_8541_APP.getState());
  assert((await page.locator('#tx-tbody tr').count()) === 24 && afterDelete.expenseCents === 1035100, '删除测试交易后恢复 24 条与基线支出 1035100 分');

  // 7. Search, filter, sort
  await page.fill('#filter-search', 'TX-005');
  assert((await page.locator('#tx-tbody tr').count()) === 1, '搜索 TX-005 命中 1 条');
  await page.fill('#filter-search', '不存在XYZ');
  assert((await page.locator('.empty-state').count()) === 1, '无匹配时展示空状态');
  await page.click('#btn-reset');
  assert((await page.locator('#tx-tbody tr').count()) === 24, '重置筛选恢复 24 条');

  await page.selectOption('#filter-category', '餐饮');
  assert((await page.locator('#tx-tbody tr').count()) === 4, '按类目“餐饮”筛选剩 4 条');
  await page.selectOption('#filter-status', 'pending');
  assert((await page.locator('.empty-state').count()) === 1, '餐饮 + 待核销组合筛选展示空状态');
  await page.click('#btn-reset');
  await page.selectOption('#filter-status', 'pending');
  assert((await page.locator('#tx-tbody tr').count()) === 2, '按状态“待核销”筛选剩 2 条');
  await page.click('#btn-reset');

  // Multi-column sort: amountCents desc -> asc
  await page.click('th button[data-sort="amountCents"]');
  const descFirst = await page.locator('#tx-tbody tr').first().getAttribute('data-id');
  assert(descFirst === 'TX-019', '按金额降序第一行为 TX-019 (¥16,500.00)', `first=${descFirst}`);
  await page.click('th button[data-sort="amountCents"]');
  const ascFirst = await page.locator('#tx-tbody tr').first().getAttribute('data-id');
  assert(ascFirst === 'TX-023', '再次点击切换升序第一行为 TX-023 (¥30.00)', `first=${ascFirst}`);
  assert((await page.locator('th[aria-sort="ascending"]').count()) === 1, '表头 aria-sort 同步为 ascending');

  // 8. Detail modal + ESC/backdrop close
  await page.click('#tx-tbody tr[data-id="TX-005"] .btn-detail');
  await page.waitForSelector('#detail-modal:not([hidden])');
  const modalTitle = await page.locator('#modal-title').textContent();
  const modalKv = await page.locator('#modal-kv-grid').textContent();
  assert(modalTitle.includes('周末家庭聚餐') && modalTitle.includes('TX-005'), '详情弹窗展示对应交易标题', modalTitle);
  assert(modalKv.includes('¥568.00') && modalKv.includes('56800 分'), '详情弹窗同时展示元与整数分');
  assert((await page.evaluate(() => document.body.style.overflow)) === 'hidden', '弹窗打开锁定背景滚动');

  const shot2 = path.join(EVIDENCE_DIR, 'modal.png');
  await page.screenshot({ path: shot2, fullPage: false });
  pushLog(`[INFO] Screenshot saved: ${shot2}`);

  await page.keyboard.press('Escape');
  assert(await page.locator('#detail-modal').isHidden(), '按 Escape 可关闭详情弹窗');
  assert((await page.evaluate(() => document.body.style.overflow)) === '', '关闭弹窗恢复背景滚动');

  await page.click('#tx-tbody tr[data-id="TX-001"] .btn-detail');
  await page.waitForSelector('#detail-modal:not([hidden])');
  await page.mouse.click(8, 8);
  assert(await page.locator('#detail-modal').isHidden(), '点击遮罩可关闭详情弹窗');

  mon.assertClean('Desktop');

  // 9. Mobile responsive 390px + screenshot
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(220);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 4);
  assert(!overflow, '移动端 390px 无横向溢出');
  const shot3 = path.join(EVIDENCE_DIR, 'mobile.png');
  await page.screenshot({ path: shot3, fullPage: true });
  pushLog(`[INFO] Screenshot saved: ${shot3}`);

  mon.assertClean('Mobile');
  await context.close();

  // 10. Verify evidence screenshots
  for (const name of ['overview.png', 'modal.png', 'mobile.png']) {
    const p = path.join(EVIDENCE_DIR, name);
    const ok = fs.existsSync(p) && fs.statSync(p).size > 10000;
    assert(ok, `截图证据存在且有效: evidence/${name}`, fs.existsSync(p) ? `${fs.statSync(p).size} bytes` : 'missing');
  }
}

async function testFileProtocolSmoke(browser) {
  pushLog('\n--- Direct file:// Double-Click Smoke Check ---');
  const fileUrl = pathToFileURL(path.join(ROOT, 'reference', 'index.html')).href;
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const mon = attachMonitor(page, 'file-protocol');
  await page.goto(fileUrl, { waitUntil: 'load' });
  await page.waitForTimeout(200);
  assert((await page.locator('.kpi-card').count()) === 4, 'file:// 直开渲染 4 张 KPI 卡片');
  assert((await page.locator('#tx-tbody tr').count()) === 24, 'file:// 直开渲染 24 条交易记录');
  mon.assertClean('file://');
  await page.close();
}

async function main() {
  pushLog('============================================================');
  pushLog('ClawHunt #8541 Family Finance Planner — Unified Headless Self-Test');
  pushLog(`TIMESTAMP : ${startedAt.toISOString()}`);
  pushLog(`NODE      : ${process.version}`);
  pushLog(`PLATFORM  : ${os.platform()} ${os.release()} (${os.arch()})`);
  pushLog('============================================================');

  const expectedMock = testStaticAssetsAndDocs();

  const server = await startServer(0, ROOT);
  pushLog(`[INFO] Static server listening at ${server.baseUrl}`);

  const { browser, opts } = await launchBrowser();
  pushLog(`[INFO] Headless browser launched: ${JSON.stringify(opts)} (version=${browser.version()})`);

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

  const finishedAt = new Date();
  const durationMs = finishedAt.getTime() - startedAt.getTime();
  const status = failed === 0 ? 'PASS' : 'FAIL';
  pushLog('\n------------------------------------------------------------');
  pushLog(`BROWSER : ${opts.channel || 'chromium'} ${browser.version()}`);
  pushLog(`RESULT  : ${status}`);
  pushLog(`SUMMARY : ${passed} passed, ${failed} failed, ${durationMs} ms`);
  pushLog(`FINISHED: ${finishedAt.toISOString()}`);
  pushLog('============================================================');

  fs.writeFileSync(LOG_PATH, lines.join('\n') + '\n', 'utf8');
  pushLog(`[INFO] Log written to ${LOG_PATH}`);

  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  assert(false, 'Unhandled test runner error', err && err.stack ? err.stack : String(err));
  const finishedAt = new Date();
  pushLog(`RESULT  : FAIL (${passed} passed, ${failed} failed, ${finishedAt.getTime() - startedAt.getTime()} ms)`);
  fs.writeFileSync(LOG_PATH, lines.join('\n') + '\n', 'utf8');
  process.exit(1);
});
