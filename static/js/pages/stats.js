/* Statistics — Chart.js charts, heatmap, records */
Q.ready(async (root) => {
  const h = Q.h; let range = Q.store.get('stats.range', 30); let d = null;
  const SRC = { task: 'مأموریت', habit: 'عادت', focus: 'تمرکز', quest: 'Quest', goal: 'هدف', milestone: 'مرحله', journal: 'ژورنال', achievement: 'دستاورد', level: 'سطح', reward: 'پاداش' };
  async function load() { const end = Q.todayISO(); d = await Q.get('/api/stats', { start: Q.addDays(end, -(range - 1)), end }); draw(); }
  Q.reload = load;
  const kpi = (k, v, s) => h('section.panel.tight', h('div.stat', h('div.k', k), h('div.v', v), s ? h('div.s', s) : null));
  const box = (title, canvas, cls) => h('section.panel', h('div.panel-h', h('h3', title)), h('div.chart-box' + (cls ? '.' + cls : ''), canvas));
  const cvs = (l) => h('canvas', { role: 'img', 'aria-label': l });
  function heat() {
    const end = Q.todayISO(); const start = Q.weekStart(Q.addDays(end, -7 * 25)); const cells = []; const max = Math.max(1, ...Object.values(d.heatmap));
    for (let x = start; x <= end; x = Q.addDays(x, 1)) { const n = d.heatmap[x] || 0; const lv = n ? Math.min(4, Math.ceil(4 * n / max)) : 0; cells.push(h('i', { 'data-tip': Q.jdate(x) + ' — ' + Q.fa(n) + ' فعالیت', 'aria-label': Q.jdate(x) + ' ' + Q.fa(n), style: { background: lv ? 'color-mix(in srgb, var(--acc) ' + (20 + lv * 20) + '%, var(--panel-3))' : 'var(--panel-3)', width: '13px', height: '13px', display: 'block' } })); }
    return h('section.panel', h('div.panel-h', h('h3', 'نقشه حرارتی فعالیت (۲۶ هفته)')), h('div', { style: { overflowX: 'auto', direction: 'ltr' } }, h('div', { style: { display: 'grid', gridAutoFlow: 'column', gridTemplateRows: 'repeat(7, 13px)', gap: '3px', width: 'max-content' } }, cells)));
  }
  function draw() {
    Q.clear(root); const t = d.totals, r = d.records;
    root.append(h('div.page-head', h('div', h('h2', 'آمار'), h('div.sub', Q.jdate(d.start, { noYear: true }) + ' تا ' + Q.jdate(d.end))), h('div.seg', [[7, '۷ روز'], [30, '۳۰ روز'], [90, '۹۰ روز'], [365, 'سال']].map(([k, l]) => h('button' + (range === k ? '.on' : ''), { type: 'button', onclick: () => { range = k; Q.store.set('stats.range', k); load(); } }, l)))));
    root.appendChild(h('div.grid.g-4', { style: { marginBottom: '16px' } }, kpi('TASKS', Q.fa(t.tasks), Q.fa(Math.round(t.completion_rate)) + '٪ از برنامه‌ها'), kpi('XP', Q.fa(t.xp), Q.fa(t.active_days) + ' روز فعال'), kpi('FOCUS', Q.dur(t.focus), ''), kpi('HABITS', Q.fa(t.habits), Q.fa(Math.round(t.habit_rate)) + '٪ نرخ انجام')));
    const c1 = cvs('XP تجمعی'), c2 = cvs('مأموریت‌ها'), c3 = cvs('تمرکز'), c4 = cvs('عادت‌ها'), c5 = cvs('دسته‌ها'), c6 = cvs('ساعت‌ها'), c7 = cvs('منابع XP');
    root.appendChild(h('div.grid.g-2', box('XP تجمعی', c1), box('مأموریت‌های انجام‌شده در روز', c2), box('دقیقه تمرکز', c3), box('نرخ انجام عادت‌ها (٪)', c4), box('مأموریت‌ها بر اساس دسته', c5), box('ساعت‌های پربازده', c6)));
    root.appendChild(h('div.grid.g-2', { style: { marginTop: '16px' } }, box('منابع XP', c7, 'sm'), h('section.panel', h('div.panel-h', h('h3', 'رکوردها')), h('div.grid.g-2', [['بهترین روز (مأموریت)', r.best_day_tasks], ['بهترین روز (XP)', r.best_day_xp], ['بهترین روز (تمرکز)', r.best_day_focus + ' د'], ['بهترین استریک', r.best_streak + ' روز'], ['طولانی‌ترین جلسه', r.longest_session + ' د'], ['کل تمرکز', r.all_time_focus + ' د'], ['کل مأموریت‌ها', r.all_time_tasks]].map(([k, v]) => h('div.stat', h('div.k', k), h('div.v', { style: { fontSize: '1.2rem' } }, Q.fa(v))))))));
    root.appendChild(h('div', { style: { marginTop: '16px' } }, heat()));
    root.appendChild(h('section.panel', { style: { marginTop: '16px' } }, h('div.panel-h', h('h3', 'ماه‌به‌ماه')), h('table.tbl', h('thead', h('tr', ['ماه', 'مأموریت', 'عادت', 'تمرکز', 'XP'].map((x) => h('th', x)))), h('tbody', d.monthly.slice().reverse().map((m) => h('tr', h('td.mono', Q.fa(m.month)), h('td', Q.fa(m.tasks)), h('td', Q.fa(m.habits)), h('td', Q.dur(m.focus)), h('td', Q.fa(m.xp))))))));
    requestAnimationFrame(() => {
      const c = Q.chartColors(); const lab = d.days.map((x) => Q.jshort(x.date).slice(5)); const base = { maintainAspectRatio: false, plugins: { legend: { display: false } } };
      Q.chart(c1, { type: 'line', data: { labels: lab, datasets: [{ data: d.xp_cumulative, borderColor: c.acc, backgroundColor: c.acc + '33', fill: true, tension: .25, pointRadius: 0 }] }, options: base });
      Q.chart(c2, { type: 'bar', data: { labels: lab, datasets: [{ label: 'انجام‌شده', data: d.days.map((x) => x.tasks), backgroundColor: c.acc }, { label: 'جاماندگی', data: d.days.map((x) => x.missed), backgroundColor: c.line }] }, options: Object.assign({}, base, { plugins: { legend: { display: true } }, scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true } } }) });
      Q.chart(c3, { type: 'bar', data: { labels: lab, datasets: [{ data: d.days.map((x) => x.focus), backgroundColor: c.info || c.acc }] }, options: base });
      Q.chart(c4, { type: 'line', data: { labels: lab, datasets: [{ data: d.days.map((x) => x.habits_scheduled ? Math.round(100 * x.habits / x.habits_scheduled) : null), borderColor: c.ok || c.acc, tension: .25, spanGaps: true, pointRadius: 2 }] }, options: Object.assign({}, base, { scales: { y: { min: 0, max: 100 } } }) });
      Q.chart(c5, { type: 'doughnut', data: { labels: d.categories.map((x) => x.name), datasets: [{ data: d.categories.map((x) => x.n), backgroundColor: d.categories.map((x) => x.color), borderWidth: 0 }] }, options: { maintainAspectRatio: false } });
      Q.chart(c6, { type: 'bar', data: { labels: d.hours.map((_, i) => Q.fa(i)), datasets: [{ data: d.hours, backgroundColor: c.acc }] }, options: base });
      Q.chart(c7, { type: 'bar', data: { labels: d.xp_sources.map((x) => SRC[x.source_type] || x.source_type), datasets: [{ data: d.xp_sources.map((x) => x.amount), backgroundColor: c.acc }] }, options: Object.assign({}, base, { indexAxis: 'y' }) });
    });
  }
  await load();
});
