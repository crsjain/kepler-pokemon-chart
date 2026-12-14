# PRD: "Week Over" State — Start New Week in the Week Header

**Document**: `docs/prd_week_over_start_new_week.md`
**Version**: 1.1.0
**Status**: Approved by owner 2026-11-01. **Implemented locally 2026-11-03** (TC131, TC130 updated; cache v278, modules 11.38, style 11.39). Not deployed yet.
**Authors**: crsjain & Jetski
**Target Systems**: `index.html`, `app.js`, `style.css`, `tests.js`, `service-worker.js`. **No schema change** (stays V19). No new column state.
**Companion docs**:
- [`prd_column_state_machine.md`](prd_column_state_machine.md): the 8 column states and the Back to Today pill (§5 item 7)
- [`prd_simplified_chart_style.md`](prd_simplified_chart_style.md) §3.3: Big Buttons day switching
- [`prd_parent_past_day_approval.md`](prd_parent_past_day_approval.md): the past-day PIN gate, which this feature keeps
- [`prd_admin_panel_redesign.md`](prd_admin_panel_redesign.md): Admin › Tonight's Check-in › *Start a new week*
- [`_agents/rules/ux-guidelines.md`](../_agents/rules/ux-guidelines.md): Rules 12, 13 and 22

---

## 1. Problem

A week can end before the grid is reset: today is past the last day of the active week. In that state the main screen looks broken.

**Triggering screenshot (2026-11-01, Sunday):**
- The child's grid still shows **Oct 25 – 31, 2026**, with SUN selected (`ACTIVE_PAST`, yellow).
- The header shows `⚡ Back to Today (Sunday)`. Tapping it does nothing and the pill stays.
- `🔄 Reset Week` sits low in the footer toolbar, where it is easy to miss.

**Root cause** (as of commit `042d169`):
1. `#back-to-today-btn` shows whenever a column is `ACTIVE_PAST` or `ACTIVE_FUTURE` (`app.js` ~L2119).
2. The week has no `SELECTABLE_TODAY` column, so the label falls back to today's *real* weekday name.
3. The click handler sets `state.activeDay = today's weekday` (`app.js` ~L3572). Weekday 0 maps back to **Sun Oct 25**, so the tap is a no-op.
4. A tablet left open overnight never clears the selected day. The realignment to `activeDay = -1` (`app.js` ~L1325) only runs on a profile's first load. On Sunday morning Saturday is still `ACTIVE_PAST`, and "Back to Today (Sunday)" jumps to *last* Sunday.

## 2. Goals and non-goals

**Goals**
- When the week is over, the main screen offers one clear, prominent next step: **🚀 Start New Week**, directly under the week dates.
- A child or parent can still go back and fix days of the ended week before starting the new one.
- `Back to Today` never shows when today isn't in the week being viewed.

**Non-goals**
- Any change to stars, XP, badges, rewards or Mega progress.
- Loosening the past-day Parent PIN gate (`requiresParentApproval` / `withParentApproval`).
- Changing *when* a new week can start. `canStartNextWeek` date logic stays as it is, including `pendingWeekStartDate`.
- Admin › Tonight's Check-in › *Start a new week* (`#admin-reset-week-btn`) keeps its position. (Superseded 2026-12-14: it is now labelled `🚀 Start New Week` and opens the same "Start New Training Week?" dialog as the header pill, via `openStartNewWeekConfirm({ fromAdmin: true })`; its "Start anyway" during an outage still asks for no second PIN. The plain "Reset Week Grid? 📅" confirm was removed.)
- Fixing the existing shared-`activeDay` behaviour across two tablets (see §7).

## 3. Definition: "week awaiting reset"

There is one derived predicate and no persisted field:

```js
// Week ended, grid not reset yet, and we're looking at the active week.
function isWeekAwaitingReset() {
  return !isViewingPastWeek() && canStartNextWeek(state, currentViewingWeekStartDate, /* forceCheck */ true);
}
```

`forceCheck = true` is required. Without it, `canStartNextWeek` returns `true` in test mode and with Future Edits on. The footer's "due" Reset button already uses this check (`app.js` ~L1854).

