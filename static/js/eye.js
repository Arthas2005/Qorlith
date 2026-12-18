/* QORLITH ASCII Eye — a cybernetic red eye drawn with plain characters.
   The pupil eases toward the pointer, dilates when it comes close, blinks,
   glitches rarely, and reacts to game events (login, quest complete, level up).
   It is purely decorative: pointer-events none, aria-hidden, pauses when off
   screen or when the tab is hidden, and is disabled by the effects/eye settings
   or prefers-reduced-motion. */
(function () {
  'use strict';
  const SIZES = { large: { w: 53, h: 21, fs: 12, fps: 30 }, small: { w: 35, h: 15, fs: 9.5, fps: 24 }, mini: { w: 27, h: 11, fs: 8, fps: 20 } };
  const eyes = new Set(); let mouse = { x: -9999, y: -9999, has: false }, raf = 0, last = 0;
  const prm = matchMedia('(prefers-reduced-motion: reduce)');
  const lerp = (a, b, t) => a + (b - a) * t;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const esc = { '<': '&lt;', '>': '&gt;', '&': '&amp;' };

  function settingsOff() {
    const s = (window.Q && Q.settings) || null; const root = document.documentElement;
    if (s && s.eye_enabled === 0) return 'hidden';
    if (root.dataset.motion === 'reduced' || (prm.matches && root.dataset.motion !== 'full')) return 'static';
    if (s && (s.effects === 0 || s.animations === 0)) return 'static';
    return null;
  }

  function Eye(host, size) {
    const mobile = innerWidth < 760; let key = size || 'small'; if (mobile && key === 'large') key = 'small'; if (mobile && key === 'small' && host.dataset.eye === 'small') key = 'mini';
    this.cfg = SIZES[key]; this.host = host; this.pre = document.createElement('pre'); this.pre.className = 'ascii-eye'; this.pre.setAttribute('aria-hidden', 'true'); this.pre.style.fontSize = this.cfg.fs + 'px';
    host.appendChild(this.pre); host.setAttribute('aria-hidden', 'true');
    this.px = 0; this.py = 0; this.tx = 0; this.ty = 0; this.open = 1; this.openT = 1; this.nextBlink = performance.now() + rnd(2500, 6000); this.blinkEnd = 0;
    this.nextGlitch = performance.now() + rnd(5000, 11000); this.glitchEnd = 0; this.glitchRows = []; this.react = 0; this.reactKind = ''; this.near = 0; this.visible = true; this.t0 = performance.now(); this.frame = 0; this.lastStr = '';
    if (typeof IntersectionObserver !== 'undefined') { this.io = new IntersectionObserver((en) => { this.visible = en[0].isIntersecting; }); this.io.observe(host); }
    this.draw(performance.now(), true);
  }
  Eye.prototype.destroy = function () { this.io && this.io.disconnect(); this.pre.remove(); eyes.delete(this); };
  Eye.prototype.trigger = function (kind) { this.react = performance.now(); this.reactKind = kind || 'quest'; if (kind === 'welcome') { this.open = 0; } this.pre.classList.remove('react'); void this.pre.offsetWidth; this.pre.classList.add('react'); };

  Eye.prototype.update = function (now) {
    const r = this.host.getBoundingClientRect(); const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let dx = 0, dy = 0, dist = 1e9;
    if (mouse.has) { dx = mouse.x - cx; dy = mouse.y - cy; dist = Math.hypot(dx, dy); } else { const t = (now - this.t0) / 1000; dx = Math.sin(t * .5) * 200; dy = Math.cos(t * .37) * 80; }
    const L = Math.hypot(dx / 260, dy / 160) || 1; const k = Math.min(1, 1 / L); // normalized into the eye range
    this.tx = (dx / 260) * Math.min(1, k) * 1; this.ty = (dy / 160) * Math.min(1, k);
    this.tx = Math.max(-1, Math.min(1, this.tx)); this.ty = Math.max(-1, Math.min(1, this.ty));
    this.px = lerp(this.px, this.tx, 0.09); this.py = lerp(this.py, this.ty, 0.09); // eased: slight delay
    this.near = lerp(this.near, dist < 170 ? 1 : 0, 0.12);
    if (now > this.nextBlink && now > this.blinkEnd) { this.blinkEnd = now + 190; this.nextBlink = now + rnd(3500, 8000); }
    this.openT = now < this.blinkEnd ? 0.08 : 1; this.open = lerp(this.open, this.openT, this.openT < this.open ? 0.5 : 0.22);
    if (now > this.nextGlitch && now > this.glitchEnd) { this.glitchEnd = now + rnd(90, 190); this.nextGlitch = now + rnd(6000, 13000); this.glitchRows = [0, 1, 2].map(() => ({ row: Math.floor(Math.random() * this.cfg.h), off: Math.round(rnd(-3, 3)) })); }
  };

  Eye.prototype.draw = function (now, still) {
    const { w, h } = this.cfg; const cx = (w - 1) / 2, cy = (h - 1) / 2; const a = (w - 7) / 2, b = (h - 3) / 2 * Math.max(0.06, this.open);
    const reactAge = now - this.react; const reacting = reactAge < 900; const pulse = reacting ? Math.sin(reactAge / 900 * Math.PI) : 0;
    const irisR = (h * 0.32) * (1 + pulse * 0.35 + (this.reactKind === 'levelup' && reacting ? 0.2 : 0)); const pupilR = Math.max(0.9, irisR * (0.42 - this.near * 0.14 + pulse * 0.2));
    const icx = cx + this.px * (a * 0.42), icy = cy + this.py * (b * 0.55 + 0.4);
    const rows = []; const glitchOn = now < this.glitchEnd;
    for (let y = 0; y < h; y++) {
      let line = '', run = '', cls = '';
      const push = (c, ch) => { if (c !== cls) { if (run) line += cls ? '<span class="' + cls + '">' + run + '</span>' : run; run = ''; cls = c; } run += esc[ch] || ch; };
      for (let x = 0; x < w; x++) {
        const ex = (x - cx) / a, ey = (y - cy) / (b || 0.5); const e2 = ex * ex + ey * ey; let ch = ' ', c = '';
        if (e2 <= 1) {
          const inner = e2 > 0.8;
          const ddx = (x - icx) * 0.5, ddy = (y - icy); const d = Math.hypot(ddx, ddy) / 0.95;
          const inUpper = y < cy - b * 0.55, inLower = y > cy + b * 0.55;
          if (inner && (inUpper || inLower)) { ch = inUpper ? '‾' : '_'; c = 'lid'; }
          else if (d < pupilR) { ch = '@'; c = 'pu'; }
          else if (d < pupilR + 1.1) { ch = (x + y) % 2 ? '#' : 'O'; c = 'ir'; }
          else if (d < irisR) { const ring = Math.floor(d); ch = ['0', 'o', '*', ':', '+'][ring % 5]; c = 'ir'; if (Math.atan2(ddy, ddx) * 5 % 1 > 0.7) ch = '|'; }
          else if (d < irisR + 1) { ch = '%'; c = ''; }
          else { ch = ((x + y) % 3 === 0 && y % 2 === 0) ? '.' : ' '; c = 'sc'; }
          if (e2 > 0.86) { c = 'lid'; ch = ey < 0 ? (ex < -0.3 ? '/' : ex > 0.3 ? '\\' : '=') : (ex < -0.3 ? '\\' : ex > 0.3 ? '/' : '='); }
        } else if (e2 < 1.12) { ch = ey < 0 ? '^' : 'v'; c = 'lid'; if (Math.abs(ex) > 0.7) ch = ex < 0 ? '<' : '>'; }
        else if (y === Math.round(cy) && (x < 2 || x > w - 3 || (x === 3 && !still) || (x === w - 4 && !still))) { ch = x < 2 || x > w - 3 ? '=' : '·'; c = 'sc'; }
        else if (x === Math.round(cx) && (y === 0 || y === h - 1)) { ch = '+'; c = 'sc'; }
        else if ((x === 0 || x === w - 1) && (y === 0 || y === h - 1)) { ch = (y === 0 ? (x === 0 ? '┌' : '┐') : (x === 0 ? '└' : '┘')); c = 'sc'; }
        push(c, ch);
      }
      if (run) line += cls ? '<span class="' + cls + '">' + run + '</span>' : run;
      rows.push(line);
    }
    if (glitchOn) this.glitchRows.forEach((g) => { if (rows[g.row]) rows[g.row] = (g.off > 0 ? ' '.repeat(g.off) : '') + rows[g.row]; });
    const tele = this.cfg.w > 40 ? 'TRK ' + (this.px * 99 | 0).toString().padStart(3, '0') + '.' + (Math.abs(this.py * 99) | 0) + '  //  SIG ' + (this.near > 0.5 ? 'LOCK' : 'SCAN') : '';
    const out = rows.join('\n') + (tele ? '\n<span class="sc">' + tele.padStart(Math.floor((w + tele.length) / 2)) + '</span>' : '');
    if (out !== this.lastStr) { this.pre.innerHTML = out; this.lastStr = out; }
    this.pre.classList.toggle('flicker', glitchOn && Math.random() < 0.5);
  };

  function loop(now) {
    raf = requestAnimationFrame(loop); if (document.hidden) return;
    const mode = settingsOff(); let minFps = 60; eyes.forEach((e) => { minFps = Math.min(minFps, e.cfg.fps); });
    if (now - last < 1000 / minFps) return; last = now;
    eyes.forEach((e) => {
      if (mode === 'hidden') { e.host.style.display = 'none'; return; } e.host.style.display = '';
      if (mode === 'static') { if (!e.drawnStatic) { e.draw(now, true); e.drawnStatic = true; } return; } e.drawnStatic = false;
      if (!e.visible) return; e.update(now); e.draw(now, false);
    });
  }
  document.addEventListener('pointermove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.has = true; }, { passive: true });
  document.addEventListener('pointerleave', () => { mouse.has = false; });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) last = 0; });

  const API = {
    mount(host, size) { if (host.__eye) return host.__eye; const e = new Eye(host, size || host.dataset.eye || 'small'); host.__eye = e; eyes.add(e); if (!raf) raf = requestAnimationFrame(loop); return e; },
    react(kind) { eyes.forEach((e) => e.trigger(kind)); },
    unmount(host) { if (host.__eye) { host.__eye.destroy(); host.__eye = null; } },
  };
  window.QEye = API;
  const auto = () => document.querySelectorAll('[data-eye]').forEach((h) => API.mount(h));
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', auto); else auto();
  document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('.btn.primary')) { /* tiny acknowledgement */ eyes.forEach((x) => { if (Math.random() < 0.15) x.trigger('quest'); }); } }, true);
})();
