# AGENTS.md — Kepler's Pokémon Training Chart

Instructions for AI coding agents working in this repo. Read this before touching
any file.

**What this is:** a gamified weekly chore/behavior chart for two kids (Kepler, 7;
Lyra, 5), themed as Pokémon training. Plain ES6 modules, no bundler, no framework,
no npm build. It is served as static files and installs as a PWA.

**Repo root:** `/usr/local/google/home/crsjain/kepler-pokemon-chart`
Verify with `pwd` before editing. Working branch: `prototype/pokemon-badge-collection`.

---

## 0. Session start protocol

Run this **only** when the user asks to start, initialize, or resume a session.
Skip it for one-off questions and follow-up turns.

Work through it autonomously. **Self-heal** anything in the first list without
asking. **Stop and ask** only for a hard gate.

### Self-heal — fix these silently, then report in one line each

1. **Location.** Confirm the working directory is
   `/usr/local/google/home/crsjain/kepler-pokemon-chart`. If a command lands
   elsewhere, use absolute paths rather than guessing.
2. **Load-check against this manifest.** These should be in your context
   automatically. For each one that is *not*, read it with `view_file` now.
   Discovery can fail silently, so never assume — check, then fall back.

   | Expected | Fallback if absent |
   | :--- | :--- |
   | `_agents/AGENTS.md` (this file) | read it |
   | `_agents/rules/ux-guidelines.md` | read it in full before any UI work |
   | `_agents/skills/feature-review-panel/SKILL.md` | note the path; read on demand |

3. **Branch.** Run `git branch --show-current`. If it is not
   `prototype/pokemon-badge-collection` **and** `git status --porcelain` is
   empty, switch with `git checkout prototype/pokemon-badge-collection` and say
   so. If the tree is dirty, that is a hard gate.
4. **Checkpoint.** `ls docs/checkpoint_*.md | sort -V | tail -1`. Parse the
   number as an integer. If it is below 55 the sort misfired — re-derive by
   extracting integers and taking the max. Read the winner with `view_file`.
5. **Local server.** The headless suite does *not* start one.
   `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8000/index.html`
   If that is not `200`, start `python3 -m http.server 8000` in the background
   before testing.
6. **Test numbering audit.** `grep` is blocked as a shell command here, so use:
   ```bash
   node -e "const m=[...require('fs').readFileSync('tests.js','utf8').matchAll(/Running Test Case (\d+)/g)].map(x=>+x[1]);const s=[...m].sort((a,b)=>a-b);const d=[...new Set(s.filter((v,i)=>s[i+1]===v))];console.log('blocks:'+m.length,'unique:'+new Set(m).size,'dupes:'+(d.join(',')||'none'))"
   ```
   `dupes:12` is expected. Any other duplicate is a defect — report it, don't fix
   it unasked.
7. **Test suite.** `node run_headless_tests.js`. Expect 100% green in ~35 s.
8. **Commit identity.** `git config --get user.email` must return
   `crsjain@gmail.com` (this repo pushes to public GitHub — see §7). If it
   returns the corp address or nothing, the `.git/config` override was lost to a
   re-clone; restore it with the two `git config --local` commands in §7 and say
   so. Never set it globally.

### Hard gates — stop and ask

- The checkpoint number is still below 55 after re-deriving.
- The working tree has changes you did not make (report them; never stash,
  revert, or commit them on your own).
- The branch is wrong *and* the tree is dirty.
- The test suite fails, hangs, or trips a watchdog. Report the failing test; do not
  start fixing unless asked.
- Any manifest file above is missing from disk entirely.

### Then report

- 📌 Branch, checkpoint number loaded, tree clean or dirty
- 🧪 Test result (pass count + wall-clock)
- 🔧 Anything you self-healed (or "nothing")
- 📑 Top 2–3 items from the checkpoint's **Known Follow-ups** (say "none listed"
  rather than inferring)
- 🚀 Suggested first task

---

## 1. Start every session from the latest checkpoint

`docs/` holds numbered checkpoints that are the real project memory — far more
current than this file or the README.

