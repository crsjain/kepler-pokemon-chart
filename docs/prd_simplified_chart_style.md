# PRD: Simplified "Today Focus" Chart Style (`Big Buttons` for Younger Children)

**Document**: `docs/prd_simplified_chart_style.md`
**Version**: 1.1.0 (§10 "Show milestones & rewards" switch for under-5s, 2026-11-04)
**Status**: Implemented & deployed (Checkpoints 81–83+; **TC89C**, **TC128**, **TC129**).
**Authors**: crsjain & Jetski
**Target Systems**: `state.js`, `app.js`, `admin.js`, `index.html`, `style.css`, `tests.js`. **No schema version bump** (stays V19; V20 remains reserved for `prd_parent_pin_and_family_signin.md` §7 Phase 3).
**Companion docs**: [`prd_unicorn_princess_theme.md`](prd_unicorn_princess_theme.md) (independent per-child `theme` setting), [`prd_admin_panel_redesign.md`](prd_admin_panel_redesign.md) (D8 & §11 Q5 `#admin-chart-style-placeholder`), [`prd_parent_past_day_approval.md`](prd_parent_past_day_approval.md) (`lockPastDays` + grace dock), [`prd_parent_edit_last_week.md`](prd_parent_edit_last_week.md) (`Fix last week`), [`prd_column_state_machine.md`](prd_column_state_machine.md), [`_agents/rules/ux-guidelines.md`](../_agents/rules/ux-guidelines.md).

---

## 1. Problem & User Context

The standard 9-column × N-row Weekly Training Grid (`TASK`, `SUN`–`SAT`, `GOAL`, plus `Daily Total`) is built for a 7-year-old (Kepler) managing 5 daily activities across a full week.

For a younger child like Lyra (5yo) who only has **1–3 activities**:
1. **2D Matrix Scan Friction**: Cross-referencing a row header with a column header across 9 columns is cognitively heavy for a 5-year-old early reader.
2. **Sparse Visual Weight**: With only 1–3 tasks, the 9-column table looks half-empty, and the 36px checkboxes feel small relative to the available screen space.
3. **Placeholder Waiting to Ship**: Checkpoint 62 added a greyed-out **🧸 Chart Style** control (`#admin-chart-style-placeholder` in `Admin › ✅ Activities`) offering `Big Buttons` vs. `Standard`, deferred until its dedicated PRD and Review Panel were completed.

---

## 2. Goals & Non-Goals

### Goals
- **Activate `#admin-chart-style-placeholder` (`state.chartStyle`)**: Promote the inert segmented control into a live per-child setting (`'standard'` default vs. `'big-buttons'`), placed in **Admin › 🗓️ Settings › Look & Feel** below `🎨 Chart theme` (§3.1).
- **Orthogonal to Theme**: Keep `state.chartStyle` completely independent of `state.theme` (`'pokemon' | 'unicorn'`) so any child can mix-and-match either theme with either chart style.
- **"Today Focus" Simplified Layout (Floating Stadium Pills)**:
  1. **Unified Header & Borderless 7-Day Star Ribbon (`#simplified-day-strip`)**: Shows the active day title (`⚡ Today — Sunday` in Pokémon, `✨ Today — Sunday` in Unicorn), a soft borderless 7-day ribbon (`SUN`–`SAT`) with clean Daily Total status icons (`🌟`, `☆`, `❌`, `💤`, `➖`), and a `52px` **Vault** tile (`#open-vault-simplified-btn`: deep-blue gem in Pokémon, pink Jewel Box in Unicorn) at the end of the ribbon.
  2. **Floating Stadium Pill Task Cards (`#simplified-cards-list`)**: Displays the active day's tasks as borderless, elevated stadium pills (`border-radius: 999px`, candy-lip shadow, zero heavy black outlines) with a `52px` circular emoji badge on the left, bold activity name in the center, and a tactile `56px` **Catch Pokéball / Royal Heart** on the right (§3.6). **No task-specific weekly counters (`4 of 5 days` or goal dots)** — younger children simply focus on finishing today's tasks to earn each day's star toward their weekly badge.
- **Day Switching & Parent PIN Gate**: Tapping a day pill on the 7-Day Star Strip switches the active day for the big cards below, honoring `state.lockPastDays` (Parent PIN required for past days when enabled) and `"Switch Day? 📅"`.
- **Automatic Full-Week Grid for Parent Modes**: Entering **Parent Exception Mode** (`#exceptions-btn`) or **Fix Last Week** (`#admin-fix-last-week-btn`) automatically displays the full 7-day table so parents can manage multi-day exceptions and fixes without friction.
- **Keep Core Reward Loops Active**: Companion leveling & evolving (`.trainer-card`), Daily Stars & Star Vault streak, and Weekly Badge + 4-week Mega Milestone reward remain 100% active.

### Non-Goals
- **Kindness Quests**: Not rolled out; ignored per owner decision.
- **Altering Reward or XP Math**: Completing tasks in `Big Buttons` mode awards the exact same XP, stars, streaks, and badges as `Standard` mode.

---

## 3. User Experience & Visual Design System

### 3.1 Activating `#admin-chart-style-placeholder` (`Admin › 🗓️ Settings › Look & Feel`)
> **Moved 2026-10-30 (owner):** the control now sits in **Settings › Look & Feel**, as a `🧸 Chart style` row below `🎨 Chart theme` (same `.adm-card`, shared `Saved ✓`), because both settings control the child's look. Activities no longer has it. The ID, radios and auto-save behaviour are unchanged. TC93 §9 and TC128 were updated.

