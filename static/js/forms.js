/* Shared forms and task components used on several pages. */
(function () {
  'use strict';
  const Q = window.Q, h = Q.h;
  const forms = Q.forms = {};
  const refresh = (o) => (o && o.onSaved) ? o.onSaved : () => Q.reload && Q.reload();
  const PRIO = [[1, 'کم'], [2, 'متوسط'], [3, 'بالا'], [4, 'فوری']];
  const DIFF = [['easy', 'ساده (۱۰ XP)'], ['medium', 'متوسط (۲۵ XP)'], ['hard', 'دشوار (۵۰ XP)']];
  const REC = [['none', 'بدون تکرار'], ['daily', 'هر روز'], ['workdays', 'روزهای کاری (شنبه تا چهارشنبه)'], ['weekly', 'هر هفته'], ['monthly', 'هر ماه شمسی']];
  const MOODS = [['great', 'عالی'], ['good', 'خوب'], ['neutral', 'معمولی'], ['tired', 'خسته'], ['sad', 'ناراحت']];
  Q.MOODS = MOODS;
  const nz = (v) => (v === '0' || v === 0 || v === '' ? null : Number(v));

  function errField(modal, err) {
    if (err && err.body && err.body.field) { const f = modal.body.querySelector('[name="' + err.body.field + '"]'); if (f) f.focus(); }
  }
  async function save(btn, modal, fn) {
    try { await Q.busy(btn, fn); modal.close(); } catch (e) { if (!(e instanceof Q.ApiError)) throw e; errField(modal, e); }
  }

  /* --------------------------------------------------------------- TASK */
  forms.task = async function (o) {
    o = o || {}; const t = o.task || {}; const d = o.defaults || {}; const edit = !!t.id;
    const [goals, quests, openTasks] = await Promise.all([Q.get('/api/goals', { status: 'active' }, { silent: true }).catch(() => []), Q.get('/api/quests', { status: 'active', limit: 80 }, { silent: true }).then((r) => r.items.filter((x) => !x.is_system)).catch(() => []), Q.get('/api/tasks', { status: 'backlog,todo,in_progress', per_page: 100 }, { silent: true }).then((r) => r.items.filter((x) => x.id !== t.id)).catch(() => [])]);
    const title = h('input.input', { name: 'title', value: t.title || '', maxlength: 200, placeholder: 'مثلاً: مرور فصل ۳ آمار', required: true });
    const desc = h('textarea.textarea', { name: 'description', style: { minHeight: '64px' } }, t.description || '');
    const notes = h('textarea.textarea', { name: 'notes', style: { minHeight: '64px' } }, t.notes || '');
    const prio = Q.select(PRIO, t.priority || 2, { name: 'priority' }), diff = Q.select(DIFF, t.difficulty || 'medium', { name: 'difficulty' });
    const cat = Q.catSelect(t.category_id || d.category_id); cat.name = 'category_id';
    const status = Q.select([['backlog', 'Backlog'], ['todo', 'To Do'], ['in_progress', 'In Progress'], ['completed', 'Completed'], ['archived', 'Archived']], t.status || 'todo', { name: 'status' });
    const date = Q.dateInput({ value: t.scheduled_date !== undefined ? t.scheduled_date : (d.scheduled_date || ''), placeholder: 'تاریخ برنامه' });
    const st = h('input.input.ltr', { type: 'time', name: 'start_time', value: t.start_time || d.start_time || '' }), et = h('input.input.ltr', { type: 'time', name: 'end_time', value: t.end_time || '' });
    const dur = h('input.input.ltr', { type: 'number', name: 'duration_min', min: 5, max: 1440, step: 5, value: t.duration_min || d.duration_min || 30 });
    const dl = Q.dateInput({ value: (t.deadline || '').slice(0, 10), placeholder: 'مهلت' }); const dlt = h('input.input.ltr', { type: 'time', value: (t.deadline || '').slice(11, 16), 'aria-label': 'ساعت مهلت' });
    const remD = Q.dateInput({ value: t.reminder ? t.reminder.slice(0, 10) : '', placeholder: 'تاریخ یادآوری' }); const remT = h('input.input.ltr', { type: 'time', value: t.reminder ? t.reminder.slice(11, 16) : '09:00', 'aria-label': 'ساعت یادآوری' });
    const rec = Q.select(REC, t.recurrence || 'none', { name: 'recurrence' });
    const goal = Q.select([[0, 'بدون هدف'], ...goals.map((g) => [g.id, g.title])], t.goal_id || d.goal_id || 0); const quest = Q.select([[0, 'بدون Quest'], ...quests.map((x) => [x.id, x.title])], t.quest_id || d.quest_id || 0);
    const tags = Q.tagInput(t.tags || []);
    let subs = (t.subtasks || []).map((s) => ({ title: s.title, done: !!s.done })); const subBox = h('div.sub-editor');
    const drawSubs = () => { Q.clear(subBox); subs.forEach((s, i) => subBox.appendChild(h('div.srow', h('input', { type: 'checkbox', checked: s.done, 'aria-label': 'انجام شد', onchange: (e) => { s.done = e.target.checked; } }), h('input.input.sm', { value: s.title, maxlength: 200, oninput: (e) => { s.title = e.target.value; } }), h('button.btn.ghost.xs.icon', { type: 'button', 'aria-label': 'حذف', onclick: () => { subs.splice(i, 1); drawSubs(); } }, Q.icon('x', 'sm'))))); const add = h('input.input.sm', { placeholder: 'زیروظیفه جدید + Enter', maxlength: 200, onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); const v = e.target.value.trim(); if (v) { subs.push({ title: v, done: false }); drawSubs(); subBox.querySelector('input.input.sm:last-child') && Q.$$('input.input.sm', subBox).pop().focus(); } } } }); subBox.appendChild(add); };
    drawSubs();
    const deps = h('select.select', { multiple: true, size: Math.min(5, Math.max(2, openTasks.length)), 'aria-label': 'وابستگی‌ها' }, openTasks.map((x) => h('option', { value: x.id, selected: (t.dependencies || []).some((dd) => dd.id === x.id) }, x.title)));
    const force = { v: false };
    const m = Q.modal({ title: edit ? 'ویرایش مأموریت' : 'مأموریت جدید', code: edit ? 'TASK // EDIT' : 'TASK // NEW', size: 'lg', body: [h('div.form-grid',
      Q.field('عنوان', title, null, 'full'), Q.field('اولویت', prio), Q.field('سختی (تعیین‌کننده XP)', diff), Q.field('دسته‌بندی', cat), edit ? Q.field('وضعیت', status) : Q.field('تکرار', rec),
      Q.field('تاریخ برنامه', date), Q.field('مدت (دقیقه)', dur), Q.field('ساعت شروع', st), Q.field('ساعت پایان', et, 'اگر پر شود مدت خودکار محاسبه می‌شود.'),
      Q.field('مهلت', h('div.row', h('div.grow', dl), h('div', { style: { width: '110px' } }, dlt))), Q.field('یادآوری', h('div.row', h('div.grow', remD), h('div', { style: { width: '110px' } }, remT))),
      edit ? Q.field('تکرار', rec) : null, Q.field('هدف مرتبط', goal), Q.field('Quest مرتبط', quest), Q.field('تگ‌ها', tags, null, 'full'),
      Q.field('زیروظیفه‌ها', subBox, null, 'full'), Q.field('وابستگی (این کار بعد از این‌ها)', deps, 'با Ctrl چند مورد انتخاب کن. کار تا پایان وابستگی‌ها کامل نمی‌شود.', 'full'),
      Q.field('توضیحات', desc, null, 'full'), Q.field('یادداشت', notes, null, 'full'))],
    buttons: (mm) => { const b = Q.btn(edit ? 'ذخیره' : 'ایجاد', { cls: 'primary', onclick: () => go(b) }); return [b, Q.btn('انصراف', { cls: 'ghost', onclick: () => mm.close() })]; } });
    async function go(btn) {
      if (!title.value.trim()) { title.focus(); return Q.toast('عنوان را وارد کن.', 'error'); }
      const dls = dl.get() ? dl.get() + (dlt.value ? ' ' + dlt.value : '') : ''; const rem = remD.get() ? remD.get() + ' ' + (remT.value || '09:00') : '';
      const payload = { title: title.value, description: desc.value, notes: notes.value, priority: +prio.value, difficulty: diff.value, category_id: nz(cat.value), scheduled_date: date.get(), start_time: st.value || '', end_time: et.value || '', duration_min: +dur.value || 30, deadline: dls, reminder: rem, recurrence: rec.value, goal_id: nz(goal.value), quest_id: nz(quest.value), tags: tags.get(), subtasks: subs.filter((s) => s.title.trim()), dependencies: Array.from(deps.selectedOptions).map((x) => +x.value) };
      if (edit) { payload.status = status.value; if (!st.value) payload.start_time = ''; }
      const run = async () => { const r = edit ? await Q.patch('/api/tasks/' + t.id, Object.assign(payload, force.v ? { force: true } : {})) : await Q.post('/api/tasks', Object.assign(payload, force.v ? { force: true } : {}), { quietCodes: ['over_capacity'] }); Q.toast(edit ? 'ذخیره شد.' : 'مأموریت اضافه شد.', 'success'); refresh(o)(r); };
      try { await Q.busy(btn, run); m.close(); } catch (e) {
        if (e.code === 'over_capacity') { const ok = await Q.confirm(e.message + ' با این حال اضافه شود؟', { title: 'ظرفیت روز پر است', okText: 'اضافه کن' }); if (ok) { force.v = true; try { await Q.busy(btn, run); m.close(); } catch (e2) { /* toast shown */ } } }
        else if (!(e instanceof Q.ApiError)) throw e; else errField(m, e);
      }
    }
    title.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(m.foot.firstChild); } });
    return m;
  };

  /* -------------------------------------------------------------- HABIT */
  forms.habit = function (o) {
    o = o || {}; const x = o.habit || {}; const edit = !!x.id;
    const title = h('input.input', { name: 'title', value: x.title || '', maxlength: 100, placeholder: 'مثلاً: نوشیدن آب' }); const desc = h('textarea.textarea', { name: 'description', style: { minHeight: '56px' } }, x.description || '');
    const icon = Q.iconPicker(x.icon || 'bolt'), color = Q.swatches(Q.COLORS, x.color || '#E53945'), cat = Q.catSelect(x.category_id), days = Q.weekdayPicker(x.weekdays || '0123456');
    const target = h('input.input.ltr', { type: 'number', name: 'target_value', min: 0.1, step: 'any', value: x.target_value || 1 }), unit = h('input.input', { name: 'unit', value: x.unit || '', maxlength: 20, placeholder: 'لیوان، صفحه، دقیقه…' });
    const weekly = h('input.input.ltr', { type: 'number', name: 'weekly_target', min: 1, max: 7, value: x.weekly_target || '' }), rem = h('input.input.ltr', { type: 'time', name: 'reminder_time', value: x.reminder_time || '' });
    const status = Q.select([['active', 'فعال'], ['paused', 'متوقف‌شده'], ['archived', 'بایگانی']], x.status || 'active');
    return Q.modal({ title: edit ? 'ویرایش عادت' : 'عادت جدید', code: 'HABIT', size: 'lg', body: [h('div.form-grid', Q.field('عنوان', title, null, 'full'), Q.field('آیکون', icon, null, 'full'), Q.field('رنگ', color), Q.field('دسته‌بندی (مهارت مرتبط)', cat), Q.field('روزهای هفته', days, null, 'full'),
      Q.field('هدف روزانه (مقدار)', target), Q.field('واحد', unit), Q.field('هدف هفتگی (روز)', weekly, 'اختیاری'), Q.field('ساعت یادآوری', rem, 'فقط اعلان داخل برنامه'), edit ? Q.field('وضعیت', status) : null, Q.field('توضیحات', desc, null, 'full'))],
    buttons: (m) => { const b = Q.btn(edit ? 'ذخیره' : 'ایجاد', { cls: 'primary', onclick: () => { if (!title.value.trim()) return Q.toast('عنوان را وارد کن.', 'error'); save(b, m, async () => { const p = { title: title.value, description: desc.value, icon: icon.get(), color: color.get(), category_id: nz(cat.value), weekdays: days.get(), target_value: +target.value || 1, unit: unit.value, weekly_target: weekly.value ? +weekly.value : null, reminder_time: rem.value || '' }; if (edit) p.status = status.value; const r = edit ? await Q.patch('/api/habits/' + x.id, p) : await Q.post('/api/habits', p); Q.toast('ذخیره شد.', 'success'); refresh(o)(r); }); } }); return [b, Q.btn('انصراف', { cls: 'ghost', onclick: () => m.close() })]; } });
  };

  /* --------------------------------------------------------------- GOAL */
  forms.goal = function (o) {
    o = o || {}; const x = o.goal || {}; const edit = !!x.id;
    const title = h('input.input', { name: 'title', value: x.title || '', maxlength: 160, placeholder: 'مثلاً: یادگیری پایتون' }), desc = h('textarea.textarea', { name: 'description', style: { minHeight: '64px' } }, x.description || ''), notes = h('textarea.textarea', { style: { minHeight: '56px' } }, x.notes || '');
    const cat = Q.catSelect(x.category_id), color = Q.swatches(Q.COLORS, x.color || '#E53945'), sd = Q.dateInput({ value: x.start_date || Q.todayISO() }), td = Q.dateInput({ value: x.target_date || '', placeholder: 'تاریخ هدف' });
    const mode = Q.select([['auto', 'خودکار (از مراحل، کارها و Questها)'], ['manual', 'دستی']], x.progress_mode || 'auto'), man = h('input.input.ltr', { type: 'range', min: 0, max: 100, value: x.manual_progress || 0 });
    let ms = []; const msBox = h('div.sub-editor'); const drawMs = () => { Q.clear(msBox); ms.forEach((s, i) => msBox.appendChild(h('div.srow', h('input.input.sm', { value: s, maxlength: 200, oninput: (e) => { ms[i] = e.target.value; } }), h('button.btn.ghost.xs.icon', { type: 'button', 'aria-label': 'حذف', onclick: () => { ms.splice(i, 1); drawMs(); } }, Q.icon('x', 'sm'))))); msBox.appendChild(h('input.input.sm', { placeholder: 'مرحله جدید + Enter', onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); const v = e.target.value.trim(); if (v) { ms.push(v); drawMs(); Q.$$('input.input.sm', msBox).pop().focus(); } } } })); }; drawMs();
    return Q.modal({ title: edit ? 'ویرایش هدف' : 'هدف جدید', code: 'GOAL', size: 'lg', body: [h('div.form-grid', Q.field('عنوان', title, null, 'full'), Q.field('دسته‌بندی', cat), Q.field('رنگ', color), Q.field('تاریخ شروع', sd), Q.field('تاریخ هدف', td), Q.field('نحوه پیشرفت', mode), Q.field('پیشرفت دستی', man),
      edit ? null : Q.field('مراحل (Milestones)', msBox, null, 'full'), Q.field('توضیحات', desc, null, 'full'), Q.field('یادداشت', notes, null, 'full'))],
    buttons: (m) => { const b = Q.btn(edit ? 'ذخیره' : 'ایجاد هدف', { cls: 'primary', onclick: () => { if (!title.value.trim()) return Q.toast('عنوان را وارد کن.', 'error'); save(b, m, async () => { const p = { title: title.value, description: desc.value, notes: notes.value, category_id: nz(cat.value), color: color.get(), start_date: sd.get(), target_date: td.get(), progress_mode: mode.value, manual_progress: +man.value }; if (!edit) p.milestones = ms.filter((s) => s.trim()); const r = edit ? await Q.patch('/api/goals/' + x.id, p) : await Q.post('/api/goals', p); Q.toast('ذخیره شد.', 'success'); refresh(o)(r); }); } }); return [b, Q.btn('انصراف', { cls: 'ghost', onclick: () => m.close() })]; } });
  };

  /* -------------------------------------------------------------- QUEST */
  forms.quest = async function (o) {
    o = o || {}; const x = o.quest || {}; const edit = !!x.id;
    const [goals, quests] = await Promise.all([Q.get('/api/goals', { status: 'active' }, { silent: true }).catch(() => []), Q.get('/api/quests', { limit: 100 }, { silent: true }).then((r) => r.items.filter((q) => !q.is_system && q.id !== x.id && q.status !== 'abandoned')).catch(() => [])]);
    const title = h('input.input', { name: 'title', value: x.title || '', maxlength: 160, placeholder: 'مثلاً: پروژه نهایی را تحویل بده' }), desc = h('textarea.textarea', { name: 'description', style: { minHeight: '64px' } }, x.description || '');
    const type = Q.select([['personal', 'Personal Quest'], ['daily', 'Daily Quest'], ['weekly', 'Weekly Mission'], ['monthly', 'Monthly Challenge'], ['epic', 'Epic Quest']], x.qtype || 'personal'), diff = Q.select([['easy', 'ساده (تا ۶۰ XP)'], ['medium', 'متوسط (تا ۱۲۰ XP)'], ['hard', 'دشوار (تا ۲۵۰ XP)'], ['epic', 'حماسی (تا ۶۰۰ XP)']], x.difficulty || 'medium');
    const xp = h('input.input.ltr', { type: 'number', name: 'xp_reward', min: 0, max: 600, value: x.xp_reward != null ? x.xp_reward : 100 });
    const sd = Q.dateInput({ value: x.start_date || Q.todayISO() }), dd = Q.dateInput({ value: x.deadline || '', placeholder: 'مهلت' });
    const goal = Q.select([[0, 'بدون هدف'], ...goals.map((g) => [g.id, g.title])], x.goal_id || 0), cat = Q.catSelect(x.category_id);
    const pre = Q.select([[0, 'بدون پیش‌نیاز'], ...quests.map((q) => [q.id, q.title])], x.prereq_id || 0), parent = Q.select([[0, 'مستقل'], ...quests.filter((q) => q.qtype === 'epic' || q.qtype === 'personal').map((q) => [q.id, 'زیرمجموعه: ' + q.title])], x.parent_id || 0);
    let steps = []; const sBox = h('div.sub-editor'); const drawS = () => { Q.clear(sBox); steps.forEach((s, i) => sBox.appendChild(h('div.srow', h('input.input.sm', { value: s, maxlength: 200, oninput: (e) => { steps[i] = e.target.value; } }), h('button.btn.ghost.xs.icon', { type: 'button', 'aria-label': 'حذف', onclick: () => { steps.splice(i, 1); drawS(); } }, Q.icon('x', 'sm'))))); sBox.appendChild(h('input.input.sm', { placeholder: 'مرحله جدید + Enter', onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); const v = e.target.value.trim(); if (v) { steps.push(v); drawS(); Q.$$('input.input.sm', sBox).pop().focus(); } } } })); }; drawS();
    return Q.modal({ title: edit ? 'ویرایش Quest' : 'Quest جدید', code: 'QUEST', size: 'lg', body: [h('div.form-grid', Q.field('عنوان', title, null, 'full'), Q.field('نوع', type), Q.field('درجه سختی', diff), Q.field('پاداش XP', xp, 'سقف بر اساس سختی اعمال می‌شود.'), Q.field('دسته‌بندی', cat), Q.field('شروع', sd), Q.field('مهلت', dd), Q.field('هدف مرتبط', goal), Q.field('پیش‌نیاز (Quest Chain)', pre), Q.field('والد (Epic)', parent),
      edit ? null : Q.field('مراحل انجام', sBox, 'Quest با تکمیل همه مراحل (و کارهای مرتبط) کامل می‌شود.', 'full'), Q.field('توضیحات', desc, null, 'full'))],
    buttons: (m) => { const b = Q.btn(edit ? 'ذخیره' : 'ایجاد Quest', { cls: 'primary', onclick: () => { if (!title.value.trim()) return Q.toast('عنوان را وارد کن.', 'error'); save(b, m, async () => { const p = { title: title.value, description: desc.value, qtype: type.value, difficulty: diff.value, xp_reward: +xp.value, start_date: sd.get(), deadline: dd.get(), goal_id: nz(goal.value), category_id: nz(cat.value), prereq_id: nz(pre.value), parent_id: nz(parent.value) }; if (!edit) p.steps = steps.filter((s) => s.trim()); const r = edit ? await Q.patch('/api/quests/' + x.id, p) : await Q.post('/api/quests', p); Q.toast('ذخیره شد.', 'success'); refresh(o)(r); }); } }); return [b, Q.btn('انصراف', { cls: 'ghost', onclick: () => m.close() })]; } });
  };

  /* ------------------------------------------------------------ JOURNAL */
  forms.journal = async function (o) {
    o = o || {}; let x = o.entry || {}; const edit = !!x.id; if (edit && x.content === null) x = await Q.get('/api/journal/' + x.id);
    const date = Q.dateInput({ value: x.entry_date || Q.todayISO(), clearable: false }), title = h('input.input', { name: 'title', value: x.title || '', maxlength: 160, placeholder: 'عنوان (اختیاری)' }), content = h('textarea.textarea', { name: 'content', style: { minHeight: '180px' }, placeholder: 'امروز چه گذشت؟' }, x.content || '');
    let mood = x.mood || ''; const moodRow = h('div.seg', { role: 'radiogroup', 'aria-label': 'حال‌وهوا' }, MOODS.map(([k, l]) => h('button' + (mood === k ? '.on' : ''), { type: 'button', role: 'radio', 'aria-checked': mood === k, onclick: (e) => { mood = mood === k ? '' : k; Q.$$('button', moodRow).forEach((b) => { b.classList.remove('on'); b.setAttribute('aria-checked', 'false'); }); if (mood) { e.currentTarget.classList.add('on'); e.currentTarget.setAttribute('aria-checked', 'true'); } } }, Q.icon('mood-' + k, 'sm'), l)));
    const etype = Q.select([['note', 'یادداشت'], ['event', 'اتفاق روز'], ['success', 'موفقیت'], ['problem', 'مشکل'], ['idea', 'ایده']], x.etype || 'note'), cat = h('input.input', { value: x.category || '', maxlength: 40, placeholder: 'دسته‌بندی (مثلاً: درس، کار)' });
    const priv = h('input', { type: 'checkbox', checked: edit ? !!x.is_private : !!Q.settings.journal_private_default });
    return Q.modal({ title: edit ? 'ویرایش یادداشت' : 'یادداشت جدید', code: 'JOURNAL', size: 'lg', body: [h('div.form-grid', Q.field('تاریخ', date), Q.field('نوع', etype), Q.field('عنوان', title, null, 'full'), Q.field('حال‌وهوا (ثبت شخصی، نه تشخیص پزشکی)', moodRow, null, 'full'), Q.field('متن', content, null, 'full'), Q.field('دسته‌بندی', cat), h('div.field', h('label', 'حریم خصوصی'), h('label.check', priv, 'خصوصی (متن در فهرست و جست‌وجو پنهان می‌ماند)')))],
    buttons: (m) => { const b = Q.btn('ذخیره', { cls: 'primary', onclick: () => save(b, m, async () => { const p = { entry_date: date.get(), title: title.value, content: content.value, mood: mood || null, etype: etype.value, category: cat.value, is_private: priv.checked }; const r = edit ? await Q.patch('/api/journal/' + x.id, p) : await Q.post('/api/journal', p); Q.toast('ذخیره شد.', 'success'); refresh(o)(r); }) }); return [b, Q.btn('انصراف', { cls: 'ghost', onclick: () => m.close() })]; } });
  };

  /* ------------------------------------------------------ TASK COMPONENTS */
  async function complete(task, cbx, done) {
    const was = !!task.completed_at;
    try {
      if (cbx) { cbx.classList.toggle('on', !was); cbx.classList.add('pop'); }
      const r = await Q.post('/api/tasks/' + task.id + (was ? '/uncomplete' : '/complete'), {});
      if (!was) { Q.sfx.done(); }
      done && done(r);
    } catch (e) { if (cbx) cbx.classList.toggle('on', was); if (!(e instanceof Q.ApiError)) throw e; }
  }
  Q.completeTask = complete;
  function datePrompt(title, cb) { const dp = Q.dateInput({ value: Q.todayISO(), clearable: false }); Q.modal({ title, size: 'sm', code: 'DATE', body: [dp], buttons: (m) => [Q.btn('تأیید', { cls: 'primary', onclick: () => { m.close(); cb(dp.get()); } }), Q.btn('انصراف', { cls: 'ghost', onclick: () => m.close() })] }); }
  async function postpone(task, days, date, onChange) {
    const run = async (force) => Q.post('/api/tasks/' + task.id + '/postpone', Object.assign(date ? { date } : { days }, force ? { force: true } : {}), { quietCodes: ['over_capacity'] });
    try { await run(false); Q.toast('منتقل شد.', 'success'); onChange(); } catch (e) { if (e.code === 'over_capacity') { if (await Q.confirm(e.message + ' با این حال منتقل شود؟', { title: 'ظرفیت روز پر است' })) { await run(true); onChange(); } } else if (!(e instanceof Q.ApiError)) throw e; }
  }
  Q.taskMenu = function (task, onChange, x, y) {
    onChange = onChange || (() => Q.reload && Q.reload());
    const items = [{ label: 'مشاهده جزئیات', icon: 'info', onClick: () => Q.taskDetail(task.id, onChange) }, { label: 'ویرایش', icon: 'edit', onClick: async () => { const full = await Q.get('/api/tasks/' + task.id); forms.task({ task: full, onSaved: onChange }); } },
      task.status === 'archived' ? { label: 'بازگردانی', icon: 'restore', onClick: async () => { await Q.post('/api/tasks/' + task.id + '/restore', {}); onChange(); } } : null,
      { sep: true }, { header: 'POSTPONE' }, { label: 'انتقال به فردا', icon: 'arrow-right', onClick: () => postpone(task, 1, null, onChange) }, { label: 'انتقال به ۲ روز بعد', icon: 'arrow-right', onClick: () => postpone(task, 2, null, onChange) }, { label: 'انتقال به هفته بعد', icon: 'arrow-right', onClick: () => postpone(task, 7, null, onChange) }, { label: 'انتخاب تاریخ…', icon: 'calendar', onClick: () => datePrompt('انتقال به تاریخ', (d) => d && postpone(task, 0, d, onChange)) },
      { header: 'PRIORITY' }, ...PRIO.map(([v, l]) => ({ label: (task.priority === v ? '● ' : '') + 'اولویت ' + l, icon: 'flag', onClick: async () => { await Q.patch('/api/tasks/' + task.id, { priority: v }); onChange(); } })),
      { sep: true }, { label: 'تنظیم یادآوری…', icon: 'alarm', onClick: () => { const dd = Q.dateInput({ value: task.reminder ? task.reminder.slice(0, 10) : Q.todayISO() }), tt = h('input.input.ltr', { type: 'time', value: task.reminder ? task.reminder.slice(11, 16) : '09:00' }); Q.modal({ title: 'یادآوری', code: 'REMINDER', size: 'sm', body: [Q.field('تاریخ', dd), Q.field('ساعت', tt)], buttons: (m) => [Q.btn('ثبت', { cls: 'primary', onclick: async () => { await Q.patch('/api/tasks/' + task.id, { reminder: dd.get() ? dd.get() + ' ' + (tt.value || '09:00') : '' }); m.close(); Q.toast('یادآوری ثبت شد.', 'success'); onChange(); } }), Q.btn('حذف یادآوری', { cls: 'ghost', onclick: async () => { await Q.patch('/api/tasks/' + task.id, { reminder: '' }); m.close(); onChange(); } })] }); } },
      { label: 'تبدیل به Quest', icon: 'quests', onClick: async () => { await Q.post('/api/tasks/' + task.id + '/to-quest', {}); Q.toast('Quest ساخته شد.', 'success'); onChange(); } },
      task.status !== 'archived' ? { label: 'بایگانی', icon: 'archive', onClick: async () => { await Q.post('/api/tasks/' + task.id + '/status', { status: 'archived' }); Q.toast('بایگانی شد.'); onChange(); } } : null,
      { label: 'حذف', icon: 'trash', danger: true, onClick: async () => { if (await Q.confirm('«' + task.title + '» حذف شود؟', { danger: true, okText: 'حذف', detail: 'XP قبلاً دریافت‌شده حفظ می‌شود و دوباره محاسبه نخواهد شد.' })) { await Q.delete('/api/tasks/' + task.id); Q.toast('حذف شد.'); onChange(); } } }];
    Q.menu(items, x, y);
  };
  Q.taskRow = function (t, o) {
    o = o || {}; const onChange = o.onChange || (() => Q.reload && Q.reload()); const done = !!t.completed_at;
    const cbx = h('button.cbx' + (done ? '.on' : '') + (t.blocked && !done ? '.locked' : ''), { type: 'button', role: 'checkbox', 'aria-checked': done, 'aria-label': done ? 'بازگردانی ' + t.title : 'انجام شد: ' + t.title, onclick: (e) => { e.stopPropagation(); complete(t, cbx, onChange); } }, (() => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.innerHTML = '<path d="m4 12.5 5 5L20 6.5"/>'; return s; })());
    const meta = h('div.meta');
    if (t.category_name) meta.appendChild(h('span.chip', { style: { color: t.category_color } }, h('i.sw'), h('span', { style: { color: 'var(--text-2)' } }, t.category_name)));
    if (t.start_time) meta.appendChild(h('span.chip.ghost.mono', Q.icon('clock', 'sm'), Q.hm(t.start_time) + (t.end_time ? '–' + Q.hm(t.end_time) : '')));
    else if (t.duration_min && !o.hideDuration) meta.appendChild(h('span.chip.ghost', Q.dur(t.duration_min)));
    if (t.deadline) meta.appendChild(h('span.chip' + (t.overdue ? '.warn' : '.ghost'), Q.icon('flag', 'sm'), 'مهلت ' + Q.jdate(t.deadline.slice(0, 10), { noYear: true })));
    if (t.overdue && !t.deadline) meta.appendChild(h('span.chip.warn', 'عقب‌افتاده'));
    if (t.subtasks_total) meta.appendChild(h('span.chip.ghost', Q.fa(t.subtasks_done + '/' + t.subtasks_total), ' زیروظیفه'));
    if (t.blocked) meta.appendChild(h('span.chip.warn', Q.icon('lock', 'sm'), 'منتظر وابستگی'));
    if (t.recurrence && t.recurrence !== 'none') meta.appendChild(h('span.chip.ghost', Q.icon('loop', 'sm'), 'تکرارشونده'));
    if (t.reminder) meta.appendChild(h('span.chip.ghost', Q.icon('alarm', 'sm')));
    if (t.timer_started_at) meta.appendChild(h('span.chip.acc', 'تایمر روشن'));
    (t.tags || []).slice(0, 3).forEach((g) => meta.appendChild(h('span.chip.ghost', '#' + g)));
    const more = h('button.btn.ghost.xs.icon', { type: 'button', 'aria-label': 'گزینه‌ها', onclick: (e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); Q.taskMenu(t, onChange, r.left, r.bottom + 4); } }, Q.icon('more', 'sm'));
    const row = h('div.item.task-row' + (done ? '.done' : '') + (t.overdue ? '.overdue' : ''), { tabindex: 0, onclick: () => Q.taskDetail(t.id, onChange), onkeydown: (e) => { if (e.key === 'Enter') Q.taskDetail(t.id, onChange); } },
      o.draggable ? h('span.grip', { 'aria-hidden': true }, Q.icon('drag', 'sm')) : null, cbx, h('div.t', h('div.ttl', t.title), meta), Q.prio(t.priority), more);
    row.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); Q.taskMenu(t, onChange, e.clientX, e.clientY); });
    return row;
  };
  Q.taskDetail = async function (id, onChange) {
    onChange = onChange || (() => Q.reload && Q.reload());
    const body = h('div', Q.skeleton(4)); const dr = Q.drawer({ title: 'جزئیات مأموریت', code: 'TASK // DETAIL', body, onClose: () => { clearInterval(tm); } }); let tm = null, closedChanged = false;
    const wrapChange = () => { closedChanged = true; onChange(); };
    async function draw() {
      const t = await Q.get('/api/tasks/' + id); Q.clear(body);
      const kv = h('dl.kv', h('dt', 'وضعیت'), h('dd', ({ backlog: 'Backlog', todo: 'To Do', in_progress: 'In Progress', completed: 'Completed', archived: 'Archived' })[t.status]), h('dt', 'اولویت'), h('dd', Q.prio(t.priority)), h('dt', 'سختی'), h('dd', ({ easy: 'ساده', medium: 'متوسط', hard: 'دشوار' })[t.difficulty] + ' — XP: ' + Q.fa(t.xp_earned)),
        t.scheduled_date ? [h('dt', 'برنامه'), h('dd', Q.jdate(t.scheduled_date, { weekday: true }) + (t.start_time ? ' · ' + Q.hm(t.start_time) + (t.end_time ? '–' + Q.hm(t.end_time) : '') : ''))] : null, h('dt', 'مدت تخمینی'), h('dd', Q.dur(t.duration_min)),
        t.actual_min != null ? [h('dt', 'زمان واقعی'), h('dd', Q.dur(t.actual_min))] : null, t.deadline ? [h('dt', 'مهلت'), h('dd', Q.jdate(t.deadline.slice(0, 10)) + (t.deadline.length > 10 ? ' · ' + Q.fa(t.deadline.slice(11)) : ''))] : null,
        t.reminder ? [h('dt', 'یادآوری'), h('dd', Q.jdate(t.reminder.slice(0, 10)) + ' · ' + Q.fa(t.reminder.slice(11)))] : null, t.recurrence !== 'none' ? [h('dt', 'تکرار'), h('dd', REC.find((r) => r[0] === t.recurrence)[1])] : null,
        t.tags.length ? [h('dt', 'تگ‌ها'), h('dd', t.tags.map((g) => h('span.chip.ghost', { style: { marginInlineEnd: '4px' } }, '#' + g)))] : null,
        t.dependencies.length ? [h('dt', 'وابستگی‌ها'), h('dd', t.dependencies.map((dd) => h('div', (dd.done ? '✔ ' : '○ ') + dd.title)))] : null);
      const subs = h('div.stack.sm', t.subtasks.map((s) => h('label.check', h('input', { type: 'checkbox', checked: !!s.done, onchange: async (e) => { await Q.patch('/api/subtasks/' + s.id, { done: e.target.checked }); wrapChange(); draw(); } }), h('span', { style: { textDecoration: s.done ? 'line-through' : 'none' } }, s.title))));
      const addSub = h('input.input.sm', { placeholder: 'زیروظیفه جدید + Enter', maxlength: 200, onkeydown: async (e) => { if (e.key === 'Enter' && e.target.value.trim()) { await Q.post('/api/tasks/' + id + '/subtasks', { title: e.target.value }); wrapChange(); draw(); } } });
      const timerBox = h('div.row');
      if (t.status !== 'archived' && t.status !== 'completed') {
        if (t.timer_started_at) { let sec = t.timer_elapsed_sec || 0; const lab = h('span.mono.acc', Q.mmss(sec)); clearInterval(tm); tm = setInterval(() => { sec++; lab.textContent = Q.mmss(sec); }, 1000); timerBox.append(lab, Q.btn('توقف تایمر', { cls: 'sm', icon: 'stop', onclick: async () => { await Q.post('/api/tasks/' + id + '/timer', { action: 'stop' }); wrapChange(); draw(); } })); }
        else timerBox.append(Q.btn('شروع تایمر واقعی', { cls: 'sm ghost', icon: 'play', onclick: async () => { await Q.post('/api/tasks/' + id + '/timer', { action: 'start' }); wrapChange(); draw(); } }), h('span.help.muted', { style: { fontSize: '.74rem' } }, 'اختیاری — زمان واقعی انجام کار ثبت می‌شود.'));
      }
      body.append(h('h3', { style: { margin: '0 0 6px', fontSize: '1.15rem' } }, t.title), t.description ? h('p.muted', { style: { whiteSpace: 'pre-wrap' } }, t.description) : null, h('hr.divider'), kv,
        h('div.hline', 'SUBTASKS'), subs, addSub, h('div.hline', 'TIME'), timerBox, t.notes ? [h('div.hline', 'NOTES'), h('p', { style: { whiteSpace: 'pre-wrap' } }, t.notes)] : null,
        h('div.hline', 'HISTORY'), h('div.timeline-hist', t.history.length ? t.history.map((hh) => h('div.ev', ({ create: 'ایجاد شد', complete: 'کامل شد', update: 'ویرایش شد', reschedule: 'برنامه تغییر کرد', postpone: 'منتقل شد', archive: 'بایگانی شد', restore: 'بازگردانی شد', status: 'وضعیت تغییر کرد', recur: 'از روی تکرار ساخته شد' })[hh.action] || hh.action, h('div.tm', Q.rel(hh.created_at)))) : h('div.muted', 'هنوز رویدادی نیست.')));
      let foot = dr.el.querySelector('.modal-f'); if (!foot) { foot = h('div.modal-f'); dr.el.appendChild(foot); } Q.clear(foot);
      foot.append(Q.btn(t.completed_at ? 'بازگردانی به انجام‌نشده' : 'انجام شد', { cls: 'primary', icon: 'check', onclick: () => complete(t, null, () => { wrapChange(); draw(); }) }), Q.btn('ویرایش', { cls: 'ghost', icon: 'edit', onclick: () => { dr.close(); forms.task({ task: t, onSaved: onChange }); } }), Q.btn('', { cls: 'ghost icon', icon: 'more', aria: 'گزینه‌ها', onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); Q.taskMenu(t, () => { dr.close(); onChange(); }, r.left, r.top - 260); } }));
    }
    try { await draw(); } catch (e) { dr.close(); }
  };
})();

