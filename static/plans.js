window.DailyPlans = (() => {
  function mount(data) {
    const box = $('#daily-plans');
    if (!box) return;
    const rows = data.plans || [];
    const active = rows.filter(p => p.active);
    const paused = rows.filter(p => !p.active);
    const row = p => {
      const met = p.target && p.dates.length >= p.target;
      const times = [p.morning,p.evening].filter(Boolean).join(' / ');
      const detail = p.target ? `本周 ${p.dates.length}/${p.target} 天${met?' · 已达标':''}` : '每天';
      const week = monday(data.day);
      const days = [...'一二三四五六日'].map((label,i)=>{
        const checked = p.dates.includes(addDays(week,i));
        return `<i class="${checked?'checked':''}" aria-label="周${label}${checked?'已打卡':'未打卡'}">${label}</i>`;
      }).join('');
      return `<div class="plan-line">
        <button data-check="${p.id}" aria-pressed="${p.done}" ${p.active?'':'disabled'}>
          <span>${p.done?'✓':''}</span><div>${esc(p.title)}
          <small>${detail} · ${times || '不提醒'}</small>
          ${p.target?'<small class="plan-week">'+days+'</small>':''}</div>
        </button>
        <button class="chip" data-edit="${p.id}">${p.active?'编辑':'管理'}</button></div>`;
    };
    box.innerHTML = `<h2>每日计划 <span class="count">${active.length?active.filter(p=>p.done).length+'/'+active.length+' 今日打卡':''}</span>
      <button class="act" data-edit="0">＋ 新建计划</button></h2>
      ${active.map(row).join('') || '<p class="hint">选择一项开始，或用 AI 填写自己的计划。</p><div class="plan-presets"><button class="chip">吃药</button><button class="chip">服用痛风药</button><button class="chip">健身</button></div>'}
      ${paused.length?`<details class="more"><summary>已暂停 · ${paused.length}</summary>${paused.map(row).join('')}</details>`:''}
      ${!data.plan_wechat && active.some(p=>p.morning||p.evening)?'<p class="hint">微信未连接，暂时无法推送提醒。</p>':''}`;
    box.onclick = async e => {
      const b = e.target.closest('button');
      if (!b) return;
      const p = rows.find(x=>x.id===Number(b.dataset.check || b.dataset.edit));
      if (!b.dataset.check) return edit(data,p,b.closest('.plan-presets')?b.textContent:'');
      b.disabled = true;
      try {
        await api('PUT',`/api/plans/${p.id}/check`,{day:data.day,done:!p.done});
        await refresh(data);
      } catch(err) { toast(err.message); }
      finally { b.disabled = false; }
    };
  }

  async function refresh(data) {
    const fresh = await api('GET','/api/day');
    if (S.view !== 'day' || S.data.day !== data.day) return;
    if (fresh.day !== data.day) { S.cursor=fresh.day; return load(); }
    S.data.plans = fresh.plans;
    S.data.plan_wechat = fresh.plan_wechat;
    mount(S.data);
  }

  function edit(data,p,preset) {
    const dialog = document.createElement('dialog');
    dialog.className = 'plan-edit';
    dialog.setAttribute('aria-label','每日计划');
    dialog.innerHTML = `<form>
      <h2>${p?'编辑':'新建'}每日计划</h2>
      ${!p?`<details><summary>AI 填写</summary>
        <p class="hint">描述将发送给已配置的 AI。生成后请核对名称、频次和时间。</p>
        <textarea maxlength="500" placeholder="例如：每周健身 3 天，晚上 7 点提醒"></textarea>
        <button type="button" class="chip" id="plan-ai">填写到下方</button></details>`:''}
      <label>任务名称<input name="title" required maxlength="60" placeholder="例如：散步"></label>
      <label>打卡目标<select name="target"><option value="0">每天</option>
      ${Array.from({length:7},(_,i)=>`<option value="${i+1}">每周 ${i+1} 天</option>`).join('')}</select></label>
      <div class="plan-times"><label>早提醒<input type="time" max="11:59" name="morning"></label>
      <label>晚提醒<input type="time" min="12:00" name="evening"></label></div>
      <button type="button" class="chip" id="plan-clear">清空提醒</button>
      <p class="hint">北京时间，留空不提醒。${data.plan_wechat?'微信将显示任务名称。':'微信未连接，连接后才能推送。'}每天记一次，打卡后当天停发。每周一重置，达标后本周停发。</p>
      <p class="hint">早晚各打一次请建两条计划。用药安排请按医嘱填写。</p>
      ${p?'<label><input type="checkbox" name="active"> 启用计划</label>':''}
      <div role="alert"></div>
      <footer><button type="button" id="plan-cancel">取消</button><button type="submit">保存计划</button></footer>
    </form>`;
    document.body.append(dialog);
    const form = dialog.querySelector('form'), fields = form.elements;
    const error = form.querySelector('[role=alert]');
    function fill(values) {
      for (const key of ['title','target','morning','evening']) fields[key].value = values[key] ?? '';
    }
    fill(p || {title:preset,target:preset==='健身'?3:0});
    if (p) fields.active.checked = p.active;
    dialog.onclose = () => dialog.remove();
    dialog.onkeydown = e => e.stopPropagation();
    form.querySelector('#plan-cancel').onclick = () => dialog.close();
    form.querySelector('#plan-clear').onclick = () => {fields.morning.value=fields.evening.value='';};
    const save = form.querySelector('[type=submit]');
    const ai = form.querySelector('#plan-ai');
    if (ai) ai.onclick = async () => {
      error.textContent = '';
      ai.disabled = save.disabled = true;
      ai.textContent = '正在填写…';
      try {
        const draft = await api('POST','/api/plans/draft',{text:form.querySelector('textarea').value});
        fill(draft);
        form.querySelector('details').open = false;
        fields.title.focus();
      } catch(err) { error.textContent=err.message; }
      finally { ai.disabled=save.disabled=false; ai.textContent='填写到下方'; }
    };
    form.onsubmit = async e => {
      e.preventDefault();
      if (save.disabled) return;
      save.disabled = true;
      const values = Object.fromEntries(new FormData(form));
      values.target = Number(values.target);
      values.active = !p || fields.active.checked;
      try {
        await api(p?'PUT':'POST',p?'/api/plans/'+p.id:'/api/plans',values);
        dialog.close();
        await refresh(data).catch(()=>toast('计划已保存，请刷新页面'));
      } catch(err) { error.textContent=err.message; save.disabled=false; }
    };
    dialog.showModal();
  }
  return {mount};
})();