Originally, in [`index.html`](../index.html) inside `#admin-pane-tasks`:
- Keep the container ID `#admin-chart-style-placeholder` so existing section-home queries in **TC93** remain 100% compatible.
- Remove `.admin-coming-soon`, `aria-disabled="true"`, the `Coming soon` badge (`.coming-soon-tag`), and `disabled` attributes on the two radio inputs (`input[name="admin-chart-style"][value="big-buttons"]` and `value="standard"`).
- Replace `.coming-soon-tag` with an inline `<span class="adm-saved-status" data-admin-saved-status role="status" aria-live="polite"></span>` so toggling between **Big Buttons (`Today Focus`)** and **Standard (`Full Week`)** auto-saves immediately and flashes `Saved ✓` (`flashAdminSaved`), without dirtying the task-list draft save bar (`#admin-activities-savebar`).
- Update the subtext labels to be inclusive of 5-year-olds:
  - `Big Buttons` — subtext: `Today focus`
  - `Standard` — subtext: `Full week grid`

### 3.2 "Today Focus" Layout (`#simplified-today-view` — Floating Stadium Pills)
When `state.chartStyle === 'big-buttons'` and neither Exception Mode nor Fix Last Week is active:

```
┌────────────────────────────────────────────────────────────────────────┐
│  ◀ Prev                     Oct 25 - Oct 31                    Next ▶  │
├────────────────────────────────────────────────────────────────────────┤
│  ⚡ Sunday's Quests                                (⭐ Vault) (📖 Guide)│
│  ╭──────────────────────────────────────────────────────────────────╮  │
│  │  SUN      MON      TUE      WED      THU      FRI      SAT      │  │
│  │  🌟       ☆        ☆        ☆        ☆        ☆        ☆       │  │
│  ╰──────────────────────────────────────────────────────────────────╯  │
│                                                                        │
│  ╭──────────────────────────────────────────────────────────────────╮  │
│  │ ( 🎹 )  Piano Practice                             ( ⭐ Done! )  │  │
│  │         Play all pieces 3x!                                      │  │
│  ╰──────────────────────────────────────────────────────────────────╯  │
│  ╭──────────────────────────────────────────────────────────────────╮  │
│  │ ( 📚 )  Reading Time                               ( Complete )  │  │
│  │         15min reading out loud                                   │  │
│  ╰──────────────────────────────────────────────────────────────────╯  │
└────────────────────────────────────────────────────────────────────────┘
```

