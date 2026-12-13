/* 吉他练习：和弦 · 乐理 · 风格 · 拨片技巧 · 音阶指板
 * Rendered inside the practice panel. Uses window.PracticeKit (audio + logging from practice.js)
 * and $, esc, toast from app.html. All exercises are written for this app (no copied songs). */
(function () {
'use strict';
const kit = () => window.PracticeKit;

/* ================= music basics ================= */
const OPEN = { 1: 64, 2: 59, 3: 55, 4: 50, 5: 45, 6: 40 };
const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const DEG = { 0: '1', 1: '♭2', 2: '2', 3: '♭3', 4: '3', 5: '4', 6: '♭5', 7: '5', 8: '♭6', 9: '6', 10: '♭7', 11: '7' };
const rep = (tok, n) => Array(n).fill(tok).join(' ');

const Q = {
  maj: { zh: '大三和弦', short: '大三', f: '1 3 5', iv: [0, 4, 7], feel: '明亮、稳定，几乎所有歌的"家"。' },
  min: { zh: '小三和弦', short: '小三', f: '1 ♭3 5', iv: [0, 3, 7], feel: '柔和、带点忧郁。和大三和弦只差三度那一个音。' },
  dom7: { zh: '属七和弦', short: '属七', f: '1 3 5 ♭7', iv: [0, 4, 7, 10], feel: '有张力，听起来"还没结束、想回家"。布鲁斯和 Funk 的底色。' },
  maj7: { zh: '大七和弦', short: '大七', f: '1 3 5 7', iv: [0, 4, 7, 11], feel: '温柔、梦幻、有城市感。Bossa Nova、City Pop 的常客。' },
  m7: { zh: '小七和弦', short: '小七', f: '1 ♭3 5 ♭7', iv: [0, 3, 7, 10], feel: '慵懒、圆润，比小三和弦少一点悲伤。R&B、爵士里最常见。' },
  sus2: { zh: '挂二和弦', short: 'sus2', f: '1 2 5', iv: [0, 2, 7], feel: '三度换成二度，不大不小，空灵、开阔。' },
  sus4: { zh: '挂四和弦', short: 'sus4', f: '1 4 5', iv: [0, 5, 7], feel: '三度换成四度，像话说一半，耳朵会期待它落回大三和弦。' },
  '7sus4': { zh: '七挂四（常说的"挂七"）', short: '7sus4', f: '1 4 5 ♭7', iv: [0, 5, 7, 10], feel: '属七的柔和版：张力还在但不刺耳，常先弹它再落到属七。' },
  add9: { zh: '加九和弦', short: 'add9', f: '1 3 5 9', iv: [0, 4, 7, 14], feel: '大三和弦加一个高八度的 2，更亮、更有空气感。' },
  dom9: { zh: '属九和弦', short: '属九', f: '1 3 5 ♭7 9', iv: [0, 4, 7, 10, 14], feel: '属七 + 九音，Funk 的招牌声音。' },
  m9: { zh: '小九和弦', short: '小九', f: '1 ♭3 5 ♭7 9', iv: [0, 3, 7, 10, 14], feel: '小七再加九音，丝滑、高级。' },
  maj9: { zh: '大九和弦', short: '大九', f: '1 3 5 7 9', iv: [0, 4, 7, 11, 14], feel: '大七再加九音，很"抒情钢琴"的声音。' },
  m11: { zh: '小十一和弦', short: '小十一', f: '1 ♭3 5 ♭7 (9) 11', iv: [0, 3, 7, 10, 17], feel: '开阔、现代。小调里 11 音和 ♭3 不打架，所以特别好用。' },
  maj7s11: { zh: '大七升十一', short: 'maj7♯11', f: '1 3 (5) 7 ♯11', iv: [0, 4, 11, 18], feel: '利底亚的味道，漂浮、电影感。' },
  six: { zh: '大六和弦', short: '大六', f: '1 3 5 6', iv: [0, 4, 7, 9], feel: '复古、甜，老爵士的收尾和弦。' },
  m6: { zh: '小六和弦', short: '小六', f: '1 ♭3 5 6', iv: [0, 3, 7, 9], feel: '神秘，有点黑色电影感。' },
  dom13: { zh: '属十三和弦', short: '属十三', f: '1 3 ♭7 13', iv: [0, 4, 10, 21], feel: '"加大号"的属七。吉他上常省略 5、9、11 音。' },
  dom7s9: { zh: '属七升九（Hendrix 和弦）', short: '7♯9', f: '1 3 ♭7 ♯9', iv: [0, 4, 10, 15], feel: '大三度和小三度同时出现，又脏又酷。' },
  m7b5: { zh: '半减七和弦', short: '半减七', f: '1 ♭3 ♭5 ♭7', iv: [0, 3, 6, 10], feel: '小调 ii–V–i 里的 ii 级，暗、带期待。' },
  dim: { zh: '减三和弦', short: '减三', f: '1 ♭3 ♭5', iv: [0, 3, 6], feel: '紧张、不稳定，大调里的 vii 级。' },
  dim7: { zh: '减七和弦', short: '减七', f: '1 ♭3 ♭5 𝄫7', iv: [0, 3, 6, 9], feel: '完全对称，每隔 3 品重复一次，常用作经过和弦。' },
  aug: { zh: '增三和弦', short: '增三', f: '1 3 ♯5', iv: [0, 4, 8], feel: '悬空、往上飘，常用来在两个和弦之间"推一把"。' },
};

/* Chord voicings: low E → high E, x = muted. [id, voicing, root, quality, tip] */
const GROUPS = [
  ['basic', '基础三和弦', '先把这 8 个练熟，大部分流行歌都能弹。你已经会 C 和 G，从 Am、Em、D 开始最顺。', [
    ['C', 'x32010', 'C', 'maj'], ['G', '320003', 'G', 'maj', '也可以按成 320033，声音更饱满，换到 D、Cadd9 更顺。'],
    ['Am', 'x02210', 'A', 'min', '和 C 很像：C 的无名指拿掉、中指不动，食指不动。'], ['Em', '022000', 'E', 'min', '最容易的和弦之一，两根手指。'],
    ['D', 'xx0232', 'D', 'maj', '只弹 4 根弦，注意别扫到 5、6 弦。'], ['A', 'x02220', 'A', 'maj', '三根手指挤在 2 品，手指小的话可以用食指小横按。'],
    ['E', '022100', 'E', 'maj', '就是 Em 加一个食指。'], ['Dm', 'xx0231', 'D', 'min']]],
  ['seventh', '属七和弦', '大三和弦 + ♭7。听起来想"回家"，布鲁斯全靠它。', [
    ['C7', 'x32310', 'C', 'dom7', 'C 和弦加小指按 3 弦 3 品。'], ['G7', '320001', 'G', 'dom7', '经常接 C：G7 → C 是最标准的"回家"。'],
    ['D7', 'xx0212', 'D', 'dom7'], ['A7', 'x02020', 'A', 'dom7', 'A 和弦拿掉中间那根手指。'], ['E7', '020100', 'E', 'dom7', 'E 和弦拿掉无名指。'],
    ['B7', 'x21202', 'B', 'dom7', 'E 小调里最重要的和弦：B7 → Em。']]],
  ['m7maj7', '大七 · 小七', '柔和、高级感的来源。很多都是在熟悉的和弦上"松开一根手指"。', [
    ['Cmaj7', 'x32000', 'C', 'maj7', 'C 和弦松开食指就是 Cmaj7。'], ['Fmaj7', 'xx3210', 'F', 'maj7', '不用横按的 F 替代品，民谣里很常用。'],
    ['Gmaj7', '320002', 'G', 'maj7'], ['Dmaj7', 'xx0222', 'D', 'maj7', '食指小横按 3 根弦。'], ['Amaj7', 'x02120', 'A', 'maj7'],
    ['Am7', 'x02010', 'A', 'm7', 'Am 松开无名指。'], ['Em7', '022030', 'E', 'm7'], ['Dm7', 'xx0211', 'D', 'm7', '食指小横按 1、2 弦。'],
    ['Bm7', 'x20202', 'B', 'm7'], ['F#m7', '242222', 'F#', 'm7', '横按 2 品，小指按 5 弦 4 品。']]],
  ['sus', '挂留 sus · 七挂四', '把三度"挂起来"：sus2 换成 2 度，sus4 换成 4 度，7sus4 再加 ♭7。', [
    ['Dsus2', 'xx0230', 'D', 'sus2'], ['Dsus4', 'xx0233', 'D', 'sus4', 'D → Dsus4 → D 来回切，是最常见的装饰。'],
    ['Asus2', 'x02200', 'A', 'sus2'], ['Asus4', 'x02230', 'A', 'sus4'], ['Esus4', '022200', 'E', 'sus4'],
    ['Csus4', 'x33011', 'C', 'sus4'], ['Gsus4', '330013', 'G', 'sus4'],
    ['D7sus4', 'xx0213', 'D', '7sus4'], ['A7sus4', 'x02030', 'A', '7sus4'], ['E7sus4', '020200', 'E', '7sus4', '弹完接 E7 再接 Am，听听张力是怎么一步步解决的。']]],
  ['ext', '九 · 十一 · 十三 · 六', '继续往上叠：9 = 高八度的 2，11 = 高八度的 4，13 = 高八度的 6。', [
    ['Cadd9', 'x32030', 'C', 'add9', '流行民谣万能和弦，常和 G、Em7、Dsus4 搭配。'], ['Cmaj9', 'x32430', 'C', 'maj9'],
    ['E9', '020102', 'E', 'dom9'], ['E9@f', 'x7677x', 'E', 'dom9', 'Funk 常用的高把位 E9，只弹 5～2 弦。'],
    ['C9', 'x32333', 'C', 'dom9', '可移动把位：整个手形平移就能换根音。'], ['Em9', '020002', 'E', 'm9'], ['Am9', 'x05557', 'A', 'm9'],
    ['Am11', 'x00010', 'A', 'm11', '只按一个音！和 Am7 对比着听。'], ['Em11', '000000', 'E', 'm11', '六根空弦正好就是 Em11。'],
    ['Fmaj7#11', 'xx3200', 'F', 'maj7s11'], ['G13', '3x345x', 'G', 'dom13'],
    ['C6', 'x32210', 'C', 'six'], ['G6', '320000', 'G', 'six'], ['Am6', 'x02212', 'A', 'm6']]],
  ['dim', '减 · 增 · 半减 · 变化', '不稳定的和弦，用来制造张力和过渡。', [
    ['Bdim', 'x2343x', 'B', 'dim'], ['F#dim', '2x421x', 'F#', 'dim'], ['Bm7b5', 'x2323x', 'B', 'm7b5'], ['F#m7b5', '2x221x', 'F#', 'm7b5'],
    ['Cdim7', 'x3424x', 'C', 'dim7'], ['Caug', 'x32110', 'C', 'aug'], ['Eaug', '032110', 'E', 'aug'], ['E7#9', 'x7678x', 'E', 'dom7s9']]],
  ['barre', '横按和弦', '食指当"移动的琴枕"。先练 F，再练 Bm。按不响时先检查是哪根弦闷了。', [
    ['F', '133211', 'F', 'maj', '食指靠近品丝，稍微侧过来用骨头那一面压。'], ['F(小)', 'xx3211', 'F', 'maj', '小横按：只压 1、2 弦，大横按前的过渡。'],
    ['Bm', 'x24432', 'B', 'min'], ['B', 'x24442', 'B', 'maj'], ['F#m', '244222', 'F#', 'min'],
    ['Bb', 'x13331', 'A#', 'maj'], ['Cm', 'x35543', 'C', 'min'], ['Gm', '355333', 'G', 'min'], ['C#m', 'x46654', 'C#', 'min']]],
  ['jazz', '爵士把位（可移动）', '不用空弦的四音和弦，Bossa Nova 和爵士最常用；手形不变整体平移就能换调。', [
    ['Dm7@j', 'x5x565', 'D', 'm7'], ['G7@j', '3x343x', 'G', 'dom7'], ['Cmaj7@j', 'x3x453', 'C', 'maj7'],
    ['Am7@j', '5x555x', 'A', 'm7'], ['D7@j', 'x5453x', 'D', 'dom7'], ['Gmaj7@j', '3x443x', 'G', 'maj7'],
    ['A7@j', '5x565x', 'A', 'dom7'], ['E7@j', 'x7675x', 'E', 'dom7']]],
];
const CH = {};
const GROUP_LIST = GROUPS.map(([id, title, intro, list]) => {
  list.forEach(([cid, v, root, q, tip]) => { CH[cid] = { id: cid, name: cid.split('@')[0], v, root, q, tip: tip || '', group: id }; });
  return { id, title, intro, ids: list.map(x => x[0]) };
});

const frets = v => v.split('').map(c => (c === 'x' ? null : +c));
function useFlat(ch) {
  const iv = Q[ch.q].iv;
  if (['B', 'E', 'A', 'F#', 'C#'].includes(ch.root)) return false;
  if (['F', 'A#', 'D#', 'G#'].includes(ch.root)) return true;
  return iv.includes(3) || iv.includes(6) || (ch.root === 'C' && iv.includes(10));
}
function tones(ch) {
  const f = frets(ch.v), r = SHARP.indexOf(ch.root), names = useFlat(ch) ? FLAT : SHARP, seen = new Set(), out = [];
  f.forEach((x, i) => {
    if (x === null) return;
    const pc = (OPEN[6 - i] + x) % 12;
    if (seen.has(pc)) return; seen.add(pc);
    out.push({ n: names[pc], d: DEG[(pc - r + 12) % 12] });
  });
  return out;
}

/* ================= drawings ================= */
function diagram(v, cls = '') {
  const f = frets(v), played = f.filter(x => x > 0);
  const max = played.length ? Math.max(...played) : 0, min = played.length ? Math.min(...played) : 0;
  const base = max > 4 ? min : 1, nf = Math.max(4, max - base + 1);
  const X = i => 17 + i * 14, Y = k => 24 + k * 18;
  let s = `<svg class="cd ${cls}" viewBox="0 0 104 ${Y(nf) + 6}" aria-hidden="true">`;
  for (let k = 0; k <= nf; k++) s += `<line x1="${X(0)}" x2="${X(5)}" y1="${Y(k)}" y2="${Y(k)}" class="${k === 0 && base === 1 ? 'nut' : 'fw'}"/>`;
  for (let i = 0; i < 6; i++) s += `<line x1="${X(i)}" x2="${X(i)}" y1="${Y(0)}" y2="${Y(nf)}" class="st"/>`;
  if (base > 1) s += `<text x="1" y="${Y(0) + 13}" class="bf">${base}</text>`;
  let barre = null;
  if (min > 0) {
    const first = f.findIndex(x => x === min);
    if (f.slice(first).every(x => x !== null && x >= min) && 6 - first >= 3 && (first <= 1 ? f.filter(x => x === min).length >= 2 : f.filter(x => x === min).length >= 3)) barre = first;
  }
  if (barre !== null) s += `<rect x="${X(barre) - 6}" y="${Y(min - base) + 3}" width="${X(5) - X(barre) + 12}" height="12" rx="6" class="dot"/>`;
  f.forEach((x, i) => {
    if (x === null) s += `<text x="${X(i)}" y="16" class="mk">×</text>`;
    else if (x === 0) s += `<circle cx="${X(i)}" cy="12" r="3.6" class="op"/>`;
    else if (!(barre !== null && x === min && i >= barre)) s += `<circle cx="${X(i)}" cy="${Y(x - base) + 9}" r="6" class="dot"/>`;
  });
  return s + '</svg>';
}
/* Horizontal fretboard, string 1 on top (like tab). dots: [{s, f, label, cls}] */
function board(dots, lo, hi) {
  const first = Math.max(1, lo), W = 46, NX = 44, Y = s => 16 + (s - 1) * 22, cx = f => (f === 0 ? 25 : NX + (f - first + 0.5) * W);
  const width = NX + (hi - first + 1) * W + 8, height = Y(6) + 34;
  let s = `<svg class="fb" viewBox="0 0 ${width} ${height}" style="max-width:${Math.round(width * 1.6)}px" aria-hidden="true">`;
  for (let st = 1; st <= 6; st++) s += `<text x="${first === 1 ? 3 : 26}" y="${Y(st) + 4}" class="sn">${'eBGDAE'[st - 1]}</text>`;
  for (const m of [3, 5, 7, 9, 15, 17]) if (m >= first && m <= hi) s += `<circle cx="${cx(m)}" cy="${(Y(3) + Y(4)) / 2}" r="5" class="inl"/>`;
  if (12 >= first && 12 <= hi) s += `<circle cx="${cx(12)}" cy="${(Y(2) + Y(3)) / 2}" r="5" class="inl"/><circle cx="${cx(12)}" cy="${(Y(4) + Y(5)) / 2}" r="5" class="inl"/>`;
  for (let k = 0; k <= hi - first + 1; k++) { const x = NX + k * W; s += `<line x1="${x}" x2="${x}" y1="${Y(1)}" y2="${Y(6)}" class="${k === 0 && first === 1 ? 'nut' : 'fw'}"/>`; }
  for (let st = 1; st <= 6; st++) s += `<line x1="${NX}" x2="${width - 8}" y1="${Y(st)}" y2="${Y(st)}" class="st" style="stroke-width:${0.6 + st * 0.22}"/>`;
  for (let f = first; f <= hi; f++) s += `<text x="${cx(f)}" y="${height - 6}" class="fn">${f}</text>`;
  for (const d of dots) s += `<g class="nd ${d.cls || ''}"><circle cx="${cx(d.f)}" cy="${Y(d.s)}" r="10"/>${d.label ? `<text x="${cx(d.f)}" y="${Y(d.s) + 4}">${esc(d.label)}</text>` : ''}</g>`;
  return s + '</svg>';
}

/* ================= audio ================= */
const A = { srcs: [], timers: [], metro: null, loopId: null, playing: null };
function note(midi, when, vol = 0.32, len = 0) { const s = kit().pluck(midi, when, vol, len); A.srcs.push(s); return s; }
function mute(when, vol = 0.22) {
  const ac = kit().audio(), len = 0.05, buf = ac.createBuffer(1, Math.floor(ac.sampleRate * len), ac.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
  const src = ac.createBufferSource(), bp = ac.createBiquadFilter(), g = ac.createGain();
  bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 0.8; g.gain.value = vol;
  src.buffer = buf; src.connect(bp).connect(g).connect(ac.destination); src.start(when); A.srcs.push(src);
}
function strum(v, when, dir = 'D', vol = 0.2, len = 0, only = null) {
  const f = frets(v);
  let ss = [6, 5, 4, 3, 2, 1].filter(s => f[6 - s] !== null && (!only || only.includes(s)));
  if (dir === 'U') ss = ss.reverse().slice(0, 4);
  ss.forEach((s, k) => note(OPEN[s] + f[6 - s], when + k * (dir === 'U' ? 0.01 : 0.016), vol, len));
}
function arp(v, when, gap = 0.16) {
  const f = frets(v);
  [6, 5, 4, 3, 2, 1].filter(s => f[6 - s] !== null).forEach((s, k) => note(OPEN[s] + f[6 - s], when + k * gap, 0.3));
}
function stopSound() {
  A.srcs.forEach(s => { try { s.stop(); } catch (e) {} }); A.srcs = [];
  A.timers.forEach(clearTimeout); A.timers = [];
  A.playing = null;
  document.querySelectorAll('#p-body [data-gx=play].on').forEach(b => { b.classList.remove('on'); b.textContent = '▶ 听示范'; });
  document.querySelectorAll('#p-body .cur').forEach(x => x.classList.remove('cur'));
}
function stopMetro() { if (A.metro) { clearInterval(A.metro); A.metro = null; } document.querySelectorAll('#p-body [data-gx=metro]').forEach(b => b.classList.remove('on')); }
function startMetro(bpm, beats = 4) {
  stopMetro();
  const ac = kit().audio(), beat = 60 / bpm; let next = ac.currentTime + 0.05, n = 0;
  A.metro = setInterval(() => { while (next < ac.currentTime + 0.2) { kit().click(next, n % beats === 0); next += beat; n++; } }, 50);
}
function stop() { stopSound(); stopMetro(); chgStop(); }

/* ================= exercises ================= */
/* seq: "string.fret[h|p|b|s][:eighths]"; "+" = together; "r" = rest. string 1 = high E.
 * comp: per-chord pattern. B root bass · b alternate bass · C treble pinch · X/x bass+pinch ·
 *       1-6 single string of the chord · D/U strum · M muted chuck · S short chop · - rest */
const ITEMS = [
  // ---- Bossa Nova
  { id: 'bossa1', sec: 'style', group: 'Bossa Nova', title: '① 拇指低音：根音 – 五音', level: '入门', type: 'comp', bpm: 66,
    chords: [{ c: 'Am7', bass: '5.0', alt: '6.0' }, { c: 'D7', bass: '4.0', alt: '5.0' }], pattern: 'B---b---B---b---',
    tip: 'Bossa 的心脏是拇指：每小节第 1、3 拍弹根音和五音，像稳定的心跳。先只练这一步，练到不用想为止。' },
  { id: 'bossa2', sec: 'style', group: 'Bossa Nova', title: '② 加上切分和弦（一个和弦）', level: '入门', type: 'comp', bpm: 66,
    chords: [{ c: 'Am7', bass: '5.0', alt: '6.0' }], pattern: 'X--Cb-C-B-C-bC--',
    tip: '拇指照旧，食中无名三指一起"捏"高音 3 根弦。和弦落在反拍上，跟拇指错开，这就是 Bossa 的摇摆感。先慢到 60，数出声。' },
  { id: 'bossa3', sec: 'style', group: 'Bossa Nova', title: '③ 完整进行：Am7 – D7 – Gmaj7 – Cmaj7', level: '基础', type: 'comp', bpm: 72,
    chords: [{ c: 'Am7', bass: '5.0', alt: '6.0' }, { c: 'D7', bass: '4.0', alt: '5.0' }, { c: 'Gmaj7', bass: '6.3', alt: '4.0' }, { c: 'Cmaj7', bass: '5.3', alt: '6.3' }],
    pattern: 'X--Cb-C-B-C-bC--', tip: '每个和弦两小节。这是 G 大调的 ii–V–I–IV，大量 Bossa 曲子都在这几个和弦里打转。换和弦时拇指不要停。' },
  { id: 'bossa4', sec: 'style', group: 'Bossa Nova', title: '④ 爵士把位 ii–V–I：Dm7 – G7 – Cmaj7', level: '进阶', type: 'comp', bpm: 72,
    chords: [{ c: 'Dm7@j', bass: '5.5', alt: '6.5' }, { c: 'G7@j', bass: '6.3', alt: '5.5' }, { c: 'Cmaj7@j', bass: '5.3', alt: '6.3' }, { c: 'Cmaj7@j', bass: '5.3', alt: '6.3' }],
    pattern: 'X--Cb-C-B-C-bC--', tip: '不用空弦的四音和弦，左手要把不弹的弦轻轻碰住。Dm7 → G7 根音从 5 弦跳到 6 弦，手形整体往下滑。' },
  { id: 'bossa5', sec: 'style', group: 'Bossa Nova', title: '⑤ 小调 Bossa：Am7 – Bm7♭5 – E7 – Am7', level: '进阶', type: 'comp', bpm: 72,
    chords: [{ c: 'Am7@j', bass: '6.5', alt: '5.7' }, { c: 'Bm7b5', bass: '5.2', alt: '6.1' }, { c: 'E7@j', bass: '5.7', alt: '6.7' }, { c: 'Am7@j', bass: '6.5', alt: '5.7' }],
    pattern: 'X--Cb-C-B-C-bC--', tip: '小调 ii–V–i。Bm7♭5 的暗和 E7 的紧张，最后回到 Am7 那一下就是 Bossa 的"忧郁"。' },
  // ---- Blues
  { id: 'shuffle', sec: 'style', group: '布鲁斯', title: 'E 布鲁斯 Shuffle 节奏型', level: '基础', type: 'seq', bpm: 90, swing: true,
    seq: rep('6.0+5.2', 2) + ' ' + rep('6.0+5.4', 2) + ' ' + rep('6.0+5.2', 2) + ' ' + rep('6.0+5.4', 2) + ' ' + rep('5.0+4.2', 2) + ' ' + rep('5.0+4.4', 2) + ' ' + rep('5.0+4.2', 2) + ' ' + rep('5.0+4.4', 2),
    tip: '经典的 5 度 – 6 度交替。右手掌根轻压琴弦根部，节奏要"摇摆"：长–短–长–短。' },
  { id: 'blues12', sec: 'style', group: '布鲁斯', title: '12 小节布鲁斯 · A7 – D7 – E7', level: '基础', type: 'comp', bpm: 88, swing: true,
    chords: ['A7', 'A7', 'A7', 'A7', 'D7', 'D7', 'A7', 'A7', 'E7', 'D7', 'A7', 'E7'].map(c => ({ c })), pattern: 'D-DUD-DU',
    tip: '结构是 I I I I | IV IV I I | V IV I V。会了这 12 小节，就能和任何人即兴布鲁斯。三个和弦全是属七。' },
  { id: 'blues-end', sec: 'style', group: '布鲁斯', title: 'A 布鲁斯收尾乐句', level: '进阶', type: 'seq', bpm: 70, swing: true,
    seq: '1.8 1.5 2.8 2.5 3.7b:2 3.5 4.7 4.5:2 5.7 5.5:2 6.5:4',
    tip: '3 弦 7 品推全音（推到 9 品的音高），先弹 9 品听目标音，再推过去对准。最后的 A 音加一点揉弦。' },
  // ---- Fingerstyle / folk
  { id: 'em-arp', sec: 'style', group: '指弹 · 民谣', title: 'Em 分解和弦', level: '入门', type: 'seq', bpm: 80,
    seq: '6.0 4.2 3.0 2.0 1.0 2.0 3.0 4.2 6.0 4.2 3.0 2.0 1.0:4',
    tip: '拇指弹 6、4 弦，食中无名指负责 3、2、1 弦。让每个音都延续，不要闷掉。' },
  { id: 'arp68', sec: 'style', group: '指弹 · 民谣', title: '6/8 拍分解 · C – Am – F – G', level: '基础', type: 'comp', bpm: 66, beats: 3,
    labels: ['1', '2', '3', '4', '5', '6'],
    chords: [{ c: 'C', bass: '5.3' }, { c: 'Am', bass: '5.0' }, { c: 'F(小)', bass: '4.3' }, { c: 'G', bass: '6.3' }], pattern: 'B32123',
    tip: '一小节 6 个音："咚–哒–哒–哒–哒–哒"，重音在 1 和 4。很多抒情慢歌都是这个律动。' },
  { id: 'travis', sec: 'style', group: '指弹 · 民谣', title: 'Travis 交替低音 · C – G – Am', level: '进阶', type: 'comp', bpm: 72,
    chords: [{ c: 'C', bass: '5.3', alt: '4.2' }, { c: 'G', bass: '6.3', alt: '4.0' }, { c: 'Am', bass: '5.0', alt: '4.2' }, { c: 'C', bass: '5.3', alt: '4.2' }],
    pattern: 'B2b1B2b1', tip: '拇指在两根低音弦之间稳定交替（像节拍器），食指和中指插在反拍上。先只练拇指，再加手指。' },
  // ---- Funk & Reggae
  { id: 'funk1', sec: 'style', group: 'Funk · Reggae', title: 'Funk 16 分闷音扫弦 · E9', level: '进阶', type: 'comp', bpm: 84, unit: 4, short: true,
    labels: ['1', 'e', '&', 'a', '2', 'e', '&', 'a', '3', 'e', '&', 'a', '4', 'e', '&', 'a'],
    chords: [{ c: 'E9@f' }, { c: 'E9@f' }], pattern: 'D-UMM-DMMUD-MUDM',
    tip: '右手像钟摆一样一直 16 分音符上下摆，不停；标 ↓↑ 时左手按实，× 时左手轻搭琴弦闷住。声音要短、脆。' },
  { id: 'reggae', sec: 'style', group: 'Funk · Reggae', title: 'Reggae 反拍切音 · Am – Dm – G – C', level: '基础', type: 'comp', bpm: 76,
    chords: ['Am', 'Dm', 'G', 'C'].map(c => ({ c })), pattern: '--S---S-',
    tip: '只在第 2、4 拍弹高音弦，弹完左手马上松劲把声音切断，"嚓"一下。留白比弹的音更重要。' },
  // ---- Pop strumming
  { id: 'folk', sec: 'style', group: '流行扫弦', title: 'C – Am – F – G 民谣扫弦', level: '入门', type: 'comp', bpm: 80,
    chords: ['C', 'Am', 'F(小)', 'G'].map(c => ({ c })), pattern: 'D-DU-UDU',
    tip: '"下 · 下上 · 上下上"。手腕放松像甩水，上扫只扫高音几根弦。F 先用小横按，熟了再换大横按。' },
  { id: 'cadd9', sec: 'style', group: '流行扫弦', title: 'Cadd9 – G – Em7 – Dsus4 · 现代民谣', level: '基础', type: 'comp', bpm: 84,
    chords: ['Cadd9', 'G', 'Em7', 'Dsus4'].map(c => ({ c })), pattern: 'D-DU-UDU',
    tip: '这四个和弦无名指和小指都按在 2 弦、1 弦 3 品附近，换和弦时它们几乎不动——这就是"锚点"手指。' },
  { id: 'rnb', sec: 'style', group: '流行扫弦', title: 'Cmaj7 – Am7 – Dm7 – G7 · R&B 慢扫', level: '基础', type: 'comp', bpm: 68,
    chords: ['Cmaj7', 'Am7', 'Dm7', 'G7'].map(c => ({ c })), pattern: 'D--U-UDU',
    tip: '1–6–2–5 进行，七和弦让它听起来很"软"。力度轻一点，第一拍扫完留一点空。' },
  { id: 'p4536251', sec: 'style', group: '流行扫弦', title: '4536251（C 调）', level: '基础', type: 'comp', bpm: 76,
    chords: ['F(小)', 'G', 'Em', 'Am', 'Dm', 'G', 'C'].map(c => ({ c })), pattern: 'D-DU-UDU',
    tip: '华语流行最常见的进行：F G Em Am Dm G C。去「乐理 · 调内和弦」看看它为什么好听。' },
  { id: 'canon', sec: 'style', group: '流行扫弦', title: '卡农进行（D 调）', level: '基础', type: 'comp', bpm: 72,
    chords: ['D', 'A', 'Bm', 'F#m', 'G', 'D', 'G', 'A'].map(c => ({ c })), pattern: 'D-D-DUDU',
    tip: 'D – A – Bm – F#m – G – D – G – A，低音一路往下走。Bm、F#m 是横按，可以提前半拍准备。' },
  // ---- Rock
  { id: 'power', sec: 'style', group: '摇滚', title: '强力和弦闷音推进 · E5 – G5 – A5', level: '基础', type: 'seq', bpm: 100, pm: true,
    seq: rep('6.0+5.2+4.2', 4) + ' 6.3+5.5+4.5:2 6.5+5.7+4.7:2 ' + rep('6.0+5.2+4.2', 4) + ' 6.5+5.7+4.7:2 6.3+5.5+4.5:2',
    tip: '全部下拨，掌根闷音（PM）。换和弦时手形不变，整只手平移。' },

  // ---- Technique: right hand / pick
  { id: 't-alt', sec: 'tech', group: '右手 · 拨片', title: '交替拨弦 ① 八分 → 十六分', level: '入门', type: 'seq', bpm: 70, pick: 'alt',
    seq: '2.5 2.5 2.7 2.7 2.8 2.8 2.7 2.7 ' + ['2.5', '2.7', '2.8', '2.7'].map(n => rep(n + ':0.5', 4)).join(' ') + ' 2.5:2',
    tip: '严格"下上下上"，不管换不换音。拨片只露出 2–3 毫米，动作从手腕来，幅度越小越好。先八分音符，稳了再进十六分。' },
  { id: 't-cross', sec: 'tech', group: '右手 · 拨片', title: '跨弦：每弦两音（外拨 / 内拨）', level: '基础', type: 'seq', bpm: 80, pick: 'alt',
    seq: '6.5 6.8 5.5 5.7 4.5 4.7 3.5 3.7 2.5 2.8 1.5 1.8 1.8 1.5 2.8 2.5 3.7 3.5 4.7 4.5 5.7 5.5 6.8 6.5:2',
    tip: '每根弦两个音、交替拨弦，换弦时拨片要"跳"过去：上行是外拨（outside），下行是内拨（inside）。慢速时观察拨片有没有多余的大动作。' },
  { id: 't-skip', sec: 'tech', group: '右手 · 拨片', title: '跳弦：五声音阶隔弦', level: '进阶', type: 'seq', bpm: 70, pick: 'alt',
    seq: '6.5 4.7 5.5 3.5 4.5 2.5 3.7 1.5 1.8 3.7 2.8 4.7 3.5 5.7 4.5 6.8 6.5:2',
    tip: '每次跳过一根弦。难点是右手精准落到目标弦，同时左手要把中间那根弦闷住。' },
  { id: 't-burst', sec: 'tech', group: '右手 · 拨片', title: '速度爆发：4 连音 + 休息', level: '进阶', type: 'seq', bpm: 80, pick: 'alt',
    seq: ['2.5', '2.7', '2.8', '1.5', '1.7', '1.8'].map((n, i, a) => i % 3 === 0 ? `${a[i]}:0.5 ${a[i + 1]}:0.5 ${a[i + 2]}:0.5 ${a[i + 1]}:0.5 ${a[i]}:2` : '').filter(Boolean).join(' ') + ' 1.5:0.5 1.7:0.5 1.8:0.5 1.7:0.5 1.5:0.5 2.8:0.5 2.7:0.5 2.5:0.5 2.5:2',
    tip: '短时间冲一下快速，再放松。比一直匀速硬撑更容易提速，也更不容易僵。' },
  { id: 't-pm', sec: 'tech', group: '右手 · 拨片', title: '闷音 + 重音：A5 八分音符', level: '基础', type: 'seq', bpm: 110, pm: true, pick: 'down',
    seq: rep('5.0+4.2', 8) + ' ' + rep('6.3+5.5', 4) + ' ' + rep('6.5+5.7', 4),
    tip: '全下拨。掌根压在琴桥前一点点：太靠前声音会完全没了，太靠后又不够闷。找到"咚咚"的那个点。' },
  // ---- Technique: left hand
  { id: 'chromatic', sec: 'tech', group: '左手 · 手指', title: '爬格子 1-2-3-4', level: '热身', type: 'seq', bpm: 90, pick: 'alt',
    seq: [6, 5, 4, 3, 2, 1].map(s => `${s}.1 ${s}.2 ${s}.3 ${s}.4`).join(' ') + ':2',
    tip: '一指一品，手指贴近琴弦，按完不要急着抬起。先求干净再提速。' },
  { id: 't-1324', sec: 'tech', group: '左手 · 手指', title: '爬格子变体 1-3-2-4', level: '基础', type: 'seq', bpm: 80, pick: 'alt',
    seq: [6, 5, 4, 3, 2, 1].map(s => `${s}.5 ${s}.7 ${s}.6 ${s}.8`).join(' ') + ':2',
    tip: '打乱顺序后，无名指和中指的独立性会被逼出来。放在 5 品更省力。' },
  { id: 't-spider', sec: 'tech', group: '左手 · 手指', title: '蜘蛛练习（两弦交替）', level: '进阶', type: 'seq', bpm: 70, pick: 'alt',
    seq: [[6, 5], [5, 4], [4, 3], [3, 2], [2, 1]].map(([a, b]) => `${a}.5 ${b}.6 ${a}.7 ${b}.8`).join(' ') + ':2',
    tip: '食指和无名指在一根弦上，中指和小指在另一根弦上，像蜘蛛走路。手指离开琴弦不要超过 1 厘米。' },
  { id: 'hammer-pull', sec: 'tech', group: '左手 · 手指', title: '击弦与勾弦 · 连奏', level: '基础', type: 'seq', bpm: 70,
    seq: '3.5 3.7h 3.5p 4.7 4.5 4.7h 4.5p 3.7 2.5 2.8h 2.5p 3.7 3.5:2 4.7:2',
    tip: '只拨第一个音，后面的音靠左手击弦（h）和勾弦（p）发声，音量要尽量一致。' },
  { id: 't-bend', sec: 'tech', group: '左手 · 手指', title: '推弦音准：先听目标音', level: '进阶', type: 'seq', bpm: 66,
    seq: '3.9:2 3.7b:2 r:2 2.10:2 2.8b:2 r:2 3.9:2 3.7b:2 3.5:2',
    tip: '先弹目标音（3 弦 9 品），再从 7 品推到同样高的音。用无名指推，中指和食指在后面帮忙一起推。' },
  { id: 't-slide', sec: 'tech', group: '左手 · 手指', title: '滑音：在把位之间移动', level: '基础', type: 'seq', bpm: 72,
    seq: '3.5 3.7s:2 2.5 2.8s:2 1.5 1.7s:2 1.8:2 1.7 1.5 2.8 2.5:2',
    tip: '只拨第一个音，手指保持压力滑到目标品。滑音是把五声音阶几个把位连起来的关键。' },
];
const ITEM = Object.fromEntries(ITEMS.map(i => [i.id, i]));

/* ================= scales ================= */
const SCALES = [
  { id: 's-c', title: 'C 大调 · 开放把位', root: 0, shape: { 6: [0, 1, 3], 5: [0, 2, 3], 4: [0, 2, 3], 3: [0, 2], 2: [0, 1, 3], 1: [0, 1, 3] },
    tip: '边弹边唱 do re mi。红色的是根音 C，先找到每个 C 在哪。' },
  { id: 's-g', title: 'G 大调 · 开放把位', root: 7, shape: { 6: [0, 2, 3], 5: [0, 2, 3], 4: [0, 2, 4], 3: [0, 2], 2: [0, 1, 3], 1: [0, 2, 3] },
    tip: 'G 大调只有一个升号 F#：在 6 弦 2 品、4 弦 4 品、1 弦 2 品。' },
  { id: 's-em', title: 'E 小调五声 · 开放把位', root: 4, shape: { 6: [0, 3], 5: [0, 2], 4: [0, 2], 3: [0, 2], 2: [0, 3], 1: [0, 3] },
    tip: '五声音阶只有 5 个音，没有容易弹"错"的音，即兴最先学它。' },
  { id: 's-p1', title: 'A 小调五声 · 把位 1（5 品）', root: 9, shape: { 6: [5, 8], 5: [5, 7], 4: [5, 7], 3: [5, 7], 2: [5, 8], 1: [5, 8] },
    tip: '最常用的"盒子"。食指守 5 品，无名指/小指负责 7、8 品。摇滚和布鲁斯独奏 80% 在这里。' },
  { id: 's-p2', title: 'A 小调五声 · 把位 2（7 品）', root: 9, shape: { 6: [8, 10], 5: [7, 10], 4: [7, 10], 3: [7, 9], 2: [8, 10], 1: [8, 10] },
    tip: '把位 1 的高音一侧就是把位 2 的低音一侧，两个盒子是"咬合"在一起的。' },
  { id: 's-p3', title: 'A 小调五声 · 把位 3（9 品）', root: 9, shape: { 6: [10, 12], 5: [10, 12], 4: [10, 12], 3: [9, 12], 2: [10, 13], 1: [10, 12] }, tip: '注意 3 弦 9 品要用食指往下伸一品。' },
  { id: 's-p4', title: 'A 小调五声 · 把位 4（12 品）', root: 9, shape: { 6: [12, 15], 5: [12, 15], 4: [12, 14], 3: [12, 14], 2: [13, 15], 1: [12, 15] }, tip: '12 品之后和开放把位的形状一样，只是高了八度。' },
  { id: 's-p5', title: 'A 小调五声 · 把位 5（3 品）', root: 9, shape: { 6: [3, 5], 5: [3, 5], 4: [2, 5], 3: [2, 5], 2: [3, 5], 1: [3, 5] }, tip: '这个把位接在把位 1 的下面，5 个把位连起来就铺满了整个指板。' },
  { id: 's-blues', title: 'A 布鲁斯音阶 · 5 品', root: 9, blue: 3, shape: { 6: [5, 8], 5: [5, 6, 7], 4: [5, 7], 3: [5, 7, 8], 2: [5, 8], 1: [5, 8] },
    tip: '五声音阶加一个 ♭5（蓝色的"布鲁斯音"）。这个音别停留，从它滑过去最有味道。' },
  { id: 's-am', title: 'A 自然小调 · 5 品', root: 9, shape: { 6: [5, 7, 8], 5: [5, 7, 8], 4: [5, 7], 3: [4, 5, 7], 2: [5, 6, 8], 1: [5, 7, 8] },
    tip: '比五声音阶多了 B 和 F 两个音，更"有旋律"，也更容易弹出不和谐的音，适合练耳朵。' },
];
const SCALE = Object.fromEntries(SCALES.map(s => [s.id, s]));

/* ================= theory lessons ================= */
const LESSONS = [
  { id: 'l-read', title: '先会看：和弦图和六线谱', html: `
    <p><b>和弦图</b>：竖线是琴弦（左边最粗的 6 弦），横线是品丝，最上面的粗线是琴枕。</p>
    <ul><li>圆点 = 按的位置；横条 = 横按（食指压多根弦）</li><li>○ = 弹空弦；× = 这根弦不弹</li><li>左边的数字 = 从第几品开始画（没有数字就是从 1 品）</li></ul>
    <p><b>六线谱</b>：最上面一行是 <b>1 弦（最细）</b>，数字是品位。</p>
    <ul><li><b>h</b> 击弦、<b>p</b> 勾弦、<b>/</b> 滑音、<b>b</b> 推弦</li><li><b>+</b> 连起来的音同时弹</li><li>上方的 <b>⊓</b> 是下拨，<b>V</b> 是上拨</li></ul>`, ex: [] },
  { id: 'l-iv', title: '音程：一品就是一个半音', html: `
    <p>吉他上相邻两品差 <b>一个半音</b>，隔一品是 <b>一个全音</b>。所有和弦、音阶都用"隔几个半音"来描述。</p>
    <table class="gx-t"><tr><th>音程</th><th>半音</th><th>听感</th></tr>
    <tr><td>小三度 ♭3</td><td>3</td><td>暗、柔</td></tr><tr><td>大三度 3</td><td>4</td><td>亮</td></tr>
    <tr><td>纯四度 4</td><td>5</td><td>悬着</td></tr><tr><td>纯五度 5</td><td>7</td><td>稳、空（强力和弦就是 1 + 5）</td></tr>
    <tr><td>小七度 ♭7</td><td>10</td><td>想解决</td></tr><tr><td>大七度 7</td><td>11</td><td>尖、梦幻</td></tr></table>
    <p class="hint">小知识：吉他相邻两根弦都差纯四度（5 品），只有 3、2 弦之间差大三度（4 品）。所以指型一跨到 2 弦就要"错一品"。</p>`,
    ex: [['iv:0,3', '小三度'], ['iv:0,4', '大三度'], ['iv:0,5', '纯四度'], ['iv:0,7', '纯五度'], ['iv:0,10', '小七度'], ['iv:0,11', '大七度']] },
  { id: 'l-tri', title: '三和弦：大和小只差一个音', html: `
    <p>三和弦 = 根音 1 + 三度 + 五度。<b>三度决定性格</b>：</p>
    <ul><li><b>大三和弦</b> 1 3 5：明亮</li><li><b>小三和弦</b> 1 ♭3 5：柔和</li><li><b>减三和弦</b> 1 ♭3 ♭5：紧张</li><li><b>增三和弦</b> 1 3 ♯5：悬空</li></ul>
    <p>在吉他上，把三度音降一品就从大变小：A → Am 是 2 弦从 2 品挪到 1 品；E → Em 是松开 3 弦；D → Dm 是 1 弦从 2 品挪到 1 品。</p>`,
    ex: [['cmp:A,Am', 'A → Am'], ['cmp:E,Em', 'E → Em'], ['cmp:D,Dm', 'D → Dm'], ['chord:Bdim', '减三 Bdim'], ['chord:Caug', '增三 Caug']] },
  { id: 'l-7', title: '七和弦：再叠一层', html: `
    <p>在三和弦上再加一个七度音，就有了最常用的几种七和弦。名字容易混，记住这张表：</p>
    <table class="gx-t"><tr><th>写法</th><th>组成</th><th>怎么来</th></tr>
    <tr><td><b>Cmaj7</b> / CM7 / C△7</td><td>1 3 5 7</td><td>大三 + 大七度</td></tr>
    <tr><td><b>C7</b></td><td>1 3 5 ♭7</td><td>大三 + 小七度（属七）</td></tr>
    <tr><td><b>Cm7</b> / C-7</td><td>1 ♭3 5 ♭7</td><td>小三 + 小七度</td></tr>
    <tr><td><b>Cm7♭5</b> / Cø</td><td>1 ♭3 ♭5 ♭7</td><td>减三 + 小七度（半减）</td></tr>
    <tr><td><b>Cdim7</b> / C°7</td><td>1 ♭3 ♭5 𝄫7</td><td>减三 + 减七度</td></tr></table>
    <p class="hint">最容易搞错的一点：只写 "7" 指的是 <b>属七（♭7）</b>，不是大七。大七一定会写 maj7、M7 或 △7。</p>`,
    ex: [['cmp:C,Cmaj7', 'C → Cmaj7'], ['cmp:C,C7', 'C → C7'], ['cmp:Am,Am7', 'Am → Am7'], ['chord:Bm7b5', 'Bm7♭5'], ['chord:Cdim7', 'Cdim7']] },
  { id: 'l-sus', title: '挂留和弦：把三度"挂"起来', html: `
    <p>sus = suspended（悬挂）。去掉决定大小的三度音，换成别的音：</p>
    <ul><li><b>sus2</b>：三度换成 2 度（1 2 5），空灵</li><li><b>sus4</b>：三度换成 4 度（1 4 5），像话没说完，耳朵会期待它落回大三和弦</li>
    <li><b>7sus4</b>（常叫"挂七""七挂四"）：sus4 再加 ♭7（1 4 5 ♭7）。属七的柔和版，常先弹它再落到属七</li></ul>
    <p>因为没有三度，sus 和弦"不大也不小"，在大调、小调里都能用，是给简单和弦"加花"最快的办法。</p>`,
    ex: [['chords:D,Dsus4,D,Dsus2,D', 'D 加花'], ['chords:A,Asus4,A,Asus2,A', 'A 加花'], ['chords:A7sus4,A7,D', 'A7sus4 → A7 → D'], ['chords:E7sus4,E7,Am', 'E7sus4 → E7 → Am']] },
  { id: 'l-ext', title: '九、十一、十三：继续往上叠', html: `
    <p>七和弦之后继续按三度往上叠，就是 9、11、13。它们其实就是 2、4、6，只是<b>高了一个八度</b>：</p>
    <ul><li><b>add9</b>：三和弦 + 9，没有七度（Cadd9 = C E G D）</li>
    <li><b>9</b>：七和弦 + 9（C9 = C E G B♭ D；maj9、m9 同理）</li>
    <li><b>11</b>：大三度和 11 度只差半音会打架，所以大调的 "11 和弦" 实际常弹成 <b>9sus4</b>；小调的 <b>m11</b> 没这个问题，非常好听（你说的"挂 11"多半就是这一类）</li>
    <li><b>13</b>：属七 + 13，吉他上一般只弹 1 3 ♭7 13</li></ul>
    <p>吉他只有 6 根弦、4 根手指，扩展和弦会优先保留 <b>三度、七度（决定性质）+ 那个扩展音（决定颜色）</b>，根音和五度经常被省掉。</p>`,
    ex: [['cmp:C,Cadd9', 'C → Cadd9'], ['cmp:Am7,Am11', 'Am7 → Am11'], ['chord:Em11', 'Em11（全空弦）'], ['cmp:E7,E9', 'E7 → E9'], ['chord:G13', 'G13'], ['chord:Fmaj7#11', 'Fmaj7♯11']] },
  { id: 'l-deg', title: '调内和弦与级数', html: `
    <p>大调音阶 1 2 3 4 5 6 7 上每个音叠三和弦，就得到这个调的 7 个"自家和弦"。用罗马数字记，换调时只要整体平移。点表格可以听：</p>
    <table class="gx-t gx-deg"><tr><th></th><th>I</th><th>ii</th><th>iii</th><th>IV</th><th>V</th><th>vi</th><th>vii°</th></tr>
    <tr><td>C 调</td>${['C', 'Dm', 'Em', 'F', 'G', 'Am', 'Bdim'].map(c => `<td><button class="op" data-gx="ex" data-arg="chord:${c}">${c}</button></td>`).join('')}</tr>
    <tr><td>七和弦</td>${['Cmaj7', 'Dm7', 'Em7', 'Fmaj7', 'G7', 'Am7', 'Bm7b5'].map(c => `<td><button class="op" data-gx="ex" data-arg="chord:${c}">${CH[c].name.replace('b5', '♭5')}</button></td>`).join('')}</tr>
    <tr><td>G 调</td>${['G', 'Am', 'Bm', 'C', 'D', 'Em', 'F#dim'].map(c => `<td><button class="op" data-gx="ex" data-arg="chord:${c}">${c}</button></td>`).join('')}</tr></table>
    <p>规律：<b>I、IV、V 是大三和弦，ii、iii、vi 是小三和弦，vii 是减三和弦</b>。七和弦版本里只有 V 是属七。</p>
    <p>所以"4536251"其实是级数：C 调就是 F G Em Am Dm G C。知道级数，任何调的歌都能自己推出和弦。</p>`,
    ex: [['chords:F,G,Em,Am,Dm,G,C', '4536251（C 调）'], ['chords:Cmaj7,Am7,Dm7,G7', '1-6-2-5 七和弦']] },
  { id: 'l-prog', title: '常见和弦进行', html: `
    <p>流行音乐里反复出现的就那么几种进行。认出它们，学新歌时就只需要记"是哪种套路"：</p>
    <ul><li><b>I–V–vi–IV</b>：C G Am F —— 无数流行歌</li><li><b>vi–IV–I–V</b>：Am F C G —— 同一组和弦换个起点，更忧伤</li>
    <li><b>I–vi–IV–V</b>：C Am F G —— 50 年代经典</li><li><b>ii–V–I</b>：Dm7 G7 Cmaj7 —— 爵士最核心的进行，Bossa 里到处都是</li>
    <li><b>小调 ii–V–i</b>：Bm7♭5 E7 Am —— 小调版本</li><li><b>12 小节布鲁斯</b>：A7 ×4 · D7 ×2 · A7 ×2 · E7 D7 A7 E7</li></ul>`,
    ex: [['chords:C,G,Am,F', 'I–V–vi–IV'], ['chords:Am,F,C,G', 'vi–IV–I–V'], ['chords:C,Am,F,G', 'I–vi–IV–V'], ['chords:Dm7,G7,Cmaj7', 'ii–V–I'], ['chords:Bm7b5,E7,Am', '小调 ii–V–i']] },
];
const LESSON = Object.fromEntries(LESSONS.map(l => [l.id, l]));

/* ================= state ================= */
const SECS = [['chords', '和弦'], ['theory', '乐理'], ['style', '风格'], ['tech', '拨片技巧'], ['scale', '音阶 · 指板']];
const G = {
  sec: 'chords', sel: { chords: 'g:basic', theory: 'l-read', style: 'bossa1', tech: 't-alt', scale: 's-p1' },
  chord: null, bpm: {}, label: 'deg', loop: false,
  quiz: { mode: 'see', level: 1, q: null, picked: null, right: 0, total: 0 },
  chg: { a: 'C', b: 'Am', left: 0, timer: null, done: false },
  ng: { s: 1, f: 0, picked: null, right: 0, total: 0, streak: 0, nat: true, max: 5 },
};
try { Object.assign(G, JSON.parse(localStorage.getItem('ld-guitar') || '{}'), { quiz: G.quiz, chg: G.chg, ng: G.ng }); } catch (e) {}
const save = () => { try { localStorage.setItem('ld-guitar', JSON.stringify({ sec: G.sec, sel: G.sel, bpm: G.bpm, label: G.label })); } catch (e) {} };

function listFor(sec) {
  if (sec === 'chords') return [...GROUP_LIST.map(g => ({ id: 'g:' + g.id, title: g.title, small: `${g.ids.length} 个和弦`, group: '和弦图鉴' })),
    { id: 'changes', title: '1 分钟换和弦', small: '换和弦速度训练', group: '练习' }, { id: 'quiz', title: '认和弦小测', small: '看图认和弦 · 听音辨性质', group: '练习' }];
  if (sec === 'theory') return LESSONS.map((l, i) => ({ id: l.id, title: `${i + 1}. ${l.title}` }));
  if (sec === 'scale') return [...SCALES.map(s => ({ id: s.id, title: s.title, group: '音阶' })), { id: 'notegame', title: '指板找音', small: '看位置说音名', group: '指板' }];
  return ITEMS.filter(i => i.sec === sec).map(i => ({ id: i.id, title: i.title, small: `${i.level} · ${i.bpm} BPM`, group: i.group }));
}

/* ================= render ================= */
let host = null;
function render(el) {
  host = el || host;
  const list = listFor(G.sec);
  if (!list.some(x => x.id === G.sel[G.sec])) G.sel[G.sec] = list[0].id;
  let lastGroup = null;
  host.innerHTML = `<div class="gx-secs">${SECS.map(([k, n]) => `<button class="chip ${k === G.sec ? 'on' : ''}" data-gx="sec" data-arg="${k}">${n}</button>`).join('')}</div>
    <div class="g-wrap"><div class="g-list">${list.map(x => {
      const h = x.group && x.group !== lastGroup ? `<div class="g-grp">${esc(x.group)}</div>` : ''; lastGroup = x.group || lastGroup;
      return h + `<button class="g-item ${x.id === G.sel[G.sec] ? 'on' : ''}" data-gx="sel" data-arg="${x.id}"><span>${esc(x.title)}</span>${x.small ? `<small>${esc(x.small)}</small>` : ''}</button>`;
    }).join('')}</div><div class="g-main" id="gx-main"></div></div>`;
  renderMain();
}
function renderMain() {
  const id = G.sel[G.sec], m = $('#gx-main');
  if (!m) return;
  if (id.startsWith('g:')) return renderGroup(m, id.slice(2));
  if (id === 'changes') return renderChanges(m);
  if (id === 'quiz') return renderQuiz(m);
  if (id === 'notegame') return renderNoteGame(m);
  if (LESSON[id]) return renderLesson(m, LESSON[id]);
  if (SCALE[id]) return renderScale(m, SCALE[id]);
  if (ITEM[id]) return renderItem(m, ITEM[id]);
}
const bpmOf = item => G.bpm[item.id] || item.bpm;
function controls(item, extra = '') {
  return `<div class="g-ctrl">
    <label>速度 <input type="range" min="40" max="180" value="${bpmOf(item)}" data-gx-bpm="${item.id}"> <b id="gx-bpm-v">${bpmOf(item)}</b></label>
    <button class="btn" data-gx="play">▶ 听示范</button>
    <button class="btn ghost ${G.loop ? 'on' : ''}" data-gx="loop" title="循环播放，跟着一起弹">🔁 循环</button>
    <button class="btn ghost" data-gx="metro">🥁 节拍器</button>${extra}
    <button class="btn ghost" data-gx="done">✓ 练过了</button></div>`;
}

/* ---- chord library ---- */
function chordDetail(ch) {
  const q = Q[ch.q], base = ['maj', 'min'].includes(ch.q) ? null
    : Object.values(CH).find(c => c.root === ch.root && c.q === (q.iv.includes(3) ? 'min' : 'maj') && ['basic', 'barre'].includes(c.group));
  return `<div class="gc-detail">${diagram(ch.v, 'big')}
    <div class="gc-info"><h3>${esc(ch.name)} <small>${esc(q.zh)}</small></h3>
      <div class="gc-f">公式 <b>${esc(q.f)}</b></div>
      <div class="gc-tones">${tones(ch).map(t => `<span><b>${esc(t.n)}</b><small>${esc(t.d)}</small></span>`).join('')}</div>
      <p>${esc(q.feel)}</p>${ch.tip ? `<p class="g-tip">💡 ${esc(ch.tip)}</p>` : ''}
      <div class="g-ctrl"><button class="btn" data-gx="ex" data-arg="chord:${ch.id}">▶ 扫一下</button><button class="btn ghost" data-gx="ex" data-arg="arp:${ch.id}">分解</button>
      ${base ? `<button class="btn ghost" data-gx="ex" data-arg="cmp:${base.id},${ch.id}">和 ${esc(base.name)} 对比</button>` : ''}
      <button class="btn ghost" data-gx="drill" data-arg="${ch.id}">⇄ 拿它练换和弦</button></div></div></div>`;
}
function renderGroup(m, gid) {
  const g = GROUP_LIST.find(x => x.id === gid);
  if (!G.chord || CH[G.chord].group !== gid) G.chord = g.ids[0];
  m.innerHTML = `<p class="gx-intro">${esc(g.intro)}</p>${chordDetail(CH[G.chord])}
    <div class="gc-grid">${g.ids.map(id => `<button class="gc ${id === G.chord ? 'on' : ''}" data-gx="chord" data-arg="${id}">${diagram(CH[id].v)}<b>${esc(CH[id].name)}</b></button>`).join('')}</div>`;
}

/* ---- 1-minute changes ---- */
const PAIRS = [['C', 'Am'], ['G', 'Em'], ['C', 'G'], ['G', 'D'], ['Am', 'Dm'], ['Em', 'Am'], ['D', 'A'], ['C', 'F(小)'], ['Cmaj7', 'Fmaj7'], ['Am7', 'D7'], ['Dm7', 'G7'], ['Dsus4', 'D'], ['E7', 'Am'], ['C', 'F'], ['F', 'Bb'], ['Bm', 'G']];
const chgKey = (a, b) => [a, b].sort().join('|');
const chgData = () => { try { return JSON.parse(localStorage.getItem('ld-gchg') || '{}'); } catch (e) { return {}; } };
function chgStop() { if (G.chg.timer) { clearInterval(G.chg.timer); G.chg.timer = null; } }
function renderChanges(m) {
  const c = G.chg, data = chgData(), cur = data[chgKey(c.a, c.b)], opts = sel => Object.values(CH).map(ch => `<option value="${ch.id}" ${ch.id === sel ? 'selected' : ''}>${esc(ch.name)}${ch.id.includes('@') ? '（高把位）' : ''}</option>`).join('');
  m.innerHTML = `<h3>1 分钟换和弦</h3>
    <p class="gx-intro">经典练法：60 秒内在两个和弦之间来回换，每次只扫一下，数一共换成功几次。每天练一组，比漫无目的地弹歌进步快得多。目标：每组 60 次以上。</p>
    <div class="p-chips">${PAIRS.map(([a, b]) => { const r = data[chgKey(a, b)]; return `<button class="chip ${c.a === a && c.b === b ? 'on' : ''}" data-gx="pair" data-arg="${a}|${b}">${esc(CH[a].name)} ⇄ ${esc(CH[b].name)}${r ? ` · ${r.best}` : ''}</button>`; }).join('')}</div>
    <div class="chg">
      <div class="chg-c"><select data-gx-sel="a">${opts(c.a)}</select>${diagram(CH[c.a].v, 'big')}</div>
      <div class="chg-mid">${c.timer ? `<div class="t-big">${c.left}</div><p class="hint">换！换！换！</p><button class="btn ghost" data-gx="chg-stop">停止</button>`
        : c.done ? `<p>换了几次？</p><input type="number" min="0" max="200" id="chg-n" class="chg-n" placeholder="次数"><button class="btn" data-gx="chg-save">记下</button>`
        : `<button class="btn big" data-gx="chg-go">开始 60 秒</button><p class="hint">${cur ? `最好成绩 <b>${cur.best}</b> 次 · 上次 ${cur.history.at(-1).n} 次` : '还没练过这一组'}</p>`}</div>
      <div class="chg-c"><select data-gx-sel="b">${opts(c.b)}</select>${diagram(CH[c.b].v, 'big')}</div>
    </div>
    ${Object.keys(data).length ? `<details class="more" open><summary>练习记录</summary><div class="chg-hist">${Object.entries(data).sort((x, y) => y[1].history.at(-1).d.localeCompare(x[1].history.at(-1).d)).map(([k, r]) => `<div><span>${k.split('|').map(x => CH[x] ? CH[x].name : x).join(' ⇄ ')}</span><span class="spark">${r.history.slice(-8).map(h => `<i style="height:${Math.min(100, h.n / 80 * 100)}%" title="${h.d}：${h.n} 次"></i>`).join('')}</span><b>${r.best}</b></div>`).join('')}</div></details>` : ''}`;
  if (c.done) setTimeout(() => $('#chg-n')?.focus(), 50);
}
function chgGo() {
  const c = G.chg; c.left = 60; c.done = false; stopSound();
  const ac = kit().audio(); kit().click(ac.currentTime + 0.02, true);
  c.timer = setInterval(() => {
    c.left--;
    if (c.left <= 3 && c.left > 0) kit().click(kit().audio().currentTime + 0.01, false);
    if (c.left <= 0) { chgStop(); c.done = true; kit().chime(); }
    renderMain();
  }, 1000);
  renderMain();
}

/* ---- quiz ---- */
const QUIZ_SEE = { 1: ['basic', 'barre'], 2: ['basic', 'seventh', 'm7maj7', 'sus', 'barre'], 3: GROUP_LIST.map(g => g.id) };
const QUIZ_HEAR = { 1: ['maj', 'min'], 2: ['maj', 'min', 'dom7', 'maj7', 'm7'], 3: ['maj', 'min', 'dom7', 'maj7', 'm7', 'sus2', 'sus4', '7sus4', 'dim', 'aug'] };
const pick = a => a[Math.floor(Math.random() * a.length)];
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function newQuiz() {
  const z = G.quiz; z.picked = null;
  if (z.mode === 'see') {
    const pool = Object.values(CH).filter(c => QUIZ_SEE[z.level].includes(c.group) && !c.id.includes('@'));
    const ans = pick(pool), names = new Set([ans.name]);
    while (names.size < 4) names.add(pick(pool).name);
    z.q = { ans: ans.name, chord: ans.id, opts: shuffle([...names]) };
  } else {
    const qs = QUIZ_HEAR[z.level], ans = pick(qs);
    z.q = { ans, root: 48 + Math.floor(Math.random() * 8), opts: qs };
    playQuality(ans, z.q.root);
  }
}
function playQuality(q, root) {
  stopSound();
  const t = kit().audio().currentTime + 0.05, iv = Q[q].iv.map(x => (x > 14 ? x - 12 : x));
  iv.forEach((x, k) => note(root + x, t + k * 0.22, 0.3));
  iv.forEach((x, k) => note(root + x, t + iv.length * 0.22 + 0.25 + k * 0.012, 0.22));
}
function renderQuiz(m) {
  const z = G.quiz;
  if (!z.q) newQuiz();
  const q = z.q, done = z.picked !== null, label = o => (z.mode === 'see' ? o : Q[o].short);
  m.innerHTML = `<h3>认和弦小测</h3>
    <div class="p-chips"><button class="chip ${z.mode === 'see' ? 'on' : ''}" data-gx="qmode" data-arg="see">看图认和弦</button><button class="chip ${z.mode === 'hear' ? 'on' : ''}" data-gx="qmode" data-arg="hear">听音辨性质</button>
      <span class="spacer"></span>${[1, 2, 3].map(l => `<button class="chip ${z.level === l ? 'on' : ''}" data-gx="qlevel" data-arg="${l}">${['', '初级', '中级', '高级'][l]}</button>`).join('')}</div>
    <div class="qz">
      ${z.mode === 'see' ? diagram(CH[q.chord].v, 'big') : `<button class="btn big" data-gx="qreplay">🔊 再听一遍</button><p class="hint">先分解、再一起响。${z.level === 1 ? '听它亮还是暗。' : '注意最上面那个音带来的颜色。'}</p>`}
      <div class="qz-opts">${q.opts.map(o => `<button class="qz-o ${done ? (o === q.ans ? 'ok' : o === z.picked ? 'bad' : '') : ''}" data-gx="qpick" data-arg="${esc(o)}" ${done ? 'disabled' : ''}>${esc(label(o))}</button>`).join('')}</div>
      ${done ? `<p class="qz-fb">${z.picked === q.ans ? '✓ 对了' : `✗ 是 <b>${esc(label(q.ans))}</b>`}${z.mode === 'see' ? ` · ${esc(Q[CH[q.chord].q].zh)} ${esc(Q[CH[q.chord].q].f)}` : ` · ${esc(Q[q.ans].f)}`}</p><button class="btn" data-gx="qnext">下一题 →</button>` : ''}
      <p class="hint">本轮 ${z.right} / ${z.total}</p></div>`;
}

/* ---- lessons ---- */
function renderLesson(m, l) {
  m.innerHTML = `<h3>${esc(l.title)}</h3><div class="gx-lesson">${l.html}</div>
    ${l.ex.length ? `<div class="gx-ex"><b>听一听</b>${l.ex.map(([spec, lab]) => `<button class="chip" data-gx="ex" data-arg="${esc(spec)}">▶ ${esc(lab)}</button>`).join('')}</div>` : ''}`;
}

/* ---- scales ---- */
function scaleNotes(sc) {
  const out = [];
  for (const s of [6, 5, 4, 3, 2, 1]) for (const f of sc.shape[s]) out.push({ s, f, midi: OPEN[s] + f });
  out.sort((a, b) => a.midi - b.midi);
  return out.filter((n, i) => i === 0 || n.midi !== out[i - 1].midi);
}
function renderScale(m, sc) {
  const all = [6, 5, 4, 3, 2, 1].flatMap(s => sc.shape[s]), lo = Math.min(...all), hi = Math.max(...all);
  const a = lo <= 1 ? 0 : lo - 1, b = Math.max(hi + 1, a + 5);
  const names = [0, 5, 10, 3].includes(sc.root) ? FLAT : SHARP;
  const dots = [6, 5, 4, 3, 2, 1].flatMap(s => sc.shape[s].map(f => {
    const pc = (OPEN[s] + f) % 12, d = (pc - sc.root + 12) % 12;
    return { s, f, label: G.label === 'deg' ? DEG[d] : names[pc], cls: d === 0 ? 'root' : sc.blue && d === 6 ? 'blue' : '' };
  }));
  m.innerHTML = `<h3>${esc(sc.title)}</h3>${board(dots, a, b)}
    <div class="p-chips"><button class="chip ${G.label === 'deg' ? 'on' : ''}" data-gx="label" data-arg="deg">显示级数</button><button class="chip ${G.label === 'note' ? 'on' : ''}" data-gx="label" data-arg="note">显示音名</button></div>
    <p class="g-tip">💡 ${esc(sc.tip)}</p>${controls({ id: sc.id, bpm: 80 })}
    <p class="hint">示范是上行再下行的八分音符。先看着图弹，再试着闭眼弹。</p>`;
}

/* ---- fretboard note game ---- */
function newNote() {
  const z = G.ng; z.picked = null;
  for (let i = 0; i < 50; i++) {
    z.s = 1 + Math.floor(Math.random() * 6); z.f = Math.floor(Math.random() * (z.max + 1));
    if (!z.nat || !SHARP[(OPEN[z.s] + z.f) % 12].includes('#')) break;
  }
  stopSound(); note(OPEN[z.s] + z.f, kit().audio().currentTime + 0.05, 0.35);
}
function renderNoteGame(m) {
  const z = G.ng, pc = (OPEN[z.s] + z.f) % 12, done = z.picked !== null;
  const opts = z.nat ? ['C', 'D', 'E', 'F', 'G', 'A', 'B'] : SHARP;
  const lab = n => (n.includes('#') ? `${n}/${FLAT[SHARP.indexOf(n)]}` : n);
  m.innerHTML = `<h3>指板找音</h3>
    <div class="p-chips"><button class="chip ${z.max === 5 ? 'on' : ''}" data-gx="ngmax" data-arg="5">0–5 品</button><button class="chip ${z.max === 12 ? 'on' : ''}" data-gx="ngmax" data-arg="12">0–12 品</button>
      <button class="chip ${z.nat ? 'on' : ''}" data-gx="ngnat">只考自然音</button></div>
    ${board([{ s: z.s, f: z.f, label: done ? SHARP[pc] : '?', cls: done ? (z.picked === SHARP[pc] ? 'root ok' : 'root') : 'root' }], 0, z.max === 5 ? 5 : 12)}
    <p class="hint">${z.s} 弦 · ${z.f === 0 ? '空弦' : z.f + ' 品'}　这是什么音？</p>
    <div class="qz-opts ng">${opts.map(n => `<button class="qz-o ${done ? (n === SHARP[pc] ? 'ok' : n === z.picked ? 'bad' : '') : ''}" data-gx="ngpick" data-arg="${n}" ${done ? 'disabled' : ''}>${lab(n)}</button>`).join('')}</div>
    ${done && z.picked !== SHARP[pc] ? '<button class="btn" data-gx="ngnext">下一个 →</button>' : ''}
    <p class="hint">对了 ${z.right} / ${z.total} · 连对 ${z.streak}。窍门：先记住 5 弦和 6 弦上的音，再用八度关系（隔两根弦、往上两品）推出其他弦。</p>`;
}

/* ---- exercises (tab / comp) ---- */
function parseSeq(seq) {
  return seq.trim().split(/\s+/).map(tok => {
    const [n, dur] = tok.split(':');
    if (n === 'r') return { dur: Number(dur || 1), notes: [] };
    return { dur: Number(dur || 1), notes: n.split('+').map(x => { const m = x.match(/^(\d)\.(\d+)([hpbs]?)$/); return { s: +m[1], f: +m[2], t: m[3] }; }) };
  });
}
function renderTab(item) {
  const events = parseSeq(item.seq), names = ['e', 'B', 'G', 'D', 'A', 'E'], lines = names.map(n => n + '|');
  let pickLine = '  ', dir = 0;
  for (const ev of events) {
    const cells = {};
    for (const n of ev.notes) cells[n.s] = n.t === 'b' ? n.f + 'b' : n.t === 's' ? '/' + n.f : n.t ? n.t + n.f : String(n.f);
    const len = Math.max(1, ...Object.values(cells).map(x => x.length)), w = len + 1 + Math.max(0, Math.round((ev.dur - 1) * 2));
    for (let s = 1; s <= 6; s++) lines[s - 1] += (cells[s] || '').padEnd(w, '-') + '-';
    const sym = !ev.notes.length || ev.notes[0].t === 'h' || ev.notes[0].t === 'p' || ev.notes[0].t === 's' ? ' ' : item.pick === 'down' ? '⊓' : (dir++ % 2 ? 'V' : '⊓');
    pickLine += sym.padEnd(w + 1, ' ');
  }
  return `<pre class="g-tab">${item.pick ? esc(pickLine) + '\n' : ''}${lines.map(l => esc(l + '|')).join('\n')}</pre>`;
}
function compInfo(item) {
  return item.chords.map(c => {
    const ch = CH[c.c], f = frets(ch.v), played = [6, 5, 4, 3, 2, 1].filter(s => f[6 - s] !== null);
    const pos = p => { const [s, fr] = p.split('.').map(Number); return { s, f: fr }; };
    const bass = c.bass ? pos(c.bass) : { s: played[0], f: f[6 - played[0]] };
    const altS = played.find(s => s < bass.s);
    const alt = c.alt ? pos(c.alt) : { s: altS, f: f[6 - altS] };
    const top = played.filter(s => s <= 4 && s !== bass.s && s !== alt.s).slice(-3);
    return { ch, f, bass, alt, top };
  });
}
function renderComp(item) {
  const pat = [...item.pattern], unit = item.unit || 2;
  const labels = item.labels || pat.map((_, i) => (i % unit === 0 ? String(Math.floor(i / unit) % 4 + 1) : unit === 2 ? '&' : ['', 'e', '&', 'a'][i % 4]));
  const top = { C: '●', X: '●', x: '●', D: '↓', U: '↑', M: '×', S: '♪' }, low = { B: '●', X: '●', b: '○', x: '○' };
  const hasLow = pat.some(x => low[x]), hasTop = pat.some(x => top[x] || /\d/.test(x));
  const uniq = [...new Set(item.chords.map(c => c.c))];
  const cell = (s, i) => `<span class="${i % unit === 0 ? 'beat' : ''}">${s || ''}</span>`;
  return `<div class="gx-chords">${uniq.map(id => `<div class="gc sm" data-cid="${id}">${diagram(CH[id].v)}<b>${esc(CH[id].name)}</b></div>`).join('')}</div>
    <div class="gx-seqline">${item.chords.map((c, i) => `<span data-ci="${i}">${esc(CH[c.c].name)}</span>`).join('')}</div>
    <div class="cg" style="grid-template-columns:44px repeat(${pat.length},minmax(0,1fr))">
      <span class="cg-l"></span>${labels.map((l, i) => cell(l, i)).join('')}
      ${hasTop ? `<span class="cg-l">${pat.some(x => 'DUM'.includes(x)) ? '扫弦' : '和弦'}</span>${pat.map((x, i) => cell(top[x] || (/\d/.test(x) ? x + '弦' : ''), i)).join('')}` : ''}
      ${hasLow ? `<span class="cg-l">低音</span>${pat.map((x, i) => cell(low[x], i)).join('')}` : ''}
    </div>
    <p class="hint">每个和弦 ${pat.length / unit / 4 >= 2 ? '两小节' : '一小节'}。${hasLow ? '● 根音 ○ 另一个低音（拇指）。' : ''}${pat.includes('M') ? '× 闷音。' : ''}${pat.includes('S') ? '♪ 短促切音。' : ''}</p>`;
}
function renderItem(m, item) {
  m.innerHTML = `<h3>${esc(item.title)}</h3><div class="gx-meta">${esc(item.group)} · ${esc(item.level)}${item.swing ? ' · 摇摆节奏' : ''}</div>
    ${item.type === 'comp' ? renderComp(item) : renderTab(item)}
    <p class="g-tip">💡 ${esc(item.tip)}</p>${controls(item)}
    <p class="hint">先用 60–70% 的速度弹准，再每次加 5 BPM。开「循环」跟着示范一起弹，练 3–5 分钟就够。</p>`;
}

/* ================= playback ================= */
function schedule(id, bpm, t0) {
  const beat = 60 / bpm;
  if (ITEM[id]) {
    const item = ITEM[id];
    if (item.type === 'seq') {
      let pos = 0;
      for (const ev of parseSeq(item.seq)) {
        const t = t0 + (item.swing && Number.isInteger(pos) && pos % 2 ? (pos - 1) / 2 * beat + beat * 2 / 3 : pos * beat / 2);
        for (const n of ev.notes) note(OPEN[n.s] + n.f + (n.t === 'b' ? 2 : 0), t, ev.notes.length > 1 ? 0.24 : 0.36, item.pm ? 0.16 : 0);
        pos += ev.dur;
      }
      return pos * beat / 2;
    }
    const unit = item.unit || 2, step = beat / unit, pat = [...item.pattern];
    let t = t0;
    compInfo(item).forEach((c, ci) => {
      A.timers.push(setTimeout(() => {
        document.querySelectorAll('#gx-main .cur').forEach(x => x.classList.remove('cur'));
        document.querySelector(`#gx-main [data-ci="${ci}"]`)?.classList.add('cur');
        document.querySelector(`#gx-main [data-cid="${CSS.escape(c.ch.id)}"]`)?.classList.add('cur');
      }, Math.max(0, (t - kit().audio().currentTime) * 1000)));
      pat.forEach((x, i) => {
        const tt = t + (item.swing && unit === 2 && i % 2 ? (i - 1) * step + beat * 2 / 3 : i * step);
        const B = () => note(OPEN[c.bass.s] + c.bass.f, tt, 0.34), b = () => note(OPEN[c.alt.s] + c.alt.f, tt, 0.3);
        const C = () => c.top.forEach((s, k) => note(OPEN[s] + c.f[6 - s], tt + k * 0.004, 0.2));
        if (x === 'B') B(); else if (x === 'b') b(); else if (x === 'C') C();
        else if (x === 'X') { B(); C(); } else if (x === 'x') { b(); C(); }
        else if (x === 'D') strum(c.ch.v, tt, 'D', 0.2, item.short ? 0.14 : 0);
        else if (x === 'U') strum(c.ch.v, tt, 'U', 0.15, item.short ? 0.12 : 0);
        else if (x === 'M') mute(tt);
        else if (x === 'S') strum(c.ch.v, tt, 'U', 0.2, 0.11, [4, 3, 2, 1]);
        else if (/\d/.test(x) && c.f[6 - +x] !== null) note(OPEN[+x] + c.f[6 - +x], tt, 0.26);
      });
      t += pat.length * step;
    });
    return t - t0;
  }
  if (SCALE[id]) {
    const ns = scaleNotes(SCALE[id]), seq = [...ns, ...ns.slice(0, -1).reverse()];
    seq.forEach((n, i) => note(n.midi, t0 + i * beat / 2, 0.34));
    return seq.length * beat / 2 + beat;
  }
  return 0;
}
function play(btn) {
  const id = G.sel[G.sec];
  if (A.playing) return stopSound();
  const bpm = G.bpm[id] || (ITEM[id] ? ITEM[id].bpm : 80);
  const run = t0 => {
    const len = schedule(id, bpm, t0);
    A.timers.push(setTimeout(() => {
      if (A.playing !== id) return;
      if (G.loop) { A.srcs = A.srcs.slice(-40); run(t0 + len); }
      else stopSound();
    }, Math.max(200, (t0 + len - kit().audio().currentTime - 0.25) * 1000)));
  };
  A.playing = id; btn.classList.add('on'); btn.textContent = '■ 停止';
  run(kit().audio().currentTime + 0.12);
}
function playEx(spec) {
  stopSound();
  const [kind, rest] = spec.split(':'), t = kit().audio().currentTime + 0.05;
  if (kind === 'chord') return strum(CH[rest].v, t, 'D', 0.24);
  if (kind === 'arp') return arp(CH[rest].v, t);
  if (kind === 'iv') { const [a, b] = rest.split(',').map(Number); note(60 + a, t, 0.35); note(60 + b, t + 0.5, 0.35); note(60 + a, t + 1.1, 0.28); note(60 + b, t + 1.1, 0.28); return; }
  const ids = rest.split(','), gap = kind === 'cmp' ? 1.6 : 1.3;
  ids.forEach((id, i) => {
    strum(CH[id].v, t + i * gap, 'D', 0.22);
    if (kind !== 'cmp') strum(CH[id].v, t + i * gap + gap / 2, 'U', 0.14);
  });
}

/* ================= events ================= */
function onClick(e) {
  const t = e.target.closest('[data-gx]');
  if (!t || !t.closest('#p-body')) return;
  const a = t.dataset.gx, arg = t.dataset.arg;
  if (a === 'sec') { stop(); G.sec = arg; save(); return render(); }
  if (a === 'sel') { stop(); G.sel[G.sec] = arg; save(); document.querySelectorAll('#p-body .g-item').forEach(b => b.classList.toggle('on', b.dataset.arg === arg)); renderMain(); if (window.innerWidth < 760) $('#gx-main')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
  if (a === 'chord') { G.chord = arg; renderMain(); return playEx('chord:' + arg); }
  if (a === 'ex') return playEx(arg);
  if (a === 'drill') { G.chg.a = arg; G.chg.b = arg === 'C' ? 'G' : 'C'; G.chg.done = false; G.sec = 'chords'; G.sel.chords = 'changes'; save(); return render(); }
  if (a === 'play') return play(t);
  if (a === 'loop') { G.loop = !G.loop; t.classList.toggle('on', G.loop); return; }
  if (a === 'metro') {
    if (A.metro) return stopMetro();
    const id = G.sel[G.sec]; startMetro(G.bpm[id] || (ITEM[id] ? ITEM[id].bpm : 80), ITEM[id]?.beats || 4); t.classList.add('on'); return;
  }
  if (a === 'done') {
    const id = G.sel[G.sec];
    kit().log('guitar', id, `${G.bpm[id] || ITEM[id]?.bpm || 80}bpm`);
    toast('记下了，今天的手指活动开了 🎸'); return;
  }
  if (a === 'pair') { const [x, y] = arg.split('|'); Object.assign(G.chg, { a: x, b: y, done: false }); chgStop(); return renderMain(); }
  if (a === 'chg-go') return chgGo();
  if (a === 'chg-stop') { chgStop(); G.chg.done = false; return renderMain(); }
  if (a === 'chg-save') {
    const n = parseInt($('#chg-n').value, 10); if (!(n >= 0)) return $('#chg-n').focus();
    const data = chgData(), k = chgKey(G.chg.a, G.chg.b), r = data[k] || { best: 0, history: [] };
    const prev = r.best; r.best = Math.max(r.best, n); r.history.push({ d: new Date().toISOString().slice(0, 10), n }); r.history = r.history.slice(-30); data[k] = r;
    try { localStorage.setItem('ld-gchg', JSON.stringify(data)); } catch (err) {}
    kit().log('guitar', 'changes:' + k, `${n}次`);
    G.chg.done = false; toast(n > prev && prev ? `新纪录！${prev} → ${n} 🎉` : `记下了：${n} 次`); return renderMain();
  }
  const z = G.quiz;
  if (a === 'qmode') { z.mode = arg; z.q = null; z.right = z.total = 0; return renderMain(); }
  if (a === 'qlevel') { z.level = +arg; z.q = null; z.right = z.total = 0; return renderMain(); }
  if (a === 'qreplay') return playQuality(z.q.ans, z.q.root);
  if (a === 'qpick') {
    if (z.picked !== null) return;
    z.picked = arg; z.total++; if (arg === z.q.ans) z.right++;
    if (z.mode === 'see') playEx('chord:' + z.q.chord);
    if (z.total % 10 === 0) kit().log('guitar', 'quiz:' + z.mode, `${z.right}/${z.total}`);
    return renderMain();
  }
  if (a === 'qnext') { newQuiz(); return renderMain(); }
  if (a === 'label') { G.label = arg; save(); return renderMain(); }
  const ng = G.ng;
  if (a === 'ngmax') { ng.max = +arg; newNote(); return renderMain(); }
  if (a === 'ngnat') { ng.nat = !ng.nat; newNote(); return renderMain(); }
  if (a === 'ngpick') {
    if (ng.picked !== null) return;
    const ans = SHARP[(OPEN[ng.s] + ng.f) % 12];
    ng.picked = arg; ng.total++;
    if (arg === ans) { ng.right++; ng.streak++; renderMain(); A.timers.push(setTimeout(() => { if (G.sel.scale === 'notegame' && ng.picked !== null) { newNote(); renderMain(); } }, 650)); }
    else { ng.streak = 0; renderMain(); }
    if (ng.total % 20 === 0) kit().log('guitar', 'notegame', `${ng.right}/${ng.total}`);
    return;
  }
  if (a === 'ngnext') { newNote(); return renderMain(); }
}
document.addEventListener('click', onClick);
document.addEventListener('input', e => {
  const r = e.target.closest('[data-gx-bpm]'); if (!r) return;
  G.bpm[r.dataset.gxBpm] = +r.value; $('#gx-bpm-v').textContent = r.value; save();
  if (A.metro) startMetro(+r.value, ITEM[r.dataset.gxBpm]?.beats || 4);
});
document.addEventListener('change', e => {
  const s = e.target.closest('[data-gx-sel]'); if (!s) return;
  G.chg[s.dataset.gxSel] = s.value; G.chg.done = false; renderMain(); playEx('chord:' + s.value);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.id === 'chg-n') { e.preventDefault(); $('[data-gx="chg-save"]')?.click(); }
});

window.Guitar = { render, stop, _data: { CH, ITEMS, SCALES, LESSONS, Q } };
})();
