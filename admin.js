import { 
  state, 
  saveState, 
  loadState, 
  runStateDiagnostics,
  replaceState,
  ADMIN_PASSWORD,
  DAYS,
  getStageInfo,
  getRewardsView,
  setRewardsView
} from './state.js';
import { formatLocalDate } from './date_utils.js';
import { applyHoliday, normalizeHoliday, getActiveHoliday } from './holidays.js';
import { isBackdropClick, bindBackdropDismiss } from './modal_backdrop.js';
import { showInlineRewards, isInlineRewardsDirty, saveInlineRewards, discardInlineRewards } from './rewards_admin.js';

let appCallbacks = {
  renderState: () => {},
  showCustomConfirm: () => {},
  showCustomNotification: () => {},
  renderAdminProfilesList: () => {},
  exportCloudData: async () => { return null; },
  importCloudData: async () => {},
  wipeData: async () => {},
  reload: () => location.reload(),
  getActiveProfileName: () => null
};

function renderState(...args) {
  appCallbacks.renderState(...args);
}

function showCustomConfirm(...args) {
  return appCallbacks.showCustomConfirm(...args);
}

function showCustomNotification(...args) {
  appCallbacks.showCustomNotification(...args);
}

/** Flags a #confirm-modal call as an Admin surface (admin button dialect). */
const ADMIN_SURFACE = { surface: 'admin' };

/**
 * Rule 11: Admin errors and warnings get a neutral "Got it" CTA in the admin
 * secondary style (never "Awesome!", never the disabled-looking .greyed-out).
 * Each notification is a fresh body-level node, so the class can't leak.
 */
export function adminNotice(title, message) {
  appCallbacks.showCustomNotification(title, message, null, false, null, 'adm-surface', 'Got it', 'adm-secondary');
}

/* ---------------------------------------------------------------------------
 * Toast (PRD v2.0 §11.5): routine success only. Body-level `.notif-modal.toast`
 * that keeps the h2 / .notif-body-text / .notif-close-btn contract (TC1/TC58),
 * role=status, no backdrop, 4s auto-dismiss paused on hover/focus, and a new
 * toast replaces the previous one. Errors stay modal (adminNotice).
 * ------------------------------------------------------------------------- */
const TOAST_MS = 4000;
let activeToast = null;

export function showAdminToast(title, message) {
  if (activeToast) activeToast.dismiss(true);

  const el = document.createElement('div');
  el.className = 'modal notif-modal toast adm-surface';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.innerHTML = `
    <div class="modal-content">
      <h2></h2>
      <div class="notif-body-text"></div>
      <button type="button" class="pixel-btn notif-close-btn adm-tertiary" aria-label="Dismiss">OK</button>
    </div>`;
  el.querySelector('h2').textContent = title;
  el.querySelector('.notif-body-text').textContent = message;
  document.body.appendChild(el);

  let timer = null;
  let removed = false;
  const toast = {
    dismiss(immediate) {
      if (removed) return;
      removed = true;
      clearTimeout(timer);
      if (activeToast === toast) activeToast = null;
      el.classList.add('hidden');
      if (immediate) el.remove();
      else setTimeout(() => el.remove(), 300);
    }
  };
  const arm = () => { clearTimeout(timer); timer = setTimeout(() => toast.dismiss(false), TOAST_MS); };
  const pause = () => clearTimeout(timer);
  el.addEventListener('mouseenter', pause);
  el.addEventListener('mouseleave', arm);
  el.addEventListener('focusin', pause);
  el.addEventListener('focusout', arm);
  el.querySelector('.notif-close-btn').addEventListener('click', () => toast.dismiss(false));
  activeToast = toast;
  arm();
  return el;
}

/* ---------------------------------------------------------------------------
 * Inline "Saved ✓" for auto-saving Settings controls (aria-live=polite, 2s).
 * ------------------------------------------------------------------------- */
function refreshRewardsViewSelect() {
  const select = document.getElementById('admin-rewards-view-select');
  if (select) select.value = state.pendingRewardsView !== undefined ? state.pendingRewardsView : getRewardsView();
}

function flashAdminSaved(fromEl) {
  const card = fromEl && fromEl.closest('.adm-card');
  const status = card && card.querySelector('[data-admin-saved-status]');
  if (!status) return;
  status.textContent = 'Saved ✓';
  status.classList.add('is-visible');
  clearTimeout(status._admTimer);
  status._admTimer = setTimeout(() => {
    status.classList.remove('is-visible');
    status.textContent = '';
  }, 2000);
}

/* ---------------------------------------------------------------------------
 * Backup code dialog (#admin-restore-dialog): replaces window.prompt() for
 * "Restore from code…" (read mode) and the clipboard-failure fallback (copy
 * mode). `validate(code)` returns {ok:true, value} or {ok:false, title, message};
 * the dialog shows errors inline and stays open. Test seam: with a mock set,
 * the dialog is bypassed and errors fall back to adminNotice (TC16/TC24).
 * ------------------------------------------------------------------------- */
let readBackupCodeMock = null;
let backupDialogState = null;

export function setReadBackupCodeMock(fn) {
  readBackupCodeMock = typeof fn === 'function' ? fn : null;
}

function readBackupCode({ title, description, validate }) {
  if (readBackupCodeMock) {
    const code = readBackupCodeMock();
    if (!code) return Promise.resolve(null);
    const result = validate(String(code).trim());
    if (!result.ok) {
      adminNotice(result.title, result.message);
      return Promise.resolve(null);
    }
    return Promise.resolve(result.value);
  }
  return openBackupDialog({ mode: 'read', title, description, validate });
}

function showBackupCode({ title, description, code }) {
  return openBackupDialog({ mode: 'copy', title, description, code });
}

function backupDialogEls() {
  return {
    dialog: document.getElementById('admin-restore-dialog'),
    title: document.getElementById('admin-restore-title'),
    desc: document.getElementById('admin-restore-desc'),
    input: document.getElementById('admin-restore-input'),
    error: document.getElementById('admin-restore-error'),
    submit: document.getElementById('admin-restore-submit-btn'),
    cancel: document.getElementById('admin-restore-cancel-btn')
  };
}

function openBackupDialog(opts) {
  const els = backupDialogEls();
  if (!els.dialog) return Promise.resolve(null);
  if (backupDialogState) closeBackupDialog(null);
  const copyMode = opts.mode === 'copy';
  els.title.textContent = opts.title;
  els.desc.textContent = opts.description || '';
  els.input.value = copyMode ? (opts.code || '') : '';
  els.input.readOnly = copyMode;
  els.error.textContent = '';
  els.error.classList.add('hidden');
  els.submit.textContent = copyMode ? 'Done' : 'Restore';
  els.cancel.classList.toggle('hidden', copyMode);
  els.dialog.dataset.mode = opts.mode;
  const returnFocus = document.activeElement;
  els.dialog.classList.remove('hidden');
  return new Promise(resolve => {
    backupDialogState = { ...opts, resolve, returnFocus };
    setTimeout(() => {
      if (!backupDialogState) return;
      els.input.focus();
      if (copyMode) els.input.select();
    }, 30);
  });
}

function submitBackupDialog() {
  const st = backupDialogState;
  if (!st) return;
  if (st.mode === 'copy') {
    closeBackupDialog(true);
    return;
  }
  const els = backupDialogEls();
  const code = els.input.value.trim();
  const result = code
    ? st.validate(code)
    : { ok: false, message: 'Paste a backup code first.' };
  if (!result.ok) {
    els.error.textContent = result.message;
    els.error.classList.remove('hidden');
    els.input.focus();
    return;
  }
  closeBackupDialog(result.value);
}

function closeBackupDialog(value) {
  const st = backupDialogState;
  backupDialogState = null;
  const els = backupDialogEls();
  if (els.dialog) els.dialog.classList.add('hidden');
  if (els.input) els.input.value = '';
  if (!st) return;
  if (st.returnFocus && st.returnFocus.isConnected && typeof st.returnFocus.focus === 'function') {
    st.returnFocus.focus();
  }
  st.resolve(value);
}

function bindBackupDialog() {
  const els = backupDialogEls();
  if (!els.dialog) return;
  els.submit.addEventListener('click', submitBackupDialog);
  els.cancel.addEventListener('click', () => closeBackupDialog(null));
  els.dialog.addEventListener('click', (e) => {
    if (isBackdropClick(e, els.dialog)) closeBackupDialog(null);
  });
}

/* ---------------------------------------------------------------------------
 * Focus management: Tab stays inside the top-most admin layer. Layers above
 * Admin that belong to other flows (passcode, add child) are left alone.
 * ------------------------------------------------------------------------- */
const FOCUSABLE = 'button, [href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])';

/* ---------------------------------------------------------------------------
 * Hold-to-confirm (Rule 6, PRD v2.0 Q12) — Delete child and Reset progress
 * ONLY. Pointer (mouse / touch / pen) or keyboard (Space / Enter held) arms a
 * CSS fill that is visible from the first frame; releasing, leaving or
 * blurring early cancels. A plain click never confirms; it calls onHint.
 * Tests set the duration with setHoldDurationMock(0), which makes the
 * confirm a normal click (the {hold:0} override, §11.6 #5).
 * ------------------------------------------------------------------------- */
let holdDurationOverride = null;

export function setHoldDurationMock(ms) {
  holdDurationOverride = typeof ms === 'number' ? ms : null;
}

export function resolveHoldMs(ms) {
  return holdDurationOverride !== null ? holdDurationOverride : ms;
}

const HOLD_HANDLERS = ['onpointerdown', 'onpointerup', 'onpointerleave', 'onpointercancel',
  'oncontextmenu', 'onkeydown', 'onkeyup', 'onblur'];

/** Arms `button` as a hold target. Returns a detach function. */
export function holdToConfirm(button, ms, onDone, { onHint } = {}) {
  let timer = 0;
  let done = false;
  const isHoldKey = e => e.key === ' ' || e.key === 'Enter';
  const cancel = () => {
    if (timer) {
      clearTimeout(timer);
      timer = 0;
    }
    button.classList.remove('is-holding');
  };
  const finish = () => {
    timer = 0;
    done = true;
    button.classList.remove('is-holding');
    button.classList.add('is-held');
    onDone();
  };
  const begin = () => {
    if (done || timer) return;
    // Restart the CSS animation from frame 0 even after an early release.
    button.classList.remove('is-holding');
    void button.offsetWidth;
    button.classList.add('is-holding');
    timer = setTimeout(finish, ms);
  };
  button.classList.add('adm-hold-btn');
  button.onpointerdown = (e) => {
    if (typeof e.button === 'number' && e.button !== 0) return;
    begin();
  };
  button.onpointerup = cancel;
  button.onpointerleave = cancel;
  button.onpointercancel = cancel;
  button.oncontextmenu = (e) => e.preventDefault(); // long-press menu on tablets
  button.onkeydown = (e) => {
    if (!isHoldKey(e)) return;
    e.preventDefault(); // no click activation from Enter / Space
    if (!e.repeat) begin();
  };
  button.onkeyup = (e) => {
    if (!isHoldKey(e)) return;
    e.preventDefault();
    cancel();
  };
  button.onblur = cancel;
  button.onclick = (e) => {
    e.preventDefault();
    if (!done && typeof onHint === 'function') onHint();
  };
  return () => {
    cancel();
    HOLD_HANDLERS.forEach(k => { button[k] = null; });
    button.onclick = null;
    button.classList.remove('adm-hold-btn', 'is-held');
  };
}

function isShown(id) {
  const el = document.getElementById(id);
  return !!el && !el.classList.contains('hidden');
}

function topAdminLayer() {
  if (!adminModal || adminModal.classList.contains('hidden')) return null;
  if (isShown('password-modal') || isShown('add-profile-modal')) return null;
  if (isShown('admin-restore-dialog')) return document.getElementById('admin-restore-dialog');
  if (isShown('admin-delete-family-dialog')) return document.getElementById('admin-delete-family-dialog');
  if (isShown('admin-emoji-dialog')) return document.getElementById('admin-emoji-dialog');
  const confirmEl = document.getElementById('confirm-modal');
  if (confirmEl && !confirmEl.classList.contains('hidden')) {
    return confirmEl.getAttribute('data-surface') === 'admin' ? confirmEl : null;
  }
  if (document.querySelector('.notif-modal:not(.hidden):not(.toast)')) return null;
  if (isShown('edit-rewards-modal')) return document.getElementById('edit-rewards-modal');
  return adminModal;
}

function trapAdminFocus(e) {
  const layer = topAdminLayer();
  if (!layer) return;
  const items = [...layer.querySelectorAll(FOCUSABLE)]
    .filter(el => !el.disabled && el.tabIndex !== -1 && el.getClientRects().length > 0);
  if (items.length === 0) return;
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  if (!layer.contains(active)) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  } else if (e.shiftKey && active === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
}

/** A higher layer is open above Admin: Escape must not close Admin under it (X16). */
function isLayerAboveAdminOpen() {
  const open = id => {
    const el = document.getElementById(id);
    return !!el && !el.classList.contains('hidden');
  };
  return open('confirm-modal') || open('edit-rewards-modal') || open('password-modal') ||
    open('add-profile-modal') || open('admin-restore-dialog') || open('admin-emoji-dialog') ||
    open('admin-delete-family-dialog') ||
    !!document.querySelector('.notif-modal:not(.hidden):not(.toast)');
}

// DOM elements cache
let adminBtn = null;
let adminModal = null;
let passwordModal = null;
let passwordInput = null;
let passwordSubmitBtn = null;
let passwordCancelBtn = null;
let passwordError = null;

