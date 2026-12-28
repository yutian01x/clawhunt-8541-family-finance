# 验证记录（真实运行，2026-12-28）

环境：Node v24.22.1、Python 3.12.3、Google Chrome for Testing 161.0.8219.4（headless）。

## 1. Node 测试套件
命令：`node tests/run-tests.mjs`（仓库根目录）
原始输出见同目录 `node-tests.txt`：21 passed, 0 failed，exit=0。

## 2. 干净环境启动 + 浏览器自检
命令：
```bash
cd reference && python3 -m http.server 18741
chrome --headless --no-sandbox --window-size=1280,1600 --screenshot=evidence/screenshot-home.png "http://127.0.0.1:18741/?test=1"
chrome --headless --no-sandbox --dump-dom "http://127.0.0.1:18741/?test=1"
```
真实结果：screenshot exit=0；页面标题 `SELFTEST PASS`；自检 9 条全 PASS：
汇总与明细同源、支出类目>=6、超支预算状态 over、金额解析 128.50->12850 分、
三位小数被拒绝、零利率模拟=本金、账户余额=期初+结余、页面错误数=0、恢复示例后记账成功且无误报。
截图见 `screenshot-home.png`（1280 宽，四汇总卡/8 类目图/预算三态/目标/表单/明细均可见）。

## 3. 零外部依赖检查
命令：`grep -RInE "https?://" reference/`
真实输出：`no external URLs in reference/`
