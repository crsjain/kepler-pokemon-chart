# CHECKPOINT 98

This document contains a complete, chronological record of user requests, system
configurations, version progress, and active schema definitions for the
application. **Use this block to initialize your next pair-programming session.**

---

## 1. Outstanding User Requests

- [x] **Why did Kepler's Nov 15–21 history break, and how do we stop it?** An out-of-date tablet (asleep since before Saturday's phone check-offs) offered 🚀 Start New Week and saved its old copy over the cloud. Saturday was lost, and the week was archived unwon, so Caterpie was never given. Every save replaced the child's whole cloud state. Fixed in four layers:
  - **Wake-up check (A, `45881e6`):** after more than 30 s hidden, or on reconnect, the device asks the cloud for its latest save before Start New Week, Admin Reset Week or week-over day clearing. A newer copy loads first. An open dialog can't reset twice ("Week Already Started 🚀"). Owner: "only if the app detects that the device is on an older copy".
  - **Connection banner (`a496f12`):** offline, unsaved, saving, stuck and "All saved!" states. The content designer's copy A was picked by the owner: "📡 **No internet. Keep this app open.** New taps will save when you're back online." It also shows "No internet right now" with nothing waiting, and a `beforeunload` warning while unsaved.
  - **Checked saves (B, `7f0311a`):** a Firestore transaction saves only over the copy the device last saw. Otherwise `mergeConcurrentStates` combines the two copies and the save retries. Offline saves retry with backoff.
  - **Feature Review Panel fixes (`31da8c5`, `de086d5`):**
    - switching child flushes and resets the save, and never saves without a last-seen copy;
    - week fields merge as one bundle;
    - bought partners and stars spent survive a merge;
    - the app saves on hide and on `pagehide`;
    - "All saved!" never moves the page under a finger, and the mini-HUD sits below the banner;
    - a merged late tick refreshes last week's XP and shows the "now meets every goal" notice;
    - Fix last week keeps its view, and notices wait for a clear screen;
    - the wake-up hold waits for a waiting save;
    - a quiet bottom parent note replaces the kids'-screen pop-up.
- [x] **"Is there a way to retroactively grant the badge when all tasks from a previous week have been completed?"** Built (`docs/prd_parent_edit_last_week.md` §9, TC150). For the most recent past week only, a parent button: Admin › Tonight's Check-in `🏅 Give <Pokémon>`, or the "Last week now meets every goal" dialog (Parent PIN outside Admin and Fix last week). The week counts toward Mega; this week's carried-over badge becomes a new Pokémon; this week's reward pick is kept; unticking the week again in Fix last week takes the badge back. Owner decisions: parent button, counts toward Mega, keep the reward, ship today. **Kepler: give Caterpie from Admin before the new week starts (Sun Nov 29).**
- [ ] **Conflict reporting and undo (sync history, cloud log, "use this device's version")**: deferred by the owner ("seems complicated… I'll come back to this if we encounter it in prod again").

### Known Follow-ups / Nice-to-haves
- [ ] **Accepted edge case:** the final checks are made on an offline device while the other device starts the week. The week is saved unwon; the parent can now give the badge from Admin while it's still last week.
- [ ] **H6:** no parent "Start anyway" for Start New Week during an internet outage (the wake-up check holds until the server answers).
- [ ] **N2:** a checked save can bring back a child that was deleted on another device.
- [ ] **H5** (Fix last week keeps its view after a merge) has no automated test; the tests can't start Fix last week directly.
- [ ] **Wipe progress, Restore Everything and the rewards-options write still overwrite unconditionally** (by design).
- [ ] The offline banner pushes the page down once when it first appears (deliberate, so it never covers the header).
- [ ] Carried: everything in [Checkpoint 97 Known Follow-ups](checkpoint_97.md).

---

## 2. User & Project Metadata

*   **Repository Location**: `/usr/local/google/home/crsjain/kepler-pokemon-chart`
*   **Active Branch**: `prototype/pokemon-badge-collection`
*   **Production Branch**: `main`
*   **Target Audience**: Kepler (7yo), Lyra (5yo) & Alden (under 5)
*   **Current Version**: Service Worker cache **`poke-chart-cache-v329`**. Asset tags: `style.css?v=11.78`, `app.js?v=11.78` + all 16 importmap entries `?v=11.78`, `particles.js?v=10.8`. App label still `v1.8.0 (v58)`.
*   **Admin Password**: family Parent PIN at `users/{uid}.adminPassword` (legacy fallback `"zxcv"`). Never commit backup codes.
*   **Local Server URL**: `http://localhost:8000/` (or `http://crsjain.c.googlers.com:8000/`)
*   **Git Policy**: Committed to `prototype/pokemon-badge-collection`, merged to `main`. No mid-session pushes. Stage explicit paths.
*   **Test Suite**: **137 blocks, 136 unique numbers** (`dupes:12`; gaps 40, 43, 44; max **150**; TC116 reserved; next free **151**). `node run_headless_tests.js` ~40 s, ~4,000 asserts. New: TC147 (wake-up check), TC148 (connection banner), TC149 (checked saves and merge), TC150 (retroactive last-week badge); TC118 updated (the complete-week dialog now offers the badge).

