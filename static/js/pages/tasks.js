/* Tasks — list / kanban, filters, bulk actions, archive */
Q.ready(async (root) => {
  const h = Q.h; const qs = new URLSearchParams(location.search);
  const ST = [['', 'همه فعال'], ['backlog', 'Backlog'], ['todo', 'To Do'], ['in_progress', 'In Progress'], ['completed', 'Completed'], ['archived', 'بایگانی']];
  const f = Object.assign({ q: '', status: '', category_id: '', priority: '', difficulty: '', tag: '', sort: 'priority', page: 1 }, Q.store.get('tasks.filters', {}));
  f.page = 1; let view = Q.store.get('tasks.view', 'list'); let data = null; const sel = new Set(); let selMode = false;

  async function load() {
    const p = Object.assign({}, f, { view, per_page: view === 'kanban' ? 200 : 40 }); if (view === 'kanban' && !p.status) p.status = 'backlog,todo,in_progress,completed';
    data = await Q.get('/api/tasks', p); draw();
  }
  Q.reload = load;
  const persist = () => Q.store.set('tasks.filters', Object.assign({}, f, { q: '', page: 1 }));
  const set = (k, v) => { f[k] = v; f.page = 1; persist(); load(); };

  function filters() {
    const q = h('input.input', { type: 'search', placeholder: 'جستجو در عنوان و توضیحات…', value: f.q, 'aria-label': 'جستجو', oninput: Q.debounce((e) => { f.q = e.target.value; f.page = 1; load(); }, 300) });
    const sel_ = (k, opts) => { const s = Q.select(opts, f[k], { 'aria-label': k }); s.addEventListener('change', () => set(k, s.value)); return s; };
    return h('div.filters', q, sel_('status', ST), sel_('category_id', [['', 'همه دسته‌ها'], ...Q.cats.map((c) => [c.id, c.name])]), sel_('priority', [['', 'همه اولویت‌ها'], [1, 'کم'], [2, 'متوسط'], [3, 'بالا'], [4, 'فوری']]), sel_('difficulty', [['', 'همه سختی‌ها'], ['easy', 'ساده'], ['medium', 'متوسط'], ['hard', 'دشوار']]),
      sel_('tag', [['', 'همه تگ‌ها'], ...Q.tags.map((t) => [t.name || t, t.name || t])]), sel_('sort', [['priority', 'مرتب‌سازی: اولویت'], ['scheduled', 'تاریخ'], ['deadline', 'مهلت'], ['created', 'جدیدترین'], ['title', 'عنوان'], ['manual', 'دستی']]),
      Q.btn('پاک‌کردن فیلترها', { cls: 'ghost sm', onclick: () => { Object.assign(f, { q: '', status: '', category_id: '', priority: '', difficulty: '', tag: '', sort: 'priority', page: 1 }); persist(); load(); } }));
  }
  function bulkBar() {
    if (!selMode) return null;
    const ids = () => [...sel]; const act = async (action, extra, msg) => { if (!sel.size) return Q.toast('ابتدا چند مأموریت را انتخاب کن.', 'warn'); if (!await Q.confirm(msg + ' (' + Q.fa(sel.size) + ' مورد)', { title: 'تأیید عملیات گروهی', danger: action === 'delete', okText: 'تأیید' })) return; await Q.post('/api/tasks/bulk', Object.assign({ action, ids: ids(), confirmed: true }, extra)); sel.clear(); Q.toast('انجام شد.', 'success'); load(); };
    return h('div.panel.tight.accent', { style: { marginBottom: '12px' } }, h('div.row.wrap', h('b', Q.fa(sel.size) + ' انتخاب‌شده'),
      Q.btn('انجام شد', { cls: 'sm', icon: 'check', onclick: () => act('complete', {}, 'این مأموریت‌ها کامل شوند؟') }), Q.btn('انتقال به امروز', { cls: 'sm', onclick: () => act('schedule', { date: Q.todayISO() }, 'به امروز منتقل شوند؟') }),
      Q.btn('بایگانی', { cls: 'sm', icon: 'archive', onclick: () => act('archive', {}, 'بایگانی شوند؟') }), Q.btn('حذف', { cls: 'sm danger', icon: 'trash', onclick: () => act('delete', {}, 'برای همیشه حذف شوند؟ (XP قبلی حفظ می‌شود)') }),
      Q.btn('لغو انتخاب', { cls: 'sm ghost', onclick: () => { sel.clear(); selMode = false; draw(); } })));
  }
  function listView() {
    if (!data.items.length) return Q.empty({ title: f.status === 'archived' ? 'بایگانی خالی است' : 'مأموریتی پیدا نشد', text: 'فیلترها را تغییر بده یا یک مأموریت تازه بساز.', action: { label: 'مأموریت جدید', onclick: () => Q.forms.task() } });
    const list = h('div.list');
    data.items.forEach((t) => {
      const row = Q.taskRow(t, { onChange: load, draggable: f.sort === 'manual' });
      if (selMode) { const c = h('input', { type: 'checkbox', checked: sel.has(t.id), 'aria-label': 'انتخاب ' + t.title, onclick: (e) => { e.stopPropagation(); e.target.checked ? sel.add(t.id) : sel.delete(t.id); draw(); } }); row.prepend(c); }
      if (t.status === 'archived') row.appendChild(Q.btn('بازگردانی', { cls: 'xs', icon: 'restore', onclick: async (e) => { e.stopPropagation(); await Q.post('/api/tasks/' + t.id + '/restore', {}); Q.toast('بازگردانی شد.', 'success'); load(); } }));
      if (f.sort === 'manual') Q.draggable(row, { id: t.id, from: 'list' }); list.appendChild(row);
    });
    if (f.sort === 'manual') Q.dropZone(list, { ordered: true, accept: (d) => d && d.from === 'list', onDrop: async (d, ev) => { const ids = data.items.map((t) => t.id).filter((x) => x !== d.id); ids.splice(ev.index, 0, d.id); await Q.post('/api/tasks/reorder', { ids }); load(); } });
    const pages = Math.ceil(data.total / data.per_page);
    return h('div', h('section.panel.flat', list), pages > 1 ? h('div.row', { style: { justifyContent: 'center', marginTop: '14px' } }, Q.btn('قبلی', { cls: 'sm ghost', disabled: f.page <= 1, onclick: () => { f.page--; load(); } }), h('span.muted.mono', Q.fa(f.page + ' / ' + pages)), Q.btn('بعدی', { cls: 'sm ghost', disabled: f.page >= pages, onclick: () => { f.page++; load(); } })) : null);
  }
  function kanbanView() {
    const cols = [['backlog', 'Backlog'], ['todo', 'To Do'], ['in_progress', 'In Progress'], ['completed', 'Completed']]; const board = h('div.kanban');
    cols.forEach(([st, label]) => {
      const items = data.items.filter((t) => t.status === st); const body = h('div.kcol-b');
      items.forEach((t) => { const c = h('div.kcard', { tabindex: 0, onclick: () => Q.taskDetail(t.id, load), style: { borderInlineStart: '3px solid ' + (t.category_color || 'var(--line-2)') } }, h('div.row', h('span.grip', Q.icon('drag', 'sm')), h('div.ttl.grow', t.title)), h('div.row.wrap', Q.prio(t.priority), t.scheduled_date ? h('span.chip.ghost', Q.jdate(t.scheduled_date, { noYear: true })) : h('span.chip.ghost', 'بدون تاریخ'), t.overdue ? h('span.chip.warn', 'عقب‌افتاده') : null)); c.addEventListener('contextmenu', (e) => { e.preventDefault(); Q.taskMenu(t, load, e.clientX, e.clientY); }); Q.draggable(c, { id: t.id, status: t.status }); body.appendChild(c); });
      if (!items.length) body.appendChild(h('div.muted', { style: { textAlign: 'center', padding: '14px 0', fontSize: '.78rem' } }, 'خالی'));
      Q.dropZone(body, { accept: (d) => d && d.status !== st, onDrop: async (d) => { await Q.post('/api/tasks/' + d.id + '/status', { status: st }); load(); } });
      board.appendChild(h('div.kcol', h('div.kcol-h', label, h('span.n', Q.fa(items.length))), body));
    }); return board;
  }
  function draw() {
    Q.clear(root);
    root.append(h('div.page-head', h('div', h('h2', 'مأموریت‌ها'), h('div.sub', Q.fa(data.total) + ' مورد' + (f.status === 'archived' ? ' در بایگانی' : ''))),
      h('div.actions', h('div.seg', [['list', 'List', 'list'], ['kanban', 'Kanban', 'kanban']].map(([k, l, ic]) => h('button' + (view === k ? '.on' : ''), { type: 'button', onclick: () => { view = k; Q.store.set('tasks.view', k); load(); } }, Q.icon(ic, 'sm'), l))),
        view === 'list' ? Q.btn(selMode ? 'پایان انتخاب' : 'انتخاب گروهی', { cls: 'sm ghost', icon: 'check', onclick: () => { selMode = !selMode; sel.clear(); draw(); } }) : null,
        Q.btn('مأموریت جدید', { cls: 'primary sm', icon: 'plus', onclick: () => Q.forms.task() }))), filters());
    const b = bulkBar(); b && root.appendChild(b);
    root.appendChild(view === 'kanban' ? kanbanView() : listView());
  }
  await load();
  const open = +qs.get('open'); if (open) Q.taskDetail(open, load);
});
