/* Bag A Soil: product helix.
   A spiral column of product photos that breaks up into print grain as it turns away.
   Plain-JS port of a WebGL2 "dither helix carousel": cards are bent onto a cylinder,
   rendered with colour + channel data, blurred in four vertical stages and resolved
   with an ordered-dither grain whose tone scale runs page colour -> green -> page colour.
   It does not capture the mouse wheel, so the page always scrolls normally:
   drag sideways, click a card, use the arrow buttons or the arrow keys. */
(() => {
  const section = document.getElementById('products');
  const root = document.getElementById('helix');
  if (!section || !root) return;
  const canvas = root.querySelector('canvas');

  // Products come from the table markup, which stays as the fallback without WebGL2.
  const base = [...section.querySelectorAll('.ptable .prow')].map(a => ({
    image: a.querySelector('img').getAttribute('src'),
    name: a.querySelector('.prow__name').textContent.trim(),
    desc: a.querySelector('.prow__desc').textContent.trim(),
    href: a.getAttribute('href'),
  }));
  if (!base.length) return;
  // Six cards make a sparse column, so the set is repeated once.
  const items = base.concat(base);
  const count = items.length;

  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false });
  if (!gl) return; // keep the table
  section.classList.add('products--helix');

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- settings ---------- */
  const CELL = 6.5;          // grain pitch, device px
  const FOCUS_BAND = 0.3;    // share of the height that stays sharp
  const TWIST = 0.55;        // radians between cards
  const RISE = 0.6;          // card heights between cards (overlap into one band)
  const RATIO = 1.3;         // card width / height

  const CARD_H = 1.7, RADIUS = 3.6, RADIUS_STEP = 0.055, CAMERA_Z = 9, FOV = 48, NEAR = 0.1, FAR = 60;
  const DRAG = 0.006, EASE = 0.075, SNAP_IDLE = 300, SNAP_EASE = 0.055, CLICK_SLOP = 6;
  const BEND = 2.7, BEND_EASE = 0.12, BEND_MAX = 0.07;
  const HOVER_IN = 0.095, HOVER_OUT = 0.07, HOVER_SETTLE = 8, FOCUS_FALLOFF = 0.7;
  const ENTRY_MS = 1050, ENTRY_STAGGER_MS = 60, ENTRY_SPIN = 9.4, ENTRY_SPIN_MS = 2400;
  const CLICK_MS = 1300, AUTO_MS = 4500, THEME_EVERY = 20;

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const inOutCubic = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  /* ---------- shaders ---------- */
  const BAYER = `
float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
#define bayer4(a) (bayer2(0.5 * (a)) * 0.25 + bayer2(a))
#define bayer8(a) (bayer4(0.5 * (a)) * 0.25 + bayer2(a))
`;

  const CARD_VERT = `#version 300 es
in vec2 aPos;
uniform float uIndex;
uniform float uProgress;
uniform float uCount;
uniform float uAngleStep;
uniform float uPitch;
uniform float uVelocity;
uniform vec2  uCard;
uniform float uFocal;
uniform float uAspect;
out vec2 vUv;
out float vDepth;
const float RADIUS = ${RADIUS.toFixed(3)};
const float RADIUS_STEP = ${RADIUS_STEP.toFixed(4)};
const float CAMERA_Z = ${CAMERA_Z.toFixed(1)};
const float NEAR = ${NEAR.toFixed(2)};
const float FAR = ${FAR.toFixed(1)};
const float BEND = ${BEND.toFixed(2)};
void main() {
  vUv = vec2(aPos.x, 1.0 - aPos.y);
  vec2 local = (aPos - 0.5) * uCard;
  float slot = mod(uIndex - uProgress, uCount) - floor(uCount * 0.5);
  float baseAngle = slot * uAngleStep;
  float baseY = slot * uPitch;
  float ty = (aPos.y - 0.5) * 2.0;
  baseAngle += uVelocity * BEND * ty * ty * uAngleStep * 0.5;
  float r = RADIUS + slot * RADIUS_STEP;
  float theta = baseAngle + local.x / r;
  vec3 p = vec3(sin(theta) * r, local.y + baseY, cos(theta) * r);
  float vz = p.z - CAMERA_Z;
  vDepth = -vz;
  gl_Position = vec4(p.x * uFocal / uAspect, p.y * uFocal,
    ((FAR + NEAR) * vz + 2.0 * FAR * NEAR) / (NEAR - FAR), -vz);
}`;

  const CARD_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
