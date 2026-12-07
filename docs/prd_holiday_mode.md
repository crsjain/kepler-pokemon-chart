# PRD: Holiday Mode (seasonal packs)

**Status:** Phase 1 built on `prototype/pokemon-badge-collection` (2026-12-06), not deployed yet. Owner: crsjain.
**Mockups:** `holiday_mode_options.html` (round 1: backgrounds) and `holiday_sounds_v2.html`
(round 2: sounds), both in Jetski conversation `aeedf794`.

## 1. Summary

A parent-controlled **Holiday Mode** that adds a seasonal backdrop, holiday check-off sounds and
small decorations on top of each child's existing theme. Christmas ships first. It is built as a
**seasonal pack** so later holidays (Lunar New Year, Halloween, birthdays) reuse the same switch,
storage and code paths.

Holiday Mode is a **layer, not a theme**: Kepler keeps his Pokémon skin and Lyra keeps her
Princess skin, copy and hearts. Nothing about stars, XP, badges or the Vault changes.

## 2. Owner decisions (2026-12-06)

| # | Decision |
| :--- | :--- |
| D1 | Background: **Option A "Snowy Night"**: deep night sky (navy for Pokémon, deep purple for Princess), falling snow behind the panels, twinkling light garland along the top, a snowbank. Options B (Candy Cane) and C (Ice-Type) were not chosen. |
| D2 | **One switch for the whole family**, not per child. |
| D3 | **No auto-off date.** Holiday Mode stays on until a parent turns it off. |
| D4 | Sounds follow each child's theme: **Pokémon → "Sleigh Bells & Glockenspiel"**, **Princess → "Starlight Wind Chimes"**. The 8-bit square-wave style is not used for holiday sounds (owner: "doesn't sound very good"; breaking from Pokémon audio is fine). |
| D5 | Wanted extras: **Santa hat on the partner**, **festive badge frame**, **reusable for other holidays**. The agent decides the phasing (§5). |

## 3. Experience

### 3.1 Parent (Admin › 🗓️ Settings › Look & Feel)

- A **🎄 Holiday Mode** switch row at the end of the Look & Feel card (owner, 2026-12-07; it was
  first built as its own card in Admin › Family). Help: *"Snow, twinkling lights, a Santa hat and
  holiday sounds. Stays on until you turn it off."* The card's eyebrow says "This child", so the row
  adds an accent-coloured note: *"👥 Applies to the whole family, on every device."*
- It saves at once, like the Parent PIN (it is a family setting, not part of the per-child
  draft/save bar), and shows the card's "Saved ✓". If the save fails (offline), the switch flips
  back and an inline error explains.
- Phase 3 adds a picker for which holiday.

### 3.2 Kids (main screen)

- **Background (D1):** the sky token `--sk-page-bg` is swapped for the night sky. The title and any
  other text on the sky must stay readable (white with a dark drop, both themes). Grid cells stay
  solid white (UX Rule 13.6). Daily Total icons are unchanged (UX Rule 15).
- **Snow:** a fixed, decorative layer *behind* the panels (never over tasks), `aria-hidden`, no taps.
  70 flakes (about a third ❄). With `prefers-reduced-motion` or in idle mode (all animation off so
  the tablet can sleep) the flakes rest at scattered spots instead of vanishing. Hidden during the
  boot skeleton.
- **Flat-lay header** (owner pick, 2026-12-07; replaced a string of lights that read as "cheap"):
  drawn gingerbread people, sugar and star cookies, candy canes, glass baubles, striped gifts,
  pine sprigs, peppermints and star confetti crowd the top corners, cropped by the screen edge like
  a flat-lay photo, and thin out toward the title. Small pieces peek from the side gutters at
  ≥1100px; below 768px only the outermost pieces stay. Static on purpose (the snow is the motion).
  Princess palette: pink/lavender/gold baubles, pink canes and pink-striped gifts. Mockups:
  `holiday_lights_options.html`, `holiday_flatlay_options.html` (option A).
- **No moon** (owner, 2026-12-07: "a little distracting").
- **Santa hat:** on the **first letter of the child's name** in the title (owner, 2026-12-07; it was
  first on the partner sprite). CSS `::before` on the title's `.trainer-name-label`, no markup.
