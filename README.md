# ClawHunt #8541 · 家庭理财规划站（暖家家庭理财规划站）

> **MOCK DATA 声明**：本仓库所有收支记录、预算额度、趋势曲线与储蓄目标均为 100% 虚构演示数据，**不构成任何真实金融信息或投资建议**。全仓原创代码，零第三方 CDN 外链、零真实金融数据、零账号/密钥/Token。

面向普通家庭的纯前端、零构建月度收支与理财规划单页应用，基于自建模板库 `visual-coding-kit/templates/template-a-dashboard` 改造扩展。

---

## 仓库结构（平台验收四部分齐全）

```text
clawhunt-8541-family-finance/
├── brief/
│   └── requirements.md          # 原始需求文档 + 三轮演进说明（R1 记账 → R2 预算预警 → R3 储蓄目标）
├── inputs/
│   ├── mock-data.json           # 虚构数据：24 笔交易、8 项预算、3 个储蓄目标、6 个月趋势
│   └── wireframe.svg            # 原创 SVG 页面线框图
├── reference/
│   ├── index.html               # 可运行参考实现入口（支持 file:// 双击直开）
│   ├── theme.css                # 主题色与状态色变量
│   ├── styles.css               # 布局、卡片、表格、弹窗与响应式样式
│   ├── data.js                  # 与 inputs/mock-data.json 完全同构的前端内联数据（file:// 兼容）
│   └── app.js                   # 记账 CRUD、预算三态预警、SVG/Canvas 图表、储蓄计算器
├── scripts/
│   └── static-server.mjs        # 零依赖本地静态服务器（随机端口 0 / 防路径穿越）
├── tests/
│   └── run-all.mjs              # Playwright 无头自测 + 截图 + 证据日志生成
├── evidence/
│   ├── selftest-latest.log      # 真实运行日志（含 Node 与浏览器版本）
│   ├── overview.png             # 总览截图（桌面端全页）
│   ├── modal.png                # 交易详情弹窗截图
│   └── mobile.png               # 390px 移动端全页截图
├── rubric.json                  # 评分表（视觉 / 功能 / 定量各 4 条是/否判定项）
├── SOURCES-AND-LICENSE.md       # 原创声明与 MIT + 训练/改写授权
├── package.json
└── README.md
```

---

## 怎么运行

### 方式 1：直接双击（零构建、零依赖）

直接双击打开 `reference/index.html` 即可在浏览器中运行（无需安装依赖或构建）。

### 方式 2：本地静态服务器

```powershell
node scripts/static-server.mjs
# 或 npm run serve
# 默认 http://127.0.0.1:4173/reference/index.html，可用 PORT 环境变量指定端口
```

### 方式 3：运行无头自测与证据刷新

```powershell
npm install     # 首次安装 playwright-core（优先复用本机 Chrome / Edge）
npm test        # 运行 tests/run-all.mjs，刷新 evidence/selftest-latest.log 与 3 张 PNG 截图
```

---

## 功能清单

- **家庭理财主题 + Mock 声明**：顶部醒目横幅与徽章标注“虚构 Mock 数据 · 非投资建议”。
- **记账增删改（整数分结算）**：交易列表支持新增、编辑（回填 + 取消编辑）、删除；所有金额以整数分（`amountCents`）存储与加减，表单输入通过 `Math.round(Number(val) * 100)` 换算，杜绝浮点误差。
- **预算三态预警**：8 类目（住房/餐饮/交通/教育/医疗/日用/娱乐/通讯）预算进度条，颜色 + 文字双提示：`<80%` 正常、`80%–100%` 接近上限、`>100%` 已超支，增删改实时联动。
- **8 类目支出占比图**：原生 Canvas 2D 环形图（HiDPI 缩放 + 图例），零 CDN 外链。
- **近 6 个月结余趋势图**：原生 SVG 面积折线图（悬停/键盘聚焦精准像素 Tooltip，12 月实时联动）。
- **储蓄目标进度 + 月存模拟计算器**：3 个目标卡片展示进度与剩余；月存金额可调，完整处理月存 `0` / 负值 / 空值（提示“无法预计达成时间”，无 `Infinity`/`NaN`）及已达成（`0 个月`）边界。
- **搜索 / 筛选 / 排序 / 详情弹窗**：关键词搜索、类目/状态筛选、编号/日期/摘要/金额多列升降序排序、详情弹窗（ESC / 遮罩 / 按钮关闭、焦点恢复、背景滚动锁）。
- **响应式与双模式兼容**：390px 手机宽度无横向溢出；`file://` 双击与本地 HTTP 静态服务双模式零 `console.error`。

---

## Mock 数据声明

- `inputs/mock-data.json` 与 `reference/data.js` 中全部交易、预算、趋势和储蓄目标均为虚构演示数据，与真实银行、证券、基金或任何个人账户无关。
- 所有页面输出不构成任何投资、税务或财务建议。
