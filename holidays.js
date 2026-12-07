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

// ---- Decorative layer: flat-lay header, snowflakes, snowbank. Behind the panels
// (z-index -1 in style.css), aria-hidden, never tappable. CSS hides it for
// reduced motion, idle mode and the boot skeleton.
// Flat-lay header (owner pick, 2026-12-07; replaces the earlier string of lights):
// cookies, candy canes, glass baubles, striped gifts, pine sprigs, peppermints and
// star confetti crowd the top corners, cropped by the screen edge like a flat-lay
// photo, and thin out toward the title. A few small pieces peek out of the side
// gutters on wide screens. Static on purpose: the falling snow is the only motion.
// Colours come from CSS (custom properties inherited into the <use> copies, and classes
// on the gradients/pattern) set per body[data-theme] in style.css, so a profile switch
// between Pokémon and Princess recolours them without a rebuild.
const DECOR_DEFS = `<svg class="holiday-defs" width="0" height="0" aria-hidden="true" focusable="false"><defs>
<pattern id="h-stripe" width="16" height="16" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="16" height="16" class="h-stripe-a"/><rect width="8" height="16" class="h-stripe-b"/></pattern>
<radialGradient id="h-b0" cx=".35" cy=".3"><stop offset="0" class="h-b0-a"/><stop offset=".45" class="h-b0-b"/><stop offset="1" class="h-b0-c"/></radialGradient>
<radialGradient id="h-b1" cx=".35" cy=".3"><stop offset="0" class="h-b1-a"/><stop offset=".45" class="h-b1-b"/><stop offset="1" class="h-b1-c"/></radialGradient>
<radialGradient id="h-b2" cx=".35" cy=".3"><stop offset="0" stop-color="#fef9c3"/><stop offset=".45" stop-color="#eab308"/><stop offset="1" stop-color="#854d0e"/></radialGradient>
<radialGradient id="h-b3" cx=".35" cy=".3"><stop offset="0" stop-color="#ffffff"/><stop offset=".6" stop-color="#f1f5f9"/><stop offset="1" stop-color="#94a3b8"/></radialGradient>
<filter id="h-drop" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="2" dy="4" stdDeviation="3" flood-color="#000" flood-opacity=".35"/></filter>
<symbol id="h-ginger" viewBox="-40 -60 80 120" overflow="visible">
<path d="M-11 -26 L11 -26 L28 -12 Q35 -5 28 1 L15 -5 L17 24 L29 44 Q31 53 22 53 L9 39 L0 30 L-9 39 L-22 53 Q-31 53 -29 44 L-17 24 L-15 -5 L-28 1 Q-35 -5 -28 -12 Z" fill="#c07a3e" stroke="#8a4b1c" stroke-width="2" stroke-linejoin="round"/>
<circle cx="0" cy="-38" r="16" fill="#c07a3e" stroke="#8a4b1c" stroke-width="2"/>
<circle cx="-5.5" cy="-41" r="2.2" fill="#3f1d0b"/><circle cx="5.5" cy="-41" r="2.2" fill="#3f1d0b"/>
<path d="M-6 -33 Q0 -28 6 -33" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round"/>
<g stroke="#fff" stroke-width="1.8" fill="none" stroke-linecap="round"><path d="M-26 -9 l3 -3 l3 3 l3 -3"/><path d="M17 -9 l3 -3 l3 3 l3 -3"/><path d="M-25 46 l3 -3 l3 3 l3 -3"/><path d="M13 46 l3 -3 l3 3 l3 -3"/></g>
<path style="fill: var(--h-accent1)" d="M-7 -24 L0 -21 L7 -24 L7 -18 L0 -21 L-7 -18 Z"/>
<circle style="fill: var(--h-accent1)" cx="0" cy="-8" r="3"/><circle style="fill: var(--h-accent2)" cx="0" cy="3" r="3"/><circle style="fill: var(--h-accent1)" cx="0" cy="14" r="3"/>
</symbol>
<symbol id="h-cane" viewBox="0 0 60 120" overflow="visible">
<path d="M40 115 L40 32 A15 15 0 0 0 10 32" stroke="#fff" stroke-width="10" fill="none" stroke-linecap="round"/>
<path style="stroke: var(--h-cane)" d="M40 115 L40 32 A15 15 0 0 0 10 32" stroke-width="10" fill="none" stroke-dasharray="7 8"/>
<path d="M37 112 L37 33" stroke="#fff" stroke-width="2" opacity=".5"/>
</symbol>
${[0, 1, 2, 3].map(i => `<symbol id="h-bauble${i}" viewBox="-30 -40 60 72" overflow="visible">
<path d="M-4 -40 Q0 -48 4 -40" stroke="#a16207" stroke-width="1.6" fill="none"/>
<rect x="-7" y="-38" width="14" height="9" rx="2" fill="#d4a017" stroke="#92400e" stroke-width="1"/>
<circle r="27" fill="url(#h-b${i})"/>
<ellipse cx="-9" cy="-11" rx="7" ry="4" fill="#fff" opacity=".55" transform="rotate(-30 -9 -11)"/>
</symbol>`).join('')}
<symbol id="h-gift" viewBox="0 0 100 92" overflow="visible">
<rect x="4" y="24" width="92" height="66" rx="3" fill="url(#h-stripe)" stroke="rgba(0,0,0,.15)"/>
<rect x="0" y="16" width="100" height="14" rx="3" fill="url(#h-stripe)" stroke="rgba(0,0,0,.15)"/>
<rect style="fill: var(--h-ribbon)" x="44" y="16" width="12" height="74"/>
<path style="fill: var(--h-ribbon)" d="M50 18 C 30 -2 14 6 26 16 C 34 22 44 20 50 18 Z" stroke="rgba(0,0,0,.2)"/>
<path style="fill: var(--h-ribbon)" d="M50 18 C 70 -2 86 6 74 16 C 66 22 56 20 50 18 Z" stroke="rgba(0,0,0,.2)"/>
<circle style="fill: var(--h-ribbon)" cx="50" cy="18" r="5"/>
</symbol>
<symbol id="h-sprig" viewBox="0 -24 130 48" overflow="visible">
<path d="M0 0 C 40 -3 80 3 128 0" stroke="#5b3a1e" stroke-width="2.5" fill="none"/>
<g stroke-linecap="round" stroke-width="2.6">
<g stroke="#14532d">${[8, 22, 36, 50, 64, 78, 92, 106, 118].map((x, i) => { const dx = i - 1, dy = [16, 18, 19, 19, 18, 17, 15, 12, 9][i]; return `<path d="M${x} 0 l${dx} -${dy}"/><path d="M${x} 0 l${dx} ${dy}"/>`; }).join('')}</g>
<g stroke="#1f7a46">${[15, 29, 43, 57, 71, 85, 99, 112].map((x, i) => { const dy = [15, 17, 18, 17, 16, 14, 12, 9][i]; return `<path d="M${x} 0 l3 -${dy}"/><path d="M${x} 0 l3 ${dy}"/>`; }).join('')}</g>
</g>
</symbol>
<symbol id="h-mint" viewBox="-40 -24 80 48" overflow="visible">
<path d="M-20 0 L-36 -12 L-33 0 L-36 12 Z" fill="rgba(255,255,255,.55)" stroke="rgba(255,255,255,.8)"/>
<path d="M20 0 L36 -12 L33 0 L36 12 Z" fill="rgba(255,255,255,.55)" stroke="rgba(255,255,255,.8)"/>
<circle r="20" fill="#fff" stroke="#e5e7eb"/>
<g style="fill: var(--h-mint)"><path d="M0 0 L0 -20 A20 20 0 0 1 17.3 -10 Z"/><path d="M0 0 L17.3 10 A20 20 0 0 1 0 20 Z"/><path d="M0 0 L-17.3 10 A20 20 0 0 1 -17.3 -10 Z"/></g>
<circle r="4" fill="#fff"/>
</symbol>
<symbol id="h-cookie" viewBox="-26 -26 52 52" overflow="visible">
<circle r="22" fill="#e9b872" stroke="#b7813f" stroke-width="2"/>
<circle style="fill: var(--h-icing)" r="17"/>
<g stroke-linecap="round" stroke-width="2.4"><path d="M-8 -6 l3 1" stroke="#dc2626"/><path d="M5 -9 l2 2" stroke="#16a34a"/><path d="M-3 6 l3 -1" stroke="#2563eb"/><path d="M8 4 l1 3" stroke="#dc2626"/><path d="M-10 4 l2 2" stroke="#eab308"/><path d="M1 -2 l2 1" stroke="#16a34a"/></g>
</symbol>
<symbol id="h-starcookie" viewBox="-30 -30 60 60" overflow="visible">
<path d="M0 -26 L7.6 -10.5 L24.7 -8 L12.4 4 L15.3 21 L0 13 L-15.3 21 L-12.4 4 L-24.7 -8 L-7.6 -10.5 Z" fill="#d99a4e" stroke="#a5672a" stroke-width="2" stroke-linejoin="round"/>
<path d="M0 -19 L5.5 -7.8 L18 -6 L9 2.8 L11.1 15.3 L0 9.5 L-11.1 15.3 L-9 2.8 L-18 -6 L-5.5 -7.8 Z" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round" stroke-dasharray="3 2"/>
<circle style="fill: var(--h-accent1)" r="3"/>
</symbol>
<symbol id="h-star" viewBox="-10 -10 20 20"><path d="M0 -9 L2.6 -3 L9 -2.8 L4 1.4 L5.6 8 L0 4.4 L-5.6 8 L-4 1.4 L-9 -2.8 L-2.6 -3 Z"/></symbol>
</defs></svg>`;

