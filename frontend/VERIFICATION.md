# 三端工程验收

2026-12-25，Node 24.18.0，npm 11.16.0，Vite 7.3.8。

## 五项实际结果

| 命令 | 结果 |
|---|---|
| npm.cmd run typecheck | shared、admin、customer、kds 全部退出 0 |
| npm.cmd run build | admin、customer、kds 全部构建成功，退出 0 |
| npm.cmd run scan | files 108，keys 353，dishes 22，colors/words/emoji/any/copy/menu 均为 0 |
| npm.cmd test | 13 tests，13 pass，0 fail |
| npm.cmd run test:browser | Browser checks passed，console error 0，pageerror 0 |

## 本轮改动

- 新增 apps/admin/src/Settings.vue，完成 A10 与 P03。
- 修改 apps/admin/src/LogDrawer.vue、AiConfig.vue、Words.vue，修复类型错误和配置保存异常反馈。
- 修改 apps/admin/src/pdf.ts，PDF 二维码使用矢量模块。
- apps/admin/src/system-prompt.txt 与设计 05 第 7.1 节全文一致。
- 修改 apps/customer/src/pages/OrderStatus.vue，送达秒数保留 1 位。
- 修改 apps/customer/src/App.vue，同步分享元数据与封面。
- 修改 apps/kds/src/style.css，修复合并页空状态横向溢出。
- 修改 packages/shared/realtime/bus.ts、voice.ts，联动营业时段和语音设置。
- 修改 scripts/preview.mjs、package.json，同源服务路径固定并添加 dev:all。
- 修改 tests/scan.ts、shared.test.ts，新增 tests/run.mjs、three-end.mjs。
- 更新 README.md、FILES.md、VERIFICATION.md，三端 dist 已重新构建。

## 浏览器覆盖

真实后台、顾客、KDS 三个同源标签页。验证售罄/改价广播、下单与主动 ack、开始做/出餐/已取、K03 合并来源抽屉、K05 完成页、K06 58mm 小票和打印 iframe 调用、AI 日志与 720px 抽屉、顾客 AI 过程开关、A04 描述生成和违禁词替换、A07 桌牌预览/PDF/ZIP/批量生成、A09 词库热更新、A10 保存/放弃/公告校验及顾客广播。

最终桌牌 PDF 1333023 bytes，ZIP 344873 bytes，下载成功且文件头正确。送达后厨显示 0.0 秒，保留真实毫秒时间戳，未人为增加等待。

375×812、1280×800、1920×1080，后台八个路由、顾客菜单/AI/订单与 KDS 看板/合并/完成无页面横向溢出。KDS 竖屏显示设计要求的横屏提示。

额外通过开发服务器模块检查，GET /?t=A3、/kds/start、/admin/login 均 200。

## 边界与风险

- KDS 默认门店口令为 1234，后台默认初始账号为 admin / 123456，可在 A10 修改四位口令。
- 二维码为矢量，中文和印章为约 305dpi 位图。未完成文字转曲，A4 四张满版 A6 无额外 3mm 出血空间。
- 实体 58mm 打印机未连接，自动化拦截原生 print 弹窗并验证 iframe 内容和调用。
- 真实鉴权、AI 密钥、Webhook、云 ASR/TTS、跨设备 Socket.IO、微信 JSSDK 仍需后端联调。演示群通知不发送外部消息。
- 后台存在大于 500kB bundle 警告，Node 环境预设 C 盘额外证书读取失败提示不影响构建。
- 每条命令先将 TEMP/TMP/TMPDIR 与 npm 缓存设置到 E 盘，Chromium 浏览器和临时用户目录使用 E 盘配置。无主动向 C 盘写入的命令，无法对操作系统及宿主进程提供文件系统级无写入证明。

## 默认凭据收尾复核

本次仅同步默认凭据文档与回归测试。service.ts 已为 1234，Login.vue 已使用 admin / 123456，无需改动运行时代码。新增 KDS 默认口令单测，浏览器以全新上下文实际登录 admin / 123456 和 KDS 1234。五项验证全部退出 0，单测 13/13，扫描全部违规计数为 0，浏览器 console error 与 pageerror 均为 0。
