/* Jalali calendar — month / week / day, DnD between days, filters, range */
Q.ready(async (root) => {
  const h = Q.h; let view = Q.store.get('cal.view', 'month'); let cursor = Q.todayISO(); let cat = ''; let sel = null; let range = null; let data = null;
  const show = Q.store.get('cal.show', { tasks: true, goals: true, quests: true, habits: true, journal: true, focus: true });
  const todayS = Q.todayISO();

  const bounds = () => {
    if (view === 'month') { const [jy, jm] = Q.jparts(cursor); const [a, b] = Q.jMonthRange(jy, jm); return [Q.weekStart(a), Q.addDays(Q.weekStart(b), 6)]; }
    if (view === 'week') { const s = Q.weekStart(cursor); return [s, Q.addDays(s, 6)]; }
    return [cursor, cursor];
  };
  async function load() { const [s, e] = bounds(); data = await Q.get('/api/calendar', { start: s, end: e, category_id: cat }); draw(); }
  Q.reload = load;
  const move = (n) => { if (view === 'month') { const [jy, jm] = Q.jparts(cursor); let y = jy, m = jm + n; while (m > 12) { m -= 12; y++; } while (m < 1) { m += 12; y--; } cursor = Q.iso(...Q.toGregorian(y, m, 1)); } else cursor = Q.addDays(cursor, n * (view === 'week' ? 7 : 1)); load(); };
  const title = () => { if (view === 'month') { const [jy, jm] = Q.jparts(cursor); return Q.MONTHS[jm - 1] + ' ' + Q.fa(jy); } if (view === 'week') { const s = Q.weekStart(cursor); return Q.jdate(s, { noYear: true }) + ' تا ' + Q.jdate(Q.addDays(s, 6)); } return Q.jdate(cursor, { weekday: true }); };

  const byDay = () => { const m = {}; if (show.tasks) data.tasks.forEach((t) => { const d = t.scheduled_date || (t.deadline || '').slice(0, 10); if (d) (m[d] = m[d] || []).push({ k: 'task', t }); });
    if (show.goals) data.goals.forEach((x) => x.target_date && (m[x.target_date] = m[x.target_date] || []).push({ k: 'goal', t: x })); if (show.quests) data.quests.forEach((x) => x.deadline && (m[x.deadline.slice(0, 10)] = m[x.deadline.slice(0, 10)] || []).push({ k: 'quest', t: x })); return m; };

  function evEl(it) {
    const t = it.t;
    if (it.k === 'goal') return h('div.ev.goal', { title: 'هدف: ' + t.title, onclick: (e) => { e.stopPropagation(); location.href = '/goals?open=' + t.id; } }, '🎯 ' + t.title);
    if (it.k === 'quest') return h('div.ev.quest', { title: 'Quest: ' + t.title, onclick: (e) => { e.stopPropagation(); location.href = '/quests'; } }, '⚑ ' + t.title);
    const el = h('div.ev' + (t.completed_at ? '.done' : ''), { tabindex: 0, style: { '--cc': t.category_color || 'var(--acc)' }, title: t.title, onclick: (e) => { e.stopPropagation(); Q.taskDetail(t.id, load); } }, (t.start_time ? Q.hm(t.start_time) + ' ' : '') + t.title);
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); Q.taskMenu(t, load, e.clientX, e.clientY); });
    if (t.scheduled_date) Q.draggable(el, { id: t.id, from: t.scheduled_date, calTask: true }); return el;
  }
  function cell(d, md, inMonth) {
    const items = md[d] || []; const info = data.days[d]; const [, jm, jd] = Q.jparts(d); const isFri = Q.persianIndex(d) === 6;
    const inRange = range && d >= range[0] && d <= range[1];
    const c = h('div.cal-cell' + (inMonth ? '' : '.out') + (d === todayS ? '.today' : '') + (sel === d ? '.sel' : '') + (inRange ? '.inrange' : '') + (isFri ? '.fri' : ''), { tabindex: 0, role: 'button', 'aria-label': Q.jdate(d, { weekday: true }) + '، ' + Q.fa(items.length) + ' رویداد',
      onclick: (e) => { if (e.shiftKey && sel) { range = d < sel ? [d, sel] : [sel, d]; draw(); return; } range = null; sel = d; draw(); },
      ondblclick: () => Q.forms.task({ defaults: { scheduled_date: d } }), onkeydown: (e) => { if (e.key === 'Enter') { sel = d; draw(); } } },
      h('div.dn', h('b', Q.fa(jd)), h('small', d.slice(8) === '01' || jd === 1 ? Q.MONTHS[jm - 1] : Q.fa(d.slice(8)))));
    if (info && info.overdue) c.appendChild(h('span.flag-over', { title: 'عقب‌افتاده' }, Q.icon('warn', 'sm'))); else if (info && info.complete) c.appendChild(h('span.flag-done', { title: 'همه انجام شد' }, Q.icon('check', 'sm')));
    items.slice(0, view === 'month' ? 3 : 20).forEach((it) => c.appendChild(evEl(it))); if (view === 'month' && items.length > 3) c.appendChild(h('div.muted', { style: { fontSize: '.64rem' } }, 'و ' + Q.fa(items.length - 3) + ' مورد دیگر'));
    const b = h('div.badges'); if (show.habits && data.habit_days[d]) b.appendChild(h('span.chip.ok', { title: 'عادت‌های انجام‌شده' }, Q.fa(data.habit_days[d]) + ' ✓'));
    if (show.focus && data.focus_days[d]) b.appendChild(h('span.chip.info', { title: 'تمرکز' }, Q.fa(Math.round(data.focus_days[d].m)) + 'د'));
    if (show.journal && data.journal_days[d]) b.appendChild(h('span.mood-dot.mood-' + (data.journal_days[d].mood || 'neutral'), { title: 'یادداشت' })); c.appendChild(b);
    Q.dropZone(c, { accept: (x) => x && x.calTask && x.from !== d, onDrop: async (x) => { try { await Q.patch('/api/tasks/' + x.id, { scheduled_date: d }); Q.toast('به ' + Q.jdate(d) + ' منتقل شد.', 'success'); } catch (e) { /* toast */ } load(); } });
    return c;
  }
  function monthView() {
    const [s, e] = bounds(); const md = byDay(); const [jy, jm] = Q.jparts(cursor); const days = []; for (let d = s; d <= e; d = Q.addDays(d, 1)) days.push(d);
    return h('div', h('div.cal-head', ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'].map((n) => h('div', n))), h('div.cal-grid', days.map((d) => { const [y, m] = Q.jparts(d); return cell(d, md, y === jy && m === jm); })));
  }
  function weekView() { const md = byDay(); const s = Q.weekStart(cursor); const days = Array.from({ length: 7 }, (_, i) => Q.addDays(s, i)); return h('div.week-cols', days.map((d) => h('div', h('div.muted', { style: { textAlign: 'center', fontSize: '.74rem', marginBottom: '4px' } }, Q.jdate(d, { weekday: true, noYear: true })), cell(d, md, true)))); }
  function dayView() {
    const md = byDay(); const items = md[cursor] || []; const tasks = items.filter((i) => i.k === 'task').map((i) => i.t);
    return h('div.split', h('section.panel', h('div.panel-h', h('h3', 'رویدادهای ' + Q.jdate(cursor))), items.length ? h('div.list', tasks.map((t) => Q.taskRow(Object.assign({ subtasks_total: 0 }, t), { onChange: load })), items.filter((i) => i.k !== 'task').map((i) => h('div.item', h('span', i.k === 'goal' ? '🎯' : '⚑'), h('div.t', h('div.ttl', i.t.title), h('div.meta', h('span.chip.ghost', i.k === 'goal' ? 'مهلت هدف' : 'مهلت Quest')))))) : Q.empty({ title: 'رویدادی نیست', text: 'برای این روز چیزی برنامه‌ریزی نشده.', action: { label: 'افزودن مأموریت', onclick: () => Q.forms.task({ defaults: { scheduled_date: cursor } }) } })),
      h('section.panel', h('div.panel-h', h('h3', 'خلاصه')), h('div.stack', stat('عادت‌های انجام‌شده', data.habit_days[cursor] || 0), stat('تمرکز (دقیقه)', Math.round((data.focus_days[cursor] || {}).m || 0)), stat('یادداشت', (data.journal_days[cursor] || {}).n || 0), Q.btn('برنامه‌ریز این روز', { cls: 'sm', onclick: () => { location.href = '/planner?date=' + cursor; } }))));
  }
  const stat = (k, v) => h('div.stat', h('div.k', k), h('div.v', Q.fa(v)));
  function sidePanel() {
    const d = range ? null : sel; if (!d && !range) return null; const md = byDay();
    if (range) { const tasks = []; for (let x = range[0]; x <= range[1]; x = Q.addDays(x, 1)) (md[x] || []).forEach((i) => i.k === 'task' && tasks.push(i.t)); return h('section.panel.accent', { style: { marginTop: '14px' } }, h('div.panel-h', h('h3', 'بازه ' + Q.jdate(range[0], { noYear: true }) + ' تا ' + Q.jdate(range[1], { noYear: true })), h('div.tools', Q.btn('بستن', { cls: 'xs ghost', onclick: () => { range = null; draw(); } }))), h('div.muted', Q.fa(tasks.length) + ' مأموریت · ' + Q.fa(tasks.filter((t) => t.completed_at).length) + ' انجام‌شده · ' + Q.dur(tasks.reduce((a, t) => a + t.duration_min, 0)))); }
    const items = (md[d] || []).filter((i) => i.k === 'task').map((i) => i.t);
    return h('section.panel', { style: { marginTop: '14px' } }, h('div.panel-h', h('div', h('div.code', 'DAY'), h('h3', Q.jdate(d, { weekday: true }))), h('div.tools', Q.btn('مأموریت', { cls: 'xs primary', icon: 'plus', onclick: () => Q.forms.task({ defaults: { scheduled_date: d } }) }), Q.btn('برنامه‌ریز', { cls: 'xs ghost', onclick: () => { location.href = '/planner?date=' + d; } }))), items.length ? h('div.list', items.map((t) => Q.taskRow(t, { onChange: load }))) : h('div.muted', 'مأموریتی برای این روز نیست. (دابل‌کلیک روی هر روز = افزودن)'));
  }
  function draw() {
    Q.clear(root);
    const goto = Q.dateInput({ value: cursor, clearable: false, onChange: (d) => { if (d) { cursor = d; sel = d; load(); } } });
    root.append(h('div.page-head', h('div', h('h2', 'تقویم'), h('div.sub', title())),
      h('div.actions', h('div.date-nav', Q.btn('', { cls: 'sm ghost icon', icon: 'chev-right', aria: 'قبلی', onclick: () => move(-1) }), h('div', { style: { width: '190px' }, title: 'رفتن به تاریخ' }, goto), Q.btn('', { cls: 'sm ghost icon', icon: 'chev-left', aria: 'بعدی', onclick: () => move(1) }), Q.btn('امروز', { cls: 'sm ghost', onclick: () => { cursor = todayS; sel = todayS; load(); } })),
        h('div.seg', [['month', 'ماه'], ['week', 'هفته'], ['day', 'روز']].map(([k, l]) => h('button' + (view === k ? '.on' : ''), { type: 'button', onclick: () => { view = k; Q.store.set('cal.view', k); load(); } }, l))),
        Q.btn('مأموریت جدید', { cls: 'primary sm', icon: 'plus', onclick: () => Q.forms.task({ defaults: { scheduled_date: sel || cursor } }) }))));
    const catS = Q.select([['', 'همه دسته‌ها'], ...Q.cats.map((c) => [c.id, c.name])], cat); catS.addEventListener('change', () => { cat = catS.value; load(); });
    root.appendChild(h('div.filters', catS, [['tasks', 'مأموریت'], ['goals', 'اهداف'], ['quests', 'Quest'], ['habits', 'عادت'], ['focus', 'تمرکز'], ['journal', 'یادداشت']].map(([k, l]) => Q.switchEl(l, show[k], (v) => { show[k] = v; Q.store.set('cal.show', show); draw(); })), h('span.muted', { style: { fontSize: '.72rem' } }, 'Shift+کلیک = انتخاب بازه · بکش و رها کن = جابه‌جایی مأموریت')));
    root.appendChild(view === 'month' ? monthView() : view === 'week' ? weekView() : dayView()); const sp = view === 'day' ? null : sidePanel(); sp && root.appendChild(sp);
  }
  await load();
});
