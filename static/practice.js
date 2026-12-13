/* 碎片练习：知识卡 · 吉他 · 英语 · 拉伸 · 计时器
 * Opened inside the main page (no navigation). Depends on $, api, esc, toast from app.html. */
(function () {
'use strict';

/* ---------------- audio ---------------- */
let ctx;
const audio = () => (ctx = ctx || new (window.AudioContext || window.webkitAudioContext)());
const pluckCache = new Map();
function pluckBuffer(freq) {
  const key = Math.round(freq * 10);
  if (pluckCache.has(key)) return pluckCache.get(key);
  const ac = audio(), sr = ac.sampleRate, n = Math.max(2, Math.round(sr / freq)), len = Math.floor(sr * 1.6);
  const buf = ac.createBuffer(1, len, sr), d = buf.getChannelData(0), ring = new Float32Array(n);
  for (let i = 0; i < n; i++) ring[i] = Math.random() * 2 - 1;
  let idx = 0;
  for (let i = 0; i < len; i++) {
    const nx = (idx + 1) % n;
    d[i] = ring[idx];
    ring[idx] = (ring[idx] + ring[nx]) * 0.5 * 0.996;
    idx = nx;
  }
  pluckCache.set(key, buf);
  return buf;
}
function pluck(midi, when, vol = 0.35, len = 0) {
  const ac = audio(), src = ac.createBufferSource(), g = ac.createGain();
  src.buffer = pluckBuffer(440 * Math.pow(2, (midi - 69) / 12));
  g.gain.setValueAtTime(vol, when);
  if (len) { g.gain.setValueAtTime(vol, when + len); g.gain.exponentialRampToValueAtTime(0.001, when + len + 0.06); }
  src.connect(g).connect(ac.destination);
  src.start(when);
  return src;
}
function click(when, accent) {
  const ac = audio(), o = ac.createOscillator(), g = ac.createGain();
  o.frequency.value = accent ? 1500 : 1000;
  g.gain.setValueAtTime(0.25, when);
  g.gain.exponentialRampToValueAtTime(0.001, when + 0.05);
  o.connect(g).connect(ac.destination);
  o.start(when); o.stop(when + 0.06);
}
function chime() {
  const ac = audio(), t = ac.currentTime;
  [880, 1175, 1568].forEach((f, i) => {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t + i * 0.18);
    g.gain.exponentialRampToValueAtTime(0.3, t + i * 0.18 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.18 + 0.9);
    o.connect(g).connect(ac.destination);
    o.start(t + i * 0.18); o.stop(t + i * 0.18 + 1);
  });
}

/* ---------------- stretches (desk & lower-back friendly) ---------------- */
const MOVES = [
  { id: 'combo', name: '久坐 3 分钟组合', tip: '胸椎、髋屈肌、站姿三件套，最适合坐了一两个小时之后。', steps: [
    ['坐姿胸椎伸展：双手抱头，靠着椅背慢慢向后打开胸口，停 3 秒再回来', 45],
    ['站起来，右腿在前弓步站立：收紧臀部，骨盆微微后倾，感觉左大腿前侧被拉开（不要塌腰）', 40],
    ['换边：左腿在前，拉右侧大腿前侧', 40],
    ['靠墙站：后脑、肩胛、臀部贴墙，下巴微收，慢慢深呼吸', 45]] },
  { id: 'neck', name: '颈肩放松', tip: '盯屏幕久了脖子前伸，这组专门往回拉。', steps: [
    ['下巴后缩（做"双下巴"），保持 3 秒，重复', 30],
    ['右手扶头，向右侧轻拉，左肩下沉', 30],
    ['换边：向左侧轻拉，右肩下沉', 30],
    ['肩胛后缩下沉：两侧肩胛骨往后、往下夹，停 5 秒放松，重复', 30]] },
  { id: 'wrist', name: '手腕与前臂', tip: '敲键盘、弹吉他的手都需要这个。', steps: [
    ['右手前伸掌心朝外，左手把手指往回扳，拉前臂内侧', 25],
    ['右手掌心朝内，手指向下，左手轻压手背', 25],
    ['换左手：掌心朝外往回扳', 25],
    ['换左手：手背朝外往下压', 25],
    ['甩甩手，握拳-张开 10 次', 20]] },
  { id: 'hip', name: '坐姿 4 字拉伸（臀部）', tip: '久坐后臀部紧，会牵扯腰。动作全程保持背部挺直。', steps: [
    ['坐直，右脚踝放到左膝上，背挺直，身体微微前倾到臀部有拉伸感', 40],
    ['换边：左脚踝放到右膝上', 40],
    ['双脚踩地，坐直，慢慢深呼吸', 20]] },
  { id: 'breath', name: '箱式呼吸 2 分钟', tip: '吸 4 秒、停 4 秒、呼 4 秒、停 4 秒。走神、烦躁的时候用。', steps: [
    ['吸气 4 秒 → 屏住 4 秒 → 呼气 4 秒 → 屏住 4 秒，跟着节奏来', 120]] },
  { id: 'eyes', name: '护眼 + 走动', tip: '20-20-20：看 6 米外的东西 20 秒。顺便起来走走。', steps: [
    ['看向窗外或远处 6 米以外的地方，放松眼睛', 20],
    ['闭眼，用掌心捂住眼睛，深呼吸', 30],
    ['站起来走一圈，倒杯水', 70]] },
];
const BACK_NOTE = '腰部康复中：所有动作都不要做到疼，有不适立刻停，以康复医生的建议为准。';

/* ---------------- timer (shared) ---------------- */
const timer = { total: 0, left: 0, running: false, label: '', tick: null, onDone: null };
function fmt(sec) { sec = Math.max(0, Math.ceil(sec)); return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`; }
function timerStart(sec, label, onDone) {
  timerStop();
  Object.assign(timer, { total: sec, left: sec, running: true, label: label || '', onDone, end: Date.now() + sec * 1000 });
  timer.tick = setInterval(timerTick, 250);
  timerTick();
}
function timerTick() {
  if (!timer.running) return;
  timer.left = (timer.end - Date.now()) / 1000;
  if (timer.left <= 0) {
    timer.left = 0; timer.running = false; clearInterval(timer.tick);
    chime();
    const cb = timer.onDone; timer.onDone = null;
    if (cb) cb(); else toast(`${timer.label || '计时'}结束 ⏰`);
  }
  paintTimer();
}
function timerPause() {
  if (timer.running) { timer.running = false; clearInterval(timer.tick); timer.left = (timer.end - Date.now()) / 1000; }
  else if (timer.left > 0) { timer.running = true; timer.end = Date.now() + timer.left * 1000; timer.tick = setInterval(timerTick, 250); }
  paintTimer();
}
function timerStop() { timer.running = false; clearInterval(timer.tick); timer.left = 0; timer.onDone = null; paintTimer(); }
function paintTimer() {
  const pill = $('#p-pill');
  if (pill) {
    pill.hidden = !(timer.running || timer.left > 0);
    pill.textContent = `⏱ ${fmt(timer.left)}${timer.running ? '' : ' 暂停'}`;
  }
  const big = $('#t-big');
  if (big) {
    big.textContent = fmt(timer.left || 0);
    const ring = $('#t-ring');
    if (ring) ring.style.setProperty('--p', timer.total ? (1 - timer.left / timer.total) : 0);
    const pb = $('#t-pause'); if (pb) pb.textContent = timer.running ? '暂停' : '继续';
    const lb = $('#t-label'); if (lb) lb.textContent = timer.left > 0 ? timer.label : '';
  }
  const sb = $('#s-big'); if (sb && S_move.active) sb.textContent = fmt(timer.left);
  document.title = timer.running ? `⏱ ${fmt(timer.left)} · 今天` : document.title.replace(/^⏱ \S+ · /, '');
}

function stopAll() { if (window.Guitar) window.Guitar.stop(); if (window.Games) window.Games.stop(); }
function renderGame() { if (window.Games) window.Games.render($('#p-body')); else $('#p-body').innerHTML = '<p class="hint">小游戏没加载上，刷新试试。</p>'; }
window.PracticeKit = { audio, pluck, click, chime, log: (kind, ref, result) => logPractice(kind, ref, result).then(() => { if ($('#practice').classList.contains('open')) paintToday(); }) };

/* ---------------- panel ---------------- */
const P = { tab: 'card', domain: '', card: null, flipped: false, stats: null, today: {} };
try { P.tab = localStorage.getItem('ld-practice-tab') || 'card'; } catch (e) {}
const S_move = { active: null, step: 0 };
const TABS = [['card', '知识卡'], ['guitar', '吉他'], ['english', '英语'], ['game', '小游戏'], ['stretch', '拉伸'], ['timer', '计时器']];

function open(tab) {
  if (tab) P.tab = tab;
  $('#practice').classList.add('open');
  render();
}
function close() {
  stopAll();
  $('#practice').classList.remove('open');
}
function setTab(t) {
  P.tab = t;
  try { localStorage.setItem('ld-practice-tab', t); } catch (e) {}
  stopAll();
  render();
}
function render() {
  $('#p-tabs').innerHTML = TABS.map(([k, n]) => `<button class="${k === P.tab ? 'on' : ''}" data-ptab="${k}">${n}</button>`).join('');
  paintToday();
  ({ card: renderCard, guitar: renderGuitar, english: renderEnglish, game: renderGame, stretch: renderStretch, timer: renderTimer })[P.tab]();
}
function paintToday() {
  const t = P.today || {};
  const done = [['card', '知识卡'], ['guitar', '吉他'], ['english', '英语'], ['stretch', '拉伸']].filter(([k]) => t[k]).map(([k, n]) => `${n} ${t[k]}`);
  $('#p-today').textContent = done.length ? '今天练过：' + done.join(' · ') : '一次只做一件小事，随时停下都算完成。';
}
async function logPractice(kind, ref, result) {
  try { const r = await api('POST', '/api/practice/log', { kind, ref, result }); P.today = r.today; } catch (e) {}
}

/* ---- knowledge cards ---- */
async function loadCard() {
  const q = new URLSearchParams();
  if (P.domain) q.set('domain', P.domain);
  if (P.card) q.set('exclude', P.card.id);
  const r = await api('GET', '/api/practice/card?' + q);
  P.card = r.card; P.reason = r.reason; P.stats = r.stats; P.today = r.today || P.today; P.flipped = false;
}
async function renderCard() {
  const body = $('#p-body');
  if (!P.stats) { body.innerHTML = '<p class="hint"><span class="spin"></span>正在取卡片…</p>'; await loadCard(); if (P.tab !== 'card') return; }
  const st = P.stats, k = P.card;
  const domains = Object.entries(st.domains || {});
  const chips = `<div class="p-chips"><button class="chip ${!P.domain ? 'on' : ''}" data-dom="">全部 ${st.total}</button>${domains.map(([d, n]) => `<button class="chip ${P.domain === d ? 'on' : ''}" data-dom="${esc(d)}">${esc(d)} ${n}</button>`).join('')}</div>`;
  if (!k) {
    body.innerHTML = chips + `<div class="k-card"><h3>还没有知识卡</h3><p class="hint">在 Mac 终端运行下面这条命令，把笔记提炼成卡片：</p><pre class="g-tab">python3 ~/Desktop/workspace/life-dashboard/cards/sync_notes.py</pre></div>`;
    return;
  }
  const reason = { review: '到期复习', new: '新卡', ahead: '提前复习' }[P.reason] || '';
  body.innerHTML = chips + `<div class="k-card ${P.flipped ? 'flipped' : ''}">
    <div class="k-meta"><span class="tag todo">${esc(k.domain)}</span>${reason ? `<span class="tag note">${reason}</span>` : ''}<span class="k-src">来自《${esc(k.source_title)}》</span></div>
    <h3>${esc(k.title)}</h3>
    ${P.flipped ? `
      <p class="k-ess">${esc(k.essence)}</p>
      ${k.points.length ? `<ul>${k.points.map(p => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}
      ${k.example ? `<p class="k-ex"><b>例子</b>${esc(k.example)}</p>` : ''}
      ${k.contrast ? `<p class="k-ex"><b>区别</b>${esc(k.contrast)}</p>` : ''}
      <div class="p-acts"><button class="btn" data-k="got">懂了 <kbd>1</kbd></button><button class="btn ghost" data-k="again">再看看 <kbd>2</kbd></button><button class="btn ghost" data-k="skip">换一张 <kbd>3</kbd></button></div>`
    : `<p class="k-recall">${k.recall ? '先想一想：' + esc(k.recall) : '先在脑子里说说你对它的理解。'}</p>
      <div class="p-acts"><button class="btn" data-k="flip">翻开 <kbd>空格</kbd></button><button class="btn ghost" data-k="skip">换一张 <kbd>3</kbd></button></div>`}
  </div>
  <p class="hint">已看过 ${st.seen}/${st.total} 张${st.due ? ` · ${st.due} 张到期待复习` : ''}。"懂了"的卡会隔几天再出现，"再看看"明天再来。</p>`;
}
async function cardAction(a) {
  if (!P.card) return;
  if (a === 'flip') { P.flipped = true; return renderCard(); }
  try {
    await api('POST', `/api/practice/card/${P.card.id}`, { result: a });
    if (a === 'got') toast('记住了 ✓');
    await loadCard();
    render();
  } catch (e) { toast(e.message); }
}

/* ---- guitar ---- */
function renderGuitar() {
  if (window.Guitar) window.Guitar.render($('#p-body'));
  else $('#p-body').innerHTML = '<p class="hint">吉他模块没加载上，刷新试试。</p>';
}

/* ---- english ---- */
const E = { card: null, result: null, rec: null, listening: false, mode: 'scene' };
try { E.mode = localStorage.getItem('ld-en-mode') || 'scene'; } catch (e) {}
async function renderEnglish() {
  const top = $('#p-body');
  top.innerHTML = `<div class="p-chips"><button class="chip ${E.mode === 'scene' ? 'on' : ''}" data-enmode="scene">🏠 情景描述</button><button class="chip ${E.mode === 'expr' ? 'on' : ''}" data-enmode="expr">💬 表达卡</button></div><div id="en-body"></div>`;
  top.querySelectorAll('[data-enmode]').forEach(b => b.onclick = () => { E.mode = b.dataset.enmode; try { localStorage.setItem('ld-en-mode', E.mode); } catch (e) {} renderEnglish(); });
  const body = $('#en-body');
  if (E.mode === 'scene') { if (window.Games) window.Games.renderScene(body); return; }
  if (!E.card) {
    body.innerHTML = '<p class="hint"><span class="spin"></span>正在挑一个表达…</p>';
    try { E.card = (await api('GET', '/api/practice/card?domain=' + encodeURIComponent('英语'))).card; } catch (e) {}
    if (P.tab !== 'english') return;
  }
  const k = E.card;
  if (!k) { body.innerHTML = '<div class="k-card"><h3>还没有英语卡</h3><p class="hint">运行 cards/sync_notes.py 后，会从你的生词本和地道表达里提炼。</p></div>'; return; }
  const speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  body.innerHTML = `<div class="k-card">
    <div class="k-meta"><span class="tag todo">英语 30 秒</span><span class="k-src">来自《${esc(k.source_title)}》</span></div>
    <h3 class="en">${esc(k.title)}</h3>
    <p class="k-ess">${esc(k.essence)}</p>
    ${k.example ? `<p class="k-ex"><b>例句</b>${esc(k.example)}</p>` : ''}
    <p class="k-recall">用这个表达，说一句和你今天工作有关的话（30 秒内）。</p>
    <textarea id="en-text" class="en-input" placeholder="Type or speak your sentence…">${esc(E.draft || '')}</textarea>
    <div class="p-acts">
      ${speech && window.isSecureContext ? `<button class="btn ghost" id="en-mic">${E.listening ? '■ 停止' : '🎙 说'}</button>` : ''}
      <button class="btn" id="en-check">让 AI 看看</button>
      <button class="btn ghost" id="en-next">换一个</button>
      <span class="hint" id="en-timer"></span>
    </div>
    ${E.result ? `<div class="en-fb ${E.result.ok ? 'ok' : ''}"><p><b>${E.result.ok ? '👍 用对了' : '✏️ 可以这样说'}</b></p><p class="en">${esc(E.result.better || '')}</p><p class="hint">${esc(E.result.tip || '')}</p></div>` : ''}
  </div>
  ${speech && !window.isSecureContext ? '<p class="hint">语音识别需要 HTTPS，现在先用打字；以后配上 HTTPS 就能直接说。</p>' : ''}`;
  const ta = $('#en-text');
  ta.oninput = () => { E.draft = ta.value; if (!E.started) { E.started = Date.now(); enCountdown(); } };
  $('#en-check').onclick = async () => {
    const text = ta.value.trim(); if (!text) return ta.focus();
    $('#en-check').disabled = true; $('#en-check').innerHTML = '<span class="spin"></span>看看中';
    try {
      E.result = await api('POST', '/api/practice/english', { expression: k.title, text });
      api('POST', `/api/practice/card/${k.id}`, { result: E.result.ok ? 'got' : 'again' }).catch(() => {});
      P.today.english = (P.today.english || 0) + 1;
    } catch (e) { toast(e.message); }
    renderEnglish();
  };
  $('#en-next').onclick = () => { Object.assign(E, { card: null, result: null, draft: '', started: 0 }); renderEnglish(); };
  const mic = $('#en-mic');
  if (mic) mic.onclick = () => {
    if (E.listening) { E.rec && E.rec.stop(); return; }
    const R = new speech(); R.lang = 'en-US'; R.interimResults = true; R.continuous = true;
    R.onresult = ev => { ta.value = [...ev.results].map(x => x[0].transcript).join(''); E.draft = ta.value; };
    R.onend = () => { E.listening = false; mic.textContent = '🎙 说'; };
    R.start(); E.rec = R; E.listening = true; mic.textContent = '■ 停止';
    if (!E.started) { E.started = Date.now(); enCountdown(); }
  };
}
function enCountdown() {
  const tick = () => {
    const el = $('#en-timer'); if (!el || !E.started) return;
    const left = 30 - (Date.now() - E.started) / 1000;
    el.textContent = left > 0 ? `还剩 ${Math.ceil(left)} 秒` : '时间到，发出去看看吧';
    if (left > 0) setTimeout(tick, 500);
  };
  tick();
}

/* ---- stretch ---- */
function renderStretch() {
  const m = S_move.active;
  if (!m) {
    $('#p-body').innerHTML = `<p class="hint">${BACK_NOTE}</p><div class="s-grid">${MOVES.map(x => {
      const total = x.steps.reduce((a, s) => a + s[1], 0);
      return `<button class="s-item" data-move="${x.id}"><b>${esc(x.name)}</b><small>${Math.round(total / 6) / 10} 分钟 · ${x.steps.length} 步</small><span>${esc(x.tip)}</span></button>`;
    }).join('')}</div>`;
    return;
  }
  const step = m.steps[S_move.step];
  $('#p-body').innerHTML = `<div class="s-run">
    <p class="hint">${esc(m.name)} · 第 ${S_move.step + 1}/${m.steps.length} 步</p>
    <div class="s-big" id="s-big">${fmt(timer.left || step[1])}</div>
    <p class="s-text">${esc(step[0])}</p>
    ${m.steps[S_move.step + 1] ? `<p class="hint">下一步：${esc(m.steps[S_move.step + 1][0])}</p>` : ''}
    <div class="p-acts" style="justify-content:center"><button class="btn ghost" id="s-skip">下一步</button><button class="btn ghost" id="s-stop">结束</button></div>
  </div>`;
  $('#s-skip').onclick = () => nextStep();
  $('#s-stop').onclick = () => { timerStop(); S_move.active = null; renderStretch(); };
}
function startMove(id) {
  S_move.active = MOVES.find(m => m.id === id); S_move.step = -1;
  nextStep();
}
function nextStep() {
  const m = S_move.active; if (!m) return;
  S_move.step++;
  if (S_move.step >= m.steps.length) {
    timerStop(); logPractice('stretch', m.id, 'done');
    S_move.active = null; toast(`${m.name} 完成 👏`); render(); return;
  }
  timerStart(m.steps[S_move.step][1], m.name, () => nextStep());
  if (P.tab === 'stretch' && $('#practice').classList.contains('open')) renderStretch();
}

/* ---- timer ---- */
function renderTimer() {
  $('#p-body').innerHTML = `<div class="t-wrap">
    <div class="t-ring" id="t-ring"><div class="t-big" id="t-big">${fmt(timer.left)}</div><small id="t-label">${esc(timer.label || '')}</small></div>
    <div class="t-presets">${[1, 3, 5, 10, 25].map(m => `<button class="chip" data-tmin="${m}">${m} 分钟</button>`).join('')}
      <span class="t-custom"><input type="number" min="1" max="180" id="t-min" placeholder="自定义"> 分钟 <button class="chip" id="t-go">开始</button></span></div>
    <div class="p-acts" style="justify-content:center"><button class="btn" id="t-pause">${timer.running ? '暂停' : '继续'}</button><button class="btn ghost" id="t-reset">清零</button></div>
    <p class="hint" style="text-align:center">关掉这个面板也会继续计时，页面右上角能看到剩余时间。</p>
  </div>`;
  $('#t-pause').onclick = timerPause;
  $('#t-reset').onclick = timerStop;
  $('#t-go').onclick = () => { const m = +$('#t-min').value; if (m > 0) timerStart(m * 60, `${m} 分钟`); };
  $('#t-min').onkeydown = e => { if (e.key === 'Enter') $('#t-go').click(); };
  paintTimer();
}

/* ---------------- events ---------------- */
document.addEventListener('click', e => {
  const t = e.target.closest('[data-ptab],[data-dom],[data-k],[data-move],[data-tmin]');
  if (!t || !t.closest('#practice')) return;
  if (t.dataset.ptab) return setTab(t.dataset.ptab);
  if (t.dataset.dom !== undefined) { P.domain = t.dataset.dom; P.card = null; P.stats = null; return renderCard(); }
  if (t.dataset.k) return cardAction(t.dataset.k);
  if (t.dataset.move) return startMove(t.dataset.move);
  if (t.dataset.tmin) return timerStart(+t.dataset.tmin * 60, `${t.dataset.tmin} 分钟`);
});
document.addEventListener('keydown', e => {
  if (!$('#practice').classList.contains('open')) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return close(); }
  if (/INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
  if (P.tab === 'card') {
    if (e.key === ' ' && !P.flipped) { e.preventDefault(); return cardAction('flip'); }
    if (P.flipped && (e.key === '1' || e.key === '2')) { e.preventDefault(); return cardAction(e.key === '1' ? 'got' : 'again'); }
    if (e.key === '3') { e.preventDefault(); return cardAction('skip'); }
  }
  e.stopPropagation();
}, true);

window.Practice = { open, close, isOpen: () => $('#practice').classList.contains('open') };
$('#p-close').onclick = close;
$('#practice').onclick = e => { if (e.target.id === 'practice') close(); };
$('#p-pill').onclick = () => open('timer');
})();