```bash
ls docs/checkpoint_*.md | sort -V | tail -1
```

> [!IMPORTANT]
> Use **numeric** sort (`sort -V`). Lexical sort (`ls | tail -1`) wrongly returns
> `checkpoint_9.md`. If the number you load is below 55, the sort misfired — stop
> and ask.

Read it with `view_file`, then report the checkpoint number you loaded. Each
checkpoint carries: outstanding requests, **Known Follow-ups**, the active state
schema version, the current cache/asset versions, and validation steps.

Older context also lives in `.gemini/handoffs/` (two session handoff docs,
including the Sept 2026 "do not refactor" assessment).

### Reference documents

Checkpoints tell you *what changed last*. These tell you *why a subsystem works
the way it does*. Read the relevant one before modifying its area — they encode
decisions that are expensive to rediscover.

| Doc (`docs/`) | Covers |
| :--- | :--- |
| `prd_star_vault.md` | Star Vault & streak economy (yellow→silver→blue→prism tiers) |
| `prd_badge_collection.md` | Weekly Gym Badge collection and the badge case |
| `prd_historical_weeks.md` | Adaptive week scheduling, modal design system, grid state spec (v3.0) |
| `plan_historical_weeks.md` | Implementation plan for dynamic week boundaries & archiving (v2.1) |
| `prd_column_state_machine.md` | The 8-state column state machine & visual hierarchy |
| `plan_header_refactoring.md` | Refactoring plan behind that state machine |
| `prd_rest_day_passes_and_bonus_tasks.md` | Rest passes 💤, bonus tasks ✨, Great Ball, icon states |
| `prd_parent_past_day_approval.md` | Parent approval + timed grace window for past-day edits |
| `prd_parent_edit_last_week.md` | "Fix last week": parent edits the most recent archived week (stars/XP update, badges frozen); reserves TC118 |
| `prd_parent_pin_and_family_signin.md` | Family-wide Parent PIN (doc-level source of truth, keypad, legacy mode) and Family sign-in reset/change; §7 phased retirement of per-child PIN copies (status + earliest start dates) |
| `prd_legendary_evolutions.md` | Mega and branching evolutions (Eevee, Onix→Steelix) |
| `prd_alternating_activity_pairs.md` | Alternating activity pairs & dynamic schedule swapping |
| `prd_kindness_quests.md` | Kindness Quests & partner berry feeding |
| `prd_admin_panel_redesign.md` | Parent admin shell and the v2.0 UX revamp (§11: admin design system, 5-tab IA, draft/save bar + unsaved guard, hold-to-confirm, owner decisions Q1–Q14) |
| `prd_unicorn_princess_theme.md` | Per-child Unicorn & Princess Sparkle theme (`state.theme`: shared Pokémon Center B & Pastel Castle U1 token skin, Heart & Royal Crown checkboxes, princess/magic copy reskin, modal theme alignment); TC127 |
| `prd_simplified_chart_style.md` | Per-child Simplified "Today Focus" Chart Style (`state.chartStyle`: 7-day star strip + Vault tile + big tactile stadium task cards, auto full-week grid in Exception/Fix Last Week modes); TC89C, TC128, TC129 |
| `prd_week_over_start_new_week.md` | "Week over" state: `🚀 Start New Week` moves from the footer to under the week dates, Back to Today only when today is in the grid, Big Buttons week-over card, overnight `activeDay` rollover. Implemented 2026-11-03; TC131 |
| `prd_mega_milestone_past_weeks.md` | Mega Milestone card rebuilt per past week from `weeklyHistory` (slot index = archived `megaWeeks`), Change Week Start Day won-week fix, Jul 27 badge data fix; reserves TC132, TC133 |
| `prd_holiday_mode.md` | Family-wide Holiday Mode / seasonal packs (Christmas Snowy Night sky, snow layer, Santa hat, per-theme holiday sounds, `users/{uid}.holiday` windows for the Phase 2 badge frame, Phase 3 other holidays); reserves TC153 |
| `refactoring_assessment_2026_09_12.md` | Why the codebase is deliberately *not* being refactored |
| `plan_style_css_cleanup.md` | No-visual-change style.css cleanup (light path P0–P3, owner decisions D1–D4, deferred items, the screenshot gate) |

