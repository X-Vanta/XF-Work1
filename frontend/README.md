# 巷口小馆三端前端

工程包含 shared、customer、kds、admin 四个 workspace。三端独立构建，在同一端口下预览，演示实时数据通过 BroadcastChannel 和 localStorage 同步。

## 环境与启动

Node 20.19+ 或 22.12+，本轮使用 Node 24.18.0 与 npm 11.16.0。在 frontend 目录执行，所有命令前先设置 E 盘临时目录和缓存。

~~~powershell
$env:TEMP = 'E:\AntigravityData\.tmp'
$env:TMP = $env:TEMP
$env:TMPDIR = $env:TEMP
$env:npm_config_cache = 'E:\AntigravityData\.cache\npm'
$env:npm_config_logs_dir = $env:TEMP
$env:npm_config_logs_max = '0'
$env:PLAYWRIGHT_BROWSERS_PATH = 'E:\AntigravityData\.cache\playwright'
[void][IO.Directory]::CreateDirectory($env:TEMP)
npm.cmd config get cache
npm.cmd ci
npm.cmd run build
npm.cmd run preview:all
~~~

统一预览使用零依赖 Node HTTP 服务器，监听 localhost 的 5173 端口。各挂载点分别处理静态资源与 SPA fallback。

| 入口 | URL |
|---|---|
| 顾客端 | http://localhost:5173/?t=A3 |
| 后厨屏 | http://localhost:5173/kds/start |
| 店主后台 | http://localhost:5173/admin/login |

后台初始账号为 admin / 123456。任务提供的 KDS 门店口令为 1234，本地运行的初始口令配置在 packages/shared/utils/service.ts 的 demoPin。可在后台店铺设置中修改为自己的 4 位口令，修改后后厨会退出并要求重新登录。真实账号、口令和密钥应由后端管理。

开发联调可运行 npm.cmd run dev:all。Vite 分别运行在 5173、5174、5175，顾客端代理 /kds/ 与 /admin/ 到其对应开发服务器。跨端演示应始终使用上表中的 5173 地址。各端也保留 dev:customer、dev:kds、dev:admin 命令。构建 base 分别为 /、/kds/、/admin/。

## 验收

在上述 E 盘环境变量已设置的同一终端运行下列命令。浏览器验收会自行启动 preview:all 使用的服务器，请先停止占用 5173 的预览或开发服务。

~~~powershell
npm.cmd run typecheck
npm.cmd run build
npm.cmd run scan
npm.cmd test
npm.cmd run test:browser
~~~

浏览器测试依赖 E 盘已有的 Playwright Chromium。缺少时执行 npx.cmd playwright install chromium，安装路径由 PLAYWRIGHT_BROWSERS_PATH 指定。

- typecheck 覆盖四个包。
- build 分别输出 apps/customer/dist、apps/kds/dist、apps/admin/dist。
- scan 覆盖四包源码，检查裸色值、文案违禁词、emoji 与 any。色值仅豁免设计 token、主题、图表主题、小票打印色。词典定义和设计原文系统提示词属于检测规则与文档数据，业务展示文案仍执行违禁词扫描。Vue 插槽名、CSS 尺寸与业务文案分别解析。
- test 验证价格、规格、订单幂等、词表、AI、SSE、份数上限、KDS 合并、送达计时及系统提示词全文一致性。
- test:browser 使用实际三标签页，通过 UI 操作后台、顾客端、KDS。验证售罄/改价广播、收单 ack 与状态推进、58mm 小票预览和打印 iframe、AI 调用详情与配置、菜品描述拦截、桌牌预览和 PDF/ZIP 下载、词库热更新、设置保存、三档视口以及零 console error/pageerror。字体请求在测试中使用本地空响应，使用系统字体。测试不保存截图或下载文件。

完整工程文件列表见 FILES.md，本轮验收结论见 VERIFICATION.md。tests/browser.mjs 保留前序顾客端专项脚本，当前入口为 tests/run.mjs 与 tests/three-end.mjs。

## 页面与能力

后台 A01–A10 包含登录、概览、菜品列表、菜品编辑抽屉、分类、订单及详情、桌码、AI 日志与配置、违禁词库、设置与分享配置。导航可在窄屏展开。

桌牌预览为 105×148mm，PDF 在 A4 上拼四张并带裁切线。二维码为矢量模块，印章和中文文字使用 305dpi 画布嵌入，避免中文字体缺失。四张 A6 满版拼在 A4 时没有额外 3mm 出血空间，专业印刷出血需更大纸张或另行单张输出。PNG ZIP 包含固定打包码，二维码指向当前 origin，正式打印前应在正式域名导出。

后厨包含口令、看板、合并、订单详情、已完成、小票预览。动作按钮需按住 150ms。竖屏显示横屏提示。小票通过独立 iframe 打印，物理打印需要浏览器和打印机选择 58mm 纸宽。

AI 配置不在演示存储中保存真实 API Key。日志掩去密钥和手机号，展示模型/工具/过滤耗时、对话、工具 JSON 与原始数据导出。顾客端不再展示 AI 思考过程，后台「顾客端展示 AI 过程」开关仅同步设置。

设置支持多段营业时间、公告、打包费、份数上限、用餐人数、出餐公式、后厨阈值与打印、口令、群通知、语音、分享和离开确认。本地运行每 15 秒根据营业时段同步开关，正式环境应由服务器调度。群通知演示只校验和保存地址，不发送外部消息。语音演示使用浏览器中文音色，选择云服务需要后端接入。

## 后端联调与边界

默认 VITE_USE_MOCK=true。切换 .env 中的模式并设置 VITE_API_BASE 后，HTTP/SSE/Socket.IO 适配位于 packages/shared/realtime。接口签名以 bus.ts 和各管理页面为准。需要联调的服务包括登录与会话、订单持久化和幂等、菜单版本与广播、KDS ack、AI 服务端密钥与流式调用、群机器人、云 ASR/TTS、公众号 JSSDK 分享签名。

演示数据与口令仅保存在当前浏览器同源存储，不具备服务端权限隔离。生产环境必须由后端鉴权，Webhooks 和 API Key 保存在服务端。跨设备实时联动需后端 Socket.IO，BroadcastChannel 仅覆盖同源浏览器标签页。无在线后厨时演示层会在约 2 秒后模拟 ack，验收时由真实 KDS 标签页主动确认。

构建目前保留 Element Plus 和图表包的体积提示。首屏性能优化可继续进行按需组件导入和缓存策略配置。未实际连接热敏打印机或微信客户端验证。
