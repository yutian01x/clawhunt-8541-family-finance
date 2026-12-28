"use strict";
window.__PAGE_ERRORS__ = [];
window.addEventListener("error", (e) => window.__PAGE_ERRORS__.push(String(e.message || e.type)));
const C = window.FinanceCore;
const COLORS = ["#2dd4bf", "#f5c451", "#fb7185", "#60a5fa", "#a78bfa", "#4ade80", "#f97316", "#e879f9"];
let state, editingId = null, seq = 100;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function load() {
  state = JSON.parse(JSON.stringify(window.MOCK_DATA));
  editingId = null;
}
function accountName(id) { return (state.accounts.find(a => a.id === id) || {}).name || id; }

function render() {
  const t = C.totals(state.transactions);
  $("sumIncome").textContent = C.formatYuan(t.incomeCents);
  $("sumExpense").textContent = C.formatYuan(t.expenseCents);
  $("sumNet").textContent = C.formatYuan(t.netCents);
  $("incomeCount").textContent = state.transactions.filter(x => x.type === "income").length + " 笔收入";
  $("expenseCount").textContent = state.transactions.filter(x => x.type === "expense").length + " 笔支出";
  $("savingsRate").textContent = "储蓄率 " + (t.savingsRateBps / 100).toFixed(1) + "%";
  const bal = C.accountBalances(state.accounts, state.transactions);
  $("sumBalance").textContent = C.formatYuan(Object.values(bal).reduce((a, b) => a + b, 0));
  $("accountLine").textContent = state.accounts.map(a => a.name + " " + C.formatYuan(bal[a.id])).join(" · ");
  renderChart(); renderBudgets(); renderGoals(); renderTable(); renderSim();
}

function renderChart() {
  const cats = state.categories.expense;
  const totals = C.categoryTotals(state.transactions, "expense");
  const values = cats.map(c => totals[c] || 0);
  const cv = $("categoryChart"), ctx = cv.getContext("2d");
  ctx.clearRect(0, 0, cv.width, cv.height);
  const max = Math.max(...values, 1), padL = 14, padB = 34, padT = 26;
  const bw = (cv.width - padL * 2) / cats.length;
  ctx.font = "13px sans-serif"; ctx.textAlign = "center";
  values.forEach((v, i) => {
    const h = (cv.height - padB - padT) * v / max, x = padL + i * bw + 8, y = cv.height - padB - h;
    ctx.fillStyle = COLORS[i % COLORS.length];
    ctx.beginPath(); ctx.roundRect(x, y, bw - 16, h, 6); ctx.fill();
    ctx.fillStyle = "#eef2fb"; ctx.fillText(C.formatYuan(v), x + (bw - 16) / 2, y - 7);
    ctx.fillStyle = "#9fb0cf"; ctx.fillText(cats[i], x + (bw - 16) / 2, cv.height - 12);
  });
  $("chartNote").textContent = cats.length + " 个支出类目 · 柱高与下方明细同源计算";
  $("chartLegend").innerHTML = cats.map((c, i) =>
    `<span><i style="background:${COLORS[i % COLORS.length]}"></i>${esc(c)} ${C.formatYuan(values[i])}</span>`).join("");
}

function renderBudgets() {
  $("budgetList").innerHTML = C.budgetStatus(state.budgets, state.transactions).map(b => `
    <div class="budget" data-category="${esc(b.category)}" data-status="${b.status}">
      <div class="row"><span>${esc(b.category)} <span class="tag ${b.status}">${b.status === "over" ? "已超支" : b.status === "warn" ? "接近上限" : "正常"}</span></span>
      <span>${C.formatYuan(b.spentCents)} / ${C.formatYuan(b.limitCents)}（${(b.ratioBps / 100).toFixed(0)}%）</span></div>
      <div class="bar ${b.status}"><div style="width:${Math.min(100, b.ratioBps / 100)}%"></div></div>
    </div>`).join("");
}

function renderGoals() {
  $("goalList").innerHTML = state.goals.map(g0 => {
    const g = C.goalProgress(g0);
    return `<div class="goal"><div class="row"><span>${esc(g.name)}（目标 ${esc(g.deadline)}）</span>
      <span>${C.formatYuan(g.savedCents)} / ${C.formatYuan(g.targetCents)}（${(g.ratioBps / 100).toFixed(0)}%）</span></div>
      <div class="bar"><div style="width:${g.ratioBps / 100}%"></div></div>
      <div class="row"><span class="note">还差 ${C.formatYuan(g.remainingCents)}</span>
      <span class="note">月存 ${C.formatYuan(g.monthlyCents)} · 约 ${g.monthsToGoal} 个月达成</span></div></div>`;
  }).join("");
}

function renderSim() {
  try {
    const monthlyRaw = ($("simMonthly").value || "0").trim();
    const monthly = monthlyRaw === "0" ? 0 : C.yuanToCents(monthlyRaw);
    const fv = C.futureValueCents(monthly, Math.round(parseFloat($("simRate").value || 0) * 100), parseFloat($("simYears").value || 0));
    const principal = monthly * Math.round(parseFloat($("simYears").value || 0) * 12);
    $("simResult").textContent = "到期约 " + C.formatYuan(fv) + "（本金 " + C.formatYuan(principal) + "，假设收益 " + C.formatYuan(fv - principal) + "）";
  } catch (e) { $("simResult").textContent = "请输入有效的模拟参数"; }
}