Manual/verification guides: `test_plan_pokemon_shop_evolutions.md`,
`test_plan_rest_day_passes_and_bonus_tasks.md`,
`test_plan_unearned_badge_and_reward_carryover.md`,
`test_plan_badge_retraction_and_fix_last_week.md`,
`test_plan_modal_theme_alignment.md`,
`test_plan_show_milestones_switch.md`,
`test_plan_rewards_view.md`,
`manual_test_guide_adaptive_weeks.md`.

UX rules live separately in `_agents/rules/ux-guidelines.md` (see §6.3).


---

## 2. Do not blind-read the large files

This repo has a few files big enough to blow a context window. Always grep or
read line ranges; never dump them whole.

| File | Lines (≈, Sept 2026) | Notes |
| :--- | ---: | :--- |
| `tests.js` | 7,600 | The entire regression suite. **Never read whole.** |
| `style.css` | 10,800 (Nov 2026) | All styling. Jump by `@section` (below), then grep by class name. |
| `app.js` | 4,600 | Main controller. Grep by function name. |
| `pokemon_data.js` | 1,100 | Static Pokédex tables. |
| `index.html` | 900 | Single page, all modal markup inline. |
| `firebase-debug.log` | ~15 MB | **Never read.** Gitignored emulator noise. |
| `firestore-debug.log` | ~3 MB | **Never read.** Gitignored emulator noise. |

**Navigating `style.css`:** the file opens with a section index. Each area starts with
`/* @section <name>: … */`, so search `@section <name>` and read from there to the next marker.
The sections are, in file order:

| Group | Sections |
| :--- | :--- |
| Main screen | `tokens`, `header-cards`, `grid`, `pokeball`, `daily-total`, `layout-modals`, `dialogs-legacy`, `column-states` |
| Admin shell, Vault, Badge Case | `admin-shell`, `weekly-success`, `vault`, `badge-case` |
| Exception Mode and cell states | `exception-mode`, `cells-rest-bonus` (most `!important`s), `guide` |
| Login, rewards, Shop | `login-profiles`, `rewards-editor`, `shop`, `showcase` |
| Docks, boot, Admin, Big Buttons | `grace-dock`, `boot`, `admin`, `big-buttons` |
| Skin layer (always last) | `skin-unicorn-checkbox`, `skin`, `skin-modals`, `skin-holiday` |

The last two (`skin`, `skin-modals`) are the **skin layer**. `body[data-theme]` is always set, so
they override the base sections above for both themes. Change a kid-screen look there, not in the
base rule. Section names are stable; line numbers aren't, so don't record them. Plan and history:
`docs/plan_style_css_cleanup.md`.

---

## 3. Architecture

Native ES6 modules loaded directly by the browser. `index.html` pulls in exactly
two scripts: `particles.js` (classic) and `app.js` (`type="module"`), which imports
everything else.

```mermaid
graph TD
    IDX["index.html<br/>(all markup + modals)"] --> APP["app.js<br/>controller, render, modals"]
    IDX --> PART["particles.js<br/>canvas celebrations"]
    APP --> STATE["state.js<br/>state object, save/load, XP consts"]
    APP --> ADMIN["admin.js — parent panel"]
    APP --> RADMIN["rewards_admin.js — reward editor"]
    APP --> VAULT["vault.js — Star Vault"]
    APP --> SHOP["shop.js — Partner Shop"]
    APP --> BADGES["badges.js — badge case"]
    APP --> GUIDE["guide.js — task guide"]
    APP --> AUDIO["audio.js — 8-bit WebAudio"]
    APP --> SPARK["sparkles.js — princess background sparkles"]
    STATE --> MIG["migrations.js<br/>schema upgrades + reward defaults"]
    STATE --> DATES["date_utils.js<br/>week math, local dates"]
    STATE --> DATA["pokemon_data.js<br/>Pokédex, evolutions, costs"]
    APP --> FB["firebase.js<br/>auth + Firestore sync"]
```

