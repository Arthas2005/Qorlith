/* Daily Planner — timeline / list / kanban / overview */
Q.ready(async (root) => {
  const h = Q.h; const qs = new URLSearchParams(location.search);
  let date = qs.get('date') || Q.todayISO(), view = Q.store.get('planner.view', 'timeline'), data = null;
  const STATUS_COLS = [['backlog', 'Backlog'], ['todo', 'To Do'], ['in_progress', 'In Progress'], ['completed', 'Completed']];
  const m2t = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); const t2m = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5);

  async function load() { data = await Q.get('/api/planner', { date }); draw(); }
  Q.reload = load;
  const setDate = (d) => { date = d; history.replaceState(null, '', '/planner?date=' + d); load(); };

  function head() {
    const dp = Q.dateInput({ value: date, clearable: false, onChange: (d) => d && setDate(d) });
    return h('div.page-head', h('div', h('h2', 'برنامه‌ریز روزانه'), h('div.sub', Q.jdate(date, { weekday: true }) + (data.is_today ? ' — امروز' : ''))),
      h('div.actions', h('div.date-nav', Q.btn('', { cls: 'sm ghost icon', icon: 'chev-right', aria: 'روز قبل', onclick: () => setDate(Q.addDays(date, -1)) }), h('div', { style: { width: '210px' } }, dp), Q.btn('', { cls: 'sm ghost icon', icon: 'chev-left', aria: 'روز بعد', onclick: () => setDate(Q.addDays(date, 1)) }), Q.btn('امروز', { cls: 'sm ghost', onclick: () => setDate(Q.todayISO()) })),
        h('div.seg', [['timeline', 'Timeline', 'timeline'], ['list', 'List', 'list'], ['kanban', 'Kanban', 'kanban'], ['overview', 'Overview', 'command']].map(([k, l, ic]) => h('button' + (view === k ? '.on' : ''), { type: 'button', onclick: () => { view = k; Q.store.set('planner.view', k); draw(); } }, Q.icon(ic, 'sm'), l))),
        Q.btn('مأموریت جدید', { cls: 'primary sm', icon: 'plus', onclick: () => Q.forms.task({ defaults: { scheduled_date: date } }) })));
  }

  function capacityPanel() {
    const pct = 100 * data.planned / Math.max(1, data.capacity); const over = data.planned > data.capacity;
    return h('section.panel' + (over ? '.accent' : ''), h('div.panel-h', Q.icon('clock'), h('div', h('div.code', 'CAPACITY'), h('h3', 'ظرفیت روز'))),
      h('div.row', { style: { gap: '16px' } }, Q.ring(Math.min(100, pct), 84, Q.fa(Math.round(pct)) + '٪', 7), h('div.grow', h('div.cap-bar', h('div.nums', h('span', 'برنامه: ' + Q.dur(data.planned)), h('span', 'ظرفیت: ' + Q.dur(data.capacity))), Q.bar(Math.min(100, pct), over ? '' : 'info')),
        h('div', { style: { marginTop: '8px' } }, over ? h('span.chip.warn', Q.icon('warn', 'sm'), 'بیش از ظرفیت: ' + Q.dur(data.planned - data.capacity)) : h('span.chip.ok', 'زمان آزاد: ' + Q.dur(data.free)), data.conflicts.length ? h('span.chip.warn', { style: { marginInlineStart: '6px' } }, Q.fa(data.conflicts.length) + ' تداخل ساعتی') : null),
        h('div.muted', { style: { fontSize: '.74rem', marginTop: '6px' } }, 'انجام‌شده: ' + Q.dur(data.done_min) + ' · تمرکز: ' + Q.dur(data.focus.minutes)))));
  }
  function overduePanel() {
    if (!data.overdue.length) return null;
    return h('section.panel', h('div.panel-h', Q.icon('warn'), h('div', h('div.code', 'OVERDUE'), h('h3', 'کارهای عقب‌افتاده (' + Q.fa(data.overdue.length) + ')')), h('div.tools', Q.btn('همه به این روز', { cls: 'xs ghost', onclick: async () => { if (await Q.confirm(Q.fa(data.overdue.length) + ' کار عقب‌افتاده به ' + Q.jdate(date) + ' منتقل شوند؟', { title: 'برنامه‌ریزی مجدد گروهی', okText: 'منتقل کن' })) { await Q.post('/api/tasks/bulk', { action: 'schedule', ids: data.overdue.map((t) => t.id), date, confirmed: true }); Q.toast('منتقل شد.', 'success'); load(); } } }))),
      h('div.list', { style: { maxHeight: '260px', overflowY: 'auto' } }, data.overdue.map((t) => Q.taskRow(t, { onChange: load }))));
  }
  function unschedPanel() {
    const list = data.unscheduled; if (!list.length) return null;
    return h('section.panel', h('div.panel-h', Q.icon('list'), h('div', h('div.code', 'BACKLOG'), h('h3', 'بدون تاریخ (' + Q.fa(list.length) + ')')), h('div.tools', h('span.muted', { style: { fontSize: '.7rem' } }, 'بکش روی تایم‌لاین'))),
      h('div.list', { style: { maxHeight: '260px', overflowY: 'auto' } }, list.map((t) => { const r = Q.taskRow(t, { onChange: load, draggable: true }); Q.draggable(r, { id: t.id, from: 'un', dur: t.duration_min }); return r; })));
  }

  /* ------------------------------------------------------------ timeline */
  function timelineView() {
    const timed = data.tasks.filter((t) => t.start_time); const loose = data.tasks.filter((t) => !t.start_time);
    let sh = 6, eh = 23; timed.forEach((t) => { sh = Math.min(sh, Math.floor(t2m(t.start_time) / 60)); eh = Math.max(eh, Math.min(24, Math.ceil((t2m(t.start_time) + t.duration_min) / 60))); }); sh = Math.max(0, sh);
    const H = (eh - sh) * 60; const hours = h('div.hours', Array.from({ length: eh - sh }, (_, i) => h('div', Q.fa(String(sh + i).padStart(2, '0') + ':۰۰')))); const lane = h('div.lane', { style: { height: H + 'px' } });
    // overlap columns
    const sorted = timed.slice().sort((a, b) => t2m(a.start_time) - t2m(b.start_time)); const cols = [];
    sorted.forEach((t) => { const s = t2m(t.start_time), e = s + t.duration_min; let c = cols.findIndex((end) => end <= s); if (c < 0) { c = cols.length; cols.push(0); } cols[c] = e; t._c = c; });
    const conflictIds = new Set(data.conflicts.flat()); const total = Math.max(1, cols.length);
    sorted.forEach((t) => {
      const s = t2m(t.start_time) - sh * 60; const dur = Math.max(20, t.duration_min); const col = t._c; const wPct = 100 / total;
      const blk = h('div.tl-block' + (t.completed_at ? '.done' : '') + (conflictIds.has(t.id) ? '.conflict' : ''), { tabindex: 0, style: { top: s + 'px', height: dur + 'px', '--cc': t.category_color || 'var(--acc)', insetInlineStart: (col * wPct) + '%', insetInlineEnd: 'auto', width: 'calc(' + wPct + '% - 8px)' }, 'aria-label': t.title },
        h('div.ttl', t.title), h('div.tm', Q.hm(t.start_time) + (t.end_time ? '–' + Q.hm(t.end_time) : '')), h('div.rz', { 'aria-hidden': true }));
      attachBlockDrag(blk, t, sh, lane); lane.appendChild(blk);
      blk.addEventListener('keydown', (e) => { if (e.key === 'Enter') Q.taskDetail(t.id, load); });
      blk.addEventListener('contextmenu', (e) => { e.preventDefault(); Q.taskMenu(t, load, e.clientX, e.clientY); });
    });
    if (data.is_today) { const n = Q.nowInTz().time; const nm = t2m(n) - sh * 60; if (nm >= 0 && nm <= H) lane.appendChild(h('div.nowline', { style: { top: nm + 'px' } })); }
    lane.addEventListener('click', (e) => { if (e.target !== lane) return; const r = lane.getBoundingClientRect(); const min = Math.round((e.clientY - r.top) / 15) * 15 + sh * 60; Q.forms.task({ defaults: { scheduled_date: date, start_time: m2t(Math.min(min, 1380)) } }); });
    const zone = { accept: (d) => d && d.id, onDrop: async (d) => { const r = lane.getBoundingClientRect(); const min = Math.max(sh * 60, Math.min(1380, Math.round((zone.y - r.top) / 15) * 15 + sh * 60)); const end = Math.min(1439, min + (d.dur || 30)); await Q.patch('/api/tasks/' + d.id, { scheduled_date: date, start_time: m2t(min), end_time: m2t(end) }); load(); } }; Q.dropZone(lane, zone);
    const free = freeGaps(timed, sh, eh);
    const side = h('div.stack', h('section.panel.tight', h('div.panel-h', Q.icon('list'), h('h3', 'بدون ساعت (' + Q.fa(loose.length) + ')')), loose.length ? h('div.list', loose.map((t) => { const r = Q.taskRow(t, { onChange: load, draggable: true }); Q.draggable(r, { id: t.id, from: 'day', dur: t.duration_min }); return r; })) : h('div.muted', { style: { fontSize: '.82rem' } }, 'همه کارهای امروز ساعت دارند. کارهای بدون تاریخ را می‌توانی به تایم‌لاین بکشی.')),
      h('section.panel.tight', h('div.panel-h', Q.icon('clock'), h('h3', 'زمان‌های آزاد')), free.length ? h('div.stack.sm', free.map((g) => h('button.btn.ghost.sm', { type: 'button', onclick: () => Q.forms.task({ defaults: { scheduled_date: date, start_time: m2t(g[0]), duration_min: Math.min(60, g[1] - g[0]) } }) }, h('span.mono.ltr', Q.fa(m2t(g[0]) + '–' + m2t(g[1]))), h('span.muted', Q.dur(g[1] - g[0]))))) : h('div.muted', { style: { fontSize: '.82rem' } }, 'بازه آزادی بین ۸ تا ۲۲ نمانده.')));
    return h('div.split', h('div.tline', hours, lane), side);
  }
  function freeGaps(timed, sh, eh) {
    const iv = timed.map((t) => [t2m(t.start_time), t2m(t.start_time) + t.duration_min]).sort((a, b) => a[0] - b[0]); const gaps = []; let cur = 8 * 60; const end = 22 * 60;
    iv.forEach(([s, e]) => { if (s - cur >= 30 && s > cur) gaps.push([cur, Math.min(s, end)]); cur = Math.max(cur, e); }); if (end - cur >= 30) gaps.push([cur, end]); return gaps.filter((g) => g[0] < end).slice(0, 6);
  }
  function attachBlockDrag(blk, t, sh, lane) {
    let st = null; const snap = (v) => Math.round(v / 15) * 15;
    blk.addEventListener('pointerdown', (e) => { if (e.button) return; const resize = e.target.classList.contains('rz'); st = { y: e.clientY, top: parseFloat(blk.style.top), h: parseFloat(blk.style.height), resize, moved: false }; blk.setPointerCapture(e.pointerId); e.stopPropagation(); });
    blk.addEventListener('pointermove', (e) => { if (!st) return; const dy = e.clientY - st.y; if (Math.abs(dy) > 4) st.moved = true; if (!st.moved) return; if (st.resize) blk.style.height = Math.max(20, snap(st.h + dy)) + 'px'; else blk.style.top = Math.max(0, snap(st.top + dy)) + 'px'; });
    blk.addEventListener('pointerup', async (e) => { if (!st) return; const s = st; st = null; try { blk.releasePointerCapture(e.pointerId); } catch (x) { /* ignore */ } if (!s.moved) { Q.taskDetail(t.id, load); return; }
      const start = Math.round(parseFloat(blk.style.top)) + sh * 60, dur = Math.round(parseFloat(blk.style.height)); const end = Math.min(1439, start + dur);
      try { await Q.patch('/api/tasks/' + t.id, { start_time: m2t(start), end_time: m2t(end) }); } catch (x) { /* toast */ } load(); });
    blk.addEventListener('click', (e) => e.stopPropagation());
  }

  /* ---------------------------------------------------------------- list */
  function listView() {
    const box = h('section.panel', h('div.panel-h', Q.icon('list'), h('div', h('div.code', 'DAY LIST'), h('h3', 'کارهای این روز')), h('div.tools', h('span.muted', { style: { fontSize: '.72rem' } }, 'برای تغییر ترتیب بکش'))));
    if (!data.tasks.length) { box.appendChild(Q.empty({ title: 'برای این روز برنامه‌ای نیست', text: 'یک مأموریت اضافه کن یا از کارهای بدون تاریخ بکش.', action: { label: 'مأموریت جدید', onclick: () => Q.forms.task({ defaults: { scheduled_date: date } }) } })); return box; }
    const list = h('div.list'); data.tasks.forEach((t) => { const r = Q.taskRow(t, { onChange: load, draggable: true }); Q.draggable(r, { id: t.id, from: 'list' }); list.appendChild(r); });
    Q.dropZone(list, { ordered: true, accept: (d) => d && d.from === 'list', onDrop: async (d, ev) => { const ids = data.tasks.map((t) => t.id).filter((x) => x !== d.id); ids.splice(ev.index, 0, d.id); await Q.post('/api/tasks/reorder', { ids }); load(); } });
    box.appendChild(list);
    if (data.habits.length) box.append(h('div.hline', 'HABITS'), h('div.list', data.habits.map((hb) => { const done = hb.log && hb.log.value >= hb.target_value; return h('div.item' + (done ? '.done' : ''), h('button.cbx' + (done ? '.on' : ''), { type: 'button', role: 'checkbox', 'aria-checked': !!done, 'aria-label': hb.title, onclick: async () => { await Q.habitLog(hb, date, done ? 0 : hb.target_value); load(); } }, (() => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.innerHTML = '<path d="m4 12.5 5 5L20 6.5"/>'; return s; })()), h('span', { style: { color: hb.color } }, Q.icon(hb.icon)), h('div.t', h('div.ttl', hb.title))); })));
    return box;
  }

  /* -------------------------------------------------------------- kanban */
  function kanbanView() {
    const all = data.tasks.concat(data.overdue.filter((o) => !data.tasks.some((t) => t.id === o.id)));
    const board = h('div.kanban');
    STATUS_COLS.forEach(([st, label]) => {
      const items = all.filter((t) => t.status === st); const body = h('div.kcol-b');
      items.forEach((t) => { const card = h('div.kcard', { tabindex: 0, onclick: () => Q.taskDetail(t.id, load), style: { borderInlineStart: '3px solid ' + (t.category_color || 'var(--line-2)') } }, h('div.row', h('span.grip', Q.icon('drag', 'sm')), h('div.ttl.grow', t.title)), h('div.row.wrap', Q.prio(t.priority), t.start_time ? h('span.chip.ghost.mono', Q.hm(t.start_time)) : null, h('span.chip.ghost', Q.dur(t.duration_min)), t.overdue ? h('span.chip.warn', 'عقب‌افتاده') : null)); card.addEventListener('contextmenu', (e) => { e.preventDefault(); Q.taskMenu(t, load, e.clientX, e.clientY); }); Q.draggable(card, { id: t.id, status: t.status }); body.appendChild(card); });
      if (!items.length) body.appendChild(h('div.muted', { style: { fontSize: '.78rem', textAlign: 'center', padding: '14px 0' } }, 'خالی'));
      Q.dropZone(body, { ordered: false, accept: (d) => d && d.status && d.status !== st, onDrop: async (d) => { try { await Q.post('/api/tasks/' + d.id + '/status', { status: st }); } catch (e) { /* toast */ } load(); } });
      board.appendChild(h('div.kcol', h('div.kcol-h', label, h('span.n', Q.fa(items.length))), body));
    });
    return board;
  }

  /* ------------------------------------------------------------ overview */
  function overviewView() {
    const done = data.tasks.filter((t) => t.completed_at).length; const total = data.tasks.length; const byCat = {};
    data.tasks.forEach((t) => { const k = t.category_name || 'بدون دسته'; byCat[k] = byCat[k] || { n: 0, min: 0, c: t.category_color || '#858B96' }; byCat[k].n++; byCat[k].min += t.duration_min; });
    const habitsDone = data.habits.filter((x) => x.log && x.log.value >= x.target_value).length;
    return h('div.grid.g-3', h('section.panel', h('div.panel-h', h('h3', 'پیشرفت روز')), h('div.row', { style: { gap: '16px' } }, Q.ring(total ? 100 * done / total : 0, 96, Q.fa(done + '/' + total), 8), h('div.stack.sm', h('div.stat', h('div.k', 'COMPLETED'), h('div.v', Q.fa(done), h('small', ' کار'))), h('div.stat', h('div.k', 'DONE TIME'), h('div.s', Q.dur(data.done_min)))))),
      h('section.panel', h('div.panel-h', h('h3', 'عادت‌ها و تمرکز')), h('div.stack', h('div.stat', h('div.k', 'HABITS'), h('div.v', Q.fa(habitsDone + '/' + data.habits.length))), h('div.stat', h('div.k', 'FOCUS'), h('div.v', Q.fa(data.focus.minutes), h('small', ' دقیقه · ' + Q.fa(data.focus.sessions) + ' جلسه'))))),
      h('section.panel', h('div.panel-h', h('h3', 'زمان')), h('div.stack', h('div.stat', h('div.k', 'PLANNED'), h('div.v', Q.dur(data.planned))), h('div.stat', h('div.k', 'FREE'), h('div.v', { class: data.free ? 'ok-c' : 'warn-c' }, Q.dur(data.free))))),
      h('section.panel.span-all', h('div.panel-h', h('h3', 'توزیع بر اساس دسته')), Object.keys(byCat).length ? h('div.stack', Object.entries(byCat).sort((a, b) => b[1].min - a[1].min).map(([k, v]) => h('div', h('div.row.between', h('span', h('i.sw', { style: { display: 'inline-block', width: '8px', height: '8px', background: v.c, marginInlineEnd: '8px' } }), k), h('span.muted.mono', Q.fa(v.n) + ' کار · ' + Q.dur(v.min))), h('div.bar.thin', h('i', { style: { width: Math.min(100, 100 * v.min / Math.max(1, data.planned)) + '%', background: v.c } }))))) : h('div.muted', 'برای این روز داده‌ای نیست.')));
  }

  function draw() {
    Q.clear(root); root.appendChild(head());
    const tip = Q.tip('planner', 'اگر برنامه روز از ظرفیت روزانه‌ات بیشتر شود، قبل از ثبت هشدار می‌گیری. ظرفیت را در تنظیمات تغییر بده. در تایم‌لاین کارها را بکش یا از لبه پایین اندازه‌شان را تغییر بده.'); tip && root.appendChild(tip);
    root.appendChild(h('div.grid.g-3', { style: { marginBottom: '16px' } }, capacityPanel(), overduePanel(), unschedPanel()));
    root.appendChild(view === 'timeline' ? timelineView() : view === 'list' ? listView() : view === 'kanban' ? kanbanView() : overviewView());
  }
  await load();
});
