# CHECKPOINT 101

This document contains a complete, chronological record of user requests, system configurations, version progress, and active schema definitions for the application. **Use this block to initialize your next pair-programming session.**

---

## 1. Outstanding User Requests

- [x] **Family account management in Admin** (`14027db` docs, `a2af3bb`, `d8fceaf`, `509ad48`; built in an earlier session, deployed now): `Sign out of this device` moved into Admin › 👥 Family › Family sign-in (off the kids' picker); **Delete family account** (Parent PIN + family password + 5 s hold, backup code offered first); a collapsed `⚠️ Delete or reset data` section in 💾 Data holding Reset progress / Delete a child (pick, then one button) / Delete family. TC151, TC152. `prd_parent_pin_and_family_signin.md` §8.
- [x] **Holiday Mode, Phase 1 (Christmas)**: crsjain: *"Give me an option in the parent admin panel to turn on a holiday mode … a holiday-themed background and holiday sounds when the pokeballs are clicked."* PRD `docs/prd_holiday_mode.md` (`95cc451`); build `89409ce` → `ac7dcf1` → `2d22cac` → `8b804e5`. Owner decisions, all 2026-12-06/07:
  - Background **Option A "Snowy Night"** (navy sky for Pokémon, deep purple for Princess), falling snow behind the panels, snowbank.
  - **One switch for the whole family**, **no auto-off date** (parent turns it off).
  - Sounds per theme: **Pokémon → Sleigh Bells & Glockenspiel**, **Princess → Starlight Wind Chimes** (*"The 8-bit audio doesn't sound very good. It's okay if we break the theme"*). A day-finishing check plays a longer flourish.
  - Switch lives in **Admin › Settings › Look & Feel** with the note *"👥 Applies to the whole family, on every device."* (*"Put the toggle in Settings > Look & Feel and have a note that it applies to the entire family."*; first built as its own card in 👥 Family).
  - **Santa hat on the first letter of the child's name** in the title, not on the partner.
  - **Moon removed** (*"a little distracting"*).
  - The string of Christmas lights *"look[ed] rather cheap"* → replaced by the **flat-lay header, option A** (gingerbread, sugar/star cookies, candy canes, glass baubles, striped gifts, pine sprigs, peppermints, star confetti in the top corners; *"Let's do A, since there will already be animation from the falling snow"*). It starts at the very top of the page (no gap for the emulator banner).
- [x] **Snow "not falling"** on the owner's cloudtop: diagnosed, not a bug. Cloudtop Chrome reports `prefers-reduced-motion: reduce` (owner confirmed `true`), so flakes rest in place by design; idle mode (screensaver timer, default 10 min) does the same. Preview motion with DevTools › Rendering › Emulate `prefers-reduced-motion: no-preference`.

### Known Follow-ups / Nice-to-haves

- [ ] **Holiday Mode Phase 2 — festive badge frame** (owner wants it; target ~Dec 20): badges whose week overlaps a recorded `users/{uid}.holiday.windows` entry get a snowflake frame in the Badge Case. Derived from the windows, so no per-badge field and badges won before Phase 2 ships still get it. See PRD §5.
- [ ] **Holiday Mode Phase 3 — other holidays** (owner wants it; target before Lunar New Year, Feb 6 2027): Admin picker; Lunar New Year 🧧, Halloween 🎃, Birthday 🎂 packs, each with sky, decorations, accessory, sounds and a badge frame. The pack registry `HOLIDAY_PACKS` in `holidays.js` is ready for it.
- [ ] **Offered, not decided:** wake from idle mode when the chart comes back on screen (`visibilitychange`/`focus`), so switching back to the tab restarts the snow without a tap. It's a one-line change, but it also affects the screensaver.
- [ ] **Offered, owner advised against:** gentle snowfall even under reduced motion.
- [ ] **Check on a real tablet** that the snow falls (tablets normally don't report reduced motion) and the flat-lay sits well around the title at the tablet's width.
- [ ] Carried: everything from [Checkpoint 98](checkpoint_98.md) except H6 and N2 (accepted edge cases, by-design overwrites, and H5's missing automated test).

---

## 2. User & Project Metadata

*   **Repository Location**: `/usr/local/google/home/crsjain/kepler-pokemon-chart`
*   **Active Branch**: `prototype/pokemon-badge-collection`
*   **Production Branch**: `main`
*   **Target Audience**: Kepler (7yo), Lyra (5yo) & Alden (under 5)
*   **Current Version**: Service Worker cache **`poke-chart-cache-v346`**. Asset tags: `style.css?v=11.95`, `app.js?v=11.95` + all **17** importmap entries `?v=11.95` (new: `holidays.js`), `particles.js?v=10.8`.
*   **Admin Password**: the family Parent PIN, only at `users/{uid}.adminPassword`. Legacy fallback `"zxcv"`.
*   **Local Server URL**: `http://localhost:8000/` (or `http://crsjain.c.googlers.com:8000/`)
*   **Git Policy**: Committed to `prototype/pokemon-badge-collection`, merged to `main`. No mid-session pushes. Stage explicit paths.
*   **Audio**: Holiday sounds are Web Audio synthesis in `holidays.js` (glockenspiel/jingle-bell partials, wind chimes, generated convolution reverb, 70 ms rapid-tap guard). Regular 8-bit sounds in `audio.js` are unchanged and play when Holiday Mode is off. New sound types `dayComplete` / `catchDayComplete` fall back to `check` / `catch`.
*   **Test Suite**: **141 blocks, 140 unique numbers** (`dupes:12`; gaps 40, 43, 44; max **153**; next free **154**). `node run_headless_tests.js` ~42–52 s.

---

## 3. Active V20 State Schema

**Schema unchanged (V20). No migration.** Holiday Mode is family-level, not per-child state:

```javascript
// Family doc users/{uid} (next to adminPassword)
holiday: {
  pack: 'christmas' | null,                     // active pack, null = off
  windows: [{ pack: 'christmas', from: 'YYYY-MM-DD', to: 'YYYY-MM-DD' | null }]  // on/off history (Phase 2 badge frame)
}
// Device mirror: localStorage 'kpc_holiday_pack' (applied before the cloud snapshot)
```

---

## 4. Work Accomplished

### Holiday Mode (`95cc451`, `89409ce`, `ac7dcf1`, `2d22cac`, `8b804e5`)
* **`holidays.js`** (new module): `HOLIDAY_PACKS`; `normalizeHoliday`, `buildHolidayToggle` (pure; opens/closes windows); `applyHoliday` (sets `body[data-holiday]`, localStorage mirror, builds/removes `.holiday-layer`); `initHolidayFromCache`; flat-lay SVG symbols (`DECOR_DEFS`, ids `#h-*`) with `LEFT_CORNER` / `RIGHT_CORNER` / gutter arrays in a 1000-wide stage; 70 snowflakes with a `--y` resting spot; `getHolidaySoundSet`, `playHolidaySound(type, ctx)`.
* **`audio.js`**: `playSound` hands off to `playHolidaySound` first.
* **`app.js`**: sends `dayComplete` / `catchDayComplete` when a check finishes the day; `familyMeta.holiday` → `setFamilyHoliday`; `saveFamilyHoliday` callback with a test seam; `initHolidayFromCache()` at module load; test helpers.
* **`firebase.js`**: `familyMeta.holiday` in the profiles snapshot; `saveFamilyHolidayToCloud(turnOn, today)` (transaction).
* **`admin.js`**: `setFamilyHoliday`, `#admin-holiday-toggle` binding (optimistic, reverts with an inline error on a failed save, "Saved ✓").
* **`index.html`**: `#admin-holiday-row` at the end of Settings › Look & Feel with `#admin-holiday-scope`; `holidays.js` in the importmap.
* **`style.css`**: new `@section skin-holiday` (night sky tokens, title white, holiday layer at `z-index: -1` behind panels, flakes, flat-lay sizing `min(44vw, 640px)`, gutters ≥1100px, `.h-inner` hidden <768px, per-theme colours via classes and inherited custom properties, snowbank, Santa hat on `.game-header .title .trainer-name-label::before`); admin `.adm-family-note`. Section index updated.
* **`tests.js`**: **TC153** (pure helpers, switch location and note, save once, layer/flakes/flat-lay, sky + white title + white cells, hat on the name not the partner, no moon, per-theme bauble colours and sound sets, failed-save revert, remote on/off).
* **Docs**: `docs/prd_holiday_mode.md` (new); `_agents/AGENTS.md` (PRD row, `skin-holiday` section); `README.md` (Holiday Mode bullet; family sign-out/delete, stale "Sign Out Family" PIN mentions removed).

### Gotchas learned
* Page CSS can't style shapes inside `<use>`-instanced `<symbol>`s in Chrome; use inherited custom properties (`style="fill: var(--h-ribbon)"`). Gradient stops and pattern rects in plain `<defs>` can take classes.
* `body.idle-mode *` kills every animation, and headless screenshots go idle (remove the class before capturing).
* SVG with `preserveAspectRatio="none"` stretches circles into ovals on wide screens.

---

## 5. Files and Code

### Created Files
* [`holidays.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/holidays.js): Holiday Mode packs, layer, flat-lay, sounds.
* [`docs/prd_holiday_mode.md`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/docs/prd_holiday_mode.md): PRD, phases 1–3.
* [`docs/checkpoint_101.md`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/docs/checkpoint_101.md): this checkpoint.

### Edited Files
* [`app.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/app.js), [`admin.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/admin.js), [`audio.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/audio.js), [`firebase.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/firebase.js), [`index.html`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/index.html), [`style.css`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/style.css), [`service-worker.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/service-worker.js), [`tests.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/tests.js), [`README.md`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/README.md), [`_agents/AGENTS.md`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/_agents/AGENTS.md).

---

## 6. Validation Instructions

1. **Cache**: hard-refresh `https://crsjain.github.io/kepler-pokemon-chart/` and confirm `poke-chart-cache-v346`.
2. **Switch**: Admin › 🗓️ Settings › Look & Feel › 🎄 Holiday Mode (with the "whole family" note). Turn it on: the night sky, flat-lay corners, snowbank, falling snow and the Santa hat on the name's first letter appear. Open another child's tablet: it's on there too.
3. **Sounds**: tick a Poké Ball on Kepler's chart (sleigh bells + glockenspiel), a heart on Lyra's (wind chimes); finish a day to hear the longer flourish.
4. **Snow**: on a tablet it falls; on a device with reduced motion (or after 10 min idle) it rests in place.
5. **Off**: turn the switch off; everything returns to normal on every device.
6. **Automated Suite**: run `node run_headless_tests.js`; verify 100% pass (141 blocks).
