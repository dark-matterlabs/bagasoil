/* Bag A Soil: scroll hero, reels, reveals */
(() => {
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- Hero: scroll-scrubbed frame sequence ---------- */
  const hero = document.getElementById('hero');
  const stage = hero.querySelector('.hero__stage');
  const canvas = document.getElementById('heroCanvas');
  const ctx = canvas.getContext('2d');
  const hint = document.getElementById('heroHint');
  const words = [...hero.querySelectorAll('.hw')];
  const lines = [...hero.querySelectorAll('.hl')];
  const fab = document.getElementById('fab');
  const nav = document.getElementById('nav');
  const BEATS = [0, 0.42, 0.74];      // where "A…" and "Soil." start, matched to the clip

  const COUNT = +canvas.dataset.frames;
  const name = i => canvas.dataset.path + String(i).padStart(3, '0') + canvas.dataset.ext;
  const frames = new Array(COUNT);   // decoded Image objects, filled as they arrive
  let progress = 0;                  // scroll progress through the hero, 0..1
  let shown = 0;                     // smoothed frame position (float)
  let drawn = -1;                    // last drawn position, to skip redundant draws

  // Load frame 0 first, then coarse-to-fine so scrubbing works before everything is in
  const order = [0];
  for (let step = 32; step >= 1; step = step / 2) {
    for (let i = 0; i < COUNT; i += step) if (!order.includes(i)) order.push(i);
  }
  let next = 0;
  function loadNext() {
    if (next >= order.length) return;
    const i = order[next++];
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => { frames[i] = img; drawn = -1; loadNext(); };
    img.onerror = loadNext;
    img.src = name(i);
  }
  for (let k = 0; k < 6; k++) loadNext(); // a few parallel requests

  function nearest(i) {
    if (frames[i]) return i;
    for (let d = 1; d < COUNT; d++) {
      if (frames[i - d]) return i - d;
      if (frames[i + d]) return i + d;
    }
    return -1;
  }

  function sizeCanvas() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const r = canvas.getBoundingClientRect();
    canvas.width = Math.round(r.width * dpr);
    canvas.height = Math.round(r.height * dpr);
    drawn = -1;
  }

  // Full-bleed cover. When the screen is wider than the video, more is trimmed from the top
  // than the bottom, so the soil line stays in view.
  function paint(img, alpha) {
    const cw = canvas.width, ch = canvas.height, iw = img.naturalWidth, ih = img.naturalHeight;
    const s = Math.max(cw / iw, ch / ih);
    const w = iw * s, h = ih * s;
    ctx.globalAlpha = alpha;
    ctx.drawImage(img, (cw - w) / 2, (ch - h) * 0.6, w, h);
  }

  function render(pos) {
    const a = Math.floor(pos), t = pos - a;
    const ia = nearest(a);
    if (ia < 0) return;
    paint(frames[ia], 1);
    // cross-fade into the next frame for extra smoothness
    const ib = Math.min(a + 1, COUNT - 1);
    if (t > 0.01 && frames[ib] && ib !== ia) paint(frames[ib], t);
    ctx.globalAlpha = 1;
  }

  function readScroll() {
    const start = hero.offsetTop;
    const span = hero.offsetHeight - innerHeight;
    progress = clamp((scrollY - start) / span);
    stage.style.setProperty('--p', progress.toFixed(4));
    const fall = clamp((progress - 0.02) / 0.09);      // the bag drops in over frames 4 to 20
    stage.style.setProperty('--fall', (fall * fall * (3 - 2 * fall)).toFixed(3));
    let beat = 0;
    BEATS.forEach((b, i) => { if (progress >= b) beat = i; });
    words.forEach(w => {
      const i = +w.dataset.beat;
      w.classList.toggle('is-on', i === beat);
      w.classList.toggle('is-past', i < beat);
    });
    lines.forEach(l => l.classList.toggle('is-on', +l.dataset.beat === beat));
    hint.style.opacity = progress > 0.02 ? 0 : 1;
    nav.classList.toggle('is-shown', scrollY >= start + span - 2); // white bar behind the nav once the content starts
    fab.classList.toggle('is-on', scrollY > start + span + innerHeight * 0.3); // appears once the hero is done
  }

  function tick() {
    const target = progress * (COUNT - 1);
    shown += (target - shown) * (reduceMotion ? 1 : 0.18);
    if (Math.abs(target - shown) < 0.002) shown = target;
    if (Math.abs(shown - drawn) > 0.002) { render(shown); drawn = shown; }
    requestAnimationFrame(tick);
  }

  addEventListener('scroll', readScroll, { passive: true });
  addEventListener('resize', () => { sizeCanvas(); readScroll(); });
  sizeCanvas();
  readScroll();
  shown = progress * (COUNT - 1);
  requestAnimationFrame(tick);

  /* ---------- Reveal on scroll ---------- */
  const revealIO = new IntersectionObserver(entries => {
    entries.forEach(e => {
      if (e.isIntersecting) { e.target.classList.add('is-in'); revealIO.unobserve(e.target); }
    });
  }, { rootMargin: '0px 0px -10% 0px' });
  document.querySelectorAll('.reveal').forEach(el => revealIO.observe(el));

  /* ---------- Impact: rolling digits ---------- */
  const odo = document.getElementById('odo');
  const odoText = document.getElementById('odoText');
  if (odo && !reduceMotion) {
    const final = odo.textContent.trim();
    odo.textContent = '';
    const strips = [];
    let n = 0;
    for (const ch of final) {
      const cell = document.createElement('span');
      cell.setAttribute('aria-hidden', 'true');
      if (/\d/.test(ch)) {
        cell.className = 'odo__d';
        const strip = document.createElement('span');
        strip.className = 'odo__strip';
        const spins = 2 + n;                     // later digits spin a little longer
        let html = '';
        for (let k = 0; k < spins * 10 + (+ch) + 1; k++) html += '<span>' + (k % 10) + '</span>';
        strip.innerHTML = html;
        strip.dataset.stop = spins * 10 + (+ch);
        strip.style.transitionDuration = (1.2 + n * 0.16) + 's';   // settle left to right
        cell.appendChild(strip);
        strips.push(strip);
        n++;
      } else {
        cell.className = 'odo__sep';
        cell.textContent = ch;
      }
      odo.appendChild(cell);
    }
    const total = 1.2 + (n - 1) * 0.16;
    new IntersectionObserver((entries, io) => {
      if (!entries[0].isIntersecting) return;
      io.disconnect();
      requestAnimationFrame(() => {
        strips.forEach(st => { st.style.transform = 'translateY(' + (-st.dataset.stop * 1.1) + 'em)'; });
        setTimeout(() => odoText.classList.add('is-in'), total * 1000 - 300);
      });
    }, { threshold: 0.5 }).observe(odo);
  } else if (odoText) {
    odoText.classList.add('is-in');
  }

  /* ---------- Reels: load near view, play only when visible ---------- */
  const reelIO = new IntersectionObserver(entries => {
    entries.forEach(e => {
      const v = e.target;
      if (e.isIntersecting) {
        if (!v.src && v.dataset.src) {
          v.addEventListener('error', () => v.parentElement.classList.add('is-empty'), { once: true });
          v.src = v.dataset.src;
        }
        v.play().catch(() => {});
      } else if (v.src) {
        v.pause();
      }
    });
  }, { rootMargin: '200px 0px' });
  document.querySelectorAll('.reel video').forEach(v => reelIO.observe(v));

})();

