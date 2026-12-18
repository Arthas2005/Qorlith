/* Profile — character, avatar, rewards, records, XP history */
Q.ready(async (root) => {
  const h = Q.h; let p = null;
  const GL = [['eye', 'چشم'], ['core', 'هسته'], ['visor', 'ویزور'], ['reactor', 'راکتور'], ['crown', 'تاج']];
  async function load() { p = await Q.get('/api/profile'); await Q.refreshMe(); draw(); }
  Q.reload = load;

  function edit() {
    const u = Q.me; const name = h('input.input', { value: u.display_name, maxlength: 60 }), bio = h('textarea.textarea', { maxlength: 400, style: { minHeight: '80px' } }, u.bio || ''), email = h('input.input.ltr', { type: 'email', value: u.email || '', maxlength: 200 });
    Q.modal({ title: 'ویرایش پروفایل', code: 'PROFILE', body: [Q.field('نام نمایشی', name), Q.field('درباره من', bio), Q.field('ایمیل (اختیاری)', email, 'فقط برای نمایش در حساب؛ ایمیلی ارسال نمی‌شود.')],
      buttons: (m) => [Q.btn('ذخیره', { cls: 'primary', onclick: async () => { await Q.patch('/api/profile', { display_name: name.value, bio: bio.value, email: email.value }); m.close(); Q.toast('ذخیره شد.', 'success'); load(); } }), Q.btn('انصراف', { cls: 'ghost', onclick: () => m.close() })] });
  }
  function avatarPick() {
    const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', hidden: true, onchange: async (e) => { const f = e.target.files[0]; if (!f) return; if (f.size > 1048576) return Q.toast('حداکثر حجم تصویر ۱ مگابایت است.', 'error'); const fd = new FormData(); fd.append('avatar', f); const r = await fetch('/api/profile/avatar', { method: 'POST', body: fd, headers: { 'X-CSRF-Token': document.querySelector('meta[name="csrf-token"]').content }, credentials: 'same-origin' }); const j = await r.json().catch(() => ({})); if (!r.ok || j.ok === false) return Q.toast(j.error || 'بارگذاری ناموفق بود.', 'error'); Q.avatarBust = Date.now(); Q.toast('تصویر پروفایل ذخیره شد.', 'success'); location.reload(); } });
    const unlocked = Q.unlock.glyphs; const body = h('div.stack', h('div.row.wrap', Q.btn('بارگذاری تصویر', { icon: 'upload', onclick: () => file.click() }), Q.me.has_avatar ? Q.btn('حذف تصویر', { cls: 'danger', icon: 'trash', onclick: async () => { await Q.delete('/api/profile/avatar'); location.reload(); } }) : null, file), h('div.hline', 'GLYPH'),
      h('div.row.wrap', GL.map(([k, l]) => h('button.btn' + (Q.me.avatar_glyph === k ? '.primary' : ''), { type: 'button', disabled: !unlocked[k], title: unlocked[k] ? '' : 'با رسیدن به سطح یا دستاورد بالاتر آزاد می‌شود', onclick: async () => { await Q.patch('/api/profile', { avatar_glyph: k }); location.reload(); } }, unlocked[k] ? null : Q.icon('lock', 'sm'), l))));
    Q.modal({ title: 'آواتار', code: 'AVATAR', body, footer: false });
  }
  const rec = (k, v, u) => h('div.stat', h('div.k', k), h('div.v', Q.fa(v), u ? h('small', ' ' + u) : null));
  function draw() {
    const s = p.summary; Q.clear(root);
    root.append(h('div.page-head', h('div', h('h2', 'پروفایل'), h('div.sub', 'سطح، رکوردها و جوایز شخصی تو')), h('div.actions', Q.btn('ویرایش', { cls: 'sm', icon: 'edit', onclick: edit }), Q.btn('آواتار', { cls: 'sm', icon: 'profile', onclick: avatarPick }))));
    root.appendChild(h('section.panel.accent', h('div.char-box', { style: { alignItems: 'center' } }, Q.avatar('xl'), h('div.info', h('div.name', Q.me.display_name), h('div.row.wrap', h('span.chip.acc', s.title), h('span.chip.ghost', 'Level ' + Q.fa(s.level))), Q.me.bio ? h('p.muted', Q.me.bio) : null,
      h('div', { style: { marginTop: '10px' } }, h('div.row.between', { style: { fontSize: '.74rem' } }, h('span.mono', Q.fa(s.xp_into_level) + ' / ' + Q.fa(s.xp_for_next) + ' XP'), h('span.muted', Q.fa(s.total_xp) + ' XP کل')), Q.bar(100 * s.progress))), Q.ring(s.overall_progress || 0, 96, Q.fa(Math.round(s.overall_progress || 0)) + '٪', 7))));
    root.appendChild(h('div.grid.g-4', { style: { margin: '16px 0' } }, rec('TASKS', s.completed_tasks, 'انجام‌شده'), rec('QUESTS', s.completed_quests, 'کامل'), rec('STREAK', s.streak, 'روز'), rec('ACHIEVEMENTS', s.achievements, '/ ' + Q.fa(s.achievements_total))));
    const r = p.records;
    root.appendChild(h('div.grid.g-2',
      h('section.panel', h('div.panel-h', h('h3', 'رکوردها')), h('div.grid.g-2', rec('بهترین استریک عادت', r.best_streak, 'روز'), rec('طولانی‌ترین تمرکز', r.longest_focus, 'دقیقه'), rec('کل تمرکز', r.total_focus, 'دقیقه'), rec('بیشترین مأموریت در یک روز', r.most_tasks_day), rec('بیشترین XP در یک روز', r.best_xp_day), rec('اهداف کامل‌شده', r.goals_completed), rec('یادداشت‌ها', r.journal_entries))),
      h('section.panel', h('div.panel-h', h('h3', 'آخرین دستاوردها'), h('div.tools', h('a.btn.ghost.xs', { href: '/achievements' }, 'همه'))), p.achievements.length ? h('div.list', p.achievements.map((a) => h('div.item', h('div.medal.rarity-' + a.rarity, { style: { width: '40px', height: '40px' } }, Q.icon(a.icon || 'star')), h('div.t', h('div.ttl', a.name_fa || a.name), h('div.meta', h('span.muted', Q.rel(a.unlocked_at))))))) : h('div.muted', 'هنوز دستاوردی باز نشده؛ اولین مأموریتت را کامل کن.'))));
    root.appendChild(h('div.grid.g-2', { style: { marginTop: '16px' } },
      h('section.panel', h('div.panel-h', h('h3', 'جوایز و آزادسازی‌ها')), h('div.stack.sm', p.rewards.map((w) => h('div.rw' + (w.unlocked_at ? '' : '.locked'), w.unlocked_at ? Q.icon('unlock', 'sm') : Q.icon('lock', 'sm'), h('div.grow', h('div', { style: { fontWeight: 700 } }, w.name_fa), h('div.muted', { style: { fontSize: '.72rem' } }, w.description + ' — ' + ({ level: 'سطح ' + Q.fa(w.unlock_value), achievement: 'دستاورد', skill: 'مهارت' }[w.unlock_type] || w.unlock_type))))))),
      h('div.stack', h('section.panel', h('div.panel-h', h('h3', 'تاریخچه سطح‌ها')), h('div.level-hist', p.levels.map((l) => h('span.chip.acc', { 'data-tip': Q.rel(l.reached_at) }, 'Lv ' + Q.fa(l.level) + ' · ' + Q.fa(l.total_xp) + ' XP')))),
        h('section.panel', h('div.panel-h', h('h3', 'آخرین XP ها')), p.xp_history.length ? h('table.tbl', h('tbody', p.xp_history.slice(0, 12).map((x) => h('tr', h('td.mono', { style: { color: x.amount >= 0 ? 'var(--ok)' : 'var(--neon)' } }, (x.amount >= 0 ? '+' : '') + Q.fa(x.amount)), h('td', x.reason || x.source_type), h('td.muted', Q.rel(x.created_at)))))) : h('div.muted', 'هنوز XP ی ثبت نشده.')))));
    root.appendChild(h('section.panel', { style: { marginTop: '16px' } }, h('div.panel-h', h('h3', 'فعالیت‌های اخیر')), h('div.list', p.activity.map((a) => h('div.item', h('div.t', h('div.ttl', { style: { fontSize: '.84rem' } }, a.entity_type + ' · ' + a.action + (a.detail ? ' — ' + a.detail : '')), h('div.meta', h('span.muted', Q.rel(a.created_at)))))))));
  }
  await load();
});
