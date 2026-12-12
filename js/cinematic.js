// Notemon cut-scenes: the Finisher and the Ultra Energy Blast play as short anime-style sequences.
//
// The battle fades out, both fighters fly to the middle of the screen, and the move plays out on a full-screen
// stage (.cine-* in styles.css). Afterwards the fighters fly back to their spots and the battle fades back in.
//
// Everything is built on the Web Animations API as one animation per element (a "track" of timed keys), so:
//  - the battle can simply await scene.done before it carries on;
//  - a tap, Esc, Enter or Space skips the scene by finishing every animation at once;
//  - dev tools (or the frame-capture script) can slow the whole scene down evenly.
// With reduced motion it's a short, still title card with the move's name and the damage instead.
//
//   const scene = NotemonCinema.play('finisher' | 'ultra', { root, me, mon, dmg, name, onHidden });
//   await scene.done;     // scene.stop() tears it down at once (used when you leave the battle)
(() => {
  const reduced = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

  // Seeded random numbers, so each scene looks the same every time it plays.
  function rng(seed) {
    return () => {
      seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------- timeline ----------
  // key(el, t, props, ease): at t ms, el has these CSS values (others carry over from its previous key).
  // `ease` is the easing used to arrive at this key. cue(t, fn) runs fn at t ms.
  function timeline(host) {
    const tracks = new Map(), cues = [], anims = [];
    let n = 0;
    const key = (el, t, props, ease) => {
      if (!el) return;
      if (!tracks.has(el)) tracks.set(el, []);
      tracks.get(el).push({ t: Math.max(0, t), props, ease, i: n++ });
    };
    const cue = (t, fn) => cues.push({ t: Math.max(1, t), fn, i: n++ });
    let done = Promise.resolve();
    function run(total) {
      for (const [el, keys] of tracks) {
        keys.sort((a, b) => a.t - b.t || a.i - b.i);
        const first = {};
        keys.forEach(k => { for (const p in k.props) if (!(p in first)) first[p] = k.props[p]; });
        let state = Object.assign({}, first);
        const frames = keys.map(k => { state = Object.assign({}, state, k.props); return Object.assign({}, state, { offset: Math.min(1, k.t / total) }); });
        keys.forEach((k, j) => { if (j && k.ease) frames[j - 1].easing = k.ease; });
        if (frames[0].offset > 0) frames.unshift(Object.assign({}, frames[0], { offset: 0, easing: 'linear' }));
        if (frames[frames.length - 1].offset < 1) frames.push(Object.assign({}, frames[frames.length - 1], { offset: 1 }));
        try { anims.push(el.animate(frames, { duration: total, fill: 'both' })); } catch (e) { /* a bad frame shouldn't stop the battle */ }
      }
      // Cues ride on their own invisible animations, so they slow down, speed up and skip along with everything else.
      const tick = document.createElement('i');
      tick.className = 'cine-tick'; host.appendChild(tick);
      cues.sort((a, b) => a.t - b.t || a.i - b.i).forEach(c => {
        const a = tick.animate([{ opacity: 0 }, { opacity: 0 }], { duration: Math.min(c.t, total) });
        anims.push(a);
        a.finished.then(c.fn, () => {});
      });
      // Wait until nothing is still playing. Pausing or seeking an animation (dev tools, the capture script) can
      // swap out its `finished` promise and leave the old one pending, so look again every quarter second too.
      const busy = () => anims.filter(a => a.playState === 'running' || a.playState === 'paused');
      const nap = () => new Promise(res => setTimeout(res, 250));
      done = (async () => { for (let b = busy(); b.length; b = busy()) await Promise.race([nap(), ...b.map(a => a.finished.catch(() => {}))]); })();
    }
    const finish = () => anims.forEach(a => { try { a.finish(); } catch (e) { /* ignore */ } });
    const cancel = () => anims.forEach(a => { try { a.cancel(); } catch (e) { /* ignore */ } });
    return { key, cue, run, finish, cancel, get done() { return done; } };
  }

  // A fighter (or anything else that moves around): keeps its state so each key only says what changes.
  // Keys must be added in time order.
  function mover(tl, el, init) {
    const p = Object.assign({ x: 0, y: 0, s: 1, r: 0, sx: 1, sy: 1, o: 1, b: 1, sat: 1, g: 0, gc: 'rgba(255,211,77,.9)' }, init);
    const go = (t, ch = {}, ease) => {
      Object.assign(p, ch);
      tl.key(el, t, {
        transform: `translate(${p.x}px,${p.y}px) rotate(${p.r}deg) scale(${p.s * p.sx},${p.s * p.sy})`,
        opacity: p.o,
        filter: `brightness(${p.b}) saturate(${p.sat}) drop-shadow(0 0 ${p.g}px ${p.gc})`,
      }, ease);
    };
    return { p, go };
  }

  // ---------- stage ----------
  function makeStage(kind) {
    const st = document.createElement('div');
    st.className = `cine cine-${kind}`;
    st.setAttribute('aria-hidden', 'true');
    st.innerHTML = `<div class="cine-bg"></div><div class="cine-tint"></div>
      <div class="cine-cam"><div class="cine-shake">
        <div class="cine-lines"><i></i></div><div class="cine-vlines"></div>
        <div class="cine-back"></div><div class="cine-fighters"></div><div class="cine-fx"></div>
      </div></div>
      <div class="cine-flash"></div>
      <div class="cine-bars"><i></i><i></i></div>
      <div class="cine-hud"></div>
      <div class="cine-skip">Tap to skip</div>`;
    return st;
  }
  function fighter(layer, src, who) {
    const r = src.getBoundingClientRect();
    const w = r.width || 84, h = r.height || 84;
    const f = document.createElement('div');
    f.className = 'cine-f ' + who;
    f.style.cssText = `width:${w}px;height:${h}px;margin:${-h / 2}px 0 0 ${-w / 2}px`;
    f.innerHTML = `<span class="cine-glow"></span>${who === 'me' ? '<span class="cine-aura"><i></i><i></i></span><span class="cine-comet"></span>' : ''}<div class="cine-body">${src.innerHTML}</div>`;
    layer.appendChild(f);
    return { el: f, w, h, x: r.left + w / 2, y: r.top + h / 2, glow: f.querySelector('.cine-glow'), aura: f.querySelector('.cine-aura'), comet: f.querySelector('.cine-comet') };
  }
  // An effect element centred on (x, y). With `left`, it starts at (x, y) and grows rightwards (for streaks and beams).
  function put(layer, cls, x, y, w, h, left) {
    const e = document.createElement('span');
    e.className = 'cx ' + cls;
    e.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px;margin:${-h / 2}px 0 0 ${left ? 0 : -w / 2}px`;
    layer.appendChild(e);
    return e;
  }

  // ---------- shared pieces ----------
  function shake(c, t0, dur, amp, step = 34) {
    const { tl, R } = c, el = c.shakeEl, a = typeof amp === 'function' ? amp : () => amp;
    tl.key(el, t0 - 1, { transform: 'translate(0px,0px)' });
    for (let t = 0; t < dur; t += step) {
      const k = a(t / dur) * (typeof amp === 'function' ? 1 : 1 - t / dur);
      tl.key(el, t0 + t, { transform: `translate(${((R() * 2 - 1) * k).toFixed(1)}px,${((R() * 2 - 1) * k).toFixed(1)}px)` });
    }
    tl.key(el, t0 + dur, { transform: 'translate(0px,0px)' });
  }
  function flash(c, t, peak, hold, fade) {
    const el = c.flashEl;
    c.tl.key(el, t - 1, { opacity: 0 });
    c.tl.key(el, t + 25, { opacity: peak });
    c.tl.key(el, t + 25 + hold, { opacity: peak });
    c.tl.key(el, t + 25 + hold + fade, { opacity: 0 }, 'ease-out');
  }
  // A negative frame, like an anime impact cut.
  function negative(c, t, dur) {
    const on = { filter: 'invert(1) hue-rotate(180deg)' }, off = { filter: 'invert(0) hue-rotate(0deg)' };
    c.tl.key(c.stage, t - 1, off); c.tl.key(c.stage, t, on); c.tl.key(c.stage, t + dur, on); c.tl.key(c.stage, t + dur + 1, off);
  }
  // A streak of light from a to b, drawn from t0 to t1, then fading.
  function streak(c, t0, t1, a, b, thick = 1, color = '') {
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) + c.FS * 0.3, ang = Math.atan2(dy, dx);
    const e = put(color ? c.fx : c.back, 'cine-streak ' + color, a.x, a.y, len, Math.max(6, c.FS * 0.16 * thick), true);
    const tf = (k) => `rotate(${ang}rad) scaleX(${k})`;
    c.tl.key(e, t0 - 1, { opacity: 0, transform: tf(0) });
    c.tl.key(e, t0, { opacity: 0.95, transform: tf(0.05) });
    c.tl.key(e, t1, { opacity: 0.95, transform: tf(1) }, 'ease-in');
    c.tl.key(e, t1 + 170, { opacity: 0, transform: `rotate(${ang}rad) scaleX(1) scaleY(.2)` }, 'ease-out');
  }
  // A hit landing at `at`: a spiky burst, a ring, and sparks flying away from the attacker (who came from `deg`).
  function impact(c, t, at, deg, k = 1, color = 'gold') {
    const { tl, R, FS } = c, s = FS * 1.15 * k, rot = Math.round(R() * 360);
    const b = put(c.fx, 'cine-burst ' + color, at.x, at.y, s, s);
    tl.key(b, t - 1, { opacity: 0, transform: `rotate(${rot}deg) scale(.2)` });
    tl.key(b, t, { opacity: 1, transform: `rotate(${rot}deg) scale(.55)` });
    tl.key(b, t + 80, { opacity: 1, transform: `rotate(${rot + 8}deg) scale(1.1)` }, 'ease-out');
    tl.key(b, t + 240, { opacity: 0, transform: `rotate(${rot + 16}deg) scale(1.45)` }, 'ease-in');
    const ring = put(c.fx, 'cine-ring ' + color, at.x, at.y, s * 0.6, s * 0.6);
    tl.key(ring, t - 1, { opacity: 0, transform: 'scale(.3)' });
    tl.key(ring, t, { opacity: 0.95, transform: 'scale(.3)' });
    tl.key(ring, t + 320, { opacity: 0, transform: 'scale(2.8)' }, 'cubic-bezier(.1,.7,.3,1)');
    const away = (deg + 180) * Math.PI / 180;
    for (let i = 0; i < 7; i++) {
      const a = away + (R() - 0.5) * 2.4, len = FS * (0.7 + R() * 0.9);
      const sp = put(c.fx, 'cine-spk', at.x, at.y, FS * 0.38, Math.max(2, FS * 0.035), true);
      tl.key(sp, t - 1, { opacity: 0, transform: `rotate(${a}rad) translateX(0px) scaleX(1)` });
      tl.key(sp, t, { opacity: 1, transform: `rotate(${a}rad) translateX(0px) scaleX(1)` });
      tl.key(sp, t + 280, { opacity: 0, transform: `rotate(${a}rad) translateX(${len}px) scaleX(.15)` }, 'cubic-bezier(.1,.8,.3,1)');
    }
  }
  // The anime cut-in: a slanted strip slams across the screen with the move's name on it.
  function banner(c, t0, t1, name, variant) {
    const { tl, vw, vh, FS } = c;
    const b = document.createElement('div');
    b.className = 'cine-banner ' + (variant || '');
    const h = Math.max(64, FS * (variant ? 0.95 : 0.72));
    b.style.cssText = `top:${vh * (variant ? 0.2 : 0.22)}px;height:${h}px;margin-top:${-h / 2}px;font-size:${Math.min(h * 0.52, vw / 9)}px`;
    b.innerHTML = `<i class="cb-strip"></i>${c.portrait && variant ? `<span class="cb-face">${c.portrait}</span>` : ''}<b class="cb-text"></b>`;
    b.querySelector('.cb-text').textContent = name;
    c.hud.appendChild(b);
    const strip = b.querySelector('.cb-strip'), text = b.querySelector('.cb-text'), face = b.querySelector('.cb-face');
    tl.key(strip, t0, { transform: 'translateX(0px) scaleX(0)' });
    tl.key(strip, t0 + 110, { transform: 'translateX(0px) scaleX(1)' }, 'cubic-bezier(.2,.9,.3,1)');
    tl.key(strip, t1 - 140, { transform: 'translateX(0px) scaleX(1)' });
    tl.key(strip, t1, { transform: `translateX(${vw * 1.1}px) scaleX(1)` }, 'cubic-bezier(.6,0,1,.5)');
    tl.key(text, t0 + 30, { opacity: 0, transform: `translateX(${vw * 0.6}px) skewX(-12deg)` });
    tl.key(text, t0 + 170, { opacity: 1, transform: 'translateX(0px) skewX(-12deg)' }, 'cubic-bezier(.15,.9,.3,1)');
    tl.key(text, t1 - 140, { opacity: 1, transform: `translateX(${-vw * (face ? 0.012 : 0.04)}px) skewX(-12deg)` });
    tl.key(text, t1, { opacity: 0, transform: `translateX(${-vw * 0.7}px) skewX(-12deg)` }, 'cubic-bezier(.6,0,1,.5)');
    if (face) {
      tl.key(face, t0 + 40, { opacity: 0, transform: `translateX(${-vw * 0.3}px) scale(1.4)` });
      tl.key(face, t0 + 200, { opacity: 1, transform: 'translateX(0px) scale(1)' }, 'cubic-bezier(.15,.9,.3,1)');
      tl.key(face, t1 - 140, { opacity: 1, transform: `translateX(${vw * 0.03}px) scale(1)` });
      tl.key(face, t1, { opacity: 0, transform: `translateX(${vw * 0.8}px) scale(1)` }, 'cubic-bezier(.6,0,1,.5)');
    }
  }
  // A big number popping up at `at`. kind: '' (gold damage), 'big' (blue), 'heal' (green), 'hurt' (red), 'small'.
  function damage(c, t, at, text, kind = '') {
    const { tl, FS } = c, big = kind === 'big', k = big ? 0.78 : kind === 'small' || kind === 'hurt' ? 0.42 : 0.6;
    const e = put(c.fx, 'cine-dmg ' + kind, at.x, at.y, FS * 3, FS * (big ? 1 : 0.8));
    e.style.fontSize = FS * k + 'px';
    e.textContent = text;
    tl.key(e, t - 1, { opacity: 0, transform: 'scale(.3)' });
    tl.key(e, t + 150, { opacity: 1, transform: 'scale(1.35)' }, 'cubic-bezier(.2,.9,.3,1.3)');
    tl.key(e, t + 280, { opacity: 1, transform: 'scale(1)' }, 'ease-out');
  }
  // Fade in the stage and fly both fighters from their spots in the battle to the middle. Ends at 680 ms.
  // q < 1 plays it faster (the combos use 0.6).
  function intro(c, P, M, sP, sM, me, mon, q = 1) {
    const { FS } = c, tl = { key: (el, t, p, e) => c.tl.key(el, t * q, p, e), cue: (t, fn) => c.tl.cue(t * q, fn) };
    const go = (m, t, ch, e) => m.go(t * q, ch, e);
    tl.key(c.bg, 0, { opacity: 0 }); tl.key(c.bg, 520, { opacity: 1 }, 'ease-out');
    tl.key(c.barT, 0, { transform: 'translateY(-100%)' }); tl.key(c.barT, 480, { transform: 'translateY(0%)' }, 'cubic-bezier(.2,.8,.2,1)');
    tl.key(c.barB, 0, { transform: 'translateY(100%)' }); tl.key(c.barB, 480, { transform: 'translateY(0%)' }, 'cubic-bezier(.2,.8,.2,1)');
    tl.key(c.root, 0, { opacity: 1 }); tl.key(c.root, 380, { opacity: 0 }, 'ease-in');
    tl.cue(420, c.onHidden);
    tl.key(c.skipEl, 0, { opacity: 0 }); tl.key(c.skipEl, 900, { opacity: 0 }); tl.key(c.skipEl, 1300, { opacity: 0.75 });
    tl.key(c.lines, 0, { opacity: 0 }); tl.key(c.lines, 450, { opacity: 0 }); tl.key(c.lines, 720, { opacity: 0.55 });
    tl.key(c.vlines, 0, { opacity: 0 });
    tl.key(c.shakeEl, 0, { transform: 'translate(0px,0px)' });
    tl.key(c.cam, 0, { transform: 'translateY(0px) scale(1)' });
    tl.key(c.stage, 0, { filter: 'invert(0) hue-rotate(0deg)' });
    tl.key(c.flashEl, 0, { opacity: 0 });
    me.go(0); mon.go(0);
    go(me, 330, { x: (me.p.x + P.x) / 2, y: Math.min(me.p.y, P.y) - FS * 0.6, s: (1 + sP) / 2, r: 10 }, 'cubic-bezier(.45,0,.7,.4)');
    go(mon, 330, { x: (mon.p.x + M.x) / 2, y: Math.min(mon.p.y, M.y) - FS * 0.6, s: (1 + sM) / 2, r: -10 }, 'cubic-bezier(.45,0,.7,.4)');
    go(me, 680, { x: P.x, y: P.y, s: sP, r: 0 }, 'cubic-bezier(.2,.7,.3,1)');
    go(mon, 680, { x: M.x, y: M.y, s: sM, r: 0 }, 'cubic-bezier(.2,.7,.3,1)');
  }
  // The "N hits" counter in the corner, shown from t. Returns a function that counts one more hit.
  function hitCounter(c, t) {
    const counter = c.hud.appendChild(document.createElement('div'));
    counter.className = 'cine-count';
    counter.style.fontSize = Math.max(16, c.FS * 0.2) + 'px';
    counter.innerHTML = '<b>0</b><span>hits</span>';
    c.tl.key(counter, t, { opacity: 0, transform: 'translateX(30px)' }); c.tl.key(counter, t + 100, { opacity: 1, transform: 'translateX(0px)' }, 'ease-out');
    let count = 0;
    return () => { counter.firstChild.textContent = ++count; counter.classList.remove('bump'); void counter.offsetWidth; counter.classList.add('bump'); };
  }
  // A glowing layer that pulses: keys = [[t, opacity, scale], ...]
  function pulse(tl, el, keys) { keys.forEach(([t, o, s]) => tl.key(el, t, { opacity: o, transform: `scale(${s})` }, 'ease-in-out')); }

  // ---------- the Finisher ----------
  // Your character flies at the monster from every side, faster and faster, uppercuts it into the air,
  // disappears into the sky, and comes down on it like a meteor.
  function buildFinisher(c) {
    const { tl, R, FS, cx, cy } = c;
    const sP = FS / c.me.w, sM = (FS * 1.1) / c.mon.w;
    const P = { x: cx - c.D, y: cy + FS * 0.05 }, M = { x: cx + c.D, y: cy };
    const me = mover(tl, c.me.el, { x: c.me.x, y: c.me.y }), mon = mover(tl, c.mon.el, { x: c.mon.x, y: c.mon.y, gc: 'rgba(255,255,255,.8)' });
    intro(c, P, M, sP, sM, me, mon);

    // Power up and crouch, while the cut-in slams across.
    const glow = c.me.glow;
    pulse(tl, glow, [[680, 0, 0.6], [900, 1, 1.15], [1100, 0.85, 0.95], [1300, 1, 1.25], [1500, 0.55, 1], [4300, 0.55, 1], [5300, 1, 1.5], [6100, 1, 1.3], [6900, 0, 1]]);
    me.go(720, { g: 0 }); me.go(1000, { g: 22 }, 'ease-out');
    me.go(1150, { sy: 0.84, sx: 1.08, y: P.y + FS * 0.08 }, 'ease-out');
    me.go(1330, { sy: 0.8, sx: 1.1 });
    mon.go(900, { r: 5 }); mon.go(1050, { r: -4 }); mon.go(1250, { r: 2 });
    banner(c, 760, 1420, c.name);

    // The barrage.
    const hits = [[180, 1500], [-35, 1930], [95, 2310], [5, 2640], [-145, 2930], [40, 3180], [-100, 3400], [150, 3600], [-15, 3790]];
    const bump = hitCounter(c, 1450);
    hits.forEach(([deg, th], i) => {
      const a = deg * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a);
      const gap = i + 1 < hits.length ? hits[i + 1][1] - th : 270;
      const travel = Math.min(150, gap * 0.42);
      const C = { x: M.x + dx * FS * 0.62, y: M.y + dy * FS * 0.62 };
      const S = i === 0 ? { x: me.p.x, y: me.p.y } : { x: M.x + dx * FS * 2.2, y: M.y + dy * FS * 2.2 };
      const face = dx > 0.2 ? -1 : 1, lean = face * 16;
      if (i > 0) { me.go(th - travel - 20, { x: S.x, y: S.y, o: 0, sx: face, sy: 1, r: lean }); me.go(th - travel, { o: 1 }); }
      else me.go(th - travel, { sx: face, sy: 1, r: lean });
      me.go(th, { x: C.x, y: C.y }, 'cubic-bezier(.55,0,1,.6)');
      me.go(th + 70, { x: C.x + dx * FS * 0.5, y: C.y + dy * FS * 0.5, r: -lean }, 'cubic-bezier(.2,.8,.3,1)');
      me.go(th + 110, { o: 0 });
      streak(c, th - travel, th, S, C);
      impact(c, th, C, deg, i === 0 ? 1.2 : 1);
      mon.go(th);
      mon.go(th + 35, { x: M.x - dx * FS * 0.2, y: M.y - dy * FS * 0.2, b: 2.4, r: -dx * 12, sx: 1 - 0.16 * Math.abs(dx) + 0.12 * Math.abs(dy), sy: 1 - 0.16 * Math.abs(dy) + 0.12 * Math.abs(dx) }, 'ease-out');
      mon.go(th + Math.min(gap * 0.8, 220), { x: M.x, y: M.y, b: 1, r: 0, sx: 1, sy: 1 }, 'cubic-bezier(.2,.7,.3,1)');
      shake(c, th, 150, FS * 0.07);
      flash(c, th, 0.22, 0, 110);
      tl.cue(th, bump);
    });

    // The uppercut: from below, launching the monster into the air. You keep going, off the top of the screen.
    const tu = 4070, hangY = M.y - FS * 1.0;
    const C = { x: M.x, y: M.y + FS * 0.62 };
    me.go(tu - 170, { x: M.x, y: M.y + FS * 2.3, o: 0, sx: 1, sy: 1, r: 0 }); me.go(tu - 150, { o: 1 });
    me.go(tu, { x: C.x, y: C.y, sy: 1.12 }, 'cubic-bezier(.55,0,1,.6)');
    me.go(tu + 300, { x: M.x - FS * 0.45, y: -FS * 2, sy: 1.2 }, 'cubic-bezier(.3,0,.8,.6)');
    me.go(tu + 301, { o: 0, sy: 1 });
    streak(c, tu - 150, tu, { x: M.x, y: M.y + FS * 2.3 }, C);
    streak(c, tu + 40, tu + 300, C, { x: M.x - FS * 0.45, y: -FS * 2 }, 1.3);
    impact(c, tu, C, 90, 1.4);
    mon.go(tu);
    mon.go(tu + 60, { y: M.y - FS * 0.7, b: 2.6, r: -14, sx: 0.9, sy: 1.15 }, 'ease-out');
    mon.go(tu + 450, { y: hangY + FS * 0.08, b: 1, r: 10, sx: 1, sy: 1 }, 'cubic-bezier(.2,.8,.4,1)');
    mon.go(5000, { y: hangY, r: -8 }, 'ease-in-out');
    mon.go(5300, { y: hangY - FS * 0.04, r: 4 }, 'ease-in-out');
    shake(c, tu, 220, FS * 0.1);
    flash(c, tu, 0.35, 20, 160);
    tl.cue(tu, bump);

    // The quiet beat: speed lines drop away, the camera drifts up, a glint high in the sky.
    tl.key(c.lines, 4300, { opacity: 0.55 }); tl.key(c.lines, 4500, { opacity: 0 });
    tl.key(c.cam, 4300, { transform: 'translateY(0px) scale(1)' });
    tl.key(c.cam, 5250, { transform: `translateY(${FS * 0.5}px) scale(1.1)` }, 'ease-in-out');
    tl.key(c.cam, 5580, { transform: `translateY(${FS * 0.55}px) scale(1.12)` });
    tl.key(c.cam, 5720, { transform: 'translateY(0px) scale(1)' }, 'cubic-bezier(.5,0,.5,1)');
    const glint = put(c.fx, 'cine-glint', M.x - FS * 0.45, Math.max(c.vh * 0.08, FS * 0.4), FS * 0.9, FS * 0.9);
    tl.key(glint, 4600, { opacity: 0, transform: 'rotate(0deg) scale(0)' });
    tl.key(glint, 4760, { opacity: 1, transform: 'rotate(45deg) scale(1)' }, 'ease-out');
    tl.key(glint, 5000, { opacity: 0, transform: 'rotate(90deg) scale(.2)' }, 'ease-in');
    const sky = put(c.back, 'cine-sky', M.x, 0, FS * 5, FS * 5);
    tl.key(sky, 4800, { opacity: 0, transform: 'scale(.4)' }); tl.key(sky, 5350, { opacity: 0.9, transform: 'scale(1)' }, 'ease-in');
    tl.key(sky, 5720, { opacity: 0.6 }); tl.key(sky, 6200, { opacity: 0 });
    tl.key(c.vlines, 5100, { opacity: 0 }); tl.key(c.vlines, 5300, { opacity: 0.75 }); tl.key(c.vlines, 5760, { opacity: 0.75 }); tl.key(c.vlines, 5980, { opacity: 0 });

    // The smash from above, like a meteor.
    const gY = M.y + FS * 0.25, air = 5620, TI = 5720;
    me.go(5300, { x: M.x, y: -FS * 1.4, o: 0, s: sP * 1.35, sx: 1, sy: 1.1, r: 0, g: 30 });
    me.go(5320, { o: 1 });
    tl.key(c.me.comet, 5300, { opacity: 0 }); tl.key(c.me.comet, 5340, { opacity: 1 }); tl.key(c.me.comet, TI + 60, { opacity: 1 }); tl.key(c.me.comet, TI + 280, { opacity: 0 });
    me.go(air, { y: hangY - FS * 0.85 }, 'cubic-bezier(.6,0,1,.7)');
    negative(c, air, 70);
    impact(c, air, { x: M.x, y: hangY - FS * 0.5 }, -90, 1.7);
    tl.cue(air, bump);
    mon.go(air);
    mon.go(TI, { y: gY, b: 3, r: 0, sx: 1.45, sy: 0.55 }, 'cubic-bezier(.7,0,1,.5)');
    me.go(TI, { y: gY - FS * 0.85, sy: 0.82 }, 'cubic-bezier(.7,0,1,.5)');

    // Ground impact.
    const G = { x: M.x, y: gY + FS * 0.45 };
    flash(c, TI, 1, 90, 450);
    shake(c, TI, 700, FS * 0.24);
    const pillar = put(c.back, 'cine-pillar', M.x, c.vh / 2, FS * 1.5, c.vh * 1.3);
    tl.key(pillar, TI - 1, { opacity: 0, transform: 'scaleX(1)' }); tl.key(pillar, TI + 20, { opacity: 1, transform: 'scaleX(1)' });
    tl.key(pillar, TI + 600, { opacity: 0, transform: 'scaleX(.12)' }, 'ease-out');
    [0, 110, 220].forEach((d, i) => {
      const g = put(c.back, 'cine-gring', G.x, G.y, FS * 2, FS * 0.5);
      tl.key(g, TI + d - 1, { opacity: 0, transform: 'scale(.2)' }); tl.key(g, TI + d, { opacity: 1, transform: 'scale(.25)' });
      tl.key(g, TI + d + 750, { opacity: 0, transform: `scale(${(c.vw * (1.9 - i * 0.35)) / (FS * 2)})` }, 'cubic-bezier(.1,.7,.3,1)');
    });
    impact(c, TI, { x: M.x, y: gY - FS * 0.3 }, -90, 2.2);
    [0, 9, -7, 180, 171, 189, 22, 158, -16, 196, 38, 142].forEach((deg, i) => {
      const len = FS * (1 + R() * 1.6) * (Math.abs(Math.sin(deg * Math.PI / 180)) > 0.3 ? 0.6 : 1);
      const k = put(c.back, 'cine-crack', G.x, G.y, len, Math.max(2, FS * 0.035), true);
      const flat = `rotate(${deg}deg)`;
      tl.key(k, TI + 10 + i * 6, { opacity: 0, transform: `${flat} scaleX(0)` });
      tl.key(k, TI + 30 + i * 6, { opacity: 1, transform: `${flat} scaleX(.1)` });
      tl.key(k, TI + 190 + i * 6, { opacity: 1, transform: `${flat} scaleX(1)` }, 'cubic-bezier(.1,.8,.3,1)');
      tl.key(k, 6900, { opacity: 0.8, transform: `${flat} scaleX(1)` });
    });
    for (let i = 0; i < 16; i++) {
      const vx = (R() * 2 - 1) * FS * 3, h = FS * (0.9 + R() * 2.2), sz = FS * (0.08 + R() * 0.12), spin = (R() * 2 - 1) * 540;
      const rock = put(c.fx, 'cine-rock', G.x + (R() - 0.5) * FS * 0.6, G.y - FS * 0.1, sz, sz);
      tl.key(rock, TI - 1, { opacity: 0, transform: 'translate(0px,0px) rotate(0deg)' });
      tl.key(rock, TI + 20, { opacity: 1, transform: 'translate(0px,0px) rotate(0deg)' });
      tl.key(rock, TI + 320, { opacity: 1, transform: `translate(${vx * 0.55}px,${-h}px) rotate(${spin * 0.5}deg)` }, 'cubic-bezier(.2,.8,.5,1)');
      tl.key(rock, TI + 820, { opacity: 0, transform: `translate(${vx}px,${-h + FS * 2.6}px) rotate(${spin}deg)` }, 'cubic-bezier(.5,0,.9,.6)');
    }
    for (let i = 0; i < 8; i++) {
      const side = i % 2 ? 1 : -1, off = (R() * 2 - 1) * FS * 0.35;
      const d = put(c.fx, 'cine-dust', G.x + side * FS * (0.3 + R() * 0.5), G.y + off * 0.3 - FS * 0.1, FS * (0.9 + R() * 0.6), FS * (0.7 + R() * 0.4));
      tl.key(d, TI + 30, { opacity: 0, transform: 'translateX(0px) scale(.3)' });
      tl.key(d, TI + 200, { opacity: 0.85, transform: `translateX(${side * FS * 0.6}px) scale(1)` }, 'ease-out');
      tl.key(d, TI + 1150, { opacity: 0, transform: `translateX(${side * FS * (1.5 + R())}px) translateY(${-FS * 0.3}px) scale(1.8)` }, 'ease-out');
    }
    for (let i = 0; i < 10; i++) {
      const side = i % 2 ? 1 : -1, y = G.y - FS * (0.2 + R() * 1.6);
      const w = put(c.fx, 'cine-gust', G.x + side * FS * 0.7, y, FS * (0.8 + R()), Math.max(2, FS * 0.03), true);
      const tr = (x, k) => `translateX(${x}px) rotate(${side < 0 ? 180 : 0}deg) scaleX(${k})`;
      tl.key(w, TI + i * 12, { opacity: 0, transform: tr(0, 0.2) });
      tl.key(w, TI + i * 12 + 40, { opacity: 1, transform: tr(side * FS * 0.3, 1) });
      tl.key(w, TI + i * 12 + 420, { opacity: 0, transform: tr(side * c.vw * 0.5, 0.6) }, 'ease-out');
    }
    damage(c, TI + 150, { x: M.x, y: gY - FS * 1.6 }, '-' + c.dmg);

    // Aftermath: the monster pops back up dazed, you backflip back to your side.
    mon.go(TI + 450, { sx: 1.1, sy: 0.9, b: 1.3 }, 'ease-out');
    mon.go(TI + 900, { sx: 1, sy: 1, b: 1, y: M.y }, 'ease-in-out');
    mon.go(TI + 1080, { r: 9 }, 'ease-in-out'); mon.go(TI + 1260, { r: -7 }, 'ease-in-out');
    me.go(TI + 60, { y: gY - FS * 0.95, sy: 0.8 });
    me.go(TI + 340, { x: (M.x + P.x) / 2, y: gY - FS * 2.2, r: -200, sy: 1, s: sP * 1.1 }, 'cubic-bezier(.2,.7,.5,1)');
    me.go(TI + 720, { x: P.x, y: P.y, r: -360, s: sP }, 'cubic-bezier(.5,0,.6,1)');
    me.go(TI + 800, { sy: 0.85, sx: 1.08 }, 'ease-out');
    me.go(TI + 960, { sy: 1, sx: 1, g: 10 }, 'ease-in-out');
    return { end: 7100, me: me.p, mon: mon.p };
  }

  // ---------- the Ultra Energy Blast ----------
  // You power up until the ground breaks apart, gather a ball of energy, the world goes still for a beat,
  // then a beam swallows the monster and it all ends in an explosion that whites out the screen.
  function buildUltra(c) {
    const { tl, R, FS, vw, vh, cx, cy } = c;
    const sP = (FS * 1.05) / c.me.w, sM = (FS * 1.1) / c.mon.w;
    const P = { x: cx - c.D * 1.15, y: cy + FS * 0.1 }, M = { x: cx + c.D * 1.15, y: cy };
    const me = mover(tl, c.me.el, { x: c.me.x, y: c.me.y, gc: 'rgba(120,190,255,.95)' }), mon = mover(tl, c.mon.el, { x: c.mon.x, y: c.mon.y, gc: 'rgba(255,255,255,.9)' });
    intro(c, P, M, sP, sM, me, mon);
    const gy = cy + FS * 0.95;

    // Power up (700 to 3300).
    c.tint.style.setProperty('--tx', P.x + 'px'); c.tint.style.setProperty('--ty', P.y + 'px');
    pulse(tl, c.tint, [[700, 0, 1], [1300, 0.6, 1], [1700, 0.4, 1], [2200, 0.8, 1], [2600, 0.55, 1], [3200, 1, 1], [4380, 1, 1], [4500, 0.3, 1], [4650, 1, 1], [6700, 1, 1], [7000, 0, 1]]);
    const auraK = [[700, 0, 0.5], [1100, 1, 1]];
    for (let t = 1350, k = 1; t < 3300; t += 260, k += 0.1) auraK.push([t, 1, k + (auraK.length % 2 ? 0.12 : 0)]);
    auraK.push([3300, 1, 1.7], [4380, 1, 1.8], [4500, 0.7, 1.4], [4650, 1, 2.1], [6600, 1, 2], [7300, 0.8, 1.6], [8100, 0, 1]);
    pulse(tl, c.me.aura, auraK);
    pulse(tl, c.me.glow, [[700, 0, 0.5], [1000, 1, 1.2], [3300, 1, 1.6], [6600, 1, 1.6], [8100, 0, 1]]);
    me.go(720, { g: 0 });
    me.go(1100, { y: P.y - FS * 0.18, g: 26 }, 'ease-out');
    me.go(1600, { y: P.y - FS * 0.24 }, 'ease-in-out'); me.go(2100, { y: P.y - FS * 0.16 }, 'ease-in-out');
    me.go(2600, { y: P.y - FS * 0.24 }, 'ease-in-out'); me.go(3100, { y: P.y - FS * 0.2, g: 40 }, 'ease-in-out');
    shake(c, 900, 2400, p => FS * (0.012 + 0.05 * p), 40);
    banner(c, 1500, 2750, c.name, 'ultra');
    // Rocks lift off the ground around you…
    const rocks = [];
    for (let i = 0; i < 14; i++) {
      const x = Math.max(FS * 0.3, Math.min(vw - FS * 0.3, cx + (R() * 2 - 1) * vw * 0.48)), sz = FS * (0.08 + R() * 0.14);
      const rock = put(c.back, 'cine-rock', x, gy + R() * FS * 0.4, sz, sz);
      const t0 = 1000 + R() * 900, up = FS * (1 + R() * 1.8), spin = (R() * 2 - 1) * 200;
      tl.key(rock, t0, { opacity: 0, transform: 'translate(0px,0px) rotate(0deg)' });
      tl.key(rock, t0 + 150, { opacity: 1, transform: `translate(0px,${-FS * 0.1}px) rotate(${spin * 0.1}deg)` });
      tl.key(rock, 4650, { opacity: 1, transform: `translate(${(R() - 0.5) * FS * 0.3}px,${-up}px) rotate(${spin}deg)` }, 'ease-out');
      tl.key(rock, 5050 + R() * 300, { opacity: 0, transform: `translate(${vw * 1.2}px,${-up - FS * R()}px) rotate(${spin * 3}deg)` }, 'cubic-bezier(.5,0,.9,.6)');
      rocks.push(rock);
    }
    // …and energy streams in from everywhere.
    const converge = (t0, n, target, every) => {
      for (let i = 0; i < n; i++) {
        const a = R() * Math.PI * 2, d = Math.max(vw, vh) * (0.45 + R() * 0.3), t = t0 + i * every;
        const sp = put(c.fx, 'cine-mote' + (i % 3 ? '' : ' gold'), target.x, target.y, FS * 0.12, FS * 0.12);
        tl.key(sp, t, { opacity: 0, transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d}px) scale(1)` });
        tl.key(sp, t + 60, { opacity: 1, transform: `translate(${Math.cos(a) * d * 0.88}px,${Math.sin(a) * d * 0.88}px) scale(1)` });
        tl.key(sp, t + 470, { opacity: 0.2, transform: 'translate(0px,0px) scale(.3)' }, 'cubic-bezier(.5,0,.9,.5)');
      }
    };
    converge(900, 28, { x: P.x, y: P.y - FS * 0.2 }, 75);
    // Lightning crackles around you.
    for (let i = 0; i < 9; i++) {
      const a = i * 40 + R() * 20, d = FS * (0.75 + R() * 0.3);
      const bolt = put(c.fx, 'cine-bolt', P.x + Math.cos(a * Math.PI / 180) * d, P.y - FS * 0.2 + Math.sin(a * Math.PI / 180) * d, FS * 0.22, FS * 0.6);
      bolt.style.transform = `rotate(${a + 90}deg)`;
      tl.key(bolt, 0, { opacity: 0 });
      for (let j = 0; j < 4; j++) {
        const t = 1300 + R() * 3200;
        tl.key(bolt, t, { opacity: 0 }); tl.key(bolt, t + 10, { opacity: 1 }); tl.key(bolt, t + 70, { opacity: 1 }); tl.key(bolt, t + 80, { opacity: 0 });
      }
    }
    // The monster trembles and backs away.
    for (let t = 900, i = 0; t < 4650; t += 90, i++) mon.go(t, { x: M.x + FS * 0.2 * (t - 900) / 3750 + (i % 2 ? 1 : -1) * FS * 0.025, r: 6 });

    // The energy ball (3300 to 4650), the negative frame, and a frozen beat.
    const B = { x: P.x + FS * 0.95, y: P.y - FS * 0.22 };
    me.go(3300, { x: P.x - FS * 0.15, sy: 0.93, r: -6 }, 'ease-out');
    me.go(4300, { x: P.x - FS * 0.2, r: -9 }, 'ease-in');
    const ball = put(c.fx, 'cine-ball', B.x, B.y, FS * 1.5, FS * 1.5);
    ball.innerHTML = '<i></i><i></i><i></i>';
    const ballK = [[3200, 0, 0], [3350, 1, 0.2], [4250, 1, 1], [4380, 1, 1.06], [4560, 1, 1.2], [4640, 1, 0.9], [4720, 1, 1.15]];
    for (let t = 4800, i = 0; t < 6500; t += 90, i++) ballK.push([t, 1, i % 2 ? 1.05 : 1.16]);
    ballK.push([6750, 0, 0.4]);
    ballK.forEach(([t, o, s], i) => tl.key(ball, t, { opacity: o, transform: `scale(${s})` }, i === 2 ? 'cubic-bezier(.3,0,.4,1)' : 'ease-in-out'));
    converge(3300, 18, B, 50);
    negative(c, 4300, 80);
    tl.key(c.lines, 4380, { opacity: 0.55 }); tl.key(c.lines, 4381, { opacity: 0 }); tl.key(c.lines, 4650, { opacity: 0 }); tl.key(c.lines, 4700, { opacity: 0.85 });
    tl.key(c.lines, 6700, { opacity: 0.85 }); tl.key(c.lines, 6800, { opacity: 0 });

    // The beam (4650 to 6600).
    const beamW = vw - B.x + FS * 2, beamH = FS * 1.3;
    const beam = put(c.back, 'cine-beam', B.x, B.y, beamW, beamH, true);
    beam.innerHTML = '<i></i>';
    tl.key(beam, 4640, { opacity: 0, transform: 'scaleX(0) scaleY(1)' });
    tl.key(beam, 4660, { opacity: 1, transform: 'scaleX(.04) scaleY(.6)' });
    tl.key(beam, 4790, { opacity: 1, transform: 'scaleX(1) scaleY(1.1)' }, 'cubic-bezier(.2,.9,.3,1)');
    for (let t = 4860, i = 0; t < 6500; t += 70, i++) tl.key(beam, t, { opacity: 1, transform: `scaleX(1) scaleY(${i % 2 ? 1 : 1.18})` });
    tl.key(beam, 6800, { opacity: 0, transform: 'scaleX(1) scaleY(0)' }, 'ease-in');
    for (let i = 0; i < 11; i++) {
      const t0 = 4720 + i * 165;
      const ring = put(c.fx, 'cine-bring', B.x, B.y, FS * 0.45, FS * 1.75);
      tl.key(ring, t0, { opacity: 0, transform: 'translateX(0px)' });
      tl.key(ring, t0 + 40, { opacity: 0.95, transform: `translateX(${FS * 0.3}px)` });
      tl.key(ring, t0 + 520, { opacity: 0, transform: `translateX(${vw - B.x + FS}px)` }, 'ease-in');
    }
    const rays = put(c.back, 'cine-rays', M.x + FS * 0.6, M.y, Math.max(vw, vh) * 1.6, Math.max(vw, vh) * 1.6);
    rays.innerHTML = '<i></i>';
    tl.key(rays, 4790, { opacity: 0, transform: 'scale(.4)' }); tl.key(rays, 4950, { opacity: 0.9, transform: 'scale(1)' }, 'ease-out');
    tl.key(rays, 6700, { opacity: 0.9, transform: 'scale(1.1)' }); tl.key(rays, 6900, { opacity: 0, transform: 'scale(1.2)' });
    flash(c, 4790, 0.7, 40, 260);
    impact(c, 4790, { x: M.x + FS * 0.2 - FS * 0.45, y: M.y }, 180, 1.8, 'blue');
    // Swallowed by the beam: pushed back, flickering white.
    for (let t = 4790, i = 0; t <= 6600; t += 60, i++) {
      const p = (t - 4790) / 1810;
      mon.go(t, { x: M.x + FS * 0.2 + FS * 0.75 * p + (i % 2 ? 1 : -1) * FS * 0.04, y: M.y + (i % 3 - 1) * FS * 0.03, r: 14 + (i % 2) * 6, b: i % 2 ? 6 : 1.8, sat: i % 2 ? 0 : 0.6 });
    }
    me.go(4790, { x: P.x - FS * 0.4, r: -12, sy: 1 }, 'cubic-bezier(.2,.8,.3,1)');
    for (let t = 4900, i = 0; t < 6600; t += 80, i++) me.go(t, { x: P.x - FS * 0.4 + (i % 2 ? 1 : -1) * FS * 0.02 });
    me.go(6600, { x: P.x - FS * 0.32, r: -6 });
    shake(c, 4790, 1810, () => FS * 0.08, 36);
    tl.key(c.cam, 4650, { transform: 'translateY(0px) scale(1)' });
    tl.key(c.cam, 6600, { transform: 'translateY(0px) scale(1.07)' }, 'ease-in');
    tl.key(c.cam, 6720, { transform: 'translateY(0px) scale(.95)' }, 'ease-out');
    tl.key(c.cam, 7400, { transform: 'translateY(0px) scale(1)' }, 'ease-in-out');

    // The explosion (from 6650).
    const TE = 6650, MX = M.x + FS * 0.95, big = Math.max(vw, vh) * 2.6;
    negative(c, TE, 70);
    const dome = put(c.fx, 'cine-dome', MX, M.y, big, big);
    tl.key(dome, TE - 1, { opacity: 0, transform: 'scale(0)' });
    tl.key(dome, TE, { opacity: 1, transform: 'scale(.02)' });
    tl.key(dome, TE + 300, { opacity: 1, transform: 'scale(.42)' }, 'cubic-bezier(.1,.8,.3,1)');
    tl.key(dome, TE + 600, { opacity: 1, transform: 'scale(1)' }, 'ease-in');
    tl.key(dome, TE + 1150, { opacity: 0, transform: 'scale(1.05)' });
    flash(c, TE + 300, 1, 330, 620);
    [0, 140, 280].forEach(d => {
      const ring = put(c.fx, 'cine-ring blue', MX, M.y, FS, FS);
      tl.key(ring, TE + d - 1, { opacity: 0, transform: 'scale(.2)' });
      tl.key(ring, TE + d, { opacity: 1, transform: 'scale(.3)' });
      tl.key(ring, TE + d + 900, { opacity: 0, transform: `scale(${(Math.max(vw, vh) * 1.6) / FS})` }, 'cubic-bezier(.1,.7,.3,1)');
    });
    shake(c, TE, 1100, FS * 0.26);
    // Behind the whiteout, reset the fighters: you standing tall, the monster charred and dazed.
    mon.go(7000, { x: M.x, y: M.y, r: 0, b: 0.55, sat: 0.3, sx: 1, sy: 1 });
    mon.go(7500, { r: -8 }, 'ease-in-out'); mon.go(7800, { r: 7 }, 'ease-in-out'); mon.go(8100, { r: -4 }, 'ease-in-out');
    mon.go(8450, { r: 0, b: 0.8, sat: 0.7 }, 'ease-in-out');
    me.go(7000, { x: P.x, y: P.y, r: 0, sy: 1, g: 24 });
    me.go(8100, { g: 8 });
    for (let i = 0; i < 11; i++) {
      const s = put(c.fx, 'cine-smoke', M.x + (R() * 2 - 1) * FS * 0.7, M.y + (R() * 2 - 1) * FS * 0.4, FS * (0.7 + R() * 0.6), FS * (0.7 + R() * 0.6));
      const t = 7250 + R() * 300;
      tl.key(s, t, { opacity: 0, transform: 'translateY(0px) scale(.4)' });
      tl.key(s, t + 260, { opacity: 0.8, transform: `translateY(${-FS * 0.2}px) scale(1)` }, 'ease-out');
      tl.key(s, t + 1250, { opacity: 0, transform: `translateY(${-FS * (0.8 + R() * 0.6)}px) scale(1.9)` }, 'ease-out');
    }
    for (let i = 0; i < 24; i++) {
      const e = put(c.fx, 'cine-mote' + (i % 2 ? ' gold' : ''), R() * vw, -FS * 0.2, FS * 0.09, FS * 0.09);
      const t = 7150 + R() * 700, fall = vh * (0.6 + R() * 0.5), drift = (R() * 2 - 1) * FS;
      tl.key(e, t, { opacity: 0, transform: 'translate(0px,0px)' });
      tl.key(e, t + 100, { opacity: 1, transform: `translate(${drift * 0.1}px,${fall * 0.1}px)` });
      tl.key(e, t + 1300, { opacity: 0, transform: `translate(${drift}px,${fall}px)` });
    }
    damage(c, 7450, { x: M.x, y: M.y - FS * 1.3 }, '-' + c.dmg, 'big');
    return { end: 8650, me: me.p, mon: mon.p };
  }

  // ---------- combos (2 to 4 seconds each) ----------
  // Each one is built from the moves that make it: Triple Strike is three slashes, Counter is a Guard then a
  // Strike, Thunderclap a Strike then a Blast, Overload two Blasts, Ricochet a Guard then a Blast, Second Wind two Guards.
  function comboSetup(c) {
    const { tl, FS, cx, cy } = c;
    const sP = FS / c.me.w, sM = (FS * 1.1) / c.mon.w;
    const P = { x: cx - c.D, y: cy + FS * 0.05 }, M = { x: cx + c.D, y: cy };
    const me = mover(tl, c.me.el, { x: c.me.x, y: c.me.y }), mon = mover(tl, c.mon.el, { x: c.mon.x, y: c.mon.y, gc: 'rgba(255,255,255,.8)' });
    intro(c, P, M, sP, sM, me, mon, 0.6);
    tl.key(c.skipEl, 600, { opacity: 0 }); tl.key(c.skipEl, 800, { opacity: 0.75 });
    banner(c, 380, 1000, c.name);
    return { tl, R: c.R, FS, P, M, me, mon, sP };
  }
  // The monster reels from a hit pushing it along (dx, dy).
  function flinch(c, mon, M, t, dx, dy, k = 1, back = 220) {
    mon.go(t);
    mon.go(t + 35, { x: M.x + dx * c.FS * 0.2 * k, y: M.y + dy * c.FS * 0.2 * k, b: 2.4, r: dx * 12 * k }, 'ease-out');
    mon.go(t + back, { x: M.x, y: M.y, b: 1, r: 0 }, 'cubic-bezier(.2,.7,.3,1)');
  }
  const xf = (x, y, s = 1, r = 0) => `translate(${x}px,${y}px) rotate(${r}deg) scale(${s})`;

  // Triple Strike: you dash right through the monster three times from three sides, cutting each time.
  // A beat of stillness, then all three cuts flare at once.
  function buildTriple(c) {
    const { tl, FS, P, M, me, mon } = comboSetup(c);
    pulse(tl, c.me.glow, [[400, 0, 0.6], [620, 1, 1.1], [1500, 0.8, 1], [2300, 0, 1]]);
    me.go(450, { g: 0 }); me.go(640, { sy: 0.84, sx: 1.08, y: P.y + FS * 0.07, g: 20 }, 'ease-out');
    const bump = hitCounter(c, 650);
    const Rr = FS * 1.5, D = Math.PI / 180;
    const cuts = [[180, 780], [-50, 1080], [-95, 1380]];
    let at = null;
    cuts.forEach(([deg, t], i) => {
      const a = deg * D, A = { x: M.x + Math.cos(a) * Rr, y: M.y + Math.sin(a) * Rr }, B = { x: M.x - Math.cos(a) * Rr, y: M.y - Math.sin(a) * Rr };
      const face = Math.cos(a) > 0.2 ? -1 : 1;
      if (at !== null) {
        // run around the monster to the next side, leaving afterimages
        const from = at, to = (deg + 360) % 360;
        let span = ((to - from + 540) % 360) - 180;
        for (let k = 1; k <= 3; k++) {
          const g = (from + span * k / 4) * D;
          me.go(t - 210 + k * 30, { x: M.x + Math.cos(g) * Rr, y: M.y + Math.sin(g) * Rr, o: 0.85, r: 0 });
        }
      }
      const from = at === null ? { x: me.p.x, y: me.p.y } : A;
      me.go(t - 90, { x: from.x, y: from.y, sx: face, sy: 1, r: face * 10, o: 1 });
      me.go(t + 90, { x: B.x, y: B.y, r: -face * 6 }, 'cubic-bezier(.7,0,.3,1)');
      streak(c, t - 90, t + 90, from, B, 0.8);
      const ang = deg + 180 + (i % 2 ? 9 : -9), cut = put(c.fx, 'cine-cut', M.x, M.y, FS * 2.5, Math.max(4, FS * 0.06));
      const rt = (sx, sy = 1) => `rotate(${ang}deg) scaleX(${sx}) scaleY(${sy})`;
      tl.key(cut, t - 1, { opacity: 0, transform: rt(0) });
      tl.key(cut, t + 20, { opacity: 1, transform: rt(0.4) });
      tl.key(cut, t + 110, { opacity: 1, transform: rt(1) }, 'ease-out');
      tl.key(cut, 1690, { opacity: 0.9, transform: rt(1) });
      tl.key(cut, 1740, { opacity: 1, transform: rt(1.15, 3.2) });
      tl.key(cut, 2050, { opacity: 0, transform: rt(1.3, 0.4) }, 'ease-out');
      flinch(c, mon, M, t, -Math.cos(a), -Math.sin(a), 0.45, 160);
      impact(c, t, M, deg, 0.6);
      shake(c, t, 120, FS * 0.05);
      tl.cue(t, bump);
      at = (deg + 180 + 360) % 360;
    });
    // Stillness, back turned… then the cuts burst.
    me.go(1500, { sx: 1, r: 0, sy: 0.9 }, 'ease-out');
    me.go(1690, { sy: 1 });
    tl.key(c.lines, 1450, { opacity: 0.55 }); tl.key(c.lines, 1560, { opacity: 0 });
    const TB = 1740;
    flash(c, TB, 0.55, 30, 260); shake(c, TB, 420, FS * 0.16);
    impact(c, TB, M, 200, 1.7); impact(c, TB + 70, { x: M.x + FS * 0.15, y: M.y - FS * 0.1 }, -40, 1.1);
    mon.go(TB); mon.go(TB + 40, { b: 3, sx: 1.25, sy: 0.8, r: -8 }, 'ease-out'); mon.go(TB + 420, { b: 1, sx: 1, sy: 1, r: 0 }, 'ease-in-out');
    if (c.dmg) damage(c, TB + 60, { x: M.x, y: M.y - FS * 1.35 }, '-' + c.dmg);
    me.go(1950, { x: me.p.x, y: me.p.y });
    me.go(2300, { x: P.x, y: P.y, g: 8 }, 'cubic-bezier(.4,0,.2,1)');
    return { end: 2450, me: me.p, mon: mon.p };
  }

  // Counter: your Guard goes up, the monster slams into it and bounces off, and you Strike while it's off balance.
  function buildCounter(c) {
    const { tl, FS, P, M, me, mon } = comboSetup(c);
    const sh = put(c.fx, 'cine-shield', P.x, P.y, FS * 1.75, FS * 1.75);
    [[470, 0, 0.5], [640, 1, 1.06], [740, 0.9, 1], [930, 0.9, 1], [960, 1, 1.14], [1100, 0.95, 1], [1260, 0.95, 1], [1420, 0, 1.45]]
      .forEach(([t, o, k]) => tl.key(sh, t, { opacity: o, transform: `scale(${k})` }, 'ease-out'));
    me.go(500, { sy: 0.93, r: -4 });
    mon.go(550); mon.go(780, { x: M.x + FS * 0.3, r: 14, sy: 0.9 }, 'ease-out');
    const hitX = P.x + FS * 0.85;
    mon.go(930, { x: hitX + FS * 0.45, r: -18, sy: 1.05 }, 'cubic-bezier(.6,0,1,.6)');
    streak(c, 800, 930, { x: M.x + FS * 0.6, y: M.y }, { x: hitX + FS * 0.8, y: M.y }, 0.7);
    impact(c, 930, { x: hitX, y: P.y }, 180, 1.1, 'blue');
    flash(c, 930, 0.3, 0, 130); shake(c, 930, 170, FS * 0.06);
    me.go(930, { x: P.x - FS * 0.08 }); me.go(1060, { x: P.x, sy: 0.93 });
    mon.go(1180, { x: M.x - FS * 0.2, y: M.y - FS * 0.15, r: 25, b: 1.4, sy: 1 }, 'cubic-bezier(.2,.8,.3,1)');
    mon.go(1400, { x: M.x - FS * 0.25, y: M.y, r: 18, b: 1 });
    pulse(tl, c.me.glow, [[1150, 0, 0.6], [1350, 1, 1.2], [1600, 0.7, 1], [2100, 0, 1]]);
    me.go(1250, { sy: 0.8, sx: 1.1, y: P.y + FS * 0.06, r: 0 }); me.go(1390, { g: 24 });
    const C = { x: M.x - FS * 0.25 - FS * 0.62, y: M.y };
    me.go(1410, { sy: 1, sx: 1, r: 12, y: P.y }); me.go(1510, { x: C.x, y: C.y }, 'cubic-bezier(.55,0,1,.6)');
    streak(c, 1410, 1510, { x: P.x, y: P.y }, C, 1);
    impact(c, 1510, { x: C.x + FS * 0.3, y: C.y }, 180, 1.6);
    flash(c, 1510, 0.45, 20, 200); shake(c, 1510, 300, FS * 0.14);
    mon.go(1510); mon.go(1570, { x: M.x + FS * 0.55, y: M.y - FS * 0.1, r: -20, b: 2.8, sx: 0.85 }, 'ease-out');
    mon.go(1980, { x: M.x, y: M.y, r: 0, b: 1, sx: 1 }, 'cubic-bezier(.2,.7,.3,1)');
    me.go(1600, { x: C.x - FS * 0.25, r: -6 }, 'ease-out'); me.go(1980, { x: P.x, y: P.y, r: 0, g: 8 }, 'cubic-bezier(.4,0,.2,1)');
    if (c.dmg) damage(c, 1560, { x: M.x + FS * 0.4, y: M.y - FS * 1.25 }, '-' + c.dmg);
    return { end: 2250, me: me.p, mon: mon.p };
  }

  // Thunderclap: a Strike knocks the monster back, you leap up and throw a Blast into the storm clouds,
  // and it comes back down as a lightning bolt. The monster is left stunned.
  function buildThunder(c) {
    const { tl, R, FS, P, M, me, mon } = comboSetup(c);
    const C = { x: M.x - FS * 0.62, y: M.y };
    me.go(520, { sy: 0.85, sx: 1.08 }); me.go(600, { sy: 1, sx: 1, r: 12 }); me.go(700, { x: C.x, y: C.y }, 'cubic-bezier(.55,0,1,.6)');
    streak(c, 600, 700, P, C); impact(c, 700, { x: C.x + FS * 0.3, y: C.y }, 180, 1.1);
    flinch(c, mon, M, 700, 1, 0, 0.8); shake(c, 700, 140, FS * 0.06);
    const up = { x: P.x + FS * 0.2, y: Math.max(c.vh * 0.105 + FS * 1.1, M.y - FS * 1.35) };
    me.go(760, { x: C.x - FS * 0.3, y: C.y - FS * 0.3, r: -10 }, 'ease-out');
    me.go(1000, { x: up.x, y: up.y, r: 0, g: 18, gc: 'rgba(120,190,255,.95)' }, 'cubic-bezier(.2,.8,.3,1)');
    const storm = put(c.back, 'cine-storm', c.vw / 2, c.vh * 0.2, c.vw * 1.5, c.vh * 0.75);
    tl.key(storm, 800, { opacity: 0 }); tl.key(storm, 1150, { opacity: 1 }); tl.key(storm, 2500, { opacity: 1 });
    for (let i = 0; i < 4; i++) {
      const f = put(c.back, 'cine-cloudflash', c.vw * (0.2 + R() * 0.6), c.vh * (0.06 + R() * 0.1), FS * 3, FS * 1.4);
      const t = 1250 + i * 90 + R() * 40;
      tl.key(f, t - 1, { opacity: 0 }); tl.key(f, t, { opacity: 1 }); tl.key(f, t + 60, { opacity: 0 });
    }
    const orb = put(c.fx, 'cine-orb', up.x, up.y - FS * 0.6, FS * 0.55, FS * 0.55);
    tl.key(orb, 1000, { opacity: 0, transform: xf(0, 0, 0.2) }); tl.key(orb, 1240, { opacity: 1, transform: xf(0, 0, 1) }, 'ease-out');
    tl.key(orb, 1300, { opacity: 1, transform: xf(0, 0, 1.1) }); tl.key(orb, 1450, { opacity: 1, transform: xf(0, -c.vh, 0.8) }, 'ease-in');
    me.go(1250, { sy: 1.06 }); me.go(1320, { sy: 0.95, r: -6 });
    const TB = 1600, boltH = M.y - FS * 0.3;
    me.go(TB - 100, { sy: 1, r: 0 });
    ['', ' alt'].forEach((alt, j) => {
      const b = put(c.fx, 'cine-lbolt' + alt, M.x, boltH / 2, FS * 1.7, boltH);
      const on = j ? [[TB + 40, 1], [TB + 80, 0], [TB + 300, 0], [TB + 330, 1], [TB + 370, 0]] : [[TB, 1], [TB + 40, 0.15], [TB + 80, 1], [TB + 300, 1], [TB + 330, 0.2], [TB + 370, 1], [TB + 650, 0]];
      tl.key(b, TB - 1, { opacity: 0 });
      on.forEach(([t, o]) => tl.key(b, t, { opacity: o }));
    });
    const glowCol = put(c.back, 'cine-pillar blue', M.x, boltH / 2, FS * 1.4, boltH + FS * 0.6);
    tl.key(glowCol, TB - 1, { opacity: 0, transform: 'scaleX(1)' }); tl.key(glowCol, TB, { opacity: 1, transform: 'scaleX(1)' });
    tl.key(glowCol, TB + 600, { opacity: 0, transform: 'scaleX(.2)' }, 'ease-out');
    negative(c, TB, 60); flash(c, TB, 0.9, 40, 320); shake(c, TB, 520, FS * 0.16);
    impact(c, TB, { x: M.x, y: M.y - FS * 0.35 }, -90, 1.8, 'blue');
    for (let t = TB, i = 0; t < TB + 520; t += 50, i++) mon.go(t, { b: i % 2 ? 6 : 1.6, sat: i % 2 ? 0 : 0.5, x: M.x + (i % 2 ? 1 : -1) * FS * 0.04, r: (i % 3 - 1) * 6 });
    mon.go(TB + 580, { b: 1, sat: 1, x: M.x, r: 0 });
    for (let i = 0; i < 6; i++) {
      const a = i * 60 + R() * 30, d = FS * 0.6;
      const b = put(c.fx, 'cine-bolt', M.x + Math.cos(a * Math.PI / 180) * d, M.y + Math.sin(a * Math.PI / 180) * d, FS * 0.18, FS * 0.45);
      b.style.transform = `rotate(${a + 90}deg)`;
      tl.key(b, 0, { opacity: 0 });
      for (let j = 0; j < 3; j++) { const t = TB + 40 + R() * 500; tl.key(b, t, { opacity: 0 }); tl.key(b, t + 10, { opacity: 1 }); tl.key(b, t + 60, { opacity: 0 }); }
    }
    if (c.dmg) damage(c, TB + 80, { x: M.x + FS * 0.2, y: M.y - FS * 1.3 }, '-' + c.dmg);
    const dz = put(c.fx, 'cine-dizzy', M.x, M.y - FS * 0.72, FS * 0.9, FS * 0.3);
    dz.innerHTML = '<i><b></b><b></b><b></b></i>';
    tl.key(dz, TB + 600, { opacity: 0 }); tl.key(dz, TB + 700, { opacity: 1 });
    mon.go(TB + 800, { r: 8 }, 'ease-in-out'); mon.go(TB + 1000, { r: -6 }, 'ease-in-out'); mon.go(TB + 1150, { r: 3 }, 'ease-in-out');
    me.go(TB + 380, { x: P.x, y: P.y, r: 0, g: 8 }, 'cubic-bezier(.4,0,.2,1)');
    return { end: TB + 1150, me: me.p, mon: mon.p };
  }

  // Overload: two Blasts charge one after the other, spiral together into one unstable orb, and blow up on the
  // monster. The backlash knocks you back too.
  function buildOverload(c) {
    const { tl, R, FS, P, M, me, mon } = comboSetup(c);
    const S1 = { x: P.x - FS * 0.55, y: P.y - FS * 0.8 }, S2 = { x: P.x + FS * 0.55, y: P.y - FS * 0.8 }, F = { x: P.x + FS * 0.95, y: P.y - FS * 0.1 };
    [[S1, 480, ''], [S2, 680, ' gold']].forEach(([S, t, cls], j) => {
      const o = put(c.fx, 'cine-orb' + cls, S.x, S.y, FS * 0.5, FS * 0.5);
      tl.key(o, t, { opacity: 0, transform: xf(0, 0, 0.2) });
      tl.key(o, t + 180, { opacity: 1, transform: xf(0, 0, 1) }, 'cubic-bezier(.2,.9,.3,1.3)');
      tl.key(o, 900, { opacity: 1, transform: xf(0, 0, 1) });
      const mid = { x: (S1.x + S2.x) / 2 + FS * 0.3, y: S.y + FS * 0.2 }, sgn = j ? -1 : 1;
      tl.key(o, 1000, { opacity: 1, transform: xf(mid.x - S.x, mid.y - S.y + sgn * FS * 0.35, 0.95) }, 'ease-in');
      tl.key(o, 1100, { opacity: 1, transform: xf(F.x - S.x - sgn * FS * 0.3, F.y - S.y - FS * 0.15, 0.85) });
      tl.key(o, 1200, { opacity: 0, transform: xf(F.x - S.x, F.y - S.y, 0.6) });
    });
    pulse(tl, c.me.glow, [[450, 0, 0.6], [700, 1, 1.1], [1500, 1, 1.2], [1700, 0, 1]]);
    const big = put(c.fx, 'cine-orb big', F.x, F.y, FS * 0.95, FS * 0.95);
    tl.key(big, 1180, { opacity: 0, transform: xf(0, 0, 0.4) }); tl.key(big, 1250, { opacity: 1, transform: xf(0, 0, 1) });
    for (let t = 1300, i = 0; t < 1500; t += 50, i++) tl.key(big, t, { opacity: 1, transform: xf((R() - 0.5) * FS * 0.08, (R() - 0.5) * FS * 0.08, i % 2 ? 0.95 : 1.25) });
    tl.key(big, 1500, { opacity: 1, transform: xf(0, 0, 1.1) });
    tl.key(big, 1650, { opacity: 1, transform: xf(M.x - FS * 0.3 - F.x, M.y - F.y, 1.2) }, 'ease-in');
    tl.key(big, 1660, { opacity: 0, transform: xf(M.x - FS * 0.3 - F.x, M.y - F.y, 1.4) });
    for (let i = 0; i < 5; i++) {
      const a = i * 72 + R() * 30, d = FS * 0.55;
      const b = put(c.fx, 'cine-bolt', F.x + Math.cos(a * Math.PI / 180) * d, F.y + Math.sin(a * Math.PI / 180) * d, FS * 0.16, FS * 0.4);
      b.style.transform = `rotate(${a + 90}deg)`;
      tl.key(b, 0, { opacity: 0 });
      for (let j = 0; j < 3; j++) { const t = 1220 + R() * 260; tl.key(b, t, { opacity: 0 }); tl.key(b, t + 10, { opacity: 1 }); tl.key(b, t + 60, { opacity: 0 }); }
    }
    me.go(480, { g: 0 }); me.go(900, { g: 22 });
    for (let t = 1200, i = 0; t < 1500; t += 40, i++) me.go(t, { x: P.x + (i % 2 ? 1 : -1) * FS * 0.025, sy: 0.94, b: 1.2 });
    me.go(1500, { x: P.x - FS * 0.12, sy: 1, b: 1 }); me.go(1600, { x: P.x });
    streak(c, 1500, 1650, F, { x: M.x - FS * 0.3, y: M.y }, 1.6, 'blue');
    const TE = 1650;
    const boom = put(c.fx, 'cine-boom', M.x, M.y, FS * 3.6, FS * 3.6);
    tl.key(boom, TE - 1, { opacity: 0, transform: 'scale(.1)' }); tl.key(boom, TE, { opacity: 1, transform: 'scale(.2)' });
    tl.key(boom, TE + 250, { opacity: 1, transform: 'scale(1)' }, 'cubic-bezier(.1,.8,.3,1)'); tl.key(boom, TE + 600, { opacity: 0, transform: 'scale(1.15)' });
    [0, 120].forEach(d => {
      const ring = put(c.fx, 'cine-ring', M.x, M.y, FS, FS);
      tl.key(ring, TE + d - 1, { opacity: 0, transform: 'scale(.3)' }); tl.key(ring, TE + d, { opacity: 1, transform: 'scale(.3)' });
      tl.key(ring, TE + d + 600, { opacity: 0, transform: 'scale(4)' }, 'cubic-bezier(.1,.7,.3,1)');
    });
    negative(c, TE, 60); flash(c, TE, 0.8, 60, 350); shake(c, TE, 620, FS * 0.2);
    mon.go(TE); mon.go(TE + 50, { x: M.x + FS * 0.5, b: 3.2, r: -18, sx: 0.8 }, 'ease-out');
    mon.go(TE + 600, { x: M.x, b: 1, r: 0, sx: 1 }, 'cubic-bezier(.2,.7,.3,1)');
    if (c.dmg) damage(c, TE + 120, { x: M.x, y: M.y - FS * 1.35 }, '-' + c.dmg);
    // The backlash rolls back over you.
    const wave = put(c.fx, 'cine-wave', M.x - FS * 0.5, M.y, FS * 0.7, FS * 2.4);
    tl.key(wave, TE + 60, { opacity: 0, transform: 'translateX(0px)' }); tl.key(wave, TE + 100, { opacity: 1, transform: 'translateX(0px)' });
    tl.key(wave, TE + 300, { opacity: 0.9, transform: `translateX(${P.x - M.x + FS * 0.2}px)` }, 'ease-in'); tl.key(wave, TE + 450, { opacity: 0, transform: `translateX(${P.x - M.x - FS * 0.5}px)` });
    me.go(TE + 290); me.go(TE + 340, { x: P.x - FS * 0.45, r: -16, b: 2, g: 18, gc: 'rgba(255,80,80,.9)' }, 'ease-out');
    me.go(TE + 750, { x: P.x, r: 0, b: 1, g: 0 }, 'cubic-bezier(.2,.7,.3,1)');
    if (c.extra.recoil) damage(c, TE + 340, { x: P.x, y: P.y - FS * 1 }, '-' + c.extra.recoil, 'hurt');
    return { end: TE + 900, me: me.p, mon: mon.p };
  }

  // Ricochet: your Guard flies up and hangs in the sky like a mirror, then your Blast fires as a beam that hits
  // the monster, bounces off the edge of the screen, off the mirror, and comes down on the monster again.
  function buildRicochet(c) {
    const { tl, FS, P, M, me, mon } = comboSetup(c);
    const Mi = { x: c.cx - FS * 0.2, y: Math.max(c.vh * 0.105 + FS * 0.55, c.cy - FS * 1.75) };
    const W = { x: Math.min(c.vw - FS * 0.3, M.x + FS * 1.5), y: c.cy - FS * 0.35 };
    const sh = put(c.fx, 'cine-shield mirror', P.x, P.y, FS * 0.95, FS * 0.95);
    tl.key(sh, 450, { opacity: 0, transform: xf(0, 0, 0.5) }); tl.key(sh, 600, { opacity: 1, transform: xf(0, 0, 1) }, 'ease-out');
    tl.key(sh, 850, { opacity: 1, transform: xf(Mi.x - P.x, Mi.y - P.y, 1, 200) }, 'cubic-bezier(.2,.8,.3,1)');
    tl.key(sh, 1390, { opacity: 1, transform: xf(Mi.x - P.x, Mi.y - P.y, 1, 200) });
    tl.key(sh, 1420, { opacity: 1, transform: xf(Mi.x - P.x, Mi.y - P.y, 1.3, 200) }); tl.key(sh, 1560, { opacity: 1, transform: xf(Mi.x - P.x, Mi.y - P.y, 1, 200) });
    tl.key(sh, 1900, { opacity: 1, transform: xf(Mi.x - P.x, Mi.y - P.y, 1, 200) }); tl.key(sh, 2150, { opacity: 0, transform: xf(Mi.x - P.x, Mi.y - P.y, 0.4, 260) });
    me.go(450, { sy: 1.06, r: -4 }); me.go(620, { sy: 1, r: 0, g: 18, gc: 'rgba(120,190,255,.95)' });
    const bump = hitCounter(c, 900);
    const F = { x: P.x + FS * 0.55, y: P.y }, H1 = { x: M.x - FS * 0.4, y: M.y }, H2 = { x: M.x, y: M.y - FS * 0.45 };
    const path = [[F, 900], [H1, 1050], [W, 1230], [Mi, 1400], [H2, 1580]];
    const head = put(c.fx, 'cine-orb small', F.x, F.y, FS * 0.4, FS * 0.4);
    tl.key(head, 899, { opacity: 0, transform: xf(0, 0) });
    path.forEach(([pt, t], i) => {
      tl.key(head, t, { opacity: 1, transform: xf(pt.x - F.x, pt.y - F.y, i === 4 ? 1.4 : 1) });
      if (i) streak(c, path[i - 1][1], t, path[i - 1][0], pt, 1.1, 'blue');
    });
    tl.key(head, 1600, { opacity: 0, transform: xf(H2.x - F.x, H2.y - F.y, 1.8) });
    me.go(900, { x: P.x - FS * 0.12 }, 'ease-out'); me.go(1100, { x: P.x });
    impact(c, 1050, H1, 180, 1.2, 'blue'); flinch(c, mon, M, 1050, 1, 0, 0.6, 250); shake(c, 1050, 140, FS * 0.06); tl.cue(1050, bump);
    if (c.dmg) damage(c, 1080, { x: M.x + FS * 0.45, y: M.y - FS * 1.05 }, '-' + c.dmg);
    impact(c, 1230, W, 0, 0.6, 'blue');
    flash(c, 1400, 0.25, 0, 120);
    impact(c, 1580, H2, -90, 1.6, 'blue'); flinch(c, mon, M, 1580, 0, 1, 0.8, 300); shake(c, 1580, 260, FS * 0.12); tl.cue(1580, bump);
    flash(c, 1580, 0.4, 20, 200);
    if (c.extra.dmg2) damage(c, 1610, { x: M.x - FS * 0.95, y: M.y - FS * 0.95 }, '-' + c.extra.dmg2);
    me.go(1900, { g: 6 });
    return { end: 2350, me: me.p, mon: mon.p };
  }

  // Second Wind: two Guards appear one inside the other, start to spin and become a whirlwind that lifts and heals
  // you, then burst outward as a gust. With the extra energy, a fourth energy pip lights up.
  function buildWind(c) {
    const { tl, R, FS, P, M, me, mon } = comboSetup(c);
    [[1.35, 480], [1.9, 650]].forEach(([k, t], j) => {
      const s = put(c.fx, 'cine-shield', P.x, P.y, FS * k, FS * k);
      tl.key(s, t, { opacity: 0, transform: 'rotate(0deg) scale(.5)' });
      tl.key(s, t + 150, { opacity: 1, transform: 'rotate(0deg) scale(1.05)' }, 'ease-out');
      tl.key(s, 950, { opacity: 0.9, transform: 'rotate(0deg) scale(1)' });
      tl.key(s, 1200, { opacity: 0, transform: `rotate(${j ? -120 : 120}deg) scale(1.3) scaleY(.4)` }, 'ease-in');
    });
    for (let i = 0; i < 7; i++) {
      const k = 1.1 + i * 0.17, sw = put(c.fx, 'cine-swirl', P.x, P.y + FS * 0.35, FS * k, FS * k), t0 = 950 + i * 40;
      const f = (y, a) => `translateY(${y}px) scaleY(.36) rotate(${a}deg)`;
      tl.key(sw, t0, { opacity: 0, transform: f(0, i * 50) });
      tl.key(sw, t0 + 200, { opacity: 0.9, transform: f(-FS * 0.15, i * 50 + 200) });
      tl.key(sw, 1700, { opacity: 0.9, transform: f(-FS * (0.3 + i * 0.12), i * 50 + 900) });
      tl.key(sw, 1900, { opacity: 0, transform: f(-FS * (0.4 + i * 0.12), i * 50 + 1100) }, 'ease-out');
    }
    for (let i = 0; i < 14; i++) {
      const m = put(c.fx, 'cine-mote wind', P.x, P.y, FS * 0.1, FS * 0.1), t0 = 1000 + i * 45, a0 = R() * 360, r0 = FS * (0.6 + R() * 0.4);
      const at = (a, y, rr) => `translate(${Math.cos(a * Math.PI / 180) * rr}px,${Math.sin(a * Math.PI / 180) * rr * 0.36 + y}px)`;
      tl.key(m, t0, { opacity: 0, transform: at(a0, FS * 0.5, r0) });
      tl.key(m, t0 + 150, { opacity: 1, transform: at(a0 + 120, FS * 0.2, r0) });
      tl.key(m, t0 + 400, { opacity: 1, transform: at(a0 + 300, -FS * 0.4, r0 * 0.8) });
      tl.key(m, t0 + 650, { opacity: 0, transform: at(a0 + 460, -FS * 1.1, r0 * 0.6) });
    }
    for (let i = 0; i < 8; i++) {
      const pl = put(c.fx, 'cine-plus', P.x + (R() * 2 - 1) * FS * 0.6, P.y + FS * 0.2, FS * 0.2, FS * 0.2), t = 1150 + i * 90;
      tl.key(pl, t, { opacity: 0, transform: 'translateY(0px) scale(.5)' });
      tl.key(pl, t + 120, { opacity: 1, transform: `translateY(${-FS * 0.3}px) scale(1)` });
      tl.key(pl, t + 600, { opacity: 0, transform: `translateY(${-FS * 1.2}px) scale(.8)` });
    }
    pulse(tl, c.me.glow, [[900, 0, 0.6], [1200, 1, 1.2], [1750, 1, 1.4], [2300, 0, 1]]);
    me.go(950); me.go(1250, { y: P.y - FS * 0.22, g: 22, gc: 'rgba(120,255,190,.9)', b: 1.15 }, 'ease-out');
    me.go(1500, { y: P.y - FS * 0.3 }, 'ease-in-out'); me.go(1700, { y: P.y - FS * 0.26, sy: 0.92 }, 'ease-in-out');
    if (c.extra.heal) damage(c, 1400, { x: P.x, y: P.y - FS * 1.25 }, '+' + c.extra.heal, 'heal');
    // The gust.
    const TG = 1750;
    me.go(TG + 60, { sy: 1.1 }); me.go(TG + 450, { y: P.y, sy: 1, b: 1, g: 10 }, 'cubic-bezier(.4,0,.2,1)');
    const ring = put(c.fx, 'cine-ring wind', P.x, P.y, FS, FS);
    tl.key(ring, TG - 1, { opacity: 0, transform: 'scale(.4)' }); tl.key(ring, TG, { opacity: 1, transform: 'scale(.5)' });
    tl.key(ring, TG + 550, { opacity: 0, transform: `scale(${c.vw / FS})` }, 'cubic-bezier(.1,.7,.3,1)');
    for (let i = 0; i < 10; i++) {
      const y = P.y + (R() * 2 - 1) * FS * 1.1, side = i % 3 ? 1 : -1;
      const w = put(c.fx, 'cine-gust', P.x + side * FS * 0.6, y, FS * (0.8 + R()), Math.max(2, FS * 0.03), true);
      const tr = (x, k) => `translateX(${x}px) rotate(${side < 0 ? 180 : 0}deg) scaleX(${k})`;
      tl.key(w, TG + i * 15, { opacity: 0, transform: tr(0, 0.2) });
      tl.key(w, TG + i * 15 + 40, { opacity: 1, transform: tr(side * FS * 0.3, 1) });
      tl.key(w, TG + i * 15 + 450, { opacity: 0, transform: tr(side * c.vw * 0.55, 0.6) }, 'ease-out');
    }
    shake(c, TG, 200, FS * 0.05);
    mon.go(TG); mon.go(TG + 120, { x: M.x + FS * 0.2, r: 12 }, 'ease-out'); mon.go(TG + 500, { x: M.x, r: 0 }, 'ease-in-out');
    // Energy: the pips fill, and with Second Wind's extra one a fourth lights up gold.
    const n = c.extra.overcharge ? 4 : 3;
    const pips = put(c.fx, 'cine-pips', P.x, P.y + FS * 0.85, FS * 0.3 * n, FS * 0.12);
    pips.innerHTML = Array.from({ length: n }, (_, i) => `<i class="${i === 3 ? 'extra' : ''}"></i>`).join('');
    tl.key(pips, 1250, { opacity: 0 }); tl.key(pips, 1400, { opacity: 1 });
    const last = pips.lastChild;
    tl.key(last, TG, { opacity: 0.25, transform: 'scale(1)' }); tl.key(last, TG + 120, { opacity: 1, transform: 'scale(1.9)' }); tl.key(last, TG + 320, { opacity: 1, transform: 'scale(1)' });
    return { end: TG + 650, me: me.p, mon: mon.p };
  }
  const BUILD = { finisher: buildFinisher, ultra: buildUltra, triple: buildTriple, counter: buildCounter, thunder: buildThunder, overload: buildOverload, ricochet: buildRicochet, wind: buildWind };

  // Reduced motion: no movement at all, just a title card with the move and the damage, then back to the battle.
  function buildReduced(c, kind) {
    const { tl } = c;
    tl.key(c.bg, 0, { opacity: 0 }); tl.key(c.bg, 200, { opacity: 0.92 });
    c.me.el.remove(); c.mon.el.remove();
    tl.cue(1, c.onHidden);
    const card = c.hud.appendChild(document.createElement('div'));
    card.className = 'cine-card ' + kind;
    card.innerHTML = '<b></b><span></span>';
    card.firstChild.textContent = c.name;
    card.lastChild.textContent = c.dmg ? '-' + c.dmg + (c.extra.dmg2 ? ' -' + c.extra.dmg2 : '') : c.extra.heal ? '+' + c.extra.heal : '';
    tl.key(card, 0, { opacity: 0 }); tl.key(card, 200, { opacity: 1 });
    [c.skipEl, c.lines, c.vlines, c.flashEl, c.barT, c.barB].forEach(e => tl.key(e, 0, { opacity: 0 }));
    return { end: c.combo ? 800 : 1100 };
  }

  // Back to the battle: the fighters fly home and the battle fades back in under them.
  function buildOutro(c, tl0, last) {
    const q = c.combo ? 0.65 : 1, tl = { key: (el, t, p, e) => tl0.key(el, t * q, p, e) };
    if (c.reduced) { tl.key(c.stage, 0, { opacity: 1 }); tl.key(c.stage, 280, { opacity: 0 }); return 300; }
    [c.fx, c.back, c.hud, c.lines, c.vlines, c.tint, c.skipEl].forEach(e => tl.key(e, 0, { opacity: getComputedStyle(e).opacity }));
    [c.fx, c.back, c.hud, c.lines, c.vlines, c.tint, c.skipEl].forEach(e => tl.key(e, 300, { opacity: 0 }));
    tl.key(c.bg, 300, { opacity: 1 }); tl.key(c.bg, 820, { opacity: 0 }, 'ease-in');
    tl.key(c.barT, 300, { transform: 'translateY(0%)' }); tl.key(c.barT, 760, { transform: 'translateY(-100%)' }, 'ease-in');
    tl.key(c.barB, 300, { transform: 'translateY(0%)' }); tl.key(c.barB, 760, { transform: 'translateY(100%)' }, 'ease-in');
    tl.key(c.root, 350, { opacity: 0 }); tl.key(c.root, 820, { opacity: 1 }, 'ease-out');
    [[c.me, c.o.me, last.me], [c.mon, c.o.mon, last.mon]].forEach(([f, src, p]) => {
      const r = src.getBoundingClientRect();
      const m = mover(tl0, f.el, Object.assign({}, p)), go = m.go;
      m.go = (t, ch, e) => go(t * q, ch, e);
      m.go(0);
      m.go(650, { x: r.left + r.width / 2, y: r.top + r.height / 2, s: 1, sx: 1, sy: 1, r: Math.round(p.r / 360) * 360, b: 1, sat: 1, g: 0 }, 'cubic-bezier(.5,0,.2,1)');
      m.go(830);
      m.go(980, { o: 0 });
    });
    tl.key(c.me.glow, 0, { opacity: getComputedStyle(c.me.glow).opacity }); tl.key(c.me.glow, 400, { opacity: 0 });
    return 1000 * q;
  }

  function play(kind, o) {
    const stage = makeStage(kind);
    document.body.appendChild(stage);
    const q = s => stage.querySelector(s);
    const [barT, barB] = stage.querySelectorAll('.cine-bars i');
    const vw = window.innerWidth, vh = window.innerHeight;
    const FS = Math.max(72, Math.min(170, Math.min(vw, vh) * 0.2));
    const c = {
      o, stage, R: rng(kind === 'ultra' ? 97 : 7), vw, vh, cx: vw / 2, cy: vh * 0.5, FS, D: Math.min(vw * 0.27, FS * 1.6),
      root: o.root, dmg: o.dmg, name: o.name, extra: o.extra || {}, reduced: reduced(), combo: kind !== 'finisher' && kind !== 'ultra',
      bg: q('.cine-bg'), tint: q('.cine-tint'), cam: q('.cine-cam'), shakeEl: q('.cine-shake'), lines: q('.cine-lines'), vlines: q('.cine-vlines'),
      back: q('.cine-back'), fx: q('.cine-fx'), hud: q('.cine-hud'), flashEl: q('.cine-flash'), skipEl: q('.cine-skip'), barT, barB,
      onHidden: () => { try { o.onHidden && o.onHidden(); } catch (e) { /* ignore */ } },
    };
    const fighters = q('.cine-fighters');
    c.me = fighter(fighters, o.me, 'me');
    c.mon = fighter(fighters, o.mon, 'mon');
    c.portrait = o.me.innerHTML;

    let stopped = false, skipping = false, cur = null;
    const all = [];
    const skip = () => { skipping = true; if (cur) cur.finish(); };
    const onKey = e => { if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); skip(); } };
    stage.addEventListener('click', skip);
    document.addEventListener('keydown', onKey);
    const teardown = () => { document.removeEventListener('keydown', onKey); all.forEach(t => t.cancel()); stage.remove(); };

    const done = (async () => {
      const A = timeline(stage); all.push(A); cur = A; c.tl = A;
      const last = c.reduced ? buildReduced(c, kind) : BUILD[kind](c);
      A.run(last.end);
      if (skipping) A.finish();
      await A.done;
      if (stopped) return;
      const B = timeline(stage); all.push(B); cur = B;
      B.run(buildOutro(c, B, last));
      if (skipping) B.finish();
      await B.done;
      if (stopped) return;
      teardown();
    })();
    return { done, skip, stop() { if (stopped) return; stopped = true; teardown(); } };
  }

  window.NotemonCinema = { play };
})();