let adminDiagnosticsBtn = null;
let adminExportBtn = null;
let adminImportBtn = null;
let adminCloudExportBtn = null;
let adminCloudImportBtn = null;
let adminWipeBtn = null;
let adminForceUpdateBtn = null;
let closeAdminModalBtn = null;
let adminAddTaskBtn = null;
let adminSaveTasksBtn = null;
let passwordSuccessCallback = null;

/* ---------------------------------------------------------------------------
 * Parent PIN (docs/prd_parent_pin_and_family_signin.md)
 *
 * ONE family-wide secret. The source of truth is the doc-level
 * users/{uid}.adminPassword field, pushed in by app.js from the profiles
 * snapshot via setFamilyPasscode(). There are no per-child copies any more:
 * they drifted (new children seeded with "zxcv", per-child restores, stale
 * whole-state writes), stopped being written in §7 Phase 2, and were removed
 * by the V20 migration in Phase 3. Raw copies in old family codes are only
 * read by resolveLegacyFamilyPasscode / normalizeFamilyBackup below.
 *
 * A 4–6 digit value switches the prompt to the on-screen number keypad. Any
 * other value (the old "zxcv" default or a custom text passcode) keeps the
 * legacy text field until the parent sets a PIN in Admin › Family.
 * ------------------------------------------------------------------------- */
const PIN_PATTERN = /^\d{4,6}$/;
const PIN_MAX_LENGTH = 6;
let familyPasscode = null;

/** Called by app.js with the doc-level value (or null on sign-out). */
export function setFamilyPasscode(value) {
  familyPasscode = (typeof value === 'string' && value) ? value : null;
  refreshPinStatus();
}

/** The family passcode every gate checks: family doc → legacy default. */
export function getParentPasscode() {
  return familyPasscode || ADMIN_PASSWORD;
}

export function isPinPasscode(value) {
  return PIN_PATTERN.test(String(value || ''));
}

/**
 * Picks the family passcode from legacy per-child copies, for families whose
 * doc has no users/{uid}.adminPassword yet (prd_parent_pin_and_family_signin.md
 * §7.2). Pure. `profiles` is [{ id, updatedAt, state }] (the shape the profiles
 * snapshot delivers). Returns null when there is nothing worth writing:
 *   1. ignore empty / non-string copies and the template default ("zxcv"),
 *   2. prefer a 4–6 digit PIN over a text passcode,
 *   3. then the value most children share,
 *   4. then the copy on the most recently updated profile.
 */
export function resolveLegacyFamilyPasscode(profiles) {
  if (!Array.isArray(profiles)) return null;
  const tally = new Map();
  profiles.forEach(p => {
    const value = p && p.state ? p.state.adminPassword : null;
    if (typeof value !== 'string' || !value || value === ADMIN_PASSWORD) return;
    const stamp = Date.parse(p.updatedAt) || 0;
    const entry = tally.get(value) || { value, count: 0, newest: 0 };
    entry.count += 1;
    entry.newest = Math.max(entry.newest, stamp);
    tally.set(value, entry);
  });
  const ranked = [...tally.values()].sort((a, b) =>
    (Number(isPinPasscode(b.value)) - Number(isPinPasscode(a.value))) ||
    (b.count - a.count) ||
    (b.newest - a.newest));
  return ranked.length ? ranked[0].value : null;
}

/**
 * Family restore (§7.1 R4): a code that carries the doc-level PIN restores it
 * (D4). A code without one gets a PIN derived from its own child copies, else
 * keeps the current family PIN, so restoring an old code never silently
 * reverts the family to "zxcv". Returns a new object; `parsed` is untouched.
 */
export function normalizeFamilyBackup(parsed) {
  if (!parsed || typeof parsed !== 'object') return parsed;
  if (typeof parsed.adminPassword === 'string' && parsed.adminPassword) return parsed;
  const profiles = Object.keys(parsed.profiles || {}).map(id => ({ id, ...parsed.profiles[id] }));
  const pin = resolveLegacyFamilyPasscode(profiles) || familyPasscode;
  if (!pin) return parsed;
  return { ...parsed, adminPassword: pin };
}

function isPinPromptMode() {
  return Boolean(passwordModal && passwordModal.classList.contains('pin-mode'));
}

/** Puts #password-modal into keypad (PIN) or legacy text mode. */
function applyPasswordPromptMode() {
  if (!passwordModal || !passwordInput) return;
  const pinMode = isPinPasscode(getParentPasscode());
  passwordModal.classList.toggle('pin-mode', pinMode);
  // inputmode="none" keeps the tablet's soft keyboard from covering the keypad
  // while a physical keyboard can still type digits.
  passwordInput.setAttribute('inputmode', pinMode ? 'none' : 'text');
  if (pinMode) {
    passwordInput.setAttribute('maxlength', String(PIN_MAX_LENGTH));
  } else {
    passwordInput.removeAttribute('maxlength');
  }
  passwordInput.placeholder = pinMode ? 'PIN' : 'Passcode';
  passwordInput.setAttribute('aria-label', pinMode ? 'Parent PIN' : 'Parent passcode');
  const keypad = document.getElementById('password-keypad');
  if (keypad) keypad.classList.toggle('hidden', !pinMode);
  const legacyHint = document.getElementById('password-legacy-hint');
  if (legacyHint) legacyHint.classList.toggle('hidden', pinMode);
}

/** Auto-submits once the typed PIN reaches the stored PIN's length. */
function maybeAutoSubmitPin() {
  if (!isPinPromptMode() || !passwordInput) return;
  if (passwordInput.value.length === getParentPasscode().length) {
    handlePasswordSubmit();
  }
}

function pressPinKey(key) {
  if (!passwordInput) return;
  let value = passwordInput.value;
  if (key === 'back') {
    value = value.slice(0, -1);
  } else if (key === 'clear') {
    value = '';
  } else if (/^\d$/.test(key) && value.length < PIN_MAX_LENGTH) {
    value += key;
  }
  passwordInput.value = value;
  if (passwordError) passwordError.classList.add('hidden');
  passwordInput.focus({ preventScroll: true });
  maybeAutoSubmitPin();
}

/**
 * Family card status lines:
 *  - #admin-pin-scope says whether the PIN is saved on the family account
 *    (the doc-level field), so a parent can check it from any device without
 *    the Firebase console (§7 Phase 3). Hidden when the device isn't signed in.
 *  - #admin-pin-status nudges legacy-passcode families to set a PIN.
 */
function refreshPinStatus() {
  const status = document.getElementById('admin-pin-status');
  if (status) status.classList.toggle('hidden', isPinPasscode(getParentPasscode()));
  const scope = document.getElementById('admin-pin-scope');
  if (!scope) return;
  const signedIn = Boolean(appCallbacks.getFamilyEmail && appCallbacks.getFamilyEmail());
  const saved = Boolean(familyPasscode);
  scope.classList.toggle('hidden', !saved && !signedIn);
  scope.classList.toggle('is-saved', saved);
  scope.classList.toggle('is-not-saved', !saved && signedIn);
  scope.textContent = saved
    ? '✓ PIN saved for the whole family'
    : 'Not saved for the whole family yet. Set a PIN below to save it.';
}

/* ---------------------------------------------------------------------------
 * Forgot PIN? (prd_parent_pin_and_family_signin.md §7, Phase 1)
 *
 * Proving the family sign-in password (re-authentication, no password change)
 * opens Admin › Family so the parent can set a new PIN. The kids don't know the
 * family password, so the speed-bump threat model (§4) holds. Always offered; on
 * a device that isn't signed in it explains that and hands off to Family
 * sign-in instead. Offline errors map to calm copy.
 * ------------------------------------------------------------------------- */
function isForgotPinMode() {
  return Boolean(passwordModal && passwordModal.classList.contains('forgot-mode'));
}

function isFamilySignedIn() {
  return Boolean(appCallbacks.getFamilyEmail && appCallbacks.getFamilyEmail());
}

function setForgotPinMode(on) {
  if (!passwordModal) return;
  const signedIn = isFamilySignedIn();
  passwordModal.classList.toggle('forgot-mode', on);
  passwordModal.classList.toggle('forgot-signed-out', on && !signedIn);
  const panel = document.getElementById('password-forgot-panel');
  if (panel) panel.classList.toggle('hidden', !on);
  const forgotInput = document.getElementById('password-forgot-input');
  const forgotError = document.getElementById('password-forgot-error');
  if (forgotInput) forgotInput.value = '';
  if (forgotError) {
    forgotError.textContent = '';
    forgotError.classList.add('hidden');
  }
  if (passwordError) passwordError.classList.add('hidden');
  if (passwordSubmitBtn) passwordSubmitBtn.textContent = on ? (signedIn ? 'Reset PIN' : 'Sign in') : 'Unlock';
  const title = document.getElementById('password-title');
  if (title) title.textContent = on ? 'Forgot PIN? 🔑' : 'Parent PIN 🔑';
  // The prompt is already open here, so focus at once (no open animation to wait for).
  if (on) {
    const target = signedIn ? forgotInput : passwordSubmitBtn;
    if (target) target.focus();
  }
}

async function handleForgotPinSubmit() {
  // Not signed in: there's no family password to check here, so hand off to
  // Family sign-in. After signing in, Forgot PIN? offers the reset.
  if (!isFamilySignedIn()) {
    passwordSuccessCallback = null;
    setForgotPinMode(false);
    passwordModal.classList.add('hidden');
    if (appCallbacks.openFamilyLogin) appCallbacks.openFamilyLogin();
    return;
  }
  const forgotInput = document.getElementById('password-forgot-input');
  const forgotError = document.getElementById('password-forgot-error');
  const showError = (msg) => {
    if (!forgotError) return;
    forgotError.textContent = msg;
    forgotError.classList.remove('hidden');
    if (forgotInput) forgotInput.focus();
  };
  const password = forgotInput ? forgotInput.value : '';
  if (!password) {
    showError('Enter the family sign-in password.');
    return;
  }
  if (!appCallbacks.reauthenticateFamily) {
    showError(describeAuthError({ code: 'auth/no-current-user' }, 'reauth'));
    return;
  }
  if (passwordSubmitBtn) passwordSubmitBtn.disabled = true;
  try {
    await appCallbacks.reauthenticateFamily(password);
  } catch (err) {
    console.error('Forgot PIN re-authentication failed:', err);
    if (forgotInput) forgotInput.value = '';
    showError(describeAuthError(err, 'reauth'));
    return;
  } finally {
    if (passwordSubmitBtn) passwordSubmitBtn.disabled = false;
  }
  // Verified: the gated action is NOT run; the parent lands on the PIN card.
  passwordSuccessCallback = null;
  setForgotPinMode(false);
  passwordModal.classList.add('hidden');
  openAdminPanel();
  showAdminSection('children');
  const pinInput = document.getElementById('admin-new-passcode-input');
  if (pinInput) {
    if (typeof pinInput.scrollIntoView === 'function') pinInput.scrollIntoView({ block: 'center' });
    pinInput.focus({ preventScroll: true });
  }
  showAdminToast('Set a new PIN 🔑', 'Family password confirmed. Choose a new Parent PIN below.');
}

export function promptParentPassword(onSuccess, customDescription = 'Enter the Parent PIN to open Admin.') {
  passwordSuccessCallback = onSuccess;
  setForgotPinMode(false);
  applyPasswordPromptMode();
  if (passwordInput) passwordInput.value = '';
  if (passwordError) passwordError.classList.add('hidden');
  
  const descEl = document.getElementById('password-prompt-desc');
  if (descEl) {
    descEl.textContent = customDescription;
  }
  
  if (passwordModal) {
    passwordModal.classList.remove('hidden');
    setTimeout(() => passwordInput.focus(), 50);
  }
}