/* ---------------------------------------------------- habit helpers (shared) */
(function () {
  const Q = window.Q, h = Q.h;
  Q.habitDone = (hb) => !!(hb.today_log && hb.today_log.value >= hb.target_value);
  Q.habitLog = async function (hb, date, value, note) {
    const body = { date: date || Q.todayISO() }; if (value === 0) body.done = false; else body.value = value; if (note) body.note = note;
    const r = await Q.post('/api/habits/' + hb.id + '/log', body); return r;
  };
  Q.habitPrompt = function (hb, date, onChange) {
    const cur = (hb.logs || []).find((l) => l.log_date === date) || (date === Q.todayISO() ? hb.today_log : null) || {};
    const val = h('input.input.ltr', { type: 'number', min: 0, step: 'any', value: cur.value != null ? cur.value : hb.target_value }), note = h('textarea.textarea', { style: { minHeight: '56px' }, maxlength: 500 }, cur.note || '');
    Q.modal({ title: hb.title + ' — ' + Q.jdate(date), code: 'HABIT LOG', size: 'sm', body: [Q.field('مقدار انجام‌شده' + (hb.unit ? ' (' + hb.unit + ')' : '') + ' — هدف: ' + Q.fa(hb.target_value), val), Q.field('توضیحات', note)],
      buttons: (m) => [Q.btn('ثبت', { cls: 'primary', onclick: async () => { await Q.habitLog(hb, date, +val.value || 0, note.value); m.close(); onChange && onChange(); } }), cur.value ? Q.btn('حذف ثبت', { cls: 'danger', onclick: async () => { await Q.habitLog(hb, date, 0); m.close(); onChange && onChange(); } }) : null, Q.btn('انصراف', { cls: 'ghost', onclick: () => m.close() })] });
  };
  Q.habitRow = function (hb, onChange) {
    const done = Q.habitDone(hb); const val = hb.today_log ? hb.today_log.value : 0; const multi = hb.target_value > 1;
    const cbx = h('button.cbx' + (done ? '.on' : ''), { type: 'button', role: 'checkbox', 'aria-checked': done, 'aria-label': (done ? 'لغو ' : 'ثبت ') + hb.title, style: { borderColor: done ? '' : hb.color }, onclick: async () => { cbx.classList.add('pop'); await Q.habitLog(hb, Q.todayISO(), done ? 0 : hb.target_value); if (!done) Q.sfx.done(); onChange && onChange(); } }, (() => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.innerHTML = '<path d="m4 12.5 5 5L20 6.5"/>'; return s; })());
    return h('div.item' + (done ? '.done' : ''), cbx, h('span', { style: { color: hb.color } }, Q.icon(hb.icon || 'bolt')),
      h('div.t', h('div.ttl', hb.title), h('div.meta', multi ? h('span.mono', Q.fa(val + '/' + hb.target_value) + (hb.unit ? ' ' + hb.unit : '')) : null, hb.streak ? h('span.chip.' + (hb.streak >= 7 ? 'acc' : 'ghost'), Q.icon('flame', 'sm'), Q.fa(hb.streak) + ' روز') : h('span.muted', 'شروع استریک امروز'))),
      multi ? h('button.btn.ghost.xs', { type: 'button', 'aria-label': 'ثبت مقدار', onclick: () => Q.habitPrompt(hb, Q.todayISO(), onChange) }, Q.icon('edit', 'sm')) : null,
      h('div.row', { style: { gap: '2px' }, 'aria-label': 'هفت روز گذشته' }, hb.last7.map((d) => h('i', { style: { width: '6px', height: '14px', background: d.done ? hb.color : (d.scheduled ? 'var(--panel-3)' : 'transparent'), border: d.scheduled || d.done ? 'none' : '1px dashed var(--line)' }, 'data-tip': Q.jshort(d.date) + (d.done ? ' ✔' : '') }))));
  };
})();