---

## 3. Active V19 State Schema

Unchanged from [Checkpoint 88 §3](checkpoint_88.md) (plus CP97's optional fields). **No schema bump or migration.** New optional fields:
- `weeklyHistory[w].retroAward = { prevActiveBadgeId, rolled, megaCompleted }`, set when a parent gives a past week's badge;
- `collectedBadges[i].weekStart`, on retroactively given badges.

Sync bookkeeping (`lastKnownCloudUpdatedAt`, `cloudBaseState`) lives in memory only; the cloud's `profiles.<id>.updatedAt` is the revision.

---

## 4. Work Accomplished

### Wake-up freshness check (`45881e6`, PRD `prd_week_over_start_new_week.md` §9, TC147)
* **`firebase.js`**: `fetchProfileFromServer` (`getDocFromServer`); snapshots pass `updatedAt`; `saveProfileStateToCloud` returns it.
* **`app.js`**: `runCloudFreshnessCheck`, `handleVisibleAfterHidden` (more than 30 s hidden), the `online` event (5 s retry), holds on `maybePromptNewWeek`, `clearActiveDayIfWeekOver`, `openStartNewWeekConfirm` and Admin Reset; "📡 Syncing…" pill (`#cloud-sync-indicator`).

### Connection banner (`a496f12`, §10, TC148)
* **`app.js`**: `setCloudSavePending`, `updateConnectionBanner` (offline-unsaved / offline / stuck after 15 s / saving / saved after 4 s), `beforeunload` warning. **`index.html`** `#connection-banner`; **`style.css`** in the `grace-dock` section.

### Revision-checked saves (`7f0311a`, §11, TC149)
* **`firebase.js`**: `saveProfileStateIfUnchanged` (a `runTransaction` on `profiles.<id>.updatedAt`).
* **`state.js`**: `mergeConcurrentStates` (grid / excused / weeklyHistory merge entry by entry; counters checked "both changed" before "same value"), `migrateStateCopy`.
* **`app.js`**: `runCloudSave` (4 attempts, offline backoff 10 s → 60 s), `resolveCloudConflict` (adds this device's tap XP back via `calculateWeekXpEarned` and `addXp`).

### Review fixes (`31da8c5` §11.1, `de086d5` §11.2)
* H8 child switch, H7 `WEEK_BUNDLE_KEYS`, H1 `mergePartners`, H2 `mergeStarVault`, H4 flush on hide/pagehide, H9 touch grace and mini-HUD offset, H3 archive XP and notice, H5 `whenScreenClear`, N1 `freshnessWaitingForSave`, `#sync-note` bottom parent strip.
* The review report is in the session's brain folder (`review_panel_sync.md`).

### Retroactive last-week badge (this commit, `prd_parent_edit_last_week.md` §9, TC150)
* **`app.js`**: `canAwardPastWeekBadge`, `awardPastWeekBadge`, `revokePastWeekBadge` (from `refreshLastWeekDockNote` when Fix last week drops the week below goals), `awardPastWeekBadgeWithParent`, `refreshAwardLastWeekButton`; `showLastWeekCompleteNotice` becomes a confirm offering the badge.
* **`index.html`**: `#admin-award-last-week-row` in Tonight's Check-in.

---

## 5. Files and Code

### Created Files
* [`docs/checkpoint_98.md`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/docs/checkpoint_98.md): this checkpoint.

### Edited Files
* [`app.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/app.js): sync pipeline, banner, merge handling, retroactive badge.
* [`state.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/state.js): `mergeConcurrentStates` and helpers.
* [`firebase.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/firebase.js): server read, checked transaction save.
* [`index.html`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/index.html), [`style.css`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/style.css): banner, sync pill, sync note, Admin award row.
* [`tests.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/tests.js): TC147–TC150, TC118.
* [`docs/prd_week_over_start_new_week.md`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/docs/prd_week_over_start_new_week.md) §9–§11.2, [`docs/prd_parent_edit_last_week.md`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/docs/prd_parent_edit_last_week.md) §9, [`README.md`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/README.md).

---

## 6. Validation Instructions

1. **Kepler's Caterpie:** reload the app on both devices. Open Admin → Tonight's Check-in → `🏅 Give Caterpie`. Check that the Badge Case shows Caterpie, Mega Milestone shows 3/4, and this week's badge is a new Pokémon.
2. **Offline banner:** turn on airplane mode on the tablet and tap a Pokéball. The amber "No internet. Keep this app open." banner shows. Turn airplane mode off: "Saving your taps…" → "All saved!".
3. **Wake-up check:** with the tablet asleep, check a Pokéball on the phone. Wake the tablet: the check appears before you can do anything.
4. **Automated Suite**: run `node run_headless_tests.js`; verify 100% pass.
