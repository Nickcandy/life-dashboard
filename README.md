# 今天 · 我的工作台

以"今天"为中心的个人工作台：日程、待办、随手记、每日总结、本周目标、购物清单和碎片练习。

## 结构

- `server.py`：HTTP 服务与 JSON API（无第三方依赖，Python 3.9+）
- `store.py`：SQLite 存储（`data/life.db`），首次启动时自动导入旧的 JSON 数据
- `static/app.html`：单页前端，`/`、`/index.html`、`/mobile.html` 都打开它
- `static/practice.js`：碎片练习面板（知识卡、吉他、英语、拉伸、计时器），在主页里打开，不跳页
- `cards/sync_notes.py`：把 myMD 笔记提炼成知识卡
- `calendar-data.json` 等 JSON：旧数据，已导入 SQLite，仅作备份

## 用法

- `⌘K` 或 `/`：记一笔。回车加为待办/日程，`⌘↵` 存为随手记
- 快速输入会自动识别：`明天 15:00 和远哥开会`（日程）、`周三 交报告`（待办）、`买酱油`（购物清单）
- `N` 加待办、`←` / `→` 翻页、`T` 回到今天、`1` / `2` / `3` 切换日/周/月
- 双击标题或时间可直接修改；过期未完成的待办会集中显示，一键"全部移到今天"

## 本地运行

```bash
python3 server.py
```

打开 `http://127.0.0.1:8787/`。

## API

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/day?d=YYYY-MM-DD` | 某天的全部数据（默认今天，按上海时区） |
| GET | `/api/range?from=&to=` | 周/月视图数据（最多 62 天） |
| POST / PATCH / DELETE | `/api/items[/id]` | 待办（todo）、日程（event）、购物（shopping） |
| PUT | `/api/days/YYYY-MM-DD` | 当天总结 `summary`、明天打算 `plan` |
| POST / DELETE | `/api/entries[/id]` | 随手记 |
| POST / PATCH / DELETE | `/api/goals[/id]` | 本周目标 |

## 线上部署

运行目录是 `/opt/life-dashboard/`，服务名 `life-dashboard.service`。

- 主地址（HTTPS）：`https://23-100-105-54.sslip.io:8443/` —— Caddy（`/etc/caddy/Caddyfile`）反代到 8787，Let's Encrypt 证书自动续期（HTTP-01，用 80 端口）。443 被 v2ray 占用，所以用 8443。sslip.io 把域名直接解析到 IP，不用买域名。
- 旧地址 `http://23.100.105.54:8787/` 仍可用（菜单栏、笔记同步脚本走这个）。

一条命令部署（先备份服务器数据到 `/opt/life-dashboard/backups/<时间戳>/`，再上传代码并重启）：

```bash
./deploy.sh lnx@23.100.105.54 -i ~/.ssh/life_dashboard
```

脚本只上传 `FILES` 列表里的代码文件，**不会覆盖服务器上的 `data/` 和各个 JSON 文件**。新增代码文件时记得加到脚本的 `FILES` 列表里。首次启动会把服务器上现有的 JSON 数据（含手机端随手记）导入 `data/life.db`，只导入一次；原 JSON 文件保留为备份。

## 备份

- 服务器：`life-dashboard-backup.timer` 每天 03:30（上海）运行 `backup.py`，生成 `backups/daily/life-YYYY-MM-DD.db.gz`（SQLite 在线备份 + 完整性检查），保留 30 天。手动跑：`sudo systemctl start life-dashboard-backup`。
- Mac：`backup/install-mac.sh` 安装 LaunchAgent，每天 10:00（错过就在唤醒后）用 rsync 把上面的文件夹同步到 `~/Documents/life-dashboard-backups/`，本地保留半年，日志在同目录 `pull.log`。
- Mac 的同一个定时任务也会跑 `invest_sync.py sync`（投资持仓 ⇄ 笔记库）。改了脚本后重跑 `bash backup/install-mac.sh`。
- 恢复：`gunzip -c life-YYYY-MM-DD.db.gz > data/life.db`，然后重启服务。

