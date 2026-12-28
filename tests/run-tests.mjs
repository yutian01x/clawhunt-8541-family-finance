// Node test suite for finance-core.js against inputs/mock-data.json.
// Run from repo root: node tests/run-tests.mjs   (exit 0 = all pass)
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const require = createRequire(import.meta.url);
const C = require("../reference/finance-core.js");
const data = JSON.parse(readFileSync(new URL("../inputs/mock-data.json", import.meta.url), "utf8"));

let pass = 0, fail = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : ` got=${JSON.stringify(got)} want=${JSON.stringify(want)}`));
  ok ? pass++ : fail++;
};
const throws = (name, fn) => { try { fn(); eq(name, "no-throw", "throw"); } catch { eq(name, "throw", "throw"); } };

const t = C.totals(data.transactions);
eq("income total (cents)", t.incomeCents, 2108650);
eq("expense total (cents)", t.expenseCents, 1203890);
eq("net = income - expense", t.netCents, t.incomeCents - t.expenseCents);
eq("expense categories >= 6", Object.keys(C.categoryTotals(data.transactions)).length >= 6, true);
eq("category sum = expense total",
  Object.values(C.categoryTotals(data.transactions)).reduce((a, b) => a + b, 0), t.expenseCents);

const budgets = C.budgetStatus(data.budgets, data.transactions);
eq("entertainment budget is over", budgets.find(b => b.category === "娱乐").status, "over");
eq("housing budget is warn (>=80%)", budgets.find(b => b.category === "住房").status, "warn");
eq("over means spent > limit", budgets.filter(b => b.status === "over").every(b => b.spentCents > b.limitCents), true);

const bal = C.accountBalances(data.accounts, data.transactions);
const opening = data.accounts.reduce((s, a) => s + a.openingCents, 0);
eq("balances = opening + net", Object.values(bal).reduce((a, b) => a + b, 0), opening + t.netCents);
throws("unknown account rejected", () => C.accountBalances(data.accounts,
  [{ type: "expense", category: "餐饮", account: "nope", date: "2026-12-01", amountCents: 100 }]));

eq("goal remaining", C.goalProgress(data.goals[0]).remainingCents, 1620000);
eq("goal months ceil", C.goalProgress(data.goals[0]).monthsToGoal, 6);
eq("future value zero rate = principal", C.futureValueCents(100000, 0, 2), 2400000);
eq("future value positive rate > principal", C.futureValueCents(300000, 250, 5) > 18000000, true);
eq("yuanToCents 128.50", C.yuanToCents("128.50"), 12850);
eq("yuanToCents 7", C.yuanToCents("7"), 700);
throws("yuanToCents rejects 3 decimals", () => C.yuanToCents("1.234"));
throws("yuanToCents rejects zero", () => C.yuanToCents("0"));
throws("float cents rejected", () => C.assertTx(
  { type: "expense", category: "餐饮", account: "everyday", date: "2026-12-01", amountCents: 10.5 }));
eq("formatYuan", C.formatYuan(123456), "¥1,234.56");
eq("formatYuan negative", C.formatYuan(-500), "-¥5.00");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