#### A. Unified Header & Borderless 7-Day Star Ribbon (`#simplified-day-strip`)
- **Top Header Row (`.simplified-day-banner`)**:
  - Left: Active day title (`#simplified-day-title`, e.g., `⚡ Today — Sunday` / `⚡ Wednesday's Quests` in Pokémon, or `✨ Today — Sunday` / `✨ Wednesday's Quests` in Unicorn) with zero fractional completion count next to it (`0 of 4 done` omitted so younger children aren't distracted by numbers).
  - Right: *(empty)*. The `⭐ Vault` / `📖 Guide` header chips were removed (owner decision 2026-10-26, Vault/Guide UX studio Option B).
- **Vault Tile (`#open-vault-simplified-btn.simplified-vault-tile`)**: Sits at the end of the star ribbon inside `.simplified-week-row` (outside the `role="tablist"` strip so tab semantics stay clean). Updated 2026-10-29/30 (`prd_unicorn_princess_theme.md` §10.7 & §3.6 below): renders as a **deep-blue gem tile** (`#1d4ed8` → `#1e3a8a`, navy lip) in the Pokémon theme and a **pink Jewel Box tile** (`#db2777` → `#7e22ce`, plum lip) in the Unicorn theme, with the label `"Vault"`, compact `52px` minimum height, and **no star count**.
- **No partner sprite in the banner** (owner decision 2026-10-26): the partner is already shown on the trainer card, so a banner copy is redundant.
- **Guide**: No Guide button in the Big Buttons view (owner decision 2026-10-26). Instead, each card's hover tooltip (`title`) shows that activity's Task Guide instructions (`task.instructions`).
- **Borderless 7-Day Star Ribbon (`#simplified-day-strip`)**:
  - Sits inside a single soft tinted track (`border-radius: 18px`) with **zero heavy black borders**.
  - Renders 7 interactive day pills (`.simplified-day-pill[data-day="0..6"]`) driven by the **exact same 8-state column state machine** (`getWeekColumnStates(state, currentViewingWeekStartDate)`) and `data-column-state` attributes (UX Rule 13):
    - **Active Day Pill (`active_today`, `active_past`, `active_future`)**: Elevated golden gradient pill (`#fde047` → `#fbbf24`, `#ffcb05` fallback) with **Dark Charcoal text (`#1e293b`, ≥ 9.8:1 AAA contrast)** and soft warm glow.
    - **Selectable Day Pill (`selectable_today`, `selectable_past`)**: Translucent white card (`rgba(255, 255, 255, 0.88)`) with deep navy/berry text and `cursor: pointer`.
    - **Future Locked / Historical / Superseded Pill**: Soft muted or diagonal hatched, `cursor: not-allowed` (or `cursor: pointer` on `historical` to inspect past days).
  - Each pill displays:
    - Top row: 3-letter day name (`SUN`–`SAT`).
    - Bottom row: Clean Daily Total icon (`EARNED_STAR_HTML` `🌟`, `GHOST_STAR_HTML` `☆`, `❌`, `REST_DAY_HTML` `💤`, or `➖`) — **zero fractional numbers** (UX Rule 15), with full count string in `title` for parents.

#### B. Floating Stadium Pill Task Cards (`#simplified-cards-list`)
- Renders one `.simplified-task-card` per active task in the viewed week (`isTaskActiveInWeek(task, currentViewingWeekStartDate)`), displaying the state for the **currently active day column** (`activeColIndex`, or `viewingHistoricalDayIndex` when viewing an archived week):
  - **Borderless Stadium Pill Geometry**: Fully rounded stadium card (`border-radius: 999px`, `border: none`, soft ambient shadow `0 8px 24px -4px rgba(15, 23, 42, 0.08)`), eliminating the nested black comic-book boxes.
  - **No Task-Specific Weekly Counters**: Per owner UX review (2026-10-25), task cards do **not** display per-task weekly counters (`4 of 5 days` or `.simplified-goal-dots`). Younger children focus purely on completing the day's tasks to earn each day's star/crown in the 7-day strip toward the weekly badge.
  1. **Task Identity (Left)**:
     - The emoji is the pre-reader's main cue: a `62px` white circle (`.simplified-card-emoji`, `2.15rem` emoji, `54px` at ≤ 520px) with a `3px` Pokémon type-colour ring assigned by activity order (`data-ring="0..5"`: Electric, Water, Grass, Fire, Psychic, Flying).
     - Bold task name (`1.18rem`, `Fredoka One`). **No subtitle line** (owner decision 2026-10-26, UX review #2): `task.concept` is not shown in this view; the card `title` shows the Task Guide instructions (`task.instructions`) on hover for parents.
  2. **Catch Pokéball (Right, `64px`, `58px` at ≤ 520px, whole card still clickable)**:
     - Wraps `<input type="checkbox" data-day="..." data-task="..." aria-label="<task>: <state>">` inside `<label class="pokeball-checkbox simplified-jumbo-checkbox">`, followed by `<span class="pokeball simplified-catch-ball">`. This means it uses the **same UX Rule 14 state matrix** as the grid. The state words (`Catch` / `Caught!` / `Bonus` / `Bonus caught! +10 XP` / `Rest day` / `Not on the plan`) live in a `.simplified-action-pill.sr-only` span and the `aria-label`:
       - **Normal Unchecked / Caught**: grey top → Pokémon red top + yellow centre. A caught card turns a warm earned-star tile (`#fef3c7`, charcoal text; replaces the low-contrast emerald/white "Done!") Nothing persistent is added to caught cards (no star sticker, owner decision 2026-10-26).
       - **Catch moment**: a fresh catch (`lastJustCheckedKey` → `.just-caught`) wobbles 3× over 0.9s and plays a matching `playSound('catch')` wobble-wobble-click (`audio.js`). Then a yellow sparkle pops and a **star shower** bursts from the ball. It is the same canvas burst as the grid's day-complete celebration (`CelebrationEngine.triggerDailyCelebration(day, x, y)`, day-coloured stars), fired 0.9s after the tap and skipped if the task was unticked meanwhile. Under `prefers-reduced-motion` only the pop plays.
       - **Bonus Unchecked / Caught**: dashed sky-blue ✨ ring → Great Ball with the `+XP` badge, plus a `"✨ Bonus +10 XP"` chip on the card.
       - **Rest Day (`💤`)**: Card carries `.is-rest` muted styling and a `"💤 Rest Pass"` chip; a floating 💤 replaces the ball and the checkbox is disabled.
       - **Not on the Plan (`.out-of-range-cell`)**: Card carries `.is-out-of-range`; a muted dash replaces the ball, with the parent tooltip (`offPlanTooltip`).
  3. **Star ribbon legibility**: day labels use `#475569` (≈ 6.8:1) instead of the faint inherited slate; the active pill keeps `#1e293b`.

### 3.3 Day Switching, Day Preview & Past-Day PIN Lock
- **Day preview (owner, 2026-11-15; TC142).** In the current week, tapping a `.simplified-day-pill[data-day]` only changes which day the cards show. There's no PIN and no "Switch Day?", and nothing is saved or synced: `bigButtonsPreviewCol` in app.js is runtime-only, and `state.activeDay` doesn't change. The PIN is needed only to *edit* a past day.
  - **Past day:** cards follow the B3 past-week recipe (white, no candy lip, balls at 45%) via `.chart-container.is-preview-day[data-preview="past"]`. The 🔒 badge shows only when a ball tap would ask for the PIN (`.preview-needs-pin` = `requiresParentApproval`). A ball tap uses the normal `handleCheckboxChange` path. With the lock on it asks for the PIN, and the PIN **only unlocks** that day: it becomes the active day, shown unlocked, and the parent taps the ball again to catch it (owner 2026-11-15; the Standard grid still ticks straight after the PIN). With the lock off it asks "Switch Day?", then switches and ticks.
  - **Future day:** title `⚡ Thursday — coming soon!` (`dayTitleEmoji` per theme). Balls are disabled with an aria-label of "Coming soon". There is never a padlock and never a PIN (the debug Future Edits switch keeps its old behaviour).
  - **Yellow follows the day the cards show** (owner, 2026-11-15). The previewed pill takes the active-day yellow (`--sk-now-bg` / `--sk-now-lip`, `#1e293b` label), and today's pill goes plain white while previewing, the same as after the PIN switches days. Looking vs. editing is told by the cards (🔒 + faded balls), and where today is by `⚡ Back to Today (Day)`. History: a grey `#94a3b8` ring was too easy to miss; a purple/blue accent fill (option B) created two competing highlights. Options are in conv 5059c04e `preview_day_marker_options.html`. One tap on today's pill returns. Tapping the active pill also returns. `⚡ Back to Today (Day)` also shows during a preview and ends it (owner 2026-11-15). In Big Buttons it's `#simplified-back-to-today-btn`, right-aligned in the day title row ("⚡ Today" below 520px; negative block margins keep the 26px row from growing), and `#back-to-today-btn` under the dates stays hidden. The full grid (Standard, Exception Mode, Fix last week) keeps the one under the dates. `updateBackToTodayButton()` drives both buttons and is called from `updateActiveColumnUI` and `renderSimplifiedView`.
  - **Back to the active day automatically:** after 60 s without a tap in the Big Buttons view (1.5 s in test mode); when the tablet wakes (`visibilitychange`); on profile switch, week navigation, entering Exception Mode / Fix last week, ending the grace window, and as soon as the previewed day becomes the active day.
  - **During a parent grace window**, a ball tap on a previewed day switches and ticks without "Switch Day?", because Big Buttons shows only one day at a time.
  - **During a parent grace window, a past day's pill switches to that day** (owner 2026-12-17; TC142). The PIN is already in, so the pill sets `state.activeDay` and the cards show unlocked and active straight away, with their candy lip and full-colour balls. Before, it opened a preview, so the cards looked faded (no lip, balls at 45%) until the first ball tap switched the day. Future days stay a "coming soon" preview in the grace window.
  - **When the grace window ends** (timer or Lock Now), `state.activeDay` goes back to today, but the screen keeps showing the day being edited as a locked preview (padlocks back on, the 60 s auto-return applies). The timer notice reads "This day is locked again." (owner 2026-11-15). Back to Today still exits to today, and the Standard grid still returns to today.
- Other pill taps delegate to the same header-click handler used by `.day-header[data-day]`:
  - **Today (`SELECTABLE_TODAY`)**: Switches `state.activeDay` immediately with zero modal.
  - **Past Day (`SELECTABLE_PAST`)**: *Standard grid only since 2026-11-15.* If `requiresParentApproval(col.dateStr)` is true (`state.lockPastDays`), prompts for the **Parent PIN** (`withParentApproval`) and then switches straight to that day; otherwise prompts `"Switch Day? 📅"`.
  - **Viewing a Past Day**: The `#back-to-today-btn` (`⚡ Back to Today`) pill appears in `.week-navigation-container` as usual so child or parent can jump back to Today in one tap.
  - **Week over (2026-11-03):** once the week has ended but the grid hasn't been reset, and no day is active, no day pill is focused. The title reads "Last week is done!", the cards area shows one "Pick a day to look back, or start your new week 🚀" card (`.simplified-week-over-card`, no lip), and `🚀 Start New Week` sits under the week dates. Back to Today never shows when today isn't in the grid. See [`prd_week_over_start_new_week.md`](prd_week_over_start_new_week.md) §4.5.
  - **Viewing an Archived Historical Week (`◀ Prev`)**: All cards render in read-only `historical` state (`disabled`), and clicking any day pill on the 7-day strip previews that day's cards in the archived week (`viewingHistoricalDayIndex`).

### 3.4 Automatic Full-Week Grid in Parent Edit Modes
- **Done ✅ lands on today (owner, 2026-11-15; TC142).** In Big Buttons, a day picked while setting exceptions is only the parent's working view. Leaving Exception Mode sets `state.activeDay` back to today (when today is in the week) and clears any preview, so the hearts are ready to tap. The Standard grid keeps the picked day.
- When the parent enters **Exception Mode** (`.layout-container.exception-mode`) or **Fix Last Week** (`.layout-container.last-week-edit`):
  - CSS automatically hides `#simplified-today-view` and reveals `.grid-scroll-wrapper` (the full 7-day table).
  - The parent sees all 7 days × all tasks at once to cycle `🔴 ➔ ✨ ➔ 💤` or fix last week's ticks.
  - When the parent taps **Done ✅** (or the timer expires), the view automatically returns to `#simplified-today-view`.

---

### 3.5 Past Weeks Are Read-Only (`.is-past-week`, owner pick "B3", 2026-10-30)
Problem: after ◀ Prev, the Big Buttons view looked identical to the current week (candy-lipped cards, today-yellow focused pill), so a 5-year-old couldn't tell past days can't be changed.

- `renderSimplifiedView()` toggles `.is-past-week` on `.chart-container` when `currentViewingWeekStartDate < state.weekStartDate`.
- It looks like the Standard grid's past weeks: cards stay solid white and readable, with no candy lip or hover lift. Only the ball / heart fades to 45%, with a small slate padlock badge (SVG). Caught balls keep their red top.
- The focused day pill gets a grey ring instead of today-yellow (Rule 13). Rest 💤 and off-plan cards keep their stripes and get no padlock.
- Owner decisions: chose B3 over the "Memory Book" option and over the blue-washed "Locked Glass" option. **No "Back to Today" banner.** The design review (round 1 + 2 screenshots) lives in conversation `2aa9b995-140c-49bf-8838-721f541b2a85` (`past_week_ux_review.md`).
- Tests: **TC129**.

### 3.6 Compact Rhythm: Same Height as the Standard Grid (owner, 2026-10-30)
The Big Buttons panel used to be 55–150px taller than the left column. That stretched the trainer and Mega cards and left empty space inside them. With a tighter rhythm, the panel matches the Standard grid's height (the left column's natural height, 537px at 1366px landscape) for 4 activities exactly, and for 5 within 2px:
- Catch ball 64 → **56px** (TC128 still asserts ≥ 56).
- Emoji 62 → 52px.
- Day pills and Vault tile 62 → **52px**.
- Card gaps 12 → 8px.
- Tray padding 16 → 10–14px.

Cards flex between **64px and 84px**, so short lists fill the tray with roomy cards. Lists of 6 or more simply grow the panel, as before. All tap targets stay ≥ 52px, well above the 44px minimum.

## 4. Rules & Economy Invariants

1. **Single Source of Truth (`state.grid` & `state.excused`)**: `Big Buttons` mode reads and writes the exact same `state.grid["YYYY-MM-DD-taskId"]` keys as `Standard` mode.
2. **Zero Economy Divergence**: Ticking a task in `Big Buttons` mode executes the same `handleCheckboxChange` flow: reward-selected guard, `+5 XP` / `+10 XP` bonus / `+15 XP` daily bonus, floating XP text anchored over the clicked jumbo checkbox, Star Vault `earnedDates` sync, Weekly Badge award/retraction, and Mega Milestone progression.
3. **Preserved Across Reset Progress**: `'chartStyle'` is included in `WIPE_PRESERVED_KEYS` (`state.js`) so "Reset This Child's Progress" keeps the child's chart style.

---

## 5. Engineering Design

- **State & Diagnostics (`state.js`)**:
  - Add `chartStyle: 'standard'` to `state` and `getDefaultStateTemplate()`.
  - Add `'chartStyle'` to `WIPE_PRESERVED_KEYS`.
  - In `runStateDiagnostics()`, validate:
    ```js
    if (!['standard', 'big-buttons'].includes(state.chartStyle)) {
      state.chartStyle = 'standard';
      issues.push("Missing or invalid chartStyle.");
      fixed.push("Set chartStyle to default 'standard'.");
    }
    ```
  - **No migration entry in `migrations.js`**: schema remains **V19**.
- **DOM & Rendering Architecture (`index.html`, `app.js`, `style.css`)**:
  - Inside `.chart-container` in `index.html`, place `<div id="simplified-today-view" class="simplified-today-view hidden"></div>` right above `.grid-scroll-wrapper`.
  - **Occam's Razor Dual-DOM Strategy**: Keep `.grid-scroll-wrapper` rendered in the DOM at all times, and toggle visibility via `.chart-container[data-chart-style="big-buttons"]` in `style.css`:
    - When `data-chart-style="big-buttons"` and `.layout-container` is **not** `.exception-mode` or `.last-week-edit`: `.grid-scroll-wrapper` is `display: none` and `#simplified-today-view` is `display: flex`.
    - When `.layout-container` has `.exception-mode` or `.last-week-edit`: `.grid-scroll-wrapper` is `display: block` and `#simplified-today-view` is `display: none`.
  - Why this eliminates 90% of risk:
    - `domCache.checkboxes`, `domCache.dayTotals`, and `domCache.taskTotals` are never null.
    - Ticking a checkbox in `#simplified-cards-list` syncs the corresponding `domCache.checkboxes[key]` and runs `handleCheckboxChange` (anchoring `createXpFloat` to the visible clicked element via a lightweight `floatAnchorEl` parameter or `e.target`).
    - `renderSimplifiedView()` is called at the end of `renderGridTable()`, `updateActiveColumnUI()`, and `renderProgress()` so the 7-day star strip and big task cards stay 100% in sync with every state change.

---

## 6. Automated Regression Test Plan — TC89C Update & TC128

1. **Update TC89 Part C (`tests.js:2436`)**:
   - Update TC89C to reflect that `#admin-chart-style-placeholder` is now an active control (both radios enabled, default `'standard'`, no `.coming-soon-tag`, zero inline styles).
2. **Add Test Case 128: Simplified "Today Focus" Chart Style (`Big Buttons`)**:
   - **Admin Toggle & Persistence**: In Admin › Activities, select `input[name="admin-chart-style"][value="big-buttons"]`. Assert `state.chartStyle === 'big-buttons'`, `.chart-container.dataset.chartStyle === 'big-buttons'`, `#simplified-today-view` is visible (`getComputedStyle().display !== 'none'`), and `.grid-scroll-wrapper` is hidden.
   - **7-Day Star Strip & Floating Stadium Pill Task Cards**: Assert `#simplified-day-strip` renders 7 `.simplified-day-pill` items with clean status icons (no fractional text, UX Rule 15) and `#simplified-cards-list` renders one borderless `.simplified-task-card` stadium pill per active task (`border-radius >= 900px`) with a `.simplified-action-pill` CTA (`>= 56px` touch zone) and **zero task-specific weekly goal counters/dots** (`.simplified-goal-dots` absent).
   - **Task Completion & Economy Parity**: Select Weekly & Mega rewards, tick all active tasks for Today via `.simplified-task-card input[type="checkbox"]`, and assert:
     - `state.grid["YYYY-MM-DD-taskId"] === true`
     - Partner XP increases by `tasks.length * 5 + 15` (Daily Bonus)
     - Today's `.simplified-day-pill` updates from `☆` (`.future-star`) to `🌟` (`.unlocked`)
     - Card action pill updates from `Complete` to `⭐ Done!`.
   - **Day Strip Navigation & Past-Day PIN Lock**:
     - Enable `state.lockPastDays = true` and clear parent grace. Click a past day pill on `#simplified-day-strip` → assert no `#password-modal` (day preview, TC142). Then click a ball on that day → assert `#password-modal` opens (`Parent PIN 🔑`).
     - Unlock with PIN → assert `state.activeDay` switches to that past day and `#simplified-cards-list` renders that day's task states.
   - **Parent Exception Mode & Fix Last Week Auto-Grid Fallback**:
     - Call `startExceptionMode()` → assert `.grid-scroll-wrapper` becomes visible (`display !== 'none'`) and `#simplified-today-view` hides so the parent can edit the full 7-day grid.
     - Click `#exceptions-done-btn` → assert `#simplified-today-view` returns automatically.
   - **Wipe Preservation & Zero Inline Styles**:
     - Assert `#simplified-today-view` has zero `[style]` attributes (UX Rule 8).
     - Run `buildWipedChildState(state)` and assert `wiped.chartStyle === 'big-buttons'`.

---

## 7. Owner Decisions

| # | Question | Decision |
| :--- | :--- | :--- |
| **Q1** | Should Theme and Chart Style be independent per-child settings? | **Yes, two independent settings** (2026-10-25) and two separate PRDs (`docs/prd_unicorn_princess_theme.md` and `docs/prd_simplified_chart_style.md`). |
| **Q2** | How should Simplified View present tasks for a 5yo with 1–3 activities? | **"Today Focus" view** (2026-10-25): big, tactile task cards for the active day + a simple 7-day star strip at the top. |
| **Q3** | Which reward loops stay active in Simplified View? | **Companion leveling & evolving, Daily Stars & Star Vault streak, and Weekly Badge & 4-week Mega Milestone** (2026-10-25). (Kindness Quests ignored as unshipped.) |
| **Q4** | How should day switching, weekly goal progress, and parent full-week editing work? | **Tap a day in the 7-day star strip to switch days** (respecting the Past-Day PIN lock; since 2026-11-15 a tap only previews the day, and the PIN is asked when a past-day ball is tapped — §3.3), **omit task-specific weekly counters (`4 of 5 days` / goal dots) on the Floating Stadium Pill cards** so younger children focus purely on finishing today's tasks and earning all 7 daily stars/crowns for the week, and **automatically show the full 7-day grid during Parent Exception Mode or "Fix Last Week"** (2026-10-25). |

---

## 8. 🏛️ 5-Stage Feature Review Panel Synthesis

### 🚦 Final Executive Verdict: **APPROVED WITH MITIGATIONS** (All mitigations folded into §§3–6)

#### Stage 1: 🧸 Child Development & Play Psychologist
- **Cognitive & Scan Friction**: Collapsing the 9-column matrix into a vertical stack of 1–3 big task cards for "Today" cuts visual scan time for a 5-year-old to `< 1.5 seconds`.
- **Emotional Safety & Motivation**: Replacing fractional text (`3 / 5`) on the big cards with visual progress tokens (`💖 💖 💖 🤍 🤍` or `🔴 🔴 🔴 ⚪ ⚪`) lets a pre-reader count how many more days she needs by sight.
- **Verdict**: **PASS**

#### Stage 2: 🎮 Game Economy & Habit Loop Designer
- **Chore Priority Integrity**: Big cards elevate the daily chores into the unmistakable hero element of the screen.
- **Currency & Progression Balance**: 100% shared state and XP/Star/Badge math with Standard view; zero inflation or divergence when toggling styles.
- **Verdict**: **PASS**

#### Stage 3: 🏡 Family Operations / "Weary Parent"
- **Bedtime & Screentime Impact**: Fast, big-target tapping (`56px × 56px`) eliminates accidental mis-taps on adjacent columns by a 5-year-old's fingers.
- **Parent Burden & Overrides**: Automatically revealing the 7-day table during **Exception Mode** and **Fix Last Week** means parents never have to switch `Chart Style` back to `Standard` just to mark a week's rest days or fix last week.
- **Mitigation Added**: Include compact `⭐ Vault` and `📖 Guide` buttons directly in the top strip of `#simplified-today-view` so hiding `.weekly-grid` never hides access to the Star Vault or Task Guide.
- **Verdict**: **PASS**

#### Stage 4: 🎨 Senior Staff UX Designer
- **UX Guidelines Compliance**:
  - *Rule 8 (Zero Inline Styles)*: All layout and card styles live in `style.css`; zero `style="..."` attributes in `#simplified-today-view`.
  - *Rule 13B (Contrast Invariant)*: Active day pill on the 7-day strip uses Dark Charcoal text (`#1e293b`) on yellow/gold (`≥ 9.8:1 AAA`).
  - *Rule 15 (Daily Total Child Readability)*: The 7-day star strip renders only clean status icons (`🌟`, `☆`, `❌`, `💤`, `➖`) with counts in `title`.
  - *Rule 18 (Landscape Split-View Stability)*: `.chart-container` maintains stable height across desktop/tablet landscape and mobile portrait viewports.
- **Verdict**: **PASS**

#### Stage 5: 🛠️ Senior Staff Engineer & Chaos Architect
- **Tech Debt & Complexity Audit**:
  - Zero schema version bump (stays V19 via `runStateDiagnostics`, keeping V20 reserved).
  - Keeping `.grid-scroll-wrapper` in the DOM (hidden via CSS when `#simplified-today-view` is active) preserves every `domCache` reference and avoids touching any existing table-mutation code path.
  - Keeping ID `#admin-chart-style-placeholder` on the activated control preserves **TC93**'s section-home assertions while updating **TC89C** and adding **TC128**.
- **Gaps & Edge Cases Caught**:
  - **XP Float Positioning**: `createXpFloat` uses `cb.getBoundingClientRect()`. When a task is ticked from a `.simplified-task-card`, `handleCheckboxChange` must anchor `createXpFloat` to the visible card's checkbox (not the hidden table's checkbox, whose rect would be `0,0`).
  - **Historical Week Day Preview**: When viewing an archived past week (`isPastWeek`), `state.activeDay` is not active in that week's `colStates`; `#simplified-today-view` defaults to previewing day index `0` (or the clicked pill's `viewingHistoricalDayIndex`, reset on week change) in read-only `historical` state.