Key entry points:

- [`app.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/app.js) —
  bootstraps the app, renders the weekly grid, owns the column state machine and
  all modal helpers. Exports [`showCustomConfirm`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/app.js#L1065)
  and [`showCustomNotification`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/app.js#L1137)
  (11 exports total — treat that list as the module's public surface).
  Event wiring lives in `setupEventListeners()`, a short ordered list of private
  `bind*Events()` helpers; **their call order is load-bearing** (click-outside
  and `stopImmediatePropagation` handlers), so don't reorder them.
- [`state.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/state.js) —
  the single `state` object, `saveState` / `loadState`, `runStateDiagnostics`, and
  the XP constants (`XP_PER_TASK` 5, `XP_DAILY_BONUS` 15, `XP_BONUS_TASK` 10,
  `XP_LEVEL_THRESHOLD` 100). `ADMIN_PASSWORD` (`"zxcv"`) is only the legacy fallback: the Parent PIN's source of truth is the doc-level `users/{uid}.adminPassword`, read via `getParentPasscode()` in admin.js (see `prd_parent_pin_and_family_signin.md`).
- [`migrations.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/migrations.js) —
  versioned schema migrations. Current schema is **V20** (removes the per-child
  `adminPassword` copy, `prd_parent_pin_and_family_signin.md` §7; V19 added the
  starter Pikachu `minStageId` floor); the full shape is printed in the latest checkpoint. Any
  new persisted field needs a migration here. `LATEST_SCHEMA_VERSION` is derived
  from the last migration — never hardcode the version elsewhere (diagnostics
  once pinned it to 18 and silently downgraded every V19 state). Tests compare
  against `__test_helpers__.LATEST_SCHEMA_VERSION`, never a literal.
- [`date_utils.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/date_utils.js) —
  all week-boundary math. Grid keys are `"YYYY-MM-DD-task"`; never build date
  strings by hand, use `formatLocalDate`.
