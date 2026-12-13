/* 投资工作台：按《我的投资规则》检查、复核、交易检查、噪音日志、播客、月度复盘。
   依赖 app.html 里的全局：$, api, esc, toast, S。 */
(function () {
const I = { d: null, tab: 'today', month: null, trade: null, noteBusy: false };
try { I.tab = localStorage.getItem('ld-inv-tab') || 'today'; } catch (e) {}
const TABS = [['today', '今天'], ['hold', '持仓'], ['weekly', '周线'], ['cards', '逻辑卡'], ['trade', '交易'], ['noise', '噪音·播客'], ['month', '月度复盘'], ['rules', '规则']];
const KIND = { sell: ['要卖', 'k-sell'], buy: ['可买', 'k-buy'], review: ['复核', 'k-review'], todo: ['待办', 'k-todo'], card: ['逻辑卡', 'k-card'], info: ['注意', 'k-info'] };
const ACT = { review: '复核', card: '写逻辑卡', trade: '交易检查', execute: '处理', noise: '回看', monthly: '做复盘', holdings: '去更新', refresh: '刷新' };
const yuan = (x, d = 0) => x == null ? '—' : Number(x).toLocaleString('zh-CN', { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = (x, sign) => x == null ? '—' : (sign && x > 0 ? '+' : '') + (x * 100).toFixed(1) + '%';
const px = x => x == null ? '—' : Math.abs(x) >= 1000 ? yuan(x) : String(+Number(x).toPrecision(4));
const cls = x => x == null ? '' : x < 0 ? 'neg' : 'pos';
const L = () => I.d.latest || { rows: [], layers: {}, valuations: [], charts: {}, total: 0 };
const pos = id => (I.d.holdings?.positions || []).find(p => p.id === id);
const row = id => L().rows.find(r => r.id === id);
const sats = () => L().rows.filter(r => r.layer === 'satellite');

async function load(quiet) {
  if (!quiet && !I.d) $('#view').innerHTML = '<div class="card inv-loading">正在读取持仓…</div>';
  I.d = await api('GET', '/api/invest');
  paint();
}
function setTab(t) {
  I.tab = t;
  try { localStorage.setItem('ld-inv-tab', t); } catch (e) {}
  paint();
  window.scrollTo({ top: 0 });
}
function paint() {
  const d = I.d, lt = d.latest;
  $('#h-title').textContent = '投资';
  $('#h-sub').innerHTML = lt ? `按你的规则 · 行情 ${esc(lt.generated.slice(5))}` : '按你的规则';
  document.title = '投资';
  if (!d.ready) {
    $('#view').innerHTML = `<section class="card"><h2>投资工作台</h2><p>还没有持仓数据。在 Mac 上运行一次：</p><pre class="inv-pre">python3 invest_sync.py push</pre><p class="inv-mute">会从笔记库 myMD/03-投资 导入持仓、规则和逻辑卡。</p></section>`;
    return;
  }
  const n = d.alerts.filter(a => a.kind !== 'info').length;
  $('#view').innerHTML = `<div class="inv">
    <nav class="inv-tabs">${TABS.map(([k, t]) => `<button data-itab="${k}" class="${k === I.tab ? 'on' : ''}">${t}${k === 'today' && n ? ` <i>${n}</i>` : ''}</button>`).join('')}</nav>
    <div id="inv-body">${({ today: vToday, hold: vHold, weekly: vWeekly, cards: vCards, trade: vTrade, noise: vNoise, month: () => '<div class="card inv-loading">…</div>', rules: vRules })[I.tab]()}</div></div>`;
  if (I.tab === 'month') loadMonth();
  if (I.tab === 'trade') bindTradeForm();
}

/* ---------- 今天 ---------- */
function alertRow(a, i) {
  const [lbl, c] = KIND[a.kind] || ['', ''];
  const btn = a.act ? `<button class="btn sm ghost" data-ia="${i}">${ACT[a.act] || '看看'}</button>` : '';
  return `<li class="${c}"><span class="ik">${lbl}</span><span class="it">${esc(a.text)}</span>${btn}</li>`;
}
function vToday() {
  const lt = L(), d = I.d;
  const alerts = d.alerts.map(alertRow).join('');
  const calm = !d.alerts.some(a => ['sell', 'buy', 'review', 'todo'].includes(a.kind));
  return `<div class="inv-grid">
  <div class="inv-main">
    <section class="card inv-hero">
      <div class="inv-total"><small>投资池（不含生活/储备池）</small><b>¥${yuan(lt.total)}</b>
        <span class="inv-mute">${esc(lt.generated)} · USD/CNY ${lt.usdcny?.toFixed(4) || '—'}</span>
        <button class="btn sm ghost" id="inv-refresh">${d.refreshing ? '刷新中…' : '刷新行情'}</button></div>
      <h2>今天要做什么</h2>
      <ul class="inv-alerts">${alerts || ''}</ul>
      ${calm ? '<div class="inv-calm">✅ 所有规则都满足，今天不需要操作，也不用看盘。</div>' : ''}
      <div class="inv-quick">
        <button class="chip" data-iq="trade">我想买 / 卖…</button>
        <button class="chip" data-iq="noise">有人说快跑 / 快买…</button>
        <button class="chip" data-iq="podcast">整理播客</button>
        <button class="chip" data-iq="weekly">看周线</button>
      </div>
    </section>
    ${(lt.warnings || []).length ? `<section class="card"><h2>数据问题</h2><ul class="inv-warn">${lt.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul></section>` : ''}
  </div>
  <div class="inv-side">
    <section class="card"><h2>各层占比 <span class="count">浅色带 = 允许区间，竖线 = 目标</span></h2>${layerBars()}</section>
    <section class="card"><h2>指数估值 <span class="count">蛋卷 · 过去 10 年 PE 百分位</span></h2>${valTable()}</section>
  </div></div>`;
}
function layerBars() {
  const lt = L(), lim = lt.limits, t = lt.total || 1;
  return I.d.layer_order.filter(k => k in lt.layers).map(k => {
    const w = lt.layers[k] / t;
    let band = '', rule = '';
    let B = lim[k];
    if (k === 'satellite') B = { low: 0, high: lim.satellite_total_max };
    const sc = 0.5;
    if (B) {
      band = `<i class="band" style="left:${B.low / sc * 100}%;width:${(B.high - B.low) / sc * 100}%"></i>`;
      if (B.target) band += `<i class="tgt" style="left:${B.target / sc * 100}%"></i>`;
      rule = B.target ? `目标 ${Math.round(B.target * 100)}%（${Math.round(B.low * 100)}–${Math.round(B.high * 100)}%）` : `上限 ${Math.round(B.high * 100)}%`;
    }
    const out = B && (w > B.high || w < B.low);
    return `<div class="lrow"><span class="ln">${esc(I.d.layer_names[k] || k)}</span><span class="track">${band}<b class="${out ? 'out' : ''}" style="width:${Math.min(w / sc, 1) * 100}%"></b></span><span class="lv">${pct(w)}</span><span class="lr">${rule}</span></div>`;
  }).join('');
}
function valTable() {
  return `<div class="scroll"><table class="inv-t"><tr><th>指数</th><th class="n">PE</th><th class="n">分位</th><th>按规则</th></tr>${L().valuations.map(v =>
    `<tr><td>${esc(v.label)}</td><td class="n">${v.pe ?? '—'}</td><td class="n">${pct(v.pct)}</td><td><span class="vb vb-${v.band[0]}">${esc(v.band[1])}</span></td></tr>`).join('')}</table></div>`;
}

/* ---------- 持仓 ---------- */
function vHold() {
  const lt = L(), cards = I.d.cards;
  const ma = v => v === true ? '上方' : v === false ? '<em class="warn">下方</em>' : '—';
  const sat = sats().map(r => {
    const c = cards[r.id];
    const st = c ? `<button class="linkish" data-card="${r.id}">${esc(c.status)}</button>` : `<button class="linkish warn" data-card="${r.id}">缺逻辑卡</button>`;
    return `<tr><td>${esc(r.name)}<small>${esc(r.code || '')} ${esc(r.account || '')}</small></td><td class="n">${yuan(r.value)}</td><td class="n hm">${pct(r.weight)}</td>
      <td class="n ${cls(r.pnl)}">${pct(r.pnl, 1)}</td><td>${ma(r.above_ma60)}</td><td>${st}</td><td><button class="btn sm ghost" data-review="${r.id}">复核</button></td></tr>`;
  }).join('');
  const core = lt.rows.filter(r => r.layer.startsWith('core')).map(r =>
    `<tr><td>${esc(r.name)}</td><td class="n">${yuan(r.value)}</td><td class="n ${cls(r.pnl)}">${pct(r.pnl, 1)}</td><td>${r.above_ma200 === true ? '上方：需要买时可一次买完' : r.above_ma200 === false ? '下方：需要买时分 3 个月' : '—'}</td></tr>`).join('');
  const order = I.d.layer_order;
  const all = [...lt.rows].sort((a, b) => (order.indexOf(a.layer) - order.indexOf(b.layer)) || ((b.value || 0) - (a.value || 0))).map(r =>
    `<tr><td>${esc(r.name)}${r.note ? `<small>${esc(r.note)}</small>` : ''}</td><td>${esc(I.d.layer_names[r.layer] || r.layer)}</td><td class="hm">${esc(r.account || '')}</td>
      <td class="n">${yuan(r.value)}</td><td class="n hm">${pct(r.weight)}</td><td class="n ${cls(r.pnl)}">${pct(r.pnl, 1)}</td>
      <td><small>${esc(r.px_date || '')}</small></td><td><button class="op" data-edit="${r.id}">改</button></td></tr>`).join('');
  return `<section class="card"><h2>卫星仓 <span class="count">价格信号只触发复核，证伪才卖</span></h2><div class="scroll"><table class="inv-t">
    <tr><th>标的</th><th class="n">市值</th><th class="n hm">占比</th><th class="n">较成本</th><th>60日线</th><th>逻辑卡</th><th></th></tr>${sat}</table></div></section>
  <section class="card"><h2>核心仓 <span class="count">比例和估值决定买卖，均线只管买入节奏</span></h2><div class="scroll"><table class="inv-t">
    <tr><th>持仓</th><th class="n">市值</th><th class="n">较成本</th><th>200日线</th></tr>${core}</table></div></section>
  <section class="card"><h2>全部持仓 <span class="count">持仓更新于 ${esc((I.d.holdings_updated || '').slice(0, 16).replace('T', ' '))}</span><button class="act" id="inv-json">编辑原始数据</button></h2>
    <div class="scroll"><table class="inv-t"><tr><th>名称</th><th>层</th><th class="hm">账户</th><th class="n">市值</th><th class="n hm">占比</th><th class="n">较成本</th><th>价格日期</th><th></th></tr>${all}</table></div>
    <p class="inv-mute">估算值，不替代账户实际数据。纳指基金、TradFi、半导体联接按代理指数涨跌推算；债券基金是最后一次手动登记的值。买卖请走“交易”，会自动更新这里。</p></section>`;
}

/* ---------- 周线 ---------- */
function chart(c) {
  const pts = c.pts, W = 560, H = 150, P = 6;
  const vals = pts.flatMap(p => [p.c, p.m13, p.m40]).filter(v => v != null);
  const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1;
  const x = i => P + i * (W - 2 * P) / Math.max(1, pts.length - 1), y = v => H - P - (v - lo) / span * (H - 2 * P);
  const path = k => { let s = '', on = false; pts.forEach((p, i) => { if (p[k] == null) { on = false; return; } s += (on ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p[k]).toFixed(1); on = true; }); return s; };
  const vmax = Math.max(...pts.map(p => p.v || 0)) || 1;
  const bars = pts.map((p, i) => p.v ? `<rect x="${(x(i) - 3).toFixed(1)}" y="${(H + 30 - p.v / vmax * 26).toFixed(1)}" width="6" height="${(p.v / vmax * 26).toFixed(1)}"/>` : '').join('');
  return `<svg class="wk" viewBox="0 0 ${W} ${H + 32}" preserveAspectRatio="none"><g class="vol">${bars}</g>
    <path class="m40" d="${path('m40')}"/><path class="m13" d="${path('m13')}"/><path class="cl" d="${path('c')}"/></svg>`;
}
function vWeekly() {
  const lt = L(), charts = lt.charts || {};
  const groups = {};
  lt.rows.forEach(r => { if (r.trend_src && charts[r.trend_src]) (groups[r.trend_src] = groups[r.trend_src] || []).push(r); });
  const order = I.d.layer_order;
  const items = Object.entries(groups).sort((a, b) => order.indexOf(a[1][0].layer) - order.indexOf(b[1][0].layer)).map(([src, rs]) => {
    const c = charts[src];
    const q1 = c.above40 == null ? '数据不够' : c.above40 ? '在 40 周线<b class="pos">上方</b>' : '在 40 周线<b class="neg">下方</b>';
    const q2 = { up: '40 周线<b class="pos">向上</b>', down: '40 周线<b class="neg">向下</b>', flat: '40 周线<b>走平</b>' }[c.slope40] || '—';
    const q3 = c.vol_spike ? `<b class="warn">${c.vol_spike.slice(5)} 那周放量</b>，去查一下发生了什么` : c.vol_spike === false ? '成交量正常' : '没有成交量数据';
    const sat = rs.some(r => r.layer === 'satellite');
    const lastp = c.pts[c.pts.length - 1];
    return `<section class="card wkc"><h2>${rs.map(r => esc(r.name)).join(' / ')}<span class="count">${esc(src.split(':')[1])}${src !== rs[0].trend_src ? '' : ''} · 周收 ${lastp.c}</span></h2>
      ${chart(c)}<ol class="wkq"><li>${q1}</li><li>${q2}</li><li>${q3}</li>${sat && c.below13 ? '<li><b class="warn">跌破 13 周线</b>（≈60 日线）→ 对照逻辑卡复核</li>' : ''}</ol></section>`;
  }).join('');
  return `<p class="inv-mute inv-lead">一周看一次就够（比如周日晚上 15 分钟）。周 K、前复权；<span class="lg cl">收盘</span> <span class="lg m13">13 周线</span> <span class="lg m40">40 周线</span>。只回答三个问题，不看形态。</p><div class="wk-grid">${items}</div>`;
}

/* ---------- 逻辑卡 ---------- */
function vCards() {
  const cards = I.d.cards;
  const list = sats().map(r => {
    const c = cards[r.id];
    return `<button class="card ccard" data-card="${r.id}"><b>${esc(r.name)}</b><span class="${c?.complete ? 'pos' : 'warn'}">${c ? esc(c.status) : '还没写'}</span>
      <small>${c?.next_review ? '下次复核 ' + esc(c.next_review) : ''}${c?.falsify?.length ? ` · ${c.falsify.length} 条证伪条件` : ''}</small></button>`;
  }).join('');
  const others = Object.values(cards).filter(c => !sats().some(r => r.id === c.pos_id)).map(c =>
    `<button class="card ccard" data-card="${esc(c.pos_id)}"><b>${esc(c.name)}</b><span>${esc(c.status)}</span></button>`).join('');
  return `<p class="inv-mute inv-lead">每只卫星仓都要有逻辑卡：为什么买、什么情况说明我错了、下次什么时候复核。写不出逻辑卡的不加仓；下次复核时还写不出就减半。<br>方法：<b>先用自己的话回答</b>，再用证据核对，AI 只负责指出漏洞和去哪找证据。</p>
  <div class="ccards">${list}${others}</div>`;
}
function openCard(id) {
  const c = I.d.cards[id] || { pos_id: id, name: row(id)?.name || pos(id)?.name || id, q: Array.from({ length: 5 }, () => ({ mine: '', checked: '' })), falsify: [], next_review: '', notes: '' };
  const Q = I.d.questions;
  sheet(`<div class="cd-head"><b>${esc(c.name)} · 逻辑卡</b><span class="inv-mute">${esc(c.status || '新建')}</span></div>
  <div class="cd-body">
    ${c.notes ? `<details class="cd-notes"><summary>卡片说明 / 来源</summary><div class="mdv">${mdRender(c.notes)}</div></details>` : ''}
    ${Q.map(([q, hint], i) => `<div class="cdq" data-q="${i}">
      <h3>Q${i + 1} ${esc(q)}</h3><p class="inv-mute">${esc(hint)}</p>
      <label>我的回答（先自己写，猜错没关系）</label><textarea class="cd-mine" rows="3">${esc(c.q[i].mine)}</textarea>
      <label>核对后的说法（证据、来源、日期）${c.q[i].checked ? ' <button class="op cd-edit">编辑</button>' : ''}</label>
      ${c.q[i].checked ? `<div class="mdv cd-view">${mdRender(c.q[i].checked)}</div>` : ''}<textarea class="cd-checked" rows="${c.q[i].checked ? 10 : 2}" ${c.q[i].checked ? 'hidden' : ''}>${esc(c.q[i].checked)}</textarea>
      ${i === 4 ? `<label>证伪条件（每行一条，写成可观察的事实 + 阈值，至少 2 条）</label><textarea class="cd-falsify" rows="3">${esc(c.falsify.join('\n'))}</textarea>` : ''}
      ${I.d.ai !== false ? `<button class="op cd-ai">✨ 请 AI 点评我的回答</button>` : ''}<div class="cd-fb"></div></div>`).join('')}
    <div class="cd-row"><label>下次复核日期（通常是下一次财报日）</label><input type="date" class="cd-next" value="${esc(c.next_review)}"></div>
  </div>
  <footer><span class="hint inv-mute">规则：证伪才卖；跌破 60 日线、亏 15%、财报只触发复核。</span><button class="btn ghost" data-close>关闭</button><button class="btn" id="cd-save">保存</button></footer>`, 'wide');
  const collect = () => ({
    name: c.name,
    q: [...document.querySelectorAll('.cdq')].map(el => ({ mine: el.querySelector('.cd-mine').value, checked: el.querySelector('.cd-checked').value })),
    falsify: ($('.cd-falsify').value || '').split('\n').map(s => s.trim()).filter(Boolean),
    next_review: $('.cd-next').value, notes: c.notes || '',
  });
  const save = async (quiet) => { const r = await api('PUT', `/api/invest/cards/${encodeURIComponent(id)}`, collect()); I.d.cards[id] = r; if (!quiet) toast('逻辑卡已保存 · ' + r.status); return r; };
  document.querySelectorAll('.cd-edit').forEach(b => b.onclick = () => { const q = b.closest('.cdq'); q.querySelector('.cd-view').hidden = true; q.querySelector('.cd-checked').hidden = false; b.remove(); });
  $('#cd-save').onclick = async () => { try { await save(); closeSheet(); load(true); } catch (e) { toast(e.message); } };
  document.querySelectorAll('.cd-ai').forEach(b => b.onclick = async () => {
    const box = b.closest('.cdq'), qi = +box.dataset.q, fb = box.querySelector('.cd-fb');
    if (!box.querySelector('.cd-mine').value.trim()) return toast('先用自己的话写下回答');
    b.disabled = true; fb.innerHTML = '<div class="inv-mute">AI 正在看你的回答…</div>';
    try {
      await save(true);
      const r = await api('POST', `/api/invest/cards/${encodeURIComponent(id)}/ai`, { q: qi });
      const ul = (t, xs) => xs.length ? `<div><b>${t}</b><ul>${xs.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '';
      fb.innerHTML = `<div class="cd-fbox">${ul('说对的', r.right)}${ul('漏掉或说过头的', r.gaps)}${ul('去哪核对', r.check)}
        ${r.rewrite ? `<div><b>证伪条件可以这样写</b><pre>${esc(r.rewrite)}</pre><button class="op cd-use">用这几条替换</button></div>` : ''}${r.next ? `<p>👉 ${esc(r.next)}</p>` : ''}</div>`;
      const use = fb.querySelector('.cd-use');
      if (use) use.onclick = () => { $('.cd-falsify').value = r.rewrite.split('\n').map(s => s.replace(/^[-•\d.、\s]+/, '').trim()).filter(Boolean).join('\n'); toast('已填入，记得保存'); };
    } catch (e) { fb.innerHTML = `<div class="warn">${esc(e.message)}</div>`; }
    b.disabled = false;
  });
}

/* ---------- 复核 ---------- */
function openReview(id, trigger) {
  const r = row(id), c = I.d.cards[id];
  const past = I.d.reviews.filter(x => x.pos_id === id).slice(0, 3);
  sheet(`<div class="cd-head"><b>复核：${esc(r?.name || id)}</b><span class="inv-mute">${esc(trigger || '主动复核')}</span></div>
  <div class="cd-body">
    <p>现价较成本 <b class="${cls(r?.pnl)}">${pct(r?.pnl, 1)}</b> · 60 日线${r?.above_ma60 === false ? '<b class="warn">下方</b>' : r?.above_ma60 ? '上方' : '—'} · 占投资池 ${pct(r?.weight)}</p>
    <p class="inv-mute">只看逻辑，不因为“已经亏了很多”或“反弹了”改变结论。先查这段时间的公告、财报、行业新闻，再看同类指数是不是一起跌。</p>
    ${c && c.falsify.length ? `<h3>逐条检查证伪条件：触发了吗？</h3><div class="rv-f">${c.falsify.map((f, i) => `<label><input type="checkbox" data-f="${i}"> ${esc(f)}</label>`).join('')}</div>`
      : `<div class="inv-box warn-box">这只还没有逻辑卡（或没写证伪条件）。按规则：<b>没有逻辑卡不能加仓；下次复核前写不出就减半。</b> <button class="op" data-card="${id}">去写逻辑卡</button></div>`}
    <h3>结论（三选一）</h3>
    <div class="rv-v">
      <label><input type="radio" name="rv" value="falsified"><b>被证伪</b><span>一周内卖出，不等回本</span></label>
      <label><input type="radio" name="rv" value="holds"><b>逻辑成立</b><span>价格更便宜时可以加仓（不突破上限）</span></label>
      <label><input type="radio" name="rv" value="unclear"><b>说不清</b><span>不动、不加，两周内把缺的信息补进逻辑卡</span></label>
    </div>
    <label>依据（查到了什么、来源和日期）</label><textarea id="rv-note" rows="3"></textarea>
    ${past.length ? `<h3>以前的复核</h3><ul class="inv-mini">${past.map(p => `<li>${esc(p.day)} · ${esc(I.d.verdicts[p.verdict])} · ${esc(p.note)}</li>`).join('')}</ul>` : ''}
  </div>
  <footer><span class="hint"></span><button class="btn ghost" data-close>取消</button><button class="btn" id="rv-save">记下复核</button></footer>`);
  $('#rv-save').onclick = async () => {
    const v = document.querySelector('input[name=rv]:checked')?.value;
    if (!v) return toast('选一个结论');
    const hit = [...document.querySelectorAll('[data-f]:checked')].map(x => c.falsify[+x.dataset.f]);
    const note = [$('#rv-note').value.trim(), hit.length ? '触发：' + hit.join('；') : ''].filter(Boolean).join('｜');
    try {
      const out = await api('POST', '/api/invest/reviews', { pos_id: id, verdict: v, note, trigger: trigger || '' });
      closeSheet();
      if (out.room) toast(`已记下。还能加约 ¥${yuan(out.room.max_add)}（卫星余量 ${yuan(out.room.satellite_room)}${out.room.single_room != null ? `，单只余量 ${yuan(out.room.single_room)}` : ''}）；加不加你决定`);
      else toast(out.todo || '已记下');
      await load(true);
      if (v === 'falsified') { I.tab = 'trade'; I.trade = { side: 'sell', pos_id: id, basis: 'sat_falsified', amount: Math.round(r?.value || 0) }; paint(); }
    } catch (e) { toast(e.message); }
  };
}

/* ---------- 交易 ---------- */
function vTrade() {
  const t = I.trade || (I.trade = { side: 'buy', pos_id: '', basis: '', amount: '' });
  const opts = L().rows.filter(r => r.layer !== 'cash').map(r => `<option value="${r.id}" ${r.id === t.pos_id ? 'selected' : ''}>${esc(r.name)}（${esc(I.d.layer_names[r.layer] || '')}）</option>`).join('');
  const trades = I.d.trades;
  const st = { planned: '计划中', done: '已成交', cancelled: '取消' };
  const list = trades.map(x => {
    const can = x.status === 'planned' && x.earliest <= I.d.today;
    return `<tr><td>${esc((x.executed_on || x.created_at).slice(5, 10))}</td><td>${x.side === 'buy' ? '买入' : '卖出'} ${esc(x.name)}${x.off_rule ? ' <span class="tag">规则外</span>' : ''}<small>${esc(x.basis_name)}</small></td>
      <td class="n">${yuan(x.amount)}</td><td>${st[x.status]}${x.status === 'planned' && !can ? `<small>最早 ${esc(x.earliest)}</small>` : ''}${x.deadline && x.status === 'planned' ? `<small>${esc(x.deadline)} 前</small>` : ''}</td>
      <td>${x.status === 'planned' ? `${can ? `<button class="btn sm" data-exec="${x.id}">已成交</button>` : ''} <button class="op" data-cancel="${x.id}">取消</button>` : ''}</td></tr>`;
  }).join('');
  return `<div class="inv-grid"><div class="inv-main">
  <section class="card"><h2>交易前检查 <span class="count">逐条对照你的规则</span></h2>
    <div class="tf">
      <div class="seg tf-side"><button data-side="buy" class="${t.side === 'buy' ? 'on' : ''}">买入</button><button data-side="sell" class="${t.side === 'sell' ? 'on' : ''}">卖出</button></div>
      <label>标的<select id="tf-pos"><option value="">选一个持仓…</option>${opts}<option value="__new" ${t.pos_id === '__new' ? 'selected' : ''}>＋ 新标的</option></select></label>
      <div id="tf-new" ${t.pos_id === '__new' ? '' : 'hidden'} class="tf-new">
        <input id="tf-name" placeholder="名称，比如 恒瑞医药" value="${esc(t.name || '')}"><input id="tf-code" placeholder="6 位代码（A 股/ETF，可空）" value="${esc(t.code || '')}">
        <select id="tf-layer"><option value="satellite">卫星</option><option value="core_csi300">核心 · 沪深300</option><option value="core_ndx">核心 · 纳指</option><option value="defense">防守 · 债券</option><option value="gold">黄金</option><option value="crypto">加密</option></select>
        <label class="tf-chk"><input type="checkbox" id="tf-stock" ${t.kind === 'stock' ? 'checked' : ''}> 个股（受单只上限约束）</label></div>
      <label>金额（元）<input id="tf-amt" type="number" inputmode="decimal" min="0" step="100" value="${esc(t.amount || '')}"></label>
      <label>这笔操作对应哪条规则？<select id="tf-basis"><option value="">选一条…</option>${Object.entries(I.d.bases).map(([k, v]) => `<option value="${k}" ${k === t.basis ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
      <div id="tf-ans" ${t.basis === 'off_rule' ? '' : 'hidden'} class="tf-ans"><p class="inv-mute">外部建议过滤器：三个问题答不全，就什么都不做。</p>
        <input id="tf-what" placeholder="买/卖什么？" value="${esc(t.answers?.what || '')}"><input id="tf-much" placeholder="多少？" value="${esc(t.answers?.how_much || '')}"><input id="tf-why" placeholder="为什么？对应我的哪条规则或哪个证伪条件？" value="${esc(t.answers?.why || '')}"></div>
      <div class="tf-acts"><button class="btn" id="tf-check">检查</button></div>
    </div>
    <div id="tf-out"></div>
  </section></div>
  <div class="inv-side"><section class="card"><h2>交易记录</h2>${list ? `<div class="scroll"><table class="inv-t"><tr><th>日期</th><th>操作</th><th class="n">金额</th><th>状态</th><th></th></tr>${list}</table></div>` : '<div class="empty">还没有记录。成交后点“已成交”，持仓会自动更新。</div>'}</section></div></div>`;
}
function tradePayload() {
  const t = I.trade;
  t.pos_id = $('#tf-pos').value; t.amount = $('#tf-amt').value; t.basis = $('#tf-basis').value;
  t.name = $('#tf-name').value; t.code = $('#tf-code').value; t.layer = $('#tf-layer').value; t.kind = $('#tf-stock').checked ? 'stock' : '';
  t.answers = { what: $('#tf-what').value, how_much: $('#tf-much').value, why: $('#tf-why').value };
  const isNew = t.pos_id === '__new';
  return { side: t.side, pos_id: isNew ? null : t.pos_id, amount: +t.amount, basis: t.basis, answers: t.answers,
    name: isNew ? t.name : undefined, code: isNew ? t.code : undefined, layer: isNew ? t.layer : undefined, kind: isNew ? t.kind : undefined };
}
function bindTradeForm() {
  if (!$('#tf-pos')) return;
  if (I.trade?.layer) $('#tf-layer').value = I.trade.layer;
  document.querySelectorAll('[data-side]').forEach(b => b.onclick = () => { tradePayload(); I.trade.side = b.dataset.side; paint(); });
  $('#tf-pos').onchange = () => { $('#tf-new').hidden = $('#tf-pos').value !== '__new'; };
  $('#tf-basis').onchange = () => { $('#tf-ans').hidden = $('#tf-basis').value !== 'off_rule'; };
  $('#tf-check').onclick = async () => {
    const p = tradePayload();
    try {
      const r = await api('POST', '/api/invest/trades/check', p);
      const icon = { ok: '✓', warn: '!', block: '✕', info: '·' };
      const missing = p.basis === 'off_rule' && r.checks.some(c => c.level === 'block' && c.text.startsWith('三个问题'));
      $('#tf-out').innerHTML = `<div class="tc tc-${{ '可以': 'ok', '不可以': 'no', '明天再决定': 'wait' }[r.verdict]}"><b>${esc(r.summary)}</b></div>
        <ul class="tcl">${r.checks.map(c => `<li class="lv-${c.level}"><i>${icon[c.level]}</i>${esc(c.text)}</li>`).join('')}</ul>
        <div class="tf-acts">${r.verdict !== '不可以' ? `<button class="btn" id="tf-plan">${r.verdict === '明天再决定' ? `记下，${r.earliest.slice(5)} 再决定` : '记为计划'}</button>` : ''}
        ${missing || r.verdict === '不可以' && p.basis === 'off_rule' ? '<button class="btn ghost" id="tf-noise">记进噪音日志</button>' : ''}</div>`;
      const plan = $('#tf-plan');
      if (plan) plan.onclick = async () => { try { await api('POST', '/api/invest/trades', p); toast(r.verdict === '可以' ? '已记为计划。成交后点“已成交”' : '已记下，冷静期过了会出现在“今天要做什么”'); I.trade = null; load(true); } catch (e) { toast(e.message); } };
      const nz = $('#tf-noise');
      if (nz) nz.onclick = () => openNoise({ quote: [p.answers.what, p.answers.how_much, p.answers.why].filter(Boolean).join('；') || `${p.side === 'buy' ? '买' : '卖'} ${r.name}`, target: r.name, direction: p.side === 'buy' ? '看涨' : '看跌' });
    } catch (e) { toast(e.message); }
  };
}
function openExec(id) {
  const t = I.d.trades.find(x => x.id === id);
  const p = pos(t.pos_id) || {};
  const hasQty = /^(tencent|yahoo):/.test(p.price || '') || p.price === 'gold_cny_gram' || !t.pos_id;
  const cash = (I.d.holdings.positions || []).some(x => x.layer === 'cash' && x.account && x.account === p.account);
  sheet(`<div class="cd-head"><b>记成交：${t.side === 'buy' ? '买入' : '卖出'} ${esc(t.name)}</b></div>
  <div class="cd-body tf">
    <p class="inv-mute">只有你确认已经成交了才记。记完会自动更新持仓和成本。</p>
    <label>成交金额（元）<input id="ex-amt" type="number" step="0.01" value="${t.amount}"></label>
    ${hasQty ? `<label>成交数量（股/份/克）<input id="ex-qty" type="number" step="any" placeholder="${t.pos_id ? '不填按现价估算' : '新标的必填'}"></label><label>成交价<input id="ex-px" type="number" step="any"></label>` : ''}
    ${cash ? `<label class="tf-chk"><input type="checkbox" id="ex-cash" checked> 钱${t.side === 'buy' ? '从' : '回到'}${esc(p.account)}账户现金</label>` : ''}
  </div><footer><span class="hint"></span><button class="btn ghost" data-close>取消</button><button class="btn" id="ex-ok">确认已成交</button></footer>`);
  $('#ex-ok').onclick = async () => {
    try {
      await api('PATCH', `/api/invest/trades/${id}`, { status: 'done', amount: +$('#ex-amt').value, qty: $('#ex-qty')?.value || null, price: $('#ex-px')?.value || null, use_cash: !!$('#ex-cash')?.checked });
      closeSheet(); toast('已记账，持仓已更新'); load(true);
    } catch (e) { toast(e.message); }
  };
}

/* ---------- 噪音 · 播客 ---------- */
function vNoise() {
  const t = I.d.today;
  const rows = I.d.noise.map(n => {
    const due = !n.verdict && n.review_on <= t;
    const ch = n.price_then && n.price_review ? n.price_review / n.price_then - 1 : null;
    return `<tr class="${due ? 'due' : ''}"><td>${esc(n.day.slice(5))}</td><td>${esc(n.source)}</td><td>${esc(n.quote)}${n.target ? `<small>${esc(n.target)} ${esc(n.direction)}</small>` : ''}</td>
      <td class="n">${px(n.price_then)}</td><td>${n.verdict ? `${esc(n.verdict)}${ch != null ? ` <small>${pct(ch, 1)}</small>` : ''}` : due ? `<button class="btn sm" data-nz="${n.id}">回看</button>` : `<small>${esc(n.review_on.slice(5))} 回看</small>`}</td>
      <td><button class="op del" data-nzdel="${n.id}">删</button></td></tr>`;
  }).join('');
  const stats = I.d.noise_stats.filter(s => s.right + s.wrong).map(s => `<tr><td>${esc(s.source)}</td><td class="n">${s.n}</td><td class="n">${s.right}</td><td class="n">${s.wrong}</td><td class="n">${pct(s.right / (s.right + s.wrong))}</td></tr>`).join('');
  const notes = I.d.notes.map(n => noteCard(n)).join('');
  return `<div class="inv-grid"><div class="inv-main">
  <section class="card"><h2>噪音日志 <span class="count">答不全“买卖什么、多少、为什么”的，记下来不操作，4 周后回看</span><button class="act" data-iq="noise">＋ 记一条</button></h2>
    ${rows ? `<div class="scroll"><table class="inv-t"><tr><th>日期</th><th>来源</th><th>原话</th><th class="n">当时</th><th>说对了？</th><th></th></tr>${rows}</table></div>` : '<div class="empty">还没有。听到“快跑”“快买”就记一条。</div>'}
    ${stats ? `<h2 style="margin-top:14px">来源准确率</h2><table class="inv-t"><tr><th>来源</th><th class="n">条数</th><th class="n">对</th><th class="n">错</th><th class="n">准确率</th></tr>${stats}</table>` : ''}
  </section></div>
  <div class="inv-side"><section class="card"><h2>整理播客 / 视频 / 群聊</h2>
    <input id="pc-title" class="inv-in" placeholder="节目名｜本期标题（可空）"><input id="pc-src" class="inv-in" placeholder="来源，比如 小宇宙 / 抖音 / 群聊">
    <textarea id="pc-text" class="inv-in" rows="6" placeholder="贴文字稿，或者口述几条要点"></textarea>
    <div class="tf-acts"><button class="btn" id="pc-go">${I.noteBusy ? '整理中…' : '✨ 整理'}</button></div>
    <p class="inv-mute">嘉宾的“该跑了”“该买了”一律进过滤器；挑战逻辑卡的观点会标出来。</p></section>
    ${notes}</div></div>`;
}
function noteCard(n) {
  const d = n.data;
  return `<section class="card note-c"><h2>${esc(n.title)}<span class="count">${esc(n.day.slice(5))} ${esc(n.source)}</span><button class="act" data-notedel="${n.id}">删除</button></h2>
    ${d.summary ? `<p><b>${esc(d.summary)}</b></p>` : ''}
    <details><summary>核心观点 ${d.points.length} 条</summary><ul>${d.points.map(p => `<li>${esc(p.view)} <small>依据：${esc(p.basis)} · ${esc(p.strength)}</small></li>`).join('')}</ul></details>
    ${d.relevance.length ? `<div class="nr"><b>和我的持仓</b><ul>${d.relevance.map(r => `<li>${esc(r.holding)}：${esc(r.relation)}</li>`).join('')}</ul></div>` : ''}
    ${d.concepts.length ? `<details><summary>可以学的概念 ${d.concepts.length} 个</summary><ul>${d.concepts.map(c => `<li><b>${esc(c.term)}</b>：${esc(c.explain)}</li>`).join('')}</ul></details>` : ''}
    ${d.actions.length ? `<div class="nr"><b>操作类建议 → 过滤器</b><ul>${d.actions.map((a, i) => `<li>${esc(a.advice)}<small>什么：${esc(a.what || '没说')} · 多少：${esc(a.how_much || '没说')} · 为什么：${esc(a.why || '没说')} · ${esc(a.rule_match || '')}</small>
      <button class="op" data-note-noise="${n.id}:${i}">记进噪音日志</button></li>`).join('')}</ul></div>` : ''}</section>`;
}
function openNoise(pre = {}) {
  sheet(`<div class="cd-head"><b>记一条噪音</b><span class="inv-mute">不操作，4 周后回看说对了没有</span></div>
  <div class="cd-body tf">
    <label>谁说的<input id="nz-src" value="${esc(pre.source || '')}" placeholder="比如 某播客 / 群里老王 / 抖音"></label>
    <label>原话 / 观点<textarea id="nz-q" rows="2">${esc(pre.quote || '')}</textarea></label>
    <label>涉及标的（持仓名、6 位代码或美股代码，可空）<input id="nz-t" value="${esc(pre.target || '')}"></label>
    <div class="seg nz-dir">${['看涨', '看跌', ''].map(x => `<button data-dir="${x}" class="${(pre.direction || '') === x ? 'on' : ''}">${x || '不确定'}</button>`).join('')}</div>
  </div><footer><span class="hint inv-mute">会自动记下当时价格</span><button class="btn ghost" data-close>取消</button><button class="btn" id="nz-ok">记下</button></footer>`);
  let dir = pre.direction || '';
  document.querySelectorAll('[data-dir]').forEach(b => b.onclick = () => { dir = b.dataset.dir; document.querySelectorAll('[data-dir]').forEach(x => x.classList.toggle('on', x === b)); });
  $('#nz-ok').onclick = async () => {
    try {
      const r = await api('POST', '/api/invest/noise', { source: $('#nz-src').value, quote: $('#nz-q').value, target: $('#nz-t').value, direction: dir });
      closeSheet(); toast(r.price_then ? `记下了，当时价格 ${r.price_then}` : '记下了'); load(true);
    } catch (e) { toast(e.message); }
  };
}
async function reviewNoise(id) {
  const n = I.d.noise.find(x => x.id === id);
  let peek = {};
  try { peek = await api('PATCH', `/api/invest/noise/${id}`, { peek: true }); } catch (e) {}
  const ch = peek.price_now && n.price_then ? peek.price_now / n.price_then - 1 : null;
  const hint = ch == null ? '' : n.direction === '看涨' ? (ch > 0 ? '涨了，看起来说对了' : '没涨，看起来说错了') : n.direction === '看跌' ? (ch < 0 ? '跌了，看起来说对了' : '没跌，看起来说错了') : '';
  sheet(`<div class="cd-head"><b>回看：${esc(n.source)}</b><span class="inv-mute">${esc(n.day)}</span></div>
  <div class="cd-body"><p>「${esc(n.quote)}」</p>${n.target ? `<p>${esc(n.target)} ${esc(n.direction)}：当时 ${px(n.price_then)} → 现在 ${px(peek.price_now)} ${ch != null ? `<b class="${cls(ch)}">${pct(ch, 1)}</b>` : ''}</p>` : ''}
  ${hint ? `<p class="inv-mute">${hint}（你来定）</p>` : ''}</div>
  <footer><span class="hint"></span><button class="btn ghost" data-nzv="说不清">说不清</button><button class="btn ghost" data-nzv="错">说错了</button><button class="btn" data-nzv="对">说对了</button></footer>`);
  document.querySelectorAll('[data-nzv]').forEach(b => b.onclick = async () => {
    try { await api('PATCH', `/api/invest/noise/${id}`, { verdict: b.dataset.nzv, price_review: peek.price_now }); closeSheet(); load(true); } catch (e) { toast(e.message); }
  });
}

/* ---------- 月度复盘 ---------- */
async function loadMonth() {
  const t = I.d.today;
  if (!I.month) {
    const d = new Date(+t.slice(0, 4), +t.slice(5, 7) - 1, 1);
    const prev = new Date(d.getFullYear(), d.getMonth() - 1, 1);
    const pm = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;
    const due = I.d.alerts.find(a => a.act === 'monthly');
    I.month = due ? pm : t.slice(0, 7);
  }
  const b = await api('GET', `/api/invest/month?m=${I.month}`);
  if (I.tab !== 'month') return;
  const s = b.saved || {};
  const sh = (m, n) => { const d = new Date(+m.slice(0, 4), +m.slice(5) - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
  const val = b.valuations.filter(v => v.layer.startsWith('core')).map(v => `<li>${esc(v.label)} PE 分位 ${pct(v.pct)} → ${esc(v.band[1])}</li>`).join('');
  $('#inv-body').innerHTML = `<section class="card mrev">
    <div class="m-head"><button class="icon-btn" id="m-prev">‹</button><h2>月度复盘 ${esc(b.month)}</h2><button class="icon-btn" id="m-next">›</button>${s.done_at ? `<span class="tag ok">已复盘 ${esc(s.done_at.slice(5, 10))}</span>` : ''}</div>
    <h3>1. 钱怎么变化了</h3>
    ${b.start_total && b.end_total ? `<div class="rv-stats"><div><b>¥${yuan(b.start_total)}</b><small>月初（${esc(b.start_day || '')}）</small></div><div><b>¥${yuan(b.end_total)}</b><small>月末（${esc(b.end_day || '')}）</small></div>
      <div><b class="${cls(b.market)}">${b.market >= 0 ? '+' : ''}${yuan(b.market)}</b><small>市场涨跌带来的</small></div><div><b>${b.flows >= 0 ? '+' : ''}${yuan(b.flows)}</b><small>自己买卖 / 新增资金</small></div></div>
      <p class="inv-mute">不因为一个月的盈亏评价策略好坏。</p>` : '<p class="inv-mute">工作台从 12 月开始每天记快照，下个月起这里会自动算。</p>'}
    <h3>2. 规则执行</h3><ul>
      <li>本月成交 ${b.trades.length} 笔${b.trades.length ? '：' + b.trades.map(x => `${x.side === 'buy' ? '买' : '卖'} ${esc(x.name)} ${yuan(x.amount)}`).join('、') : ''}</li>
      <li>规则外操作 <b>${b.off_rule}</b> 次（上限 1 次，单次不超过 3%）</li>
      <li>复核 ${b.reviews.length} 次${b.reviews.length ? '：' + b.reviews.map(r => `${esc(row(r.pos_id)?.name || r.pos_id)} → ${esc(I.d.verdicts[r.verdict])}`).join('、') : ''}</li>
      <li>逻辑卡：已完成 ${b.cards_done} / ${b.cards_total}${b.cards_missing.length ? `；缺：${b.cards_missing.map(esc).join('、')}` : ''}${b.cards_due.length ? `；到期待复核：${b.cards_due.map(esc).join('、')}` : ''}</li></ul>
    <h3>3. 噪音日志回看</h3>${b.noise_due.length ? `<ul>${b.noise_due.map(n => `<li>${esc(n.day)} ${esc(n.source)}：${esc(n.quote)} <button class="op" data-nz="${n.id}">回看</button></li>`).join('')}</ul>` : '<p class="inv-mute">没有待回看的。</p>'}
    ${b.noise_stats.some(x => x.right + x.wrong) ? `<p>${b.noise_stats.filter(x => x.right + x.wrong).map(x => `${esc(x.source)} ${x.right}/${x.right + x.wrong}`).join(' · ')}</p>` : ''}
    <h3>4. 核心仓估值</h3><ul>${val || '<li>—</li>'}</ul>
    <h3>5. 本月学到的一件事</h3><textarea id="m-learn" class="inv-in" rows="2">${esc(s.learned || '')}</textarea>
    <h3>6. 下个月要做的事（1–3 件，具体到动作）</h3>${[0, 1, 2].map(i => `<input class="inv-in m-next" value="${esc((s.next || [])[i] || '')}">`).join('')}
    <textarea id="m-note" class="inv-in" rows="2" placeholder="其他想记的（可空）">${esc(s.note || '')}</textarea>
    <div class="tf-acts"><label class="tf-chk"><input type="checkbox" id="m-todo"> 把“下个月要做的事”加进待办</label><button class="btn" id="m-save">保存复盘</button></div>
  </section>`;
  $('#m-prev').onclick = () => { I.month = sh(I.month, -1); loadMonth(); };
  $('#m-next').onclick = () => { I.month = sh(I.month, 1); loadMonth(); };
  $('#m-save').onclick = async () => {
    try {
      await api('POST', '/api/invest/month', { month: I.month, learned: $('#m-learn').value, note: $('#m-note').value, next: [...document.querySelectorAll('.m-next')].map(x => x.value), as_todos: $('#m-todo').checked });
      toast('复盘已保存'); await load(true);
    } catch (e) { toast(e.message); }
  };
}

/* ---------- 规则 ---------- */
function vRules() {
  return `<section class="card mdv rules">${mdRender(I.d.rules_md || '还没有导入规则。')}</section>`;
}
function inline(s) {
  return esc(s).replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2').replace(/\[\[([^\]]+)\]\]/g, (m, a) => a.split('/').pop())
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
}
function mdRender(md) {
  md = md.replace(/^---\n[\s\S]*?\n---\n/, '');
  const out = [], lines = md.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s*\|/.test(l)) {
      const tb = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) tb.push(lines[i++]);
      i--;
      const cells = r => r.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
      const body = tb.filter((r, j) => j !== 1 || !/^[\s|:-]+$/.test(r));
      out.push(`<div class="scroll"><table class="inv-t">${body.map((r, j) => `<tr>${cells(r).map(c => j ? `<td>${inline(c)}</td>` : `<th>${inline(c)}</th>`).join('')}</tr>`).join('')}</table></div>`);
    } else if (/^#{1,4} /.test(l)) { const n = l.match(/^#+/)[0].length; out.push(`<h${n + 1}>${inline(l.slice(n + 1))}</h${n + 1}>`); }
    else if (/^\s*> ?/.test(l)) out.push(`<blockquote>${inline(l.replace(/^\s*> ?/, ''))}</blockquote>`);
    else if (/^\s*[-*] /.test(l)) out.push(`<li>${inline(l.replace(/^\s*[-*] (\[[ x]\] )?/, (m, c) => c ? (c.includes('x') ? '☑ ' : '☐ ') : ''))}</li>`);
    else if (/^\s*\d+\. /.test(l)) out.push(`<li class="ol">${inline(l.replace(/^\s*/, ''))}</li>`);
    else if (l.trim()) out.push(`<p>${inline(l)}</p>`);
  }
  return out.join('');
}

/* ---------- 持仓编辑 ---------- */
function openEdit(id) {
  const p = pos(id);
  if (!p) return;
  const f = [];
  if ('qty' in p) f.push(['qty', '数量（股/份/个）']);
  if ('qty_gram' in p) f.push(['qty_gram', '克数']);
  if ('cost_total' in p) f.push(['cost_total', '总成本（元）']);
  if ('cost_total_usd' in p) f.push(['cost_total_usd', '总成本（美元）']);
  if (p.price === 'static') f.push(['value', '当前市值（元）']);
  sheet(`<div class="cd-head"><b>${esc(p.name)}</b><span class="inv-mute">${esc(I.d.layer_names[p.layer] || p.layer)} · ${esc(p.account || '')}</span></div>
  <div class="cd-body tf">${f.map(([k, lbl]) => `<label>${lbl}<input type="number" step="any" data-k="${k}" value="${p[k] ?? ''}"></label>`).join('')}
    ${p.price === 'proxy' ? `<p class="inv-mute">按 ${esc(p.proxy)} 涨跌估算（基准 ${esc(p.base?.date)}）。要校准成账户里的真实市值：</p><label>账户里现在的市值（元）<input type="number" step="any" id="ed-real"></label>` : ''}
    <label>备注<input data-k="note" value="${esc(p.note || '')}"></label>
    <p class="inv-mute">买卖请走“交易”（会做规则检查并记账）。这里只用来更正数字，比如更新债券基金的市值。</p></div>
  <footer><span class="hint"></span><button class="btn ghost" data-close>取消</button><button class="btn" id="ed-ok">保存</button></footer>`);
  $('#ed-ok').onclick = async () => {
    const h = JSON.parse(JSON.stringify(I.d.holdings)), q = h.positions.find(x => x.id === id);
    document.querySelectorAll('[data-k]').forEach(el => { const k = el.dataset.k; if (k === 'note') { if (el.value) q.note = el.value; else delete q.note; } else if (el.value !== '') q[k] = +el.value; });
    if (q.price === 'static') q.value_date = I.d.today;
    const real = $('#ed-real')?.value, r = row(id);
    if (real && r?.proxy_now) {
      if ('value_usd' in q.base) q.base = { date: I.d.today, value_usd: +real / L().usdcny, proxy_price: r.proxy_now };
      else q.base = { date: I.d.today, value: +real, proxy_price: r.proxy_now, ...(q.base.fx ? { fx: L().usdcny } : {}) };
    }
    try { I.d = await api('PUT', '/api/invest/holdings', { holdings: h }); closeSheet(); toast('已保存'); paint(); } catch (e) { toast(e.message); }
  };
}
function openJson() {
  sheet(`<div class="cd-head"><b>持仓原始数据</b><span class="inv-mute">holdings.json 的同一份数据。上限数字要和《我的投资规则》保持一致</span></div>
  <div class="cd-body"><textarea id="js-t" class="json-ed" spellcheck="false">${esc(JSON.stringify(I.d.holdings, null, 1))}</textarea></div>
  <footer><span class="hint inv-mute">改规则要在冷静的时候改，不在盘中、亏损时改。</span><button class="btn ghost" data-close>取消</button><button class="btn" id="js-ok">保存</button></footer>`, 'wide');
  $('#js-ok').onclick = async () => {
    let h; try { h = JSON.parse($('#js-t').value); } catch (e) { return toast('JSON 格式不对：' + e.message); }
    try { I.d = await api('PUT', '/api/invest/holdings', { holdings: h }); closeSheet(); toast('已保存并重新计算'); paint(); } catch (e) { toast(e.message); }
  };
}

/* ---------- sheet ---------- */
function sheet(html, size) {
  let m = $('#inv-modal');
  if (!m) { m = document.createElement('div'); m.className = 'modal'; m.id = 'inv-modal'; document.body.appendChild(m); m.addEventListener('click', e => { if (e.target === m || e.target.closest('[data-close]')) closeSheet(); }); }
  m.innerHTML = `<div class="sheet inv-sheet ${size || ''}">${html}</div>`;
  m.classList.add('open');
}
function closeSheet() { $('#inv-modal')?.classList.remove('open'); }
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#inv-modal')?.classList.contains('open')) { e.stopPropagation(); closeSheet(); } }, true);

/* ---------- clicks ---------- */
document.addEventListener('click', async e => {
  const inInv = e.target.closest('.inv, #inv-modal');
  if (!inInv) return;
  const g = (sel) => e.target.closest(sel);
  let b;
  if ((b = g('[data-itab]'))) return setTab(b.dataset.itab);
  if ((b = g('#inv-refresh'))) { b.textContent = '刷新中…'; b.disabled = true; try { I.d = await api('POST', '/api/invest/refresh'); paint(); toast('行情已刷新'); } catch (err) { toast(err.message); b.disabled = false; } return; }
  if ((b = g('[data-ia]'))) {
    const a = I.d.alerts[+b.dataset.ia];
    if (a.act === 'review') return openReview(a.pos_id, a.ref);
    if (a.act === 'card') return openCard(a.pos_id);
    if (a.act === 'trade') { I.trade = null; return setTab('trade'); }
    if (a.act === 'execute') { const t = I.d.trades.find(x => x.id === a.ref); if (t && t.earliest <= I.d.today) return openExec(t.id); return setTab('trade'); }
    if (a.act === 'noise') return reviewNoise(a.ref);
    if (a.act === 'monthly') { I.month = a.ref; return setTab('month'); }
    if (a.act === 'holdings') return setTab('hold');
    if (a.act === 'refresh') return $('#inv-refresh')?.click();
  }
  if ((b = g('[data-iq]'))) {
    const q = b.dataset.iq;
    if (q === 'trade') { I.trade = null; return setTab('trade'); }
    if (q === 'noise') return openNoise();
    if (q === 'podcast') { setTab('noise'); return $('#pc-text')?.focus(); }
    if (q === 'weekly') return setTab('weekly');
  }
  if ((b = g('[data-card]'))) { closeSheet(); return openCard(b.dataset.card); }
  if ((b = g('[data-review]'))) return openReview(b.dataset.review);
  if ((b = g('[data-edit]'))) return openEdit(b.dataset.edit);
  if ((b = g('#inv-json'))) return openJson();
  if ((b = g('[data-exec]'))) return openExec(+b.dataset.exec);
  if ((b = g('[data-cancel]'))) { if (!confirm('取消这笔计划？')) return; await api('PATCH', `/api/invest/trades/${b.dataset.cancel}`, { status: 'cancelled' }); return load(true); }
  if ((b = g('[data-nz]'))) return reviewNoise(+b.dataset.nz);
  if ((b = g('[data-nzdel]'))) { if (!confirm('删除这条噪音记录？')) return; await api('DELETE', `/api/invest/noise/${b.dataset.nzdel}`); return load(true); }
  if ((b = g('[data-notedel]'))) { if (!confirm('删除这篇笔记？')) return; await api('DELETE', `/api/invest/notes/${b.dataset.notedel}`); return load(true); }
  if ((b = g('[data-note-noise]'))) {
    const [nid, i] = b.dataset.noteNoise.split(':').map(Number), n = I.d.notes.find(x => x.id === nid), a = n.data.actions[i];
    return openNoise({ source: n.source || n.title, quote: a.advice, target: a.target || a.what || '', direction: ['看涨', '看跌'].includes(a.direction) ? a.direction : '' });
  }
  if ((b = g('#pc-go'))) {
    const text = $('#pc-text').value.trim();
    if (!text) return toast('先贴内容');
    I.noteBusy = true; b.textContent = '整理中…'; b.disabled = true;
    try { await api('POST', '/api/invest/notes', { title: $('#pc-title').value, source: $('#pc-src').value, text }); I.noteBusy = false; toast('整理好了'); await load(true); }
    catch (err) { I.noteBusy = false; toast(err.message); b.textContent = '✨ 整理'; b.disabled = false; }
  }
});

window.Invest = { load, render: () => (I.d ? paint() : load()), dayCard };

/* ---------- 今天页的小卡片 ---------- */
function dayCard(list) {
  if (!list || !list.length) return '';
  return `<section class="card o5b inv-day"><h2>📈 投资 · 按你的规则 <span class="count">${list.length}</span><button class="act" data-v-goto="invest">打开 →</button></h2>
    <ul class="inv-alerts sm">${list.slice(0, 4).map(a => `<li class="${(KIND[a.kind] || [])[1] || ''}"><span class="ik">${(KIND[a.kind] || [''])[0]}</span><span class="it">${esc(a.text)}</span></li>`).join('')}</ul>
    ${list.length > 4 ? `<div class="inv-mute">还有 ${list.length - 4} 件</div>` : ''}</section>`;
}
})();