export function initAdmin(callbacks) {
  if (callbacks) {
    appCallbacks = { ...appCallbacks, ...callbacks };
  }
  adminBtn = document.getElementById('admin-btn');
  adminModal = document.getElementById('admin-modal');
  passwordModal = document.getElementById('password-modal');
  passwordInput = document.getElementById('password-input');
  passwordSubmitBtn = document.getElementById('password-submit-btn');
  passwordCancelBtn = document.getElementById('password-cancel-btn');
  passwordError = document.getElementById('password-error');

  adminDiagnosticsBtn = document.getElementById('admin-diagnostics-btn');
  adminExportBtn = document.getElementById('admin-export-btn');
  adminImportBtn = document.getElementById('admin-import-btn');
  adminCloudExportBtn = document.getElementById('admin-cloud-export-btn');
  adminCloudImportBtn = document.getElementById('admin-cloud-import-btn');
  adminWipeBtn = document.getElementById('admin-wipe-btn');
  adminForceUpdateBtn = document.getElementById('admin-force-update-btn');
  closeAdminModalBtn = document.getElementById('close-admin-modal-btn');
  const closeAdminHeaderBtn = document.getElementById('close-admin-header-btn');
  adminAddTaskBtn = document.getElementById('admin-add-task-btn');
  adminSaveTasksBtn = document.getElementById('admin-save-tasks-btn');

  if (adminBtn) {
    adminBtn.addEventListener('click', () => {
      promptParentPassword(() => {
        openAdminPanel();
      });
    });
  }

  // Left-nav switching: toggles .hidden / aria-selected only, never re-renders a
  // pane (unsaved #admin-tasks-list edits must survive a tab switch).
  const adminNav = document.getElementById('admin-nav');
  if (adminNav) {
    adminNav.addEventListener('click', (e) => {
      const btn = e.target.closest('.admin-nav-btn');
      if (!btn || !adminNav.contains(btn)) return;
      showAdminSection(btn.dataset.adminSection);
      if (typeof btn.scrollIntoView === 'function') {
        btn.scrollIntoView({ inline: 'nearest', block: 'nearest' });
      }
    });
    // Arrow keys move between tabs (both orientations, since the rail becomes
    // top tabs on portrait tablets and phones); Home/End jump to the ends.
    // Activation follows focus: switching panes never re-renders.
    adminNav.addEventListener('keydown', (e) => {
      const btn = e.target.closest('.admin-nav-btn');
      if (!btn) return;
      const tabs = [...adminNav.querySelectorAll('.admin-nav-btn')];
      const i = tabs.indexOf(btn);
      let next = null;
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') next = tabs[(i + 1) % tabs.length];
      else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') next = tabs[(i - 1 + tabs.length) % tabs.length];
      else if (e.key === 'Home') next = tabs[0];
      else if (e.key === 'End') next = tabs[tabs.length - 1];
      if (!next) return;
      e.preventDefault();
      showAdminSection(next.dataset.adminSection);
      next.focus();
      if (typeof next.scrollIntoView === 'function') {
        next.scrollIntoView({ inline: 'nearest', block: 'nearest' });
      }
    });
  }

  // + Add child (Family): opens the add-child sheet over Admin with no second
  // passcode prompt, and never switches the active profile (Q9).
  const addChildBtn = document.getElementById('admin-add-child-btn');
  if (addChildBtn) {
    addChildBtn.addEventListener('click', () => {
      if (appCallbacks.openAddChild) appCallbacks.openAddChild();
    });
  }

  if (passwordSubmitBtn) {
    passwordSubmitBtn.addEventListener('click', handlePasswordSubmit);
  }
  if (passwordInput) {
    passwordInput.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') {
        handlePasswordSubmit();
      }
    });
    // PIN mode: digits only (physical keyboards and paste), then auto-submit.
    passwordInput.addEventListener('input', () => {
      if (!isPinPromptMode()) return;
      const digits = passwordInput.value.replace(/\D/g, '').slice(0, PIN_MAX_LENGTH);
      if (digits !== passwordInput.value) passwordInput.value = digits;
      if (passwordError) passwordError.classList.add('hidden');
      maybeAutoSubmitPin();
    });
  }
  const forgotPinBtn = document.getElementById('password-forgot-btn');
  if (forgotPinBtn) {
    forgotPinBtn.addEventListener('click', () => setForgotPinMode(true));
  }
  const forgotPinInput = document.getElementById('password-forgot-input');
  if (forgotPinInput) {
    forgotPinInput.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') handleForgotPinSubmit();
    });
  }
  const pinKeypad = document.getElementById('password-keypad');
  if (pinKeypad) {
    pinKeypad.addEventListener('click', (e) => {
      const key = e.target.closest('.pin-key');
      if (!key || !pinKeypad.contains(key)) return;
      pressPinKey(key.dataset.key);
    });
  }
  if (passwordCancelBtn) {
    passwordCancelBtn.addEventListener('click', () => {
      passwordModal.classList.add('hidden');
    });
  }
  // Nothing to lose in a passcode prompt: the backdrop is Cancel.
  bindBackdropDismiss(passwordModal, () => passwordCancelBtn && passwordCancelBtn.click());

  if (closeAdminModalBtn) {
    closeAdminModalBtn.addEventListener('click', () => requestCloseAdmin());
  }

  if (closeAdminHeaderBtn) {
    closeAdminHeaderBtn.addEventListener('click', () => requestCloseAdmin());
  }

  if (adminModal) {
    adminModal.addEventListener('click', (e) => {
      if (isBackdropClick(e, adminModal)) {
        requestCloseAdmin();
      }
    });
  }

  // Registered on document (not window): app.js's window-level Escape handler
  // (showcase modal / Exception Mode) keeps its own precedence. Minimal layer
  // stack: a confirm, notification, rewards editor or passcode prompt open above
  // Admin owns Escape, so Admin never closes underneath it (X16).
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && backupDialogState) {
      closeBackupDialog(null);
      return;
    }
    if (e.key === 'Escape' && isShown('admin-delete-family-dialog')) {
      closeDeleteFamilyDialog();
      return;
    }
    // Parent PIN prompt: Escape = Cancel (like its backdrop). Stop here so the
    // layer under it (Admin, or the profile picker's window handler) stays open.
    if (e.key === 'Escape' && passwordModal && !passwordModal.classList.contains('hidden')) {
      e.stopPropagation();
      if (passwordCancelBtn) passwordCancelBtn.click();
      return;
    }
    if (e.key === 'Escape' && isUnsavedGuardOpen()) {
      // Guard-specific: Esc = Keep editing. Other admin confirms keep X16.
      document.getElementById('confirm-no-btn').click();
      return;
    }
    if (e.key === 'Tab') {
      trapAdminFocus(e);
      return;
    }
    if (e.key !== 'Escape' || !adminModal || adminModal.classList.contains('hidden')) return;
    if (isLayerAboveAdminOpen()) return;
    // Inline edits that own Escape (reward rename) stop propagation before
    // this runs; anything else closes Admin, and the guard protects a draft.
    requestCloseAdmin();
  });

  // Android back / browser back (PRD v2.0 §11.6 #7): Admin owns one history
  // entry while open, so Back closes Admin (through the guard) instead of
  // leaving the installed PWA.
  window.addEventListener('popstate', handleAdminPopState);

  bindBackupDialog();
  bindDeleteFamily();

  // Auto-saving Settings controls confirm inline instead of with a blocking
  // modal. Week Start is confirm-gated and reports through its own status badge.
  ['admin-parent-grace-select', 'admin-lock-past-days-toggle', 'admin-timezone-select', 'admin-idle-timeout-select']
    .forEach(id => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('change', () => flashAdminSaved(el));
    });

  window.addEventListener('online', refreshReloadAvailability);
  window.addEventListener('offline', refreshReloadAvailability);
  refreshReloadAvailability();

  if (adminDiagnosticsBtn) {
    adminDiagnosticsBtn.addEventListener('click', () => {
      const { issues, fixed } = runStateDiagnostics();
      if (fixed.length > 0) {
        renderState(true);
      }
      
      const issueList = issues.map(i => `• ${i}`).join('\n');
      const fixList = fixed.map(f => `• ${f}`).join('\n');
      
      showCustomNotification(
        "🛠️ DIAGNOSTICS COMPLETE 🛠️",
        fixed.length > 0 
          ? `Diagnostics found and fixed ${fixed.length} issues:\n\nISSUES:\n${issueList}\n\nFIXES:\n${fixList}`
          : `Diagnostics run complete! No issues found. System state is healthy.`,
        'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/max-repel.png'
      );
    });
  }

  if (adminExportBtn) {
    adminExportBtn.addEventListener('click', exportState);
  }
  if (adminImportBtn) {
    adminImportBtn.addEventListener('click', importState);
  }
  if (adminCloudExportBtn) {
    adminCloudExportBtn.addEventListener('click', exportCloudState);
  }
  if (adminCloudImportBtn) {
    adminCloudImportBtn.addEventListener('click', importCloudState);
  }
  if (adminForceUpdateBtn) {
    adminForceUpdateBtn.addEventListener('click', forceAppUpdate);
  }
  if (adminWipeBtn) {
    adminWipeBtn.addEventListener('click', () => {
      // Resets ONLY the active child (see wipeActiveChildProgress in app.js).
      const childName = state.childName || 'this child';
      const wipeConfirmHtml = `
        <div class="confirm-detail">
          <div class="schedule-hero-card danger">
            <div class="schedule-hero-label">🚨 RESET PROGRESS</div>
            <div class="schedule-hero-main">${childName}</div>
          </div>
          <div class="transition-warning-callout danger">
            <div class="transition-callout-title">⚠️ Cannot Be Undone</div>
            <div class="transition-callout-desc">This resets ${childName}'s levels, partner Pokémon, XP, badges, stars, and chart history back to the start. ${childName}'s activities, rewards, and settings are kept, and other children are not affected. This cannot be undone.</div>
          </div>
        </div>
      `;
      showCustomConfirm(
        "Wipe All Progress? 🚨",
        wipeConfirmHtml,
        async () => {
          try {
            if (appCallbacks.wipeData) {
              await appCallbacks.wipeData();
            } else {
              localStorage.clear();
            }
            appCallbacks.reload();
          } catch (err) {
            adminNotice("Wipe Failed ❌", err.message);
          }
        },
        null,
        `Reset ${childName}`,
        "Cancel",
        "pixel-btn danger",
        "pixel-btn greyed-out",
        { ...ADMIN_SURFACE, hold: 2000 }
      );
    });
  }

  if (adminAddTaskBtn) {
    adminAddTaskBtn.addEventListener('click', addNewTask);
  }
  if (adminSaveTasksBtn) {
    adminSaveTasksBtn.addEventListener('click', () => {
      const hadFocus = isFocusInSaveBar();
      if (saveAdminTasks() && hadFocus) focusAfterSaveBar();
    });
  }
  const discardTasksBtn = document.getElementById('admin-discard-tasks-btn');
  if (discardTasksBtn) {
    discardTasksBtn.addEventListener('click', () => {
      const hadFocus = isFocusInSaveBar();
      renderAdminTasksList();
      if (hadFocus) focusAfterSaveBar();
    });
  }
  const tasksList = document.getElementById('admin-tasks-list');
  if (tasksList) {
    // Dirty = draft differs from saved state, recomputed on every edit (typing
    // a name back to its saved value makes the draft clean again).
    tasksList.addEventListener('input', refreshActivitiesDirty);
    tasksList.addEventListener('change', refreshActivitiesDirty);
  }
  bindEmojiPicker();

  const chartStyleCard = document.getElementById('admin-chart-style-placeholder');
  if (chartStyleCard) {
    chartStyleCard.addEventListener('change', (e) => {
      const radio = e.target.closest('input[name="admin-chart-style"]');
      if (!radio) return;
      const val = radio.value === 'big-buttons' ? 'big-buttons' : 'standard';
      if (state.chartStyle !== val) {
        state.chartStyle = val;
        saveState();
        renderState(true);
      }
      flashAdminSaved(radio);
    });
  }

  // Rewards view (prd_simplified_chart_style.md §10.7). Under Big Buttons only;
  // renderState shows/hides the row and syncs the dropdown and status line.
  const rewardsViewSelect = document.getElementById('admin-rewards-view-select');
  if (rewardsViewSelect) {
    rewardsViewSelect.addEventListener('change', () => {
      const val = ['badges', 'simple'].includes(rewardsViewSelect.value) ? rewardsViewSelect.value : 'full';
      const current = getRewardsView();
      const done = () => {
        saveState();
        renderState(true);
        flashAdminSaved(rewardsViewSelect);
      };
      // Picking the current view again cancels a pending change.
      if (val === current) {
        delete state.pendingRewardsView;
        return done();
      }
      // R5: never drop a reward the child already picked without asking.
      const picked = [state.reward, state.megaReward].filter(Boolean);
      if (current === 'full' && val !== 'full' && picked.length > 0) {
        const labelOf = (v, opts) => {
          const m = (opts || []).find(o => o && o.value === v);
          return m && m.text ? m.text : v;
        };
        const names = [];
        if (state.reward) names.push(labelOf(state.reward, state.weeklyRewardOptions));
        if (state.megaReward) names.push(labelOf(state.megaReward, state.megaRewardOptions));
        const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
        const child = esc(state.childName || 'Your child');
        // A leading emoji stays on the line of the word after it (UX Rule 10, owner 2026-11-29).
        const list = names.map(n => `<strong>${esc(n).replace(/^(\S+) /, '$1\u00a0')}</strong>`).join(' and ');
        showCustomConfirm(
          'Change the rewards view? 🎁',
          `<div class="confirm-detail"><div class="schedule-hero-card"><div class="schedule-hero-label">🎁 REWARD ALREADY PICKED</div><div class="schedule-hero-main">${child} picked ${list} this week.</div><div class="schedule-hero-sub">If you switch now, ${child} won't see ${names.length > 1 ? 'these rewards' : 'this reward'} anymore, and ${names.length > 1 ? 'they' : 'it'} won't be recorded when the week is won. Or keep ${names.length > 1 ? 'them' : 'it'} and start the new view next week.</div></div></div>`,
          () => {
            state.pendingRewardsView = val;
            done();
          },
          () => {
            // Cancel: put the dropdown back.
            refreshRewardsViewSelect();
          },
          'Start next week',
          'Cancel',
          'pixel-btn info',
          'pixel-btn greyed-out',
          {
            ...ADMIN_SURFACE,
            backdrop: 'cancel',
            onCancel: () => refreshRewardsViewSelect(),
            third: {
              label: 'Switch now',
              className: 'pixel-btn',
              onClick: () => {
                delete state.pendingRewardsView;
                setRewardsView(val);
                state.reward = '';
                state.megaReward = '';
                done();
              }
            }
          }
        );
        return;
      }
      delete state.pendingRewardsView;
      setRewardsView(val);
      done();
    });
  }

  // Per-child visual theme (docs/prd_unicorn_princess_theme.md): auto-saves on
  // change like the other Settings selects; renderState applies body[data-theme].
  const themeSelect = document.getElementById('admin-theme-select');
  if (themeSelect) {
    themeSelect.addEventListener('change', () => {
      const val = themeSelect.value === 'unicorn' ? 'unicorn' : 'pokemon';
      if (state.theme !== val) {
        state.theme = val;
        saveState();
        renderState(true);
      }
      flashAdminSaved(themeSelect);
    });
  }

  // Parent passcode (Family card): explicit submit, inline errors, success toast.
  const changePasscodeBtn = document.getElementById('admin-change-passcode-btn');
  const newPasscodeInput = document.getElementById('admin-new-passcode-input');
  const confirmPasscodeInput = document.getElementById('admin-new-passcode-confirm');
  const passcodeError = document.getElementById('admin-passcode-error');
  const showPasscodeError = (message, field) => {
    if (passcodeError) {
      passcodeError.textContent = message;
      passcodeError.classList.remove('hidden');
    }
    if (field) field.focus();
  };
  const clearPasscodeError = () => {
    if (passcodeError) {
      passcodeError.textContent = '';
      passcodeError.classList.add('hidden');
    }
  };
  [newPasscodeInput, confirmPasscodeInput].forEach(el => {
    if (!el) return;
    el.addEventListener('input', clearPasscodeError);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && changePasscodeBtn) {
        e.preventDefault();
        changePasscodeBtn.click();
      }
    });
  });

  if (changePasscodeBtn && newPasscodeInput) {
    changePasscodeBtn.addEventListener('click', () => {
      const newPin = newPasscodeInput.value.trim();
      const confirmPin = confirmPasscodeInput ? confirmPasscodeInput.value.trim() : newPin;
      if (!newPin) {
        showPasscodeError('Enter a new PIN.', newPasscodeInput);
        return;
      }
      if (!PIN_PATTERN.test(newPin)) {
        showPasscodeError('Use 4 to 6 digits (numbers only).', newPasscodeInput);
        return;
      }
      if (confirmPin !== newPin) {
        showPasscodeError("The two PINs don't match.", confirmPasscodeInput);
        return;
      }
      clearPasscodeError();

      // The family field is the source of truth; set it optimistically so this
      // device switches to the new PIN at once (the snapshot echo agrees).
      // Per-child copies are no longer written (§7 Phase 2).
      setFamilyPasscode(newPin);

      newPasscodeInput.value = '';
      if (confirmPasscodeInput) confirmPasscodeInput.value = '';

      if (appCallbacks.saveAdminPassword) {
        appCallbacks.saveAdminPassword(newPin)
          .then(() => {
            showAdminToast("PIN Updated 🔑", "The Parent PIN is updated for the whole family.");
          })
          .catch(err => {
            console.error("Cloud PIN update failed:", err);
            adminNotice("PIN Warning ⚠️", "The PIN works on this device, but it didn't sync to your other devices: " + err.message);
          });
      } else {
        showAdminToast("PIN Updated 🔑", "The Parent PIN is updated for the whole family.");
      }
    });
  }

  bindFamilySignInCard();
  bindHolidayCard();
}

