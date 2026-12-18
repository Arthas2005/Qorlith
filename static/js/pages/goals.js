/* Goals — cards, detail drawer with milestones, tasks, quests, timeline */
Q.ready(async (root) => {
  const h = Q.h; const qs = new URLSearchParams(location.search); let tab = Q.store.get('goals.tab', 'active'); let items = [];
  const TABS = [['active', 'فعال'], ['paused', 'متوقف'], ['completed', 'انجام‌شده'], ['abandoned', 'رهاشده']];
  async function load() { items = await Q.get('/api/goals', { status: tab }); draw(); }
  Q.reload = load;

  function timeline(g) {
    const ms = g.milestones.filter((m) => m.due_date); const s = g.start_date, e = g.target_date; if (!s || !e || e <= s) return null;
    const span = Q.diffDays(e, s) || 1; const pos = (d) => Math.max(0, Math.min(100, 100 * Q.diffDays(d, s) / span)); const now = pos(Q.todayISO());
    return h('div.gtl', { 'aria-label': 'خط زمانی هدف' }, h('div.axis'), h('div.fillx', { style: { width: now + '%' } }),
      h('div.pt.done', { style: { right: '0%' } }), h('div.lb', { style: { right: '0%' } }, Q.jdate(s, { noYear: true })), h('div.pt' + (g.status === 'completed' ? '.done' : ''), { style: { right: '100%' } }), h('div.lb', { style: { right: '100%' } }, Q.jdate(e, { noYear: true })),
      ms.map((m) => [h('div.pt' + (m.done ? '.done' : ''), { style: { right: pos(m.due_date) + '%' }, title: m.title }), h('div.lb', { style: { right: pos(m.due_date) + '%', top: '-4px' } }, m.title)]));
  }
  async function openDetail(id) {
    let g = await Q.get('/api/goals/' + id); const body = h('div.stack'); let dr;
    const redraw = async () => { g = await Q.get('/api/goals/' + id); fill(); load(); };
    function fill() {
      Q.clear(body);
      body.append(h('div.row', { style: { gap: '16px' } }, Q.ring(g.progress, 84, Q.fa(Math.round(g.progress)) + '٪', 7), h('div.grow', h('div.row.wrap', h('span.chip.' + (g.status === 'completed' ? 'ok' : 'acc'), { completed: 'انجام شد', active: 'فعال', paused: 'متوقف', abandoned: 'رها شده' }[g.status]), g.target_date ? h('span.chip.ghost', 'مهلت: ' + Q.jdate(g.target_date) + (g.status === 'active' ? ' (' + Q.fa(g.days_left) + ' روز مانده)' : '')) : null), g.description ? h('p.muted', g.description) : null,
        h('div.row.wrap', { style: { fontSize: '.78rem' } }, h('span.mono', Q.fa(g.xp_earned) + ' XP کسب‌شده'), h('span.muted', 'پیشرفت زمانی: ' + Q.fa(Math.round(g.time_progress)) + '٪'), h('span.muted', g.progress_mode === 'manual' ? 'پیشرفت دستی' : 'پیشرفت خودکار')))));
      const tl = timeline(g); tl && body.appendChild(h('div', h('div.hline', 'TIMELINE'), tl));
      // milestones
      const inp = h('input.input', { placeholder: 'مرحله جدید (Milestone)…', maxlength: 200, onkeydown: (e) => e.key === 'Enter' && add() }); const add = async () => { if (!inp.value.trim()) return; await Q.post('/api/goals/' + id + '/milestones', { title: inp.value.trim() }); redraw(); };
      body.append(h('div.hline', 'MILESTONES'), g.milestones.length ? h('div.list', g.milestones.map((m) => h('div.item' + (m.done ? '.done' : ''), h('button.cbx' + (m.done ? '.on' : ''), { type: 'button', role: 'checkbox', 'aria-checked': !!m.done, 'aria-label': m.title, onclick: async () => { await Q.patch('/api/milestones/' + m.id, { done: !m.done }); redraw(); } }, (() => { const v = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); v.setAttribute('viewBox', '0 0 24 24'); v.innerHTML = '<path d="m4 12.5 5 5L20 6.5"/>'; return v; })()), h('div.t', h('div.ttl', m.title), m.due_date ? h('div.meta', h('span.chip.ghost', Q.jdate(m.due_date, { noYear: true }))) : null), h('button.btn.ghost.xs.icon', { type: 'button', 'aria-label': 'حذف', onclick: async () => { await Q.delete('/api/milestones/' + m.id); redraw(); } }, Q.icon('x', 'sm'))))) : h('div.muted', 'مرحله‌ای تعریف نشده.'), h('div.input-group', inp, Q.btn('', { cls: 'icon', icon: 'plus', aria: 'افزودن', onclick: add })));
      body.append(h('div.hline', 'TASKS (' + Q.fa(g.tasks.length) + ')'), g.tasks.length ? h('div.list', g.tasks.map((t) => Q.taskRow(t, { onChange: redraw }))) : h('div.muted', 'مأموریتی به این هدف وصل نیست. هنگام ساخت مأموریت، هدف را انتخاب کن.'));
      body.append(h('div.hline', 'QUESTS (' + Q.fa(g.quests.length) + ')'), g.quests.length ? h('div.list', g.quests.map((q) => h('div.item', h('div.t', h('div.ttl', q.title), h('div.meta', h('span.chip.ghost', q.status === 'completed' ? 'انجام شد' : q.status))), h('span.mono', Q.fa(Math.round(q.progress || 0)) + '٪')))) : h('div.muted', 'Quest ی وصل نیست.'));
      body.append(h('div.hline', 'ACTIONS'), h('div.row.wrap',
        g.status !== 'completed' ? Q.btn('تکمیل هدف', { cls: 'primary sm', icon: 'check', onclick: async () => { if (await Q.confirm('هدف «' + g.title + '» کامل شده؟', { okText: 'کامل شد' })) { await Q.post('/api/goals/' + id + '/complete', {}); dr.close(); load(); } } }) : null,
        Q.btn('تبدیل مراحل به Quest', { cls: 'sm', icon: 'quests', onclick: async () => { if (await Q.confirm('از مراحل باز این هدف یک Quest حماسی با زیر‌Quest های زنجیره‌ای ساخته شود؟', { title: 'ایجاد گروهی Quest', okText: 'بساز' })) { try { await Q.post('/api/goals/' + id + '/to-quests', { confirmed: true }); Q.toast('Quest ها ساخته شدند.', 'success'); redraw(); } catch (e) { /* toast */ } } } }),
        Q.btn('ویرایش', { cls: 'sm', icon: 'edit', onclick: () => Q.forms.goal({ goal: g, onSaved: redraw }) }),
        g.status === 'active' ? Q.btn('توقف', { cls: 'sm ghost', onclick: async () => { await Q.patch('/api/goals/' + id, { status: 'paused' }); dr.close(); load(); } }) : (g.status !== 'completed' ? Q.btn('فعال‌سازی', { cls: 'sm ghost', onclick: async () => { await Q.patch('/api/goals/' + id, { status: 'active' }); dr.close(); load(); } }) : null),
        Q.btn('حذف', { cls: 'sm danger', icon: 'trash', onclick: async () => { if (await Q.confirm('هدف «' + g.title + '» حذف شود؟', { danger: true, okText: 'حذف', detail: 'مأموریت‌های متصل حذف نمی‌شوند؛ فقط از هدف جدا می‌شوند. XP حفظ می‌شود.' })) { await Q.delete('/api/goals/' + id); dr.close(); load(); } } })));
      if (g.weekly && g.weekly.length) { const cv = h('canvas', { 'aria-label': 'پیشرفت هفتگی' }); body.append(h('div.hline', 'ACTIVITY'), h('div.chart-box.sm', cv)); requestAnimationFrame(() => { const c = Q.chartColors(); Q.chart(cv, { type: 'bar', data: { labels: g.weekly.map((w) => Q.jshort(w.d)), datasets: [{ label: 'مأموریت انجام‌شده', data: g.weekly.map((w) => w.n), backgroundColor: c.acc }] }, options: { plugins: { legend: { display: false } }, maintainAspectRatio: false } }); }); }
      body.append(h('div.hline', 'HISTORY'), h('div.list', g.history.slice(0, 12).map((x) => h('div.item', h('div.t', h('div.ttl', { style: { fontSize: '.82rem' } }, x.action + (x.detail ? ' — ' + x.detail : '')), h('div.meta', h('span.muted.mono', x.created_at.slice(0, 16))))))));
    }
    dr = Q.drawer({ title: g.title, code: 'GOAL', body, width: 560 }); fill();
  }
  function card(g) {
    return h('section.panel.hoverable.goal-card', { tabindex: 0, role: 'button', onclick: () => openDetail(g.id), onkeydown: (e) => e.key === 'Enter' && openDetail(g.id) },
      h('div.gh', Q.ring(g.progress, 68, Q.fa(Math.round(g.progress)) + '٪', 6), h('div.grow', h('h3', { style: { margin: 0, color: g.color } }, g.title), h('div.muted', { style: { fontSize: '.78rem' } }, g.target_date ? (g.status === 'active' ? Q.fa(g.days_left) + ' روز تا ' + Q.jdate(g.target_date, { noYear: true }) : Q.jdate(g.target_date)) : 'بدون مهلت'))),
      Q.bar(g.progress), h('div.row.wrap', { style: { fontSize: '.74rem' } }, h('span.chip.ghost', Q.fa(g.items_done + '/' + g.items_total) + ' مرحله'), h('span.chip.ghost', Q.fa(g.task_count) + ' مأموریت'), h('span.chip.ghost', Q.fa(g.quest_count) + ' Quest')));
  }
  function draw() {
    Q.clear(root);
    root.append(h('div.page-head', h('div', h('h2', 'اهداف'), h('div.sub', 'اهداف بلندمدت با مرحله، مهلت و پیشرفت خودکار.')), h('div.actions', Q.btn('هدف جدید', { cls: 'primary sm', icon: 'plus', onclick: () => Q.forms.goal({ onSaved: load }) }))),
      h('div.tabs', TABS.map(([k, l]) => h('button' + (tab === k ? '.on' : ''), { type: 'button', onclick: () => { tab = k; Q.store.set('goals.tab', k); load(); } }, l))));
    if (!items.length) { root.appendChild(Q.empty({ title: 'هدفی در این بخش نیست', text: 'یک هدف بساز و آن را به مرحله‌های کوچک تقسیم کن.', action: { label: 'هدف جدید', onclick: () => Q.forms.goal({ onSaved: load }) } })); return; }
    root.appendChild(h('div.grid.g-3', items.map(card)));
  }
  await load();
  const open = +qs.get('open'); if (open) openDetail(open);
});
