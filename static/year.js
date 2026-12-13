/* 年度回顾。依赖 app.html 的全局：$, api, esc, toast, S。 */
(function () {
const Y = { year: null, d: null, busy: false };
const PK = { card: '知识卡', guitar: '吉他', english: '英语', stretch: '拉伸', game: '小游戏' };

async function load() {
  if (!Y.year) {
    const t = S.today || new Date().toISOString().slice(0, 10);
    Y.year = +t.slice(0, 4) - (t.slice(5, 7) === '01' && +t.slice(8, 10) <= 20 ? 1 : 0);
  }
  $('#h-title').textContent = `${Y.year} 年度回顾`;
  $('#h-sub').textContent = '';
  document.title = `${Y.year} 年度回顾`;
  if (!Y.d || Y.d.year !== Y.year) $('#view').innerHTML = '<div class="card inv-loading">正在整理这一年…</div>';
  Y.d = await api('GET', `/api/year?y=${Y.year}`);
  paint();
}

function paint() {
  const d = Y.d, st = d.stats, r = d.review;
  $('#h-sub').innerHTML = d.first_day ? `工作台从 ${esc(d.first_day.slice(5).replace('-', '月'))}日 开始记录` : '';
  const maxL = Math.max(1, ...d.months.map(m => m.logged));
  const months = d.months.map(m => {
    const n = +m.month.slice(5);
    return `<div class="ym ${m.logged ? '' : 'empty'}"><div class="ym-bar"><i style="height:${m.logged / maxL * 100}%"></i></div><b>${n}月</b>
      <small>${m.logged ? m.logged + ' 天' : ''}${m.score ? ` · ${m.score}分` : ''}</small></div>`;
  }).join('');
  const prac = Object.entries(st.practice).map(([k, n]) => `${PK[k] || k} ${n}`).join(' · ');
  const notes = d.notes?.items || [];
  const byFolder = {};
  notes.forEach(n => { byFolder[n.folder] = (byFolder[n.folder] || 0) + 1; });
  const inv = d.invest || {};
  const list = (t, a, c) => a && a.length ? `<div class="rv-col ${c || ''}"><h3>${t}</h3><ul>${a.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '';
  $('#view').innerHTML = `<div class="year">
  <div class="y-nav"><button class="pill-btn" id="y-prev">‹ ${Y.year - 1}</button><button class="pill-btn" id="y-next">${Y.year + 1} ›</button></div>
  <section class="card y-ai">
    ${r ? `<div class="y-title"><small>这一年叫做</small><h2>${esc(r.title || '')}</h2><p>${esc(r.headline || '')}</p></div>
      ${r.chapters.length ? `<div class="y-ch">${r.chapters.map(c => `<div><b>${esc(c.period)}</b><span>${esc(c.text)}</span></div>`).join('')}</div>` : ''}
      <div class="rv-cols">${list('✨ 值得记住的', r.highlights, 'ok')}${list('🌱 成长和变化', r.growth, 'ok')}${list('🔍 看出来的规律', r.patterns)}${list('🐢 一直拖着的', r.stuck, 'warn')}${list('👉 明年试试', r.next_year)}</div>
      ${r.letter ? `<blockquote class="y-letter">${esc(r.letter)}</blockquote>` : ''}
      <p class="hint">写于 ${esc((r.created_at || '').slice(0, 16).replace('T', ' '))} · 补了问题或记录后可以 <button class="op" id="y-gen">✨ 重新写</button></p>`
    : `<div class="y-empty"><p>先回答下面几个问题（随便写几句就行），再让 AI 把这一年串起来。工作台的记录从 ${esc(d.first_day || '最近')} 才开始，所以你自己的回答最重要。</p>
      ${S.aiKnown !== false ? `<button class="btn" id="y-gen">${Y.busy ? '正在写…' : '✨ 写年度回顾'}</button>` : ''}</div>`}
  </section>
  <div class="y-grid">
    <section class="card"><h2>这一年的数字</h2>
      <div class="rv-stats">
        <div><b>${st.logged_days}</b><span>天有记录</span></div>
        <div><b>${st.todo_done}</b><span>件事做完</span></div>
        <div><b>${st.events}</b><span>个日程</span></div>
        <div><b>${st.summaries}</b><span>篇每日总结</span><small>${st.entries} 条随手记</small></div>
        ${st.goals_total ? `<div><b>${st.goals_done}/${st.goals_total}</b><span>个周目标</span></div>` : ''}
        <div><b>${st.practice_days}</b><span>天碎片练习</span>${prac ? `<small>${esc(prac)}</small>` : ''}</div>
      </div>
      ${st.score_avgs.length ? `<div class="rv-scores">${st.score_avgs.map(x => `<span><b>${x.avg}</b>/${x.max} ${esc(x.name)}<small>${x.n} 天</small></span>`).join('')}</div>` : '<p class="hint">每日打分从现在开始积累，明年这里会有一整年的曲线。</p>'}
      <div class="y-months">${months}</div>
      ${d.best.length ? `<h3 class="y-h">打分最高的几天</h3><ul class="y-days">${d.best.map(x => `<li data-goto="${x.day}"><b>${x.score}</b> ${esc(x.day.slice(5))} ${esc(x.summary.slice(0, 50))}</li>`).join('')}</ul>` : ''}
    </section>
    <section class="card"><h2>七个问题 <span class="count">自动保存</span></h2>
      ${d.questions.map(([k, q]) => `<label class="y-q"><b>${esc(q)}</b><textarea data-yq="${k}" rows="${k === 'word' ? 1 : 2}" placeholder="${k === 'word' ? '一个词' : '写几句就行'}">${esc(d.answers[k] || '')}</textarea></label>`).join('')}
      <span class="saved" id="y-saved">已保存</span>
    </section>
    <section class="card"><h2>笔记里的这一年 <span class="count">只看标题</span></h2>
      ${notes.length ? `<div class="y-folders">${Object.entries(byFolder).sort((a, b) => b[1] - a[1]).map(([f, n]) => `<span class="chip">${esc(f)} ${n}</span>`).join('')}</div>
        <ul class="y-notes">${notes.filter(n => n.kind === 'new').slice(-30).reverse().map(n => `<li><small>${esc(n.month.slice(5))}月</small>${esc(n.title)}</li>`).join('')}</ul>
        <p class="hint">更新于 ${esc((d.notes.updated_at || '').slice(0, 10))}。在 Mac 上运行 <code>python3 cards/year_notes.py</code> 刷新。</p>`
      : '<p class="hint">在 Mac 上运行 <code>python3 cards/year_notes.py</code>，把笔记库里这一年写过的笔记标题发过来（不发内容），AI 会一起参考。</p>'}
    </section>
    <section class="card"><h2>投资这一年 <span class="count">按自己的规则</span></h2>
      ${inv.first ? `<p>投资池 ¥${Math.round(inv.first.total).toLocaleString()}（${esc(inv.first.day.slice(5))}）→ ¥${Math.round(inv.last.total).toLocaleString()}（${esc(inv.last.day.slice(5))}）</p>` : '<p class="hint">工作台 12 月才开始记投资快照。</p>'}
      <ul><li>成交 ${inv.trades || 0} 笔，其中规则外 ${inv.off_rule || 0} 笔</li><li>复核 ${inv.reviews || 0} 次；逻辑卡完成 ${inv.cards_done || 0}/${inv.cards || 0}</li><li>噪音日志 ${inv.noise || 0} 条</li></ul>
      ${(inv.learned || []).length ? `<h3 class="y-h">每月学到的</h3><ul>${inv.learned.map(x => `<li><small>${esc(x.month.slice(5))}月</small> ${esc(x.learned)}</li>`).join('')}</ul>` : ''}
    </section>
  </div></div>`;
  $('#y-prev').onclick = () => { Y.year--; load(); };
  $('#y-next').onclick = () => { Y.year++; load(); };
  const gen = $('#y-gen');
  if (gen) gen.onclick = async () => {
    Y.busy = true; gen.disabled = true; gen.innerHTML = '<span class="spin"></span>正在写这一年';
    try { await saveAnswers(); Y.d = await api('POST', '/api/year', { year: Y.year }); toast('写好了'); }
    catch (e) { toast(e.message); }
    Y.busy = false; paint();
  };
  let timer;
  document.querySelectorAll('[data-yq]').forEach(t => t.oninput = () => { clearTimeout(timer); timer = setTimeout(saveAnswers, 700); });
}
async function saveAnswers() {
  const answers = {};
  document.querySelectorAll('[data-yq]').forEach(t => { answers[t.dataset.yq] = t.value; });
  try { Y.d.answers = await api('PUT', '/api/year/answers', { year: Y.year, answers }); const s = $('#y-saved'); if (s) { s.classList.add('show'); setTimeout(() => s.classList.remove('show'), 1200); } }
  catch (e) { toast(e.message); }
}
window.Year = { load };
})();
