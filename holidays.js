// Holiday Mode (docs/prd_holiday_mode.md): a family-wide seasonal layer on top of
// each child's theme. One switch in Admin › Family; the source of truth is the
// family doc field users/{uid}.holiday, mirrored to localStorage so the backdrop
// is up before the cloud snapshot arrives. Visuals are CSS driven by
// body[data-holiday]; this module owns the pack registry, the decorative snow
// layer and the holiday check-off sounds (Web Audio, no files, works offline).

export const HOLIDAY_STORAGE_KEY = 'kpc_holiday_pack';

// Phase 3 adds more packs here (Lunar New Year, Halloween, Birthday).
export const HOLIDAY_PACKS = {
  christmas: {
    id: 'christmas',
    label: 'Christmas',
    // Owner decision D4: sounds follow the child's theme.
    sounds: { pokemon: 'sleigh', unicorn: 'chimes' }
  }
};

const SNOWFLAKES = 70;
let activePack = null;
let layer = null;

export function isHolidayPack(pack) {
  return typeof pack === 'string' && Object.prototype.hasOwnProperty.call(HOLIDAY_PACKS, pack);
}

/** Cleans a raw family-doc value into { pack, windows }. Pure. */
export function normalizeHoliday(raw) {
  const pack = raw && isHolidayPack(raw.pack) ? raw.pack : null;
  const windows = raw && Array.isArray(raw.windows)
    ? raw.windows.filter(w => w && isHolidayPack(w.pack) && typeof w.from === 'string')
      .map(w => ({ pack: w.pack, from: w.from, to: typeof w.to === 'string' ? w.to : null }))
    : [];
  return { pack, windows };
}

/**
 * The next family value after the parent flips the switch. Pure. Turning on
 * opens a window ({ from: today, to: null }); turning off closes any open one
 * with today's date. The windows let Phase 2 frame badges won during a holiday
 * without a per-badge field.
 */
export function buildHolidayToggle(raw, turnOn, today, pack = 'christmas') {
  const current = normalizeHoliday(raw);
  const windows = current.windows.map(w => ({ ...w }));
  if (turnOn) {
    if (!isHolidayPack(pack)) throw new Error(`Unknown holiday pack: ${pack}`);
    windows.forEach(w => { if (w.to === null && w.pack !== pack) w.to = today; });
    if (!windows.some(w => w.to === null && w.pack === pack)) windows.push({ pack, from: today, to: null });
    return { pack, windows };
  }
  windows.forEach(w => { if (w.to === null) w.to = today; });
  return { pack: null, windows };
}

export function getActiveHoliday() {
  return activePack;
}

/** Turns the holiday layer on (pack id) or off (null) on this device. */
export function applyHoliday(pack) {
  const next = isHolidayPack(pack) ? pack : null;
  activePack = next;
  try {
    if (next) localStorage.setItem(HOLIDAY_STORAGE_KEY, next);
    else localStorage.removeItem(HOLIDAY_STORAGE_KEY);
  } catch (e) { /* private mode: the cloud value still applies */ }
  const body = document.body;
  if (!body) return next;
  if (next) {
    body.dataset.holiday = next;
    ensureLayer();
  } else {
    delete body.dataset.holiday;
    if (layer) { layer.remove(); layer = null; }
  }
  return next;
}

/** Applies the device's last known pack (before the cloud snapshot). */
export function initHolidayFromCache() {
  let cached = null;
  try { cached = localStorage.getItem(HOLIDAY_STORAGE_KEY); } catch (e) { /* ignore */ }
  return applyHoliday(cached);
}

// ---- Decorative layer: garland, snowflakes, snowbank. Behind the panels
// (z-index -1 in style.css), aria-hidden, never tappable. CSS hides it for
// reduced motion, idle mode and the boot skeleton.
// Swags of lights across the top of the page. Drawn in real pixels (no viewBox
// stretching, so bulbs stay bulb-shaped) wide enough for any screen; the layer crops
// the rest. Each bulb hangs from the wire: a dark socket, then a coloured bulb.
const GARLAND_WIDTH = 3000;
function garlandSVG() {
  const SWAG = 170, DIP = 40, TOP = 4, PER_SWAG = 7;
  let path = `M0 ${TOP}`;
  const bulbs = [];
  let n = 0;
  for (let x0 = 0; x0 < GARLAND_WIDTH; x0 += SWAG) {
    path += ` Q ${x0 + SWAG / 2} ${TOP + DIP * 2} ${x0 + SWAG} ${TOP}`;
    for (let k = 1; k <= PER_SWAG; k++) {
      const t = k / (PER_SWAG + 1);
      const x = x0 + SWAG * t;
      const y = TOP + DIP * 4 * t * (1 - t); // the same curve as the wire
      bulbs.push(`<rect class="holiday-socket" x="${(x - 2.5).toFixed(1)}" y="${y.toFixed(1)}" width="5" height="5" rx="1"/>` +
        `<ellipse class="holiday-bulb holiday-bulb-${n++ % 4}" cx="${x.toFixed(1)}" cy="${(y + 11).toFixed(1)}" rx="4.6" ry="7"/>`);
    }
  }
  return `<svg class="holiday-garland" width="${GARLAND_WIDTH}" height="64" aria-hidden="true">` +
    `<path class="holiday-wire" d="${path}"/>` + bulbs.join('') + '</svg>';
}

