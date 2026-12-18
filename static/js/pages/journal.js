/* Journal — entries, search/filter, mood tracker. Not medical advice. */
Q.ready(async (root) => {
  const h = Q.h; const qs = new URLSearchParams(location.search); let tab = Q.store.get('journal.tab', 'list'); let list = null; let moods = null; let cats = [];
  const f = { q: '', mood: '', etype: '', category: '', date: '', page: 1 };
  const MN = Object.fromEntries(Q.MOODS); const ET = { note: 'یادداشت', event: 'رویداد', success: 'موفقیت', problem: 'مشکل', idea: 'ایده' };
  const MV = { great: 5, good: 4, neutral: 3, tired: 2, sad: 1 };

  async function load() { list = await Q.get('/api/journal', f); cats = list.categories; if (tab === 'mood') moods = await Q.get('/api/journal/moods', { days: 60 }); draw(); }
  Q.reload = load;
  const open = async (e) => { const full = e.content === null || e.is_private ? await Q.get('/api/journal/' + e.id) : e; Q.drawer({ title: full.title || 'یادداشت ' + Q.jdate(full.entry_date), code: 'JOURNAL', body: h('div.stack',
    h('div.row.wrap', full.mood ? h('span.chip', h('i.mood-dot.mood-' + full.mood), MN[full.mood]) : null, h('span.chip.ghost', ET[full.etype] || full.etype), full.category ? h('span.chip.ghost', '#' + full.category) : null, full.is_private ? h('span.chip.warn', Q.icon('lock', 'sm'), 'خصوصی') : null, h('span.muted', Q.jdate(full.entry_date, { weekday: true }))),
    h('div', { style: { whiteSpace: 'pre-wrap', lineHeight: 2 } }, full.content || h('span.muted', 'بدون متن')),
    h('div.row', Q.btn('ویرایش', { cls: 'sm', icon: 'edit', onclick: () => Q.forms.journal({ entry: full, onSaved: load }) }), Q.btn('حذف', { cls: 'sm danger', icon: 'trash', onclick: async () => { if (await Q.confirm('این یادداشت حذف شود؟', { danger: true, okText: 'حذف' })) { await Q.delete('/api/journal/' + full.id); document.querySelector('.drawer-ov') && document.querySelector('.drawer-ov').click(); load(); } } })),
    h('div.muted', { style: { fontSize: '.7rem' } }, 'ژورنال ابزار خودنگری است و جایگزین مشاوره یا درمان نیست.')) }); };

  function filters() {
    const q = h('input.input', { type: 'search', placeholder: 'جستجو…', value: f.q, 'aria-label': 'جستجو', oninput: Q.debounce((e) => { f.q = e.target.value; f.page = 1; load(); }, 300) });
    const s = (k, o) => { const x = Q.select(o, f[k]); x.addEventListener('change', () => { f[k] = x.value; f.page = 1; load(); }); return x; };
    const dp = Q.dateInput({ value: f.date, placeholder: 'تاریخ', onChange: (v) => { f.date = v || ''; f.page = 1; load(); } });
    return h('div.filters', q, s('mood', [['', 'همه حال‌وهواها'], ...Q.MOODS]), s('etype', [['', 'همه انواع'], ...Object.entries(ET)]), s('category', [['', 'همه دسته‌ها'], ...cats.map((c) => [c, c])]), h('div', { style: { width: '190px' } }, dp));
  }
  function listView() {
    if (!list.items.length) return Q.empty({ title: 'یادداشتی پیدا نشد', text: 'چند خط درباره امروزت بنویس؛ برای ساخت عادت نوشتن، فقط ۳۰ ثانیه کافی است.', action: { label: 'یادداشت جدید', onclick: () => Q.forms.journal({ onSaved: load }) } });
    const pages = Math.ceil(list.total / 20);
    return h('div', h('section.panel', list.items.map((e) => h('div.entry', { tabindex: 0, role: 'button', onclick: () => open(e), onkeydown: (ev) => ev.key === 'Enter' && open(e) },
      h('div.row.wrap', e.mood ? h('i.mood-dot.mood-' + e.mood, { 'aria-label': MN[e.mood] }) : null, h('span.ttl', { style: { fontWeight: 700 } }, e.title || (ET[e.etype] || 'یادداشت')), h('span.chip.ghost', ET[e.etype]), e.category ? h('span.chip.ghost', '#' + e.category) : null, e.is_private ? Q.icon('lock', 'sm') : null, h('span.muted', { style: { marginInlineStart: 'auto', fontSize: '.74rem' } }, Q.jdate(e.entry_date, { noYear: true }))),
      e.is_private ? h('div.ex.muted', 'یادداشت خصوصی — برای دیدن باز کن') : (e.excerpt ? h('div.ex', e.excerpt) : null)))),
      pages > 1 ? h('div.row', { style: { justifyContent: 'center', marginTop: '14px' } }, Q.btn('قبلی', { cls: 'sm ghost', disabled: f.page <= 1, onclick: () => { f.page--; load(); } }), h('span.muted.mono', Q.fa(f.page + ' / ' + pages)), Q.btn('بعدی', { cls: 'sm ghost', disabled: f.page >= pages, onclick: () => { f.page++; load(); } })) : null);
  }
  function moodView() {
    const cv = h('canvas', { 'aria-label': 'روند حال‌وهوا' }), cv2 = h('canvas', { 'aria-label': 'توزیع حال‌وهوا' }); const t = moods.trend || [];
    requestAnimationFrame(() => { const c = Q.chartColors(); Q.chart(cv, { type: 'line', data: { labels: t.map((x) => Q.jshort(x.date).slice(5)), datasets: [{ label: 'حال‌وهوا', data: t.map((x) => x.score), borderColor: c.acc, backgroundColor: c.acc, tension: .3, spanGaps: true }] }, options: { plugins: { legend: { display: false } }, scales: { y: { min: 1, max: 5, ticks: { stepSize: 1, callback: (v) => ({ 1: 'ناراحت', 2: 'خسته', 3: 'معمولی', 4: 'خوب', 5: 'عالی' }[v]) } } }, maintainAspectRatio: false } });
      Q.chart(cv2, { type: 'doughnut', data: { labels: Q.MOODS.map(([, l]) => l), datasets: [{ data: Q.MOODS.map(([k]) => moods.counts[k] || 0), backgroundColor: ['#5BD68A', '#4FC3F7', '#C4C8D0', '#FF9F43', '#9D7BFF'], borderWidth: 0 }] }, options: { maintainAspectRatio: false } }); });
    return h('div.grid.g-2', h('section.panel', h('div.panel-h', h('h3', 'روند ۶۰ روز اخیر')), t.length ? h('div.chart-box', cv) : h('div.muted', 'هنوز حال‌وهوایی ثبت نکرده‌ای. هنگام نوشتن یادداشت، یکی را انتخاب کن.')), h('section.panel', h('div.panel-h', h('h3', 'توزیع')), h('div.chart-box', cv2)), h('div.muted.span-all', { style: { fontSize: '.74rem' } }, 'این نمودار فقط تصویری از ثبت‌های خودت است و تشخیص یا توصیه پزشکی نیست.'));
  }
  function calView() {
    const [jy, jm] = Q.jparts(Q.todayISO()); const [a, b] = Q.jMonthRange(jy, jm); const box = h('div'); (async () => { const days = await Q.get('/api/journal/days', { start: a, end: b }); const lead = Q.persianIndex(a); const g = h('div.mheat', { style: { maxWidth: '480px' } }, Array.from({ length: lead }, () => h('div')));
      for (let d = a; d <= b; d = Q.addDays(d, 1)) { const x = days[d]; g.appendChild(h('button.c' + (x ? '.on' : ''), { type: 'button', style: { border: 0, font: 'inherit', '--hc': x ? ({ great: '#5BD68A', good: '#4FC3F7', neutral: '#C4C8D0', tired: '#FF9F43', sad: '#9D7BFF' }[x.mood] || 'var(--acc)') : null, color: x ? '#000' : 'var(--text-2)', cursor: 'pointer' }, 'data-tip': x ? Q.fa(x.n) + ' یادداشت' : '', onclick: () => { f.date = d; tab = 'list'; Q.store.set('journal.tab', 'list'); load(); } }, Q.fa(Q.jparts(d)[2]))); } box.appendChild(g); })();
    return h('section.panel', h('div.panel-h', h('h3', 'تقویم یادداشت‌ها — ' + Q.MONTHS[jm - 1] + ' ' + Q.fa(jy))), box);
  }
  function draw() {
    Q.clear(root);
    root.append(h('div.page-head', h('div', h('h2', 'ژورنال'), h('div.sub', Q.fa(list.total) + ' یادداشت · یادداشت‌ها شخصی‌اند و فقط خودت می‌بینی.')), h('div.actions', Q.btn('یادداشت جدید', { cls: 'primary sm', icon: 'plus', onclick: () => Q.forms.journal({ onSaved: load }) }))),
      h('div.tabs', [['list', 'فهرست'], ['calendar', 'تقویم'], ['mood', 'حال‌وهوا']].map(([k, l]) => h('button' + (tab === k ? '.on' : ''), { type: 'button', onclick: () => { tab = k; Q.store.set('journal.tab', k); load(); } }, l))));
    if (tab === 'list') root.append(filters(), listView()); else if (tab === 'mood') root.appendChild(moodView()); else root.appendChild(calView());
  }
  await load();
  const o = +qs.get('open'); if (o) { try { open(await Q.get('/api/journal/' + o)); } catch (e) { /* toast */ } }
});
