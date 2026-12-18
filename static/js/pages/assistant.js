/* AI Assistant — local rule-based planner (offline) + optional remote model with explicit consent */
Q.ready(async (root) => {
  const h = Q.h; let st = null, ins = null; const chat = h('div.chat', { role: 'log', 'aria-live': 'polite' });
  const SUGG = ['می‌خواهم طی سه ماه پایتون را یاد بگیرم', 'برنامه امروز من را پیشنهاد بده', 'اولویت کارهای من چیست؟', 'آیا امروز بیش از حد برنامه دارم؟', 'خلاصه هفته من', 'برای عادت‌هایم پیشنهاد بده'];

  async function load() { [st, ins] = await Promise.all([Q.get('/api/assistant/status'), Q.get('/api/assistant/insights')]); draw(); }
  Q.reload = load;
  const bubble = (who, txt, src) => { const m = h('div.msg.' + who, src ? h('div.src', src) : null, txt); chat.appendChild(m); chat.scrollTop = chat.scrollHeight; return m; };

  function planBox(plan) {
    const box = h('div.plan-box', h('div.hline', 'PLAN PREVIEW — هنوز چیزی ساخته نشده'), plan.goal ? h('div', h('b', 'هدف: '), plan.goal.title, plan.goal.target_date ? h('span.muted', ' (تا ' + Q.jdate(plan.goal.target_date) + ')') : null) : null,
      plan.milestones.length ? h('div', h('b', 'مراحل:'), h('ul', plan.milestones.map((m) => h('li', m.title + (m.due_date ? ' — ' + Q.jdate(m.due_date, { noYear: true }) : ''))))) : null,
      plan.tasks.length ? h('div', h('b', 'مأموریت‌ها:'), h('ul', plan.tasks.map((t) => h('li', t.title + ' — ' + Q.jdate(t.scheduled_date, { noYear: true }) + ' · ' + Q.dur(t.duration_min))))) : null);
    box.appendChild(h('div.row', Q.btn('تأیید و ساخت', { cls: 'primary sm', icon: 'check', onclick: async (e) => { if (!await Q.confirm('این هدف با ' + Q.fa(plan.milestones.length) + ' مرحله و ' + Q.fa(plan.tasks.length) + ' مأموریت ساخته شود؟ می‌توانی بعداً هرکدام را ویرایش یا حذف کنی.', { title: 'تأیید ساخت گروهی', okText: 'بساز' })) return; const r = await Q.post('/api/assistant/apply', { plan, confirmed: true }); box.replaceWith(h('div.plan-box', 'ساخته شد: ' + Q.fa(r.tasks) + ' مأموریت و ' + Q.fa(r.milestones) + ' مرحله. ', h('a', { href: '/goals' }, 'مشاهده اهداف'))); } }), Q.btn('نادیده بگیر', { cls: 'ghost sm', onclick: () => box.remove() })));
    return box;
  }
  function dayBox(dp) {
    const box = h('div.plan-box', h('div.hline', 'DAY PLAN'), h('ul', dp.items.map((i) => h('li', Q.fa(i.start_time) + ' — ' + i.title + ' (' + Q.dur(i.duration_min) + ')'))));
    box.appendChild(h('div.row', Q.btn('اعمال روی برنامه امروز', { cls: 'primary sm', onclick: async () => { if (!await Q.confirm('زمان‌بندی پیشنهادی روی ' + Q.fa(dp.items.length) + ' مأموریت اعمال شود؟', { okText: 'اعمال' })) return; const r = await Q.post('/api/assistant/apply', { day_plan: dp, confirmed: true }); box.replaceWith(h('div.plan-box', Q.fa(r.scheduled) + ' مأموریت زمان‌بندی شد. ', h('a', { href: '/planner' }, 'برنامه‌ریز'))); } }), Q.btn('نادیده بگیر', { cls: 'ghost sm', onclick: () => box.remove() })));
    return box;
  }
  async function ask(msg) {
    if (!msg.trim()) return; bubble('user', msg); const wait = bubble('bot', '…', '');
    try { const r = await Q.post('/api/assistant/ask', { message: msg }); wait.remove(); const m = bubble('bot', r.reply, r.source === 'remote' ? 'AI · REMOTE' : 'AI · LOCAL'); if (r.plan) m.appendChild(planBox(r.plan)); if (r.day_plan && r.day_plan.items.length) m.appendChild(dayBox(r.day_plan)); m.appendChild(h('div.muted', { style: { fontSize: '.66rem', marginTop: '8px' } }, r.disclaimer)); }
    catch (e) { wait.remove(); bubble('bot', 'پاسخی دریافت نشد.', 'ERROR'); }
  }
  function chatPanel() {
    const inp = h('textarea.textarea', { rows: 2, maxlength: 1000, placeholder: 'هدف یا سؤالت را بنویس…', 'aria-label': 'پیام', onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } } }); const send = () => { const v = inp.value; inp.value = ''; ask(v); };
    if (!chat.children.length) bubble('bot', 'سلام! من دستیار QORLITH هستم. می‌توانم هدف را به مرحله و مأموریت تبدیل کنم، برنامه امروز پیشنهاد بدهم و اولویت‌ها را مرتب کنم. هیچ چیزی بدون تأیید تو ساخته نمی‌شود.', 'AI · LOCAL');
    return h('section.panel', h('div.panel-h', Q.icon('assistant'), h('div', h('div.code', 'ASSISTANT'), h('h3', 'گفتگو')), h('div.tools', h('span.chip.' + (st.remote_active ? 'warn' : 'ok'), st.remote_active ? 'مدل راه‌دور فعال' : 'حالت محلی (آفلاین)'))), chat,
      h('div.row.wrap', { style: { margin: '10px 0' } }, SUGG.map((s) => h('button.chip.btnlike', { type: 'button', onclick: () => ask(s) }, s))), h('div.input-group', inp, Q.btn('', { cls: 'primary icon', icon: 'send', aria: 'ارسال', onclick: send })));
  }
  function insightsPanel() {
    const over = ins.overload.filter((o) => o.overloaded);
    return h('div.stack', h('section.panel', h('div.panel-h', h('h3', 'خلاصه هفته')), h('p', ins.weekly.text)),
      h('section.panel' + (over.length ? '.accent' : ''), h('div.panel-h', h('h3', 'بار کاری ۷ روز آینده')), over.length ? h('div.stack.sm', over.map((o) => h('div.row.between', h('span', Q.jdate(o.date, { weekday: true, noYear: true })), h('span.chip.warn', Q.dur(o.planned) + ' از ' + Q.dur(o.capacity))))) : h('div.muted', 'هیچ روزی از ظرفیت بیشتر نیست.')),
      h('section.panel', h('div.panel-h', h('h3', 'اولویت پیشنهادی')), ins.priorities.length ? h('div.list', ins.priorities.map((t) => h('div.item', { style: { cursor: 'pointer' }, onclick: () => Q.taskDetail(t.id, load) }, h('div.t', h('div.ttl', t.title), h('div.meta', t.deadline ? h('span.chip.ghost', 'مهلت ' + Q.jdate(t.deadline.slice(0, 10), { noYear: true })) : null)), h('span.mono.muted', Q.fa(t.score))))) : h('div.muted', 'کار بازی نیست.')),
      ins.habits.length ? h('section.panel', h('div.panel-h', h('h3', 'پیشنهاد برای عادت‌ها')), h('ul', ins.habits.map((x) => h('li', x)))) : null,
      privacy());
  }
  function privacy() {
    const body = h('div.stack.sm', h('div.muted', { style: { fontSize: '.8rem' } }, 'به‌صورت پیش‌فرض همه‌چیز روی همین سرور و بدون ارسال داده به بیرون انجام می‌شود.'));
    if (!st.remote_configured) body.appendChild(h('div.muted', { style: { fontSize: '.78rem' } }, 'اتصال به مدل زبانی بیرونی پیکربندی نشده است (کلید فقط در تنظیمات سرور قرار می‌گیرد، نه در مرورگر).'));
    else { body.append(Q.switchEl('فعال‌سازی مدل بیرونی', st.enabled, async (v) => { await Q.patch('/api/settings', { ai_enabled: v }); load(); }), Q.switchEl('اجازه می‌دهم متن پیام و خلاصه‌ای از کارهایم به سرویس هوش مصنوعی ارسال شود', st.consent, async (v) => { await Q.patch('/api/settings', { ai_consent: v }); load(); })); }
    return h('section.panel.flat', h('div.panel-h', Q.icon('shield'), h('h3', 'حریم خصوصی')), body, h('div.muted', { style: { fontSize: '.68rem', marginTop: '8px' } }, st.disclaimer));
  }
  function draw() { Q.clear(root); root.append(h('div.page-head', h('div', h('h2', 'دستیار هوشمند'), h('div.sub', 'پیشنهاددهنده؛ تصمیم‌گیرنده تویی.'))), h('div.split', chatPanel(), insightsPanel())); }
  await load();
});