Three things read this helper, so they can never disagree:
- the header pill
- the Back to Today guard
- the overnight rollover tick

## 4. User experience

### 4.1 Scenarios

| # | Situation | Header (under "Oct 25 – 31, 2026") | Grid | Footer |
| :--- | :--- | :--- | :--- | :--- |
| 1 | Child's chart loads after the week ended (or **Not Yet** on the new-week prompt) | `🚀 Start New Week` | **No active column.** Every non-superseded day is `SELECTABLE_PAST` (blue). | No Start / Reset button |
| 2 | Child or parent picks a day of the ended week | `🚀 Start New Week`. Back to Today **never** shows. | The chosen day is `ACTIVE_PAST` (yellow, editable). The others stay blue. | — |
| 3 | More fixes, then start the new week | Same as 2 | Switch between days as needed | — |
| — | Viewing an older archived week (`◀ Prev`) | Nothing | `HISTORICAL` | — |
| — | Exception Mode or Fix last week is active | Pill hidden (matches `applyWeekNavLock`) | Unchanged | — |
| — | Normal mid-week | `⚡ Back to Today` only when a non-today day is active (unchanged) | Unchanged | Unchanged |

Day switching in scenarios 2–3 works the same as today. With `lockPastDays` on it needs the **Parent PIN** (`withParentApproval`); otherwise it asks "Switch Day? 📅". A child alone can't backfill last week while the lock is on.

### 4.2 The header pill
- **Element:** `#reset-btn` moves from `.actions-buttons` (footer) into `.week-nav-center`, right after `#week-range-display`. The ID is kept, so it's still the only Start/Reset button on the main screen.
- **Label:** `🚀 Start New Week` in both themes (owner decision Q1: "Start", not "Reset"). Tooltip: *"Start your new week of training!"*
- **Colour:** the theme's bold "due" token (`--sk-due-*`: dark `#431407` on orange `#fb923c` / white on raspberry `#db2777`, both ≥ 4.5:1). **Never yellow**, because yellow means active / today (UX Rule 13.6).
- **Size:** a full-size touch target of at least **44px** high, not `small`. It has the theme's candy lip, and a pressed state that drops the lip (Rule 12).
- **Layout:**
  - The pill row's height is **not** reserved. Reserving 44px on every normal day would make the header taller all week for a state that shows once a week. The header grows when the pill appears, as it already did for Back to Today.
  - No horizontal scroll at ≥ 768px (Rule 13 §C).
  - **Phones (≤ 520px):** `◀ Prev`, the date and `Next ▶` stay on one row and the pill drops to its own centred row underneath. This uses `.week-nav-center { display: contents }` plus a `::after` line break, applied only while the pill is visible (`:has(.start-week-pill:not(.hidden))`). The label never wraps.