/* ---------------------------------------------------------------------------
 * Holiday Mode card (Admin › Family, docs/prd_holiday_mode.md). One switch for
 * the whole family. Source of truth: users/{uid}.holiday, pushed in by app.js
 * from the profiles snapshot via setFamilyHoliday(). The switch applies at once
 * on this device and flips back if the cloud save fails.
 * ------------------------------------------------------------------------- */
let holidaySaveInFlight = false;

/** Called by app.js with the family doc's holiday value. */
export function setFamilyHoliday(raw) {
  if (holidaySaveInFlight) return; // our own write's echo lands after it resolves
  applyHoliday(normalizeHoliday(raw).pack);
  refreshHolidayToggle();
}

function refreshHolidayToggle() {
  const toggle = document.getElementById('admin-holiday-toggle');
  if (toggle) toggle.checked = Boolean(getActiveHoliday());
}

function bindHolidayCard() {
  const toggle = document.getElementById('admin-holiday-toggle');
  const error = document.getElementById('admin-holiday-error');
  if (!toggle) return;
  refreshHolidayToggle();
  toggle.addEventListener('change', () => {
    const turnOn = toggle.checked;
    const previous = getActiveHoliday();
    if (error) { error.textContent = ''; error.classList.add('hidden'); }
    applyHoliday(turnOn ? 'christmas' : null);
    if (!appCallbacks.saveFamilyHoliday) { flashAdminSaved(toggle); return; }
    holidaySaveInFlight = true;
    toggle.disabled = true;
    Promise.resolve()
      .then(() => appCallbacks.saveFamilyHoliday(turnOn))
      .then(() => flashAdminSaved(toggle))
      .catch(err => {
        console.error('Holiday Mode save failed:', err);
        applyHoliday(previous);
        toggle.checked = Boolean(previous);
        if (error) {
          error.textContent = "Couldn't save Holiday Mode for the family. Check the internet connection and try again.";
          error.classList.remove('hidden');
        }
      })
      .finally(() => {
        holidaySaveInFlight = false;
        toggle.disabled = false;
      });
  });
}

/* ---------------------------------------------------------------------------
 * Family sign-in card (Admin › Family). The Firebase email + password is used
 * once per device; the parent can email themselves a reset link or change it
 * in place. Auth calls come from app.js callbacks so tests can mock them.
 * ------------------------------------------------------------------------- */
const RESET_EMAIL_COOLDOWN_MS = 30000;

/** Maps Firebase Auth error codes to calm, parent-readable copy. */
export function describeAuthError(err, context = 'signin') {
  const code = (err && err.code) || '';
  switch (code) {
    case 'auth/missing-email':
      return 'Enter your family email first.';
    case 'auth/invalid-email':
      return "That doesn't look like an email address.";
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
    case 'auth/invalid-login-credentials':
      if (context === 'change') return "That current password isn't right.";
      if (context === 'reauth') return "That family password isn't right.";
      return "That email and password don't match.";
    case 'auth/too-many-requests':
      return 'Too many tries. Wait a few minutes and try again.';
    case 'auth/network-request-failed':
      return 'No internet connection. Check the Wi-Fi and try again.';
    case 'auth/weak-password':
      return 'Use at least 6 characters.';
    case 'auth/requires-recent-login':
      return 'Please sign out and back in, then try again.';
    case 'auth/no-current-user':
      return 'This device is not signed in to a family account.';
    default:
      return 'Something went wrong. Please try again.';
  }
}

function getFamilyEmail() {
  return appCallbacks.getFamilyEmail ? appCallbacks.getFamilyEmail() : null;
}

function setSignInMessage(kind, message) {
  const status = document.getElementById('admin-signin-status');
  const error = document.getElementById('admin-signin-error');
  [status, error].forEach(el => {
    if (!el) return;
    el.textContent = '';
    el.classList.add('hidden');
  });
  const target = kind === 'error' ? error : status;
  if (target && message) {
    target.textContent = message;
    target.classList.remove('hidden');
  }
}

function setChangeSignInFormOpen(open) {
  const form = document.getElementById('admin-change-signin-form');
  const toggle = document.getElementById('admin-change-signin-btn');
  if (!form) return;
  form.classList.toggle('hidden', !open);
  if (toggle) toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  ['admin-signin-current', 'admin-signin-new', 'admin-signin-confirm'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  if (open) {
    const first = document.getElementById('admin-signin-current');
    if (first) first.focus();
  }
}

/** Re-renders the card from the live auth state. Called on every Admin open. */
export function refreshFamilySignInCard() {
  const email = getFamilyEmail();
  const emailEl = document.getElementById('admin-family-email');
  if (emailEl) emailEl.textContent = email || 'not signed in on this device';
  const resetBtn = document.getElementById('admin-send-reset-btn');
  const changeBtn = document.getElementById('admin-change-signin-btn');
  if (resetBtn && !resetBtn.dataset.cooldown) resetBtn.disabled = !email;
  if (changeBtn) changeBtn.disabled = !email;
  const signOutBtn = document.getElementById('admin-signout-btn');
  if (signOutBtn) signOutBtn.disabled = !email;
  setSignInMessage(null, '');
  setChangeSignInFormOpen(false);
}

/* ---------------------------------------------------------------------------
 * Sign out of this device (prd_parent_pin_and_family_signin.md §8 F1). Admin is
 * already behind the Parent PIN, so a neutral confirm is enough. Admin closes
 * through requestCloseAdmin, so an unsaved draft still gets its guard.
 * ------------------------------------------------------------------------- */
function confirmSignOutDevice() {
  const email = getFamilyEmail();
  if (!email || !appCallbacks.signOutFamily) {
    setSignInMessage('error', describeAuthError({ code: 'auth/no-current-user' }));
    return;
  }
  const html = `
    <div class="confirm-detail">
      <div class="schedule-hero-card">
        <div class="schedule-hero-label">🚪 SIGN OUT</div>
        <div class="schedule-hero-main">This device</div>
        <div class="schedule-hero-sub">Charts stay saved in the family account. Sign back in with the family email and password.</div>
      </div>
    </div>
  `;
  showCustomConfirm(
    'Sign out of this device?',
    html,
    () => {
      requestCloseAdmin(async () => {
        try {
          await appCallbacks.signOutFamily();
        } catch (err) {
          console.error('Sign out failed:', err);
          adminNotice('Sign Out Failed ❌', describeAuthError(err));
        }
      });
    },
    null,
    'Sign out',
    'Stay signed in',
    'pixel-btn',
    'pixel-btn greyed-out',
    ADMIN_SURFACE
  );
}

/* ---------------------------------------------------------------------------
 * Delete the family account and all its data (§8 F2–F4). Gates: the Parent PIN
 * (opening Admin), the family sign-in password, and a 5-second hold. The dialog
 * offers the family backup code first. Cancel / Escape / backdrop never delete.
 * ------------------------------------------------------------------------- */
const DELETE_FAMILY_HOLD_MS = 5000;
let detachDeleteFamilyHold = null;
let deleteFamilyBusy = false;

function deleteFamilyEls() {
  return {
    dialog: document.getElementById('admin-delete-family-dialog'),
    desc: document.getElementById('admin-delete-family-desc'),
    input: document.getElementById('admin-delete-family-password'),
    error: document.getElementById('admin-delete-family-error'),
    confirm: document.getElementById('admin-delete-family-confirm-btn'),
    cancel: document.getElementById('admin-delete-family-cancel-btn'),
    backup: document.getElementById('admin-delete-family-backup-btn')
  };
}

function setDeleteFamilyError(message) {
  const { error } = deleteFamilyEls();
  if (!error) return;
  error.textContent = message || '';
  error.classList.toggle('hidden', !message);
}

// The CTA carries its own instruction as a second line (UX Rule 10), so the
// "how" sits on the button instead of floating under the password field.
function setDeleteFamilyCta(label, sub) {
  const { confirm } = deleteFamilyEls();
  if (!confirm) return;
  const labelEl = confirm.querySelector('.adm-hold-cta-label');
  const subEl = confirm.querySelector('.adm-hold-cta-sub');
  if (labelEl) labelEl.textContent = label;
  if (subEl) subEl.textContent = sub;
}

function syncDeleteFamilyConfirm() {
  const { input, confirm } = deleteFamilyEls();
  if (!confirm) return;
  const hasPassword = !!(input && input.value);
  confirm.disabled = deleteFamilyBusy || !hasPassword;
  if (deleteFamilyBusy) setDeleteFamilyCta('Deleting...', 'Please wait');
  else setDeleteFamilyCta('Hold to delete everything', hasPassword ? 'Press and hold for 5 seconds' : 'Type the password first');
}

function armDeleteFamilyHold() {
  const { confirm } = deleteFamilyEls();
  if (!confirm) return;
  if (detachDeleteFamilyHold) detachDeleteFamilyHold();
  detachDeleteFamilyHold = holdToConfirm(confirm, resolveHoldMs(DELETE_FAMILY_HOLD_MS), runDeleteFamily, {
    onHint: () => setDeleteFamilyError('Press and hold the button for 5 seconds.')
  });
}

function describeChildrenForDelete() {
  const names = appCallbacks.getFamilyChildNames ? appCallbacks.getFamilyChildNames() : [];
  if (names.length === 0) return 'Every chart';
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `${names.length === 1 ? '1 chart' : `${names.length} charts`}: ${list}`;
}

export function openDeleteFamilyDialog() {
  const els = deleteFamilyEls();
  if (!els.dialog) return;
  const email = getFamilyEmail();
  if (!email) {
    adminNotice('Not Signed In', describeAuthError({ code: 'auth/no-current-user' }));
    return;
  }
  els.desc.textContent = `This permanently deletes ${email} and everything in it. It can't be undone, and every device will be signed out.`;
  const list = document.getElementById('admin-delete-family-list');
  if (list) {
    list.innerHTML = '';
    [describeChildrenForDelete(), 'Pokémon, badges, Vault stars and rewards', 'The Parent PIN and the sign-in account'].forEach(text => {
      const li = document.createElement('li');
      li.textContent = text;
      list.appendChild(li);
    });
  }
  els.input.value = '';
  deleteFamilyBusy = false;
  setDeleteFamilyError('');
  syncDeleteFamilyConfirm();
  armDeleteFamilyHold();
  els.dialog.classList.remove('hidden');
  els.input.focus();
}

function closeDeleteFamilyDialog() {
  if (deleteFamilyBusy) return;
  const els = deleteFamilyEls();
  if (!els.dialog) return;
  if (detachDeleteFamilyHold) {
    detachDeleteFamilyHold();
    detachDeleteFamilyHold = null;
  }
  els.dialog.classList.add('hidden');
  if (els.input) els.input.value = '';
  setDeleteFamilyError('');
  const opener = document.getElementById('admin-delete-family-btn');
  if (opener && opener.getClientRects().length > 0) opener.focus();
}

async function runDeleteFamily() {
  const els = deleteFamilyEls();
  const password = els.input ? els.input.value : '';
  if (!password) {
    setDeleteFamilyError('Enter the family sign-in password.');
    armDeleteFamilyHold();
    return;
  }
  if (!appCallbacks.deleteFamilyAccount) {
    setDeleteFamilyError(describeAuthError({ code: 'auth/no-current-user' }));
    armDeleteFamilyHold();
    return;
  }
  deleteFamilyBusy = true;
  setDeleteFamilyError('');
  syncDeleteFamilyConfirm();
  if (els.cancel) els.cancel.disabled = true;
  try {
    // On success app.js clears this device's data and reloads to sign-in.
    await appCallbacks.deleteFamilyAccount(password);
  } catch (err) {
    console.error('Delete family account failed:', err);
    deleteFamilyBusy = false;
    if (els.cancel) els.cancel.disabled = false;
    if (err && err.stage === 'account') {
      setDeleteFamilyError("The family's data is deleted, but the sign-in account couldn't be removed. Hold again to finish.");
    } else {
      if (els.input) els.input.value = '';
      setDeleteFamilyError(describeAuthError(err, 'reauth'));
    }
    syncDeleteFamilyConfirm();
    armDeleteFamilyHold();
    if (els.input) els.input.focus();
  }
}

function bindDeleteFamily() {
  const opener = document.getElementById('admin-delete-family-btn');
  if (opener) opener.addEventListener('click', openDeleteFamilyDialog);
  const els = deleteFamilyEls();
  if (!els.dialog) return;
  els.cancel.addEventListener('click', closeDeleteFamilyDialog);
  els.backup.addEventListener('click', exportCloudState);
  els.input.addEventListener('input', () => {
    setDeleteFamilyError('');
    syncDeleteFamilyConfirm();
  });
  els.dialog.addEventListener('click', (e) => {
    if (isBackdropClick(e, els.dialog)) closeDeleteFamilyDialog();
  });
}

function bindFamilySignInCard() {
  const resetBtn = document.getElementById('admin-send-reset-btn');
  const changeBtn = document.getElementById('admin-change-signin-btn');
  const cancelBtn = document.getElementById('admin-change-signin-cancel');
  const submitBtn = document.getElementById('admin-change-signin-submit');
  const currentInput = document.getElementById('admin-signin-current');
  const newInput = document.getElementById('admin-signin-new');
  const confirmInput = document.getElementById('admin-signin-confirm');

  if (resetBtn) {
    resetBtn.addEventListener('click', async () => {
      const email = getFamilyEmail();
      if (!email || !appCallbacks.sendFamilyPasswordReset) {
        setSignInMessage('error', describeAuthError({ code: 'auth/no-current-user' }));
        return;
      }
      // Throttle: one email per 30s, so a double-tap never sends two.
      resetBtn.disabled = true;
      resetBtn.dataset.cooldown = 'true';
      setTimeout(() => {
        delete resetBtn.dataset.cooldown;
        resetBtn.disabled = !getFamilyEmail();
      }, RESET_EMAIL_COOLDOWN_MS);
      try {
        await appCallbacks.sendFamilyPasswordReset(email);
        setSignInMessage('status', `Reset link sent to ${email}. Check the inbox and spam folder. The new sign-in password needs 6+ characters (the 4–6 digit Parent PIN is separate).`);
      } catch (err) {
        console.error('Password reset email failed:', err);
        setSignInMessage('error', describeAuthError(err));
      }
    });
  }

  const signOutBtn = document.getElementById('admin-signout-btn');
  if (signOutBtn) {
    signOutBtn.addEventListener('click', confirmSignOutDevice);
  }

  if (changeBtn) {
    changeBtn.addEventListener('click', () => {
      const form = document.getElementById('admin-change-signin-form');
      setSignInMessage(null, '');
      setChangeSignInFormOpen(form ? form.classList.contains('hidden') : true);
    });
  }
  if (cancelBtn) {
    cancelBtn.addEventListener('click', () => {
      setSignInMessage(null, '');
      setChangeSignInFormOpen(false);
      if (changeBtn) changeBtn.focus();
    });
  }

  [currentInput, newInput, confirmInput].forEach(el => {
    if (!el) return;
    el.addEventListener('input', () => setSignInMessage(null, ''));
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && submitBtn) {
        e.preventDefault();
        submitBtn.click();
      }
    });
  });

  if (submitBtn) {
    submitBtn.addEventListener('click', async () => {
      const current = currentInput ? currentInput.value : '';
      const next = newInput ? newInput.value : '';
      const confirm = confirmInput ? confirmInput.value : '';
      if (!current) {
        setSignInMessage('error', 'Enter your current password.');
        if (currentInput) currentInput.focus();
        return;
      }
      if (next.length < 6) {
        setSignInMessage('error', 'Use at least 6 characters for the new password.');
        if (newInput) newInput.focus();
        return;
      }
      if (confirm !== next) {
        setSignInMessage('error', "The two new passwords don't match.");
        if (confirmInput) confirmInput.focus();
        return;
      }
      if (!appCallbacks.changeFamilyPassword) {
        setSignInMessage('error', describeAuthError({ code: 'auth/no-current-user' }));
        return;
      }
      submitBtn.disabled = true;
      try {
        await appCallbacks.changeFamilyPassword(current, next);
        setChangeSignInFormOpen(false);
        setSignInMessage('status', 'Password updated. Other devices will ask for the new password.');
        showAdminToast('Password Updated ✉️', 'Sign in with the new password on the kids\u2019 tablets.');
      } catch (err) {
        console.error('Family password change failed:', err);
        setSignInMessage('error', describeAuthError(err, 'change'));
      } finally {
        submitBtn.disabled = false;
      }
    });
  }
}

