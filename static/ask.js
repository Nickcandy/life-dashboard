/* 问问：和助理聊天（会查记录、打分、投资、笔记）。依赖 app.html 的全局：$, api, esc, toast, load。 */
(function () {
const KEY = 'ld-ask';
const TOOL_NAMES = {
  overview: '今天', find_items: '待办日程', journal: '日记', search_journal: '日记', scores: '打分', weekly_reviews: '周回顾',
  search_notes: '笔记', read_note: '笔记全文', list_notes: '笔记', invest_summary: '投资', invest_position: '持仓',
  invest_rules: '投资规则', invest_log: '投资日志', record: '写入', edit_item: '修改', set_scores: '打分',
};
const EXAMPLES = ['我最近一个月都做了些什么？', '上次和 Luke 吃饭是什么时候？', '按我的规则，现在有什么要处理的投资？',
  '我笔记里关于痛风饮食写了什么？', '这周我最拖延的是哪件事？', '帮我把「看三亚机票」挪到周六'];
let hist = [];
try { hist = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { hist = []; }
let busy = false;

function md(s) {
  const lines = esc(s).split('\n');
  let out = '', inList = false;
  for (const raw of lines) {
    let l = raw.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
    const m = l.match(/^\s*(?:[-*·•]|\d+[.、])\s+(.*)/);
    if (m) { if (!inList) { out += '<ul>'; inList = true; } out += `<li>${m[1]}</li>`; continue; }
    if (inList) { out += '</ul>'; inList = false; }
    const h = l.match(/^#{1,4}\s+(.*)/);
    out += h ? `<p><b>${h[1]}</b></p>` : (l.trim() ? `<p>${l}</p>` : '');
  }
  return out + (inList ? '</ul>' : '');
}

function save() { try { localStorage.setItem(KEY, JSON.stringify(hist.slice(-30))); } catch (e) {} }

function paint() {
  const box = $('#ask-log');
  if (!hist.length) {
    box.innerHTML = `<div class="ask-empty"><p>问我任何关于你自己的事：我会去查你的记录、打分、投资和笔记再回答。也可以让我直接改，比如挪日程、打分。</p>
      <div class="ask-ex">${EXAMPLES.map(x => `<button class="chip" data-ex="${esc(x)}">${esc(x)}</button>`).join('')}</div></div>`;
    box.querySelectorAll('[data-ex]').forEach(b => b.onclick = () => { $('#ask-text').value = b.dataset.ex; send(); });
    return;
  }
  box.innerHTML = hist.map(m => m.role === 'user'
    ? `<div class="ask-msg me">${esc(m.content)}</div>`
    : `<div class="ask-msg ai">${md(m.content)}${m.meta ? `<small>${esc(m.meta)}</small>` : ''}</div>`).join('')
    + (busy ? '<div class="ask-msg ai thinking"><span class="spin"></span>在查你的记录…</div>' : '');
  box.scrollTop = box.scrollHeight;
}

async function send() {
  const ta = $('#ask-text'), text = ta.value.trim();
  if (!text || busy) return;
  const history = hist.map(({ role, content }) => ({ role, content }));
  hist.push({ role: 'user', content: text });
  ta.value = ''; busy = true; paint();
  try {
    const r = await api('POST', '/api/ask', { text, history });
    const used = [...new Set(r.tools.map(t => TOOL_NAMES[t] || t))];
    const meta = [used.length ? '查了：' + used.join('、') : '', r.writes.length ? '已改：' + r.writes.join('；') : '', r.seconds + ' 秒'].filter(Boolean).join(' · ');
    hist.push({ role: 'assistant', content: r.answer, meta });
    if (r.writes.length && typeof load === 'function') load();
  } catch (e) {
    hist.push({ role: 'assistant', content: '出错了：' + e.message });
  }
  busy = false; save(); paint();
}

function open() {
  $('#ask-modal').classList.add('open');
  paint();
  $('#ask-text').focus(); setTimeout(() => $('#ask-text').focus(), 30);
}
function close() { $('#ask-modal').classList.remove('open'); }

function init() {
  const m = $('#ask-modal');
  m.onclick = e => { if (e.target === m) close(); };
  $('#ask-close').onclick = close;
  $('#ask-clear').onclick = () => { hist = []; save(); paint(); };
  $('#ask-send').onclick = send;
  $('#ask-text').onkeydown = e => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
  };
  $('#open-ask').onclick = open;
}
window.Ask = { open, close };
init();
})();
