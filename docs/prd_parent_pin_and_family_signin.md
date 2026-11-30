# PRD: Parent PIN & Family Sign-in

**Status:** Shipped (2026-10-15). §7 retirement of per-child PIN copies complete (Phases 1–3, last deployed 2026-11-30). Owner: crsjain.
**Supersedes:** the per-child "parent passcode" model described in
[`prd_parent_past_day_approval.md`](prd_parent_past_day_approval.md) §2 and
[`prd_admin_panel_redesign.md`](prd_admin_panel_redesign.md) §11 (Q11 passcode card).

## 1. Problem

The app had two secrets with no in-app explanation:

1. **Family login.** A Firebase Auth email + password that guards Firestore from the internet. It could not be changed or reset in the app.
2. **Parent passcode.** A string (`state.adminPassword`, default `"zxcv"`) that gates Admin, past-day approval and "+ Add Child". It's checked client-side against *whichever child's state is loaded*.

The passcode was meant to be family-wide but was stored per child, and the copies drifted apart:

| # | Drift path | Status |
| :--- | :--- | :--- |
| D1 | New children were seeded from the template (`zxcv`) | **Fixed:** they inherit `getParentPasscode()` |
| D2 | Picker "+ Add Child" on a cold boot checked the module default (`zxcv`) | **Fixed:** every gate checks the family PIN |
| D3 | Per-child "Restore from code" brought back the backup's passcode | **Fixed:** restore keeps the family PIN |
| D4 | Family restore (`setDoc`) brings back the passcode from export time | Accepted: whole-family restore is intentionally total |
| D5 | Stale whole-state writes could revert one child's copy | **Fixed by construction:** child copies are no longer authoritative |

"Sign Out Family" was also ungated. Kids can reach it through Switch Trainer, and signing a tablet out forces the long family password.

## 2. Owner decisions (2026-10-15)

| # | Decision |
| :--- | :--- |
| P1 | **One family-wide Parent PIN of 4–6 digits**, entered on an **on-screen number keypad**. |
| P2 | Family sign-in stays a separate secret, **"once per device"**, with **both** a reset email and an in-app change-password form. |
| P3 | The prod and staging family inboxes are monitored, so the reset email is a valid recovery path. |
| P4 | **Sign Out Family asks for the Parent PIN.** |

## 3. Design

### 3.1 Source of truth