- **Verdict**: **PASS**

---

## 9. Rollout Checklist

- [x] Brainstorm & lock owner decisions Q1–Q4 (2026-10-25)
- [x] Draft PRD & run 5-Stage Feature Review Panel (2026-10-25)
- [x] Implement Simplified Chart Style (`state.js`, `index.html`, `admin.js`, `app.js`, `style.css`) (2026-10-25)
- [x] Update **TC89C** and add **TC128** in `tests.js`; verify 100% green `node run_headless_tests.js` (2026-10-25)
- [x] Bump `CACHE_NAME` in `service-worker.js` and `?v=` in `index.html` (TC90) (2026-10-25)

---

## 10. "Show milestones & rewards" switch (children under 5)

**Status**: Approved by the owner 2026-11-01. Built 2026-11-04 (**TC134**).
**For**: any child under 5 (first user: Alden). Parent-facing copy never names a child.

### 10.1 Problem
A 4-week Mega horizon and two dropdowns of written rewards mean nothing to a pre-reader. Today a child can't even tick a card until both rewards are picked ("⚠️ Choose your Weekly Reward and Mega Reward first"), and that pop-up is unreadable for them. Daily stars, the partner and the weekly badge already make a complete loop.

### 10.2 Owner decisions (2026-11-01)
| # | Decision |
| :--- | :--- |
| D1 | A **switch** under Big Buttons, *not* a third chart style. It describes exactly what it does, it doesn't touch the six `chartStyle === 'big-buttons'` checks or the diagnostics whitelist, and a tablet on an older build keeps the unknown field instead of resetting the child to Standard. |
| D2 | **No reward at all** when the switch is off: no pickers, no reward box in the win pop-up, no `claimedRewardsHistory` entries. |
| D3 | **Mega keeps counting in the background** (`megaWeeks`, `weeklyHistory`, badges in `collectedBadges`), so the Standard grid later shows real progress. |
| D4 | The motivational quote is hidden too. |
| D5 | Generic for any child under 5. |

