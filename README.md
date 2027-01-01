# 巷口小馆智能点餐系统

巷口小馆是一套面向真实餐饮门店的同源托管点餐系统，覆盖顾客点餐、后厨排产与店主管理。系统以菜单、库存状态、订单时间线和 AI 点餐助手为核心，帮助门店在一套部署中完成从选菜到出餐的协同。

## 产品架构

- 顾客 H5：`/`，扫码进入后选择桌号、浏览菜单、使用 AI 助手、确认订单并查看出餐状态。
- 后厨屏：`/kds/start`，使用四位门店口令进入，接收新订单并推进制作、出餐状态。
- 店主后台：`/admin/login`，管理菜单、价格、售罄状态、词库、AI 配置、店铺设置和订单记录。
- 后端 API 与 Socket.IO：`/api/*` 与 `/socket.io/*`，由同一 Node.js 进程提供；顾客静态资源位于根路径，另外两端分别位于 `/kds/` 与 `/admin/`。
- 数据层：SQLite + Prisma；上传文件进入 `UPLOADS_DIR`，菜单更新、订单状态和 AI 日志通过 Socket.IO 同步到相关端。

## V3.0 门店运营闭环

- **限量供应与准确结算**：限量菜品以服务端 SQLite 事务原子校验并扣减跨规格共享库存，库存不足时整单拒绝；取消、撤销或单品退菜后按未退数量原子回补。顾客确认结账时再次核价，并使用同一幂等键处理价格变动后的确认。
- **顾客与后厨实时协作**：顾客订单页支持催单和呼叫服务员，后厨屏实时展示提醒横幅及对应订单卡片标记；后厨可在估清抽屉按住菜品切换供应状态，顾客菜单同步更新，恢复供应后可再次下单。
- **顾客体验**：订单支持再来一单和在线添加菜品；顾客可设置忌口偏好，由 AI 对话提供推荐，连接模型暂不可用时可按预算和饮食限制使用门店离线快选。
- **店主管理与经营分析**：订单详情支持换桌和单品退菜，并将桌号、退菜数量与实付金额同步到相关终端；Dashboard 展示营业额、订单与客单价、品类营收、小时分布、库存预警及 AI 点单和后厨效率统计，可触发 AI 经营参谋生成复盘、备料与运营建议。
- **在线热备份**：店主管理后台「数据运维」可下载 SQLite 一致性热备份；仅管理员能调用 `GET /api/admin/backup/export`，服务端使用 `VACUUM INTO` 导出并清理快照临时文件。
- **健康探针**：同源 `GET /api/health` 检查 SQLite 可读状态并返回 `ok`、版本号 `3.0.0`、进程运行时长与 WAL 文件大小。桌面启动器通过 `/api/health` 探测服务启动和重启状态；首次初始化、安全凭据位置、服务重启和运行日志均在门店本地控制台管理。

## 运行环境

- Node.js `22.12+`
- npm `10+`
- 生产环境使用持久化磁盘保存 SQLite 数据库和上传文件；反向代理部署时转发 WebSocket Upgrade。
- 微信语音能力必须通过 HTTPS 提供；生产环境应配置受信任的证书和域名。

## 桌面一键启动（门店实用推荐）

直接双击根目录的 **`巷口小馆.exe`**（带朱砂印章图标的原生 Windows 桌面程序，零命令行窗口）：

- **首次双击自动初始化 + 每日凭据备忘**：首次启动自动创建 `backend/.env` 并生成独立的强随机密钥、店主初始密码和 4 位后厨口令（以后重启不会重置密码）；每次打开或重启都会在 `门店凭据记录/` 自动生成或刷新当天日期命名的 `YYYY-MM-DD-门店访问与凭据.txt`，完整记录三端本机/局域网地址及对应账号、密码、口令，点击控制台「今日凭据」即可随时打开查阅；
- **独立应用窗口入口**：控制台内置「店主管理后台」「后厨接单屏 (KDS)」「顾客点单端」三个一键按钮，点击即以无地址栏的纯净独立窗口打开；
- **局域网设备直连**：自动识别本机店面 Wi-Fi 局域网地址并支持一键复制，供后厨平板与顾客手机直接访问；
- **托盘常驻防误关**：关闭控制台窗口会自动最小化到任务栏右下角托盘，门店点单与接单持续运行；右键托盘图标点击「停止服务并退出」即可优雅停服不留残留进程；
- 可右键 `巷口小馆.exe` →「发送到」→「桌面快捷方式」，日常开店直接从桌面双击打开。

