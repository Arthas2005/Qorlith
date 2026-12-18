/* Skill Tree — 4 branches × 4 skills. Motivational, not a scientific assessment. */
Q.ready(async (root) => {
  const h = Q.h; const NS = 'http://www.w3.org/2000/svg'; let data = null;
  const el = (tag, attrs, ...kids) => { const e = document.createElementNS(NS, tag); Object.entries(attrs || {}).forEach(([k, v]) => v != null && e.setAttribute(k, v)); kids.flat().forEach((k) => k != null && e.appendChild(typeof k === 'string' ? document.createTextNode(k) : k)); return e; };
  const hex = (cx, cy, r) => Array.from({ length: 6 }, (_, i) => { const a = Math.PI / 3 * i - Math.PI / 2; return (cx + r * Math.cos(a)).toFixed(1) + ',' + (cy + r * Math.sin(a)).toFixed(1); }).join(' ');
  async function load() { data = await Q.get('/api/skills'); draw(); }
  Q.reload = load;

  function openSkill(s, b) {
    const cv = h('canvas', { 'aria-label': 'روند ۳۰ روز اخیر' }); const span = s.next_at - s.prev_at; const pct = Math.min(100, Math.max(0, 100 * (s.points - s.prev_at) / Math.max(1, span)));
    Q.drawer({ title: s.name_fa, code: b.name + ' · SKILL', body: h('div.stack', h('p.muted', s.description), h('div.row', { style: { gap: '16px' } }, Q.ring(pct, 80, 'Lv ' + Q.fa(s.level), 7), h('div.stack.sm', h('div.stat', h('div.k', 'POINTS'), h('div.v', Q.fa(Math.round(s.points)))), h('div.muted', { style: { fontSize: '.74rem' } }, 'تا سطح بعد: ' + Q.fa(Math.max(0, Math.ceil(s.next_at - s.points))) + ' امتیاز'))),
      h('div.hline', 'LAST 30 DAYS'), s.history.length ? h('div.chart-box.sm', cv) : h('div.muted', 'در ۳۰ روز اخیر امتیازی ثبت نشده. با تکمیل مأموریت‌های مرتبط، این مهارت رشد می‌کند.'),
      h('div.muted', { style: { fontSize: '.72rem' } }, 'درخت مهارت یک ابزار انگیزشی است و سنجش علمی توانایی نیست.')) });
    if (s.history.length) requestAnimationFrame(() => { const c = Q.chartColors(); Q.chart(cv, { type: 'bar', data: { labels: s.history.map((x) => Q.jshort(x.local_date).slice(5)), datasets: [{ data: s.history.map((x) => x.amount), backgroundColor: b.color }] }, options: { plugins: { legend: { display: false } }, maintainAspectRatio: false } }); });
  }
  function tree() {
    const W = 1000, H = 640, bs = data.branches; const colW = W / bs.length; const svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': 'درخت مهارت' });
    const cx0 = W / 2, cy0 = 70; svg.appendChild(el('polygon', { points: hex(cx0, cy0, 36), fill: 'var(--panel-2)', stroke: 'var(--acc)', 'stroke-width': 2 })); svg.appendChild(el('text', { x: cx0, y: cy0 + 5, class: 'lv' }, 'YOU'));
    bs.forEach((b, i) => {
      const x = W - colW * (i + .5); const skills = data.skills.filter((s) => s.branch_key === b.key).sort((a, c) => a.sort - c.sort);
      const g = el('g', { style: '--bc:' + b.color }); const bx = x, by = 190;
      g.appendChild(el('path', { class: 'edge' + (b.points > 0 ? ' live' : ''), d: 'M' + cx0 + ',' + (cy0 + 36) + ' C' + cx0 + ',140 ' + bx + ',130 ' + bx + ',' + (by - 38) }));
      g.appendChild(el('polygon', { points: hex(bx, by, 38), class: 'hex', fill: 'var(--panel-2)', stroke: b.color, 'stroke-width': 2.2 })); g.appendChild(el('text', { x: bx, y: by - 2, style: 'font-weight:800' }, b.name_fa)); g.appendChild(el('text', { x: bx, y: by + 14, class: 'pts' }, 'Lv ' + b.level + ' · ' + Math.round(b.points) + 'pt'));
      let py = by, prevLive = b.points > 0;
      skills.forEach((s, k) => {
        const sy = by + 100 + k * 100; const live = s.points > 0; g.appendChild(el('path', { class: 'edge' + (live ? ' live' : ''), d: 'M' + bx + ',' + (py + (k === 0 ? 38 : 32)) + ' L' + bx + ',' + (sy - 32) })); py = sy;
        const n = el('g', { class: 'node' + (live ? '' : ' locked'), tabindex: 0, role: 'button', 'aria-label': s.name_fa + ' سطح ' + s.level, style: '--bc:' + b.color }, el('polygon', { class: 'hex', points: hex(bx, sy, 32) }), el('text', { x: bx, y: sy + 6, class: 'lv' }, String(s.level)), el('text', { x: bx, y: sy + 50 }, s.name_fa));
        n.addEventListener('click', () => openSkill(s, b)); n.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), openSkill(s, b))); g.appendChild(n);
      });
      svg.appendChild(g);
    });
    return h('div.tree-wrap', svg);
  }
  function draw() {
    Q.clear(root);
    root.append(h('div.page-head', h('div', h('h2', 'درخت مهارت'), h('div.sub', 'هر مأموریتِ دسته‌بندی‌شده به مهارت مرتبط امتیاز می‌دهد. روی هر گره بزن.'))));
    const tip = Q.tip('skills', 'امتیاز مهارت‌ها از فعالیت واقعی می‌آید: مأموریت‌های هر دسته، تمرکز، عادت‌ها و یادداشت‌ها. این سیستم انگیزشی است، نه ارزیابی علمی.'); tip && root.appendChild(tip);
    root.appendChild(tree());
    root.appendChild(h('div.grid.g-4', { style: { marginTop: '16px' } }, data.branches.map((b) => h('section.panel.tight', { style: { borderColor: b.color } }, h('div.code', b.name), h('h3', b.name_fa), h('div.row.between', h('span.mono', 'Lv ' + Q.fa(b.level)), h('span.muted', Q.fa(Math.round(b.points)) + ' امتیاز'))))));
  }
  await load();
});