### 10.3 Behaviour
- **Field**: `state.hideMilestones` (optional boolean; absent = shown). No schema bump, no migration, no diagnostics change. Kept by `WIPE_PRESERVED_KEYS`.
- **Single rule**: `milestonesHidden(s) = s.chartStyle === 'big-buttons' && s.hideMilestones === true` (state.js). Standard always shows milestones, whatever the field says.
- **Main screen**: `renderState` sets `body[data-milestones="hidden|shown"]`. CSS hides `.mega-milestone-card`, `#weekly-reward-container`, `#mega-reward-container` and `.motivational-quote`, with no inline styles. In the landscape split view the chart spans only the trainer row (the trainer and badge cards stretch to the chart's height, keeping the columns level). The footer's divider line is dropped, because only the toolbar is left in the bottom panel.
- **Tick gate**: skipped while milestones are hidden.
- **Week won**: "🎉 WEEKLY SUCCESS! 🎉" with the badge art and the normal (non-Mega) confetti and sound, "completed all training goals this week!", and no reward boxes. On the 4th week it is still the weekly pop-up. No claims are recorded.
- **Start New Week dialog**: never the "Start New Mega Cycle? 👑" variant. A won week reads "Start a New Week"; an unwon week says the badge (not "badge and reward") carries over.
- **Admin › Settings › Look & Feel**: a switch row `#admin-milestones-row` right under Chart style, shown only while Big Buttons is selected (hidden, never greyed out, under Standard). Label "🏆 Show milestones & rewards", help text "For children under 6: turn off to hide Mega Milestone progress and reward choices. Progress still counts in the background." Auto-saves with "Saved ✓" like its neighbours.
- **Turning it back on, or moving to Standard**: the pickers come back empty, so the child picks rewards before the first tick (normal flow). Mega slots show the badges earned meanwhile. Past weeks show empty reward pickers; this is expected.

### 10.4 Panel synthesis (2026-11-01): APPROVED WITH MITIGATIONS
- **Child Development**: PASS. The badge and its celebration are the prize, which fits under-5s. There's no "missing" placeholder on the child's screen.
- **Game Economy**: PASS. No XP or star change. Never write placeholder claims ("A cool reward") when no reward was set.
- **Weary Parent**: PASS. Two taps, once; nothing to pick each week; one switch when the child grows up.
- **UX**: PASS with mitigations. Show the switch only under Big Buttons. Re-check the 16px panel rhythm and column heights without the Mega card (landscape and portrait, both themes).
- **Staff Engineer**: PASS. One helper drives CSS, the tick gate, the win pop-up and the copy, so they can't drift.

### 10.5 Tests: TC134 (+ TC128 untouched)
1. Big Buttons + `hideMilestones: true` + empty rewards: the four elements have computed `display: none`; `body[data-milestones="hidden"]`.
2. A tick sticks, with no "ATTENTION, TRAINER" pop-up, and XP goes up.
3. A win at `megaWeeks = 3`: WEEKLY SUCCESS, no `.reward-box`, no new claims; after the reset `megaWeeks === 0` and the badge is collected.
4. Standard (field still true): everything is visible again and the tick gate is back.
5. Admin: the row is visible only under Big Buttons, and the switch writes `state.hideMilestones`.

### 10.6 Rollout
- [x] Owner decisions D1–D5 (2026-11-01)
- [x] PRD §10 written (2026-11-04)
- [x] Build + TC134, cache bump, full suite green (2026-11-04)
- [ ] Owner VQA, then deploy via `pokemon-session-wrapup`; set Alden to Big Buttons and switch milestones off.

### 10.7 Rewards view: three choices (owner, 2026-11-23)

**Status**: Approved by the owner 2026-11-23. Replaces the §10 switch with one dropdown.
**For**: Lyra (5) and Alden (under 5) both use **⭐ Badges only** (owner, 2026-11-23): Lyra keeps badges but finds picking written rewards each week a hurdle because she doesn't read quickly yet, and she doesn't need the Mega Milestone card or the 4th-week Mega celebration. **🏅 Badges & Mega Milestones** stays available for a child who wants the 4-week streak without physical rewards. Option names renamed by the owner 2026-11-23.

#### Owner decisions
| # | Decision |
| :--- | :--- |
| R1 | **One dropdown, three choices**, in the same Look & Feel row (`#admin-milestones-row`), under Big Buttons only. Two switches were rejected: four combinations, one of them meaningless. |
| R2 | **🏆 Badges, Mega Milestones & Physical Rewards** (default; includes Mega Milestones) — unchanged. |
| R3 | **🏅 Badges & Mega Milestones** (badges and Mega Milestones) — the weekly badge, the Mega Milestone card and the 4th-week Mega celebration stay; the reward pickers, the "choose your rewards first" tick gate, the reward boxes, reward claims and the motivational quote go. There is **no physical reward**: a parent who wants one switches rewards back on. |
| R4 | **⭐ Badges only** — exactly the §10 view (no Mega card, no rewards, no quote; the weekly badge pop-up stays). |
| R5 | **Nothing the child was promised disappears silently.** Changing to a no-rewards view while this week has a reward picked asks the parent: **Start next week** (recommended; the picked reward stays until the week ends) or **Switch now** (the child stops seeing the picked reward and it isn't recorded when the week is won), or Cancel. |
| R6 | When a pending change starts at the next week, a reward carried over from an **unwon** week is dropped (it wasn't earned; the unearned badge still carries over). |
| R7 | **Past weeks never show a blank picker for a no-rewards week.** After rewards come back on, such a week shows one calm line in place of the two pickers, and its badges and Mega slots show normally. |

#### Behaviour
- **Field**: `state.rewardsView` = `'badges'` \| `'simple'`; absent = full. Legacy `hideMilestones: true` reads as `'simple'`, so Alden needs no migration. Writes mirror `hideMilestones` (true only for `'simple'`) so a tablet on an older build keeps his view. `rewardsView` is in `WIPE_PRESERVED_KEYS`. No schema bump.
- **Helpers** (`state.js`): `getRewardsView(s)` (the setting), `rewardsHidden(s)` (Big Buttons and not full), `milestonesHidden(s)` (Big Buttons and `'simple'`; unchanged meaning). Standard always shows everything.
- **Main screen**: `body[data-rewards]` hides `#weekly-reward-container`, `#mega-reward-container` and `.motivational-quote`; `body[data-milestones]` hides `.mega-milestone-card` (and keeps its landscape layout rule).
- **Win**: no claims and no reward boxes while rewards are hidden. Badges & milestones keeps "Week N" copy and the Mega celebration on week 4; Badges only keeps the §10 weekly pop-up.
- **Start New Week dialog**: an unwon week says the badge carries over, never "badge and reward", while rewards are hidden.
- **Pending change**: `state.pendingRewardsView` (`'full'` \| `'badges'` \| `'simple'`) applies when the week is archived (every archive path), after the archive records the old view. The dropdown shows the chosen value with a status line "Starts <weekday, date>. <Child> keeps this week's reward until then. Choose "<current view>" to cancel." Picking the current view again cancels it. It applies on every path that ends a week: Start New Week (won, unwon-and-ended, pending week-start change) and changing the week start day mid-week. A manual same-week reset doesn't end the week, so the change stays pending.
- **Archive**: `weeklyHistory[week].rewardsView` is written when the week ended with rewards hidden.
- **Past weeks with rewards shown** (full view only; in 🏅 / ⭐ a past week shows no reward area and no note, owner 2026-11-25): if the entry's `rewardsView` hides rewards, or the week has neither reward saved, the footer gets `data-past-rewards="none"` and `#past-week-rewards-note` reads "🏅 Badges & Mega Milestones week: no rewards", "⭐ Badges-only week: no rewards", or (no record) "No rewards this week".

#### Panel delta review (2026-11-23): APPROVED WITH MITIGATIONS
- **Weary Parent**: the confirm shows only when a reward is picked; "Start next week" is the primary button and Admin focuses Cancel; the backdrop means Cancel. Mitigation folded in: the status line says how to cancel a pending change.
- **UX**: option labels kept short (≤ 22 characters) for the 236px Admin select; the past-week line is a class, no inline styles (Rule 8).
- **Staff Engineer**: pending applies on every archive path; Fix last week edits never rewrite `rewardsView`; an older tablet shows rewards for a Badges child until it updates (transient).

#### Tests: TC146 (+ TC134 updated for the dropdown)
1. Admin dropdown: three options, Big Buttons only; Badges only sets `rewardsView: 'simple'` and `hideMilestones: true`; legacy `hideMilestones: true` reads as simple.
2. Badges & milestones: Mega card visible, pickers and quote hidden, no tick gate, week-4 win shows the Mega pop-up with no reward boxes and no claims.
3. Reward picked + switch: the confirm appears; Start next week keeps the reward and sets the pending view; archiving applies it and clears a carried-over reward; Switch now clears the picks at once.
4. Past week archived in Badges & milestones, rewards back on: pickers hidden, the note shows.

#### Rollout
- [x] Owner decisions R1–R7 (2026-11-23)
- [x] Build + TC146 (TC134 updated), cache v320 / assets 11.69, full suite green (2026-11-23)
- [ ] Owner VQA; set Lyra to ⭐ Badges only (start next week if she has a reward picked)
