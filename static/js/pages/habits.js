/* Habits — grid / weekly / monthly heatmap / progress chart. Streaks never shame. */
Q.ready(async (root) => {
  const h = Q.h; const qs = new URLSearchParams(location.search); let view = Q.store.get('habits.view', 'grid'); let tab = 'active'; let habits = []; let detail = {}; let sel = null;
  const today = Q.todayISO(); const pyWd = (d) => String((Q.weekday(d) + 6) % 7);
  const sched = (hb, d) => (hb.weekdays || '0123456').includes(pyWd(d));
  const full = (hb, l) => l && l.value >= hb.target_value;

  async function load() {
    habits = await Q.get('/api/habits', { status: tab });
    const ds = await Promise.all(habits.map((x) => Q.get('/api/habits/' + x.id, null, { silent: true }).catch(() => null))); detail = {}; ds.forEach((d) => { if (d) detail[d.id] = d; });
    if (!sel || !habits.some((x) => x.id === sel)) sel = habits[0] && habits[0].id; draw();
  }
  Q.reload = load;
  const logMap = (id) => { const m = {}; ((detail[id] || {}).logs || []).forEach((l) => { m[l.log_date] = l; }); return m; };
  async function toggle(hb, d) {
    if (d > today) return Q.toast('برای روزهای آینده نمی‌شود ثبت کرد.', 'warn'); const l = logMap(hb.id)[d];
    if (hb.target_value > 1 && !full(hb, l)) return Q.habitPrompt(hb, d, load);
    await Q.habitLog(hb, d, full(hb, l) ? 0 : hb.target_value); load();
  }
  const menu = (hb, el) => Q.menuAt(el, [{ label: 'ویرایش', icon: 'edit', onClick: () => Q.forms.habit({ habit: hb, onSaved: load }) },
    hb.status === 'active' ? { label: 'توقف موقت', icon: 'pause', onClick: async () => { await Q.patch('/api/habits/' + hb.id, { status: 'paused' }); load(); } } : { label: 'فعال‌سازی', icon: 'play', onClick: async () => { await Q.patch('/api/habits/' + hb.id, { status: 'active' }); load(); } },
    hb.status !== 'archived' ? { label: 'بایگانی', icon: 'archive', onClick: async () => { await Q.patch('/api/habits/' + hb.id, { status: 'archived' }); load(); } } : null, { sep: true },
    { label: 'حذف', icon: 'trash', danger: true, onClick: async () => { if (await Q.confirm('عادت «' + hb.title + '» حذف شود؟', { danger: true, okText: 'حذف', detail: 'ثبت‌های این عادت پاک می‌شود. XP قبلاً دریافت‌شده حفظ می‌شود.' })) { await Q.delete('/api/habits/' + hb.id); load(); } } }]);
  const nameCell = (hb) => h('div.hn', h('span', { style: { color: hb.color } }, Q.icon(hb.icon || 'bolt')), h('div', h('div', { style: { fontWeight: 700, fontSize: '.88rem' } }, hb.title), h('div.muted', { style: { fontSize: '.68rem' } }, hb.streak ? Q.fa(hb.streak) + ' روز پیاپی · ' : 'شروع دوباره هر روز ممکن است · ', 'بهترین: ' + Q.fa(hb.best_streak))), h('button.btn.ghost.xs.icon', { type: 'button', 'aria-label': 'گزینه‌ها', onclick: (e) => menu(hb, e.currentTarget) }, Q.icon('more', 'sm')));
  const cellBtn = (hb, d, l) => { const on = full(hb, l), part = l && !on; const ok = sched(hb, d); return h('button.hc' + (on ? '.on' : '') + (part ? '.part' : '') + (ok ? '' : '.off-day') + (d === today ? '.today' : ''), { type: 'button', style: { '--hc': hb.color }, 'aria-label': hb.title + ' ' + Q.jdate(d) + (on ? ' انجام شد' : ''), 'aria-pressed': on, 'data-tip': Q.jdate(d, { weekday: true }) + (l ? ' — ' + Q.fa(l.value) : ''), disabled: d > today, onclick: () => toggle(hb, d), oncontextmenu: (e) => { e.preventDefault(); Q.habitPrompt(hb, d, load); } }, on ? '✓' : ''); };

  function gridView() {
    const N = innerWidth < 760 ? 7 : 21; const days = Array.from({ length: N }, (_, i) => Q.addDays(today, i - N + 1));
    const g = h('div.hgrid', { style: { gridTemplateColumns: 'minmax(0,1fr) repeat(' + N + ', 28px)' } }, h('div'), days.map((d) => h('div.hd', Q.fa(Q.jparts(d)[2]))));
    habits.forEach((hb) => { const lm = logMap(hb.id); g.appendChild(nameCell(hb)); days.forEach((d) => g.appendChild(cellBtn(hb, d, lm[d]))); });
    return h('section.panel', h('div.panel-h', h('h3', 'گرید ' + Q.fa(N) + ' روز اخیر'), h('div.tools', h('span.muted', { style: { fontSize: '.7rem' } }, 'کلیک = ثبت · نگه‌داشتن/کلیک راست = مقدار و یادداشت'))), h('div.xscroll', g));
  }
  function weekView() {
    const s = Q.weekStart(today); const days = Array.from({ length: 7 }, (_, i) => Q.addDays(s, i)); const names = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'];
    const g = h('div.hgrid', { style: { gridTemplateColumns: 'minmax(0,1fr) repeat(7, 30px) 44px' } }, h('div'), days.map((d, i) => h('div.hd', names[i])), h('div.hd', 'هفته'));
    habits.forEach((hb) => { const lm = logMap(hb.id); g.appendChild(nameCell(hb)); let n = 0, need = 0; days.forEach((d) => { if (sched(hb, d) && d <= today) need++; if (full(hb, lm[d])) n++; g.appendChild(cellBtn(hb, d, lm[d])); }); g.appendChild(h('div.mono', { style: { fontSize: '.78rem', textAlign: 'center' } }, Q.fa(n) + (hb.weekly_target ? ' / ' + Q.fa(hb.weekly_target) : ' / ' + Q.fa(days.filter((d) => sched(hb, d)).length)))); });
    return h('section.panel', h('div.panel-h', h('h3', 'این هفته (' + Q.jdate(s, { noYear: true }) + ')')), h('div.xscroll', g));
  }
  function monthView() {
    const hb = habits.find((x) => x.id === sel); if (!hb) return null; const [jy, jm] = Q.jparts(today); const [a, b] = Q.jMonthRange(jy, jm); const lm = logMap(hb.id); const lead = Q.persianIndex(a);
    const grid = h('div.mheat', { style: { '--hc': hb.color } }, Array.from({ length: lead }, () => h('div')));
    let done = 0, need = 0; for (let d = a; d <= b; d = Q.addDays(d, 1)) { const l = lm[d]; const on = full(hb, l); const ok = sched(hb, d); if (ok && d <= today) need++; if (on) done++; grid.appendChild(h('button.c' + (on ? '.on' : '') + (l && !on ? '.part' : '') + (!ok ? '.skip' : '') + (d > today ? '.fut' : ''), { type: 'button', disabled: d > today, 'aria-label': Q.jdate(d), 'data-tip': Q.jdate(d), style: { border: 0, cursor: d > today ? 'default' : 'pointer', font: 'inherit', color: on ? '#000' : 'var(--text-2)' }, onclick: () => toggle(hb, d) }, Q.fa(Q.jparts(d)[2]))); }
    return h('section.panel', h('div.panel-h', h('div', h('div.code', 'MONTH'), h('h3', hb.title + ' — ' + Q.MONTHS[jm - 1] + ' ' + Q.fa(jy))), h('div.tools', picker())), h('div.row', { style: { gap: '24px', alignItems: 'flex-start' } }, h('div.grow', grid), h('div.stack', h('div.stat', h('div.k', 'DONE'), h('div.v', Q.fa(done + '/' + need))), h('div.stat', h('div.k', 'RATE 30D'), h('div.v', Q.fa(Math.round(hb.rate30)) + '٪')), h('div.stat', h('div.k', 'STREAK'), h('div.v', Q.fa(hb.streak))))));
  }
  const picker = () => { const s = Q.select(habits.map((x) => [x.id, x.title]), sel); s.addEventListener('change', () => { sel = +s.value; draw(); }); return s; };
  function chartView() {
    const hb = habits.find((x) => x.id === sel); const cv = h('canvas', { 'aria-label': 'نمودار پیشرفت' }); const cv2 = h('canvas', { 'aria-label': 'نرخ هفتگی همه عادت‌ها' });
    requestAnimationFrame(() => { const c = Q.chartColors();
      if (hb) { const ms = (detail[hb.id] || { months: [] }).months; Q.chart(cv, { type: 'bar', data: { labels: ms.map((m) => Q.MONTHS[m.jm - 1]), datasets: [{ label: 'انجام‌شده', data: ms.map((m) => Math.round(m.total_value * 10) / 10), backgroundColor: hb.color }, { label: 'برنامه‌ریزی‌شده', data: ms.map((m) => m.scheduled), backgroundColor: c.line }] }, options: { maintainAspectRatio: false } }); }
      Q.chart(cv2, { type: 'bar', data: { labels: habits.map((x) => x.title), datasets: [{ label: 'نرخ ۳۰ روز اخیر (٪)', data: habits.map((x) => Math.round(x.rate30)), backgroundColor: habits.map((x) => x.color) }] }, options: { indexAxis: 'y', plugins: { legend: { display: false } }, scales: { x: { min: 0, max: 100 } }, maintainAspectRatio: false } }); });
    return h('div.grid.g-2', h('section.panel', h('div.panel-h', h('h3', 'نرخ انجام (۳۰ روز اخیر)')), h('div.chart-box', cv2)), h('section.panel', h('div.panel-h', h('h3', 'روند ماهانه'), h('div.tools', picker())), h('div.chart-box', cv)));
  }
  function draw() {
    Q.clear(root);
    root.append(h('div.page-head', h('div', h('h2', 'عادت‌ها'), h('div.sub', 'روز بد = شکست نیست. هر روز می‌شود دوباره شروع کرد.')), h('div.actions', h('div.seg', [['grid', 'Grid'], ['week', 'Weekly'], ['month', 'Monthly'], ['chart', 'Progress']].map(([k, l]) => h('button' + (view === k ? '.on' : ''), { type: 'button', onclick: () => { view = k; Q.store.set('habits.view', k); draw(); } }, l))), Q.btn('عادت جدید', { cls: 'primary sm', icon: 'plus', onclick: () => Q.forms.habit({ onSaved: load }) }))),
      h('div.tabs', [['active', 'فعال'], ['paused', 'متوقف'], ['archived', 'بایگانی']].map(([k, l]) => h('button' + (tab === k ? '.on' : ''), { type: 'button', onclick: () => { tab = k; load(); } }, l))));
    if (!habits.length) { root.appendChild(Q.empty({ title: 'عادتی در این بخش نیست', text: 'یک عادت کوچک بساز؛ مثلاً ۱۰ دقیقه مطالعه.', action: { label: 'عادت جدید', onclick: () => Q.forms.habit({ onSaved: load }) } })); return; }
    root.appendChild(view === 'grid' ? gridView() : view === 'week' ? weekView() : view === 'month' ? monthView() : chartView());
  }
  await load();
  const open = +qs.get('open'); if (open && habits.some((x) => x.id === open)) { sel = open; view = 'month'; draw(); }
});
