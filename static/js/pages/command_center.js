/* Command Center — customizable widget dashboard */
Q.ready(async (root) => {
  const h = Q.h; let data, layouts, active, editing = false;
  const SIZES = ['s', 'm', 'l'], SIZE_LABEL = { s: 'کوچک', m: 'متوسط', l: 'بزرگ' };

  const greet = () => { const hr = Q.nowInTz().hour; return hr < 5 ? 'شب بخیر' : hr < 12 ? 'صبح بخیر' : hr < 17 ? 'ظهر بخیر' : hr < 20 ? 'عصر بخیر' : 'شب بخیر'; };

  const W = {
    welcome: { title: 'خوش‌آمدی', code: 'WELCOME', icon: 'command', render() {
      const n = Q.nowInTz(); const t = h('span.mono'); const upd = () => { t.textContent = Q.fa(Q.nowInTz().time.slice(0, 5)); }; upd(); const iv = setInterval(() => { if (!t.isConnected) return clearInterval(iv); upd(); }, 15000);
      return h('div.hello', h('div.grow', h('h2', greet() + '، ' + Q.me.display_name), h('div.muted', Q.jdate(n.date, { weekday: true }), ' · ', t), h('p.msg', data.motivational_message || ''),
        data.overdue_count ? h('div.chip.warn', Q.icon('warn', 'sm'), Q.fa(data.overdue_count) + ' کار عقب‌افتاده ', h('a.acc', { href: '/planner', style: { marginInlineStart: '6px' } }, 'برنامه‌ریزی مجدد')) : h('div.chip.ok', Q.icon('check', 'sm'), 'کار عقب‌افتاده نداری'),
        h('div', { style: { marginTop: '12px', maxWidth: '420px' } }, h('div.cap-bar', h('div.nums', h('span', 'برنامه امروز: ' + Q.dur(data.planned)), h('span', 'ظرفیت: ' + Q.dur(data.capacity))), Q.bar(Math.min(100, 100 * data.planned / Math.max(1, data.capacity)), data.planned > data.capacity ? '' : 'info')))),
        h('div.date-big.glitch.ltr', { 'data-text': Q.fa(Q.jparts(n.date)[2]) }, Q.fa(Q.jparts(n.date)[2])));
    } },
    character: { title: 'شخصیت', code: 'CHARACTER', icon: 'profile', render() {
      const c = data.character;
      return h('div', h('div.char-box', Q.avatar(''), h('div.info', h('div.name', Q.me.display_name), h('div.chip.acc', c.title), h('div.row', { style: { marginTop: '8px' } }, h('span.hud', 'LV ' + Q.fa(c.level)), h('span.muted.mono', Q.fa(c.xp_into_level) + ' / ' + Q.fa(c.xp_for_next) + ' XP')), Q.bar(c.progress, 'thick')), Q.ring(c.progress, 84, Q.fa(c.level), 6)),
        h('div.mini-stats', [['TOTAL XP', Q.fa(c.total_xp)], ['STREAK', Q.fa(c.streak) + ' روز'], ['QUESTS', Q.fa(c.completed_quests)], ['OVERALL', Q.fa(c.overall_progress) + '٪']].map(([k, v]) => h('div.stat', h('div.k', k), h('div.v', v)))));
    } },
    missions: { title: 'مأموریت‌های امروز', code: 'DAILY MISSIONS', icon: 'tasks', render() {
      const box = h('div'); const inp = h('input.input', { placeholder: 'مأموریت سریع + Enter', maxlength: 200, 'aria-label': 'مأموریت سریع', onkeydown: async (e) => { if (e.key === 'Enter' && inp.value.trim()) { try { await Q.post('/api/tasks', { title: inp.value, scheduled_date: Q.todayISO(), force: true }); inp.value = ''; reload(); } catch (x) { /* toast */ } } } });
      const list = h('div.list'); if (!data.missions.length) list.appendChild(Q.empty({ title: 'امروز مأموریتی نداری', text: 'یک مأموریت اضافه کن تا اولین XP امروز را بگیری.', action: { label: 'مأموریت جدید', onclick: () => Q.forms.task({ defaults: { scheduled_date: Q.todayISO() } }) } }));
      data.missions.forEach((t) => list.appendChild(Q.taskRow(t, { onChange: reload })));
      const done = data.missions.filter((t) => t.completed_at).length; box.append(h('div.row.between', { style: { marginBottom: '8px' } }, h('span.muted', Q.fa(done + '/' + data.missions.length) + ' انجام شد'), h('a.chip.btnlike', { href: '/tasks' }, 'همه وظایف')), data.missions.length ? Q.bar(100 * done / data.missions.length, 'ok') : null, list, h('div', { style: { marginTop: '10px' } }, inp)); return box;
    } },
    schedule: { title: 'برنامه امروز', code: 'SCHEDULE', icon: 'timeline', render() {
      const timed = data.missions.filter((t) => t.start_time).sort((a, b) => a.start_time.localeCompare(b.start_time)); const loose = data.missions.filter((t) => !t.start_time && t.scheduled_date === Q.todayISO());
      if (!timed.length && !loose.length) return Q.empty({ title: 'برنامه‌ای برای امروز نیست', text: 'برای کارها ساعت شروع تعیین کن تا تایم‌لاین ساخته شود.', action: { label: 'رفتن به برنامه‌ریز', icon: 'planner', onclick: () => { location.href = '/planner'; } } });
      const nowT = Q.nowInTz().time.slice(0, 5); const tl = h('div.tl'); let shown = false;
      timed.forEach((t) => { if (!shown && t.start_time > nowT) { tl.appendChild(h('div.now')); shown = true; } tl.appendChild(h('div.row-t', h('span.tm', Q.hm(t.start_time)), h('div.blk' + (t.completed_at ? '.done' : ''), { style: { borderColor: t.category_color || '' }, onclick: () => Q.taskDetail(t.id, reload) }, t.title, h('span.muted', { style: { marginInlineStart: '8px', fontSize: '.74rem' } }, Q.dur(t.duration_min))))); });
      if (!shown && timed.length) tl.appendChild(h('div.now'));
      const wrap = h('div', tl); if (loose.length) wrap.append(h('div.hline', 'بدون ساعت'), ...loose.map((t) => h('div.chip.ghost.btnlike', { style: { margin: '2px' }, onclick: () => Q.taskDetail(t.id, reload) }, t.title))); return wrap;
    } },
    quests: { title: 'Questها', code: 'QUESTS', icon: 'quests', render() {
      if (!data.quests.length) return Q.empty({ title: 'Quest فعالی نیست', action: { label: 'Quest جدید', onclick: () => Q.forms.quest() } });
      return h('div', data.quests.map((q) => h('div.quest-card', h('div.row.between', h('b', q.title), h('span.chip' + (q.status === 'completed' ? '.ok' : '.acc'), q.status === 'completed' ? 'کامل' : '+' + Q.fa(q.xp) + ' XP')), h('div.row', { style: { marginTop: '6px' } }, h('div.grow', Q.bar(q.progress, q.status === 'completed' ? 'ok' : '')), h('span.mono.muted', Q.fa(q.progress) + '٪')))), h('a.chip.btnlike', { href: '/quests', style: { marginTop: '8px' } }, 'همه Questها'));
    } },
    habits: { title: 'عادت‌های امروز', code: 'HABITS', icon: 'habits', render() {
      const today = data.habits.filter((x) => x.scheduled_today); if (!today.length) return Q.empty({ title: 'عادتی برای امروز نیست', action: { label: 'عادت جدید', onclick: () => Q.forms.habit() } });
      const done = today.filter(Q.habitDone).length; return h('div', h('div.row.between', { style: { marginBottom: '6px' } }, h('span.muted', Q.fa(done + '/' + today.length)), h('a.chip.btnlike', { href: '/habits' }, 'مدیریت')), Q.bar(100 * done / today.length, 'ok'), h('div.list', today.map((x) => Q.habitRow(x, reload))));
    } },
    goals: { title: 'اهداف فعال', code: 'ACTIVE GOALS', icon: 'goals', render() {
      if (!data.goals.length) return Q.empty({ title: 'هدف فعالی نداری', text: 'یک هدف بزرگ بساز و آن را به مرحله‌ها تقسیم کن.', action: { label: 'هدف جدید', onclick: () => Q.forms.goal() } });
      return h('div.stack', data.goals.map((g) => h('a.row', { href: '/goals?open=' + g.id, style: { gap: '12px' } }, Q.ring(g.progress, 52, Q.fa(g.progress), 5), h('div.grow', h('b', g.title), h('div.muted', { style: { fontSize: '.76rem' } }, g.days_left != null ? (g.days_left >= 0 ? Q.fa(g.days_left) + ' روز مانده' : Q.fa(-g.days_left) + ' روز از مهلت گذشته') : 'بدون مهلت')))));
    } },
    focus: { title: 'تمرکز', code: 'FOCUS', icon: 'focus', render() {
      const f = data.focus; const pct = f.goal ? Math.min(100, 100 * f.minutes / f.goal) : 0;
      return h('div.row', { style: { gap: '16px' } }, Q.ring(pct, 88, Q.fa(f.minutes) + 'د', 7), h('div.grow', h('div.stat', h('div.k', 'TODAY'), h('div.v', Q.fa(f.sessions), h('small', ' جلسه'))), h('div.muted', { style: { fontSize: '.78rem' } }, 'هدف: ' + Q.dur(f.goal)), h('a.btn.primary.sm', { href: '/focus?start=1', style: { marginTop: '8px' } }, Q.icon('play', 'sm'), 'شروع تمرکز')));
    } },
    quick: { title: 'اقدام سریع', code: 'QUICK ACTIONS', icon: 'bolt', render() {
      return h('div.quick-grid', [['tasks', 'Add Task', () => Q.forms.task({ defaults: { scheduled_date: Q.todayISO() } })], ['habits', 'Add Habit', () => Q.forms.habit()], ['goals', 'Add Goal', () => Q.forms.goal()], ['focus', 'Start Focus', () => { location.href = '/focus?start=1'; }], ['journal', 'Write Journal', () => Q.forms.journal()], ['quests', 'Create Quest', () => Q.forms.quest()]].map(([ic, l, fn]) => Q.btn(l, { icon: ic, cls: 'ghost', onclick: () => fn() })));
    } },
    weekly: { title: 'عملکرد هفتگی', code: 'WEEKLY', icon: 'stats', render() {
      const cv = h('canvas', { 'aria-label': 'نمودار عملکرد هفتگی', role: 'img' }); const box = h('div.chart-box.sm', cv);
      setTimeout(() => { const c = Q.chartColors(); Q.chart(cv, { data: { labels: data.week.map((d) => Q.WEEKDAYS[Q.weekday(d.date)]), datasets: [{ type: 'bar', label: 'مأموریت', data: data.week.map((d) => d.tasks), backgroundColor: c.acc, order: 2 }, { type: 'bar', label: 'عادت', data: data.week.map((d) => d.habits), backgroundColor: c.ok, order: 2 }, { type: 'line', label: 'تمرکز (دقیقه)', data: data.week.map((d) => d.focus), borderColor: c.orange, yAxisID: 'y2', tension: .35, pointRadius: 3, order: 1 }] }, options: { responsive: true, interaction: { mode: 'index', intersect: false }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } }, y2: { position: 'left', beginAtZero: true, grid: { display: false } } } } }); }, 30); return box;
    } },
    eye: { title: 'چشم QORLITH', code: 'WATCHER', icon: 'eye', render() { const d = h('div.eye-wrap', { 'data-eye': 'small', style: { padding: '10px 0 18px' } }); setTimeout(() => QEye.mount(d, 'small'), 10); return d; } },
    world: { title: 'ایستگاه شما', code: 'WORLD', icon: 'world', render() {
      const w = data.world; if (!w) return h('div.muted', 'World Progress غیرفعال است. از تنظیمات فعالش کن.');
      return h('div', h('div.row.between', h('span.hud', 'BASE LV ' + Q.fa(w.base_level) + '/' + Q.fa(w.max_level)), h('span.muted.mono', Q.fa(w.environment) + '٪')), Q.bar(w.environment, 'info'), w.next ? h('p.muted', { style: { fontSize: '.8rem' } }, 'بعدی: ', h('b', w.next.name_fa), ' — ', w.next.hint) : h('p.ok-c', 'همه ماژول‌ها فعال شدند!'), h('a.chip.btnlike', { href: '/world' }, 'مشاهده ایستگاه'));
    } },
  };

  async function reload() { data = await Q.get('/api/dashboard'); layouts = data.layouts; active = layouts.find((l) => l.is_active) || layouts[0]; draw(); }
  Q.reload = reload;
  const saveLayout = Q.debounce(async () => { try { await Q.patch('/api/layouts/' + active.id, { widgets: active.widgets }, { silent: true }); } catch (e) { Q.toast('ذخیره چیدمان ناموفق بود.', 'error'); } }, 500);

  function widgetPanel(w) {
    const def = W[w.id]; if (!def) return null; let body;
    try { body = def.render(); } catch (e) { console.error(e); body = h('div.muted', 'خطا در نمایش این ویجت'); }
    const tools = h('div.w-tools', h('button.btn.ghost.xs.icon.grip', { type: 'button', 'aria-label': 'جابه‌جایی', 'data-tip': 'کشیدن برای جابه‌جایی' }, Q.icon('drag', 'sm')),
      h('button.btn.ghost.xs.icon', { type: 'button', 'aria-label': 'تغییر اندازه', 'data-tip': 'اندازه: ' + SIZE_LABEL[w.size], onclick: () => { w.size = SIZES[(SIZES.indexOf(w.size) + 1) % 3]; saveLayout(); draw(); } }, Q.icon('resize', 'sm')),
      h('button.btn.ghost.xs.icon', { type: 'button', 'aria-label': 'مخفی کردن', 'data-tip': 'مخفی کردن', onclick: () => { w.hidden = true; saveLayout(); draw(); } }, Q.icon('hide', 'sm')));
    const nohead = w.id === 'welcome';
    const p = h('section.panel.w-' + w.size, { 'aria-label': def.title }, nohead && !editing ? null : h('div.panel-h', Q.icon(def.icon), h('div', h('div.code', def.code), h('h3', def.title)), tools), nohead && !editing ? null : null, body);
    if (nohead && !editing) { p.insertBefore(h('div.panel-h', { style: { margin: 0, minHeight: 0 } }, tools), p.firstChild); }
    Q.draggable(p, w.id); return p;
  }

  function draw() {
    Q.clear(root); const tip = Q.tip('dash', 'داشبورد شخصی‌سازی‌شدنی است: دکمه «شخصی‌سازی» را بزن، ویجت‌ها را بکش، مخفی کن یا اندازه‌شان را عوض کن و چند چیدمان بساز.'); tip && root.appendChild(tip);
    const layoutSel = Q.select(layouts.map((l) => [l.id, l.name]), active.id, { 'aria-label': 'چیدمان', onchange: async (e) => { await Q.post('/api/layouts/' + e.target.value + '/activate', {}); reload(); } }); layoutSel.style.width = 'auto';
    root.appendChild(h('div.page-head', h('div', h('h2', 'مرکز فرماندهی'), h('div.sub', 'وضعیت زندگی‌ات در یک نگاه')), h('div.actions', layoutSel,
      editing ? [Q.btn('چیدمان جدید', { cls: 'sm ghost', icon: 'plus', onclick: newLayout }), Q.btn('تغییر نام', { cls: 'sm ghost', icon: 'edit', onclick: renameLayout }), layouts.length > 1 ? Q.btn('حذف چیدمان', { cls: 'sm danger', icon: 'trash', onclick: delLayout }) : null, Q.btn('بازنشانی چیدمان', { cls: 'sm ghost', icon: 'restore', onclick: resetLayout })] : null,
      Q.btn(editing ? 'پایان' : 'شخصی‌سازی', { cls: editing ? 'primary sm' : 'ghost sm', icon: editing ? 'check' : 'layout', onclick: () => { editing = !editing; draw(); } }))));
    const grid = h('div.dash' + (editing ? '.editing' : '')); active.widgets.filter((w) => !w.hidden).forEach((w) => { const p = widgetPanel(w); p && grid.appendChild(p); });
    Q.dropZone(grid, { ordered: true, accept: () => editing, onDrop: (id, ev) => { const vis = active.widgets.filter((w) => !w.hidden); const moving = vis.find((w) => w.id === id); const rest = vis.filter((w) => w.id !== id); rest.splice(ev.index, 0, moving); const hid = active.widgets.filter((w) => w.hidden); active.widgets = rest.concat(hid); saveLayout(); draw(); } });
    // dragging only in edit mode
    Q.$$('[data-drag]', grid).forEach((p) => { if (!editing) p.removeAttribute('data-drag'); });
    root.appendChild(grid);
    const hidden = active.widgets.filter((w) => w.hidden); if (editing && hidden.length) root.appendChild(h('div.hidden-tray', h('span.muted', 'ویجت‌های مخفی:'), hidden.map((w) => Q.btn((W[w.id] || {}).title || w.id, { cls: 'sm ghost', icon: 'plus', onclick: () => { w.hidden = false; saveLayout(); draw(); } }))));
    if (editing) root.appendChild(h('p.muted', { style: { fontSize: '.8rem', marginTop: '10px' } }, 'تغییرات خودکار در چیدمان «' + active.name + '» ذخیره می‌شوند.'));
  }
  function nameModal(title, val, cb) { const i = h('input.input', { value: val || '', maxlength: 40 }); Q.modal({ title, size: 'sm', code: 'LAYOUT', body: [Q.field('نام چیدمان', i)], buttons: (m) => [Q.btn('تأیید', { cls: 'primary', onclick: async () => { if (!i.value.trim()) return; await cb(i.value.trim()); m.close(); } }), Q.btn('انصراف', { cls: 'ghost', onclick: () => m.close() })] }); }
  function newLayout() { nameModal('چیدمان جدید', '', async (n) => { await Q.post('/api/layouts', { name: n, widgets: active.widgets }); reload(); }); }
  function renameLayout() { nameModal('تغییر نام چیدمان', active.name, async (n) => { await Q.patch('/api/layouts/' + active.id, { name: n }); reload(); }); }
  async function delLayout() { if (await Q.confirm('چیدمان «' + active.name + '» حذف شود؟', { danger: true, okText: 'حذف' })) { await Q.delete('/api/layouts/' + active.id); reload(); } }
  async function resetLayout() { if (await Q.confirm('ترتیب و اندازه ویجت‌ها به حالت پیش‌فرض برگردد؟')) { active.widgets = ['welcome', 'character', 'missions', 'schedule', 'quests', 'habits', 'goals', 'focus', 'quick', 'weekly', 'eye', 'world'].map((id, i) => ({ id, size: ({ welcome: 'l', character: 'm', missions: 'm', schedule: 'm', quests: 'm', habits: 'm', goals: 'm', weekly: 'm' })[id] || 's', hidden: false })); await Q.patch('/api/layouts/' + active.id, { widgets: active.widgets }); draw(); } }

  await reload();
});
