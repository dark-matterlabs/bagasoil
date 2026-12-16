/* Bag A Soil: Meadow Rise footer.
   Plain-JS port of the "Meadow Rise Footer" React component. A closing call to action set in a
   range of soft green hills: the hills are painted once per size into offscreen canvases (slope
   lighting, mottled grass, grain, aerial haze) and composited each frame. When the footer arrives
   a thin horizon draws out, the hills rise through it back to front while the fog lifts, the
   headline rises word by word and the link columns step up. Afterwards mist drifts between the
   ridges, the light follows the pointer and the hills shift in parallax.
   The markup lives in index.html (footer.mrf-root); this file only adds motion. */
(() => {
  const root = document.querySelector('.mrf-root');
  if (!root) return;
  const hero = root.querySelector('.mrf-hero');
  const scene = root.querySelector('.mrf-scene');
  const canvas = scene && scene.querySelector('canvas');
  if (!hero || !scene || !canvas) return;
  const ctx = canvas.getContext('2d');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- palette: white sky, greens only ---------- */
  const COLORS = {
    sky: ['#ffffff', '#eef6f0'],
    haze: '#e4efe7',
    glow: '#ffffff',
    hills: [
      ['#c7e3d1', '#aed4bb'],
      ['#a2d1b2', '#82bb98'],
      ['#73ba8c', '#549d6f'],
      ['#43a066', '#2c7f4d'],
      ['#1f7f46', '#155f34'],
      ['#155532', '#0e3c22'],
    ],
    ground: '#12301f',
    ink: '#12301f',
  };
  const SEED = 7, MIST = 0.5, DRIFT = 1;

  /* ---------- scene maths (unchanged from the component) ---------- */
  function rng(seed) {
    let a = (seed | 0) ^ 0x9e3779b9;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hex(c) {
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((c || '').trim());
    if (!m) return null;
    let h = m[1];
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const clamp = x => (x < 0 ? 0 : x > 1 ? 1 : x);
  const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };
  const ease = t => { const c = clamp(t); return 1 - (1 - c) ** 4; };

  function noiseTable(seed) {
    const rnd = rng(seed * 7919 + 17);
    const G = 32, lat = new Float32Array(G * G);
    for (let i = 0; i < lat.length; i++) lat[i] = rnd();
    const out = new Float32Array(65536);
    for (let y = 0; y < 256; y++) {
      const gy = y / 8, y0 = Math.floor(gy), fy = gy - y0, sy = fy * fy * (3 - 2 * fy);
      const r0 = (y0 % G) * G, r1 = ((y0 + 1) % G) * G;
      for (let x = 0; x < 256; x++) {
        const gx = x / 8, x0 = Math.floor(gx), fx = gx - x0, sx = fx * fx * (3 - 2 * fx);
        const c0 = x0 % G, c1 = (x0 + 1) % G;
        const a = lat[r0 + c0] + (lat[r0 + c1] - lat[r0 + c0]) * sx;
        const b = lat[r1 + c0] + (lat[r1 + c1] - lat[r1 + c0]) * sx;
        out[(y << 8) | x] = a + (b - a) * sy;
      }
    }
    return out;
  }
  function sample(t, x, y) {
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0;
    const xa = x0 & 255, xb = (x0 + 1) & 255, ya = (y0 & 255) << 8, yb = ((y0 + 1) & 255) << 8;
    const a = t[ya | xa] + (t[ya | xb] - t[ya | xa]) * fx;
    const b = t[yb | xa] + (t[yb | xb] - t[yb | xa]) * fx;
    return a + (b - a) * fy;
  }
  function layerSpec(i, n, seed) {
    const q = n > 1 ? i / (n - 1) : 1;
    const rnd = rng(seed * 977 + i * 131 + 7);
    const count = q > 0.9 ? 2 : 3 + Math.floor(rnd() * 1.6);
    const domes = [], span = 2.8 / count, lean = i % 2 ? 1 : -1;
    for (let k = 0; k < count; k++) {
      const c = -1.4 + (k + 0.15 + rnd() * 0.7) * span;
      domes.push({ c, w: (0.3 + rnd() * 0.32) * (1 + q * 0.7), h: 0.42 + rnd() * 0.42 + 0.16 * Math.max(0, Math.min(1, 0.5 + c * lean * 0.6)) });
    }
    return {
      q, base: 0.68 + q * 0.29, amp: 0.27 - q * 0.17, domes,
      waves: [{ f: 1.6 + rnd() * 1.4, p: rnd() * 6.2832, a: 0.07 }, { f: 4.5 + rnd() * 3, p: rnd() * 6.2832, a: 0.025 }],
      depth: 0.16 + q * 0.3, haze: 0.03 + 0.5 * Math.pow(1 - q, 1.7),
    };
  }
  function crestAt(spec, x, W, H) {
    const u = (x - W / 2) / 1000;
    let sum = 0;
    for (const d of spec.domes) { const z = (u - d.c) / d.w; sum += Math.exp(14 * d.h * Math.exp(-z * z)); }
    const top = Math.log(sum) / 14;
    let wave = 0;
    for (const o of spec.waves) wave += o.a * Math.sin(u * o.f * 6.2832 + o.p);
    return H * (spec.base - spec.amp * (top + wave));
  }
  function seamAt(spec, x, W) {
    const u = (x - W / 2) / 1000;
    let a = 0, b = 0;
    for (const d of spec.domes) {
      const z = (u - d.c) / d.w, v = d.h * Math.exp(-z * z);
      if (v > a) { b = a; a = v; } else if (v > b) b = v;
    }
    const g = (a - b) / 0.07;
    return b > 0.12 ? Math.exp(-g * g) : 0;
  }
  const LV = (() => { const v = [0.42, 0.78, 0.46], l = Math.hypot(...v); return v.map(x => x / l); })();
  function shade(m, t) {
    const f = Math.pow(clamp(t), 0.6);
    const nx = m * 2.4 * (1 - f), ny = 1 - f + 0.18, nz = 0.22 + f * 1.15;
    const l = Math.hypot(nx, ny, nz);
    return clamp(0.12 + 0.88 * ((nx * LV[0] + ny * LV[1] + nz * LV[2]) / l));
  }
  const STEPS = 64;
  function paintLayer(px, w, h, o, c0, c1) {
    const { s, mx, top, W, H, spec, lit, shadow, haze, noise } = o;
    const out = new Uint32Array(px.buffer, px.byteOffset, w * h);
    const q = spec.q, depthPx = Math.max(1, spec.depth * H);
    const A1 = 0.32 + 0.2 * q, A2 = 0.08 + 0.2 * q, A3 = 0.05 + 0.13 * q, lane = q * 97 + 4096;
    const detailRows = Math.max(0, Math.min(h, Math.ceil((o.detailTo - top) * s)));
    const dn = Math.ceil(depthPx * s) + 2;
    const hzL = new Float32Array(dn), tL = new Uint8Array(dn), darkL = new Float32Array(dn), creaseL = new Float32Array(dn);
    for (let j = 0; j < dn; j++) {
      const d = j / s, t = clamp(d / depthPx);
      hzL[j] = clamp(spec.haze + 0.16 * (1 - q) * Math.exp(-d / 9) + 0.2 * (1 - q) * t * t);
      tL[j] = Math.round(t * (STEPS - 1));
      darkL[j] = 1 - 0.3 * t * t;
      creaseL[j] = 0.38 * (1 - t * 0.7);
    }
    const shadeT = new Float32Array(128 * STEPS);
    for (let mi = 0; mi < 128; mi++) { const mm = (mi / 127) * 4 - 2; for (let k = 0; k < STEPS; k++) shadeT[mi * STEPS + k] = shade(mm, k / (STEPS - 1)); }
    const [sR, sG, sB] = shadow, dR = lit[0] - sR, dG = lit[1] - sG, dB = lit[2] - sB, [hR, hG, hB] = haze;
    for (let c = Math.max(0, c0); c < Math.min(w, c1); c++) {
      const X = (c + 0.5) / s - mx;
      const cy = crestAt(spec, X, W, H);
      const m = ((crestAt(spec, X + 1 / s, W, H) - crestAt(spec, X - 1 / s, W, H)) * s) / 2;
      const seam = seamAt(spec, X, W);
      const row = Math.round((Math.max(-2, Math.min(2, m)) + 2) * 31.75) * STEPS;
      const cyRow = (cy - top) * s;
      const start = Math.max(0, Math.floor(cyRow) - 1);
      const pX = X * 0.045 + lane, cX = X * 0.3 + 4096, yBase = (start + 0.5) / s + top;
      for (let r = start; r < h; r++) {
        const dd = r + 0.5 - cyRow, cov = dd + 0.5;
        if (cov <= 0) continue;
        const j = dd < 0 ? 0 : dd >= dn ? dn - 1 : dd | 0;
        const sh = shadeT[row + tL[j]] * darkL[j] * (1 - seam * creaseL[j]);
        let R = sR + dR * sh, Gc = sG + dG * sh, B = sB + dB * sh;
        if (r < detailRows) {
          const d = dd / s, Y = yBase + (r - start) / s;
          const patch = sample(noise, pX, d * 0.09 + Y * 0.02 + lane) - 0.5;
          const clump = sample(noise, cX, d * 1.25 + lane) - 0.5;
          let g = Math.imul(c + 7919, 374761393) ^ Math.imul(r + 104729, 668265263);
          g = Math.imul(g ^ (g >>> 13), 1274126177);
          const grain = ((g ^ (g >>> 16)) >>> 0) / 4294967296 - 0.5;
          const tex = 1 + patch * A1 + clump * A2 + grain * A3;
          R *= tex; Gc *= tex; B *= tex;
        }
        const hz = hzL[j];
        R += (hR - R) * hz; Gc += (hG - Gc) * hz; B += (hB - B) * hz;
        const A = cov >= 1 ? 255 : (cov * 255) | 0;
        out[r * w + c] = ((A << 24) | ((B > 255 ? 255 : B < 0 ? 0 : B | 0) << 16) | ((Gc > 255 ? 255 : Gc < 0 ? 0 : Gc | 0) << 8) | (R > 255 ? 255 : R < 0 ? 0 : R | 0)) >>> 0;
      }
    }
  }
  function mistBand(noise, w, h) {
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const v = (y + 0.5) / h, bell = Math.exp(-Math.pow((v - 0.55) / 0.22, 2));
      for (let x = 0; x < w; x++) {
        const nx = (x * 256) / w;
        const a = noise[((((y * 96) / h) | 0) << 8) | (nx | 0)];
        const b = noise[(((((y * 40) / h) | 0) + 128) << 8) | (((nx * 2) | 0) & 255)];
        out[y * w + x] = clamp((a * 0.65 + b * 0.35 - 0.36) * 2.6) * bell;
      }
    }
    return out;
  }
  const arrival = (top, height, vh) => { const end = Math.max(0, vh - height); return clamp((vh - top) / Math.max(1, vh - end)); };

  /* ---------- wildflower line drawings behind the footer ---------- */
  const f1 = v => (Math.round(v * 10) / 10).toString();
  function botany(seed, count) {
    const rnd = rng(seed * 31 + 5), out = [], Bb = 420;
    for (let k = 0; k < count; k++) {
      const x = 70 + (k + 0.2 + rnd() * 0.6) * (1060 / count);
      const hgt = 150 + rnd() * 230, lean = (rnd() - 0.5) * 110;
      const ax = x, ay = Bb, bx = x + lean, by = Bb - hgt, cx = x + lean * 0.1 + (rnd() - 0.5) * 40, cy = Bb - hgt * 0.55;
      const at = t => [(1 - t) ** 2 * ax + 2 * (1 - t) * t * cx + t * t * bx, (1 - t) ** 2 * ay + 2 * (1 - t) * t * cy + t * t * by];
      const tan = t => { const dx = 2 * (1 - t) * (cx - ax) + 2 * t * (bx - cx), dy = 2 * (1 - t) * (cy - ay) + 2 * t * (by - cy), l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l]; };
      const parts = [];
      const leaves = 2 + Math.floor(rnd() * 3);
      for (let j = 0; j < leaves; j++) {
        const t = 0.14 + j * (0.55 / leaves) + rnd() * 0.05;
        const [px, py] = at(t), [tx, ty] = tan(t), ang = 0.75 * (j % 2 ? 1 : -1);
        const dx = tx * Math.cos(ang) - ty * Math.sin(ang), dy = tx * Math.sin(ang) + ty * Math.cos(ang);
        const len = 26 + rnd() * 30, ex = px + dx * len, ey = py + dy * len, nx = -dy * len * 0.28, ny = dx * len * 0.28, mx = (px + ex) / 2, my = (py + ey) / 2;
        parts.push('M' + f1(px) + ' ' + f1(py) + 'Q' + f1(mx + nx) + ' ' + f1(my + ny) + ' ' + f1(ex) + ' ' + f1(ey) + 'Q' + f1(mx - nx) + ' ' + f1(my - ny) + ' ' + f1(px) + ' ' + f1(py) +
          'M' + f1(px + dx * len * 0.15) + ' ' + f1(py + dy * len * 0.15) + 'L' + f1(px + dx * len * 0.75) + ' ' + f1(py + dy * len * 0.75));
      }
      const kind = Math.floor(rnd() * 4);
      if (kind === 0) {
        const r = 15 + rnd() * 9, rot = rnd() * 6.28;
        for (let p = 0; p < 6; p++) {
          const a = rot + (p / 6) * 6.2832, ux = Math.cos(a), uy = Math.sin(a);
          const sx = bx + ux * r * 0.22, sy = by + uy * r * 0.22, ex = bx + ux * r, ey = by + uy * r, w = r * 0.42;
          parts.push('M' + f1(sx) + ' ' + f1(sy) + 'C' + f1(sx + ux * r * 0.3 - uy * w) + ' ' + f1(sy + uy * r * 0.3 + ux * w) + ' ' + f1(ex - uy * w * 0.6) + ' ' + f1(ey + ux * w * 0.6) + ' ' + f1(ex) + ' ' + f1(ey) +
            'C' + f1(ex + uy * w * 0.6) + ' ' + f1(ey - ux * w * 0.6) + ' ' + f1(sx + ux * r * 0.3 + uy * w) + ' ' + f1(sy + uy * r * 0.3 - ux * w) + ' ' + f1(sx) + ' ' + f1(sy));
        }
        const e = r * 0.2;
        parts.push('M' + f1(bx - e) + ' ' + f1(by) + 'a' + f1(e) + ' ' + f1(e) + ' 0 1 0 ' + f1(e * 2) + ' 0a' + f1(e) + ' ' + f1(e) + ' 0 1 0 ' + f1(-e * 2) + ' 0');
      } else if (kind === 1) {
        const r = 16 + rnd() * 8;
        let d = '';
        for (let p = 0; p < 16; p++) {
          const a = (p / 16) * 6.2832 + rnd() * 0.15, ux = Math.cos(a), uy = Math.sin(a), ex = bx + ux * r, ey = by + uy * r;
          d += 'M' + f1(bx + ux * 2) + ' ' + f1(by + uy * 2) + 'L' + f1(ex) + ' ' + f1(ey);
          d += 'M' + f1(ex - uy * 2.6) + ' ' + f1(ey + ux * 2.6) + 'L' + f1(ex + uy * 2.6) + ' ' + f1(ey - ux * 2.6);
        }
        parts.push(d);
      } else if (kind === 2) {
        const [tx, ty] = tan(1);
        for (let p = 0; p < 6; p++) {
          const px = bx - tx * p * 7, py = by - ty * p * 7;
          for (const side of [-1, 1]) {
            const ang = 0.5 * side, dx = tx * Math.cos(ang) - ty * Math.sin(ang), dy = tx * Math.sin(ang) + ty * Math.cos(ang), len = 10 - p * 0.6;
            parts.push('M' + f1(px) + ' ' + f1(py) + 'Q' + f1(px + dx * len * 0.5 - dy * 2.5 * side) + ' ' + f1(py + dy * len * 0.5 + dx * 2.5 * side) + ' ' + f1(px + dx * len) + ' ' + f1(py + dy * len));
          }
        }
      } else {
        const [tx, ty] = tan(1), L = 18 + rnd() * 8, w = L * 0.42, ex = bx + tx * L, ey = by + ty * L;
        parts.push('M' + f1(bx) + ' ' + f1(by) + 'C' + f1(bx - ty * w) + ' ' + f1(by + tx * w) + ' ' + f1(ex - ty * w * 0.5) + ' ' + f1(ey + tx * w * 0.5) + ' ' + f1(ex) + ' ' + f1(ey) +
          'C' + f1(ex + ty * w * 0.5) + ' ' + f1(ey - tx * w * 0.5) + ' ' + f1(bx + ty * w) + ' ' + f1(by - tx * w) + ' ' + f1(bx) + ' ' + f1(by),
          'M' + f1(bx - ty * 7) + ' ' + f1(by + tx * 7) + 'Q' + f1(bx + tx * 4) + ' ' + f1(by + ty * 4) + ' ' + f1(bx + ty * 7) + ' ' + f1(by - tx * 7));
      }
      out.push({ stem: 'M' + f1(ax) + ' ' + f1(ay) + 'Q' + f1(cx) + ' ' + f1(cy) + ' ' + f1(bx) + ' ' + f1(by), parts, x: ax, order: k / Math.max(1, count - 1) });
    }
    return out;
  }
  const bot = root.querySelector('.mrf-botany');
  if (bot) {
    let svg = '';
    botany(SEED, 9).forEach((f, i) => {
      svg += `<g class="mrf-stem" style="transform-origin:${f.x}px 420px;--sd:${i * 1.7}">`;
      svg += `<path class="mrf-draw" d="${f.stem}" pathLength="1" style="--d:${1400 + f.order * 900}"/>`;
      f.parts.forEach((d, j) => { svg += `<path class="mrf-draw" d="${d}" pathLength="1" style="--d:${2100 + f.order * 900 + j * 90}"/>`; });
      svg += '</g>';
    });
    bot.innerHTML = svg;
  }

  // Headline words: each rises out of its own mask, staggered.
  let wi = 0;
  root.querySelectorAll('.mrf-wi').forEach(el => {
    const acc = el.parentElement.classList.contains('mrf-acc');
    el.style.setProperty('--d', (acc ? 900 : 520) + wi++ * 75);
  });

  // The pill leans toward the pointer, and its fill grows from where the pointer is.
  root.querySelectorAll('.mrf-cta').forEach(el => {
    el.addEventListener('pointermove', e => {
      const r = el.getBoundingClientRect(), fx = e.clientX - r.left, fy = e.clientY - r.top;
      el.style.setProperty('--fx', fx + 'px');
      el.style.setProperty('--fy', fy + 'px');
      if (reduced) return;
      el.style.setProperty('--mx', ((fx / r.width - 0.5) * 10).toFixed(2) + 'px');
      el.style.setProperty('--my', ((fy / r.height - 0.5) * 8).toFixed(2) + 'px');
    });
    el.addEventListener('pointerleave', () => { el.style.setProperty('--mx', '0px'); el.style.setProperty('--my', '0px'); });
  });

  if (!ctx) { root.classList.add('mrf-in'); return; }

  /* ---------- the scene ---------- */
  const rgb = (c, fb) => hex(c) || fb;
  const sky0 = rgb(COLORS.sky[0], [255, 255, 255]), sky1 = rgb(COLORS.sky[1], [238, 246, 240]);
  const hazeC = rgb(COLORS.haze, sky1), glowC = rgb(COLORS.glow, [255, 255, 255]);
  const groundC = rgb(COLORS.ground, [18, 48, 31]), inkC = rgb(COLORS.ink, [18, 48, 31]);
  const css = (c, a) => 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')';
  const hillC = COLORS.hills.map(h => [rgb(h[0], [120, 160, 120]), rgb(h[1], [80, 120, 80])]);
  const n = hillC.length;
  const noise = noiseTable(SEED);
  const specs = hillC.map((_, i) => layerSpec(i, n, SEED));
  const MX = 40;

  let W = 1, H = 1, SH = 1, overlap = 1, cs = 1;
  const layers = specs.map(() => null);
  let building = n, builtFor = '', mistC = null, rebuildTimer = 0, job = null;
  let tx = 0, ty = 0, px = 0, py = 0, kT = 1, k = 1, kSet = -1;
  let visible = true, seenAt = null, revealAt = null, raf = 0, last = 0;

  function measure() {
    W = Math.max(1, scene.clientWidth);
    H = Math.max(1, hero.offsetHeight);
    const bodyH = Math.max(0, root.offsetHeight - H);
    overlap = Math.round(Math.min(340, Math.max(160, bodyH * 0.6)));
    SH = H + overlap;
    scene.style.height = SH + 'px';
    cs = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.round(W * cs), ch = Math.round(SH * cs);
    if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
    const sig = W + 'x' + H + 'x' + SH;
    if (sig !== builtFor) {
      // Keep drawing the old ridges until the new ones are painted, so a resize never blinks.
      clearTimeout(rebuildTimer);
      const first = builtFor === '';
      builtFor = sig;
      const go = () => { building = 0; job = null; makeMist(); wake(); };
      if (first) go(); else rebuildTimer = setTimeout(go, 140);
    }
  }

  // Ridges paint a slice of columns at a time inside a per-frame budget, so the page never stalls.
  function startJob(i) {
    const spec = specs[i];
    let minC = Infinity;
    for (let x = -MX; x <= W + MX; x += 3) minC = Math.min(minC, crestAt(spec, x, W, H));
    const top = Math.floor(minC - 4);
    const s = Math.min(window.devicePixelRatio || 1, spec.q > 0.5 ? 1.25 : 1);
    const w = Math.ceil((W + MX * 2) * s), h = Math.ceil((SH - top) * s);
    const c = document.createElement('canvas');
    const g = h > 0 ? c.getContext('2d') : null;
    if (!g) { layers[i] = null; return null; }
    c.width = w; c.height = h;
    let detailTo = H + overlap * 0.8;
    if (i + 1 < n) {
      let maxC = -Infinity;
      for (let x = -MX; x <= W + MX; x += 3) maxC = Math.max(maxC, crestAt(specs[i + 1], x, W, H));
      detailTo = Math.min(detailTo, maxC + 70);
    }
    const o = { s, mx: MX, top, W, H, spec, lit: hillC[i][0], shadow: hillC[i][1], haze: hazeC, noise, detailTo };
    return { i, c, g, img: g.createImageData(w, h), o, w, h, col: 0 };
  }
  function work(budget) {
    const t0 = performance.now();
    while (building < n && performance.now() - t0 < budget) {
      if (!job) job = startJob(building);
      if (!job) { building++; continue; }
      const next = Math.min(job.w, job.col + 40);
      paintLayer(job.img.data, job.w, job.h, job.o, job.col, next);
      job.col = next;
      if (job.col >= job.w) {
        job.g.putImageData(job.img, 0, 0);
        layers[job.i] = { c: job.c, top: job.o.top, w: job.w / job.o.s, h: job.h / job.o.s };
        job = null;
        building++;
      }
    }
  }
  const progress = () => (building >= n ? 1 : (building + (job ? job.col / job.w : 0)) / n);

  function makeMist() {
    const w = 320, h = 64, a = mistBand(noise, w, h);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    if (!g) return;
    const img = g.createImageData(w, h);
    for (let i = 0; i < a.length; i++) {
      img.data[i * 4] = hazeC[0]; img.data[i * 4 + 1] = hazeC[1]; img.data[i * 4 + 2] = hazeC[2]; img.data[i * 4 + 3] = a[i] * 255;
    }
    g.putImageData(img, 0, 0);
    mistC = c;
  }

  function draw(now) {
    const dt = revealAt === null ? -1 : now - revealAt;
    ctx.setTransform(cs, 0, 0, cs, 0, 0);
    const sky = ctx.createLinearGradient(0, 0, 0, H * 0.8);
    sky.addColorStop(0, css(sky0, 1));
    sky.addColorStop(1, css(sky1, 1));
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, SH);

    // The light: a soft sun that drifts toward the pointer.
    const ox = W * (0.7 + px * 0.3), oy = H * 0.14 + py * H * 0.08;
    const dawn = dt < 0 ? 0 : smooth(0, 1600, dt);
    const R = Math.max(W, H) * 0.62;
    const glow = ctx.createRadialGradient(ox, oy, 0, ox, oy, R);
    glow.addColorStop(0, css(glowC, 0.85 * dawn));
    glow.addColorStop(0.35, css(glowC, 0.32 * dawn));
    glow.addColorStop(1, css(glowC, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, SH);

    // A pencil horizon draws out from the centre while the ridges paint.
    if (dt < 1400 && (dt >= 0 || seenAt !== null)) {
      const p = dt >= 0 ? 1 : Math.min(progress(), ease((now - (seenAt || now)) / 900));
      const lw = ease(p) * W * 0.78;
      const la = (1 - (dt < 0 ? 0 : smooth(150, 1100, dt))) * 0.42;
      if (la > 0 && lw > 0.5) {
        const y = Math.round(H * specs[0].base);
        const lg = ctx.createLinearGradient(W / 2 - lw / 2, 0, W / 2 + lw / 2, 0);
        lg.addColorStop(0, css(inkC, 0)); lg.addColorStop(0.5, css(inkC, la)); lg.addColorStop(1, css(inkC, 0));
        ctx.fillStyle = lg;
        ctx.fillRect(W / 2 - lw / 2, y, lw, 1);
      }
    }

    const par = !reduced ? 1 - k : 0;
    for (let i = 0; i < (dt < 0 ? 0 : n); i++) {
      const L = layers[i];
      if (!L) continue;
      const e = dt < 0 ? 0 : ease((dt - 150 - i * 120) / 1700);
      const rise = (1 - e) * H * (0.2 + 0.07 * i);
      const sy = par * (10 + i * 22), lx = -px * (2 + i * 5), ly = -py * (1 + i * 2);
      ctx.drawImage(L.c, -MX + lx, L.top + rise + sy + ly, L.w, L.h);
      if (MIST > 0 && mistC && (i === 1 || i === 3) && i + 1 < n) {
        const bw = W * 1.7, bh = H * (i === 1 ? 0.26 : 0.2);
        const off = reduced ? 0 : ((now * (i === 1 ? 7 : 11) * DRIFT) / 1000) % bw;
        const y = H * specs[i + 1].base - bh * 0.62 + rise * 0.6 + sy;
        ctx.globalAlpha = MIST * (i === 1 ? 0.9 : 0.65) * (dt < 0 ? 0 : smooth(900, 2600, dt));
        ctx.drawImage(mistC, -off + lx * 1.4, y, bw, bh);
        ctx.drawImage(mistC, bw - off + lx * 1.4, y, bw, bh);
        ctx.globalAlpha = 1;
      }
    }

    // Light pooling on the grass where the sun sits.
    ctx.globalCompositeOperation = 'soft-light';
    const pool = ctx.createRadialGradient(ox, H * 0.7, 0, ox, H * 0.7, W * 0.5);
    pool.addColorStop(0, css(glowC, 0.45 * dawn));
    pool.addColorStop(1, css(glowC, 0));
    ctx.fillStyle = pool;
    ctx.fillRect(0, 0, W, SH);
    ctx.globalCompositeOperation = 'source-over';

    // The fog everything rises out of.
    const fog = dt < 0 ? 1 : 1 - smooth(100, 2100, dt);
    if (fog > 0) {
      const f = ctx.createLinearGradient(0, 0, 0, SH);
      f.addColorStop(0, css(sky0, fog)); f.addColorStop(1, css(sky1, fog));
      ctx.fillStyle = f;
      ctx.fillRect(0, 0, W, SH);
    }

    // The nearest hill darkens into the footer ground.
    const g = ctx.createLinearGradient(0, H - overlap * 0.05, 0, SH);
    g.addColorStop(0, css(groundC, 0)); g.addColorStop(0.55, css(groundC, 0.72)); g.addColorStop(1, css(groundC, 1));
    ctx.fillStyle = g;
    ctx.fillRect(0, H - overlap * 0.05, W, SH - H + overlap * 0.05 + 1);
  }

  function tick(now) {
    raf = 0;
    // Painting carries on off-screen, so the footer is ready by the time it is reached.
    const busy = building < n;
    if (busy) work(revealAt === null ? 14 : visible ? 8 : 6);
    if (revealAt === null && seenAt !== null && building >= n && (reduced || now - seenAt > 650)) {
      revealAt = reduced ? -1e9 : now;
      root.classList.add('mrf-in');
    }
    if (!visible) { if (busy) raf = requestAnimationFrame(tick); return; }
    if (!reduced) { const r = root.getBoundingClientRect(); kT = arrival(r.top, r.height, innerHeight); } else kT = 1;
    const live = !reduced;
    px += ((live ? tx : 0) - px) * 0.06;
    py += ((live ? ty : 0) - py) * 0.06;
    k += (kT - k) * 0.1;
    if (Math.abs(k - kSet) > 0.0008) { kSet = k; root.style.setProperty('--mrf-k', k.toFixed(4)); }
    const easing = Math.abs((live ? tx : 0) - px) > 0.001 || Math.abs((live ? ty : 0) - py) > 0.001 || Math.abs(kT - k) > 0.001;
    const intro = (revealAt === null && seenAt !== null) || (revealAt !== null && now - revealAt < 3000);
    const ambient = !reduced && MIST > 0 && DRIFT > 0;
    if (busy || intro || easing || now - last > 33) { draw(now); last = now; }
    if (busy || intro || easing || ambient) raf = requestAnimationFrame(tick);
  }
  function wake() { if (!raf && (visible || building < n)) raf = requestAnimationFrame(tick); }

  root.addEventListener('pointermove', e => {
    const r = scene.getBoundingClientRect();
    tx = Math.max(-0.5, Math.min(0.5, (e.clientX - r.left) / Math.max(1, r.width) - 0.5));
    ty = Math.max(-0.5, Math.min(0.5, (e.clientY - r.top) / Math.max(1, r.height) - 0.5));
    wake();
  });
  root.addEventListener('pointerleave', () => { tx = 0; ty = 0; wake(); });
  addEventListener('scroll', wake, { passive: true });
  addEventListener('resize', wake);

  measure();
  draw(performance.now());
  const ro = new ResizeObserver(() => { measure(); draw(performance.now()); wake(); });
  ro.observe(root);
  ro.observe(hero);
  new IntersectionObserver(([e]) => {
    if (!e) return;
    visible = e.isIntersecting;
    if (e.isIntersecting && e.intersectionRatio >= 0.12 && seenAt === null) seenAt = performance.now();
    if (visible) wake();
  }, { threshold: [0, 0.12, 0.3] }).observe(root);
  wake();
})();

