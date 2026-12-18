# CHECKPOINT 103

This document contains a complete, chronological record of user requests, system configurations, version progress, and active schema definitions for the application. **Use this block to initialize your next pair-programming session.**

---

## 1. Outstanding User Requests

- [x] **Close the finished follow-ups**: crsjain: *"1, 2, 3 follow-ups from the checkpoint can be resolved. I finished those."* (local emulator restart, Kepler's Caterpie, 560px rewards-view stacking). They were already marked done in Checkpoint 100.
- [x] **"Suggestions on how to resolve all of these"**: the ~30 items carried since Checkpoint 86 were sorted into four groups: (1) close as decided, (2) quick fixes, (3) small builds, (4) needs a decision or a real device. crsjain: *"Let's do group 1 and 2."*
- [x] **Group 1: closed as decided** (no code; recorded here so they stop carrying forward). See the "Closed by decision" list below.
- [x] **Group 2: quick fixes** (`0be33b6`): reduced motion skips the canvas bursts; `viewport-fit=cover` with safe-area body padding; phone Big Buttons Vault 50.5 → 52px; Vault debug panel restyled; kid-side inline styles swept; Admin › Start New Week opens the header pill's dialog; shared `isFlexStart()` test helper. TC155.
- [x] **Manual test plan**: crsjain asked for one. Written to the session artifact `brain/50d98dc0-…/manual_test_plan_follow_up_polish.md` (7 checks; summary in §6 below).
- [x] **Big Buttons edit-window day switch** (`ebc74c8`): crsjain: *"if I'm in the editing mode already and I click to another day, the buttons are slightly grayed out … The correct behavior is if I'm in editing mode and I click to another day, the buttons should already look active."* During an open parent edit window, a past day's pill now switches to that day unlocked instead of previewing it. TC142, PRD `prd_simplified_chart_style.md` §3.3.

### Closed by decision (group 1, 2026-12-14)
Each one is accepted as is. Don't carry them forward again.
- The offline final-check edge case (one device offline while the other starts the week). Admin `🏅 Give <Pokémon>` is the fallback.
- Wipe progress, Restore Everything and the rewards-options write overwrite unconditionally (by design).
- The offline banner pushes the page down once when it first appears (deliberate, so it never covers the header).
- Parents can excuse a missed day after the fact (✨ / 💤 in Exception Mode). Intended parent discretion.
- Ultra Necrozma is shared by both branches (owner: leave as is; a fix would need a persisted `branchId`).
- High-level partners pick up new Mega forms lazily, at their next level-up.
- The Standard grid keeps the old day-preview rules (only Big Buttons previews).
- Sparkles pause in idle mode and don't show in css rig captures; spot availability is lower on phones (tablets always find one).
- Emoji picker limits: single Chinese characters, English-only search, Emoji ≤ 14 cap, no skin-tone variants from search, dialog fit checked by screenshot.
- The `2026-11-15` goal cutoff is per date (harmless now that weeks are past it).
- A past unwon week that met its goal only through a ticked rest day reads not complete.
- Legacy past weeks with no saved reward read "No rewards this week" (no data to recover).
- Older tablet builds show rewards for a 🏅 Badges & Mega Milestones child until reloaded.
- **TC116** is no longer reserved: it shipped for PIN Phase 3 (Checkpoint 100).
- Group 2 items, now done: star shower and reduced motion; phone Vault 50.5px; `viewport-fit=cover`; `#vault-debug-panel` styling; kid-side inline styles; Admin › Start a new week opening the plain Reset confirm; `flow-start` serialization asserts.

### Known Follow-ups / Nice-to-haves
This is the complete open list. It replaces the "carried from Checkpoint N" chain.

**Verify on real devices (from this session)**
- [ ] Reduced motion on a kids' tablet (OS setting on → no star shower / burst / confetti; off → back).
- [ ] Notched iPhone, portrait and landscape: nothing under the notch or home bar; docks above the home bar.
- [ ] Phone Big Buttons Vault looks optically aligned with the day pills (52px).
- [ ] Big Buttons edit window: PIN in, tap another past day → its balls look active right away.

**Small builds (group 3, run the Feature Review Panel first)**
- [ ] Vault "Ready" logic only checks the cheapest price (5). Show the next tier (e.g. "10 ⭐ = Rare"), ideally with an icon so Lyra (pre-reader) can follow it too.
- [ ] The Mega Milestone card can stretch when the chart is taller than the left column. Apply the trainer card's top-aligned rule (UX Rule 12).
- [ ] The Goal column is tight at about 1024px wide.
- [ ] The "THIS WEEK'S BADGE" card still has the legacy earned-date fallback for weeks with no `badgeId`. Run a one-time cleanup, then delete the fallback.
- [ ] H5 (Fix last week keeps its view after a merge) has no automated test. It needs a test hook that opens Fix last week directly.
- [ ] TC133 flaked twice (CP94, CP95). Loop it to find the wall-clock or ordering dependency.

**Needs a decision or a real device (group 4)**
- [ ] `activeDay` is shared across tablets (picking a day on one moves the highlight on the other). Per-device storage would fix it but changes sync behaviour.
- [ ] R6 (unwon carried-over reward + pending rewards view) hasn't been watched on a real Sunday rollover.
- [ ] Change Week Start Day smart-consolidation edge: a won current week that folds into an earlier unclaimed micro-week isn't archived as its own entry.
- [ ] The scrollbar fix hasn't been checked on a real device. The Badges, Guide and Level-up inner lists weren't touched.
- [ ] The Feature Review Panel was never run on the Megas/forms or the CP90/CP91 Vault changes. Run it retroactively or drop the item.

**Feature backlog (owner wants these, or offered)**
- [ ] Holiday Mode Phase 2, festive badge frame (target ~Dec 20). See `prd_holiday_mode.md` §5.
- [ ] Holiday Mode Phase 3, other holidays (target before Feb 6 2027).
- [ ] Check on a real tablet that the snow falls and the flat-lay header fits.
- [ ] Offered, not decided: wake from idle on `visibilitychange` / `focus`.
- [ ] Unicorn theme Phase 1 gaps and Phase 2 companions; sparkle tap-to-burst (deferred, "purely decorative for now").
- [ ] Deferred style.css cleanup items (tracked in `plan_style_css_cleanup.md`).

**By design, noted for reference (Checkpoint 102)**
- [ ] Refund walks back one adoption at a time; the refund uses today's price; XP moved into a branch family past its branch level waits for the child's pick.

---

## 2. User & Project Metadata

*   **Repository Location**: `/usr/local/google/home/crsjain/kepler-pokemon-chart`
*   **Active Branch**: `prototype/pokemon-badge-collection`
*   **Production Branch**: `main`
*   **Target Audience**: Kepler (7yo), Lyra (5yo) & Alden (under 5)
*   **Current Version**: Service Worker cache **`poke-chart-cache-v349`**. Asset tags: `style.css?v=11.98`, `app.js?v=11.98` + all **17** importmap entries `?v=11.98`, `particles.js?v=10.9`.
*   **Admin Password**: the family Parent PIN, only at `users/{uid}.adminPassword`. Legacy fallback `"zxcv"`.
*   **Local Server URL**: `http://localhost:8000/` (or `http://crsjain.c.googlers.com:8000/`)
*   **Git Policy**: Committed to `prototype/pokemon-badge-collection`, merged to `main`. No mid-session pushes. Stage explicit paths.
*   **Test Suite**: **143 blocks, 142 unique numbers** (`dupes:12`; gaps 40, 43, 44; max **155**; next free **156**). `node run_headless_tests.js` ~40–47 s.

---

## 3. Active V20 State Schema

**Schema unchanged (V20). No migration.** No persisted fields were added. The edit-window pill tap writes the existing `state.activeDay`, exactly as a ball tap in the edit window already did.

---

## 4. Work Accomplished

### Group 2 quick fixes (`0be33b6`)
* **`particles.js`**: `prefersReducedMotion()` (checked on every call); `triggerDailyCelebration` and `triggerCelebration` return early under reduced motion or without a canvas. Exposed on `window.CelebrationEngine`.
* **`index.html`**: viewport `viewport-fit=cover`; Guide pill and the prism `<svg>` defs lose their inline styles (`.svg-defs`); Vault debug panel markup uses `.debug-section` / `.debug-btn-grid` / `.debug-btn` (`--danger` on Clear Stars); Admin button labelled `🚀 Start New Week`.
* **`style.css`**: skin `body[data-theme]` side/bottom padding `max(10px|12px, env(safe-area-inset-*))`; `#open-guide-btn` base rule (the `!important`s in its ≤600px rule removed); `.global-star-tooltip .star-tooltip-date/-streak`; the debug sidebar button rules also cover `.vault-debug-panel`, and the old Vault `h4` / `.testing-buttons` rules are gone; phones ≤520px: `body[data-theme] .simplified-day-pill { min-height: 53.5px }`, so the Vault (pills − 1.5px optical offset) is exactly 52px (measured: phone 52 / 53.5, tablet unchanged 53.9 / 55.4).
* **`vault.js`**: star tooltip uses classes instead of inline styles.
* **`app.js`**: `openResetWeekConfirm` removed; Admin calls `openStartNewWeekConfirm({ fromAdmin: true })`, which waits on the wake-up check through `holdAdminStartNewWeek()` (after 2 failed checks, "Start anyway" with **no** second PIN, then the same dialog).
* **`tests.js`**: `isFlexStart()` helper (TC143 uses it); TC130 expects the Start New Week dialog and label; **TC155** (reduced motion via `matchMedia` / `requestAnimationFrame` stubs, viewport meta, body padding, `index.html` inline-style audit allowing only the two XP bar widths, Guide pill computed style, Vault debug buttons).
* **Docs**: `README.md` Admin row label; `prd_week_over_start_new_week.md` (Admin button superseded note).

### Big Buttons edit-window day switch (`ebc74c8`)
* **`app.js`** `handleDayColumnSelect`: in Big Buttons, current week, with `isParentGraceActive()` and a `SELECTABLE_PAST` column, it clears any preview, sets `state.activeDay`, saves and calls `updateActiveColumnUI()`. Future pills still call `setBigButtonsPreview`.
* **`tests.js`** TC142 (e): a grace-window past pill → no PIN or confirm, activeDay switches, no preview flags, cards keep the candy lip, balls tappable; a future pill is still only a preview; the active pill clears it.
* **Docs**: `prd_simplified_chart_style.md` §3.3; `README.md` (day preview bullet, reduced-motion note on the star shower).

---

## 5. Files and Code

### Created Files
* [`docs/checkpoint_103.md`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/docs/checkpoint_103.md): this checkpoint.

### Edited Files
* [`app.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/app.js), [`particles.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/particles.js), [`vault.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/vault.js), [`index.html`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/index.html), [`style.css`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/style.css), [`service-worker.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/service-worker.js), [`tests.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/tests.js), [`README.md`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/README.md), [`docs/prd_week_over_start_new_week.md`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/docs/prd_week_over_start_new_week.md), [`docs/prd_simplified_chart_style.md`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/docs/prd_simplified_chart_style.md).

---

## 6. Validation Instructions

1. **Cache**: reload each tablet and phone; confirm `poke-chart-cache-v349`.
2. **Edit window (Big Buttons, past-day approval on)**: enter the PIN through a past day's ball, then tap another past day's pill. Its cards look active straight away (candy lip, full-colour balls). A future pill still shows "coming soon".
3. **Reduced motion**: turn on the OS Reduce Motion setting on a tablet. Catching a ball, finishing a day and a Weekly win show no flying stars or confetti, but dialogs and sounds still play.
4. **Phone Vault**: in Big Buttons on a phone in portrait, the Vault tile lines up with the day pills.
5. **Notched iPhone**: portrait and landscape, Safari and home-screen app. The sky fills the screen, nothing sits under the notch, and the docks sit above the home bar.
6. **Admin › 🚀 Start New Week**: greyed out with "Unlocks on …" until the week ends; afterwards it opens "Start New Training Week? 📅" (or the Mega cycle dialog).
7. **Automated Suite**: run `node run_headless_tests.js`; verify 100% pass (143 blocks).