- **Sounds (D4):** the grid check, uncheck and Big Buttons catch use the holiday pack for the
  child's theme. Completing a day plays the pack's longer "day complete" flourish instead of the
  plain check. Other sounds (badge, level-up, Shop) are unchanged in Phase 1.

## 4. Design and engineering

- **Storage:** family-level field on the family doc, next to the Parent PIN:
  `users/{uid}.holiday = { pack: 'christmas' | null, windows: [{ pack, from: 'YYYY-MM-DD', to: 'YYYY-MM-DD' | null }] }`.
  Turning on appends a window with `to: null`; turning off closes it with today's date. Written in a
  transaction so two devices can't drop each other's window. **No schema migration**: it is not in
  per-child `state`.
- **Device cache:** the active pack is mirrored to `localStorage` (`kpc_holiday_pack`) and applied
  before boot, so the snow doesn't pop in after the cloud snapshot arrives.
- **Applying it:** `document.body.dataset.holiday = '<pack>'` (absent when off). All visuals are a
  `body[data-theme][data-holiday="christmas"]` block in the skin layer of `style.css`, scoped to kid
  containers so Admin stays as it is (UX Rule 19).
- **Code:** a new `holidays.js` module holds the pack registry (`HOLIDAY_PACKS`), the snow layer
  (start/stop, like `sparkles.js`) and the holiday sound synthesis (Web Audio: glockenspiel and
  jingle-bell partials, wind chimes, generated convolution reverb; no audio files, works offline).
  `audio.js`'s `playSound()` hands check/uncheck/catch/day to it when a pack is active.
- **Rapid tapping:** holiday sounds are throttled so a child mashing a ball doesn't stack dozens of
  voices.
- **Cache busting:** `holidays.js` joins `ASSETS_TO_CACHE` and the `importmap`; bump `CACHE_NAME` and
  every `?v=` (TC90).

## 5. Phases

### Phase 1: Christmas (target: this week) — status: [x] built, awaiting owner review + deploy

- [x] Family `holiday` field + transaction save (`firebase.js`), pushed through `familyMeta`.
- [x] Holiday Mode switch row in Admin › Settings › Look & Feel (family-wide note), inline error, immediate save.
- [x] `holidays.js`: pack registry (Christmas only), snow layer, holiday sounds.
- [x] Snowy Night skin for Pokémon and Princess, garland, Santa hat.
- [x] `localStorage` mirror applied before boot.
- [x] New regression test **TC153** (see §6). Full suite green. Cache bump.

### Phase 2: Festive badge frame (target: by ~Dec 20)

- Badges whose week overlaps a recorded holiday window get a snowflake frame in the Badge Case
  (and the This Week's Badge card while it's showing).
- Derived from `holiday.windows` and the badge's week dates: **no per-badge field**, and badges
  won before Phase 2 ships get their frame too. This is why Phase 1 records windows.

### Phase 3: More holidays (target: before Lunar New Year, Feb 6 2027)

- Admin picker for the pack: Lunar New Year 🧧, Halloween 🎃, Birthday 🎂.
- Each pack supplies its own sky, decoration layer, partner accessory (red envelope, witch hat,
  party hat) and sound pair per theme, plus a badge frame.

## 6. Test plan (TC153, Phase 1)

1. Admin › Settings › Look & Feel shows the Holiday Mode row, with the "whole family" note, switched off by default.
2. Turning it on calls the save hook once with `pack: 'christmas'` and sets `body[data-holiday]`;
   the snow layer exists and is `aria-hidden`.
3. A failing save flips the switch back, clears `data-holiday` and shows the inline error.
4. A cloud snapshot with `holiday.pack = 'christmas'` applies it on another device; `null` removes
   it and the snow layer.
5. The night sky token is active in both themes; the title stays white; grid cells stay white.
6. The title's first letter wears the hat only while Holiday Mode is on; the partner doesn't; no moon.
7. `playSound('check')` routes to the holiday pack for the active theme (Pokémon → sleigh bells,
   Princess → chimes) and back to the 8-bit sound when off.
8. Windows: on → off records `{ from, to }`; on again appends a new window.

## 7. Out of scope

- Per-child holiday settings (D2).
- Automatic start/stop dates (D3).
- Changing Daily Total icons, stars or the reward economy.