const DECOR_SIZES = { ginger: [80, 120], cane: [60, 120], bauble0: [60, 72], bauble1: [60, 72], bauble2: [60, 72], bauble3: [60, 72], gift: [100, 92], sprig: [130, 48], mint: [80, 48], cookie: [52, 52], starcookie: [60, 60] };

// One decoration: [kind, x, y, scale, rotation, extra class]. Coordinates are in a
// 1000-wide stage (about 1.37 px each on a 1366 px tablet).
function decor([kind, x, y, s, r = 0, cls = '']) {
  const [w, hgt] = DECOR_SIZES[kind];
  return `<g class="${cls}" transform="translate(${x} ${y}) rotate(${r})" filter="url(#h-drop)">` +
    `<use href="#h-${kind}" x="${-w * s / 2}" y="${-hgt * s / 2}" width="${w * s}" height="${hgt * s}"/></g>`;
}

function confetti(seed, n, box) {
  let s = '';
  const rand = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  for (let i = 0; i < n; i++) {
    const x = box[0] + rand() * (box[2] - box[0]), y = box[1] + rand() * (box[3] - box[1]), size = 8 + rand() * 5;
    s += rand() < 0.6
      ? `<use href="#h-star" class="h-conf${i % 3}" x="${(x - size / 2).toFixed(1)}" y="${(y - size / 2).toFixed(1)}" width="${size.toFixed(1)}" height="${size.toFixed(1)}"/>`
      : `<circle class="h-conf${(i + 1) % 3}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(1.6 + rand() * 1.6).toFixed(1)}" opacity=".85"/>`;
  }
  return s;
}

