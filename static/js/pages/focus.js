/* Focus Room — pomodoro / custom timer, breaks, ambient sounds (WebAudio), fullscreen */
Q.ready(async (root) => {
  const h = Q.h; const qs = new URLSearchParams(location.search); const S = Q.settings;
  let d = null; let mode = Q.store.get('focus.mode', 'pomodoro'); let sound = Q.store.get('focus.sound', 'off'); let customMin = Q.store.get('focus.custom', 45); let taskId = ''; let label = '';
  let phase = 'idle'; /* idle | focus | break */
  let run = null; /* {id, startMs, plannedSec, pausedMs, pausedAt} */ let brk = null; /* {endMs, totalSec, long} */
  let ticker = null, full = null, doneCount = 0;
  const SOUNDS = [['off', 'بی‌صدا'], ['rain', 'باران'], ['forest', 'جنگل'], ['space', 'فضا'], ['white', 'نویز سفید'], ['deep', 'تمرکز عمیق']];

  /* -------------------------------------------------- ambient sound engine */
  const Amb = (() => {
    let nodes = [], master = null, timer = null;
    const noiseBuf = (c, type) => { const n = c.sampleRate * 2, b = c.createBuffer(1, n, c.sampleRate), o = b.getChannelData(0); let last = 0; for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; if (type === 'brown') { last = (last + 0.02 * w) / 1.02; o[i] = last * 3.5; } else o[i] = w; } return b; };
    const src = (c, type) => { const s = c.createBufferSource(); s.buffer = noiseBuf(c, type); s.loop = true; s.start(); nodes.push(s); return s; };
    const filt = (c, type, f, q) => { const x = c.createBiquadFilter(); x.type = type; x.frequency.value = f; if (q) x.Q.value = q; return x; };
    return {
      stop() { clearInterval(timer); nodes.forEach((n) => { try { n.stop && n.stop(); n.disconnect(); } catch (e) { /* ignore */ } }); nodes = []; if (master) { try { master.disconnect(); } catch (e) { /* ignore */ } master = null; } },
      start(kind) {
        this.stop(); if (kind === 'off' || !S.sounds) return; const c = Q.audio(); if (!c) return; master = c.createGain(); master.gain.value = 0.0001; master.gain.exponentialRampToValueAtTime(0.25, c.currentTime + 1.5); master.connect(c.destination);
        if (kind === 'white') { src(c, 'white').connect(filt(c, 'lowpass', 6000)).connect(master); }
        else if (kind === 'rain') { src(c, 'white').connect(filt(c, 'highpass', 900)).connect(filt(c, 'lowpass', 7500)).connect(master); }
        else if (kind === 'deep') { src(c, 'brown').connect(filt(c, 'lowpass', 400)).connect(master); }
        else if (kind === 'forest') { src(c, 'brown').connect(filt(c, 'lowpass', 900)).connect(master); timer = setInterval(() => { if (Math.random() < .5 || !master) return; const o = c.createOscillator(), g = c.createGain(); o.type = 'sine'; const f = 2400 + Math.random() * 1600; o.frequency.setValueAtTime(f, c.currentTime); o.frequency.exponentialRampToValueAtTime(f * 1.3, c.currentTime + .12); g.gain.setValueAtTime(0.0001, c.currentTime); g.gain.exponentialRampToValueAtTime(.02, c.currentTime + .03); g.gain.exponentialRampToValueAtTime(.0001, c.currentTime + .2); o.connect(g).connect(master); o.start(); o.stop(c.currentTime + .25); }, 2600); }
        else if (kind === 'space') { [55, 82.4, 110.3].forEach((f, i) => { const o = c.createOscillator(), g = c.createGain(), l = c.createOscillator(), lg = c.createGain(); o.type = 'sine'; o.frequency.value = f; g.gain.value = .12; l.frequency.value = .05 + i * .03; lg.gain.value = .06; l.connect(lg).connect(g.gain); o.connect(g).connect(master); o.start(); l.start(); nodes.push(o, l); }); src(c, 'brown').connect(filt(c, 'lowpass', 200)).connect(master); }
      },
    };
  })();

  /* ------------------------------------------------------------- helpers */
  const nowMs = () => Date.now();
  const activeSec = () => run ? Math.max(0, (nowMs() - run.startMs - run.pausedMs - (run.pausedAt ? nowMs() - run.pausedAt : 0)) / 1000) : 0;
  const remaining = () => phase === 'focus' ? Math.max(0, run.plannedSec - activeSec()) : phase === 'break' ? Math.max(0, (brk.endMs - nowMs()) / 1000) : (mode === 'pomodoro' ? S.pomodoro_min : customMin) * 60;
  const total = () => phase === 'focus' ? run.plannedSec : phase === 'break' ? brk.totalSec : (mode === 'pomodoro' ? S.pomodoro_min : customMin) * 60;

  async function load() { d = await Q.get('/api/focus'); if (d.running && !run && phase === 'idle') adopt(d.running); draw(); }
  Q.reload = load;
  function adopt(r) { const startMs = Q.utc(r.started_at).getTime(); run = { id: r.id, startMs, plannedSec: r.planned_min * 60, pausedMs: 0, pausedAt: 0 }; phase = 'focus'; sound = r.sound || 'off'; label = r.label || ''; taskId = r.task_id || ''; if (activeSec() >= run.plannedSec) { finish(false); return; } startTicker(); Amb.start(sound); Q.toast('جلسه تمرکز قبلی ادامه پیدا کرد.', 'info'); }

  async function start() {
    const planned = mode === 'pomodoro' ? S.pomodoro_min : customMin;
    try { const r = await Q.post('/api/focus/start', { mode, planned_min: planned, label, task_id: taskId || null, sound }); run = { id: r.id, startMs: Date.now(), plannedSec: planned * 60, pausedMs: 0, pausedAt: 0 }; } catch (e) { return; }
    phase = 'focus'; Q.sfx.ping(); Amb.start(sound); startTicker(); draw();
  }
  async function finish(abandon) {
    if (!run) return; const mins = Math.min(Math.floor(activeSec() / 60), Math.round(run.plannedSec / 60)); const pausedSec = Math.round((run.pausedMs + (run.pausedAt ? nowMs() - run.pausedAt : 0)) / 1000); const id = run.id;
    Amb.stop(); stopTicker(); run = null;
    try { const r = await Q.post('/api/focus/' + id + '/finish', { actual_min: mins, paused_sec: pausedSec, abandon: !!abandon });
      if (!abandon && r.session.status === 'completed') { doneCount++; Q.sfx.chime(); Q.toast('جلسه تمرکز ' + Q.fa(r.session.actual_min) + ' دقیقه‌ای ثبت شد' + (r.capped ? ' (سقف XP روزانه تمرکز پر شده)' : '') + '.', 'success'); window.QEye && QEye.react && QEye.react('happy');
        const long = doneCount % (S.long_break_every || 4) === 0; const bm = long ? S.long_break_min : S.short_break_min; brk = { endMs: nowMs() + bm * 60000, totalSec: bm * 60, long }; phase = 'break'; startTicker(); }
      else { phase = 'idle'; if (!abandon) Q.toast('جلسه کوتاه‌تر از ۵ دقیقه بود و XP نگرفت.', 'warn'); }
    } catch (e) { phase = 'idle'; }
    await load();
  }
  function startTicker() { stopTicker(); ticker = setInterval(tick, 500); tick(); }
  function stopTicker() { clearInterval(ticker); ticker = null; }
  function tick() {
    if (phase === 'focus' && !run.pausedAt && activeSec() >= run.plannedSec) { finish(false); return; }
    if (phase === 'break' && remaining() <= 0) { phase = 'idle'; stopTicker(); Q.sfx.ping(); Q.toast('استراحت تمام شد. آماده جلسه بعد؟', 'info'); draw(); return; }
    paint();
  }
  function paint() {
    const rem = Math.ceil(remaining()), tot = total(); const mm = Q.mmss(rem); const frac = phase === 'idle' ? 0 : 1 - rem / tot;
    document.querySelectorAll('.timer-ring').forEach((r) => { const t = r.querySelector('.t'); if (t) t.textContent = Q.fa(mm); const fg = r.querySelector('.fgc'); if (fg) { const C = +fg.getAttribute('data-c'); fg.style.strokeDashoffset = C * (1 - frac); } });
    document.title = (phase !== 'idle' ? Q.fa(mm) + ' · ' : '') + 'QORLITH';
  }
  const ring = () => { const R = 90, C = 2 * Math.PI * R; const NS = 'http://www.w3.org/2000/svg'; const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 200 200');
    svg.innerHTML = '<circle class="bgc" cx="100" cy="100" r="' + R + '" fill="none" stroke-width="6"/><circle class="fgc" data-c="' + C + '" cx="100" cy="100" r="' + R + '" fill="none" stroke-width="6" stroke-linecap="square" stroke-dasharray="' + C + '" stroke-dashoffset="' + C + '"/>';
    return h('div.timer-ring' + (phase === 'break' ? '.break' : '') + (phase !== 'idle' ? '.running' : ''), { role: 'timer', 'aria-live': 'off' }, svg, h('div.digits', h('div.t', Q.fa(Q.mmss(Math.ceil(remaining())))), h('div.m', phase === 'focus' ? 'FOCUS' : phase === 'break' ? (brk.long ? 'LONG BREAK' : 'BREAK') : 'READY'))); };

  function controls() {
    if (phase === 'idle') return h('div.row', Q.btn('شروع تمرکز', { cls: 'primary', icon: 'play', onclick: start }), mode === 'custom' ? null : null);
    if (phase === 'break') return h('div.row', Q.btn('رد کردن استراحت', { cls: 'ghost', onclick: () => { phase = 'idle'; stopTicker(); draw(); } }));
    const paused = !!run.pausedAt;
    return h('div.row.wrap', { style: { justifyContent: 'center' } }, Q.btn(paused ? 'ادامه' : 'توقف موقت', { cls: '', icon: paused ? 'play' : 'pause', onclick: () => { if (paused) { run.pausedMs += nowMs() - run.pausedAt; run.pausedAt = 0; Amb.start(sound); } else { run.pausedAt = nowMs(); Amb.stop(); } draw(); } }),
      Q.btn('پایان و ثبت', { cls: 'primary', icon: 'check', onclick: async () => { if (activeSec() < 300 && !await Q.confirm('کمتر از ۵ دقیقه تمرکز کرده‌ای؛ XP ثبت نمی‌شود. پایان بدهیم؟', { okText: 'پایان' })) return; finish(false); } }),
      Q.btn('رها کردن', { cls: 'ghost danger', onclick: async () => { if (await Q.confirm('جلسه بدون XP رها شود؟', { okText: 'رها کن' })) finish(true); } }), Q.btn('تمام‌صفحه', { cls: 'ghost', icon: 'fullscreen', onclick: openFull }));
  }
  function openFull() {
    if (full) return; const task = d.tasks.find((t) => t.id == taskId);
    full = h('div.focus-full', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'تمرکز تمام‌صفحه' }, h('button.btn.icon.x', { type: 'button', 'aria-label': 'خروج', onclick: closeFull }, Q.icon('x')), h('div.lbl-task', label || (task && task.title) || 'تمرکز'), ring(), h('div', controlsFull()));
    document.body.appendChild(full); try { full.requestFullscreen && full.requestFullscreen().catch(() => {}); } catch (e) { /* ignore */ } paint();
    document.addEventListener('keydown', escFull);
  }
  const escFull = (e) => { if (e.key === 'Escape') closeFull(); };
  function closeFull() { if (!full) return; full.remove(); full = null; document.removeEventListener('keydown', escFull); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); draw(); }
  const controlsFull = () => { const paused = run && !!run.pausedAt; return h('div.row', Q.btn(paused ? 'ادامه' : 'توقف', { icon: paused ? 'play' : 'pause', onclick: () => { if (paused) { run.pausedMs += nowMs() - run.pausedAt; run.pausedAt = 0; Amb.start(sound); } else { run.pausedAt = nowMs(); Amb.stop(); } if (full) { const c = full.lastChild; c.replaceWith(h('div', controlsFull())); } } }), Q.btn('پایان و ثبت', { cls: 'primary', onclick: () => { closeFull(); finish(false); } })); };

  function setup() {
    const idle = phase === 'idle'; const ts = Q.select([['', 'بدون مأموریت'], ...d.tasks.map((t) => [t.id, t.title])], taskId); ts.disabled = !idle; ts.addEventListener('change', () => { taskId = ts.value; });
    const lb = h('input.input', { placeholder: 'روی چه چیزی تمرکز می‌کنی؟ (اختیاری)', maxlength: 120, value: label, disabled: !idle, oninput: (e) => { label = e.target.value; } });
    const cm = h('input.input.ltr', { type: 'number', min: 1, max: 240, value: customMin, disabled: !idle, 'aria-label': 'دقیقه', onchange: (e) => { customMin = Math.max(1, Math.min(240, +e.target.value || 25)); Q.store.set('focus.custom', customMin); draw(); } });
    return h('div.stack', { style: { maxWidth: '420px', width: '100%' } }, h('div.seg', { style: { alignSelf: 'center' } }, [['pomodoro', 'Pomodoro ' + Q.fa(S.pomodoro_min) + '/' + Q.fa(S.short_break_min)], ['custom', 'سفارشی']].map(([k, l]) => h('button' + (mode === k ? '.on' : ''), { type: 'button', disabled: !idle, onclick: () => { mode = k; Q.store.set('focus.mode', k); draw(); } }, l))),
      mode === 'custom' ? Q.field('مدت (دقیقه)', cm) : null, Q.field('مأموریت مرتبط', ts), Q.field('برچسب', lb));
  }
  function soundRow() { return h('div.sound-row', SOUNDS.map(([k, l]) => h('button.btn.sm' + (sound === k ? '.primary' : '.ghost'), { type: 'button', 'aria-pressed': sound === k, onclick: () => { sound = k; Q.store.set('focus.sound', k); if (phase === 'focus' && !run.pausedAt) Amb.start(k); draw(); } }, l))); }

  function summary() {
    const goal = d.goal, m = d.today.minutes; const cv = h('canvas', { 'aria-label': 'تمرکز ۱۴ روز اخیر' });
    requestAnimationFrame(() => { const c = Q.chartColors(); Q.chart(cv, { type: 'bar', data: { labels: d.days.map((x) => Q.jshort(x.date).slice(5)), datasets: [{ label: 'دقیقه', data: d.days.map((x) => x.minutes), backgroundColor: c.acc }] }, options: { plugins: { legend: { display: false } }, maintainAspectRatio: false } }); });
    return h('div.stack', h('section.panel', h('div.panel-h', h('h3', 'هدف امروز')), h('div.row', { style: { gap: '16px' } }, Q.ring(Math.min(100, 100 * m / Math.max(1, goal)), 80, Q.fa(Math.round(100 * m / Math.max(1, goal))) + '٪', 7), h('div.stack.sm', h('div.stat', h('div.k', 'TODAY'), h('div.v', Q.fa(m), h('small', ' / ' + Q.fa(goal) + ' دقیقه'))), h('div.muted', { style: { fontSize: '.74rem' } }, Q.fa(d.today.sessions) + ' جلسه · XP امروز: ' + Q.fa(d.focus_xp_today) + ' / ' + Q.fa(d.focus_daily_cap)))), h('div.muted', { style: { fontSize: '.72rem', marginTop: '8px' } }, 'هر ۲۵ دقیقه تمرکز واقعی ' + Q.fa(d.xp_per_25) + ' XP؛ جلسه زیر ' + Q.fa(d.min_minutes) + ' دقیقه XP ندارد و سقف روزانه دارد.')),
      h('section.panel', h('div.panel-h', h('h3', '۱۴ روز اخیر')), h('div.chart-box.sm', cv)),
      h('section.panel', h('div.panel-h', h('h3', 'آمار کل')), h('div.grid.g-2', h('div.stat', h('div.k', 'SESSIONS'), h('div.v', Q.fa(d.stats.sessions))), h('div.stat', h('div.k', 'TOTAL'), h('div.v', Q.dur(d.stats.minutes))), h('div.stat', h('div.k', 'LONGEST'), h('div.v', Q.dur(d.stats.longest))), h('div.stat', h('div.k', 'AVG'), h('div.v', Q.dur(d.stats.avg))))));
  }
  function history() {
    return h('section.panel', h('div.panel-h', h('h3', 'تاریخچه جلسه‌ها')), d.history.length ? h('div.list', d.history.map((s) => h('div.item', h('span.chip.' + (s.status === 'completed' ? 'ok' : 'ghost'), s.status === 'completed' ? 'کامل' : 'ناقص'), h('div.t', h('div.ttl', s.label || s.task_title || 'جلسه تمرکز'), h('div.meta', h('span.muted', Q.jdate(s.local_date, { noYear: true }) + ' · ' + Q.dur(s.actual_min || 0) + ' از ' + Q.dur(s.planned_min)))), h('button.btn.ghost.xs.icon', { type: 'button', 'aria-label': 'حذف', onclick: async () => { if (await Q.confirm('این جلسه از تاریخچه حذف شود؟ (XP قبلی حفظ می‌شود)', { danger: true, okText: 'حذف' })) { await Q.delete('/api/focus/' + s.id); load(); } } }, Q.icon('trash', 'sm'))))) : h('div.muted', 'هنوز جلسه‌ای ثبت نشده.'));
  }
  function draw() {
    if (full) return; Q.clear(root);
    root.append(h('div.page-head', h('div', h('h2', 'اتاق تمرکز'), h('div.sub', 'XP بر اساس زمان واقعی سپری‌شده محاسبه می‌شود، نه زمان ادعاشده.'))),
      h('div.split', h('div.stack', h('section.panel.accent', h('div.timer-stage', ring(), controls(), phase === 'idle' || phase === 'break' ? (phase === 'idle' ? setup() : null) : h('div.muted', label || (d.tasks.find((t) => t.id == taskId) || {}).title || ''), h('div', h('div.muted', { style: { fontSize: '.72rem', marginBottom: '6px', textAlign: 'center' } }, 'صدای محیط'), soundRow()))), history()), summary()));
    paint();
  }
  await load();
  if (qs.get('start') === '1' && phase === 'idle') start();
  window.addEventListener('beforeunload', (e) => { if (phase === 'focus') { e.preventDefault(); e.returnValue = ''; } });
});