function handlePasswordSubmit() {
  if (isForgotPinMode()) {
    handleForgotPinSubmit();
    return;
  }
  const password = passwordInput.value;
  const currentPassword = getParentPasscode();
  if (password === currentPassword) {
    passwordModal.classList.add('hidden');
    if (passwordSuccessCallback) {
      passwordSuccessCallback();
      passwordSuccessCallback = null;
    } else {
      openAdminPanel();
    }
  } else {
    // Calm, inline, silent (approval PRD Stage 1): no shake, no sound, no modal.
    // Clear and refocus so the next try is easy.
    passwordError.classList.remove('hidden');
    passwordInput.value = '';
    passwordInput.focus();
  }
}

const ADMIN_LANDING_SECTION = 'today';

/**
 * Shows exactly one admin pane. Class/ARIA toggling only — never re-renders.
 */
function showAdminSection(section) {
  const modal = adminModal || document.getElementById('admin-modal');
  if (!modal || !section) return;
  closeEmojiPicker();
  modal.querySelectorAll('.admin-nav-btn').forEach(btn => {
    const selected = btn.dataset.adminSection === section;
    btn.setAttribute('aria-selected', selected ? 'true' : 'false');
    // Roving tabindex (WAI-ARIA tabs): only the selected tab is in the Tab order.
    btn.tabIndex = selected ? 0 : -1;
  });
  modal.querySelectorAll('.admin-pane').forEach(pane => {
    pane.classList.toggle('hidden', pane.dataset.adminSection !== section);
  });
  // Rewards edits inline for the active child (Phase 4). Re-parents the one
  // editor subtree; a dirty draft for the same child is kept, never re-rendered.
  if (section === 'rewards') showInlineRewards();
}

/** Family row "Edit Rewards" on the active child opens the Rewards tab (§6.4). */
export function openAdminRewardsTab() {
  showAdminSection('rewards');
  const tab = document.getElementById('admin-tab-rewards');
  if (tab && adminModal && !adminModal.classList.contains('hidden')) {
    tab.focus({ preventScroll: true });
  }
}

/**
 * Refreshes the read-only "Editing: <child>" chip and the Data pane's
 * "This child (<name>)" label. The name comes from a getter so it is always
 * current (activeProfileId / profilesList are reassigned by sync and tests).
 * With no active profile the chip hides — never "Editing: undefined".
 */
export function refreshAdminScopeChip() {
  const name = appCallbacks.getActiveProfileName ? appCallbacks.getActiveProfileName() : null;
  document.querySelectorAll('[data-admin-child-name]').forEach(el => {
    el.textContent = name ? ` (${name})` : '';
  });
  document.querySelectorAll('[data-admin-scope-eyebrow="child"]').forEach(el => {
    el.textContent = name ? `This child · ${name}` : 'This child';
  });
  const chip = document.getElementById('admin-scope-chip');
  if (!chip) return;
  if (name) {
    chip.textContent = `Editing: ${name}`;
    chip.title = `"This child" sections change ${name}'s settings only`;
    chip.classList.remove('hidden');
  } else {
    chip.textContent = '';
    chip.removeAttribute('title');
    chip.classList.add('hidden');
  }
}

/**
 * Opens the panel on Today (D6: no remembered section), refreshes the chip,
 * and renders the dynamic lists.
 */
function refreshChartStyleControl() {
  const card = document.getElementById('admin-chart-style-placeholder');
  if (!card) return;
  const currentStyle = state.chartStyle === 'big-buttons' ? 'big-buttons' : 'standard';
  card.querySelectorAll('input[name="admin-chart-style"]').forEach(r => {
    r.checked = (r.value === currentStyle);
  });
}

function openAdminPanel() {
  if (!adminModal) return;
  showAdminSection(ADMIN_LANDING_SECTION);
  refreshAdminScopeChip();
  refreshReloadAvailability();
  adminModal.classList.remove('hidden');
  renderAdminTasksList();
  refreshChartStyleControl();
  renderClaimedRewardsHistory();
  appCallbacks.renderAdminProfilesList();
  if (appCallbacks.refreshPartnerCard) appCallbacks.refreshPartnerCard();
  refreshPinStatus();
  refreshFamilySignInCard();
  refreshHolidayToggle();
  const dangerDetails = document.getElementById('admin-danger-details');
  if (dangerDetails) dangerDetails.open = false;
  pushAdminHistoryEntry();
  const activeTab = adminModal.querySelector('.admin-nav-btn[aria-selected="true"]');
  if (activeTab && typeof activeTab.scrollIntoView === 'function') {
    activeTab.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }
  // Focus moves into the dialog (the selected tab) and returns to ⚙️ on close.
  if (activeTab) activeTab.focus({ preventScroll: true });
}

/** Focus goes back to the ⚙️ opener when Admin closes (if it is still visible). */
function returnFocusFromAdmin() {
  if (adminBtn && adminBtn.isConnected && adminBtn.getClientRects().length > 0) {
    adminBtn.focus({ preventScroll: true });
  }
}

/**
 * Hides the panel and drops any Activities draft by rebuilding the list from
 * `state`. Callers that may hold a draft go through requestCloseAdmin().
 */
function closeAdminPanel() {
  if (!adminModal) return;
  adminModal.classList.add('hidden');
  renderAdminTasksList();
  discardInlineRewards();
  releaseAdminHistoryEntry();
  returnFocusFromAdmin();
}

/* ---------------------------------------------------------------------------
 * Unsaved-changes guard (PRD v2.0 §11.5). Every Admin close — ✕, footer Close,
 * Esc, backdrop, Set Exceptions, Android back — calls requestCloseAdmin().
 * Clean draft: closes at once (the nightly path never sees a dialog).
 * Dirty draft: Save & close / Keep editing (default; Esc + backdrop) / Discard.
 * ------------------------------------------------------------------------- */
let unsavedGuardOpen = false;

function isUnsavedGuardOpen() {
  if (!unsavedGuardOpen) return false;
  const cm = document.getElementById('confirm-modal');
  if (!cm || cm.classList.contains('hidden')) {
    unsavedGuardOpen = false;
    return false;
  }
  return true;
}

export function requestCloseAdmin(onClosed) {
  const done = () => { if (typeof onClosed === 'function') onClosed(); };
  if (!adminModal || adminModal.classList.contains('hidden')) {
    done();
    return;
  }
  if (!isAdminDirty()) {
    closeAdminPanel();
    done();
    return;
  }
  if (isUnsavedGuardOpen()) return;
  openUnsavedGuard(done);
}

/** Any Admin draft (Activities, or the inline Rewards editor) is unsaved. */
function isAdminDirty() {
  return isActivitiesDirty() || isInlineRewardsDirty();
}

function unsavedGuardMessage() {
  const n = countActivityChanges();
  const activities = `${n} unsaved change${n === 1 ? '' : 's'} in Activities`;
  const rewards = isInlineRewardsDirty();
  if (n > 0 && rewards) return `You have ${activities}, and unsaved changes in Rewards.`;
  if (rewards) return 'You have unsaved changes in Rewards.';
  return `You have ${activities}.`;
}

function openUnsavedGuard(done) {
  const keepEditing = () => { unsavedGuardOpen = false; };
  unsavedGuardOpen = true;
  showCustomConfirm(
    'Unsaved Changes ✏️',
    unsavedGuardMessage(),
    async () => {
      unsavedGuardOpen = false;
      // A failed save (empty name, conflict, rewards reject) keeps Admin open
      // with every draft intact.
      if (isActivitiesDirty() && !saveAdminTasks()) return;
      if (isInlineRewardsDirty()) {
        const ok = await saveInlineRewards();
        if (!ok) {
          showAdminSection('rewards');
          return;
        }
      }
      closeAdminPanel();
      done();
    },
    keepEditing,
    'Save & close',
    'Keep editing',
    'pixel-btn',
    'pixel-btn',
    {
      ...ADMIN_SURFACE,
      backdrop: 'cancel',
      onCancel: keepEditing,
      third: {
        label: 'Discard',
        className: 'pixel-btn',
        onClick: () => {
          unsavedGuardOpen = false;
          closeAdminPanel();
          done();
        }
      }
    }
  );
}

/* Android back: one history entry while Admin is open. A non-back close pops
   it again (ignoring the popstate that causes). Ownership is read from
   history.state with a per-load token, never from a flag that direct hides or
   reloads could leave stale — so Close never calls back() into another
   document. */
const ADMIN_HISTORY_TOKEN = `kpc-admin-${Date.now()}-${Math.random().toString(36).slice(2)}`;
let ignoreNextAdminPop = false;

function ownsAdminHistoryEntry() {
  try {
    return !!(history.state && history.state.kpcAdmin === ADMIN_HISTORY_TOKEN);
  } catch (err) {
    return false;
  }
}

