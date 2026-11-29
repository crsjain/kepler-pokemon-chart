# CHECKPOINT 99

This document contains a complete, chronological record of user requests, system
configurations, version progress, and active schema definitions for the
application. **Use this block to initialize your next pair-programming session.**

---

## 1. Outstanding User Requests

- [x] **Sync nice-to-haves H6 + N2** (`d2f63fc`, PRD `prd_week_over_start_new_week.md` §11.3): after 2 failed wake-up checks during an outage, Start New Week offers "Start anyway 🔒" behind the Parent PIN; a checked save never writes back a child deleted on another device.
- [x] **"This black pop-up needs to be updated since badges can now be changed"** + **"Is there any risk to auto-grant?"** The owner picked **"the mix"** (Feature Review Panel: approved with mitigations). In Fix last week, the week's badge settles once at **Done ✅ or timer expiry**, never per tap; the dock line says what Done will do; child switch / Admin open don't settle (Admin `🏅 Give <Pokémon>` stays as fallback); synced late ticks outside Fix last week keep the PIN-gated confirm (`5c038fb`, PRD `prd_parent_edit_last_week.md` §9.1).
- [x] **"This UX needs to be fixed... the copy runs over"**: the retro badge celebration now uses the Weekly Success layout (short line → reward boxes → one follow-up line), and a 4th-win celebration shows the finished Mega cycle's 4 badges instead of empty "?" slots (`2666311`).
- [x] **"Copy breaks in this modal also need to be re-evaluated"**: reward boxes show "Name:" then the description on its own line; hyphenated words and dates never split; Mega + weekly boxes stack at every width. Applies to Weekly Success, Mega and retro badge pop-ups (`0fffb07`).
- [x] **"Check that Caterpie isn't hardcoded"**: confirmed. Every surface reads `weeklyHistory[week].badgeId` (set at archive from `activeWeeklyBadgeId`); Caterpie only appeared because the test data used badge #10. No code change.
- [x] **"Fix this modal CTA UX in mobile view"** ("Change the rewards view?" Switch now / Cancel / Start next week overflowed at ~467px): three-button confirms get `.has-third` and stack full width (primary on top) at ≤ 560px; a reward's leading emoji stays with its first word (this commit).
- [x] **Dev test data**: three emulator test children (Test Done, Test Mega, Test Ready) via a re-runnable seeder in the session's scratch folder (`brain/b136132b-…/scratch/seed_retro_badge.py`).

### Known Follow-ups / Nice-to-haves
- [ ] **Local Firestore emulator hung** at ~07:46 UTC (even plain REST reads time out; it had been running since Nov 6). Restart with Ctrl+C / `kill -INT <run_emulator.sh pid>`, then `./run_emulator.sh`, and re-run `seed_retro_badge.py`. Test Mega / Test Ready may hold a badge from the last screenshot run.
- [ ] **Kepler's Caterpie** (prod, lost week Nov 15–21): if not already given, give it from Admin › Tonight's Check-in `🏅 Give Caterpie` **before** starting the Nov 29 week. Once a new week starts, Nov 15–21 is no longer the most recent archived week and can't be given.
- [ ] The "Change the rewards view?" stacking breakpoint (560px) is a guess from one screenshot; verify on Lyra's tablet in portrait.
- [ ] Carried: everything in [Checkpoint 98 Known Follow-ups](checkpoint_98.md) except H6 and N2 (done).

---

## 2. User & Project Metadata

*   **Repository Location**: `/usr/local/google/home/crsjain/kepler-pokemon-chart`
*   **Active Branch**: `prototype/pokemon-badge-collection`
*   **Production Branch**: `main`
*   **Target Audience**: Kepler (7yo), Lyra (5yo) & Alden (under 5)
*   **Current Version**: Service Worker cache **`poke-chart-cache-v338`**. Asset tags: `style.css?v=11.87`, `app.js?v=11.87` + all 16 importmap entries `?v=11.87`, `particles.js?v=10.8`. App label still `v1.8.0 (v58)`.
*   **Admin Password**: family Parent PIN at `users/{uid}.adminPassword` (legacy fallback `"zxcv"`). Never commit backup codes.
*   **Local Server URL**: `http://localhost:8000/` (or `http://crsjain.c.googlers.com:8000/`)
*   **Git Policy**: Committed to `prototype/pokemon-badge-collection`, merged to `main`. No mid-session pushes. Stage explicit paths.
*   **Test Suite**: **137 blocks, 136 unique numbers** (`dupes:12`; gaps 40, 43, 44; max **150**; TC116 reserved; next free **151**). `node run_headless_tests.js` ~42 s, 4,047 asserts. TC118 and TC150 updated for the Done-settle flow, reward boxes and Mega slots.