- [`firebase.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/firebase.js) —
  imports the Firebase SDK from `gstatic.com` CDN at runtime (no npm dependency).

Persistence is localStorage first, with optional Firestore sync. There is **no
package.json and no build step** — what you edit is what ships.

---

## 4. Running it

**Static server** (required for both manual testing and the headless suite):

```bash
python3 -m http.server 8000
```

Then http://crsjain.c.googlers.com:8000/ (or `localhost:8000`). Admin password `zxcv`.

**Firebase emulator** (only needed for auth/Firestore work):

```bash
./run_emulator.sh    # firebase emulators:start with crash-safe autosave (see below)
```

Ports: auth `9099`, firestore `8080`, emulator UI `4000`. There is also a Jetski
sidecar at `.agents/sidecars/firebase_emulator/` that runs this automatically.

Emulator data persistence (since 2026-10-15) — nobody needs to remember a clean
shutdown:

- Live data lives in the **gitignored** `.emulator_autosave/` (`snap-<timestamp>`
  folders + a `latest` symlink; newest 10 kept). `run_emulator.sh` autosaves every
  10 min (`EMULATOR_AUTOSAVE_SECS`) and turns SIGINT/SIGTERM/SIGHUP into a clean
  shutdown that exports a final snapshot. Worst case after a hard kill/reboot:
  ~10 minutes lost.
- On start it imports the newest snapshot, falling back to the committed seed in
  `emulator_data/`. **Never write the seed automatically** — this repo is public,
  and a dirty `emulator_data/` breaks the session-start clean-tree gate. If an old
  `--export-on-exit` ever rewrites it, restore with `git checkout -- emulator_data`.
- Gotcha: the Firebase CLI checks `--import` with `lstat()`, so a symlink path
  silently starts the emulator **empty** ("Could not find import/export metadata
  file"). The script resolves `latest` before passing it.
- The emulator binds to `127.0.0.1`, so the UI on `:4000` is not reachable via
  `crsjain.c.googlers.com`. Use `ssh -L 4000:localhost:4000 -L 9099:localhost:9099`
  or read password-reset links from
  `curl http://127.0.0.1:9099/emulator/v1/projects/demo-pokemon-chart/oobCodes`.

**Useful URL flags:** `?runTests=true` (loads `tests.js` and runs the suite),
`?headless=true` (skips service-worker registration), `?exposeState=true` (puts
state helpers on `window`), `?runMigrationTest=true`.

---

## 5. Testing — run it after every change

```bash
node run_headless_tests.js                # full suite: the gate before reporting done
node run_headless_tests.js 128            # one test case (~6 s), for iterating
node run_headless_tests.js 120-125,128    # ranges and lists (same as --only=...)
node run_headless_tests.js --verbose      # every passing assert, app log and network request
```

The full suite takes ~35 s (measured 2026-10-31, 116 blocks). Real render work is
~23 s of that, deliberate `sleep()` padding ~9 s, and Chrome cold start plus page
load ~5 s. Must be **100% green** before you report done. While you iterate, run
just the test you're touching. A filtered run always includes the setup prefix
(Test Cases 1–10, TC11, TC12), and it ends by reminding you to run the full suite.

Output is quiet by default, about 125 lines: one `▶` line per test case, warnings
and errors, an assert count, and `✅ Passed in Ns · slowest: …` (the five slowest
tests, so creeping slowness is visible). On failure the harness names the failing
test case and dumps the last 40 browser console lines.

> [!WARNING]
> `run_headless_tests.js` does **not** start a web server. It launches headless
> Chrome and navigates to `http://127.0.0.1:8000/index.html?runTests=true&headless=true`.
> If `python3 -m http.server 8000` is not already running, the suite fails with a
> navigation error and a screenshot, not a useful test failure.

How it works: CDP over `localhost:9223` (so only one run at a time per machine), sprite requests to
`raw.githubusercontent.com` are intercepted and stubbed with a 1×1 GIF, and the
harness watches the browser console for `All regression tests passed successfully!`
(exit 0) versus `Test Suite Failed` / `Assert Failed` / any uncaught exception
(exit 1). Watchdogs measure **progress**, not total time: 30 s to reach the first
test case, then 20 s between consecutive test cases, plus a 180 s hard cap. The old
single 60 s cap failed healthy runs once the cloudtop got busy.

**Adding a test case:** wrap it in a bare block opened with
`if (__shouldRun('N')) {` (that's what makes `node run_headless_tests.js N` work),
and don't declare a top-level `const`/`let` that a later test reads. The
selection helper and its rules are documented above `__shouldRun` in `tests.js`.

Other harnesses: `node run_migration_test.js`, `node run_verify_all.js`,
`node run_cleanup_all.js`.

**CSS refactors with no visual change:** `node tools/css_rig/capture.js <tag>` before and after,
then `node tools/css_rig/compare.js <before> <after>` (screenshots + computed styles of ~720
screens across themes, chart styles, states, modals, Admin and 5 viewports, plus a Safari-safety
lint). Screenshots go to `~/.cache/kpc-css-rig/`, never the repo. See `tools/css_rig/README.md`.

### Test numbering discipline

Test numbers must stay unique. Use the node audit in §0 step 6 — `grep` is
blocked as a shell command in this environment, so the old
`grep -oE … | uniq -d` pipeline will not run.

Counts drift as tests are added, so don't hardcode them — run the audit.
The durable invariant is that
`12` is the **only** expected duplicate (`Test Case 12` / `12 part 2` — one
migration feature split into two phases). Anything else printed by that command is
a bug. Numbers **40, 43, 44** are deliberate historical gaps — do not backfill them;
older checkpoints may still reference the deleted tests. New tests take the next
number above the current max.

> [!IMPORTANT]
> Before renumbering or renaming a test, grep `docs/` and let the existing
> documentation decide which test keeps the original number. In the Checkpoint 55
> audit the doc-pinned test was the *second* occurrence in the file — the naive
> "rename the later duplicate" rule would have broken a reference in
> `plan_historical_weeks.md`.

---

## 6. Non-negotiable invariants

### 6.1 Cache busting on every JS/CSS edit

Both of these, every time, or the kids' tablets serve stale code from the service
worker:

1. Bump `CACHE_NAME` in [`service-worker.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/service-worker.js#L1)
   (`poke-chart-cache-vNNN`).
2. Bump the `?v=` query string in `index.html` (`style.css?v=`, `particles.js?v=`,
   and `app.js?v=` **plus** all entries in `<script type="importmap">` whenever
   any ES module changes — TC90 enforces that every ES module in `ASSETS_TO_CACHE`
   is mapped in the `importmap` with the exact same `?v=` version as `app.js`).

Versions change every session, so this file deliberately does **not** record
them — hardcoded values here went stale within days. Read the live values first:

```bash
node -e "const f=require('fs');console.log(f.readFileSync('service-worker.js','utf8').match(/poke-chart-cache-v\d+/)[0]);console.log([...new Set(f.readFileSync('index.html','utf8').match(/\w+\.(css|js)\?v=[\d.]+/g))].join('  '))"
```

If you add a new module file, also add it to `ASSETS_TO_CACHE` in the service worker and `<script type="importmap">` in `index.html`.

### 6.2 No native dialogs in app code

Never use `alert()`, `confirm()`, or `prompt()` in application code. Use
`showCustomConfirm()` / `showCustomNotification()` with `.schedule-hero-card`
layouts. **Exception:** `tests.js` may call `alert()` for suite reporting — leave
it alone.

### 6.3 UX rules are binding

Read [`_agents/rules/ux-guidelines.md`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/_agents/rules/ux-guidelines.md)
before any UI work. 21 numbered rules covering the column state machine's
chromatic archetypes, the checkbox/Pokéball/Great Ball state matrix, contrast
invariants (dark charcoal `#1e293b` on Pikachu yellow `#ffcb05`, never white),
zero inline styles on modals, floating dock ergonomics, and the daily-total
readability rules.

Two that get violated most often:

- **No fractional text in the Daily Total row.** A 7-year-old gets icons only
  (`🌟` / `☆` / `❌` / `💤` / `➖`); counts live in `title` attributes for parents.
- **Zero inline `style="..."`** on modal wrappers, filter bars, or grids. All
  layout belongs in `style.css`.

### 6.4 Grep before you rename or delete

- Before renumbering, renaming, or deleting anything referenced elsewhere, grep
  `docs/` first and let existing documentation decide which name wins.
- When removing a feature, grep the whole repo for every removed class, ID, and
  symbol to prove nothing is orphaned. Checkpoint 55's revert is the model: markup,
  JS state, CSS rules, README bullet, and a repurposed regression test that asserts
  the removed IDs are *absent*.

---

### 6.5 Which skill to use

| Situation | Use | Notes |
| :--- | :--- | :--- |
| Proposing a feature, UI change, or game mechanic | **`feature-review-panel`** | 5-stage funnel. Skip it for typos, one-line fixes, and doc-only edits. |
| Pressure-testing a PRD in `docs/` | **`feature-review-panel`** | Same panel — Stage 1–3 carry most of the value for a PRD. |
| Ending a work session | **`pokemon-session-wrapup`** | Cache check → tests → README → checkpoint → commit → merge to `main`. **The only sanctioned way to push.** |
| Trying something throwaway | *No skill* — just commit locally | Your dev branch is already the safe space; `git checkout -- .` discards. |

Both live in `_agents/skills/`, so they load only in this workspace.

> [!NOTE]
> **Retired 2026-09-23** — moved to `~/.gemini/config/skills/_archived/` (two
> levels deep, so outside the one-level discovery scan). Don't reinstate without
> fixing the underlying problem:
>
> - **`sandbox-prototype`** — hardcoded `git checkout main` and merged there.
>   `main` is the production/deploy branch, so it would have pushed experiments
>   live, bypassing `prototype/pokemon-badge-collection`.
> - **`prd-review-panel`** — a Google Launch Cal simulator (Legal/Privacy/
>   Security/Buganizer). Wrong domain for a family chore chart, and it read a
>   `context-library/` directory that doesn't exist. It also competed with
>   `feature-review-panel` for the same requests.
> - **global `session-wrapup`** — superseded by the repo-scoped copy. The old one
>   asked the user to run tests manually in a browser and picked the next
>   checkpoint number by lexical sort, which could overwrite an existing file.


---

## 7. Git policy

- Work on `prototype/pokemon-badge-collection`. Confirm with
  `git branch --show-current` before starting.
- Commit locally as you go. **Never push mid-session.**
- Pushing and the merge to `main` (which deploys GitHub Pages) happen only via the
  `pokemon-session-wrapup` skill at the end of a session.

### Commit identity

This repo pushes to **public** GitHub (`git@github.com:crsjain/kepler-pokemon-chart.git`),
so it commits under a personal identity, not the corp one. Configured
2026-09-23:

| Scope | Identity | Applies to |
| :--- | :--- | :--- |
| **Local** (this repo) | `crsjain <crsjain@gmail.com>` | all commits here |
| **Global** (cloudtop) | `Christina Jain <crsjain@google.com>` | google3 and other work repos |

> [!IMPORTANT]
> `.git/config` is **not version-controlled**, so the local override is lost on a
> fresh clone. If `git config --get user.email` in this repo returns anything
> other than `crsjain@gmail.com`, restore it before committing:
>
> ```bash
> git config --local user.name  "crsjain"
> git config --local user.email "crsjain@gmail.com"
> ```
>
> Do **not** set the personal identity globally — that would leak it into
> google3 and other work repos on this machine.

Historical note: commits before 2026-09-23 have no explicit identity and were
auto-derived from username/hostname, which is why history contains 169 commits
as `Christina Jain <crsjain@google.com>` alongside 11 as
`crsjain <crsjain@gmail.com>`. This is not being rewritten — the repo is
deployed, and rewriting published history would be more disruptive than the
inconsistency.

---

## 8. Session wrap-up expectations

When wrapping up, the established pattern is: update `README.md` if features
changed, write the next `docs/checkpoint_NN.md` (following the existing six-section
structure — Outstanding Requests incl. **Known Follow-ups**, Metadata, Active
Schema, Work Accomplished, Files and Code, Validation Instructions), then commit
and deploy. Use the `pokemon-session-wrapup` skill; don't improvise the push.

## 9. Agent customizations in this repo

```
_agents/
├── AGENTS.md                              ← this file (injected at conversation start)
├── rules/ux-guidelines.md                 ← the 21 UX rules (trigger: always_on)
└── skills/feature-review-panel/SKILL.md   ← 5-expert review panel
.agents/
└── sidecars/firebase_emulator/            ← auto-starts the Firebase emulator
```

`feature-review-panel` convenes Child Psychologist → Game Economy Designer →
Weary Parent → Staff UX Designer → Senior Staff Engineer, in that order. Run it
before building anything non-trivial.

Discovery gotchas, verified against `go/jetski-agent-discovery` and
`go/jetski-agent-rules` — these have bitten this repo before:

- **Both `_agents/` and `.agents/` are scanned** in a non-google3 workspace (all
  of `_agents/`, `_agent/`, `.agents/`, `.agent/` are valid roots).
  The split above is historical, not a bug. Precedence *between* two roots in the
  same directory is undefined, so don't create same-named items in both.
- **Rule files under `rules/` require YAML frontmatter with a `trigger`.** A rule
  with no frontmatter "is not loaded at all and fails silently" —
  `ux-guidelines.md` sat unloaded this way until Sept 2026. If you add a rule,
  give it `trigger: always_on`.
- **`AGENTS.md` must live inside the customization root** to be injected into the
  system prompt at startup. A bare repo-root `AGENTS.md` is only discovered
  lazily, if and when the agent touches a file in the tree.
- **`SKILL.md` frontmatter must be valid YAML**, and a description containing an
  unquoted `: ` will break it and drop the skill silently. Quote such descriptions.
- Customizations are resolved **at conversation start**. After editing any of the
  above, start a new conversation before expecting the change to apply.