- The family PIN lives at the **doc-level** field `users/{uid}.adminPassword`. `saveAdminPasswordToCloud` already wrote this field; until now it was never read.
- `subscribeToProfiles` passes it as `familyMeta.adminPassword`, and `handleProfilesUpdate` calls `setFamilyPasscode()` (admin.js) before the picker or any prompt can open.
- `getParentPasscode()` precedence: **family field → `ADMIN_PASSWORD`** (since §7 Phase 3; before that, the active child's `state.adminPassword` sat in between). Families that never changed their passcode keep the legacy `zxcv` default.
- Changing the PIN sets the family value optimistically and writes **only the doc-level field** (`buildFamilyPasscodeUpdate`). Per-child copies stopped being written in §7 Phase 2 and were removed from `state` by the **V20** migration in Phase 3. Raw copies in old family codes are read only by the backfill resolver (`resolveLegacyFamilyPasscode`) and family-restore normalisation.
- Signing out clears the family PIN in memory.
- **Schema:** the doc-level field needed no bump. Removing the per-child copy did: **V20** (`delete s.adminPassword`, §7 Phase 3).

### 3.2 Prompt modes (`#password-modal`)

| Stored value | Mode | UI |
| :--- | :--- | :--- |
| 4–6 digits | **PIN** (`.pin-mode`) | `#password-keypad` (1–9, Clear, 0, ⌫; 56px keys). The input has `inputmode="none"` so the tablet's soft keyboard never covers the keypad, while a physical keyboard still types. Non-digits are stripped. Entry **auto-submits** at the stored PIN's length. |
| Anything else (`zxcv`, old text passcodes) | **Legacy** | The text field as before, plus `#password-legacy-hint` ("Set a 4–6 digit PIN in Admin › Family…"). Admin › Family shows `#admin-pin-status`. |

A wrong entry shows the inline "That's not the code — try again." line, clears the field and refocuses it. Since 2026-10-15 the line is a **burnt-orange warning** (`#c2410c` on an amber tint `#fff7ed` with a `#ea580c` border; 4.88:1, AA), so a parent can't miss it. It's still never red, with no shake, animation or sound (Q8; Rule 11 warning tone).

Title: "Parent PIN 🔑". Gates and copy:

- Admin entry: "Enter the Parent PIN to open Admin."
- Past-day approval: "…unlock editing for previous days (N-minute window):"
- Picker "+ Add Child": "…add a child."
- Sign Out Family: "…sign this device out."

### 3.3 Admin › Family

- **Parent PIN 🔑** card: a status line `#admin-pin-scope` says where the PIN is saved: **"✓ PIN saved for the whole family"** (green `#166534`) when the doc-level field exists, or "Not saved for the whole family yet. Set a PIN below to save it." (warning orange `#c2410c`) when a signed-in family has none. It is hidden when the device isn't signed in. Owner's way to check the field without the Firebase console (§7 Phase 3). Then New PIN / Confirm (numeric, `maxlength=6`). Validation: empty → "Enter a new PIN."; not 4–6 digits → "Use 4 to 6 digits (numbers only)."; mismatch → inline error. Success shows the "PIN Updated 🔑" toast.
- **Family sign-in ✉️** card (`#admin-signin-card`):
  - Shows the signed-in email.
  - **Send reset email** (secondary): 30 s cooldown, inline confirmation.
  - **Change password** (secondary): reveals Current / New (≥6) / Confirm with **Update password** as the card's only primary. It re-authenticates, then calls `updatePassword`.
  - Copy warns that changing the password **signs out every other device** (Firebase revokes their refresh tokens).
  - Both actions are disabled when the device isn't signed in.
- Firebase errors map to calm copy through `describeAuthError()` (admin.js): `too-many-requests`, `invalid-credential`, `network-request-failed`, `weak-password`, and others.

### 3.4 Family login modal

- Inline styles moved to `style.css` (Rule 8).
- New subtitle: "Sign in once on each device… Daily approvals use the Parent PIN."
- **Forgot password?** is a 44px text link. It emails a reset link to the typed address through `sendPasswordResetEmail`, using Firebase's hosted action page. It's throttled to one send per 30 s. In emulator mode, the link appears in the emulator log.
- Enter in the password field submits. Raw Firebase error strings are replaced with mapped copy.

## 4. Threat model

The PIN is a **speed bump for a 7-year-old**, not security. Firestore rules check only the family UID, so devtools on a signed-in tablet bypasses it. The family sign-in is the real boundary against strangers on the internet. A numeric PIN is easier to shoulder-surf, so masked input and auto-submit keep the entry short. Change the PIN if Kepler learns it.

## 5. Tests

- **TC110:**
  - Family PIN precedence over a drifted child copy.
  - Snapshot meta handling (`null` falls back; no meta leaves the PIN untouched).
  - The picker's "+ Add Child" rejects `zxcv`.
  - The Sign Out gate (Cancel and a wrong PIN never reach the confirm).
  - A new child inherits the PIN.
  - A per-child restore keeps the PIN.
- **TC111:**
  - Keypad layout, size and Rule 8.
  - Append, ⌫ and Clear.
  - Auto-submit on wrong and right entries.
  - Physical-keyboard digit stripping.
  - Legacy mode (no keypad, hint shown, letters allowed).
  - The Family-card nudge.
- **TC112:**
  - Login modal Rule 8, copy and 44px link.
  - Forgot password: empty email, success, throttle, mapped error.
  - Admin card when signed out (disabled) and signed in.
  - Reset email with cooldown.
  - Change-password validation, wrong current password, success toast.
- **Updated:** TC50 and TC100 (numeric PINs, new copy, reset `setFamilyPasscode(null)`); TC97 (title "Parent PIN 🔑"); the TC98 export-hint copy.
- **TC114** (§7 Phase 1): backfill resolver, write-if-absent cases, skipped transaction, retry after failure, family-restore normalisation (unit + end to end).
- **TC116** (§7 Phase 3): V20 strips the copy (idempotent; template stays V16; wipe and new state carry none); "no passcode lost" fixtures (doc field present, one custom copy, drift `{zxcv, 1357, abcd}`, legacy text only, never changed); restoring an old V19 child backup keeps the family PIN; the `#admin-pin-scope` line (saved / not saved / hidden when signed out, colours, Rule 8). The suite's version asserts now compare against `LATEST_SCHEMA_VERSION`.
- **TC115** (§7 Phase 1): Forgot PIN? link (always shown; signed out → hint + Sign in hand-off to Family sign-in; 44px, Rule 8), forgot mode swap, empty/wrong password copy, success → Admin › Family with New PIN focused, reset on reopen.
- **Seams:** `setEnsureFamilyPasscodeMock(fn | null)`, `resolveLegacyFamilyPasscode`, `normalizeFamilyBackup`, `setFamilyAuthMock({ …, reauth })`, `setFamilyPasscode`, `getParentPasscode`, `setFamilyAuthMock({ email, sendReset, changePassword } | null)`, and `triggerProfilesUpdate(profiles, familyMeta)`.

## 6. Follow-ups

- Retiring the per-child PIN copies (`profiles.*.state.adminPassword`) is planned and tracked in **§7** — check its phase table for status and the earliest start date of the next phase.
- Optional: a "This is a parent device" trust toggle (skip the PIN on the parent phone). Parked 2026-10-15: build only if PIN entry on the parent phone proves to be real friction; if built, Admin entry only, 30-day expiry, Sign Out always gated.
- Manual check against real Firebase: the sign-out of other devices after a password change (reset email delivery was verified on prod 2026-10-15). Steps: change the password on the phone (Admin › Family › Change password), reload the kid tablet → expect the Family login modal (without a reload it can take up to ~60 min, the ID-token lifetime). Do it on prod; the emulator doesn't model revocation faithfully.

## 7. Retiring per-child PIN copies (approved 2026-10-15)

### 7.1 Decisions

The evaluation (`adminPassword` read/write map, options, review panel) was approved on **2026-10-15** through the owner's artifact review policy, with its recommended defaults:

| # | Decision (2026-10-15) |
| :--- | :--- |
| R1 | **Option B**: backfill the doc-level field, then remove `adminPassword` from per-child state with a **V20 migration** (`delete s.adminPassword`). Rejected: Option A (ignore at read time), which leaves stale PINs in cloud docs and in child backup codes forever. |
| R2 | **"Forgot PIN?" ships in Phase 1**: re-authenticate with the family sign-in password, then set a new PIN. It turns any lost passcode into a 30-second fix. |
| R3 | **7-day soaks** between phases, plus a manual Firestore-console check that `users/{uid}.adminPassword` exists on prod and staging. |
| R5 | 2026-10-15, crsjain: *"let's start Phase 2 development which should take at least a day before I deploy to prod. In the meantime I'll be using the PIN changes in prod."* Phase 2 development starts now on the separate branch `phase2/stop-per-child-pin-writes` (so a wrap-up of other work can't ship it), and its soak is **shortened from 7 days to at least 1 day** of owner use in prod. The doc-field check stays a hard gate. Phase 3 keeps its 7-day gate. |
| R6 | 2026-10-19, crsjain: *"I'm unlikely to test phase 2 changes in prod during the next 7 days. Let's shorten the start date."* The owner chose **earliest 2026-10-26** (the full 7 days after Phase 2's 2026-10-19 deploy, instead of the derived 2026-10-29), plus the Firebase-console re-check of the doc field. The soak is passive: devices pick up v214 when they next open online, and no owner testing is required. |
| R4 | Restoring a family code **without** the doc field no longer reverts the PIN: derive it from the code's child copies, else keep the current family PIN. Codes that carry the field still restore it (D4). |

### 7.2 Key findings that shaped the plan

- `runStateDiagnostics` never touches `adminPassword`, so it needs no change.
- Pre-v209 clients check `state.adminPassword || ADMIN_PASSWORD`; once copies are erased they accept `zxcv`. Network-first SW (Checkpoint 63) updates any device that opens online, so the soak covers rarely-opened devices.
- `saveProfileStateToCloud` writes the whole `state`, so once `state` stops carrying the key, the next save erases that child's cloud copy. `importFamilyData` is `setDoc` without merge, so an old family code with no doc field deletes it.
- **The one real data-loss path:** shipping the backfill and the V20 removal together. `subscribeToProfiles` (backfill) and `subscribeToProfileState` (`replaceState` → V20 → first-load `saveState`) watch the same doc, so a slow or offline backfill could lose the race and the only copy would be erased. Mitigated by phase separation + the console check, with Forgot PIN as the backstop.
- Backfill can't be a migration (migrations run per child and can't write the doc). It lives in `handleProfilesUpdate`, which sees `familyMeta` and the raw child states, and writes **only if absent inside a `runTransaction`** so it can never overwrite a PIN changed concurrently on another device.
- Drift resolver (pure, exported): ignore empty / non-string / `zxcv` copies → nothing left: write nothing (stay legacy `zxcv`) → prefer a 4–6 digit PIN over text → the value most children share → newest `profiles.{id}.updatedAt`. Text passcodes are copied verbatim, so legacy mode keeps working.

### 7.3 Phases

| Phase | Scope | Files | Tests | Preconditions / earliest start | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1. Backfill + safety net** | `resolveLegacyFamilyPasscode` + `ensureFamilyPasscode` (transactional write-if-absent) in `handleProfilesUpdate`; family-import normalisation (R4); **Forgot PIN?** link in `#password-modal` (family password → `reauthenticateWithCredential` → Admin › Family PIN card). Fan-out unchanged. | `app.js`, `firebase.js`, `admin.js`, `index.html`, `style.css`, `service-worker.js` | **TC114** resolver, no-write cases, transaction skip, import with/without the doc field. **TC115** Forgot PIN: wrong password, success opens the PIN card, signed out → hint + Sign in hand-off, Rule 8, 44px. | None. **Earliest 2026-10-15.** | - [x] `54217c5` + `5033759` (2026-10-15, cache v213), deployed with Checkpoint 76 |
| **2. Stop per-child writes** | `saveAdminPasswordToCloud` writes only the doc field; drop `state.adminPassword = newPin` (change-PIN), the add-child copy, and make child restore drop the incoming field. `getParentPasscode` keeps the child tier as a read-only fallback. | `firebase.js`, `admin.js`, `app.js`, `service-worker.js`, `index.html` | TC50 asserts `getParentPasscode()`; TC100 asserts the family PIN and a captured save payload with no `profiles.*` keys; TC110 new/restored child carries no `adminPassword`. | Phase 1 deployed (2026-10-15, cache v213), ≥ 1 day of owner use in prod (R5; was 7 days), doc field verified in the Firestore console (prod + staging). Develop on `phase2/stop-per-child-pin-writes`; merge to the dev branch only to deploy. **Earliest deploy 2026-10-16.** | - [x] `96fbe79` (built 2026-10-15), deployed 2026-10-19 with Checkpoint 77 (cache v214) |
| **3. Remove the field (V20)** | V20 `delete s.adminPassword`; remove it from the module `state`, `getDefaultStateTemplate` (stays version 16), `WIPE_PRESERVED_KEYS`; `getParentPasscode` = family → `ADMIN_PASSWORD`. Keep the Phase 1 backfill + import normalisation permanently (old family codes). Update §3.1. | `migrations.js`, `state.js`, `admin.js`, `firebase.js`, `tests.js`, `service-worker.js`, `index.html`, this PRD | **TC116** "no passcode lost" fixtures: doc field present; no field + one custom copy; no field + drift `{zxcv, 1357, abcd}`; legacy text only. V20 strips; wipe has no key; restoring an old child backup with `adminPassword` → absent, PIN unchanged. The 9 `version === 19` asserts → `helpers.LATEST_SCHEMA_VERSION`. TC110 precedence rewritten. `run_migration_test.js` unchanged. | Phase 2 live ≥ 7 days (deployed 2026-10-19); doc field re-verified in the Firebase console (R6). **Earliest 2026-10-26.** | - [x] `179664d` (2026-11-30), deployed 2026-11-30 with Checkpoint 100 (cache v339) |

**Change log**

- 2026-11-30 (Phase 3 deployed): all three phases are shipped. The family PIN lives only at `users/{uid}.adminPassword`; per-child copies are gone from `state` (V20). The backfill and family-restore normalisation stay permanently, for old family codes.

- 2026-11-30 (Phase 3 built, `179664d`): at the owner's request, Phase 3 also adds the Admin › Family line **"✓ PIN saved for the whole family"** (`#admin-pin-scope`), so future checks of the doc field don't need the Firebase console. The module `state` default now uses `version: LATEST_SCHEMA_VERSION` instead of a literal. `run_migration_test.js` (`migration_test.js`) had been failing since V19 (hardcoded version 18, starter shown as Pichu); its asserts now use `LATEST_SCHEMA_VERSION` and Pikachu, and it passes.

- 2026-11-30 (Phase 3 gate): the doc-level field is **re-verified on prod and staging**. On prod, the owner's Firebase console screenshot shows `users/{uid}.adminPassword` as a top-level string (doc `updatedAt` 2026-11-29T21:25Z). On staging, an emulator REST read found it present (2026-11-29). The Phase 3 preconditions (Phase 2 live ≥ 7 days, doc field re-verified) are met.

- 2026-10-19 (Phase 2 deployed): Phase 2 shipped after 3+ days of owner use in prod (R5 required ≥ 1). Phase 3's gate is unchanged: Phase 2 live ≥ 7 days, and the table's earliest date stays **2026-10-29**. That date was derived from the original Phase 2 date; Phase 2's actual ship date + 7 days is 2026-10-26, so the owner may choose to start Phase 3 from 2026-10-26 without breaking the 7-day rule.

- 2026-10-15 (Phase 2 gate): the doc-level field is **verified on both prod and staging**. On prod, the owner checked the Firebase console: `users/{uid}.adminPassword` is a top-level string, written 2026-10-15T15:05Z. On staging, an emulator REST read found the field present and matching the child copy. The only remaining Phase 2 precondition is ≥ 1 day of owner use in prod (R5), so the earliest deploy is 2026-10-16.

- 2026-10-15 (R5): Phase 2 soak shortened to ≥ 1 day at the owner's request. This is low-risk because Phase 2 only **stops writing** child copies and still reads them as a fallback; nothing is erased until Phase 3. The residual risk: a rarely-opened pre-v209 tablet keeps accepting the PIN that was current before a later change. Phase 3, which actually erases copies, keeps the 7-day gate.

- 2026-10-15 (Phase 1, owner request, `5033759`): the Forgot PIN link is **always shown**. On a device that isn't signed in, there's no family password to check, so forgot mode explains that and its primary becomes **Sign in**, which opens Family sign-in (email focused); after signing in, Forgot PIN? offers the reset. (`54217c5` had briefly hidden the link when signed out.) Offline errors still map to calm copy ("No internet connection…"). Also: on success the gated action is **not** run; the parent lands on Admin › Family with the New PIN field focused, and re-authenticating alone never changes the PIN.

### 7.4 Rollback

- **Phase 1:** revert. The doc field it wrote is the source of truth anyway, so leaving it is harmless; Forgot PIN simply disappears.
- **Phase 2:** revert. The fan-out resumes on the next PIN change; child copies are still in the docs.
- **Phase 3:** revert. v19 diagnostics force `version` 20 → 19 (harmless; V20 is idempotent and re-runs on re-deploy). Child copies are gone, so the reverted code relies on the doc field (a precondition of this phase), with Forgot PIN as the last resort.

## 8. Family account management (approved 2026-11-30)

Owner request: put account management in the parent Admin panel. Reset email, change password and Forgot PIN? already existed (§3.3–3.4). Two were missing: **sign out of this device**, and **delete the family account and all its data**. Panel review: conversation `a0fadb3d` (`family_account_review.md`).

### 8.1 Decisions

| # | Decision |
| :--- | :--- |
| F1 | **Sign out of this device** moves into Admin › 👥 Family › *Family sign-in ✉️* card. It is **removed from the kids' "Who is training today?" picker**. Admin is already behind the Parent PIN, so it needs only a neutral confirm. |
| F2 | **Delete family account** needs the **Parent PIN** (opening Admin) **+ the family sign-in password + a 5-second hold**. Typing "DELETE" is not needed on top. |
| F3 | The delete dialog offers **"📤 Copy family backup code first"** (the existing family export): the only way back. |
| F4 | All three destructive actions live in **one collapsed section at the bottom of Admin › 💾 Data**, labelled so it's obvious it holds deletes: **Reset this child's progress**, **Delete a child** (moved from the Family rows, which keep only Edit Rewards), and **Delete family account**. It starts closed every time Admin opens. |

### 8.2 Design

- **Collapsed section.** A `<details id="admin-danger-details">` with summary *"⚠️ Delete or reset data"* and the subline *"Reset progress, delete a child, or delete the family account"*, on the danger tint so it reads as "deletes live here" while closed. Inside is one white list with **three flat rows** (senior UX pass, 2026-11-30, after the owner rejected nested cards with a full-width Delete button per child). Each row has a red scope eyebrow and one line of help on the left, and content-width **outlined** red buttons (`adm-quiet-danger`) on the right. Solid red is kept for the final confirm and hold. Rows stack at ≤640px.
  1. *This child · Kepler*: **Reset This Child's Progress** (unchanged, 2 s hold).
  2. *One child*: **pick-then-act**. A `Choose a child` select (full names) + one **Delete child** button that stays disabled until a child is chosen, so a mis-tap can't hit the wrong child. Same confirm and 2 s hold; deleting the active child still returns to the picker.
  3. *Whole family*: **Delete Family Account** opens `#admin-delete-family-dialog`.
- **Delete dialog** (stacked over Admin like `#admin-restore-dialog`). A one-line lead ("This permanently deletes <email> and everything in it. Every device will be signed out.") and a 3-item list of what goes (*N charts: names* / Pokémon, badges, Vault stars and rewards / the Parent PIN and the sign-in account). It offers the backup copy and has a password field. The hold button carries its own instruction as a second line (UX Rule 10): *"Type the password first"* while disabled, *"Press and hold for 5 seconds"* once a password is typed (owner, 2026-11-30: a separate hint under the password field didn't read as belonging to the button). *"It can't be undone"* sits in the lead sentence. Backdrop, Escape and Cancel close it without deleting.
- **Delete order** (`deleteFamilyAccount` in firebase.js): re-authenticate → `deleteDoc(users/{uid})` → `deleteUser`. The doc goes first because the security rules only let the signed-in owner delete it. If `deleteUser` fails after the doc is gone, the dialog says so and a retry finishes (deleting a missing doc succeeds).
- **This device after delete:** the pending cloud save is dropped, listener updates are ignored while deleting, `localStorage` is cleared and the page reloads to the sign-in screen.
- **Other devices** keep their session until the token expires (up to about an hour). Normal saves (`updateDoc` / guarded transactions) and the PIN backfill (`ensureFamilyPasscodeInCloud` returns early on a missing doc) cannot re-create the doc. Only explicit parent actions (Add child, family restore) can.
- **Offline:** "No internet connection" and nothing changes.

### 8.3 Tests

- **TC151, sign out:** the button is in the Family sign-in card and is disabled when signed out; the picker has no Sign Out; confirm → sign-out called once and Admin closes; Stay signed in does nothing.
- **TC152, collapsed section and delete:** the section is closed on open and holds Reset, the per-child deletes and Delete family; the Family rows have no Delete; the hold button is disabled until a password is typed; a wrong password shows the error and nothing is deleted; a tap never deletes; a full hold deletes once, then clears local data and reloads; offline is refused; the backup button calls the family export.
- Existing tests that clicked Sign Out on the picker or Delete on a Family row move to the new locations.