---

## 3. Active V19 State Schema

Unchanged from [Checkpoint 98 §3](checkpoint_98.md). **No schema bump or migration.** `weeklyHistory[w].retroAward` and `collectedBadges[i].weekStart` remain optional fields.

---

## 4. Work Accomplished

### Badge settles at Done ✅ in Fix last week (`5c038fb`, PRD §9.1)
* **`app.js`**: `lastWeekDockText` (4 dock states), `settleLastWeekBadge`, `endLastWeekEdit({ settle })`, `clearParentGrace({ settle })` from Done ✅ and timer expiry only; the celebration replaces "Edit Window Closed"; per-tap revoke and per-tap dialog removed; the merge path refreshes the dock instead of opening the dialog while Fix last week is open.
* Review report: `brain/b136132b-…/review_panel_auto_badge.md`.

### Retro badge celebration (`2666311`)
* **`app.js`**: Weekly Success layout; `showCustomNotification(..., megaSlots)` 9th arg, because `awardPastWeekBadge` resets `megaWeeks` before celebrating.

### Reward pop-up line breaks (`0fffb07`)
* **`app.js`**: `rewardBoxLabel()` splits "Name: description" into `.reward-box-title` / `.reward-box-detail`, wraps hyphenated words in `.no-break`, adds `<wbr>` after "/", and keeps a space so `textContent` reads as one phrase (TC119).
* **`style.css`**: `.notif-rewards-container` stacks at every width; `text-wrap: balance` on reward names.

### Three-button confirm on phones (this commit)
* **`app.js`**: `showCustomConfirm` toggles `.has-third` on `.confirm-actions`.
* **`style.css`**: `@media (max-width: 560px) .confirm-actions.has-third` stacks full width, primary on top.
* **`admin.js`**: "Change the rewards view?" keeps a reward's leading emoji with its first word (nbsp).

---

## 5. Files and Code

### Created Files
* [`docs/checkpoint_99.md`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/docs/checkpoint_99.md): this checkpoint.

### Edited Files
* [`app.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/app.js): Done-settle flow, dock copy, celebration layout, Mega slots, `rewardBoxLabel`, `.has-third`.
* [`admin.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/admin.js): emoji nbsp in the rewards-view confirm.
* [`style.css`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/style.css): reward box stacking/title/detail/no-break, three-button confirm stacking.
* [`tests.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/tests.js): TC118, TC150.
* [`docs/prd_parent_edit_last_week.md`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/docs/prd_parent_edit_last_week.md) §3.2, §4.3 note, §9.1; [`README.md`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/README.md); `index.html`, `service-worker.js` (cache bumps).

---

## 6. Validation Instructions

1. **Fix last week → Done ✅**: on a child whose last week is one tick short, open Admin › ✏️ Fix <dates>, tick the missing cell. The dock turns yellow ("tap Done ✅ to give the <Pokémon> badge"); tap Done ✅. The celebration names the badge, shows the weekly reward box, and names this week's new Pokémon; Mega advances one slot.
2. **Take back**: reopen Fix last week, untick that cell (dock: "Done ✅ takes back…"), let the timer run out. One "🔒 BADGE TAKEN BACK" notice, no "Edit Window Closed".
3. **Mobile confirm**: on a phone, Admin › Settings › Rewards view, switch a child who picked rewards to "Badges only". The three buttons stack full width with "Start next week" on top.
4. **Automated Suite**: run `node run_headless_tests.js`; verify 100% pass.