如需修改桌面启动器并重新编译，在 PowerShell 执行 `desktop\build.ps1` 即可。

## 命令行构建与启动

```powershell
cd frontend
npm ci
npm run build
cd ..\backend
npm ci
Copy-Item .env.example .env
npm run build
npm start
```

启动后访问 `http://127.0.0.1:5173/`。单端口服务会同时托管三端前端和后端接口。开发阶段可分别使用 `frontend` 工作区的 `npm run dev:customer`、`npm run dev:kds`、`npm run dev:admin`，代理会把 API、Socket.IO 和上传请求转发到后端。

## 环境变量

### 基础服务

- `PORT`、`HOST`：监听端口和地址。
- `NODE_ENV`：生产环境使用 `production`。
- `DATABASE_URL`：Prisma SQLite 地址，例如 `file:../data/xiangkou.db`。
- `UPLOADS_DIR`：菜品图片与上传文件目录。
- `SERVE_FRONTEND`、`FRONTEND_DIR`：是否启用同源静态托管以及三端构建产物目录。
- `APP_SECRET`：至少 32 字节的随机密钥，用于会话、AI 密钥和通知配置加密。
- `COOKIE_SECURE`：`auto`、`true` 或 `false`；反向代理下建议使用 `auto` 并正确传递 `X-Forwarded-Proto`。

### 首次初始化

- `INIT_ADMIN_USER`、`INIT_ADMIN_PASS`：首次建库时创建店主账号。
- `INIT_KDS_PIN`：首次建库时创建四位后厨口令。

### AI 模型

- `LLM_PROVIDER`、`LLM_BASE_URL`、`LLM_MODEL`、`LLM_API_KEY`、`LLM_TEMPERATURE`：兼容 OpenAI Chat Completions 与 SSE 的模型连接配置。
- DeepSeek 可使用 `https://api.deepseek.com`；通义千问可填写兼容网关地址和对应模型名。后台也可以在 AI 配置页更新连接参数，密钥仅保存加密值。

### 语音与通知

- `VOICE_PROVIDER`、`VOICE_APP_ID`、`VOICE_API_KEY`、`VOICE_API_SECRET`、`VOICE_NLS_TOKEN`、`VOICE_VOCABULARY_ID`、`FFMPEG_PATH`：阿里云 NLS 或讯飞云语音识别、合成及音频转换配置。
- `VOICE_SYNC_MENU`：设为 `true` 时同步门店菜单词汇到语音词表。
- `WECOM_WEBHOOK`、`FEISHU_WEBHOOK` 及通知事件配置：用于企业微信、飞书群通知；敏感值在后台保存为加密配置。

## 门店上线安全须知

1. 首次登录后立即修改店主初始密码和四位后厨口令，避免继续使用初始化值。
2. 生产环境为 `APP_SECRET` 生成独立、不可复用的强随机值，并通过安全的密钥管理方式注入。
3. 数据库和上传目录使用独立权限、定期备份和磁盘容量监控；不要把 `.env`、SQLite 文件或上传目录提交到版本库。
4. 反向代理必须启用 HTTPS、WebSocket 转发和安全响应头；微信语音能力在非 HTTPS 页面不可用。
5. 生产上线前确认店铺营业时间、桌号、通知接收群、AI 模型额度与词库内容，先用小范围门店流量观察日志和订单链路。

## 自动化校验

```powershell
cd frontend
npm.cmd run typecheck
npm.cmd run scan
npm.cmd test
npm.cmd run build

cd ..\backend
npm.cmd run typecheck
npm.cmd run build
npm.cmd test
npm.cmd run test:e2e
```

`backend` 的端到端验收会启动编译后的真实服务、临时 SQLite 数据库、临时上传目录和本地 OpenAI-Compatible SSE 替身；测试结束会关闭进程并清理临时文件。
