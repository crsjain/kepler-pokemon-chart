# CHECKPOINT 102

This document contains a complete, chronological record of user requests, system configurations, version progress, and active schema definitions for the application. **Use this block to initialize your next pair-programming session.**

---

## 1. Outstanding User Requests

- [x] **Remove the automatic "Start New Training Week?" pop-up**: crsjain: *"I want to remove this modal - the kids click before reading it, and then have to come to me for help in fixing the last week."* The dialog no longer opens by itself (profile load, 60 s tick, tablet wake). `maybePromptNewWeek()` is now a documented no-op kept for the test seam. Owner decision (2026-12-07): **keep the 🚀 Start New Week pill as-is, no PIN** (declined PIN-gating and Admin-only). Admin › Tonight's Check-in › Start a new week is unchanged. A pill tap held by the wake-up freshness check still opens the dialog once the check finishes. `prd_week_over_start_new_week.md` §4.2 updated.
- [x] **Refund the last adopted Pokémon**: crsjain: *"Lyra accidentally bought 2 of the same legendary animals "Xerneas". Give me an option in parent admin to refund the last purchased pokemon (and provide a modal where the parent can choose what pokemon to allocate its XP to, if it has XP to allocate)."* New **Admin › 🗓️ Settings › Partner Pokémon › Refund the last adoption** (`↩️ Refund <name>`). Stars go back to the Vault at the Pokémon's price; when it has XP, a select picks which partner inherits all of it (or "Nobody — let the XP go"). Starters are never refundable.
- [x] **Show the XP move visually**: crsjain: *"It's hard to tell whether the XP is being applied correctly … show the level change for the recipient pokemon in the modal, and also show the photo as well as visual confirmation? LV 2 10 XP -> LV 3 45 XP"*. The confirm now has a live preview row (recipient picture + `LV 1 · 0 XP → LV 2 · 30 XP`, plus `✨ Evolves into …`), and the "Refunded ↩️" notice repeats the picture and before → after.

### Known Follow-ups / Nice-to-haves

- [ ] **Refund one level only**: only the most recent adoption can be refunded; refunding again walks back one purchase at a time (by design, mirrors "Fix last week"). There is no picker for an older specific purchase.
- [ ] **Refund price is today's price**: the refund uses `getPokemonCost()` now, which equals what was paid unless shop prices change later. Purchases don't store their price.
- [ ] **XP to a branch family**: moving XP into Eevee (or another branch family) past its branch level leaves it at the pre-branch stage until the child picks, same as a normal level-up; the preview won't show "Evolves" in that case.
- [ ] Carried from [Checkpoint 101](checkpoint_101.md): Holiday Mode Phase 2 (festive badge frame, ~Dec 20) and Phase 3 (other holidays, before Feb 6 2027); real-tablet snow check; offered-not-decided wake-from-idle on `visibilitychange`; everything carried from Checkpoint 98 except H6 and N2.

---

## 2. User & Project Metadata

*   **Repository Location**: `/usr/local/google/home/crsjain/kepler-pokemon-chart`
*   **Active Branch**: `prototype/pokemon-badge-collection`
*   **Production Branch**: `main`
*   **Target Audience**: Kepler (7yo), Lyra (5yo) & Alden (under 5)
*   **Current Version**: Service Worker cache **`poke-chart-cache-v347`**. Asset tags: `style.css?v=11.96`, `app.js?v=11.96` + all **17** importmap entries `?v=11.96`, `particles.js?v=10.8`.
*   **Admin Password**: the family Parent PIN, only at `users/{uid}.adminPassword`. Legacy fallback `"zxcv"`.
*   **Local Server URL**: `http://localhost:8000/` (or `http://crsjain.c.googlers.com:8000/`)
*   **Git Policy**: Committed to `prototype/pokemon-badge-collection`, merged to `main`. No mid-session pushes. Stage explicit paths.
*   **Test Suite**: **142 blocks, 141 unique numbers** (`dupes:12`; gaps 40, 43, 44; max **154**; next free **155**). `node run_headless_tests.js` ~42–48 s.

---

## 3. Active V20 State Schema

**Schema unchanged (V20). No migration.** The refund only edits existing fields:

```javascript
partnersData: {
  '172': { familyId, level, xp, stageId, minStageId },   // starters: plain keys, never refundable
  '716_1765065600000': { familyId: '716', level, xp, stageId }  // Shop adoption: `${pokemonId}_${Date.now()}`; newest timestamp = last purchase
},
activePartnerInstanceId,   // repointed (to the XP recipient, else first partner) if the refunded one was active
partnerFamily,
starVault: { earnedDates: [...], totalTraded }   // refund: totalTraded -= getPokemonCost(familyId), clamped at 0
```

---

## 4. Work Accomplished

### New-week pop-up removed
* **`app.js`**: `maybePromptNewWeek()` returns false; the calls at profile load, the 60 s interval and `handleVisibleAfterHidden` were removed; `releaseFreshnessHold` opens the dialog only for a held pill tap. `resetNewWeekPrompt` test helper is a no-op; new helper `isNewWeekDue`.
* **`tests.js`**: TC45 (no prompt at load; the pill opens it), TC121 (no prompt after the week ends; pill dialog offers the Mega cycle), TC147 (no automatic prompt on wake / same copy / back online; a held pill tap opens after the check). TC147 waits ~160 ms real time before its last step so the earlier never-resolving fetch mock's timeout can't eat the held tap (only showed up in the full suite).

### Refund the last adoption
* **`shop.js`**: `getLastPurchasedPartner`, `getPartnerTotalXp`, `previewXpGrant` (pure: level, xp, stage, evolves), `grantXpToPartner` (applies the preview to any partner), `refundLastPurchase(xpTargetId)`.
* **`app.js`**: `refreshRefundPartnerButton`, `describePartner`, `openRefundPartnerConfirm` (admin-surface confirm, hero art, XP select, live `#refund-xp-preview`, "Refunded ↩️" notice with picture and before → after); `refreshPartnerCard` callback into `initAdmin`; refreshed on every Admin open and settings sync.
* **`admin.js`**: `openAdminPanel` calls `appCallbacks.refreshPartnerCard`.
* **`index.html`**: `#admin-partner-card` after Tonight's Check-in with `#admin-refund-partner-btn` / `#admin-refund-partner-help`.
* **`style.css`** (`@section admin`): `.refund-hero-art`, `.confirm-field`, `.refund-xp-*`, `.refund-notice .notif-img`.
* **`tests.js`**: **TC154** (disabled with only starters; button/help name the last adoption; confirm title/art/options/buttons; no inline styles; live preview incl. "Nobody"; refund moves 130 XP → Pikachu LV 2 · 30 XP and returns 15 ⭐; notice picture + before → after; second refund with no XP; pure helpers incl. evolution preview and clamping).

### Docs
* `README.md` ("New Week Only When You Ask", "Refund the Last Adoption"), `docs/prd_week_over_start_new_week.md` §4.2.

---

## 5. Files and Code

### Created Files
* [`docs/checkpoint_102.md`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/docs/checkpoint_102.md): this checkpoint.

### Edited Files
* [`app.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/app.js), [`shop.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/shop.js), [`admin.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/admin.js), [`index.html`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/index.html), [`style.css`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/style.css), [`service-worker.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/service-worker.js), [`tests.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/tests.js), [`README.md`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/README.md), [`docs/prd_week_over_start_new_week.md`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/docs/prd_week_over_start_new_week.md).

---

## 6. Validation Instructions

1. **Cache**: hard-refresh `https://crsjain.github.io/kepler-pokemon-chart/` and confirm `poke-chart-cache-v347`.
2. **No pop-up**: on a tablet whose week has ended, open the child: no "Start New Training Week?" appears; the orange 🚀 Start New Week pill under the dates opens it.
3. **Refund (Lyra)**: Admin › 🗓️ Settings › Partner Pokémon shows `↩️ Refund Xerneas` with the date and 15 ⭐. Tap it, pick a partner for the XP and check the preview (picture, `LV a · b XP → LV c · d XP`). Confirm: the notice repeats it, the Vault shows 15 more stars, and the Shop shows Xerneas caught once.
4. **Automated Suite**: run `node run_headless_tests.js`; verify 100% pass (142 blocks).