function ensureLayer() {
  if (layer && layer.isConnected) return layer;
  layer = document.createElement('div');
  layer.className = 'holiday-layer';
  layer.setAttribute('aria-hidden', 'true');
  let flakes = '';
  for (let i = 0; i < SNOWFLAKES; i++) {
    // Position, size and timing go in CSS custom properties (no layout styles inline).
    const x = (Math.random() * 100).toFixed(1);
    const size = (7 + Math.random() * 11).toFixed(1);
    const y = (Math.random() * 100).toFixed(1); // resting spot when animation is off
    const dur = (7 + Math.random() * 8).toFixed(1);
    const delay = (-Math.random() * 15).toFixed(1);
    const drift = Math.round((Math.random() - 0.5) * 80);
    const glyph = i % 3 === 0 ? '❄' : '•';
    flakes += `<span class="holiday-flake" style="--x:${x}%;--y:${y}%;--s:${size}px;--t:${dur}s;--d:${delay}s;--dx:${drift}px">${glyph}</span>`;
  }
  layer.innerHTML = garlandSVG() + flakes + '<div class="holiday-snowbank"></div>';
  document.body.appendChild(layer);
  return layer;
}

// ---- Holiday sounds (owner decision D4). Modelled on real instruments rather
// than 8-bit tones: glockenspiel and jingle-bell partials for Pokémon, long
// wind-chime partials for Princess, both through a generated room reverb.
const graphs = new WeakMap();
let lastSoundAt = -1;
const MIN_GAP_S = 0.07; // rapid-tap guard: drop sounds closer than this

function graph(ctx) {
  let g = graphs.get(ctx);
  if (g) return g;
  const master = ctx.createGain();
  master.gain.value = 0.6;
  master.connect(ctx.destination);
  const len = Math.floor(ctx.sampleRate * 2.4);
  const ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
  }
  const conv = ctx.createConvolver();
  conv.buffer = ir;
  const wet = ctx.createGain();
  wet.gain.value = 0.3;
  wet.connect(conv);
  conv.connect(master);
  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const nd = noise.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  g = { master, wet, noise };
  graphs.set(ctx, g);
  return g;
}

function voiceBus(ctx, wetAmount, pan) {
  const { master, wet } = graph(ctx);
  const input = ctx.createGain();
  const send = ctx.createGain();
  send.gain.value = wetAmount;
  let out = input;
  if (ctx.createStereoPanner) {
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    input.connect(p);
    out = p;
  }
  out.connect(master);
  out.connect(send);
  send.connect(wet);
  return input;
}

function partial(ctx, freq, t, vol, decay, out, attack = 0.003) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'sine';
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  o.connect(g);
  g.connect(out);
  o.start(t);
  o.stop(t + decay + 0.05);
}

function noiseBurst(ctx, t, dur, vol, out, type, freq, q = 1) {
  const s = ctx.createBufferSource();
  const f = ctx.createBiquadFilter();
  const g = ctx.createGain();
  s.buffer = graph(ctx).noise;
  s.loop = true;
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f);
  f.connect(g);
  g.connect(out);
  s.start(t, Math.random() * 0.5);
  s.stop(t + dur + 0.02);
}

const hz = midi => 440 * Math.pow(2, (midi - 69) / 12);
const N = { A4: 69, B4: 71, C5: 72, D5: 74, E5: 76, G5: 79, B5: 83, D6: 86, E6: 88, G6: 91, C6: 84, A5: 81, C7: 96, A6: 93 };
const PENTA = [N.C6, N.D6, N.E6, N.G6, N.A6, N.C7];

