# PRD: Fix Last Week (Parent Editing of the Most Recent Archived Week)

**Document**: `docs/prd_parent_edit_last_week.md`
**Version**: 1.0.0
**Status**: Implemented and deployed (TC118, Checkpoint 78).
**Authors**: crsjain & Jetski
**Target Systems**: `app.js`, `admin.js`, `index.html`, `style.css`, `tests.js`. **No schema change** (stays V19).
**Companion docs**: [`prd_parent_past_day_approval.md`](prd_parent_past_day_approval.md) (grace session + bottom dock this feature reuses), [`prd_column_state_machine.md`](prd_column_state_machine.md) (the `HISTORICAL` column state), [`prd_star_vault.md`](prd_star_vault.md) §3.2.1 (rest-day streak rule), [`prd_historical_weeks.md`](prd_historical_weeks.md) (week intervals and archiving), [`_agents/rules/ux-guidelines.md`](../_agents/rules/ux-guidelines.md).

---

## 1. Problem

Archived weeks are strictly read-only (`HISTORICAL` column state: `isCellDisabled = true`, `pointer-events: none`), even for parents. When a child really did an activity but the week was reset before it was ticked, nobody can fix it in the app.

**Triggering incident (2026-10-18):** Kepler finished Thursday 2026-10-15 Math Practice but pressed Reset before ticking it. Thursday shows ❌, so the Star Vault streak broke between Wed 10/14 and Fri 10/16. The only fix was a laptop + backup-code round trip, which isn't realistic from the tablet.

A related bug (commit `ecce894`) let an early tick + untick leave the weekly badge claimed, which is why Reset was enabled mid-week. That is fixed separately: an untick that drops the week below its goals now retracts the badge.

## 2. Goals and non-goals

**Goals**
- A parent can tick or untick pokeballs and bonus tasks in **the most recent archived week** from the tablet, without a laptop.
- Stars, the streak, partner XP and the week's XP total update the same way a live tick would.
- No new kid-facing affordance. Lyra can't reach it.

**Non-goals**
- Editing weeks older than the most recent archived one.
- Changing that week's **badge, weekly/Mega reward claim, or Mega Milestone progress**. These are frozen at reset (§4.3).
- Editing rest days 💤 or turning cells into bonus ✨ (Exception Mode stays current-week only).
- Any persisted field or migration.

## 3. User experience