## 每周回顾

周视图底部有「本周回顾」：本周记录天数、完成/未完成、目标、练习次数，加上 DeepSeek 写的回顾（做成的 / 还拖着的 / 下周试试）。每周日 21:00 自动生成并发到微信；微信里发「周报」随时查看。回复「下周目标 xxx」会记到下一周。API：`GET /api/review?week=YYYY-MM-DD`、`POST /api/review {"week"}`。

## AI 整理（DeepSeek）

- `⌘K` 里随便写一段话，回车后 DeepSeek 会拆成日程、待办、购物、感想，或者把已有的事标记完成、改期。你勾选确认后才会写入。
- 随手记卡片上的「✨ 整理」按钮效果相同；总结卡片上的「✨ 帮我写」会根据当天的记录起草总结和明天打算。
- API key 放在服务器的 `/opt/life-dashboard/secrets.env` 里（一行 `DEEPSEEK_API_KEY=sk-...`，权限 600），每次调用时读取，改了不用重启。没有 key 时页面会自动退回到本地规则解析。
- 可选环境变量：`DEEPSEEK_MODEL`（默认 `deepseek-chat`）、`DEEPSEEK_API_URL`。

## 微信（个人号，腾讯 iLink / ClawBot）

- 网页右上角「微信」→ 生成二维码 → 用 iPhone 微信扫码并确认（需要微信 8.0.70+，「我 → 设置 → 插件」里能看到 ClawBot）。
- 连上后，直接发消息给这个机器人：自动用 DeepSeek 整理并写入工作台，回复整理结果。指令：`今天` / `明天` / `总结` / `撤销` / `帮助`。
- 每天 08:50 发早上简报，23:00 发晚间复盘提醒；在 23:00 之后 5 小时内回的感想会自动写进当天总结。时间可以用环境变量 `WECHAT_MORNING` / `WECHAT_EVENING` 修改。
- 限制：iLink 只允许机器人在用户发过消息后回复。我们会复用最后一次会话的 token，如果过期就退化为无 token 发送；如果提醒仍然发不出去，网页「微信」面板会显示原因。
- 凭证保存在服务器 `data/wechat.json`（权限 600）。只有扫码的人发来的消息会被写入。

## Mac 菜单栏（menubar/）

```bash
./menubar/install.sh
```

- 编译 `LifeBar.app` 到 `~/Applications`，并设置为开机自启。
- 菜单栏显示下一个日程或未完成数；点开能看今天的安排，点待办直接勾掉。
- `⌃⌥K` 在任何地方快速记一笔（走 DeepSeek 整理）；08:50 弹出通知，23:00 弹出"今天过得怎么样"输入框（如果当天总结还没写）。

## 碎片练习

主页右上角「🧩 练一下」或按 `P` 打开；右栏卡片也能直接进入各项。

- **知识卡**：从你的笔记提炼。先看标题想一想，空格翻开；`1` 懂了（几天后再出现）、`2` 再看看（明天再来）、`3` 换一张。可按领域筛选。
- **吉他**：14 段小练习（热身、五声音阶、布鲁斯乐句、击勾弦、指弹、Shuffle、强力和弦、扫弦进行），有六线谱、示范音、节拍器和速度调节。
- **英语**：默认「🏠 情景描述」——60 个日常犄角旮旯的场景（砖缝不齐、屏幕裂成蜘蛛网…），用英语描述，DeepSeek 给更地道的说法和关键词；也可以切回「💬 表达卡」。
- **小游戏**（5–10 分钟）：🔍 链上侦探（9 个真实事件改编：The DAO、Bitfinex、Mt.Gox、Poly、Ronin、Wormhole、Nomad、Euler、Bybit，看资金图找线索）、🥁 节奏打拍（Web Audio 精确计时，报平均偏差；请用外放或有线耳机）、📐 费米估算（24 题，可让 AI 点评思路）。
- **拉伸**：6 组适合久坐、照顾腰部的动作，每一步都有倒计时。
- **计时器**：1/3/5/10/25 分钟或自定义；关掉面板也继续计时，页面顶部显示剩余时间。
- 微信里发「练一下」也能收到一张卡，回「懂了 / 再看看 / 下一张」。