function glock(ctx, freq, t, vol = 0.14) {
  const out = voiceBus(ctx, 0.4, (Math.random() - 0.5) * 0.4);
  [[1, 1, 1.8], [2.76, 0.4, 0.7], [5.4, 0.16, 0.3], [8.93, 0.06, 0.14]]
    .forEach(([r, a, d]) => partial(ctx, freq * r, t, vol * a, d, out, 0.001));
  noiseBurst(ctx, t, 0.012, vol * 0.4, out, 'highpass', 6000);
}

function sleigh(ctx, t, shakes = 2, vol = 0.8) {
  const out = voiceBus(ctx, 0.25, 0);
  for (let s = 0; s < shakes; s++) {
    const st = t + s * 0.11;
    const v = vol * (1 - s * 0.12);
    for (let h = 0; h < 5; h++) {
      const ht = st + Math.random() * 0.035;
      for (let p = 0; p < 4; p++) partial(ctx, 4200 + Math.random() * 5000, ht, 0.012 * v, 0.06 + Math.random() * 0.12, out, 0.001);
      noiseBurst(ctx, ht, 0.05, 0.03 * v, out, 'bandpass', 7500, 1.2);
    }
  }
}

function chime(ctx, freq, t, vol = 0.1) {
  const out = voiceBus(ctx, 0.6, (Math.random() - 0.5) * 0.9);
  [[1, 1, 3.2], [2.76, 0.25, 1.2], [5.4, 0.08, 0.5]]
    .forEach(([r, a, d]) => partial(ctx, freq * r * (1 + (Math.random() - 0.5) * 0.003), t, vol * a, d, out, 0.002));
}

const JINGLE = [[N.E5, 1], [N.E5, 1], [N.E5, 2], [N.E5, 1], [N.E5, 1], [N.E5, 2], [N.E5, 1], [N.G5, 1], [N.C5, 1.5], [N.D5, 0.5], [N.E5, 3]];

const SOUNDS = {
  sleigh: {
    check(ctx, t) { sleigh(ctx, t, 2, 0.8); glock(ctx, hz(N.G6), t + 0.02); },
    uncheck(ctx, t) { glock(ctx, hz(N.D6), t, 0.08); glock(ctx, hz(N.B5), t + 0.13, 0.07); },
    // Big Buttons catch: soft bells during the 0.9 s wobble, the note when it lands.
    catch(ctx, t) { sleigh(ctx, t, 1, 0.35); glock(ctx, hz(N.G6), t + 0.9); },
    dayComplete(ctx, t) {
      sleigh(ctx, t, 8, 0.7);
      let tt = t + 0.1;
      JINGLE.forEach(([m, len]) => { glock(ctx, hz(m) * 2, tt, 0.13); tt += 0.17 * len; });
    }
  },
  chimes: {
    check(ctx, t) { for (let i = 0; i < 3; i++) chime(ctx, hz(PENTA[Math.floor(Math.random() * PENTA.length)]) / 2, t + i * 0.07 + Math.random() * 0.03); },
    uncheck(ctx, t) { chime(ctx, hz(N.G5), t, 0.05); },
    catch(ctx, t) { chime(ctx, hz(N.C6) / 2, t, 0.04); SOUNDS.chimes.check(ctx, t + 0.9); },
    dayComplete(ctx, t) { for (let i = 0; i < 14; i++) chime(ctx, hz(PENTA[i % 6]) / (i < 6 ? 2 : 1), t + i * 0.08 + Math.random() * 0.04, 0.07); }
  }
};

/** Which sound set plays for `theme` right now, or null when Holiday Mode is off. */
export function getHolidaySoundSet(theme = document.body && document.body.dataset.theme) {
  if (!activePack) return null;
  const pack = HOLIDAY_PACKS[activePack];
  return pack.sounds[theme === 'unicorn' ? 'unicorn' : 'pokemon'] || null;
}

/**
 * Plays the holiday version of a check-off sound. Returns true when it handled
 * `type` (check, uncheck, catch, dayComplete, catchDayComplete), false so the
 * caller falls back to the regular sound.
 */
export function playHolidaySound(type, ctx) {
  const set = getHolidaySoundSet();
  if (!set || !ctx) return false;
  const sounds = SOUNDS[set];
  let t = ctx.currentTime + 0.02;
  let kind = type;
  if (type === 'catchDayComplete') { kind = 'dayComplete'; t += 0.9; }
  if (!sounds[kind]) return false;
  if (kind !== 'dayComplete' && t - lastSoundAt < MIN_GAP_S) return true; // mashing: stay quiet
  lastSoundAt = t;
  sounds[kind](ctx, t);
  return true;
}
