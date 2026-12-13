/* 小游戏：链上侦探（真实案例 + 模拟题）· 节奏打拍 · 费米估算；英语情景描述。
   每局 5–10 分钟，没有排行和连胜。依赖 app.html 的 $, api, esc, toast 和 practice.js 的 window.PracticeKit。 */
(function () {
'use strict';
const kit = () => window.PracticeKit;
const GM = { game: null, timers: [] };
try { GM.game = localStorage.getItem('ld-game') || null; } catch (e) {}
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = a => a[Math.floor(Math.random() * a.length)];

/* ================= 链上侦探 ================= */
// 图：nodes [id, 标签, 类型, 列, 行]；edges [from, to, 标签]。类型：bad 攻击者 / vic 受害方 / ex 交易所 / mix 混币 / br 跨链 / x 未知 / gov 机构
const CASES = [
  { id: 'dao', title: 'The DAO：一笔钱被转了好多遍', year: '2016', loss: '约 360 万 ETH', level: '入门',
    intro: '2016 年 6 月，以太坊上的众筹投资基金 The DAO 募集了约 1,200 万 ETH。17 日，有人开始从合约里源源不断地往外转钱，最后转走了约 360 万 ETH，接近三分之一。',
    steps: [
      { g: { n: [['D', 'The DAO 合约', 'vic', 0, 1], ['C', '攻击者的子 DAO', 'bad', 2, 1]], e: [['D', 'C', '转出 → 再转出 → 再转出 …（同一笔交易里很多次）']] },
        q: '同一笔交易里，DAO 合约给攻击者反复转了很多次钱。最可能是什么原因？',
        o: ['合约先转账、后扣余额；攻击者在收钱的回调里又发起提现，余额还没扣，就能一直提（重入）', '攻击者偷到了合约的私钥', '网络拥堵，同一笔交易被重复广播', '交易所在批量提现'],
        a: 0, x: '这就是著名的“重入攻击”。合约的顺序是“先给钱，再记账”。攻击者的合约在收到钱的瞬间又调用一次提现，这时余额还没被扣掉，于是可以一遍遍地提。修法很简单：先改状态（扣余额），再转账。' },
      { g: { n: [['C', '攻击者的子 DAO', 'bad', 0, 1], ['W', '攻击者能动用的钱包', 'x', 2, 1]], e: [['C', 'W', '要等锁定期结束才能转出']] },
        q: '钱进了攻击者建的“子 DAO”。按 The DAO 的规则，从子 DAO 提钱要先等一段锁定期。这对社区意味着什么？',
        o: ['攻击者马上就能把钱卖掉，什么都来不及', '大约有 4 周（28 天）的时间想办法', '钱永远取不出来，攻击者白忙', '只要报警就能冻结'],
        a: 1, x: '子 DAO 的规则让攻击者至少要等 28 天才能动这笔钱。这段时间成了社区讨论对策的窗口：分叉、白帽反击、还是什么都不做。' },
      { q: '最后以太坊社区怎么处理的？',
        o: ['交易所联合冻结了攻击者账户', '在第 1,920,000 个区块硬分叉，把被盗的钱转进退款合约；不同意的人继续用原链，也就是今天的以太经典（ETC）', '攻击者主动把钱还了', '什么都没做，承认“代码即法律”'],
        a: 1, x: '2016 年 7 月 20 日，以太坊在 1,920,000 号区块硬分叉，把 The DAO 相关的钱转进退款合约，投资人可以按比例取回 ETH。坚持“代码即法律”、不接受分叉的人留在原链上，就成了 ETC。' },
    ],
    end: '一次重入漏洞，把一条链分成了两条：ETH 和 ETC。',
    lesson: ['先改状态，再转账（Checks-Effects-Interactions）', '锁定期本身就是一种安全机制：它给了人反应时间'] },

  { id: 'bitfinex', title: 'Bitfinex：沉睡六年的 12 万枚比特币', year: '2016 → 2022', loss: '约 119,754 BTC', level: '进阶',
    intro: '2016 年 8 月，交易所 Bitfinex 被盗约 119,754 枚比特币（当时约 7,000 万美元）。大部分钱在几个地址里一动不动地躺了好几年，只偶尔有一小部分被慢慢转走。',
    steps: [
      { g: { n: [['A', '地址 A\n100 BTC', 'bad', 0, 1], ['B', '地址 B\n99.5 BTC', 'x', 1, 1], ['C', '地址 C\n99 BTC', 'x', 2, 1], ['D', '地址 D\n98.4 BTC', 'x', 3, 1], ['e1', '交易所 1', 'ex', 1, 0], ['e2', '交易所 2', 'ex', 2, 2], ['e3', '暗网市场', 'ex', 3, 0]],
              e: [['A', 'B', '99.5'], ['A', 'e1', '0.5'], ['B', 'C', '99'], ['B', 'e2', '0.5'], ['C', 'D', '98.4'], ['C', 'e3', '0.6']] },
        q: '被盗的钱被这样转出：每次切一小块给不同地方，剩下的大头转到一个新地址，一层层往下走。这种形状叫什么？',
        o: ['归集（把很多小钱合到一起）', '剥皮链（Peel chain）', '混币', '空投'],
        a: 1, x: '这就是“剥皮链”：像剥洋葱一样，每一层剥下一小块拿去用或换钱，大头继续往下传。好处是每次金额小、不显眼；坏处是链条很长，一路都是痕迹。' },
      { g: { n: [['A', '上一层\n42 BTC', 'bad', 0, 1], ['X', '地址 X\n0.3 BTC\n（以前收过很多笔钱）', 'x', 2, 0], ['Y', '地址 Y\n41.7 BTC\n（全新地址）', 'x', 2, 2]], e: [['A', 'X', '0.3'], ['A', 'Y', '41.7']] },
        q: '这一层交易有两个输出。哪一个最可能是“找零”，也就是钱还在攻击者手里？',
        o: ['X：金额小，而且以前收过很多笔钱', 'Y：金额大，而且是从没出现过的新地址', '两个都是攻击者的', '没办法判断'],
        a: 1, x: '常用的“找零判断”：找零地址通常是新生成的，金额是“剩下的大头”，而且之后会继续往下传。X 这种收过很多笔钱的地址，更像交易所的存款地址或服务商。' },
      { q: '剥下来的小块钱大多进了交易所。这对调查有什么用？',
        o: ['交易所有实名认证（KYC）和登录记录，执法部门可以调取账户资料', '交易所会自动把赃款退回', '没什么用，交易所里的钱查不到', '能直接看到攻击者的私钥'],
        a: 0, x: '链上只有地址，但交易所是“出口”：要把币换成钱，就得在交易所留下身份、IP、银行卡。哪怕用了很多假身份账户，这些账户之间的关联、登录习惯也会出卖人。' },
      { q: '2022 年 2 月，美国司法部宣布追回约 94,000 枚比特币（当时约 36 亿美元）。他们是怎么拿到这些币的？',
        o: ['让矿工把交易回滚', '在嫌疑人的网盘里找到一个加密文件，解密后里面是钱包地址和私钥', '嫌疑人主动交出', '从 Bitfinex 的备份里恢复'],
        a: 1, x: '调查人员拿到了 Ilya Lichtenstein 控制的网盘里的文件，解密后发现了约 2,000 个钱包地址和对应的私钥，于是把币转走扣押。他和 Heather Morgan 当时被捕，2023 年认罪，2024 年 Lichtenstein 被判 5 年。' },
    ],
    end: '钱可以等，但链上的痕迹不会消失；而最容易暴露的地方，永远是“换成钱”的那一步。',
    lesson: ['剥皮链：一层层切小块', '找零地址：新地址、剩下的大头、继续往下走', '交易所是出口，也是破案的突破口'] },

  { id: 'mtgox', title: 'Mt. Gox：账本和链对不上', year: '2011–2014', loss: '约 85 万 BTC', level: '入门',
    intro: 'Mt. Gox 一度处理全球大部分比特币交易。2014 年 2 月它停止提现并申请破产，说丢了约 85 万枚比特币（后来又在旧钱包里找回约 20 万枚）。',
    steps: [
      { g: { n: [['G', 'Mt. Gox 热钱包', 'vic', 0, 1], ['a', '地址 1', 'x', 1, 0], ['b', '地址 2', 'x', 1, 1], ['c', '地址 3', 'x', 1, 2], ['E', '交易所 BTC-e', 'ex', 2, 1]], e: [['G', 'a', '2011'], ['G', 'b', '2012'], ['G', 'c', '2013'], ['a', 'E', ''], ['b', 'E', ''], ['c', 'E', '']] },
        q: '钱不是一夜之间丢的，而是好几年里慢慢流出去的。外部研究者是怎么发现的？',
        o: ['把交易所内部账本（泄露的数据库）和链上余额对比，发现很早就对不上了', '有员工举报', '比特币价格暴跌提醒了大家', '矿工报告了异常'],
        a: 0, x: '安全研究者（WizSec）拿泄露的交易所数据库和区块链逐笔对账，发现从 2011 年起热钱包就不断有钱被转走，而交易所账面上用户余额却照常显示。“账面有钱、链上没钱”是交易所出事的典型信号。' },
      { q: '追下去发现，被盗的币有很大一部分流进了同一家交易所 BTC-e。这说明什么？',
        o: ['BTC-e 也是受害者', '巧合，大家都在用 BTC-e', '这家交易所很可能就是洗钱的出口，它的运营者或用户和盗币有关', '这些是 Mt. Gox 自己的冷钱包'],
        a: 2, x: '如果大量赃款反复流向同一个地方，这个地方就值得重点查。BTC-e 不做实名认证，长期被认为是洗钱渠道。' },
      { q: '结局是什么？',
        o: ['钱全部找回，用户拿回了全部比特币', '2017 年俄罗斯人 Alexander Vinnik 在希腊被捕，被指控通过 BTC-e 洗钱', '没有任何人被抓', 'Mt. Gox 的创始人自己承认偷了币'],
        a: 1, x: '2017 年 Vinnik 在希腊度假时被捕，美国指控他经营 BTC-e 并洗钱，其中就包括 Mt. Gox 被盗的币。Mt. Gox 的债权人则一直等到 2024 年才开始拿回部分比特币。' },
    ],
    end: '交易所说“钱都在”，要用链上余额来验证。',
    lesson: ['储备证明：账面余额要和链上对得上', '赃款反复流向的地方，就是重点怀疑对象'] },

  { id: 'poly', title: 'Poly Network：“白帽先生”', year: '2021', loss: '约 6.1 亿美元', level: '入门',
    intro: '2021 年 8 月 10 日，跨链协议 Poly Network 被盗约 6.1 亿美元的各种代币，分散在以太坊、BSC、Polygon 三条链上，是当时最大的 DeFi 盗窃案。',
    steps: [
      { g: { n: [['P', 'Poly Network', 'vic', 0, 1], ['h1', '黑客 · 以太坊', 'bad', 2, 0], ['h2', '黑客 · BSC', 'bad', 2, 1], ['h3', '黑客 · Polygon', 'bad', 2, 2], ['T', 'Tether 公司', 'gov', 3, 0]], e: [['P', 'h1', 'ETH、USDT…'], ['P', 'h2', 'BNB…'], ['P', 'h3', 'USDC…'], ['T', 'h1', '冻结 USDT']] },
        q: '被盗资产里有约 3,300 万 USDT。这一部分最快能被怎么处理？',
        o: ['矿工把交易回滚', 'USDT 的发行方 Tether 直接冻结这些地址上的 USDT', '跨链桥撤销交易', '没有办法'],
        a: 1, x: 'USDT、USDC 这类中心化稳定币，发行方可以在合约层面冻结某个地址。黑客偷走的如果是稳定币，往往最先被冻结；ETH、BTC 这类原生币就没人能冻。' },
      { q: '安全公司公开说，已经掌握了黑客的邮箱、IP 地址和设备指纹。这类信息通常是怎么来的？',
        o: ['区块里本来就记录了每笔交易的 IP', '黑客在作案前后用过中心化交易所或其他服务，留下了链下痕迹', '通过破解私钥', '靠猜'],
        a: 1, x: '区块链本身不记录 IP。但黑客总要从某个地方拿到第一笔手续费、要和交易所或网站打交道，这些服务会记下登录信息。链上追到交易所，链下就能接上身份。' },
      { q: '后来怎么样了？',
        o: ['黑客几天内把几乎全部资金还了回来，说自己是为了“好玩”和暴露漏洞', '黑客被捕入狱', '钱全部被洗掉了', 'Poly Network 倒闭'],
        a: 0, x: '黑客在链上留言、和项目方对话，最终在两周内归还了几乎全部资金。Poly Network 称他为“白帽先生”，给了 50 万美元赏金，还邀请他当首席安全顾问。被全网盯着的巨款，其实很难花出去。' },
    ],
    end: '盯上你的人越多，偷来的钱越难花。',
    lesson: ['中心化稳定币可以被冻结', '链上追到交易所，链下就能接上身份'] },

  { id: 'ronin', title: 'Ronin 桥：五把钥匙', year: '2022', loss: '约 6.2 亿美元', level: '进阶',
    intro: '2022 年 3 月 23 日，游戏 Axie Infinity 使用的 Ronin 跨链桥被转走 173,600 枚 ETH 和 2,550 万 USDC。直到 6 天后，项目方才发现。',
    steps: [
      { q: 'Ronin 桥的规则是：9 个验证者里有 5 个签名，就能放行一笔提款。攻击者是怎么做到的？',
        o: ['算力攻击（51% 攻击）', '合约重入漏洞', '拿到了 5 个验证者的私钥：4 个属于开发公司 Sky Mavis，1 个属于 Axie DAO', '猜中了私钥'],
        a: 2, x: '攻击者通过社会工程（据报道是一份假的招聘邀约）入侵了 Sky Mavis 的系统，拿到 4 把钥匙。第 5 把来自 Axie DAO：之前为了减轻负载，Axie DAO 临时授权 Sky Mavis 代签，授权到期后却没有撤销。9 个里 5 个，看起来很分散，实际上集中在一家公司手里。' },
      { q: '为什么过了 6 天才发现？',
        o: ['攻击者隐藏了交易', '没有对大额异常提现设监控，直到有用户想提 5,000 ETH 提不出来', '那几天链停了', '发现了但没公布'],
        a: 1, x: '6 亿美元从桥里流出，链上是完全公开的，却没有任何告警。最后是一个用户提款失败，才让团队意识到桥里的钱没了。监控和告警，和多签本身一样重要。' },
      { g: { n: [['H', '攻击者', 'bad', 0, 1], ['S', 'DEX\nUSDC → ETH', 'x', 1, 0], ['M', '混币合约', 'mix', 2, 1], ['E', '中心化交易所', 'ex', 2, 2], ['o1', '新地址', 'x', 3, 0], ['o2', '新地址', 'x', 3, 1]], e: [['H', 'S', '2,550 万 USDC'], ['S', 'H', 'ETH'], ['H', 'M', '100 ETH × 很多次'], ['H', 'E', '部分 ETH'], ['M', 'o1', '100 ETH'], ['M', 'o2', '100 ETH']] },
        q: '攻击者把钱拆成一笔笔正好 100 ETH，转进同一个合约，过一段时间再从别的地址取出来。这是在做什么？',
        o: ['买 NFT', '质押挖矿', '用混币器（Tornado Cash）切断“钱从哪来”的联系', '交税'],
        a: 2, x: '混币器的原理：很多人往同一个池子里存入固定面额（0.1、1、10、100 ETH），之后用新地址取出。因为面额一样，外人很难把“谁存的”和“谁取的”对上。所以“拆成整齐的固定金额”本身就是混币的信号。' },
      { q: '美国 FBI 后来认定攻击者是谁？',
        o: ['公司内部员工', '朝鲜的黑客组织 Lazarus Group', '竞争对手', '至今不知道'],
        a: 1, x: '2022 年 4 月，FBI 认定是朝鲜的 Lazarus Group，美国财政部制裁了攻击者地址；同年 8 月 Tornado Cash 也被制裁。9 月，执法部门和链上分析公司宣布追回了约 3,000 万美元。' },
    ],
    end: '“9 选 5”的多签，如果钥匙集中在一家，就等于没有多签。',
    lesson: ['多签要看钥匙实际在谁手里，临时授权要记得收回', '整齐的固定面额 + 同一个合约 = 混币', '监控告警和权限一样重要'] },

  { id: 'wormhole', title: 'Wormhole：凭空印出来的 12 万 ETH', year: '2022', loss: '约 3.2 亿美元', level: '进阶',
    intro: '2022 年 2 月 2 日，跨链桥 Wormhole 在 Solana 那一端被凭空铸造出 120,000 枚 wETH（包装 ETH），价值约 3.2 亿美元。',
    steps: [
      { g: { n: [['E', '以太坊：桥里锁着的 ETH', 'vic', 0, 1], ['S', 'Solana：wETH 合约', 'vic', 2, 1], ['H', '攻击者', 'bad', 3, 1]], e: [['E', 'S', '“我这边锁了 ETH”的消息（伪造）'], ['S', 'H', '铸造 120,000 wETH']] },
        q: '跨链桥的原理是：以太坊那边锁住 ETH，Solana 这边才铸造同样数量的 wETH。“凭空铸造”是怎么做到的？',
        o: ['攻击者真的在以太坊锁了 12 万 ETH', 'Solana 那端没有正确校验签名，攻击者伪造了一条“以太坊那边已经锁好了”的消息', '矿工作恶', 'wETH 合约本来就能随便印'],
        a: 1, x: 'Solana 端的合约在校验“守护者签名”时，用了一个可以被替换的系统账户，攻击者用伪造的账户骗过了校验。桥以为以太坊那边锁了钱，就照单铸造了 wETH。' },
      { q: '攻击者随后把其中约 93,750 枚 wETH 通过桥换回了以太坊上的真 ETH。这样一来，谁吃亏？',
        o: ['没人吃亏，反正是凭空印的', '桥里锁着的真 ETH 被提走，其他人手里的 wETH 失去了 1:1 的担保', '只有攻击者吃亏', '以太坊矿工'],
        a: 1, x: '假 wETH 换走了真 ETH。桥里剩下的 ETH 不够覆盖所有 wETH，每个持有 wETH 的人都可能拿不回足额的 ETH。这就是跨链桥风险：你手里的“包装币”只和桥的安全一样可靠。' },
      { q: '结局？',
        o: ['所有 wETH 作废', '背后的 Jump Crypto 第二天就补进 12 万 ETH；2023 年 2 月，又根据法院命令用“反向攻击”从攻击者的金库里拿回约 1.4 亿美元资产', '攻击者全部归还', '至今没有解决'],
        a: 1, x: 'Jump Crypto 先自掏腰包补上了缺口，让 wETH 恢复足额。一年后，攻击者把钱放在 Oasis 协议的金库里，Jump 和 Oasis 根据英国法院的命令，利用 Oasis 的管理权限把这部分资产转了回来。' },
    ],
    end: '包装币的价值，取决于桥那头锁着的真钱还在不在。',
    lesson: ['跨链桥 = 一个装满钱的合约，是最肥的攻击目标', 'wETH、wBTC 这类包装币有额外的桥风险'] },

  { id: 'nomad', title: 'Nomad：几百个人一起抢', year: '2022', loss: '约 1.9 亿美元', level: '入门',
    intro: '2022 年 8 月 1 日，跨链桥 Nomad 在几个小时里被掏空了约 1.9 亿美元。奇怪的是，动手的不是一个地址，而是几百个。',
    steps: [
      { g: { n: [['N', 'Nomad 桥', 'vic', 0, 1], ['a', '地址 1', 'bad', 2, 0], ['b', '地址 2', 'x', 2, 1], ['c', '地址 3', 'x', 2, 2], ['d', '…… 几百个地址', 'x', 3, 1]], e: [['N', 'a', '同一种调用'], ['N', 'b', '同一种调用'], ['N', 'c', '同一种调用'], ['N', 'd', '同一种调用']] },
        q: '几百个不同的地址，发出几乎一模一样的交易，只是收款地址不同。这是怎么回事？',
        o: ['同一个黑客控制了几百个地址', '一次合约升级把“空的根哈希”标成了可信，任何消息都能通过校验；第一笔攻击交易公开后，谁都可以复制它，只要把收款地址换成自己的', '项目方在空投', '机器人刷交易量'],
        a: 1, x: '升级后，一条从没被证明过的消息也会被当成有效。第一笔攻击交易在链上公开后，别人发现只要复制它、把地址换成自己的就能提钱，于是变成了一场“众筹式抢劫”。' },
      { q: 'Nomad 随后公开了一个还款地址，承诺还钱的人可以留下 10% 作为赏金。结果呢？',
        o: ['没人还', '一部分人自称白帽，陆续还回了几千万美元', '全部还回', '还款地址也被盗了'],
        a: 1, x: '有一部分人确实是“先抢下来替你保管”，事后归还了约 3,000 多万美元。但大部分钱没有回来。' },
    ],
    end: '链上一切都公开：一个漏洞一旦被用过一次，所有人都能抄作业。',
    lesson: ['合约升级是高风险操作，要审计、要测', '攻击交易本身就是公开的“教程”'] },

  { id: 'euler', title: 'Euler：链上喊话', year: '2023', loss: '约 1.97 亿美元', level: '入门',
    intro: '2023 年 3 月 13 日，借贷协议 Euler Finance 被闪电贷攻击，损失约 1.97 亿美元。',
    steps: [
      { q: '“闪电贷”是什么？',
        o: ['银行给的短期贷款', '在同一笔交易里借钱、用钱、还钱，不需要抵押；如果最后还不上，整笔交易作废', '只能借一秒钟的信用卡', '一种挖矿方式'],
        a: 1, x: '闪电贷让任何人都能在一瞬间调动巨额资金，只要在同一笔交易结束前还上。它本身没有恶意，但会把合约里任何一个小漏洞放大成巨额损失。' },
      { q: 'Euler 团队在链上给攻击者发了一条消息（转账时附带文字）：归还 90%、留下 10% 就不追究，否则悬赏追查。为什么要在链上喊话？',
        o: ['链上消息能冻结对方的钱', '攻击者的地址是唯一一个确定能“联系到他”的渠道', '这是法律要求', '为了吸引媒体'],
        a: 1, x: '大家都不知道攻击者是谁，但都知道他的地址。往这个地址转一笔带文字的交易，他一定能看到。这已经成了 DeFi 出事后的常规操作。' },
      { q: '结局？',
        o: ['攻击者在之后几周里陆续归还了几乎全部资金，并在链上道歉', '钱全部被洗掉', '攻击者被捕', 'Euler 关门'],
        a: 0, x: '3 月下旬开始，攻击者分批把资金还了回来，到 4 月初基本还完，还留言道歉。项目方最终宣布不再追究。' },
    ],
    end: '在链上，“谈判”也是一种追回手段。',
    lesson: ['闪电贷会放大任何小漏洞', '攻击者的地址，就是和他沟通的唯一渠道'] },

  { id: 'bybit', title: 'Bybit：签名人看到的不是他签的', year: '2025', loss: '约 40 万 ETH（约 15 亿美元）', level: '进阶',
    intro: '2025 年 2 月 21 日，交易所 Bybit 的一个以太坊冷钱包被盗约 40 万枚 ETH，约 15 亿美元，是史上最大的加密货币盗窃案。',
    steps: [
      { q: '这个冷钱包是多签钱包（Safe），几位签名人都在自己的设备上确认了这笔交易。为什么还会被盗？',
        o: ['私钥被暴力破解', '攻击者先入侵了 Safe{Wallet} 开发者的电脑，篡改了网页前端：签名人看到的是一笔正常转账，实际签下的却是“把钱包合约换成攻击者的合约”', '内部员工作案', '量子计算机'],
        a: 1, x: '这叫“所见非所签”。硬件钱包上只显示一串难懂的数据（盲签），签名人只能相信网页上的显示。网页被改了，签名就成了把钥匙交出去。' },
      { g: { n: [['H', '攻击者', 'bad', 0, 1], ['s1', '几十个中转地址', 'x', 1, 1], ['T', 'THORChain\n（跨链兑换）', 'br', 2, 0], ['X', '无需实名的兑换平台', 'ex', 2, 2], ['B', '比特币地址', 'x', 3, 1]], e: [['H', 's1', '分散'], ['s1', 'T', 'ETH'], ['s1', 'X', 'ETH'], ['T', 'B', 'BTC'], ['X', 'B', 'BTC']] },
        q: '盗来的 ETH 被迅速分散，再大量通过 THORChain 换成比特币。这一步是在做什么？',
        o: ['质押赚收益', '跨链兑换（chain hopping）：换到另一条链上，追踪要跨链对接，更难', '交手续费', '买 NFT'],
        a: 1, x: '每换一次链，追踪者就要在两条链之间重新对上资金。去中心化的跨链兑换没有人能冻结，所以成了洗钱的高速公路。据报道，大部分 ETH 在约 10 天内就被换走了。' },
      { q: 'FBI 在几天后认定攻击者是谁？',
        o: ['Bybit 内部员工', '朝鲜的黑客组织（TraderTraitor，属于 Lazarus 体系）', '某个竞争对手交易所', '至今未知'],
        a: 1, x: '2 月 26 日 FBI 公开认定是朝鲜所为。Bybit 设立了赏金计划，奖励帮助冻结资金的人，也从其他机构借来 ETH 补足了用户提款。' },
    ],
    end: '最强的冷钱包，也挡不住“你以为你签的是别的”。',
    lesson: ['盲签风险：要能看清自己签的是什么', '供应链攻击：被攻破的往往是你依赖的第三方', '跨链兑换让追踪变难'] },
];

// 模拟题：随机生成的小图，练判断套路
function simCase() {
  const t = pick(['peel', 'change', 'mixer', 'hot', 'bridge']);
  const amt = (a, b) => +(a + Math.random() * (b - a)).toFixed(2);
  if (t === 'peel') {
    const start = amt(40, 90); let left = start, prev = 'A';
    const n = [['A', `地址 A\n${start} BTC`, 'x', 0, 1]], e = [];
    ['B', 'C', 'D'].forEach((k, i) => {
      const cut = amt(0.2, 0.9); left = +(left - cut).toFixed(2);
      n.push([k, `地址 ${k}\n${left} BTC`, 'x', i + 1, 1], [`e${i}`, pick(['交易所', '兑换服务', '商户']), 'ex', i + 1, i % 2 ? 2 : 0]);
      e.push([prev, k, String(left)], [prev, `e${i}`, String(cut)]);
      prev = k;
    });
    return { title: '模拟：看形状', g: { n, e }, q: '资金一层层传下去，每层切一小块出去。如果要继续追“钱还在谁手里”，应该盯哪一条线？', o: ['每层切出去的小块', '一路往下传的大头（A → B → C → D）', '交易所', '没法追'], a: 1, x: '剥皮链里，大头那条线才是攻击者还控制着的钱；小块是用掉或换掉的部分，适合用来找“出口”。' };
  }
  if (t === 'change') {
    const big = amt(10, 50), small = amt(0.1, 2);
    const fresh = Math.random() < 0.5;
    const n = [['A', `付款地址\n${(big + small).toFixed(2)} BTC`, 'x', 0, 1], ['X', `地址 X\n${small} BTC\n${fresh ? '收过很多笔钱的老地址' : '全新地址'}`, 'x', 2, 0], ['Y', `地址 Y\n${big} BTC\n${fresh ? '全新地址' : '收过很多笔钱的老地址'}`, 'x', 2, 2]];
    return { title: '模拟：找零在哪', g: { n, e: [['A', 'X', String(small)], ['A', 'Y', String(big)]] }, q: '一笔交易两个输出。哪个更像找零（还在付款人手里）？', o: ['X', 'Y', '都是', '都不是'], a: fresh ? 1 : 0,
      x: fresh ? 'Y 是新地址、金额是剩下的大头，最像找零。X 这种收过很多笔钱的老地址更像收款方（交易所、商户）。' : '这次反过来：Y 是老地址，像收款方；X 是新地址，更像找零。金额大小只是参考，“新地址”通常更关键。' };
  }
  if (t === 'mixer') {
    const d = pick([1, 10, 100]);
    const n = [['H', '可疑地址', 'bad', 0, 1], ['M', '某个合约', 'mix', 2, 1], ['o1', '新地址 1', 'x', 3, 0], ['o2', '新地址 2', 'x', 3, 2]];
    return { title: '模拟：整齐的金额', g: { n, e: [['H', 'M', `${d} ETH × 8 次`], ['M', 'o1', `${d} ETH`], ['M', 'o2', `${d} ETH`]] }, q: `一个地址分 8 次、每次正好 ${d} ETH 转进同一个合约，几天后有新地址从这个合约取出同样 ${d} ETH。最可能是？`, o: ['质押', '混币', '交易所充值', '买 NFT'], a: 1, x: '固定面额、同一个池子、之后由新地址取出，是混币器的典型特征。追踪会在这里断掉，只能靠时间、金额、后续行为去猜。' };
  }
  if (t === 'hot') {
    const n = [['u1', '用户 1', 'x', 0, 0], ['u2', '用户 2', 'x', 0, 1], ['u3', '用户 3', 'x', 0, 2], ['d1', '存款地址 1', 'x', 1, 0], ['d2', '存款地址 2', 'x', 1, 1], ['d3', '存款地址 3', 'x', 1, 2], ['W', '地址 W', 'x', 2, 1], ['o', '很多提现', 'x', 3, 1]];
    return { title: '模拟：这是谁', g: { n, e: [['u1', 'd1', ''], ['u2', 'd2', ''], ['u3', 'd3', ''], ['d1', 'W', '归集'], ['d2', 'W', '归集'], ['d3', 'W', '归集'], ['W', 'o', '每天几千笔']] }, q: '很多地址各自收钱，再定期把钱汇总到 W；W 每天向外发出几千笔转账。W 最像什么？', o: ['个人钱包', '交易所热钱包', '混币器', '矿池'], a: 1, x: '“每个用户一个存款地址 → 归集到热钱包 → 热钱包处理提现”，这是中心化交易所的典型结构。' };
  }
  const n = [['H', '可疑地址（以太坊）', 'bad', 0, 1], ['B', '跨链桥合约', 'br', 1, 1], ['S', '另一条链上的新地址\n时间相同、金额相近', 'x', 3, 1]];
  return { title: '模拟：钱去哪了', g: { n, e: [['H', 'B', '50 ETH 存入'], ['B', 'S', '约 49.9 ETH 等值']] }, q: '钱存进跨链桥后在以太坊上“消失”了。怎么继续追？', o: ['追不了，结束', '看桥的另一端：在目标链上找同一时间、扣掉手续费后金额相近的取款', '去问矿工', '看价格走势'], a: 1, x: '跨链 = 一端锁、一端放。按时间和金额在另一条链上对出取款记录，就能接上线索。' };
}

const NODE_COLOR = { bad: 'var(--warn)', vic: 'var(--accent)', ex: 'var(--ok)', mix: '#a855f7', br: '#0ea5e9', gov: 'var(--muted)', x: 'var(--faint)' };
function graph(g) {
  if (!g) return '';
  const cols = Math.max(...g.n.map(n => n[3])) + 1, W = 640, H = 230, cw = W / cols;
  const pos = {};
  g.n.forEach(([id, , , c, r]) => { pos[id] = [cw * c + cw / 2, 40 + r * 75]; });
  const edges = g.e.map(([a, b, l], i) => {
    const [x1, y1] = pos[a], [x2, y2] = pos[b];
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
    const sx = x1 + ux * 52, sy = y1 + uy * 24, ex = x2 - ux * 56, ey = y2 - uy * 26;
    const mx = (sx + ex) / 2, my = (sy + ey) / 2 - 6;
    return `<line x1="${sx}" y1="${sy}" x2="${ex}" y2="${ey}" marker-end="url(#arr)"/>${l ? `<text x="${mx}" y="${my}" class="el">${esc(l)}</text>` : ''}`;
  }).join('');
  const nodes = g.n.map(([id, label, type]) => {
    const [x, y] = pos[id], lines = label.split('\n');
    return `<g class="nd"><rect x="${x - 54}" y="${y - 24}" width="108" height="48" rx="10" style="stroke:${NODE_COLOR[type] || 'var(--line)'}"/>${lines.map((t, i) => `<text x="${x}" y="${y + (i - (lines.length - 1) / 2) * 13 + 4}" class="${i ? 'sub' : ''}">${esc(t)}</text>`).join('')}</g>`;
  }).join('');
  return `<svg class="cg-g" viewBox="0 0 ${W} ${H}"><defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="currentColor"/></marker></defs>${edges}${nodes}</svg>`;
}

const D = { c: null, step: 0, picked: null, right: 0 };
function renderDetective(body) {
  if (!D.c) {
    const seen = JSON.parse(localStorage.getItem('ld-det-seen') || '{}');
    body.innerHTML = `<p class="hint">真实案例按公开报道简化，图是示意、地址是虚构的；一个案子 5–10 分钟。模拟题每次随机生成，练判断套路。</p>
      <div class="gm-cases">${CASES.map(c => `<button class="s-item" data-case="${c.id}"><b>${esc(c.title)}</b><small>${esc(c.year)} · ${esc(c.loss)} · ${c.level}${seen[c.id] ? ' · 看过' : ''}</small></button>`).join('')}
      <button class="s-item" data-case="__sim"><b>🎲 模拟题</b><small>随机小图：剥皮链、找零、混币、热钱包、跨链</small></button></div>`;
    return;
  }
  const c = D.c, s = c.steps[D.step];
  if (!s) {
    const seen = JSON.parse(localStorage.getItem('ld-det-seen') || '{}'); seen[c.id] = 1; localStorage.setItem('ld-det-seen', JSON.stringify(seen));
    kit()?.log('game', 'detective:' + c.id, `${D.right}/${c.steps.length}`);
    body.innerHTML = `<div class="k-card"><div class="k-meta"><span class="tag">结案</span><span class="k-src">${esc(c.title)}</span></div>
      <h3>${esc(c.end || '')}</h3><p>答对 ${D.right}/${c.steps.length}。</p>
      ${c.lesson ? `<p><b>记住这几条</b></p><ul>${c.lesson.map(l => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}
      <div class="p-acts"><button class="btn" data-case="${c.sim ? '__sim' : '__list'}">${c.sim ? '再来一题' : '换一个案子'}</button>${c.sim ? '<button class="btn ghost" data-case="__list">回到案子列表</button>' : ''}</div></div>`;
    return;
  }
  const done = D.picked !== null;
  body.innerHTML = `<div class="k-card det">
    <div class="k-meta"><span class="tag">${c.sim ? '模拟题' : esc(c.year)}</span><span class="k-src">${esc(c.title)} · 第 ${D.step + 1}/${c.steps.length} 步</span><button class="op" data-case="__list" style="margin-left:auto">换案子</button></div>
    ${D.step === 0 && c.intro ? `<p class="det-intro">${esc(c.intro)}</p>` : ''}
    ${graph(s.g)}
    <h3 class="det-q">${esc(s.q)}</h3>
    <div class="det-o">${s.o.map((o, i) => `<button class="det-opt ${done ? (i === s.a ? 'right' : i === D.picked ? 'wrong' : 'dim') : ''}" data-opt="${i}" ${done ? 'disabled' : ''}><b>${'ABCD'[i]}</b>${esc(o)}</button>`).join('')}</div>
    ${done ? `<div class="en-fb ${D.picked === s.a ? 'ok' : ''}"><p><b>${D.picked === s.a ? '✓ 对了' : '✗ 不对'}</b></p><p>${esc(s.x)}</p></div>
      <div class="p-acts"><button class="btn" id="det-next">${D.step + 1 < c.steps.length ? '下一步' : '结案'}</button></div>` : ''}
  </div>`;
}
function startCase(id) {
  if (id === '__list') { D.c = null; return; }
  if (id === '__sim') { const s = simCase(); D.c = { id: 'sim', sim: true, title: s.title, steps: [s], end: '套路记住了吗？', lesson: null }; }
  else D.c = CASES.find(c => c.id === id);
  Object.assign(D, { step: 0, picked: null, right: 0 });
}

/* ================= 节奏打拍 ================= */
// 位置以拍为单位（4/4）；bars = 小节数
const RHY = [
  { id: 'q', name: '四分音符', desc: '每拍一下，热身', bars: 1, hits: [0, 1, 2, 3] },
  { id: 'e', name: '八分音符', desc: '每拍两下：1 & 2 & …', bars: 1, hits: [0, .5, 1, 1.5, 2, 2.5, 3, 3.5] },
  { id: 'off', name: '反拍', desc: '只打 &（雷鬼、放克的扫弦位置）', bars: 1, hits: [.5, 1.5, 2.5, 3.5] },
  { id: 'sync', name: '切分 1', desc: '1 · · 2& · · 4（流行扫弦常用）', bars: 1, hits: [0, 1.5, 3] },
  { id: 'pop', name: '流行扫弦型', desc: '下 下上 上下上：1 2& &4&', bars: 1, hits: [0, 1, 1.5, 2.5, 3, 3.5] },
  { id: 'swing', name: '摇摆八分', desc: '后半拍落在三连音的第三个（布鲁斯、爵士）', bars: 1, hits: [0, 2 / 3, 1, 5 / 3, 2, 8 / 3, 3, 11 / 3], swing: true },
  { id: 'son', name: '3-2 Son 克拉维', desc: '拉丁音乐的骨架：1 2& 4 | 2 3（两小节）', bars: 2, hits: [0, 1.5, 3, 5, 6] },
  { id: 'bossa', name: 'Bossa Nova 克拉维', desc: '巴萨诺瓦的骨架：1 2& 4 | 2 3&（两小节）', bars: 2, hits: [0, 1.5, 3, 5, 6.5] },
  { id: 'six', name: '十六分切分', desc: '1 · · a · · & · …：放克吉他', bars: 1, hits: [0, .75, 1.5, 2, 2.75, 3.5] },
];
const R = { id: 'q', bpm: 80, state: 'idle', taps: [], expect: [], t0: 0, result: null };
try { Object.assign(R, JSON.parse(localStorage.getItem('ld-rhy') || '{}'), { state: 'idle', taps: [], result: null }); } catch (e) {}
function woodblock(when, vol = 0.5) {
  const ac = kit().audio(), o = ac.createOscillator(), g = ac.createGain();
  o.type = 'triangle'; o.frequency.setValueAtTime(800, when); o.frequency.exponentialRampToValueAtTime(400, when + 0.05);
  g.gain.setValueAtTime(vol, when); g.gain.exponentialRampToValueAtTime(0.001, when + 0.08);
  o.connect(g).connect(ac.destination); o.start(when); o.stop(when + 0.1);
}
function rhyRun(listen) {
  const ac = kit().audio(); ac.resume();
  const p = RHY.find(x => x.id === R.id), beat = 60 / R.bpm, barBeats = 4;
  const rounds = listen ? 1 : (p.bars === 2 ? 2 : 4);
  const t0 = ac.currentTime + 0.2, start = t0 + barBeats * beat; // 一小节预备拍
  for (let i = 0; i < barBeats; i++) kit().click(t0 + i * beat, i === 0);
  const total = rounds * p.bars * barBeats;
  for (let i = 0; i < total; i++) kit().click(start + i * beat, i % 4 === 0);
  R.expect = [];
  for (let r = 0; r < rounds; r++) p.hits.forEach(h => R.expect.push(start + (r * p.bars * barBeats + h) * beat));
  const hs = [...p.hits, p.bars * barBeats + p.hits[0]];
  R.gap = Math.min(...hs.slice(1).map((h, i) => h - hs[i])) * beat;
  if (listen) R.expect.forEach(t => woodblock(t));
  R.t0 = start; R.end = start + total * beat; R.taps = []; R.state = listen ? 'listen' : 'play'; R.result = null;
  clearTimeout(R.timer);
  R.timer = setTimeout(() => { if (R.state !== 'idle') { if (!listen) rhyScore(); R.state = 'idle'; GM.rerender(); } }, (R.end - ac.currentTime + 0.4) * 1000);
}
function rhyTap() {
  if (R.state !== 'play') return;
  const t = kit().audio().currentTime;
  R.taps.push(t);
  woodblock(t, 0.25);
  const pad = $('#rh-pad'); if (pad) { pad.classList.remove('hit'); void pad.offsetWidth; pad.classList.add('hit'); }
}
function rhyScore() {
  const beat = 60 / R.bpm, win = Math.min(beat * 0.3, (R.gap || beat) * 0.5);
  const ac = kit().audio(), lat = (ac.outputLatency || 0) + (ac.baseLatency || 0); // 听到声音比排程晚这么多
  const used = new Set(), offs = [];
  const marks = R.expect.map(e => {
    let best = -1, bd = 1e9;
    R.taps.forEach((t, i) => { const d = Math.abs(t - lat - e); if (!used.has(i) && d < bd) { bd = d; best = i; } });
    if (best >= 0 && bd <= win) { used.add(best); const off = (R.taps[best] - lat - e) * 1000; offs.push(off); return off; }
    return null;
  });
  const extra = R.taps.length - used.size;
  const mean = offs.length ? offs.reduce((a, b) => a + b, 0) / offs.length : 0;
  const sd = offs.length ? Math.sqrt(offs.reduce((a, b) => a + (b - mean) ** 2, 0) / offs.length) : 0;
  R.result = { marks, hit: offs.length, total: R.expect.length, extra, mean: Math.round(mean), sd: Math.round(sd) };
  kit()?.log('game', `rhythm:${R.id}@${R.bpm}`, `${offs.length}/${R.expect.length} ${Math.round(mean)}ms±${Math.round(sd)}`);
}
function renderRhythm(body) {
  const p = RHY.find(x => x.id === R.id);
  const len = p.bars * 4, sub = p.swing ? 3 : 4;
  const grid = Array.from({ length: len * sub }, (_, i) => { const pos = i / sub; const on = p.hits.some(h => Math.abs(h - pos) < 0.01); return `<i class="${on ? 'on' : ''} ${i % sub === 0 ? 'bt' : ''}"></i>`; }).join('');
  const res = R.result;
  let resHtml = '';
  if (res) {
    const verdict = Math.abs(res.mean) < 15 ? '整体不抢不拖 👍' : res.mean < 0 ? `整体抢拍约 ${-res.mean} ms` : `整体拖拍约 ${res.mean} ms`;
    const steady = res.sd < 20 ? '很稳' : res.sd < 40 ? '还算稳' : '忽快忽慢';
    const W = 560, span = R.end - R.t0;
    const dots = R.expect.map((e, i) => { const x = (e - R.t0) / span * W, m = res.marks[i]; return `<line x1="${x}" x2="${x}" y1="8" y2="40" class="ex"/>${m == null ? `<text x="${x}" y="56" class="miss">×</text>` : `<circle cx="${x + m / 1000 / span * W * 6}" cy="24" r="4" class="${Math.abs(m) < 25 ? 'good' : Math.abs(m) < 60 ? 'ok' : 'bad'}"/>`}`; }).join('');
    resHtml = `<div class="rh-res"><div class="rv-stats"><div><b>${res.hit}/${res.total}</b><span>打中</span></div><div><b>${res.mean > 0 ? '+' : ''}${res.mean}</b><span>ms 平均偏差</span><small>负数=抢拍，正数=拖拍</small></div><div><b>±${res.sd}</b><span>ms 波动</span><small>${steady}</small></div>${res.extra ? `<div><b>${res.extra}</b><span>下多打的</span></div>` : ''}</div>
      <p><b>${verdict}</b>，${steady}。${res.hit < res.total ? '漏掉的拍先放慢速度练。' : res.sd < 25 && Math.abs(res.mean) < 20 ? '可以加 10 BPM 再试。' : ''}</p>
      <svg class="rh-tl" viewBox="0 0 ${W} 60">${dots}</svg><p class="hint">竖线是该打的位置，点是你打的（偏差放大了 6 倍显示）。</p></div>`;
  }
  body.innerHTML = `<p class="hint">先“听一遍”，再“开始”：一小节预备拍后，跟着节拍器在 ${p.bars === 2 ? '2 轮' : '4 小节'}里打出节奏型。按<b>空格</b>或点大按钮。用外放或有线耳机（蓝牙耳机有延迟，会显得你总在拖拍）。</p>
    <div class="p-chips">${RHY.map(x => `<button class="chip ${x.id === R.id ? 'on' : ''}" data-rhy="${x.id}">${esc(x.name)}</button>`).join('')}</div>
    <div class="k-card rh">
      <div class="rh-head"><b>${esc(p.name)}</b><span class="hint">${esc(p.desc)}</span></div>
      <div class="rh-grid" style="grid-template-columns:repeat(${len * sub},1fr)">${grid}</div>
      <div class="rh-ctrl"><label>速度 <input type="range" id="rh-bpm" min="50" max="140" step="5" value="${R.bpm}"> <b id="rh-bv">${R.bpm}</b> BPM</label>
        <button class="btn ghost" id="rh-listen" ${R.state !== 'idle' ? 'disabled' : ''}>👂 听一遍</button><button class="btn" id="rh-go" ${R.state !== 'idle' ? 'disabled' : ''}>开始</button></div>
      <button class="rh-pad" id="rh-pad">${R.state === 'play' ? '打！' : R.state === 'listen' ? '听…' : '空格 / 点这里'}</button>
      ${resHtml}
    </div>`;
  $('#rh-bpm').oninput = e => { R.bpm = +e.target.value; $('#rh-bv').textContent = R.bpm; localStorage.setItem('ld-rhy', JSON.stringify({ id: R.id, bpm: R.bpm })); };
  $('#rh-listen').onclick = () => { rhyRun(true); GM.rerender(); };
  $('#rh-go').onclick = () => { rhyRun(false); GM.rerender(); };
  $('#rh-pad').onpointerdown = e => { e.preventDefault(); rhyTap(); };
}

/* ================= 费米估算 ================= */
// v = 参考答案（数值），u = 单位，steps = 一种合理拆法，src = 参考来源/口径
const FERMI = [
  { q: '中国 2024 年出生了多少人？', u: '人', v: 9.54e6, steps: ['人口约 14 亿', '育龄女性约 3 亿，总和生育率约 1.0 左右', '每年约千万量级'], src: '国家统计局：2024 年出生人口 954 万' },
  { q: '中国一年吃掉多少头猪？', u: '头', v: 7.0e8, steps: ['14 亿人，人均每年吃猪肉约 30 公斤', '一头猪出肉约 60–70 公斤', '14 亿 × 30 ÷ 65 ≈ 6.5 亿'], src: '国家统计局：2024 年生猪出栏约 7.03 亿头' },
  { q: '中国一年寄多少件快递？', u: '件', v: 1.75e11, steps: ['14 亿人，按每人每周寄/收 2–3 件', '14 亿 × 2.5 × 52 ≈ 1,800 亿'], src: '国家邮政局：2024 年快递业务量约 1,750 亿件' },
  { q: '全世界一年卖出多少部智能手机？', u: '部', v: 1.22e9, steps: ['全球约 45 亿智能手机用户', '平均 3–4 年换一次', '45 亿 ÷ 3.5 ≈ 13 亿'], src: 'IDC：2024 年全球智能手机出货约 12.2 亿部' },
  { q: '地球上大约有多少棵树？', u: '棵', v: 3.04e12, steps: ['陆地面积约 1.5 亿平方公里，森林约占 30%', '森林里每公顷几百到上千棵', '4,000 万平方公里 = 40 亿公顷 × 约 600 棵 ≈ 2.4 万亿'], src: 'Crowther 等 2015 年《自然》论文：约 3.04 万亿棵' },
  { q: '一个人一辈子心脏跳多少次？', u: '次', v: 2.9e9, steps: ['每分钟约 70 次', '一天 1,440 分钟 → 约 10 万次', '一年约 3,700 万次 × 80 年 ≈ 29 亿'], src: '按 70 次/分钟、80 岁估算' },
  { q: '一张 0.1 毫米厚的纸，对折多少次能超过地球到月球的距离（约 38 万公里）？', u: '次', v: 42, steps: ['每折一次厚度翻倍', '2^10 ≈ 1,000，折 10 次约 10 厘米', '还需要从 0.1 米涨到 3.8 亿米，约 2^32', '10 + 32 = 42'], src: '0.1mm × 2^42 ≈ 44 万公里' },
  { q: '比特币一天大约产出多少个区块？', u: '个', v: 144, steps: ['平均每 10 分钟一个块', '一天 1,440 分钟 ÷ 10 = 144'], src: '协议设计目标：平均 10 分钟出块' },
  { q: '以太坊一年大约产生多少个区块？', u: '个', v: 2.6e6, steps: ['合并后每 12 秒一个槽位', '一天 86,400 ÷ 12 = 7,200 个', '× 365 ≈ 263 万（偶尔有空槽，实际略少）'], src: '以太坊 PoS：12 秒一个 slot' },
  { q: '截至 2026 年，已经挖出了多少枚比特币？', u: '枚', v: 1.99e7, steps: ['总量 2,100 万', '2024 年减半后每块 3.125 BTC，一天约 450 枚', '2025 年初约 1,980 万，再加一年多约 20 万'], src: '按发行时间表估算，约 1,990 万枚' },
  { q: '中国高铁运营里程大约多少公里（2024 年底）？', u: '公里', v: 4.8e4, steps: ['北京到广州约 2,300 公里', '主要干线“八纵八横”十几条，每条 2,000–3,000 公里', '再加大量城际线'], src: '国铁集团：2024 年底高铁营业里程约 4.8 万公里' },
  { q: '中国大陆有多少家星巴克？', u: '家', v: 7.7e3, steps: ['一线城市各有约 500–1,000 家', '二线城市几十到几百家', '加起来几千家'], src: '星巴克财报：2024 年底约 7,700 家' },
  { q: '光从太阳到地球要多少秒？', u: '秒', v: 500, steps: ['日地距离约 1.5 亿公里', '光速约 30 万公里/秒', '1.5 亿 ÷ 30 万 = 500 秒，约 8 分 20 秒'], src: '1 天文单位 ≈ 1.496 亿公里' },
  { q: '一个标准游泳池（50 米 × 25 米 × 2 米深）能装多少升水？', u: '升', v: 2.5e6, steps: ['体积 50 × 25 × 2 = 2,500 立方米', '1 立方米 = 1,000 升', '250 万升'], src: '按尺寸直接算' },
  { q: '一个成年人身上大约有多少个细胞？', u: '个', v: 3.0e13, steps: ['体重约 70 公斤', '典型细胞直径约 10 微米，体积约 10⁻¹⁵ 立方米，质量约 1 纳克', '7×10⁴ 克 ÷ 10⁻⁹ 克 ≈ 7×10¹³（红细胞小，实际少一些）'], src: 'Sender 等 2016：约 30 万亿个' },
  { q: '一部 2 小时的 4K 电影（流媒体画质）大约多大？', u: 'GB', v: 16, steps: ['4K 流媒体码率约 15–25 Mbps', '取 18 Mbps × 7,200 秒 ≈ 13 万 Mb', '÷ 8 ≈ 1.6 万 MB ≈ 16 GB'], src: '按常见 4K 流媒体码率估算，10–25 GB 都算合理' },
  { q: '你一年要睡多少个小时？', u: '小时', v: 2.7e3, steps: ['每天约 7.5 小时', '× 365 ≈ 2,700'], src: '按每天 7.5 小时估算' },
  { q: '一个人一年大约喝多少升水（含饮料、汤）？', u: '升', v: 600, steps: ['每天约 1.5–2 升', '× 365 ≈ 550–730'], src: '按每天 1.5–2 升估算' },
  { q: '上海地铁一个工作日大约运送多少人次？', u: '人次', v: 1.1e7, steps: ['上海常住人口约 2,500 万', '约四分之一的人当天坐地铁，换乘按多次计', '约 1,000 万上下'], src: '上海地铁：工作日客流常在 1,000–1,300 万人次' },
  { q: '中国一年用掉多少度电？', u: '度', v: 9.85e12, steps: ['人均用电（含工业）约 7,000 度/年', '× 14 亿 ≈ 9.8 万亿度'], src: '国家能源局：2024 年全社会用电量约 9.85 万亿千瓦时' },
  { q: '北京市大约有多少辆机动车？', u: '辆', v: 7.5e6, steps: ['常住人口约 2,200 万', '大约每 3 个人一辆车', '约 700 万上下'], src: '北京市交管部门：机动车保有量 700 多万辆' },
  { q: '一年有多少秒？', u: '秒', v: 3.15e7, steps: ['60 × 60 = 3,600 秒/小时', '× 24 = 86,400 秒/天', '× 365 ≈ 3,150 万'], src: '直接计算' },
  { q: 'iPhone 的电池大约能存多少瓦时（Wh）的电？', u: 'Wh', v: 13, steps: ['电池容量约 3,300 mAh', '电压约 3.85 V', '3.3 Ah × 3.85 V ≈ 12.7 Wh'], src: '近几代 iPhone 约 12–17 Wh' },
  { q: '全球现在每年产生多少 ZB（10²¹ 字节）的数据？', u: 'ZB', v: 150, steps: ['全球约 50 亿网民', '人均每天产生/传输几十 GB（视频为主）', '50 亿 × 80 GB × 365 ≈ 1.5×10²³ 字节 ≈ 150 ZB'], src: 'IDC 等机构估计：2024 年约 150 ZB' },
];
const CN_UNIT = { '万亿': 1e12, '千亿': 1e11, '百亿': 1e10, '十亿': 1e9, '亿': 1e8, '千万': 1e7, '百万': 1e6, '十万': 1e5, '万': 1e4, '千': 1e3, '百': 1e2, 'k': 1e3, 'K': 1e3, 'm': 1e6, 'M': 1e6, 'b': 1e9, 'B': 1e9 };
function parseNum(s) {
  s = String(s).replace(/[,，\s]/g, '');
  let m = s.match(/^([\d.]+)(?:e|×10\^?|x10\^?)(-?\d+)/i);
  if (m) return +m[1] * Math.pow(10, +m[2]);
  m = s.match(/^([\d.]+)(万亿|千亿|百亿|十亿|亿|千万|百万|十万|万|千|百|[kKmMbB])?/);
  if (!m || !m[1]) return NaN;
  let v = +m[1];
  if (m[2]) v *= CN_UNIT[m[2]];
  const rest = s.slice(m[0].length).match(/^(万|亿)/);
  if (rest) v *= CN_UNIT[rest[1]];
  return v;
}
const human = v => v >= 1e12 ? +(v / 1e12).toPrecision(3) + ' 万亿' : v >= 1e8 ? +(v / 1e8).toPrecision(3) + ' 亿' : v >= 1e4 ? +(v / 1e4).toPrecision(3) + ' 万' : String(+v.toPrecision(3));
const F = { i: null, guess: '', why: '', res: null, ai: null, order: null };
function renderFermi(body) {
  if (F.i === null) {
    if (!F.order || !F.order.length) F.order = shuffle(FERMI.map((_, i) => i));
    F.i = F.order.pop();
  }
  const q = FERMI[F.i], r = F.res;
  body.innerHTML = `<p class="hint">先拆再估：写下你的拆法，给出一个数。差在 2 倍以内算很准，差 10 倍以内算同一个数量级。支持“3亿”“2.5万”“4e6”这样写。</p>
  <div class="k-card fermi">
    <h3>${esc(q.q)}</h3>
    <textarea id="fm-why" class="en-input" placeholder="你的拆法（可选）：比如 人口 × 比例 × 次数…" ${r ? 'disabled' : ''}>${esc(F.why)}</textarea>
    <div class="fm-row"><input id="fm-guess" class="fm-in" placeholder="你的估计" value="${esc(F.guess)}" ${r ? 'disabled' : ''}><span>${esc(q.u)}</span>
      ${r ? '' : '<button class="btn" id="fm-go">看答案</button>'}<span class="hint" id="fm-pv"></span></div>
    ${r ? `<div class="en-fb ${r.k <= 0.3 ? 'ok' : ''}"><p><b>${r.k <= 0.3 ? '🎯 很准' : r.k <= 1 ? '👌 同一个数量级' : '😅 差得有点远'}</b>：你估 ${human(r.g)}，参考值约 <b>${human(q.v)}</b> ${esc(q.u)}（${r.g >= q.v ? '高' : '低'}了 ${r.ratio.toFixed(1)} 倍）</p></div>
      <p><b>一种拆法</b></p><ol>${q.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol><p class="hint">${esc(q.src)}</p>
      ${F.why.trim() ? (F.ai ? `<div class="en-fb ok"><p>${esc(F.ai.comment)}</p>${F.ai.tip ? `<p class="hint">${esc(F.ai.tip)}</p>` : ''}</div>` : '<button class="op" id="fm-ai">✨ 点评我的拆法</button>') : ''}
      <div class="p-acts"><button class="btn" id="fm-next">下一题</button></div>` : ''}
  </div>`;
  const g = $('#fm-guess');
  if (!r) {
    g.oninput = () => { F.guess = g.value; const v = parseNum(g.value); $('#fm-pv').textContent = isFinite(v) && v > 0 ? '= ' + human(v) : ''; };
    $('#fm-why').oninput = e => { F.why = e.target.value; };
    const go = () => {
      const v = parseNum(g.value);
      if (!(v > 0)) return toast('写一个数，比如 3亿 或 2.5万');
      const ratio = Math.max(v / q.v, q.v / v);
      F.res = { g: v, ratio, k: Math.log10(ratio) };
      kit()?.log('game', 'fermi:' + F.i, F.res.k.toFixed(2));
      GM.rerender();
    };
    $('#fm-go').onclick = go;
    g.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) go(); };
  } else {
    $('#fm-next').onclick = () => { Object.assign(F, { i: null, guess: '', why: '', res: null, ai: null }); GM.rerender(); };
    const a = $('#fm-ai');
    if (a) a.onclick = async () => { a.disabled = true; a.innerHTML = '<span class="spin"></span>看看中'; try { F.ai = await api('POST', '/api/practice/fermi', { q: q.q, unit: q.u, guess: r.g, answer: q.v, why: F.why, steps: q.steps }); } catch (e) { toast(e.message); } GM.rerender(); };
  }
}

/* ================= 英语情景描述 ================= */
const SCENES = [
  '地砖之间的缝参差不齐，有的高有的低，走路容易绊脚', '水龙头关不紧，一直在滴水', '拉链卡住了，拉不上也拉不下来', '超市的塑料袋怎么搓都搓不开',
  '充电线接触不良，得找个角度才能充上电', '抽屉卡住了，拉一半拉不动', '毛衣起球了', '鞋带老是自己松开', '戴口罩的时候眼镜起雾',
  '玻璃杯上有一圈洗不掉的水垢', '门一开一关就吱吱响', '插座松了，插头插进去会掉', '被纸边划了一道小口子', '牙膏挤到最后挤不出来了',
  '早上起来头发翘起来一撮，压不下去', '米饭有点夹生', '外卖的汤洒在袋子里了', '手机屏幕摔裂了，裂成蜘蛛网一样', '键盘上有个键按下去弹不回来',
  '耳机线缠成一团', '灯管一闪一闪的', '洗手池下水很慢，好像堵了', '墙皮起鼓、一块块往下掉', '木地板踩上去咯吱响', '窗户关不严，往里漏风',
  '衣服晾了两天还有一股霉味', '锅底糊了一层，刷不掉', '冰箱冷冻室结了厚厚一层霜', '雨伞被风吹翻了，伞骨折了一根', '自行车掉链子了',
  '袜子大脚趾那里破了个洞', '头发分叉', '嘴唇干得起皮', '睡落枕了，脖子转不过来', '坐久了腿麻了', '一直打嗝停不下来',
  '视频一直卡在缓冲转圈', '鼠标单击变成了双击', '电脑风扇呼呼响，机身发烫', '透明胶带找不到头', '瓶盖太紧拧不开', '番茄酱瓶子倒过来半天倒不出来',
  '菜塞牙缝里了', '手指边上长了倒刺', '白衬衫领口发黄', '被子在被套里缩成一团', '枕头睡扁了', '外套拉链的拉头掉了',
  '冬天摸门把手被静电电了一下', '新鞋磨脚，后脚跟磨出了水泡', '吃完火锅一身味', '打印机卡纸了', '快递盒上缠了太多胶带，拆半天拆不开',
  '停车的时候压线了', '电梯按错楼层，取消不了', '手机电量只剩 1%，正在疯狂找充电宝', '网时快时慢，开会的时候声音一卡一卡的', '奶茶的珍珠吸管被堵住了',
  '小区楼下的快递柜满了，快递员把包裹放在了门口', '洗完澡浴室镜子全是雾', '鞋里进了一颗小石子', '卫生纸用完了，最后一张粘在卷芯上',
];
const EN = { i: null, text: '', res: null, custom: '' };
function renderScene(body) {
  if (EN.i === null && !EN.custom) EN.i = Math.floor(Math.random() * SCENES.length);
  const scene = EN.custom || SCENES[EN.i], r = EN.res;
  body.innerHTML = `<div class="k-card">
    <div class="k-meta"><span class="tag todo">情景描述</span><span class="k-src">日常犄角旮旯的东西，用英语怎么说</span></div>
    <h3>${esc(scene)}</h3>
    <p class="k-recall">用英语描述这个情况，就像在跟外国同事或房东说。说不出某个词就绕着说。</p>
    <textarea id="sc-text" class="en-input" placeholder="Describe it in English…" ${r ? 'disabled' : ''}>${esc(EN.text)}</textarea>
    <div class="p-acts">
      ${r ? '<button class="btn" id="sc-next">换一个</button>' : `<button class="btn" id="sc-go">让 AI 看看</button><button class="btn ghost" id="sc-peek">不会，直接看</button><button class="btn ghost" id="sc-next">换一个</button>`}
    </div>
    ${r ? `<div class="en-fb ${r.ok ? 'ok' : ''}">${r.feedback ? `<p>${esc(r.feedback)}</p>` : ''}<p><b>地道说法</b></p><p class="en">${esc(r.natural)}</p>
      ${r.alternatives?.length ? `<p class="hint">也可以：${r.alternatives.map(esc).join(' / ')}</p>` : ''}</div>
      ${r.vocab?.length ? `<div class="sc-vocab">${r.vocab.map(v => `<div><b class="en">${esc(v.en)}</b><span>${esc(v.zh)}</span>${v.note ? `<small>${esc(v.note)}</small>` : ''}</div>`).join('')}</div>` : ''}
      ${r.tip ? `<p class="hint">💡 ${esc(r.tip)}</p>` : ''}` : ''}
    <details class="sc-own"><summary>自己出一个情景</summary><div class="fm-row"><input id="sc-own" class="fm-in" placeholder="比如：楼上邻居半夜拖椅子"><button class="btn ghost" id="sc-use">用这个</button></div></details>
  </div>`;
  const ta = $('#sc-text');
  if (ta) ta.oninput = () => { EN.text = ta.value; };
  const send = async (peek) => {
    const text = peek ? '' : ta.value.trim();
    if (!peek && !text) return ta.focus();
    const b = $(peek ? '#sc-peek' : '#sc-go'); b.disabled = true; b.innerHTML = '<span class="spin"></span>看看中';
    try { EN.res = await api('POST', '/api/practice/scene', { scene, text }); } catch (e) { toast(e.message); }
    GM.rerender();
  };
  if ($('#sc-go')) $('#sc-go').onclick = () => send(false);
  if ($('#sc-peek')) $('#sc-peek').onclick = () => send(true);
  $('#sc-next').onclick = () => { Object.assign(EN, { i: null, text: '', res: null, custom: '' }); GM.rerender(); };
  $('#sc-use').onclick = () => { const v = $('#sc-own').value.trim(); if (!v) return; Object.assign(EN, { custom: v, text: '', res: null }); GM.rerender(); };
}

/* ================= 外壳 ================= */
const GAMES = [['detective', '🕵️ 链上侦探', '真实案例 + 模拟题'], ['rhythm', '🥁 节奏打拍', '抢拍还是拖拍'], ['fermi', '🧮 费米估算', '拆问题、估数量级']];
let host = null;
function render(body) {
  host = body;
  GM.rerender = () => render(host);
  const g = GM.game;
  body.innerHTML = `<div class="p-chips">${GAMES.map(([k, n, d]) => `<button class="chip ${k === g ? 'on' : ''}" data-game="${k}" title="${d}">${n}</button>`).join('')}</div><div id="gm-body"></div>`;
  const inner = $('#gm-body');
  if (!g) { inner.innerHTML = `<div class="s-grid">${GAMES.map(([k, n, d]) => `<button class="s-item" data-game="${k}"><b>${n}</b><span>${d}</span></button>`).join('')}</div><p class="hint">每局 5–10 分钟，随时可以停。没有排行，没有连胜。</p>`; return; }
  ({ detective: renderDetective, rhythm: renderRhythm, fermi: renderFermi })[g](inner);
}
function renderSceneHost(body) { host = body; GM.rerender = () => renderSceneHost(host); renderScene(body); }
document.addEventListener('click', e => {
  if (!e.target.closest('#p-body')) return;
  const g = e.target.closest('[data-game]');
  if (g) { GM.game = g.dataset.game; try { localStorage.setItem('ld-game', GM.game); } catch (er) {} return GM.rerender(); }
  const c = e.target.closest('[data-case]');
  if (c) { startCase(c.dataset.case); return GM.rerender(); }
  const o = e.target.closest('[data-opt]');
  if (o && D.c && D.picked === null) { D.picked = +o.dataset.opt; if (D.picked === D.c.steps[D.step].a) D.right++; return GM.rerender(); }
  if (e.target.closest('#det-next')) { D.step++; D.picked = null; return GM.rerender(); }
  const r = e.target.closest('[data-rhy]');
  if (r && R.state === 'idle') { R.id = r.dataset.rhy; R.result = null; localStorage.setItem('ld-rhy', JSON.stringify({ id: R.id, bpm: R.bpm })); return GM.rerender(); }
});
document.addEventListener('keydown', e => {
  if (e.code === 'Space' && GM.game === 'rhythm' && $('#rh-pad') && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
    e.preventDefault(); e.stopPropagation(); if (!e.repeat) rhyTap();
  }
}, true);
window.Games = { render, renderScene: renderSceneHost, stop: () => { clearTimeout(R.timer); R.state = 'idle'; }, _cases: CASES, _fermi: FERMI };
})();
