# CHECKPOINT 100

This document contains a complete, chronological record of user requests, system configurations, version progress, and active schema definitions for the application. **Use this block to initialize your next pair-programming session.**

---

## 1. Outstanding User Requests

- [x] **§7 Phase 3: retire per-child PIN copies (V20)** (`179664d`): crsjain: *"start phase 3 and yes add the pin saved for the whole family line."* Then: *"deploy phase 3"* (2026-11-30).
  - **Gate:** the doc-level `users/{uid}.adminPassword` was re-verified on prod (owner's Firebase console screenshot, 2026-11-30) and on staging (emulator read).
  - **How it shipped:** built on `phase3/remove-per-child-pin`, fast-forward merged and deployed.
  - **Result:** all three phases of `prd_parent_pin_and_family_signin.md` §7 are done and ticked.
- [x] **"✓ PIN saved for the whole family" line** in Admin › 👥 Family › Parent PIN (`#admin-pin-scope`). The owner can now check the family-level PIN from any device instead of the Firebase console.
- [x] **Stale `run_migration_test.js`**: it had been failing since V19 because of a hardcoded version 18 and a starter expected to show as Pichu. Fixed; it passes.

### Known Follow-ups / Nice-to-haves

- [x] **Parent PIN §7: no unshipped phase remains.** The green "✓ PIN saved for the whole family" line shows in Admin › 👥 Family (owner confirmed, 2026-11-30).
- [x] Kepler's Caterpie for the lost Nov 15–21 week was given (owner confirmed, 2026-11-30).
- [x] The local Firestore emulator was restarted (owner, 2026-11-30).
- [x] The 560px "Change the rewards view?" stacking is fixed on Lyra's tablet (owner confirmed, 2026-11-30).
- [ ] Carried: everything from [Checkpoint 98](checkpoint_98.md) except H6 and N2 (accepted edge cases, by-design overwrites, and H5's missing automated test).

---

## 2. User & Project Metadata

*   **Repository Location**: `/usr/local/google/home/crsjain/kepler-pokemon-chart`
*   **Active Branch**: `prototype/pokemon-badge-collection`. `phase3/remove-per-child-pin` is merged and deleted.
*   **Production Branch**: `main`
*   **Target Audience**: Kepler (7yo), Lyra (5yo) & Alden (under 5)
*   **Current Version**: Service Worker cache **`poke-chart-cache-v339`**. Asset tags: `style.css?v=11.88`, `app.js?v=11.88` + all 16 importmap entries `?v=11.88`, `particles.js?v=10.8`.
*   **Admin Password**: the family Parent PIN, **only** at `users/{uid}.adminPassword`. The legacy fallback is `"zxcv"`. There are no per-child copies since V20. Never commit backup codes.
*   **Local Server URL**: `http://localhost:8000/` (or `http://crsjain.c.googlers.com:8000/`)
*   **Git Policy**: Committed to `prototype/pokemon-badge-collection`, merged to `main`. No mid-session pushes. Stage explicit paths.
*   **Test Suite**: **138 blocks, 137 unique numbers** (`dupes:12`; gaps 40, 43, 44; max **150**; TC116 is now used; next free **151**). `node run_headless_tests.js` ~41 s. `node run_migration_test.js` passes again. Version asserts compare against `__test_helpers__.LATEST_SCHEMA_VERSION`.

---

## 3. Active V20 State Schema

**Schema changed: V19 → V20.** The only difference from the V19 shape (Checkpoint 64 §3 plus later fields) is that **`adminPassword` is removed** from per-child `state`.
- Migration V20 `delete s.adminPassword`, which is idempotent.
- The module `state` default uses `version: LATEST_SCHEMA_VERSION`.
- `getDefaultStateTemplate()` stays **version 16**.
- `adminPassword` is out of `WIPE_PRESERVED_KEYS`.

---

## 4. Work Accomplished

### §7 Phase 3 (`179664d`, docs `1ae7180`)
* **`migrations.js`**: V20 removes the per-child copy on every way state comes in (cloud snapshot, child restore, wipe, localStorage, new-profile template).
* **`state.js`**: `adminPassword` removed from the module `state`, the template and `WIPE_PRESERVED_KEYS`. The module `state` uses `version: LATEST_SCHEMA_VERSION`.
* **`admin.js`**:
  * `getParentPasscode()` = family PIN → `ADMIN_PASSWORD`.
  * `refreshPinStatus()` drives `#admin-pin-scope`:
    * saved: "✓ PIN saved for the whole family", green `#166534`;
    * signed in with no family PIN: "Not saved for the whole family yet. Set a PIN below to save it.", orange `#c2410c`;
    * hidden when signed out.
  * The backfill resolver and family-restore normalisation stay permanently, for old family codes.
* **`index.html` / `style.css`**: `#admin-pin-scope` markup and colours. No inline styles.
* **`app.js`**: helpers `LATEST_SCHEMA_VERSION`, `runMigrations`, `buildWipedChildState`, `getDefaultStateTemplate`.
* **`firebase.js`**: comments only.
* **`tests.js`**:
  * **TC116**: V20 strips the copy and is idempotent. The "no passcode lost" fixtures cover five kinds of family. Restoring an old V19 child backup keeps the family PIN. The status line has three states.
  * The 9 `version === 19` asserts now use `LATEST_SCHEMA_VERSION`.
  * TC50, TC100 and TC110 were updated for Phase 3.
* **`migration_test.js`**: version asserts use `LATEST_SCHEMA_VERSION`, and the starter is expected to show as Pikachu.
* **Docs**:
  * `prd_parent_pin_and_family_signin.md`: §3.1, §3.3, §5, §7 (Phase 3 ticked, change log, status line).
  * `_agents/AGENTS.md`: schema V20; tests never use a literal version.
  * `README.md`: the PIN bullet.
* **`service-worker.js`**: `poke-chart-cache-v339`.

---

## 5. Files and Code

### Created Files
* [`docs/checkpoint_100.md`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/docs/checkpoint_100.md): this checkpoint.

### Edited Files
* [`migrations.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/migrations.js), [`state.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/state.js), [`admin.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/admin.js), [`app.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/app.js), [`firebase.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/firebase.js), [`index.html`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/index.html), [`style.css`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/style.css), [`service-worker.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/service-worker.js), [`tests.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/tests.js), [`migration_test.js`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/migration_test.js), [`README.md`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/README.md), [`docs/prd_parent_pin_and_family_signin.md`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/docs/prd_parent_pin_and_family_signin.md), [`_agents/AGENTS.md`](file:///usr/local/google/home/crsjain/kepler-pokemon-chart/_agents/AGENTS.md).

---

## 6. Validation Instructions

1. **Cache**: hard-refresh `https://crsjain.github.io/kepler-pokemon-chart/` and confirm `poke-chart-cache-v339`.
2. **Status line**: Admin › 👥 Family › Parent PIN shows a green "✓ PIN saved for the whole family".
3. **PIN still works**: your PIN opens Admin on every tablet, whichever child is active.
4. **Copies gone (optional)**: after each child has been opened and has saved once, the Firebase console shows no `adminPassword` under `profiles.<id>.state`. The top-level `adminPassword` stays.
5. **Automated**: run `node run_headless_tests.js` (138 blocks, 100% pass) and `node run_migration_test.js` (pass).