### 3.1 Entry point (parent-only)
- **Admin › 🗓️ Settings** gets a new `.adm-setting-row`, placed **last** in the Tonight's Check-in card, after the current-week and past-day controls (owner request, 2026-10-20). The copy names the exact week and says up front that only that week can be fixed, so the limit reads as a rule, not a bug (owner request, Q2):
  - Label: **Fix last week**
  - Help: *"Tick activities that were done but missed before the reset. Only the most recent week can be fixed — older weeks stay locked so their stars and badges are settled."*
  - Button: `#admin-fix-last-week-btn` (`adm-secondary`), labelled with the dates: **"✏️ Fix Oct 11 – 17"** (from the archived interval's `rangeDisplay`).
- With no archived week (a new child), the button is disabled and the help says *"Available after your first week is reset."*
- Admin is already behind the Parent PIN, so **no second PIN prompt**.

### 3.2 Edit mode
On tap:
1. Admin closes. The grid navigates to the most recent archived week (`currentViewingWeekStartDate = lastArchivedWeekStart`).
2. `.layout-container` gets the class `last-week-edit`. Editable cells in that week become interactive with the amber parent tint used by Exception Mode (`#fffbeb`, full opacity).
3. A bottom floating dock appears (*Persistent Mode Toolbars & Floating Dock Hierarchy*), reusing the `#parent-grace-dock` styling:
   - `✏️ EDITING LAST WEEK` (typographic mode label, coral uppercase, no button styling)
   - sub-label that says what Done ✅ will do with the week's badge (since 2026-11-29, see §9.1), e.g. *"Stars & XP update · meet every goal to earn the Caterpie badge"*
   - countdown timer (see §3.3)
   - **Done ✅**, the only button
4. **Prev / Next** week buttons are disabled while editing, with the tooltip *"Only last week can be fixed"*. The mode is tied to one week.

### 3.3 Session lifetime
- Runtime-only, never persisted (same rule as the grace session in `prd_parent_past_day_approval.md` §2.2).
- Ends on: **Done ✅**, timer expiry, profile switch, page refresh/PWA close, or opening Admin.
- Timer length reuses the child's `parentGraceMinutes` (1 / 2 / 5, default 2). See Q1.
- When it ends, the grid returns to the current week and the notice *"Edit window closed 🔒 — back to this week!"* appears (only on expiry, matching the grace session).

### 3.4 What a tap does

| Cell | Tap in edit mode |
| :--- | :--- |
| Normal, unchecked | Ticks it (Pokéball turns red) |
| Normal, checked | Unticks it |
| Bonus ✨ unchecked / Great Ball | Ticks / unticks the bonus |
| Rest 💤 | Inert (unchanged) |
| Superseded (hatched) | Inert (unchanged) |
| Outside the archived interval (shortened weeks) | Inert (unchanged) |

Feedback is the same as a live tick: the check/uncheck sound, the XP float (`+5 XP`, `+20 XP! 🎉` when the day completes, `+10 XP (Bonus!)`), and the Daily Total star/❌ updating in place. Level-up and evolution celebrations fire normally because the XP is real. Losing XP uses the calm devolve notice. **No weekly-success celebration** and no "BADGE LOCKED AGAIN" notice, because badges are frozen.

## 4. Rules

### 4.1 Which week is "last week"
The archived interval immediately before `state.weekStartDate`, from `getHistoricalWeekIntervals(state)`. Shortened weeks (Case A/B in `prd_historical_weeks.md`) work unchanged: only the dates inside that interval are editable.

### 4.2 Effects of one toggle (`key = "YYYY-MM-DD-taskId"`)
1. `wasComplete = isDayComplete(dateStr, state)`
2. `state.grid[key] = checked`
3. `isComplete = isDayComplete(dateStr, state)`
4. XP delta = ±`XP_PER_TASK` (5), or ±`XP_BONUS_TASK` (10) for a bonus cell, plus ±`XP_DAILY_BONUS` (15) if the day crossed complete ↔ incomplete. Applied with `addXp(delta)` to the **current** active partner.
5. `checkDayCompleted(dateStr, isComplete)`: adds or removes the Star Vault date. This must be called explicitly, because `runStateDiagnostics` only re-syncs the current week.
6. `state.weeklyHistory[weekStart].xpEarned = calculateWeekXpEarned(weekStart)`
7. `saveState()`, then re-render (`renderState(true)`).

The rest-day rule (`isRestDay`, the 2026-09-30 cutoff) applies as-is. A completed day bridges the streak exactly like a live completion.

### 4.3 Frozen: badges, rewards, Mega Milestones
The edit path **never** calls `checkAndTriggerWeeklySuccess`, and never touches `weeklyClaimed`, `weeklyHistory[week].weeklyClaimed/badgeId/megaWeeks`, `collectedBadges`, `activeWeeklyBadgeId`, `badgePool`, `megaWeeks` or `claimedRewardsHistory`.

*Why:* at reset, the archived week has already decided the badge outcome, rolled the next badge, and moved Mega progress forward. Re-deciding it later would cascade through every week after it. If a fixed week "should" have won its badge, the parent handles the reward in real life.

**Past-week badge panel (2026-10-21):** any archived week that was *not won* but now meets every goal (via Fix last week or otherwise) shows a generic star on the week's colour theme and **"✅ Goal completed retroactively!"** instead of "The Pokémon Fled!". No badge is awarded. It never fills a Mega Milestone slot (owner 2026-10-22: the Mega card stays as is); hovering the star or its text says *"…No badge was awarded, and it doesn't count toward the Mega Milestone."*, and the completion dialog and dock note say the same. All-rest weeks (nothing required, nothing ticked) never count. Going forward, parent edits to the *current* week can award or take back its badge (owner 2026-10-21): Exception Mode is judged once at **Done ✅** (no pop-ups mid-edit), and saving Activities that would take a badge back asks first (*"Take back this week's badge? ⚠️"*, Save anyway / Cancel). The take-back notice gives the real number of checks still needed.

> [!NOTE]
> **Superseded in part by §9 (2026-11-28) and §9.1 (2026-11-29):** the most recent archived week's badge is now given at **Done ✅** once it meets every goal, and the per-tap dialog below no longer opens during Fix last week. It still opens when a tick synced from another device completes the week.

**Parent heads-up (2026-10-20, historical):** if a fix makes an archived week that was saved as *not won* meet every goal, a parent dialog opens (**🎉 LAST WEEK NOW MEETS EVERY GOAL**, naming the reward(s) to give in person; owner 2026-10-20: the dock note alone was too easy to miss) and the dock sub-label switches to a highlighted *"Last week now meets every goal 🎉 — badges don't update; give the reward in person."* That way the parent isn't left wondering why no badge appeared.

### 4.4 XP goes to today's partner
If the child switched partners since that week, the XP goes to the partner active now. That's acceptable: XP is a reward for the child's effort, not a record of history.

## 5. Engineering design

- **State:** module-level `let lastWeekEditStart = null;` in `app.js` (runtime-only). Helpers: `startLastWeekEdit()`, `endLastWeekEdit({ notify })`, `isLastWeekEditCell(dateStr)`.
- **Rendering:** where inputs are disabled (`shouldDisable = isOutOfRange || col.isCellDisabled || isRest`, two sites in `app.js`), allow interaction when `isLastWeekEditCell(col.dateStr)` and the cell isn't rest/superseded. Keep `data-column-state="historical"`. **No new column state.** The amber tint comes from `.layout-container.last-week-edit .historical-cell` in `style.css`.
- **Handler:** at the top of `handleCheckboxChange`, before the `isCellDisabled` guard, branch to a new `handleLastWeekToggle(e)` that implements §4.2. It skips the active-day switch, the parent-approval gate (already a parent), and the reward-chosen gate.
- **Dock:** extend `#parent-grace-dock` with a mode modifier (`.parent-grace-dock.last-week-mode`) and a hidden sub-label span, instead of new markup. Timer and Done reuse `startParentGrace` / `clearParentGrace` with a mode flag.
- **Teardown hooks:** profile switch, Admin open, and grace expiry call `endLastWeekEdit()`.
- **Exports:** no new `app.js` exports (TC69 pins 11). The Admin button calls in through the existing `initAdmin(appCallbacks)` injection.
- **Cache busting:** bump `CACHE_NAME` and every `?v=` entry (TC90).
- **Estimated size:** ~150 lines of JS, ~25 of CSS, ~6 of HTML.

### 5.1 Edge cases
- **Firestore snapshot mid-edit:** `renderState(true)` keeps edit mode because the flag is module-level. Cloud overwrites follow existing last-write-wins behavior.
- **Rapid taps:** each tap is an idempotent toggle of one key. XP is derived from the before/after day completion, so mashing can't mint XP.
- **No archived week (new child):** the button is disabled.
- **Mega/evolution modals stacking:** same as live ticks today. No new stacking path.

## 6. Test plan — TC118

1. Seed an archived week (using `weeklyHistory` + a past `weekStartDate`) with a day that's one tick short and a missing Star Vault date.
2. Admin › Settings › **Fix last week** → Admin closes, the view is on that week, `.last-week-edit` is present, the dock shows `EDITING LAST WEEK`, and Prev/Next are disabled.
3. Tap the short cell → the grid key is true, the date is added to `earnedDates`, partner XP +20, `weeklyHistory[week].xpEarned` is recomputed, and no `.notif-modal` with weekly success.
4. Assert `weeklyClaimed`, `collectedBadges`, `megaWeeks` and `weeklyHistory[week].weeklyClaimed/badgeId` are unchanged.
5. Untick it → everything reverses (−20 XP, date removed).
6. Rest cell tap → no change.
7. **Done ✅** → mode off, view back on the current week, past-week cells disabled again.
8. Without edit mode, a past-week cell stays inert (regression guard for kids).

## 7. Owner decisions

| # | Question | Decision |
| :--- | :--- | :--- |
| Q1 | Should edit mode auto-end on a timer? | **Yes** (2026-10-19): reuse `parentGraceMinutes` (default 2 min). |
| Q2 | Allow editing only the most recent archived week, or also older ones? | **Most recent only** (2026-10-19). The Admin copy must make the limit read as intentional (§3.1). |
| Q3 | Should a fixed week that now meets every goal award its badge after the fact? | **No, frozen** (2026-10-19), after reviewing the risks: mid-week badge-target and reward swaps, surprise Mega completion, double awards, and take-backs. The dock tells the parent when a fix completes an unwon week (§4.3). |
| Q4 | Show live-tick celebrations (XP float, day-complete burst, level-up) during a fix? | **Yes** (2026-10-19). |

## 8. Rollout

- [x] Owner answers Q1–Q4 (2026-10-19)
- [x] Implement + TC118, suite green, cache bump (v217, modules 10.89, style 11.00)
- [x] Deploy via `pokemon-session-wrapup` (2026-10-20, Checkpoint 78, cache v226)
- [ ] **Acceptance on prod:** use Fix last week to tick Kepler's Thu 2026-10-15 Math Practice and confirm the Star Vault streak rejoins Wed 10/14 → Fri 10/16 (Sat 10/17 is a 💤 bridge day).

## 9. Retroactive badge for last week (owner 2026-11-28) — TC150

**Why:** on 2026-11-23 an out-of-date tablet saved Kepler's Nov 15–21 week without Saturday's checks, so the week was archived unwon and Caterpie was never given. Fix last week put Saturday back, but under §4.3 it only gives the retroactive star. Kepler was upset when his badge was missing. This **reverses the "past weeks never earn a badge" rule for the most recent archived week only.**

**Owner decisions (2026-11-28):**
1. It's a **parent button**, never automatic.
2. The week **counts toward the Mega Milestone**.
3. **This week's reward pick is kept.**
4. Ship it the same day, before the next week starts.

**Behaviour:**
- **Offered** (`canAwardPastWeekBadge`) only for the most recent archived week, when it's unwon, has a `badgeId`, and `archivedWeekMeetsEveryGoal`.
- **Where:**
  - Admin › Tonight's Check-in: a "Give last week's badge" row with `🏅 Give <Name>`, shown only while eligible. It sits there rather than on the badge card because Rule 18 locks the card's status height.
  - The "🎉 LAST WEEK NOW MEETS EVERY GOAL" dialog becomes a confirm with `🏅 Give <Name> Badge` / `Not now`. Outside Fix last week and Admin, it asks for the Parent PIN.
  - The past-week badge card tooltip points parents to Admin.
- **What it does** (`awardPastWeekBadge`):
  - pushes `{ id, name, dateEarned, weekStart }` to `collectedBadges`, and sets `weeklyHistory[w].weeklyClaimed = true`;
  - adds 1 to `megaWeeks`; reaching 4 completes the Mega Milestone (resets it and clears `megaReward`);
  - if this week was carrying the same badge over, `rollNewWeeklyBadge()`;
  - records `weeklyHistory[w].retroAward = { prevActiveBadgeId, rolled, megaCompleted }`;
  - celebrates with "🏅 <NAME> BADGE EARNED!" and names the new Pokémon to catch.
- **Taking it back** (`revokePastWeekBadge`): if Fix last week drops the week below its goals again, it removes that badge copy, makes the week unwon again, undoes the Mega step, and gives this week its carried-over badge back (the new Pokémon returns to the pool) unless this week has already been won. The notice reads "🔒 BADGE TAKEN BACK".
- **No schema change.** `retroAward` and the badge's `weekStart` are optional fields.

## 9.1 Given at Done ✅ in Fix last week (owner 2026-11-29) — TC118, TC150

**Why:** a parent fixing the week shouldn't need a second trip to Admin to give a badge the child already earned. The dock still said *"badges don't change"*, which was wrong after §9. The owner picked "the mix" over giving it on every tap or keeping it parent-only. Reviewed by the feature review panel: approved with mitigations.

**Behaviour:**
- Taps in Fix last week still only change stars and XP. Nothing about badges changes per tap, and there's no per-tap "now meets every goal" dialog, so nothing pops on and off while a parent experiments.
- **Done ✅ or timer expiry** runs `settleLastWeekBadge(weekStart)` once:
  - if the week now meets every goal and is unwon, it gives the badge (`awardPastWeekBadge`, §9);
  - if a retroactive badge (`retroAward`) no longer holds, it takes it back (`revokePastWeekBadge`).
  - A week won on time keeps its badge frozen (§4.3).
- **Profile switch, opening Admin, and other exits don't settle.** That way a celebration never fires mid-switch. Admin › Tonight's Check-in `🏅 Give <Name>` stays as the fallback.
- **Ticks synced from another device** that complete last week still open the PIN-gated confirm (§9), unless Fix last week is open. In that case the dock line refreshes and Done settles.
- The celebration replaces "Edit Window Closed 🔒" at timer expiry, so only one notice shows. It uses the WEEKLY SUCCESS layout (owner 2026-11-29: one paragraph ran on and was hard to read): a short "earned the <Name> Badge for <dates>!" line, the 🎁 WEEKLY REWARD box (plus 🏆 MEGA REWARD on a 4th win; no boxes in the reduced reward views), then one line: the new Pokémon to catch, or "Mega Milestone complete! Pick the next Mega reward together." (ticks stay blocked until one is picked).

**Dock line** (`lastWeekDockText`):

| Week | Line |
| :--- | :--- |
| Not complete | Stars & XP update · meet every goal to earn the `<Name>` badge |
| Complete, badge not given | **Every goal met 🎉 · tap Done ✅ to give the `<Name>` badge** (highlighted) |
| Badge earned | Stars & XP update · `<Name>` badge earned ✅ |
| Retroactive badge no longer holds | Not every goal is met · Done ✅ takes back the `<Name>` badge |
| No `badgeId` (old data) | Stars & XP update |
