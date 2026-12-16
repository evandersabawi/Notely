// Notemon cut-scenes: the Finisher, the Ultra Energy Blast, every combo and the secret Finisher combos play as
// short anime-style sequences.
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
//   const scene = NotemonCinema.play('finisher' | 'ultra' | 'volt' | <combo id> | 'ult', { root, me, mon, dmg, name, extra, onHidden });
//   ('ult' is a monster's ultimate: extra.mi picks the monster, extra.guarded shows your shield, dmg is what you lose.)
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
  function makeStage(kind, o) {
    const st = document.createElement('div');
    st.className = `cine cine-${kind}` + (kind === 'ult' ? ` cine-ult-${o.extra && o.extra.mi || 0}` : '');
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
  // The sprite's markup without the bonus aura (the cut-scene has its own glow).
  function bodyOf(src) { const k = src.cloneNode(true); k.querySelectorAll('.buff-aura').forEach(e => e.remove()); return k.innerHTML; }
  function fighter(layer, src, who) {
    const r = src.getBoundingClientRect();
    const w = r.width || 84, h = r.height || 84;
    const f = document.createElement('div');
    f.className = 'cine-f ' + who + ([...src.classList].find(k => /^mon-\d+$/.test(k)) ? ' mon ' + [...src.classList].find(k => /^mon-\d+$/.test(k)) : '');
    f.style.cssText = `width:${w}px;height:${h}px;margin:${-h / 2}px 0 0 ${-w / 2}px`;
    f.innerHTML = `<span class="cine-glow"></span>${who === 'me' ? '<span class="cine-aura"><i></i><i></i></span><span class="cine-comet"></span>' : ''}<div class="cine-body">${bodyOf(src)}</div>`;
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
  // Your crits make every impact bigger with an extra gold shockwave; double damage lands each impact twice.
  function impact(c, t, at, deg, k = 1, color = 'gold', echo = false) {
    const bo = (!echo && c.boost) || {};
    if (bo.doubled && !c.noEcho) impact(c, t + 170, { x: at.x + c.FS * 0.2, y: at.y - c.FS * 0.14 }, deg, k * 0.95, 'gold', true);
    if (bo.crit) {
      k *= 1.4;
      const w = put(c.fx, 'cine-ring gold', at.x, at.y, c.FS * 1.2, c.FS * 1.2);
      c.tl.key(w, t + 39, { opacity: 0, transform: 'scale(.4)' });
      c.tl.key(w, t + 40, { opacity: 1, transform: 'scale(.4)' });
      c.tl.key(w, t + 460, { opacity: 0, transform: 'scale(3.6)' }, 'cubic-bezier(.1,.7,.3,1)');
    }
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
  // With `fade` (ms), the number drifts up and fades after that long (for bursts of many small hits).
  function damage(c, t, at, text, kind = '', fade = 0) {
    const { tl, FS } = c, big = kind === 'big', k = big ? 0.78 : kind === 'small' || kind === 'hurt' ? 0.42 : 0.6;
    // Keep clear of the hit counter (top right): on smaller screens the number used to land right on top of it.
    if (c.counterEl) {
      const b = c.counterEl.firstChild, was = b.textContent;
      b.textContent = '88'; // measure it at its widest (two digits), not as the 0 it starts at
      const r = c.counterEl.getBoundingClientRect(), fs = FS * k, w = text.length * fs * 0.72, h = fs * 1.15, pad = FS * 0.12;
      b.textContent = was;
      if (at.x + w / 2 > r.left - pad && at.x - w / 2 < r.right + pad && at.y + h / 2 > r.top - pad && at.y - h / 2 < r.bottom + pad) {
        const x = r.left - pad - w / 2; // slide it left of the counter; if there's no room, drop it below
        at = x - w / 2 > pad ? { x, y: at.y } : { x: at.x, y: r.bottom + pad + h / 2 };
      }
    }
    const e = put(c.fx, 'cine-dmg ' + kind, at.x, at.y, FS * 3, FS * (big ? 1 : 0.8));
    e.style.fontSize = FS * k + 'px';
    e.textContent = text;
    tl.key(e, t - 1, { opacity: 0, transform: 'scale(.3)' });
    tl.key(e, t + 150, { opacity: 1, transform: 'scale(1.35)' }, 'cubic-bezier(.2,.9,.3,1.3)');
    tl.key(e, t + 280, { opacity: 1, transform: 'scale(1)' }, 'ease-out');
    if (fade) tl.key(e, t + 280 + fade, { opacity: 0, transform: `translateY(${-FS * 0.35}px) scale(.9)` }, 'ease-in');
    // A crit or double damage gets a small tag under the main number (kept separate so the number doesn't widen).
    const bo = c.boost || {};
    if (c.dmg && text === '-' + c.dmg && (bo.crit || bo.doubled) && !c.tagged) {
      c.tagged = true;
      const g = put(c.fx, 'cine-dmg tag', at.x, at.y + FS * 0.62, FS * 3, FS * 0.4);
      g.style.fontSize = FS * 0.26 + 'px';
      g.textContent = bo.crit && bo.doubled ? '★ CRITICAL ×2' : bo.crit ? '★ CRITICAL' : 'DOUBLE ×2';
      tl.key(g, t + 199, { opacity: 0, transform: 'scale(.3)' });
      tl.key(g, t + 330, { opacity: 1, transform: 'scale(1.2)' }, 'cubic-bezier(.2,.9,.3,1.3)');
      tl.key(g, t + 450, { opacity: 1, transform: 'scale(1)' }, 'ease-out');
      if (fade) tl.key(g, t + 450 + fade, { opacity: 0 }, 'ease-in');
    }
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
    c.counterEl = counter;
    c.tl.key(counter, t, { opacity: 0, transform: 'translateX(30px)' }); c.tl.key(counter, t + 100, { opacity: 1, transform: 'translateX(0px)' }, 'ease-out');
    let count = 0;
    return () => { counter.firstChild.textContent = ++count; counter.classList.remove('bump'); void counter.offsetWidth; counter.classList.add('bump'); };
  }
  // A glowing layer that pulses: keys = [[t, opacity, scale], ...]
  function pulse(tl, el, keys) { keys.forEach(([t, o, s]) => tl.key(el, t, { opacity: o, transform: `scale(${s})` }, 'ease-in-out')); }

  // The meteor landing: a light pillar, shock rings, cracks that stay until `keep`, rocks, dust and gusts.
  function groundSmash(c, TI, M, gY, keep) {
    const { tl, R, FS } = c;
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
      tl.key(k, keep, { opacity: 0.8, transform: `${flat} scaleX(1)` });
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
    return G;
  }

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

    // The barrage. With double damage it's 20 hits, faster and faster (see the end of this function).
    const dbl = !!(c.boost && c.boost.doubled);
    if (dbl) c.noEcho = true; // the scene itself shows the doubling, so impacts don't echo
    const hits = dbl ? speedHits() : [[180, 1500], [-35, 1930], [95, 2310], [5, 2640], [-145, 2930], [40, 3180], [-100, 3400], [150, 3600], [-15, 3790]];
    const bump = hitCounter(c, 1450);
    finisherBarrage(c, { me, mon, M, hits, bump });
    if (dbl) return finisherDouble(c, { me, mon, M, P, sP, bump, TB: hits[hits.length - 1][1] });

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
    groundSmash(c, TI, M, gY, 6900);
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

  // The Finisher's barrage: you fly at the monster from every side, one hit per [deg, t] in `hits`.
  // o.color tints the streaks and impacts ('blue', or a function of the hit's index); o.zig draws each dash as a
  // zig-zag of lightning; o.each(i, t, C, P2) runs for every hit (C = where you hit it, P2 = where you end up).
  function finisherBarrage(c, { me, mon, M, hits, bump, color = '', zig = false, each }) {
    const { tl, FS } = c;
    hits.forEach(([deg, th], i) => {
      const a = deg * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a);
      const gap = i + 1 < hits.length ? hits[i + 1][1] - th : 270;
      const travel = Math.min(150, gap * 0.42);
      const C = { x: M.x + dx * FS * 0.62, y: M.y + dy * FS * 0.62 };
      const S = i === 0 ? { x: me.p.x, y: me.p.y } : { x: M.x + dx * FS * 2.2, y: M.y + dy * FS * 2.2 };
      const face = dx > 0.2 ? -1 : 1, lean = face * 16;
      const col = typeof color === 'function' ? color(i) : color;
      if (i > 0) { me.go(th - travel - 20, { x: S.x, y: S.y, o: 0, sx: face, sy: 1, r: lean }); me.go(th - travel, { o: 1 }); }
      else me.go(th - travel, { sx: face, sy: 1, r: lean });
      me.go(th, { x: C.x, y: C.y }, 'cubic-bezier(.55,0,1,.6)');
      const P2 = { x: C.x + dx * FS * 0.5, y: C.y + dy * FS * 0.5 };
      me.go(th + 70, { x: P2.x, y: P2.y, r: -lean }, 'cubic-bezier(.2,.8,.3,1)');
      me.go(th + 110, { o: 0 });
      if (zig) zigzag(c, th - travel, th, S, C, 0.45);
      else streak(c, th - travel, th, S, C, 1, col === 'blue' ? 'blue' : '');
      impact(c, th, C, deg, i === 0 ? 1.2 : 1, col || 'gold');
      mon.go(th);
      mon.go(th + 35, { x: M.x - dx * FS * 0.2, y: M.y - dy * FS * 0.2, b: 2.4, r: -dx * 12, sx: 1 - 0.16 * Math.abs(dx) + 0.12 * Math.abs(dy), sy: 1 - 0.16 * Math.abs(dy) + 0.12 * Math.abs(dx) }, 'ease-out');
      mon.go(th + Math.min(gap * 0.8, 220), { x: M.x, y: M.y, b: 1, r: 0, sx: 1, sy: 1 }, 'cubic-bezier(.2,.7,.3,1)');
      shake(c, th, 150, FS * 0.07);
      flash(c, th, 0.22, 0, 110);
      tl.cue(th, bump);
      if (each) each(i, th, C, P2);
    });
  }
  // A zig-zag of lightning from a to b, drawn from t0 to t1 (a lightning-quick dash).
  function zigzag(c, t0, t1, a, b, thick = 0.45, n = 4) {
    const pts = [a], dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len;
    for (let i = 1; i < n; i++) { const k = i / n, off = (i % 2 ? 1 : -1) * c.FS * (0.12 + c.R() * 0.14); pts.push({ x: a.x + dx * k + nx * off, y: a.y + dy * k + ny * off }); }
    pts.push(b);
    const step = (t1 - t0) / n;
    pts.slice(1).forEach((pt, i) => streak(c, t0 + i * step, t0 + (i + 1) * step, pts[i], pt, thick, 'blue'));
  }
  // A bolt from the clouds down to (x, y), lit for each [t, opacity] in `on`.
  function skyBoltAt(c, x, y, w, on, alt = false, layer = c.fx) {
    const b = put(layer, 'cine-lbolt' + (alt ? ' alt' : ''), x, y / 2, w, y);
    c.tl.key(b, on[0][0] - 1, { opacity: 0 });
    on.forEach(([t, o]) => c.tl.key(b, t, { opacity: o }));
    return b;
  }
  // A forking arc along the ground from `at`: a zig-zag of short streaks.
  function groundArcAt(c, t, at, dir, len) {
    const { R, FS } = c, pts = [at], n = 4;
    for (let i = 1; i <= n; i++) pts.push({ x: at.x + dir * len * i / n, y: at.y + (R() * 2 - 1) * FS * 0.22 });
    pts.slice(1).forEach((pt, i) => streak(c, t + i * 22, t + i * 22 + 35, pts[i], pt, 0.35, 'blue'));
  }

  // 20 hits from every side, the gaps shrinking from 260 ms to 70 ms.
  function speedHits() {
    const out = []; let t = 1500;
    for (let i = 0; i < 20; i++) {
      const deg = Math.round(((i * 137.5 + 180) % 360) - 180);
      out.push([Math.abs(deg - 90) < 25 ? deg + 50 : deg, Math.round(t)]); // never straight from below (that's saved for the end)
      t += 260 - (190 * i) / 19;
    }
    return out;
  }
  // Double damage on the Finisher: after the 20-hit barrage you shoot into the sky, come down on the monster
  // like a meteor and drive it into the ground, dive into the cracks, then burst up from below and launch it.
  function finisherDouble(c, { me, mon, M, P, sP, bump, TB }) {
    const { tl, R, FS } = c;
    const gY = M.y + FS * 0.25, up = { x: M.x - FS * 0.3, y: M.y };
    // Shoot straight up and out of the top of the screen.
    const T0 = TB + 220;
    me.go(T0 - 21, { x: up.x, y: up.y, o: 0, sx: 1, sy: 1, r: 0 }); me.go(T0, { o: 1 });
    me.go(T0 + 260, { y: -FS * 2, sy: 1.3 }, 'cubic-bezier(.3,0,.8,.6)'); me.go(T0 + 261, { o: 0, sy: 1 });
    streak(c, T0, T0 + 260, up, { x: up.x, y: -FS * 2 }, 1.3);
    mon.go(T0 + 300, { r: -7 }, 'ease-out'); mon.go(T0 + 620, { r: 6 }, 'ease-in-out'); mon.go(T0 + 900, { r: 0 }, 'ease-in-out');
    // The quiet beat: speed lines drop, the camera drifts up, a glint high in the sky.
    tl.key(c.lines, T0, { opacity: 0.55 }); tl.key(c.lines, T0 + 200, { opacity: 0 });
    tl.key(c.cam, T0, { transform: 'translateY(0px) scale(1)' });
    tl.key(c.cam, T0 + 700, { transform: `translateY(${FS * 0.5}px) scale(1.1)` }, 'ease-in-out');
    tl.key(c.cam, T0 + 960, { transform: `translateY(${FS * 0.55}px) scale(1.12)` });
    const TI = T0 + 1180, air = TI - 100;
    tl.key(c.cam, TI, { transform: 'translateY(0px) scale(1)' }, 'cubic-bezier(.5,0,.5,1)');
    const glint = put(c.fx, 'cine-glint', M.x, Math.max(c.vh * 0.08, FS * 0.4), FS * 0.9, FS * 0.9);
    tl.key(glint, T0 + 350, { opacity: 0, transform: 'rotate(0deg) scale(0)' });
    tl.key(glint, T0 + 510, { opacity: 1, transform: 'rotate(45deg) scale(1)' }, 'ease-out');
    tl.key(glint, T0 + 750, { opacity: 0, transform: 'rotate(90deg) scale(.2)' }, 'ease-in');
    const sky = put(c.back, 'cine-sky', M.x, 0, FS * 5, FS * 5);
    tl.key(sky, T0 + 500, { opacity: 0, transform: 'scale(.4)' }); tl.key(sky, TI - 300, { opacity: 0.9, transform: 'scale(1)' }, 'ease-in');
    tl.key(sky, TI, { opacity: 0.6 }); tl.key(sky, TI + 480, { opacity: 0 });
    tl.key(c.vlines, TI - 520, { opacity: 0 }); tl.key(c.vlines, TI - 320, { opacity: 0.75 }); tl.key(c.vlines, TI + 40, { opacity: 0.75 }); tl.key(c.vlines, TI + 260, { opacity: 0 });

    // Slam from above: a meteor straight down onto the monster, driving it into the ground.
    me.go(TI - 420, { x: M.x, y: -FS * 1.4, o: 0, s: sP * 1.35, sx: 1, sy: 1.1, r: 0, g: 30 });
    me.go(TI - 400, { o: 1 });
    tl.key(c.me.comet, TI - 420, { opacity: 0 }); tl.key(c.me.comet, TI - 380, { opacity: 1 }); tl.key(c.me.comet, TI + 60, { opacity: 1 }); tl.key(c.me.comet, TI + 280, { opacity: 0 });
    me.go(air, { y: M.y - FS * 1.35 }, 'cubic-bezier(.6,0,1,.7)');
    negative(c, air, 70);
    impact(c, air, { x: M.x, y: M.y - FS * 0.55 }, -90, 1.7);
    tl.cue(air, bump);
    mon.go(air);
    mon.go(TI, { y: gY, b: 3, r: 0, sx: 1.5, sy: 0.5 }, 'cubic-bezier(.7,0,1,.5)');
    me.go(TI, { y: gY - FS * 0.8, sy: 0.82 }, 'cubic-bezier(.7,0,1,.5)');
    const TU = TI + 1150; // the slam from below
    groundSmash(c, TI, M, gY, TU + 600);

    // You bounce up off it, then dive head-first into the cracks.
    me.go(TI + 60, { y: gY - FS * 0.9, sy: 0.8 });
    me.go(TI + 300, { y: gY - FS * 1.9, sy: 1, r: 180, s: sP * 1.15 }, 'cubic-bezier(.2,.7,.5,1)');
    me.go(TI + 560, { y: gY + FS * 0.2, sy: 1.25, r: 180 }, 'cubic-bezier(.6,0,1,.6)');
    me.go(TI + 580, { o: 0 });
    // The monster stays squashed, then peels itself up, dazed.
    mon.go(TI + 420, { sx: 1.35, sy: 0.62, b: 1.4 }, 'ease-out');
    mon.go(TI + 820, { sx: 1, sy: 1, b: 1, y: M.y }, 'ease-in-out');
    mon.go(TU - 300, { r: 8 }, 'ease-in-out'); mon.go(TU - 120, { r: -5 }, 'ease-in-out');
    // Rumble, and light leaking up through the ground under it.
    shake(c, TU - 420, 420, t => FS * 0.02 + FS * 0.07 * t);
    const G = { x: M.x, y: gY + FS * 0.45 };
    const glow = put(c.back, 'cine-gring', G.x, G.y, FS * 2, FS * 0.5);
    tl.key(glow, TU - 420, { opacity: 0, transform: 'scale(.3)' });
    tl.key(glow, TU - 40, { opacity: 1, transform: 'scale(.9)' }, 'ease-in');
    tl.key(glow, TU + 300, { opacity: 0, transform: 'scale(1.6)' }, 'ease-out');

    // Slam from below: you erupt out of the ground and launch it into the air.
    const C = { x: M.x, y: M.y + FS * 0.62 };
    me.go(TU - 150, { x: M.x, y: G.y + FS * 0.4, o: 1, r: 360, s: sP * 1.2, sx: 1, sy: 1.25, g: 30 });
    me.go(TU, { x: C.x, y: C.y }, 'cubic-bezier(.55,0,1,.6)');
    me.go(TU + 320, { y: M.y - FS * 2.4, sy: 1.25 }, 'cubic-bezier(.3,0,.8,.6)');
    streak(c, TU - 150, TU, { x: M.x, y: G.y + FS * 0.4 }, C, 1.3);
    streak(c, TU + 30, TU + 320, C, { x: M.x, y: M.y - FS * 2.4 }, 1.6);
    impact(c, TU, C, 90, 2.3);
    tl.cue(TU, bump);
    negative(c, TU, 60);
    flash(c, TU, 0.95, 60, 380);
    shake(c, TU, 600, FS * 0.22);
    const pillar = put(c.back, 'cine-pillar', M.x, c.vh / 2, FS * 1.7, c.vh * 1.3);
    tl.key(pillar, TU - 1, { opacity: 0, transform: 'scaleX(1)' }); tl.key(pillar, TU + 20, { opacity: 1, transform: 'scaleX(1)' });
    tl.key(pillar, TU + 650, { opacity: 0, transform: 'scaleX(.12)' }, 'ease-out');
    for (let i = 0; i < 14; i++) { // rocks thrown straight up with it
      const vx = (R() * 2 - 1) * FS * 1.6, h = FS * (1.6 + R() * 2.4), sz = FS * (0.08 + R() * 0.12), spin = (R() * 2 - 1) * 540;
      const rock = put(c.fx, 'cine-rock', G.x + (R() - 0.5) * FS * 0.6, G.y - FS * 0.1, sz, sz);
      tl.key(rock, TU - 1, { opacity: 0, transform: 'translate(0px,0px) rotate(0deg)' });
      tl.key(rock, TU + 20, { opacity: 1, transform: 'translate(0px,0px) rotate(0deg)' });
      tl.key(rock, TU + 380, { opacity: 1, transform: `translate(${vx * 0.6}px,${-h}px) rotate(${spin * 0.5}deg)` }, 'cubic-bezier(.2,.8,.5,1)');
      tl.key(rock, TU + 900, { opacity: 0, transform: `translate(${vx}px,${-h + FS * 2.8}px) rotate(${spin}deg)` }, 'cubic-bezier(.5,0,.9,.6)');
    }
    // It flies up spinning, hangs, and crashes back down.
    const top = Math.max(FS * 0.7, M.y - FS * 2.1);
    mon.go(TU);
    mon.go(TU + 60, { y: M.y - FS * 0.6, b: 2.8, r: -20, sx: 0.85, sy: 1.2 }, 'ease-out');
    mon.go(TU + 520, { y: top, b: 1, r: -200, sx: 1, sy: 1 }, 'cubic-bezier(.2,.8,.4,1)');
    mon.go(TU + 700, { y: top - FS * 0.05, r: -250 }, 'ease-in-out');
    mon.go(TU + 1000, { y: M.y, r: -360, sx: 1.3, sy: 0.72 }, 'cubic-bezier(.6,0,1,.6)');
    shake(c, TU + 1000, 260, FS * 0.08);
    mon.go(TU + 1160, { sx: 1, sy: 1 }, 'ease-out');
    mon.go(TU + 1340, { r: -351 }, 'ease-in-out'); mon.go(TU + 1500, { r: -366 }, 'ease-in-out');
    damage(c, TU + 150, { x: M.x, y: M.y - FS * 1.6 }, '-' + c.dmg);
    // You flip back down to your side.
    me.go(TU + 700, { x: (M.x + P.x) / 2, y: P.y - FS * 1.8, r: 360 + 200, sy: 1, s: sP * 1.1, g: 10 }, 'cubic-bezier(.2,.7,.5,1)');
    me.go(TU + 1080, { x: P.x, y: P.y, r: 720, s: sP }, 'cubic-bezier(.5,0,.6,1)');
    me.go(TU + 1160, { sy: 0.85, sx: 1.08 }, 'ease-out');
    me.go(TU + 1320, { sy: 1, sx: 1 }, 'ease-in-out');
    return { end: TU + 1800, me: me.p, mon: mon.p };
  }

  const blink = t => [[t, 1], [t + 40, 0.15], [t + 70, 1], [t + 200, 1], [t + 230, 0.2], [t + 260, 1], [t + 380, 0]];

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

  // ---------- the Ultra Lightning Blast ----------
  // The lightning twin of the Ultra Energy Blast, unlocked when Chain Lightning overcharges you. A storm rolls in and
  // rain starts falling. You call it down on yourself: three bolts strike you and leave a crown of lightning around you.
  // You throw one bolt back up into the clouds, the world holds its breath, then bolts hammer the monster faster and
  // faster, the clouds swirl into one eye above it, and a colossal last bolt whites out the screen. The monster is left
  // charred, sparking and stunned. c.extra.bolts = the damage of each bolt (the last one is the biggest).
  function buildVolt(c) {
    const { tl, R, FS, vw, vh, cx, cy } = c;
    const sP = (FS * 1.05) / c.me.w, sM = (FS * 1.1) / c.mon.w;
    const P = { x: cx - c.D * 1.15, y: cy + FS * 0.1 }, M = { x: cx + c.D * 1.15, y: cy };
    const me = mover(tl, c.me.el, { x: c.me.x, y: c.me.y, gc: 'rgba(150,210,255,.95)' }), mon = mover(tl, c.mon.el, { x: c.mon.x, y: c.mon.y, gc: 'rgba(255,255,255,.9)' });
    intro(c, P, M, sP, sM, me, mon);
    const total = c.dmg || 0;
    const bolts = c.extra.bolts && c.extra.bolts.length ? c.extra.bolts : [Math.round(total * 0.16), Math.round(total * 0.16), Math.round(total * 0.16), Math.round(total * 0.16), total - 4 * Math.round(total * 0.16)];
    const gy = cy + FS * 0.95;
    const skyBolt = (...a) => skyBoltAt(c, ...a), groundArc = (...a) => groundArcAt(c, ...a);

    // The storm rolls in and the rain starts (600 to the end).
    storm(c, 600, 8600, [820, 900, 1150, 1700, 1760, 2300, 2900, 2960, 3150, 3240]);
    const clouds = put(c.back, 'cine-storm deep', vw / 2, vh * 0.16, vw * 1.6, vh * 0.6);
    tl.key(clouds, 2600, { opacity: 0 }); tl.key(clouds, 3400, { opacity: 1 }); tl.key(clouds, 8400, { opacity: 1 });
    tl.key(c.vlines, 700, { opacity: 0 }); tl.key(c.vlines, 1300, { opacity: 0.55 }, 'ease-out');
    tl.key(c.vlines, 5950, { opacity: 0.55 }); tl.key(c.vlines, 5960, { opacity: 0 }); tl.key(c.vlines, 7000, { opacity: 0 }); tl.key(c.vlines, 7600, { opacity: 0.35 });
    tl.key(c.lines, 720, { opacity: 0.55 }); tl.key(c.lines, 1000, { opacity: 0 });
    c.tint.style.setProperty('--tx', P.x + 'px'); c.tint.style.setProperty('--ty', P.y + 'px');
    pulse(tl, c.tint, [[700, 0, 1], [1300, 0.45, 1], [1900, 0.7, 1], [2450, 1, 1], [3500, 1, 1], [3560, 0.2, 1], [3900, 0.5, 1], [5900, 0.8, 1], [6100, 0, 1]]);

    // Calling the storm: you rise, raise your arms, and three bolts strike you (900 to 2900).
    me.go(720, { g: 0 });
    me.go(1150, { y: P.y - FS * 0.2, r: -4, g: 14 }, 'ease-out');
    banner(c, 1500, 2750, c.name, 'ultra volt');
    const aura = [[700, 0, 0.5]];
    [1300, 1900, 2450].forEach((t, i) => {
      const k = i + 1;
      skyBolt(P.x, P.y - FS * 0.35, FS * (1 + 0.25 * k), blink(t), i % 2 === 1);
      if (i === 2) negative(c, t, 60);
      flash(c, t, 0.35 + 0.15 * k, 20, 220);
      impact(c, t, { x: P.x, y: P.y - FS * 0.3 }, -90, 0.9 + 0.25 * k, 'blue');
      shake(c, t, 300, FS * (0.05 + 0.03 * k));
      crackle(c, { x: P.x, y: P.y - FS * 0.15 }, 4 + 2 * k, t + 40, 520, 0.6 + 0.08 * k);
      me.go(t, { b: 1 + 0.2 * k }); me.go(t + 40, { b: 4, sat: 0, sy: 0.92, g: 20 + 10 * k }, 'ease-out');
      me.go(t + 380, { b: 1.2 + 0.15 * k, sat: 1, sy: 1, y: P.y - FS * (0.2 + 0.05 * k) }, 'ease-out');
      aura.push([t, 0.3, 0.7 + 0.12 * k], [t + 60, 0.6, 0.9 + 0.12 * k]);
    });
    aura.push([2900, 0.55, 1.2], [3450, 0.55, 1.25], [3550, 0.3, 1.05], [3900, 0.5, 1.15], [5900, 0.55, 1.25], [6100, 0, 1]);
    pulse(tl, c.me.aura, aura);
    pulse(tl, c.me.glow, [[700, 0, 0.5], [1340, 0.6, 0.9], [2900, 0.6, 1.15], [5900, 0.6, 1.15], [6100, 0, 1]]);
    // The crown of lightning: bolts flickering all around you until the end of the barrage.
    crackle(c, { x: P.x, y: P.y - FS * 0.25 }, 10, 2500, 3400, 0.95);
    // Rain-slicked ground lights up under you, and motes of charge stream in.
    for (let i = 0; i < 22; i++) {
      const a = R() * Math.PI * 2, d = Math.max(vw, vh) * (0.4 + R() * 0.3), t = 1000 + i * 85;
      const sp = put(c.fx, 'cine-mote', P.x, P.y - FS * 0.2, FS * 0.1, FS * 0.1);
      tl.key(sp, t, { opacity: 0, transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d}px) scale(1)` });
      tl.key(sp, t + 60, { opacity: 1, transform: `translate(${Math.cos(a) * d * 0.88}px,${Math.sin(a) * d * 0.88}px) scale(1)` });
      tl.key(sp, t + 420, { opacity: 0.2, transform: 'translate(0px,0px) scale(.3)' }, 'cubic-bezier(.5,0,.9,.5)');
    }
    // The monster trembles and backs off.
    for (let t = 1300, i = 0; t < 3900; t += 90, i++) mon.go(t, { x: M.x + FS * 0.15 * (t - 1300) / 2600 + (i % 2 ? 1 : -1) * FS * 0.025, r: 5 });

    // You throw a bolt back up into the clouds (3300), the sky answers, and the world holds still for a beat.
    const TU = 3300;
    me.go(TU - 120, { sy: 0.86, sx: 1.08, r: 0 }); me.go(TU, { sy: 1.14, sx: 0.94, y: P.y - FS * 0.4, g: 46 }, 'cubic-bezier(.2,.9,.3,1)');
    const up = skyBolt(P.x, P.y - FS * 0.7, FS * 0.9, [[TU, 1], [TU + 50, 0.3], [TU + 90, 1], [TU + 240, 0]], true);
    up.style.transformOrigin = '50% 100%';
    for (let i = 0; i < 7; i++) {
      const f = put(c.back, 'cine-cloudflash', vw * (0.08 + i * 0.14), vh * (0.05 + R() * 0.12), FS * 3.4, FS * 1.6);
      const t = TU + 60 + i * 35;
      tl.key(f, t - 1, { opacity: 0 }); tl.key(f, t, { opacity: 1 }); tl.key(f, t + 120, { opacity: 0 });
    }
    flash(c, TU + 60, 0.55, 30, 200);
    negative(c, TU + 260, 70);
    tl.key(c.cam, 3300, { transform: 'translateY(0px) scale(1)' });
    tl.key(c.cam, 3880, { transform: `translateX(${-FS * 0.25}px) scale(1.06)` }, 'ease-in-out');
    me.go(3450, { sy: 1, sx: 1 }); me.go(3880, { y: P.y - FS * 0.3 }, 'ease-in-out');
    mon.go(3600, { x: M.x + FS * 0.15, r: 0 }); mon.go(3880, { x: M.x + FS * 0.12, sy: 0.94 }, 'ease-in');

    // The barrage: one bolt per hit, faster and faster (3900 to 5300).
    const count = hitCounter(c, 3850), counterEl = c.hud.lastChild;
    const times = [3900, 4300, 4640, 4920];
    const hits = bolts.slice(0, -1);
    times.forEach((t, i) => {
      const x = M.x + (i % 2 ? 1 : -1) * FS * 0.12;
      skyBolt(x, M.y - FS * 0.3, FS * (1.25 + i * 0.12), blink(t), i % 2 === 1);
      const col = put(c.back, 'cine-pillar blue', x, (M.y - FS * 0.3) / 2, FS * 1.2, M.y - FS * 0.3 + FS * 0.6);
      tl.key(col, t - 1, { opacity: 0, transform: 'scaleX(1)' }); tl.key(col, t, { opacity: 0.9, transform: 'scaleX(1)' });
      tl.key(col, t + 380, { opacity: 0, transform: 'scaleX(.2)' }, 'ease-out');
      negative(c, t, 40); flash(c, t, 0.5, 20, 180); shake(c, t, 260, FS * (0.1 + 0.02 * i));
      impact(c, t, { x, y: M.y - FS * 0.35 }, -90, 1.3 + 0.1 * i, 'blue');
      groundArc(t + 40, { x, y: gy - FS * 0.3 }, -1, FS * (1.2 + R() * 0.6));
      groundArc(t + 60, { x, y: gy - FS * 0.3 }, 1, FS * (0.9 + R() * 0.5));
      for (let k = 0, s = t; s < t + 260; s += 45, k++) mon.go(s, { b: k % 2 ? 6 : 1.6, sat: k % 2 ? 0 : 0.5, x: M.x + FS * 0.12 + (k % 2 ? 1 : -1) * FS * 0.05, y: M.y + FS * 0.04, r: (k % 3 - 1) * 7, sy: 0.9 });
      mon.go(t + 300, { b: 1.3, sat: 0.7, y: M.y, r: 0, sy: 1 });
      tl.cue(t, count);
      if (hits[i]) damage(c, t + 40, { x: M.x + (i % 2 ? 1 : -1) * FS * (0.6 + 0.08 * i), y: M.y + FS * (0.7 + 0.06 * i) }, '-' + hits[i], 'small', 420); // under it, clear of the hit counter
      me.go(t, { r: i % 2 ? -8 : 8, sy: 1.05 }); me.go(t + 150, { r: 0, sy: 1 }, 'ease-out');
    });

    // The eye of the storm opens above the monster (5200 to 5900).
    const TE = 5900;
    const EY = Math.max(vh * 0.2, M.y - FS * 2.3);
    const eye = put(c.back, 'cine-eye', M.x, EY, FS * 4.2, FS * 2.2);
    eye.innerHTML = '<i></i>';
    tl.key(eye, 5150, { opacity: 0, transform: 'scale(.2)' }); tl.key(eye, 5700, { opacity: 1, transform: 'scale(1)' }, 'cubic-bezier(.2,.8,.3,1)');
    tl.key(eye, TE, { opacity: 1, transform: 'scale(1.15)' }); tl.key(eye, TE + 300, { opacity: 0, transform: 'scale(1.5)' });
    crackle(c, { x: M.x, y: EY }, 8, 5300, 600, 1.1);
    for (let i = 0; i < 16; i++) {
      const a = R() * Math.PI * 2, d = FS * (1.6 + R()), t = 5250 + i * 35;
      const sp = put(c.fx, 'cine-mote', M.x, EY, FS * 0.1, FS * 0.1);
      tl.key(sp, t, { opacity: 0, transform: `translate(${Math.cos(a) * d * 1.6}px,${Math.sin(a) * d * 0.6}px) scale(1)` });
      tl.key(sp, t + 50, { opacity: 1, transform: `translate(${Math.cos(a) * d * 1.4}px,${Math.sin(a) * d * 0.5}px) scale(1)` });
      tl.key(sp, t + 420, { opacity: 0.2, transform: 'translate(0px,0px) scale(.3)' }, 'cubic-bezier(.5,0,.9,.5)');
    }
    tl.key(c.bg, 5200, { opacity: 1 }); tl.key(c.bg, 5850, { opacity: 0.55 }, 'ease-in'); tl.key(c.bg, 6400, { opacity: 1 });
    me.go(5300, { y: P.y - FS * 0.55, sy: 1.1, r: -6, g: 50 }, 'ease-out');
    me.go(5820, { y: P.y - FS * 0.62, sy: 1.12 });
    me.go(TE, { y: P.y - FS * 0.2, sy: 0.84, sx: 1.1, r: 8 }, 'cubic-bezier(.6,0,1,.6)'); // you bring it down
    for (let t = 5300, i = 0; t < TE; t += 70, i++) mon.go(t, { x: M.x + FS * 0.12 + (i % 2 ? 1 : -1) * FS * 0.03, b: 1.2, r: (i % 2 ? 1 : -1) * 4 });
    tl.key(c.cam, 5300, { transform: `translateX(${-FS * 0.25}px) scale(1.06)` });
    tl.key(c.cam, TE - 20, { transform: `translateX(${-FS * 0.35}px) translateY(${FS * 0.2}px) scale(.94)` }, 'ease-in');

    // The last bolt (5900): a colossal column of lightning, a whiteout and rings racing along the ground.
    const MX = M.x + FS * 0.12, colH = gy;
    const mega = put(c.back, 'cine-pillar blue', MX, colH / 2, FS * 3.2, colH + FS);
    tl.key(mega, TE - 1, { opacity: 0, transform: 'scaleX(.1)' }); tl.key(mega, TE + 60, { opacity: 1, transform: 'scaleX(1)' }, 'ease-out');
    for (let t = TE + 100, i = 0; t < TE + 900; t += 60, i++) tl.key(mega, t, { opacity: 1, transform: `scaleX(${i % 2 ? 0.9 : 1.1})` });
    tl.key(mega, TE + 1250, { opacity: 0, transform: 'scaleX(.05)' }, 'ease-in');
    skyBolt(MX, colH, FS * 3, [[TE, 1], [TE + 40, 0.3], [TE + 80, 1], [TE + 500, 1], [TE + 540, 0.3], [TE + 580, 1], [TE + 950, 0]]);
    skyBolt(MX - FS * 0.4, colH, FS * 2.2, [[TE + 30, 1], [TE + 70, 0], [TE + 260, 1], [TE + 300, 0], [TE + 620, 1], [TE + 660, 0]], true);
    skyBolt(MX + FS * 0.5, colH, FS * 1.8, [[TE + 120, 1], [TE + 160, 0], [TE + 420, 1], [TE + 460, 0]]);
    negative(c, TE, 80);
    flash(c, TE + 80, 1, 360, 650);
    tl.cue(TE, count);
    impact(c, TE, { x: MX, y: M.y - FS * 0.2 }, -90, 2.4, 'blue');
    [0, 120, 240, 360].forEach(d => {
      const ring = put(c.fx, 'cine-ring blue flat', MX, gy - FS * 0.2, FS, FS * 0.34);
      tl.key(ring, TE + d - 1, { opacity: 0, transform: 'scale(.2)' });
      tl.key(ring, TE + d, { opacity: 1, transform: 'scale(.4)' });
      tl.key(ring, TE + d + 900, { opacity: 0, transform: `scale(${(vw * 1.5) / FS})` }, 'cubic-bezier(.1,.7,.3,1)');
    });
    for (let i = 0; i < 6; i++) groundArc(TE + 60 + i * 50, { x: MX, y: gy - FS * 0.3 }, i % 2 ? 1 : -1, FS * (1.6 + R() * 1.4));
    for (let i = 0; i < 12; i++) {
      const x = MX + (R() * 2 - 1) * FS * 2.2, sz = FS * (0.08 + R() * 0.14);
      const rock = put(c.fx, 'cine-rock', x, gy - FS * 0.2, sz, sz);
      const vx = (x - MX) * 1.4, h = FS * (1.2 + R() * 1.6), spin = (R() * 2 - 1) * 400;
      tl.key(rock, TE, { opacity: 0, transform: 'translate(0px,0px) rotate(0deg)' });
      tl.key(rock, TE + 20, { opacity: 1, transform: 'translate(0px,0px) rotate(0deg)' });
      tl.key(rock, TE + 380, { opacity: 1, transform: `translate(${vx * 0.6}px,${-h}px) rotate(${spin * 0.5}deg)` }, 'cubic-bezier(.2,.8,.5,1)');
      tl.key(rock, TE + 900, { opacity: 0, transform: `translate(${vx}px,${-h + FS * 2.6}px) rotate(${spin}deg)` }, 'cubic-bezier(.5,0,.9,.6)');
    }
    shake(c, TE, 1200, FS * 0.3);
    for (let t = TE, i = 0; t < TE + 420; t += 40, i++) mon.go(t, { b: i % 2 ? 8 : 2, sat: 0, x: MX + (i % 2 ? 1 : -1) * FS * 0.06, y: M.y + FS * 0.05, r: (i % 3 - 1) * 10, sy: 0.82, sx: 1.1 });
    tl.key(c.cam, TE, { transform: `translateX(${-FS * 0.35}px) translateY(${FS * 0.2}px) scale(.94)` });
    tl.key(c.cam, TE + 120, { transform: 'translateX(0px) translateY(0px) scale(1.08)' }, 'ease-out');
    tl.key(c.cam, TE + 1300, { transform: 'translateX(0px) translateY(0px) scale(1)' }, 'ease-in-out');

    // Behind the whiteout: you landing calmly, the monster charred, sparking and seeing stars.
    const TR = TE + 600;
    mon.go(TR, { x: M.x, y: M.y, r: 0, b: 0.5, sat: 0.25, sx: 1, sy: 1 });
    mon.go(TR + 500, { r: -8 }, 'ease-in-out'); mon.go(TR + 800, { r: 7 }, 'ease-in-out'); mon.go(TR + 1100, { r: -5 }, 'ease-in-out');
    mon.go(TR + 1500, { r: 0, b: 0.75, sat: 0.6 }, 'ease-in-out');
    me.go(TR, { x: P.x, y: P.y, r: 0, sx: 1, sy: 1, b: 1, sat: 1, g: 26 });
    me.go(TR + 1200, { g: 8 });
    crackle(c, { x: M.x, y: M.y }, 7, TR + 300, 1300, 0.62);
    crackle(c, { x: P.x, y: P.y - FS * 0.1 }, 4, TR + 300, 900, 0.6);
    for (let i = 0; i < 9; i++) {
      const s = put(c.fx, 'cine-smoke', M.x + (R() * 2 - 1) * FS * 0.6, M.y + (R() * 2 - 1) * FS * 0.35, FS * (0.6 + R() * 0.5), FS * (0.6 + R() * 0.5));
      const t = TR + 250 + R() * 300;
      tl.key(s, t, { opacity: 0, transform: 'translateY(0px) scale(.4)' });
      tl.key(s, t + 260, { opacity: 0.75, transform: `translateY(${-FS * 0.2}px) scale(1)` }, 'ease-out');
      tl.key(s, t + 1200, { opacity: 0, transform: `translateY(${-FS * (0.8 + R() * 0.6)}px) scale(1.8)` }, 'ease-out');
    }
    tl.key(counterEl, TR + 250, { opacity: 1, transform: 'translateX(0px)' }); tl.key(counterEl, TR + 400, { opacity: 0, transform: 'translateX(30px)' }, 'ease-in'); // make room for the total
    damage(c, TR + 450, { x: M.x, y: M.y - FS * 1.35 }, '-' + total, 'big');
    if (c.extra.stunned) { // still standing (not caught): it's stunned
      const dz = put(c.fx, 'cine-dizzy', M.x, M.y - FS * 0.75, FS * 0.9, FS * 0.3);
      dz.innerHTML = '<i><b></b><b></b><b></b></i>';
      tl.key(dz, TR + 500, { opacity: 0 }); tl.key(dz, TR + 650, { opacity: 1 });
      const tag = put(c.fx, 'cine-tag', M.x, M.y + FS * 0.95, FS * 2.4, FS * 0.4);
      tag.textContent = 'Stunned!';
      tag.style.fontSize = Math.max(14, FS * 0.2) + 'px';
      tl.key(tag, TR + 700, { opacity: 0, transform: 'scale(.5)' }); tl.key(tag, TR + 850, { opacity: 1, transform: 'scale(1.15)' }, 'ease-out'); tl.key(tag, TR + 950, { opacity: 1, transform: 'scale(1)' });
    }
    return { end: TR + 2000, me: me.p, mon: mon.p };
  }

  // ---------- the charged Finishers ----------
  // Using the Finisher while overcharged (5 timed questions, 7 seconds each) plays one of these instead of the
  // Finisher. Both are the Finisher pushed past every limit, so they open the same way (a barrage from every side)
  // and then go somewhere the Finisher can't.

  // An afterimage of you: a see-through copy of your sprite left hanging in the air.
  function ghost(c, x, y, t0, t1, flip = 1, tint = '') {
    const w = c.FS, h = c.FS * (c.me.h / c.me.w);
    const g = put(c.fx, 'cine-ghost' + (tint ? ' ' + tint : ''), x, y, w, h);
    g.innerHTML = c.portrait;
    c.tl.key(g, t0 - 1, { opacity: 0, transform: `scaleX(${flip}) scale(1.15)` });
    c.tl.key(g, t0 + 40, { opacity: 0.85, transform: `scaleX(${flip}) scale(1)` }, 'ease-out');
    c.tl.key(g, t1, { opacity: 0.6, transform: `scaleX(${flip}) scale(1)` });
    return g;
  }
  // Hits from every side for `n` hits from t0, the gaps shrinking from `g0` to `g1` ms. Never straight from below.
  function rushHits(n, t0, g0, g1) {
    const out = []; let t = t0;
    for (let i = 0; i < n; i++) {
      const deg = Math.round(((i * 137.5 + 180) % 360) - 180);
      out.push([Math.abs(deg - 90) < 25 ? deg + 50 : deg, Math.round(t)]);
      t += g0 - ((g0 - g1) * i) / Math.max(1, n - 1);
    }
    return out;
  }
  // Motes of energy streaming in from all over the screen to `at`, n of them, one every `every` ms from t0.
  function converge(c, t0, n, at, every, cls = 'cine-mote') {
    const { tl, R, vw, vh, FS } = c;
    for (let i = 0; i < n; i++) {
      const a = R() * Math.PI * 2, d = Math.max(vw, vh) * (0.45 + R() * 0.3), t = t0 + i * every;
      const sp = put(c.fx, cls + (i % 3 ? '' : ' gold'), at.x, at.y, FS * 0.12, FS * 0.12);
      tl.key(sp, t, { opacity: 0, transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d}px) scale(1)` });
      tl.key(sp, t + 60, { opacity: 1, transform: `translate(${Math.cos(a) * d * 0.88}px,${Math.sin(a) * d * 0.88}px) scale(1)` });
      tl.key(sp, t + 470, { opacity: 0.2, transform: 'translate(0px,0px) scale(.3)' }, 'cubic-bezier(.5,0,.9,.5)');
    }
  }
  // The four energy pips appear under you and shatter, pouring the whole charge into you.
  function spendPips(c, at, t, volt) {
    const { tl, FS, R } = c;
    const pips = put(c.fx, 'cine-pips', at.x, at.y, FS * 1.2, FS * 0.12);
    pips.innerHTML = Array.from({ length: 4 }, (_, i) => `<i class="${i === 3 ? 'extra' + (volt ? ' volt' : '') : ''}"></i>`).join('');
    tl.key(pips, t, { opacity: 0, transform: 'scale(.6)' }); tl.key(pips, t + 160, { opacity: 1, transform: 'scale(1)' }, 'ease-out');
    [...pips.children].forEach((p, i) => {
      tl.key(p, t + 300 + i * 110, { transform: 'scale(1)', opacity: 1 });
      tl.key(p, t + 380 + i * 110, { transform: 'scale(1.8)', opacity: 1 }, 'ease-out');
      tl.key(p, t + 460 + i * 110, { transform: 'scale(0)', opacity: 0 }, 'ease-in');
      const x = at.x + (i - 1.5) * FS * 0.3;
      for (let k = 0; k < 4; k++) {
        const m = put(c.fx, 'cine-mote' + (i === 3 && !volt ? ' gold' : ''), x, at.y, FS * 0.1, FS * 0.1), t0 = t + 440 + i * 110;
        tl.key(m, t0, { opacity: 0, transform: 'translate(0px,0px)' });
        tl.key(m, t0 + 30, { opacity: 1, transform: `translate(${(R() * 2 - 1) * FS * 0.2}px,${-FS * 0.1}px)` });
        tl.key(m, t0 + 330, { opacity: 0, transform: `translate(${at.x - x}px,${-FS * 0.85}px) scale(.4)` }, 'cubic-bezier(.5,0,.9,.5)');
      }
    });
  }

  // The Overdrive Finisher (Second Wind's charge). The whole charge pours into you and the ground breaks under you.
  // Then a hyper-speed barrage, so fast you leave afterimages hanging around the monster, and every one of them strikes
  // at once. You uppercut it into the sky, rise above it and raise a giant ball of energy that drinks in the light
  // of the whole screen, and come down on it with the ball: the ground explodes in a dome of light. The leftover
  // energy heals you.
  function buildOverdrive(c) {
    const { tl, R, FS, vw, vh, cx, cy } = c;
    const sP = FS / c.me.w, sM = (FS * 1.1) / c.mon.w;
    const P = { x: cx - c.D, y: cy + FS * 0.05 }, M = { x: cx + c.D, y: cy };
    const me = mover(tl, c.me.el, { x: c.me.x, y: c.me.y, gc: 'rgba(255,220,120,.95)' }), mon = mover(tl, c.mon.el, { x: c.mon.x, y: c.mon.y, gc: 'rgba(255,255,255,.8)' });
    intro(c, P, M, sP, sM, me, mon);
    const gy = cy + FS * 0.95;

    // Overdrive (700 to 2450): the pips shatter into you, the ground cracks, rocks lift, and you ignite.
    c.tint.style.setProperty('--tx', P.x + 'px'); c.tint.style.setProperty('--ty', P.y + 'px');
    pulse(tl, c.tint, [[700, 0, 1], [1300, 0.5, 1], [1900, 0.8, 1], [2380, 1, 1], [2500, 0.6, 1], [4600, 0.6, 1], [5200, 0, 1]]);
    spendPips(c, { x: P.x, y: P.y + FS * 0.85 }, 700, false);
    const auraK = [[700, 0, 0.5], [1250, 0.7, 0.9]];
    for (let t = 1350, k = 1; t < 2350; t += 200, k += 0.12) auraK.push([t, 1, k + (auraK.length % 2 ? 0.1 : 0)]);
    auraK.push([2380, 1, 1.7], [2460, 1, 2.3], [2700, 0.8, 1.5], [4500, 0.8, 1.5], [4700, 0, 1]);
    pulse(tl, c.me.aura, auraK);
    pulse(tl, c.me.glow, [[700, 0, 0.6], [1300, 1, 1.2], [2380, 1, 1.7], [2500, 0.7, 1.2], [4600, 0.7, 1.2], [5000, 0, 1]]);
    me.go(720, { g: 0 });
    me.go(1250, { g: 18 }, 'ease-out');
    me.go(1500, { sy: 0.84, sx: 1.08, y: P.y + FS * 0.08, g: 26 }, 'ease-out');
    for (let t = 1600, i = 0; t < 2300; t += 70, i++) me.go(t, { x: P.x + (i % 2 ? 1 : -1) * FS * 0.02, b: i % 2 ? 1.5 : 1.1 });
    me.go(2380, { x: P.x, sy: 1.15, sx: 0.94, y: P.y - FS * 0.12, b: 2.6, g: 50 }, 'cubic-bezier(.2,.9,.3,1)');
    me.go(2600, { sy: 1, sx: 1, b: 1.2, g: 30 }, 'ease-out');
    shake(c, 1250, 1130, p => FS * (0.01 + 0.06 * p), 40);
    banner(c, 1300, 2300, c.name, 'ultra');
    converge(c, 1000, 24, { x: P.x, y: P.y - FS * 0.1 }, 50);
    for (let i = 0; i < 12; i++) { // cracks spread from under your feet and stay
      const deg = [0, 180, 12, 168, -10, 190, 25, 155, 5, 175, -20, 200][i], len = FS * (0.7 + R() * 1.3) * (i < 2 ? 1.4 : 1);
      const k = put(c.back, 'cine-crack', P.x, gy - FS * 0.05, len, Math.max(2, FS * 0.035), true), flat = `rotate(${deg}deg)`;
      tl.key(k, 1300 + i * 70, { opacity: 0, transform: `${flat} scaleX(0)` });
      tl.key(k, 1460 + i * 70, { opacity: 1, transform: `${flat} scaleX(1)` }, 'cubic-bezier(.1,.8,.3,1)');
      tl.key(k, 4400, { opacity: 0.8, transform: `${flat} scaleX(1)` }); tl.key(k, 4800, { opacity: 0, transform: `${flat} scaleX(1)` });
    }
    for (let i = 0; i < 12; i++) { // rocks float up around you, then get blown away when you ignite
      const x = P.x + (R() * 2 - 1) * FS * 2, sz = FS * (0.07 + R() * 0.12), up = FS * (0.5 + R() * 1.4), spin = (R() * 2 - 1) * 200;
      const rock = put(c.back, 'cine-rock', x, gy + R() * FS * 0.2, sz, sz), t0 = 1300 + R() * 600;
      tl.key(rock, t0, { opacity: 0, transform: 'translate(0px,0px) rotate(0deg)' });
      tl.key(rock, t0 + 150, { opacity: 1, transform: `translate(0px,${-FS * 0.1}px) rotate(${spin * 0.1}deg)` });
      tl.key(rock, 2380, { opacity: 1, transform: `translate(0px,${-up}px) rotate(${spin}deg)` }, 'ease-out');
      tl.key(rock, 2850, { opacity: 0, transform: `translate(${(x - P.x) * 3 + (x < P.x ? -vw * 0.3 : vw * 0.3)}px,${-up - FS}px) rotate(${spin * 3}deg)` }, 'cubic-bezier(.1,.7,.3,1)');
    }
    for (let i = 0; i < 8; i++) { // lightning crackles in your aura
      const a = i * 45 + R() * 20, d = FS * (0.7 + R() * 0.25);
      const bolt = put(c.fx, 'cine-bolt', P.x + Math.cos(a * Math.PI / 180) * d, P.y + Math.sin(a * Math.PI / 180) * d, FS * 0.2, FS * 0.5);
      bolt.style.transform = `rotate(${a + 90}deg)`;
      tl.key(bolt, 0, { opacity: 0 });
      for (let j = 0; j < 3; j++) { const t = 1500 + R() * 900; tl.key(bolt, t, { opacity: 0 }); tl.key(bolt, t + 10, { opacity: 1 }); tl.key(bolt, t + 70, { opacity: 0 }); }
    }
    // Ignition (2380): a negative frame and a golden shockwave.
    negative(c, 2380, 70);
    flash(c, 2380, 0.6, 30, 260);
    [0, 90, 180].forEach((d, i) => {
      const ring = put(c.fx, 'cine-ring' + (i === 1 ? ' blue' : ''), P.x, P.y, FS, FS);
      tl.key(ring, 2380 + d - 1, { opacity: 0, transform: 'scale(.3)' }); tl.key(ring, 2380 + d, { opacity: 1, transform: 'scale(.4)' });
      tl.key(ring, 2380 + d + 700, { opacity: 0, transform: `scale(${(vw * 1.4) / FS})` }, 'cubic-bezier(.1,.7,.3,1)');
    });
    shake(c, 2380, 420, FS * 0.16);
    mon.go(900); for (let t = 1300, i = 0; t < 2380; t += 90, i++) mon.go(t, { x: M.x + FS * 0.12 * (t - 1300) / 1080 + (i % 2 ? 1 : -1) * FS * 0.02, r: 5 });
    mon.go(2460, { x: M.x + FS * 0.25, r: 14, sy: 0.9 }, 'ease-out'); mon.go(2720, { x: M.x, r: 0, sy: 1 }, 'ease-in-out');
    tl.key(c.lines, 720, { opacity: 0.55 }); tl.key(c.lines, 1250, { opacity: 0.2 }); tl.key(c.lines, 2380, { opacity: 0.85 });

    // The hyper barrage (2750 to about 4550): 18 hits, faster and faster. The last eight leave afterimages behind.
    const hits = rushHits(18, 2750, 175, 55), TX = hits[hits.length - 1][1] + 330;
    const bump = hitCounter(c, 2650);
    const ghosts = [];
    finisherBarrage(c, { me, mon, M, hits, bump, color: i => (i % 2 ? 'blue' : 'gold'), each: (i, t, C, P2) => {
      if (i >= hits.length - 8) ghosts.push({ el: ghost(c, P2.x, P2.y, t + 80, TX - 90, P2.x > M.x ? -1 : 1, 'gold'), at: P2, t });
    } });
    // Every afterimage strikes at once (TX): streaks from all of them, a giant cross cut, a negative frame.
    ghosts.forEach(({ el, at }, i) => {
      tl.key(el, TX - 60, { opacity: 1, transform: 'scale(1.1)' });
      tl.key(el, TX, { opacity: 0, transform: 'scale(.6)' }, 'ease-in');
      streak(c, TX - 70, TX, at, M, 1.1, i % 2 ? 'blue' : '');
    });
    for (let i = 0; i < ghosts.length; i++) tl.cue(TX + 10 + i * 25, bump);
    tl.key(c.cam, TX - 300, { transform: 'translateY(0px) scale(1)' });
    tl.key(c.cam, TX - 30, { transform: 'translateY(0px) scale(1.08)' }, 'ease-in');
    tl.key(c.cam, TX + 200, { transform: 'translateY(0px) scale(1)' }, 'ease-out');
    negative(c, TX, 70);
    flash(c, TX, 0.75, 40, 240);
    shake(c, TX, 420, FS * 0.2);
    [-38, 38].forEach((ang, j) => {
      const cut = put(c.fx, 'cine-cut', M.x, M.y, FS * 3.2, Math.max(5, FS * 0.08));
      tl.key(cut, TX + j * 60 - 1, { opacity: 0, transform: `rotate(${ang}deg) scaleX(0)` });
      tl.key(cut, TX + j * 60 + 100, { opacity: 1, transform: `rotate(${ang}deg) scaleX(1)` }, 'ease-out');
      tl.key(cut, TX + j * 60 + 420, { opacity: 0, transform: `rotate(${ang}deg) scaleX(1.25) scaleY(.3)` });
    });
    impact(c, TX, M, 180, 2.1);
    impact(c, TX + 60, M, 0, 1.6, 'blue');
    mon.go(TX); mon.go(TX + 40, { b: 4, sat: 0, sx: 0.8, sy: 1.2, r: 0 }, 'ease-out');
    for (let t = TX + 80, i = 0; t < TX + 420; t += 50, i++) mon.go(t, { x: M.x + (i % 2 ? 1 : -1) * FS * 0.05, b: i % 2 ? 3 : 1.6, sat: i % 2 ? 0 : 0.6 });

    // The uppercut (TU): you burst up from below and launch it into the sky. The camera pulls back to see you both.
    const TU = TX + 520, hangY = M.y - FS * 0.6;
    const CU = { x: M.x, y: M.y + FS * 0.62 };
    me.go(TU - 170, { x: M.x, y: M.y + FS * 2.3, o: 0, sx: 1, sy: 1, r: 0, b: 1, g: 30 }); me.go(TU - 150, { o: 1 });
    me.go(TU, { x: CU.x, y: CU.y, sy: 1.12 }, 'cubic-bezier(.55,0,1,.6)');
    streak(c, TU - 150, TU, { x: M.x, y: M.y + FS * 2.3 }, CU);
    impact(c, TU, CU, 90, 1.6);
    tl.cue(TU, bump);
    shake(c, TU, 240, FS * 0.12); flash(c, TU, 0.4, 20, 160);
    mon.go(TU, { x: M.x, b: 1, sat: 1, sx: 1, sy: 1 });
    mon.go(TU + 60, { y: M.y - FS * 0.6, b: 2.6, r: -14, sx: 0.9, sy: 1.15 }, 'ease-out');
    mon.go(TU + 460, { y: hangY, b: 1, r: 10, sx: 1, sy: 1 }, 'cubic-bezier(.2,.8,.4,1)');
    // You keep rising and stop above it.
    const A = { x: M.x - FS * 0.05, y: hangY - FS * 1.15 };
    me.go(TU + 320, { x: A.x, y: A.y, sy: 1.15, r: 0 }, 'cubic-bezier(.2,.8,.3,1)');
    streak(c, TU + 30, TU + 280, CU, A, 1.2);
    me.go(TU + 500, { sy: 1 }, 'ease-out');
    const cam = (t, y, s, e) => tl.key(c.cam, t, { transform: `translateY(${y}px) scale(${s})` }, e);
    cam(TU, 0, 1); cam(TU + 600, FS * 1.15, 0.7, 'cubic-bezier(.3,0,.2,1)');
    tl.key(c.lines, TU + 200, { opacity: 0.85 }); tl.key(c.lines, TU + 500, { opacity: 0 });

    // The energy sphere (TB to TD): you raise it over your head and the whole screen pours into it.
    const TB = TU + 520, TD = TB + 1700;
    const B = { x: A.x, y: A.y - FS * 1.2 };
    me.go(TB, { sy: 1.12, sx: 0.95, g: 40, gc: 'rgba(160,210,255,.95)' }, 'ease-out');
    for (let t = TB + 200, i = 0; t < TD - 100; t += 80, i++) me.go(t, { x: A.x + (i % 2 ? 1 : -1) * FS * 0.015 });
    pulse(tl, c.me.glow, [[TB, 0.3, 1], [TB + 300, 1, 1.4], [TD, 1, 1.6]]);
    const ball = put(c.fx, 'cine-ball', B.x, B.y, FS * 3.2, FS * 3.2);
    ball.innerHTML = '<i></i><i></i><i></i>';
    const ballK = [[TB, 0, 0.02], [TB + 120, 1, 0.1], [TB + 600, 1, 0.5]];
    for (let t = TB + 700, i = 0; t < TD; t += 90, i++) ballK.push([t, 1, 0.5 + 0.5 * (t - TB - 700) / (TD - TB - 700) + (i % 2 ? 0.04 : -0.03)]);
    ballK.push([TD, 1, 1.05]);
    ballK.forEach(([t, o, s]) => tl.key(ball, t, { opacity: o, transform: `translateY(0px) scale(${s})` }, 'ease-in-out'));
    const rays = put(c.back, 'cine-rays', B.x, B.y, Math.max(vw, vh) * 1.8, Math.max(vw, vh) * 1.8);
    rays.innerHTML = '<i></i>';
    tl.key(rays, TB + 300, { opacity: 0, transform: 'scale(.3)' }); tl.key(rays, TB + 900, { opacity: 0.7, transform: 'scale(1)' }, 'ease-out');
    converge(c, TB + 100, 46, B, 30);
    crackle(c, B, 10, TB + 400, TD - TB - 400, 1.15);
    for (let i = 0; i < 10; i++) { // light streaming up into it from the ground
      const x = B.x + (R() * 2 - 1) * vw * 0.5, t0 = TB + 300 + i * 110;
      streak(c, t0, t0 + 260, { x, y: vh * 1.1 }, B, 0.5, i % 2 ? 'blue' : '');
    }
    shake(c, TB, TD - TB, p => FS * (0.015 + 0.05 * p), 40);
    for (let t = TB, i = 0; t < TD; t += 80, i++) mon.go(t, { y: hangY + (i % 2 ? 1 : -1) * FS * 0.03, r: (i % 2 ? 1 : -1) * 8 });

    // A frozen beat (TD), then the dive: you and the sphere come down on it like a falling star.
    negative(c, TD, 90);
    tl.key(c.lines, TD, { opacity: 0 }); tl.key(c.lines, TD + 100, { opacity: 0.9 });
    tl.key(c.vlines, TD, { opacity: 0 }); tl.key(c.vlines, TD + 100, { opacity: 0.8 });
    const TC = TD + 260, TI = TC + 200, gY = M.y + FS * 0.25;
    me.go(TD + 100, { sy: 0.9, sx: 1.05, r: 0 });
    me.go(TC, { y: hangY - FS * 1.0, sy: 1.15 }, 'cubic-bezier(.6,0,1,.7)');
    tl.key(c.me.comet, TD + 80, { opacity: 0 }); tl.key(c.me.comet, TD + 120, { opacity: 1 }); tl.key(c.me.comet, TI + 60, { opacity: 1 }); tl.key(c.me.comet, TI + 260, { opacity: 0 });
    tl.key(ball, TD + 100, { opacity: 1, transform: 'translateY(0px) scale(1.05)' });
    tl.key(ball, TC, { opacity: 1, transform: `translateY(${hangY - FS * 0.3 - B.y}px) scale(.85)` }, 'cubic-bezier(.6,0,1,.7)');
    tl.key(ball, TI, { opacity: 1, transform: `translateY(${gY - B.y}px) scale(.8)` }, 'cubic-bezier(.7,0,1,.5)');
    tl.key(ball, TI + 60, { opacity: 0, transform: `translateY(${gY - B.y}px) scale(1.6)` });
    tl.key(rays, TD + 200, { opacity: 0.7, transform: `translateY(${gY - B.y}px) scale(1)` }, 'ease-in');
    tl.key(rays, TI + 900, { opacity: 0.9, transform: `translateY(${gY - B.y}px) scale(1.2)` });
    tl.key(rays, TI + 1300, { opacity: 0, transform: `translateY(${gY - B.y}px) scale(1.3)` });
    impact(c, TC, { x: M.x, y: hangY - FS * 0.4 }, -90, 1.8, 'blue');
    tl.cue(TC, bump);
    mon.go(TC);
    mon.go(TI, { y: gY, b: 3, r: 0, sx: 1.5, sy: 0.5 }, 'cubic-bezier(.7,0,1,.5)');
    me.go(TI, { y: gY - FS * 0.85, sy: 0.82 }, 'cubic-bezier(.7,0,1,.5)');
    cam(TD, FS * 1.15, 0.7); cam(TI, 0, 1.06, 'cubic-bezier(.6,0,.9,.6)');

    // The ground explodes (TI): a dome of light, a pillar, shock rings, cracks and rocks, and the screen whites out.
    groundSmash(c, TI, M, gY, TI + 1400);
    tl.cue(TI, bump);
    const big = Math.max(vw, vh) * 2.4;
    const dome = put(c.fx, 'cine-dome', M.x, gY, big, big);
    tl.key(dome, TI - 1, { opacity: 0, transform: 'scale(0)' });
    tl.key(dome, TI + 20, { opacity: 1, transform: 'scale(.03)' });
    tl.key(dome, TI + 350, { opacity: 1, transform: 'scale(.4)' }, 'cubic-bezier(.1,.8,.3,1)');
    tl.key(dome, TI + 700, { opacity: 1, transform: 'scale(1)' }, 'ease-in');
    tl.key(dome, TI + 1200, { opacity: 0, transform: 'scale(1.05)' });
    flash(c, TI + 380, 1, 360, 650);
    [0, 140, 280].forEach(d => {
      const ring = put(c.fx, 'cine-ring blue', M.x, gY, FS, FS);
      tl.key(ring, TI + d - 1, { opacity: 0, transform: 'scale(.2)' }); tl.key(ring, TI + d, { opacity: 1, transform: 'scale(.3)' });
      tl.key(ring, TI + d + 900, { opacity: 0, transform: `scale(${(Math.max(vw, vh) * 1.6) / FS})` }, 'cubic-bezier(.1,.7,.3,1)');
    });
    shake(c, TI, 1300, FS * 0.3);
    cam(TI + 400, 0, 1.06); cam(TI + 1100, 0, 1, 'ease-in-out');

    // Behind the whiteout: you back on your side, glowing; the monster charred and dazed.
    const TR = TI + 650;
    mon.go(TR, { x: M.x, y: M.y, r: 0, b: 0.55, sat: 0.3, sx: 1, sy: 1 });
    mon.go(TR + 450, { r: -8 }, 'ease-in-out'); mon.go(TR + 750, { r: 7 }, 'ease-in-out'); mon.go(TR + 1050, { r: -4 }, 'ease-in-out');
    mon.go(TR + 1400, { r: 0, b: 0.8, sat: 0.7 }, 'ease-in-out');
    me.go(TR, { x: P.x, y: P.y, r: 0, sx: 1, sy: 1, b: 1, s: sP, g: 30, gc: 'rgba(255,220,120,.95)' });
    me.go(TR + 1300, { g: 10 });
    pulse(tl, c.me.glow, [[TR, 1, 1.4], [TR + 1500, 0.3, 1]]);
    for (let i = 0; i < 11; i++) {
      const s = put(c.fx, 'cine-smoke', M.x + (R() * 2 - 1) * FS * 0.7, M.y + (R() * 2 - 1) * FS * 0.4, FS * (0.7 + R() * 0.6), FS * (0.7 + R() * 0.6));
      const t = TR + 200 + R() * 300;
      tl.key(s, t, { opacity: 0, transform: 'translateY(0px) scale(.4)' });
      tl.key(s, t + 260, { opacity: 0.8, transform: `translateY(${-FS * 0.2}px) scale(1)` }, 'ease-out');
      tl.key(s, t + 1250, { opacity: 0, transform: `translateY(${-FS * (0.8 + R() * 0.6)}px) scale(1.9)` }, 'ease-out');
    }
    for (let i = 0; i < 24; i++) {
      const e = put(c.fx, 'cine-mote' + (i % 2 ? ' gold' : ''), R() * vw, -FS * 0.2, FS * 0.09, FS * 0.09);
      const t = TR + 100 + R() * 700, fall = vh * (0.6 + R() * 0.5), drift = (R() * 2 - 1) * FS;
      tl.key(e, t, { opacity: 0, transform: 'translate(0px,0px)' });
      tl.key(e, t + 100, { opacity: 1, transform: `translate(${drift * 0.1}px,${fall * 0.1}px)` });
      tl.key(e, t + 1300, { opacity: 0, transform: `translate(${drift}px,${fall}px)` });
    }
    const counterEl = c.counterEl;
    tl.key(counterEl, TR + 200, { opacity: 1, transform: 'translateX(0px)' }); tl.key(counterEl, TR + 350, { opacity: 0, transform: 'translateX(30px)' }, 'ease-in');
    damage(c, TR + 400, { x: M.x, y: M.y - FS * 1.3 }, '-' + c.dmg, 'big');
    if (c.extra.heal) {
      pluses(c, P, 9, TR + 650);
      damage(c, TR + 750, { x: P.x, y: P.y - FS * 1.25 }, '+' + c.extra.heal, 'heal');
    }
    return { end: TR + 2100, me: me.p, mon: mon.p };
  }

  // The Storm Finisher (Chain Lightning's charge): you become lightning. A storm rolls in and three bolts strike you,
  // the last one turning you into living lightning. You flash-step around the monster as lightning, every dash a
  // zig-zag, then strike up from below and blast it into the air. The eye of the storm opens, you rise into it and
  // every cloud pours its lightning into you, and then you come down as one colossal bolt that drives it into the
  // ground. It's left charred, sparking and stunned.
  function buildStormfin(c) {
    const { tl, R, FS, vw, vh, cx, cy } = c;
    const sP = FS / c.me.w, sM = (FS * 1.1) / c.mon.w;
    const P = { x: cx - c.D, y: cy + FS * 0.05 }, M = { x: cx + c.D, y: cy };
    const me = mover(tl, c.me.el, { x: c.me.x, y: c.me.y, gc: 'rgba(150,210,255,.95)' }), mon = mover(tl, c.mon.el, { x: c.mon.x, y: c.mon.y, gc: 'rgba(255,255,255,.9)' });
    intro(c, P, M, sP, sM, me, mon);
    const gy = cy + FS * 0.95;
    const skyBolt = (...a) => skyBoltAt(c, ...a);

    // The storm rolls in, the rain starts, and the charge pours into you (500 to 2600).
    storm(c, 500, 11000, [700, 760, 1100, 1600, 1660, 2900, 3500, 4100, 4160]);
    const clouds = put(c.back, 'cine-storm deep', vw / 2, vh * 0.14, vw * 1.6, vh * 0.6);
    tl.key(clouds, 1500, { opacity: 0 }); tl.key(clouds, 2400, { opacity: 1 });
    tl.key(c.vlines, 600, { opacity: 0 }); tl.key(c.vlines, 1200, { opacity: 0.55 }, 'ease-out');
    tl.key(c.lines, 720, { opacity: 0.55 }); tl.key(c.lines, 1000, { opacity: 0 });
    c.tint.style.setProperty('--tx', P.x + 'px'); c.tint.style.setProperty('--ty', P.y + 'px');
    pulse(tl, c.tint, [[700, 0, 1], [1200, 0.5, 1], [1800, 0.7, 1], [2300, 1, 1], [2700, 0.6, 1], [4400, 0.6, 1], [4800, 0, 1]]);
    spendPips(c, { x: P.x, y: P.y + FS * 0.85 }, 650, true);
    me.go(720, { g: 0 });
    me.go(1050, { y: P.y - FS * 0.15, r: -4, g: 14 }, 'ease-out');
    banner(c, 1250, 2350, c.name, 'ultra volt');
    const aura = [[700, 0, 0.5]];
    [1200, 1750, 2300].forEach((t, i) => {
      const k = i + 1;
      skyBolt(P.x, P.y - FS * 0.35, FS * (1 + 0.3 * k), blink(t), i % 2 === 1);
      negative(c, t, i === 2 ? 90 : 40);
      flash(c, t, 0.35 + 0.15 * k, 20, 220);
      impact(c, t, { x: P.x, y: P.y - FS * 0.3 }, -90, 0.9 + 0.3 * k, 'blue');
      shake(c, t, 300, FS * (0.05 + 0.04 * k));
      crackle(c, { x: P.x, y: P.y - FS * 0.15 }, 4 + 2 * k, t + 40, 520, 0.6 + 0.08 * k);
      me.go(t, { b: 1 + 0.2 * k }); me.go(t + 40, { b: 4, sat: 0, sy: 0.92, g: 20 + 10 * k }, 'ease-out');
      me.go(t + 380, { b: 1.2 + 0.3 * k, sat: 1 - 0.25 * k, sy: 1, y: P.y - FS * (0.15 + 0.05 * k) }, 'ease-out');
      aura.push([t, 0.3, 0.7 + 0.15 * k], [t + 60, 0.7, 0.9 + 0.15 * k]);
    });
    // The third bolt makes you lightning: you flicker blue-white, a crown of bolts all around you.
    for (let t = 2700, i = 0; t < 3100; t += 60, i++) me.go(t, { b: i % 2 ? 3.4 : 1.8, sat: i % 2 ? 0 : 0.4 });
    me.go(3120, { b: 1.5, sat: 0.6 });
    aura.push([2700, 0.8, 1.3], [3000, 0.45, 1.05], [4500, 0.45, 1.05], [4700, 0, 1]);
    pulse(tl, c.me.aura, aura);
    pulse(tl, c.me.glow, [[700, 0, 0.5], [1240, 0.6, 0.9], [2300, 1, 1.4], [4500, 1, 1.3], [4700, 0, 1]]);
    crackle(c, { x: P.x, y: P.y - FS * 0.2 }, 10, 2350, 900, 0.95);
    for (let i = 0; i < 8; i++) groundArcAt(c, 2320 + i * 25, { x: P.x, y: gy - FS * 0.3 }, i % 2 ? 1 : -1, FS * (0.8 + R() * 1.2));
    for (let t = 1200, i = 0; t < 3150; t += 90, i++) mon.go(t, { x: M.x + FS * 0.12 * (t - 1200) / 1950 + (i % 2 ? 1 : -1) * FS * 0.025, r: 5 });

    // Flash-step barrage (3200 to about 4700): you move as lightning, every dash a zig-zag, every hit a bolt.
    const hits = rushHits(16, 3200, 170, 60), bump = hitCounter(c, 3100);
    finisherBarrage(c, { me, mon, M, hits, bump, color: 'blue', zig: true, each: (i, t, C) => {
      if (i % 3 === 2) skyBolt(M.x + (R() * 2 - 1) * FS * 0.2, M.y - FS * 0.3, FS * 0.9, [[t, 1], [t + 40, 0.2], [t + 70, 1], [t + 160, 0]], i % 2 === 1);
      crackle(c, M, 2, t, 160, 0.55);
    } });
    const TL = hits[hits.length - 1][1] + 260;

    // The lightning cage (TL): bolts pin it in place from every side, then you strike up from below (TU).
    for (let i = 0; i < 6; i++) {
      const a = (i * 60 + 30) * Math.PI / 180, from = { x: M.x + Math.cos(a) * FS * 1.6, y: M.y + Math.sin(a) * FS * 1.2 };
      zigzag(c, TL + i * 30, TL + i * 30 + 90, from, M, 0.4, 3);
    }
    crackle(c, M, 10, TL, 600, 0.7);
    for (let t = TL, i = 0; t < TL + 520; t += 45, i++) mon.go(t, { b: i % 2 ? 6 : 1.6, sat: i % 2 ? 0 : 0.5, x: M.x + (i % 2 ? 1 : -1) * FS * 0.04, r: (i % 3 - 1) * 6 });
    flash(c, TL + 100, 0.35, 0, 160); negative(c, TL + 100, 40);
    const TU = TL + 560, hangY = M.y - FS * 0.6;
    const CU = { x: M.x, y: M.y + FS * 0.62 };
    me.go(TU - 170, { x: M.x, y: M.y + FS * 2.3, o: 0, sx: 1, sy: 1, r: 0, b: 1.8, sat: 0.4, g: 30 }); me.go(TU - 150, { o: 1 });
    me.go(TU, { x: CU.x, y: CU.y, sy: 1.12 }, 'cubic-bezier(.55,0,1,.6)');
    zigzag(c, TU - 150, TU, { x: M.x, y: M.y + FS * 2.3 }, CU, 0.6);
    skyBolt(M.x, M.y + FS * 0.4, FS * 1.4, blink(TU), false, c.back);
    impact(c, TU, CU, 90, 1.7, 'blue');
    tl.cue(TU, bump);
    shake(c, TU, 260, FS * 0.14); flash(c, TU, 0.5, 20, 180); negative(c, TU, 50);
    mon.go(TU, { x: M.x, b: 1, sat: 1, r: 0 });
    mon.go(TU + 60, { y: M.y - FS * 0.6, b: 4, sat: 0, r: -14, sx: 0.9, sy: 1.15 }, 'ease-out');
    mon.go(TU + 460, { y: hangY, b: 1.4, sat: 0.7, r: 10, sx: 1, sy: 1 }, 'cubic-bezier(.2,.8,.4,1)');
    me.go(TU + 240, { y: -FS * 2, sy: 1.25 }, 'cubic-bezier(.3,0,.8,.6)'); me.go(TU + 241, { o: 0, sy: 1 });
    zigzag(c, TU + 20, TU + 240, CU, { x: M.x, y: -FS * 2 }, 0.6);

    // The eye of the storm (TE to TD): it opens over the monster, you appear in it, and every cloud pours its
    // lightning into you. The monster hangs in the air, paralysed and flickering.
    const TE = TU + 450, TD = TE + 1600;
    const EY = hangY - FS * 1.55, E = { x: M.x, y: EY };
    const cam = (t, x, y, s, e) => tl.key(c.cam, t, { transform: `translateX(${x}px) translateY(${y}px) scale(${s})` }, e);
    cam(TU, 0, 0, 1); cam(TE + 500, -FS * 0.2, FS * 0.95, 0.78, 'cubic-bezier(.3,0,.2,1)');
    const eye = put(c.back, 'cine-eye', E.x, E.y, FS * 5, FS * 2.6);
    eye.innerHTML = '<i></i>';
    tl.key(eye, TE - 100, { opacity: 0, transform: 'scale(.2)' }); tl.key(eye, TE + 450, { opacity: 1, transform: 'scale(1)' }, 'cubic-bezier(.2,.8,.3,1)');
    tl.key(eye, TD, { opacity: 1, transform: 'scale(1.2)' }); tl.key(eye, TD + 300, { opacity: 0, transform: 'scale(1.6)' });
    me.go(TE + 250, { x: E.x, y: E.y, o: 0, s: sP * 1.1, r: 0, sy: 1, sx: 1, b: 1.8, sat: 0.6, g: 50 });
    me.go(TE + 450, { o: 1 }, 'ease-out');
    skyBolt(E.x, E.y + FS * 0.2, FS * 1.2, blink(TE + 250));
    flash(c, TE + 250, 0.4, 20, 200);
    const pts = [0.06, 0.94, 0.22, 0.78, 0.38, 0.62];
    pts.forEach((fx, i) => { // bolts from all over the sky arc into you, faster and faster
      const t = TE + 500 + i * (190 - i * 18), from = { x: vw * fx, y: vh * (0.02 + R() * 0.08) };
      zigzag(c, t, t + 120, from, E, 0.55, 5);
      flash(c, t + 120, 0.2, 0, 120);
      const cf = put(c.back, 'cine-cloudflash', from.x, from.y, FS * 3, FS * 1.4);
      tl.key(cf, t - 1, { opacity: 0 }); tl.key(cf, t, { opacity: 1 }); tl.key(cf, t + 140, { opacity: 0 });
    });
    crackle(c, E, 12, TE + 500, TD - TE - 500, 0.85);
    pulse(tl, c.me.aura, [[TE + 400, 0, 0.9], [TE + 600, 0.7, 1.1], [TD, 0.9, 1.35], [TD + 260, 0, 1]]);
    pulse(tl, c.me.glow, [[TE + 400, 0.4, 1], [TD, 1, 1.6], [TD + 600, 0.5, 1.1], [TD + 2600, 0, 1]]);
    for (let t = TE + 500, i = 0; t < TD; t += 70, i++) me.go(t, { b: i % 2 ? 2.4 : 1.6, y: E.y + (i % 2 ? 1 : -1) * FS * 0.015 });
    for (let t = TU + 500, i = 0; t < TD; t += 70, i++) mon.go(t, { y: hangY + (i % 2 ? 1 : -1) * FS * 0.025, b: i % 3 === 0 ? 4 : 1.4, sat: i % 3 === 0 ? 0 : 0.7, r: (i % 2 ? 1 : -1) * 6 });
    crackle(c, { x: M.x, y: hangY }, 8, TE, TD - TE, 0.6);
    shake(c, TE + 400, TD - TE - 400, p => FS * (0.01 + 0.05 * p), 40);

    // The colossal bolt (TD to TI): you come down as lightning and drive it into the ground.
    negative(c, TD, 90);
    tl.key(c.vlines, TD, { opacity: 0.55 }); tl.key(c.vlines, TD + 60, { opacity: 0.95 });
    tl.key(c.lines, TD, { opacity: 0 }); tl.key(c.lines, TD + 80, { opacity: 0.8 }); tl.key(c.lines, TD + 900, { opacity: 0 });
    const TI = TD + 260, gY = M.y + FS * 0.25;
    tl.key(c.me.comet, TD, { opacity: 0 }); tl.key(c.me.comet, TD + 40, { opacity: 1 }); tl.key(c.me.comet, TI + 60, { opacity: 1 }); tl.key(c.me.comet, TI + 260, { opacity: 0 });
    me.go(TD + 40, { sy: 1.2, sx: 0.9, b: 4, sat: 0 });
    me.go(TI - 90, { y: hangY - FS * 0.85 }, 'cubic-bezier(.6,0,1,.7)');
    me.go(TI, { y: gY - FS * 0.8, sy: 0.82 }, 'cubic-bezier(.7,0,1,.5)');
    mon.go(TI - 90, { y: hangY, b: 6, sat: 0 });
    mon.go(TI, { y: gY, b: 3, sat: 0.3, r: 0, sx: 1.5, sy: 0.5 }, 'cubic-bezier(.7,0,1,.5)');
    impact(c, TI - 90, { x: M.x, y: hangY - FS * 0.4 }, -90, 1.8, 'blue');
    tl.cue(TI - 90, bump);
    cam(TD, -FS * 0.2, FS * 0.95, 0.78); cam(TI, 0, 0, 1.08, 'cubic-bezier(.6,0,.9,.6)');
    const colH = gY + FS * 0.4;
    const mega = put(c.back, 'cine-pillar blue', M.x, colH / 2, FS * 3.6, colH + FS);
    tl.key(mega, TD - 1, { opacity: 0, transform: 'scaleX(.05)' }); tl.key(mega, TD + 120, { opacity: 0.6, transform: 'scaleX(.3)' }, 'ease-in');
    tl.key(mega, TI + 40, { opacity: 1, transform: 'scaleX(1)' }, 'ease-out');
    for (let t = TI + 100, i = 0; t < TI + 1000; t += 60, i++) tl.key(mega, t, { opacity: 1, transform: `scaleX(${i % 2 ? 0.88 : 1.12})` });
    tl.key(mega, TI + 1400, { opacity: 0, transform: 'scaleX(.05)' }, 'ease-in');
    skyBolt(M.x, colH, FS * 3.4, [[TD + 60, 1], [TD + 100, 0.3], [TI, 1], [TI + 40, 0.3], [TI + 80, 1], [TI + 520, 1], [TI + 560, 0.3], [TI + 600, 1], [TI + 1000, 0]]);
    skyBolt(M.x - FS * 0.6, colH, FS * 2.4, [[TI + 30, 1], [TI + 70, 0], [TI + 260, 1], [TI + 300, 0], [TI + 640, 1], [TI + 680, 0]], true);
    skyBolt(M.x + FS * 0.7, colH, FS * 2.1, [[TI + 120, 1], [TI + 160, 0], [TI + 420, 1], [TI + 460, 0], [TI + 760, 1], [TI + 800, 0]]);

    // Ground impact (TI): a whiteout, rings racing out, lightning running along the ground, rocks flying.
    groundSlam(c, TI, { x: M.x, y: gY + FS * 0.45 }, 'blue');
    tl.cue(TI, bump);
    negative(c, TI, 80);
    flash(c, TI + 120, 1, 380, 650);
    impact(c, TI, { x: M.x, y: gY - FS * 0.2 }, -90, 2.6, 'blue');
    [0, 110, 220, 330, 440].forEach(d => {
      const ring = put(c.fx, 'cine-ring blue flat', M.x, gy - FS * 0.2, FS, FS * 0.34);
      tl.key(ring, TI + d - 1, { opacity: 0, transform: 'scale(.2)' }); tl.key(ring, TI + d, { opacity: 1, transform: 'scale(.4)' });
      tl.key(ring, TI + d + 900, { opacity: 0, transform: `scale(${(vw * 1.6) / FS})` }, 'cubic-bezier(.1,.7,.3,1)');
    });
    for (let i = 0; i < 10; i++) groundArcAt(c, TI + 40 + i * 45, { x: M.x, y: gy - FS * 0.3 }, i % 2 ? 1 : -1, FS * (1.8 + R() * 1.8));
    shake(c, TI, 1400, FS * 0.32);
    cam(TI + 140, 0, 0, 1.1, 'ease-out'); cam(TI + 1300, 0, 0, 1, 'ease-in-out');

    // Behind the whiteout: you landing calmly, still crackling; the monster charred, sparking and seeing stars.
    const TR = TI + 620;
    mon.go(TR, { x: M.x, y: M.y, r: 0, b: 0.5, sat: 0.25, sx: 1, sy: 1 });
    mon.go(TR + 500, { r: -8 }, 'ease-in-out'); mon.go(TR + 800, { r: 7 }, 'ease-in-out'); mon.go(TR + 1100, { r: -5 }, 'ease-in-out');
    mon.go(TR + 1500, { r: 0, b: 0.75, sat: 0.6 }, 'ease-in-out');
    me.go(TR, { x: P.x, y: P.y, r: 0, sx: 1, sy: 1, s: sP, b: 1.1, sat: 1, g: 26 });
    me.go(TR + 1300, { g: 8, b: 1 });
    crackle(c, M, 8, TR + 250, 1400, 0.62);
    crackle(c, { x: P.x, y: P.y - FS * 0.1 }, 5, TR + 250, 1000, 0.6);
    for (let i = 0; i < 10; i++) {
      const s = put(c.fx, 'cine-smoke', M.x + (R() * 2 - 1) * FS * 0.6, M.y + (R() * 2 - 1) * FS * 0.35, FS * (0.6 + R() * 0.5), FS * (0.6 + R() * 0.5));
      const t = TR + 200 + R() * 300;
      tl.key(s, t, { opacity: 0, transform: 'translateY(0px) scale(.4)' });
      tl.key(s, t + 260, { opacity: 0.75, transform: `translateY(${-FS * 0.2}px) scale(1)` }, 'ease-out');
      tl.key(s, t + 1200, { opacity: 0, transform: `translateY(${-FS * (0.8 + R() * 0.6)}px) scale(1.8)` }, 'ease-out');
    }
    const counterEl = c.counterEl;
    tl.key(counterEl, TR + 200, { opacity: 1, transform: 'translateX(0px)' }); tl.key(counterEl, TR + 350, { opacity: 0, transform: 'translateX(30px)' }, 'ease-in');
    damage(c, TR + 400, { x: M.x, y: M.y - FS * 1.35 }, '-' + c.dmg, 'big');
    if (c.extra.stunned) {
      const dz = put(c.fx, 'cine-dizzy', M.x, M.y - FS * 0.75, FS * 0.9, FS * 0.3);
      dz.innerHTML = '<i><b></b><b></b><b></b></i>';
      tl.key(dz, TR + 450, { opacity: 0 }); tl.key(dz, TR + 600, { opacity: 1 });
      const tag = put(c.fx, 'cine-tag', M.x, M.y + FS * 0.95, FS * 2.4, FS * 0.4);
      tag.textContent = 'Stunned!';
      tag.style.fontSize = Math.max(14, FS * 0.2) + 'px';
      tl.key(tag, TR + 650, { opacity: 0, transform: 'scale(.5)' }); tl.key(tag, TR + 800, { opacity: 1, transform: 'scale(1.15)' }, 'ease-out'); tl.key(tag, TR + 900, { opacity: 1, transform: 'scale(1)' });
    }
    return { end: TR + 2100, me: me.p, mon: mon.p };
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
    // Secret combos get the big cut-in with your portrait, on a purple strip.
    if (c.extra.secret) banner(c, 380, 1150, c.name, 'secret');
    else banner(c, 380, 1000, c.name);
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

  // ---------- secret Finisher combos ----------
  // Each ends with a piece of the Finisher's own scene (the meteor dive, the ground slam), set up by the two moves before it.

  // The Finisher's landing: a white flash, a pillar of light, rings racing out along the ground, cracks, flying rocks.
  function groundSlam(c, TI, G, color = '') {
    const { tl, R, FS } = c;
    flash(c, TI, 1, 70, 380);
    shake(c, TI, 560, FS * 0.22);
    const pillar = put(c.back, 'cine-pillar' + (color ? ' ' + color : ''), G.x, c.vh / 2, FS * 1.4, c.vh * 1.3);
    tl.key(pillar, TI - 1, { opacity: 0, transform: 'scaleX(1)' }); tl.key(pillar, TI + 20, { opacity: 1, transform: 'scaleX(1)' });
    tl.key(pillar, TI + 520, { opacity: 0, transform: 'scaleX(.12)' }, 'ease-out');
    [0, 110].forEach((d, i) => {
      const g = put(c.back, 'cine-gring', G.x, G.y, FS * 2, FS * 0.5);
      tl.key(g, TI + d - 1, { opacity: 0, transform: 'scale(.2)' }); tl.key(g, TI + d, { opacity: 1, transform: 'scale(.25)' });
      tl.key(g, TI + d + 650, { opacity: 0, transform: `scale(${(c.vw * (1.7 - i * 0.4)) / (FS * 2)})` }, 'cubic-bezier(.1,.7,.3,1)');
    });
    [0, 12, -9, 180, 168, 192, 26, 154].forEach((deg, i) => {
      const len = FS * (0.9 + R() * 1.2) * (Math.abs(Math.sin(deg * Math.PI / 180)) > 0.3 ? 0.6 : 1);
      const k = put(c.back, 'cine-crack', G.x, G.y, len, Math.max(2, FS * 0.035), true), flat = `rotate(${deg}deg)`;
      tl.key(k, TI + 10 + i * 6, { opacity: 0, transform: `${flat} scaleX(0)` });
      tl.key(k, TI + 180 + i * 6, { opacity: 1, transform: `${flat} scaleX(1)` }, 'cubic-bezier(.1,.8,.3,1)');
    });
    for (let i = 0; i < 10; i++) {
      const vx = (R() * 2 - 1) * FS * 2.6, h = FS * (0.8 + R() * 1.8), sz = FS * (0.07 + R() * 0.11), spin = (R() * 2 - 1) * 540;
      const rock = put(c.fx, 'cine-rock', G.x + (R() - 0.5) * FS * 0.5, G.y - FS * 0.1, sz, sz);
      tl.key(rock, TI - 1, { opacity: 0, transform: 'translate(0px,0px) rotate(0deg)' });
      tl.key(rock, TI + 20, { opacity: 1, transform: 'translate(0px,0px) rotate(0deg)' });
      tl.key(rock, TI + 300, { opacity: 1, transform: `translate(${vx * 0.55}px,${-h}px) rotate(${spin * 0.5}deg)` }, 'cubic-bezier(.2,.8,.5,1)');
      tl.key(rock, TI + 760, { opacity: 0, transform: `translate(${vx}px,${-h + FS * 2.4}px) rotate(${spin}deg)` }, 'cubic-bezier(.5,0,.9,.6)');
    }
  }
  // Storm clouds rolling in over the top of the screen, with flickers of lightning inside them.
  function storm(c, t0, t1, flickers) {
    const { tl, R } = c;
    const st = put(c.back, 'cine-storm', c.vw / 2, c.vh * 0.2, c.vw * 1.5, c.vh * 0.75);
    tl.key(st, t0, { opacity: 0 }); tl.key(st, t0 + 350, { opacity: 1 }); tl.key(st, t1, { opacity: 1 });
    flickers.forEach(t => {
      const f = put(c.back, 'cine-cloudflash', c.vw * (0.2 + R() * 0.6), c.vh * (0.06 + R() * 0.1), c.FS * 3, c.FS * 1.4);
      tl.key(f, t - 1, { opacity: 0 }); tl.key(f, t, { opacity: 1 }); tl.key(f, t + 60, { opacity: 0 });
    });
  }

  // Thunder Meteor (Blast, Strike, Finisher): your Blast flies up and stirs a storm, your Strike uppercuts the
  // monster into the air, and you come back down out of the clouds riding a lightning bolt, slamming it into the ground.
  // It's left stunned, sparking.
  function buildMeteor(c) {
    const { tl, R, FS, P, M, me, mon, sP } = comboSetup(c);
    const sky = -FS * 1.6, hangY = M.y - FS * 1.05, gY = M.y + FS * 0.25;
    // Blast: thrown straight up into the sky.
    me.go(470, { sy: 0.86, sx: 1.08, g: 0 }); me.go(600, { sy: 1.1, sx: 0.95, g: 18, gc: 'rgba(120,190,255,.95)' }, 'ease-out');
    const orb = put(c.fx, 'cine-orb', P.x, P.y - FS * 0.6, FS * 0.5, FS * 0.5);
    tl.key(orb, 470, { opacity: 0, transform: xf(0, 0, 0.2) }); tl.key(orb, 600, { opacity: 1, transform: xf(0, 0, 1) }, 'ease-out');
    tl.key(orb, 820, { opacity: 1, transform: xf(0, -c.vh * 0.75, 0.7) }, 'ease-in');
    tl.key(orb, 840, { opacity: 0, transform: xf(0, -c.vh * 0.8, 0.5) });
    storm(c, 700, 3000, [900, 990, 1060, 1700, 1780]);
    // Strike: a dash in low, then the uppercut.
    const C = { x: M.x - FS * 0.1, y: M.y + FS * 0.6 }, tu = 1130;
    me.go(900, { sy: 1, sx: 1, r: 14, y: P.y + FS * 0.05 });
    me.go(tu, { x: C.x, y: C.y }, 'cubic-bezier(.55,0,1,.6)');
    streak(c, 960, tu, P, C);
    me.go(tu + 260, { x: M.x - FS * 0.3, y: sky, r: -8, sy: 1.2 }, 'cubic-bezier(.3,0,.8,.6)');
    me.go(tu + 261, { o: 0, sy: 1 });
    streak(c, tu + 30, tu + 260, C, { x: M.x - FS * 0.3, y: sky }, 1.2);
    impact(c, tu, C, 90, 1.3);
    shake(c, tu, 200, FS * 0.09); flash(c, tu, 0.3, 10, 150);
    mon.go(tu); mon.go(tu + 60, { y: M.y - FS * 0.6, b: 2.6, r: -14, sx: 0.9, sy: 1.15 }, 'ease-out');
    mon.go(tu + 420, { y: hangY, b: 1, r: 10, sx: 1, sy: 1 }, 'cubic-bezier(.2,.8,.4,1)');
    mon.go(2080, { y: hangY - FS * 0.05, r: -6 }, 'ease-in-out');
    // The beat in the clouds, then the dive.
    tl.key(c.lines, 1450, { opacity: 0.55 }); tl.key(c.lines, 1600, { opacity: 0 });
    tl.key(c.vlines, 1700, { opacity: 0 }); tl.key(c.vlines, 1850, { opacity: 0.8 }); tl.key(c.vlines, 2250, { opacity: 0.8 }); tl.key(c.vlines, 2450, { opacity: 0 });
    const air = 2100, TI = 2220, gl = put(c.fx, 'cine-glint', M.x, Math.max(c.vh * 0.08, FS * 0.4), FS * 0.8, FS * 0.8);
    tl.key(gl, 1600, { opacity: 0, transform: 'rotate(0deg) scale(0)' }); tl.key(gl, 1740, { opacity: 1, transform: 'rotate(45deg) scale(1)' }, 'ease-out');
    tl.key(gl, 1900, { opacity: 0, transform: 'rotate(90deg) scale(.2)' }, 'ease-in');
    me.go(1880, { x: M.x, y: sky, o: 0, s: sP * 1.3, sx: 1, sy: 1.1, r: 0, g: 30, gc: 'rgba(160,210,255,1)' });
    me.go(1900, { o: 1 });
    tl.key(c.me.comet, 1880, { opacity: 0 }); tl.key(c.me.comet, 1920, { opacity: 1 }); tl.key(c.me.comet, TI + 60, { opacity: 1 }); tl.key(c.me.comet, TI + 260, { opacity: 0 });
    me.go(air, { y: hangY - FS * 0.85 }, 'cubic-bezier(.6,0,1,.7)');
    // The bolt comes down with you.
    const boltH = gY;
    ['', ' alt'].forEach((alt, j) => {
      const b = put(c.fx, 'cine-lbolt' + alt, M.x, boltH / 2, FS * 1.6, boltH);
      const on = j ? [[air + 40, 1], [air + 80, 0], [TI + 40, 1], [TI + 90, 0], [TI + 300, 1], [TI + 340, 0]] : [[air, 1], [air + 40, 0.2], [TI, 1], [TI + 260, 1], [TI + 290, 0.2], [TI + 330, 1], [TI + 560, 0]];
      tl.key(b, air - 1, { opacity: 0 });
      on.forEach(([t, o]) => tl.key(b, t, { opacity: o }));
    });
    negative(c, air, 60);
    impact(c, air, { x: M.x, y: hangY - FS * 0.5 }, -90, 1.5, 'blue');
    mon.go(air); mon.go(TI, { y: gY, b: 3, r: 0, sx: 1.45, sy: 0.55 }, 'cubic-bezier(.7,0,1,.5)');
    me.go(TI, { y: gY - FS * 0.85, sy: 0.82 }, 'cubic-bezier(.7,0,1,.5)');
    groundSlam(c, TI, { x: M.x, y: gY + FS * 0.45 }, 'blue');
    impact(c, TI, { x: M.x, y: gY - FS * 0.3 }, -90, 2, 'blue');
    if (c.dmg) damage(c, TI + 120, { x: M.x, y: gY - FS * 1.6 }, '-' + c.dmg);
    // Up again, sparking and dizzy; you flip home.
    for (let t = TI + 380, i = 0; t < TI + 900; t += 50, i++) mon.go(t, { y: M.y, sx: 1, sy: 1, b: i % 2 ? 4 : 1.5, sat: i % 2 ? 0 : 0.6, x: M.x + (i % 2 ? 1 : -1) * FS * 0.04 });
    mon.go(TI + 950, { b: 1, sat: 1, x: M.x });
    for (let i = 0; i < 5; i++) {
      const a = i * 72 + R() * 30, d = FS * 0.6;
      const b = put(c.fx, 'cine-bolt', M.x + Math.cos(a * Math.PI / 180) * d, M.y + Math.sin(a * Math.PI / 180) * d, FS * 0.18, FS * 0.45);
      b.style.transform = `rotate(${a + 90}deg)`;
      tl.key(b, 0, { opacity: 0 });
      for (let j = 0; j < 3; j++) { const t = TI + 400 + R() * 500; tl.key(b, t, { opacity: 0 }); tl.key(b, t + 10, { opacity: 1 }); tl.key(b, t + 60, { opacity: 0 }); }
    }
    const dz = put(c.fx, 'cine-dizzy', M.x, M.y - FS * 0.72, FS * 0.9, FS * 0.3);
    dz.innerHTML = '<i><b></b><b></b><b></b></i>';
    tl.key(dz, TI + 700, { opacity: 0 }); tl.key(dz, TI + 800, { opacity: 1 });
    mon.go(TI + 1100, { r: 8 }, 'ease-in-out'); mon.go(TI + 1280, { r: -6 }, 'ease-in-out');
    me.go(TI + 60, { y: gY - FS * 0.95, sy: 0.8 });
    me.go(TI + 340, { x: (M.x + P.x) / 2, y: gY - FS * 2, r: -200, sy: 1, s: sP * 1.05 }, 'cubic-bezier(.2,.7,.5,1)');
    me.go(TI + 700, { x: P.x, y: P.y, r: -360, s: sP }, 'cubic-bezier(.5,0,.6,1)');
    me.go(TI + 780, { sy: 0.86, sx: 1.08 }, 'ease-out'); me.go(TI + 920, { sy: 1, sx: 1, g: 8 }, 'ease-in-out');
    return { end: TI + 1300, me: me.p, mon: mon.p };
  }

  // Supernova (Blast, Guard, Finisher): you charge a Blast, close a Guard around it so the energy has nowhere to go,
  // and squeeze it down into a tiny star. Then you dive in behind it and drive it into the monster, and it goes off.
  function buildSupernova(c) {
    const { tl, R, FS, P, M, me, mon, sP } = comboSetup(c);
    const F = { x: P.x + FS * 0.9, y: P.y - FS * 0.15 };
    // Blast: a gold orb swells in your hands.
    pulse(tl, c.me.glow, [[450, 0, 0.6], [700, 1, 1.1], [1500, 1, 1.3], [1650, 0.5, 1], [2400, 0, 1]]);
    me.go(470, { g: 0 }); me.go(700, { r: -6, sy: 0.94, g: 20 }, 'ease-out');
    const orb = put(c.fx, 'cine-orb big', F.x, F.y, FS * 1.1, FS * 1.1);
    tl.key(orb, 480, { opacity: 0, transform: xf(0, 0, 0.15) }); tl.key(orb, 760, { opacity: 1, transform: xf(0, 0, 1) }, 'cubic-bezier(.2,.9,.3,1.2)');
    // Guard: a shield snaps shut around it, and both shrink, the orb fighting back.
    const sh = put(c.fx, 'cine-shield', F.x, F.y, FS * 1.5, FS * 1.5);
    tl.key(sh, 820, { opacity: 0, transform: 'scale(1.6)' }); tl.key(sh, 950, { opacity: 1, transform: 'scale(1)' }, 'cubic-bezier(.2,.9,.3,1)');
    const squeeze = [[1050, 0.85], [1130, 0.95], [1210, 0.7], [1290, 0.8], [1370, 0.5], [1440, 0.6], [1500, 0.28]];
    squeeze.forEach(([t, k], i) => {
      const j = (R() - 0.5) * FS * 0.06;
      tl.key(sh, t, { opacity: 1, transform: `scale(${k})` }, 'ease-in-out');
      tl.key(orb, t, { opacity: 1, transform: xf(j, -j, k * 0.85 + (i % 2 ? 0.08 : 0)) }, 'ease-in-out');
    });
    tl.key(sh, 1560, { opacity: 0, transform: 'scale(.15)' }); tl.key(orb, 1560, { opacity: 0, transform: xf(0, 0, 0.1) });
    for (let i = 0; i < 6; i++) {
      const a = i * 60 + R() * 30, d = FS * 0.75;
      const b = put(c.fx, 'cine-bolt', F.x + Math.cos(a * Math.PI / 180) * d, F.y + Math.sin(a * Math.PI / 180) * d, FS * 0.16, FS * 0.4);
      b.style.transform = `rotate(${a + 90}deg)`;
      tl.key(b, 0, { opacity: 0 });
      for (let j = 0; j < 3; j++) { const t = 1000 + R() * 500; tl.key(b, t, { opacity: 0 }); tl.key(b, t + 10, { opacity: 1 }); tl.key(b, t + 60, { opacity: 0 }); }
    }
    shake(c, 1000, 560, p => FS * (0.01 + 0.06 * p), 34);
    for (let t = 1000, i = 0; t < 1500; t += 40, i++) me.go(t, { x: P.x + (i % 2 ? 1 : -1) * FS * 0.025 });
    // The star is born: a negative frame and a sharp four-point glint where the orb was.
    negative(c, 1560, 60); flash(c, 1560, 0.5, 0, 160);
    const star = put(c.fx, 'cine-glint', F.x, F.y, FS * 0.9, FS * 0.9);
    tl.key(star, 1559, { opacity: 0, transform: xf(0, 0, 0, 0) });
    tl.key(star, 1620, { opacity: 1, transform: xf(0, 0, 1.4, 45) }, 'ease-out');
    tl.key(star, 1800, { opacity: 1, transform: xf(0, -FS * 0.4, 0.8, 90) }, 'ease-in-out');
    // Finisher: you spring up behind it and kick it in.
    const T = { x: M.x - FS * 0.25, y: M.y }, TK = 2020;
    me.go(1600, { x: P.x, sy: 0.82, sx: 1.08, r: 0 }, 'ease-out');
    me.go(1800, { x: F.x - FS * 0.5, y: F.y - FS * 0.9, sy: 1.05, sx: 1, r: 20, g: 30 }, 'cubic-bezier(.2,.8,.3,1)');
    tl.key(star, TK, { opacity: 1, transform: xf(T.x - F.x, T.y - F.y, 1.2, 180) }, 'cubic-bezier(.6,0,1,.6)');
    tl.key(star, TK + 20, { opacity: 0, transform: xf(T.x - F.x, T.y - F.y, 2, 200) });
    me.go(TK + 40, { x: T.x - FS * 0.75, y: T.y - FS * 0.35, r: 30 }, 'cubic-bezier(.6,0,1,.6)');
    streak(c, 1820, TK, { x: F.x, y: F.y - FS * 0.4 }, T, 1.4);
    // It goes off.
    const TE = TK, big = Math.max(c.vw, c.vh) * 1.6;
    const dome = put(c.fx, 'cine-dome', M.x, M.y, big, big);
    tl.key(dome, TE - 1, { opacity: 0, transform: 'scale(0)' }); tl.key(dome, TE, { opacity: 1, transform: 'scale(.03)' });
    tl.key(dome, TE + 260, { opacity: 1, transform: 'scale(.4)' }, 'cubic-bezier(.1,.8,.3,1)');
    tl.key(dome, TE + 700, { opacity: 0, transform: 'scale(.55)' }, 'ease-in');
    const rays = put(c.back, 'cine-rays', M.x, M.y, big, big);
    rays.innerHTML = '<i></i>';
    tl.key(rays, TE, { opacity: 0, transform: 'scale(.3)' }); tl.key(rays, TE + 160, { opacity: 0.9, transform: 'scale(1)' }, 'ease-out');
    tl.key(rays, TE + 900, { opacity: 0, transform: 'scale(1.15)' });
    [0, 120, 240].forEach((d, i) => {
      const ring = put(c.fx, 'cine-ring' + (i === 1 ? ' blue' : ''), M.x, M.y, FS, FS);
      tl.key(ring, TE + d - 1, { opacity: 0, transform: 'scale(.2)' }); tl.key(ring, TE + d, { opacity: 1, transform: 'scale(.3)' });
      tl.key(ring, TE + d + 750, { opacity: 0, transform: `scale(${big / FS * 0.6})` }, 'cubic-bezier(.1,.7,.3,1)');
    });
    negative(c, TE, 60); flash(c, TE + 60, 1, 120, 420); shake(c, TE, 800, FS * 0.22);
    impact(c, TE, T, 180, 2.2);
    for (let t = TE, i = 0; t < TE + 600; t += 50, i++) mon.go(t, { x: M.x + FS * 0.35 + (i % 2 ? 1 : -1) * FS * 0.05, r: -16 + (i % 2) * 6, b: i % 2 ? 6 : 2, sat: i % 2 ? 0 : 0.5 });
    mon.go(TE + 700, { x: M.x, r: 0, b: 0.7, sat: 0.5 }, 'cubic-bezier(.2,.7,.3,1)');
    mon.go(TE + 1100, { r: -6, b: 0.85, sat: 0.8 }, 'ease-in-out'); mon.go(TE + 1350, { r: 4, b: 1, sat: 1 }, 'ease-in-out');
    me.go(TE + 120, { x: T.x - FS * 1.2, y: T.y - FS * 1.1, r: -120 }, 'cubic-bezier(.2,.8,.4,1)');
    me.go(TE + 520, { x: P.x, y: P.y, r: -360, s: sP, g: 10 }, 'cubic-bezier(.5,0,.6,1)');
    me.go(TE + 600, { sy: 0.86, sx: 1.08 }, 'ease-out'); me.go(TE + 740, { sy: 1, sx: 1 }, 'ease-in-out');
    for (let i = 0; i < 8; i++) {
      const sm = put(c.fx, 'cine-smoke', M.x + (R() * 2 - 1) * FS * 0.6, M.y + (R() * 2 - 1) * FS * 0.35, FS * (0.6 + R() * 0.5), FS * (0.6 + R() * 0.5));
      const t = TE + 600 + R() * 200;
      tl.key(sm, t, { opacity: 0, transform: 'translateY(0px) scale(.4)' });
      tl.key(sm, t + 220, { opacity: 0.75, transform: `translateY(${-FS * 0.2}px) scale(1)` }, 'ease-out');
      tl.key(sm, t + 900, { opacity: 0, transform: `translateY(${-FS * 0.8}px) scale(1.7)` }, 'ease-out');
    }
    for (let i = 0; i < 14; i++) {
      const e = put(c.fx, 'cine-mote' + (i % 2 ? ' gold' : ''), M.x + (R() * 2 - 1) * FS * 2, M.y - FS * 1.5, FS * 0.08, FS * 0.08);
      const t = TE + 500 + R() * 400, fall = FS * (1.5 + R()), drift = (R() * 2 - 1) * FS * 0.6;
      tl.key(e, t, { opacity: 0, transform: 'translate(0px,0px)' });
      tl.key(e, t + 100, { opacity: 1, transform: `translate(${drift * 0.1}px,${fall * 0.1}px)` });
      tl.key(e, t + 1000, { opacity: 0, transform: `translate(${drift}px,${fall}px)` });
    }
    if (c.dmg) damage(c, TE + 300, { x: M.x, y: M.y - FS * 1.35 }, '-' + c.dmg);
    return { end: TE + 1450, me: me.p, mon: mon.p };
  }

  // Guardian Star (Strike, Guard, Finisher): a Strike cuts the monster, you hop back and throw your Guard into the
  // sky where it becomes a star, then ride the star down onto the monster. Its light rains back over you as healing,
  // and the Guard settles around you again.
  function buildGuardian(c) {
    const { tl, R, FS, P, M, me, mon, sP } = comboSetup(c);
    // Strike.
    const C = { x: M.x - FS * 0.62, y: M.y };
    me.go(470, { sy: 0.85, sx: 1.08 }); me.go(560, { sy: 1, sx: 1, r: 12 }); me.go(660, { x: C.x, y: C.y }, 'cubic-bezier(.55,0,1,.6)');
    streak(c, 560, 660, P, C);
    const cut = put(c.fx, 'cine-cut', M.x, M.y, FS * 2.2, Math.max(4, FS * 0.06));
    tl.key(cut, 659, { opacity: 0, transform: 'rotate(-30deg) scaleX(0)' }); tl.key(cut, 760, { opacity: 1, transform: 'rotate(-30deg) scaleX(1)' }, 'ease-out');
    tl.key(cut, 1000, { opacity: 0, transform: 'rotate(-30deg) scaleX(1.2) scaleY(.3)' });
    impact(c, 660, { x: C.x + FS * 0.3, y: C.y }, 180, 1); flinch(c, mon, M, 660, 1, 0, 0.7); shake(c, 660, 140, FS * 0.06);
    // Guard: hop back, the shield goes up and flies into the sky, where it folds into a star.
    me.go(720, { x: C.x - FS * 0.4, y: C.y - FS * 0.35, r: -14 }, 'ease-out');
    me.go(950, { x: P.x, y: P.y, r: 0 }, 'cubic-bezier(.2,.8,.3,1)');
    const Sk = { x: c.cx, y: Math.max(c.vh * 0.105 + FS * 0.55, c.cy - FS * 1.8) };
    const sh = put(c.fx, 'cine-shield', P.x, P.y, FS * 1.5, FS * 1.5);
    tl.key(sh, 950, { opacity: 0, transform: xf(0, 0, 0.5) }); tl.key(sh, 1080, { opacity: 1, transform: xf(0, 0, 1.05) }, 'ease-out');
    tl.key(sh, 1180, { opacity: 1, transform: xf(0, 0, 1) });
    tl.key(sh, 1400, { opacity: 1, transform: xf(Sk.x - P.x, Sk.y - P.y, 0.45, 180) }, 'cubic-bezier(.3,0,.3,1)');
    tl.key(sh, 1460, { opacity: 0, transform: xf(Sk.x - P.x, Sk.y - P.y, 0.1, 270) });
    me.go(1180, { sy: 0.92 }); me.go(1260, { sy: 1.06, r: -4 }); me.go(1380, { sy: 1, r: 0 });
    const star = put(c.fx, 'cine-glint', Sk.x, Sk.y, FS * 1.1, FS * 1.1);
    const sky = put(c.back, 'cine-sky', Sk.x, Sk.y, FS * 4, FS * 4);
    tl.key(star, 1420, { opacity: 0, transform: xf(0, 0, 0, 0) }); tl.key(star, 1520, { opacity: 1, transform: xf(0, 0, 1.3, 45) }, 'ease-out');
    tl.key(star, 1700, { opacity: 1, transform: xf(0, 0, 1, 90) }, 'ease-in-out');
    tl.key(sky, 1420, { opacity: 0, transform: 'scale(.4)' }); tl.key(sky, 1600, { opacity: 0.85, transform: 'scale(1)' }, 'ease-out');
    flash(c, 1440, 0.3, 0, 150);
    // Finisher: leap to the star, then come down on the monster with it.
    pulse(tl, c.me.glow, [[1450, 0, 0.6], [1650, 1, 1.3], [2300, 1, 1.4], [2700, 0, 1]]);
    me.go(1520, { sy: 0.82, sx: 1.08 }, 'ease-out');
    me.go(1760, { x: Sk.x, y: Sk.y + FS * 0.1, sy: 1.08, sx: 1, s: sP * 1.2, r: 0, g: 30 }, 'cubic-bezier(.2,.8,.3,1)');
    streak(c, 1560, 1760, P, Sk, 0.8);
    tl.key(star, 1780, { opacity: 0, transform: xf(0, 0, 2, 135) });
    tl.key(sky, 1780, { opacity: 0.85 }); tl.key(sky, 2100, { opacity: 0 });
    const TI = 2000, gY = M.y + FS * 0.2;
    tl.key(c.me.comet, 1770, { opacity: 0 }); tl.key(c.me.comet, 1800, { opacity: 1 }); tl.key(c.me.comet, TI + 40, { opacity: 1 }); tl.key(c.me.comet, TI + 240, { opacity: 0 });
    me.go(1820, { r: 0, sy: 1.1 });
    me.go(TI, { x: M.x, y: gY - FS * 0.85, sy: 0.82 }, 'cubic-bezier(.7,0,1,.5)');
    streak(c, 1820, TI, Sk, { x: M.x, y: gY - FS * 0.6 }, 1.5);
    mon.go(TI - 40, { x: M.x, y: M.y, r: 0 }); mon.go(TI, { y: gY, b: 3, sx: 1.4, sy: 0.6 }, 'cubic-bezier(.7,0,1,.5)');
    groundSlam(c, TI, { x: M.x, y: gY + FS * 0.45 });
    impact(c, TI, { x: M.x, y: gY - FS * 0.3 }, -90, 1.9);
    if (c.dmg) damage(c, TI + 120, { x: M.x, y: gY - FS * 1.6 }, '-' + c.dmg);
    mon.go(TI + 400, { y: M.y, sx: 1.1, sy: 0.9, b: 1.3 }, 'ease-out'); mon.go(TI + 750, { sx: 1, sy: 1, b: 1 }, 'ease-in-out');
    mon.go(TI + 950, { r: 8 }, 'ease-in-out'); mon.go(TI + 1150, { r: -5 }, 'ease-in-out');
    // Home, under the star's light: it rains down as healing, and the Guard closes around you again.
    me.go(TI + 60, { y: gY - FS * 0.95, sy: 0.8 });
    me.go(TI + 320, { x: (M.x + P.x) / 2, y: gY - FS * 1.9, r: -200, sy: 1, s: sP * 1.05 }, 'cubic-bezier(.2,.7,.5,1)');
    me.go(TI + 640, { x: P.x, y: P.y, r: -360, s: sP }, 'cubic-bezier(.5,0,.6,1)');
    me.go(TI + 720, { sy: 0.86, sx: 1.08 }, 'ease-out'); me.go(TI + 860, { sy: 1, sx: 1, g: 22, gc: 'rgba(120,255,190,.9)' }, 'ease-in-out');
    const glow = put(c.back, 'cine-sky', P.x, P.y - FS * 1.4, FS * 3, FS * 3);
    tl.key(glow, TI + 600, { opacity: 0, transform: 'scale(.5)' }); tl.key(glow, TI + 800, { opacity: 0.8, transform: 'scale(1)' }, 'ease-out'); tl.key(glow, TI + 1400, { opacity: 0 });
    for (let i = 0; i < 12; i++) {
      const m = put(c.fx, 'cine-mote gold', P.x + (R() * 2 - 1) * FS * 0.7, P.y - FS * 1.4, FS * 0.09, FS * 0.09), t = TI + 640 + i * 40;
      tl.key(m, t, { opacity: 0, transform: 'translateY(0px)' }); tl.key(m, t + 80, { opacity: 1, transform: `translateY(${FS * 0.2}px)` });
      tl.key(m, t + 520, { opacity: 0, transform: `translateY(${FS * 1.3}px)` }, 'ease-in');
    }
    for (let i = 0; i < 7; i++) {
      const pl = put(c.fx, 'cine-plus', P.x + (R() * 2 - 1) * FS * 0.6, P.y + FS * 0.2, FS * 0.2, FS * 0.2), t = TI + 820 + i * 70;
      tl.key(pl, t, { opacity: 0, transform: 'translateY(0px) scale(.5)' });
      tl.key(pl, t + 120, { opacity: 1, transform: `translateY(${-FS * 0.3}px) scale(1)` });
      tl.key(pl, t + 560, { opacity: 0, transform: `translateY(${-FS * 1.1}px) scale(.8)` });
    }
    if (c.extra.heal) damage(c, TI + 900, { x: P.x, y: P.y - FS * 1.25 }, '+' + c.extra.heal, 'heal');
    const sh2 = put(c.fx, 'cine-shield', P.x, P.y, FS * 1.6, FS * 1.6);
    tl.key(sh2, TI + 820, { opacity: 0, transform: 'scale(1.5)' }); tl.key(sh2, TI + 980, { opacity: 1, transform: 'scale(1)' }, 'cubic-bezier(.2,.9,.3,1)');
    tl.key(sh2, TI + 1200, { opacity: 0.85, transform: 'scale(1.04)' }, 'ease-in-out'); tl.key(sh2, TI + 1400, { opacity: 0.9, transform: 'scale(1)' }, 'ease-in-out');
    return { end: TI + 1500, me: me.p, mon: mon.p };
  }

  // ---------- three-move combos and combo chains ----------
  // Same rule as the others: each is built from its moves, in order.

  // A quick dash-and-cut on the monster from your spot (a Strike). Returns where you ended up.
  function dashCut(c, me, mon, P, M, t, ang = -30, k = 1) {
    const { tl, FS } = c, C = { x: M.x - FS * 0.62, y: M.y };
    me.go(t - 110, { sy: 0.86, sx: 1.08 }); me.go(t - 60, { sy: 1, sx: 1, r: 12 }); me.go(t, { x: C.x, y: C.y }, 'cubic-bezier(.55,0,1,.6)');
    streak(c, t - 60, t, { x: me.p.x, y: me.p.y }, C);
    const cut = put(c.fx, 'cine-cut', M.x, M.y, FS * 2.2 * k, Math.max(4, FS * 0.06));
    tl.key(cut, t - 1, { opacity: 0, transform: `rotate(${ang}deg) scaleX(0)` }); tl.key(cut, t + 90, { opacity: 1, transform: `rotate(${ang}deg) scaleX(1)` }, 'ease-out');
    tl.key(cut, t + 330, { opacity: 0, transform: `rotate(${ang}deg) scaleX(1.2) scaleY(.3)` });
    impact(c, t, { x: C.x + FS * 0.3, y: C.y }, 180, k); flinch(c, mon, M, t, 1, 0, 0.6 * k); shake(c, t, 130, FS * 0.06 * k);
    return C;
  }
  // Bolts flickering around a point for a while.
  function crackle(c, at, n, t0, span, r = 0.6) {
    const { tl, R, FS } = c;
    for (let i = 0; i < n; i++) {
      const a = i * (360 / n) + R() * 30, d = FS * r;
      const b = put(c.fx, 'cine-bolt', at.x + Math.cos(a * Math.PI / 180) * d, at.y + Math.sin(a * Math.PI / 180) * d, FS * 0.16, FS * 0.4);
      b.style.transform = `rotate(${a + 90}deg)`;
      tl.key(b, 0, { opacity: 0 });
      for (let j = 0; j < 3; j++) { const t = t0 + R() * span; tl.key(b, t, { opacity: 0 }); tl.key(b, t + 10, { opacity: 1 }); tl.key(b, t + 60, { opacity: 0 }); }
    }
  }
  function pluses(c, at, n, t0) {
    const { tl, R, FS } = c;
    for (let i = 0; i < n; i++) {
      const pl = put(c.fx, 'cine-plus', at.x + (R() * 2 - 1) * FS * 0.6, at.y + FS * 0.2, FS * 0.2, FS * 0.2), t = t0 + i * 70;
      tl.key(pl, t, { opacity: 0, transform: 'translateY(0px) scale(.5)' });
      tl.key(pl, t + 120, { opacity: 1, transform: `translateY(${-FS * 0.3}px) scale(1)` });
      tl.key(pl, t + 560, { opacity: 0, transform: `translateY(${-FS * 1.1}px) scale(.8)` });
    }
  }

  // Riposte: you Strike, the monster swings back and your Guard turns it aside in a shower of sparks,
  // and while it's wide open you Strike again: two cuts that cross.
  function buildRiposte(c) {
    const { tl, FS, P, M, me, mon } = comboSetup(c);
    const C = dashCut(c, me, mon, P, M, 620, -28);
    me.go(700, { x: C.x - FS * 0.35, y: C.y, r: -8 }, 'ease-out');
    // The monster swings; the Guard flashes up and deflects it.
    mon.go(860); mon.go(980, { x: M.x + FS * 0.25, r: 16, sy: 0.92 }, 'ease-out');
    const TP = 1130;
    mon.go(TP, { x: M.x - FS * 0.45, r: -18, sy: 1.05 }, 'cubic-bezier(.6,0,1,.6)');
    const sh = put(c.fx, 'cine-shield', C.x - FS * 0.25, C.y, FS * 1.2, FS * 1.2);
    tl.key(sh, TP - 120, { opacity: 0, transform: 'scale(.4)' }); tl.key(sh, TP - 20, { opacity: 1, transform: 'scale(1)' }, 'ease-out');
    tl.key(sh, TP + 40, { opacity: 1, transform: 'scale(1.15)' }); tl.key(sh, TP + 260, { opacity: 0, transform: 'scale(1.4)' });
    impact(c, TP, { x: C.x + FS * 0.25, y: C.y - FS * 0.1 }, 0, 1, 'blue');
    flash(c, TP, 0.3, 0, 120); shake(c, TP, 160, FS * 0.07);
    mon.go(TP + 200, { x: M.x + FS * 0.15, y: M.y - FS * 0.12, r: 26, b: 1.3 }, 'cubic-bezier(.2,.8,.3,1)');
    // Wide open: the second Strike, crossing the first.
    const T2 = 1450;
    me.go(T2 - 120, { x: C.x - FS * 0.5, sy: 0.85, sx: 1.08, r: 0 }); me.go(T2 - 50, { sy: 1, sx: 1, r: 14, g: 22 });
    me.go(T2 + 60, { x: M.x + FS * 0.9, y: M.y + FS * 0.1 }, 'cubic-bezier(.7,0,.3,1)');
    streak(c, T2 - 50, T2 + 60, { x: C.x - FS * 0.5, y: C.y }, { x: M.x + FS * 0.9, y: M.y + FS * 0.1 }, 1.2);
    [-32, 32].forEach((ang, i) => {
      const cut = put(c.fx, 'cine-cut', M.x, M.y, FS * 2.6, Math.max(4, FS * 0.07));
      tl.key(cut, T2 + i * 60 - 1, { opacity: 0, transform: `rotate(${ang}deg) scaleX(0)` });
      tl.key(cut, T2 + i * 60 + 80, { opacity: 1, transform: `rotate(${ang}deg) scaleX(1)` }, 'ease-out');
      tl.key(cut, 1820, { opacity: 1, transform: `rotate(${ang}deg) scaleX(1)` });
      tl.key(cut, 1880, { opacity: 1, transform: `rotate(${ang}deg) scaleX(1.15) scaleY(3)` });
      tl.key(cut, 2150, { opacity: 0, transform: `rotate(${ang}deg) scaleX(1.3) scaleY(.4)` }, 'ease-out');
    });
    me.go(1700, { sx: -1, r: 0, sy: 0.9 }, 'ease-out');
    const TB = 1880;
    flash(c, TB, 0.55, 30, 240); shake(c, TB, 380, FS * 0.15); impact(c, TB, M, 200, 1.6);
    mon.go(TB - 1, { x: M.x + FS * 0.15, y: M.y - FS * 0.12, r: 26, b: 1 });
    mon.go(TB + 40, { x: M.x + FS * 0.3, y: M.y, b: 3, sx: 1.25, sy: 0.8, r: -10 }, 'ease-out');
    mon.go(TB + 420, { x: M.x, b: 1, sx: 1, sy: 1, r: 0 }, 'ease-in-out');
    if (c.dmg) damage(c, TB + 60, { x: M.x, y: M.y - FS * 1.35 }, '-' + c.dmg);
    me.go(2050, { sx: 1 }); me.go(2350, { x: P.x, y: P.y, g: 8, sy: 1 }, 'cubic-bezier(.4,0,.2,1)');
    return { end: 2500, me: me.p, mon: mon.p };
  }

  // Prism Shot: a Blast, then your Guard becomes a crystal in front of you, then a second Blast fires into it
  // and splits into three beams that hit the monster one after another.
  function buildPrism(c) {
    const { tl, FS, P, M, me, mon } = comboSetup(c);
    const X = { x: P.x + FS * 0.95, y: P.y - FS * 0.1 };
    // First Blast: charged, the crystal forms around it.
    me.go(470, { sy: 0.92, r: -6, g: 0 }); me.go(650, { g: 20, gc: 'rgba(120,190,255,.95)' }, 'ease-out');
    const o1 = put(c.fx, 'cine-orb', X.x, X.y, FS * 0.5, FS * 0.5);
    tl.key(o1, 470, { opacity: 0, transform: xf(-FS * 0.6, 0, 0.2) }); tl.key(o1, 640, { opacity: 1, transform: xf(0, 0, 1) }, 'ease-out');
    tl.key(o1, 780, { opacity: 1, transform: xf(0, 0, 0.6) }); tl.key(o1, 800, { opacity: 0, transform: xf(0, 0, 0.4) });
    const cr = put(c.fx, 'cine-shield mirror prism', X.x, X.y, FS * 0.9, FS * 0.9);
    tl.key(cr, 700, { opacity: 0, transform: xf(0, 0, 0.3, 0) }); tl.key(cr, 880, { opacity: 1, transform: xf(0, 0, 1, 45) }, 'cubic-bezier(.2,.9,.3,1.3)');
    for (let t = 950, i = 0; t < 1500; t += 90, i++) tl.key(cr, t, { opacity: 1, transform: xf(0, (i % 2 ? -1 : 1) * FS * 0.03, 1, 45 + i * 6) }, 'ease-in-out');
    tl.key(cr, 1900, { opacity: 1, transform: xf(0, 0, 1, 90) }); tl.key(cr, 2100, { opacity: 0, transform: xf(0, 0, 0.5, 120) });
    // Second Blast into the crystal.
    const TF = 1250;
    me.go(TF - 150, { x: P.x - FS * 0.1, sy: 0.9 }); me.go(TF, { x: P.x, sy: 1.05, r: 0 }, 'ease-out');
    streak(c, TF - 120, TF, { x: P.x + FS * 0.4, y: P.y - FS * 0.1 }, X, 1.1, 'blue');
    flash(c, TF, 0.35, 0, 140); impact(c, TF, X, 180, 0.7, 'blue');
    // Three beams fan out and land one by one.
    const hits = [{ x: M.x - FS * 0.3, y: M.y - FS * 0.45 }, { x: M.x - FS * 0.4, y: M.y }, { x: M.x - FS * 0.3, y: M.y + FS * 0.4 }];
    const bump = hitCounter(c, TF);
    const beams = c.extra.beams || [c.dmg];
    hits.forEach((H, i) => {
      const t = TF + 120 + i * 170;
      streak(c, TF + 20 + i * 60, t, X, H, 1, i === 1 ? '' : 'blue');
      impact(c, t, H, 180 + (i - 1) * 25, 1.1, i === 1 ? 'gold' : 'blue');
      flinch(c, mon, M, t, 1, (i - 1) * 0.5, 0.5, 140); shake(c, t, 120, FS * 0.06);
      tl.cue(t, bump);
      if (beams[i]) damage(c, t + 20, { x: M.x + FS * 1.05, y: H.y - FS * 0.1 }, '-' + beams[i]);
    });
    me.go(1900, { g: 6 }); me.go(2150, { x: P.x, y: P.y });
    return { end: 2350, me: me.p, mon: mon.p };
  }

  // Fortress: two quick Strikes, then you hop back and plant your Guard. It grows into a wall of layered shields,
  // the monster crashes into it and bounces off, and you heal behind it.
  function buildFortress(c) {
    const { tl, FS, P, M, me, mon } = comboSetup(c);
    dashCut(c, me, mon, P, M, 600, -30, 0.8);
    me.go(680, { x: M.x - FS * 0.9, y: M.y + FS * 0.1, r: -6 }, 'ease-out');
    me.go(860, { x: M.x - FS * 0.62, y: M.y, sy: 0.86, r: 10 }); 
    const C2 = { x: M.x - FS * 0.62, y: M.y };
    me.go(920, { x: C2.x + FS * 0.05 });
    const cut2 = put(c.fx, 'cine-cut', M.x, M.y, FS * 2.2, Math.max(4, FS * 0.06));
    tl.key(cut2, 919, { opacity: 0, transform: 'rotate(30deg) scaleX(0)' }); tl.key(cut2, 1000, { opacity: 1, transform: 'rotate(30deg) scaleX(1)' }, 'ease-out');
    tl.key(cut2, 1250, { opacity: 0, transform: 'rotate(30deg) scaleX(1.2) scaleY(.3)' });
    impact(c, 920, { x: C2.x + FS * 0.3, y: C2.y }, 180, 0.9); flinch(c, mon, M, 920, 1, 0, 0.6);
    // Back home, and the walls go up.
    me.go(1000, { x: (C2.x + P.x) / 2, y: P.y - FS * 0.5, r: -180, sy: 1 }, 'cubic-bezier(.2,.7,.5,1)');
    me.go(1200, { x: P.x, y: P.y, r: -360 }, 'cubic-bezier(.5,0,.6,1)');
    me.go(1260, { sy: 0.84, sx: 1.1, r: -360, g: 20 }, 'ease-out');
    const W = { x: P.x + FS * 0.25, y: P.y };
    [1.6, 2.1, 2.6].forEach((k, i) => {
      const s = put(c.fx, 'cine-shield', W.x, W.y, FS * k, FS * k), t = 1260 + i * 90;
      tl.key(s, t, { opacity: 0, transform: 'scale(.3)' }); tl.key(s, t + 140, { opacity: 1, transform: 'scale(1)' }, 'cubic-bezier(.2,.9,.3,1.2)');
      tl.key(s, 1720, { opacity: 1, transform: 'scale(1)' }); tl.key(s, 1770, { opacity: 1, transform: 'scale(1.08)' }); tl.key(s, 1900, { opacity: 1, transform: 'scale(1)' });
      tl.key(s, 2350, { opacity: 0.9, transform: 'scale(1)' }); tl.key(s, 2550, { opacity: 0, transform: 'scale(1.2)' });
    });
    const g = put(c.back, 'cine-gring', W.x, W.y + FS * 0.5, FS * 2, FS * 0.5);
    tl.key(g, 1259, { opacity: 0, transform: 'scale(.2)' }); tl.key(g, 1260, { opacity: 1, transform: 'scale(.3)' }); tl.key(g, 1800, { opacity: 0, transform: 'scale(2.2)' }, 'cubic-bezier(.1,.7,.3,1)');
    shake(c, 1260, 200, FS * 0.06);
    // It throws itself at the wall and bounces off.
    const TW = 1720, wall = W.x + FS * 1.3 + FS * 0.45;
    mon.go(1450, { x: M.x + FS * 0.25, r: 14, sy: 0.9 }, 'ease-out');
    mon.go(TW, { x: wall, r: -18, sy: 1.05 }, 'cubic-bezier(.6,0,1,.6)');
    impact(c, TW, { x: W.x + FS * 1.3, y: W.y }, 180, 1.2, 'blue');
    flash(c, TW, 0.35, 10, 150); shake(c, TW, 220, FS * 0.1);
    mon.go(TW + 260, { x: M.x + FS * 0.2, y: M.y - FS * 0.15, r: 30, b: 1.4 }, 'cubic-bezier(.2,.8,.3,1)');
    mon.go(TW + 520, { x: M.x, y: M.y, r: 0, b: 1 }, 'ease-in-out');
    damage(c, TW + 40, { x: W.x + FS * 1.3, y: W.y - FS * 1.1 }, '0', 'small');
    me.go(1800, { sy: 1, sx: 1, g: 22, gc: 'rgba(120,255,190,.9)' }, 'ease-out');
    pluses(c, P, 6, 1850);
    if (c.extra.heal) damage(c, 1950, { x: P.x, y: P.y - FS * 1.25 }, '+' + c.extra.heal, 'heal');
    me.go(2400, { g: 8 });
    return { end: 2600, me: me.p, mon: mon.p };
  }

  // Shield Breaker: the monster's shield goes up, your first Strike cracks it, the second splinters it, and a
  // point-blank Blast blows it to pieces and hits the monster behind it.
  function buildBreaker(c) {
    const { tl, R, FS, P, M, me, mon } = comboSetup(c);
    const sh = put(c.fx, 'cine-shield mon', M.x - FS * 0.1, M.y, FS * 1.5, FS * 1.5);
    tl.key(sh, 420, { opacity: 0, transform: 'scale(.4)' }); tl.key(sh, 560, { opacity: 1, transform: 'scale(1)' }, 'ease-out');
    const crackAt = (t, n) => {
      for (let i = 0; i < n; i++) {
        const deg = R() * 360, len = FS * (0.4 + R() * 0.4);
        const k = put(c.fx, 'cine-crack ice', M.x - FS * 0.6, M.y + (R() - 0.5) * FS * 0.3, len, Math.max(3, FS * 0.05), true), flat = `rotate(${deg}deg)`;
        tl.key(k, t - 1, { opacity: 0, transform: `${flat} scaleX(0)` }); tl.key(k, t + 90, { opacity: 1, transform: `${flat} scaleX(1)` }, 'ease-out');
        tl.key(k, 1500, { opacity: 1, transform: `${flat} scaleX(1)` }); tl.key(k, 1520, { opacity: 0, transform: `${flat} scaleX(1)` });
      }
    };
    // Strike, Strike: both glance off the shield, cracking it.
    [[680, -30], [980, 30]].forEach(([t, ang], i) => {
      const C = { x: M.x - FS * 1.38, y: M.y };
      if (i) { me.go(t - 160, { x: C.x - FS * 0.5, y: C.y, r: 0, sy: 0.86 }, 'ease-out'); me.go(t - 60, { sy: 1, r: 12 }); }
      else { me.go(t - 110, { sy: 0.86, sx: 1.08 }); me.go(t - 60, { sy: 1, sx: 1, r: 12 }); }
      me.go(t, { x: C.x, y: C.y }, 'cubic-bezier(.55,0,1,.6)');
      streak(c, t - 60, t, i ? { x: C.x - FS * 0.5, y: C.y } : P, C);
      impact(c, t, { x: M.x - FS * 0.85, y: M.y }, 180, 0.9, 'blue');
      tl.key(sh, t, { opacity: 1, transform: 'scale(1)' }); tl.key(sh, t + 40, { opacity: 1, transform: 'scale(.92)' }); tl.key(sh, t + 160, { opacity: 1, transform: 'scale(1)' });
      shake(c, t, 130, FS * 0.06);
      crackAt(t, 4 + i * 3);
      me.go(t + 90, { x: C.x - FS * 0.4, r: -8 }, 'ease-out');
    });
    // The Blast, point-blank.
    const TB = 1500, F = { x: M.x - FS * 1.2, y: M.y };
    me.go(1250, { x: M.x - FS * 1.75, sy: 0.9, r: -4, g: 20, gc: 'rgba(120,190,255,.95)' }, 'ease-out');
    const orb = put(c.fx, 'cine-orb big', F.x - FS * 0.2, F.y, FS * 0.8, FS * 0.8);
    tl.key(orb, 1250, { opacity: 0, transform: xf(0, 0, 0.2) }); tl.key(orb, 1450, { opacity: 1, transform: xf(0, 0, 1) }, 'ease-out');
    tl.key(orb, TB, { opacity: 1, transform: xf(FS * 0.45, 0, 1.2) }, 'ease-in'); tl.key(orb, TB + 20, { opacity: 0, transform: xf(FS * 0.5, 0, 1.6) });
    tl.key(sh, TB, { opacity: 1, transform: 'scale(1)' }); tl.key(sh, TB + 1, { opacity: 0, transform: 'scale(1.1)' });
    for (let i = 0; i < 14; i++) {
      const a = (R() * 120 - 60) * Math.PI / 180, d = FS * (1 + R() * 1.8), sz = FS * (0.12 + R() * 0.16), spin = (R() * 2 - 1) * 600;
      const sd = put(c.fx, 'cine-shard', M.x - FS * 0.55, M.y + (R() - 0.5) * FS * 0.8, sz, sz * 1.4);
      tl.key(sd, TB - 1, { opacity: 0, transform: 'translate(0px,0px) rotate(0deg)' }); tl.key(sd, TB, { opacity: 1, transform: 'translate(0px,0px) rotate(0deg)' });
      tl.key(sd, TB + 600, { opacity: 0, transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d + FS * 0.6}px) rotate(${spin}deg)` }, 'cubic-bezier(.1,.7,.4,1)');
    }
    negative(c, TB, 60); flash(c, TB, 0.75, 40, 300); shake(c, TB, 520, FS * 0.18);
    const boom = put(c.fx, 'cine-boom', M.x, M.y, FS * 3, FS * 3);
    tl.key(boom, TB - 1, { opacity: 0, transform: 'scale(.1)' }); tl.key(boom, TB + 30, { opacity: 1, transform: 'scale(.3)' });
    tl.key(boom, TB + 260, { opacity: 1, transform: 'scale(1)' }, 'cubic-bezier(.1,.8,.3,1)'); tl.key(boom, TB + 560, { opacity: 0, transform: 'scale(1.1)' });
    impact(c, TB, { x: M.x - FS * 0.3, y: M.y }, 180, 1.8);
    mon.go(TB); mon.go(TB + 50, { x: M.x + FS * 0.5, b: 3, r: -18, sx: 0.8 }, 'ease-out');
    mon.go(TB + 560, { x: M.x, b: 1, r: 0, sx: 1 }, 'cubic-bezier(.2,.7,.3,1)');
    if (c.dmg) damage(c, TB + 100, { x: M.x, y: M.y - FS * 1.35 }, '-' + c.dmg);
    me.go(TB + 60, { x: M.x - FS * 1.8, r: -14 }, 'ease-out'); me.go(TB + 500, { x: P.x, y: P.y, r: 0, g: 8, sy: 1 }, 'cubic-bezier(.4,0,.2,1)');
    return { end: TB + 750, me: me.p, mon: mon.p };
  }

  // Rapid Blast: Overload's two orbs start circling you, faster and faster, and with the third Blast they become a
  // machine gun: six blasts in a stream, each with its own number.
  function buildRapid(c) {
    const { tl, R, FS, P, M, me, mon } = comboSetup(c);
    const O = { x: P.x + FS * 0.2, y: P.y - FS * 0.1 }, rr = FS * 0.75;
    pulse(tl, c.me.glow, [[450, 0, 0.6], [700, 1, 1.1], [2100, 1, 1.2], [2400, 0, 1]]);
    me.go(470, { g: 0 }); me.go(700, { sy: 0.92, g: 20 }, 'ease-out');
    // The two orbs: in, then spinning around you, faster and faster.
    ['', ' gold'].forEach((cls, j) => {
      const o = put(c.fx, 'cine-orb' + cls, O.x, O.y, FS * 0.42, FS * 0.42);
      tl.key(o, 450 + j * 120, { opacity: 0, transform: xf(0, -FS, 0.2) });
      let a = j * Math.PI, w = 0.02;
      for (let t = 600 + j * 120; t <= 1150; t += 30) {
        a += w * 30; w = Math.min(0.06, w + 0.0012);
        tl.key(o, t, { opacity: 1, transform: xf(Math.cos(a) * rr, Math.sin(a) * rr * 0.4, 1) });
      }
      tl.key(o, 1230, { opacity: 0, transform: xf(rr * 0.9, -FS * 0.05, 0.5) });
    });
    crackle(c, O, 4, 800, 400, 0.55);
    // The gun: a muzzle in front of you, firing six times.
    const G = { x: P.x + FS * 0.75, y: P.y - FS * 0.05 };
    const muzzle = put(c.fx, 'cine-orb big', G.x, G.y, FS * 0.7, FS * 0.7);
    tl.key(muzzle, 1180, { opacity: 0, transform: xf(0, 0, 0.3) }); tl.key(muzzle, 1260, { opacity: 1, transform: xf(0, 0, 1) });
    const burst = c.extra.burst || [c.dmg];
    const bump = hitCounter(c, 1250);
    const T0 = 1330, gap = 120;
    burst.forEach((d, i) => {
      const t = T0 + i * gap, tH = t + 110;
      const H = { x: M.x - FS * 0.35 + (R() - 0.5) * FS * 0.25, y: M.y + (R() - 0.5) * FS * 0.6 };
      const b = put(c.fx, 'cine-orb small', G.x, G.y, FS * 0.32, FS * 0.32);
      tl.key(b, t - 1, { opacity: 0, transform: xf(0, 0, 0.5) }); tl.key(b, t, { opacity: 1, transform: xf(0, 0, 1) });
      tl.key(b, tH, { opacity: 1, transform: xf(H.x - G.x, H.y - G.y, 1) }, 'linear'); tl.key(b, tH + 10, { opacity: 0, transform: xf(H.x - G.x, H.y - G.y, 1.4) });
      streak(c, t, tH, G, H, 0.45, 'blue');
      tl.key(muzzle, t, { opacity: 1, transform: xf(0, 0, 1.35) }); tl.key(muzzle, t + 60, { opacity: 1, transform: xf(0, 0, 0.95) });
      me.go(t, { x: P.x - FS * 0.06 }); me.go(t + 60, { x: P.x });
      impact(c, tH, H, 180, 0.65, i % 2 ? 'gold' : 'blue');
      mon.go(tH); mon.go(tH + 30, { x: M.x + FS * 0.08 * (i + 1), b: i % 2 ? 2.4 : 1.6, r: -4 - i * 2 }, 'ease-out');
      shake(c, tH, 90, FS * 0.05);
      tl.cue(tH, bump);
      if (burst.length > 1) damage(c, tH, { x: M.x + FS * (i % 2 ? 0.75 : -0.15), y: M.y - FS * (0.75 + (i % 3) * 0.12) }, '-' + d, 'small', 120);
    });
    const TE = T0 + burst.length * gap + 110;
    tl.key(muzzle, TE - 100, { opacity: 1, transform: xf(0, 0, 1) }); tl.key(muzzle, TE, { opacity: 0, transform: xf(0, 0, 0.2) });
    flash(c, TE, 0.4, 20, 220); impact(c, TE, { x: M.x - FS * 0.2, y: M.y }, 180, 1.5);
    mon.go(TE + 260, { x: M.x, b: 1, r: 0 }, 'cubic-bezier(.2,.7,.3,1)');
    if (c.dmg) damage(c, TE + 60, { x: M.x, y: M.y - FS * 1.4 }, '-' + c.dmg);
    me.go(TE + 200, { sy: 1, g: 8 });
    return { end: TE + 600, me: me.p, mon: mon.p };
  }

  // Chain Lightning: Thunderclap's storm still hangs overhead. You throw another Blast up into it, a second bolt
  // comes down on the monster, and the lightning arcs back across into you, charging you up.
  function buildArc(c) {
    const { tl, FS, P, M, me, mon } = comboSetup(c);
    storm(c, 380, 2300, [520, 640, 1000, 1080, 1160]);
    me.go(500, { sy: 0.86, sx: 1.08, g: 0 }); me.go(640, { sy: 1.1, sx: 0.95, g: 18, gc: 'rgba(120,190,255,.95)' }, 'ease-out');
    const orb = put(c.fx, 'cine-orb', P.x, P.y - FS * 0.6, FS * 0.5, FS * 0.5);
    tl.key(orb, 500, { opacity: 0, transform: xf(0, 0, 0.2) }); tl.key(orb, 640, { opacity: 1, transform: xf(0, 0, 1) }, 'ease-out');
    tl.key(orb, 860, { opacity: 1, transform: xf(0, -c.vh * 0.75, 0.7) }, 'ease-in'); tl.key(orb, 880, { opacity: 0 });
    me.go(900, { sy: 1, sx: 1 });
    const TB = 1250, boltH = M.y - FS * 0.3;
    ['', ' alt'].forEach((alt, j) => {
      const b = put(c.fx, 'cine-lbolt' + alt, M.x, boltH / 2, FS * 1.6, boltH);
      const on = j ? [[TB + 40, 1], [TB + 80, 0], [TB + 250, 1], [TB + 290, 0]] : [[TB, 1], [TB + 40, 0.15], [TB + 80, 1], [TB + 260, 1], [TB + 300, 0.2], [TB + 330, 1], [TB + 520, 0]];
      tl.key(b, TB - 1, { opacity: 0 });
      on.forEach(([t, o]) => tl.key(b, t, { opacity: o }));
    });
    negative(c, TB, 60); flash(c, TB, 0.8, 30, 260); shake(c, TB, 420, FS * 0.14);
    impact(c, TB, { x: M.x, y: M.y - FS * 0.35 }, -90, 1.6, 'blue');
    for (let t = TB, i = 0; t < TB + 480; t += 50, i++) mon.go(t, { b: i % 2 ? 6 : 1.6, sat: i % 2 ? 0 : 0.5, x: M.x + (i % 2 ? 1 : -1) * FS * 0.04 });
    mon.go(TB + 540, { b: 1, sat: 1, x: M.x });
    if (c.dmg) damage(c, TB + 80, { x: M.x + FS * 0.2, y: M.y - FS * 1.3 }, '-' + c.dmg);
    // The arc back to you: a zig-zag of short streaks from the monster to your hands.
    const TA = TB + 380, pts = [];
    for (let i = 0; i <= 5; i++) { const k = i / 5; pts.push({ x: M.x + (P.x - M.x) * k, y: M.y - FS * 0.2 + (P.y - M.y) * k + (i % 2 ? -1 : 1) * FS * 0.3 * (i && i < 5 ? 1 : 0) }); }
    pts.slice(1).forEach((pt, i) => streak(c, TA + i * 25, TA + i * 25 + 40, pts[i], pt, 0.5, 'blue'));
    const TC = TA + 150;
    impact(c, TC, P, 0, 0.9, 'blue'); flash(c, TC, 0.3, 0, 140);
    crackle(c, P, 6, TC, 500, 0.65);
    me.go(TC, { b: 1 }); me.go(TC + 60, { b: 2.2, g: 32, sy: 1.08 }, 'ease-out'); me.go(TC + 500, { b: 1, g: 14, sy: 1 }, 'ease-in-out');
    pulse(tl, c.me.glow, [[TC, 0, 0.6], [TC + 120, 1, 1.4], [TC + 700, 0, 1]]);
    // One more energy pip lights up. If it spills past full, a fourth, electric one appears (the Ultra Lightning Blast is unlocked).
    const n = c.extra.overcharge ? 4 : 3;
    const pips = put(c.fx, 'cine-pips', P.x, P.y + FS * 0.85, FS * 0.3 * n, FS * 0.12);
    pips.innerHTML = Array.from({ length: n }, (_, i) => `<i class="${i === 3 ? 'extra volt' : ''}"></i>`).join('');
    tl.key(pips, TC - 100, { opacity: 0 }); tl.key(pips, TC, { opacity: 1 });
    const last = pips.lastChild;
    tl.key(last, TC, { opacity: 0.25, transform: 'scale(1)' }); tl.key(last, TC + 140, { opacity: 1, transform: 'scale(1.9)' }); tl.key(last, TC + 340, { opacity: 1, transform: 'scale(1)' });
    return { end: TC + 800, me: me.p, mon: mon.p };
  }

  // Gale Slash: Second Wind's whirlwind is still spinning around you. You dash through the monster inside it,
  // the wind cuts a second time behind you, and the breeze that's left heals you.
  function buildGale(c) {
    const { tl, R, FS, P, M, me, mon } = comboSetup(c);
    for (let i = 0; i < 6; i++) {
      const k = 1.1 + i * 0.17, sw = put(c.fx, 'cine-swirl', P.x, P.y + FS * 0.35, FS * k, FS * k), t0 = 450 + i * 40;
      const f = (x, y, a) => `translate(${x}px,${y}px) scaleY(.36) rotate(${a}deg)`;
      tl.key(sw, t0, { opacity: 0, transform: f(0, 0, i * 50) });
      tl.key(sw, t0 + 200, { opacity: 0.9, transform: f(0, -FS * (0.2 + i * 0.1), i * 50 + 260) });
      tl.key(sw, 1050, { opacity: 0.9, transform: f(0, -FS * (0.3 + i * 0.1), i * 50 + 700) });
      tl.key(sw, 1250, { opacity: 0.9, transform: f(M.x - P.x + FS * 0.6, -FS * (0.3 + i * 0.1), i * 50 + 1000) }, 'cubic-bezier(.7,0,.3,1)');
      tl.key(sw, 1500, { opacity: 0, transform: f(M.x - P.x + FS * 1.6, -FS * (0.5 + i * 0.1), i * 50 + 1300) }, 'ease-out');
    }
    me.go(470); me.go(800, { y: P.y - FS * 0.2, g: 20, gc: 'rgba(120,255,190,.9)' }, 'ease-out');
    me.go(1060, { sy: 0.86, sx: 1.08, r: 0 });
    const TD = 1250, B = { x: M.x + FS * 1.1, y: M.y + FS * 0.1 };
    me.go(1100, { sy: 1, sx: 1, r: 14 }); me.go(TD, { x: B.x, y: B.y }, 'cubic-bezier(.7,0,.3,1)');
    streak(c, 1100, TD, { x: P.x, y: P.y - FS * 0.2 }, B, 1.4);
    [[-24, TD - 60], [24, TD + 230]].forEach(([ang, t], i) => {
      const cut = put(c.fx, 'cine-cut wind', M.x, M.y, FS * 2.6, Math.max(4, FS * 0.07));
      tl.key(cut, t - 1, { opacity: 0, transform: `rotate(${ang}deg) scaleX(0)` }); tl.key(cut, t + 90, { opacity: 1, transform: `rotate(${ang}deg) scaleX(1)` }, 'ease-out');
      tl.key(cut, t + 380, { opacity: 0, transform: `rotate(${ang}deg) scaleX(1.25) scaleY(.3)` }, 'ease-out');
      impact(c, t, M, 180 - ang, i ? 1.5 : 1);
      shake(c, t, i ? 300 : 140, FS * (i ? 0.13 : 0.07));
      if (i) flash(c, t, 0.45, 20, 200);
      mon.go(t); mon.go(t + 40, { x: M.x + FS * 0.25 * (i ? 1 : -1), b: 2.6, r: i ? -16 : 10, sx: i ? 1.2 : 1, sy: i ? 0.85 : 1 }, 'ease-out');
      mon.go(t + 260, { x: M.x, b: 1, r: 0, sx: 1, sy: 1 }, 'cubic-bezier(.2,.7,.3,1)');
    });
    for (let i = 0; i < 8; i++) {
      const y = M.y + (R() * 2 - 1) * FS * 0.9;
      const w = put(c.fx, 'cine-gust', M.x - FS * 0.4, y, FS * (0.8 + R()), Math.max(2, FS * 0.03), true);
      tl.key(w, TD + i * 15, { opacity: 0, transform: 'translateX(0px) scaleX(.2)' });
      tl.key(w, TD + i * 15 + 40, { opacity: 1, transform: `translateX(${FS * 0.3}px) scaleX(1)` });
      tl.key(w, TD + i * 15 + 420, { opacity: 0, transform: `translateX(${c.vw * 0.4}px) scaleX(.6)` }, 'ease-out');
    }
    if (c.dmg) damage(c, TD + 300, { x: M.x, y: M.y - FS * 1.35 }, '-' + c.dmg);
    me.go(TD + 120, { x: B.x + FS * 0.2, r: -6 }, 'ease-out');
    me.go(TD + 300, { x: (B.x + P.x) / 2, y: P.y - FS * 1.1, r: -200 }, 'cubic-bezier(.2,.7,.5,1)');
    me.go(TD + 600, { x: P.x, y: P.y, r: -360, g: 14 }, 'cubic-bezier(.5,0,.6,1)');
    pluses(c, P, 6, TD + 600);
    if (c.extra.heal) damage(c, TD + 700, { x: P.x, y: P.y - FS * 1.25 }, '+' + c.extra.heal, 'heal');
    return { end: TD + 1150, me: me.p, mon: mon.p };
  }
  // ---------- more combo chains (Thunder Fist, Cyclone, Rebound Kick, Point Blank, Reactor) ----------
  const smooth = k => k * k * (3 - 2 * k);
  // A see-through copy of you at (x, y) that you can move around: go(t, x, y, o, flip) puts it there at t.
  function phantom(c, x, y, cls = '') {
    const w = c.FS, h = c.FS * (c.me.h / c.me.w);
    const g = put(c.fx, 'cine-ghost' + (cls ? ' ' + cls : ''), x, y, w, h);
    g.innerHTML = c.portrait;
    return (t, dx, dy, o, flip = 1, s = 1, e) => c.tl.key(g, t, { opacity: o, transform: `translate(${dx}px,${dy}px) scaleX(${flip}) scale(${s})` }, e);
  }
  // Dust kicked up along the ground at `at` from t, drifting in direction `dir`.
  function dustAt(c, t, at, n, dir = -1) {
    const { tl, R, FS } = c;
    for (let i = 0; i < n; i++) {
      const d = put(c.fx, 'cine-dust', at.x + (R() - 0.5) * FS * 0.4, at.y - R() * FS * 0.15, FS * (0.5 + R() * 0.4), FS * (0.4 + R() * 0.3)), t0 = t + i * 35;
      tl.key(d, t0, { opacity: 0, transform: 'translate(0px,0px) scale(.3)' });
      tl.key(d, t0 + 120, { opacity: 0.8, transform: `translate(${dir * FS * 0.2}px,${-FS * 0.05}px) scale(1)` }, 'ease-out');
      tl.key(d, t0 + 800, { opacity: 0, transform: `translate(${dir * FS * (0.6 + R() * 0.5)}px,${-FS * 0.3}px) scale(1.7)` }, 'ease-out');
    }
  }

  // Thunder Fist: Thunderclap's storm still hangs overhead. You raise your fist and a bolt comes down into it, then
  // you cross the screen in a zig-zag like lightning and punch the monster so hard it flies back, sparking.
  function buildFist(c) {
    const { tl, FS, P, M, me, mon } = comboSetup(c);
    storm(c, 380, 2300, [520, 600, 900, 980, 1700]);
    const fist = { x: P.x + FS * 0.3, y: P.y - FS * 0.45 }, TB = 780;
    me.go(470, { g: 0 }); me.go(640, { sy: 1.08, r: -8, g: 18, gc: 'rgba(120,190,255,.95)' }, 'ease-out');
    skyBoltAt(c, fist.x, fist.y, FS * 1.1, [[TB, 1], [TB + 40, 0.2], [TB + 80, 1], [TB + 240, 1], [TB + 300, 0]]);
    negative(c, TB, 50); flash(c, TB, 0.5, 20, 200); shake(c, TB, 220, FS * 0.08);
    impact(c, TB, fist, -90, 0.8, 'blue');
    me.go(TB, { b: 1 }); me.go(TB + 50, { b: 2.4, sy: 0.9 }, 'ease-out'); me.go(TB + 300, { b: 1.3, sy: 1 }, 'ease-in-out');
    crackle(c, P, 7, TB + 60, 650, 0.55);
    pulse(tl, c.me.glow, [[TB, 0, 0.6], [TB + 120, 1, 1.35], [1500, 1, 1.2], [2100, 0, 1]]);
    // Across in a zig-zag, and the punch.
    const TH = 1300, C = { x: M.x - FS * 0.6, y: M.y };
    me.go(1090, { sy: 0.84, sx: 1.1, r: 0 }); me.go(1170, { sy: 1, sx: 1, r: 14 });
    me.go(TH, { x: C.x, y: C.y }, 'cubic-bezier(.7,0,.3,1)');
    zigzag(c, 1170, TH, { x: P.x, y: P.y }, C, 0.6, 5);
    impact(c, TH, { x: C.x + FS * 0.35, y: C.y }, 180, 1.9, 'blue');
    negative(c, TH, 60); flash(c, TH, 0.85, 30, 300); shake(c, TH, 480, FS * 0.18);
    const ring = put(c.fx, 'cine-ring blue', M.x - FS * 0.2, M.y, FS, FS);
    tl.key(ring, TH - 1, { opacity: 0, transform: 'scale(.3)' }); tl.key(ring, TH, { opacity: 1, transform: 'scale(.3)' });
    tl.key(ring, TH + 500, { opacity: 0, transform: 'scale(3.4)' }, 'cubic-bezier(.1,.7,.3,1)');
    me.go(TH + 60, { x: C.x + FS * 0.12, r: 4 }, 'ease-out');
    for (let t = TH, i = 0; t < TH + 460; t += 50, i++) mon.go(t, { x: M.x + FS * (i ? 0.5 + (i % 2 ? 0.05 : 0) : 0.1), r: -18, b: i % 2 ? 5 : 1.8, sat: i % 2 ? 0 : 0.5 });
    mon.go(TH + 780, { x: M.x, r: 0, b: 1, sat: 1 }, 'cubic-bezier(.2,.7,.3,1)');
    crackle(c, { x: M.x + FS * 0.4, y: M.y }, 6, TH + 40, 600, 0.6);
    if (c.dmg) damage(c, TH + 80, { x: M.x + FS * 0.3, y: M.y - FS * 1.35 }, '-' + c.dmg);
    me.go(TH + 260, { x: C.x - FS * 0.5, y: C.y - FS * 0.9, r: -170 }, 'cubic-bezier(.2,.7,.5,1)');
    me.go(TH + 580, { x: P.x, y: P.y, r: -360, b: 1, g: 8 }, 'cubic-bezier(.5,0,.6,1)');
    me.go(TH + 660, { sy: 0.86, sx: 1.08 }, 'ease-out'); me.go(TH + 780, { sy: 1, sx: 1 }, 'ease-in-out');
    return { end: TH + 950, me: me.p, mon: mon.p };
  }

  // Cyclone: Second Wind's whirlwind is still spinning around you. You fire a Blast into it, the wind catches it,
  // and the whole cyclone crosses over and swallows the monster, the Blast whirling around inside and hitting it
  // three times. Then the cyclone bursts and drops it.
  function buildCyclone(c) {
    const { tl, R, FS, P, M, me, mon } = comboSetup(c);
    const burst = c.extra.burst || [c.dmg];
    const TX = 1180, TA = 1560, dx = M.x - P.x, gy = P.y + FS * 0.4;
    const centreAt = t => t <= TX ? P.x : t >= TA ? M.x : P.x + dx * smooth((t - TX) / (TA - TX));
    const hitsAt = burst.map((_, i) => TA + 80 + i * 230), TE = hitsAt[hitsAt.length - 1] + 250;
    // The funnel: rings stacked up from the ground, wider at the top, all spinning.
    for (let i = 0; i < 8; i++) {
      const k = 0.85 + i * 0.27, y = -FS * 0.19 * i, sw = put(c.fx, 'cine-swirl', P.x, gy, FS * k, FS * k), t0 = 450 + i * 35;
      const f = (x, yy, a, s = 1) => `translate(${x}px,${yy}px) scaleY(.34) rotate(${a}deg) scale(${s})`;
      const wob = j => (j % 2 ? 1 : -1) * FS * 0.06 * (i / 7);
      tl.key(sw, t0, { opacity: 0, transform: f(0, 0, i * 50, 0.4) });
      tl.key(sw, t0 + 220, { opacity: 0.9, transform: f(0, y, i * 50 + 300) }, 'ease-out');
      for (let t = t0 + 300, j = 0; t <= TE; t += 110, j++) tl.key(sw, t, { opacity: 0.9, transform: f(centreAt(t) - P.x + wob(j), y, i * 50 + 300 + (t - t0) * 1.4) });
      tl.key(sw, TE + 350, { opacity: 0, transform: f(dx + wob(1) * 4, y - FS * 0.6, i * 50 + 300 + (TE + 350 - t0) * 1.4, 1.8) }, 'ease-out');
    }
    for (let i = 0; i < 16; i++) {
      const m = put(c.fx, 'cine-mote wind', P.x, gy, FS * 0.09, FS * 0.09), t0 = 600 + i * 70, a0 = R() * 360, r0 = FS * (0.35 + R() * 0.5), h = FS * (0.2 + R() * 1.1);
      const at = (t, a) => `translate(${centreAt(t) - P.x + Math.cos(a * Math.PI / 180) * r0}px,${Math.sin(a * Math.PI / 180) * r0 * 0.34 - h}px)`;
      tl.key(m, t0, { opacity: 0, transform: at(t0, a0) });
      tl.key(m, t0 + 120, { opacity: 1, transform: at(t0 + 120, a0 + 140) });
      tl.key(m, t0 + 500, { opacity: 0, transform: at(t0 + 500, a0 + 560) });
    }
    me.go(470, { g: 0 }); me.go(780, { y: P.y - FS * 0.18, g: 20, gc: 'rgba(120,255,190,.9)' }, 'ease-out');
    // The Blast, fired into the wind.
    me.go(860, { sy: 0.9, r: -6 }); me.go(960, { sy: 1.06, r: 6 }, 'ease-out'); me.go(1100, { sy: 1, r: 0 });
    const O = { x: P.x + FS * 0.45, y: P.y - FS * 0.3 }, orb = put(c.fx, 'cine-orb', O.x, O.y, FS * 0.42, FS * 0.42);
    tl.key(orb, 860, { opacity: 0, transform: xf(0, 0, 0.2) }); tl.key(orb, 960, { opacity: 1, transform: xf(0, 0, 1) }, 'ease-out');
    flash(c, 960, 0.2, 0, 120);
    // Caught: it whirls around the middle of the cyclone, all the way across, and slams into the monster on each pass.
    let a = 0;
    for (let t = 1000; t <= TE; t += 35) {
      a += t < TA ? 0.32 : 0.5;
      const rr = FS * (t < TA ? 0.55 : 0.7), x = centreAt(t) + Math.cos(a) * rr, y = P.y - FS * 0.3 + Math.sin(a) * rr * 0.34;
      tl.key(orb, t, { opacity: 1, transform: xf(x - O.x, y - O.y, Math.sin(a) > 0 ? 1.15 : 0.75) });
    }
    tl.key(orb, TE + 80, { opacity: 0, transform: xf(M.x - O.x, -FS * 0.8, 1.8) }, 'ease-out');
    me.go(TX + 100, { y: P.y, g: 8 }, 'cubic-bezier(.4,0,.2,1)');
    // Caught in it: lifted, spun, and hit on every pass.
    const bump = hitCounter(c, TA);
    mon.go(TA - 60); mon.go(TA + 60, { y: M.y - FS * 0.3, r: 20, b: 1.2 }, 'ease-out');
    hitsAt.forEach((t, i) => {
      const side = i % 2 ? 1 : -1, H = { x: M.x + side * FS * 0.35, y: M.y - FS * 0.3 + (R() - 0.5) * FS * 0.3 };
      impact(c, t, H, side > 0 ? 0 : 180, 0.85, i % 2 ? 'blue' : 'gold');
      shake(c, t, 110, FS * 0.05); tl.cue(t, bump);
      mon.go(t, { r: 20 + i * 60 }); mon.go(t + 40, { x: M.x - side * FS * 0.12, b: 2.4, r: 40 + i * 60 }, 'ease-out');
      mon.go(t + 190, { x: M.x, b: 1.2, r: 60 + i * 60 }, 'ease-in-out');
      if (burst.length > 1) damage(c, t, { x: M.x + FS * (i % 2 ? 0.9 : -0.75), y: M.y - FS * (0.9 + (i % 3) * 0.12) }, '-' + burst[i], 'small', 160);
    });
    // It bursts and lets go.
    const ringW = put(c.fx, 'cine-ring wind', M.x, M.y, FS, FS);
    tl.key(ringW, TE - 1, { opacity: 0, transform: 'scale(.4)' }); tl.key(ringW, TE, { opacity: 1, transform: 'scale(.5)' });
    tl.key(ringW, TE + 500, { opacity: 0, transform: `scale(${c.vw / FS * 0.8})` }, 'cubic-bezier(.1,.7,.3,1)');
    for (let i = 0; i < 10; i++) {
      const y = M.y + (R() * 2 - 1) * FS, side = i % 2 ? 1 : -1;
      const w = put(c.fx, 'cine-gust', M.x + side * FS * 0.5, y, FS * (0.8 + R()), Math.max(2, FS * 0.03), true);
      const tr = (x, k) => `translateX(${x}px) rotate(${side < 0 ? 180 : 0}deg) scaleX(${k})`;
      tl.key(w, TE + i * 14, { opacity: 0, transform: tr(0, 0.2) });
      tl.key(w, TE + i * 14 + 40, { opacity: 1, transform: tr(side * FS * 0.3, 1) });
      tl.key(w, TE + i * 14 + 420, { opacity: 0, transform: tr(side * c.vw * 0.4, 0.6) }, 'ease-out');
    }
    flash(c, TE, 0.4, 20, 220); shake(c, TE, 300, FS * 0.12);
    mon.go(TE + 80, { y: M.y - FS * 0.55, r: 360 + 60, b: 2 }, 'ease-out');
    mon.go(TE + 380, { y: M.y + FS * 0.1, r: 360, b: 1, sy: 0.8, sx: 1.15 }, 'cubic-bezier(.5,0,.9,.5)');
    mon.go(TE + 560, { y: M.y, sy: 1, sx: 1 }, 'ease-out');
    if (c.dmg) damage(c, TE + 100, { x: M.x, y: M.y - FS * 1.45 }, '-' + c.dmg);
    return { end: TE + 750, me: me.p, mon: mon.p };
  }

  // Rebound Kick: Ricochet's mirror still hangs in the sky. You leap up, land on it upside down, it bends under you
  // like a trampoline, and you shoot off it in a flip and come down on the monster with a flying kick. If it had a
  // shield up, the kick smashes it to pieces first.
  function buildRebound(c) {
    const { tl, R, FS, P, M, me, mon, sP } = comboSetup(c);
    const Mi = { x: c.cx - FS * 0.1, y: Math.max(c.vh * 0.105 + FS * 0.55, c.cy - FS * 1.75) };
    const sh = put(c.fx, 'cine-shield mirror', Mi.x, Mi.y, FS * 1.05, FS * 1.05);
    tl.key(sh, 380, { opacity: 0, transform: 'scale(.5) rotate(200deg)' }); tl.key(sh, 620, { opacity: 1, transform: 'scale(1) rotate(180deg)' }, 'ease-out');
    if (c.extra.stripped) {
      const ms = put(c.fx, 'cine-shield mon', M.x - FS * 0.1, M.y, FS * 1.5, FS * 1.5);
      tl.key(ms, 420, { opacity: 0, transform: 'scale(.4)' }); tl.key(ms, 560, { opacity: 1, transform: 'scale(1)' }, 'ease-out');
      tl.key(ms, 1599, { opacity: 1, transform: 'scale(1)' }); tl.key(ms, 1600, { opacity: 0, transform: 'scale(1.1)' });
    }
    // Up to the mirror.
    const J = { x: Mi.x, y: Mi.y + FS * 0.62 };
    me.go(720, { sy: 0.82, sx: 1.1 }, 'ease-out'); me.go(800, { sy: 1.2, sx: 0.88, r: -20 });
    me.go(1080, { x: J.x, y: J.y, sy: 1, sx: 1, r: -180 }, 'cubic-bezier(.2,.7,.4,1)');
    streak(c, 820, 1080, { x: P.x, y: P.y }, J, 0.8);
    const TJ = 1100;
    me.go(TJ + 90, { y: J.y - FS * 0.12, sy: 0.72, sx: 1.2 }, 'ease-out');
    tl.key(sh, TJ, { opacity: 1, transform: 'scale(1) rotate(180deg)' });
    tl.key(sh, TJ + 100, { opacity: 1, transform: 'scale(1.18,.7) rotate(180deg)' }, 'ease-out');
    tl.key(sh, TJ + 200, { opacity: 1, transform: 'scale(.9,1.2) rotate(180deg)' }, 'ease-out');
    tl.key(sh, TJ + 320, { opacity: 1, transform: 'scale(1) rotate(180deg)' }, 'ease-in-out');
    tl.key(sh, 1650, { opacity: 1, transform: 'scale(1) rotate(180deg)' }); tl.key(sh, 1820, { opacity: 0, transform: 'scale(.4) rotate(260deg)' });
    impact(c, TJ, { x: J.x, y: J.y - FS * 0.25 }, 90, 0.7, 'blue');
    // Off the mirror in a flip, into the kick.
    const TK = 1600, K = { x: M.x - FS * 0.6, y: M.y - FS * 0.12 };
    me.go(TJ + 200, { sy: 1.1, sx: 0.92 }, 'ease-out');
    me.go(TK, { x: K.x, y: K.y, sy: 1, sx: 1, r: -340, g: 24 }, 'cubic-bezier(.6,0,.9,.6)');
    streak(c, TJ + 220, TK, J, K, 1.4);
    [0.3, 0.55, 0.78].forEach((k, i) => {
      const t = TJ + 200 + (TK - TJ - 200) * k, gx = J.x + (K.x - J.x) * k, gy = J.y + (K.y - J.y) * k;
      const go = phantom(c, gx, gy, 'gold');
      go(t - 1, 0, 0, 0); go(t, 0, 0, 0.7, 1, 1); go(t + 260, 0, 0, 0, 1, 1.1, 'ease-out');
    });
    if (c.extra.stripped) {
      for (let i = 0; i < 14; i++) {
        const a = (R() * 140 - 70) * Math.PI / 180, d = FS * (1 + R() * 1.6), sz = FS * (0.12 + R() * 0.16), spin = (R() * 2 - 1) * 600;
        const sd = put(c.fx, 'cine-shard', M.x - FS * 0.6, M.y + (R() - 0.5) * FS * 0.9, sz, sz * 1.4);
        tl.key(sd, TK - 1, { opacity: 0, transform: 'translate(0px,0px) rotate(0deg)' }); tl.key(sd, TK, { opacity: 1, transform: 'translate(0px,0px) rotate(0deg)' });
        tl.key(sd, TK + 600, { opacity: 0, transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d + FS * 0.6}px) rotate(${spin}deg)` }, 'cubic-bezier(.1,.7,.4,1)');
      }
    }
    impact(c, TK, { x: K.x + FS * 0.35, y: K.y }, 200, 2);
    negative(c, TK, 50); flash(c, TK, 0.7, 30, 260); shake(c, TK, 420, FS * 0.17);
    mon.go(TK); mon.go(TK + 50, { x: M.x + FS * 0.65, y: M.y + FS * 0.1, b: 3, r: -26, sx: 0.8, sy: 1.1 }, 'ease-out');
    mon.go(TK + 620, { x: M.x, y: M.y, b: 1, r: 0, sx: 1, sy: 1 }, 'cubic-bezier(.2,.7,.3,1)');
    dustAt(c, TK + 60, { x: M.x + FS * 0.6, y: M.y + FS * 0.5 }, 5, 1);
    if (c.dmg) damage(c, TK + 90, { x: M.x + FS * 0.2, y: M.y - FS * 1.35 }, '-' + c.dmg);
    me.go(TK + 70, { x: K.x - FS * 0.15, sy: 0.9 }, 'ease-out');
    me.go(TK + 330, { x: (K.x + P.x) / 2, y: P.y - FS * 1.2, r: -520, sy: 1 }, 'cubic-bezier(.2,.7,.5,1)');
    me.go(TK + 650, { x: P.x, y: P.y, r: -720, g: 8 }, 'cubic-bezier(.5,0,.6,1)');
    me.go(TK + 730, { sy: 0.86, sx: 1.08 }, 'ease-out'); me.go(TK + 860, { sy: 1, sx: 1 }, 'ease-in-out');
    return { end: TK + 1000, me: me.p, mon: mon.p };
  }

  // Point Blank: still right up against it after the Counter, you press a Blast into the monster and hold it there
  // while it swells. A beat. Then it goes off at zero distance: the beam punches straight through and off the screen,
  // and the kick slides you back across the ground.
  function buildPointblank(c) {
    const { tl, R, FS, P, M, me, mon } = comboSetup(c);
    const C = { x: M.x - FS * 0.9, y: M.y }, F = { x: M.x - FS * 0.42, y: M.y };
    me.go(470, { sy: 0.86, sx: 1.08 }); me.go(540, { sy: 1, sx: 1, r: 10 }); me.go(660, { x: C.x, y: C.y, r: 0 }, 'cubic-bezier(.55,0,1,.6)');
    streak(c, 540, 660, P, C, 0.8);
    mon.go(660); mon.go(700, { x: M.x + FS * 0.06, b: 1.5 }, 'ease-out'); mon.go(840, { x: M.x, b: 1 });
    const orb = put(c.fx, 'cine-orb big', F.x, F.y, FS * 0.8, FS * 0.8);
    tl.key(orb, 700, { opacity: 0, transform: xf(0, 0, 0.2) }); tl.key(orb, 900, { opacity: 1, transform: xf(0, 0, 0.75) }, 'ease-out');
    for (let t = 940, i = 0; t < 1400; t += 45, i++) tl.key(orb, t, { opacity: 1, transform: xf((R() - 0.5) * FS * 0.06, (R() - 0.5) * FS * 0.06, 0.75 + i * 0.05 + (i % 2 ? 0.08 : 0)) });
    crackle(c, F, 6, 900, 500, 0.55);
    pulse(tl, c.me.glow, [[700, 0, 0.6], [1000, 1, 1.2], [1450, 1, 1.45], [1900, 0, 1]]);
    me.go(900, { g: 22, gc: 'rgba(120,190,255,.95)', sy: 0.94 });
    for (let t = 960, i = 0; t < 1400; t += 45, i++) me.go(t, { x: C.x + (i % 2 ? 1 : -1) * FS * 0.02 });
    mon.go(900, { r: -6, sx: 0.95 }, 'ease-out'); mon.go(1400, { r: -10, sx: 0.9, b: 1.4 }, 'ease-in');
    // The beat.
    tl.key(c.lines, 1250, { opacity: 0.55 }); tl.key(c.lines, 1300, { opacity: 0 });
    tl.key(c.vlines, 1260, { opacity: 0 }); tl.key(c.vlines, 1330, { opacity: 0.8 }); tl.key(c.vlines, 1700, { opacity: 0.8 }); tl.key(c.vlines, 1850, { opacity: 0 });
    const TE = 1480;
    tl.key(orb, TE - 40, { opacity: 1, transform: xf(0, 0, 1.25) }); tl.key(orb, TE, { opacity: 0, transform: xf(0, 0, 1.9) });
    const beam = put(c.fx, 'cine-beam', F.x, F.y, c.vw - F.x + FS * 2, FS * 0.95, true);
    beam.innerHTML = '<i></i>';
    tl.key(beam, TE - 1, { opacity: 0, transform: 'scaleX(0) scaleY(1)' });
    tl.key(beam, TE + 70, { opacity: 1, transform: 'scaleX(1) scaleY(1.2)' }, 'cubic-bezier(.2,.9,.3,1)');
    for (let t = TE + 110, i = 0; t < TE + 420; t += 60, i++) tl.key(beam, t, { opacity: 1, transform: `scaleX(1) scaleY(${i % 2 ? 0.9 : 1.15})` });
    tl.key(beam, TE + 620, { opacity: 0, transform: 'scaleX(1) scaleY(0)' }, 'ease-in');
    for (let i = 0; i < 5; i++) {
      const r = put(c.fx, 'cine-bring', F.x, F.y, FS * 0.4, FS * 1.4), t0 = TE + i * 70;
      tl.key(r, t0, { opacity: 0, transform: 'translateX(0px)' }); tl.key(r, t0 + 30, { opacity: 0.95, transform: `translateX(${FS * 0.2}px)` });
      tl.key(r, t0 + 450, { opacity: 0, transform: `translateX(${c.vw - F.x + FS}px)` }, 'ease-in');
    }
    const boom = put(c.fx, 'cine-boom', F.x + FS * 0.2, F.y, FS * 2.8, FS * 2.8);
    tl.key(boom, TE - 1, { opacity: 0, transform: 'scale(.1)' }); tl.key(boom, TE + 20, { opacity: 1, transform: 'scale(.3)' });
    tl.key(boom, TE + 240, { opacity: 1, transform: 'scale(1)' }, 'cubic-bezier(.1,.8,.3,1)'); tl.key(boom, TE + 520, { opacity: 0, transform: 'scale(1.1)' });
    negative(c, TE, 70); flash(c, TE, 0.9, 50, 320); shake(c, TE, 600, FS * 0.2);
    impact(c, TE, { x: M.x - FS * 0.1, y: M.y }, 180, 2, 'blue');
    for (let t = TE, i = 0; t < TE + 420; t += 50, i++) mon.go(t, { x: M.x + FS * (0.55 + (i % 2 ? 0.06 : 0)), r: -20, sx: 0.85, b: i % 2 ? 5 : 2, sat: i % 2 ? 0 : 0.6 });
    mon.go(TE + 760, { x: M.x, r: 0, sx: 1, b: 1, sat: 1 }, 'cubic-bezier(.2,.7,.3,1)');
    if (c.dmg) damage(c, TE + 120, { x: M.x + FS * 0.3, y: M.y - FS * 1.4 }, '-' + c.dmg);
    // The kick slides you back.
    me.go(TE, { x: C.x }); me.go(TE + 40, { x: C.x - FS * 0.3, r: -10, b: 1.6 }, 'ease-out');
    me.go(TE + 420, { x: C.x - FS * 1.3, r: -6, b: 1 }, 'cubic-bezier(.1,.8,.3,1)');
    dustAt(c, TE + 40, { x: C.x - FS * 0.2, y: C.y + FS * 0.45 }, 7, 1);
    me.go(TE + 800, { x: P.x, y: P.y, r: 0, g: 8, sy: 1 }, 'cubic-bezier(.4,0,.2,1)');
    return { end: TE + 950, me: me.p, mon: mon.p };
  }

  // Reactor: Overload's unstable blast is still crackling in front of you. Your Guard snaps shut around it like the
  // core of a reactor, rings of wind spin up around the core, and all that power drains back into you as healing.
  function buildReactor(c) {
    const { tl, R, FS, P, M, me, mon } = comboSetup(c);
    const F = { x: P.x + FS * 0.95, y: P.y - FS * 0.2 };
    const orb = put(c.fx, 'cine-orb big', F.x, F.y, FS * 0.9, FS * 0.9);
    tl.key(orb, 420, { opacity: 0, transform: xf(0, 0, 0.3) }); tl.key(orb, 600, { opacity: 1, transform: xf(0, 0, 1) }, 'ease-out');
    for (let t = 640, i = 0; t < 1040; t += 45, i++) tl.key(orb, t, { opacity: 1, transform: xf((R() - 0.5) * FS * 0.1, (R() - 0.5) * FS * 0.1, i % 2 ? 0.9 : 1.18) });
    crackle(c, F, 6, 600, 450, 0.6);
    shake(c, 600, 440, FS * 0.04);
    me.go(470, { x: P.x - FS * 0.1, r: -8, b: 1.2 }, 'ease-out');
    // The Guard snaps shut around it.
    const TS = 1060;
    me.go(900, { x: P.x, r: 0, b: 1, sy: 0.92 }); me.go(TS, { sy: 1.04, g: 20 }, 'ease-out');
    const sh = put(c.fx, 'cine-shield', F.x, F.y, FS * 1.35, FS * 1.35);
    tl.key(sh, TS - 140, { opacity: 0, transform: 'scale(1.9)' }); tl.key(sh, TS, { opacity: 1, transform: 'scale(1)' }, 'cubic-bezier(.2,.9,.3,1)');
    flash(c, TS, 0.35, 0, 150); shake(c, TS, 160, FS * 0.07); impact(c, TS, F, 180, 0.8, 'blue');
    tl.key(orb, TS, { opacity: 1, transform: xf(0, 0, 0.8) });
    // The core hums: rings spin up around it.
    [[-28, 1.75], [28, 2], [90, 2.25]].forEach(([tilt, k], i) => {
      const r = put(c.fx, 'cine-swirl', F.x, F.y, FS * k, FS * k);
      const tf = (s, a) => `rotate(${tilt}deg) scaleY(.34) rotate(${a}deg) scale(${s})`;
      tl.key(r, TS + 40 + i * 60, { opacity: 0, transform: tf(0.4, 0) });
      tl.key(r, TS + 200 + i * 60, { opacity: 1, transform: tf(1, 160) }, 'ease-out');
      tl.key(r, 1950, { opacity: 1, transform: tf(1, 160 + 1300 * (i % 2 ? -1 : 1)) });
      tl.key(r, 2150, { opacity: 0, transform: tf(0.2, 160 + 1500 * (i % 2 ? -1 : 1)) }, 'ease-in');
    });
    for (let t = TS + 100, i = 0; t < 1900; t += 90, i++) {
      tl.key(sh, t, { opacity: 1, transform: `scale(${i % 2 ? 0.96 : 1.03})` }, 'ease-in-out');
      tl.key(orb, t, { opacity: 1, transform: xf(0, 0, Math.max(0.15, 0.8 - i * 0.07)) }, 'ease-in-out');
    }
    tl.key(sh, 2050, { opacity: 0, transform: 'scale(.3)' }, 'ease-in'); tl.key(orb, 2000, { opacity: 0, transform: xf(0, 0, 0.05) });
    // Its power streams back into you.
    for (let i = 0; i < 22; i++) {
      const m = put(c.fx, 'cine-mote ' + (i % 3 ? 'wind' : 'gold'), F.x, F.y, FS * 0.1, FS * 0.1), t0 = TS + 260 + i * 30;
      const bend = (R() * 2 - 1) * FS * 0.6;
      tl.key(m, t0, { opacity: 0, transform: 'translate(0px,0px)' });
      tl.key(m, t0 + 60, { opacity: 1, transform: `translate(${(P.x - F.x) * 0.3}px,${bend}px)` });
      tl.key(m, t0 + 360, { opacity: 0.2, transform: `translate(${P.x - F.x}px,${P.y - F.y + FS * 0.1}px) scale(.4)` }, 'cubic-bezier(.5,0,.9,.5)');
    }
    me.go(TS + 300, { b: 1.3, g: 26, gc: 'rgba(120,255,190,.95)' }, 'ease-out');
    me.go(1900, { y: P.y - FS * 0.15, b: 1.4, sy: 1.04 }, 'ease-in-out');
    pulse(tl, c.me.glow, [[TS + 260, 0, 0.6], [TS + 500, 1, 1.25], [2100, 1, 1.4], [2500, 0, 1]]);
    const TH = 2000;
    flash(c, TH, 0.25, 0, 200);
    const ring = put(c.fx, 'cine-ring wind', P.x, P.y, FS, FS);
    tl.key(ring, TH - 1, { opacity: 0, transform: 'scale(.4)' }); tl.key(ring, TH, { opacity: 1, transform: 'scale(.5)' });
    tl.key(ring, TH + 500, { opacity: 0, transform: 'scale(2.6)' }, 'cubic-bezier(.1,.7,.3,1)');
    pluses(c, P, 7, TH);
    if (c.extra.heal) damage(c, TH + 60, { x: P.x, y: P.y - FS * 1.25 }, '+' + c.extra.heal, 'heal');
    me.go(TH + 400, { y: P.y, b: 1, sy: 1, g: 12 }, 'cubic-bezier(.4,0,.2,1)');
    mon.go(TS); mon.go(TS + 120, { x: M.x + FS * 0.12, r: 8 }, 'ease-out'); mon.go(TS + 500, { x: M.x, r: 0 }, 'ease-in-out');
    return { end: TH + 650, me: me.p, mon: mon.p };
  }

  // ---------- more secrets (Phantom Rush, Judgement Bolt, Big Bang, Checkmate) ----------

  // Phantom Rush (Strike, Strike, Finisher): two quick cuts, then you move so fast you vanish. Five of you hang in
  // the air around the monster, perfectly still. Then all five strike at once, and you're standing behind it.
  function buildPhantom(c) {
    const { tl, R, FS, P, M, me, mon, sP } = comboSetup(c);
    const burst = c.extra.burst || [c.dmg];
    const C = dashCut(c, me, mon, P, M, 620, -28, 0.8);
    me.go(720, { x: C.x - FS * 0.45, r: -8 }, 'ease-out');
    dashCut(c, me, mon, P, M, 960, 28, 0.9);
    // Gone.
    const TV = 1100;
    me.go(TV, { x: C.x + FS * 0.1, r: 0, sx: 1.4, sy: 0.6, b: 3 }, 'ease-in'); me.go(TV + 40, { o: 0, sx: 1, sy: 1, b: 1 });
    const puff = put(c.fx, 'cine-ring', C.x, C.y, FS * 0.9, FS * 0.9);
    tl.key(puff, TV - 1, { opacity: 0, transform: 'scale(.3)' }); tl.key(puff, TV, { opacity: 1, transform: 'scale(.4)' }); tl.key(puff, TV + 300, { opacity: 0, transform: 'scale(1.8)' }, 'ease-out');
    // Five of you, around it.
    const angs = [-155, -95, -35, 25, 155], Rr = FS * 1.45, TS = 1900;
    const bump = hitCounter(c, TS - 100);
    tl.key(c.vlines, 1500, { opacity: 0 }); tl.key(c.vlines, 1600, { opacity: 0.85 }); tl.key(c.vlines, TS, { opacity: 0.85 }); tl.key(c.vlines, TS + 150, { opacity: 0 });
    tl.key(c.lines, 1450, { opacity: 0.55 }); tl.key(c.lines, 1520, { opacity: 0 });
    angs.forEach((deg, i) => {
      const a = deg * Math.PI / 180, x = M.x + Math.cos(a) * Rr, y = M.y + Math.sin(a) * Rr * 0.8, flip = x > M.x ? -1 : 1;
      const go = phantom(c, x, y, i % 2 ? '' : 'gold'), t0 = TV + 80 + i * 85, th = TS + i * 28;
      go(t0 - 1, 0, 0, 0, flip, 1.3); go(t0 + 60, 0, 0, 0.9, flip, 1, 'ease-out');
      const blink = put(c.fx, 'cine-glint', x, y - FS * 0.3, FS * 0.4, FS * 0.4);
      tl.key(blink, t0, { opacity: 0, transform: 'scale(0) rotate(0deg)' }); tl.key(blink, t0 + 80, { opacity: 1, transform: 'scale(1) rotate(45deg)' }, 'ease-out'); tl.key(blink, t0 + 220, { opacity: 0, transform: 'scale(.2) rotate(90deg)' });
      go(th - 60, 0, 0, 0.9, flip, 1);
      go(th, (M.x - x) * 0.8, (M.y - y) * 0.8, 1, flip, 1, 'cubic-bezier(.7,0,1,.5)');
      go(th + 160, (M.x - x) * 1.25, (M.y - y) * 1.25, 0, flip, 1, 'ease-out');
      streak(c, th - 60, th, { x, y }, { x: M.x, y: M.y }, 0.9, i % 2 ? 'blue' : '');
      impact(c, th, { x: M.x - Math.cos(a) * FS * 0.3, y: M.y - Math.sin(a) * FS * 0.3 }, deg, 0.8, i % 2 ? 'blue' : 'gold');
      tl.cue(th, bump);
      if (burst.length > 1) damage(c, th + 20, { x: M.x + Math.cos(a) * FS * 1.05, y: M.y + Math.sin(a) * FS * 0.75 - FS * 0.2 }, '-' + burst[i], 'small', 260);
    });
    const TE = TS + angs.length * 28 + 60;
    negative(c, TE, 60); flash(c, TE, 0.75, 40, 300); shake(c, TE, 560, FS * 0.2);
    impact(c, TE, M, 200, 2.1);
    [0, 110].forEach(d => {
      const ring = put(c.fx, 'cine-ring', M.x, M.y, FS, FS);
      tl.key(ring, TE + d - 1, { opacity: 0, transform: 'scale(.3)' }); tl.key(ring, TE + d, { opacity: 1, transform: 'scale(.3)' });
      tl.key(ring, TE + d + 550, { opacity: 0, transform: 'scale(3.6)' }, 'cubic-bezier(.1,.7,.3,1)');
    });
    mon.go(TS - 1); mon.go(TS + 40, { b: 2.4, sx: 0.9, sy: 0.9 }, 'ease-out');
    mon.go(TE + 40, { b: 3.2, sx: 1.3, sy: 0.72, r: -8 }, 'ease-out'); mon.go(TE + 480, { b: 1, sx: 1, sy: 1, r: 0 }, 'ease-in-out');
    if (c.dmg) damage(c, TE + 80, { x: M.x, y: M.y - FS * 1.45 }, '-' + c.dmg);
    // You, standing behind it with your back turned.
    const B = { x: M.x + FS * 1.15, y: M.y + FS * 0.05 };
    me.go(TS + 120, { x: B.x, y: B.y, sx: 1, r: 0, o: 0 }); me.go(TS + 180, { o: 1, g: 18 });
    me.go(TE + 450, { sy: 0.92 }, 'ease-out'); me.go(TE + 520, { sy: 1 });
    me.go(TE + 780, { x: M.x, y: M.y - FS * 1.7, r: -200 }, 'cubic-bezier(.2,.7,.5,1)');
    me.go(TE + 1100, { x: P.x, y: P.y, r: -360, g: 8 }, 'cubic-bezier(.5,0,.6,1)');
    me.go(TE + 1180, { sy: 0.86, sx: 1.08 }, 'ease-out'); me.go(TE + 1300, { sy: 1, sx: 1 }, 'ease-in-out');
    return { end: TE + 1400, me: me.p, mon: mon.p };
  }

  // Judgement Bolt (Thunderclap → Finisher): Thunderclap's storm gathers into one huge cloud. You leap up into it in
  // a zig-zag of lightning, the cloud lights up from the inside, and you come down inside a pillar of lightning as wide
  // as the monster, driving it into the ground. Arcs run out along the cracks.
  function buildJudgement(c) {
    const { tl, R, FS, P, M, me, mon, sP } = comboSetup(c);
    storm(c, 380, 3400, [560, 660, 1250, 1320, 1390, 1450, 1500, 1550, 1590]);
    const sky = -FS * 1.6, gY = M.y + FS * 0.25;
    me.go(470, { g: 0 }); me.go(720, { sy: 0.8, sx: 1.12, g: 24, gc: 'rgba(120,190,255,.95)' }, 'ease-out');
    crackle(c, P, 7, 480, 500, 0.6);
    me.go(830, { sy: 1.25, sx: 0.85, y: P.y - FS * 0.3 });
    me.go(1060, { x: (P.x + M.x) / 2, y: sky, sy: 1, sx: 1 }, 'cubic-bezier(.3,0,.8,.6)'); me.go(1061, { o: 0 });
    zigzag(c, 830, 1060, { x: P.x, y: P.y }, { x: (P.x + M.x) / 2, y: 0 }, 0.55, 5);
    // The cloud lights up from inside, brighter and brighter; the monster looks up.
    const glow = put(c.back, 'cine-sky', M.x, c.vh * 0.04, FS * 5, FS * 3);
    tl.key(glow, 1100, { opacity: 0, transform: 'scale(.4)' });
    [[1250, 0.5, 0.7], [1330, 0.15, 0.7], [1420, 0.7, 0.85], [1490, 0.25, 0.85], [1560, 0.9, 1], [1620, 0.5, 1], [1700, 1, 1.15]]
      .forEach(([t, o, s]) => tl.key(glow, t, { opacity: o, transform: `scale(${s})` }));
    mon.go(1150); mon.go(1300, { r: -10, sy: 1.05, y: M.y - FS * 0.05 }, 'ease-out'); mon.go(1700, { r: -6, sy: 1 }, 'ease-in-out');
    for (let t = 1500, i = 0; t < 1880; t += 40, i++) mon.go(t + 220, { x: M.x + (i % 2 ? 1 : -1) * FS * 0.02 });
    shake(c, 1200, 700, p => FS * 0.05 * p, 34);
    // Warning shots: smaller bolts hit the ground around it, closer and closer.
    [[1300, 1.7], [1440, -1.25], [1570, 0.85], [1680, -0.5]].forEach(([t, off], i) => {
      const at = { x: M.x + off * FS, y: gY + FS * 0.35 };
      skyBoltAt(c, at.x, at.y, FS * 0.7, [[t, 1], [t + 40, 0.2], [t + 70, 1], [t + 160, 0]], i % 2 === 1, c.back);
      impact(c, t, { x: at.x, y: at.y - FS * 0.15 }, -90, 0.55, 'blue');
      groundArcAt(c, t + 30, at, off > 0 ? 1 : -1, FS * 0.8);
      flash(c, t, 0.18, 0, 90);
    });
    tl.key(c.vlines, 1750, { opacity: 0 }); tl.key(c.vlines, 1850, { opacity: 0.85 }); tl.key(c.vlines, 2150, { opacity: 0.85 }); tl.key(c.vlines, 2300, { opacity: 0 });
    // The pillar comes down, with you inside it.
    const TI = 2120, TD = 1950;
    const pil = put(c.back, 'cine-pillar blue', M.x, c.vh / 2, FS * 2.6, c.vh * 1.3);
    tl.key(pil, TD - 1, { opacity: 0, transform: 'scaleX(.2)' }); tl.key(pil, TD + 40, { opacity: 0.9, transform: 'scaleX(.5)' });
    tl.key(pil, TI, { opacity: 1, transform: 'scaleX(1)' }, 'ease-out');
    for (let t = TI + 60, i = 0; t < TI + 560; t += 60, i++) tl.key(pil, t, { opacity: 1, transform: `scaleX(${i % 2 ? 0.85 : 1.08})` });
    tl.key(pil, TI + 900, { opacity: 0, transform: 'scaleX(.1)' }, 'ease-in');
    [-0.55, 0, 0.55].forEach((off, j) => skyBoltAt(c, M.x + off * FS, gY, FS * (off ? 1.1 : 1.8),
      j === 1 ? [[TD, 1], [TD + 40, 0.2], [TD + 80, 1], [TI + 300, 1], [TI + 330, 0.2], [TI + 360, 1], [TI + 620, 0]]
        : [[TI - 60 + j * 30, 1], [TI - 20 + j * 30, 0], [TI + 80 + j * 40, 1], [TI + 130 + j * 40, 0], [TI + 300 + j * 50, 1], [TI + 350 + j * 50, 0]], j === 2));
    me.go(TD, { x: M.x, y: sky, o: 1, s: sP * 1.3, r: 0, sy: 1.12, g: 34, gc: 'rgba(170,215,255,1)' });
    tl.key(c.me.comet, TD - 10, { opacity: 0 }); tl.key(c.me.comet, TD + 30, { opacity: 1 }); tl.key(c.me.comet, TI + 60, { opacity: 1 }); tl.key(c.me.comet, TI + 260, { opacity: 0 });
    me.go(TI, { y: gY - FS * 0.85, sy: 0.82 }, 'cubic-bezier(.7,0,1,.5)');
    mon.go(TI - 30, { x: M.x, y: M.y, r: 0 }); mon.go(TI, { y: gY, b: 4, sat: 0, sx: 1.5, sy: 0.55 }, 'cubic-bezier(.7,0,1,.5)');
    negative(c, TI, 80);
    groundSlam(c, TI, { x: M.x, y: gY + FS * 0.45 }, 'blue');
    impact(c, TI, { x: M.x, y: gY - FS * 0.3 }, -90, 2.4, 'blue');
    [1, -1].forEach(dir => { groundArcAt(c, TI + 80, { x: M.x + dir * FS * 0.5, y: gY + FS * 0.45 }, dir, FS * 2.4); groundArcAt(c, TI + 260, { x: M.x + dir * FS * 0.4, y: gY + FS * 0.5 }, dir, FS * 1.8); });
    crackle(c, { x: M.x, y: gY }, 8, TI + 100, 800, 0.75);
    if (c.dmg) damage(c, TI + 140, { x: M.x, y: gY - FS * 1.7 }, '-' + c.dmg);
    for (let t = TI + 380, i = 0; t < TI + 1000; t += 50, i++) mon.go(t, { y: M.y, sx: 1, sy: 1, b: i % 2 ? 4 : 1.4, sat: i % 2 ? 0 : 0.6, x: M.x + (i % 2 ? 1 : -1) * FS * 0.04 });
    mon.go(TI + 1060, { b: 1, sat: 1, x: M.x });
    me.go(TI + 60, { y: gY - FS * 0.95, sy: 0.8 });
    me.go(TI + 360, { x: (M.x + P.x) / 2, y: gY - FS * 2, r: -200, sy: 1, s: sP * 1.05 }, 'cubic-bezier(.2,.7,.5,1)');
    me.go(TI + 720, { x: P.x, y: P.y, r: -360, s: sP }, 'cubic-bezier(.5,0,.6,1)');
    me.go(TI + 800, { sy: 0.86, sx: 1.08 }, 'ease-out'); me.go(TI + 940, { sy: 1, sx: 1, g: 10 }, 'ease-in-out');
    return { end: TI + 1250, me: me.p, mon: mon.p };
  }

  // Big Bang (Overload → Finisher): Overload's two orbs swing back around you, and the light of the whole screen
  // pours into them until they melt into one orb bigger than you, held up over your head. You hurl it. Where it lands,
  // everything goes white, and the blast rolls back over you too.
  function buildBigbang(c) {
    const { tl, R, FS, P, M, me, mon, sP } = comboSetup(c);
    const O = { x: P.x + FS * 0.1, y: P.y - FS * 1.35 };
    // The two orbs, circling up to meet over your head.
    ['', ' gold'].forEach((cls, j) => {
      const o = put(c.fx, 'cine-orb' + cls, O.x, O.y, FS * 0.45, FS * 0.45);
      tl.key(o, 430 + j * 100, { opacity: 0, transform: xf((j ? 1 : -1) * FS, FS * 1.3, 0.2) });
      let a = j * Math.PI;
      for (let t = 540 + j * 100, k = 0; t <= 1100; t += 35, k++) {
        a += 0.33; const rr = FS * Math.max(0.05, 0.9 - (t - 540) / 620);
        tl.key(o, t, { opacity: 1, transform: xf(Math.cos(a) * rr, Math.sin(a) * rr * 0.4 + Math.max(0, 1 - (t - 540) / 400) * FS * 0.8, 1) });
      }
      tl.key(o, 1140, { opacity: 0, transform: xf(0, 0, 0.4) });
    });
    me.go(470, { g: 0 }); me.go(800, { sy: 1.12, sx: 0.94, r: 0, g: 24 }, 'ease-out');
    // One orb, swelling as the screen's light drains into it.
    const ball = put(c.fx, 'cine-ball', O.x, O.y, FS * 0.9, FS * 0.9);
    ball.innerHTML = '<i></i><i></i><i></i>';
    tl.key(ball, 1100, { opacity: 0, transform: xf(0, 0, 0.3) }); tl.key(ball, 1180, { opacity: 1, transform: xf(0, 0, 0.55) }, 'ease-out');
    const TT = 2250;
    for (let t = 1220, i = 0; t < TT - 160; t += 45, i++) {
      const s = 0.6 + 0.95 * smooth(Math.min(1, (t - 1220) / (TT - 1500)));
      // Its bottom edge stays just over your head while it grows.
      tl.key(ball, t, { opacity: 1, transform: xf((R() - 0.5) * FS * 0.05, P.y - FS * 0.6 - FS * 0.45 * s - O.y, s + (i % 2 ? 0.04 : 0)) });
    }
    const top = { x: O.x, y: P.y - FS * 1.3 };
    converge(c, 1150, 40, top, 22);
    crackle(c, top, 7, 1300, 800, 0.85);
    shake(c, 1200, TT - 1200, p => FS * (0.01 + 0.07 * p), 34);
    tl.key(c.lines, 1250, { opacity: 0.55 }); tl.key(c.lines, 1400, { opacity: 0.85 }); tl.key(c.lines, TT, { opacity: 0.85 }); tl.key(c.lines, TT + 120, { opacity: 0 });
    for (let t = 1250, i = 0; t < TT - 150; t += 40, i++) me.go(t, { x: P.x + (i % 2 ? 1 : -1) * FS * 0.025, sy: 1.08, b: 1.2 });
    mon.go(1300); mon.go(1500, { x: M.x + FS * 0.15, r: 10, sy: 0.92 }, 'ease-out');
    // The throw.
    me.go(TT - 150, { x: P.x - FS * 0.1, sy: 1.18, r: -12 }, 'ease-out'); me.go(TT, { x: P.x + FS * 0.2, sy: 0.9, r: 14 }, 'cubic-bezier(.6,0,.4,1)');
    const TE = TT + 320, Hit = { x: M.x - FS * 0.2, y: M.y };
    tl.key(ball, TT - 100, { opacity: 1, transform: xf(0, P.y - FS * 0.6 - FS * 0.45 * 1.6 - O.y, 1.6) });
    tl.key(ball, TT + 120, { opacity: 1, transform: xf((Hit.x - O.x) * 0.45, -FS * 0.4, 1.5) }, 'ease-out');
    tl.key(ball, TE, { opacity: 1, transform: xf(Hit.x - O.x, Hit.y - O.y, 1.5) }, 'ease-in');
    tl.key(ball, TE + 20, { opacity: 0, transform: xf(Hit.x - O.x, Hit.y - O.y, 2.4) });
    mon.go(TE - 200, { x: M.x + FS * 0.2, r: 14, sy: 0.88, sx: 1.08 }, 'ease-in-out');
    // White-out.
    const big = Math.max(c.vw, c.vh) * 1.8;
    const dome = put(c.fx, 'cine-dome', M.x, M.y, big, big);
    tl.key(dome, TE - 1, { opacity: 0, transform: 'scale(0)' }); tl.key(dome, TE, { opacity: 1, transform: 'scale(.04)' });
    tl.key(dome, TE + 320, { opacity: 1, transform: 'scale(.55)' }, 'cubic-bezier(.1,.8,.3,1)');
    tl.key(dome, TE + 900, { opacity: 0, transform: 'scale(.75)' }, 'ease-in');
    const rays = put(c.back, 'cine-rays', M.x, M.y, big, big);
    rays.innerHTML = '<i></i>';
    tl.key(rays, TE, { opacity: 0, transform: 'scale(.3)' }); tl.key(rays, TE + 160, { opacity: 0.95, transform: 'scale(1)' }, 'ease-out');
    tl.key(rays, TE + 1100, { opacity: 0, transform: 'scale(1.2)' });
    [0, 110, 220, 330].forEach((d, i) => {
      const ring = put(c.fx, 'cine-ring' + (i % 2 ? ' blue' : ''), M.x, M.y, FS, FS);
      tl.key(ring, TE + d - 1, { opacity: 0, transform: 'scale(.2)' }); tl.key(ring, TE + d, { opacity: 1, transform: 'scale(.3)' });
      tl.key(ring, TE + d + 800, { opacity: 0, transform: `scale(${big / FS * 0.6})` }, 'cubic-bezier(.1,.7,.3,1)');
    });
    negative(c, TE, 90); flash(c, TE + 60, 1, 260, 500); shake(c, TE, 1000, FS * 0.26);
    impact(c, TE, Hit, 180, 2.4);
    for (let t = TE, i = 0; t < TE + 700; t += 50, i++) mon.go(t, { x: M.x + FS * 0.4 + (i % 2 ? 1 : -1) * FS * 0.06, r: -18 + (i % 2) * 8, b: i % 2 ? 6 : 2, sat: i % 2 ? 0 : 0.4, sx: 1, sy: 1 });
    mon.go(TE + 820, { x: M.x, r: 0, b: 0.7, sat: 0.5 }, 'cubic-bezier(.2,.7,.3,1)');
    mon.go(TE + 1200, { r: -6, b: 0.85, sat: 0.8 }, 'ease-in-out'); mon.go(TE + 1450, { r: 3, b: 1, sat: 1 }, 'ease-in-out');
    if (c.dmg) damage(c, TE + 340, { x: M.x, y: M.y - FS * 1.45 }, '-' + c.dmg);
    // The backlash.
    const wave = put(c.fx, 'cine-wave', M.x - FS * 0.6, M.y, FS * 0.9, FS * 3);
    tl.key(wave, TE + 100, { opacity: 0, transform: 'translateX(0px)' }); tl.key(wave, TE + 140, { opacity: 1, transform: 'translateX(0px)' });
    tl.key(wave, TE + 360, { opacity: 0.95, transform: `translateX(${P.x - M.x + FS * 0.2}px)` }, 'ease-in'); tl.key(wave, TE + 520, { opacity: 0, transform: `translateX(${P.x - M.x - FS * 0.7}px)` });
    me.go(TE + 350, { x: P.x + FS * 0.2, r: 0, sy: 1 }); me.go(TE + 400, { x: P.x - FS * 0.6, r: -22, b: 2.2, g: 20, gc: 'rgba(255,80,80,.9)' }, 'ease-out');
    me.go(TE + 900, { x: P.x, r: 0, b: 1, g: 0 }, 'cubic-bezier(.2,.7,.3,1)');
    if (c.extra.recoil) damage(c, TE + 400, { x: P.x, y: P.y - FS * 1 }, '-' + c.extra.recoil, 'hurt');
    for (let i = 0; i < 10; i++) {
      const sm = put(c.fx, 'cine-smoke', M.x + (R() * 2 - 1) * FS * 0.7, M.y + (R() * 2 - 1) * FS * 0.4, FS * (0.6 + R() * 0.5), FS * (0.6 + R() * 0.5));
      const t = TE + 700 + R() * 250;
      tl.key(sm, t, { opacity: 0, transform: 'translateY(0px) scale(.4)' });
      tl.key(sm, t + 220, { opacity: 0.75, transform: `translateY(${-FS * 0.2}px) scale(1)` }, 'ease-out');
      tl.key(sm, t + 900, { opacity: 0, transform: `translateY(${-FS * 0.8}px) scale(1.7)` }, 'ease-out');
    }
    return { end: TE + 1550, me: me.p, mon: mon.p };
  }

  // Checkmate (Counter → Finisher): it lunges again and your Guard turns it aside. Before it can recover, four
  // mirrors slam down around it and box it in: nowhere left to go. You come straight down on it from above, and
  // the box shatters with it.
  function buildCheckmate(c) {
    const { tl, R, FS, P, M, me, mon, sP } = comboSetup(c);
    // The parry.
    const sh = put(c.fx, 'cine-shield', P.x, P.y, FS * 1.7, FS * 1.7);
    [[470, 0, 0.5], [620, 1, 1.06], [720, 0.9, 1], [890, 0.9, 1], [920, 1, 1.16], [1060, 0.95, 1], [1200, 0, 1.4]]
      .forEach(([t, o, k]) => tl.key(sh, t, { opacity: o, transform: `scale(${k})` }, 'ease-out'));
    me.go(500, { sy: 0.93, r: -4 });
    const hitX = P.x + FS * 0.85;
    mon.go(560); mon.go(760, { x: M.x + FS * 0.3, r: 14, sy: 0.9 }, 'ease-out');
    mon.go(900, { x: hitX + FS * 0.45, r: -18, sy: 1.05 }, 'cubic-bezier(.6,0,1,.6)');
    streak(c, 780, 900, { x: M.x + FS * 0.6, y: M.y }, { x: hitX + FS * 0.8, y: M.y }, 0.7);
    impact(c, 900, { x: hitX, y: P.y }, 180, 1.1, 'blue');
    flash(c, 900, 0.3, 0, 130); shake(c, 900, 170, FS * 0.06);
    me.go(900, { x: P.x - FS * 0.08 }); me.go(1020, { x: P.x, sy: 1, r: 0 });
    mon.go(1160, { x: M.x, y: M.y, r: 380, b: 1.4, sy: 1 }, 'cubic-bezier(.2,.8,.3,1)');
    mon.go(1220, { r: 360, b: 1 });
    // The box: four mirrors slam in from the four sides.
    const box = [[-1, 0, 1220], [1, 0, 1300], [0, -1, 1380], [0, 1, 1460]];
    const walls = box.map(([dx, dy, t], i) => {
      const at = { x: M.x + dx * FS * 0.95, y: M.y + dy * FS * 0.95 }, from = { x: dx * c.vw * 0.6, y: dy * c.vh * 0.6 + (dx ? -c.vh * 0.3 : 0) };
      const w = put(c.fx, 'cine-shield mirror', at.x, at.y, FS * (dx ? 0.42 : 1.5), FS * (dx ? 1.5 : 0.42));
      tl.key(w, t - 140, { opacity: 0, transform: xf(from.x, from.y, 1) });
      tl.key(w, t - 130, { opacity: 1, transform: xf(from.x, from.y, 1) });
      tl.key(w, t, { opacity: 1, transform: xf(0, 0, 1) }, 'cubic-bezier(.6,0,1,.5)');
      tl.key(w, t + 60, { opacity: 1, transform: xf(0, 0, 1.08) }); tl.key(w, t + 160, { opacity: 1, transform: xf(0, 0, 1) });
      impact(c, t, at, dx ? (dx > 0 ? 0 : 180) : (dy > 0 ? 90 : -90), 0.6, 'blue');
      shake(c, t, 75, FS * 0.06);
      mon.go(t + 1); mon.go(t + 40, { x: M.x - dx * FS * 0.08, y: M.y - dy * FS * 0.08, b: 1.5, r: 360 + (i % 2 ? 8 : -8) }, 'ease-out'); mon.go(t + 75, { x: M.x, y: M.y, b: 1 });
      return { w, at };
    });
    // Locked: a gold ring closes in around it.
    const lock = put(c.fx, 'cine-ring', M.x, M.y, FS * 1.4, FS * 1.4);
    tl.key(lock, 1520, { opacity: 0, transform: 'scale(3)' }); tl.key(lock, 1700, { opacity: 1, transform: 'scale(1)' }, 'cubic-bezier(.6,0,.3,1)');
    tl.key(lock, 1760, { opacity: 1, transform: 'scale(1.06)' }); tl.key(lock, 1860, { opacity: 1, transform: 'scale(1)' });
    for (let t = 1560, i = 0; t < 1960; t += 45, i++) mon.go(t + 50, { x: M.x + (i % 2 ? 1 : -1) * FS * 0.025, r: 360 + (i % 2 ? 4 : -4) });
    // Up, and straight down on it.
    me.go(1300, { sy: 0.82, sx: 1.1 }, 'ease-out');
    me.go(1560, { x: (P.x + M.x) / 2, y: -FS * 1.6, sy: 1.2, sx: 0.9 }, 'cubic-bezier(.3,0,.8,.6)'); me.go(1561, { o: 0, sy: 1, sx: 1 });
    streak(c, 1340, 1560, { x: P.x, y: P.y }, { x: (P.x + M.x) / 2, y: 0 }, 0.9);
    tl.key(c.vlines, 1700, { opacity: 0 }); tl.key(c.vlines, 1800, { opacity: 0.85 }); tl.key(c.vlines, 2080, { opacity: 0.85 }); tl.key(c.vlines, 2250, { opacity: 0 });
    const gl = put(c.fx, 'cine-glint', M.x, Math.max(c.vh * 0.08, FS * 0.4), FS * 0.8, FS * 0.8);
    tl.key(gl, 1700, { opacity: 0, transform: 'rotate(0deg) scale(0)' }); tl.key(gl, 1820, { opacity: 1, transform: 'rotate(45deg) scale(1)' }, 'ease-out');
    tl.key(gl, 1960, { opacity: 0, transform: 'rotate(90deg) scale(.2)' }, 'ease-in');
    const TI = 2080, gY = M.y + FS * 0.2;
    me.go(1900, { x: M.x, y: -FS * 1.6, o: 1, s: sP * 1.25, r: 0, sy: 1.1, g: 30 });
    tl.key(c.me.comet, 1890, { opacity: 0 }); tl.key(c.me.comet, 1930, { opacity: 1 }); tl.key(c.me.comet, TI + 40, { opacity: 1 }); tl.key(c.me.comet, TI + 240, { opacity: 0 });
    me.go(TI, { y: gY - FS * 0.85, sy: 0.82 }, 'cubic-bezier(.7,0,1,.5)');
    mon.go(TI - 30, { x: M.x, y: M.y, r: 360 }); mon.go(TI, { y: gY, b: 3, sx: 1.45, sy: 0.6 }, 'cubic-bezier(.7,0,1,.5)');
    walls.forEach(({ w, at }) => {
      tl.key(w, TI - 1, { opacity: 1, transform: xf(0, 0, 1) }); tl.key(w, TI, { opacity: 0, transform: xf(0, 0, 1.3) });
      for (let i = 0; i < 5; i++) {
        const a = Math.atan2(at.y - M.y, at.x - M.x) + (R() - 0.5) * 1.4, d = FS * (0.9 + R() * 1.4), sz = FS * (0.1 + R() * 0.14);
        const sd = put(c.fx, 'cine-shard', at.x, at.y, sz, sz * 1.4);
        tl.key(sd, TI - 1, { opacity: 0, transform: 'translate(0px,0px) rotate(0deg)' }); tl.key(sd, TI, { opacity: 1, transform: 'translate(0px,0px) rotate(0deg)' });
        tl.key(sd, TI + 650, { opacity: 0, transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d + FS * 0.5}px) rotate(${(R() * 2 - 1) * 600}deg)` }, 'cubic-bezier(.1,.7,.4,1)');
      }
    });
    tl.key(lock, TI - 1, { opacity: 1, transform: 'scale(1)' }); tl.key(lock, TI + 400, { opacity: 0, transform: 'scale(3.5)' }, 'cubic-bezier(.1,.7,.3,1)');
    negative(c, TI, 60);
    groundSlam(c, TI, { x: M.x, y: gY + FS * 0.45 });
    impact(c, TI, { x: M.x, y: gY - FS * 0.3 }, -90, 2.1);
    if (c.dmg) damage(c, TI + 120, { x: M.x, y: gY - FS * 1.6 }, '-' + c.dmg);
    mon.go(TI + 400, { y: M.y, sx: 1.1, sy: 0.9, b: 1.3 }, 'ease-out'); mon.go(TI + 750, { sx: 1, sy: 1, b: 1 }, 'ease-in-out');
    mon.go(TI + 950, { r: 368 }, 'ease-in-out'); mon.go(TI + 1150, { r: 355 }, 'ease-in-out');
    me.go(TI + 60, { y: gY - FS * 0.95, sy: 0.8 });
    me.go(TI + 340, { x: (M.x + P.x) / 2, y: gY - FS * 1.9, r: -200, sy: 1, s: sP * 1.05 }, 'cubic-bezier(.2,.7,.5,1)');
    me.go(TI + 680, { x: P.x, y: P.y, r: -360, s: sP }, 'cubic-bezier(.5,0,.6,1)');
    me.go(TI + 760, { sy: 0.86, sx: 1.08 }, 'ease-out'); me.go(TI + 900, { sy: 1, sx: 1, g: 10 }, 'ease-in-out');
    return { end: TI + 1250, me: me.p, mon: mon.p };
  }

  // ---------- charged moves (about 2.5 to 3 seconds each) ----------
  // While you're overcharged, Strike, Blast and Guard each have a charged version. Each scene starts the same way:
  // the big cut-in with your portrait, and the extra (fourth) energy pip lighting up under you and bursting into you.
  // Second Wind's charge is gold energy; Chain Lightning's is lightning.
  function chargedSetup(c, volt) {
    const { tl, FS, cx, cy } = c;
    const sP = FS / c.me.w, sM = (FS * 1.1) / c.mon.w;
    const P = { x: cx - c.D, y: cy + FS * 0.05 }, M = { x: cx + c.D, y: cy };
    const me = mover(tl, c.me.el, { x: c.me.x, y: c.me.y, gc: volt ? 'rgba(120,190,255,.95)' : 'rgba(255,200,60,.95)' });
    const mon = mover(tl, c.mon.el, { x: c.mon.x, y: c.mon.y, gc: 'rgba(255,255,255,.8)' });
    intro(c, P, M, sP, sM, me, mon, 0.6);
    tl.key(c.skipEl, 600, { opacity: 0 }); tl.key(c.skipEl, 800, { opacity: 0.75 });
    banner(c, 380, 1150, c.name, volt ? 'volt' : 'ultra');
    extraPip(c, { x: P.x, y: P.y + FS * 0.85 }, 400, volt, P);
    pulse(tl, c.me.glow, [[420, 0, 0.6], [900, 1, 1.25], [1300, 0.8, 1]]);
    return { tl, R: c.R, FS, P, M, me, mon, sP };
  }
  // The extra energy pip: it glows under you, swells, and bursts into motes that pour into you.
  function extraPip(c, at, t, volt, P) {
    const { tl, FS, R } = c;
    const pip = put(c.fx, 'cine-pips', at.x, at.y, FS * 0.3, FS * 0.12);
    pip.innerHTML = `<i class="extra${volt ? ' volt' : ''}"></i>`;
    tl.key(pip, t, { opacity: 0, transform: 'scale(.5)' });
    tl.key(pip, t + 150, { opacity: 1, transform: 'scale(1.7)' }, 'cubic-bezier(.2,.9,.3,1.3)');
    tl.key(pip, t + 300, { opacity: 1, transform: 'scale(1.2)' });
    tl.key(pip, t + 480, { opacity: 1, transform: 'scale(2.1)' }, 'ease-in');
    tl.key(pip, t + 540, { opacity: 0, transform: 'scale(0)' });
    for (let k = 0; k < 7; k++) {
      const m = put(c.fx, 'cine-mote' + (volt ? '' : ' gold'), at.x, at.y, FS * 0.1, FS * 0.1), t0 = t + 500 + k * 18;
      tl.key(m, t0, { opacity: 0, transform: 'translate(0px,0px)' });
      tl.key(m, t0 + 40, { opacity: 1, transform: `translate(${(R() * 2 - 1) * FS * 0.45}px,${-FS * 0.15}px)` });
      tl.key(m, t0 + 360, { opacity: 0, transform: `translate(${P.x - at.x}px,${P.y - at.y}px) scale(.4)` }, 'cubic-bezier(.5,0,.9,.5)');
    }
    if (volt) crackle(c, at, 4, t + 460, 200, 0.3);
  }
  // A "Stunned!" tag and dizzy stars over the monster from t.
  function stunTag(c, M, t) {
    const { tl, FS } = c;
    const dz = put(c.fx, 'cine-dizzy', M.x, M.y - FS * 0.75, FS * 0.9, FS * 0.3);
    dz.innerHTML = '<i><b></b><b></b><b></b></i>';
    tl.key(dz, t - 100, { opacity: 0 }); tl.key(dz, t, { opacity: 1 });
    const tag = put(c.fx, 'cine-tag', M.x, M.y + FS * 0.95, FS * 2.4, FS * 0.4);
    tag.textContent = 'Stunned!';
    tag.style.fontSize = Math.max(14, FS * 0.2) + 'px';
    tl.key(tag, t + 50, { opacity: 0, transform: 'scale(.5)' }); tl.key(tag, t + 200, { opacity: 1, transform: 'scale(1.15)' }, 'ease-out'); tl.key(tag, t + 300, { opacity: 1, transform: 'scale(1)' });
  }
  // The monster jolting with electricity from t0 to t1.
  function zapped(c, mon, M, t0, t1) {
    for (let t = t0, i = 0; t < t1; t += 50, i++) mon.go(t, { b: i % 2 ? 6 : 1.6, sat: i % 2 ? 0 : 0.5, x: M.x + (i % 2 ? 1 : -1) * c.FS * 0.04, r: (i % 3 - 1) * 6 });
    mon.go(t1 + 60, { b: 1, sat: 1, x: M.x, r: 0 });
  }

  // Energy Slash (charged Strike): the energy gathers into a blade over your head. You dash straight through the
  // monster; one huge cut hangs in the air across it. A beat of stillness, back turned… then the cut blows open.
  function buildEslash(c) {
    const { tl, R, FS, P, M, me, mon } = chargedSetup(c, false);
    const H = { x: P.x + FS * 0.75, y: P.y - FS * 0.45 };
    converge(c, 650, 14, H, 22);
    me.go(650, { sy: 0.9, r: -6, g: 10 }); me.go(950, { sy: 1.04, r: -10, g: 26 }, 'ease-out');
    const blade = put(c.fx, 'cine-cut blade', H.x, H.y, FS * 1.9, Math.max(6, FS * 0.12));
    const bt = (sx, r, sy = 1) => `rotate(${r}deg) scaleX(${sx}) scaleY(${sy})`;
    tl.key(blade, 799, { opacity: 0, transform: bt(0, -40) });
    tl.key(blade, 820, { opacity: 1, transform: bt(0.1, -40) });
    tl.key(blade, 1050, { opacity: 1, transform: bt(1, -40, 1.4) }, 'cubic-bezier(.2,.9,.3,1)');
    for (let t = 1100, i = 0; t < 1300; t += 50, i++) tl.key(blade, t, { opacity: 1, transform: bt(1, -40, i % 2 ? 1.1 : 1.6) });
    tl.key(blade, 1380, { opacity: 1, transform: bt(1.2, 15, 1.4) }, 'cubic-bezier(.7,0,.3,1)');
    tl.key(blade, 1420, { opacity: 0, transform: bt(1.4, 18, 0.3) });
    // The dash.
    const TD = 1400, B = { x: M.x + FS * 1.25, y: M.y + FS * 0.12 };
    me.go(1300, { sy: 0.84, sx: 1.08, r: 0 });
    me.go(1340, { sy: 1, sx: 1, r: 14 });
    me.go(TD, { x: B.x, y: B.y }, 'cubic-bezier(.7,0,.3,1)');
    streak(c, 1340, TD, { x: P.x, y: P.y }, B, 1.8);
    const cut = put(c.fx, 'cine-cut big', M.x, M.y, FS * 3.6, Math.max(6, FS * 0.1));
    const rt = (sx, sy = 1) => `rotate(-18deg) scaleX(${sx}) scaleY(${sy})`;
    tl.key(cut, TD - 21, { opacity: 0, transform: rt(0) });
    tl.key(cut, TD, { opacity: 1, transform: rt(0.5) });
    tl.key(cut, TD + 120, { opacity: 1, transform: rt(1) }, 'ease-out');
    tl.key(cut, 1820, { opacity: 0.85, transform: rt(1, 0.8) });
    tl.key(cut, 1880, { opacity: 1, transform: rt(1.2, 5) }, 'ease-out');
    tl.key(cut, 2250, { opacity: 0, transform: rt(1.35, 0.3) }, 'ease-out');
    mon.go(TD); mon.go(TD + 40, { b: 2.4, x: M.x - FS * 0.08, r: 6 }, 'ease-out'); mon.go(TD + 200, { b: 1.2, x: M.x, r: 4 });
    shake(c, TD, 120, FS * 0.06); flash(c, TD, 0.3, 0, 120);
    // Stillness: the lines stop, you stand with your back to it, the energy still glowing.
    me.go(TD + 120, { x: B.x + FS * 0.2, r: -4 }, 'ease-out'); me.go(TD + 300, { sy: 0.92, r: 0 }); me.go(1840, { sy: 1 });
    tl.key(c.lines, TD + 60, { opacity: 0.55 }); tl.key(c.lines, TD + 140, { opacity: 0 }); tl.key(c.lines, 1880, { opacity: 0 }); tl.key(c.lines, 1920, { opacity: 0.6 });
    const TB = 1880;
    negative(c, TB, 60); flash(c, TB, 0.75, 40, 320); shake(c, TB, 520, FS * 0.2);
    impact(c, TB, M, 160, 2.1); impact(c, TB + 80, { x: M.x - FS * 0.3, y: M.y + FS * 0.12 }, -20, 1.2);
    for (let i = 0; i < 10; i++) {
      const a = (-18 + (i % 2 ? 0 : 180)) * Math.PI / 180 + (R() - 0.5) * 0.5, len = FS * (1 + R() * 1.4);
      const sp = put(c.fx, 'cine-spk', M.x, M.y, FS * 0.5, Math.max(2, FS * 0.04), true);
      tl.key(sp, TB - 1, { opacity: 0, transform: `rotate(${a}rad) translateX(0px)` });
      tl.key(sp, TB, { opacity: 1, transform: `rotate(${a}rad) translateX(0px)` });
      tl.key(sp, TB + 380, { opacity: 0, transform: `rotate(${a}rad) translateX(${len}px) scaleX(.2)` }, 'cubic-bezier(.1,.8,.3,1)');
    }
    mon.go(TB); mon.go(TB + 40, { b: 3.2, sx: 1.25, sy: 0.78, r: -12, x: M.x + FS * 0.2 }, 'ease-out');
    mon.go(TB + 480, { b: 1, sx: 1, sy: 1, r: 0, x: M.x }, 'ease-in-out');
    if (c.dmg) damage(c, TB + 80, { x: M.x, y: M.y - FS * 1.35 }, '-' + c.dmg);
    // Home again in a flip over the top of it.
    me.go(2100, { x: B.x + FS * 0.1, r: 0 });
    me.go(2300, { x: (B.x + P.x) / 2, y: P.y - FS * 1.3, r: -200 }, 'cubic-bezier(.2,.7,.5,1)');
    me.go(2560, { x: P.x, y: P.y, r: -360, g: 8 }, 'cubic-bezier(.5,0,.6,1)');
    return { end: 2700, me: me.p, mon: mon.p };
  }

  // Energy Cannon (charged Blast): a ball of energy swells in front of you, drinking in light from all over the screen,
  // and fires as a beam that swallows the monster and pushes it back, then blows up.
  function buildEcannon(c) {
    const { tl, R, FS, P, M, me, mon } = chargedSetup(c, false);
    const B = { x: P.x + FS * 0.8, y: P.y - FS * 0.12 };
    me.go(600, { x: P.x - FS * 0.1, sy: 0.93, r: -6, g: 14 }, 'ease-out');
    const orb = put(c.fx, 'cine-orb big', B.x, B.y, FS * 1.05, FS * 1.05);
    tl.key(orb, 600, { opacity: 0, transform: 'scale(.1)' });
    tl.key(orb, 1250, { opacity: 1, transform: 'scale(1)' }, 'cubic-bezier(.3,0,.4,1)');
    for (let t = 1290, i = 0; t < 1440; t += 40, i++) tl.key(orb, t, { opacity: 1, transform: `translate(${(R() - 0.5) * FS * 0.06}px,${(R() - 0.5) * FS * 0.06}px) scale(${i % 2 ? 0.92 : 1.2})` });
    tl.key(orb, 1460, { opacity: 1, transform: 'scale(.8)' });
    tl.key(orb, 1520, { opacity: 0.9, transform: 'scale(1.3)' });
    tl.key(orb, 2300, { opacity: 0.9, transform: 'scale(1.1)' }); tl.key(orb, 2450, { opacity: 0, transform: 'scale(.3)' }, 'ease-in');
    converge(c, 620, 22, B, 28);
    negative(c, 1450, 50);
    // The beam.
    const TF = 1500, len = c.vw - B.x + FS;
    const beam = put(c.back, 'cine-beam gold', B.x, B.y, len, FS * 0.95, true);
    beam.innerHTML = '<i></i>';
    tl.key(beam, TF - 10, { opacity: 0, transform: 'scaleX(0) scaleY(1)' });
    tl.key(beam, TF, { opacity: 1, transform: 'scaleX(.04) scaleY(.6)' });
    tl.key(beam, TF + 110, { opacity: 1, transform: 'scaleX(1) scaleY(1.1)' }, 'cubic-bezier(.2,.9,.3,1)');
    for (let t = TF + 170, i = 0; t < 2300; t += 60, i++) tl.key(beam, t, { opacity: 1, transform: `scaleX(1) scaleY(${i % 2 ? 1 : 1.2})` });
    tl.key(beam, 2450, { opacity: 0, transform: 'scaleX(1) scaleY(0)' }, 'ease-in');
    for (let i = 0; i < 5; i++) {
      const t0 = TF + 60 + i * 150, ring = put(c.fx, 'cine-bring', B.x, B.y, FS * 0.35, FS * 1.3);
      tl.key(ring, t0, { opacity: 0, transform: 'translateX(0px)' });
      tl.key(ring, t0 + 40, { opacity: 0.95, transform: `translateX(${FS * 0.25}px)` });
      tl.key(ring, t0 + 420, { opacity: 0, transform: `translateX(${M.x - B.x + FS * 0.4}px)` }, 'ease-in');
    }
    const TH = TF + 110;
    flash(c, TH, 0.6, 30, 240);
    impact(c, TH, { x: M.x - FS * 0.4, y: M.y }, 180, 1.6);
    for (let t = TH, i = 0; t <= 2300; t += 60, i++) {
      const p = (t - TH) / (2300 - TH);
      mon.go(t, { x: M.x + FS * 0.6 * p + (i % 2 ? 1 : -1) * FS * 0.04, r: 12 + (i % 2) * 6, b: i % 2 ? 5 : 1.8, sat: i % 2 ? 0 : 0.6 });
    }
    shake(c, TH, 2300 - TH, () => FS * 0.07, 36);
    me.go(TH, { x: P.x - FS * 0.35, r: -12, sy: 1 }, 'cubic-bezier(.2,.8,.3,1)');
    for (let t = TH + 100, i = 0; t < 2300; t += 80, i++) me.go(t, { x: P.x - FS * 0.35 + (i % 2 ? 1 : -1) * FS * 0.02 });
    // It blows up.
    const TE = 2330, at = { x: M.x + FS * 0.6, y: M.y };
    const boom = put(c.fx, 'cine-boom', at.x, at.y, FS * 3.2, FS * 3.2);
    tl.key(boom, TE - 1, { opacity: 0, transform: 'scale(.1)' }); tl.key(boom, TE, { opacity: 1, transform: 'scale(.2)' });
    tl.key(boom, TE + 240, { opacity: 1, transform: 'scale(1)' }, 'cubic-bezier(.1,.8,.3,1)'); tl.key(boom, TE + 560, { opacity: 0, transform: 'scale(1.15)' });
    negative(c, TE, 50); flash(c, TE, 0.8, 50, 320); shake(c, TE, 480, FS * 0.18);
    impact(c, TE, at, 180, 1.4);
    mon.go(TE + 60, { x: at.x + FS * 0.2, b: 3, r: -18, sx: 0.85, sat: 1 }, 'ease-out');
    mon.go(TE + 600, { x: M.x, b: 1, r: 0, sx: 1 }, 'cubic-bezier(.2,.7,.3,1)');
    if (c.dmg) damage(c, TE + 100, { x: M.x, y: M.y - FS * 1.35 }, '-' + c.dmg);
    me.go(TE + 100, { x: P.x - FS * 0.3, r: -6 }); me.go(TE + 500, { x: P.x, r: 0, g: 8 }, 'cubic-bezier(.4,0,.2,1)');
    return { end: TE + 800, me: me.p, mon: mon.p };
  }

  // Barrier Burst (charged Guard): two golden barriers lock around you. The monster charges in and bounces off them,
  // the barriers squeeze in tight… and burst outward as a shockwave that hits it. The light that's left heals you.
  function buildBarrier(c) {
    const { tl, R, FS, P, M, me, mon } = chargedSetup(c, false);
    const shields = [[1.7, 520, ' gold'], [2.2, 640, ' gold prism']].map(([k, t, cls]) => {
      const s = put(c.fx, 'cine-shield' + cls, P.x, P.y, FS * k, FS * k);
      tl.key(s, t, { opacity: 0, transform: 'scale(.4)' });
      tl.key(s, t + 160, { opacity: 1, transform: 'scale(1.08)' }, 'cubic-bezier(.2,.9,.3,1.3)');
      tl.key(s, t + 260, { opacity: 0.95, transform: 'scale(1)' });
      return s;
    });
    me.go(520, { sy: 0.93, g: 22 });
    // The monster charges in and bounces off.
    const hitX = P.x + FS * 1.1, TC = 1120;
    mon.go(760); mon.go(900, { x: M.x + FS * 0.3, r: 12, sy: 0.9 }, 'ease-out');
    mon.go(TC, { x: hitX + FS * 0.45, r: -18, sy: 1.05 }, 'cubic-bezier(.6,0,1,.6)');
    streak(c, 960, TC, { x: M.x + FS * 0.5, y: M.y }, { x: hitX + FS * 0.8, y: M.y }, 0.7);
    impact(c, TC, { x: hitX, y: P.y }, 180, 1.2);
    flash(c, TC, 0.35, 0, 130); shake(c, TC, 180, FS * 0.07);
    shields.forEach((s, i) => { tl.key(s, TC, { opacity: 1, transform: 'scale(1.14)' }, 'ease-out'); tl.key(s, TC + 140, { opacity: 0.95, transform: 'scale(1)' }); });
    mon.go(TC + 260, { x: M.x - FS * 0.1, y: M.y - FS * 0.12, r: 22, b: 1.4, sy: 1 }, 'cubic-bezier(.2,.8,.3,1)');
    mon.go(TC + 420, { x: M.x, y: M.y, r: 10, b: 1 });
    // Squeeze in, then burst.
    const TB = 1650;
    shields.forEach((s, i) => {
      tl.key(s, TB - 260, { opacity: 0.95, transform: 'scale(1)' });
      tl.key(s, TB - 40, { opacity: 1, transform: `scale(${0.62 - i * 0.05})` }, 'ease-in');
      tl.key(s, TB + 420, { opacity: 0, transform: `scale(${(c.vw * 0.9) / (FS * (1.7 + i * 0.5))})` }, 'cubic-bezier(.1,.7,.3,1)');
    });
    me.go(TB - 260, { sy: 0.86, sx: 1.06, g: 34, b: 1.3 }); me.go(TB, { sy: 1.06, sx: 0.96, b: 1.6 }, 'ease-out'); me.go(TB + 300, { sy: 1, sx: 1, b: 1, g: 14 });
    [0, 90, 180].forEach(d => {
      const ring = put(c.fx, 'cine-ring', P.x, P.y, FS, FS);
      tl.key(ring, TB + d - 1, { opacity: 0, transform: 'scale(.4)' }); tl.key(ring, TB + d, { opacity: 1, transform: 'scale(.5)' });
      tl.key(ring, TB + d + 600, { opacity: 0, transform: `scale(${(c.vw * 1.1) / FS})` }, 'cubic-bezier(.1,.7,.3,1)');
    });
    negative(c, TB, 50); flash(c, TB, 0.7, 40, 300); shake(c, TB, 420, FS * 0.15);
    for (let i = 0; i < 8; i++) {
      const y = P.y + (R() * 2 - 1) * FS * 0.9, w = put(c.fx, 'cine-gust', P.x + FS * 0.4, y, FS * (0.8 + R()), Math.max(2, FS * 0.03), true);
      tl.key(w, TB + i * 12, { opacity: 0, transform: 'translateX(0px) scaleX(.2)' });
      tl.key(w, TB + i * 12 + 40, { opacity: 1, transform: `translateX(${FS * 0.3}px) scaleX(1)` });
      tl.key(w, TB + i * 12 + 380, { opacity: 0, transform: `translateX(${M.x - P.x + FS}px) scaleX(.6)` }, 'ease-out');
    }
    const TI = TB + 190;
    impact(c, TI, M, 180, 1.8);
    mon.go(TI); mon.go(TI + 40, { x: M.x + FS * 0.5, b: 3, r: -20, sx: 0.82 }, 'ease-out');
    mon.go(TI + 500, { x: M.x, b: 1, r: 0, sx: 1 }, 'cubic-bezier(.2,.7,.3,1)');
    if (c.dmg) damage(c, TI + 60, { x: M.x, y: M.y - FS * 1.35 }, '-' + c.dmg);
    pluses(c, P, 6, TI + 200);
    if (c.extra.heal) damage(c, TI + 350, { x: P.x, y: P.y - FS * 1.25 }, '+' + c.extra.heal, 'heal');
    return { end: TI + 950, me: me.p, mon: mon.p };
  }

  // Thunder Strike (charged Strike): storm clouds roll in and a bolt comes down on you, charging you up. You
  // become lightning, zig-zag through the monster in a blink, and the sky answers with a bolt right on it.
  function buildTstrike(c) {
    const { tl, FS, P, M, me, mon } = chargedSetup(c, true);
    storm(c, 380, 2500, [560, 820, 1240, 1300]);
    crackle(c, P, 6, 560, 500, 0.62);
    me.go(600, { sy: 0.9, g: 16 });
    const TC = 1000;
    skyBoltAt(c, P.x, P.y - FS * 0.2, FS * 1.2, [[TC, 1], [TC + 40, 0.2], [TC + 80, 1], [TC + 220, 0]]);
    flash(c, TC, 0.6, 20, 200); shake(c, TC, 200, FS * 0.08);
    me.go(TC, { b: 1 }); me.go(TC + 40, { b: 3.4, g: 40, sy: 1.08 }, 'ease-out'); me.go(TC + 300, { b: 1.5, g: 30, sy: 0.86, sx: 1.08 });
    crackle(c, P, 8, TC + 60, 300, 0.7);
    // The zig-zag dash, and the bolt on the monster.
    const TD = 1400, B = { x: M.x + FS * 1.2, y: M.y + FS * 0.1 };
    me.go(TD - 60, { sy: 1, sx: 1, r: 16 });
    me.go(TD, { x: B.x, y: B.y, o: 1 }, 'cubic-bezier(.8,0,.2,1)');
    zigzag(c, TD - 60, TD, { x: P.x, y: P.y }, B, 0.6, 6);
    const TB = TD + 40, boltH = M.y - FS * 0.3;
    skyBoltAt(c, M.x, boltH, FS * 1.6, [[TB, 1], [TB + 40, 0.15], [TB + 80, 1], [TB + 260, 1], [TB + 300, 0.2], [TB + 330, 1], [TB + 520, 0]]);
    skyBoltAt(c, M.x, boltH, FS * 1.6, [[TB + 40, 1], [TB + 80, 0], [TB + 250, 1], [TB + 290, 0]], true);
    negative(c, TB, 60); flash(c, TB, 0.85, 40, 300); shake(c, TB, 480, FS * 0.17);
    impact(c, TD, M, 180, 1.3, 'blue'); impact(c, TB, { x: M.x, y: M.y - FS * 0.35 }, -90, 1.8, 'blue');
    zapped(c, mon, M, TB, TB + 520);
    groundArcAt(c, TB + 60, { x: M.x, y: M.y + FS * 0.45 }, 1, FS * 1.3); groundArcAt(c, TB + 60, { x: M.x, y: M.y + FS * 0.45 }, -1, FS * 1.3);
    if (c.dmg) damage(c, TB + 80, { x: M.x + FS * 0.2, y: M.y - FS * 1.3 }, '-' + c.dmg);
    if (c.extra.stunned) stunTag(c, M, TB + 650);
    me.go(TB + 200, { x: B.x + FS * 0.15, r: -6, b: 1.2 }, 'ease-out');
    me.go(TB + 550, { x: P.x, y: P.y, r: 0, b: 1, g: 8 }, 'cubic-bezier(.4,0,.2,1)');
    return { end: TB + 1250, me: me.p, mon: mon.p };
  }

  // Lightning Blast (charged Blast): you raise a crackling orb and hurl it into the storm. Three bolts come down
  // on the monster, one after the other, each bigger than the last.
  function buildLblast(c) {
    const { tl, R, FS, P, M, me, mon } = chargedSetup(c, true);
    storm(c, 380, 2900, [600, 1000, 1080, 1180]);
    const O = { x: P.x + FS * 0.8, y: P.y - FS * 0.3 };
    me.go(560, { sy: 0.88, sx: 1.06 }); me.go(720, { sy: 1.1, sx: 0.95, g: 22 }, 'ease-out');
    const orb = put(c.fx, 'cine-orb', O.x, O.y, FS * 0.7, FS * 0.7);
    tl.key(orb, 560, { opacity: 0, transform: xf(0, 0, 0.2) }); tl.key(orb, 900, { opacity: 1, transform: xf(0, 0, 1) }, 'ease-out');
    for (let t = 940, i = 0; t < 1060; t += 40, i++) tl.key(orb, t, { opacity: 1, transform: xf(0, 0, i % 2 ? 0.9 : 1.15) });
    tl.key(orb, 1240, { opacity: 1, transform: xf(FS * 0.3, -c.vh * 0.8, 0.6) }, 'ease-in'); tl.key(orb, 1260, { opacity: 0 });
    crackle(c, O, 6, 600, 600, 0.5);
    me.go(1080, { sy: 1.12, r: -6 }); me.go(1250, { sy: 1, sx: 1, r: 0 });
    const bump = hitCounter(c, 1350);
    const bolts = c.extra.bolts && c.extra.bolts.length ? c.extra.bolts : [0, 0, 0];
    const times = [1450, 1760, 2080], boltH = M.y - FS * 0.3;
    times.forEach((t, i) => {
      const k = 1 + i * 0.25, x = M.x + [-0.18, 0.2, 0][i] * FS, last = i === times.length - 1;
      skyBoltAt(c, x, boltH, FS * 1.25 * k, last ? [[t, 1], [t + 40, 0.15], [t + 80, 1], [t + 260, 1], [t + 300, 0.2], [t + 330, 1], [t + 500, 0]] : [[t, 1], [t + 40, 0.2], [t + 80, 1], [t + 200, 0]], i === 1);
      if (last) { skyBoltAt(c, x, boltH, FS * 1.7, [[t + 40, 1], [t + 80, 0], [t + 240, 1], [t + 280, 0]], true); negative(c, t, 60); }
      flash(c, t, last ? 0.9 : 0.5, last ? 40 : 10, last ? 320 : 160);
      shake(c, t, last ? 520 : 220, FS * (last ? 0.18 : 0.08));
      impact(c, t, { x, y: M.y - FS * 0.3 }, -90, last ? 1.9 : 1.1, 'blue');
      zapped(c, mon, M, t, t + (last ? 480 : 220));
      tl.cue(t, bump);
      // Each bolt's damage stacks up on the left of the monster; the total lands on top at the end.
      if (bolts[i]) damage(c, t + 60, { x: M.x - FS * 1.05, y: M.y + FS * 0.35 - i * FS * 0.5 }, '-' + bolts[i], 'small', 900 - i * 200);
      if (last) groundArcAt(c, t + 60, { x, y: M.y + FS * 0.45 }, 1, FS * 1.2), groundArcAt(c, t + 60, { x, y: M.y + FS * 0.45 }, -1, FS * 1.2);
    });
    const TT = times[2] + 560;
    if (c.dmg) damage(c, TT, { x: M.x, y: M.y - FS * 1.45 }, '-' + c.dmg, 'big');
    crackle(c, M, 5, times[2] + 200, 600, 0.6);
    me.go(TT - 100, { g: 8 });
    return { end: TT + 700, me: me.p, mon: mon.p };
  }

  // Static Guard (charged Guard): a crackling shield of lightning snaps up around you. The monster lunges and the
  // static catches it: arcs leap from the shield into it, it jolts and is thrown back, still sparking.
  function buildSguard(c) {
    const { tl, FS, P, M, me, mon } = chargedSetup(c, true);
    const sh = put(c.fx, 'cine-shield static', P.x, P.y, FS * 1.9, FS * 1.9);
    [[480, 0, 0.4], [640, 1, 1.1], [740, 0.95, 1]].forEach(([t, o, k]) => tl.key(sh, t, { opacity: o, transform: `scale(${k})` }, 'ease-out'));
    crackle(c, P, 9, 560, 1500, 0.95);
    me.go(520, { sy: 0.92, r: -4, g: 20 });
    const hitX = P.x + FS * 1.15, TC = 1150;
    mon.go(780); mon.go(920, { x: M.x + FS * 0.3, r: 12, sy: 0.9 }, 'ease-out');
    mon.go(TC, { x: hitX + FS * 0.45, r: -18, sy: 1.05 }, 'cubic-bezier(.6,0,1,.6)');
    streak(c, 980, TC, { x: M.x + FS * 0.5, y: M.y }, { x: hitX + FS * 0.8, y: M.y }, 0.7);
    // Caught in the static.
    const at = { x: hitX + FS * 0.45, y: M.y };
    [-0.5, 0, 0.5].forEach((dy, i) => zigzag(c, TC + i * 40, TC + i * 40 + 60, { x: P.x + FS * 0.85, y: P.y + dy * FS }, { x: at.x, y: at.y + dy * FS * 0.3 }, 0.4, 4));
    tl.key(sh, TC, { opacity: 1, transform: 'scale(1.18)' }, 'ease-out'); tl.key(sh, TC + 160, { opacity: 0.95, transform: 'scale(1)' });
    negative(c, TC, 60); flash(c, TC, 0.7, 30, 260); shake(c, TC, 420, FS * 0.15);
    impact(c, TC, { x: hitX, y: P.y }, 180, 1.5, 'blue');
    for (let t = TC, i = 0; t < TC + 420; t += 50, i++) mon.go(t, { b: i % 2 ? 6 : 1.6, sat: i % 2 ? 0 : 0.5, x: at.x + (i % 2 ? 1 : -1) * FS * 0.05, r: -18 + (i % 3 - 1) * 8 });
    if (c.dmg) damage(c, TC + 80, { x: at.x, y: M.y - FS * 1.3 }, '-' + c.dmg);
    // Thrown back, still sparking.
    mon.go(TC + 480, { x: M.x + FS * 0.25, y: M.y - FS * 0.15, r: 28, b: 1.6, sat: 0.7 }, 'cubic-bezier(.2,.8,.3,1)');
    mon.go(TC + 800, { x: M.x, y: M.y, r: 0, b: 1, sat: 1 }, 'cubic-bezier(.4,0,.2,1)');
    crackle(c, M, 5, TC + 500, 600, 0.55);
    tl.key(sh, TC + 900, { opacity: 0.95, transform: 'scale(1)' }); tl.key(sh, TC + 1150, { opacity: 0, transform: 'scale(1.4)' }, 'ease-out');
    me.go(TC + 900, { sy: 1, r: 0, g: 8 });
    return { end: TC + 1350, me: me.p, mon: mon.p };
  }

  // ---------- monster ultimates ----------
  // Every monster has an ultimate that takes half your HP. Each gets a short scene of its own (about 3s), with the
  // monster in the lead and its own cut-in. With a Guard up, a shield takes the edge off the hit.
  function ultSetup(c) {
    const { tl, FS, cx, cy } = c;
    const sP = FS / c.me.w, sM = (FS * 1.15) / c.mon.w;
    const P = { x: cx - c.D, y: cy + FS * 0.05 }, M = { x: cx + c.D, y: cy };
    const me = mover(tl, c.me.el, { x: c.me.x, y: c.me.y, gc: 'rgba(120,190,255,.9)' }), mon = mover(tl, c.mon.el, { x: c.mon.x, y: c.mon.y, gc: 'rgba(255,90,80,.95)' });
    intro(c, P, M, sP, sM, me, mon, 0.6);
    tl.key(c.skipEl, 600, { opacity: 0 }); tl.key(c.skipEl, 800, { opacity: 0.75 });
    banner(c, 380, 1080, c.name, 'mon');
    return { tl, R: c.R, FS, P, M, me, mon, sP, sM };
  }
  // You take a hit pushing you along (dx, dy).
  function struck(c, me, P, t, dx, dy, k = 1, back = 320) {
    me.go(t);
    me.go(t + 40, { x: P.x + dx * c.FS * 0.25 * k, y: P.y + dy * c.FS * 0.25 * k, b: 2.2, r: dx * 14 * k, sx: 0.88, sy: 1.08 }, 'ease-out');
    me.go(t + back, { x: P.x, y: P.y, b: 1, r: 0, sx: 1, sy: 1 }, 'cubic-bezier(.2,.7,.3,1)');
  }
  // Your Guard, if you landed one: a shield flares up around you from t0 to t1.
  function guardUp(c, P, t0, t1) {
    if (!c.extra.guarded) return;
    const sh = put(c.fx, 'cine-shield', P.x, P.y, c.FS * 1.7, c.FS * 1.7);
    [[t0 - 120, 0, 0.5], [t0, 1, 1.06], [t0 + 100, 0.9, 1], [t1 - 60, 0.9, 1], [t1, 1, 1.18], [t1 + 260, 0, 1.4]]
      .forEach(([t, o, k]) => c.tl.key(sh, t, { opacity: o, transform: `scale(${k})` }, 'ease-out'));
  }
  const ouch = (c, t, P) => { if (c.dmg) damage(c, t, { x: P.x, y: P.y - c.FS * 1.3 }, '-' + c.dmg, 'ouch'); };

  // Big Gulp (slime): it swells up, leaps and swallows you whole, sloshes you around, then spits you out.
  function buildGulp(c) {
    const { tl, R, FS, P, M, me, mon, sM } = ultSetup(c);
    [[560, 1.12, 0.9, 1.1], [700, 0.94, 1.12, 1.18], [840, 1.2, 0.86, 1.28], [980, 0.96, 1.18, 1.36], [1120, 1.26, 0.88, 1.45]]
      .forEach(([t, sx, sy, k]) => mon.go(t, { sx, sy, s: sM * k, g: 16 }, 'ease-in-out'));
    mon.go(1260, { sx: 1.45, sy: 0.68, y: M.y + FS * 0.2 }, 'ease-out');
    const up = { x: (P.x + M.x) / 2 - FS * 0.3, y: Math.min(P.y, M.y) - FS * 1.55 };
    mon.go(1480, { x: up.x, y: up.y, sx: 0.88, sy: 1.22, r: -18 }, 'cubic-bezier(.2,.8,.4,1)');
    const TS = 1700;
    mon.go(TS, { x: P.x, y: P.y - FS * 0.05, s: sM * 2.05, sx: 1.35, sy: 0.7, r: 0 }, 'cubic-bezier(.7,0,1,.5)');
    guardUp(c, P, TS, 2400);
    me.go(TS - 30); me.go(TS, { sy: 0.72, sx: 1.2, b: 0.6, o: 0.55 });
    impact(c, TS, { x: P.x, y: P.y + FS * 0.2 }, -90, 1.6, 'green'); shake(c, TS, 380, FS * 0.14); flash(c, TS, 0.35, 20, 200);
    for (let i = 0; i < 10; i++) {
      const d = put(c.fx, 'cine-drop', P.x, P.y + FS * 0.3, FS * 0.14, FS * 0.14), a = Math.PI + R() * Math.PI, len = FS * (0.9 + R());
      tl.key(d, TS - 1, { opacity: 0, transform: xf(0, 0) }); tl.key(d, TS + 20, { opacity: 1, transform: xf(0, 0) });
      tl.key(d, TS + 460, { opacity: 0, transform: xf(Math.cos(a) * len, Math.sin(a) * len * 0.6 + FS * 0.4, 0.6) }, 'cubic-bezier(.2,.8,.5,1)');
    }
    // Sloshing around inside, with bubbles.
    [[1900, 1.22, 0.82, -6], [2080, 1.3, 0.74, 5], [2260, 1.2, 0.84, -4]].forEach(([t, sx, sy, r]) => mon.go(t, { sx, sy }, 'ease-in-out') || me.go(t, { r, x: P.x + r * 2 }, 'ease-in-out'));
    for (let i = 0; i < 12; i++) {
      const b = put(c.fx, 'cine-bubble', P.x + (R() * 2 - 1) * FS * 0.55, P.y + FS * 0.25, FS * (0.08 + R() * 0.1), FS * (0.08 + R() * 0.1)), t = 1780 + i * 50;
      tl.key(b, t, { opacity: 0, transform: xf(0, 0) }); tl.key(b, t + 80, { opacity: 0.9, transform: xf(0, -FS * 0.1) });
      tl.key(b, t + 520, { opacity: 0, transform: xf((R() - 0.5) * FS * 0.3, -FS * 0.75, 1.3) }, 'ease-out');
    }
    // Spat out.
    const TO = 2420;
    mon.go(TO - 80, { sx: 1.1, sy: 1.12 }); mon.go(TO, { sx: 1.5, sy: 0.7 });
    mon.go(TO + 220, { x: (P.x + M.x) / 2, y: M.y - FS * 0.9, s: sM * 1.2, sx: 1, sy: 1, r: 12 }, 'ease-out');
    mon.go(TO + 480, { x: M.x, y: M.y, s: sM, r: 0, g: 0 }, 'cubic-bezier(.5,0,.6,1)');
    mon.go(TO + 560, { sx: 1.15, sy: 0.85 }); mon.go(TO + 680, { sx: 1, sy: 1 });
    me.go(TO, { sy: 1, sx: 1, o: 1, b: 2 });
    me.go(TO + 200, { x: P.x - FS * 0.55, y: P.y - FS * 0.5, r: -200, b: 1.3 }, 'ease-out');
    me.go(TO + 440, { x: P.x, y: P.y, r: -360, b: 1 }, 'cubic-bezier(.5,0,.6,1)');
    me.go(TO + 520, { sy: 0.85 }); me.go(TO + 640, { sy: 1 });
    ouch(c, TO + 60, P);
    return { end: TO + 700, me: me.p, mon: mon.p };
  }

  // Night Swarm (bat): under a full moon it screeches, and a swarm of bats tears through you, then it dives in itself.
  function buildSwarm(c) {
    const { tl, R, FS, P, M, me, mon, sM } = ultSetup(c);
    const moon = put(c.back, 'cine-moon', c.vw * 0.78, Math.max(c.vh * 0.105 + FS * 0.6, c.vh * 0.24), FS * 1.3, FS * 1.3);
    tl.key(moon, 420, { opacity: 0, transform: 'scale(.6)' }); tl.key(moon, 900, { opacity: 1, transform: 'scale(1)' }, 'ease-out');
    const dark = put(c.back, 'cine-dark', c.vw / 2, c.vh / 2, c.vw, c.vh);
    tl.key(dark, 420, { opacity: 0 }); tl.key(dark, 900, { opacity: 0.6 });
    // The screech.
    [820, 960, 1100].forEach(t => {
      const r = put(c.fx, 'cine-ring red', M.x, M.y, FS * 0.8, FS * 0.8);
      tl.key(r, t - 1, { opacity: 0, transform: 'scale(.4)' }); tl.key(r, t, { opacity: 1, transform: 'scale(.5)' });
      tl.key(r, t + 450, { opacity: 0, transform: 'scale(4)' }, 'cubic-bezier(.1,.7,.3,1)');
    });
    for (let t = 800, i = 0; t < 1250; t += 45, i++) mon.go(t, { r: i % 2 ? 6 : -6, sy: 1.12, sx: 0.94, g: 18 });
    mon.go(1280, { r: 0, sy: 1, sx: 1 });
    shake(c, 800, 450, FS * 0.05);
    // The swarm.
    const TS = 1250, n = 26, hits = [];
    for (let i = 0; i < n; i++) {
      const y0 = P.y + (R() * 2 - 1) * FS * 1.4, y1 = P.y + (R() * 2 - 1) * FS * 0.5, t0 = TS + i * 38 + R() * 30, dur = 420 + R() * 200, sz = FS * (0.28 + R() * 0.2);
      const b = put(c.fx, 'cine-minibat', c.vw + FS, y0, sz, sz * 0.55);
      b.innerHTML = '<i></i>';
      tl.key(b, t0, { opacity: 0, transform: xf(0, 0) }); // translates are from the start point, off the right edge
      tl.key(b, t0 + 30, { opacity: 1, transform: xf(-FS * 0.3, 0) });
      tl.key(b, t0 + dur * 0.6, { opacity: 1, transform: xf(P.x - c.vw - FS, y1 - y0) }, 'ease-in');
      tl.key(b, t0 + dur, { opacity: 0, transform: xf(-c.vw - FS * 2, y1 - y0 - FS * 0.8 * (R() - 0.3)) });
      if (i % 5 === 2) hits.push(t0 + dur * 0.6);
    }
    hits.forEach((t, i) => { impact(c, t, { x: P.x + (R() - 0.5) * FS * 0.5, y: P.y + (R() - 0.5) * FS * 0.5 }, 0, 0.7, 'red'); struck(c, me, P, t, -1, (i % 2 ? 1 : -1) * 0.3, 0.6, 140); });
    guardUp(c, P, TS + 200, 2480);
    // The bat itself dives through you.
    const TD = 2380;
    mon.go(TD - 180, { y: M.y - FS * 0.6, r: -20, s: sM * 1.1 }, 'ease-out');
    mon.go(TD, { x: P.x + FS * 0.35, y: P.y, r: -40 }, 'cubic-bezier(.6,0,1,.6)');
    mon.go(TD + 150, { x: P.x - FS * 0.9, y: P.y - FS * 0.7, r: -60, o: 0.9 }, 'ease-out');
    mon.go(TD + 151, { x: c.vw + FS, y: M.y - FS * 0.8, o: 0, r: 0 });
    mon.go(TD + 240, { o: 1 });
    mon.go(TD + 520, { x: M.x, y: M.y, s: sM, g: 0 }, 'cubic-bezier(.2,.8,.3,1)');
    streak(c, TD - 120, TD + 150, { x: M.x, y: M.y - FS * 0.6 }, { x: P.x - FS * 0.9, y: P.y - FS * 0.7 }, 1, 'red');
    impact(c, TD, { x: P.x + FS * 0.2, y: P.y }, 0, 1.5, 'red'); struck(c, me, P, TD, -1, 0.2, 1.2);
    flash(c, TD, 0.4, 20, 180); shake(c, TD, 320, FS * 0.14);
    ouch(c, TD + 40, P);
    tl.key(moon, TD + 300, { opacity: 1 }); tl.key(dark, TD + 300, { opacity: 0.6 });
    return { end: TD + 650, me: me.p, mon: mon.p };
  }

  // Doom Gaze (cyclops): the camera pushes into its eye, the pupil narrows, and a huge beam burns through you.
  function buildGaze(c) {
    const { tl, R, FS, P, M, me, mon, sM } = ultSetup(c);
    const Z = 1.8, zoom = `translate(${(c.cx - M.x) * Z}px,${(c.cy - M.y) * Z}px) scale(${Z})`;
    tl.key(c.cam, 450, { transform: 'translate(0px,0px) scale(1)' });
    tl.key(c.cam, 1000, { transform: zoom }, 'cubic-bezier(.6,0,.2,1)');
    tl.key(c.cam, 1380, { transform: zoom });
    tl.key(c.cam, 1520, { transform: 'translate(0px,0px) scale(1)' }, 'cubic-bezier(.5,0,.2,1)');
    mon.go(500, { g: 0 }); mon.go(1000, { g: 26, b: 1.15 }, 'ease-in');
    for (let t = 1000, i = 0; t < 1380; t += 40, i++) mon.go(t, { x: M.x + (i % 2 ? 1 : -1) * FS * 0.015 });
    const glint = put(c.fx, 'cine-glint red', M.x, M.y, FS * 0.7, FS * 0.7);
    tl.key(glint, 1100, { opacity: 0, transform: 'rotate(0deg) scale(0)' });
    tl.key(glint, 1260, { opacity: 1, transform: 'rotate(45deg) scale(1)' }, 'ease-out');
    tl.key(glint, 1420, { opacity: 0, transform: 'rotate(90deg) scale(.3)' }, 'ease-in');
    // The beam.
    const TB = 1560, len = M.x + FS;
    const beam = put(c.fx, 'cine-beam red', M.x, M.y, len, FS * 0.75, true);
    beam.innerHTML = '<i></i>';
    const bt = (k, sy = 1) => `rotate(180deg) scaleX(${k}) scaleY(${sy})`;
    tl.key(beam, TB - 1, { opacity: 0, transform: bt(0) });
    tl.key(beam, TB + 110, { opacity: 1, transform: bt(1) }, 'ease-out');
    for (let t = TB + 160, i = 0; t < 2420; t += 70, i++) tl.key(beam, t, { opacity: 1, transform: bt(1, i % 2 ? 1.12 : 0.92) });
    tl.key(beam, 2640, { opacity: 0, transform: bt(1, 0.08) }, 'ease-in');
    mon.go(TB); mon.go(TB + 100, { x: M.x + FS * 0.18, sx: 0.92 }, 'ease-out'); mon.go(2500, { x: M.x + FS * 0.12 }); mon.go(2750, { x: M.x, sx: 1, g: 0, b: 1 }, 'ease-in-out');
    guardUp(c, P, TB + 100, 2480);
    negative(c, TB + 110, 60); flash(c, TB + 110, 0.6, 30, 260);
    shake(c, TB + 110, 900, p => FS * (0.14 - 0.08 * p), 34);
    me.go(TB + 100);
    for (let t = TB + 120, i = 0; t < 2440; t += 60, i++) me.go(t, { x: P.x - FS * (0.12 + (i % 2) * 0.05), b: i % 2 ? 2.6 : 1.4, r: i % 2 ? -8 : -4, sat: 0.4 });
    me.go(2700, { x: P.x, b: 1, r: 0, sat: 1 }, 'cubic-bezier(.2,.7,.3,1)');
    [TB + 120, 1900, 2180].forEach((t, i) => impact(c, t, { x: P.x + FS * 0.1, y: P.y + (R() - 0.5) * FS * 0.3 }, 0, i ? 1 : 1.5, 'red'));
    const scorch = put(c.back, 'cine-pillar red', P.x, P.y, FS * 1.6, FS * 2.4);
    tl.key(scorch, TB + 100, { opacity: 0, transform: 'scaleX(1)' }); tl.key(scorch, TB + 160, { opacity: 0.8, transform: 'scaleX(1)' });
    tl.key(scorch, 2700, { opacity: 0, transform: 'scaleX(.2)' }, 'ease-out');
    ouch(c, 1900, P);
    return { end: 2900, me: me.p, mon: mon.p };
  }

  // Soul Siphon (ghost): everything goes cold, it vanishes and appears right behind you, and pulls your spirit out.
  function buildSiphon(c) {
    const { tl, R, FS, P, M, me, mon, sM } = ultSetup(c);
    const cold = put(c.back, 'cine-cold', c.vw / 2, c.vh / 2, c.vw, c.vh);
    tl.key(cold, 500, { opacity: 0 }); tl.key(cold, 1000, { opacity: 1 }, 'ease-in'); tl.key(cold, 2500, { opacity: 1 }); tl.key(cold, 2950, { opacity: 0 });
    mon.go(600, { s: sM * 1.1, o: 1 }); mon.go(950, { s: sM * 1.3, o: 0, r: 12 }, 'ease-in');
    const B = { x: P.x - FS * 0.55, y: P.y - FS * 0.4 };
    mon.go(1140, { x: B.x, y: B.y, s: sM * 1.35, r: 8, o: 0 });
    mon.go(1340, { o: 0.88, g: 18, gc: 'rgba(150,220,255,.9)' }, 'ease-out');
    for (let t = 1150, i = 0; t < 1520; t += 40, i++) me.go(t, { x: P.x + (i % 2 ? 1 : -1) * FS * 0.03, sat: 0.7 });
    me.go(1540, { x: P.x });
    // The pull.
    const TP = 1560, soul = put(c.fx, 'cine-soul', P.x, P.y, c.me.w * (FS / c.me.w), c.me.h * (FS / c.me.w));
    soul.innerHTML = c.me.el.querySelector('.cine-body').innerHTML;
    tl.key(soul, TP, { opacity: 0, transform: xf(0, 0, 1) });
    tl.key(soul, TP + 200, { opacity: 0.75, transform: xf(0, -FS * 0.25, 1) }, 'ease-out');
    tl.key(soul, TP + 500, { opacity: 0.8, transform: xf(-FS * 0.1, -FS * 0.38, 0.9, -8) }, 'ease-in-out');
    tl.key(soul, TP + 800, { opacity: 0.7, transform: xf(B.x - P.x, B.y - P.y, 0.25, -30) }, 'ease-in');
    tl.key(soul, TP + 860, { opacity: 0, transform: xf(B.x - P.x, B.y - P.y, 0.1) });
    for (let i = 0; i < 14; i++) {
      const w = put(c.fx, 'cine-mote soul', P.x + (R() - 0.5) * FS * 0.6, P.y + (R() - 0.5) * FS * 0.6, FS * 0.1, FS * 0.1), t = TP + i * 45;
      const dx = B.x - P.x, dy = B.y - P.y;
      tl.key(w, t, { opacity: 0, transform: xf(0, 0) }); tl.key(w, t + 100, { opacity: 1, transform: xf(0, -FS * 0.15) });
      tl.key(w, t + 520, { opacity: 0, transform: xf(dx + (R() - 0.5) * FS * 0.3, dy + (R() - 0.5) * FS * 0.3, 0.4) }, 'ease-in');
    }
    me.go(TP); me.go(TP + 300, { sat: 0.15, b: 0.7, sy: 0.92, r: 6 }, 'ease-out');
    guardUp(c, P, TP, TP + 800);
    mon.go(TP + 300, { s: sM * 1.4, g: 24 }); mon.go(TP + 860, { s: sM * 1.55, g: 36, b: 1.4 }, 'ease-in');
    impact(c, TP + 860, B, 180, 1.1, 'violet'); flash(c, TP + 860, 0.3, 0, 200); shake(c, TP + 860, 240, FS * 0.08);
    ouch(c, TP + 880, P);
    // Cackles, then floats back.
    const TR = TP + 1000;
    mon.go(TR, { r: -10 }, 'ease-in-out'); mon.go(TR + 120, { r: 10 }, 'ease-in-out'); mon.go(TR + 240, { r: -6 }, 'ease-in-out');
    mon.go(TR + 560, { x: M.x, y: M.y, s: sM, r: 0, o: 1, g: 0, b: 1 }, 'cubic-bezier(.4,0,.2,1)');
    me.go(TR + 100); me.go(TR + 560, { sat: 1, b: 1, sy: 1, r: 0 }, 'ease-in-out');
    return { end: TR + 600, me: me.p, mon: mon.p };
  }

  // Inferno Nova (dragon): it rises, gathers a small sun above its head and hurls it down on you.
  function buildNova(c) {
    const { tl, R, FS, P, M, me, mon, sM } = ultSetup(c);
    const heat = put(c.back, 'cine-heat', M.x, M.y, c.vw * 1.4, c.vw * 1.4);
    tl.key(heat, 500, { opacity: 0 }); tl.key(heat, 1700, { opacity: 0.85 }, 'ease-in');
    const H = { x: M.x, y: M.y - FS * 0.45 }, O = { x: M.x - FS * 0.1, y: Math.max(c.vh * 0.105 + FS * 0.7, H.y - FS * 1.3) };
    mon.go(500, { g: 0 }); mon.go(900, { x: H.x, y: H.y, g: 24, gc: 'rgba(255,150,60,.95)' }, 'ease-out');
    for (let t = 1000, i = 0; t < 1850; t += 120, i++) mon.go(t, { y: H.y + (i % 2 ? 1 : -1) * FS * 0.04, sy: i % 2 ? 1.04 : 0.98 }, 'ease-in-out');
    const nova = put(c.fx, 'cine-firenova', O.x, O.y, FS * 1.5, FS * 1.5);
    nova.innerHTML = '<i></i>';
    tl.key(nova, 700, { opacity: 0, transform: xf(0, 0, 0.05) });
    tl.key(nova, 900, { opacity: 1, transform: xf(0, 0, 0.2) });
    [[1150, 0.45], [1300, 0.4], [1500, 0.7], [1650, 0.64], [1850, 1]].forEach(([t, k]) => tl.key(nova, t, { opacity: 1, transform: xf(0, 0, k) }, 'ease-in-out'));
    for (let i = 0; i < 18; i++) {
      const a = R() * Math.PI * 2, d = FS * (1.2 + R() * 1.2), t = 850 + i * 50;
      const e = put(c.fx, 'cine-mote ember', O.x + Math.cos(a) * d, O.y + Math.sin(a) * d, FS * 0.09, FS * 0.09);
      tl.key(e, t, { opacity: 0, transform: xf(0, 0) }); tl.key(e, t + 60, { opacity: 1, transform: xf(0, 0) });
      tl.key(e, t + 420, { opacity: 0, transform: xf(-Math.cos(a) * d, -Math.sin(a) * d, 0.4) }, 'ease-in');
    }
    shake(c, 900, 1000, p => FS * (0.01 + 0.05 * p), 40);
    // The throw.
    const TT = 1950, TI = 2280, mid = { x: (O.x + P.x) / 2, y: O.y - FS * 0.3 };
    mon.go(TT - 100, { sy: 0.92, r: 10 }); mon.go(TT + 80, { x: H.x - FS * 0.2, sy: 1.08, r: -12 }, 'ease-out');
    tl.key(nova, TT, { opacity: 1, transform: xf(0, 0, 1) });
    tl.key(nova, TT + 160, { opacity: 1, transform: xf(mid.x - O.x, mid.y - O.y, 0.9) }, 'ease-out');
    tl.key(nova, TI, { opacity: 1, transform: xf(P.x - O.x, P.y - O.y, 0.8) }, 'ease-in');
    tl.key(nova, TI + 40, { opacity: 0, transform: xf(P.x - O.x, P.y - O.y, 2) });
    streak(c, TT + 60, TI, mid, P, 1.6, 'red');
    guardUp(c, P, TI - 80, TI + 300);
    negative(c, TI, 70); flash(c, TI, 1, 80, 420); shake(c, TI, 650, FS * 0.22);
    const boom = put(c.fx, 'cine-boom', P.x, P.y, FS * 2.6, FS * 2.6);
    tl.key(boom, TI - 1, { opacity: 0, transform: 'scale(.2)' }); tl.key(boom, TI + 30, { opacity: 1, transform: 'scale(.6)' });
    tl.key(boom, TI + 380, { opacity: 0, transform: 'scale(1.5)' }, 'ease-out');
    const col = put(c.back, 'cine-pillar red', P.x, c.vh / 2, FS * 1.6, c.vh * 1.3);
    tl.key(col, TI - 1, { opacity: 0, transform: 'scaleX(1)' }); tl.key(col, TI + 20, { opacity: 1, transform: 'scaleX(1)' }); tl.key(col, TI + 560, { opacity: 0, transform: 'scaleX(.15)' }, 'ease-out');
    impact(c, TI, P, -45, 2, 'red');
    for (let i = 0; i < 14; i++) {
      const a = -Math.PI * (0.1 + R() * 0.8), len = FS * (1 + R() * 1.4);
      const e = put(c.fx, 'cine-mote ember', P.x, P.y, FS * 0.11, FS * 0.11);
      tl.key(e, TI, { opacity: 0, transform: xf(0, 0) }); tl.key(e, TI + 20, { opacity: 1, transform: xf(0, 0) });
      tl.key(e, TI + 600, { opacity: 0, transform: xf(Math.cos(a) * len, Math.sin(a) * len + FS * 0.8, 0.5) }, 'cubic-bezier(.2,.8,.6,1)');
    }
    struck(c, me, P, TI, -1, 0.1, 1.3, 420);
    ouch(c, TI + 120, P);
    mon.go(TI + 120); mon.go(TI + 520, { x: M.x, y: M.y, s: sM, sy: 1, r: 0, g: 0 }, 'cubic-bezier(.4,0,.2,1)');
    tl.key(heat, TI, { opacity: 0.85 }); tl.key(heat, TI + 600, { opacity: 0.3 });
    return { end: TI + 800, me: me.p, mon: mon.p };
  }
  // A curling tentacle with suckers, drawn in SVG so it bends like one. The base is at the bottom.
  const TENTACLE = '<svg viewBox="0 0 40 120" preserveAspectRatio="none"><defs><linearGradient id="cineTg" x1="0" x2="1"><stop offset="0" stop-color="#a21caf"/><stop offset=".45" stop-color="#f0abfc"/><stop offset="1" stop-color="#a21caf"/></linearGradient></defs>'
    + '<path d="M6 120C4 92 29 78 25 52C22 32 6 30 11 14C14 4 25 3 26 12C27 19 19 20 19 14C15 26 31 33 34 53C37 80 19 94 32 120Z" fill="url(#cineTg)"/>'
    + '<g fill="#fbcfe8"><circle cx="20" cy="108" r="3"/><circle cx="20" cy="92" r="2.8"/><circle cx="25" cy="76" r="2.6"/><circle cx="28" cy="60" r="2.3"/><circle cx="24" cy="44" r="2"/><circle cx="18" cy="32" r="1.7"/><circle cx="16" cy="21" r="1.4"/></g></svg>';
  // keys = [[t, props, ease], ...] on one element.
  const keysOf = (tl, el, keys) => keys.forEach(([t, p, e]) => tl.key(el, t, p, e));

  // Spore Bloom (puffcap): it breathes in deep and lets out a cloud of spores, a ring of giant mushrooms
  // sprouts up around you, and they all burst at once.
  function buildBloom(c) {
    const { tl, R, FS, P, M, me, mon, sM } = ultSetup(c);
    // A deep breath in...
    [[560, 1.06, 0.95, 1.08], [760, 0.94, 1.12, 1.2], [960, 0.9, 1.2, 1.32]].forEach(([t, sx, sy, k]) => mon.go(t, { sx, sy, s: sM * k, g: 14, gc: 'rgba(244,114,182,.9)' }, 'ease-in-out'));
    // ...and out: a stream of spores rolls over you and hangs in the air as a pink haze.
    const TB = 1080;
    mon.go(TB, { sx: 1.3, sy: 0.78, s: sM * 1.1, x: M.x + FS * 0.08 }, 'ease-out');
    mon.go(TB + 500, { sx: 1, sy: 1, s: sM, x: M.x }, 'ease-in-out');
    const haze = put(c.back, 'cine-haze', c.vw / 2, c.vh / 2, c.vw, c.vh);
    keysOf(tl, haze, [[TB + 100, { opacity: 0 }], [TB + 600, { opacity: 1 }, 'ease-out'], [2500, { opacity: 1 }], [2900, { opacity: 0 }]]);
    for (let i = 0; i < 22; i++) {
      const t = TB + i * 22, sz = FS * (0.35 + R() * 0.45), ty = (R() * 2 - 1) * FS * 0.8;
      const pf = put(c.fx, 'cine-puff' + (i % 3 ? '' : ' lime'), M.x - FS * 0.3, M.y - FS * 0.1, sz, sz);
      keysOf(tl, pf, [[t, { opacity: 0, transform: xf(0, 0, 0.3) }], [t + 60, { opacity: 0.9, transform: xf(-FS * 0.2, 0, 0.5) }],
        [t + 520, { opacity: 0.75, transform: xf(P.x - M.x + FS * 0.3 + (R() - 0.5) * FS, ty, 1.3) }, 'cubic-bezier(.2,.6,.4,1)'], [t + 900, { opacity: 0, transform: xf(P.x - M.x + (R() - 0.5) * FS * 1.4, ty - FS * 0.4, 1.8) }, 'ease-out']]);
    }
    me.go(TB + 400); me.go(TB + 700, { sat: 0.6, r: -6 }, 'ease-in-out'); me.go(TB + 1000, { r: 5 }, 'ease-in-out'); me.go(TB + 1300, { r: -4 }, 'ease-in-out');
    // The ring of mushrooms, popping up out of the ground one after another.
    const G = P.y + FS * 0.62, spots = [[-1.05, 0.8], [1.0, 0.9], [-0.55, 1.15], [0.55, 1.05], [0, 1.35]];
    const TS = 1450, caps = [];
    spots.forEach(([dx, k], i) => {
      const h = FS * 0.95 * k, sh = put(c.fx, 'cine-shroom', P.x + dx * FS, G - h / 2, h * 0.9, h);
      sh.innerHTML = '<i></i>';
      if (i === 4) sh.style.zIndex = -1;
      const t = TS + i * 90;
      keysOf(tl, sh, [[t - 1, { opacity: 0, transform: 'translateY(30%) scale(.1,0)' }], [t, { opacity: 1, transform: 'translateY(30%) scale(.2,.1)' }],
        [t + 160, { opacity: 1, transform: 'translateY(0%) scale(.9,1.18)' }, 'cubic-bezier(.2,.9,.3,1.2)'], [t + 260, { opacity: 1, transform: 'translateY(0%) scale(1.08,.9)' }, 'ease-out'],
        [t + 300, { opacity: 1, transform: 'translateY(0%) scale(1,1)' }, 'ease-out'],
        [2120, { opacity: 1, transform: 'translateY(0%) scale(1,1)' }], [2260, { opacity: 1, transform: 'translateY(-4%) scale(1.25,1.3)' }, 'ease-in'], [2290, { opacity: 0, transform: 'translateY(-4%) scale(1.6,1.6)' }]]);
      caps.push({ x: P.x + dx * FS, y: G - h * 0.75 });
      shake(c, t, 120, FS * 0.03);
    });
    // They all burst.
    const TX = 2280;
    flash(c, TX, 0.55, 30, 300); shake(c, TX, 500, FS * 0.16);
    caps.forEach((p, i) => impact(c, TX + i * 18, p, -90, 1, 'pink'));
    for (let i = 0; i < 26; i++) {
      const a = R() * Math.PI * 2, d = FS * (0.8 + R() * 1.6), sz = FS * (0.1 + R() * 0.12), o = caps[i % caps.length];
      const sp = put(c.fx, 'cine-mote spore', o.x, o.y, sz, sz);
      keysOf(tl, sp, [[TX - 1, { opacity: 0, transform: xf(0, 0) }], [TX + 20, { opacity: 1, transform: xf(0, 0) }], [TX + 700, { opacity: 0, transform: xf(Math.cos(a) * d, Math.sin(a) * d - FS * 0.3, 0.4) }, 'cubic-bezier(.1,.7,.4,1)']]);
    }
    guardUp(c, P, TX - 120, TX + 300);
    struck(c, me, P, TX, -0.4, -1, 1.1, 460);
    me.go(TX + 700, { sat: 1, r: 0 }, 'ease-out');
    ouch(c, TX + 80, P);
    return { end: TX + 750, me: me.p, mon: mon.p };
  }

  // Riptide Crush (crab): the sea rises, the crab rides a huge wave in and it breaks over you, then a giant claw
  // snaps shut on you.
  function buildRiptide(c) {
    const { tl, R, FS, P, M, me, mon, sM } = ultSetup(c);
    const water = put(c.back, 'cine-water', c.vw / 2, c.vh, c.vw * 1.2, c.vh * 0.7);
    water.innerHTML = '<i></i>';
    keysOf(tl, water, [[450, { opacity: 0, transform: 'translateY(0%)' }], [1000, { opacity: 1, transform: `translateY(${-c.vh * 0.12}px)` }, 'ease-out'], [2500, { opacity: 1, transform: `translateY(${-c.vh * 0.1}px)` }], [2900, { opacity: 0, transform: 'translateY(0%)' }]]);
    // Riding the wave in.
    const wave = put(c.fx, 'cine-bigwave', M.x + FS * 0.5, P.y + FS * 0.1, FS * 2.4, FS * 2.2);
    wave.style.zIndex = -1;
    const TW = 1000, TC = 1650; // wave builds, then crashes over you
    keysOf(tl, wave, [[TW - 100, { opacity: 0, transform: 'translate(0px,40%) scale(.6,.2)' }], [TW + 200, { opacity: 1, transform: 'translate(0px,0%) scale(1,1)' }, 'cubic-bezier(.2,.8,.3,1)'],
      [TC - 50, { opacity: 1, transform: `translate(${P.x - M.x - FS * 0.6}px,0%) scale(1.15,1.1)` }, 'cubic-bezier(.5,0,.8,.5)'],
      [TC + 250, { opacity: 0, transform: `translate(${P.x - M.x - FS * 1.6}px,20%) scale(1.3,.5)` }, 'ease-out']]);
    mon.go(TW); mon.go(TW + 200, { y: P.y - FS * 1.05, x: M.x + FS * 0.4, r: -12, g: 14, gc: 'rgba(45,212,191,.9)' }, 'cubic-bezier(.2,.8,.3,1)');
    mon.go(TC - 50, { x: P.x + FS * 0.2, y: P.y - FS * 1.2, r: -24 }, 'cubic-bezier(.5,0,.8,.5)');
    guardUp(c, P, TC - 100, 2400);
    impact(c, TC, { x: P.x + FS * 0.2, y: P.y - FS * 0.1 }, 0, 1.4, 'aqua'); flash(c, TC, 0.35, 20, 200); shake(c, TC, 420, FS * 0.14);
    for (let i = 0; i < 18; i++) {
      const a = -Math.PI * (0.15 + R() * 0.7) + Math.PI * (R() > 0.5 ? 0 : 0), len = FS * (0.8 + R() * 1.3), sz = FS * (0.08 + R() * 0.1);
      const d = put(c.fx, 'cine-drop aqua', P.x + FS * 0.1, P.y, sz, sz);
      keysOf(tl, d, [[TC - 1, { opacity: 0, transform: xf(0, 0) }], [TC + 20, { opacity: 1, transform: xf(0, 0) }], [TC + 620, { opacity: 0, transform: xf(Math.cos(a) * len - FS * 0.4, Math.sin(a) * len + FS * 0.9, 0.6) }, 'cubic-bezier(.2,.8,.6,1)']]);
    }
    struck(c, me, P, TC, -1, 0.3, 1, 260);
    // The claw: two jaws as big as you swing shut.
    const TP = 2050, J = { x: P.x, y: P.y };
    mon.go(TC + 150, { x: P.x + FS * 0.95, y: P.y - FS * 0.15, r: 0, s: sM * 1.15 }, 'cubic-bezier(.2,.8,.3,1)');
    const top = put(c.fx, 'cine-jaw', J.x, J.y - FS * 0.32, FS * 1.5, FS * 0.62), bot = put(c.fx, 'cine-jaw b', J.x, J.y + FS * 0.32, FS * 1.5, FS * 0.62);
    keysOf(tl, top, [[TC + 200, { opacity: 0, transform: 'rotate(-48deg)' }], [TC + 320, { opacity: 1, transform: 'rotate(-52deg)' }], [TP, { opacity: 1, transform: 'rotate(0deg)' }, 'cubic-bezier(.7,0,1,.6)'], [TP + 300, { opacity: 1, transform: 'rotate(-6deg)' }], [TP + 500, { opacity: 0, transform: 'rotate(-30deg)' }, 'ease-in']]);
    keysOf(tl, bot, [[TC + 200, { opacity: 0, transform: 'rotate(48deg)' }], [TC + 320, { opacity: 1, transform: 'rotate(52deg)' }], [TP, { opacity: 1, transform: 'rotate(0deg)' }, 'cubic-bezier(.7,0,1,.6)'], [TP + 300, { opacity: 1, transform: 'rotate(6deg)' }], [TP + 500, { opacity: 0, transform: 'rotate(30deg)' }, 'ease-in']]);
    negative(c, TP, 60); impact(c, TP, P, 0, 1.7, 'aqua'); flash(c, TP, 0.6, 40, 260); shake(c, TP, 520, FS * 0.2);
    me.go(TP - 20); me.go(TP, { sy: 0.62, sx: 1.12, b: 2.2 }); me.go(TP + 300, { sy: 0.7, b: 1.4 }); me.go(TP + 520, { sy: 1, sx: 1, b: 1 }, 'cubic-bezier(.2,.7,.3,1.4)');
    ouch(c, TP + 60, P);
    mon.go(TP + 300); mon.go(TP + 700, { x: M.x, y: M.y, s: sM, g: 0 }, 'cubic-bezier(.4,0,.2,1)');
    return { end: TP + 800, me: me.p, mon: mon.p };
  }

  // Landslide (golem): it raises its fists and smashes the ground, cracks race towards you, then the sky falls in
  // rocks, finished off by one huge boulder.
  function buildLandslide(c) {
    const { tl, R, FS, P, M, me, mon, sM } = ultSetup(c);
    mon.go(560, { g: 0 });
    mon.go(1000, { y: M.y - FS * 1.0, s: sM * 1.3, sy: 1.12, r: 6, g: 26, gc: 'rgba(251,191,36,.95)' }, 'cubic-bezier(.2,.8,.3,1)');
    for (let t = 1000, i = 0; t < 1180; t += 45, i++) mon.go(t, { x: M.x + (i % 2 ? 1 : -1) * FS * 0.02 });
    const TS = 1250, G = { x: M.x, y: M.y + FS * 0.5 };
    mon.go(TS, { x: M.x, y: M.y + FS * 0.08, sy: 0.78, sx: 1.2, r: 0, s: sM * 1.15 }, 'cubic-bezier(.8,0,1,.6)');
    mon.go(TS + 200, { sy: 1, sx: 1, y: M.y, s: sM }, 'ease-out');
    groundSlam(c, TS, G, 'amber');
    // Cracks run along the ground to your feet.
    [0, 1, 2].forEach(i => {
      const k = put(c.back, 'cine-crack', G.x, G.y + (i - 1) * FS * 0.12, M.x - P.x, Math.max(3, FS * 0.05), true);
      keysOf(tl, k, [[TS + 40 + i * 30, { opacity: 0, transform: `rotate(${180 + (i - 1) * 4}deg) scaleX(0)` }], [TS + 380 + i * 30, { opacity: 1, transform: `rotate(${180 + (i - 1) * 4}deg) scaleX(1)` }, 'cubic-bezier(.3,.6,.4,1)'], [2700, { opacity: 0.8, transform: `rotate(${180 + (i - 1) * 4}deg) scaleX(1)` }], [2900, { opacity: 0, transform: `rotate(${180 + (i - 1) * 4}deg) scaleX(1)` }]]);
    });
    // The rockfall.
    const TR = TS + 420;
    for (let i = 0; i < 9; i++) {
      const t = TR + i * 70, x = P.x + (R() * 2 - 1) * FS * 0.75, sz = FS * (0.3 + R() * 0.28), y1 = P.y + (R() - 0.3) * FS * 0.4;
      const rk = put(c.fx, 'cine-rock', x, -FS, sz, sz), spin = (R() * 2 - 1) * 300;
      keysOf(tl, rk, [[t - 260, { opacity: 1, transform: 'translate(0px,0px) rotate(0deg)' }], [t, { opacity: 1, transform: `translate(0px,${y1 + FS}px) rotate(${spin}deg)` }, 'cubic-bezier(.6,0,1,.8)'],
        [t + 40, { opacity: 1, transform: `translate(${(R() - 0.5) * FS * 0.3}px,${y1 + FS - FS * 0.25}px) rotate(${spin * 1.2}deg)` }, 'ease-out'], [t + 260, { opacity: 0, transform: `translate(${(R() - 0.5) * FS * 0.9}px,${y1 + FS + FS * 0.3}px) rotate(${spin * 1.5}deg)` }, 'ease-in']]);
      if (i % 2 === 0) { impact(c, t, { x, y: y1 }, -90, 0.7, 'amber'); struck(c, me, P, t, (x > P.x ? -1 : 1) * 0.3, 0.6, 0.6, 140); }
      shake(c, t, 120, FS * 0.06);
    }
    // The big one.
    const TB = TR + 760, big = put(c.fx, 'cine-rock big', P.x, -FS * 2, FS * 1.5, FS * 1.4);
    keysOf(tl, big, [[TB - 420, { opacity: 1, transform: 'translate(0px,0px) rotate(-30deg)' }], [TB, { opacity: 1, transform: `translate(0px,${P.y + FS * 1.7}px) rotate(20deg)` }, 'cubic-bezier(.7,0,1,.7)'],
      [TB + 80, { opacity: 1, transform: `translate(0px,${P.y + FS * 1.95}px) rotate(24deg) scale(1.1,.85)` }, 'ease-out'], [TB + 160, { opacity: 0, transform: `translate(0px,${P.y + FS * 2}px) rotate(24deg) scale(1.4,.5)` }]]);
    guardUp(c, P, TB - 150, TB + 280);
    negative(c, TB, 70); flash(c, TB, 0.9, 60, 380); shake(c, TB, 650, FS * 0.24);
    impact(c, TB, P, -90, 2, 'amber');
    for (let i = 0; i < 6; i++) {
      const side = i % 2 ? 1 : -1, d = put(c.fx, 'cine-dust', P.x + side * FS * 0.3, P.y + FS * 0.4, FS * (1 + R() * 0.6), FS * 0.8);
      keysOf(tl, d, [[TB, { opacity: 0, transform: xf(0, 0, 0.4) }], [TB + 60, { opacity: 0.9, transform: xf(0, 0, 0.7) }], [TB + 700, { opacity: 0, transform: xf(side * FS * (0.8 + R()), -FS * 0.3, 1.6) }, 'ease-out']]);
    }
    me.go(TB - 10); me.go(TB + 10, { sy: 0.55, sx: 1.25, b: 0.6, y: P.y + FS * 0.2 }); me.go(TB + 400, { sy: 1, sx: 1, b: 1, y: P.y }, 'cubic-bezier(.2,.7,.3,1.4)');
    ouch(c, TB + 100, P);
    mon.go(TB + 200, { g: 0 });
    return { end: TB + 700, me: me.p, mon: mon.p };
  }

  // Midnight Toll (clockwork owl): a giant clock face fills the sky, its hands race round to midnight, and the
  // bell tolls three times, each chime a shockwave that hits you.
  function buildToll(c) {
    const { tl, R, FS, P, M, me, mon, sM } = ultSetup(c);
    const dark = put(c.back, 'cine-dark', c.vw / 2, c.vh / 2, c.vw, c.vh);
    keysOf(tl, dark, [[420, { opacity: 0 }], [900, { opacity: 0.7 }], [2700, { opacity: 0.7 }], [3000, { opacity: 0 }]]);
    const C = { x: c.cx, y: c.cy - FS * 0.15 }, S = Math.min(c.vh * 0.78, FS * 3.6);
    const clock = put(c.back, 'cine-clock', C.x, C.y, S, S);
    clock.innerHTML = '<b class="h"></b><b class="m"></b><i></i>';
    const [hh, mm] = clock.querySelectorAll('b');
    keysOf(tl, clock, [[500, { opacity: 0, transform: 'scale(.6) rotate(-20deg)' }], [900, { opacity: 1, transform: 'scale(1) rotate(0deg)' }, 'cubic-bezier(.2,.8,.3,1)'], [2700, { opacity: 1, transform: 'scale(1) rotate(0deg)' }], [3000, { opacity: 0, transform: 'scale(1.15) rotate(0deg)' }]]);
    // The hands race to midnight, then lock with a jolt.
    const TM = 1650;
    keysOf(tl, mm, [[600, { transform: 'rotate(120deg)' }], [TM, { transform: 'rotate(1440deg)' }, 'cubic-bezier(.5,0,.3,1)'], [TM + 60, { transform: 'rotate(1446deg)' }], [TM + 140, { transform: 'rotate(1440deg)' }]]);
    keysOf(tl, hh, [[600, { transform: 'rotate(250deg)' }], [TM, { transform: 'rotate(360deg)' }, 'cubic-bezier(.5,0,.3,1)'], [TM + 60, { transform: 'rotate(364deg)' }], [TM + 140, { transform: 'rotate(360deg)' }]]);
    for (let t = 700, i = 0; t < TM; t += 90, i++) mon.go(t, { r: i % 2 ? 8 : -8, g: 16, gc: 'rgba(252,211,77,.95)' });
    mon.go(TM, { r: 0, s: sM * 1.12 }, 'ease-out');
    shake(c, TM, 160, FS * 0.06); flash(c, TM, 0.25, 0, 140);
    // Three chimes.
    [0, 330, 660].forEach((d, i) => {
      const t = TM + 200 + d, last = i === 2;
      const ring = put(c.fx, 'cine-ring gold', C.x, C.y, S * 0.5, S * 0.5);
      keysOf(tl, ring, [[t - 1, { opacity: 0, transform: 'scale(.5)' }], [t, { opacity: 1, transform: 'scale(.6)' }], [t + 520, { opacity: 0, transform: `scale(${last ? 4 : 3})` }, 'cubic-bezier(.1,.7,.3,1)']]);
      const dong = put(c.hud, 'cine-dong', C.x, C.y + S * 0.24, FS * 1.4, FS * 0.4);
      dong.textContent = 'DONG';
      dong.style.fontSize = FS * (last ? 0.36 : 0.26) + 'px';
      keysOf(tl, dong, [[t - 1, { opacity: 0, transform: 'scale(.5)' }], [t + 80, { opacity: 1, transform: 'scale(1.15)' }, 'ease-out'], [t + 260, { opacity: 0, transform: 'scale(1.3) translateY(-20%)' }, 'ease-in']]);
      keysOf(tl, clock, [[t, { opacity: 1, transform: 'scale(1) rotate(0deg)' }], [t + 60, { opacity: 1, transform: `scale(${last ? 1.06 : 1.03}) rotate(${i % 2 ? 1.5 : -1.5}deg)` }], [t + 200, { opacity: 1, transform: 'scale(1) rotate(0deg)' }, 'ease-out']]);
      const hit = t + 160;
      impact(c, hit, P, 0, last ? 1.6 : 0.9, 'gold'); shake(c, hit, last ? 520 : 220, FS * (last ? 0.2 : 0.09));
      struck(c, me, P, hit, -1, 0, last ? 1.3 : 0.7, last ? 420 : 200);
      if (last) { negative(c, hit, 60); flash(c, hit, 0.6, 30, 300); }
    });
    guardUp(c, P, TM + 200, TM + 1000);
    ouch(c, TM + 900, P);
    mon.go(TM + 1000); mon.go(TM + 1300, { s: sM, g: 0 }, 'ease-in-out');
    return { end: TM + 1350, me: me.p, mon: mon.p };
  }

  // Maelstrom (kraken): a whirlpool opens under you and drags you round and down, tentacles rise out of it to
  // hold you, and a giant one comes crashing down on top.
  function buildMaelstrom(c) {
    const { tl, R, FS, P, M, me, mon, sM } = ultSetup(c);
    const dark = put(c.back, 'cine-deep', c.vw / 2, c.vh / 2, c.vw, c.vh);
    keysOf(tl, dark, [[420, { opacity: 0 }], [900, { opacity: 1 }], [2700, { opacity: 1 }], [3000, { opacity: 0 }]]);
    const V = { x: P.x, y: P.y + FS * 0.45 };
    const vortex = put(c.back, 'cine-vortex', V.x, V.y, FS * 3, FS * 1.1);
    vortex.innerHTML = '<i></i>';
    keysOf(tl, vortex, [[600, { opacity: 0, transform: 'scale(.2)' }], [1000, { opacity: 1, transform: 'scale(1)' }, 'cubic-bezier(.2,.8,.3,1)'], [2500, { opacity: 1, transform: 'scale(1.1)' }], [2900, { opacity: 0, transform: 'scale(.3)' }, 'ease-in']]);
    for (let t = 600, i = 0; t < 1300; t += 140, i++) mon.go(t, { y: M.y + (i % 2 ? -1 : 1) * FS * 0.05, g: 18, gc: 'rgba(232,121,249,.9)' }, 'ease-in-out');
    // Round and down.
    me.go(900); me.go(1700, { r: -540, s: me.p.s * 0.78, y: P.y + FS * 0.22, sat: 0.6 }, 'cubic-bezier(.5,0,.5,1)');
    // Tentacles rise and hold you.
    const T0 = 1250;
    [[-0.85, -14, 1.2], [0.8, 16, 1.1], [-0.4, -5, 0.9], [0.45, 7, 0.95]].forEach(([dx, rot, k], i) => {
      const h = FS * 1.5 * k, te = put(c.fx, 'cine-tent', P.x + dx * FS, V.y - h / 2, FS * 0.5, h);
      te.innerHTML = TENTACLE; if (dx > 0) te.classList.add('flip');
      if (i > 1) te.style.zIndex = -1;
      const t = T0 + i * 90, base = `rotate(${rot}deg)`;
      keysOf(tl, te, [[t - 1, { opacity: 0, transform: `${base} scaleY(0)` }], [t, { opacity: 1, transform: `${base} scaleY(.1)` }], [t + 260, { opacity: 1, transform: `rotate(${rot * 1.6}deg) scaleY(1.05)` }, 'cubic-bezier(.2,.8,.3,1)'],
        [t + 500, { opacity: 1, transform: `rotate(${-rot * 0.8}deg) scaleY(1)` }, 'ease-in-out'], [2050, { opacity: 1, transform: `rotate(${-rot * 0.5}deg) scaleY(.95)` }], [2400, { opacity: 0, transform: `rotate(${rot}deg) scaleY(0)` }, 'ease-in']]);
    });
    // The slam from above.
    const TS = 2050, big = put(c.fx, 'cine-tent big', P.x + FS * 0.1, P.y - FS * 1.25, FS * 0.95, FS * 2.5);
    big.innerHTML = TENTACLE;
    keysOf(tl, big, [[TS - 380, { opacity: 0, transform: 'translateY(-20%) rotate(-95deg)' }], [TS - 220, { opacity: 1, transform: 'translateY(0%) rotate(-80deg)' }, 'ease-out'],
      [TS, { opacity: 1, transform: 'translateY(0%) rotate(5deg)' }, 'cubic-bezier(.7,0,1,.6)'], [TS + 200, { opacity: 1, transform: 'translateY(0%) rotate(0deg)' }], [TS + 460, { opacity: 0, transform: 'translateY(-40%) rotate(-25deg)' }, 'ease-in']]);
    guardUp(c, P, TS - 150, TS + 300);
    negative(c, TS, 60); impact(c, TS, { x: P.x, y: P.y + FS * 0.1 }, -90, 1.8, 'pink'); flash(c, TS, 0.6, 40, 280); shake(c, TS, 600, FS * 0.22);
    for (let i = 0; i < 16; i++) {
      const a = -Math.PI * (0.1 + R() * 0.8), len = FS * (0.8 + R() * 1.2), sz = FS * (0.08 + R() * 0.1);
      const d = put(c.fx, 'cine-drop aqua', V.x, V.y - FS * 0.2, sz, sz);
      keysOf(tl, d, [[TS - 1, { opacity: 0, transform: xf(0, 0) }], [TS + 20, { opacity: 1, transform: xf(0, 0) }], [TS + 650, { opacity: 0, transform: xf(Math.cos(a) * len, Math.sin(a) * len + FS * 0.9, 0.6) }, 'cubic-bezier(.2,.8,.6,1)']]);
    }
    me.go(TS - 10); me.go(TS + 10, { sy: 0.6, sx: 1.2, b: 2 });
    // Flung back out.
    me.go(TS + 220, { y: P.y - FS * 0.7, x: P.x - FS * 0.3, sy: 1, sx: 1, r: -720, s: me.p.s / 0.78, b: 1.3 }, 'ease-out');
    me.go(TS + 520, { y: P.y, x: P.x, r: -720, b: 1, sat: 1 }, 'cubic-bezier(.5,0,.6,1)');
    me.go(TS + 600, { sy: 0.86 }); me.go(TS + 700, { sy: 1 });
    ouch(c, TS + 80, P);
    mon.go(TS + 300, { y: M.y, g: 0 }, 'ease-out');
    return { end: TS + 800, me: me.p, mon: mon.p };
  }
  const ULT_BUILD = [buildGulp, buildSwarm, buildGaze, buildSiphon, buildNova, buildBloom, buildRiptide, buildLandslide, buildToll, buildMaelstrom];
  const BUILD = { ult: c => ULT_BUILD[(c.extra.mi || 0) % ULT_BUILD.length](c), finisher: buildFinisher, ultra: buildUltra, volt: buildVolt, overdrive: buildOverdrive, stormfin: buildStormfin, triple: buildTriple, counter: buildCounter, thunder: buildThunder, overload: buildOverload, ricochet: buildRicochet, wind: buildWind,
    meteor: buildMeteor, nova: buildSupernova, guardian: buildGuardian,
    riposte: buildRiposte, prism: buildPrism, fortress: buildFortress, breaker: buildBreaker, rapid: buildRapid, arc: buildArc, gale: buildGale,
    fist: buildFist, cyclone: buildCyclone, rebound: buildRebound, pointblank: buildPointblank, reactor: buildReactor,
    phantom: buildPhantom, judgement: buildJudgement, bigbang: buildBigbang, checkmate: buildCheckmate,
    eslash: buildEslash, ecannon: buildEcannon, barrier: buildBarrier, tstrike: buildTstrike, lblast: buildLblast, sguard: buildSguard };

  // Reduced motion: no movement at all, just a title card with the move and the damage, then back to the battle.
  function buildReduced(c, kind) {
    const { tl } = c;
    tl.key(c.bg, 0, { opacity: 0 }); tl.key(c.bg, 200, { opacity: 0.92 });
    c.me.el.remove(); c.mon.el.remove();
    tl.cue(1, c.onHidden);
    const card = c.hud.appendChild(document.createElement('div'));
    card.className = 'cine-card ' + kind + (c.extra.secret ? ' secret' : '');
    card.innerHTML = '<b></b><span></span>';
    card.firstChild.textContent = c.name;
    const parts = c.extra.beams && c.extra.beams.length > 1 ? c.extra.beams : [c.dmg, c.extra.dmg2].filter(Boolean);
    card.lastChild.textContent = parts.length ? parts.map(d => '-' + d).join(' ') + (c.extra.heal ? ' +' + c.extra.heal : '') : c.extra.heal ? '+' + c.extra.heal : '';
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
    const stage = makeStage(kind, o);
    document.body.appendChild(stage);
    const q = s => stage.querySelector(s);
    const [barT, barB] = stage.querySelectorAll('.cine-bars i');
    const vw = window.innerWidth, vh = window.innerHeight;
    const FS = Math.max(72, Math.min(170, Math.min(vw, vh) * 0.2));
    const c = {
      o, stage, R: rng({ ultra: 97, volt: 131, overdrive: 151, stormfin: 173 }[kind] || 7), vw, vh, cx: vw / 2, cy: vh * 0.5, FS, D: Math.min(vw * 0.27, FS * 1.6),
      root: o.root, dmg: o.dmg, name: o.name, extra: o.extra || {}, reduced: reduced(), combo: !['finisher', 'ultra', 'volt', 'overdrive', 'stormfin'].includes(kind),
      bg: q('.cine-bg'), tint: q('.cine-tint'), cam: q('.cine-cam'), shakeEl: q('.cine-shake'), lines: q('.cine-lines'), vlines: q('.cine-vlines'),
      back: q('.cine-back'), fx: q('.cine-fx'), hud: q('.cine-hud'), flashEl: q('.cine-flash'), skipEl: q('.cine-skip'), barT, barB,
      onHidden: () => { try { o.onHidden && o.onHidden(); } catch (e) { /* ignore */ } },
    };
    const fighters = q('.cine-fighters');
    c.boost = kind === 'ult' ? {} : { crit: !!c.extra.crit, doubled: !!c.extra.doubled };
    c.me = fighter(fighters, o.me, 'me');
    c.mon = fighter(fighters, o.mon, 'mon');
    c.portrait = kind === 'ult' ? bodyOf(o.mon) : bodyOf(o.me); // whoever's move it is gets the cut-in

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