function pushAdminHistoryEntry() {
  if (ownsAdminHistoryEntry()) return;
  try {
    history.pushState({ kpcAdmin: ADMIN_HISTORY_TOKEN }, '');
  } catch (err) {
    /* history unavailable: Back simply behaves as before */
  }
}

function releaseAdminHistoryEntry() {
  // history.back() is asynchronous: until its popstate lands, history.state still
  // shows our entry. A second close in that window (quick open/close, or a close
  // right after a confirm) used to call back() twice and navigate out of the app
  // (in the headless suite: back to about:blank, the intermittent TC21 timeout).
  if (!ownsAdminHistoryEntry() || ignoreNextAdminPop) return;
  ignoreNextAdminPop = true;
  try {
    history.back();
  } catch (err) {
    ignoreNextAdminPop = false;
  }
}

function handleAdminPopState() {
  if (ignoreNextAdminPop) {
    ignoreNextAdminPop = false;
    // Admin was reopened while our back() was still in flight (the push was
    // skipped because the old entry still looked like ours): restore it.
    if (adminModal && !adminModal.classList.contains('hidden')) pushAdminHistoryEntry();
    return;
  }
  if (!adminModal || adminModal.classList.contains('hidden')) return;
  if (isAdminDirty()) {
    pushAdminHistoryEntry(); // stay in Admin; the next Back asks again
    if (!isUnsavedGuardOpen()) openUnsavedGuard(() => {});
    return;
  }
  closeAdminPanel();
}

/* Activity icon picker (docs/prd_activity_icon_picker.md). Owner-curated list;
   🪥 (Emoji 14) needs iPadOS 15.4+, everything else is Emoji 13 or older. */
const TASK_EMOJI_GROUPS = [
  { label: 'School', emoji: ['📚', '✏️', '📝', '🧮', '🔢', '🔤', '🧪', '🔬', '🌍', '💻'] },
  { label: 'Languages', emoji: ['💮', '🀄', '🉐', '🗣️', '🔠'] },
  { label: 'Music & Art', emoji: ['🎹', '🎻', '🎸', '🥁', '🎺', '🎤', '🎨', '✂️', '🧶', '🩰'] },
  { label: 'Sports', emoji: ['🏃', '⚽', '🏀', '🏊', '🚴', '🤸', '🥋', '🎾', '🧘', '⛸️'] },
  { label: 'Chores', emoji: ['🧹', '🛏️', '🧺', '🍽️', '🧸', '🪴', '🐶', '🗑️', '🧼', '👕'] },
  { label: 'Healthy habits', emoji: ['🪥', '🥦', '🍎', '💧', '🛁', '😴'] },
  { label: 'Kindness', emoji: ['💖', '🤝', '🙏', '😊', '🎁', '✉️'] }
];
const TASK_EMOJI_CHOICES = TASK_EMOJI_GROUPS.flatMap(g => g.emoji);

/** '✏️' and '✏' (no U+FE0F) look the same, so match icons without the selector. */
const normEmoji = (s) => String(s || '').replace(/\uFE0F/g, '');
const isCuratedEmoji = (e) => TASK_EMOJI_CHOICES.some(c => normEmoji(c) === normEmoji(e));

const SINGLE_EMOJI_RE = /^(?:\p{Regional_Indicator}{2}|[#*0-9]\uFE0F?\u20E3|\p{Extended_Pictographic}[\uFE0F\u{1F3FB}-\u{1F3FF}]*(?:\u200D\p{Extended_Pictographic}[\uFE0F\u{1F3FB}-\u{1F3FF}]*)*)$/u;
// Text-style symbols (©, ™, ‼, ❤ without U+FE0F) render as plain black glyphs; require emoji presentation.
const EMOJI_PRESENTATION_RE = /\p{Emoji_Presentation}|\uFE0F|\u20E3|\p{Regional_Indicator}/u;

/**
 * A pasted or typed emoji in the search box: exactly one emoji grapheme (ZWJ
 * families, skin tones, flags and keycaps included) with emoji presentation,
 * so text-style symbols (©, ™, ❤ without U+FE0F) don't count. Emoji or null.
 */
function parseSingleEmoji(text) {
  const t = String(text || '').trim();
  if (!t || !SINGLE_EMOJI_RE.test(t) || !EMOJI_PRESENTATION_RE.test(t)) return null;
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function' &&
      [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(t)].length !== 1) return null;
  return t;
}

/**
 * Builds one Activities row. `isNew` marks a draft-only row (data-new="1")
 * that does not exist in state.tasks until Save Activities.
 */
function buildAdminTaskItem(task, isNew) {
  const item = document.createElement('div');
  item.className = 'admin-task-item';
  item.dataset.taskId = task.id;
  if (isNew) item.dataset.new = '1';

  // Keep a task's own emoji selectable even if it isn't in the picker list, so
  // the select never silently falls back to the first choice.
  const choices = task.emoji && !TASK_EMOJI_CHOICES.includes(task.emoji)
    ? [task.emoji, ...TASK_EMOJI_CHOICES]
    : TASK_EMOJI_CHOICES;
  const emojiOptions = choices
    .map(e => `<option value="${e}" ${task.emoji === e ? 'selected' : ''}>${e}</option>`)
    .join('\n          ');

  item.innerHTML = `
      <div class="admin-task-row">
        <span class="adm-task-emoji" aria-hidden="true"></span>
        <div class="adm-task-summary">
          <span class="adm-task-name"></span>
          <span class="adm-task-instr"></span>
        </div>
        <button type="button" class="adm-emoji-tile-btn" aria-haspopup="dialog" aria-expanded="false"></button>
        <select class="task-emoji-select" aria-label="Activity icon" tabindex="-1">
          ${emojiOptions}
        </select>
        <input type="text" class="task-name-input" aria-label="Activity name">
        <div class="adm-task-actions">
        <div class="adm-move-group" role="group" aria-label="Reorder">
          <button type="button" class="pixel-btn adm-icon-btn adm-tertiary move-task-btn" data-dir="up" aria-label="Move activity up" title="Move up">▲</button>
          <button type="button" class="pixel-btn adm-icon-btn adm-tertiary move-task-btn" data-dir="down" aria-label="Move activity down" title="Move down">▼</button>
        </div>
        <button type="button" class="pixel-btn adm-icon-btn adm-secondary edit-task-btn" aria-expanded="false">
          <svg class="admin-btn-icon adm-icon-edit" viewBox="0 0 512 512" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
            <path d="M410.3 231l11.3-11.3-33.9-33.9-62.1-62.1L291.7 89.8l-11.3 11.3-22.6 22.6L58.6 322.9c-10.4 10.4-18 23.3-22.2 37.4L1 480.7c-2.5 8.4-.2 17.5 6.1 23.7s15.3 8.6 23.7 6.1l120.4-35.4c14.1-4.2 27-11.8 37.4-22.2L387.7 253.7 410.3 231zM160 399.4l-91.9 27 27-91.9 203.8-203.8 64.9 64.9L160 399.4zM494.6 119.5l-44.1-44.1c-23.4-23.4-61.4-23.4-84.9 0l-21.7 21.7 64.9 64.9 21.7-21.7c23.4-23.4 23.4-61.4 0-84.9z"/>
          </svg>
          <svg class="admin-btn-icon adm-icon-done" viewBox="0 0 448 512" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
            <path d="M438.6 105.4c12.5 12.5 12.5 32.8 0 45.3l-256 256c-12.5 12.5-32.8 12.5-45.3 0l-128-128c-12.5-12.5-12.5-32.8 0-45.3s32.8-12.5 45.3 0L160 338.7 393.4 105.4c12.5-12.5 32.8-12.5 45.3 0z"/>
          </svg>
        </button>
        <button class="pixel-btn adm-icon-btn adm-quiet-danger remove-task-btn" data-task-id="${task.id}" aria-label="Remove activity" title="Remove activity">
          <svg class="delete-icon" viewBox="0 0 448 512" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
            <path d="M135.2 17.7C140.6 6.8 151.7 0 163.8 0H284.2C296.3 0 307.4 6.8 312.8 17.7L320 32H384C401.7 32 416 46.3 416 64C416 81.7 401.7 96 384 96H64C46.3 96 32 81.7 32 64C32 46.3 46.3 32 64 32H128L135.2 17.7zM32 128H416V448C416 483.3 387.3 512 352 512H96C60.7 512 32 483.3 32 448V128zM96 176C96 162.7 85.3 152 72 152C58.7 152 48 162.7 48 176V408C48 421.3 58.7 432 72 432C85.3 432 96 421.3 96 408V176z"/>
          </svg>
        </button>
        </div>
      </div>
      <div class="admin-task-instructions">
        <span class="instructions-label">Instructions:</span>
        <input type="text" class="task-instructions-input" placeholder="What ${escapeHtml(state.childName || 'Trainer')} needs to do (e.g. Play pieces 3x)">
      </div>
    `;

  // Values are set as properties (never interpolated) so quotes in names are safe.
  item.querySelector('.task-name-input').value = task.name || '';
  item.querySelector('.task-instructions-input').value = task.instructions || '';
  item.querySelector('.remove-task-btn').addEventListener('click', () => removeTask(item));
  item.querySelectorAll('.move-task-btn').forEach(btn => {
    btn.addEventListener('click', () => moveTask(item, btn.dataset.dir === 'up' ? -1 : 1));
  });
  item.querySelector('.edit-task-btn').addEventListener('click', () => {
    setTaskRowEditing(item, !item.classList.contains('is-editing'), { focus: true });
  });
  item.querySelector('.adm-emoji-tile-btn').addEventListener('click', () => toggleEmojiPicker(item));
  ['.task-name-input', '.task-instructions-input', '.task-emoji-select'].forEach(sel => {
    item.querySelector(sel).addEventListener(sel === '.task-emoji-select' ? 'change' : 'input', () => syncTaskSummary(item));
  });
  syncTaskSummary(item);
  return item;
}

/* ---------------------------------------------------------------------------
 * Summary rows (UX review 2026-09-29, Option A): each activity reads as
 * emoji · name · instructions; ✏️ opens that one row into its fields. The
 * fields stay in the DOM either way, so the draft model is unchanged.
 * ------------------------------------------------------------------------- */
function syncTaskSummary(item) {
  const name = item.querySelector('.task-name-input').value.trim();
  const instr = item.querySelector('.task-instructions-input').value.trim();
  const emoji = item.querySelector('.task-emoji-select').value || '📝';
  item.querySelector('.adm-task-emoji').textContent = emoji;
  const tile = item.querySelector('.adm-emoji-tile-btn');
  tile.textContent = emoji;
  tile.setAttribute('aria-label', `Activity icon ${emoji}, change icon`);
  const nameEl = item.querySelector('.adm-task-name');
  nameEl.textContent = name || 'Untitled activity';
  nameEl.classList.toggle('is-empty', !name);
  const instrEl = item.querySelector('.adm-task-instr');
  instrEl.textContent = instr || 'No instructions';
  instrEl.classList.toggle('is-empty', !instr);
  instrEl.title = instr;
  const label = name || 'activity';
  const edit = item.querySelector('.edit-task-btn');
  const editing = item.classList.contains('is-editing');
  edit.setAttribute('aria-label', editing ? `Done editing ${label}` : `Edit ${label}`);
  edit.title = editing ? 'Done' : 'Edit activity';
}

/** One row open at a time; opening a row closes the others (edits stay in the draft). */
function setTaskRowEditing(item, editing, { focus = false } = {}) {
  if (!item) return;
  if (editing) {
    const container = item.parentElement;
    if (container) {
      container.querySelectorAll('.admin-task-item.is-editing').forEach(other => {
        if (other !== item) setTaskRowEditing(other, false);
      });
    }
  }
  item.classList.toggle('is-editing', editing);
  if (!editing && emojiPicker && emojiPicker.item === item) closeEmojiPicker();
  item.querySelector('.edit-task-btn').setAttribute('aria-expanded', String(editing));
  syncTaskSummary(item);
  if (!focus) return;
  if (editing) {
    item.querySelector('.task-name-input').focus({ preventScroll: true });
  } else {
    item.querySelector('.edit-task-btn').focus({ preventScroll: true });
  }
}

/* ---------------------------------------------------------------------------
 * Activity icon picker (docs/prd_activity_icon_picker.md §10). Tapping an open
 * row's icon tile opens #admin-emoji-dialog, stacked over Admin and sized to
 * the screen (only the grid scrolls). The hidden <select class="task-emoji-
 * select"> stays the row's value store; a pick sets its value and fires a
 * bubbling `change` (the select's old path), so syncTaskSummary, the dirty
 * count, Save bar and unsaved guard are untouched.
 * Search covers ~1,850 emoji from emoji_data.js, loaded on first open.
 * ------------------------------------------------------------------------- */
let emojiPicker = null; // { item, tile, current }
let emojiIndexPromise = null;
let emojiIndex = null; // [{ e, words }]

function emojiDialogEl() {
  return document.getElementById('admin-emoji-dialog');
}

function isEmojiPickerOpen() {
  const dialog = emojiDialogEl();
  if (emojiPicker && (!emojiPicker.item.isConnected || !dialog || dialog.classList.contains('hidden'))) {
    emojiPicker = null;
  }
  return !!emojiPicker;
}

/** Lazy import (kid screens never load the data). Retries after a failure. */
function loadEmojiIndex() {
  if (!emojiIndexPromise) {
    emojiIndexPromise = import('./emoji_data.js')
      .then(({ EMOJI_DATA }) => {
        emojiIndex = EMOJI_DATA.map(([e, name, keywords]) => ({
          e,
          words: `${name} ${keywords}`.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
        }));
        return emojiIndex;
      })
      .catch(err => {
        console.error('Icon search data failed to load:', err);
        emojiIndexPromise = null;
        return null;
      });
  }
  return emojiIndexPromise;
}

/**
 * Search results: a pasted emoji is its own single result; otherwise every
 * typed word must start a word of the name or keywords. Curated icons first.
 */
function searchEmoji(query) {
  const pasted = parseSingleEmoji(query);
  if (pasted) return [pasted];
  const terms = String(query).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (terms.length === 0 || !emojiIndex) return [];
  const hits = emojiIndex
    .filter(row => terms.every(t => row.words.some(w => w.startsWith(t))))
    .map(row => row.e);
  // A hit that is a curated icon uses the curated spelling (the data writes some
  // with U+FE0F, e.g. ⚽️), so picking it from search stores the same string.
  const curated = hits.map(e => TASK_EMOJI_CHOICES.find(c => normEmoji(c) === normEmoji(e))).filter(Boolean);
  return [...curated, ...hits.filter(e => !isCuratedEmoji(e))];
}

function renderEmojiPickerBody() {
  const body = document.getElementById('admin-emoji-body');
  const search = document.getElementById('admin-emoji-search');
  if (!body || !search || !emojiPicker) return;
  const { current } = emojiPicker;
  const cell = (e) => `<button type="button" class="adm-emoji-cell" data-emoji="${escapeHtml(e)}" aria-pressed="${normEmoji(e) === normEmoji(current)}" aria-label="${escapeHtml(e)}">${escapeHtml(e)}</button>`;
  const group = (g) => `
      <div class="adm-emoji-group" role="group" aria-label="${escapeHtml(g.label)}">
        <div class="adm-emoji-group-label" aria-hidden="true">${escapeHtml(g.label)}</div>
        <div class="adm-emoji-grid">${g.emoji.map(cell).join('')}</div>
      </div>`;
  const query = search.value.trim();
  if (!query) {
    const groups = isCuratedEmoji(current)
      ? TASK_EMOJI_GROUPS
      : [{ label: 'This activity', emoji: [current] }, ...TASK_EMOJI_GROUPS];
    body.innerHTML = groups.map(group).join('');
    body.dataset.view = 'curated';
    return;
  }
  const hits = searchEmoji(query);
  body.innerHTML = hits.length
    ? group({ label: 'Results', emoji: hits })
    : '<p class="adm-emoji-empty" role="status">No matches</p>';
  body.dataset.view = hits.length ? 'results' : 'empty';
}

function setRowEmoji(item, emoji) {
  const select = item.querySelector('.task-emoji-select');
  if (![...select.options].some(o => o.value === emoji)) {
    const opt = document.createElement('option');
    opt.value = emoji;
    opt.textContent = emoji;
    select.prepend(opt);
  }
  select.value = emoji;
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

function pickEmoji(emoji) {
  if (!isEmojiPickerOpen()) return;
  const { item, current } = emojiPicker;
  if (normEmoji(emoji) !== normEmoji(current)) setRowEmoji(item, emoji);
  closeEmojiPicker({ focusTile: true });
}

function closeEmojiPicker({ focusTile = false } = {}) {
  const dialog = emojiDialogEl();
  const picker = emojiPicker;
  emojiPicker = null;
  if (dialog) dialog.classList.add('hidden');
  if (!picker) return;
  picker.tile.setAttribute('aria-expanded', 'false');
  if (focusTile && picker.tile.isConnected) picker.tile.focus({ preventScroll: true });
}

function openEmojiPicker(item) {
  const dialog = emojiDialogEl();
  if (!dialog) return;
  closeEmojiPicker();
  const tile = item.querySelector('.adm-emoji-tile-btn');
  const current = item.querySelector('.task-emoji-select').value || '📝';
  emojiPicker = { item, tile, current };
  document.getElementById('admin-emoji-current').textContent = current;
  document.getElementById('admin-emoji-activity').textContent =
    item.querySelector('.task-name-input').value.trim() || 'Untitled activity';
  const search = document.getElementById('admin-emoji-search');
  search.value = '';
  renderEmojiPickerBody();
  dialog.classList.remove('hidden');
  tile.setAttribute('aria-expanded', 'true');
  const body = document.getElementById('admin-emoji-body');
  body.scrollTop = 0;
  // Focus the current icon, not the search box, so the iPad keyboard stays down.
  const focusCell = body.querySelector('.adm-emoji-cell[aria-pressed="true"]') || body.querySelector('.adm-emoji-cell');
  if (focusCell) {
    focusCell.focus({ preventScroll: true });
    if (typeof focusCell.scrollIntoView === 'function') focusCell.scrollIntoView({ block: 'nearest' });
  }
  loadEmojiIndex().then(() => {
    // Data arrived while a search was already typed: show its results.
    if (isEmojiPickerOpen() && search.value.trim()) renderEmojiPickerBody();
  });
}

function toggleEmojiPicker(item) {
  if (isEmojiPickerOpen() && emojiPicker.item === item) {
    closeEmojiPicker({ focusTile: true });
    return;
  }
  openEmojiPicker(item);
}

/** Wired once from initAdmin. Escape, ✕ and the scrim close only the picker. */
function bindEmojiPicker() {
  const dialog = emojiDialogEl();
  if (!dialog) return;
  bindBackdropDismiss(dialog, () => closeEmojiPicker({ focusTile: true }));
  document.getElementById('admin-emoji-close-btn').addEventListener('click', () => closeEmojiPicker({ focusTile: true }));
  document.getElementById('admin-emoji-body').addEventListener('click', (e) => {
    const cell = e.target.closest('.adm-emoji-cell');
    if (cell) pickEmoji(cell.dataset.emoji);
  });
  const search = document.getElementById('admin-emoji-search');
  search.addEventListener('input', renderEmojiPickerBody);
  search.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const first = document.querySelector('#admin-emoji-body .adm-emoji-cell');
    if (search.value.trim() && first) pickEmoji(first.dataset.emoji);
  });
  // Capture phase: runs before Admin's document handler and app.js's window
  // handler, so Escape never closes Admin underneath the picker.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !isEmojiPickerOpen()) return;
    e.stopPropagation();
    e.preventDefault();
    closeEmojiPicker({ focusTile: true });
  }, true);
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

