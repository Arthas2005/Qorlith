/* Achievements — full collection, locked ones visible with progress */
Q.ready(async (root) => {
  const h = Q.h; let items = []; let filter = Q.store.get('ach.filter', 'all'); let rar = '';
  const RN = { common: 'معمولی', uncommon: 'کمیاب‌تر', rare: 'کمیاب', epic: 'حماسی', legendary: 'افسانه‌ای' };
  async function load() { items = await Q.get('/api/achievements'); draw(); }
  Q.reload = load;
  function card(a) {
    const un = !!a.unlocked_at;
    return h('section.panel.ach-card' + (un ? '' : '.locked'), h('div.medal.rarity-' + a.rarity, Q.icon(a.icon || 'star')), h('div.grow', h('div.nm', a.name_fa || a.name), h('div.ds', a.description),
      h('div.row.wrap', { style: { marginTop: '8px' } }, h('span.chip.ghost', RN[a.rarity]), h('span.chip.acc', '+' + Q.fa(a.xp_reward) + ' XP'), un ? h('span.chip.ok', 'باز شد ' + Q.rel(a.unlocked_at)) : h('span.chip.ghost', Q.fa(a.current) + ' / ' + Q.fa(a.condition_value))), un ? null : h('div', { style: { marginTop: '8px' } }, Q.bar(a.progress))));
  }
  function draw() {
    Q.clear(root); const un = items.filter((a) => a.unlocked_at).length;
    let list = items.filter((a) => (filter === 'all' || (filter === 'unlocked' ? a.unlocked_at : !a.unlocked_at)) && (!rar || a.rarity === rar));
    root.append(h('div.page-head', h('div', h('h2', 'دستاوردها'), h('div.sub', Q.fa(un) + ' از ' + Q.fa(items.length) + ' دستاورد باز شده')), h('div.actions', Q.ring(100 * un / Math.max(1, items.length), 56, Q.fa(Math.round(100 * un / Math.max(1, items.length))) + '٪', 5))),
      h('div.filters', h('div.seg', [['all', 'همه'], ['unlocked', 'باز شده'], ['locked', 'قفل']].map(([k, l]) => h('button' + (filter === k ? '.on' : ''), { type: 'button', onclick: () => { filter = k; Q.store.set('ach.filter', k); draw(); } }, l))),
        (() => { const s = Q.select([['', 'همه کمیابی‌ها'], ...Object.entries(RN)], rar); s.addEventListener('change', () => { rar = s.value; draw(); }); return s; })()));
    if (!list.length) { root.appendChild(Q.empty({ title: 'موردی نیست', text: 'فیلتر را تغییر بده.' })); return; }
    root.appendChild(h('div.grid.g-2', list.map(card)));
  }
  await load();
});
