/* Quests — daily / weekly / monthly / personal / epic, steps, chains */
Q.ready(async (root) => {
  const h = Q.h; let tab = Q.store.get('quests.tab', 'active'); let items = [];
  const TABS = [['active', 'فعال'], ['daily', 'روزانه'], ['weekly', 'هفتگی'], ['monthly', 'ماهانه'], ['personal', 'شخصی'], ['epic', 'حماسی'], ['history', 'تاریخچه']];
  const TN = { daily: 'روزانه', weekly: 'هفتگی', monthly: 'ماهانه', personal: 'شخصی', epic: 'حماسی' };
  const DN = { easy: 'ساده', medium: 'متوسط', hard: 'دشوار', epic: 'حماسی' };

  async function load() {
    const p = { limit: 300 }; if (tab === 'history') p.status = 'history'; else { p.status = 'active'; if (tab !== 'active') p.type = tab; }
    items = (await Q.get('/api/quests', p)).items; draw();
  }
  Q.reload = load;

  const step = (qq, s) => h('div.item' + (s.done ? '.done' : ''), h('button.cbx' + (s.done ? '.on' : ''), { type: 'button', role: 'checkbox', 'aria-checked': !!s.done, 'aria-label': s.title, disabled: qq.locked || qq.is_system, onclick: async () => { await Q.patch('/api/steps/' + s.id, { done: !s.done }); load(); } }, (() => { const v = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); v.setAttribute('viewBox', '0 0 24 24'); v.innerHTML = '<path d="m4 12.5 5 5L20 6.5"/>'; return v; })()), h('div.t', h('div.ttl', s.title)),
    qq.is_system ? null : h('button.btn.ghost.xs.icon', { type: 'button', 'aria-label': 'حذف مرحله', onclick: async () => { await Q.delete('/api/steps/' + s.id); load(); } }, Q.icon('x', 'sm')));

  function card(qq) {
    const done = qq.status === 'completed'; const total = qq.items_total; const pct = Math.round(qq.progress || 0);
    const head = h('div.row', { style: { gap: '14px' } }, Q.ring(pct, 64, Q.fa(pct) + '٪', 6),
      h('div.grow', h('div.row.wrap', h('h3', { style: { margin: 0 } }, qq.title), h('span.chip.acc', TN[qq.qtype] || qq.qtype), h('span.chip.ghost', DN[qq.difficulty] || qq.difficulty), qq.is_system ? h('span.chip.info', 'خودکار') : null, qq.locked ? h('span.chip.warn', Q.icon('lock', 'sm'), 'قفل — پیش‌نیاز کامل نشده') : null, done ? h('span.chip.ok', 'انجام شد') : null, qq.status === 'abandoned' ? h('span.chip.ghost', 'رها شده') : null, qq.status === 'expired' ? h('span.chip.warn', 'منقضی') : null),
        qq.description ? h('div.muted', { style: { fontSize: '.84rem', margin: '4px 0' } }, qq.description) : null,
        h('div.row.wrap', { style: { fontSize: '.78rem' } }, h('span.mono', Q.fa(qq.xp_reward) + ' XP'), qq.deadline ? h('span.muted', 'مهلت: ' + Q.jdate(qq.deadline.slice(0, 10))) : null, qq.objective ? h('span.muted', Q.fa(qq.metric || 0) + ' / ' + Q.fa(qq.objective_target) + ' ' + ({ tasks: 'مأموریت', habits: 'عادت', focus: 'دقیقه تمرکز', xp: 'XP', journal: 'یادداشت' }[qq.objective] || '')) : null, total ? h('span.muted', Q.fa(qq.items_done + '/' + total) + ' مرحله') : null))
      , h('div.tools', qq.is_system ? null : Q.btn('', { cls: 'sm ghost icon', icon: 'more', aria: 'گزینه‌ها', onclick: (e) => menu(qq, e.currentTarget) })));
    const body = h('div.stack.sm', { style: { marginTop: '10px' } });
    if (qq.steps && qq.steps.length) body.appendChild(h('div.list', qq.steps.map((s) => step(qq, s))));
    if (!qq.is_system && qq.status === 'active') {
      const inp = h('input.input', { placeholder: 'مرحله جدید…', maxlength: 200, onkeydown: async (e) => { if (e.key === 'Enter' && inp.value.trim()) { await Q.post('/api/quests/' + qq.id + '/steps', { title: inp.value.trim() }); load(); } } });
      body.appendChild(h('div.input-group', inp, Q.btn('', { cls: 'icon', icon: 'plus', aria: 'افزودن مرحله', onclick: async () => { if (inp.value.trim()) { await Q.post('/api/quests/' + qq.id + '/steps', { title: inp.value.trim() }); load(); } } })));
    }
    if (qq.children && qq.children.length) body.appendChild(h('div.muted', { style: { fontSize: '.78rem' } }, 'زیر‌Questها: ' + qq.children.map((c) => (c.status === 'completed' ? '✓ ' : '') + c.title).join(' ← ')));
    if (!qq.is_system && qq.status === 'active') body.appendChild(h('div.row', Q.btn('تکمیل Quest', { cls: 'sm primary', icon: 'check', disabled: qq.locked, onclick: () => setStatus(qq, 'completed') })));
    if (!qq.is_system && qq.status !== 'active') body.appendChild(h('div.row', Q.btn('فعال‌سازی دوباره', { cls: 'sm', icon: 'restore', onclick: () => setStatus(qq, 'active') })));
    return h('section.panel' + (done ? '.flat' : ''), { style: done ? { opacity: .8 } : null }, head, body);
  }
  async function setStatus(qq, st) { try { await Q.post('/api/quests/' + qq.id + '/status', { status: st }); } catch (e) { /* toast */ } load(); }
  function menu(qq, el) {
    Q.menuAt(el, [{ label: 'ویرایش', icon: 'edit', onClick: async () => { const full = await Q.get('/api/quests/' + qq.id); Q.forms.quest({ quest: full, onSaved: load }); } },
      qq.status === 'active' ? { label: 'رها کردن', icon: 'archive', onClick: async () => { if (await Q.confirm('«' + qq.title + '» رها شود؟', { okText: 'رها کن' })) setStatus(qq, 'abandoned'); } } : null,
      { sep: true }, { label: 'حذف', icon: 'trash', danger: true, onClick: async () => { if (await Q.confirm('«' + qq.title + '» حذف شود؟', { danger: true, okText: 'حذف', detail: 'XP قبلاً دریافت‌شده حفظ می‌شود.' })) { await Q.delete('/api/quests/' + qq.id); load(); } } }]);
  }
  function draw() {
    Q.clear(root);
    root.append(h('div.page-head', h('div', h('h2', 'Quest ها'), h('div.sub', 'مأموریت‌های روزانه و هفتگی خودکار ساخته می‌شوند؛ Quest شخصی و حماسی را خودت تعریف کن.')), h('div.actions', Q.btn('Quest جدید', { cls: 'primary sm', icon: 'plus', onclick: () => Q.forms.quest({ onSaved: load }) }))),
      h('div.tabs', { role: 'tablist' }, TABS.map(([k, l]) => h('button' + (tab === k ? '.on' : ''), { role: 'tab', 'aria-selected': tab === k, type: 'button', onclick: () => { tab = k; Q.store.set('quests.tab', k); load(); } }, l))));
    const tip = Q.tip('quests', 'Quest های روزانه، هفتگی و ماهانه را سیستم از روی فعالیت واقعی تو محاسبه می‌کند. فقط یک‌بار XP می‌گیری و حذف یا بازگشت دادن، XP تکراری نمی‌دهد.'); tip && root.appendChild(tip);
    if (!items.length) { root.appendChild(Q.empty({ title: 'اینجا Quest ی نیست', text: tab === 'history' ? 'هنوز Quest ی تمام نشده.' : 'یک Quest شخصی یا حماسی بساز.', action: { label: 'Quest جدید', onclick: () => Q.forms.quest({ onSaved: load }) } })); return; }
    root.appendChild(h('div.stack', items.map(card)));
  }
  await load();
});