/* ---------------------------------------------------------------------------
 * Activities draft model (PRD v2.0 §11.5). The draft is the DOM list. Dirty
 * means "differs from what was rendered from state" — not "was touched" — so
 * editing a name and typing it back leaves the draft clean.
 * ------------------------------------------------------------------------- */
let activitiesBaseline = [];

function readActivityRows(includeRemoved = false) {
  const container = document.getElementById('admin-tasks-list');
  if (!container) return [];
  return [...container.querySelectorAll('.admin-task-item')]
    .filter(item => includeRemoved || item.dataset.removed !== '1')
    .map(item => ({
      item,
      id: item.dataset.taskId,
      isNew: item.dataset.new === '1',
      removed: item.dataset.removed === '1',
      emoji: item.querySelector('.task-emoji-select').value,
      name: item.querySelector('.task-name-input').value.trim(),
      instructions: item.querySelector('.task-instructions-input').value.trim()
    }));
}

function countActivityChanges() {
  const live = readActivityRows();
  const base = activitiesBaseline;
  const baseById = new Map(base.map(b => [b.id, b]));
  const liveIds = new Set(live.map(r => r.id));
  let changes = live.filter(r => r.isNew || !baseById.has(r.id)).length;
  changes += base.filter(b => !liveIds.has(b.id)).length;
  changes += live.filter(r => {
    const b = baseById.get(r.id);
    return b && !r.isNew && (b.emoji !== r.emoji || b.name !== r.name || b.instructions !== r.instructions);
  }).length;
  const kept = live.filter(r => !r.isNew && baseById.has(r.id)).map(r => r.id);
  const baseOrder = base.filter(b => kept.includes(b.id)).map(b => b.id);
  if (kept.join('\n') !== baseOrder.join('\n')) changes += 1;
  return changes;
}

function isActivitiesDirty() {
  return countActivityChanges() > 0;
}

/** Save bar, status line, tab dot and ▲▼ enablement all follow the draft. */
function refreshActivitiesDirty() {
  const n = countActivityChanges();
  const bar = document.getElementById('admin-activities-savebar');
  const status = document.getElementById('admin-activities-dirty-status');
  const tab = document.getElementById('admin-tab-tasks');
  if (bar) bar.classList.toggle('hidden', n === 0);
  if (status) status.textContent = n === 0 ? '' : `● ${n} unsaved change${n === 1 ? '' : 's'}`;
  if (tab) {
    if (n > 0) {
      tab.dataset.dirty = 'true';
      tab.title = 'Activities has unsaved changes';
    } else {
      delete tab.dataset.dirty;
      tab.removeAttribute('title');
    }
  }
  const rows = readActivityRows();
  rows.forEach((r, i) => {
    const up = r.item.querySelector('.move-task-btn[data-dir="up"]');
    const down = r.item.querySelector('.move-task-btn[data-dir="down"]');
    if (up) up.disabled = i === 0;
    if (down) down.disabled = i === rows.length - 1;
  });
}

function isFocusInSaveBar() {
  const bar = document.getElementById('admin-activities-savebar');
  return !!bar && bar.contains(document.activeElement);
}

/** The bar hides after Save/Discard; hand focus to a stable control instead. */
function focusAfterSaveBar() {
  const addBtn = document.getElementById('admin-add-task-btn');
  if (addBtn) addBtn.focus({ preventScroll: true });
}

/**
 * ▲▼ reorder (Q4): moves the row past its nearest visible neighbour. Only
 * active rows are listed, so retired tasks never move (§11.6 #8).
 */
function moveTask(item, dir) {
  const rows = readActivityRows().map(r => r.item);
  const idx = rows.indexOf(item);
  const target = rows[idx + dir];
  if (idx < 0 || !target) return;
  if (dir < 0) target.before(item);
  else target.after(item);
  refreshActivitiesDirty();
  const same = item.querySelector(`.move-task-btn[data-dir="${dir < 0 ? 'up' : 'down'}"]`);
  const other = item.querySelector(`.move-task-btn[data-dir="${dir < 0 ? 'down' : 'up'}"]`);
  (same && !same.disabled ? same : other).focus({ preventScroll: true });
  if (typeof item.scrollIntoView === 'function') item.scrollIntoView({ block: 'nearest' });
}

function renderAdminTasksList() {
  const container = document.getElementById('admin-tasks-list');
  if (!container) return;

  closeEmojiPicker();
  container.innerHTML = '';
  const tasks = state.tasks || [];
  tasks
    .filter(t => t.active !== false)
    .forEach(task => container.appendChild(buildAdminTaskItem(task, false)));
  // Baseline is read back from the DOM so select/trim normalisation can never
  // make a freshly rendered list look dirty.
  activitiesBaseline = readActivityRows().map(({ id, emoji, name, instructions }) => ({ id, emoji, name, instructions }));
  refreshActivitiesDirty();
}

/**
 * Draft-only remove (Phase 0a): hides the row with data-removed="1".
 * state.tasks is untouched until Save Activities applies the soft-delete.
 * An unsaved new row has no history to preserve, so it is dropped without
 * the confirm.
 */
function removeTask(item) {
  if (!item) return;
  if (emojiPicker && emojiPicker.item === item) closeEmojiPicker();
  if (item.dataset.new === '1') {
    item.remove();
    refreshActivitiesDirty();
    return;
  }

  const taskName = escapeHtml(item.querySelector('.task-name-input').value.trim() || 'Activity');
  const taskEmoji = escapeHtml(item.querySelector('.task-emoji-select').value || '📝');

  const removeTaskHtml = `
    <div class="confirm-detail">
      <div class="schedule-hero-card">
        <div class="schedule-hero-label">🗑️ REMOVE ACTIVITY</div>
        <div class="schedule-hero-main">${taskEmoji} ${taskName}</div>
        <div class="schedule-hero-sub">Hide <strong>"${taskName}"</strong> from your active training chart?</div>
      </div>
      <div class="transition-info-callout">
        <div class="transition-callout-title">ℹ️ History Preserved</div>
        <div class="transition-callout-desc">This activity will no longer appear on your weekly training chart, but all previously earned stars, XP, and past weeks will remain safely saved in history.</div>
      </div>
    </div>
  `;

  showCustomConfirm(
    "Remove Activity? 🗑️",
    removeTaskHtml,
    () => {
      item.dataset.removed = '1';
      item.classList.add('hidden');
      refreshActivitiesDirty();
    },
    null,
    "Remove Activity",
    "Keep Activity",
    "pixel-btn danger",
    "pixel-btn greyed-out",
    ADMIN_SURFACE
  );
}

let newTaskSeq = 0;

/** Draft-only add (Phase 0a): appends a data-new row; state.tasks is untouched. */
function addNewTask() {
  const container = document.getElementById('admin-tasks-list');
  if (!container) return;
  newTaskSeq += 1;
  const item = buildAdminTaskItem({
    id: `task_${Date.now()}_${newTaskSeq}`,
    name: 'New Activity',
    emoji: '📝',
    instructions: ''
  }, true);
  container.appendChild(item);
  setTaskRowEditing(item, true);
  refreshActivitiesDirty();
  const nameInput = item.querySelector('.task-name-input');
  if (nameInput) {
    nameInput.focus({ preventScroll: true });
    nameInput.select();
  }
  if (typeof item.scrollIntoView === 'function') item.scrollIntoView({ block: 'nearest' });
}

function generateSlug(text) {
  return text.toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')     // Remove non-word chars (except spaces and hyphens)
    .replace(/[\s_]+/g, '-')       // Replace spaces and underscores with hyphens
    .replace(/^-+|-+$/g, '');     // Trim leading/trailing hyphens
}

const TASK_CONFLICT_MESSAGE = 'This activity was changed on another device.';