function renderTable() {
  const q = $("q").value.trim(), fa = $("filterAccount").value, ft = $("filterType").value;
  const rows = [...state.transactions].sort((a, b) => b.date.localeCompare(a.date))
    .filter(t => (!fa || t.account === fa) && (!ft || t.type === ft) &&
      (!q || (t.note + t.category).includes(q)));
  $("txBody").innerHTML = rows.map(t => `<tr data-id="${t.id}">
    <td>${esc(t.date)}</td><td>${esc(t.category)}</td><td>${esc(accountName(t.account))}</td><td>${esc(t.note)}</td>
    <td class="num ${t.type === "income" ? "amt-in" : "amt-out"}">${t.type === "income" ? "+" : "−"}${C.formatYuan(t.amountCents)}</td>
    <td><button type="button" class="ghost" data-act="edit">编辑</button><button type="button" class="ghost" data-act="del">删除</button></td></tr>`).join("");
  $("emptyState").hidden = rows.length > 0;
}

function fillCategories() {
  const type = $("fType").value;
  $("fCategory").innerHTML = state.categories[type].map(c => `<option>${esc(c)}</option>`).join("");
}
let controlsBound=false;
function initControls() {
  $("fAccount").innerHTML = state.accounts.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join("");
  $("filterAccount").innerHTML = '<option value="">全部账户</option>' +
    state.accounts.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join("");
  fillCategories();
  if (controlsBound) return; controlsBound=true;
  $("fType").addEventListener("change", fillCategories);
  ["q", "filterAccount", "filterType"].forEach(id => $(id).addEventListener("input", renderTable));
  ["simMonthly", "simRate", "simYears"].forEach(id => $(id).addEventListener("input", renderSim));
  $("resetBtn").addEventListener("click", () => { load(); initControls(); render(); });
  $("cancelEdit").addEventListener("click", stopEdit);
  $("txBody").addEventListener("click", (e) => {
    const btn = e.target.closest("button"); if (!btn) return;
    const id = btn.closest("tr").dataset.id, tx = state.transactions.find(t => t.id === id);
    if (btn.dataset.act === "del") { state.transactions = state.transactions.filter(t => t.id !== id); if (editingId === id) stopEdit(); render(); }
    if (btn.dataset.act === "edit" && tx) {
      editingId = id; $("formTitle").textContent = "编辑记录"; $("submitBtn").textContent = "保存修改"; $("cancelEdit").hidden = false;
      $("fDate").value = tx.date; $("fType").value = tx.type; fillCategories();
      $("fCategory").value = tx.category; $("fAccount").value = tx.account;
      $("fAmount").value = (tx.amountCents / 100).toFixed(2); $("fNote").value = tx.note;
    }
  });
  $("txForm").addEventListener("submit", (e) => {
    e.preventDefault(); $("formError").textContent = "";
    try {
      if (!$("fDate").value.startsWith(state.month)) throw new RangeError("date outside month");
      const tx = C.assertTx({ id: editingId || "t" + (++seq), date: $("fDate").value, type: $("fType").value,
        category: $("fCategory").value, account: $("fAccount").value,
        amountCents: C.yuanToCents($("fAmount").value), note: $("fNote").value.trim() || "（无备注）" });
      if (editingId) state.transactions = state.transactions.map(t => t.id === editingId ? tx : t);
      else state.transactions.push(tx);
      stopEdit(); $("fAmount").value = ""; $("fNote").value = ""; render();
    } catch (err) { $("formError").textContent = "请检查：日期须在本月内，金额需为大于 0、最多两位小数的数字。"; }
  });
}
function stopEdit() {
  editingId = null; $("formTitle").textContent = "记一笔"; $("submitBtn").textContent = "添加记录"; $("cancelEdit").hidden = true;
}

function selfTest() {
  const results = [], check = (name, ok) => results.push({ name, ok: !!ok });
  const before = C.totals(state.transactions);
  check("汇总与明细同源: 收入-支出=结余", before.incomeCents - before.expenseCents === before.netCents);
  check("支出类目 >= 6", Object.keys(C.categoryTotals(state.transactions)).length >= 6);
  check("存在超支预算且状态为 over", C.budgetStatus(state.budgets, state.transactions).some(b => b.status === "over"));
  check("金额解析 128.50 -> 12850 分", C.yuanToCents("128.50") === 12850);
  let threw = false; try { C.yuanToCents("1.234"); } catch { threw = true; }
  check("三位小数金额被拒绝", threw);
  check("零利率模拟 = 本金", C.futureValueCents(100000, 0, 2) === 2400000);
  const bal = C.accountBalances(state.accounts, state.transactions);
  const opening = state.accounts.reduce((s, a) => s + a.openingCents, 0);
  check("账户余额 = 期初 + 结余", Object.values(bal).reduce((a, b) => a + b, 0) === opening + before.netCents);
  check("页面错误数 = 0", window.__PAGE_ERRORS__.length === 0);
  $("resetBtn").click();
  $("fAmount").value = "100.00"; $("fNote").value = "自检临时记录";
  $("txForm").dispatchEvent(new Event("submit", { cancelable: true }));
  check("恢复示例后记账成功且无误报", state.transactions.length === 25 && $("formError").textContent === "");
  load(); initControls(); render();
  window.__TEST_RESULTS__ = results;
  $("testPanel").hidden = false;
  $("testList").innerHTML = results.map(r => `<li class="${r.ok ? "pass" : "fail"}">${r.ok ? "PASS" : "FAIL"} ${esc(r.name)}</li>`).join("");
  document.title = results.every(r => r.ok) ? "SELFTEST PASS" : "SELFTEST FAIL";
}

load(); initControls(); render();
if (new URLSearchParams(location.search).has("test")) selfTest();