in float vDepth;
uniform sampler2D uMap;
uniform vec2 uImageRatio;
uniform vec3 uBackground;
uniform float uHover;
uniform float uDim;
uniform float uEntry;
uniform float uEntryScale;
uniform float uEntryAspect;
layout(location = 0) out vec4 outScene;
layout(location = 1) out vec4 outMeta;
const float FOG_NEAR = 8.0;
const float FOG_FAR = 20.6;
const float DIM_FADE = 0.67;
const float ENTRY_SOFTNESS = 0.45;
${BAYER}
bool notArrived(vec2 uv) {
  if (uEntry <= 0.0) return false;
  vec2 offset = (uv - 0.5) * vec2(uEntryAspect, 1.0);
  float d = length(offset) / length(vec2(uEntryAspect, 1.0) * 0.5);
  float front = (1.0 - uEntry) * (1.0 + ENTRY_SOFTNESS);
  return (front - d) / ENTRY_SOFTNESS <= bayer8(gl_FragCoord.xy / uEntryScale);
}
void main() {
  if (notArrived(vUv)) discard;
  vec2 uv = (vUv - 0.5) * uImageRatio + 0.5;
  vec3 color = texture(uMap, uv).rgb;
  float fog = smoothstep(FOG_NEAR, FOG_FAR, vDepth) * (1.0 - uHover);
  color = mix(color, uBackground, fog);
  color = mix(color, uBackground, 1.0 - pow(1.0 - uDim * DIM_FADE, 2.2));
  outScene = vec4(color, 1.0 - fog);
  outMeta = vec4(0.0, uDim, uHover, 1.0 - uEntry);
}`;

  const QUAD_VERT = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() { vUv = aPos; gl_Position = vec4(aPos * 2.0 - 1.0, 0.0, 1.0); }`;

  const BLUR_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uMap;