- **Tap:** opens the **"Start New Training Week?"** dialog (owner decision Q3), not the plain "Reset Week Grid? 📅".
  - The header pill opens `openStartNewWeekConfirm()`. Until 2026-12-07 the automatic prompt (`maybePromptNewWeek()`, at profile load / 60 s tick / wake) opened the same dialog by itself.
  - The dialog keeps:
    - the *"Missed a check last week? Tap Not Yet and finish it first"* nudge
    - the Week N / Mega-cycle framing
    - the **Carry over exceptions** checkbox
  - **Automatic prompt removed (owner 2026-12-07):** the kids tapped `Let's Go! 🚀` before reading it, archiving an unfinished week that a parent then had to repair with Fix last week. Nothing opens by itself any more; `maybePromptNewWeek()` is a no-op kept for the test seam. A new week starts only from a deliberate tap on the 🚀 pill (still ungated, owner's choice) or Admin › Tonight's Check-in. A pill tap held by the wake-up check (§9) still opens the dialog once the check finishes. TC45, TC121 and TC147 were updated.

### 4.3 Back to Today
- Shows only when the viewed week has a `SELECTABLE_TODAY` column, and a non-today day is active.
- Its click lands on **today's column** (found from `colStates`), not just today's weekday number. That way a week-start shift can't bring the bug back.
- Mid-week behaviour is unchanged: no confirmation, and it ends the parent grace session.

### 4.4 Footer
- `🔄 Reset Week` is removed from the footer toolbar (owner decision Q4). The footer goes back to `version | Switch Trainer · Parent Admin`. UX Rule 22 is updated to match.

### 4.5 Big Buttons chart style (owner decision Q2: recommended option)
Today, `renderSimplifiedView()` falls back to column 0 when nothing is active, so Sunday looks focused. In the week-awaiting-reset state with no active day:
- **No day pill has the focus ring** (`.simplified-day-pill.is-focused` absent). Pills keep their stars, ❌ and 💤, and stay tappable. A tap goes through the same handler and PIN gate as §4.1.
- `#simplified-day-title` reads **"Last week is done!"**, with the theme's `dayTitleEmoji` in front.
- `#simplified-cards-list` shows **one calm card** in place of the task cards: *"Pick a day to fix, or start your new week 🚀"*. It has no candy lip and no hover lift, because the card itself is not a button. No glow, pulse or confetti.
- Once a day is picked (`ACTIVE_PAST`), the normal task cards for that day render as usual.

### 4.6 Overnight rollover
On the existing 60 s tick and on `visibilitychange` (next to `maybePromptNewWeek`): if `isWeekAwaitingReset()` and `state.activeDay !== -1`, set `activeDay = -1` and `saveState()` once. Skip this while:
- a `.modal` is open
- Exception Mode is on
- Fix last week is active

It writes **only on change**, because each `saveState()` is a debounced whole-state cloud write. Expose a test hook, since these timers don't run under `runTests`.

## 5. Owner decisions (2026-11-01)

| # | Question | Decision |
| :--- | :--- | :--- |
| Q1 | Pill copy | **`🚀 Start New Week`**, not "Reset Week" |
| Q2 | Big Buttons with no active day | **Recommended option:** no focused pill, plus one "Pick a day to fix, or start your new week 🚀" card |
| Q3 | Which confirm the pill opens | **The richer "Start New Training Week?" dialog** (shared with the auto prompt) |
| Q4 | Footer Reset button | **Removed.** One button on the main screen, plus the Admin row |

The plan went through the 5-stage feature review panel on 2026-11-01. Verdict: approved with mitigations. Every mitigation is folded into §4.

## 6. Implementation plan

**Precondition:** the parallel thread's code changes are committed and the tree is clean. (Met 2026-11-03.)

All steps were done on 2026-11-03. Implementation notes:
- The pill keeps the `#reset-btn` ID with a new `.start-week-pill` class. `updateStartNewWeekButton()` is called from `applyWeekNavLock()`, so entering Exception Mode or Fix last week hides it in the same place Prev/Next are locked.
- The rollover is `clearActiveDayIfWeekOver()`. It runs once per child + week per session (`weekOverActiveDayClearedFor`), so a day picked after the week ended is never cleared. The profile's first load marks the week as already handled, because it clears the day itself.
- The dialog's Week N line now says *"Start a fresh grid for Week N"* instead of *"Reset the grid and begin Week N"* (Q1: Start, not Reset).

- [x] **1. Helper:** add `isWeekAwaitingReset()` to app.js (§3).
- [x] **2. Markup:** move `#reset-btn` into `.week-nav-center` with the new label and full-size classes. Remove it from `.actions-buttons`.
- [x] **3. `renderState`:** show or hide the pill from the helper, and also hide it in Exception Mode and Fix last week.
- [x] **4. Dialog:** extract `openStartNewWeekConfirm()` from `maybePromptNewWeek()`, and wire the pill to it in `bindResetEvents`. The Admin button keeps `openResetWeekConfirm()`.
- [x] **5. Back to Today:** the `SELECTABLE_TODAY` guard in `updateActiveColumnUI`, and a click that targets today's column (§4.3).
- [x] **6. Rollover:** add the rollover tick and its test hook (§4.6).
- [x] **7. Big Buttons:** the no-focus ribbon, the title and the week-over card in `renderSimplifiedView` (§4.5).
- [x] **8. CSS:** the header pill (due token, ≥ 44px, lip, reserved row height, 390px stack), the week-over card, and removal of the footer-only `.reset-due-btn` positioning.
- [x] **9. Tests:** update TC130 (Reset now lives in the header, not the footer). Add **TC131** (§8).
- [x] **10. Docs:**
  - [`prd_column_state_machine.md`](prd_column_state_machine.md): §5 item 7 and the §7 checklist
  - [`prd_simplified_chart_style.md`](prd_simplified_chart_style.md) §3.3
  - UX Rule 22
  - a changelog row in [`prd_admin_panel_redesign.md`](prd_admin_panel_redesign.md)
  - mark this PRD as implemented
- [x] **11. Cache bump:** `CACHE_NAME`, `style.css?v=`, `app.js?v=` and all importmap entries (TC90). Then run the full suite, and run the CSS rig if the header layout moves.

## 7. Edge cases

- **Double tap on the pill:** the confirm dialog makes it a single action. After `resetWeekGrid`, the predicate turns false and the pill hides.
- **Pending start-day shift:** `canStartNextWeek` already uses `pendingWeekStartDate`. Superseded columns stay `SUPERSEDED` and can't be selected.
- **Two tablets:** `activeDay` lives in the shared state doc, so picking a day on one tablet moves the highlight on the other. This is existing behaviour and out of scope.
- **Not Yet:** closes the dialog and leaves scenario 1 (or 2) on screen with the pill visible.
- **Profile switch:** the first load already sets `activeDay = -1` when today isn't in the active week. Scenario 1 needs no new code for this path.

## 8. Verification — TC131

Mock the clock to **Sun 2026-11-01** with `weekStartDate = 2026-10-25` and `weekStartDay = 0`. Always use `forceCheck` semantics.

1. **Load:**
   - `#reset-btn` is visible inside `.week-nav-center`, and its text contains "Start New Week".
   - No `.day-header` has `data-column-state^="active"`.
   - `#back-to-today-btn` is hidden.
   - `.actions-buttons` contains no `#reset-btn`.
2. Select **Wed** (through the approval path when `lockPastDays` is on). Wed is `active_past`, the pill is still visible and Back to Today is still hidden.
3. Select **Fri**: the active column moves and the pill stays.
4. **Tap the pill:** the "Start New Training Week?" dialog opens with the Carry over checkbox. Confirm it: `weekStartDate === '2026-11-01'` and the pill is hidden.
5. **Overnight:** set `activeDay = 6` in the week-over state and call the rollover hook. `activeDay === -1`, and it saves once.
6. `◀ Prev`, Exception Mode and Fix last week each hide the pill.
7. **Big Buttons:**
   - no `.simplified-day-pill.is-focused`
   - the week-over card renders
   - picking a day renders that day's task cards
8. **Regression (mid-week):** select a past day, Back to Today shows, and tapping it returns to today's column with no modal.

Rough budget: ~2 s.

## 9. Wake-up freshness check (owner 2026-11-25) — TC147

**Why:** each cloud save replaces the child's whole state. On 2026-11-23 a tablet that had slept since before Saturday's check-offs woke on its old copy, offered 🚀 Start New Week for a week the phone had already started, and saved that copy over the cloud. Kepler's Sat Nov 21 checks were lost, and the week was archived unwon, so Caterpie was never given (corrected 2026-11-28).

**Rule (owner: only when the device may be behind):** the check runs only after the screen was hidden for **more than 30 s**, or when the `online` event fires. It reads `profiles.<id>.updatedAt` from the server (`fetchProfileFromServer`, `getDocFromServer`, 8 s timeout) and compares it with the last cloud save this device saw (set from every snapshot and every own save).

- Same: nothing changes. Different: the cloud copy loads first (`replaceState` + repaint).
- While the check runs: the automatic prompt, the 🚀 pill, Admin Reset Week and the week-over day clearing (a save) wait. A held tap shows `📡 Syncing…` at once; otherwise the pill shows only if the server takes over 0.5 s.
- Unreachable: stays held; retried on the 60 s tick, the `online` event or a tap (`📡 No connection yet…`). Ordinary Pokéball taps are never held.
- A Start New Week dialog left open across a sleep only resets if the child and week are unchanged; otherwise `Week Already Started 🚀`, nothing changed.

**Not covered (option B, not built):** a tap made on an old copy while offline can still overwrite newer data on reconnect.

## 10. Connection banner (owner 2026-11-25) — TC148

**Why:** taps made offline live only in the open app's memory (memory-only Firestore cache; boot never paints from `localStorage`). Closing or refreshing the app before the internet returns loses them, and an offline device can't see the other device's changes.

**Unsaved** = a cloud save the server hasn't confirmed (`isCloudSavePending`, set by `setCloudSavePending`). **Offline** = `navigator.onLine === false` / `online` + `offline` events. One fixed, full-width banner at the top (`#connection-banner`); the page moves down by its measured height (`--connection-banner-h`). Below modals, above the docks. Dark text on light fills; icon + words.

| State | When | Copy (content designer, owner picked A) | Live region |
|---|---|---|---|
| `offline-unsaved` (amber) | offline + unsaved | 📡 **No internet. Keep this app open.** New taps will save when you're back online. | alert |
| `offline` (slate) | offline, nothing waiting | 📡 **No internet right now** Changes made on other devices won't show until it's back. | status |
| `stuck` (amber) | online, unsaved > 15 s | ⚠️ **Still trying to save** Check that your Wi-Fi works. Keep this app open. | alert |
| `saving` (blue) | back online after a banner, still unsaved | 🔄 **Saving your taps…** | status |
| `saved` (green) | recovered after any of the above; hides after 4 s | ✅ **All saved!** | status |

- An awake, online device never sees a banner for routine saves.
- The wake-up `📡 Syncing…` pill (§9) is suppressed while offline, so two messages never stack.
- **Warn on close (owner):** `beforeunload` asks first while unsaved and offline or stuck. Browsers show their own wording; Android home-screen apps may skip it.

## 11. Revision-checked saves (option B, owner 2026-11-25) — TC149

**Rule:** a device may only save over the cloud copy it last saw. `saveProfileStateIfUnchanged` (`firebase.js`) runs a Firestore transaction: if `profiles.<id>.updatedAt` still equals this device's `lastKnownCloudUpdatedAt`, it writes; otherwise it writes nothing and returns the newer copy.

**On a conflict** (`resolveCloudConflict`, `app.js`): `mergeConcurrentStates(base, local, cloud)` (`state.js`), where base = the cloud copy this device last saw (`cloudBaseState`):

- changed on one side only → that side; same on both → kept;
- `grid`, `excused`, `weeklyHistory` changed on both → merged entry by entry, so **every Pokéball tap from both devices survives** (same entry on both → cloud);
- `partnersData` / `starVault` changed on both (checked before "same value", since two +5 XP can collide) → cloud's, then this device's tap XP is added back (`calculateWeekXpEarned` of the merged grid minus the cloud grid, via `addXp`, daily bonuses included) and Vault stars re-sync;
- `activeDay` → this device's;
- anything else changed on both → cloud's, and a parent notice: "Chart Updated on Another Device 🔄 · Every Pokéball tap was kept. Some other changes from this device were replaced by the newer chart, so please check it."

Then the save retries against the new copy (up to 4 attempts, then a timed retry).

**Offline / server busy:** the transaction rejects; the save stays pending (the connection banner shows) and retries after 10 s, doubling to 60 s, and at once on the `online` event. Permanent errors (`permission-denied`, `unauthenticated`, `invalid-argument`, `not-found`) stop retrying.

**Still unconditional:** Wipe progress (`saveProfileStateToCloud`), Restore Everything (`importFamilyData`), and the rewards editor's options write (which bumps `updatedAt`, so the device's next save merges against it).