/* ---------- Statement: scroll progress through the tall section, written to --sp ---------- */
(() => {
  const sec = document.getElementById('statement');
  if (!sec) return;
  let raf = 0;
  const read = () => {
    raf = 0;
    const r = sec.getBoundingClientRect();
    const span = Math.max(1, r.height - innerHeight);
    const p = Math.min(1, Math.max(0, -r.top / span));
    sec.style.setProperty('--sp', p.toFixed(4));
  };
  const queue = () => { if (!raf) raf = requestAnimationFrame(read); };
  addEventListener('scroll', queue, { passive: true });
  addEventListener('resize', queue);
  read();
})();

/* ---------- Certified stamps: thump in once each scrolls into view ---------- */
(() => {
  document.documentElement.classList.add('js');
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); }
  }), { threshold: 0.45 });
  document.querySelectorAll('.stamp').forEach(el => io.observe(el));
})();

/* ---------- Size chart pop-up ---------- */
(() => {
  const dlg = document.getElementById('sizes'), openers = document.querySelectorAll('[data-sizes]');
  if (!dlg || !openers.length || !dlg.showModal) return;
  const tabs = [...dlg.querySelectorAll('[role="tab"]')], body = dlg.querySelector('.sizes__body');
  const select = tab => {
    tabs.forEach(t => {
      const on = t === tab;
      t.setAttribute('aria-selected', on);
      t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
    });
    body.scrollTop = 0;
  };
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => select(t));
    t.addEventListener('keydown', e => {
      const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      const next = tabs[(to + tabs.length) % tabs.length];
      select(next);
      next.focus();
    });
  });
  openers.forEach(b => b.addEventListener('click', () => { dlg.showModal(); document.documentElement.classList.add('has-dialog'); body.scrollTop = 0; }));
  dlg.querySelector('.sizes__close').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });   // click outside the box
  dlg.addEventListener('close', () => document.documentElement.classList.remove('has-dialog'));
})();
