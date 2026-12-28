# 家庭理财规划站 — B1 Visual Coding 网站开发·金融理财·专家

一道完整的 Visual Coding 题，四部分齐全：

| 部分 | 位置 | 内容 |
|---|---|---|
| 1. 原始需求 | `brief/原始需求.md` | 脱敏虚构委托，含三轮演进与非目标 |
| 2. 输入素材 | `inputs/` | `mock-data.json`（虚构收支/预算/目标）、`wireframe.svg`（界面稿）、素材说明 |
| 3. 参考成品 | `reference/` | 零依赖原生 DOM+Canvas 网站 + 构建说明 |
| 4. 验收 rubric | `rubric.json` | 视觉/功能/定量各 4 条是/否条件，含判定方法 |

另附：`SOURCES-AND-LICENSE.md`（来源与授权，覆盖 AI 训练与评测并允许改写）、
`tests/run-tests.mjs`（Node 测试套件）、`evidence/`（真实运行输出与截图）。

## 运行参考成品
```bash
cd reference
python3 -m http.server 8000
# 打开 http://localhost:8000/        （自检版：http://localhost:8000/?test=1）
```

## 运行测试
```bash
node tests/run-tests.mjs   # 期望：全部 PASS，退出码 0
```

## 需求逐条对应
| 需求 | 实现 |
|---|---|
| 月度汇总四卡 | `app.js render()` + `finance-core.js totals()` |
| 明细表/筛选/搜索/编辑/删除 | `app.js renderTable()` 及表单逻辑 |
| 8 类目分类图与明细同源 | `categoryTotals()` 同一数据源绘 Canvas 柱状图 |
| 预算进度与三态预警 | `budgetStatus()`：≥80% warn、>100% over |
| 记账金额校验 | `yuanToCents()`：>0、最多两位小数，非法报错不入账 |
| 储蓄目标进度/达成月数 | `goalProgress()` |
| 储蓄模拟计算器 | `futureValueCents()`，页面含假设声明 |
| 整数分计算/零依赖/一条命令启动 | `finance-core.js` 纯逻辑，浏览器与 Node 共用 |
| 恢复示例数据/仅内存 | 「恢复示例数据」按钮；无上传、无落盘 |

全部数据为虚构 mock 数据，不构成投资建议。
