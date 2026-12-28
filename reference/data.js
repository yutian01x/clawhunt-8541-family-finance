(function () {
  window.FINANCE_8541_DATA = {
    meta: {
      title: '暖家家庭理财规划站',
      subtitle: 'ClawHunt #8541 参考实现 · 2026 年 12 月模拟账期（零外链 / 整数分结算）',
      disclaimer: '免责声明：本页面所有收支、预算与储蓄目标均为虚构 Mock 数据，仅用于界面与交互演示，不构成任何真实金融信息或投资建议。',
      anchorMonth: '2026-12',
      currency: '¥'
    },
    expenseCategories: ['住房', '餐饮', '交通', '教育', '医疗', '日用', '娱乐', '通讯'],
    incomeCategories: ['工资收入', '其他收入'],
    trendSeries: [
      { label: '07月', surplusCents: 742000 },
      { label: '08月', surplusCents: 815000 },
      { label: '09月', surplusCents: 788000 },
      { label: '10月', surplusCents: 864000 },
      { label: '11月', surplusCents: 912000 },
      { label: '12月', surplusCents: 959900 }
    ],
    budgets: [
      { category: '住房', limitCents: 450000, color: '#1d4ed8' },
      { category: '餐饮', limitCents: 220000, color: '#e11d48' },
      { category: '交通', limitCents: 80000, color: '#0f766e' },
      { category: '教育', limitCents: 150000, color: '#7c3aed' },
      { category: '医疗', limitCents: 60000, color: '#d97706' },
      { category: '日用', limitCents: 90000, color: '#0284c7' },
      { category: '娱乐', limitCents: 70000, color: '#16a34a' },
      { category: '通讯', limitCents: 30000, color: '#64748b' }
    ],
    savingsGoals: [
      {
        id: 'GOAL-01',
        name: '家庭应急储备金',
        targetCents: 12000000,
        savedCents: 7200000,
        monthlyCents: 400000,
        note: '覆盖 6 个月家庭基础开支的模拟储备目标。'
      },
      {
        id: 'GOAL-02',
        name: '年度亲子旅行基金',
        targetCents: 2400000,
        savedCents: 1680000,
        monthlyCents: 120000,
        note: '用于演示按月定额储蓄的进度推算。'
      },
      {
        id: 'GOAL-03',
        name: '家电升级备用金',
        targetCents: 1500000,
        savedCents: 1500000,
        monthlyCents: 100000,
        note: '用于演示目标 100% 达成时的边界展示。'
      }
    ],
    transactions: [
      { id: 'TX-001', date: '2026-12-01', title: '月度房租模拟支出', type: 'expense', category: '住房', status: 'cleared', amountCents: 380000, note: '虚构样例：固定居住支出。' },
      { id: 'TX-002', date: '2026-12-03', title: '物业与水电燃气', type: 'expense', category: '住房', status: 'cleared', amountCents: 42000, note: '虚构样例：月度公用事业费用。' },
      { id: 'TX-003', date: '2026-12-04', title: '超市生鲜蔬果采购', type: 'expense', category: '餐饮', status: 'cleared', amountCents: 68500, note: '虚构样例：家庭周采购。' },
      { id: 'TX-004', date: '2026-12-06', title: '工作日午餐汇总', type: 'expense', category: '餐饮', status: 'cleared', amountCents: 74200, note: '虚构样例：双职工工作日简餐。' },
      { id: 'TX-005', date: '2026-12-08', title: '周末家庭聚餐', type: 'expense', category: '餐饮', status: 'cleared', amountCents: 56800, note: '虚构样例：聚餐支出，使餐饮触发超支态。' },
      { id: 'TX-006', date: '2026-12-10', title: '咖啡与烘焙零食', type: 'expense', category: '餐饮', status: 'cleared', amountCents: 39500, note: '虚构样例：日常饮品零食。' },
      { id: 'TX-007', date: '2026-12-02', title: '地铁公交通勤月卡', type: 'expense', category: '交通', status: 'cleared', amountCents: 24000, note: '虚构样例：日常公共交通。' },
      { id: 'TX-008', date: '2026-12-12', title: '城际高铁往返票', type: 'expense', category: '交通', status: 'cleared', amountCents: 32500, note: '虚构样例：周末探亲出行。' },
      { id: 'TX-009', date: '2026-12-05', title: '在线编程与英语课程', type: 'expense', category: '教育', status: 'cleared', amountCents: 49900, note: '虚构样例：月度学习订阅。' },
      { id: 'TX-010', date: '2026-12-14', title: '家庭图书与绘本购置', type: 'expense', category: '教育', status: 'cleared', amountCents: 28600, note: '虚构样例：纸质书采购。' },
      { id: 'TX-011', date: '2026-12-09', title: '常规年度体检预约', type: 'expense', category: '医疗', status: 'cleared', amountCents: 48000, note: '虚构样例：体检基础套餐。' },
      { id: 'TX-012', date: '2026-12-15', title: '家庭常备药箱补货', type: 'expense', category: '医疗', status: 'cleared', amountCents: 16500, note: '虚构样例：使医疗预算触发超支态。' },
      { id: 'TX-013', date: '2026-12-07', title: '家居清洁洗护耗材', type: 'expense', category: '日用', status: 'cleared', amountCents: 31200, note: '虚构样例：日化补货。' },
      { id: 'TX-014', date: '2026-12-16', title: '厨房滤芯与收纳件', type: 'expense', category: '日用', status: 'cleared', amountCents: 43800, note: '虚构样例：使日用预算进入接近上限态。' },
      { id: 'TX-015', date: '2026-12-11', title: '电影与美术馆门票', type: 'expense', category: '娱乐', status: 'cleared', amountCents: 26000, note: '虚构样例：周末文娱。' },
      { id: 'TX-016', date: '2026-12-18', title: '郊野露营补给用品', type: 'expense', category: '娱乐', status: 'cleared', amountCents: 22500, note: '虚构样例：户外活动开销。' },
      { id: 'TX-017', date: '2026-12-05', title: '家庭宽带与手机套餐', type: 'expense', category: '通讯', status: 'cleared', amountCents: 19800, note: '虚构样例：固定通信费。' },
      { id: 'TX-018', date: '2026-12-19', title: '家庭云相册空间', type: 'expense', category: '通讯', status: 'cleared', amountCents: 4800, note: '虚构样例：使通讯预算进入接近上限态。' },
      { id: 'TX-019', date: '2026-12-10', title: '主业月度模拟薪资', type: 'income', category: '工资收入', status: 'cleared', amountCents: 1650000, note: '虚构样例：家庭主要工资收入。' },
      { id: 'TX-020', date: '2026-12-15', title: '设计咨询模拟稿费', type: 'income', category: '工资收入', status: 'cleared', amountCents: 280000, note: '虚构样例：兼职劳务收入。' },
      { id: 'TX-021', date: '2026-12-20', title: '闲置物品转让模拟', type: 'income', category: '其他收入', status: 'cleared', amountCents: 65000, note: '虚构样例：二手书籍与设备转让。' },
      { id: 'TX-022', date: '2026-12-21', title: '商圈停车费待核销', type: 'expense', category: '交通', status: 'pending', amountCents: 5500, note: '虚构样例：用于测试待核销状态筛选。' },
      { id: 'TX-023', date: '2026-12-22', title: '家庭音乐会员续费', type: 'expense', category: '娱乐', status: 'pending', amountCents: 3000, note: '虚构样例：待入账订阅。' },
      { id: 'TX-024', date: '2026-12-23', title: '亲子手工体验课', type: 'expense', category: '教育', status: 'cleared', amountCents: 18000, note: '虚构样例：周末素质教育活动。' }
    ]
  };
})();