// "h-inner" pieces sit closest to the title and are dropped on narrow screens.
const LEFT_CORNER = [
  ['sprig', 60, 18, 1.1, 20], ['gift', 40, 70, 1.0, -18], ['bauble0', 150, 30, 0.95], ['ginger', 195, 58, 0.6, 12, 'h-inner'],
  ['sprig', 300, -6, 0.9, -8, 'h-inner'], ['cane', 300, 22, 0.45, 35, 'h-inner'], ['mint', 400, 16, 0.7, -10, 'h-inner']
];
const RIGHT_CORNER = [ // x measured from the right edge (negative)
  ['bauble2', -400, 12, 0.55, 0, 'h-inner'], ['starcookie', -295, 22, 0.6, 18, 'h-inner'], ['sprig', -240, 4, 1.0, 196],
  ['bauble1', -170, 40, 0.9], ['ginger', -100, 58, 0.58, -16], ['gift', -35, 40, 1.05, 22], ['sprig', -60, 130, 0.9, 250]
];
const LEFT_GUTTER = [['cookie', 26, 40, 0.8], ['cane', 30, 130, 0.6, -10]];
const RIGHT_GUTTER = [['bauble3', -26, 60, 0.6], ['mint', -24, 160, 0.6, 80]];

function decorationsHTML() {
  return DECOR_DEFS +
    `<svg class="holiday-decor holiday-decor-left" viewBox="0 0 440 200" aria-hidden="true" focusable="false">${LEFT_CORNER.map(decor).join('')}<g class="h-inner">${confetti(11, 14, [20, 0, 320, 160])}</g></svg>` +
    `<svg class="holiday-decor holiday-decor-right" viewBox="-440 0 440 200" aria-hidden="true" focusable="false">${RIGHT_CORNER.map(decor).join('')}<g class="h-inner">${confetti(29, 14, [-320, 0, -20, 160])}</g></svg>` +
    `<svg class="holiday-decor holiday-gutter holiday-gutter-left" viewBox="0 0 60 180" aria-hidden="true" focusable="false">${LEFT_GUTTER.map(decor).join('')}</svg>` +
    `<svg class="holiday-decor holiday-gutter holiday-gutter-right" viewBox="-60 0 60 200" aria-hidden="true" focusable="false">${RIGHT_GUTTER.map(decor).join('')}</svg>`;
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
  layer.innerHTML = decorationsHTML() + flakes + '<div class="holiday-snowbank"></div>';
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
