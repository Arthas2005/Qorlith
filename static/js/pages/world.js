/* World Progress — an optional research station that grows with real activity */
Q.ready(async (root) => {
  const h = Q.h; const NS = 'http://www.w3.org/2000/svg'; let w = null;
  const el = (tag, a, ...k) => { const e = document.createElementNS(NS, tag); Object.entries(a || {}).forEach(([n, v]) => v != null && e.setAttribute(n, v)); k.flat().forEach((c) => c != null && e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c)); return e; };
  const ST = 'var(--acc)', LN = { fill: 'var(--panel-2)', stroke: 'var(--acc)', 'stroke-width': 1.6 };
  const SHAPES = {
    core: (x) => [el('rect', Object.assign({ x: x - 40, y: 380, width: 80, height: 80 }, LN)), el('rect', { x: x - 28, y: 396, width: 56, height: 14, fill: ST, opacity: .35 }), el('circle', { cx: x, cy: 430, r: 10, fill: ST, class: 'w-light' })],
    habitat: (x) => [el('path', Object.assign({ d: 'M' + (x - 44) + ',460 A44,52 0 0 1 ' + (x + 44) + ',460 Z' }, LN)), el('rect', { x: x - 8, y: 436, width: 16, height: 24, fill: ST, opacity: .4 })],
    solar: (x) => [el('line', { x1: x, y1: 460, x2: x, y2: 420, stroke: ST, 'stroke-width': 2 }), el('polygon', Object.assign({ points: (x - 50) + ',420 ' + (x + 50) + ',420 ' + (x + 38) + ',390 ' + (x - 38) + ',390' }, LN))],
    comms: (x) => [el('line', { x1: x - 14, y1: 460, x2: x, y2: 300, stroke: ST, 'stroke-width': 2 }), el('line', { x1: x + 14, y1: 460, x2: x, y2: 300, stroke: ST, 'stroke-width': 2 }), el('circle', { cx: x, cy: 296, r: 6, fill: ST, class: 'w-light' }), el('path', { d: 'M' + (x - 22) + ',286 q22,-22 44,0', fill: 'none', stroke: ST, opacity: .6 })],
    lab: (x) => [el('rect', Object.assign({ x: x - 46, y: 410, width: 92, height: 50 }, LN)), el('rect', { x: x - 34, y: 420, width: 20, height: 18, fill: ST, opacity: .4 }), el('rect', { x: x + 6, y: 420, width: 28, height: 18, fill: ST, opacity: .25 })],
    greenhouse: (x) => [el('path', Object.assign({ d: 'M' + (x - 44) + ',460 L' + (x - 44) + ',430 Q' + x + ',390 ' + (x + 44) + ',430 L' + (x + 44) + ',460 Z' }, LN, { fill: 'rgba(91,214,138,.12)', stroke: '#5BD68A' })), el('path', { d: 'M' + x + ',460 v-24 m0,10 l-8,-8 m8,8 l8,-8', stroke: '#5BD68A', fill: 'none', 'stroke-width': 2 })],
    observatory: (x) => [el('rect', Object.assign({ x: x - 30, y: 420, width: 60, height: 40 }, LN)), el('path', Object.assign({ d: 'M' + (x - 30) + ',420 A30,30 0 0 1 ' + (x + 30) + ',420 Z' }, LN)), el('line', { x1: x, y1: 400, x2: x + 22, y2: 384, stroke: ST, 'stroke-width': 3 })],
    archive: (x) => [el('rect', Object.assign({ x: x - 34, y: 400, width: 68, height: 60 }, LN)), [0, 1, 2].map((i) => el('line', { x1: x - 24, y1: 414 + i * 14, x2: x + 24, y2: 414 + i * 14, stroke: ST, opacity: .5 }))],
    training: (x) => [el('rect', Object.assign({ x: x - 50, y: 430, width: 100, height: 30 }, LN)), el('circle', { cx: x - 26, cy: 424, r: 9, fill: 'none', stroke: ST, 'stroke-width': 2 }), el('circle', { cx: x + 26, cy: 424, r: 9, fill: 'none', stroke: ST, 'stroke-width': 2 }), el('line', { x1: x - 26, y1: 424, x2: x + 26, y2: 424, stroke: ST, 'stroke-width': 2 })],
    reactor: (x) => [el('rect', Object.assign({ x: x - 36, y: 390, width: 72, height: 70 }, LN)), el('circle', { cx: x, cy: 425, r: 18, fill: 'none', stroke: ST, 'stroke-width': 2 }), el('circle', { cx: x, cy: 425, r: 8, fill: ST, class: 'w-light' })],
    shipyard: (x) => [el('path', Object.assign({ d: 'M' + (x - 50) + ',460 L' + (x - 40) + ',430 L' + (x + 40) + ',430 L' + (x + 50) + ',460 Z' }, LN)), el('path', { d: 'M' + (x - 10) + ',430 L' + x + ',380 L' + (x + 10) + ',430 Z', fill: ST, opacity: .55 })],
    beacon: (x) => [el('line', { x1: x, y1: 460, x2: x, y2: 250, stroke: ST, 'stroke-width': 3 }), el('circle', { cx: x, cy: 244, r: 10, fill: ST, class: 'w-light' }), el('circle', { cx: x, cy: 244, r: 24, fill: 'none', stroke: ST, opacity: .3 })],
  };
  const ORDER = ['habitat', 'core', 'solar', 'lab', 'comms', 'greenhouse', 'observatory', 'archive', 'training', 'reactor', 'shipyard', 'beacon'];
  async function load() { w = await Q.get('/api/world'); draw(); }
  Q.reload = load;

  function stage() {
    const W = 1200, svg = el('svg', { viewBox: '0 200 ' + W + ' 320', role: 'img', 'aria-label': 'ایستگاه فضایی ' + w.base_name });
    for (let i = 0; i < 60; i++) svg.appendChild(el('circle', { cx: (i * 197) % W, cy: 205 + (i * 83) % 230, r: i % 5 ? .8 : 1.5, fill: '#fff', opacity: .6, class: i % 3 ? null : 'w-star', style: 'animation-delay:' + (i % 7) * .4 + 's' }));
    svg.appendChild(el('rect', { x: 0, y: 460, width: W, height: 60, fill: 'var(--panel)', stroke: 'var(--line-2)' }));
    const mods = Object.fromEntries(w.modules.map((m) => [m.key, m])); const step = W / (ORDER.length + 1);
    ORDER.forEach((k, i) => { const m = mods[k]; if (!m) return; const g = el('g', { class: 'w-mod' + (m.unlocked ? '' : ' locked') + (m.new ? ' new' : ''), 'aria-label': m.name_fa + (m.unlocked ? '' : ' (قفل)') }, el('title', {}, m.name_fa)); (SHAPES[k] ? SHAPES[k](step * (i + 1)) : []).flat().forEach((n) => g.appendChild(n)); svg.appendChild(g); });
    return h('div.world-stage', svg);
  }
  function rename() {
    const inp = h('input.input', { value: w.base_name, maxlength: 40 });
    Q.modal({ title: 'نام ایستگاه', body: [Q.field('نام', inp)], buttons: (m) => [Q.btn('ذخیره', { cls: 'primary', onclick: async () => { await Q.patch('/api/world', { base_name: inp.value }); m.close(); load(); } }), Q.btn('انصراف', { cls: 'ghost', onclick: () => m.close() })] });
  }
  function draw() {
    Q.clear(root);
    root.append(h('div.page-head', h('div', h('h2', w.base_name), h('div.sub', Q.fa(w.base_level) + ' از ' + Q.fa(w.max_level) + ' ماژول فعال · پیشرفت محیط ' + Q.fa(w.environment) + '٪')), h('div.actions', Q.btn('تغییر نام', { cls: 'sm', icon: 'edit', onclick: rename }), Q.switchEl('نمایش در داشبورد', w.enabled, async (v) => { await Q.patch('/api/settings', { world_enabled: v }); Q.toast(v ? 'فعال شد.' : 'غیرفعال شد.', 'success'); }))));
    root.appendChild(stage());
    root.appendChild(h('section.panel', { style: { marginTop: '16px' } }, h('div.panel-h', h('h3', 'ماژول‌ها'), h('div.tools', Q.btn('دیدم', { cls: 'xs ghost', onclick: async () => { await Q.patch('/api/world', { mark_seen: true }); load(); } }))),
      w.modules.map((m) => h('div.mod-row', h('span', { style: { color: m.unlocked ? 'var(--ok)' : 'var(--dim)' } }, Q.icon(m.unlocked ? 'unlock' : 'lock')), h('div.grow', h('div.row.wrap', h('b', m.name_fa), m.new ? h('span.chip.acc', 'جدید') : null), h('div.muted', { style: { fontSize: '.78rem' } }, m.hint)), m.unlocked ? h('span.chip.ok', 'فعال') : h('div', { style: { width: '120px' } }, Q.bar(m.progress), h('div.muted.mono', { style: { fontSize: '.64rem', textAlign: 'center' } }, Q.fa(Math.round(m.current)) + ' / ' + Q.fa(m.target)))))));
    if (w.modules.some((m) => m.new)) setTimeout(() => Q.patch('/api/world', { mark_seen: true }, { silent: true }).catch(() => {}), 6000);
  }
  await load();
});
