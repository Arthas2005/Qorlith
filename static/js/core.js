/* QORLITH core runtime — plain JavaScript, no build step.
   Every piece of user-supplied text is inserted with textContent (never innerHTML). */
(function () {
  'use strict';
  const Q = window.Q = { me: null, settings: {}, cats: [], hud: null, today: null, cache: {} };
  const FA = '۰۱۲۳۴۵۶۷۸۹';
  const MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
  const WEEKDAYS = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه']; // JS getDay(): Sun=0
  const WD_SHORT = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'];
  Q.MONTHS = MONTHS; Q.WEEKDAYS = WEEKDAYS;

  /* ------------------------------------------------------------------ util */
  Q.fa = (n) => String(n).replace(/\d/g, (d) => FA[d]);
  Q.num = (n) => Q.fa(Math.round(n * 10) / 10);
  Q.esc = (s) => String(s == null ? '' : s);
  Q.$ = (sel, root) => (root || document).querySelector(sel);
  Q.$$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  Q.debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  Q.store = {
    get(k, d) { try { const v = localStorage.getItem('qorlith.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('qorlith.' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
  };
  Q.ready = (fn) => { Q._pages = Q._pages || []; Q._pages.push(fn); };

  /* hyperscript: h('div.cls#id', {attr}, ...children) — children are text or nodes */
  const SVGNS = 'http://www.w3.org/2000/svg';
  function h(spec, attrs, ...kids) {
    const m = /^([a-z0-9]+)?((?:[.#][\w-]+)*)$/i.exec(spec) || [];
    const el = document.createElement(m[1] || 'div');
    (m[2] || '').replace(/([.#])([\w-]+)/g, (_, t, v) => { if (t === '.') el.classList.add(v); else el.id = v; });
    if (attrs && (attrs.nodeType || typeof attrs !== 'object' || Array.isArray(attrs))) { kids.unshift(attrs); attrs = null; }
    for (const k in (attrs || {})) {
      const v = attrs[k];
      if (v == null || v === false) continue;
      if (k === 'class') v.split(' ').forEach((c) => c && el.classList.add(c));
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'readOnly') el[k] = !!v;
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    const add = (c) => {
      if (c == null || c === false) return;
      if (Array.isArray(c)) return c.forEach(add);
      el.appendChild(c.nodeType ? c : document.createTextNode(String(c)));
    };
    kids.forEach(add);
    return el;
  }
  Q.h = h;
  Q.icon = (name, cls) => {
    const s = document.createElementNS(SVGNS, 'svg'); s.setAttribute('class', 'ic ' + (cls || '')); s.setAttribute('aria-hidden', 'true');
    const u = document.createElementNS(SVGNS, 'use'); u.setAttribute('href', '#i-' + name); s.appendChild(u); return s;
  };
  Q.clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };
  Q.mount = (el, ...kids) => { Q.clear(el); kids.forEach((k) => k && el.appendChild(k)); return el; };

  /* ----------------------------------------------------------- Jalali dates */
  const BREAKS = [-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178];
  const div = (a, b) => Math.trunc(a / b), mod = (a, b) => a - Math.trunc(a / b) * b;
  function jalCal(jy) {
    const gy = jy + 621; let leapJ = -14, jp = BREAKS[0], jump = 0;
    for (let i = 1; i < BREAKS.length; i++) { const jm = BREAKS[i]; jump = jm - jp; if (jy < jm) break; leapJ += div(jump, 33) * 8 + div(mod(jump, 33), 4); jp = jm; }
    let n = jy - jp; leapJ += div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
    if (mod(jump, 33) === 4 && jump - n === 4) leapJ++;
    const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150; const march = 20 + leapJ - leapG;
    if (jump - n < 6) n = n - jump + div(jump + 4, 33) * 33;
    let leap = mod(mod(n + 1, 33) - 1, 4); if (leap === -1) leap = 4;
    return { leap, gy, march };
  }
  const g2d = (gy, gm, gd) => { let d = div((gy + div(gm - 8, 6) + 100100) * 1461, 4) + div(153 * mod(gm + 9, 12) + 2, 5) + gd - 34840408; return d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752; };
  const d2g = (jdn) => { let j = 4 * jdn + 139361631; j += div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908; const i = div(mod(j, 1461), 4) * 5 + 308; const gd = div(mod(i, 153), 5) + 1, gm = mod(div(i, 153), 12) + 1; return [div(j, 1461) - 100100 + div(8 - gm, 6), gm, gd]; };
  const j2d = (jy, jm, jd) => { const r = jalCal(jy); return g2d(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1; };
  const d2j = (jdn) => { const gy = d2g(jdn)[0]; let jy = gy - 621; const r = jalCal(jy); const f = g2d(gy, 3, r.march); let k = jdn - f; if (k >= 0) { if (k <= 185) return [jy, 1 + div(k, 31), mod(k, 31) + 1]; k -= 186; } else { jy--; k += 179; if (r.leap === 1) k++; } return [jy, 7 + div(k, 30), mod(k, 30) + 1]; };
  Q.toJalali = (y, m, d) => d2j(g2d(y, m, d));
  Q.toGregorian = (jy, jm, jd) => d2g(j2d(jy, jm, jd));
  Q.jLeap = (jy) => jalCal(jy).leap === 0;
  Q.jMonthLen = (jy, jm) => jm <= 6 ? 31 : jm <= 11 ? 30 : (Q.jLeap(jy) ? 30 : 29);
  const pad = (n) => String(n).padStart(2, '0');
  Q.iso = (y, m, d) => y + '-' + pad(m) + '-' + pad(d);
  Q.parse = (s) => { if (!s) return null; const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s); return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null; };
  Q.toISO = (d) => Q.iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  Q.addDays = (s, n) => { const d = Q.parse(s); d.setUTCDate(d.getUTCDate() + n); return Q.toISO(d); };
  Q.diffDays = (a, b) => Math.round((Q.parse(a) - Q.parse(b)) / 864e5);
  Q.weekday = (s) => Q.parse(s).getUTCDay(); // Sun=0
  Q.persianIndex = (s) => (Q.weekday(s) + 1) % 7; // Sat=0 ... Fri=6
  Q.weekStart = (s) => Q.addDays(s, -Q.persianIndex(s));
  Q.jparts = (s) => { const d = Q.parse(s); return Q.toJalali(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()); };
  Q.jdate = (s, o) => {
    if (!s) return ''; o = o || {}; const [jy, jm, jd] = Q.jparts(s);
    let t = Q.fa(jd) + ' ' + MONTHS[jm - 1]; if (!o.noYear) t += ' ' + Q.fa(jy);
    if (o.weekday) t = WEEKDAYS[Q.weekday(s)] + ' ' + t; return t;
  };
  Q.jshort = (s) => { const [jy, jm, jd] = Q.jparts(s); return Q.fa(jy + '/' + pad(jm) + '/' + pad(jd)); };
  Q.jMonthRange = (jy, jm) => { const a = Q.toGregorian(jy, jm, 1), b = Q.toGregorian(jy, jm, Q.jMonthLen(jy, jm)); return [Q.iso(...a), Q.iso(...b)]; };
  Q.nowInTz = () => {
    const tz = Q.settings.timezone || 'Asia/Tehran';
    try {
      const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date()).reduce((a, x) => (a[x.type] = x.value, a), {});
      return { date: p.year + '-' + p.month + '-' + p.day, time: p.hour + ':' + p.minute + ':' + p.second, hour: +p.hour };
    } catch (e) { const d = new Date(); return { date: Q.toISO(d), time: d.toTimeString().slice(0, 8), hour: d.getHours() }; }
  };
  Q.todayISO = () => Q.nowInTz().date;
  Q.utc = (s) => s ? new Date(s.replace(' ', 'T') + 'Z') : null;
  Q.localTime = (s) => { const d = Q.utc(s); if (!d) return ''; try { return Q.fa(new Intl.DateTimeFormat('en-GB', { timeZone: Q.settings.timezone || 'Asia/Tehran', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d)); } catch (e) { return ''; } };
  Q.localDateOf = (s) => { const d = Q.utc(s); if (!d) return ''; try { return new Intl.DateTimeFormat('en-CA', { timeZone: Q.settings.timezone || 'Asia/Tehran' }).format(d); } catch (e) { return Q.toISO(d); } };
  Q.rel = (s) => {
    const d = Q.utc(s); if (!d) return ''; const sec = Math.round((Date.now() - d.getTime()) / 1000);
    if (sec < 45) return 'همین الان'; if (sec < 3600) return Q.fa(Math.round(sec / 60)) + ' دقیقه پیش';
    if (sec < 86400) return Q.fa(Math.round(sec / 3600)) + ' ساعت پیش'; if (sec < 86400 * 30) return Q.fa(Math.round(sec / 86400)) + ' روز پیش';
    return Q.jdate(Q.localDateOf(s));
  };
  Q.dur = (min) => { min = Math.round(min || 0); if (min < 60) return Q.fa(min) + ' دقیقه'; const hh = Math.floor(min / 60), m = min % 60; return Q.fa(hh) + ' ساعت' + (m ? ' و ' + Q.fa(m) + ' دقیقه' : ''); };
  Q.hm = (t) => t ? Q.fa(t.slice(0, 5)) : '';
  Q.mmss = (sec) => Q.fa(pad(Math.floor(sec / 60)) + ':' + pad(Math.floor(sec % 60)));

  /* ------------------------------------------------------------------ API */
  class ApiError extends Error { constructor(msg, status, body) { super(msg); this.status = status; this.body = body || {}; this.code = (body || {}).code; } }
  Q.ApiError = ApiError;
  const csrf = () => (document.querySelector('meta[name="csrf-token"]') || {}).content || '';
  Q.api = async function (method, url, data, opts) {
    opts = opts || {};
    const init = { method, headers: { 'X-CSRF-Token': csrf(), Accept: 'application/json' }, credentials: 'same-origin' };
    if (data && method !== 'GET') { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(data); }
    if (data && method === 'GET') {
      const qs = Object.entries(data).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
      if (qs) url += (url.includes('?') ? '&' : '?') + qs;
    }
    let res, body;
    try { res = await fetch(url, init); } catch (e) {
      if (!opts.silent) Q.toast('ارتباط با سرور برقرار نشد. اینترنت را بررسی کن.', 'error'); throw new ApiError('network', 0);
    }
    try { body = await res.json(); } catch (e) { body = { ok: false, error: 'پاسخ نامعتبر از سرور.' }; }
    if (res.status === 401) { location.href = '/login'; throw new ApiError('auth', 401, body); }
    if (!res.ok || body.ok === false) {
      if (!opts.silent && !(opts.quietCodes || []).includes(body.code)) Q.toast(body.error || 'خطایی رخ داد.', 'error');
      throw new ApiError(body.error || 'error', res.status, body);
    }
    if (body.hud) Q.setHud(body.hud);
    if (body.events && body.events.length) Q.handleEvents(body.events);
    return body.data !== undefined ? body.data : body;
  };
  ['get', 'post', 'patch', 'delete'].forEach((m) => { Q[m] = (url, data, opts) => Q.api(m.toUpperCase(), url, data, opts); });

  /* --------------------------------------------------------------- toasts */
  Q.toast = function (msg, kind, ms) {
    const box = document.getElementById('toasts'); if (!box) return;
    const t = h('div.toast' + (kind ? '.' + kind : ''), { role: kind === 'error' ? 'alert' : 'status' },
      Q.icon(kind === 'error' ? 'warn' : kind === 'success' ? 'check' : kind === 'xp' ? 'bolt' : 'info'), h('div.grow', msg),
      h('button.x', { type: 'button', 'aria-label': 'بستن', onclick: () => kill() }, Q.icon('x', 'sm')));
    const kill = () => { t.classList.add('out'); setTimeout(() => t.remove(), 300); };
    box.appendChild(t); while (box.children.length > 5) box.firstChild.remove();
    setTimeout(kill, ms || (kind === 'error' ? 6000 : 3800)); return t;
  };

  /* ---------------------------------------------------------------- modal */
  let modalStack = [];
  Q.modal = function (o) {
    const prevFocus = document.activeElement;
    const body = h('div.modal-b'); const foot = h('div.modal-f');
    if (o.body) (Array.isArray(o.body) ? o.body : [o.body]).forEach((n) => n && body.appendChild(n));
    const m = h('div.modal' + (o.size ? '.' + o.size : ''), { role: 'dialog', 'aria-modal': 'true', 'aria-label': o.title || '' },
      h('div.modal-h', h('div', o.code ? h('div.code', o.code) : null, h('h3', o.title || '')), h('button.icon-btn', { type: 'button', style: { width: '32px', height: '32px' }, 'aria-label': 'بستن', onclick: () => api.close() }, Q.icon('x'))),
      body, o.footer === false ? null : foot);
    const ov = h('div.overlay', { onmousedown: (e) => { if (e.target === ov && !o.persistent) api.close(); } }, m);
    const api = {
      el: m, body, foot, close(val) { if (api.closed) return; api.closed = true; ov.remove(); modalStack = modalStack.filter((x) => x !== api); document.body.style.overflow = modalStack.length ? 'hidden' : ''; if (prevFocus && prevFocus.focus) try { prevFocus.focus(); } catch (e) { /* ignore */ } if (o.onClose) o.onClose(val); },
      setButtons(btns) { Q.clear(foot); btns.forEach((b) => b && foot.appendChild(b)); },
    };
    if (o.buttons) api.setButtons(o.buttons(api));
    document.body.appendChild(ov); document.body.style.overflow = 'hidden'; modalStack.push(api);
    const first = o.focus === false ? null : body.querySelector('input:not([type=hidden]),textarea,select,button');
    setTimeout(() => first && first.focus && first.focus(), 40);
    m.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return; const f = Q.$$('button,input,select,textarea,a[href],[tabindex]:not([tabindex="-1"])', m).filter((x) => !x.disabled && x.offsetParent !== null);
      if (!f.length) return; const a = f[0], z = f[f.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    });
    return api;
  };
  Q.btn = (label, o) => {
    o = o || {}; const b = h('button.btn' + (o.cls ? '.' + o.cls.split(' ').join('.') : ''), { type: o.type || 'button', onclick: o.onclick, disabled: o.disabled, 'aria-label': o.aria }, o.icon ? Q.icon(o.icon, 'sm') : null, label ? h('span', label) : null);
    return b;
  };
  Q.busy = async (btn, fn) => { btn.classList.add('loading'); try { return await fn(); } finally { btn.classList.remove('loading'); } };
  Q.confirm = (msg, o) => new Promise((res) => {
    o = o || {}; let done = false; const fin = (v) => { if (!done) { done = true; res(v); } };
    const m = Q.modal({ title: o.title || 'تأیید', code: 'CONFIRM', size: 'sm', body: [h('p', { style: { margin: 0, lineHeight: 1.9 } }, msg), o.detail ? h('p.muted', { style: { fontSize: '.82rem' } }, o.detail) : null],
      onClose: () => fin(false), buttons: (mm) => [Q.btn(o.okText || 'تأیید', { cls: o.danger ? 'danger' : 'primary', onclick: () => { fin(true); mm.close(); } }), Q.btn('انصراف', { cls: 'ghost', onclick: () => mm.close() })] });
    setTimeout(() => m.foot.firstChild && m.foot.firstChild.focus(), 60);
  });
  Q.drawer = function (o) {
    const ov = h('div.drawer-ov', { onclick: () => api.close() });
    const body = h('div.modal-b', { style: { flex: 1 } }, o.body || null);
    const d = h('aside.drawer', { role: 'dialog', 'aria-modal': 'true' }, h('div.modal-h', h('div', o.code ? h('div.code', o.code) : null, h('h3', o.title || '')), h('button.icon-btn', { type: 'button', 'aria-label': 'بستن', style: { width: '32px', height: '32px' }, onclick: () => api.close() }, Q.icon('x'))), body, o.footer ? h('div.modal-f', o.footer) : null);
    const api = { el: d, body, close() { ov.remove(); d.remove(); document.removeEventListener('keydown', esc); if (o.onClose) o.onClose(); } };
    const esc = (e) => { if (e.key === 'Escape' && !modalStack.length) api.close(); };
    document.addEventListener('keydown', esc); document.body.append(ov, d); return api;
  };

  /* ----------------------------------------------------------------- menu */
  let openMenu = null;
  Q.closeMenu = () => { if (openMenu) { openMenu.remove(); openMenu = null; } };
  Q.menu = function (items, x, y) {
    Q.closeMenu();
    const m = h('div.menu', { role: 'menu' });
    items.forEach((it) => {
      if (!it) return;
      if (it.sep) return m.appendChild(h('div.sep'));
      if (it.header) return m.appendChild(h('div.mh', it.header));
      m.appendChild(h('button' + (it.danger ? '.danger' : ''), { type: 'button', role: 'menuitem', onclick: () => { Q.closeMenu(); it.onClick && it.onClick(); } }, it.icon ? Q.icon(it.icon, 'sm') : null, it.label));
    });
    document.body.appendChild(m); openMenu = m;
    const r = m.getBoundingClientRect();
    m.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + 'px'; m.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + 'px';
    const first = m.querySelector('button'); first && first.focus();
    m.addEventListener('keydown', (e) => { const b = Q.$$('button', m), i = b.indexOf(document.activeElement); if (e.key === 'ArrowDown') { e.preventDefault(); (b[i + 1] || b[0]).focus(); } if (e.key === 'ArrowUp') { e.preventDefault(); (b[i - 1] || b[b.length - 1]).focus(); } if (e.key === 'Escape') Q.closeMenu(); });
    return m;
  };
  Q.menuAt = (el, items) => { const r = el.getBoundingClientRect(); Q.menu(items, r.left, r.bottom + 4); };
  Q.ctx = (el, itemsFn) => el.addEventListener('contextmenu', (e) => { e.preventDefault(); Q.menu(itemsFn(), e.clientX, e.clientY); });
  document.addEventListener('mousedown', (e) => { if (openMenu && !openMenu.contains(e.target)) Q.closeMenu(); });
  document.addEventListener('scroll', () => Q.closeMenu(), true);

  /* data-tip tooltips */
  let tipEl = null;
  document.addEventListener('mouseover', (e) => {
    const t = e.target.closest && e.target.closest('[data-tip]'); if (!t) return;
    tipEl && tipEl.remove(); tipEl = h('div.tip', t.getAttribute('data-tip')); document.body.appendChild(tipEl);
    const r = t.getBoundingClientRect(), tr = tipEl.getBoundingClientRect();
    tipEl.style.top = Math.min(innerHeight - tr.height - 6, r.bottom + 8) + 'px'; tipEl.style.left = Math.max(6, Math.min(innerWidth - tr.width - 6, r.left + r.width / 2 - tr.width / 2)) + 'px';
  });
  document.addEventListener('mouseout', (e) => { if (e.target.closest && e.target.closest('[data-tip]') && tipEl) { tipEl.remove(); tipEl = null; } });

  /* ------------------------------------------------------------ form bits */
  Q.field = (label, control, help, cls) => h('div.field' + (cls ? '.' + cls : ''), label ? h('label', label) : null, control, help ? h('span.help', help) : null);
  Q.select = (opts, value, attrs) => h('select.select', attrs || {}, opts.map((o) => { const [v, t] = Array.isArray(o) ? o : [o, o]; return h('option', { value: v, selected: String(v) === String(value) }, t); }));
  Q.switchEl = (label, checked, onchange) => { const i = h('input', { type: 'checkbox', checked: !!checked, onchange: (e) => onchange && onchange(e.target.checked) }); return h('label.switch', i, h('span.tr'), h('span', label)); };
  Q.swatches = (colors, value, onpick) => {
    const w = h('div.swatches'); let cur = value;
    colors.forEach((c) => { const b = h('button' + (c === value ? '.on' : ''), { type: 'button', style: { background: c }, 'aria-label': c, onclick: () => { cur = c; Q.$$('button', w).forEach((x) => x.classList.remove('on')); b.classList.add('on'); onpick && onpick(c); } }); w.appendChild(b); });
    w.get = () => cur; return w;
  };
  Q.COLORS = ['#E53945', '#FF9F43', '#F5C451', '#5BD68A', '#4FC3F7', '#9D7BFF', '#E879A9', '#9AA3AF'];
  Q.ICONS = ['bolt', 'book', 'dumbbell', 'drop', 'leaf', 'moon', 'sun', 'coffee', 'code', 'music', 'heart', 'pulse', 'target', 'flame', 'quill', 'cube', 'loop', 'spark', 'sleep', 'star'];
  Q.iconPicker = (value, onpick) => {
    const w = h('div.icon-pick'); let cur = value || 'bolt';
    Q.ICONS.forEach((n) => { const b = h('button' + (n === cur ? '.on' : ''), { type: 'button', 'aria-label': n, onclick: () => { cur = n; Q.$$('button', w).forEach((x) => x.classList.remove('on')); b.classList.add('on'); onpick && onpick(n); } }, Q.icon(n)); w.appendChild(b); });
    w.get = () => cur; return w;
  };
  Q.weekdayPicker = (value) => {
    // value: string of python weekday digits (Mon=0..Sun=6). Persian order Sat..Fri
    const order = [5, 6, 0, 1, 2, 3, 4], set = new Set(String(value || '0123456').split('').map(Number));
    const w = h('div.weekdays-pick');
    order.forEach((py, i) => { const b = h('button' + (set.has(py) ? '.on' : ''), { type: 'button', 'aria-pressed': set.has(py), onclick: () => { if (set.has(py)) set.delete(py); else set.add(py); b.classList.toggle('on'); b.setAttribute('aria-pressed', set.has(py)); } }, WEEKDAYS[(py + 1) % 7].replace('‌', '‌')); w.appendChild(b); });
    w.get = () => order.filter((p) => set.has(p)).map((p) => p).sort().join('');
    return w;
  };
  Q.tagInput = (tags) => {
    let list = (tags || []).slice(); const wrap = h('div.tag-input'); const inp = h('input', { placeholder: 'تگ + Enter', maxlength: 40 });
    const draw = () => { Q.$$('.chip', wrap).forEach((c) => c.remove()); list.forEach((t) => wrap.insertBefore(h('span.chip.acc', '#' + t, h('button', { type: 'button', 'aria-label': 'حذف', onclick: () => { list = list.filter((x) => x !== t); draw(); } }, '×')), inp)); };
    const add = () => { const v = inp.value.trim().replace(/^#/, ''); if (v && !list.includes(v) && list.length < 15) { list.push(v); draw(); } inp.value = ''; };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ',' || e.key === '،') { e.preventDefault(); add(); } if (e.key === 'Backspace' && !inp.value && list.length) { list.pop(); draw(); } });
    inp.addEventListener('blur', add); wrap.appendChild(inp); draw(); wrap.get = () => { add(); return list.slice(); }; return wrap;
  };

  /* ------------------------------------------------- Jalali date input */
  Q.dateInput = function (o) {
    o = o || {}; let value = o.value || '';
    const input = h('input.input', { readOnly: true, placeholder: o.placeholder || 'انتخاب تاریخ', 'aria-label': o.label || 'تاریخ', style: { cursor: 'pointer' } });
    const clear = o.clearable === false ? null : h('button.btn.ghost.icon', { type: 'button', 'aria-label': 'پاک کردن تاریخ', onclick: (e) => { e.stopPropagation(); set(''); o.onChange && o.onChange(''); } }, Q.icon('x', 'sm'));
    const wrap = h('div.jdp.input-group', input, clear);
    const render = () => { input.value = value ? Q.jdate(value, { weekday: true }) : ''; if (clear) clear.style.visibility = value ? 'visible' : 'hidden'; };
    const set = (v) => { value = v || ''; render(); };
    function openPop() {
      const base = value || Q.todayISO(); let [jy, jm] = Q.jparts(base);
      const pop = h('div.jdp-pop', { role: 'dialog', 'aria-label': 'انتخاب تاریخ' }); document.body.appendChild(pop);
      const place = () => { const r = input.getBoundingClientRect(); pop.style.top = Math.min(innerHeight - pop.offsetHeight - 8, r.bottom + 4) + 'px'; pop.style.left = Math.max(8, Math.min(innerWidth - 298, r.left)) + 'px'; };
      const closePop = () => { pop.remove(); document.removeEventListener('mousedown', outside, true); document.removeEventListener('keydown', esc, true); };
      const outside = (e) => { if (!pop.contains(e.target) && !wrap.contains(e.target)) closePop(); };
      const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); closePop(); } };
      document.addEventListener('mousedown', outside, true); document.addEventListener('keydown', esc, true);
      const draw = () => {
        Q.clear(pop); const first = Q.iso(...Q.toGregorian(jy, jm, 1)); const lead = Q.persianIndex(first), len = Q.jMonthLen(jy, jm), today = Q.todayISO();
        pop.appendChild(h('div.jdp-head', h('button.btn.ghost.sm.icon', { type: 'button', 'aria-label': 'ماه بعد', onclick: () => { jm++; if (jm > 12) { jm = 1; jy++; } draw(); } }, Q.icon('chev-right', 'sm')),
          h('div.ttl', MONTHS[jm - 1] + ' ' + Q.fa(jy)), h('button.btn.ghost.sm.icon', { type: 'button', 'aria-label': 'ماه قبل', onclick: () => { jm--; if (jm < 1) { jm = 12; jy--; } draw(); } }, Q.icon('chev-left', 'sm'))));
        const grid = h('div.jdp-grid'); WD_SHORT.forEach((w) => grid.appendChild(h('div.wd', w)));
        for (let i = 0; i < lead; i++) grid.appendChild(h('span'));
        for (let d = 1; d <= len; d++) { const iso = Q.iso(...Q.toGregorian(jy, jm, d)); grid.appendChild(h('button' + (iso === value ? '.sel' : '') + (iso === today ? '.today' : '') + ((lead + d - 1) % 7 === 6 ? '.fri' : ''), { type: 'button', onclick: () => { set(iso); o.onChange && o.onChange(iso); closePop(); } }, Q.fa(d))); }
        pop.appendChild(grid);
        pop.appendChild(h('div.jdp-foot', Q.btn('امروز', { cls: 'sm ghost grow', onclick: () => { set(today); o.onChange && o.onChange(today); closePop(); } }),
          Q.btn('فردا', { cls: 'sm ghost grow', onclick: () => { const t = Q.addDays(today, 1); set(t); o.onChange && o.onChange(t); closePop(); } }),
          Q.btn('هفته بعد', { cls: 'sm ghost grow', onclick: () => { const t = Q.addDays(today, 7); set(t); o.onChange && o.onChange(t); closePop(); } })));
        place();
      };
      draw();
    }
    input.addEventListener('click', openPop); input.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPop(); } });
    wrap.get = () => value; wrap.set = set; render(); return wrap;
  };

  /* -------------------------------------------------------- drag & drop */
  const dragData = new WeakMap(), dropZones = new WeakMap();
  Q.draggable = (el, data, o) => { dragData.set(el, { data, o: o || {} }); el.dataset.drag = '1'; };
  Q.dropZone = (el, o) => { dropZones.set(el, o); el.dataset.drop = '1'; };
  let drag = null;
  document.addEventListener('pointerdown', (e) => {
    if (e.button && e.button !== 0) return; const src = e.target.closest('[data-drag]'); if (!src || !dragData.has(src)) return;
    const info = dragData.get(src); if (e.target.closest('button,a,input,select,textarea') && !e.target.closest('.grip')) return;
    if (e.pointerType === 'touch' && !e.target.closest('.grip')) return;
    drag = { src, info, x: e.clientX, y: e.clientY, started: false, id: e.pointerId };
  });
  document.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (!drag.started) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 7) return;
      drag.started = true; const r = drag.src.getBoundingClientRect();
      drag.ghost = drag.src.cloneNode(true); drag.ghost.classList.add('dnd-ghost'); drag.ghost.style.width = r.width + 'px'; drag.ghost.style.left = r.left + 'px'; drag.ghost.style.top = r.top + 'px';
      drag.dx = e.clientX - r.left; drag.dy = e.clientY - r.top; document.body.appendChild(drag.ghost); drag.src.classList.add('dnd-src'); document.body.style.userSelect = 'none'; Q.closeMenu();
    }
    e.preventDefault(); drag.ghost.style.left = e.clientX - drag.dx + 'px'; drag.ghost.style.top = e.clientY - drag.dy + 'px';
    drag.ghost.style.display = 'none'; const under = document.elementFromPoint(e.clientX, e.clientY); drag.ghost.style.display = '';
    const zone = under && under.closest('[data-drop]'); const zo = zone && dropZones.get(zone);
    Q.$$('.drop-hot').forEach((x) => { if (x !== zone) x.classList.remove('drop-hot'); });
    if (drag.marker) { drag.marker.remove(); drag.marker = null; }
    drag.zone = null;
    if (zone && zo && (!zo.accept || zo.accept(drag.info.data))) {
      zone.classList.add('drop-hot'); drag.zone = zone; drag.before = null;
      if (zo.ordered) {
        const kids = Q.$$(':scope > [data-drag]', zone).filter((k) => k !== drag.src);
        for (const k of kids) { const r = k.getBoundingClientRect(); if (e.clientY < r.top + r.height / 2) { drag.before = k; break; } }
        drag.marker = h('div.dnd-marker'); if (drag.before) zone.insertBefore(drag.marker, drag.before); else zone.appendChild(drag.marker);
      }
      zo.x = e.clientX; zo.y = e.clientY;
    }
    const edge = 60; if (e.clientY < edge) scrollBy(0, -14); else if (innerHeight - e.clientY < edge) scrollBy(0, 14);
  }, { passive: false });
  const endDrag = (cancel) => {
    if (!drag) return; const d = drag; drag = null;
    if (!d.started) return; d.ghost.remove(); d.src.classList.remove('dnd-src'); document.body.style.userSelect = ''; if (d.marker) d.marker.remove();
    Q.$$('.drop-hot').forEach((x) => x.classList.remove('drop-hot'));
    if (!cancel && d.zone) { const zo = dropZones.get(d.zone); const kids = Q.$$(':scope > [data-drag]', d.zone).filter((k) => k !== d.src); const idx = d.before ? kids.indexOf(d.before) : kids.length; zo.onDrop && zo.onDrop(d.info.data, { index: idx, before: d.before, src: d.src, zone: d.zone }); }
    d.justDragged = true; Q._justDragged = Date.now();
  };
  document.addEventListener('pointerup', () => endDrag(false)); document.addEventListener('pointercancel', () => endDrag(true));
  document.addEventListener('click', (e) => { if (Q._justDragged && Date.now() - Q._justDragged < 250) { e.stopPropagation(); e.preventDefault(); } }, true);

  /* --------------------------------------------------------- empty/skeleton */
  Q.empty = (o) => h('div.empty', (() => { const s = document.createElementNS(SVGNS, 'svg'); s.setAttribute('class', 'art'); s.setAttribute('viewBox', '0 0 96 96'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '1.4'); s.innerHTML = '<path d="M14 30 48 12l34 18v36L48 84 14 66z"/><path class="ac" d="M48 12v72M14 30l34 18 34-18"/><circle class="ac" cx="48" cy="48" r="5"/><path d="M26 76l-8 8M70 76l8 8"/>'; return s; })(),
    h('h4', o.title || 'اینجا هنوز چیزی نیست'), o.text ? h('p', o.text) : null, o.action ? Q.btn(o.action.label, { cls: 'primary sm', icon: o.action.icon || 'plus', onclick: o.action.onclick }) : null);
  Q.skeleton = (n) => h('div', Array.from({ length: n || 3 }, (_, i) => h('div.sk.sk-line' + (i % 2 ? '.w60' : '.w80'))));
  Q.tip = (key, text) => {
    if (!Q.settings.show_tips || Q.store.get('tip.' + key)) return null;
    const box = h('div.tipbox', Q.icon('info', 'sm'), h('div.grow', text), h('button.x', { type: 'button', 'aria-label': 'بستن راهنما', onclick: () => { Q.store.set('tip.' + key, 1); box.remove(); } }, Q.icon('x', 'sm')));
    return box;
  };
  Q.bar = (pct, cls) => h('div.bar' + (cls ? '.' + cls : ''), { role: 'progressbar', 'aria-valuenow': Math.round(pct), 'aria-valuemin': 0, 'aria-valuemax': 100 }, (() => { const i = h('i'); requestAnimationFrame(() => requestAnimationFrame(() => { i.style.width = Math.max(0, Math.min(100, pct)) + '%'; })); return i; })());
  Q.ring = (pct, size, label, stroke) => {
    size = size || 96; stroke = stroke || 7; const r = (size - stroke) / 2, c = 2 * Math.PI * r;
    const s = document.createElementNS(SVGNS, 'svg'); s.setAttribute('class', 'ring'); s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('viewBox', `0 0 ${size} ${size}`);
    s.innerHTML = `<circle class="bg" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}"/><circle class="fg" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}" stroke-linecap="butt" stroke-dasharray="${c}" stroke-dashoffset="${c}" transform="rotate(-90 ${size / 2} ${size / 2})"/><text x="50%" y="52%" text-anchor="middle" dominant-baseline="middle" font-size="${size * 0.26}"></text>`;
    s.querySelector('text').textContent = label != null ? label : Q.fa(Math.round(pct)) + '٪';
    requestAnimationFrame(() => requestAnimationFrame(() => s.querySelector('.fg').setAttribute('stroke-dashoffset', c * (1 - Math.max(0, Math.min(100, pct)) / 100))));
    return s;
  };
  Q.prio = (p) => h('span.prio.p' + p, { 'aria-label': 'اولویت ' + Q.fa(p), 'data-tip': ['', 'کم', 'متوسط', 'بالا', 'فوری'][p] }, h('i'), h('i'), h('i'), h('i'));
  Q.chartColors = () => { const cs = getComputedStyle(document.documentElement); const g = (v) => cs.getPropertyValue(v).trim(); return { acc: g('--acc'), text: g('--text-2'), muted: g('--muted'), line: g('--line-2'), ok: g('--ok'), info: g('--info'), orange: g('--orange'), panel: g('--panel-2'), accRgb: g('--acc-rgb') }; };
  Q.chartSetup = () => {
    if (!window.Chart) return; const c = Q.chartColors(); Chart.defaults.color = c.muted; Chart.defaults.font.family = 'Vazirmatn, Tahoma, sans-serif'; Chart.defaults.borderColor = c.line;
    Chart.defaults.plugins.tooltip.backgroundColor = c.panel; Chart.defaults.plugins.tooltip.titleColor = '#fff'; Chart.defaults.plugins.tooltip.bodyColor = c.text; Chart.defaults.plugins.tooltip.borderColor = c.line; Chart.defaults.plugins.tooltip.borderWidth = 1; Chart.defaults.plugins.tooltip.rtl = true; Chart.defaults.plugins.tooltip.cornerRadius = 0; Chart.defaults.plugins.legend.rtl = true; Chart.defaults.plugins.legend.labels.boxWidth = 10;
    Chart.defaults.animation = (Q.settings.animations && !Q.settings.reduced_motion) ? { duration: 700 } : false; Chart.defaults.maintainAspectRatio = false; if (Chart.defaults.scales && Chart.defaults.scales.linear) Chart.defaults.scales.linear.beginAtZero = true;
  };
  Q.chart = (canvas, cfg) => { Q.chartSetup(); if (canvas._chart) canvas._chart.destroy(); canvas._chart = new Chart(canvas, cfg); return canvas._chart; };

  /* ---------------------------------------------------------------- sound */
  let actx = null;
  const ac = () => { if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; } } if (actx.state === 'suspended') actx.resume(); return actx; };
  Q.audio = ac;
  function tone(freq, t0, dur, type, vol) {
    const c = ac(); if (!c) return; const o = c.createOscillator(), g = c.createGain(); o.type = type || 'square'; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, c.currentTime + t0); g.gain.exponentialRampToValueAtTime(vol || 0.05, c.currentTime + t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + t0 + dur);
    o.connect(g).connect(c.destination); o.start(c.currentTime + t0); o.stop(c.currentTime + t0 + dur + 0.05);
  }
  Q.sfx = {
    on: () => !!Q.settings.sounds,
    ping() { if (!this.on()) return; tone(880, 0, .09, 'square', .035); tone(1320, .07, .12, 'square', .03); },
    done() { if (!this.on()) return; tone(520, 0, .08, 'triangle', .06); tone(780, .08, .14, 'triangle', .06); },
    level() { if (!this.on()) return; [440, 554, 659, 880, 1108].forEach((f, i) => tone(f, i * .1, .28, 'sawtooth', .04)); },
    ach() { if (!this.on()) return; [659, 880, 1318].forEach((f, i) => tone(f, i * .12, .35, 'triangle', .06)); },
    chime() { if (!this.on()) return; [784, 988, 1175].forEach((f, i) => tone(f, i * .18, .6, 'sine', .08)); },
  };

  /* --------------------------------------------------- HUD + game events */
  Q.setHud = function (hud) {
    if (!hud) return; const prev = Q.hud; Q.hud = hud;
    const s = (id) => document.getElementById(id); if (!s('tb-lvl')) return;
    s('tb-lvl').textContent = Q.fa(hud.level); s('tb-xp-t').textContent = Q.fa(hud.total_xp) + ' XP'; s('tb-xp-n').textContent = Q.fa(hud.xp_into_level) + '/' + Q.fa(hud.xp_for_next);
    s('tb-xp-bar').style.width = hud.progress + '%';
    if (prev && hud.total_xp !== prev.total_xp) { const b = s('tb-xp'); b.classList.remove('pulse'); void b.offsetWidth; b.classList.add('pulse'); }
    document.dispatchEvent(new CustomEvent('qorlith:hud', { detail: hud }));
  };
  let achQueue = [], achBusy = false, lastPointer = { x: innerWidth / 2, y: innerHeight / 2 };
  document.addEventListener('pointerdown', (e) => { lastPointer = { x: e.clientX, y: e.clientY }; }, true);
  function floatXp(amount) {
    const el = h('div.xp-float' + (amount < 0 ? '.neg' : ''), (amount > 0 ? '+' : '') + Q.fa(amount) + ' XP');
    el.style.left = Math.min(innerWidth - 90, Math.max(10, lastPointer.x - 30)) + 'px'; el.style.top = Math.max(60, lastPointer.y - 30) + 'px'; document.body.appendChild(el); setTimeout(() => el.remove(), 1500);
  }
  function showAch(a) {
    achBusy = true; Q.sfx.ach(); window.QEye && QEye.react();
    const el = h('div.ach-pop', { role: 'status', onclick: () => kill() }, h('div.medal.rarity-' + a.rarity, Q.icon(a.icon || 'star', 'lg')),
      h('div.grow', h('div.k', 'ACHIEVEMENT UNLOCKED'), h('div.n', a.name_fa), h('div.d', a.description), h('div.chip.acc', { style: { marginTop: '6px' } }, '+' + Q.fa(a.xp) + ' XP')));
    const kill = () => { el.classList.add('out'); setTimeout(() => { el.remove(); achBusy = false; next(); }, 400); };
    document.body.appendChild(el); setTimeout(kill, 4600);
  }
  function next() { const a = achQueue.shift(); if (a) showAch(a); }
  function levelUp(level) {
    Q.sfx.level(); window.QEye && QEye.react('levelup');
    const ov = h('div.levelup', { role: 'alertdialog', 'aria-label': 'ارتقای سطح', onclick: () => ov.remove() }, h('div.box', h('div.rays'), h('div.lv-code', 'SYSTEM // PROMOTION'), h('div.lv-title', { 'data-text': 'LEVEL UP' }, 'LEVEL UP'), h('div.lv-num', Q.fa(level)), h('div.lv-sub', 'به سطح ' + Q.fa(level) + ' رسیدی — پاداش‌های تازه آزاد شدند. (برای ادامه کلیک کن)')));
    document.body.appendChild(ov); setTimeout(() => ov.remove(), 6000);
  }
  Q.handleEvents = function (events) {
    let xp = 0, lvl = null; const anim = Q.settings.animations !== 0;
    events.forEach((e) => {
      if (e.type === 'xp') xp += e.amount;
      else if (e.type === 'level_up') lvl = e.level;
      else if (e.type === 'achievement') { achQueue.push(e); }
      else if (e.type === 'quest_complete') { Q.toast('QUEST COMPLETE — ' + e.title, 'success'); window.QEye && QEye.react(); }
      else if (e.type === 'goal_complete') { Q.toast('هدف کامل شد: ' + e.title, 'success'); window.QEye && QEye.react(); }
      else if (e.type === 'reward') Q.toast('پاداش جدید باز شد: ' + e.name, 'success');
    });
    if (xp !== 0 && anim) { floatXp(xp); if (xp > 0) Q.sfx.ping(); }
    if (lvl) setTimeout(() => levelUp(lvl), 500);
    if (!achBusy) setTimeout(next, lvl ? 2200 : 700);
  };

  /* ------------------------------------------------------- shell behaviour */
  Q.applySettings = function (s) {
    Q.settings = Object.assign(Q.settings, s); const r = document.documentElement;
    let theme = s.theme || 'dark'; if (theme === 'auto') theme = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    r.dataset.theme = theme; r.dataset.themePref = s.theme || 'dark'; r.dataset.accent = s.accent || 'red';
    r.dataset.fx = s.effects ? 'on' : 'off'; r.dataset.motion = (s.reduced_motion || !s.animations) ? 'reduced' : 'auto'; r.dataset.contrast = s.high_contrast ? 'high' : 'normal';
    r.style.setProperty('--fs', (s.font_scale || 100) / 100);
    document.dispatchEvent(new CustomEvent('qorlith:settings', { detail: s }));
  };
  Q.refreshMe = async () => { const d = await Q.get('/api/me'); Q.me = d.user; Q.cats = d.categories; Q.tags = d.tags; Q.skills = d.skills; Q.unlock = { accents: d.accents, glyphs: d.glyphs }; Q.today = d.today; Q.applySettings(d.settings); Q.setHud(d.hud); setUnread(d.unread); renderAvatar(); return d; };
  Q.catById = (id) => Q.cats.find((c) => c.id === id);
  Q.catSelect = (value, allowNone) => Q.select([[0, allowNone === false ? '—' : 'بدون دسته'], ...Q.cats.map((c) => [c.id, c.name])], value || 0);
  Q.avatar = (cls, user) => { user = user || Q.me; const a = h('div.avatar' + (cls ? '.' + cls : '')); if (user.has_avatar) a.appendChild(h('img', { src: '/media/avatar?t=' + (Q.avatarBust || 0), alt: '', loading: 'lazy' })); else a.appendChild(Q.icon(({ eye: 'eye', core: 'station', visor: 'shield', reactor: 'bolt', crown: 'crown' })[user.avatar_glyph] || 'eye', cls === 'xl' ? 'xl' : 'lg')); return a; };
  function renderAvatar() { const t = document.getElementById('tb-avatar'); if (!t) return; Q.clear(t); t.appendChild(Q.avatar('', Q.me).firstChild); t.style.padding = '0'; }
  function setUnread(n) { const p = document.getElementById('notif-pip'); if (!p) return; p.textContent = n > 99 ? '99+' : Q.fa(n); p.classList.toggle('hidden', !n); Q.unread = n; }

  function clock() {
    const t = document.getElementById('clock-t'); if (!t) return; const n = Q.nowInTz();
    t.textContent = Q.fa(n.time); const d = document.getElementById('clock-d'); d.textContent = Q.jdate(n.date, { weekday: true });
    if (Q.today && n.date !== Q.today) { Q.today = n.date; document.dispatchEvent(new CustomEvent('qorlith:newday')); }
  }
  function initShell() {
    const app = document.getElementById('app'); if (!app) return;
    const collapsed = Q.store.get('sb', false); if (collapsed) app.classList.add('sb-collapsed');
    const tog = document.getElementById('sb-toggle');
    tog && tog.addEventListener('click', () => { app.classList.toggle('sb-collapsed'); Q.store.set('sb', app.classList.contains('sb-collapsed')); });
    const openM = () => { app.classList.add('sb-open'); document.getElementById('sb-scrim').classList.remove('hidden'); };
    const closeM = () => { app.classList.remove('sb-open'); document.getElementById('sb-scrim').classList.add('hidden'); };
    document.getElementById('sb-open').addEventListener('click', openM); document.getElementById('sb-scrim').addEventListener('click', closeM);
    Q.$$('.sb-link').forEach((a) => a.addEventListener('click', closeM));
    const mq = matchMedia('(min-width: 761px) and (max-width: 1024px)'); const ex = document.getElementById('sb-expand');
    const sync = () => { ex.style.display = mq.matches ? 'grid' : 'none'; }; mq.addEventListener('change', sync); sync();
    ex.addEventListener('click', () => app.classList.toggle('sb-expanded'));
    // tooltips for collapsed sidebar
    let sbTip = null;
    Q.$$('.sb-link').forEach((a) => {
      a.addEventListener('mouseenter', () => { const small = app.classList.contains('sb-collapsed') || (mq.matches && !app.classList.contains('sb-expanded')); if (!small) return; const r = a.getBoundingClientRect(); sbTip = h('div.sb-tooltip', a.dataset.tipNav); document.body.appendChild(sbTip); sbTip.style.top = r.top + (r.height - sbTip.offsetHeight) / 2 + 'px'; sbTip.style.left = Math.max(6, r.left - sbTip.offsetWidth - 8) + 'px'; });
      a.addEventListener('mouseleave', () => { sbTip && sbTip.remove(); sbTip = null; });
    });
    document.getElementById('open-cmdk').addEventListener('click', () => Q.cmdk());
    document.getElementById('quick-add').addEventListener('click', (e) => Q.quickAdd(e.currentTarget));
    document.getElementById('fab-add').addEventListener('click', (e) => Q.quickAdd(e.currentTarget));
    document.getElementById('notif-btn').addEventListener('click', toggleNotifs);
    setInterval(clock, 1000); clock();
  }

  /* --------------------------------------------------------- notifications */
  let notifPanel = null, lastNotif = 0;
  const NICON = { reminder: 'alarm', deadline: 'flag', quest: 'quests', xp: 'bolt', level: 'chevron', achievement: 'achievements', habit: 'habits', challenge: 'flag', weekly: 'stats' };
  function notifRow(n, onchange) {
    const row = h('div.notif' + (n.is_read ? '' : '.unread'), { tabindex: 0, role: 'button', onclick: async () => { if (!n.is_read) { n.is_read = 1; row.classList.remove('unread'); Q.post('/api/notifications/' + n.id + '/read', {}, { silent: true }); onchange && onchange(-1); } if (n.link) location.href = n.link; } },
      Q.icon(NICON[n.ntype] || 'bell', 'lg'), h('div.b', h('div.tt', n.title), n.body ? h('div.bd', n.body) : null, h('div.tm', Q.rel(n.created_at))),
      h('button.btn.ghost.xs.icon', { type: 'button', 'aria-label': 'حذف', onclick: async (e) => { e.stopPropagation(); await Q.delete('/api/notifications/' + n.id); row.remove(); if (!n.is_read) onchange && onchange(-1); } }, Q.icon('x', 'sm')));
    return row;
  }
  async function toggleNotifs() {
    if (notifPanel) { notifPanel.remove(); notifPanel = null; return; }
    const list = h('div.list', Q.skeleton(3));
    notifPanel = h('div.notif-panel', h('div.modal-h', h('div', h('div.code', 'NOTIFICATIONS'), h('h3', 'اعلان‌ها')), h('div.grow'),
      Q.btn('خواندن همه', { cls: 'ghost xs', onclick: async () => { await Q.post('/api/notifications/read-all', {}); setUnread(0); Q.$$('.notif.unread', list).forEach((x) => x.classList.remove('unread')); } }), h('button.icon-btn', { style: { width: '32px', height: '32px' }, type: 'button', 'aria-label': 'بستن', onclick: toggleNotifs }, Q.icon('x'))), list);
    document.body.appendChild(notifPanel);
    const d = await Q.get('/api/notifications', { limit: 40 }); Q.clear(list);
    if (!d.items.length) list.appendChild(Q.empty({ title: 'اعلانی نداری', text: 'یادآوری‌ها، دستاوردها و گزارش هفتگی اینجا نمایش داده می‌شوند.' }));
    d.items.forEach((n) => list.appendChild(notifRow(n, (dlt) => setUnread(Math.max(0, Q.unread + dlt)))));
    list.appendChild(h('div', { style: { padding: '10px' } }, Q.btn('تنظیمات اعلان', { cls: 'ghost sm block', icon: 'settings', onclick: () => { location.href = '/settings#notifications'; } })));
    setTimeout(() => document.addEventListener('mousedown', function f(e) { if (notifPanel && !notifPanel.contains(e.target) && !e.target.closest('#notif-btn')) { notifPanel.remove(); notifPanel = null; } document.removeEventListener('mousedown', f); }), 0);
  }
  async function tick() {
    try {
      const d = await Q.post('/api/notifications/tick', { since: lastNotif }, { silent: true }); setUnread(d.unread);
      if (lastNotif && d.items.length) d.items.slice().reverse().forEach((n) => { Q.toast(n.title, 'info', 6000); if (d.browser && window.Notification && Notification.permission === 'granted') try { new Notification(n.title, { body: n.body, lang: 'fa', dir: 'rtl' }); } catch (e) { /* ignore */ } });
      if (d.items.length && Q.sfx && lastNotif) Q.sfx.chime(); lastNotif = d.last_id;
    } catch (e) { /* offline */ }
  }

  /* -------------------------------------------------------- command palette */
  const NAV = [['/', 'مرکز فرماندهی', 'command', 'Command Center'], ['/planner', 'برنامه‌ریز روزانه', 'planner', 'Planner'], ['/tasks', 'مدیریت وظایف', 'tasks', 'Tasks'], ['/calendar', 'تقویم', 'calendar', 'Calendar'], ['/quests', 'مأموریت‌ها', 'quests', 'Quests'], ['/goals', 'اهداف', 'goals', 'Goals'], ['/habits', 'عادت‌ها', 'habits', 'Habits'], ['/focus', 'اتاق تمرکز', 'focus', 'Focus'], ['/journal', 'ژورنال', 'journal', 'Journal'], ['/profile', 'پروفایل شخصیت', 'profile', 'Profile'], ['/skills', 'درخت مهارت', 'skills', 'Skill Tree'], ['/achievements', 'دستاوردها', 'achievements', 'Achievements'], ['/stats', 'آمار و تحلیل', 'stats', 'Statistics'], ['/world', 'پیشرفت جهان', 'world', 'World'], ['/assistant', 'دستیار هوشمند', 'assistant', 'AI Assistant'], ['/settings', 'تنظیمات', 'settings', 'Settings']];
  Q.cmdk = function () {
    if (document.querySelector('.cmdk')) return; let sel = 0, items = [];
    const input = h('input', { placeholder: 'برو به… یا جست‌وجو در کارها، اهداف، عادت‌ها، ژورنال', 'aria-label': 'جست‌وجو', autocomplete: 'off' }); const list = h('div.cmdk-list', { role: 'listbox' });
    const ov = h('div.overlay', { onmousedown: (e) => e.target === ov && ov.remove() }, h('div.cmdk', h('div.cmdk-in', Q.icon('search'), input, h('kbd', 'Esc')), list, h('div.cmdk-foot', h('span', '↑↓ حرکت'), h('span', 'Enter انتخاب'), h('span', 'Esc بستن'))));
    document.body.appendChild(ov); input.focus();
    const actions = [{ t: 'افزودن مأموریت جدید', i: 'plus', k: 'new task add', f: () => Q.forms.task() }, { t: 'افزودن عادت جدید', i: 'habits', k: 'new habit', f: () => Q.forms.habit() }, { t: 'ایجاد هدف جدید', i: 'goals', k: 'new goal', f: () => Q.forms.goal() }, { t: 'ساخت Quest', i: 'quests', k: 'new quest', f: () => Q.forms.quest() }, { t: 'نوشتن در ژورنال', i: 'journal', k: 'journal write', f: () => Q.forms.journal() }, { t: 'شروع جلسه تمرکز', i: 'focus', k: 'start focus', f: () => { location.href = '/focus?start=1'; } },
      { t: 'راهنمای کلیدهای میان‌بر', i: 'keyboard', k: 'help shortcuts', f: () => Q.shortcutsHelp() }, { t: 'تغییر تم تاریک/روشن', i: 'sun', k: 'theme dark light', f: async () => { const t = Q.settings.theme === 'light' ? 'dark' : 'light'; const s = await Q.patch('/api/settings', { theme: t }); Q.applySettings(s); } }];
    const draw = () => {
      Q.clear(list); let idx = 0; const sec = (t) => list.appendChild(h('div.cmdk-sec', t));
      const row = (ic, title, hint, fn) => { const i = idx++; const r = h('div.cmdk-item' + (i === sel ? '.on' : ''), { role: 'option', onclick: () => { ov.remove(); fn(); }, onmousemove: () => { sel = i; Q.$$('.cmdk-item', list).forEach((x, j) => x.classList.toggle('on', j === i)); } }, Q.icon(ic), h('span', title), hint ? h('span.hint', hint) : null); r._fn = fn; list.appendChild(r); return r; };
      items = []; const q = input.value.trim().toLowerCase();
      const navs = NAV.filter((n) => !q || n[1].includes(q) || n[3].toLowerCase().includes(q)); const acts = actions.filter((a) => !q || a.t.includes(q) || a.k.includes(q));
      if (navs.length) { sec('// NAVIGATE'); navs.forEach((n) => items.push(row(n[2], n[1], n[3], () => { location.href = n[0]; }))); }
      if (acts.length) { sec('// ACTIONS'); acts.forEach((a) => items.push(row(a.i, a.t, '', a.f))); }
      (draw.results || []).forEach(([title, rows]) => { if (rows.length) { sec('// ' + title); rows.forEach((r) => items.push(row(r.i, r.t, r.h, r.f))); } });
      if (!items.length) list.appendChild(h('div.empty', h('p', 'نتیجه‌ای پیدا نشد.')));
    };
    const search = Q.debounce(async () => {
      const q = input.value.trim(); if (!q) { draw.results = []; return draw(); }
      try {
        const r = await Q.get('/api/search', { q }, { silent: true });
        draw.results = [['TASKS', r.tasks.map((t) => ({ i: 'tasks', t: t.title, h: t.scheduled_date ? Q.jshort(t.scheduled_date) : '', f: () => { location.href = '/tasks?open=' + t.id; } }))], ['GOALS', r.goals.map((t) => ({ i: 'goals', t: t.title, h: '', f: () => { location.href = '/goals?open=' + t.id; } }))], ['QUESTS', r.quests.map((t) => ({ i: 'quests', t: t.title, h: '', f: () => { location.href = '/quests'; } }))], ['HABITS', r.habits.map((t) => ({ i: 'habits', t: t.title, h: '', f: () => { location.href = '/habits?open=' + t.id; } }))], ['JOURNAL', r.journal.map((t) => ({ i: 'journal', t: t.title || 'یادداشت', h: Q.jshort(t.entry_date), f: () => { location.href = '/journal?open=' + t.id; } }))]];
        sel = 0; draw();
      } catch (e) { /* ignore */ }
    }, 220);
    input.addEventListener('input', () => { sel = 0; draw(); search(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') ov.remove(); if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(items.length - 1, sel + 1); } if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); }
      if (e.key === 'Enter') { e.preventDefault(); const r = items[sel]; if (r) { ov.remove(); r._fn(); } return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { Q.$$('.cmdk-item', list).forEach((x, j) => x.classList.toggle('on', j === sel)); const on = list.querySelector('.cmdk-item.on'); on && on.scrollIntoView({ block: 'nearest' }); }
    }); draw();
  };
  Q.quickAdd = (anchor) => Q.menuAt(anchor, [{ header: 'QUICK ADD' }, { label: 'مأموریت (Task)', icon: 'tasks', onClick: () => Q.forms.task() }, { label: 'عادت (Habit)', icon: 'habits', onClick: () => Q.forms.habit() }, { label: 'هدف (Goal)', icon: 'goals', onClick: () => Q.forms.goal() }, { label: 'Quest', icon: 'quests', onClick: () => Q.forms.quest() }, { label: 'یادداشت ژورنال', icon: 'journal', onClick: () => Q.forms.journal() }, { sep: true }, { label: 'شروع تمرکز', icon: 'focus', onClick: () => { location.href = '/focus?start=1'; } }]);
  Q.shortcutsHelp = () => {
    const rows = [['Ctrl + K  یا  /', 'جست‌وجو و پالت فرمان'], ['N', 'افزودن سریع'], ['T', 'مأموریت جدید'], ['G سپس C', 'مرکز فرماندهی'], ['G سپس P', 'برنامه‌ریز'], ['G سپس T', 'وظایف'], ['G سپس K', 'تقویم'], ['G سپس Q', 'Quests'], ['G سپس H', 'عادت‌ها'], ['G سپس F', 'اتاق تمرکز'], ['G سپس J', 'ژورنال'], ['G سپس S', 'آمار'], ['?', 'این راهنما'], ['Esc', 'بستن پنجره‌ها']];
    Q.modal({ title: 'کلیدهای میان‌بر', code: 'KEYBOARD', size: 'sm', body: h('dl.kv', rows.map(([k, v]) => [h('dt', h('kbd', k)), h('dd', v)])), buttons: (m) => [Q.btn('بستن', { cls: 'ghost', onclick: () => m.close() })] });
  };
  let gPending = 0;
  document.addEventListener('keydown', (e) => {
    const tag = (e.target.tagName || '').toLowerCase(); const typing = ['input', 'textarea', 'select'].includes(tag) || e.target.isContentEditable;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); Q.cmdk(); return; }
    if (e.key === 'Escape') { Q.closeMenu(); if (!modalStack.length) { const ov = document.querySelector('.cmdk') ; if (ov) ov.closest('.overlay').remove(); } else if (!document.querySelector('.jdp-pop')) { const top = modalStack[modalStack.length - 1]; top && !top.persistent && top.close(); } return; }
    if (typing || e.ctrlKey || e.metaKey || e.altKey || modalStack.length) return;
    const k = e.key.toLowerCase();
    if (k === '/') { e.preventDefault(); Q.cmdk(); } else if (k === 'n') { e.preventDefault(); Q.quickAdd(document.getElementById('quick-add')); } else if (k === 't') { e.preventDefault(); Q.forms.task(); } else if (k === '?') Q.shortcutsHelp();
    else if (gPending && Date.now() - gPending < 1500) { const map = { c: '/', p: '/planner', t: '/tasks', k: '/calendar', q: '/quests', g: '/goals', h: '/habits', f: '/focus', j: '/journal', s: '/stats', w: '/world' }; gPending = 0; if (map[k]) location.href = map[k]; }
    else if (k === 'g') gPending = Date.now();
  });

  /* ----------------------------------------------------------------- boot */
  async function boot() {
    const body = document.body; Q.page = body.dataset.page;
    if (Q.page === 'auth' || Q.page === 'error') { document.dispatchEvent(new Event('qorlith:auth')); const tz = document.getElementById('tz'); if (tz && !tz.value) { try { tz.value = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) { /* ignore */ } } return; }
    initShell();
    try { await Q.refreshMe(); } catch (e) { return; }
    document.addEventListener('qorlith:newday', () => { if (Q.reload) Q.reload(); });
    if (Q.settings.theme === 'auto') matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => Q.applySettings(Q.settings));
    tick(); setInterval(tick, 60000); document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
    const content = document.getElementById('content'); Q.content = content;
    for (const fn of (Q._pages || [])) { try { await fn(content); } catch (e) { if (!(e instanceof ApiError)) { console.error(e); Q.mount(content, Q.empty({ title: 'خطا در نمایش صفحه', text: 'صفحه را دوباره بارگذاری کن.' })); } else Q.mount(content, Q.empty({ title: 'بارگذاری ناموفق بود', text: e.message })); } }
    if (body.dataset.justIn === '1') { window.QEye && QEye.react('welcome'); }
    if (body.dataset.onboarding === '1') Q.onboarding();
  }
  Q.onboarding = () => Q.modal({ title: 'به QORLITH خوش آمدی', code: 'BOOT SEQUENCE', body: [h('p', { style: { lineHeight: 2 } }, 'زندگی واقعی‌ات اینجا به مأموریت تبدیل می‌شود:'), h('ul', { style: { lineHeight: 2.1, paddingInlineStart: '20px', margin: 0 } }, h('li', 'هر کار و عادتی که انجام بدهی XP می‌دهد و سطحت بالا می‌رود.'), h('li', 'XP فقط یک‌بار ثبت می‌شود؛ حذف و بازگرداندن کارها آن را تکرار نمی‌کند.'), h('li', 'امتیاز مهارت‌ها شاخص انگیزشی و خودگزارشی است، نه سنجش علمی توان تو.'), h('li', 'با Ctrl+K همه‌جا را جست‌وجو کن و با N سریع چیزی اضافه کن.'))], buttons: (m) => [Q.btn('شروع می‌کنم', { cls: 'primary', onclick: () => m.close() })] });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
