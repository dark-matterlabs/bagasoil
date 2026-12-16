/* Bag A Soil: product smear carousel.
   A row of product photos. The middle card rests flat, its neighbours sink back, and cards running
   out to either side open up and stretch their outer pixels into streaks, more the faster the row
   moves. Plain-JS port of a WebGL2 "smear carousel".
   Vertical scrolling always passes through to the page: drag or throw sideways, use a sideways
   trackpad swipe, click a card, the arrow buttons or the arrow keys. */
(() => {
  const section = document.getElementById('products');
  const root = document.getElementById('helix');
  if (!section || !root) return;
  const el = root.querySelector('canvas');

  // Products come from the table markup, which stays as the fallback without WebGL2.
  const items = [...section.querySelectorAll('.ptable .prow')].map(a => ({
    src: a.querySelector('img').getAttribute('src'),
    name: a.querySelector('.prow__name').textContent.trim(),
    desc: a.querySelector('.prow__desc').textContent.trim(),
    href: a.getAttribute('href'),
  }));
  const n = items.length;
  if (!n) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return; // keep the table

  const gl = el.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
  if (!gl) return;

  /* ---------- settings ---------- */
  const SMEAR = 0;        // how far cards smear into the edges, 0..1 (0 = off: flat, sharp photos)
  const FLARE = 0;        // how far they open up and down as they smear
  const DEPTH = 0.35;     // how far the neighbours sink back
  const SPACING = 1.1;    // card pitch, in card widths
  const RADIUS = 4;       // corner radius, CSS px
  const AUTOPLAY = 4.5;   // seconds between automatic moves
  const COLUMNS = 72, ROWS = 12;

  /* ---------- shaders ---------- */
  const COVER = `
vec2 cover(vec2 uv, vec2 box, vec2 img) {
  float rb = box.x / box.y;
  float ri = img.x / img.y;
  vec2 s = rb > ri ? vec2(1.0, ri / rb) : vec2(rb / ri, 1.0);
  return (uv - 0.5) * s + 0.5;
}`;

  const VERT = `#version 300 es
in vec2 aPos;
uniform vec2 uView;
uniform vec2 uCard;
uniform float uCenter;
uniform float uScale;
uniform float uStart;
uniform float uPush;
uniform float uFlare;
out vec2 vUv;
out vec2 vLocal;
out float vT;
out float vStretch;
void main() {
  vec2 local = (aPos - 0.5) * uCard * uScale;
  float hw = uView.x * 0.5;
  float nx = (uCenter + local.x) / hw;
  float t = max(0.0, abs(nx) - uStart) / (1.0 - uStart);
  float x = sign(nx) * (abs(nx) + uPush * t * t * t);
  float y = local.y * (1.0 + uFlare * t * t) / (uView.y * 0.5);
  gl_Position = vec4(x, -y, 0.0, 1.0);
  vUv = aPos;
  vLocal = local;
  vT = t;
  vStretch = 1.0 + 3.0 * uPush * t * t / (1.0 - uStart);
}`;

  const FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
in vec2 vLocal;
in float vT;
in float vStretch;
uniform sampler2D uImage;
uniform vec2 uImageSize;
uniform vec2 uCard;
uniform float uScale;
uniform float uRadius;
uniform float uPx;
uniform float uSmearBlur;
out vec4 outColor;
${COVER}
void main() {
  vec2 uv = cover(vUv, uCard, uImageSize);
  float blur = clamp((vStretch - 1.0) * 0.014, 0.0, 0.2) * uSmearBlur;
  vec2 dx = dFdx(uv);
  vec2 dy = dFdy(uv);
  float autoLod = max(0.0, log2(max(length(dx * uImageSize), length(dy * uImageSize))));
  vec3 c;
  if (blur > 0.0006) {
    c = vec3(0.0);
    float total = 0.0;
    float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    float lod = max(autoLod, log2(blur * uImageSize.x / 15.0) - 1.0);
    for (int k = 0; k < 16; k++) {
      float f = (float(k) + jitter) / 15.0 - 0.5;
      float wgt = 1.0 - abs(f);
      c += textureLod(uImage, uv + vec2(f * blur, 0.0), lod).rgb * wgt;
      total += wgt;
    }
    c /= total;
  } else {
    c = textureGrad(uImage, uv, dx, dy).rgb;
  }
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(l), c, 1.0 + 0.4 * min(vT, 1.0) * step(1.0001, vStretch));
  vec2 q = abs(vLocal) - (uCard * uScale * 0.5 - uRadius);
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uRadius;
  float w = 1.0 / uPx + (vStretch > 1.0001 ? vT * vT * 70.0 : 0.0);
  float a = clamp((0.5 / uPx - d) / w, 0.0, 1.0);
  outColor = vec4(c * a, a);
}`;

  function compile() {
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(s)); return null; }
      return s;
    };
    const v = sh(gl.VERTEX_SHADER, VERT), f = sh(gl.FRAGMENT_SHADER, FRAG);
    if (!v || !f) return null;
    const p = gl.createProgram();
    gl.attachShader(p, v);
    gl.attachShader(p, f);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { console.error(gl.getProgramInfoLog(p)); return null; }
    const cache = new Map();
    return { p, u: name => { if (!cache.has(name)) cache.set(name, gl.getUniformLocation(p, name)); return cache.get(name); } };
  }
  const prog = compile();
  if (!prog) return; // keep the table
  section.classList.add('products--helix');

  const mod = (a, m) => ((a % m) + m) % m;

  /* ---------- geometry ---------- */
  const plane = [];
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLUMNS; x++) {
    const x0 = x / COLUMNS, y0 = y / ROWS, x1 = (x + 1) / COLUMNS, y1 = (y + 1) / ROWS;
    plane.push(x0, y0, x1, y0, x0, y1, x0, y1, x1, y0, x1, y1);
  }
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(plane), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(prog.p, 'aPos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  const vertCount = plane.length / 2;

  /* ---------- photos ---------- */
  const photos = items.map(it => {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    const ph = { tex, w: 1, h: 1, ready: false };
    const img = new Image();
    img.decoding = 'async';
    img.onload = async () => {
      await img.decode().catch(() => {});
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      Object.assign(ph, { w: img.naturalWidth, h: img.naturalHeight, ready: true });
      wake();
    };
    img.src = it.src;
    return ph;
  });

  /* ---------- text under the row ---------- */
  const elN = document.getElementById('helixN');
  const elName = document.getElementById('helixName');
  const elDesc = document.getElementById('helixDesc');
  const elGo = document.getElementById('helixGo');
  const info = document.getElementById('helixInfo');
  let shown = -1;
  function showInfo(k) {
    if (k === shown) return;
    shown = k;
    const p = items[k];
    info.classList.remove('is-in');
    void info.offsetWidth; // restart the fade
    elN.textContent = String(k + 1).padStart(2, '0') + ' / ' + String(n).padStart(2, '0');
    elName.textContent = p.name;
    elDesc.textContent = p.desc;
    elGo.href = p.href;
    info.classList.add('is-in');
  }

  /* ---------- state ---------- */
  // The row loops, so it needs enough cards to fill both sides: short lists repeat.
  const slots = n * Math.ceil(9 / n);
  const row = { pos: 0, target: 0, vel: 0 };
  let drag = null, wheelSnap = 0, lastInput = 0, view = { w: 1, h: 1, dpr: 1 };

  const measure = () => {
    const cardH = Math.min(view.h * 0.86, view.w * 0.62 * 1.25);
    const cardW = cardH * 0.8;
    const pitch = cardW * SPACING;
    return { cardW, cardH, pitch, start: Math.min(0.85, Math.max(0.3, pitch / (view.w / 2) + 0.1)) };
  };
  // Middle card full size; every card to the side is the same smaller size, easing between the two.
  const sink = off => { const t = Math.min(1, Math.abs(off)); return 1 - DEPTH * 0.55 * t * t * (3 - 2 * t); };
  const push = () => (SMEAR ? SMEAR * 1.6 + Math.min(1, Math.abs(row.vel) / 7) * 0.7 : 0);
  const bend = (x, start) => {
    const nx = x / (view.w / 2);
    const t = Math.max(0, Math.abs(nx) - start) / (1 - start);
    return { x: Math.sign(nx) * (Math.abs(nx) + push() * t ** 3) * (view.w / 2), t };
  };
  const cards = () => {
    const m = measure();
    const list = [];
    for (let k = 0; k < slots; k++) {
      const off = mod(k - row.pos + slots / 2, slots) - slots / 2;
      const center = off * m.pitch;
      if (Math.abs(center) > view.w * 1.2 + m.cardW) continue;
      const s = sink(off);
      const t = Math.max(0, Math.abs(center / (view.w / 2)) - m.start) / (1 - m.start);
      list.push({ k, off, center, s, near: s + t * t });
    }
    return list.sort((a, b) => a.near - b.near);
  };

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    el.width = Math.max(1, Math.round(el.clientWidth * dpr));
    el.height = Math.max(1, Math.round(el.clientHeight * dpr));
    view = { w: el.clientWidth, h: el.clientHeight, dpr: el.width / Math.max(1, el.clientWidth) };
    wake();
  }

  function draw() {
    const m = measure();
    gl.viewport(0, 0, el.width, el.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(prog.p);
    gl.bindVertexArray(vao);
    gl.uniform2f(prog.u('uView'), view.w, view.h);
    gl.uniform2f(prog.u('uCard'), m.cardW, m.cardH);
    gl.uniform1f(prog.u('uStart'), m.start);
    gl.uniform1f(prog.u('uPush'), push());
    gl.uniform1f(prog.u('uFlare'), FLARE * 3);
    gl.uniform1f(prog.u('uRadius'), RADIUS);
    gl.uniform1f(prog.u('uPx'), view.dpr);
    gl.uniform1f(prog.u('uSmearBlur'), 0.6 + SMEAR * 0.8);
    gl.uniform1i(prog.u('uImage'), 0);
    gl.activeTexture(gl.TEXTURE0);
    for (const c of cards()) {
      const ph = photos[c.k % n];
      if (!ph.ready) continue;
      gl.uniform1f(prog.u('uCenter'), c.center);
      gl.uniform1f(prog.u('uScale'), c.s);
      gl.uniform2f(prog.u('uImageSize'), ph.w, ph.h);
      gl.bindTexture(gl.TEXTURE_2D, ph.tex);
      gl.drawArrays(gl.TRIANGLES, 0, vertCount);
    }
    gl.bindVertexArray(null);
  }

  function frame(dt, now) {
    if (wheelSnap && now > wheelSnap) { row.target = Math.round(row.target); wheelSnap = 0; }
    if (!drag) {
      // A critically damped spring: quick, no overshoot.
      const k = 70;
      const acc = k * (row.target - row.pos) - 2 * Math.sqrt(k) * row.vel;
      row.vel += acc * dt;
      row.pos += row.vel * dt;
    }
    const settled = !drag && !wheelSnap && Math.abs(row.target - row.pos) < 0.0004 && Math.abs(row.vel) < 0.002;
    if (settled) { row.pos = row.target; row.vel = 0; }
    showInfo(mod(Math.round(row.pos), slots) % n);
    draw();
    return !settled;
  }

  /* ---------- loop: runs only while moving, on screen and the tab is visible ---------- */
  let raf = 0, last = 0, onScreen = false;
  const tick = now => {
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
    last = now;
    raf = frame(dt, now) && onScreen && !document.hidden ? requestAnimationFrame(tick) : 0;
    if (!raf) last = 0;
  };
  function wake() { if (!raf && onScreen && !document.hidden) raf = requestAnimationFrame(tick); }
  new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; wake(); }, { rootMargin: '100px' }).observe(root);
  document.addEventListener('visibilitychange', wake);
  new ResizeObserver(resize).observe(el);

  /* ---------- input ---------- */
  const step = dir => { row.target = Math.round(row.target) + dir; lastInput = performance.now(); wake(); };

  const onDown = e => {
    if (e.button !== 0) return;
    try { el.setPointerCapture(e.pointerId); } catch {}
    drag = { x: e.clientX, t: performance.now(), moved: 0, id: e.pointerId };
    row.vel = 0;
    el.style.cursor = 'grabbing';
    wake();
  };
  const onMove = e => {
    if (!drag || e.pointerId !== drag.id) return;
    const now = performance.now();
    const dt = Math.max(1, now - drag.t) / 1000;
    const dx = e.clientX - drag.x;
    const d = -dx / measure().pitch;
    row.pos += d;
    row.target = row.pos;
    row.vel = row.vel * 0.5 + (d / dt) * 0.5;
    drag.moved += Math.abs(dx);
    drag.x = e.clientX;
    drag.t = now;
    wake();
  };
  const onUp = e => {
    if (!drag || e.pointerId !== drag.id) return;
    const click = drag.moved < 6;
    if (performance.now() - drag.t > 90) row.vel = 0;
    drag = null;
    el.style.cursor = '';
    lastInput = performance.now();
    if (click) {
      // The card under the pointer comes to the middle.
      const m = measure();
      const r = el.getBoundingClientRect();
      const x = e.clientX - r.left - view.w / 2;
      const y = e.clientY - r.top - view.h / 2;
      const hit = cards().reverse().find(c => {
        const left = bend(c.center - (m.cardW * c.s) / 2, m.start).x;
        const right = bend(c.center + (m.cardW * c.s) / 2, m.start).x;
        const t = bend(c.center, m.start).t;
        return x >= Math.min(left, right) && x <= Math.max(left, right) && Math.abs(y) <= ((m.cardH * c.s) / 2) * (1 + FLARE * 3 * t * t);
      });
      row.target = Math.round(row.pos) + (hit ? Math.round(hit.off) : 0);
    } else {
      // A throw carries on for a while, then lands on a card.
      row.target = Math.round(row.pos + row.vel * 0.32);
    }
    wake();
  };
  // Only sideways swipes move the row; vertical wheel scrolls the page as usual.
  const onWheel = e => {
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    e.preventDefault();
    row.target += (e.deltaX * (e.deltaMode === 1 ? 16 : 1)) / measure().pitch;
    wheelSnap = performance.now() + 160;
    lastInput = performance.now();
    wake();
  };
  el.addEventListener('pointerdown', onDown);
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerup', onUp);
  el.addEventListener('pointercancel', onUp);
  el.addEventListener('wheel', onWheel, { passive: false });
  el.addEventListener('keydown', e => {
    if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
  });
  document.getElementById('helixPrev').addEventListener('click', () => step(-1));
  document.getElementById('helixNext').addEventListener('click', () => step(1));

  // Moves on by itself, paused while hovered or focused, and for a while after any input.
  let paused = false;
  root.addEventListener('mouseenter', () => { paused = true; });
  root.addEventListener('mouseleave', () => { paused = false; });
  el.addEventListener('focus', () => { paused = true; });
  el.addEventListener('blur', () => { paused = false; });
  setInterval(() => {
    if (paused || !onScreen || document.hidden || drag) return;
    if (performance.now() - lastInput < AUTOPLAY * 1000) return;
    step(1);
    lastInput = 0;
  }, AUTOPLAY * 1000);

  showInfo(0);
})();