/**
 * Save Activities (Phase 0a): reads the DOM draft and merges it BY ID onto the
 * *current* state.tasks (which a Firestore snapshot may have replaced while
 * Admin was open). Validates everything first, then applies atomically:
 *   - edited rows update their task in place;
 *   - removed rows soft-delete (active:false + deletedAt), history kept;
 *   - new rows reactivate a same-name soft-deleted task, else get a unique slug id;
 *   - tasks not shown in the list (inactive, or added elsewhere) are kept.
 * A row whose task no longer exists / was removed elsewhere is a conflict:
 * the draft is kept, the row is flagged inline, nothing is written.
 */
function saveAdminTasks({ confirmedBadgeLoss = false } = {}) {
  const container = document.getElementById('admin-tasks-list');
  if (!container) return false;

  const rows = readActivityRows(true);
  const liveRows = rows.filter(r => !r.removed);

  if (liveRows.some(r => !r.name)) {
    setTaskRowEditing(liveRows.find(r => !r.name).item, true);
    adminNotice("Activity Error ❌", "Activity name cannot be empty!");
    return false;
  }

  if (!state.tasks) state.tasks = [];
  const tasks = state.tasks;
  const findTask = id => tasks.find(t => t.id === id);

  container.querySelectorAll('.admin-task-conflict').forEach(el => el.remove());
  const conflicts = liveRows.filter(r => {
    if (r.isNew) return false;
    const t = findTask(r.id);
    return !t || t.active === false;
  });
  if (conflicts.length > 0) {
    conflicts.forEach(r => {
      const msg = document.createElement('div');
      msg.className = 'admin-task-conflict';
      msg.setAttribute('role', 'alert');
      msg.textContent = TASK_CONFLICT_MESSAGE;
      r.item.appendChild(msg);
      setTaskRowEditing(r.item, true);
    });
    adminNotice(
      "Couldn't Save ⚠️",
      `${TASK_CONFLICT_MESSAGE} Your changes are still here — remove that activity or close Admin to reload the list, then try again.`
    );
    return false;
  }

  const today = formatLocalDate(new Date());
  const rowTask = new Map();
  // Snapshot so a save that would take back this week's badge can be undone until
  // the parent confirms (owner 2026-10-21, D2).
  const tasksBefore = JSON.parse(JSON.stringify(tasks));

  rows.filter(r => r.removed && !r.isNew).forEach(r => {
    const t = findTask(r.id);
    if (t && t.active !== false) {
      t.active = false;
      t.deletedAt = today;
    }
  });

  liveRows.filter(r => !r.isNew).forEach(r => {
    const t = findTask(r.id);
    t.emoji = r.emoji;
    t.name = r.name;
    t.instructions = r.instructions;
    rowTask.set(r, t);
  });

  liveRows.filter(r => r.isNew).forEach(r => {
    const deletedMatch = tasks.find(t => t.active === false && (t.name || '').toLowerCase() === r.name.toLowerCase());
    if (deletedMatch) {
      deletedMatch.active = true;
      deletedMatch.deletedAt = null;
      deletedMatch.emoji = r.emoji;
      deletedMatch.instructions = r.instructions;
      rowTask.set(r, deletedMatch);
      return;
    }
    const slugId = generateSlug(r.name) || 'activity';
    let finalId = slugId;
    let counter = 2;
    while (tasks.some(t => t.id === finalId)) {
      finalId = `${slugId}-${counter}`;
      counter++;
    }
    const created = {
      id: finalId,
      name: r.name,
      emoji: r.emoji,
      concept: 'Keep practicing!',
      instructions: r.instructions,
      active: true,
      createdAt: today,
      deletedAt: null
    };
    tasks.push(created);
    rowTask.set(r, created);
  });

  applyDraftOrder(tasks, liveRows.map(r => rowTask.get(r)));

  const loss = (!confirmedBadgeLoss && typeof appCallbacks.describeWeeklyBadgeLoss === 'function')
    ? appCallbacks.describeWeeklyBadgeLoss() : null;
  if (loss) {
    tasks.splice(0, tasks.length, ...tasksBefore);
    const child = state.childName || 'This child';
    const detail = loss.shortTasks.map(t => `${t.name} would still need ${t.needed} check${t.needed === 1 ? '' : 's'}`).join('; ');
    showCustomConfirm(
      "Take back this week's badge? ⚠️",
      `Saving takes back ${child}'s ${loss.badgeName} badge for this week.${detail ? ' ' + detail + '.' : ''}`,
      () => { saveAdminTasks({ confirmedBadgeLoss: true }); },
      null,
      "Save anyway",
      "Cancel",
      "pixel-btn danger",
      "pixel-btn greyed-out",
      ADMIN_SURFACE
    );
    return false;
  }

  saveState();
  renderState(true);
  renderAdminTasksList();
  showAdminToast("Activities Saved ✨", "Activities saved successfully!");
  if (typeof appCallbacks.recheckWeeklyGoals === 'function') appCallbacks.recheckWeeklyGoals();
  return true;
}

/**
 * ▲▼ order (§11.6 #8): the listed tasks are written back into the array slots
 * they already occupy, in draft order. Every other task — retired ones and any
 * added on another device — keeps its exact index.
 */
function applyDraftOrder(tasks, draftOrdered) {
  const ordered = [...new Set(draftOrdered.filter(Boolean))];
  const members = new Set(ordered);
  const slots = [];
  tasks.forEach((t, i) => { if (members.has(t)) slots.push(i); });
  slots.forEach((slot, k) => { tasks[slot] = ordered[k]; });
}

const COPY_FALLBACK = {
  title: 'Copy this backup code',
  description: "Couldn't copy automatically. The code is selected below — copy it and keep it somewhere safe."
};

function copyBackupCode(code, successTitle, successMessage) {
  const fallback = () => showBackupCode({ ...COPY_FALLBACK, code });
  if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
    fallback();
    return;
  }
  navigator.clipboard.writeText(code)
    .then(() => showAdminToast(successTitle, successMessage))
    .catch(fallback);
}

function exportState() {
  copyBackupCode(JSON.stringify(state), "Code Copied 📋", "This child's backup code is on the clipboard. Save it somewhere safe.");
}

function validateChildBackup(code) {
  let parsed;
  try {
    parsed = JSON.parse(code);
  } catch (e) {
    return { ok: false, title: "IMPORT ERROR", message: "That code couldn't be read. Make sure you copied all of it." };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, title: "IMPORT ERROR", message: "Invalid backup code format!" };
  }
  if ((parsed.level !== undefined || parsed.partnersData !== undefined) && parsed.grid !== undefined) {
    return { ok: true, value: parsed };
  }
  return { ok: false, title: "IMPORT ERROR", message: "This isn't a child backup code. Make sure you copied the entire code." };
}

async function importState() {
  const name = state.childName || 'this child';
  const parsed = await readBackupCode({
    title: 'Restore from code',
    description: `Paste a child backup code. It replaces ${name}'s current progress.`,
    validate: validateChildBackup
  });
  if (!parsed) return;
  showCustomConfirm(
    "Restore Backup? ⚠️",
    `Restoring overwrites ${name}'s current progress with the backup. This can't be undone.`,
    () => {
      // The Parent PIN is family-wide: a child backup must not bring back the
      // passcode that was current when it was exported. The V20 migration in
      // replaceState strips it too; this delete keeps the intent explicit.
      const restored = { ...parsed };
      delete restored.adminPassword;
      replaceState(restored);
      saveState();
      renderState(true);
      showCustomNotification("RESTORE SUCCESS", "Trainer progress restored successfully!");
      const adminModalEl = document.getElementById('admin-modal');
      if (adminModalEl) adminModalEl.classList.add('hidden');
    },
    null,
    "Restore",
    "Cancel",
    "pixel-btn danger",
    "pixel-btn greyed-out",
    ADMIN_SURFACE
  );
}

async function exportCloudState() {
  try {
    const data = await appCallbacks.exportCloudData();
    if (!data) {
      adminNotice("EXPORT FAILED ❌", "No cloud data found. Ensure you are logged in and have profiles.");
      return;
    }
    copyBackupCode(JSON.stringify(data), "Family Code Copied 📋", "The family backup code is on the clipboard. It includes the Parent PIN — store it privately.");
  } catch (err) {
    console.error("Cloud export failed:", err);
    adminNotice("EXPORT ERROR ❌", "Failed to export cloud data: " + err.message);
  }
}

function validateFamilyBackup(code) {
  let parsed;
  try {
    parsed = JSON.parse(code);
  } catch (e) {
    return { ok: false, title: "PARSE ERROR ❌", message: "That code couldn't be read. Make sure you copied all of it." };
  }
  if (parsed && typeof parsed === 'object' && parsed.profiles) {
    return { ok: true, value: parsed };
  }
  return { ok: false, title: "INVALID CODE ❌", message: "This isn't a family backup code." };
}

// How long a family restore may wait on the cloud before the parent is told it is
// still pending (offline). Test seam: setCloudRestoreSlowMsMock(ms | null).
const CLOUD_RESTORE_SLOW_MS = 8000;
let cloudRestoreSlowMs = CLOUD_RESTORE_SLOW_MS;
export function setCloudRestoreSlowMsMock(ms) {
  cloudRestoreSlowMs = typeof ms === 'number' ? ms : CLOUD_RESTORE_SLOW_MS;
}

async function importCloudState() {
  const parsed = await readBackupCode({
    title: 'Restore family from code',
    description: 'Paste a family backup code. It replaces every child and all progress.',
    validate: validateFamilyBackup
  });
  if (!parsed) return;
  showCustomConfirm(
    "Restore Full Cloud Backup? ⚠️",
    "Restoring completely overwrites ALL children and their progress with the backup. This can't be undone.",
    async () => {
      // The Firestore write only settles once the server acknowledges it, so
      // with no connection it waits silently (and finishes on reconnect). Tell
      // the parent instead of showing nothing.
      const slowTimer = setTimeout(() => {
        adminNotice("STILL RESTORING ⏳", "Can't reach the cloud right now. Keep this page open: the restore finishes by itself when the connection is back, and you'll see a confirmation.");
      }, cloudRestoreSlowMs);
      try {
        await appCallbacks.importCloudData(normalizeFamilyBackup(parsed));
        clearTimeout(slowTimer);
        showCustomNotification("RESTORE SUCCESS", "Full family progress restored successfully!");
        const adminModalEl = document.getElementById('admin-modal');
        if (adminModalEl) adminModalEl.classList.add('hidden');
      } catch (err) {
        clearTimeout(slowTimer);
        console.error("Cloud restore failed:", err);
        adminNotice("RESTORE ERROR ❌", "Failed to restore cloud data: " + err.message);
      }
    },
    null,
    "Restore Everything",
    "Cancel",
    "pixel-btn danger",
    "pixel-btn greyed-out",
    ADMIN_SURFACE
  );
}

function renderClaimedRewardsHistory() {
  const listContainer = document.getElementById('claimed-rewards-history-list');
  if (!listContainer) return;
  
  listContainer.innerHTML = '';
  const history = state.claimedRewardsHistory || [];
  
  if (history.length === 0) {
    listContainer.innerHTML = '<p class="no-rewards">No rewards claimed yet.</p>';
    return;
  }
  
  history.forEach(item => {
    const itemEl = document.createElement('div');
    itemEl.className = 'reward-history-item';
    
    const formattedDate = new Date(item.date).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
    
    itemEl.innerHTML = `
      <div class="reward-history-name ${item.type === 'mega' ? 'mega' : ''}">
        <span class="reward-emoji">${item.type === 'mega' ? '👑' : '🎁'}</span>
        <span class="reward-text">${item.reward}</span>
      </div>
      <div class="reward-history-meta">
        ${formattedDate} • Week ${item.weekNumber} • ${item.partner} (LV ${item.level})
      </div>
    `;
    listContainer.appendChild(itemEl);
  });
}



const RELOAD_HINT_ONLINE = 'Reload needs internet. Progress is kept.';
const RELOAD_HINT_OFFLINE = "You're offline. Reload needs internet.";

/** Reload latest version is disabled offline, so a kid tablet is never left without the app. */
function refreshReloadAvailability() {
  const btn = adminForceUpdateBtn || document.getElementById('admin-force-update-btn');
  if (!btn) return;
  const offline = navigator.onLine === false;
  btn.disabled = offline;
  const hint = document.getElementById('admin-force-update-hint');
  if (hint) hint.textContent = offline ? RELOAD_HINT_OFFLINE : RELOAD_HINT_ONLINE;
}

function reloadLatestVersion() {
  const done = () => appCallbacks.reload();
  const clearCaches = () => ('caches' in window)
    ? caches.keys().then(keys => Promise.all(keys.map(key => caches.delete(key))))
    : Promise.resolve();
  const unregister = () => ('serviceWorker' in navigator)
    ? navigator.serviceWorker.getRegistrations().then(regs => Promise.all(regs.map(r => r.unregister())))
    : Promise.resolve();
  unregister().then(clearCaches).then(done).catch(err => {
    console.error("Error during reload:", err);
    done();
  });
}

function forceAppUpdate() {
  if (navigator.onLine === false) {
    refreshReloadAvailability();
    adminNotice("You're Offline 📡", "Reloading needs internet. Try again when this device is back online.");
    return;
  }
  showCustomConfirm(
    "Reload the latest version? 🔄",
    "The app will restart and load the newest version. Needs internet. Progress (levels, badges, history) is kept.",
    () => {
      if (navigator.onLine === false) {
        refreshReloadAvailability();
        adminNotice("You're Offline 📡", "Reloading needs internet. Try again when this device is back online.");
        return;
      }
      reloadLatestVersion();
    },
    null,
    "Reload",
    "Cancel",
    "pixel-btn",
    "pixel-btn greyed-out",
    ADMIN_SURFACE
  );
}