uniform vec2 uTexel;
uniform float uSpread;
out vec4 fragColor;
void main() {
  vec2 stride = vec2(0.0, uTexel.y) * uSpread;
  vec4 sum = vec4(0.0);
  float total = 0.0;
  for (int i = -8; i <= 8; i++) {
    float fi = float(i);
    float w = exp(-fi * fi / 18.0);
    sum += texture(uMap, vUv + stride * fi) * w;
    total += w;
  }
  fragColor = sum / total;
}`;

  const COMPOSITE_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uScene;
uniform sampler2D uMeta;
uniform sampler2D uBlur1;
uniform sampler2D uBlur2;
uniform sampler2D uBlur3;
uniform sampler2D uBlur4;
uniform vec2  uResolution;
uniform vec3  uBackground;
uniform vec3  uAccent;
uniform float uFocusSize;
uniform float uDitherScale;
uniform float uEntryScale;
out vec4 fragColor;
const float EDGE_POWER = 1.65;
const float BLUR_STRENGTH = 0.47;
const float FADE_STRENGTH = 0.4;
const float DITHER_AMOUNT = 0.77;
const float DITHER_START = 0.64;
const float DITHER_POWER = 1.25;
const float LEVELS = 8.0;
const float GAMMA = 1.8;
const float MONO = 0.22;
const float STAGING = 0.55;
const float SMEAR_END = 0.55;
const float GRAIN_BEGIN = 0.45;
const float YIELD = 0.75;
const float HOVER_BLUR = 0.13;
const float HOVER_DITHER = 0.3;
const float HOVER_CURVE = 1.9;
const float HOVER_LEVELS = 8.0;
const float HOVER_CUTOFF = 0.22;
const float HOVER_GAMMA = 1.8;
const float ENTRY_DITHER = 0.45;
const float ENTRY_LEVELS = 4.0;
const float ENTRY_GAMMA = 1.5;
${BAYER}
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 blurStack(vec2 uv, float lvl) {
  vec3 c = texture(uScene, uv).rgb;
  c = mix(c, texture(uBlur1, uv).rgb, clamp(lvl - 0.0, 0.0, 1.0));
  c = mix(c, texture(uBlur2, uv).rgb, clamp(lvl - 1.0, 0.0, 1.0));
  c = mix(c, texture(uBlur3, uv).rgb, clamp(lvl - 2.0, 0.0, 1.0));
  c = mix(c, texture(uBlur4, uv).rgb, clamp(lvl - 3.0, 0.0, 1.0));
  return c;
}
vec3 towardPage(vec3 c, float fade) { return mix(c, uBackground, fade); }
vec2 latticeUv(float cell) { return (floor(gl_FragCoord.xy / cell) + 0.5) * cell / uResolution; }
vec3 toneScale(float t) {
  return t < 0.5 ? mix(uBackground, uAccent, t * 2.0) : mix(uAccent, uBackground, (t - 0.5) * 2.0);
}
vec3 quantise(vec3 c, float threshold, float levels, float gamma) {
  float steps = max(levels - 1.0, 1.0);
  vec3 toned = toneScale(floor(pow(clamp(luma(c), 0.0, 1.0), gamma) * steps + threshold) / steps);
  vec3 quantized = floor(c * steps + threshold) / steps;
  return mix(quantized, toned, MONO);
}
void main() {
  float d = abs(vUv.y - 0.5) * 2.0;
  float edge = pow(smoothstep(uFocusSize, 1.0, d), EDGE_POWER);
  vec4 scene = texture(uScene, vUv);
  vec4 meta = texture(uMeta, vUv);
  float dim = meta.g;
  float entry = 1.0 - meta.a;
  float keep = 1.0 - meta.b;
  float distance = 1.0 - scene.a;
  float dissolve = max(edge, distance);
  float grainFree = pow(smoothstep(DITHER_START, 1.0, max(d, distance)), DITHER_POWER);
  float grainStaged = pow(smoothstep(GRAIN_BEGIN, 1.0, dissolve), DITHER_POWER);
  float smearStaged = smoothstep(0.0, SMEAR_END, dissolve) * (1.0 - grainStaged * YIELD);
  float blurDrive = mix(dissolve, smearStaged, STAGING);
  float ditherDrive = mix(grainFree, grainStaged, STAGING);
  float softness = max(blurDrive, dim * HOVER_BLUR) * keep;
  float lvl = softness * BLUR_STRENGTH * 4.0;
  float fade = edge * FADE_STRENGTH * keep;
  vec3 c = towardPage(blurStack(vUv, lvl), fade);
  float threshold = bayer8(gl_FragCoord.xy / uDitherScale);
  vec3 source = uDitherScale > 1.0 ? towardPage(blurStack(latticeUv(uDitherScale), lvl), fade) : c;
  vec3 result = mix(c, quantise(source, threshold, LEVELS, GAMMA), DITHER_AMOUNT * ditherDrive * keep);
  float hoverRamp = smoothstep(HOVER_CUTOFF, 1.0, pow(dim, HOVER_CURVE)) * HOVER_DITHER;
  float hoverThreshold = bayer8(gl_FragCoord.xy / (uDitherScale * 1.35));
  vec3 hoverSource = towardPage(blurStack(latticeUv(uDitherScale * 1.35), lvl), fade);
  result = mix(result, quantise(hoverSource, hoverThreshold, HOVER_LEVELS, HOVER_GAMMA), hoverRamp);
  float entryThreshold = bayer8(gl_FragCoord.xy / uEntryScale);
  vec3 entrySource = towardPage(blurStack(latticeUv(uEntryScale), lvl), fade);
  result = mix(result, quantise(entrySource, entryThreshold, ENTRY_LEVELS, ENTRY_GAMMA), entry * ENTRY_DITHER);
  fragColor = vec4(clamp(result, 0.0, 1.0), 1.0);
}`;

  /* ---------- GL helpers ---------- */
  function build(vert, frag) {
    const program = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]]) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(sh)); return null; }
      gl.attachShader(program, sh);
      gl.deleteShader(sh);
    }
    gl.bindAttribLocation(program, 0, 'aPos');
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { console.error(gl.getProgramInfoLog(program)); return null; }
    return program;
  }
  function uniforms(program) {
    const cache = new Map();
    return name => {
      if (!cache.has(name)) cache.set(name, gl.getUniformLocation(program, name));
      return cache.get(name);
    };
  }
  function makeTex(w, h) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }
  // Any CSS colour -> 0..1 RGB, by letting the browser resolve it.
  const probe = document.createElement('canvas');
  probe.width = probe.height = 1;
  const pctx = probe.getContext('2d', { willReadFrequently: true });
  const readColor = css => {
    pctx.fillStyle = '#000'; pctx.fillStyle = css; pctx.fillRect(0, 0, 1, 1);
    const [r, g, b] = pctx.getImageData(0, 0, 1, 1).data;
    return [r / 255, g / 255, b / 255];
  };

  const cardProgram = build(CARD_VERT, CARD_FRAG);
  const blurProgram = build(QUAD_VERT, BLUR_FRAG);
  const compositeProgram = build(QUAD_VERT, COMPOSITE_FRAG);
  if (!cardProgram || !blurProgram || !compositeProgram) { section.classList.remove('products--helix'); return; }
  const cardU = uniforms(cardProgram), blurU = uniforms(blurProgram), compositeU = uniforms(compositeProgram);

  /* ---------- geometry ---------- */
  const COLS = 40, ROWS = 8, verts = [];
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const x0 = x / COLS, x1 = (x + 1) / COLS, y0 = y / ROWS, y1 = (y + 1) / ROWS;
    verts.push(x0, y0, x1, y0, x0, y1, x0, y1, x1, y0, x1, y1);
  }
  const cardMesh = gl.createVertexArray();
  gl.bindVertexArray(cardMesh);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const cardVertexCount = verts.length / 2;

  const quad = gl.createVertexArray();
  gl.bindVertexArray(quad);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  /* ---------- render targets ---------- */
  const sceneFbo = gl.createFramebuffer();
  let sceneTex = makeTex(1, 1), metaTex = makeTex(1, 1);
  const depth = gl.createRenderbuffer();
  const blurFbos = [0, 1, 2, 3].map(() => gl.createFramebuffer());
  let blurTex = [0, 1, 2, 3].map(() => makeTex(1, 1));
  function attach(w, h) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFbo);
    gl.deleteTexture(sceneTex); gl.deleteTexture(metaTex);
    sceneTex = makeTex(w, h); metaTex = makeTex(w, h);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sceneTex, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, metaTex, 0);
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    blurTex.forEach(t => gl.deleteTexture(t));
    blurTex = blurFbos.map((fbo, i) => {
      const t = makeTex(Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1)));
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      return t;
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /* ---------- textures ---------- */
  const cards = items.map(() => ({ texture: null, aspect: 0.75 }));
  const textures = new Map(); // one upload per distinct photo
  items.forEach((item, i) => {
    if (textures.has(item.image)) {
      textures.get(item.image).then(r => { cards[i].texture = r.tex; cards[i].aspect = r.aspect; });
      return;
    }
    const p = new Promise(resolve => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.generateMipmap(gl.TEXTURE_2D);
        resolve({ tex, aspect: img.naturalWidth / Math.max(img.naturalHeight, 1) });
      };
      img.src = item.image;
    });
    textures.set(item.image, p);
    p.then(r => { cards[i].texture = r.tex; cards[i].aspect = r.aspect; });
  });

  /* ---------- text under the helix ---------- */
  const elN = document.getElementById('helixN');
  const elName = document.getElementById('helixName');
  const elDesc = document.getElementById('helixDesc');
  const elGo = document.getElementById('helixGo');
  const info = document.getElementById('helixInfo');
  let shown = -1;
  function showInfo(i) {
    const k = i % base.length;
    if (k === shown) return;
    shown = k;
    const p = base[k];
    info.classList.remove('is-in');
    void info.offsetWidth; // restart the fade
    elN.textContent = String(k + 1).padStart(2, '0') + ' / ' + String(base.length).padStart(2, '0');
    elName.textContent = p.name;
    elDesc.textContent = p.desc;
    elGo.href = p.href;
    info.classList.add('is-in');
  }

  /* ---------- state ---------- */
  let width = 0, height = 0, progress = 0, goal = 0, smoothed = 0, lastInput = 0, snapped = true;
  let hovered = -1, pointerX = -1, pointerY = -1, pointerSpeed = 0, ticks = 0, frame = 0, entryStart = 0;
  let background = [1, 1, 1], accentRgb = [0.07, 0.19, 0.12];
  let tween = null, visible = false;
  const dim = new Float32Array(count), hover = new Float32Array(count);
  const entryOf = new Float32Array(count).fill(reduced ? 0 : 1);
  const order = items.map((_, i) => i).sort(() => Math.random() - 0.5);
  const focal = 1 / Math.tan((FOV * Math.PI) / 360);
  const FRONT = Math.floor(count / 2);

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    width = w; height = h;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    attach(canvas.width, canvas.height);
  }
  resize();
  new ResizeObserver(resize).observe(canvas);

  function project(index) {
    const slot = ((((index - progress) % count) + count) % count) - FRONT;
    const angle = slot * TWIST;
    const y = slot * RISE * CARD_H;
    const z = Math.cos(angle) * (RADIUS + slot * RADIUS_STEP);
    const away = CAMERA_Z - z;
    if (away <= NEAR) return null;
    const aspect = width / Math.max(height, 1);
    const sx = ((Math.sin(angle) * (RADIUS + slot * RADIUS_STEP) * focal) / aspect / away) * 0.5 + 0.5;
    const sy = 0.5 - ((y * focal) / away) * 0.5;
    return {
      x: sx * width, y: sy * height,
      halfW: ((CARD_H * RATIO * focal) / aspect / away) * 0.5 * width * 0.5,
      halfH: ((CARD_H * focal) / away) * 0.5 * height * 0.5,
      away,
    };
  }
  function pick(px, py) {
    let best = -1, bestAway = Infinity;
    for (let i = 0; i < count; i++) {
      const at = project(i);
      if (!at) continue;
      if (Math.abs(px - at.x) > at.halfW || Math.abs(py - at.y) > at.halfH) continue;
      if (at.away < bestAway) { bestAway = at.away; best = i; }
    }
    return best;
  }

  /* ---------- input: drag sideways, click, buttons, keys (no wheel capture) ---------- */
  const step = by => {
    tween = { from: goal, to: Math.round(goal) + by, at: performance.now() };
    lastInput = performance.now();
    snapped = true;
  };
  let dragFrom = null, dragTravel = 0;
  canvas.addEventListener('pointerdown', e => {
    dragFrom = e.clientX; dragTravel = 0; tween = null;
    lastInput = performance.now();
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    const box = canvas.getBoundingClientRect();
    const nx = e.clientX - box.left, ny = e.clientY - box.top;
    pointerSpeed = Math.hypot(nx - pointerX, ny - pointerY);
    pointerX = nx; pointerY = ny;
    if (dragFrom !== null) {
      const travel = dragFrom - e.clientX;
      dragTravel += Math.abs(travel);
      dragFrom = e.clientX;
      goal += travel * DRAG;
      lastInput = performance.now();
      snapped = false;
    }
  });
  const onUp = () => {
    const wasClick = dragFrom !== null && dragTravel < CLICK_SLOP;
    dragFrom = null;
    lastInput = performance.now();
    if (!wasClick) return;
    const hit = pick(pointerX, pointerY);
    if (hit >= 0) {
      const want = (((hit - FRONT) % count) + count) % count;
      const to = want + Math.round((goal - want) / count) * count;
      tween = { from: goal, to, at: performance.now() };
      snapped = true;
    }
  };
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('pointerleave', () => { pointerX = -1; pointerY = -1; hovered = -1; });
  canvas.addEventListener('keydown', e => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') step(1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') step(-1);
    else return;
    e.preventDefault();
  });
  document.getElementById('helixPrev').addEventListener('click', () => step(-1));
  document.getElementById('helixNext').addEventListener('click', () => step(1));

  /* ---------- frame ---------- */
  const drawQuad = () => { gl.bindVertexArray(quad); gl.drawArrays(gl.TRIANGLES, 0, 6); };

  function draw(now) {
    frame = 0;
    if (!visible) return;
    frame = requestAnimationFrame(draw);
    if (!width || !height) return;
    const cardW = CARD_H * RATIO;

    if (ticks++ % THEME_EVERY === 0) {
      const cs = getComputedStyle(canvas);
      background = readColor(cs.backgroundColor);
      accentRgb = readColor(cs.color);
    }

    const ready = cards.every(c => c.texture);
    if (ready && !entryStart) { entryStart = now; lastInput = now; }
    const elapsed = entryStart ? now - entryStart : 0;
    if (ready && !reduced) {
      for (let rank = 0; rank < count; rank++) {
        const t = (elapsed - rank * ENTRY_STAGGER_MS) / ENTRY_MS;
        entryOf[order[rank]] = 1 - clamp(t, 0, 1);
      }
      if (elapsed < ENTRY_SPIN_MS) progress = goal - ENTRY_SPIN * (1 - inOutCubic(clamp(elapsed / ENTRY_SPIN_MS, 0, 1)));
    } else if (ready) entryOf.fill(0);
    const arriving = !reduced && ready && elapsed < ENTRY_SPIN_MS;

    // Gentle auto-turn while nobody is interacting with it.
    if (!reduced && ready && !arriving && !tween && pointerX < 0 && dragFrom === null && now - lastInput > AUTO_MS) step(1);

    if (tween) {
      const t = clamp((now - tween.at) / CLICK_MS, 0, 1);
      goal = tween.from + (tween.to - tween.from) * inOutCubic(t);
      if (t >= 1) tween = null;
    } else if (!snapped && now - lastInput > SNAP_IDLE) {
      goal = Math.round(goal);
      snapped = true;
    }

    const before = progress;
    if (!arriving) progress += (goal - progress) * (reduced ? 1 : snapped ? SNAP_EASE : EASE);
    const velocity = progress - before;
    smoothed += (clamp(velocity, -BEND_MAX, BEND_MAX) - smoothed) * BEND_EASE;

    showInfo((((Math.round(goal) + FRONT) % count) + count) % count);

    if (pointerX >= 0 && pointerSpeed < HOVER_SETTLE) hovered = pick(pointerX, pointerY);
    pointerSpeed *= 0.8;
    for (let i = 0; i < count; i++) {
      const wantHover = i === hovered ? 1 : 0;
      hover[i] += (wantHover - hover[i]) * (wantHover > hover[i] ? HOVER_IN : HOVER_OUT);
      let wantDim = 0;
      if (hovered >= 0) {
        let gap = Math.abs(i - hovered);
        gap = Math.min(gap, count - gap);
        wantDim = clamp(gap / FOCUS_FALLOFF, 0, 1);
      }
      dim[i] += (wantDim - dim[i]) * (wantDim > dim[i] ? HOVER_IN : HOVER_OUT);
    }

    // pass one: cards
    gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFbo);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.enable(gl.DEPTH_TEST);
    gl.clearBufferfv(gl.COLOR, 0, [background[0], background[1], background[2], 1]);
    gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 1]);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(cardProgram);
    gl.bindVertexArray(cardMesh);
    gl.uniform1f(cardU('uCount'), count);
    gl.uniform1f(cardU('uProgress'), progress);
    gl.uniform1f(cardU('uAngleStep'), TWIST);
    gl.uniform1f(cardU('uPitch'), RISE * CARD_H);
    gl.uniform1f(cardU('uVelocity'), smoothed);
    gl.uniform2f(cardU('uCard'), cardW, CARD_H);
    gl.uniform1f(cardU('uFocal'), focal);
    gl.uniform1f(cardU('uAspect'), width / height);
    gl.uniform3fv(cardU('uBackground'), background);
    gl.uniform1i(cardU('uMap'), 0);
    gl.uniform1f(cardU('uEntryScale'), 9.5);
    gl.uniform1f(cardU('uEntryAspect'), RATIO);
    gl.activeTexture(gl.TEXTURE0);
    for (let i = 0; i < count; i++) {
      const card = cards[i];
      if (!card.texture) continue;
      gl.bindTexture(gl.TEXTURE_2D, card.texture);
      gl.uniform1f(cardU('uIndex'), i);
      gl.uniform1f(cardU('uHover'), hover[i]);
      gl.uniform1f(cardU('uDim'), dim[i]);
      gl.uniform1f(cardU('uEntry'), entryOf[i]);
      gl.uniform2f(cardU('uImageRatio'),
        card.aspect < RATIO ? 1 : RATIO / card.aspect,
        card.aspect < RATIO ? card.aspect / RATIO : 1);
      gl.drawArrays(gl.TRIANGLES, 0, cardVertexCount);
    }
    gl.disable(gl.DEPTH_TEST);

    // pass two: blur chain
    gl.useProgram(blurProgram);
    gl.uniform1i(blurU('uMap'), 0);
    gl.uniform1f(blurU('uSpread'), 4.5);
    let source = sceneTex;
    for (let i = 0; i < 4; i++) {
      const w = Math.max(1, canvas.width >> (i + 1)), h = Math.max(1, canvas.height >> (i + 1));
      gl.bindFramebuffer(gl.FRAMEBUFFER, blurFbos[i]);
      gl.viewport(0, 0, w, h);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, source);
      gl.uniform2f(blurU('uTexel'), 1 / w, 1 / h);
      drawQuad();
      source = blurTex[i];
    }

    // pass three: composite
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(compositeProgram);
    const bound = [sceneTex, metaTex, ...blurTex];
    const names = ['uScene', 'uMeta', 'uBlur1', 'uBlur2', 'uBlur3', 'uBlur4'];
    bound.forEach((tex, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(compositeU(names[unit]), unit);
    });
    gl.uniform2f(compositeU('uResolution'), canvas.width, canvas.height);
    gl.uniform3fv(compositeU('uBackground'), background);
    gl.uniform3fv(compositeU('uAccent'), accentRgb);
    gl.uniform1f(compositeU('uFocusSize'), FOCUS_BAND);
    gl.uniform1f(compositeU('uDitherScale'), CELL);
    gl.uniform1f(compositeU('uEntryScale'), 9.5);
    drawQuad();
    gl.activeTexture(gl.TEXTURE0);
  }

  // Only render (and only start the arrival) while the helix is on screen.
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible && !frame) frame = requestAnimationFrame(draw);
  }, { rootMargin: '100px' }).observe(canvas);

  showInfo(FRONT);
})();