/* Footer title: plays the leaf-lettering video once when the footer arrives, with its cream
   background keyed out on the GPU (and the cream un-mixed from the soft edges), then holds the
   last frame. Without WebGL2 the video itself shows, cream and all. */
(() => {
  const root = document.querySelector('.mrf-root');
  const canvas = root && root.querySelector('.mrf-art');
  const video = root && root.querySelector('.mrf-art-src');
  if (!canvas || !video) return;
  const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, alpha: true });
  if (!gl) {
    canvas.remove();
    Object.assign(video.style, { position: 'static', width: '100%', height: '100%', opacity: 1 });
    new MutationObserver(() => { if (root.classList.contains('mrf-in')) video.play().catch(() => {}); }).observe(root, { attributes: true });
    return;
  }
  const BG = [251 / 255, 249 / 255, 237 / 255];
  const vs = `#version 300 es
in vec2 p; out vec2 uv;
void main() { uv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5); gl_Position = vec4(p, 0.0, 1.0); }`;
  const fs = `#version 300 es
precision highp float;
in vec2 uv; uniform sampler2D tex; uniform vec3 bg; out vec4 o;
void main() {
  vec3 c = texture(tex, uv).rgb;
  // How far from the cream backdrop, weighted toward the dark greens of the art.
  float d = max(distance(c, bg), (dot(bg, vec3(0.333)) - dot(c, vec3(0.333))) * 1.4);
  float a = smoothstep(0.035, 0.2, d);
  vec3 f = a > 0.001 ? clamp((c - bg * (1.0 - a)) / a, 0.0, 1.0) : vec3(0.0);
  o = vec4(f * a, a);
}`;
  const sh = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  gl.uniform3fv(gl.getUniformLocation(prog, 'bg'), BG);
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const fit = () => {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; return true; }
    return false;
  };
  const draw = () => {
    if (video.readyState < 2) return;
    fit();
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
  const rvfc = 'requestVideoFrameCallback' in video;
  const loop = () => {
    draw();
    if (!video.paused && !video.ended) rvfc ? video.requestVideoFrameCallback(loop) : requestAnimationFrame(loop);
  };
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    if (reduced) {
      // Show the finished lettering straight away.
      video.addEventListener('seeked', draw, { once: true });
      const go = () => { video.currentTime = Math.max(0, video.duration - 0.05); };
      video.readyState >= 1 ? go() : video.addEventListener('loadedmetadata', go, { once: true });
      return;
    }
    video.currentTime = 0;
    video.play().then(loop).catch(() => { video.addEventListener('loadeddata', draw, { once: true }); });
  };
  video.addEventListener('ended', draw);
  new ResizeObserver(() => { if (fit()) draw(); }).observe(canvas);
  if (root.classList.contains('mrf-in')) start();
  else new MutationObserver((_, mo) => { if (root.classList.contains('mrf-in')) { mo.disconnect(); start(); } }).observe(root, { attributes: true, attributeFilter: ['class'] });
})();
