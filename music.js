/* Background music: plays from "How it's made" down to the footer, at half volume, in a loop.
   The file runs from 1:52 to 2:36 of the track; the loop itself is 1:55 to 2:35. */
(() => {
  const SRC = 'assets/audio/loop-1.mp3';
  const VOLUME = 0.5;
  const LEAD = 3.016;    // seconds in the file before 1:55
  const LENGTH = 40;     // 1:55 to 2:35
  const BLEND = 1.5;     // the end melts into the start over this long, so the loop has no click
  const FADE = 0.8;      // fade when the music starts or stops

  const zone = document.getElementById('process'), btn = document.getElementById('music');
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!zone || !btn || !AC) return;
  const label = btn.querySelector('span');

  let ctx, gain, file, loading, ready = false, inZone = false, userPaused = false, stopTimer = 0;

  const fetchFile = () => file || (file = fetch(SRC).then(r => {
    if (!r.ok) throw new Error('music ' + r.status);
    return r.arrayBuffer();
  }));

  function load() {
    return loading || (loading = fetchFile()
      .then(data => new Promise((ok, no) => ctx.decodeAudioData(data, ok, no)))
      .then(raw => {
        const sr = raw.sampleRate, start = Math.round(LEAD * sr), len = Math.round(LENGTH * sr), mix = Math.round(BLEND * sr);
        const loop = ctx.createBuffer(raw.numberOfChannels, len, sr);
        for (let c = 0; c < raw.numberOfChannels; c++) {
          const from = raw.getChannelData(c), to = loop.getChannelData(c);
          to.set(from.subarray(start, start + len));
          for (let i = 0; i < mix; i++) {
            const t = (i / mix) * Math.PI / 2;
            to[len - mix + i] = to[len - mix + i] * Math.cos(t) + from[start - mix + i] * Math.sin(t);
          }
        }
        const node = ctx.createBufferSource();
        node.buffer = loop; node.loop = true;
        node.connect(gain); node.start();
        ready = true;
      })
      .catch(err => { file = loading = null; console.warn(err); }));
  }

  function makeContext() {
    if (ctx) return;
    ctx = new AC();
    gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(ctx.destination);
    ctx.onstatechange = show;
  }

  function fadeTo(v) {
    const now = ctx.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(gain.gain.value, now);
    gain.gain.linearRampToValueAtTime(v, now + FADE);
  }

  const wanted = () => inZone && !userPaused && !document.hidden;

  function update() {
    clearTimeout(stopTimer);
    if (wanted()) {
      makeContext();
      ctx.resume().catch(() => {});          // stays blocked until the visitor has tapped or clicked once
      load().then(() => { if (ready && wanted()) fadeTo(VOLUME); show(); });
    } else if (ctx && ctx.state === 'running') {
      fadeTo(0);
      stopTimer = setTimeout(() => { if (!wanted()) ctx.suspend(); }, FADE * 1000 + 50);
    }
    show();
  }

  function show() {
    const on = !!ctx && ctx.state === 'running' && ready && wanted();
    btn.classList.toggle('is-playing', on);
    btn.classList.toggle('is-on', inZone);
    btn.classList.toggle('is-waiting', wanted() && !!ctx && ctx.state !== 'running');   // blocked by the browser: show the label
    btn.inert = !inZone;
    label.textContent = on ? 'Pause music' : 'Play music';
    btn.setAttribute('aria-label', label.textContent);
  }

  function onScroll() {
    const top = zone.getBoundingClientRect().top;
    if (top < innerHeight * 3) fetchFile().catch(() => { file = null; });   // have it ready before it is needed
    const now = top < innerHeight * 0.6;
    if (now !== inZone) { inZone = now; update(); }
  }

  btn.addEventListener('click', () => {
    userPaused = btn.classList.contains('is-playing');
    update();
  });

  // Browsers only allow sound after a tap, click or key press: use the first one, wherever it lands.
  const gestures = ['pointerup', 'touchend', 'click', 'keydown'];
  function unlock(e) {
    if (btn.contains(e.target)) return;      // the button handles itself
    makeContext();
    ctx.resume().then(() => {
      gestures.forEach(g => removeEventListener(g, unlock, true));
      update();
    }).catch(() => {});
  }
  gestures.forEach(g => addEventListener(g, unlock, true));

  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', onScroll);
  document.addEventListener('visibilitychange', update);
  onScroll();
  show();
})();
