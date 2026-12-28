// finance-core.js — pure money logic, integer cents everywhere. No DOM, no dependencies.
// Works in the browser (window.FinanceCore) and in Node (module.exports) for tests.
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.FinanceCore = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const isCents = (v) => Number.isInteger(v);

  function assertTx(tx) {
    if (!tx || typeof tx !== "object") throw new TypeError("transaction must be an object");
    if (tx.type !== "income" && tx.type !== "expense") throw new TypeError("type must be income|expense");
    if (!isCents(tx.amountCents) || tx.amountCents <= 0) throw new RangeError("amountCents must be a positive integer (cents)");
    if (!tx.category || !tx.account || !tx.date) throw new TypeError("category/account/date are required");
    return tx;
  }
  const sumCents = (txs, type) => txs.filter(t => !type || t.type === type).reduce((s, t) => s + t.amountCents, 0);

  function totals(txs) {
    txs.forEach(assertTx);
    const incomeCents = sumCents(txs, "income");
    const expenseCents = sumCents(txs, "expense");
    const netCents = incomeCents - expenseCents;
    return { incomeCents, expenseCents, netCents,
      savingsRateBps: incomeCents === 0 ? 0 : Math.round(netCents * 10000 / incomeCents) };
  }
  function categoryTotals(txs, type = "expense") {
    const out = {};
    for (const t of txs) if (t.type === type) out[t.category] = (out[t.category] || 0) + t.amountCents;
    return out;
  }
  function accountBalances(accounts, txs) {
    const out = {};
    for (const a of accounts) out[a.id] = a.openingCents;
    for (const t of txs) {
      if (!(t.account in out)) throw new RangeError("unknown account: " + t.account);
      out[t.account] += t.type === "income" ? t.amountCents : -t.amountCents;
    }
    return out;
  }
  // budget: {category, limitCents}; status ok|warn(>=80%)|over(>100%)
  function budgetStatus(budgets, txs) {
    const spent = categoryTotals(txs, "expense");
    return budgets.map(b => {
      if (!isCents(b.limitCents) || b.limitCents <= 0) throw new RangeError("limitCents must be positive integer");
      const spentCents = spent[b.category] || 0;
      const ratioBps = Math.round(spentCents * 10000 / b.limitCents);
      return { category: b.category, limitCents: b.limitCents, spentCents,
        remainingCents: b.limitCents - spentCents, ratioBps,
        status: spentCents > b.limitCents ? "over" : ratioBps >= 8000 ? "warn" : "ok" };
    });
  }
  function goalProgress(goal) {
    if (!isCents(goal.targetCents) || goal.targetCents <= 0) throw new RangeError("targetCents must be positive integer");
    if (!isCents(goal.savedCents) || goal.savedCents < 0) throw new RangeError("savedCents must be non-negative integer");
    const remainingCents = Math.max(0, goal.targetCents - goal.savedCents);
    return { ...goal, remainingCents,
      ratioBps: Math.min(10000, Math.round(goal.savedCents * 10000 / goal.targetCents)),
      monthsToGoal: remainingCents === 0 ? 0
        : goal.monthlyCents > 0 ? Math.ceil(remainingCents / goal.monthlyCents) : null };
  }
  // Future value of monthly deposits, compounded monthly. Returns integer cents.
  function futureValueCents(monthlyCents, annualRateBps, years) {
    if (!isCents(monthlyCents) || monthlyCents < 0) throw new RangeError("monthlyCents must be non-negative integer");
    if (!(years >= 0) || !(annualRateBps >= 0)) throw new RangeError("rate/years must be >= 0");
    const months = Math.round(years * 12), r = annualRateBps / 10000 / 12;
    if (months === 0) return 0;
    if (r === 0) return monthlyCents * months;
    return Math.round(monthlyCents * ((Math.pow(1 + r, months) - 1) / r) * (1 + r));
  }
  const yuanToCents = (s) => {
    const m = String(s).trim().match(/^(\d+)(?:\.(\d{1,2}))?$/);
    if (!m) throw new RangeError("amount must be a positive number with at most 2 decimals");
    const cents = parseInt(m[1], 10) * 100 + parseInt((m[2] || "0").padEnd(2, "0"), 10);
    if (cents <= 0) throw new RangeError("amount must be > 0");
    return cents;
  };
  const formatYuan = (cents) => {
    const sign = cents < 0 ? "-" : "", a = Math.abs(cents);
    return sign + "¥" + Math.floor(a / 100).toLocaleString("en-US") + "." + String(a % 100).padStart(2, "0");
  };
  return { assertTx, totals, categoryTotals, accountBalances, budgetStatus, goalProgress, futureValueCents, yuanToCents, formatYuan };
});