更新卡片（笔记有改动时重跑，没变的笔记会自动跳过）：

```bash
python3 cards/sync_notes.py --dry-run      # 先看会导入哪些笔记
python3 cards/sync_notes.py                # 导入
python3 cards/sync_notes.py --include-work # 同时导入 skyinsights_neo 工作笔记
```

只读取白名单里的文件夹（学习、投资学习与研究、个人项目等），跳过面试/求职、账号密钥、账本持仓、日记复盘，并会检查文件里是否有疑似密钥、卡号，有的话整篇跳过。

## 投资（按自己的规则）

顶部「投资」或按 `4`。数据源：腾讯/Yahoo 行情、蛋卷估值分位；服务器每天 08:35 和收盘后 15:40 自动刷新。

- **今天**：按规则 v2 生成的待办（卫星复核、核心仓偏离、估值档位、冷静期到期的计划交易…），首页右栏和早上的微信也会带上。
- **持仓 / 周线**：核心仓、卫星仓一览；周线图（13/40 周均线）+ 三个问题。
- **逻辑卡**：5 个问题 + 证伪条件，AI 只挑毛病不给结论；复核结论：证伪了 / 还成立 / 说不清（14 天后再看）。
- **交易**：下单前过规则检查（比例、估值、单票上限、规则外交易的三问 + 冷静期 + 每月 1 次 ≤3%），成交后持仓自动更新。
- **噪音·播客**：外部建议记下来，4 周后回看说对没有；播客笔记让 AI 提炼。
- **月度复盘**、**规则**原文。微信发「投资」看摘要。

工作台是持仓的主数据源，和笔记库 `myMD/03-投资` 同步：

```bash
python3 invest_sync.py push   # 笔记库 → 工作台（第一次，或在笔记库里改了持仓）
python3 invest_sync.py pull   # 工作台 → 笔记库 holdings.json + 05-工作台/工作台导出/
```

## 每日打分 · 年度回顾

- 「今天」页最下面给今天打分：总分 1–10 + 开心 / 没浪费时间 / 精力 / 睡眠（1–5），维度可改（最多 8 个），空着也行；再点一次同一个数字取消。微信发「打分 7」也行。周回顾会带上每天的分数和平均分。
- 月历页的「年度回顾」：一年的数字、每月记录、打分最高的几天、七个问题（自动保存）、笔记标题、投资这一年，AI 串成一篇回顾。`python3 cards/year_notes.py` 只发笔记标题，不发内容。

## 问问（助理）

网页右上角「💬 问问」或按 `/`；微信里直接发问题也行（问句会自动交给助理，「那上周呢」这种追问 10 分钟内会接着聊）。

助理会自己调用工具去查：今天概况、待办日程、每天的总结和随手记、打分统计、周回顾、投资（概况 / 单个持仓 / 规则 / 日志）、笔记库全文；
也能按你的要求改：记待办日程、挪日期、改标题、打分。微信里改完回「撤销」能撤回。

- AI：`secrets.env` 里配了 `AI_API_KEY` 就走网关（`AI_API_URL`、`AI_MODEL`，推理强度 `AI_REASONING`，默认 low），网关出错会自动退回 DeepSeek。
- 笔记搜索：关键词（SQLite FTS5 trigram，中文按子串匹配）+ 语义（网关的 `text-embedding-3-small`，512 维）两路合并。

把笔记库同步上去（只传改过的；Mac 的每日定时任务也会跑）：

```bash
python3 notes_sync.py --dry-run           # 看会发送 / 跳过哪些
python3 notes_sync.py
python3 notes_sync.py --include 08-职业发展  # 默认不发的文件夹要显式加
```

默认不发：`08-职业发展`、归档里的求职/面试/工作项目、`skyinsights_neo`、env 和账号密钥类文件、疑似含密钥或卡号的文件。