**Example (the Nov 21 bug):** phone ticks Saturday and starts the week; a stale tablet starts it again. The tablet's save conflicts; the merge keeps Saturday's checks, the phone's week, badge, Mega count and archive, and the tablet's duplicate badge roll is replaced (notice shown).

### 11.1 Review fixes (Feature Review Panel, 2026-11-27/28)

- **H8, switching child mid-save:** `selectProfile` flushes the old child's debounced save while it is still active, then clears `isCloudSavePending` / `cloudSaveQueued`. `runCloudSave` never sends while there is no `cloudBaseState`. The first snapshot for a child always loads (even with a save pending) and kicks any waiting save.
- **H7, week fields:** `WEEK_BUNDLE_KEYS` (week start/day, pending start, `weeklyClaimed`, badge, badge pool, `megaWeeks`, rewards, collected badges, claimed-reward history, pending rewards view) move together. If the two copies are on different weeks, the newer week wins whole (replacing this device's version is reported as `week`). On the same week, the per-key rules apply.
- **H1, partners:** `partnersData` changed on both devices takes the cloud's entries plus partners that only exist on this device (purchases). A non-XP change to a shared partner is reported. An active partner missing after the merge falls back to the cloud's and is reported.
- **H2, stars:** on a both-changed merge, `starVault.totalTraded` = cloud + (local − base). `earnedDates` = the cloud's dates plus this device's additions, minus this device's removals.
- **H4, closing the app:** the debounced save also flushes on `visibilitychange` → hidden and on `pagehide`, while the page can still finish the transaction.
- **H9, layout:** "All saved!" waits to hide until 1.5 s after the last screen touch, so the page never moves under a finger. The mini-HUD moves below the banner.
- **Accepted as edge cases (owner 2026-11-28):** a badge lost when the final checks were made on an offline device while the other device started the week; no conflict reporting or undo UI (revisit if seen in prod).

### 11.2 Should-fix items (2026-11-28)

- **H3, completed past week:** after a merge, an archived week touched by this device's re-applied ticks gets its `xpEarned` recomputed. If it's the most recent archived week, it was unwon and it now meets every goal, the existing "🎉 LAST WEEK NOW MEETS EVERY GOAL" parent notice shows. Past weeks still never gain a badge.
- **H5:** a merge during Fix last week keeps showing the week being fixed. Notices wait until no dialog is open (`whenScreenClear`).
- **N1:** when the wake-up check finds a newer cloud copy while a save is waiting, it keeps the Start New Week hold until that save lands and merges (`freshnessWaitingForSave`, released from `setCloudSavePending(false)`).
- **Parent note:** the "Chart Updated on Another Device" modal is replaced by `#sync-note`, a quiet slate strip at the bottom (parent domain, UX Rule 17; it moves above the grace dock when that is showing): "🔄 **Updated from your other device** Every Pokéball tap was kept. The other device's <what> replaced this one's." with a **Got it** button. There is no history or undo (owner).
- **Celebrations:** no change was needed. `addXp(..., { quiet: true })` only silences the devolve notice; a level-up or evolution reached through a merge still plays its celebration.

### 11.3 Nice-to-haves (2026-11-29)

- **H6, "Start anyway" during an outage:** after 2 failed wake-up checks in a row (`freshnessFailCount`), tapping 🚀 Start New Week opens "No Internet 📡 · Can't check your other device · The new week may already have started there. Start it on this device anyway? Both will be combined when the internet is back." with **Start anyway 🔒** / **Wait**.
  - Start anyway asks for the Parent PIN, then lifts the hold for this start only and opens the normal Start New Week dialog.
  - In Admin › Reset Week (already behind the PIN), the same choice shows without a second PIN.
  - The next wake-up or reconnect checks again. If the other device had also started the week, the checked save merges both (§11, §11.1 week bundle).
- **N2, deleted child:** `saveProfileStateIfUnchanged` returns `{ ok: false, deleted: true }` when the child no longer exists, so it never writes it back. `runCloudSave` stops (nothing left pending), and the profiles listener moves the screen to another child.
