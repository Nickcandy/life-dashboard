# 碎片时间工具/API调研

更新时间：2026-12-02（按官方页面可见信息整理）

## 结论摘要

适合 5–10 分钟、可随时停止的优先级是：浏览器原生语音识别（口语练习）、Wikipedia API/ Open Trivia DB（小知识）、Merriam-Webster Learner’s Dictionary API（词汇）、Musicca（音乐/节奏小练习）和 2048（轻量游戏）。它们要么无需登录，要么可用短请求/单局完成；不建议把连续闯关、每日连胜或强通知机制作为默认入口。

## 候选清单

| 工具/API | 内容与 5–10 分钟适配 | 网页/API/嵌入 | 价格、登录、网络依赖 | 沉迷风险与建议 |
|---|---|---|---|---|
| **Web Speech API（SpeechRecognition）** | 浏览器直接把用户说的话转成文本，可做 30–60 秒跟读、发音自检或自由口述；一次会话可立即停止。 | 浏览器原生 JS API；无第三方 iframe 必需。MDN 明确说明 `SpeechRecognition` 的浏览器支持有限，部分浏览器使用服务端识别。适合做本地小组件。 | API 本身无单独收费或账号；需要浏览器实现和麦克风权限；服务端识别时需要网络。 | 低：没有积分/连续签到。应限制单次时长并提供“结束”按钮。来源：[MDN SpeechRecognition](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition)。 |
| **Merriam-Webster Learner’s Dictionary API** | 查询单词释义、音标、例句和发音，单词级请求天然适合 2–5 分钟复习。 | 官方 REST API（JSON/XML）；可在服务端代理后嵌入卡片。官方要求注册 API key。 | 官方文档显示免费开发者 key 有每日请求上限（页面当前列为 1,000 次/日；以账号控制台为准）；需要网络和 key，终端用户不必登录。 | 低到中：词典本身无奖励循环；若产品叠加无限刷题，需加每日上限。来源：[MW Developer Center](https://dictionaryapi.com/products/index)。 |
| **Wikipedia REST API** | 按词条获取摘要/首图，做“随机一个 5 分钟知识点”或主题卡片；可随时停止且不需要完成任务链。 | 官方 Wikimedia REST API，可直接从后端调用；允许网页应用使用。可嵌入自己的摘要卡，不建议 iframe 整页。 | API 免费；通常无需登录或 key，但需遵守 Wikimedia API 使用/速率与 User-Agent 政策；网络依赖。 | 低到中：百科跳转容易无限浏览。默认只展示一个词条、计时 5 分钟并隐藏连续推荐。来源：[Wikimedia REST API](https://en.wikipedia.org/api/rest_v1/)、[API etiquette](https://www.mediawiki.org/wiki/API:Etiquette)。 |
| **Open Trivia DB** | 返回分类、难度、题数可控的选择题；配置 5 题即可在几分钟内结束，支持随时退出。 | 官方 API 为 HTTPS JSON；无官方嵌入组件，适合自己做轻量卡片。需要处理题目 HTML 实体和 429 限流。 | API 免费、无需账号/key；需要网络。官方限制同 IP 每 5 秒最多请求一次，并建议使用 session token 防重复题。 | 中：分数/连答可能形成刷分循环。默认不显示总榜、不自动下一局，单局 5 题后结束。来源：[Open Trivia DB API](https://opentdb.com/api_config.php)、[API overview](https://opentdb.com/api.php)。 |
| **Musicca** | Musicca 提供音符、节奏、和弦等音乐理论练习，题目可单题完成，适合和弦/乐理碎片练习；可在网页直接使用。 | 官方网页工具；未发现面向第三方的公开 API 或官方嵌入 SDK，集成时应链接到其站点或自建同类练习，不要抓取页面。 | 官方站点提供免费练习；通常无需登录即可开始（登录/账户权益以站点当前页面为准）；网络依赖。 | 低到中：有分数/排行榜类反馈时可能诱发重复刷题。设置固定 5 分钟、结束即返回仪表盘。来源：[Musicca](https://www.musicca.com/)。 |
| **JustinGuitar – Beginner Guitar Course/Chord Library** | 官方课程与和弦资料适合选一个和弦形状、练 5 分钟；内容颗粒较大，用户可在任意小节停止。 | 官方网页/视频资源；未见公开 API 或官方 iframe SDK；可做外链入口或引用自己整理的和弦数据（注意版权）。 | 课程页面有大量免费内容；部分产品/课程可能要求账户或付费，需以具体页面为准；视频需要网络。 | 低：以练习内容为主，没有强制连胜。建议只呈现一个动作（如 C→G 转换）和计时器。来源：[JustinGuitar](https://www.justinguitar.com/)。 |
| **2048（官方开源实现）** | 单局可在几十秒到数分钟内完成；暂停/关闭不会影响后续，适合作为低认知负担的休息。 | 2048 官方 GitHub 仓库含 HTML/CSS/JS，可自托管并嵌入自己的页面（iframe 或组件化）；不是远程 API。 | 开源项目可自托管；无需登录；若使用在线演示则需要网络。许可证与仓库说明为准。 | 中：高分追逐和“再来一局”容易延长时间。默认单局后显示退出，去掉自动重开与排行榜。来源：[gabrielecirulli/2048](https://github.com/gabrielecirulli/2048)。 |
| **Web Audio API（节拍器/和弦听辨自建组件）** | 浏览器可生成节拍与简单音频，适合 2–5 分钟节拍跟随、和弦听辨；可在任意时刻停止。 | W3C/MDN 标准 API；无需外部服务、API key 或 iframe。适合在 life-dashboard 内做可控小组件。 | API 免费、无需登录；现代浏览器本地运行，首次播放需用户手势；基本不依赖网络。 | 低：无内容推荐或奖励。应设置默认 60–90 秒练习和明确停止按钮。来源：[MDN Web Audio API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API)、[W3C Web Audio](https://www.w3.org/TR/webaudio/)。 |

## 选择与落地建议

1. **首批内嵌**：Web Speech API（口语）、Web Audio API（节奏/和弦听辨）和一个 5 题 Open Trivia DB 卡片。它们能在本地控制时长，且不需要把用户导向长内容流。
2. **外链入口**：Musicca、JustinGuitar、Wikipedia。按钮文案应明确“打开外部网站”，并在仪表盘显示预计 5 分钟，而不是自动打开。
3. **词汇服务**：若需要稳定的发音/释义版权与 SLA，使用 Merriam-Webster key 并由后端代理；key 不要放在前端。若只是离线小词库，可改用自有数据，减少网络依赖。
4. **反沉迷默认值**：每项只给一个短任务；显示剩余时间；完成或主动退出都记录为完成；不做无限滚动、排行榜、连续签到、自动播放和强推送。

## 核验边界

- “无公开 API/嵌入 SDK”表示在对应官方页面和开发者入口未找到公开接口，不等同于服务方绝对没有私有接口；上线前应再次查看其开发者条款。
- 价格、速率上限和浏览器支持会变化；部署前应以链接页面和账号控制台的当前条款为准。
