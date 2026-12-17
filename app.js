import { 
  state, 
  saveState, 
  loadState, 
  runStateDiagnostics,
  getStageInfo,
  resetStateToDefault,
  ADMIN_PASSWORD,
  DAYS,
  XP_LEVEL_THRESHOLD,
  XP_DAILY_BONUS,
  XP_PER_TASK,
  XP_BONUS_TASK,
  isDayComplete,
  isTaskOffPlan,
  getDayTaskCounts,
  isRestDay,
  setZeroRequiredRuleStartMock,
  rollNewWeeklyBadge,
  getTaskRequiredDays,
  replaceState,
  mergeConcurrentStates,
  migrateStateCopy,
  getDefaultStateTemplate,
  buildWipedChildState,
  registerOnSave,
  getEarliestDataWeekStartDate,
  milestonesHidden,
  rewardsHidden,
  getRewardsView,
  setRewardsView,
  countsTowardGoal
} from './state.js';
import { LATEST_SCHEMA_VERSION, runMigrations } from './migrations.js';
import { formatLocalDate, getWeekStart, getDateOfColumn, getLocalDate, getFormattedDateRange, getHistoricalWeekIntervals, getWeekColumnStates, getColumnState } from './date_utils.js';
import { 
  loginFamily, 
  logoutFamily, 
  subscribeToAuth, 
  subscribeToProfiles, 
  createChildProfile, 
  deleteChildProfile,
  subscribeToProfileState, 
  saveProfileStateToCloud,
  exportFamilyData,
  importFamilyData,
  saveProfileRewardsToCloud,
  useEmulator,
  useProd,
  useStaging,
  saveAdminPasswordToCloud,
  buildFamilyPasscodeUpdate,
  sendFamilyPasswordReset,
  changeFamilyPassword,
  getFamilyEmail,
  reauthenticateFamily,
  ensureFamilyPasscodeInCloud,
  fetchProfileFromServer,
  saveProfileStateIfUnchanged,
  deleteFamilyAccount,
  saveFamilyHolidayToCloud
} from './firebase.js';
// Family sign-in calls, swappable in tests (setFamilyAuthMock).
let sendFamilyPasswordResetFn = (email) => sendFamilyPasswordReset(email);
let changeFamilyPasswordFn = (currentPassword, newPassword) => changeFamilyPassword(currentPassword, newPassword);
let getFamilyEmailFn = () => getFamilyEmail();
let reauthenticateFamilyFn = (password) => reauthenticateFamily(password);
// Sign out / delete the family account (prd_parent_pin_and_family_signin.md §8).
let logoutFamilyFn = () => logoutFamily();
let deleteFamilyAccountFn = (password) => deleteFamilyAccount(password);
let clearLocalDataFn = () => localStorage.clear();
// While the family account is being deleted, snapshots of the vanishing doc and
// pending saves are ignored, so this device never shows an empty picker or writes.
let familyDeletionInProgress = false;
// Parent PIN backfill (prd_parent_pin_and_family_signin.md §7, Phase 1).
// Cloud writes are off in test mode; tests swap this via setEnsureFamilyPasscodeMock.
let ensureFamilyPasscodeFn = (value) => location.search.includes('runTests=true')
  ? Promise.resolve(false)
  : ensureFamilyPasscodeInCloud(value);
let familyPasscodeBackfillInFlight = false;
// Doc-level PIN save; swappable in tests (setSaveAdminPasswordMock).
let saveAdminPasswordFn = (newPassword) => saveAdminPasswordToCloud(newPassword);
// Holiday Mode switch (docs/prd_holiday_mode.md); swappable in tests (setSaveFamilyHolidayMock).
const defaultSaveFamilyHoliday = (turnOn) => saveFamilyHolidayToCloud(turnOn, formatLocalDate(getLocalDate(state?.timezoneOffset)));
let saveFamilyHolidayFn = defaultSaveFamilyHoliday;
// Put this device's last known holiday backdrop up before the cloud snapshot arrives.
initHolidayFromCache();
let deleteChildProfileFn = deleteChildProfile;
let saveProfileRewardsToCloudFn = saveProfileRewardsToCloud;
let createChildProfileFn = (name, targetState, avatarId) => {
  if (location.search.includes('runTests=true')) {
    const profileId = name.toLowerCase().replace(/[^a-z0-9]/g, '_') + '_' + Date.now().toString().slice(-4);
    profilesList.push({
      id: profileId,
      name: name,
      avatarId: avatarId || '25',
      state: targetState
    });
    renderProfilesGrid();
    renderAdminProfilesList();
    return Promise.resolve(profileId);
  }
  return createChildProfile(name, targetState, avatarId);
};
let subscribeToProfileStateFn = (profileId, callback, errorCallback) => {
  if (location.search.includes('runTests=true')) {
    // In test mode, immediately callback with local state copy
    setTimeout(() => callback(JSON.parse(JSON.stringify(state))), 0);
    return () => {};
  }
  return subscribeToProfileState(profileId, callback, errorCallback);
};
// Wake-up check: reads one child's state from the server. Off in test mode;
// tests swap it via setFetchProfileFromServerMock.
let fetchProfileFromServerFn = (profileId) => location.search.includes('runTests=true')
  ? Promise.resolve(null)
  : fetchProfileFromServer(profileId);
// Revision-checked cloud save (option B); tests swap it via setSaveIfUnchangedMock.
let saveProfileStateIfUnchangedFn = (profileId, localState, expectedUpdatedAt) =>
  saveProfileStateIfUnchanged(profileId, localState, expectedUpdatedAt);

// Pokémon Gym Badge Star Assets (Option 1: Vector SVG with charcoal border & accessible text fallbacks)
const EARNED_STAR_HTML = `<svg class="earned-star-svg" width="27" height="27" viewBox="0 0 32 32" aria-hidden="true" focusable="false"><polygon points="16,2 20.3,11.5 30.5,12.7 23,19.5 25,29.5 16,24.5 7,29.5 9,19.5 1.5,12.7 11.7,11.5" fill="#ffcb05" stroke="#2d3748" stroke-width="2.6" stroke-linejoin="round"/><polygon points="16,2 20.3,11.5 16,24.5 7,29.5 9,19.5 1.5,12.7 11.7,11.5" fill="#d97706" opacity="0.32"/><circle cx="16" cy="10" r="2.2" fill="#ffffff" opacity="0.9"/><polygon points="16,4.5 18,10 14,10" fill="#ffffff" opacity="0.85"/></svg><span class="sr-only">🌟</span>`;
const HEADER_STAR_HTML = `<svg class="header-star-svg" width="22" height="22" viewBox="0 0 32 32" aria-hidden="true" focusable="false"><polygon points="16,2 20.3,11.5 30.5,12.7 23,19.5 25,29.5 16,24.5 7,29.5 9,19.5 1.5,12.7 11.7,11.5" fill="#ffcb05" stroke="#2d3748" stroke-width="2.6" stroke-linejoin="round"/><polygon points="16,2 20.3,11.5 16,24.5 7,29.5 9,19.5 1.5,12.7 11.7,11.5" fill="#f59e0b" opacity="0.35"/><polygon points="16,5 17.5,10.5 13,10.5" fill="#ffffff" opacity="0.8"/></svg>`;
const GHOST_STAR_HTML = `<svg class="ghost-star-svg" width="27" height="27" viewBox="0 0 32 32" aria-hidden="true" focusable="false"><polygon points="16,2 20.3,11.5 30.5,12.7 23,19.5 25,29.5 16,24.5 7,29.5 9,19.5 1.5,12.7 11.7,11.5" fill="#f1f5f9" stroke="#94a3b8" stroke-width="2.2" stroke-linejoin="round"/></svg><span class="sr-only">☆</span>`;
// Past zero-required day with nothing completed: no star, streak paused (prd_star_vault.md §3.2.1).
const REST_DAY_HTML = `<div class="badge-indicator locked rest-day" title="Rest day — streak paused 💤">💤</div>`;
import { promptParentPassword, setFamilyPasscode, getParentPasscode, describeAuthError, resolveLegacyFamilyPasscode, normalizeFamilyBackup, setFamilyHoliday } from './admin.js';
import { initHolidayFromCache, normalizeHoliday, buildHolidayToggle, getHolidaySoundSet, getActiveHoliday } from './holidays.js';
import { initRewardsAdmin, openEditRewardsModal, bindRewardsEditorEvents } from './rewards_admin.js';

let currentViewingWeekStartDate = null;
let viewingHistoricalDayIndex = 0;
let lastViewedWeekForSimplified = null;
let lastJustCheckedKey = null;

/* Big Buttons day preview (prd_simplified_chart_style.md §3.3, owner 2026-11-15).
   In the current week a day-pill tap only changes which day the cards show:
   no PIN, no "Switch Day?", nothing saved or synced. Editing a past day still
   goes through the ball tap → handleCheckboxChange → withParentApproval path.
   Runtime-only; returns to the active day after a minute without taps, when
   the tablet wakes, on profile/week change and whenever activeDay changes. */
let bigButtonsPreviewCol = null; // column index being previewed, or null
let bigButtonsPreviewTimer = null;

function getBigButtonsPreviewMs() {
  return location.search.includes('runTests=true') ? 1500 : 60 * 1000;
}

function clearBigButtonsPreview({ render = false } = {}) {
  if (bigButtonsPreviewTimer) {
    clearTimeout(bigButtonsPreviewTimer);
    bigButtonsPreviewTimer = null;
  }
  if (bigButtonsPreviewCol === null) return false;
  bigButtonsPreviewCol = null;
  if (render) renderSimplifiedView();
  return true;
}

// (Re)starts the one-minute "back to the active day" timer while previewing.
function touchBigButtonsPreview() {
  if (bigButtonsPreviewCol === null) return;
  if (bigButtonsPreviewTimer) clearTimeout(bigButtonsPreviewTimer);
  bigButtonsPreviewTimer = setTimeout(() => {
    bigButtonsPreviewTimer = null;
    clearBigButtonsPreview({ render: true });
  }, getBigButtonsPreviewMs());
}

function setBigButtonsPreview(colIndex) {
  bigButtonsPreviewCol = colIndex;
  touchBigButtonsPreview();
  renderSimplifiedView();
}

const APP_VERSION = 'v1.8.0 (v58)';

// The debug "Future Edits" switch is remembered per device on the LOCAL test site
// only (owner 2026-10-21). On the live site it still resets on every reload, so
// it can never get stuck on for the kids.
const FUTURE_EDITS_STORAGE_KEY = 'kpc_debug_future_edits';
function isFutureEditsRemembered() {
  if (!useEmulator) return false;
  try { return localStorage.getItem(FUTURE_EDITS_STORAGE_KEY) === '1'; } catch (e) { return false; }
}
function rememberFutureEdits(on) {
  if (!useEmulator) return;
  try {
    if (on) localStorage.setItem(FUTURE_EDITS_STORAGE_KEY, '1');
    else localStorage.removeItem(FUTURE_EDITS_STORAGE_KEY);
  } catch (e) { /* storage unavailable: behaves like the live site */ }
}

function areFutureEditsAllowed() {
  if (window.__mock_allow_future_edits__ !== undefined) {
    return window.__mock_allow_future_edits__;
  }
  const isTestMode = location.search.includes('runTests=true');
  return isTestMode || isFutureEditsRemembered();
}

let idleTimer = null;
let isCloudSavePending = false;

/* Wake-up freshness check (owner 2026-11-25). Each save replaces the child's
   whole cloud state, so a tablet that slept through phone check-offs must not
   save from its old copy. After the screen has been hidden for over 30 s, or
   the connection comes back, the app asks the server which save it holds
   (profiles.<id>.updatedAt). Until it answers, the Start New Week prompt and
   pill and the week-over day clearing wait. A newer cloud copy loads first.
   Awake, connected devices never wait. TC147. */
let lastKnownCloudUpdatedAt = null;
let isCloudFreshnessCheckPending = false;
let freshnessCheckInFlight = false;
// The wake-up check found a newer cloud copy while a save was waiting: the hold
// stays until that save has merged with it (review N1).
let freshnessWaitingForSave = false;
// Failed wake-up checks in a row. After START_ANYWAY_AFTER_FAILS a parent can
// start the week anyway (PIN) during an internet outage (review H6).
let freshnessFailCount = 0;
const START_ANYWAY_AFTER_FAILS = 2;
let startWeekRequestedDuringSync = false;
let cloudSyncIndicatorTimer = null;
let documentHiddenAt = null;
const FRESHNESS_HIDDEN_THRESHOLD_MS = 30 * 1000;
let FRESHNESS_TIMEOUT_MS = 8000; // tests shorten it (setFreshnessTimeoutMock)
const SYNC_INDICATOR_DELAY_MS = 500;

/* Connection banner (owner 2026-11-25, docs/prd_week_over_start_new_week.md §10).
   Taps made offline live only in the open app's memory (memory-only Firestore
   cache; boot never paints from localStorage), so closing the app loses them.
   One banner at the top says so: offline with taps waiting, offline with none,
   saving after reconnect, a save stuck while "online", then "All saved!".
   Unsaved = a cloud save the server hasn't confirmed (isCloudSavePending). TC148. */
let cloudSavePendingSince = null;
let connectionBannerState = null;
let connectionProblemShown = false;
let connectionStuckTimer = null;
let connectionSavedTimer = null;
let CONNECTION_STUCK_MS = 15 * 1000; // tests shorten (setConnectionTimingMock)
let CONNECTION_SAVED_MS = 4000;
let isOfflineFn = () => navigator.onLine === false; // tests swap (setOfflineMock)

/* Revision-checked saves (option B, owner 2026-11-25; docs/prd_week_over_start_new_week.md
   §11). cloudBaseState is the cloud copy this device last saw (with
   lastKnownCloudUpdatedAt). A save only lands if the cloud still holds that copy;
   otherwise mergeConcurrentStates (state.js) folds this device's changes into the
   newer copy and the save is tried again. Offline, saves wait and retry. TC149. */
let cloudBaseState = null;
let cloudSaveInFlight = false;
let cloudSaveQueued = false;
let cloudSaveRetryTimer = null;
let cloudSaveRetryDelayMs = 10 * 1000;
const CLOUD_SAVE_MAX_ATTEMPTS = 4;
const CLOUD_SAVE_RETRY_MAX_MS = 60 * 1000;
const PERMANENT_SAVE_ERRORS = ['permission-denied', 'unauthenticated', 'invalid-argument', 'not-found'];
// Sends any debounced save now (set up with the save pipeline; no-op in test mode).
let flushCloudSaveFn = () => {};
// Last screen touch, so "All saved!" never moves the page under a finger (review H9).
let lastPointerDownAt = 0;
let CONNECTION_HIDE_TOUCH_GRACE_MS = 1500; // tests shorten (setConnectionTimingMock)
function getIdleTimeoutMs() {
  if (location.search.includes('runTests=true') || location.search.includes('runMigrationTest=true')) {
    return 200; // 200ms in test mode
  }
  const minutes = (state && state.idleTimeout !== undefined) ? state.idleTimeout : 10;
  return minutes * 60 * 1000;
}

/* ============================================================
   Parent Grace Session (Past Day Edit Approval)
   See: docs/prd_parent_past_day_approval.md

   Session state is RUNTIME-ONLY and never persisted to
   localStorage or Firebase, so a refresh, PWA close, or device
   switch immediately re-locks past-day editing.
   ============================================================ */
let parentGraceExpiresAt = 0; // Epoch ms; 0 = locked
let parentGraceIntervalId = null;

function getParentGraceMs() {
  if (location.search.includes('runTests=true') || location.search.includes('runMigrationTest=true')) {
    return 2000; // 2s in test mode so expiry is verifiable without stalling the suite
  }
  const mins = [1, 2, 5].includes(state && state.parentGraceMinutes) ? state.parentGraceMinutes : 2;
  return mins * 60 * 1000;
}

// Is the current profile gated behind parent approval for past days?
function isPastDayLocked() {
  return Boolean(state && state.lockPastDays);
}

function isParentGraceActive() {
  return Date.now() < parentGraceExpiresAt;
}

/**
 * True when the given date requires a parent passcode right now.
 * Past dates only; today and future days are unaffected by this feature.
 */
function requiresParentApproval(dateStr) {
  if (!isPastDayLocked()) return false;
  if (isParentGraceActive()) return false;
  const todayStr = formatLocalDate(getLocalDate(state?.timezoneOffset));
  return dateStr < todayStr;
}

function formatGraceClock(ms) {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function renderParentGraceDock() {
  const dock = document.getElementById('parent-grace-dock');
  const timerEl = document.getElementById('parent-grace-timer');
  if (!dock || !timerEl) return;

  if (!isParentGraceActive()) {
    dock.classList.add('hidden');
    return;
  }
  dock.classList.remove('hidden');
  timerEl.textContent = formatGraceClock(parentGraceExpiresAt - Date.now());
}

/**
 * Ends the grace session. When the active column is a past day we return the
 * child to Today so they are never left standing on an unlocked past column.
 */
function clearParentGrace({ revertToToday = true, notify = false, settle = false } = {}) {
  const wasActive = parentGraceExpiresAt !== 0;
  parentGraceExpiresAt = 0;
  if (parentGraceIntervalId) {
    clearInterval(parentGraceIntervalId);
    parentGraceIntervalId = null;
  }

  const dock = document.getElementById('parent-grace-dock');
  if (dock) dock.classList.add('hidden');

  if (!wasActive) return;

  clearBigButtonsPreview();

  // Fix last week shares this session: ending it returns to the current week.
  const wasLastWeekEdit = isLastWeekEditActive();
  const badgeNoticeShown = wasLastWeekEdit ? endLastWeekEdit({ settle }) : false;

  if (revertToToday) {
    const todayRealDay = getLocalDate(state?.timezoneOffset).getDay();
    if (state.activeDay !== todayRealDay) {
      // Big Buttons (owner 2026-11-15): keep showing the day the parent was
      // editing, locked again, as a runtime preview. activeDay still returns
      // to today, so the next catch lands on today and nothing stale syncs.
      let keepCol = -1;
      if (state.chartStyle === 'big-buttons' && !wasLastWeekEdit && !isViewingPastWeek()) {
        keepCol = getWeekColumnStates(state, currentViewingWeekStartDate).findIndex(c => c.state.startsWith('ACTIVE'));
      }
      state.activeDay = todayRealDay;
      saveState();
      if (keepCol !== -1) {
        bigButtonsPreviewCol = keepCol;
        touchBigButtonsPreview();
      }
      updateActiveColumnUI();
    }
  }

  // A badge celebration or take-back notice replaces "Edit Window Closed" (one modal at a time).
  if (notify && !badgeNoticeShown) {
    const stayed = bigButtonsPreviewCol !== null;
    showCustomNotification(
      "Edit Window Closed 🔒",
      wasLastWeekEdit ? "Parent edit window ended. Back to this week!"
        : (stayed ? "Parent edit window ended. This day is locked again." : "Parent edit window ended. Back to Today!")
    );
  }
}

function startParentGrace() {
  // Expiry is computed once at unlock time, so changing the duration setting
  // mid-session never extends or truncates a window already in flight.
  parentGraceExpiresAt = Date.now() + getParentGraceMs();

  if (parentGraceIntervalId) clearInterval(parentGraceIntervalId);
  parentGraceIntervalId = setInterval(() => {
    if (!isParentGraceActive()) {
      clearParentGrace({ revertToToday: true, notify: true, settle: true });
      return;
    }
    renderParentGraceDock();
  }, 250);

  renderParentGraceDock();
}

/**
 * Runs `onApproved` immediately when no approval is needed or a grace session
 * is already running; otherwise prompts for the parent passcode first and
 * opens a new grace window on success.
 */
function withParentApproval(dateStr, onApproved) {
  if (!requiresParentApproval(dateStr)) {
    onApproved();
    return;
  }
  const mins = [1, 2, 5].includes(state && state.parentGraceMinutes) ? state.parentGraceMinutes : 2;
  promptParentPassword(() => {
    startParentGrace();
    onApproved();
  }, `Enter the Parent PIN to unlock editing for previous days (${mins}-minute window):`);
}

/* ============================================================
   Fix Last Week (docs/prd_parent_edit_last_week.md)

   A parent opens it from Admin (already PIN-gated) to tick or
   untick activities in the most recent archived week. It rides
   on the grace session for its timer and dock. Runtime-only.
   Stars, streak and XP update per tap. The week's badge (and
   its Mega step) settles once at Done ✅ or timer expiry
   (settleLastWeekBadge, PRD §9.1); rewards stay in person.
   ============================================================ */
let lastWeekEditStart = null; // startDate of the archived week being fixed

// The archived interval immediately before the current week, or null.
function getLastArchivedInterval() {
  if (!state || !state.weekStartDate) return null;
  const archived = getHistoricalWeekIntervals(state, state.weekStartDate)
    .filter(i => i.startDate < state.weekStartDate);
  return archived.length ? archived[archived.length - 1] : null;
}

function isLastWeekEditActive() {
  return lastWeekEditStart !== null;
}

function isLastWeekEditCell(dateStr) {
  if (!lastWeekEditStart || currentViewingWeekStartDate !== lastWeekEditStart) return false;
  const interval = getLastArchivedInterval();
  return !!(interval && interval.startDate === lastWeekEditStart && interval.activeDates.includes(dateStr));
}

const LAST_WEEK_SUB_DEFAULT = "Stars & XP update";

// Dock line for Fix last week: says what Done ✅ will do with the week's badge
// (owner 2026-11-29, PRD §9.1). Returns { text, highlight }.
function lastWeekDockText(weekStart) {
  const history = state.weeklyHistory[weekStart];
  if (!history || !history.badgeId) return { text: LAST_WEEK_SUB_DEFAULT, highlight: false };
  const name = getPokemonName(history.badgeId);
  const meets = archivedWeekMeetsEveryGoal(weekStart);
  if (history.weeklyClaimed && history.retroAward && !meets) {
    return { text: `Not every goal is met · Done ✅ takes back the ${name} badge`, highlight: false };
  }
  if (history.weeklyClaimed) return { text: `Stars & XP update · ${name} badge earned ✅`, highlight: false };
  if (meets) return { text: `Every goal met 🎉 · tap Done ✅ to give the ${name} badge`, highlight: true };
  return { text: `Stars & XP update · meet every goal to earn the ${name} badge`, highlight: false };
}

function setGraceDockMode(lastWeek) {
  const dock = document.getElementById('parent-grace-dock');
  const label = document.getElementById('parent-grace-label');
  const sub = document.getElementById('parent-grace-sub');
  const btn = document.getElementById('parent-grace-lock-btn');
  if (dock) dock.classList.toggle('last-week-mode', lastWeek);
  if (label) label.textContent = lastWeek ? '✏️ Editing last week' : '🗝️ Parent Edit Active';
  if (sub) {
    sub.textContent = LAST_WEEK_SUB_DEFAULT;
    sub.classList.toggle('hidden', !lastWeek);
  }
  if (btn) {
    btn.textContent = lastWeek ? 'Done ✅' : 'Lock Now 🔒';
    btn.classList.toggle('danger', !lastWeek);
    btn.classList.toggle('info', lastWeek);
  }
}

// Did every goal get met in the archived week? Mirrors checkWeeklySuccess for a past interval.
function archivedWeekMeetsEveryGoal(weekStart) {
  return weekMeetsEveryGoal(weekStart, (state.tasks || []).filter(task => isTaskActiveInWeek(task, weekStart)));
}

// Fix last week no longer gives or takes back badges per tap (owner 2026-11-29,
// PRD §9.1): the dock says what Done ✅ will do, and settleLastWeekBadge runs
// once at Done or when the timer runs out, so nothing flip-flops while editing.
function refreshLastWeekDockNote() {
  const sub = document.getElementById('parent-grace-sub');
  if (!sub || !lastWeekEditStart) return;
  const { text, highlight } = lastWeekDockText(lastWeekEditStart);
  sub.textContent = text;
  sub.classList.toggle('week-complete', highlight);
}

// Gives last week's badge if it now meets every goal, or takes back a
// retroactive one that no longer does. Returns true if a notice was shown.
function settleLastWeekBadge(weekStart) {
  const history = weekStart && state.weeklyHistory[weekStart];
  if (!history) return false;
  if (history.retroAward && history.weeklyClaimed && !archivedWeekMeetsEveryGoal(weekStart)) return revokePastWeekBadge(weekStart);
  if (canAwardPastWeekBadge(weekStart)) return awardPastWeekBadge(weekStart);
  return false;
}

/* Retroactive badge for last week (owner 2026-11-28, docs/prd_parent_edit_last_week.md §9).
   Reverses the Oct rule "past weeks never earn a badge" for the most recent
   archived week only: once it meets every goal, a parent can give its badge.
   The week counts toward the Mega Milestone, this week's carried-over badge is
   swapped for a new Pokémon, this week's reward pick is kept, and unticking it
   again in Fix last week takes the badge back. TC150. */
function canAwardPastWeekBadge(weekStart) {
  const interval = getLastArchivedInterval();
  const history = state.weeklyHistory[weekStart];
  return !!(interval && interval.startDate === weekStart && history && !history.weeklyClaimed &&
    history.badgeId && archivedWeekMeetsEveryGoal(weekStart));
}

function awardPastWeekBadge(weekStart) {
  if (!canAwardPastWeekBadge(weekStart)) return false;
  const history = state.weeklyHistory[weekStart];
  const badgeId = history.badgeId;
  const name = getPokemonName(badgeId);
  const prevActiveBadgeId = state.activeWeeklyBadgeId;
  if (!state.collectedBadges) state.collectedBadges = [];
  state.collectedBadges.push({ id: badgeId, name, dateEarned: new Date().toISOString(), weekStart });
  history.weeklyClaimed = true;
  // Mega Milestone: the week fills the next slot, exactly as if it had been won.
  let megaCompleted = false;
  let megaSlots = null;
  state.megaWeeks = (state.megaWeeks || 0) + 1;
  if (state.megaWeeks >= 4) {
    // The celebration shows the cycle just finished, but megaWeeks resets below,
    // so take its four badges now: the last four, minus this week's if already won.
    const thisWeeks = state.weeklyClaimed ? state.activeWeeklyBadgeId : null;
    const cycle = state.collectedBadges.filter(b => b.weekStart === weekStart || b.id !== thisWeeks).slice(-4);
    megaSlots = [0, 1, 2, 3].map(index => {
      const b = cycle[index];
      return { index, isUnlocked: !!b, id: b ? b.id : null, name: b ? b.name : '', themeClass: `badge-theme-${index + 1}` };
    });
    state.megaWeeks = 0;
    state.megaReward = '';
    megaCompleted = true;
  }
  // This week was carrying the same badge over: give it a new Pokémon.
  const rolled = state.activeWeeklyBadgeId === badgeId;
  if (rolled) rollNewWeeklyBadge();
  history.retroAward = { prevActiveBadgeId, rolled, megaCompleted };
  saveState();
  renderState(true);
  refreshFixLastWeekButton();
  refreshLastWeekDockNote();
  if (window.CelebrationEngine && window.CelebrationEngine.triggerCelebration) window.CelebrationEngine.triggerCelebration(megaCompleted);
  playSound('badge');
  const interval = getLastArchivedInterval();
  const range = interval ? interval.rangeDisplay.split(',')[0] : 'last week';
  const child = state.childName || 'Trainer';
  // Same layout as WEEKLY SUCCESS: one short line, then reward boxes, then one
  // follow-up line (owner 2026-11-29: a single paragraph ran on and was hard to read).
  let message = `<p class="notif-desc">${child} earned the <strong>${name} Badge</strong> for <strong class="no-break">${range}</strong>!</p>`;
  if (!rewardsHidden()) {
    const weekly = getRewardLabel(history.reward, state.weeklyRewardOptions) || 'Weekly Reward';
    message += `<div class="notif-rewards-container">`;
    if (megaCompleted) {
      const mega = getRewardLabel(history.megaReward, state.megaRewardOptions) || 'Mega Reward';
      message += `<div class="reward-box mega"><div class="reward-box-header">🏆 MEGA REWARD 🏆</div><div class="reward-box-name">${rewardBoxLabel(mega)}</div></div>`;
    }
    message += `<div class="reward-box"><div class="reward-box-header">🎁 WEEKLY REWARD 🎁</div><div class="reward-box-name">${rewardBoxLabel(weekly)}</div></div></div>`;
  }
  if (megaCompleted) {
    message += `<p class="notif-desc">👑 Mega Milestone complete! Pick the next Mega reward together.</p>`;
  } else if (rolled) {
    message += `<p class="notif-desc">New Pokémon to catch this week: <strong>${getPokemonName(state.activeWeeklyBadgeId)}</strong></p>`;
  }
  showCustomNotification(
    `🏅 ${name.toUpperCase()} BADGE EARNED!`,
    message,
    getArtworkUrl(badgeId),
    megaCompleted,
    null,
    'evolution-celebration',
    'Awesome!',
    '',
    megaSlots
  );
  return true;
}

// Fix last week took the week back below its goals: undo the retroactive badge.
function revokePastWeekBadge(weekStart) {
  const history = state.weeklyHistory[weekStart];
  if (!history || !history.retroAward || !history.weeklyClaimed) return false;
  const { prevActiveBadgeId, rolled, megaCompleted } = history.retroAward;
  const badgeId = history.badgeId;
  const idx = (state.collectedBadges || []).findIndex(b => b.id === badgeId && b.weekStart === weekStart);
  if (idx !== -1) state.collectedBadges.splice(idx, 1);
  history.weeklyClaimed = false;
  state.megaWeeks = megaCompleted ? 3 : Math.max(0, (state.megaWeeks || 0) - 1);
  // Give this week its carried-over badge back, unless it has been won since.
  if (rolled && !state.weeklyClaimed && prevActiveBadgeId) {
    if (!state.badgePool) state.badgePool = [];
    if (state.activeWeeklyBadgeId) state.badgePool.push(state.activeWeeklyBadgeId);
    state.activeWeeklyBadgeId = prevActiveBadgeId;
  }
  delete history.retroAward;
  saveState();
  renderState(true);
  refreshFixLastWeekButton();
  const name = getPokemonName(badgeId);
  showCustomNotification(
    "🔒 BADGE TAKEN BACK",
    `Last week no longer meets every goal, so the ${name} Badge was taken back. Tick the missing activities to give it again.`,
    getArtworkUrl(badgeId),
    false,
    null,
    'badge-locked-again',
    "Got it",
    'info'
  );
  return true;
}

// Gives the badge after the Parent PIN, unless a parent is already in charge
// (Fix last week or Admin open).
function awardPastWeekBadgeWithParent(weekStart) {
  const adminOpen = adminModal && !adminModal.classList.contains('hidden');
  if (isLastWeekEditActive() || adminOpen) { awardPastWeekBadge(weekStart); return; }
  promptParentPassword(() => awardPastWeekBadge(weekStart), 'Enter the Parent PIN to give last week\'s badge.');
}

// Parent-facing: the fixed week now meets every goal. Offers its badge (owner
// 2026-11-28); the weekly reward is still handed over in person.
function showLastWeekCompleteNotice(history) {
  const interval = getLastArchivedInterval();
  const range = interval ? interval.rangeDisplay.split(',')[0] : 'Last week';
  const child = state.childName || 'your child';
  const weekly = getRewardLabel(history.reward, state.weeklyRewardOptions);
  const mega = history.megaWeeks === 3 ? getRewardLabel(history.megaReward, state.megaRewardOptions) : '';
  let rewards = `<div class="notif-rewards-container">`;
  if (mega) rewards += `<div class="reward-box mega"><div class="reward-box-header">🏆 MEGA REWARD 🏆</div><div class="reward-box-name">${rewardBoxLabel(mega)}</div></div>`;
  rewards += `<div class="reward-box"><div class="reward-box-header">🎁 WEEKLY REWARD 🎁</div><div class="reward-box-name">${rewardBoxLabel(weekly || 'Weekly reward')}</div></div></div>`;
  const weekStart = interval ? interval.startDate : null;
  if (weekStart && canAwardPastWeekBadge(weekStart)) {
    const name = getPokemonName(history.badgeId);
    showCustomConfirm(
      "🎉 LAST WEEK NOW MEETS EVERY GOAL",
      `<p class="notif-desc">Every goal for <strong>${range}</strong> is now met. Give ${child} the <strong>${name} Badge</strong> for it? It counts toward the Mega Milestone. Give the reward in person.</p>${rewards}`,
      () => awardPastWeekBadgeWithParent(weekStart),
      null,
      `🏅 Give ${name} Badge`,
      "Not now",
      "pixel-btn info",
      "pixel-btn"
    );
    return;
  }
  showCustomNotification(
    "🎉 LAST WEEK NOW MEETS EVERY GOAL",
    `<p class="notif-desc">Every goal for <strong>${range}</strong> is now met. Give ${child} the reward in person.</p>${rewards}`,
    null,
    false,
    null,
    'last-week-complete',
    'Got it',
    'info'
  );
}

// Admin › Settings button names the exact week so "only last week" reads as a rule (PRD §3.1).
function refreshFixLastWeekButton() {
  const btn = document.getElementById('admin-fix-last-week-btn');
  const help = document.getElementById('admin-fix-last-week-help');
  refreshAwardLastWeekButton();
  if (!btn) return;
  const interval = getLastArchivedInterval();
  if (interval) {
    btn.disabled = false;
    btn.textContent = `✏️ Fix ${interval.rangeDisplay.split(',')[0]}`;
    if (help) help.textContent = "Tick activities that were done but missed before the reset. Only the most recent week can be fixed — older weeks stay locked so their stars and badges are settled.";
  } else {
    btn.disabled = true;
    btn.textContent = '✏️ Fix last week';
    if (help) help.textContent = 'Available after your first week is reset.';
  }
}

// Admin › Tonight's Check-in: "Give <badge>" shows only while last week meets
// every goal without its badge (owner 2026-11-28).
function refreshAwardLastWeekButton() {
  const row = document.getElementById('admin-award-last-week-row');
  const btn = document.getElementById('admin-award-last-week-btn');
  const help = document.getElementById('admin-award-last-week-help');
  if (!row || !btn) return;
  const interval = getLastArchivedInterval();
  const eligible = !!(interval && canAwardPastWeekBadge(interval.startDate));
  row.classList.toggle('hidden', !eligible);
  if (!eligible) return;
  const name = getPokemonName(state.weeklyHistory[interval.startDate].badgeId);
  btn.textContent = `🏅 Give ${name}`;
  if (help) help.textContent = `${interval.rangeDisplay.split(',')[0]} now meets every goal. Give its badge; it counts toward the Mega Milestone.`;
}

/* ============================================================
   Admin › Settings › Partner Pokémon › Refund the last adoption
   (owner 2026-12-07). Names the Pokémon, its price and the day
   it was adopted; disabled when the child has only starters.
   ============================================================ */
function describePartner(instanceId) {
  const pData = state.partnersData && state.partnersData[instanceId];
  if (!pData) return { name: '?', artwork: '' };
  const familyId = String(pData.familyId || instanceId);
  const stage = getStageInfo(familyId, pData.stageId || familyId).currentStage;
  return { name: stage.name, artwork: getArtworkUrl(stage.id), level: pData.level, xp: pData.xp };
}

function refreshRefundPartnerButton() {
  const btn = document.getElementById('admin-refund-partner-btn');
  const help = document.getElementById('admin-refund-partner-help');
  if (!btn) return;
  const last = getLastPurchasedPartner();
  if (!last) {
    btn.disabled = true;
    btn.textContent = '↩️ Refund';
    if (help) help.textContent = 'Nothing to refund: only Shop adoptions can be refunded, and starter Pokémon never are.';
    return;
  }
  const { name } = describePartner(last.instanceId);
  const when = new Date(last.purchasedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const xp = getPartnerTotalXp(last.pData);
  btn.disabled = false;
  btn.textContent = `↩️ Refund ${name}`;
  if (help) {
    help.textContent = `Last adopted: ${name} on ${when} for ${last.cost} ⭐. The stars go back to the Vault` +
      (xp > 0 ? `; its ${xp} XP moves to a partner you choose.` : '.');
  }
}

function openRefundPartnerConfirm() {
  const last = getLastPurchasedPartner();
  if (!last) { refreshRefundPartnerButton(); return false; }
  const { name, artwork } = describePartner(last.instanceId);
  const xp = getPartnerTotalXp(last.pData);
  const when = new Date(last.purchasedAt).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const child = state.childName || 'this child';

  // XP destination: every other partner, the active one first (it is the one
  // the child is training right now, so the XP is least surprising there).
  const others = Object.keys(state.partnersData || {}).filter(id => id !== last.instanceId && state.partnersData[id]);
  const defaultTarget = others.includes(state.activePartnerInstanceId) ? state.activePartnerInstanceId : (others[0] || '');
  let xpHtml = '';
  if (xp > 0 && others.length > 0) {
    const options = others.map(id => {
      const p = describePartner(id);
      return `<option value="${id}"${id === defaultTarget ? ' selected' : ''}>${p.name} · LV ${p.level} · ${p.xp} XP</option>`;
    }).join('');
    xpHtml = `
      <label class="confirm-field" for="refund-xp-target">
        <span class="confirm-field-label">Move its ${xp} XP to</span>
        <select id="refund-xp-target" class="pixel-select">${options}<option value="">Nobody — let the XP go</option></select>
      </label>
      <div id="refund-xp-preview" class="refund-xp-preview" aria-live="polite"></div>`;
  }

  // Before → after for the recipient, so the parent can see the XP land
  // (owner 2026-12-07: "LV 2 10 XP -> LV 3 45 XP" with the picture).
  const xpChangeHtml = (targetId) => {
    if (!targetId) return `<div class="refund-xp-none">The ${xp} XP is let go. Nobody levels up.</div>`;
    const before = describePartner(targetId);
    const after = previewXpGrant(targetId, xp);
    if (!after) return '';
    const afterStage = getStageInfo(String(state.partnersData[targetId].familyId || targetId), after.stageId).currentStage;
    const evolves = after.evolves ? `<span class="refund-xp-evolve">✨ Evolves into ${afterStage.name}!</span>` : '';
    return `
      <img class="refund-xp-art" src="${before.artwork}" alt="">
      <div class="refund-xp-text">
        <span class="refund-xp-name">${before.name}</span>
        <span class="refund-xp-change"><span class="refund-xp-before">LV ${before.level} · ${before.xp} XP</span> <span class="refund-xp-arrow">→</span> <strong class="refund-xp-after">LV ${after.level} · ${after.xp} XP</strong></span>
        ${evolves}
      </div>`;
  };

  showCustomConfirm(
    `Refund ${name}? ↩️`,
    `<div class="confirm-detail">
      <div class="schedule-hero-card refund-hero">
        ${artwork ? `<img class="refund-hero-art" src="${artwork}" alt="">` : ''}
        <div class="schedule-hero-label">↩️ REFUND ADOPTION</div>
        <div class="schedule-hero-main">${name} goes back to the Shop</div>
        <div class="schedule-hero-sub">Adopted ${when} for ${last.cost} ⭐. The ${last.cost} stars return to ${child}'s Vault.${xp > 0 ? '' : ' It has no XP yet, so nothing is lost.'}</div>
      </div>${xpHtml}
    </div>`,
    () => {
      const select = document.getElementById('refund-xp-target');
      const target = select ? select.value : (xp > 0 ? defaultTarget : null);
      const before = target ? describePartner(target) : null;
      const result = refundLastPurchase(target || null);
      if (!result) { refreshRefundPartnerButton(); return; }
      renderState(true);
      refreshRefundPartnerButton();
      let message = `<p class="notif-desc">${result.name} went back to the Shop and <strong>${result.cost} ⭐</strong> returned to the Vault.</p>`;
      let image = null;
      if (result.xpMoved > 0 && before) {
        const now = describePartner(result.xpTargetInstanceId);
        image = now.artwork;
        const evolved = now.name !== before.name ? ` ✨ ${before.name} evolved into ${now.name}!` : '';
        message += `<p class="notif-desc"><strong>${result.xpMoved} XP</strong> moved to ${before.name}:<br><span class="refund-xp-before">LV ${before.level} · ${before.xp} XP</span> → <strong>LV ${now.level} · ${now.xp} XP</strong>${evolved}</p>`;
      } else if (xp > 0) {
        message += `<p class="notif-desc">Its ${xp} XP was let go.</p>`;
      }
      showCustomNotification(
        'Refunded ↩️',
        message,
        image, false, null, 'adm-surface refund-notice', 'Got it', 'adm-secondary'
      );
    },
    null,
    `↩️ Refund ${last.cost} ⭐`,
    'Keep it',
    'pixel-btn',
    'pixel-btn',
    { surface: 'admin' }
  );
  // Live preview for the chosen recipient.
  const select = document.getElementById('refund-xp-target');
  const preview = document.getElementById('refund-xp-preview');
  if (select && preview) {
    const update = () => { preview.innerHTML = xpChangeHtml(select.value); };
    select.addEventListener('change', update);
    update();
  }
  return true;
}

function startLastWeekEdit() {
  const interval = getLastArchivedInterval();
  if (!interval) return false;
  clearBigButtonsPreview();
  stopExceptionMode();
  lastWeekEditStart = interval.startDate;
  currentViewingWeekStartDate = interval.startDate;
  if (layoutContainer) layoutContainer.classList.add('last-week-edit');
  setGraceDockMode(true);
  startParentGrace();
  renderState(true);
  refreshLastWeekDockNote();
  return true;
}

// Called from clearParentGrace, so every way the session ends (Done, timer,
// profile switch, Admin open) also leaves Fix last week. Only Done ✅ and the
// timer pass settle: true, which gives or takes back the week's badge (PRD §9.1).
// Returns true if a badge notice was shown.
function endLastWeekEdit({ settle = false } = {}) {
  if (!lastWeekEditStart) return false;
  const weekStart = lastWeekEditStart;
  lastWeekEditStart = null;
  if (layoutContainer) layoutContainer.classList.remove('last-week-edit');
  setGraceDockMode(false);
  currentViewingWeekStartDate = state.weekStartDate;
  renderState(true);
  return settle ? settleLastWeekBadge(weekStart) : false;
}

// One tap in Fix last week (PRD §4.2). Never touches badges, claims or Mega
// progress: those settle once at Done ✅ (settleLastWeekBadge, PRD §9.1).
function handleLastWeekToggle(e) {
  const cb = e.target;
  const day = parseInt(cb.dataset.day);
  const taskId = cb.dataset.task;
  const dateStr = getDateOfColumn(lastWeekEditStart, day);
  const key = `${dateStr}-${taskId}`;
  const excusedVal = state.excused[key];
  if (!isLastWeekEditCell(dateStr) || excusedVal === 'rest' || excusedVal === true) {
    if (e.preventDefault) e.preventDefault();
    cb.checked = !!state.grid[key];
    return;
  }

  const isChecked = cb.checked;
  const isBonus = excusedVal === 'bonus';
  const taskXp = isBonus ? XP_BONUS_TASK : XP_PER_TASK;
  const wasComplete = isDayComplete(dateStr, state);
  state.grid[key] = isChecked;
  const isComplete = isDayComplete(dateStr, state);

  let xpGained = isChecked ? taskXp : -taskXp;
  if (isComplete && !wasComplete) xpGained += XP_DAILY_BONUS;
  else if (!isComplete && wasComplete) xpGained -= XP_DAILY_BONUS;

  playSound(isChecked ? (isComplete && !wasComplete ? 'dayComplete' : 'check') : 'uncheck');
  if (isChecked) {
    let text = isBonus ? `+${taskXp} XP (Bonus!)` : `+${taskXp} XP`;
    if (isComplete && !wasComplete) {
      text = isBonus ? `+${xpGained} XP Super Trainer! 🚀` : `+${xpGained} XP! 🎉`;
      const dayCell = domCache.dayTotals[day];
      if (dayCell) {
        const rect = dayCell.getBoundingClientRect();
        CelebrationEngine.triggerDailyCelebration(day, rect.left + rect.width / 2, rect.top + rect.height / 2);
      }
    }
    spawnXpFloat(cb, text);
  }

  checkDayCompleted(dateStr, isComplete);
  addXp(xpGained);
  if (state.weeklyHistory[lastWeekEditStart]) {
    state.weeklyHistory[lastWeekEditStart].xpEarned = calculateWeekXpEarned(lastWeekEditStart);
  }
  saveState();
  renderState(false);
  refreshLastWeekDockNote();
}


import { playSound } from './audio.js';
import { initVault, openVault, checkDayCompleted, renderVault, getStarsFromDates } from './vault.js';
import { getPokemonName, TIER_1_IDS, TIER_2_IDS, STARTER_OPTIONS, MEGA_POKEMON, EVOLUTIONS, POKEMON_TYPES, getStageIndexForLevel, getArtworkUrl, getSpriteUrl, resolveStageId } from './pokemon_data.js';
import { initBadgeCase, awardCurrentWeeklyBadge, revokeCurrentWeeklyBadge, renderBadgeCaseGrid } from './badges.js';
import { initAdmin, refreshAdminScopeChip, adminNotice, showAdminToast, setReadBackupCodeMock, setCloudRestoreSlowMsMock, requestCloseAdmin, openAdminRewardsTab, holdToConfirm, resolveHoldMs, setHoldDurationMock } from './admin.js';
import { initGuide, openGuide, renderGuide } from './guide.js';
import { initShop, openPokemonShop, resetShopSession, getLastPurchasedPartner, getPartnerTotalXp, previewXpGrant, refundLastPurchase } from './shop.js';
import { isBackdropClick, bindBackdropDismiss } from './modal_backdrop.js';
import { initBackgroundSparkles, spawnBackgroundSparkles, pickSparkleSpot, canSparkle } from './sparkles.js';

// DOM Elements
const pokemonSprite = document.getElementById('pokemon-sprite');
const partnerNameEl = document.getElementById('partner-name');
const levelEl = document.getElementById('pokemon-level');
const currentXpEl = document.getElementById('current-xp');
const nextLevelXpEl = document.getElementById('next-level-xp');
const xpBarFill = document.getElementById('xp-bar-fill');

const rewardSelect = document.getElementById('reward-select');
const rewardSelectContainer = rewardSelect.parentElement;
const megaRewardSelect = document.getElementById('mega-reward-select');
const megaRewardSelectContainer = megaRewardSelect.parentElement;

const weeklyBadgeSlot = document.getElementById('weekly-badge-slot');
const badgeStatusEl = document.getElementById('badge-status');

const megaWeeksCountEl = document.getElementById('mega-weeks-count');
const megaSlots = document.querySelectorAll('.mega-slot');

const changePartnerBtn = document.getElementById('change-partner-btn');
const partnerModal = document.getElementById('partner-modal');
const closeModalBtn = document.getElementById('close-modal-btn');
const partnerOptionsContainer = document.getElementById('pokemon-options-container');

// Partner Showcase Modal Elements
const pokemonSpriteWrapper = document.getElementById('pokemon-sprite-wrapper');
const partnerShowcaseModal = document.getElementById('partner-showcase-modal');
const closePartnerShowcaseBtn = document.getElementById('close-partner-showcase-btn');
const showcaseOkBtn = document.getElementById('showcase-ok-btn');
const showcaseSprite = document.getElementById('showcase-sprite');
const showcasePokemonName = document.getElementById('showcase-pokemon-name');
const showcaseDexNum = document.getElementById('showcase-dex-num');
const showcaseTypeBadge = document.getElementById('showcase-type-badge');
const showcaseGlow = document.getElementById('showcase-glow');
const showcaseLevel = document.getElementById('showcase-level');
const showcaseXp = document.getElementById('showcase-xp');
const showcaseNextXp = document.getElementById('showcase-next-xp');
const showcaseXpFill = document.getElementById('showcase-xp-fill');
const showcaseEvolutionHelper = document.getElementById('showcase-evolution-helper');

const resetBtn = document.getElementById('reset-btn');
const prevWeekBtn = document.getElementById('prev-week-btn');
const nextWeekBtn = document.getElementById('next-week-btn');
const weekRangeDisplay = document.getElementById('week-range-display');
const exceptionsBtn = document.getElementById('exceptions-btn');
const exceptionsDoneBtn = document.getElementById('exceptions-done-btn');
const exceptionsBanner = document.getElementById('exceptions-banner');
const layoutContainer = document.querySelector('.layout-container');

const adminBtn = document.getElementById('admin-btn');
const adminModal = document.getElementById('admin-modal');
const adminDiagnosticsBtn = document.getElementById('admin-diagnostics-btn');
const adminExportBtn = document.getElementById('admin-export-btn');
const adminImportBtn = document.getElementById('admin-import-btn');
const closeAdminModalBtn = document.getElementById('close-admin-modal-btn');
const toggleDebugSidebar = document.getElementById('toggle-debug-sidebar');
const adminWeekStartSelect = document.getElementById('admin-week-start-select');
const adminIdleTimeoutSelect = document.getElementById('admin-idle-timeout-select');
const adminParentGraceSelect = document.getElementById('admin-parent-grace-select');
const adminLockPastDaysToggle = document.getElementById('admin-lock-past-days-toggle');
const adminTimezoneSelect = document.getElementById('admin-timezone-select');


// Testing Panel Elements
const testMilestoneMinusOneBtn = document.getElementById('test-milestone-minus-one');
const testMegaMinusOneBtn = document.getElementById('test-mega-minus-one');
const testNearEvolveBtn = document.getElementById('test-near-evolve');
const testNearLevelupBtn = document.getElementById('test-near-levelup');
const testWeek1Btn = document.getElementById('test-week-1');
const testWeek2Btn = document.getElementById('test-week-2');
const testWeek3Btn = document.getElementById('test-week-3');
const testWeek4Btn = document.getElementById('test-week-4');
const debugAllowFutureEditsCheckbox = document.getElementById('debug-allow-future-edits');

// Confirm Modal Elements
const confirmModal = document.getElementById('confirm-modal');
const confirmTitle = document.getElementById('confirm-title');
const confirmMessage = document.getElementById('confirm-message');
const confirmYesBtn = document.getElementById('confirm-yes-btn');
const confirmNoBtn = document.getElementById('confirm-no-btn');
const confirmThirdBtn = document.getElementById('confirm-third-btn');
const confirmCheckboxContainer = document.getElementById('confirm-checkbox-container');
const confirmCheckbox = document.getElementById('confirm-checkbox');
const confirmCheckboxText = document.getElementById('confirm-checkbox-text');

// Password Modal Elements
const passwordModal = document.getElementById('password-modal');
const passwordInput = document.getElementById('password-input');
const passwordSubmitBtn = document.getElementById('password-submit-btn');
const passwordCancelBtn = document.getElementById('password-cancel-btn');
const passwordError = document.getElementById('password-error');

// Eevee Modal Elements
const eeveeModal = document.getElementById('eevee-modal');
const evolutionHelper = document.getElementById('evolution-helper');



// Debug Sidebar Elements
const debugSidebar = document.getElementById('debug-sidebar');
const closeDebugSidebarBtn = document.getElementById('close-debug-sidebar-btn');

// Audio control footer elements


// DOM Cache for Optimization
let domCache = {
  taskTotals: {},
  dayTotals: {},
  checkboxes: {}
};
let gridRebuildCount = 0;
let isExceptionMode = false;

// Firebase Variables
let activeProfileId = null;
let profilesList = [];


// DOM Elements for Firebase Modals
const familyLoginModal = document.getElementById('family-login-modal');
const loginEmailInput = document.getElementById('login-email');
const loginPasswordInput = document.getElementById('login-password');
const loginSubmitBtn = document.getElementById('login-submit-btn');
const loginError = document.getElementById('login-error');

const profileSelectModal = document.getElementById('profile-select-modal');
const profilesGrid = document.getElementById('profiles-grid');
const addProfileOpenBtn = document.getElementById('add-profile-open-btn');
const switchProfileBtn = document.getElementById('switch-profile-btn');

const addProfileModal = document.getElementById('add-profile-modal');
const newProfileNameInput = document.getElementById('new-profile-name');
const addProfileSubmitBtn = document.getElementById('add-profile-submit-btn');
const addProfileCancelBtn = document.getElementById('add-profile-cancel-btn');
const addProfileError = document.getElementById('add-profile-error');

// Clears the <body class="app-booting"> skeleton (inline controller in
// index.html). Idempotent; must run on every startup exit path so the kids never
// get stuck on the skeleton. See docs/checkpoint_63.md.
function markAppReady() {
  if (typeof window.__markAppReady === 'function') window.__markAppReady();
}

// Families whose doc has no users/{uid}.adminPassword (never changed the
// passcode, or restored an old family code) only have per-child copies. Write
// the doc field once from them, before those copies are retired (§7). The cloud
// call is write-if-absent in a transaction, so it can never overwrite a PIN set
// meanwhile on another device; the snapshot echo then pushes it in as usual.
function backfillFamilyPasscode(profiles) {
  if (familyPasscodeBackfillInFlight) return;
  const value = resolveLegacyFamilyPasscode(profiles);
  if (!value) return;
  familyPasscodeBackfillInFlight = true;
  Promise.resolve()
    .then(() => ensureFamilyPasscodeFn(value))
    .then(wrote => {
      if (wrote) {
        console.log('Backfilled the family Parent PIN from per-child copies.');
        setFamilyPasscode(value);
      }
    })
    .catch(err => console.error('Parent PIN backfill failed (will retry on next sync):', err))
    .finally(() => { familyPasscodeBackfillInFlight = false; });
}

function handleProfilesUpdate(profiles, familyMeta) {
  if (familyDeletionInProgress) return;
  console.log("Received profiles list from Firestore! Count:", profiles.length);
  // The family doc carries the Parent PIN; push it before anything (picker,
  // Admin, approvals) can prompt for it.
  if (familyMeta) setFamilyPasscode(familyMeta.adminPassword);
  if (familyMeta && !familyMeta.adminPassword) backfillFamilyPasscode(profiles);
  // Holiday Mode is family-wide: every device follows the family doc.
  if (familyMeta) setFamilyHoliday(familyMeta.holiday);
  profilesList = profiles;
  renderProfilesGrid();
  renderAdminProfilesList();
  
  // If active profile is set but no longer exists in the updated profiles list (e.g. database overwritten/restored)
  if (activeProfileId && !profiles.some(p => p.id === activeProfileId)) {
    console.log(`Active profile ${activeProfileId} was deleted or is missing in DB.`);
    if (profiles.length > 0) {
      console.log(`Switching active view to first restored profile: ${profiles[0].id}`);
      selectProfile(profiles[0].id);
    } else {
      console.log("No profiles available in DB, clearing active view.");
      activeProfileId = null;
      localStorage.removeItem('last_active_profile_id');
      // Force profile selection
      const appContainer = document.querySelector('.app-container');
      if (appContainer) {
        appContainer.style.filter = 'blur(10px)';
        appContainer.style.pointerEvents = 'none';
      }
      if (profileSelectModal) profileSelectModal.classList.remove('hidden');
      markAppReady();
    }
    return;
  }

  // Auto-select last profile if configured
  const lastProfile = localStorage.getItem('last_active_profile_id');
  if (lastProfile && profiles.some(p => p.id === lastProfile)) {
    if (!activeProfileId) {
      console.log("Auto-selecting last active profile:", lastProfile);
      selectProfile(lastProfile);
    }
  } else if (!activeProfileId) {
    console.log("No active profile in memory, opening profile select modal...");
    // Force profile selection
    const appContainer = document.querySelector('.app-container');
    if (appContainer) {
      appContainer.style.filter = 'blur(10px)';
      appContainer.style.pointerEvents = 'none';
    }
    if (profileSelectModal) profileSelectModal.classList.remove('hidden');
    markAppReady();
  }
}

function initEnvBanner() {
  const banner = document.getElementById('env-banner');
  if (!banner) return;

  if (useEmulator) {
    // Make a remembered Future Edits switch impossible to forget.
    const futureNote = (areFutureEditsAllowed() && !location.search.includes('runTests=true')) ? ' · 🧪 Future Edits ON' : '';
    banner.textContent = "🔌 Running in Emulator Mode. Do not use with production credentials." + futureNote;
    banner.className = "emulator-banner";
    document.body.classList.add('has-banner');
  } else if (useStaging) {
    banner.textContent = "⚠️ Running in Staging Environment. Do not use with production credentials.";
    banner.className = "staging-banner";
    document.body.classList.add('has-banner');
  } else {
    banner.classList.add('hidden');
    banner.classList.remove('emulator-banner', 'staging-banner');
    document.body.classList.remove('has-banner');
  }
}

// Login modal inline messages: one of error (red) / info (blue), or neither.
function setLoginMessage(kind, message) {
  const errorEl = document.getElementById('login-error');
  const infoEl = document.getElementById('login-info');
  [errorEl, infoEl].forEach(el => {
    if (!el) return;
    el.textContent = '';
    el.classList.add('hidden');
  });
  const target = kind === 'error' ? errorEl : (kind === 'info' ? infoEl : null);
  if (target && message) {
    target.textContent = message;
    target.classList.remove('hidden');
  }
}

// "Forgot password?" on the family login: emails a Firebase reset link to the
// address typed above. Throttled to one send per 30s so a double-tap is safe.
function bindForgotPassword() {
  const forgotBtn = document.getElementById('login-forgot-btn');
  if (!forgotBtn || forgotBtn.dataset.bound) return;
  forgotBtn.dataset.bound = 'true';
  forgotBtn.addEventListener('click', async () => {
    const emailInput = document.getElementById('login-email');
    const email = emailInput ? emailInput.value.trim() : '';
    if (!email) {
      setLoginMessage('error', 'Type your family email above, then tap Forgot password.');
      if (emailInput) emailInput.focus();
      return;
    }
    forgotBtn.disabled = true;
    setTimeout(() => { forgotBtn.disabled = false; }, 30000);
    try {
      await sendFamilyPasswordResetFn(email);
      const emulatorNote = useEmulator ? ' (Emulator: the link is in the emulator log.)' : '';
      setLoginMessage('info', `If ${email} has a family account, a reset link is on its way. Check the inbox and spam folder. This resets the family sign-in password (6+ characters), not the Parent PIN.${emulatorNote}`);
    } catch (err) {
      console.error("Password reset email failed:", err);
      setLoginMessage('error', describeAuthError(err));
    }
  });
}

function initFirebaseUI() {
  initEnvBanner();
  const isTestMode = location.search.includes('runTests=true');
  if (isTestMode) {
    console.log("Test mode active. Bypassing Firebase Auth and loading local state...");
    loadState();
    profilesList = [
      { id: 'kepler_test', name: 'Kepler', avatarId: '25', state: JSON.parse(JSON.stringify(state)) }
    ];
    
    // Setup Trainer Name static label for tests
    document.querySelectorAll('.trainer-name-label').forEach(el => {
      el.textContent = state.childName || 'Kepler';
    });
    
    initVault();
    initBadgeCase();
    initGuide();
    initShop({ renderAppState: (rebuild) => renderState(rebuild) });
  initBackgroundSparkles();
    renderState(true);
    markAppReady();
  }

  if (!isTestMode) {
    const saveDebounceTime = (location.search.includes('runTests=true') || location.search.includes('runMigrationTest=true')) ? 50 : 1500;
    const debouncedCloudSave = debounceWithFlush((profileId) => {
      runCloudSave(profileId);
    }, saveDebounceTime);

    // Hook up save observer to sync local state back to Firestore
    registerOnSave((updatedState) => {
      if (activeProfileId) {
        setCloudSavePending(true);
        debouncedCloudSave(activeProfileId, updatedState);
      }
    });

    flushCloudSaveFn = () => debouncedCloudSave.flush();
    // Save as soon as the app is hidden or closing, while the page can still run
    // the save's round trips; beforeunload is too late and often skipped on
    // Android home-screen apps (review H4).
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') debouncedCloudSave.flush();
    });
    window.addEventListener('pagehide', () => debouncedCloudSave.flush());

    window.addEventListener('beforeunload', (event) => {
      debouncedCloudSave.flush();
      // Owner 2026-11-25: warn before closing with taps the cloud doesn't have.
      // Browsers show their own wording; Android home-screen apps may skip it.
      if (shouldWarnBeforeLeaving()) {
        event.preventDefault();
        event.returnValue = '';
      }
    });

    // Auth State Change Listener
    subscribeToAuth((user) => {
      console.log("Auth State Changed. User:", user ? user.email : "none");
      if (!user) {
        activeProfileId = null;
        localStorage.removeItem('last_active_profile_id');
        // Never carry one family's PIN into the next sign-in.
        setFamilyPasscode(null);
        
        // Blur app container & show login
        const appContainer = document.querySelector('.app-container');
        if (appContainer) {
          appContainer.style.filter = 'blur(10px)';
          appContainer.style.pointerEvents = 'none';
        }
        
        if (familyLoginModal) familyLoginModal.classList.remove('hidden');
        if (profileSelectModal) profileSelectModal.classList.add('hidden');
        if (addProfileModal) addProfileModal.classList.add('hidden');
        markAppReady();
      } else {
        console.log("User is logged in. Hiding login modal and fetching profiles...");
        if (familyLoginModal) familyLoginModal.classList.add('hidden');
        
        // Load Profiles List
        console.log("Subscribing to profiles database collection...");
        subscribeToProfiles((profiles, familyMeta) => {
          handleProfilesUpdate(profiles, familyMeta);
        }, (err) => {
          console.error("Profiles subscription failed:", err);
          markAppReady();
          showCustomNotification("Database Error ❌", "Failed to connect to profiles: " + err.message);
          logoutFamily().catch(() => {});
        });
      }
    });

    // Login Action
    if (loginSubmitBtn) {
      loginSubmitBtn.addEventListener('click', async () => {
        const email = loginEmailInput ? loginEmailInput.value.trim() : '';
        const password = loginPasswordInput ? loginPasswordInput.value : '';
        setLoginMessage(null, '');
        loginSubmitBtn.disabled = true;
        loginSubmitBtn.textContent = 'Signing in...';
        
        try {
          await loginFamily(email, password);
        } catch (err) {
          console.error("Family sign-in failed:", err);
          setLoginMessage('error', describeAuthError(err));
        } finally {
          loginSubmitBtn.disabled = false;
          loginSubmitBtn.textContent = 'Sign In';
        }
      });
    }
    if (loginPasswordInput && loginSubmitBtn) {
      loginPasswordInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          loginSubmitBtn.click();
        }
      });
    }
  }
  bindForgotPassword();

  // Switch Profile and Click-Outside listeners moved to setupEventListeners

  // Add Child Profile Action
  const AVATAR_OPTIONS = [
    { id: '25', name: 'Pikachu' },
    { id: '6', name: 'Charizard' },
    { id: '3', name: 'Venusaur' },
    { id: '9', name: 'Blastoise' },
    { id: '133', name: 'Eevee' },
    { id: '448', name: 'Lucario' },
    { id: '94', name: 'Gengar' },
    { id: '149', name: 'Dragonite' },
    { id: '658', name: 'Greninja' },
    { id: '471', name: 'Glaceon' },
    { id: '815', name: 'Cinderace' },
    { id: '40', name: 'Wigglytuff' },
    { id: '143', name: 'Snorlax' },
    { id: '151', name: 'Mew' },
    { id: '150', name: 'Mewtwo' }
  ];

  let selectedNewProfileAvatar = '25';

  function renderNewProfileIconPicker() {
    const pickerGrid = document.getElementById('new-profile-icon-picker');
    if (!pickerGrid) return;
    
    pickerGrid.innerHTML = '';
    selectedNewProfileAvatar = '25'; // default
    
    AVATAR_OPTIONS.forEach(opt => {
      const item = document.createElement('div');
      item.className = `icon-picker-item ${opt.id === selectedNewProfileAvatar ? 'selected' : ''}`;
      item.dataset.id = opt.id;
      item.innerHTML = `
        <img class="icon-picker-img" src="${getArtworkUrl(opt.id)}" alt="${opt.name}">
        <span class="icon-picker-name">${opt.name}</span>
      `;
      item.addEventListener('click', () => {
        selectedNewProfileAvatar = opt.id;
        pickerGrid.querySelectorAll('.icon-picker-item').forEach(el => el.classList.remove('selected'));
        item.classList.add('selected');
      });
      pickerGrid.appendChild(item);
    });
  }

  function checkLocalMigrationOption() {
    const migrationContainer = document.getElementById('migration-option-container');
    const migrateLocalDataChk = document.getElementById('migrate-local-data-chk');
    const localPartnerLevel = document.getElementById('local-partner-level');
    const localPartnerName = document.getElementById('local-partner-name');
    
    if (!migrationContainer || !migrateLocalDataChk) return;
    
    const localDataStr = localStorage.getItem('kepler_pokemon_training_v2');
    if (localDataStr) {
      try {
        const localState = JSON.parse(localDataStr);
        const activeInstanceId = localState.activePartnerInstanceId || localState.partnerFamily || '25';
        const stats = localState.partnersData?.[activeInstanceId] || { level: 1, stageId: activeInstanceId };
        const family = stats.familyId || localState.partnerFamily || '25';
        const stageInfo = getStageInfo(family, stats.stageId || family);
        const pName = stageInfo.currentStage?.name || 'Pokémon';
        
        if (localPartnerLevel) localPartnerLevel.textContent = stats.level;
        if (localPartnerName) localPartnerName.textContent = pName;
        
        migrationContainer.classList.remove('hidden');
        migrateLocalDataChk.checked = false; // default off
      } catch (e) {
        console.error("Failed to parse local migration state:", e);
        migrationContainer.classList.add('hidden');
      }
    } else {
      migrationContainer.classList.add('hidden');
    }
  }

  openAddProfileSheetImpl = () => {
    if (addProfileModal) addProfileModal.classList.remove('hidden');
    if (newProfileNameInput) newProfileNameInput.value = '';
    if (addProfileError) addProfileError.classList.add('hidden');
    if (addProfileSubmitBtn) {
      addProfileSubmitBtn.disabled = false;
      addProfileSubmitBtn.textContent = 'Create';
    }
    renderNewProfileIconPicker();
    checkLocalMigrationOption();
    if (newProfileNameInput) setTimeout(() => newProfileNameInput.focus(), 50);
  };

  if (addProfileOpenBtn) {
    addProfileOpenBtn.addEventListener('click', () => {
      promptParentPassword(() => {
        openAddProfileSheet(false);
      }, 'Enter the Parent PIN to add a child.');
    });
  }

  if (newProfileNameInput) {
    newProfileNameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (addProfileSubmitBtn && !addProfileSubmitBtn.disabled) {
          addProfileSubmitBtn.click();
        }
      }
    });
  }

  if (addProfileSubmitBtn) {
    addProfileSubmitBtn.addEventListener('click', async () => {
      const name = newProfileNameInput ? newProfileNameInput.value.trim() : '';
      if (!name) {
        if (addProfileError) {
          addProfileError.textContent = 'Please enter a name for the child profile.';
          addProfileError.classList.remove('hidden');
        }
        if (newProfileNameInput) newProfileNameInput.focus();
        return;
      }
      
      if (addProfileError) addProfileError.classList.add('hidden');
      addProfileSubmitBtn.disabled = true;
      addProfileSubmitBtn.textContent = 'Creating...';
      
      try {
        let targetState;
        const migrateChk = document.getElementById('migrate-local-data-chk');
        
        if (migrateChk && migrateChk.checked) {
          const localDataStr = localStorage.getItem('kepler_pokemon_training_v2');
          if (localDataStr) {
            try {
              targetState = JSON.parse(localDataStr);
              console.log("Migrating local device state to child profile...");
            } catch (e) {
              console.error("Failed to parse local data for migration, using default:", e);
            }
          }
        }
        
        if (!targetState) {
          targetState = getDefaultStateTemplate();
        }
        
        targetState.childName = name;
        // The Parent PIN is family-wide (doc-level field): new children carry
        // no per-child copy. A migrated local-device state may still have one.
        delete targetState.adminPassword;
        
        const newId = await createChildProfileFn(name, targetState, selectedNewProfileAvatar);
        
        // Clean up migrated state from local storage if migration was successful and requested
        if (migrateChk && migrateChk.checked) {
          const localDataStr = localStorage.getItem('kepler_pokemon_training_v2');
          if (localDataStr) {
            localStorage.setItem('kepler_pokemon_training_v2_backup', localDataStr);
            localStorage.removeItem('kepler_pokemon_training_v2');
            console.log("Local device state successfully archived to backup.");
          }
        }
        
        if (addProfileModal) addProfileModal.classList.add('hidden');
        if (addProfileFromAdmin) {
          // PRD v2.0 Q9: adding from Admin never switches the active child
          // (selectProfile is never called under an open Admin).
          addProfileFromAdmin = false;
          renderAdminProfilesList();
          renderProfilesGrid();
          showAdminToast(`${name} added ✨`, `${name} added. Switch from the profile picker.`);
          const addChildBtn = document.getElementById('admin-add-child-btn');
          if (addChildBtn) addChildBtn.focus({ preventScroll: true });
        } else {
          selectProfile(newId);
        }
      } catch (err) {
        if (addProfileError) {
          addProfileError.textContent = err.message;
          addProfileError.classList.remove('hidden');
        }
      } finally {
        addProfileSubmitBtn.disabled = false;
        addProfileSubmitBtn.textContent = 'Create';
      }
    });
  }

  if (addProfileCancelBtn) {
    addProfileCancelBtn.addEventListener('click', () => {
      if (addProfileModal) addProfileModal.classList.add('hidden');
      if (addProfileFromAdmin) {
        addProfileFromAdmin = false;
        const addChildBtn = document.getElementById('admin-add-child-btn');
        if (addChildBtn) addChildBtn.focus({ preventScroll: true });
      }
      if (addProfileSubmitBtn) {
        addProfileSubmitBtn.disabled = false;
        addProfileSubmitBtn.textContent = 'Create';
      }
      if (addProfileError) addProfileError.classList.add('hidden');
    });
  }

  // Backdrop: an empty form just closes; a typed name is never dropped
  // silently — ask first, with Keep editing as the default and the backdrop.
  bindBackdropDismiss(addProfileModal, () => {
    if (!addProfileCancelBtn || (addProfileSubmitBtn && addProfileSubmitBtn.disabled)) return;
    const typedName = newProfileNameInput ? newProfileNameInput.value.trim() : '';
    if (!typedName) {
      addProfileCancelBtn.click();
      return;
    }
    showCustomConfirm(
      'Discard New Child? ✏️',
      "This child hasn't been added yet. Discard what you've typed?",
      () => addProfileCancelBtn.click(),
      null,
      'Discard',
      'Keep editing',
      'pixel-btn danger',
      'pixel-btn',
      addProfileFromAdmin ? { surface: 'admin' } : {}
    );
  });

}

/**
 * Opens the add-child sheet. `fromAdmin` (Admin → Family → "+ Add child") skips
 * the passcode (Admin is already unlocked) and keeps the active profile on
 * create (PRD v2.0 Q9).
 */
let addProfileFromAdmin = false;
let openAddProfileSheetImpl = () => {};
function openAddProfileSheet(fromAdmin) {
  addProfileFromAdmin = !!fromAdmin;
  openAddProfileSheetImpl();
}

function renderProfilesGrid() {
  if (!profilesGrid) return;
  profilesGrid.innerHTML = '';
  profilesList.forEach(profile => {
    const card = document.createElement('div');
    card.className = 'profile-card';
    
    const avatarId = profile.avatarId || '25';
    const imageUrl = `${getArtworkUrl(avatarId)}`;
    
    card.innerHTML = `
      <div class="profile-card-img-container">
        <img class="profile-card-img" src="${imageUrl}" alt="${profile.name}">
      </div>
      <div class="profile-card-name">${profile.name}</div>
    `;
    
    card.addEventListener('click', () => {
      selectProfile(profile.id);
    });
    
    profilesGrid.appendChild(card);
  });
}

function renderAdminProfilesList() {
  refreshAdminScopeChip();
  renderAdminDeleteChildList();
  const container = document.getElementById('admin-profiles-list');
  if (!container) return;
  
  container.innerHTML = '';
  
  if (profilesList.length === 0) {
    container.innerHTML = '<p class="no-profiles">No profiles found.</p>';
    return;
  }
  
  profilesList.forEach(profile => {
    const item = document.createElement('div');
    item.className = 'admin-profile-item';
    
    const avatarId = profile.avatarId || '25';
    const imageUrl = `${getArtworkUrl(avatarId)}`;
    
    const isActive = (profile.id === activeProfileId);
    
    item.innerHTML = `
      <div class="admin-profile-info">
        <img class="admin-profile-avatar" src="${imageUrl}" alt="${profile.name}">
        <span class="admin-profile-name" title="${profile.name}">${profile.name}</span>
        ${isActive ? '<span class="admin-profile-active-label">Active</span>' : ''}
      </div>
      <div class="admin-profile-actions">
        <button class="pixel-btn adm-secondary adm-text-btn edit-rewards-btn" data-id="${profile.id}" data-name="${profile.name}" aria-label="Edit ${profile.name}'s rewards">
          <svg class="admin-btn-icon" viewBox="0 0 24 24" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
            <path d="M20 6h-2.18c.11-.31.18-.65.18-1 0-1.66-1.34-3-3-3-1.05 0-1.96.54-2.5 1.35l-.5.67-.5-.68C10.96 2.54 10.05 2 9 2 7.34 2 6 3.34 6 5c0 .35.07.69.18 1H4c-1.11 0-1.99.89-1.99 2L2 19c0 1.11.89 2 2 2h16c1.11 0 2-.89 2-2V8c0-1.11-.89-2-2-2zm-5-2c.55 0 1 .45 1 1s-.45 1-1 1-1-.45-1-1 .45-1 1-1zM9 4c.55 0 1 .45 1 1s-.45 1-1 1-1-.45-1-1 .45-1 1-1zm11 15H4v-2h16v2zm0-5H4V8h16v6z"/>
          </svg>
          <span>Edit Rewards</span>
        </button>
      </div>
    `;
    
    const editRewardsBtn = item.querySelector('.edit-rewards-btn');
    editRewardsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = editRewardsBtn.getAttribute('data-id');
      const name = editRewardsBtn.getAttribute('data-name');
      // Active child edits inline in the Rewards tab; others get the sheet (Q3a).
      if (id === activeProfileId) {
        openAdminRewardsTab();
      } else {
        openEditRewardsModal(id, name);
      }
    });

    container.appendChild(item);
  });
}


// Delete a child (§8 F4): pick-then-act in the collapsed "Delete or reset data"
// section of Admin › Data. One select + one button (not a button per child), so
// a mis-tap can't hit the wrong child; the confirm names the child and holds 2 s.
function renderAdminDeleteChildList() {
  const select = document.getElementById('admin-delete-child-select');
  const btn = document.getElementById('admin-delete-child-btn');
  if (!select || !btn) return;
  const keep = select.value;
  select.innerHTML = '';
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = profilesList.length ? 'Choose a child' : 'No children yet';
  select.appendChild(placeholder);
  profilesList.forEach(profile => {
    const opt = document.createElement('option');
    opt.value = profile.id;
    opt.textContent = profile.name;
    select.appendChild(opt);
  });
  select.disabled = profilesList.length === 0;
  select.value = profilesList.some(p => p.id === keep) ? keep : '';
  const sync = () => {
    const profile = profilesList.find(p => p.id === select.value);
    btn.disabled = !profile;
    btn.dataset.id = profile ? profile.id : '';
    btn.dataset.name = profile ? profile.name : '';
    btn.setAttribute('aria-label', profile ? `Delete ${profile.name}` : 'Delete child');
  };
  sync();
  if (!select.dataset.bound) {
    select.dataset.bound = 'true';
    select.addEventListener('change', () => renderAdminDeleteChildList());
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!btn.disabled && btn.dataset.id) confirmDeleteChild(btn);
    });
  }
}

function confirmDeleteChild(deleteBtn) {
  const name = deleteBtn.getAttribute('data-name');
  const id = deleteBtn.getAttribute('data-id');
  const deleteConfirmHtml = `
    <div class="confirm-detail">
      <div class="schedule-hero-card danger">
        <div class="schedule-hero-label">🗑️ DELETE PROFILE</div>
        <div class="schedule-hero-main">${name}</div>
      </div>
      <div class="transition-warning-callout danger">
        <div class="transition-callout-title">⚠️ Permanent Action</div>
        <div class="transition-callout-desc">This will erase all levels, partner Pokémon, badges, and weekly progress for this profile. This action cannot be undone.</div>
      </div>
    </div>
  `;
  showCustomConfirm(
    "Delete Profile ⚠️",
    deleteConfirmHtml,
    async () => {
      try {
        deleteBtn.disabled = true;
        deleteBtn.textContent = "Deleting...";
        
        await deleteChildProfileFn(id);
        showCustomNotification("Deleted 🗑️", `Profile ${name} was successfully deleted.`);
        
        if (id === activeProfileId) {
          activeProfileId = null;
          localStorage.removeItem('last_active_profile_id');
          if (adminModal) adminModal.classList.add('hidden');
          
          const appContainer = document.querySelector('.app-container');
          if (appContainer) {
            appContainer.style.filter = 'blur(10px)';
            appContainer.style.pointerEvents = 'none';
          }
          if (profileSelectModal) {
            profileSelectModal.classList.remove('hidden');
          }
        }
      } catch (err) {
        deleteBtn.disabled = false;
        deleteBtn.textContent = "Delete";
        console.error("Failed to delete profile:", err);
        adminNotice("Error ❌", `Failed to delete profile: ${err.message}`);
      }
    },
    () => {}, // No callback
    "Delete 🗑️",
    "Cancel",
    "pixel-btn danger",
    undefined,
    { surface: 'admin', hold: 2000 }
  );
}

function selectProfile(profileId) {
  // Never leak one child's unlocked session into another's chart.
  clearParentGrace({ revertToToday: false });
  clearBigButtonsPreview();
  // Likewise, abandon any half-finished shop adoption. Its grant callback fires
  // seconds after the hold and would otherwise write into the profile that
  // happens to be active when it lands.
  resetShopSession();
  // Send the previous child's waiting save while it's still the active child,
  // then start clean, so one child's state can never be saved as another's (review H8).
  flushCloudSaveFn();
  cloudSaveQueued = false;
  setCloudSavePending(false);
  activeProfileId = profileId;
  // A fresh subscription starts below; forget the last child's wake-up check.
  lastKnownCloudUpdatedAt = null;
  cloudBaseState = null;
  clearTimeout(cloudSaveRetryTimer);
  cloudSaveRetryTimer = null;
  isCloudFreshnessCheckPending = false;
  freshnessWaitingForSave = false;
  freshnessFailCount = 0;
  startWeekRequestedDuringSync = false;
  hideCloudSyncIndicator();
  currentViewingWeekStartDate = null;
  localStorage.setItem('last_active_profile_id', profileId);
  if (profileSelectModal) profileSelectModal.classList.add('hidden');
  
  const appContainer = document.querySelector('.app-container');
  if (appContainer) {
    appContainer.style.filter = 'none';
    appContainer.style.pointerEvents = 'auto';
  }
  
  let isProfileFirstLoad = true;
  
  subscribeToProfileStateFn(profileId, (cloudState, cloudUpdatedAt = null) => {
    if (cloudState) {
      // The first copy for this child always loads: without it there's nothing
      // to check saves against.
      if (isCloudSavePending && cloudBaseState !== null) {
        console.log("Ignoring cloud state update because local write is pending.");
        return;
      }
      // Sync cloud state to state.js memory
      replaceState(cloudState);
      lastKnownCloudUpdatedAt = cloudUpdatedAt;
      const hadNoBase = cloudBaseState === null;
      cloudBaseState = JSON.parse(JSON.stringify(state));
      if (hadNoBase && isCloudSavePending) setTimeout(() => runCloudSave(profileId), 0);
      
      if (isProfileFirstLoad) {
        isProfileFirstLoad = false;
        const todayDay = getLocalDate(state?.timezoneOffset).getDay();
        const currentRealWeekStart = formatLocalDate(getWeekStart(getLocalDate(state?.timezoneOffset), state.weekStartDay || 0));
        const isTodayInActiveWeek = state.weekStartDate && (currentRealWeekStart === state.weekStartDate);
        console.log(`INSTRUMENTATION: startup check: weekStartDate=${state.weekStartDate}, realWeekStart=${currentRealWeekStart}, isTodayInActiveWeek=${isTodayInActiveWeek}, runTests=${location.search.includes('runTests=true')}`);

        if (isTodayInActiveWeek || location.search.includes('runTests=true')) {
          if (state.activeDay !== todayDay) {
            console.log("Auto-aligning activeDay from " + state.activeDay + " to today (" + todayDay + ") on startup.");
            state.activeDay = todayDay;
            saveState();
          }
        } else {
          if (state.activeDay !== -1) {
            console.log("Today is not in active week. Setting activeDay to -1.");
            state.activeDay = -1;
            saveState();
          }
        }
        
        // The week is over: the 🚀 Start New Week pill offers the new one (no
        // automatic pop-up since 2026-12-07, see isNewWeekDue). The load already
        // cleared the day, so the rollover check must not clear a day the child
        // picks after this (prd_week_over_start_new_week.md §4.6).
        if (isNewWeekDue()) weekOverActiveDayClearedFor = `${profileId}:${state.weekStartDate}`;
      }
      
      renderAfterCloudState(profileId);
    }
  }, (err) => {
    console.error("Profile sync failed:", err);
    markAppReady();
    showCustomNotification("Sync Error ❌", "Failed to sync profile: " + err.message);
    logoutFamily().catch(() => {});
  });
}

// Repaints everything that depends on the child's state after a cloud copy
// replaced it (the live listener and the wake-up check both land here).
function renderAfterCloudState(profileId) {
  // Update Trainer Names in UI
  const name = state.childName || profileId.split('_')[0];
  document.querySelectorAll('.trainer-name-label').forEach(el => {
    el.textContent = name;
  });
  document.title = `${name}'s ${getThemeCopy(state.theme).docTitleSuffix}`;

  // Re-initialize lists that depend on state
  initVault();
  initBadgeCase();
  initGuide();
  initShop({ renderAppState: (rebuild) => renderState(rebuild) });
  initBackgroundSparkles();

  // Re-render UI
  renderState(true);
  markAppReady();
}

/* Wake-up freshness check (see the note above lastKnownCloudUpdatedAt). */
function showCloudSyncIndicator(text = '📡 Syncing…') {
  // Offline, the connection banner already explains; never stack two messages.
  if (isOfflineFn()) return;
  const el = document.getElementById('cloud-sync-indicator');
  if (!el) return;
  el.textContent = text;
  el.classList.remove('hidden');
}

function hideCloudSyncIndicator() {
  clearTimeout(cloudSyncIndicatorTimer);
  cloudSyncIndicatorTimer = null;
  const el = document.getElementById('cloud-sync-indicator');
  if (el) el.classList.add('hidden');
}

// Internet outage (review H6): the wake-up check keeps failing, so the week can't
// be checked against the other device. A parent may start it anyway; if the other
// device already started it, the checked save merges both when the internet is back.
function offerStartAnyway({ needsPin, onStart }) {
  hideCloudSyncIndicator();
  const html = `<div class="confirm-detail"><div class="schedule-hero-card"><div class="schedule-hero-label">📡 NO INTERNET</div><div class="schedule-hero-main">Can't check your other device</div><div class="schedule-hero-sub">The new week may already have started there. Start it on this device anyway? Both will be combined when the internet is back.</div></div></div>`;
  const go = () => {
    // Lift the hold for this action only; the next wake or reconnect checks again.
    freshnessWaitingForSave = false;
    isCloudFreshnessCheckPending = false;
    startWeekRequestedDuringSync = false;
    onStart();
  };
  showCustomConfirm(
    "No Internet 📡",
    html,
    () => {
      if (needsPin) promptParentPassword(go, 'Enter the Parent PIN to start the new week without internet.');
      else go();
    },
    null,
    needsPin ? "Start anyway 🔒" : "Start anyway",
    "Wait",
    "pixel-btn info",
    "pixel-btn"
  );
}

// After a tap is held: "Syncing…" if the server is being asked right now,
// otherwise ask again.
function holdForCloudFreshness() {
  if (!freshnessCheckInFlight && freshnessFailCount >= START_ANYWAY_AFTER_FAILS) {
    offerStartAnyway({ needsPin: true, onStart: () => openStartNewWeekConfirm() });
    return;
  }
  startWeekRequestedDuringSync = true;
  showCloudSyncIndicator();
  if (!freshnessCheckInFlight) runCloudFreshnessCheck('tap');
}

async function runCloudFreshnessCheck(reason = '') {
  const profileId = activeProfileId;
  if (!profileId) return;
  // Set before the first await, so holds apply as soon as this is called.
  isCloudFreshnessCheckPending = true;
  if (freshnessCheckInFlight) return;
  freshnessCheckInFlight = true;
  clearTimeout(cloudSyncIndicatorTimer);
  cloudSyncIndicatorTimer = setTimeout(() => showCloudSyncIndicator(), SYNC_INDICATOR_DELAY_MS);

  let result = null;
  let reached = false;
  let timeoutId = null;
  try {
    result = await Promise.race([
      fetchProfileFromServerFn(profileId),
      new Promise((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error('timed out')), FRESHNESS_TIMEOUT_MS);
      })
    ]);
    reached = true;
  } catch (err) {
    console.warn(`Cloud freshness check (${reason}) could not reach the cloud:`, err && err.message);
  }
  clearTimeout(timeoutId);
  freshnessCheckInFlight = false;

  // Switched child meanwhile: its new subscription loads a fresh copy.
  if (profileId !== activeProfileId) return;

  if (!reached) {
    freshnessFailCount++;
    // Stay held; the 60 s tick, the online event or a tap retries. Right after
    // reconnecting the server often isn't reachable yet, so try again in 5 s.
    if (reason === 'online') setTimeout(() => {
      if (isCloudFreshnessCheckPending && !freshnessCheckInFlight) runCloudFreshnessCheck('online-retry');
    }, 5000);
    hideCloudSyncIndicator();
    if (startWeekRequestedDuringSync) {
      startWeekRequestedDuringSync = false;
      if (freshnessFailCount >= START_ANYWAY_AFTER_FAILS) {
        offerStartAnyway({ needsPin: true, onStart: () => openStartNewWeekConfirm() });
      } else {
        showCloudSyncIndicator('📡 No connection yet. Try again in a moment.');
        cloudSyncIndicatorTimer = setTimeout(hideCloudSyncIndicator, 4000);
      }
    }
    return;
  }
  freshnessFailCount = 0;

  const cloudUpdatedAt = result ? (result.updatedAt || null) : null;
  if (result && cloudUpdatedAt !== lastKnownCloudUpdatedAt) {
    if (isCloudSavePending) {
      // A save is waiting: it will merge with the newer copy. Keep the hold until
      // it lands, so Start New Week never acts on the old copy (review N1).
      console.log('Cloud freshness check: cloud is newer; holding until the waiting save merges.');
      freshnessWaitingForSave = true;
      hideCloudSyncIndicator();
      return;
    } else {
      console.log(`INSTRUMENTATION: cloud freshness (${reason}): newer cloud copy ${cloudUpdatedAt} (had ${lastKnownCloudUpdatedAt}); loading it.`);
      replaceState(result.state);
      lastKnownCloudUpdatedAt = cloudUpdatedAt;
      cloudBaseState = JSON.parse(JSON.stringify(state));
      currentViewingWeekStartDate = state.weekStartDate;
      renderAfterCloudState(profileId);
    }
  }

  releaseFreshnessHold();
}

// The copy is current: lift the wake-up hold and run the checks that were held.
function releaseFreshnessHold() {
  freshnessWaitingForSave = false;
  freshnessFailCount = 0;
  isCloudFreshnessCheckPending = false;
  hideCloudSyncIndicator();
  clearActiveDayIfWeekOver();
  // Only a pill tap that was held during the check opens the dialog now.
  const requested = startWeekRequestedDuringSync;
  startWeekRequestedDuringSync = false;
  if (requested && isNewWeekDue() && !document.querySelector('.modal:not(.hidden)')) {
    openStartNewWeekConfirm();
  }
}

/* Revision-checked saves (see the note above cloudBaseState). */
function isPermanentSaveError(err) {
  return !!(err && PERMANENT_SAVE_ERRORS.includes(err.code));
}

function scheduleCloudSaveRetry() {
  if (cloudSaveRetryTimer) return;
  const delay = cloudSaveRetryDelayMs;
  cloudSaveRetryDelayMs = Math.min(cloudSaveRetryDelayMs * 2, CLOUD_SAVE_RETRY_MAX_MS);
  cloudSaveRetryTimer = setTimeout(() => {
    cloudSaveRetryTimer = null;
    if (activeProfileId && isCloudSavePending) runCloudSave(activeProfileId);
  }, delay);
}

async function runCloudSave(profileId) {
  if (familyDeletionInProgress) return;
  if (!profileId || profileId !== activeProfileId) return;
  // No cloud copy seen yet for this child: nothing to check against, so wait for
  // the first snapshot (it kicks the save) rather than guess (review H8).
  if (cloudBaseState === null) return;
  if (cloudSaveInFlight) { cloudSaveQueued = true; return; }
  cloudSaveInFlight = true;
  clearTimeout(cloudSaveRetryTimer);
  cloudSaveRetryTimer = null;
  try {
    for (let attempt = 0; attempt < CLOUD_SAVE_MAX_ATTEMPTS; attempt++) {
      const sent = JSON.parse(JSON.stringify(state));
      const result = await saveProfileStateIfUnchangedFn(profileId, sent, lastKnownCloudUpdatedAt);
      if (profileId !== activeProfileId) return;
      if (result && result.ok) {
        lastKnownCloudUpdatedAt = result.updatedAt || lastKnownCloudUpdatedAt;
        cloudBaseState = sent;
        cloudSaveRetryDelayMs = 10 * 1000;
        // Changed again while saving: the queued run below saves the rest.
        if (!cloudSaveQueued && JSON.stringify(state) === JSON.stringify(sent)) setCloudSavePending(false);
        return;
      }
      // The child was deleted on another device: stop; the profiles listener
      // moves this screen to another child (review N2).
      if (result && result.deleted) {
        console.warn(`Cloud save: profile ${profileId} no longer exists; not saving it back.`);
        cloudSaveQueued = false;
        setCloudSavePending(false);
        return;
      }
      // Another device saved first: fold this device's changes into its copy, retry.
      resolveCloudConflict(result);
    }
    console.warn('Cloud save: still conflicting after retries; trying again shortly.');
    scheduleCloudSaveRetry();
  } catch (err) {
    if (isPermanentSaveError(err)) {
      console.error('Cloud save failed:', err);
      setCloudSavePending(false);
    } else {
      // Offline or the server is busy: keep the taps pending and try again.
      console.warn('Cloud save could not reach the cloud; will retry:', err && (err.code || err.message));
      scheduleCloudSaveRetry();
    }
  } finally {
    cloudSaveInFlight = false;
    if (cloudSaveQueued) {
      cloudSaveQueued = false;
      if (activeProfileId) runCloudSave(activeProfileId);
    }
  }
}

function resolveCloudConflict(conflict) {
  const cloud = migrateStateCopy(conflict.state);
  const local = JSON.parse(JSON.stringify(state));
  const { merged, dropped, reappliedGridKeys, partnersFromCloud } = mergeConcurrentStates(cloudBaseState, local, cloud);
  console.log(`INSTRUMENTATION: save conflict: cloud ${conflict.updatedAt} (had ${lastKnownCloudUpdatedAt}); re-applied ${reappliedGridKeys.length} taps; replaced: ${dropped.join(', ') || 'none'}`);
  replaceState(merged);
  // Partner XP came from the cloud copy: add back this device's taps, measured
  // from the grid like an archived week's XP (daily bonuses included).
  if (partnersFromCloud && reappliedGridKeys.length) {
    const weeks = new Set(reappliedGridKeys.map(k => formatLocalDate(getWeekStart(new Date(k.slice(0, 10) + 'T00:00:00'), state.weekStartDay || 0))));
    const weekXp = () => [...weeks].reduce((sum, w) => sum + calculateWeekXpEarned(w), 0);
    const after = weekXp();
    const mergedGrid = state.grid;
    const mergedExcused = state.excused;
    state.grid = cloud.grid || {};
    state.excused = cloud.excused || {};
    const before = weekXp();
    state.grid = mergedGrid;
    state.excused = mergedExcused;
    if (after !== before) addXp(after - before, { quiet: true });
  }
  // Ticks that landed in an already-saved week (review H3): refresh its XP, and
  // if last week now meets every goal, tell the parent as Fix last week does.
  let lastWeekNowComplete = null;
  const lastArchived = getLastArchivedInterval();
  new Set(reappliedGridKeys.map(k => formatLocalDate(getWeekStart(new Date(k.slice(0, 10) + 'T00:00:00'), state.weekStartDay || 0))))
    .forEach(w => {
      const history = state.weeklyHistory[w];
      if (!history || w === state.weekStartDate) return;
      history.xpEarned = calculateWeekXpEarned(w);
      if (!history.weeklyClaimed && lastArchived && lastArchived.startDate === w && archivedWeekMeetsEveryGoal(w)) {
        lastWeekNowComplete = history;
      }
    });
  syncVaultStarsWithGrid();
  lastKnownCloudUpdatedAt = conflict.updatedAt || null;
  cloudBaseState = cloud;
  // Fix last week keeps showing the week being fixed (review H5).
  if (!isLastWeekEditActive()) currentViewingWeekStartDate = state.weekStartDate;
  renderAfterCloudState(activeProfileId);
  if (dropped.length) showSyncNote(dropped);
  // In Fix last week, Done ✅ settles the badge, so just refresh the dock line.
  if (isLastWeekEditActive()) refreshLastWeekDockNote();
  else if (lastWeekNowComplete) {
    const history = lastWeekNowComplete;
    whenScreenClear(() => showLastWeekCompleteNotice(history));
  }
}

// Runs fn once no dialog is open, so a notice never stacks on one (review H5).
function whenScreenClear(fn, triesLeft = 300) {
  if (!document.querySelector('.modal:not(.hidden)') || triesLeft <= 0) { fn(); return; }
  setTimeout(() => whenScreenClear(fn, triesLeft - 1), 1000);
}

/* Parent note after a merge replaced something (review item 8, owner 2026-11-28).
   A quiet strip at the bottom (parent domain, UX Rule 17), never a kids'-screen
   modal; it names what was replaced. No undo or history (owner: revisit if seen). */
const SYNC_NOTE_NAMES = {
  week: 'the week and badge',
  reward: 'the reward pick',
  megaReward: 'the Mega reward pick',
  partnersData: 'a partner change',
  activePartnerInstanceId: 'the partner choice',
  partnerFamily: 'the partner choice',
  tasks: 'activities',
  weeklyRewardOptions: 'reward options',
  megaRewardOptions: 'reward options'
};

function showSyncNote(dropped) {
  const el = document.getElementById('sync-note');
  if (!el) return;
  const names = [...new Set(dropped.map(k => SYNC_NOTE_NAMES[k] || 'a setting'))];
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
  el.querySelector('.sync-note-sub').textContent = `Every Pokéball tap was kept. The other device's ${list} replaced this one's.`;
  el.classList.remove('hidden');
}

/* Connection banner (see the note above cloudSavePendingSince). */
const CONNECTION_BANNER_COPY = {
  'offline-unsaved': { icon: '📡', title: 'No internet. Keep this app open.', sub: "New taps will save when you're back online.", role: 'alert' },
  'offline': { icon: '📡', title: 'No internet right now', sub: "Changes made on other devices won't show until it's back.", role: 'status' },
  'stuck': { icon: '⚠️', title: 'Still trying to save', sub: 'Check that your Wi-Fi works. Keep this app open.', role: 'alert' },
  'saving': { icon: '🔄', title: 'Saving your taps…', sub: '', role: 'status' },
  'saved': { icon: '✅', title: 'All saved!', sub: '', role: 'status' }
};

function setCloudSavePending(pending) {
  isCloudSavePending = pending;
  clearTimeout(connectionStuckTimer);
  connectionStuckTimer = null;
  if (pending) {
    if (cloudSavePendingSince === null) cloudSavePendingSince = Date.now();
    const left = Math.max(0, cloudSavePendingSince + CONNECTION_STUCK_MS - Date.now());
    connectionStuckTimer = setTimeout(updateConnectionBanner, left + 50);
  } else {
    cloudSavePendingSince = null;
    if (freshnessWaitingForSave && isCloudFreshnessCheckPending) setTimeout(releaseFreshnessHold, 0);
  }
  updateConnectionBanner();
}

function isCloudSaveStuck() {
  return isCloudSavePending && cloudSavePendingSince !== null && Date.now() - cloudSavePendingSince >= CONNECTION_STUCK_MS;
}

function shouldWarnBeforeLeaving() {
  return isCloudSavePending && (isOfflineFn() || isCloudSaveStuck());
}

function computeConnectionState() {
  if (isOfflineFn()) return isCloudSavePending ? 'offline-unsaved' : 'offline';
  if (isCloudSaveStuck()) return 'stuck';
  if (isCloudSavePending && connectionProblemShown) return 'saving';
  return null;
}

function updateConnectionBanner() {
  let next = computeConnectionState();
  if (next) {
    connectionProblemShown = true;
    clearTimeout(connectionSavedTimer);
    connectionSavedTimer = null;
  } else if (connectionProblemShown) {
    // Recovered: confirm briefly, then get out of the way.
    connectionProblemShown = false;
    next = 'saved';
    clearTimeout(connectionSavedTimer);
    const hideWhenUntouched = () => {
      const sinceTouch = Date.now() - lastPointerDownAt;
      if (sinceTouch < CONNECTION_HIDE_TOUCH_GRACE_MS) {
        connectionSavedTimer = setTimeout(hideWhenUntouched, CONNECTION_HIDE_TOUCH_GRACE_MS - sinceTouch);
        return;
      }
      connectionSavedTimer = null;
      renderConnectionBanner(computeConnectionState());
    };
    connectionSavedTimer = setTimeout(hideWhenUntouched, CONNECTION_SAVED_MS);
  } else if (connectionBannerState === 'saved' && connectionSavedTimer) {
    return; // let "All saved!" finish its few seconds
  }
  if (next && next !== 'saved') hideCloudSyncIndicator();
  renderConnectionBanner(next);
}

function renderConnectionBanner(next) {
  if (next === connectionBannerState) return;
  connectionBannerState = next;
  const el = document.getElementById('connection-banner');
  if (!el) return;
  el.classList.remove('is-offline-unsaved', 'is-offline', 'is-stuck', 'is-saving', 'is-saved');
  if (!next) {
    el.classList.add('hidden');
    el.innerHTML = '';
    document.body.classList.remove('has-connection-banner');
    return;
  }
  const copy = CONNECTION_BANNER_COPY[next];
  // A fresh live region per state, so assistive tech announces each change once.
  el.innerHTML = `<span class="connection-banner-icon" aria-hidden="true">${copy.icon}</span>`
    + `<span class="connection-banner-text" role="${copy.role}"><strong class="connection-banner-title">${copy.title}</strong>`
    + (copy.sub ? ` <span class="connection-banner-sub">${copy.sub}</span>` : '')
    + `</span>`;
  el.classList.add(`is-${next}`);
  el.classList.remove('hidden');
  document.body.classList.add('has-connection-banner');
  syncConnectionBannerHeight();
}

// The banner is fixed; the page moves down by its real height (1 or 2 lines).
function syncConnectionBannerHeight() {
  const el = document.getElementById('connection-banner');
  if (!el || el.classList.contains('hidden')) return;
  document.documentElement.style.setProperty('--connection-banner-h', `${Math.ceil(el.getBoundingClientRect().height)}px`);
}

window.addEventListener('online', () => {
  updateConnectionBanner();
  if (activeProfileId && isCloudSavePending && !cloudSaveInFlight) {
    cloudSaveRetryDelayMs = 10 * 1000;
    runCloudSave(activeProfileId);
  }
});
window.addEventListener('offline', updateConnectionBanner);
document.addEventListener('pointerdown', () => { lastPointerDownAt = Date.now(); }, { capture: true, passive: true });
window.addEventListener('resize', syncConnectionBannerHeight);
document.addEventListener('click', (e) => {
  if (e.target && e.target.id === 'sync-note-ok-btn') {
    const note = document.getElementById('sync-note');
    if (note) note.classList.add('hidden');
  }
});

// Screen back on. Only a long-enough absence can have missed another device's
// saves; a quick glance away never waits.
function handleVisibleAfterHidden(hiddenMs) {
  if (!activeProfileId) return;
  if (hiddenMs > FRESHNESS_HIDDEN_THRESHOLD_MS) runCloudFreshnessCheck('wake');
  clearActiveDayIfWeekOver();
}

let exportCloudDataFn = async () => {
  if (location.search.includes('runTests=true')) {
    throw new Error("Cloud operations not available in Test Mode");
  }
  return await exportFamilyData();
};

let importCloudDataFn = async (data) => {
  if (location.search.includes('runTests=true')) {
    throw new Error("Cloud operations not available in Test Mode");
  }
  await importFamilyData(data);
};

// "Wipe All Progress" resets ONLY the active child: progress goes back to
// defaults, while identity and parent configuration survive (WIPE_PRESERVED_KEYS
// in state.js). Other children are never touched. It previously wiped the whole
// family via importFamilyData({ profiles: {} }). See prd_admin_panel_redesign.md D7.
async function wipeActiveChildProgress() {
  replaceState(buildWipedChildState(state));
  saveState();
  // The debounced cloud save would race the reload that follows a wipe, so
  // write the reset state straight through and wait for it.
  if (activeProfileId && !location.search.includes('runTests=true')) {
    await saveProfileStateToCloud(activeProfileId, state);
  }
}

let wipeCloudDataFn = wipeActiveChildProgress;

let reloadFn = () => {
  location.reload();
};

// Initialize
initAdmin({
  renderState,
  showCustomConfirm,
  showCustomNotification,
  renderAdminProfilesList: () => renderAdminProfilesList(),
  refreshPartnerCard: () => refreshRefundPartnerButton(),
  exportCloudData: () => exportCloudDataFn(),
  importCloudData: (data) => importCloudDataFn(data),
  wipeData: () => wipeCloudDataFn(),
  reload: () => reloadFn(),
  saveAdminPassword: (newPassword) => saveAdminPasswordFn(newPassword),
  saveFamilyHoliday: (turnOn) => saveFamilyHolidayFn(turnOn),
  getFamilyEmail: () => getFamilyEmailFn(),
  sendFamilyPasswordReset: (email) => sendFamilyPasswordResetFn(email),
  changeFamilyPassword: (currentPassword, newPassword) => changeFamilyPasswordFn(currentPassword, newPassword),
  reauthenticateFamily: (password) => reauthenticateFamilyFn(password),
  // Sign out of this device (§8 F1). Send the last taps first, then sign out;
  // the auth listener shows the sign-in screen.
  signOutFamily: async () => {
    try { flushCloudSaveFn(); } catch (e) { /* best effort */ }
    await logoutFamilyFn();
  },
  // Delete the family account and all its data (§8 F2). Needs the server.
  deleteFamilyAccount: async (password) => {
    if (isOfflineFn()) {
      const err = new Error('Offline');
      err.code = 'auth/network-request-failed';
      err.stage = 'reauth';
      throw err;
    }
    familyDeletionInProgress = true;
    try {
      await deleteFamilyAccountFn(password);
    } catch (err) {
      // Nothing was deleted unless the data stage passed; carry on as normal.
      if (!err || err.stage !== 'account') familyDeletionInProgress = false;
      throw err;
    }
    setCloudSavePending(false);
    try { clearLocalDataFn(); } catch (e) { console.error('Clearing local data failed:', e); }
    reloadFn();
  },
  getFamilyChildNames: () => profilesList.map(p => p.name).filter(Boolean),
  // Forgot PIN? on a signed-out device hands off to Family sign-in.
  openFamilyLogin: () => {
    if (!familyLoginModal) return;
    familyLoginModal.classList.remove('hidden');
    const emailInput = document.getElementById('login-email');
    if (emailInput) emailInput.focus();
  },
  getActiveProfileName: () => {
    const profile = activeProfileId ? profilesList.find(p => p.id === activeProfileId) : null;
    return profile && profile.name ? profile.name : null;
  },
  openAddChild: () => openAddProfileSheet(true),
  // Saving Activities (e.g. deleting the only activity still short) can complete the week.
  recheckWeeklyGoals: () => checkAndTriggerWeeklySuccess(),
  // Would the just-applied Activities change take back this week's badge? Returns
  // { badgeName, shortTasks: [{ name, needed }] } or null (owner 2026-10-21, D2).
  describeWeeklyBadgeLoss: () => {
    if (!state.weeklyClaimed || checkWeeklySuccess()) return null;
    return { badgeName: getPokemonName(state.activeWeeklyBadgeId), shortTasks: getShortTasksThisWeek().map(({ task, needed }) => ({ name: task.name, needed })) };
  }
});
initRewardsAdmin({
  getProfilesList: () => profilesList,
  getActiveProfileId: () => activeProfileId,
  saveRewards: (...args) => saveProfileRewardsToCloudFn(...args),
  renderRewardDropdowns: () => renderRewardDropdowns(),
  showCustomNotification: (...args) => showCustomNotification(...args),
  showToast: (title, message) => showAdminToast(title, message),
  showCustomConfirm: (...args) => showCustomConfirm(...args)
});
initFirebaseUI();
preloadImages();
setupEventListeners();
initInactivityDetector();

// Render App Version
const versionLabel = document.getElementById('app-version-label');
if (versionLabel) {
  versionLabel.textContent = APP_VERSION;
}

function preloadImages() {
  const imagesToPreload = [
    'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/star-piece.png'
  ];
  if (state.activeWeeklyBadgeId) {
    imagesToPreload.push(`${getArtworkUrl(state.activeWeeklyBadgeId)}`);
  }
  MEGA_POKEMON.forEach(p => {
    imagesToPreload.push(`${getArtworkUrl(p.id)}`);
  });
  
  const families = ['25', '4', '1', '7', '133'];
  families.forEach(fid => {
    const evo = EVOLUTIONS[fid];
    if (evo) {
      if (evo.stages) {
        evo.stages.forEach(s => {
          imagesToPreload.push(`${getArtworkUrl(s.id)}`);
        });
      }
      if (evo.options) {
        evo.options.forEach(o => {
          imagesToPreload.push(`${getArtworkUrl(o.id)}`);
          (o.next || []).forEach(n => imagesToPreload.push(getArtworkUrl(n.id)));
        });
      }
    }
  });

  imagesToPreload.forEach(url => {
    const img = new Image();
    img.src = url;
  });
}

export function showCustomConfirm(title, message, onYesCallback, onNoCallback, yesLabel = "Let's Go! 🚀", noLabel = "Not Yet", yesClass = "pixel-btn info", noClass = "pixel-btn greyed-out", options = {}) {
  if (!confirmModal || !confirmTitle || !confirmMessage || !confirmYesBtn || !confirmNoBtn) {
    // No native confirm() fallback (AGENTS §6.2): the markup is always present.
    console.error('showCustomConfirm: #confirm-modal markup is missing');
    return;
  }
  
  confirmTitle.textContent = title;

  // #confirm-modal is a singleton shared with kid dialogs. Set OR clear the
  // surface flag on every open (not in close handlers: backdrop, tests and
  // direct .hidden toggles can skip those), so Admin styling never leaks
  // into the next kid confirm.
  if (options && options.surface) {
    confirmModal.setAttribute('data-surface', options.surface);
  } else {
    confirmModal.removeAttribute('data-surface');
  }
  
  if (message.trim().startsWith('<')) {
    confirmMessage.innerHTML = message;
  } else {
    confirmMessage.innerHTML = message.replace(/\n/g, '<br>');
  }
  
  // Set custom labels
  confirmYesBtn.textContent = yesLabel;
  confirmNoBtn.textContent = noLabel;
  
  // Apply classes
  confirmYesBtn.className = yesClass;
  confirmNoBtn.className = noClass;
  
  // Handle optional checkbox
  if (options.showCheckbox && confirmCheckboxContainer && confirmCheckbox && confirmCheckboxText) {
    confirmCheckboxContainer.classList.remove('hidden');
    confirmCheckboxText.textContent = options.checkboxLabel || "Carry over exceptions";
    confirmCheckbox.checked = !!options.checkboxDefaultChecked;
  } else if (confirmCheckboxContainer) {
    confirmCheckboxContainer.classList.add('hidden');
  }
  
  // Optional third button (Admin unsaved-changes guard only). Reset on every
  // open so it can never leak into the next confirm.
  const third = options && options.third;
  if (confirmThirdBtn) {
    confirmThirdBtn.onclick = null;
    if (third) {
      confirmThirdBtn.textContent = third.label;
      confirmThirdBtn.className = third.className || 'pixel-btn';
    } else {
      confirmThirdBtn.textContent = '';
      confirmThirdBtn.className = 'pixel-btn hidden';
    }
    // Three buttons don't fit side by side on phones: CSS stacks them (owner 2026-11-29).
    if (confirmThirdBtn.parentElement) confirmThirdBtn.parentElement.classList.toggle('has-third', !!third);
  }

  // Admin confirms: focus the least destructive button on open and hand focus
  // back to the invoking control on close (PRD v2.0 §11.5). Kid confirms are
  // unchanged.
  const isAdminSurface = !!(options && options.surface === 'admin');
  const returnFocusEl = isAdminSurface ? document.activeElement : null;

  // Hold-to-confirm (Delete child / Reset progress only): reset on every open.
  const holdHint = document.getElementById('confirm-hold-hint');
  const holdMs = options && options.hold ? resolveHoldMs(options.hold) : 0;
  let detachHold = null;
  confirmYesBtn.removeAttribute('aria-describedby');
  if (holdHint) {
    holdHint.textContent = '';
    holdHint.classList.add('hidden');
    holdHint.classList.remove('is-nudged');
  }

  confirmModal.classList.remove('hidden');
  if (isAdminSurface) confirmNoBtn.focus({ preventScroll: true });
  
  const cleanUpConfirm = () => {
    confirmYesBtn.onclick = null;
    confirmNoBtn.onclick = null;
    confirmModal.onclick = null;
    if (confirmThirdBtn) {
      confirmThirdBtn.onclick = null;
      confirmThirdBtn.classList.add('hidden');
    }
    if (confirmCheckboxContainer) {
      confirmCheckboxContainer.classList.add('hidden');
    }
    if (detachHold) {
      detachHold();
      detachHold = null;
    }
    confirmYesBtn.removeAttribute('aria-describedby');
    if (holdHint) holdHint.classList.add('hidden');
    if (returnFocusEl && returnFocusEl.isConnected && returnFocusEl.getClientRects().length > 0) {
      returnFocusEl.focus({ preventScroll: true });
    }
  };
  
  confirmYesBtn.onclick = () => {
    const checkboxVal = (confirmCheckbox && options.showCheckbox) ? confirmCheckbox.checked : false;
    confirmModal.classList.add('hidden');
    cleanUpConfirm();
    if (onYesCallback) onYesCallback(checkboxVal);
  };
  
  confirmNoBtn.onclick = () => {
    confirmModal.classList.add('hidden');
    cleanUpConfirm();
    if (onNoCallback && typeof onNoCallback === 'function') {
      onNoCallback();
    }
  };

  if (holdMs > 0) {
    const confirmNow = confirmYesBtn.onclick;
    const seconds = Math.round(options.hold / 1000);
    if (holdHint) {
      holdHint.textContent = `Press and hold for ${seconds} seconds`;
      holdHint.classList.remove('hidden');
      confirmYesBtn.setAttribute('aria-describedby', 'confirm-hold-hint');
    }
    detachHold = holdToConfirm(confirmYesBtn, holdMs, () => confirmNow(), {
      onHint: () => {
        if (!holdHint) return;
        holdHint.textContent = `Keep holding for ${seconds} seconds to confirm`;
        holdHint.classList.add('is-nudged');
      }
    });
  }

  if (third && confirmThirdBtn) {
    confirmThirdBtn.onclick = () => {
      confirmModal.classList.add('hidden');
      cleanUpConfirm();
      if (typeof third.onClick === 'function') third.onClick();
    };
  }
  
  confirmModal.onclick = (e) => {
    if (isBackdropClick(e, confirmModal)) {
      confirmModal.classList.add('hidden');
      cleanUpConfirm();
      if (options && options.backdrop === 'cancel') {
        if (typeof options.onCancel === 'function') options.onCancel();
        return;
      }
      if (onNoCallback && typeof onNoCallback === 'function') {
        onNoCallback();
      }
    }
  };
}

export function showCustomNotification(title, message, imageUrl = null, isMega = false, callback = null, extraClass = '', buttonLabel = 'Awesome!', buttonClass = '', megaSlots = null) {
  const notifModal = document.createElement('div');
  notifModal.className = `modal notif-modal ${isMega ? 'mega-celebration' : ''} ${extraClass}`;
  
  let imageHtml = '';
  if (isMega) {
    imageHtml = `<div class="notif-mega-badges-row">`;
    // megaSlots: a caller that already reset megaWeeks (retroactive badge) passes the finished cycle.
    (megaSlots || getMegaSlotBadges()).forEach(({ index: idx, id, themeClass }) => {
      if (id) {
        const imgUrl = `${getArtworkUrl(id)}`;
        const name = getPokemonName(id);
        imageHtml += `
          <div class="notif-badge-slot">
            <div class="notif-badge-wrapper ${themeClass}">
              <img src="${imgUrl}" class="notif-badge-img" title="${name}">
            </div>
            <span class="notif-badge-label">Week ${idx + 1}</span>
          </div>
        `;
      } else {
        imageHtml += `
          <div class="notif-badge-slot">
            <div class="notif-badge-wrapper placeholder">?</div>
            <span class="notif-badge-label">Week ${idx + 1}</span>
          </div>
        `;
      }
    });
    imageHtml += `</div>`;
  } else if (imageUrl) {
    imageHtml = `<img src="${imageUrl}" class="notif-img">`;
  }
  
  notifModal.innerHTML = `
    <div class="modal-content pixel-art-border">
      <h2>${title}</h2>
      ${imageHtml}
      <div class="notif-body-text">${message}</div>
      <button class="pixel-btn notif-close-btn ${buttonClass}">${buttonLabel}</button>
    </div>
  `;
  
  document.body.appendChild(notifModal);
  
  const closeBtn = notifModal.querySelector('.notif-close-btn');
  closeBtn.addEventListener('click', () => {
    notifModal.classList.add('hidden');
    setTimeout(() => {
      notifModal.remove();
      if (callback) callback();
    }, 300);
  });
}

// Admin panel rendering methods moved to admin.js

function getWeekRangeString(startDateStr) {
  if (!startDateStr) return "Loading Week...";
  const startDate = new Date(startDateStr + 'T00:00:00');
  const endDate = new Date(startDate.getTime());
  endDate.setDate(startDate.getDate() + 6);
  
  const options = { month: 'short', day: 'numeric' };
  const startPart = startDate.toLocaleDateString('en-US', options);
  
  let endPart = "";
  if (startDate.getMonth() === endDate.getMonth()) {
    endPart = endDate.getDate();
  } else {
    endPart = endDate.toLocaleDateString('en-US', options);
  }
  
  return `${startPart} - ${endPart}, ${endDate.getFullYear()}`;
}

export function canStartNextWeek(state, viewingDateStr = null, forceCheck = false) {
  if (!state || !state.weekStartDate) return false;
  
  const viewingDate = viewingDateStr || currentViewingWeekStartDate || state.weekStartDate;
  if (viewingDate < state.weekStartDate) return false; // Historical past week
  
  // Future edits override in test mode or debug panel (unless forceCheck is true)
  if (!forceCheck && (areFutureEditsAllowed() || location.search.includes('runTests=true'))) {
    return true;
  }
  
  const todayStr = formatLocalDate(getLocalDate(state?.timezoneOffset));
  
  // If there's a pending mid-cycle shift, the new week can start on or after the pending shift date
  if (state.pendingWeekStartDate) {
    return todayStr >= state.pendingWeekStartDate;
  }
  
  // Standard cycle: Calculate next week start date (weekStartDate + 7 days)
  const currentWeekStart = new Date(state.weekStartDate + 'T00:00:00');
  const nextWeekStart = new Date(currentWeekStart.getTime());
  nextWeekStart.setDate(currentWeekStart.getDate() + 7);
  const nextWeekStartStr = formatLocalDate(nextWeekStart);
  
  // A weekly win no longer unlocks an early reset (owner 2026-10-20): the week
  // stays open until it ends, so a child can't freeze it early.
  return todayStr >= nextWeekStartStr;
}

// "Week awaiting reset" (docs/prd_week_over_start_new_week.md §3): the live week
// is on screen, it has ended, and the grid hasn't been reset yet. forceCheck
// ignores the test-mode / Future Edits bypass, so this is about the real date.
// Drives the header Start New Week pill, the Back to Today guard, the Big
// Buttons week-over card and the overnight rollover.
function isWeekAwaitingReset() {
  if (!state || !state.weekStartDate) return false;
  const viewing = currentViewingWeekStartDate || state.weekStartDate;
  if (viewing < state.weekStartDate) return false;
  return canStartNextWeek(state, viewing, true);
}

// Per-child visual theme copy (docs/prd_unicorn_princess_theme.md §3.4). Only
// child-facing text changes; XP / star / badge math is shared by both themes.
// Each entry targets a dedicated element so .trainer-name-label is never wiped.
// A function (not a module-level const): renderState runs during module init,
// before a const declared here would leave the TDZ.
function getThemeCopy(theme) {
  const THEME_COPY = {
  pokemon: {
    '#game-title-suffix': 'Pokémon Training',
    '.game-header .subtitle': '"Gotta Catch \'Em All!"',
    '#trainer-title-prefix': 'TRAINER',
    '#showcase-role-label': 'TRAINER',
    '#showcase-ok-btn': "Let's Go Train! 🚀",
    '#change-partner-btn': 'Change Partner',
    '.badge-title': 'POKEMON BADGE',
    '.mega-title': '🔮 MEGA MILESTONE PROGRESS',
    '#task-col-header-label': 'TRAINING TASK',
    '#open-badges-btn': '🏆 Case',
    '.shop-title': 'Pokémon Partner Shop! 🏪',
    '#badges-title-suffix': "'s Badge Case 🏆",
    '#badges-collected-word': 'Gym Badges',
    '#guide-title': 'Pokémon Training Guide 📖',
    '#guide-subtitle-tail': ' needs to do to earn a pokeball for each task!',
    '.motivational-quote': '"True Trainers never give up! Keep practicing and leveling up your skills!"',
    docTitleSuffix: 'Pokémon Training Chart',
    dayTitleEmoji: '⚡'
  },
  unicorn: {
    '#game-title-suffix': 'Royal Unicorn Chart',
    '.game-header .subtitle': '"Sparkle, Practice & Shine! 💖"',
    '#trainer-title-prefix': 'PRINCESS',
    '#showcase-role-label': 'PRINCESS',
    '#showcase-ok-btn': "Let's Go Sparkle! ✨",
    '#change-partner-btn': 'Change Partner',
    '.badge-title': "THIS WEEK'S BADGE",
    '.mega-title': '👑 MEGA MILESTONE PROGRESS',
    '#task-col-header-label': 'ROYAL QUEST',
    '#open-badges-btn': 'Badge Case',
    '.shop-title': 'Magical Partner Shop! 🦄',
    '#badges-title-suffix': "'s Royal Badge Case",
    '#badges-collected-word': 'Badges',
    '#guide-title': 'Royal Practice Guide 📖',
    '#guide-subtitle-tail': ' needs to do to earn a sparkle heart for each quest!',
    '.motivational-quote': '"True Princesses & Unicorn Riders never give up! Keep sparkling and learning every day! 💖✨"',
    docTitleSuffix: 'Royal Unicorn Chart',
    dayTitleEmoji: '✨'
  }
  };
  return THEME_COPY[theme === 'unicorn' ? 'unicorn' : 'pokemon'];
}

function applyThemeUI() {
  const theme = state.theme === 'unicorn' ? 'unicorn' : 'pokemon';
  document.body.dataset.theme = theme;
  const themeSelect = document.getElementById('admin-theme-select');
  if (themeSelect) themeSelect.value = theme;
  const copy = getThemeCopy(theme);
  Object.entries(copy).forEach(([selector, text]) => {
    if (selector === 'docTitleSuffix' || selector === 'dayTitleEmoji') return;
    document.querySelectorAll(selector).forEach(el => {
      if (el.textContent !== text) el.textContent = text;
    });
  });
  const badgeWordEl = document.getElementById('badges-collected-word');
  if (badgeWordEl) {
    const badgeCount = (state.collectedBadges || []).length;
    badgeWordEl.textContent = theme === 'unicorn'
      ? (badgeCount === 1 ? 'Badge' : 'Badges')
      : (badgeCount === 1 ? 'Gym Badge' : 'Gym Badges');
  }
  document.title = document.title.replace(/(Pokémon Training|Royal Unicorn) Chart$/, copy.docTitleSuffix);
}

export function renderState(rebuildGrid = false) {
  if (debugAllowFutureEditsCheckbox) {
    debugAllowFutureEditsCheckbox.checked = areFutureEditsAllowed();
  }
  
  const intervals = getHistoricalWeekIntervals(state, currentViewingWeekStartDate);
  let currentIndex = intervals.findIndex(i => i.startDate === currentViewingWeekStartDate);
  if (currentIndex === -1 && intervals.length > 0) {
    currentIndex = intervals.length - 1;
    currentViewingWeekStartDate = intervals[currentIndex].startDate;
  } else if (!currentViewingWeekStartDate && state.weekStartDate) {
    currentViewingWeekStartDate = state.weekStartDate;
  }
  
  const currentInterval = (currentIndex >= 0 && currentIndex < intervals.length) ? intervals[currentIndex] : null;
  const isPastWeek = state.weekStartDate && (currentViewingWeekStartDate < state.weekStartDate);
  
  if (weekRangeDisplay) {
    weekRangeDisplay.textContent = currentInterval ? currentInterval.rangeDisplay : getWeekRangeString(currentViewingWeekStartDate);
  }
  
  if (nextWeekBtn) {
    nextWeekBtn.disabled = !state.weekStartDate || (currentIndex >= intervals.length - 1);
  }
  
  if (prevWeekBtn) {
    prevWeekBtn.disabled = (currentIndex <= 0);
  }

  // Also shows / hides the header Start New Week pill (updateStartNewWeekButton).
  applyWeekNavLock();
  updateAdminResetWeekButton();
  const instanceId = state.activePartnerInstanceId || '25';
  const stats = state.partnersData[instanceId] || { familyId: '25', level: 1, xp: 0, stageId: '25' };
  const family = stats.familyId || '25';
  const stageInfo = getStageInfo(family, stats.stageId || family);
  const activePokemon = stageInfo.currentStage;

  // 1. Render Partner (Active Evolved Form)
  pokemonSprite.src = `${getArtworkUrl(activePokemon.id)}`;
  partnerNameEl.textContent = activePokemon.name;

  // 2. Render Stats
  levelEl.textContent = stats.level;
  currentXpEl.textContent = stats.xp;
  nextLevelXpEl.textContent = XP_LEVEL_THRESHOLD;

  // 3. Render XP Bar with Milestones
  const xpBarMilestones = document.getElementById('xp-bar-milestones');
  if (xpBarMilestones) {
    xpBarMilestones.innerHTML = ''; // Clear previous milestones
  }

  // XP Bar always shows progress to next level (0-100%)
  const progressPercent = Math.min(100, (stats.xp / XP_LEVEL_THRESHOLD) * 100);
  xpBarFill.style.width = `${progressPercent}%`;

  // Update Mini-HUD for Mobile
  const miniHudSprite = document.getElementById('mini-hud-sprite');
  const miniHudName = document.getElementById('mini-hud-name');
  const miniHudLevel = document.getElementById('mini-hud-level');
  const miniHudXpBar = document.getElementById('mini-hud-xp-bar');
  
  if (miniHudSprite) {
    miniHudSprite.src = `${getSpriteUrl(activePokemon.id)}`;
  }
  if (miniHudName) {
    miniHudName.textContent = activePokemon.name;
  }
  if (miniHudLevel) {
    miniHudLevel.textContent = `LV ${stats.level}`;
  }
  if (miniHudXpBar) {
    miniHudXpBar.style.width = `${progressPercent}%`;
  }


  // Update Evolution Helper text
  if (evolutionHelper) {
    if (stageInfo.nextStage) {
      const levelsLeft = stageInfo.endLevel - stats.level;
      if (stageInfo.nextStage.id === 'choice') {
        evolutionHelper.innerHTML = `✨ Evolves at LV&nbsp;${stageInfo.endLevel} (${levelsLeft} ${levelsLeft === 1 ? 'level' : 'levels'} to go!)`;
      } else {
        evolutionHelper.innerHTML = `✨ Next Evolution: <strong>${stageInfo.nextStage.name}</strong> at LV&nbsp;${stageInfo.endLevel} (${levelsLeft} ${levelsLeft === 1 ? 'level' : 'levels'} to go!)`;
      }
    } else {
      evolutionHelper.innerHTML = `🏆 Fully Evolved form!`;
    }
  }

  // 4. Render Dropdowns
  renderRewardDropdowns();
  
  let rewardVal = state.reward || '';
  let megaRewardVal = state.megaReward || '';
  
  let pastNote = '';
  if (isPastWeek) {
    const history = state.weeklyHistory[currentViewingWeekStartDate] || {};
    rewardVal = history.reward || '';
    megaRewardVal = history.megaReward || '';
    // Only in the full view: the reduced views hide the reward area entirely,
    // on past weeks too (owner, 2026-11-25).
    pastNote = rewardsHidden() ? '' : pastWeekNoRewardsNote(state.weeklyHistory[currentViewingWeekStartDate]);
    
    rewardSelect.disabled = true;
    megaRewardSelect.disabled = true;
  } else {
    rewardSelect.disabled = false;
    megaRewardSelect.disabled = false;
  }
  const footerEl = document.querySelector('.bottom-section');
  const pastNoteEl = document.getElementById('past-week-rewards-note');
  if (footerEl) footerEl.dataset.pastRewards = pastNote ? 'none' : 'shown';
  if (pastNoteEl) pastNoteEl.textContent = pastNote;
  
  rewardSelect.value = rewardVal;
  megaRewardSelect.value = megaRewardVal;
  if (adminWeekStartSelect) {
    adminWeekStartSelect.value = state.pendingWeekStartDay !== undefined 
      ? state.pendingWeekStartDay 
      : (state.weekStartDay !== undefined ? state.weekStartDay : 0);
  }
  
  const statusBadge = document.getElementById('admin-week-start-status');
  if (statusBadge) {
    const dayNamesFull = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    if (state.pendingWeekStartDate && state.pendingWeekStartDay !== undefined) {
      const pendingDayName = dayNamesFull[state.pendingWeekStartDay];
      const dayBeforeName = dayNamesFull[(state.pendingWeekStartDay + 6) % 7];
      const origDayName = dayNamesFull[state.weekStartDay !== undefined ? state.weekStartDay : 0];
      statusBadge.className = 'admin-status-badge pending';
      statusBadge.innerHTML = `
        <div class="admin-status-title">📅 Shift Scheduled (${pendingDayName})</div>
        <div class="admin-status-desc">Current chart ends <strong>${dayBeforeName}</strong>. New <strong>${pendingDayName}</strong> chart starts <span class="nowrap-text">${state.pendingWeekStartDate}</span>.</div>
        <button id="admin-revert-schedule-btn" class="pixel-btn admin-revert-schedule-btn">↩️ Revert to ${origDayName}</button>
      `;
      statusBadge.classList.remove('hidden');

      const revertBtn = document.getElementById('admin-revert-schedule-btn');
      if (revertBtn) {
        revertBtn.onclick = (e) => {
          e.preventDefault();
          delete state.pendingWeekStartDate;
          delete state.pendingWeekStartDay;
          saveState();
          renderState(true);
          const badge = document.getElementById('admin-week-start-status');
          if (badge) {
            badge.className = 'admin-status-badge';
            badge.innerHTML = `
              <div class="admin-status-title">✅ Schedule Reverted!</div>
              <div class="admin-status-desc">Restored full ${origDayName} schedule.</div>
            `;
            badge.classList.remove('hidden');
          }
        };
      }
    }
  }
  if (adminIdleTimeoutSelect) {
    adminIdleTimeoutSelect.value = state.idleTimeout !== undefined ? state.idleTimeout.toString() : '10';
  }
  if (adminParentGraceSelect) {
    const mins = [1, 2, 5].includes(state.parentGraceMinutes) ? state.parentGraceMinutes : 2;
    adminParentGraceSelect.value = mins.toString();
  }
  if (adminLockPastDaysToggle) {
    adminLockPastDaysToggle.checked = Boolean(state.lockPastDays);
  }
  refreshFixLastWeekButton();
  refreshRefundPartnerButton();
  if (adminTimezoneSelect) {
    adminTimezoneSelect.value = state.timezoneOffset !== undefined ? state.timezoneOffset.toString() : 'default';
  }

  applyThemeUI();

  const chartStyleVal = state.chartStyle === 'big-buttons' ? 'big-buttons' : 'standard';
  const chartContainerEl = document.querySelector('.chart-container');
  if (chartContainerEl) {
    chartContainerEl.dataset.chartStyle = chartStyleVal;
  }
  document.querySelectorAll('input[name="admin-chart-style"]').forEach(r => {
    r.checked = (r.value === chartStyleVal);
  });
  // "Show milestones & rewards" (prd_simplified_chart_style.md §10): style.css hides
  // the Mega card, reward pickers and quote from this one attribute.
  document.body.dataset.milestones = milestonesHidden() ? 'hidden' : 'shown';
  // Rewards view (§10.7): pickers, quote, tick gate and reward boxes.
  document.body.dataset.rewards = rewardsHidden() ? 'hidden' : 'shown';
  refreshMilestonesSwitch();
  if (currentViewingWeekStartDate !== lastViewedWeekForSimplified) {
    lastViewedWeekForSimplified = currentViewingWeekStartDate;
    viewingHistoricalDayIndex = 0;
    clearBigButtonsPreview();
  }

  // 5. Render Grid Table (conditional build vs update)
  if (rebuildGrid) {
    renderGridTable();
  } else {
    updateGridCheckboxes();
    renderProgress();
  }
  updateActiveColumnUI();


  // Auto-trigger branching evolution if partner is at or above threshold but still in pre-branch stage
  const currentEvo = EVOLUTIONS[family];
  if (currentEvo && currentEvo.options) {
    const branchThreshold = currentEvo.options[0]?.level || 5;
    const preBranchStageId = currentEvo.stages ? String(currentEvo.stages[currentEvo.stages.length - 1].id) : String(family);
    if (stats.level >= branchThreshold && String(stats.stageId) === preBranchStageId) {
      showBranchEvolutionDialog(family, instanceId);
    }
  }

  // Render Star Vault
  renderVault();

  // Render Partner Showcase if open
  if (partnerShowcaseModal && !partnerShowcaseModal.classList.contains('hidden')) {
    renderPartnerShowcaseContent();
  }

  // Render Debug Sidebar Visibility
  renderDebugSidebarVisibility();
}

function renderDebugSidebarVisibility() {
  if (!debugSidebar || !toggleDebugSidebar) return;
  const vaultDebug = document.getElementById('vault-debug-panel');
  if (state.debugSidebarEnabled) {
    debugSidebar.classList.remove('hidden');
    if (vaultDebug) vaultDebug.classList.remove('hidden');
    toggleDebugSidebar.checked = true;
  } else {
    debugSidebar.classList.add('hidden');
    if (vaultDebug) vaultDebug.classList.add('hidden');
    toggleDebugSidebar.checked = false;
  }
}

function updateActiveColumnUI() {
  const colStates = getWeekColumnStates(state, currentViewingWeekStartDate);
  const ALL_HEADER_CLASSES = ['active-day', 'past-week-header', 'superseded-header', 'future-day-header'];
  
  const headers = document.querySelectorAll('.day-header');
  headers.forEach((th, index) => {
    const col = colStates[index];
    if (!col) return;
    
    // Clear all state classes and apply the resolved single class
    ALL_HEADER_CLASSES.forEach(cls => th.classList.remove(cls));
    if (col.headerClass) {
      th.classList.add(col.headerClass);
    }
    th.dataset.columnState = col.state.toLowerCase();
    th.title = col.tooltip;
    th.style.cursor = isExceptionMode ? 'default' : (col.canSelectHeader ? 'pointer' : (col.state.startsWith('ACTIVE') ? 'default' : 'not-allowed'));
  });

  const tbody = document.getElementById('grid-tbody');
  if (tbody) {
    const activeColIndex = colStates.findIndex(c => c.state.startsWith('ACTIVE'));
    const rows = tbody.querySelectorAll('tr.task-row, tr.total-row');
    rows.forEach(row => {
      const checkCells = row.querySelectorAll('td.checkbox-cell');
      checkCells.forEach(cell => {
        const input = cell.querySelector('input');
        if (input) {
          const d = parseInt(input.dataset.day);
          const col = colStates[d];
          const isRest = cell.classList.contains('rest-cell');
          const isOutOfRange = cell.classList.contains('out-of-range-cell');
          input.disabled = isOutOfRange || ((col ? col.isCellDisabled : true) && !(col && isLastWeekEditCell(col.dateStr))) || isRest;
          if (d === activeColIndex) {
            cell.classList.add('active-column');
          } else {
            cell.classList.remove('active-column');
          }
        }
      });
      
      const totalCells = row.querySelectorAll('td.day-total-cell');
      totalCells.forEach(cell => {
        const d = parseInt(cell.dataset.day);
        if (d === activeColIndex) {
          cell.classList.add('active-column');
        } else {
          cell.classList.remove('active-column');
        }
      });
    });
  }

  updateBackToTodayButton(colStates);

  renderSimplifiedView();
}

/**
 * Shows "⚡ Back to Today (Day)" under the week dates whenever the chart is on a
 * day of the current week other than today: the active day in either chart
 * style, or a Big Buttons day preview (owner 2026-11-15). Never in past weeks
 * or once the week has ended (no today column).
 */
function updateBackToTodayButton(colStates = getWeekColumnStates(state, currentViewingWeekStartDate)) {
  const backToTodayBtn = document.getElementById('back-to-today-btn');
  const simplifiedBtn = document.getElementById('simplified-back-to-today-btn');
  if (!backToTodayBtn) return;
  const isViewingPastWeek = state.weekStartDate && (currentViewingWeekStartDate < state.weekStartDate);
  const hasActiveNonToday = colStates.some(c => c.state === 'ACTIVE_PAST' || c.state === 'ACTIVE_FUTURE');
  const isPreviewing = state.chartStyle === 'big-buttons' && bigButtonsPreviewCol !== null
    && !isExceptionMode && !isLastWeekEditActive();
  // Only when today is actually in this grid. Once the week has ended there is
  // no today column, and the pill used to jump to the same weekday of the ended
  // week (docs/prd_week_over_start_new_week.md §1, §4.3).
  const todayCol = colStates.find(c => c.state === 'SELECTABLE_TODAY' || (isPreviewing && c.state === 'ACTIVE_TODAY'));
  const show = !isExceptionMode && !isViewingPastWeek && (hasActiveNonToday || isPreviewing) && todayCol && state.activeDay !== -1;
  // Big Buttons shows its copy in the day title row so the dates row never grows
  // (owner 2026-11-15); the full grid (Standard, Exception Mode, Fix last week)
  // keeps the one under the dates.
  const inBigButtonsView = state.chartStyle === 'big-buttons' && !isExceptionMode && !isLastWeekEditActive();
  const dayName = show ? ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][todayCol.dayOfWeek] : '';
  if (show) backToTodayBtn.innerHTML = `<span class="btt-bolt" aria-hidden="true">⚡</span> Back to Today (${dayName})`;
  backToTodayBtn.classList.toggle('hidden', !show || inBigButtonsView);
  if (simplifiedBtn) {
    if (show) {
      simplifiedBtn.innerHTML = `<span class="btt-bolt" aria-hidden="true">⚡</span> <span class="btt-long">Back to Today (${dayName})</span><span class="btt-short">Today</span>`;
      simplifiedBtn.setAttribute('aria-label', `Back to today (${dayName})`);
    }
    simplifiedBtn.classList.toggle('hidden', !show || !inBigButtonsView);
  }
}

function renderSimplifiedView() {
  const stripEl = document.getElementById('simplified-day-strip');
  const cardsListEl = document.getElementById('simplified-cards-list');
  const dayTitleEl = document.getElementById('simplified-day-title');
  if (!stripEl || !cardsListEl) return;

  // Past weeks are read-only: .is-past-week gives the Big Buttons cards the
  // Standard grid's look (faded balls + 🔒, no candy lip). prd_simplified_chart_style.md §6.
  const chartContainerEl = document.querySelector('.chart-container');
  const viewingPastWeek = !!(state.weekStartDate && currentViewingWeekStartDate && currentViewingWeekStartDate < state.weekStartDate);
  if (chartContainerEl) chartContainerEl.classList.toggle('is-past-week', viewingPastWeek);

  if (state.chartStyle !== 'big-buttons') {
    stripEl.innerHTML = '';
    cardsListEl.innerHTML = '';
    return;
  }

  const colStates = getWeekColumnStates(state, currentViewingWeekStartDate);
  const intervals = getHistoricalWeekIntervals(state, currentViewingWeekStartDate);
  const currentInterval = intervals.find(i => i.startDate === currentViewingWeekStartDate) || null;
  const viewingStartDay = currentInterval ? currentInterval.weekStartDay : (state.weekStartDay !== undefined ? state.weekStartDay : 0);
  const isPastWeek = !!(state.weekStartDate && (currentViewingWeekStartDate < state.weekStartDate));

  const todayStr = formatLocalDate(getLocalDate(state?.timezoneOffset));
  let focusedColIndex = colStates.findIndex(c => c.state.startsWith('ACTIVE'));

  // Day preview (current week only). Dropped when it points at the active day,
  // a superseded day, or a parent mode that shows the full grid.
  let previewKind = null;
  if (bigButtonsPreviewCol !== null) {
    const pc = colStates[bigButtonsPreviewCol];
    const previewValid = !isPastWeek && !isExceptionMode && !isLastWeekEditActive() && pc
      && pc.state !== 'SUPERSEDED' && !pc.state.startsWith('ACTIVE');
    if (previewValid) {
      focusedColIndex = bigButtonsPreviewCol;
      previewKind = pc.dateStr < todayStr ? 'past' : 'future';
    } else {
      clearBigButtonsPreview();
    }
  }
  if (chartContainerEl) {
    chartContainerEl.classList.toggle('is-preview-day', !!previewKind);
    chartContainerEl.classList.toggle('preview-needs-pin', previewKind === 'past' && requiresParentApproval(colStates[focusedColIndex].dateStr));
    if (previewKind) chartContainerEl.dataset.preview = previewKind;
    else delete chartContainerEl.dataset.preview;
  }
  updateBackToTodayButton(colStates);

  // Week over and no day picked yet: no pill is focused and one calm card asks
  // the child to pick a day or start the new week (prd_week_over_start_new_week.md §4.5).
  const weekOverNoDay = focusedColIndex === -1 && !isPastWeek && isWeekAwaitingReset();
  if (focusedColIndex === -1 && !weekOverNoDay) {
    focusedColIndex = isPastWeek ? Math.max(0, Math.min(6, viewingHistoricalDayIndex)) : 0;
  }

  const dayNamesShort = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  const dayNamesFull = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  let stripHtml = '';
  for (let d = 0; d < 7; d++) {
    const col = colStates[d];
    if (!col) continue;
    const dayOfWeek = (viewingStartDay + d) % 7;
    const dayShort = dayNamesShort[dayOfWeek];
    const dateStr = col.dateStr;
    const isSuperseded = col.state === 'SUPERSEDED' || !!(currentInterval && currentInterval.supersededDates && currentInterval.supersededDates.includes(dateStr));
    const isComplete = isDayComplete(dateStr, state);
    const counts = getDayTaskCounts(dateStr, state);
    const isFutureOrToday = dateStr >= todayStr;

    let statusIconHtml = '';
    let pillTitle = counts.displayString || col.tooltip || '';
    if (isSuperseded) {
      pillTitle = col.tooltip || 'These days moved to your new chart! 🚀';
      statusIconHtml = `<div class="badge-indicator locked" title="${pillTitle}">➖</div>`;
    } else if (isComplete) {
      const isSuperTrainer = counts.bonusCompleted > 0;
      statusIconHtml = `<div class="badge-indicator unlocked ${isSuperTrainer ? 'super-trainer' : ''}" title="${counts.displayString}">${EARNED_STAR_HTML}</div>`;
    } else if (isFutureOrToday) {
      statusIconHtml = `<div class="badge-indicator locked future-star" title="${counts.displayString}">${GHOST_STAR_HTML}</div>`;
    } else if (counts.isRestDay) {
      statusIconHtml = REST_DAY_HTML;
    } else {
      statusIconHtml = `<div class="badge-indicator locked" title="${counts.displayString}">❌</div>`;
    }

    const isFocused = d === focusedColIndex;
    stripHtml += `
      <button type="button"
              class="simplified-day-pill ${isFocused ? 'is-focused' : ''}"
              data-day="${d}"
              data-column-state="${col.state.toLowerCase()}"
              aria-pressed="${isFocused ? 'true' : 'false'}"
              title="${pillTitle}">
        <span class="simplified-pill-day">${dayShort}</span>
        <span class="simplified-pill-star">${statusIconHtml}</span>
      </button>
    `;
  }
  stripEl.innerHTML = stripHtml;

  if (weekOverNoDay) {
    if (dayTitleEl) dayTitleEl.textContent = `${getThemeCopy(state.theme).dayTitleEmoji} Last week is done!`;
    cardsListEl.innerHTML = `
      <div class="simplified-week-over-card" role="status">
        <span class="simplified-week-over-text">Pick a day to look back, or start your new week 🚀</span>
      </div>
    `;
    return;
  }

  const focusedCol = colStates[focusedColIndex] || colStates[0];
  if (!focusedCol) return;

  const focusedDayOfWeek = (viewingStartDay + focusedColIndex) % 7;
  const focusedDayName = dayNamesFull[focusedDayOfWeek];
  const isFocusedToday = focusedCol.dateStr === todayStr;

  if (dayTitleEl) {
    const dayEmoji = getThemeCopy(state.theme).dayTitleEmoji;
    dayTitleEl.textContent = isFocusedToday
      ? `${dayEmoji} Today — ${focusedDayName}`
      : (previewKind === 'future' ? `${dayEmoji} ${focusedDayName} — coming soon!` : `${dayEmoji} ${focusedDayName}'s Quests`);
  }

  const tasks = (state.tasks || []).filter(task => isTaskActiveInWeek(task, currentViewingWeekStartDate));
  if (tasks.length === 0) {
    cardsListEl.innerHTML = `<div class="simplified-empty-state">No activities configured. Add some in Parent Admin!</div>`;
    return;
  }

  let cardsHtml = '';
  tasks.forEach((task, taskIndex) => {
    const dateStr = focusedCol.dateStr;
    const stateKey = `${dateStr}-${task.id}`;
    const excusedVal = state.excused[stateKey];
    const isBonus = excusedVal === 'bonus';
    const isRest = excusedVal === 'rest' || excusedVal === true;
    const checked = !!state.grid[stateKey];
    const isOutOfRange = isTaskOffPlan(task, dateStr);
    const shouldDisable = isOutOfRange || (focusedCol.isCellDisabled && !isLastWeekEditCell(dateStr)) || isRest;

    let cellTitle = focusedCol.tooltip;
    if (isOutOfRange) {
      cellTitle = offPlanTooltip(task, dateStr);
    } else if (focusedCol.state === 'SUPERSEDED') {
      cellTitle = focusedCol.tooltip;
    } else if (isBonus) {
      cellTitle = 'Bonus Task (+10 XP if completed!)';
    } else if (isRest) {
      cellTitle = 'Rest Day (Excused chore)';
    }

    const excusedClasses = isBonus ? 'excused-cell bonus-cell' : (isRest ? 'excused-cell rest-cell' : '');
    const excusedDataAttr = isBonus ? 'data-excused-type="bonus"' : (isRest ? 'data-excused-type="rest"' : '');

    let statusPillHtml = '';
    if (isOutOfRange) {
      statusPillHtml = `<span class="simplified-card-tag offplan-tag">➖ Off-plan today</span>`;
    } else if (isBonus) {
      statusPillHtml = `<span class="simplified-card-tag bonus-tag">✨ Bonus +10 XP</span>`;
    } else if (isRest) {
      statusPillHtml = `<span class="simplified-card-tag rest-tag">💤 Rest Pass</span>`;
    }

    // Visible state is the catch Pokéball (UX review #2 rec #1); the words live in aria-label / sr-only for parents & screen readers.
    let actionPillText = checked ? 'Caught!' : 'Catch';
    if (isOutOfRange) {
      actionPillText = 'Not on the plan';
    } else if (isRest) {
      actionPillText = 'Rest day';
    } else if (isBonus) {
      actionPillText = checked ? 'Bonus caught! +10 XP' : 'Bonus';
    }
    if (previewKind === 'future' && shouldDisable && !isOutOfRange && !isRest) {
      actionPillText = 'Coming soon';
    }

    const taskName = task.name || 'Unknown';
    const emoji = task.emoji || '📝';
    // Hover shows the Task Guide instructions (the Big Buttons view has no Guide button).
    const guideText = task.instructions || '';
    const ringIndex = taskIndex % 6;
    const isJustCaught = lastJustCheckedKey === stateKey;

    cardsHtml += `
      <div class="simplified-task-card ${checked ? 'is-checked' : ''} ${isBonus ? 'is-bonus' : ''} ${isRest ? 'is-rest' : ''} ${isOutOfRange ? 'is-out-of-range' : ''}"
           data-task="${task.id}"
           data-day="${focusedColIndex}"
           ${guideText ? `title="${guideText.replace(/"/g, '&quot;')}"` : ''}>
        <div class="simplified-card-main">
          <span class="simplified-card-emoji" data-ring="${ringIndex}" aria-hidden="true">${emoji}</span>
          <div class="simplified-card-info">
            <div class="simplified-card-title-row">
              <span class="simplified-card-name">${taskName}</span>
              ${statusPillHtml}
            </div>
          </div>
        </div>
        <div class="checkbox-cell simplified-card-cell ${excusedClasses} ${isOutOfRange ? 'out-of-range-cell' : ''} ${focusedCol.cellClass} ${focusedCol.state.startsWith('ACTIVE') ? 'active-column' : ''}"
             data-column-state="${focusedCol.state.toLowerCase()}"
             ${excusedDataAttr}
             ${cellTitle ? `title="${cellTitle}"` : ''}>
          <label class="pokeball-checkbox simplified-jumbo-checkbox" ${cellTitle ? `title="${cellTitle}"` : ''}>
            <input type="checkbox" data-day="${focusedColIndex}" data-task="${task.id}" aria-label="${taskName}: ${actionPillText}" ${checked ? 'checked' : ''} ${shouldDisable ? 'disabled' : ''}>
            <span class="pokeball simplified-catch-ball ${isJustCaught ? 'just-caught' : ''}" aria-hidden="true"></span>
            <span class="simplified-action-pill sr-only">${actionPillText}</span>
          </label>
        </div>
      </div>
    `;
  });

  cardsListEl.innerHTML = cardsHtml;

}

function updateGridCheckboxes() {
  for (const key in domCache.checkboxes) {
    if (domCache.checkboxes[key]) {
      domCache.checkboxes[key].checked = !!state.grid[key];
    }
  }
}

export function hasTaskActivityInWeek(task, weekStartStr) {
  if (!state || !state.grid || !weekStartStr) return false;
  for (let d = 0; d < 7; d++) {
    const dateStr = getDateOfColumn(weekStartStr, d);
    if (state.grid[`${dateStr}-${task.id}`]) {
      return true;
    }
  }
  return false;
}

export function isTaskActiveInWeek(task, weekStartStr) {
  if (!weekStartStr) return true;
  
  const weekStart = new Date(weekStartStr + 'T00:00:00');
  const weekEnd = new Date(weekStart.getTime());
  weekEnd.setDate(weekStart.getDate() + 6);
  
  const wStartStr = weekStartStr;
  const wEndStr = formatLocalDate(weekEnd);
  
  const createdDate = task.createdAt || '2000-01-01';
  const deletedDate = task.deletedAt || '9999-12-31';
  
  // An activity belongs to every week it existed in, ticked or not, so deleting it
  // never rewrites a past week's chart, Goal counts or "Goal completed" result
  // (owner 2026-10-22; replaces Checkpoint 35's hide-if-zero-ticks rule). A week
  // that starts after the deletion day doesn't show it, unless the removal day
  // is the week start itself and the child already ticked it (owner decision 2A).
  const tickedOnRemovalWeekStart = deletedDate === wStartStr && !isTaskOffPlan(task, wStartStr);
  return createdDate <= wEndStr && (deletedDate > wStartStr || tickedOnRemovalWeekStart);
}

// Parent tooltip for a State 7 "Not on the plan" cell.
function offPlanTooltip(task, dateStr) {
  const fmt = ds => new Date(ds + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const name = task.name || 'This activity';
  if (task.createdAt && dateStr < task.createdAt) return `${name} was added on ${fmt(task.createdAt)} — not required before this day`;
  if (task.deletedAt) return `${name} was removed on ${fmt(task.deletedAt)} — not required from this day`;
  return `${name} is not on the plan this day`;
}

function renderGridTable() {
  gridRebuildCount++;
  if (location.search.includes('runTests=true')) {
    window.__grid_rebuild_count__ = gridRebuildCount;
  }
  
  const isPastWeek = state.weekStartDate && (currentViewingWeekStartDate < state.weekStartDate);
  const colStates = getWeekColumnStates(state, currentViewingWeekStartDate);
  const intervals = getHistoricalWeekIntervals(state, currentViewingWeekStartDate);
  const currentInterval = intervals.find(i => i.startDate === currentViewingWeekStartDate) || null;
  const viewingStartDay = currentInterval ? currentInterval.weekStartDay : (state.weekStartDay !== undefined ? state.weekStartDay : 0);

  // Update header text based on viewing week's weekStartDay
  const dayNames = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  const headers = document.querySelectorAll('.day-header');
  headers.forEach((th, index) => {
    const dayOfWeek = (viewingStartDay + index) % 7;
    th.textContent = dayNames[dayOfWeek];
    th.dataset.day = index; // Ensure it is column index
  });

  const tbody = document.getElementById('grid-tbody');
  if (!tbody) return;
  
  tbody.innerHTML = '';
  
  const tasks = (state.tasks || []).filter(task => isTaskActiveInWeek(task, currentViewingWeekStartDate));
  
  tasks.forEach(task => {
    const row = document.createElement('tr');
    row.className = 'task-row';
    row.dataset.task = task.id;
    
    const reqDays = getTaskRequiredDays(task.id, currentViewingWeekStartDate);
    const taskName = task.name || 'Unknown';
    const emoji = task.emoji || '📝';
    
    let html = `
      <td>
        <div class="task-desc">
          <span class="task-emoji">${emoji}</span>
          <div class="task-text-container">
            <span class="task-name">${taskName}</span>
            <span class="task-concept">${task.concept || 'Practice!'}</span>
          </div>
        </div>
      </td>
    `;
    
    for (let d = 0; d < 7; d++) {
      const col = colStates[d];
      const dateStr = col.dateStr;
      const stateKey = `${dateStr}-${task.id}`;
      const excusedVal = state.excused[stateKey];
      const isBonus = excusedVal === 'bonus';
      const isRest = excusedVal === 'rest' || excusedVal === true;
      const checked = !!state.grid[stateKey];
      const excused = isBonus || isRest;
      const isOutOfRange = isTaskOffPlan(task, dateStr);
      const shouldDisable = isOutOfRange || (col.isCellDisabled && !isLastWeekEditCell(dateStr)) || isRest;
      
      let cellTitle = col.tooltip;
      if (isOutOfRange) {
        cellTitle = offPlanTooltip(task, dateStr);
      } else if (col.state === 'SUPERSEDED') {
        cellTitle = col.tooltip;
      } else if (isBonus) {
        cellTitle = 'Bonus Task (+10 XP if completed!)';
      } else if (isRest) {
        cellTitle = 'Rest Day (Excused chore)';
      }

      const excusedClasses = isBonus ? 'excused-cell bonus-cell' : (isRest ? 'excused-cell rest-cell' : '');
      const excusedDataAttr = isBonus ? 'data-excused-type="bonus"' : (isRest ? 'data-excused-type="rest"' : '');

      html += `
        <td class="checkbox-cell ${excusedClasses} ${isOutOfRange ? 'out-of-range-cell' : ''} ${col.cellClass}" 
            data-column-state="${col.state.toLowerCase()}" 
            ${excusedDataAttr}
            ${cellTitle ? `title="${cellTitle}"` : ''}>
          <label class="pokeball-checkbox" ${cellTitle ? `title="${cellTitle}"` : ''}>
            <input type="checkbox" data-day="${d}" data-task="${task.id}" ${checked ? 'checked' : ''} ${shouldDisable ? 'disabled' : ''}>
            <span class="pokeball" ${cellTitle ? `title="${cellTitle}"` : ''}></span>
          </label>
        </td>
      `;
    }
    
    html += `<td class="task-total-cell" data-task="${task.id}">0 / ${reqDays}</td>`;
    
    row.innerHTML = html;
    tbody.appendChild(row);
  });
  
  const totalRow = document.createElement('tr');
  totalRow.className = 'total-row';
  
  let totalHtml = `
    <td>
      <div class="task-desc total-desc">
        <span class="task-emoji">${HEADER_STAR_HTML}</span>
        <div class="task-text-container">
          <span class="task-name">Daily Total</span>
          <span class="task-concept">All tasks cleared!</span>
        </div>
      </div>
    </td>
  `;
  
  const todayStr = formatLocalDate(getLocalDate(state?.timezoneOffset));
  for (let d = 0; d < 7; d++) {
    const col = colStates[d];
    const isFutureOrToday = col.dateStr >= todayStr;
    if (col.state === 'SUPERSEDED') {
      totalHtml += `<td class="day-total-cell superseded-total" data-day="${d}" data-column-state="superseded" title="${col.tooltip}"><div class="badge-indicator locked" title="${col.tooltip}">➖</div></td>`;
    } else if (isFutureOrToday) {
      totalHtml += `<td class="day-total-cell future-total" data-day="${d}" data-column-state="${col.state.toLowerCase()}" title="0 / ${state.tasks.length}"><div class="badge-indicator locked future-star" title="0 / ${state.tasks.length}">${GHOST_STAR_HTML}</div></td>`;
    } else {
      totalHtml += `<td class="day-total-cell" data-day="${d}" data-column-state="${col.state.toLowerCase()}" title="0 / ${state.tasks.length}"><div class="badge-indicator locked" title="0 / ${state.tasks.length}">❌</div></td>`;
    }
  }
  
  totalHtml += `<td class="vault-cell"><button id="open-vault-btn" type="button" class="pixel-btn small warning grid-vault-tile" aria-label="Open Star Vault" title="Star Vault"><span class="grid-vault-icon" aria-hidden="true"></span><span class="grid-vault-label">Vault</span></button></td>`;
  totalRow.innerHTML = totalHtml;
  tbody.appendChild(totalRow);
  
  // Populate DOM Cache for partial updates
  domCache.taskTotals = {};
  tasks.forEach(task => {
    domCache.taskTotals[task.id] = tbody.querySelector(`.task-total-cell[data-task="${task.id}"]`);
  });

  domCache.dayTotals = {};
  DAYS.forEach(day => {
    domCache.dayTotals[day] = tbody.querySelector(`.day-total-cell[data-day="${day}"]`);
  });

  domCache.checkboxes = {};
  const inputs = tbody.querySelectorAll('input[type="checkbox"]');
  inputs.forEach(input => {
    const day = parseInt(input.dataset.day);
    const dateStr = getDateOfColumn(currentViewingWeekStartDate, day);
    const key = `${dateStr}-${input.dataset.task}`;
    domCache.checkboxes[key] = input;
  });

  const openVaultBtn = tbody.querySelector('#open-vault-btn');
  if (openVaultBtn) {
    openVaultBtn.addEventListener('click', openVault);
  }

  renderProgress();
}

function isViewingPastWeek() {
  return !!(state.weekStartDate && (currentViewingWeekStartDate < state.weekStartDate));
}

// Parent modes are tied to one week, so week navigation is locked while they
// run, with a tooltip saying why: Fix last week (PRD §3.2) and Exception Mode
// (exceptions are for the current week only; owner 2026-10-20).
// (Titles live inside the function: renderState runs during module init, before
// a module-level const further down would be initialised.)
function applyWeekNavLock() {
  const WEEK_NAV_LOCK_TITLES = {
    lastWeek: 'Only last week can be fixed',
    exceptions: 'Exceptions are set for this week only. Tap Done ✅ first.'
  };
  const lock = isLastWeekEditActive() ? 'lastWeek' : (isExceptionMode ? 'exceptions' : null);
  [prevWeekBtn, nextWeekBtn].forEach(btn => {
    if (!btn) return;
    if (lock) {
      btn.disabled = true;
      btn.title = WEEK_NAV_LOCK_TITLES[lock];
    } else if (Object.values(WEEK_NAV_LOCK_TITLES).includes(btn.title)) {
      btn.title = '';
    }
  });
  updateStartNewWeekButton();
}

// Header "🚀 Start New Week" pill (#reset-btn, under the week dates). Visible only
// while the week is awaiting reset and no parent mode is active
// (docs/prd_week_over_start_new_week.md §4.2). `disabled` keeps the old
// canStartNextWeek gate, so test mode / Future Edits can still start a week.
function updateStartNewWeekButton() {
  if (!resetBtn) return;
  const viewingPast = !!(state.weekStartDate && currentViewingWeekStartDate && currentViewingWeekStartDate < state.weekStartDate);
  const canStart = canStartNextWeek(state, currentViewingWeekStartDate);
  resetBtn.disabled = !canStart;
  const show = isWeekAwaitingReset() && !isExceptionMode && !isLastWeekEditActive();
  resetBtn.classList.toggle('hidden', !show);
  if (viewingPast) {
    resetBtn.title = "Cannot start a new week from a past week";
  } else if (!canStart) {
    const currentWeekStart = new Date((state.weekStartDate || '2026-08-10') + 'T00:00:00');
    currentWeekStart.setDate(currentWeekStart.getDate() + 7);
    const nextDate = state.pendingWeekStartDate || formatLocalDate(currentWeekStart);
    resetBtn.title = `Next week can be started once this training cycle finishes (${nextDate})`;
  } else {
    resetBtn.title = "Start your new week of training!";
  }
}

function startExceptionMode() {
  clearBigButtonsPreview();
  if (isViewingPastWeek()) {
    adminNotice("Read-Only 🔒", "Cannot edit exceptions for past weeks.");
    return;
  }
  isExceptionMode = true;
  if (exceptionsBanner) {
    exceptionsBanner.classList.remove('hidden');
  }
  applyWeekNavLock();
  if (layoutContainer) {
    layoutContainer.classList.add('exception-mode');
  }
  // No Back to Today while editing the whole week (owner 2026-11-15).
  updateBackToTodayButton();
  // Close Parent Admin modal to reveal the grid
  if (adminModal) {
    adminModal.classList.add('hidden');
  }
}

function stopExceptionMode() {
  const wasActive = isExceptionMode;
  isExceptionMode = false;
  if (exceptionsBanner) {
    exceptionsBanner.classList.add('hidden');
  }
  if (layoutContainer) {
    layoutContainer.classList.remove('exception-mode');
  }
  // Re-render so Prev/Next get their normal enabled state back.
  if (wasActive) {
    // Big Buttons (owner 2026-11-15): days picked while setting exceptions are a
    // parent's working view. Done ✅ lands back on today so the hearts are ready
    // to tap, instead of leaving the child on the last day edited.
    if (state.chartStyle === 'big-buttons' && !isViewingPastWeek()) {
      const todayStr = formatLocalDate(getLocalDate(state?.timezoneOffset));
      const todayCol = getWeekColumnStates(state, currentViewingWeekStartDate).find(c => c.dateStr === todayStr);
      if (todayCol && state.activeDay !== todayCol.dayOfWeek) {
        state.activeDay = todayCol.dayOfWeek;
        saveState();
      }
      clearBigButtonsPreview();
    }
    renderState(false);
    // Exceptions can complete the week (award) or reopen it (take back). Judge
    // once at Done ✅, not on every tap, so cycling a cell through 🔴 ✨ 💤 never
    // flashes celebrations mid-edit (owner 2026-10-21, D1).
    checkAndTriggerWeeklySuccess();
  }
}

function handleGridClick(e) {
  if (!isExceptionMode) return;
  const cell = e.target.closest('.checkbox-cell');
  if (!cell) return;
  
  const input = cell.querySelector('input');
  if (!input) return;
  
  const day = parseInt(input.dataset.day);
  const col = getColumnState(day, state, currentViewingWeekStartDate);
  if (!col || !col.canToggleException) return;
  // State 7 "Not on the plan" cells can't be cycled to ✨ / 💤.
  if (cell.classList.contains('out-of-range-cell')) return;
  
  e.preventDefault(); // Prevent default checkbox toggle behavior from label click
  
  const taskId = input.dataset.task;
  const key = `${col.dateStr}-${taskId}`;
  
  // 3-state cycle:
  // Required (undefined) -> Bonus ('bonus') -> Rest ('rest') -> Required (undefined)
  const currentVal = state.excused[key];
  if (!currentVal) {
    state.excused[key] = 'bonus';
  } else if (currentVal === 'bonus') {
    state.excused[key] = 'rest';
  } else {
    delete state.excused[key];
  }
  
  saveState();
  
  // Update cell UI
  updateCellUI(cell, key);
  
  // Update checkbox state visually
  const cb = cell.querySelector('input[type="checkbox"]');
  if (cb) {
    cb.checked = !!state.grid[key];
  }
  
  // Update totals
  updateDayTotalUI(day);
  
  // Update overall progress
  renderProgress();
}

function updateCellUI(cell, key) {
  const excusedVal = state.excused[key];
  const label = cell.querySelector('.pokeball-checkbox');
  const span = cell.querySelector('.pokeball');
  const input = cell.querySelector('input');

  if (excusedVal === 'bonus') {
    cell.classList.add('excused-cell', 'bonus-cell');
    cell.classList.remove('rest-cell');
    cell.setAttribute('data-excused-type', 'bonus');
    const title = 'Bonus Task (+10 XP if completed!)';
    cell.setAttribute('title', title);
    if (label) label.setAttribute('title', title);
    if (span) span.setAttribute('title', title);
    if (input) {
      input.disabled = false;
      input.checked = !!state.grid[key];
    }
  } else if (excusedVal === 'rest' || excusedVal === true) {
    cell.classList.add('excused-cell', 'rest-cell');
    cell.classList.remove('bonus-cell');
    cell.setAttribute('data-excused-type', 'rest');
    const title = 'Rest Day (Excused chore)';
    cell.setAttribute('title', title);
    if (label) label.setAttribute('title', title);
    if (span) span.setAttribute('title', title);
    if (input) {
      input.disabled = true;
      input.checked = !!state.grid[key];
    }
  } else {
    cell.classList.remove('excused-cell', 'bonus-cell', 'rest-cell');
    cell.removeAttribute('data-excused-type');
    cell.removeAttribute('title');
    if (label) label.removeAttribute('title');
    if (span) span.removeAttribute('title');
    if (input) {
      input.disabled = false;
      input.checked = !!state.grid[key];
    }
  }
}

function updateDayTotalUI(day) {
  const dayTotalCell = domCache.dayTotals[day];
  if (!dayTotalCell) return;
  
  const dateStr = getDateOfColumn(currentViewingWeekStartDate || state.weekStartDate, day);
  const isComplete = isDayComplete(dateStr, state);
  const counts = getDayTaskCounts(dateStr, state);
  
  checkDayCompleted(dateStr, isComplete);
  
  const todayStr = formatLocalDate(getLocalDate(state?.timezoneOffset));
  const isFutureOrToday = dateStr >= todayStr;
  
  dayTotalCell.classList.remove('superseded-total', 'future-total');
  const isSuperTrainer = isComplete && counts.bonusCompleted > 0;
  if (isComplete) {
    dayTotalCell.innerHTML = `
      <div class="badge-indicator unlocked ${isSuperTrainer ? 'super-trainer' : ''}" title="${counts.displayString}">${EARNED_STAR_HTML}</div>
    `;
    dayTotalCell.title = counts.displayString;
    dayTotalCell.classList.add('unlocked');
    dayTotalCell.classList.remove('locked');
  } else if (isFutureOrToday) {
    dayTotalCell.innerHTML = `
      <div class="badge-indicator locked future-star" title="${counts.displayString}">${GHOST_STAR_HTML}</div>
    `;
    dayTotalCell.title = counts.displayString;
    dayTotalCell.classList.add('future-total');
    dayTotalCell.classList.add('locked');
    dayTotalCell.classList.remove('unlocked');
  } else if (counts.isRestDay) {
    dayTotalCell.innerHTML = REST_DAY_HTML;
    dayTotalCell.title = counts.displayString;
    dayTotalCell.classList.add('locked');
    dayTotalCell.classList.remove('unlocked');
  } else {
    dayTotalCell.innerHTML = `
      <div class="badge-indicator locked" title="${counts.displayString}">❌</div>
    `;
    dayTotalCell.title = counts.displayString;
    dayTotalCell.classList.add('locked');
    dayTotalCell.classList.remove('unlocked');
  }
  renderSimplifiedView();
}

function handleCheckboxChange(e) {
  if (isExceptionMode) return;
  if (isLastWeekEditActive() && currentViewingWeekStartDate === lastWeekEditStart) {
    handleLastWeekToggle(e);
    return;
  }
  const cb = e.target;
  const day = parseInt(cb.dataset.day);
  const col = getColumnState(day, state, currentViewingWeekStartDate);
  if (!col || col.isCellDisabled) {
    e.preventDefault();
    cb.checked = !cb.checked;
    return;
  }

  const taskId = cb.dataset.task;
  const dateStr = col.dateStr;
  const key = `${dateStr}-${taskId}`;
  const excusedVal = state.excused[key];
  const isRest = excusedVal === 'rest' || excusedVal === true;
  if (isRest) {
    e.preventDefault();
    cb.checked = false;
    return;
  }

  const clickedRealDay = (state.weekStartDay + day) % 7;

  // Parent approval gate for previous days (docs/prd_parent_past_day_approval.md).
  // Entering the passcode is itself a deliberate parent action, so on success we
  // switch straight to the target day rather than stacking a second modal.
  if (requiresParentApproval(dateStr)) {
    const intendedChecked = cb.checked;
    const fromSimplified = !!cb.closest('#simplified-cards-list');
    e.preventDefault();
    cb.checked = !intendedChecked; // Revert until approved
    withParentApproval(dateStr, () => {
      if (state.activeDay !== clickedRealDay) {
        state.activeDay = clickedRealDay;
        saveState();
        updateActiveColumnUI();
      }
      // Big Buttons (owner 2026-11-15): the PIN only unlocks the day. The cards
      // re-render unlocked and the parent taps the ball again to catch it.
      if (fromSimplified) return;
      // Re-query: updateActiveColumnUI() may have re-rendered the input.
      const scope = fromSimplified ? document.getElementById('simplified-cards-list') : document;
      const input = (scope && scope.querySelector(`input[data-day="${day}"][data-task="${taskId}"]`))
        || document.querySelector(`input[data-day="${day}"][data-task="${taskId}"]`);
      if (!input) return;
      input.checked = intendedChecked;
      handleCheckboxChange({ target: input, preventDefault: () => {} });
    });
    return;
  }

  if (clickedRealDay !== state.activeDay) {
    // Big Buttons shows one day at a time, so during a parent grace window a
    // ball tap can't land on the wrong day: switch and tick without asking.
    if (isParentGraceActive() && cb.closest('#simplified-cards-list')) {
      const intendedChecked = cb.checked;
      state.activeDay = clickedRealDay;
      saveState();
      updateActiveColumnUI();
      const input = document.querySelector(`#simplified-cards-list input[data-day="${day}"][data-task="${taskId}"]`);
      if (!input) return;
      input.checked = intendedChecked;
      handleCheckboxChange({ target: input, preventDefault: () => {} });
      return;
    }

    cb.checked = !cb.checked; // Revert visually first
    
    const daysOfWeek = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const targetDayName = daysOfWeek[clickedRealDay];
    const todayRealDay = getLocalDate(state?.timezoneOffset).getDay();
    const isCurrentToday = (state.activeDay === todayRealDay);
    const currentActiveDayName = (state.activeDay !== undefined && state.activeDay !== -1) ? daysOfWeek[state.activeDay] : "Today";
    
    const switchDayHtml = `
      <div class="confirm-detail">
        <div class="schedule-hero-card">
          <div class="schedule-hero-label">📅 SWITCH ACTIVE DAY</div>
          <div class="schedule-hero-main">${targetDayName}</div>
          <div class="schedule-hero-sub">Switch active day to <strong>${targetDayName}</strong> to check this task?</div>
        </div>
      </div>
    `;
    showCustomConfirm(
      "Switch Day? 📅",
      switchDayHtml,
      () => {
        state.activeDay = clickedRealDay;
        saveState();
        updateActiveColumnUI();
        
        // Restore the user's intended checked state in UI
        cb.checked = !cb.checked;
        
        // Re-run handleCheckboxChange now that activeDay matches
        handleCheckboxChange(e);
      },
      null,
      `Switch to ${targetDayName}`,
      isCurrentToday ? "Stay on Today" : `Stay on ${currentActiveDayName}`,
      "pixel-btn info",
      "pixel-btn greyed-out"
    );
    return;
  }
  
  // Skipped when rewards are hidden: the child can't see the pickers (§10, §10.7).
  if (!rewardsHidden() && (!state.reward || !state.megaReward)) {
    cb.checked = false;
    showCustomNotification(
      "⚠️ ATTENTION, TRAINER! ⚠️",
      "Choose your Weekly Reward and Mega Reward first to start training!",
      'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/poke-ball.png',
      false,
      () => {
        if (!state.reward) {
          rewardSelect.focus();
        } else {
          megaRewardSelect.focus();
        }
      }
    );
    return;
  }

  const isChecked = cb.checked;
  const isExcused = !!state.excused[key];
  const taskXp = isExcused ? XP_BONUS_TASK : XP_PER_TASK;

  const wasDayFullyChecked = isDayComplete(dateStr, state);

  state.grid[key] = isChecked;

  const pokeballEl = cb.parentElement ? cb.parentElement.querySelector('.pokeball') : null;
  if (isChecked) {
    lastJustCheckedKey = key;
    setTimeout(() => {
      if (lastJustCheckedKey === key) lastJustCheckedKey = null;
    }, 500);
    // Big Buttons view plays a wobble-wobble-click "catch" sound timed to the Pokéball wobble animation.
    const isBigButtonsCatch = state.chartStyle === 'big-buttons' && !!cb.closest('.simplified-card-cell');
    // Finishing the day gets the longer flourish (holiday packs; plain check otherwise).
    const finishesDay = !wasDayFullyChecked && isDayComplete(dateStr, state);
    playSound(isBigButtonsCatch
      ? (finishesDay ? 'catchDayComplete' : 'catch')
      : (finishesDay ? 'dayComplete' : 'check'));
    if (isBigButtonsCatch && window.CelebrationEngine && window.CelebrationEngine.triggerDailyCelebration) {
      // Star shower (same canvas burst as the grid's day-complete celebration) bursts from the ball once the wobble lands.
      const { day: catchDay, task: catchTask } = cb.dataset;
      setTimeout(() => {
        if (!state.grid[key]) return; // unticked during the wobble
        const ball = document.querySelector(`#simplified-cards-list input[data-day="${catchDay}"][data-task="${catchTask}"] + .pokeball`);
        if (!ball || ball.offsetParent === null) return;
        const rect = ball.getBoundingClientRect();
        window.CelebrationEngine.triggerDailyCelebration(parseInt(catchDay, 10), rect.left + rect.width / 2, rect.top + rect.height / 2);
      }, 900);
    }
    if (pokeballEl) {
      pokeballEl.classList.remove('just-checked');
      void pokeballEl.offsetWidth; // Force reflow to retrigger animation if rapidly toggled
      pokeballEl.classList.add('just-checked');
      pokeballEl.addEventListener('animationend', () => {
        pokeballEl.classList.remove('just-checked');
      }, { once: true });
    }
  } else {
    if (lastJustCheckedKey === key) lastJustCheckedKey = null;
    playSound('uncheck');
    if (pokeballEl) {
      pokeballEl.classList.remove('just-checked');
    }
  }

  let xpGained = isChecked ? taskXp : -taskXp;

  const isDayFullyChecked = isDayComplete(dateStr, state);
  
  if (isDayFullyChecked && !wasDayFullyChecked) {
    xpGained += XP_DAILY_BONUS;
    const pillEl = document.querySelector(`#simplified-day-strip .simplified-day-pill[data-day="${day}"]`);
    const dayCell = (pillEl && pillEl.offsetParent !== null) ? pillEl : domCache.dayTotals[day];
    if (dayCell) {
      const rect = dayCell.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      CelebrationEngine.triggerDailyCelebration(day, x, y);
    }
    checkDayCompleted(dateStr, true);
  } else if (!isDayFullyChecked && wasDayFullyChecked) {
    xpGained -= XP_DAILY_BONUS;
    checkDayCompleted(dateStr, false);
  }

  if (isChecked) {
    let text = isExcused ? `+${taskXp} XP (Bonus!)` : `+${taskXp} XP`;
    if (isDayFullyChecked && !wasDayFullyChecked) {
      text = isExcused ? `+${taskXp + XP_DAILY_BONUS} XP Super Trainer! 🚀` : `+${taskXp + XP_DAILY_BONUS} XP! 🎉`;
    } else if (isDayFullyChecked && isExcused) {
      text = `+${taskXp} XP Super Trainer! 🚀`;
    }
    spawnXpFloat(cb, text);
  }

  // An untick that drops the week below its goals opens "BADGE LOCKED AGAIN";
  // keep the devolve notice quiet so the child sees one modal, not two.
  const willRevokeBadge = !isChecked && state.weeklyClaimed && !checkWeeklySuccess();
  addXp(xpGained, { quiet: willRevokeBadge });
  saveState();
  
  checkAndTriggerWeeklySuccess(taskId);
  renderState(false);
}

export function renderRewardDropdowns() {
  const weeklyOptions = state.weeklyRewardOptions || [];
  const weeklyHistory = state.rewardHistory || [];
  populateSelect(rewardSelect, weeklyOptions, weeklyHistory, "Choose a Weekly Reward...");
  if (rewardSelect) {
    rewardSelect.value = state.reward || '';
  }

  const megaOptions = state.megaRewardOptions || [];
  const megaHistory = state.megaRewardHistory || [];
  populateSelect(megaRewardSelect, megaOptions, megaHistory, "Choose a Mega Reward...");
  if (megaRewardSelect) {
    megaRewardSelect.value = state.megaReward || '';
  }
}

function populateSelect(selectEl, options, history, placeholderText) {
  if (!selectEl) return;
  
  let recentGroup = selectEl.querySelector('.recent-rewards-group');
  if (!recentGroup) {
    recentGroup = document.createElement('optgroup');
    recentGroup.className = 'recent-rewards-group';
    recentGroup.label = 'Recent Rewards';
  }
  
  selectEl.innerHTML = '';
  
  const placeholder = new Option(placeholderText, "");
  placeholder.disabled = true;
  selectEl.appendChild(placeholder);
  
  options.forEach(opt => {
    selectEl.appendChild(new Option(opt.text, opt.value));
  });
  
  recentGroup.innerHTML = '';
  if (history && history.length > 0) {
    history.forEach(r => {
      recentGroup.appendChild(new Option(r, r));
    });
    recentGroup.classList.remove('hidden');
  } else {
    recentGroup.classList.add('hidden');
  }
  selectEl.appendChild(recentGroup);
}

function addRewardToHistory(reward, type) {
  if (!reward) return;
  const historyKey = type === 'weekly' ? 'rewardHistory' : 'megaRewardHistory';
  if (!state[historyKey]) state[historyKey] = [];
  
  const index = state[historyKey].indexOf(reward);
  if (index !== -1) {
    state[historyKey].splice(index, 1);
  }
  state[historyKey].unshift(reward);
  
  if (state[historyKey].length > 5) {
    state[historyKey] = state[historyKey].slice(0, 5);
  }
}

function renderPartnerSelector() {
  const container = partnerOptionsContainer;
  if (!container) return;
  
  container.innerHTML = '';
  
  if (!state.partnersData) return;
  
  Object.keys(state.partnersData).forEach(instanceId => {
    const pData = state.partnersData[instanceId];
    const familyId = pData.familyId || '25';
    const stageInfo = getStageInfo(familyId, pData.stageId || familyId);
    const activePokemon = stageInfo.currentStage;

    const optionDiv = document.createElement('div');
    optionDiv.className = 'pokemon-option';
    optionDiv.dataset.id = instanceId;

    optionDiv.innerHTML = `
      <img src="${getArtworkUrl(activePokemon.id)}" alt="${activePokemon.name}">
      <span class="partner-select-name">${activePokemon.name}</span>
      <span class="partner-select-stats">LV ${pData.level}<br>${pData.xp}/100 XP</span>
    `;

    optionDiv.addEventListener('click', () => {
      state.activePartnerInstanceId = instanceId;
      state.partnerFamily = familyId; // Keep for safety/compat
      saveState();
      renderState(false);
      partnerModal.classList.add('hidden');
    });

    container.appendChild(optionDiv);
  });

  // Add Get New Pokemon (+) card at the end of the list
  const addOptionDiv = document.createElement('div');
  addOptionDiv.className = 'pokemon-option add-new-partner';
  addOptionDiv.innerHTML = `
    <div class="add-partner-plus">+</div>
    <span class="partner-select-name">Get Partner</span>
    <span class="partner-select-stats">Spend Stars! ⭐</span>
  `;
  addOptionDiv.addEventListener('click', () => {
    partnerModal.classList.add('hidden');
    openPokemonShop();
  });
  container.appendChild(addOptionDiv);
}

// ==========================================================================
// Partner Showcase Modal (Enlarged View & Companion Tap Interaction)
// ==========================================================================
function getPokemonTypeIcon(type) {
  const icons = {
    water: '💧',
    fire: '🔥',
    electric: '⚡',
    grass: '🌿',
    psychic: '🔮',
    dragon: '🐉',
    ghost: '👻',
    dark: '🌑',
    steel: '🛡️',
    rock: '🪨',
    fighting: '🥊',
    normal: '⭐',
    fairy: '✨',
    bug: '🐛',
    ground: '🏜️',
    ice: '❄️'
  };
  return icons[type.toLowerCase()] || '⭐';
}

export function renderPartnerShowcaseContent() {
  if (!partnerShowcaseModal) return;
  const instanceId = state.activePartnerInstanceId || '25';
  const stats = state.partnersData[instanceId] || { familyId: '25', level: 1, xp: 0, stageId: '25' };
  const family = stats.familyId || '25';
  const stageInfo = getStageInfo(family, stats.stageId || family);
  const activePokemon = stageInfo.currentStage;

  if (showcasePokemonName) showcasePokemonName.textContent = activePokemon.name;
  if (showcaseDexNum) showcaseDexNum.textContent = `#${String(activePokemon.id).padStart(3, '0')}`;
  if (showcaseSprite) {
    showcaseSprite.src = `${getArtworkUrl(activePokemon.id)}`;
    showcaseSprite.alt = activePokemon.name;
  }

  // Type badge and radial aura
  const typeStr = (POKEMON_TYPES[activePokemon.id] || 'Normal').toLowerCase();
  if (showcaseTypeBadge) {
    showcaseTypeBadge.className = `type-pill type-${typeStr}`;
    showcaseTypeBadge.textContent = `${getPokemonTypeIcon(typeStr)} ${typeStr.charAt(0).toUpperCase() + typeStr.slice(1)}`;
  }
  if (showcaseGlow) {
    const glowColors = {
      water: 'rgba(2, 132, 199, 0.4)',
      fire: 'rgba(234, 88, 12, 0.4)',
      electric: 'rgba(234, 179, 8, 0.45)',
      grass: 'rgba(22, 163, 74, 0.4)',
      psychic: 'rgba(147, 51, 234, 0.4)',
      dragon: 'rgba(79, 70, 229, 0.4)',
      ghost: 'rgba(107, 33, 168, 0.4)',
      dark: 'rgba(51, 65, 85, 0.4)',
      steel: 'rgba(100, 116, 139, 0.4)',
      rock: 'rgba(120, 53, 15, 0.4)',
      fighting: 'rgba(185, 28, 28, 0.4)',
      normal: 'rgba(100, 116, 139, 0.35)',
      fairy: 'rgba(219, 39, 119, 0.4)',
      bug: 'rgba(101, 163, 13, 0.4)',
      ground: 'rgba(202, 138, 4, 0.4)',
      ice: 'rgba(6, 182, 212, 0.4)'
    };
    const glow = glowColors[typeStr] || 'rgba(42, 113, 208, 0.3)';
    showcaseGlow.style.background = `radial-gradient(circle, ${glow} 0%, rgba(255, 255, 255, 0) 70%)`;
  }

  // Level & XP
  if (showcaseLevel) showcaseLevel.textContent = stats.level;
  if (showcaseXp) showcaseXp.textContent = stats.xp;
  if (showcaseNextXp) showcaseNextXp.textContent = XP_LEVEL_THRESHOLD;
  if (showcaseXpFill) {
    const progressPercent = Math.min(100, (stats.xp / XP_LEVEL_THRESHOLD) * 100);
    showcaseXpFill.style.width = `${progressPercent}%`;
  }

  // Evolution Info (Safely handling choice and terminal forms)
  if (showcaseEvolutionHelper) {
    if (!stageInfo.nextStage) {
      showcaseEvolutionHelper.innerHTML = `🏆 Fully Evolved form!`;
    } else if (stageInfo.nextStage.id === 'choice') {
      const levelsLeft = stageInfo.endLevel - stats.level;
      showcaseEvolutionHelper.innerHTML = `✨ Evolves at LV&nbsp;${stageInfo.endLevel} (${levelsLeft} ${levelsLeft === 1 ? 'level' : 'levels'} to go!)`;
    } else {
      const levelsLeft = stageInfo.endLevel - stats.level;
      showcaseEvolutionHelper.innerHTML = `✨ Next Evolution: <strong>${stageInfo.nextStage.name}</strong> at LV&nbsp;${stageInfo.endLevel} (${levelsLeft} ${levelsLeft === 1 ? 'level' : 'levels'} to go!)`;
    }
  }
}

export function openPartnerShowcaseModal() {
  if (!partnerShowcaseModal) return;
  renderPartnerShowcaseContent();
  partnerShowcaseModal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

export function closePartnerShowcaseModal() {
  if (!partnerShowcaseModal) return;
  partnerShowcaseModal.classList.add('hidden');
  document.body.style.overflow = '';
}

let lastCheerTap = 0;
export function triggerShowcaseCheer() {
  const now = Date.now();
  if (now - lastCheerTap < 250) return; // 250ms throttle against rapid tapping
  lastCheerTap = now;

  if (showcaseSprite) {
    showcaseSprite.classList.remove('cheer-bounce');
    void showcaseSprite.offsetWidth; // Force CSS reflow to retrigger animation
    showcaseSprite.classList.add('cheer-bounce');
  }

  playSound('badge');
}

function setupEventListeners() {
  // Registration order is load-bearing: several handlers depend on
  // document-level click-outside behaviour and stopPropagation ordering.
  // Keep these calls in this exact sequence.
  bindProfileSwitchEvents();
  bindGridBodyEvents();
  bindRewardSelectEvents();
  bindWeekResetEvents();
  bindExceptionModeEvents();
  bindWeekNavigationEvents();
  bindPartnerModalEvents();
  bindPartnerShowcaseEvents();
  bindDayHeaderEvents();
  bindDebugTestEvents();
  bindDebugVaultEvents();
  bindDebugBadgeEvents();
  bindDebugSidebarToggle();
  bindWeekStartDayEvents();
  bindAdminSettingsEvents();
  bindRewardsEditorEvents();
  bindMobileStickyHudEvents();
}

/**
 * Profile switcher button and click-outside dismissal of the profile modal.
 */
function bindProfileSwitchEvents() {
  // Switch Profile Action
  if (switchProfileBtn) {
    switchProfileBtn.addEventListener('click', () => {
      // Do not clear activeProfileId yet to allow cancelling by clicking outside
      const appContainer = document.querySelector('.app-container');
      if (appContainer) {
        appContainer.style.filter = 'blur(10px)';
        appContainer.style.pointerEvents = 'none';
      }
      if (profileSelectModal) profileSelectModal.classList.remove('hidden');
    });
  }

  // Click outside profile select modal to close (if a profile is active)
  if (profileSelectModal) {
    profileSelectModal.addEventListener('click', (e) => {
      if (isBackdropClick(e, profileSelectModal)) dismissProfilePicker();
    });
  }
}

/**
 * Delegated checkbox/click handling on the weekly grid body.
 */
function bindGridBodyEvents() {
  const tbody = document.getElementById('grid-tbody');
  if (tbody) {
    tbody.addEventListener('change', (e) => {
      if (e.target.matches('.pokeball-checkbox input')) {
        handleCheckboxChange(e);
      }
    });
    tbody.addEventListener('click', handleGridClick);
  }

  const simplifiedCardsList = document.getElementById('simplified-cards-list');
  if (simplifiedCardsList) {
    simplifiedCardsList.addEventListener('change', (e) => {
      if (e.target.matches('.pokeball-checkbox input')) {
        handleCheckboxChange(e);
      }
    });
    simplifiedCardsList.addEventListener('click', (e) => {
      touchBigButtonsPreview(); // a tap while previewing restarts the one-minute return
      if (e.target.closest('.pokeball-checkbox')) return;
      const card = e.target.closest('.simplified-task-card');
      if (!card) return;
      const input = card.querySelector('.pokeball-checkbox input');
      if (input && !input.disabled) {
        input.click();
      }
    });
  }

  const simplifiedDayStrip = document.getElementById('simplified-day-strip');
  if (simplifiedDayStrip) {
    simplifiedDayStrip.addEventListener('click', (e) => {
      const pill = e.target.closest('.simplified-day-pill');
      if (!pill) return;
      const clickedColumn = parseInt(pill.dataset.day, 10);
      if (Number.isNaN(clickedColumn)) return;
      handleDayColumnSelect(clickedColumn);
    });
  }

  const openVaultSimplifiedBtn = document.getElementById('open-vault-simplified-btn');
  if (openVaultSimplifiedBtn) {
    openVaultSimplifiedBtn.addEventListener('click', openVault);
  }
}

/**
 * Weekly and mega reward dropdown selection.
 */
function bindRewardSelectEvents() {
  rewardSelect.addEventListener('change', () => {
    state.reward = rewardSelect.value;
    addRewardToHistory(state.reward, 'weekly');
    saveState();
    renderRewardDropdowns();
  });

  megaRewardSelect.addEventListener('change', () => {
    state.megaReward = megaRewardSelect.value;
    addRewardToHistory(state.megaReward, 'mega');
    saveState();
    renderRewardDropdowns();
  });
}

// "Who is training today?" picker: the backdrop and Escape both cancel it and keep
// the current child. Only when a child is already active (on boot the picker is
// the only way in, so it can't be dismissed). Returns true if it closed.
function dismissProfilePicker() {
  if (!profileSelectModal || profileSelectModal.classList.contains('hidden') || !activeProfileId) return false;
  profileSelectModal.classList.add('hidden');
  const appContainer = document.querySelector('.app-container');
  if (appContainer) {
    appContainer.style.filter = 'none';
    appContainer.style.pointerEvents = 'auto';
  }
  return true;
}

// Admin › Settings › Look & Feel › "Rewards view" (§10.7). The row only shows
// under Big Buttons; the Standard grid always shows milestones and rewards. The
// dropdown shows a pending choice (it starts next week) with a status line.
const REWARDS_VIEW_NAMES = {
  full: 'Badges, Mega Milestones & Physical Rewards',
  badges: 'Badges & Mega Milestones',
  simple: 'Badges only'
};

function refreshMilestonesSwitch() {
  const row = document.getElementById('admin-milestones-row');
  const select = document.getElementById('admin-rewards-view-select');
  const status = document.getElementById('admin-rewards-view-status');
  if (row) row.classList.toggle('hidden', state.chartStyle !== 'big-buttons');
  const pending = state.pendingRewardsView;
  if (select) select.value = pending !== undefined ? pending : getRewardsView();
  if (status) {
    if (pending !== undefined && state.weekStartDate) {
      const next = new Date(state.weekStartDate + 'T00:00:00');
      next.setDate(next.getDate() + 7);
      const when = next.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
      const child = state.childName || 'Your child';
      status.textContent = `Starts ${when}. ${child} keeps this week's reward until then. Choose "${REWARDS_VIEW_NAMES[getRewardsView()]}" to cancel.`;
      status.classList.remove('hidden');
    } else {
      status.textContent = '';
      status.classList.add('hidden');
    }
  }
}

// Past weeks while rewards are shown (§10.7 R7): a week that ended with rewards
// hidden, or with no reward saved at all, shows one calm line in place of the
// two greyed-out pickers. Returns the line, or '' to show the pickers.
function pastWeekNoRewardsNote(history) {
  if (!history) return '';
  if (history.rewardsView === 'badges') return '🏅 Badges & Mega Milestones week: no rewards';
  if (history.rewardsView === 'simple') return '⭐ Badges-only week: no rewards';
  if (!history.reward && !history.megaReward) return 'No rewards this week';
  return '';
}

// Admin › Tonight's Check-in › 🚀 Start New Week while the wake-up check is pending.
// The parent is already past the PIN, so "Start anyway" asks for no second PIN
// (review H6); otherwise this waits for the check like the header pill does.
function holdAdminStartNewWeek() {
  if (!freshnessCheckInFlight && freshnessFailCount >= START_ANYWAY_AFTER_FAILS) {
    offerStartAnyway({ needsPin: false, onStart: () => openStartNewWeekConfirm({ fromAdmin: true }) });
    return;
  }
  showCloudSyncIndicator('📡 Syncing… try again in a moment.');
  if (!freshnessCheckInFlight) runCloudFreshnessCheck('admin-reset');
}

// Admin › Tonight's Check-in › Start a new week. Same gate as the main-screen button
// (canStartNextWeek on the live week, so Future Edits / test mode still bypass it).
function updateAdminResetWeekButton() {
  const btn = document.getElementById('admin-reset-week-btn');
  const help = document.getElementById('admin-reset-week-help');
  if (!btn) return;
  const can = canStartNextWeek(state, state.weekStartDate);
  btn.disabled = !can;
  if (help) {
    if (can) {
      help.textContent = 'Clears the grid for a fresh week. Levels, badges and Vault stars stay.';
    } else {
      const start = new Date((state.weekStartDate || '2026-08-10') + 'T00:00:00');
      start.setDate(start.getDate() + 7);
      const nextStr = state.pendingWeekStartDate || formatLocalDate(start);
      const nice = new Date(nextStr + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
      help.textContent = `Unlocks on ${nice}, when this week ends.`;
    }
  }
}

function bindWeekResetEvents() {
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      if (resetBtn.disabled || !canStartNextWeek(state, currentViewingWeekStartDate)) {
        return;
      }
      // The header pill opens the same dialog as the automatic new-week prompt
      // (owner 2026-11-01, prd_week_over_start_new_week.md §4.2).
      openStartNewWeekConfirm();
    });
  }
  const adminResetWeekBtn = document.getElementById('admin-reset-week-btn');
  if (adminResetWeekBtn) {
    adminResetWeekBtn.addEventListener('click', () => {
      if (adminResetWeekBtn.disabled || !canStartNextWeek(state, state.weekStartDate)) return;
      requestCloseAdmin(() => {
        if (adminModal) adminModal.classList.add('hidden');
        // Same dialog as the header 🚀 pill (the old plain "Reset Week Grid?" confirm is gone).
        openStartNewWeekConfirm({ fromAdmin: true });
      });
    });
  }
}

/**
 * Parent Exception Mode enter/exit, plus the global Escape key handler
 * that dismisses the showcase modal or leaves exception mode.
 */
function bindExceptionModeEvents() {
  if (exceptionsBtn) {
    // Every Admin close goes through requestCloseAdmin (PRD v2.0 §11.5). When the
    // Activities draft is clean it closes at once, so the nightly path
    // (passcode → Set Exceptions → dock) is unchanged; when dirty the guard asks
    // first. The past-week check runs before, so Admin stays open behind it.
    exceptionsBtn.addEventListener('click', () => {
      if (isViewingPastWeek()) {
        startExceptionMode();
        return;
      }
      requestCloseAdmin(startExceptionMode);
    });
  }
  const awardLastWeekBtn = document.getElementById('admin-award-last-week-btn');
  if (awardLastWeekBtn) {
    awardLastWeekBtn.addEventListener('click', () => {
      const interval = getLastArchivedInterval();
      if (interval) awardPastWeekBadge(interval.startDate);
    });
  }
  const fixLastWeekBtn = document.getElementById('admin-fix-last-week-btn');
  if (fixLastWeekBtn) {
    fixLastWeekBtn.addEventListener('click', () => {
      requestCloseAdmin(() => {
        if (adminModal) adminModal.classList.add('hidden');
        startLastWeekEdit();
      });
    });
  }
  const refundPartnerBtn = document.getElementById('admin-refund-partner-btn');
  if (refundPartnerBtn) {
    refundPartnerBtn.addEventListener('click', () => {
      if (refundPartnerBtn.disabled) return;
      openRefundPartnerConfirm();
    });
  }
  // Opening Admin ends Fix last week (PRD §3.3) so the grid is never left editable behind it.
  if (adminBtn) {
    adminBtn.addEventListener('click', () => {
      if (isLastWeekEditActive()) clearParentGrace({ revertToToday: false });
    });
  }
  if (exceptionsDoneBtn) {
    exceptionsDoneBtn.addEventListener('click', stopExceptionMode);
  }
  // Allow Escape key to cleanly dismiss Showcase Modal or exit Exception Mode
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      // Profile picker, unless a layer opened from it (Add Child, Parent PIN,
      // a confirm or notice) is on top: that layer owns Escape.
      const layerAbove = ['add-profile-modal', 'password-modal', 'confirm-modal', 'family-login-modal']
        .some(id => { const el = document.getElementById(id); return el && !el.classList.contains('hidden'); }) ||
        !!document.querySelector('.notif-modal:not(.hidden):not(.toast)');
      if (!layerAbove && dismissProfilePicker()) {
        e.stopImmediatePropagation();
        return;
      }
      if (partnerShowcaseModal && !partnerShowcaseModal.classList.contains('hidden')) {
        closePartnerShowcaseModal();
        e.stopImmediatePropagation();
        return;
      }
      if (isExceptionMode) {
        stopExceptionMode();
      }
    }
  });
}

/**
 * Previous/next historical week navigation.
 */
function bindWeekNavigationEvents() {
  if (prevWeekBtn) {
    prevWeekBtn.addEventListener('click', () => {
      if (prevWeekBtn.disabled || isExceptionMode || isLastWeekEditActive()) return;
      const intervals = getHistoricalWeekIntervals(state, currentViewingWeekStartDate);
      if (intervals.length === 0) return;
      const currentIndex = intervals.findIndex(i => i.startDate === currentViewingWeekStartDate);
      if (currentIndex > 0) {
        currentViewingWeekStartDate = intervals[currentIndex - 1].startDate;
        stopExceptionMode();
        renderState(true);
      }
    });
  }

  if (nextWeekBtn) {
    nextWeekBtn.addEventListener('click', () => {
      if (nextWeekBtn.disabled || isExceptionMode || isLastWeekEditActive()) return;
      const intervals = getHistoricalWeekIntervals(state, currentViewingWeekStartDate);
      if (intervals.length === 0) return;
      const currentIndex = intervals.findIndex(i => i.startDate === currentViewingWeekStartDate);
      if (currentIndex >= 0 && currentIndex < intervals.length - 1) {
        currentViewingWeekStartDate = intervals[currentIndex + 1].startDate;
        stopExceptionMode();
        renderState(true);
      }
    });
  }
}

/**
 * Change Partner modal open/close.
 */
function bindPartnerModalEvents() {
  if (changePartnerBtn) {
    changePartnerBtn.addEventListener('click', () => {
      renderPartnerSelector();
      partnerModal.classList.remove('hidden');
    });
  }

  if (closeModalBtn) {
    closeModalBtn.addEventListener('click', () => {
      partnerModal.classList.add('hidden');
    });
  }
  // Browsing partners changes nothing until one is picked: backdrop closes.
  bindBackdropDismiss(partnerModal, () => partnerModal.classList.add('hidden'));
}

/**
 * Partner Showcase modal: sprite activation, close buttons, cheer, backdrop.
 */
function bindPartnerShowcaseEvents() {
  // Partner Showcase Modal listeners
  if (pokemonSpriteWrapper) {
    pokemonSpriteWrapper.addEventListener('click', openPartnerShowcaseModal);
    pokemonSpriteWrapper.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openPartnerShowcaseModal();
      }
    });
  } else if (pokemonSprite) {
    pokemonSprite.addEventListener('click', openPartnerShowcaseModal);
  }

  if (closePartnerShowcaseBtn) {
    closePartnerShowcaseBtn.addEventListener('click', closePartnerShowcaseModal);
  }

  if (showcaseOkBtn) {
    showcaseOkBtn.addEventListener('click', closePartnerShowcaseModal);
  }

  if (showcaseSprite) {
    showcaseSprite.addEventListener('click', triggerShowcaseCheer);
  }

  if (partnerShowcaseModal) {
    partnerShowcaseModal.addEventListener('click', (e) => {
      if (isBackdropClick(e, partnerShowcaseModal)) {
        closePartnerShowcaseModal();
      }
    });
  }
}

/**
 * Weekly grid day-header clicks, including the parent approval gate for past
 * days, Back to Today, and the parent grace lock button.
 */
function handleDayColumnSelect(clickedColumn) {
  const col = getColumnState(clickedColumn, state, currentViewingWeekStartDate);
  if (!col) return;

  // In a past week in Simplified mode, allow tapping non-superseded day pills to inspect that day's cards.
  if (isViewingPastWeek() && !isLastWeekEditActive() && state.chartStyle === 'big-buttons' && col.state !== 'SUPERSEDED') {
    viewingHistoricalDayIndex = clickedColumn;
    renderSimplifiedView();
    return;
  }

  // Current week in Big Buttons: a pill tap previews that day (no PIN, nothing
  // saved). Only today still switches straight away (zero friction back).
  if (state.chartStyle === 'big-buttons' && !isViewingPastWeek() && !isExceptionMode && !isLastWeekEditActive()) {
    if (col.state === 'SUPERSEDED') return;
    if (col.state.startsWith('ACTIVE')) {
      clearBigButtonsPreview({ render: true });
      return;
    }
    if (col.state !== 'SELECTABLE_TODAY') {
      // Parent edit window open (owner 2026-12-17): the PIN is already in, so a
      // past day's pill switches to that day unlocked, the same as a ball tap
      // does. A preview here showed faded, lip-less cards until the first tap.
      if (isParentGraceActive() && col.state === 'SELECTABLE_PAST') {
        clearBigButtonsPreview();
        state.activeDay = (state.weekStartDay + clickedColumn) % 7;
        saveState();
        updateActiveColumnUI();
        return;
      }
      setBigButtonsPreview(clickedColumn);
      return;
    }
    clearBigButtonsPreview();
  }

  if (!col.canSelectHeader) return;

  const clickedRealDay = (state.weekStartDay + clickedColumn) % 7;
  
  if (state.activeDay !== clickedRealDay) {
    // Exception Mode edits the whole week at once, so picking a day means nothing
    // there (owner 2026-11-15): headers are inert until Done ✅.
    if (isExceptionMode) return;

    // Parent approval gate for previous days. On success the passcode
    // stands in for the "Switch Day?" confirmation.
    if (requiresParentApproval(col.dateStr)) {
      withParentApproval(col.dateStr, () => {
        state.activeDay = clickedRealDay;
        saveState();
        updateActiveColumnUI();
      });
      return;
    }
    
    const daysOfWeek = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const targetDayName = daysOfWeek[clickedRealDay];
    const todayRealDay = getLocalDate(state?.timezoneOffset).getDay();
    const isCurrentToday = (state.activeDay === todayRealDay);
    const currentActiveDayName = (state.activeDay !== undefined && state.activeDay !== -1) ? daysOfWeek[state.activeDay] : "Today";
    
    if (col.requiresSwitchConfirmation) {
      const switchHeaderHtml = `
        <div class="confirm-detail">
          <div class="schedule-hero-card">
            <div class="schedule-hero-label">📅 SWITCH ACTIVE DAY</div>
            <div class="schedule-hero-main">${targetDayName}</div>
            <div class="schedule-hero-sub">Switch active column highlight to <strong>${targetDayName}</strong>?</div>
          </div>
        </div>
      `;
      showCustomConfirm(
        "Switch Day? 📅",
        switchHeaderHtml,
        () => {
          state.activeDay = clickedRealDay;
          saveState();
          updateActiveColumnUI();
        },
        null,
        `Switch to ${targetDayName}`,
        isCurrentToday ? "Stay on Today" : `Stay on ${currentActiveDayName}`,
        "pixel-btn info",
        "pixel-btn greyed-out"
      );
    } else {
      // Direct switch (e.g. jumping back to today with zero modal)
      state.activeDay = clickedRealDay;
      saveState();
      updateActiveColumnUI();
    }
  }
}

function bindDayHeaderEvents() {
  // Header day clicks
  const headers = document.querySelectorAll('.day-header');
  headers.forEach(th => {
    th.addEventListener('click', () => {
      const clickedColumn = parseInt(th.dataset.day);
      handleDayColumnSelect(clickedColumn);
    });
  });

  const backToTodayBtn = document.getElementById('back-to-today-btn');
  const goBackToToday = () => {
      // A Big Buttons day preview ends here too (owner 2026-11-15).
      clearBigButtonsPreview();
      // Land on today's column, not just today's weekday number: once the week
      // has ended that number points at the same weekday of the ended week.
      const todayCol = getWeekColumnStates(state, currentViewingWeekStartDate)
        .find(c => c.state === 'SELECTABLE_TODAY' || c.state === 'ACTIVE_TODAY');
      if (!todayCol) {
        updateActiveColumnUI();
        return;
      }
      state.activeDay = todayCol.dayOfWeek;
      saveState();
      updateActiveColumnUI();
      // Returning to Today is an explicit exit from past-day editing.
      clearParentGrace({ revertToToday: false });
  };
  if (backToTodayBtn) backToTodayBtn.addEventListener('click', goBackToToday);
  // Big Buttons' copy in the day title row (owner 2026-11-15).
  const simplifiedBackToTodayBtn = document.getElementById('simplified-back-to-today-btn');
  if (simplifiedBackToTodayBtn) simplifiedBackToTodayBtn.addEventListener('click', goBackToToday);

  const parentGraceLockBtn = document.getElementById('parent-grace-lock-btn');
  if (parentGraceLockBtn) {
    parentGraceLockBtn.addEventListener('click', () => {
      // Done ✅ (or Lock Now 🔒): in Fix last week this also settles the week's badge.
      clearParentGrace({ revertToToday: true, settle: true });
    });
  }
}

/**
 * Debug sidebar test shortcuts (milestones, evolution, level up, week jumps).
 */
function bindDebugTestEvents() {
  // Admin Panel modal events are handled inside admin.js

  testMilestoneMinusOneBtn.addEventListener('click', () => {
    setMilestoneMinusOne();
  });

  testMegaMinusOneBtn.addEventListener('click', () => {
    setMegaMilestoneMinusOne();
  });

  testNearEvolveBtn.addEventListener('click', () => {
    setNearEvolution();
  });

  testNearLevelupBtn.addEventListener('click', () => {
    setNearLevelUp();
  });

  testWeek1Btn.addEventListener('click', () => { setWeek(1); });
  testWeek2Btn.addEventListener('click', () => { setWeek(2); });
  testWeek3Btn.addEventListener('click', () => { setWeek(3); });
  testWeek4Btn.addEventListener('click', () => { setWeek(4); });

  if (debugAllowFutureEditsCheckbox) {
    debugAllowFutureEditsCheckbox.addEventListener('change', () => {
      window.__mock_allow_future_edits__ = debugAllowFutureEditsCheckbox.checked;
      rememberFutureEdits(debugAllowFutureEditsCheckbox.checked);
      initEnvBanner();
      renderState(true);
    });
  }

  if (closeDebugSidebarBtn) {
    closeDebugSidebarBtn.addEventListener('click', () => {
      state.debugSidebarEnabled = false;
      saveState();
      renderDebugSidebarVisibility();
    });
  }
}

/**
 * Debug sidebar Star Vault manipulation buttons.
 */
function bindDebugVaultEvents() {
  const addTodayBtn = document.getElementById('debug-vault-add-today');
  if (addTodayBtn) {
    addTodayBtn.addEventListener('click', () => {
      const dates = state.starVault.earnedDates;
      let nextDateStr;
      if (dates.length === 0) {
        nextDateStr = formatLocalDate(getLocalDate(state?.timezoneOffset));
      } else {
        const sorted = [...dates].sort();
        const lastDate = new Date(sorted[sorted.length - 1] + 'T00:00:00');
        lastDate.setDate(lastDate.getDate() + 1);
        nextDateStr = formatLocalDate(lastDate);
      }
      if (!dates.includes(nextDateStr)) {
        dates.push(nextDateStr);
        saveState();
        renderState(false);
      }
    });
  }

  const addYesterdayBtn = document.getElementById('debug-vault-add-yesterday');
  if (addYesterdayBtn) {
    addYesterdayBtn.addEventListener('click', () => {
      const dates = state.starVault.earnedDates;
      let nextDateStr;
      if (dates.length === 0) {
        nextDateStr = formatLocalDate(getLocalDate(state?.timezoneOffset));
      } else {
        const sorted = [...dates].sort();
        const lastDate = new Date(sorted[sorted.length - 1] + 'T00:00:00');
        // Add 2 days to create a 1-day gap, breaking the streak
        lastDate.setDate(lastDate.getDate() + 2);
        nextDateStr = formatLocalDate(lastDate);
      }
      if (!dates.includes(nextDateStr)) {
        dates.push(nextDateStr);
        saveState();
        renderState(false);
      }
    });
  }

  const injectStreakBtn = document.getElementById('debug-vault-inject-streak');
  if (injectStreakBtn) {
    injectStreakBtn.addEventListener('click', () => {
      const dates = state.starVault.earnedDates;
      let baseDate;
      if (dates.length === 0) {
        baseDate = getLocalDate(state?.timezoneOffset);
        baseDate.setDate(baseDate.getDate() - 9); // start 9 days ago
      } else {
        const sorted = [...dates].sort();
        baseDate = new Date(sorted[sorted.length - 1] + 'T00:00:00');
        baseDate.setDate(baseDate.getDate() + 1); // start consecutive sequence
      }
      
      for (let i = 0; i < 10; i++) {
        const nextDate = new Date(baseDate.getTime());
        nextDate.setDate(nextDate.getDate() + i);
        const nextDateStr = formatLocalDate(nextDate);
        if (!dates.includes(nextDateStr)) {
          dates.push(nextDateStr);
        }
      }
      saveState();
      renderState(false);
    });
  }

  const clearVaultBtn = document.getElementById('debug-vault-clear');
  if (clearVaultBtn) {
    clearVaultBtn.addEventListener('click', () => {
      state.starVault.earnedDates = [];
      state.starVault.totalTraded = 0;
      saveState();
      renderState(false);
    });
  }
}

/**
 * Debug sidebar badge collection buttons.
 */
function bindDebugBadgeEvents() {
  // Badge Debug Buttons
  const addBadgeBtn = document.getElementById('debug-badge-add-random');
  if (addBadgeBtn) {
    addBadgeBtn.addEventListener('click', () => {
      const collectedIds = new Set((state.collectedBadges || []).map(b => b.id));
      const availableIds = TIER_1_IDS.concat(TIER_2_IDS).filter(id => !collectedIds.has(id));
      if (availableIds.length > 0) {
        const randomId = availableIds[Math.floor(Math.random() * availableIds.length)];
        const name = getPokemonName(randomId);
        if (!state.collectedBadges) state.collectedBadges = [];
        state.collectedBadges.push({
          id: randomId,
          name: name,
          dateEarned: new Date().toISOString()
        });
        saveState();
        renderState(false);
        const badgesModal = document.getElementById('badges-modal');
        if (badgesModal && !badgesModal.classList.contains('hidden')) {
          renderBadgeCaseGrid();
        }
      } else {
        showCustomNotification(
          "All Badges Collected 🏅",
          "Every curated badge is already in the collection.",
          null, false, null, '', "Got it", "greyed-out"
        );
      }
    });
  }

  const rollBadgeBtn = document.getElementById('debug-badge-roll');
  if (rollBadgeBtn) {
    rollBadgeBtn.addEventListener('click', () => {
      rollNewWeeklyBadge();
      renderState(false);
    });
  }

  const clearBadgesBtn = document.getElementById('debug-badge-clear');
  if (clearBadgesBtn) {
    clearBadgesBtn.addEventListener('click', () => {
      state.collectedBadges = [];
      state.badgePool = TIER_1_IDS.filter(id => id !== state.activeWeeklyBadgeId);
      saveState();
      renderState(false);
      const badgesModal = document.getElementById('badges-modal');
      if (badgesModal && !badgesModal.classList.contains('hidden')) {
        renderBadgeCaseGrid();
      }
    });
  }
}

/**
 * Admin toggle that shows or hides the debug sidebar.
 */
function bindDebugSidebarToggle() {
  if (toggleDebugSidebar) {
    toggleDebugSidebar.addEventListener('change', () => {
      state.debugSidebarEnabled = toggleDebugSidebar.checked;
      saveState();
      renderDebugSidebarVisibility();
    });
  }
}

/**
 * Admin week-start-day change: Case A (future shift, pending schedule) and
 * Case B (immediate shift with archive into weeklyHistory).
 */
function bindWeekStartDayEvents() {
  if (adminWeekStartSelect) {
    adminWeekStartSelect.addEventListener('change', () => {
      const newStartDay = parseInt(adminWeekStartSelect.value);
      const dayNamesFull = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      const newDayName = dayNamesFull[newStartDay];
      const todayStr = formatLocalDate(getLocalDate(state?.timezoneOffset));
      
      const currentStartDay = state.weekStartDay !== undefined ? state.weekStartDay : 0;
      const colIndexForNewDay = (newStartDay - currentStartDay + 7) % 7;
      const targetDateForNewDay = getDateOfColumn(state.weekStartDate, colIndexForNewDay);
      
      const todayDayOfWeek = (state.activeDay !== undefined && state.activeDay !== -1) 
        ? state.activeDay 
        : getLocalDate(state?.timezoneOffset).getDay();
      const colIndexForToday = (todayDayOfWeek - currentStartDay + 7) % 7;
      const isFutureInCycle = colIndexForNewDay > colIndexForToday;
      
      // If user selected current start day
      if (newStartDay === state.weekStartDay) {
        if (state.pendingWeekStartDate) {
          delete state.pendingWeekStartDate;
          delete state.pendingWeekStartDay;
          saveState();
          renderState(true);
          const statusBadge = document.getElementById('admin-week-start-status');
          if (statusBadge) {
            statusBadge.innerHTML = `
              <div class="admin-status-title">✅ Schedule Reverted!</div>
              <div class="admin-status-desc">Restored full ${dayNamesFull[state.weekStartDay]} schedule.</div>
            `;
            statusBadge.classList.remove('hidden');
          }
        }
        return;
      }

      // Case A: Target Day is in the FUTURE of the current cycle (e.g. on Weds choosing Friday)
      if (isFutureInCycle) {
        const dayBeforeIndex = (colIndexForNewDay + 6) % 7;
        const dayBeforeName = dayNamesFull[(newStartDay + 6) % 7];
        
        const confirmHtml = `
          <div class="confirm-detail">
            <div class="schedule-hero-card future">
              <div class="schedule-hero-label">🗓️ UPCOMING SCHEDULE</div>
              <div class="schedule-hero-main">Starts ${newDayName} • <span class="nowrap-text">${targetDateForNewDay}</span></div>
              <div class="schedule-hero-sub">The current chart will end early on <strong>${dayBeforeName}</strong>, and <strong>${newDayName}</strong> through the weekend will start your new chart.</div>
            </div>
            <div class="transition-info-callout">
              <div class="transition-callout-title">ℹ️ Schedule Notice</div>
              <div class="transition-callout-desc">You can modify or revert this schedule anytime in Parent Admin before ${newDayName}.</div>
            </div>
          </div>
        `;
        
        showCustomConfirm(
          `Schedule Change: Starting ${newDayName} 📅`,
          confirmHtml,
          () => {
            state.pendingWeekStartDay = newStartDay;
            state.pendingWeekStartDate = targetDateForNewDay;
            saveState();
            renderState(true);
            
            const statusBadge = document.getElementById('admin-week-start-status');
            if (statusBadge) {
              statusBadge.innerHTML = `
                <div class="admin-status-title">✅ Schedule Updated!</div>
                <div class="admin-status-desc">Current chart ends <strong>${dayBeforeName}</strong>. New <strong>${newDayName}</strong> chart starts <span class="nowrap-text">${targetDateForNewDay}</span>.</div>
              `;
              statusBadge.classList.remove('hidden');
            }
          },
          () => {
            adminWeekStartSelect.value = state.pendingWeekStartDay !== undefined ? state.pendingWeekStartDay : (state.weekStartDay !== undefined ? state.weekStartDay : 0);
          },
          "Apply Change",
          "Cancel",
          "pixel-btn info",
          "pixel-btn greyed-out",
          { surface: 'admin' }
        );
        return;
      }
      
      // Case B: Target Day is in the PAST or TODAY of the current cycle (Immediate Shift & Archive)
      const thisWeekStart = targetDateForNewDay;
      const thisWeekEnd = getDateOfColumn(thisWeekStart, 6);
      const thisWeekRangeDisplay = getFormattedDateRange(thisWeekStart, thisWeekEnd);

      const confirmHtml = `
        <div class="confirm-detail">
          <div class="schedule-hero-card">
            <div class="schedule-hero-label">🗓️ NEW SCHEDULE</div>
            <div class="schedule-hero-main">Starts ${newDayName} • <span class="nowrap-text">${thisWeekRangeDisplay}</span></div>
          </div>
          <div class="transition-warning-callout">
            <div class="transition-callout-title">⚠️ Permanent Schedule Change</div>
            <div class="transition-callout-desc">Applying this change saves your current chart to history. You can still fix its check marks with <strong>✏️ Fix last week</strong>, but the new start day can't be undone.</div>
          </div>
        </div>
      `;

      showCustomConfirm(
        "Change Week Start Day? 📅",
        confirmHtml,
        () => {
          const chosenStartDate = thisWeekStart;
          const oldWeekStartDate = state.weekStartDate;
          const oldStartDay = state.weekStartDay;
          
          delete state.pendingWeekStartDate;
          delete state.pendingWeekStartDay;

          // Archive current week slice into weeklyHistory with Smart Consolidation
          if (oldWeekStartDate && oldWeekStartDate < chosenStartDate) {
            const historyKeys = Object.keys(state.weeklyHistory).sort();
            const recentAnchorKey = historyKeys.reverse().find(k => {
              const kDate = new Date(k + "T00:00:00");
              const oldDate = new Date(oldWeekStartDate + "T00:00:00");
              const diffDays = Math.round((oldDate - kDate) / (1000 * 60 * 60 * 24));
              return diffDays >= 0 && diffDays < 7 && !state.weeklyHistory[k].weeklyClaimed;
            });

            if (recentAnchorKey && recentAnchorKey !== oldWeekStartDate) {
              state.weeklyHistory[recentAnchorKey].xpEarned = calculateWeekXpEarned(recentAnchorKey);
            } else if (!state.weeklyHistory[oldWeekStartDate]) {
              state.weeklyHistory[oldWeekStartDate] = {
                weekStartDay: oldStartDay !== undefined ? oldStartDay : 0,
                reward: state.reward || '',
                megaReward: state.megaReward || '',
                weeklyClaimed: !!state.weeklyClaimed,
                badgeId: state.activeWeeklyBadgeId,
                xpEarned: calculateWeekXpEarned(oldWeekStartDate),
                megaWeeks: state.megaWeeks !== undefined ? state.megaWeeks : 0,
                ...archivedRewardsViewField()
              };
            }

            // A week that was already won counts once: award it if needed, then
            // start the new chart unwon with a fresh badge and the next Mega slot,
            // the same as the scheduled path in resetWeekGrid. An unwon week keeps
            // its badge and slot ("Rolled forward"). prd_mega_milestone_past_weeks.md Phase 2.
            if (state.weeklyClaimed) {
              if (!state.collectedBadges.some(b => b.id === state.activeWeeklyBadgeId)) {
                awardCurrentWeeklyBadge();
              }
              rollNewWeeklyBadge();
              state.megaWeeks = (state.megaWeeks !== undefined ? state.megaWeeks : 0) + 1;
              if (state.megaWeeks >= 4) {
                state.megaWeeks = 0;
                state.megaReward = '';
              }
              state.weeklyClaimed = false;
              state.reward = '';
            }
            // The old week has ended here too, so a pending rewards view starts (§10.7).
            applyPendingRewardsView();
          }
          
          state.weekStartDay = newStartDay;
          state.weekStartDate = chosenStartDate;
          currentViewingWeekStartDate = chosenStartDate;
          saveState();
          renderState(true);

          const statusBadge = document.getElementById('admin-week-start-status');
          if (statusBadge) {
            const formattedRange = getFormattedDateRange(chosenStartDate, getDateOfColumn(chosenStartDate, 6));
            statusBadge.innerHTML = `
              <div class="admin-status-title">✅ Schedule Updated!</div>
              <div class="admin-status-desc">Active chart now starts <strong>${newDayName}</strong> <span class="nowrap-text">(${formattedRange})</span></div>
            `;
            statusBadge.classList.remove('hidden');
          }
        },
        () => {
          adminWeekStartSelect.value = state.weekStartDay !== undefined ? state.weekStartDay : 0;
        },
        "Apply Change",
        "Cancel",
        "pixel-btn info",
        "pixel-btn greyed-out",
        { surface: 'admin' }
      );
    });
  }
}

/**
 * Admin settings: idle timeout, parent grace window, past-day lock, timezone.
 */
function bindAdminSettingsEvents() {
  if (adminIdleTimeoutSelect) {
    adminIdleTimeoutSelect.addEventListener('change', () => {
      state.idleTimeout = parseInt(adminIdleTimeoutSelect.value);
      saveState();
      resetIdleTimer();
    });
  }

  if (adminParentGraceSelect) {
    adminParentGraceSelect.addEventListener('change', () => {
      const mins = parseInt(adminParentGraceSelect.value);
      state.parentGraceMinutes = [1, 2, 5].includes(mins) ? mins : 2;
      saveState();
      // Intentionally does NOT touch parentGraceExpiresAt: a window already in
      // flight keeps the duration it was opened with.
    });
  }

  if (adminLockPastDaysToggle) {
    adminLockPastDaysToggle.addEventListener('change', () => {
      state.lockPastDays = adminLockPastDaysToggle.checked;
      saveState();
      if (!state.lockPastDays) {
        // Policy switched off: drop any live session so the dock does not linger.
        clearParentGrace({ revertToToday: false });
      }
      // Confirmed inline with "Saved ✓" by admin.js (no blocking modal).
    });
  }
  if (adminTimezoneSelect) {
    adminTimezoneSelect.addEventListener('change', () => {
      state.timezoneOffset = adminTimezoneSelect.value;
      saveState();
      renderState(true);
      // Confirmed inline with "Saved ✓" by admin.js (no blocking modal).
    });
  }
}

/**
 * Mobile sticky mini-HUD click-to-top and its IntersectionObserver.
 */
function bindMobileStickyHudEvents() {
  // Mobile Sticky HUD Setup
  const miniHud = document.getElementById('mini-hud');
  const trainerCard = document.querySelector('.trainer-card');
  
  if (miniHud && trainerCard) {
    // Click to scroll up
    miniHud.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    
    // Intersection Observer to toggle visibility
    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) {
          miniHud.classList.add('visible');
        } else {
          miniHud.classList.remove('visible');
        }
      });
    }, {
      root: null,
      threshold: 0,
      rootMargin: '0px'
    });
    
    observer.observe(trainerCard);
  }
}

function flashElement(element) {
  if (!element) return;
  element.classList.remove('flash-attention');
  void element.offsetWidth;
  element.classList.add('flash-attention');
  setTimeout(() => {
    element.classList.remove('flash-attention');
  }, 3100);
}

function calculateWeekXpEarned(weekStartDateStr) {
  let xp = 0;
  const tasks = state.tasks || [];
  DAYS.forEach(dayIndex => {
    const dateStr = getDateOfColumn(weekStartDateStr, dayIndex);
    let completedTasksCount = 0;
    let activeTasksCount = 0;
    
    tasks.forEach(task => {
      // For now assume all tasks are active (Phase 4 will add lifecycle check)
      const isActive = true; 
      if (isActive) {
        activeTasksCount++;
        const key = `${dateStr}-${task.id}`;
        if (state.grid[key]) {
          completedTasksCount++;
          xp += state.excused[key] ? XP_BONUS_TASK : XP_PER_TASK;
        }
      }
    });
    
    if (isDayComplete(dateStr, state) && activeTasksCount > 0) {
      xp += XP_DAILY_BONUS;
    }
  });
  return xp;
}

function carryOverExceptionsSmart(oldWeekStartDate, newWeekStartDate, oldStartDay, newStartDay, carryOverExceptions) {
  const excusedByDayOfWeek = {};
  DAYS.forEach(dayIndex => {
    const oldDateStr = getDateOfColumn(oldWeekStartDate, dayIndex);
    const dayOfWeek = (oldStartDay + dayIndex) % 7;
    (state.tasks || []).forEach(task => {
      const oldKey = `${oldDateStr}-${task.id}`;
      const val = state.excused[oldKey];
      if (val === 'bonus') {
        excusedByDayOfWeek[dayOfWeek] = excusedByDayOfWeek[dayOfWeek] || {};
        excusedByDayOfWeek[dayOfWeek][task.id] = 'bonus';
      } else if (val && carryOverExceptions) {
        excusedByDayOfWeek[dayOfWeek] = excusedByDayOfWeek[dayOfWeek] || {};
        excusedByDayOfWeek[dayOfWeek][task.id] = val;
      }
    });
  });
  
  DAYS.forEach(dayIndex => {
    const newDateStr = getDateOfColumn(newWeekStartDate, dayIndex);
    const dayOfWeek = (newStartDay + dayIndex) % 7;
    if (excusedByDayOfWeek[dayOfWeek]) {
      Object.keys(excusedByDayOfWeek[dayOfWeek]).forEach(taskId => {
        state.excused[`${newDateStr}-${taskId}`] = excusedByDayOfWeek[dayOfWeek][taskId];
      });
    }
  });
}

function resetWeekGrid(carryOverExceptions = false, oldStartDay = state.weekStartDay, newStartDay = state.weekStartDay) {
  let flashWeekly = false;
  let flashMega = false;
  
  const oldWeekStartDate = state.weekStartDate;
  if (state.pendingWeekStartDate) {
    const pendingDate = state.pendingWeekStartDate;
    const pendingDay = state.pendingWeekStartDay !== undefined ? state.pendingWeekStartDay : state.weekStartDay;
    delete state.pendingWeekStartDate;
    delete state.pendingWeekStartDay;

    const wasClaimed = !!state.weeklyClaimed;
    if (wasClaimed) {
      const alreadyAwarded = state.collectedBadges.some(b => b.id === state.activeWeeklyBadgeId);
      if (!alreadyAwarded) {
        awardCurrentWeeklyBadge();
      }
    }
    
    // Archive old shortened week
    state.weeklyHistory[oldWeekStartDate] = {
      weekStartDay: state.weekStartDay !== undefined ? state.weekStartDay : 0,
      reward: state.reward || '',
      megaReward: state.megaReward || '',
      weeklyClaimed: wasClaimed,
      badgeId: state.activeWeeklyBadgeId,
      xpEarned: calculateWeekXpEarned(oldWeekStartDate),
      megaWeeks: state.megaWeeks !== undefined ? state.megaWeeks : 0,
      ...archivedRewardsViewField()
    };
    applyPendingRewardsView();
    
    const oldStartDay = state.weeklyHistory[oldWeekStartDate]?.weekStartDay !== undefined ? state.weeklyHistory[oldWeekStartDate].weekStartDay : (state.weekStartDay || 0);
    const newStartDay = pendingDay !== undefined ? pendingDay : 0;
    carryOverExceptionsSmart(oldWeekStartDate, pendingDate, oldStartDay, newStartDay, carryOverExceptions);

    state.weekStartDay = pendingDay;
    state.weekStartDate = pendingDate;
    currentViewingWeekStartDate = pendingDate;

    if (wasClaimed) {
      rollNewWeeklyBadge();
      state.megaWeeks = (state.megaWeeks !== undefined ? state.megaWeeks : 0) + 1;
      if (state.megaWeeks >= 4) {
        state.megaWeeks = 0;
        state.megaReward = '';
        flashMega = true;
      }
      state.weeklyClaimed = false;
      state.reward = '';
      flashWeekly = true;
    } else {
      // Unearned: carry over badge and weekly reward to new week
      state.weeklyClaimed = false;
    }

    saveState();
    renderState(true);
    return;
  }
  const currentRealWeekStart = formatLocalDate(getWeekStart(getLocalDate(state?.timezoneOffset), state.weekStartDay || 0));
  const isOldWeek = oldWeekStartDate && (currentRealWeekStart > oldWeekStartDate);
  const oldBadgeId = state.activeWeeklyBadgeId;

  if (state.weeklyClaimed) {
    const alreadyAwarded = state.collectedBadges.some(b => b.id === state.activeWeeklyBadgeId);
    if (!alreadyAwarded) {
      awardCurrentWeeklyBadge();
    }
    
    // Archive to weeklyHistory before rolling new badge & advancing date
    state.weeklyHistory[oldWeekStartDate] = {
      weekStartDay: state.weekStartDay,
      reward: state.reward,
      megaReward: state.megaReward,
      weeklyClaimed: true,
      badgeId: oldBadgeId,
      xpEarned: calculateWeekXpEarned(oldWeekStartDate),
      megaWeeks: state.megaWeeks,
      ...archivedRewardsViewField()
    };
    applyPendingRewardsView();

    rollNewWeeklyBadge();
    state.megaWeeks += 1;
    if (state.megaWeeks >= 4) {
      state.megaWeeks = 0;
      state.megaReward = '';
      flashMega = true;
    }

    // Advance weekStartDate by 7 days or to current real week start
    const nextWeekStart = new Date(oldWeekStartDate + 'T00:00:00');
    nextWeekStart.setDate(nextWeekStart.getDate() + 7);
    const nextWeekStartDateStr = formatLocalDate(nextWeekStart);
    const newWeekStartDate = isOldWeek ? currentRealWeekStart : nextWeekStartDateStr;
    state.weekStartDate = newWeekStartDate;

    // Smart rollover for exceptions:
    const oldStartDay = state.weeklyHistory[oldWeekStartDate]?.weekStartDay !== undefined ? state.weeklyHistory[oldWeekStartDate].weekStartDay : (state.weekStartDay || 0);
    const newStartDay = state.weekStartDay !== undefined ? state.weekStartDay : 0;
    carryOverExceptionsSmart(oldWeekStartDate, newWeekStartDate, oldStartDay, newStartDay, carryOverExceptions);

    state.weeklyClaimed = false;
    state.reward = '';
    flashWeekly = true;
  } else if (isOldWeek) {
    // Advancing from a past unearned week to current real week start
    state.weeklyHistory[oldWeekStartDate] = {
      weekStartDay: state.weekStartDay,
      reward: state.reward,
      megaReward: state.megaReward,
      weeklyClaimed: false,
      badgeId: oldBadgeId,
      xpEarned: calculateWeekXpEarned(oldWeekStartDate),
      megaWeeks: state.megaWeeks,
      ...archivedRewardsViewField()
    };
    applyPendingRewardsView();
    
    const newWeekStartDate = currentRealWeekStart;
    state.weekStartDate = newWeekStartDate;

    // Smart rollover for exceptions:
    const oldStartDay = state.weeklyHistory[oldWeekStartDate]?.weekStartDay !== undefined ? state.weeklyHistory[oldWeekStartDate].weekStartDay : (state.weekStartDay || 0);
    const newStartDay = state.weekStartDay !== undefined ? state.weekStartDay : 0;
    carryOverExceptionsSmart(oldWeekStartDate, newWeekStartDate, oldStartDay, newStartDay, carryOverExceptions);

    state.weeklyClaimed = false;
  } else {
    // Manual Reset (same week)
    // Clear only the current week's keys from grid and excused
    DAYS.forEach(dayIndex => {
      const dateStr = getDateOfColumn(oldWeekStartDate, dayIndex);
      state.tasks.forEach(task => {
        const key = `${dateStr}-${task.id}`;
        delete state.grid[key];
        if (!carryOverExceptions) {
          delete state.excused[key];
        }
      });
    });
    
    // Reset weekStartDate to current calendar week start
    state.weekStartDate = formatLocalDate(getWeekStart(getLocalDate(state?.timezoneOffset), state.weekStartDay));
  }
  
  state.activeDay = getLocalDate(state?.timezoneOffset).getDay();
  currentViewingWeekStartDate = state.weekStartDate;
  saveState();
  renderState(true);
  
  if (flashWeekly) {
    flashElement(rewardSelect);
  }
  if (flashMega) {
    flashElement(megaRewardSelect);
  }
}

function syncVaultStarsWithGrid() {
  DAYS.forEach(day => {
    const dateStr = getDateOfColumn(state.weekStartDate, day);
    const allChecked = isDayComplete(dateStr, state);
    checkDayCompleted(dateStr, allChecked);
  });
}

function setMilestoneMinusOne() {
  state.grid = {};
  
  const tasks = state.tasks || [];
  tasks.forEach((task, index) => {
    // Make only the first task short by 1 day (req - 1). Others are set to full requirement.
    const reqDays = getTaskRequiredDays(task.id);
    const fillCount = (index === 0) ? reqDays - 1 : reqDays;
    for (let d = 0; d < fillCount; d++) {
      const dateStr = getDateOfColumn(state.weekStartDate, d);
      state.grid[`${dateStr}-${task.id}`] = true;
    }
  });
  
  state.weeklyClaimed = false;
  
  syncVaultStarsWithGrid();
  saveState();
  renderState(true);
}

function setMegaMilestoneMinusOne() {
  state.megaWeeks = 3;
  state.grid = {};
  
  const tasks = state.tasks || [];
  tasks.forEach((task, index) => {
    // Make only the first task short by 1 day. Others are set to full requirement.
    const reqDays = getTaskRequiredDays(task.id);
    const fillCount = (index === 0) ? reqDays - 1 : reqDays;
    for (let d = 0; d < fillCount; d++) {
      const dateStr = getDateOfColumn(state.weekStartDate, d);
      state.grid[`${dateStr}-${task.id}`] = true;
    }
  });
  
  state.weeklyClaimed = false;
  
  syncVaultStarsWithGrid();
  saveState();
  renderState(true);
}

function setNearEvolution() {
  const instanceId = state.activePartnerInstanceId || '25';
  const stats = state.partnersData[instanceId];
  if (!stats) return;
  const family = stats.familyId || '25';
  const evo = EVOLUTIONS[family];
  
  let targetLevel = 4;
  if (evo && evo.options) {
    targetLevel = (evo.options[0]?.level || 5) - 1;
  } else if (evo && evo.stages) {
    const stageIdx = evo.stages.findIndex(s => String(s.id) === String(stats.stageId));
    if (stageIdx !== -1 && stageIdx < evo.stages.length - 1) {
      targetLevel = evo.stages[stageIdx + 1].level - 1;
    } else if (stageIdx === evo.stages.length - 1) {
      targetLevel = evo.stages[stageIdx].level;
    }
  }
  
  stats.level = targetLevel;
  stats.xp = XP_LEVEL_THRESHOLD - XP_PER_TASK;
  
  saveState();
  renderState(false);
}

function setNearLevelUp() {
  const instanceId = state.activePartnerInstanceId || '25';
  const stats = state.partnersData[instanceId];
  if (!stats) return;
  stats.xp = XP_LEVEL_THRESHOLD - XP_PER_TASK;
  saveState();
  renderState(false);
}

function setWeek(weekNum) {
  state.megaWeeks = weekNum - 1;
  state.weeklyClaimed = false;
  state.grid = {};
  
  if (!state.reward) state.reward = `Week ${weekNum} Reward`;
  if (!state.megaReward) state.megaReward = "Mega Reward";
  
  syncVaultStarsWithGrid();
  saveState();
  renderState(true);
}

// quiet: skip the devolve notice when another notice explains the same untick
// (the "BADGE LOCKED AGAIN" pop-up), so only one modal opens at a time.
function addXp(amount, { quiet = false } = {}) {
  if (amount === 0) return;
  
  const instanceId = state.activePartnerInstanceId || '25';
  const stats = state.partnersData[instanceId];
  if (!stats) return;
  const family = stats.familyId || '25';
  const oldLevel = stats.level;
  let totalXp = stats.xp + amount;
  
  let levelIncreased = false;
  let levelDecreased = false;
  let evolved = false;
  let devolved = false;
  let oldStageId = stats.stageId;
  
  if (totalXp >= XP_LEVEL_THRESHOLD) {
    stats.level += 1;
    totalXp = totalXp - XP_LEVEL_THRESHOLD;
    levelIncreased = true;
  } else if (totalXp < 0) {
    if (stats.level > 1) {
      stats.level -= 1;
      totalXp = XP_LEVEL_THRESHOLD + totalXp;
      levelDecreased = true;
    } else {
      totalXp = 0;
    }
  }
  
  stats.xp = totalXp;
  
  const levelChanged = oldLevel !== stats.level;
  
  if (levelChanged) {
    const evo = EVOLUTIONS[family];
    if (evo) {
      // One resolver for every family: linear lines, branch choices, and forms
      // that keep evolving after the choice (Mega Gardevoir, Ultra Necrozma).
      // Before a choice is made it returns the pre-branch stage, so no change.
      const targetStageId = resolveStageId(family, stats.level, stats.stageId, stats.minStageId);
      if (String(stats.stageId) !== targetStageId) {
        stats.stageId = targetStageId;
        if (stats.level < oldLevel) {
          devolved = true;
        } else {
          evolved = true;
        }
      }
    }
  }

  if (levelIncreased) {
    const evo = EVOLUTIONS[family];
    const preBranchStageId = (evo && evo.stages) ? String(evo.stages[evo.stages.length - 1].id) : String(family);
    if (evo && evo.options && stats.level >= (evo.options[0]?.level || 5) && String(stats.stageId) === preBranchStageId) {
      // Branching evolution choice handles dynamically in renderState
    } else if (evolved) {
      const activePokemon = getStageInfo(family, stats.stageId).currentStage;
      CelebrationEngine.triggerCelebration(true);
      playSound('badge');
      
      // Determine previous stage name for notification
      let prevStageName = 'partner';
      if (evo) {
        const oldStageInfo = getStageInfo(family, oldStageId);
        prevStageName = oldStageInfo.currentStage.name;
      }
      
      showCustomNotification(
        "✨ POKÉMON EVOLVED! ✨",
        `Amazing job! ${state.childName || 'Trainer'}'s ${prevStageName} evolved into ${activePokemon.name}!`,
        `${getArtworkUrl(activePokemon.id)}`,
        false,
        null,
        'evolution-celebration'
      );
    } else {
      triggerLevelUpAnimation();
      showLevelUpModal(stats.level);
      playSound('levelUp');
    }
  } else if (levelDecreased) {
    if (devolved && !quiet) {
      const activePokemon = getStageInfo(family, stats.stageId).currentStage;
      const oldPokemon = getStageInfo(family, oldStageId).currentStage;
      
      // Calm, forward-looking framing: a setback, not a scolding (UX Rule 11).
      showCustomNotification(
        "🔄 TIME TO TRAIN",
        `${state.childName || 'Trainer'}'s ${oldPokemon.name} went back to ${activePokemon.name} for now. Earn more XP to evolve again!`,
        `${getArtworkUrl(activePokemon.id)}`,
        false,
        null,
        '',
        "Let's get it back! 🚀",
        'info'
      );
    }
  }
}

// Does a week meet every goal? Shared by the live weekly win and past-week checks.
// A week where nothing was required and nothing was ticked (all rest, e.g. a
// vacation) never counts (owner 2026-10-21).
function weekMeetsEveryGoal(weekStart, tasks) {
  if (!weekStart || !tasks || tasks.length === 0) return false;
  let totalRequired = 0;
  let anyChecked = false;
  const allMet = tasks.every(task => {
    let checkedDays = 0;
    for (let d = 0; d < 7; d++) {
      const ds = getDateOfColumn(weekStart, d);
      // Only on-plan, non-rest days count toward a goal (State 7, owner 2026-10-22).
      if (countsTowardGoal(task, ds)) checkedDays++;
    }
    const required = getTaskRequiredDays(task.id, weekStart);
    totalRequired += required;
    if (checkedDays > 0) anyChecked = true;
    return checkedDays >= required;
  });
  return allMet && (totalRequired > 0 || anyChecked);
}

function checkWeeklySuccess() {
  return weekMeetsEveryGoal(state.weekStartDate, state.tasks || []);
}

// An unchecked pokeball can drop the week back below its goals after the badge
// was awarded. Retract the claim, the badge and the claimed-reward log entries
// so the week can't be archived as earned on the next reset.
function revokeWeeklySuccess(changedTaskId = null) {
  const weekStartMs = new Date(state.weekStartDate + 'T00:00:00').getTime();
  const badgeId = state.activeWeeklyBadgeId;
  state.weeklyClaimed = false;
  revokeCurrentWeeklyBadge(state.weekStartDate);
  if (Array.isArray(state.claimedRewardsHistory)) {
    const weekNumber = state.megaWeeks + 1;
    const megaToo = state.megaWeeks === 3;
    state.claimedRewardsHistory = state.claimedRewardsHistory.filter(entry => {
      const thisWeek = new Date(entry.date).getTime() >= weekStartMs;
      if (!thisWeek) return true;
      if (entry.type === 'weekly' && entry.weekNumber === weekNumber) return false;
      if (megaToo && entry.type === 'mega') return false;
      return true;
    });
  }
  saveState();
  renderProgress();
  showBadgeLockedAgainNotice(badgeId, changedTaskId);
}

// Calm, forward-looking notice (UX Rule 11): name the activity that is now short
// and show the badge greyed out so a pre-reader still gets the message.
// Activities still short of their goal this week, with how many checks each needs.
function getShortTasksThisWeek() {
  return (state.tasks || []).filter(task => isTaskActiveInWeek(task, state.weekStartDate)).map(task => {
    let checked = 0;
    for (let d = 0; d < 7; d++) {
      const ds = getDateOfColumn(state.weekStartDate, d);
      if (countsTowardGoal(task, ds)) checked++;
    }
    return { task, needed: getTaskRequiredDays(task.id) - checked };
  }).filter(x => x.needed > 0);
}

function showBadgeLockedAgainNotice(badgeId, changedTaskId) {
  const short = getShortTasksThisWeek();
  const pick = short.find(x => x.task.id === changedTaskId) || short[0];
  const badgeName = getPokemonName(badgeId);
  const lead = pick ? `${pick.task.name} still needs ${pick.needed} more check${pick.needed === 1 ? '' : 's'} this week. ` : '';
  showCustomNotification(
    "🔒 BADGE LOCKED AGAIN",
    `${lead}Finish all your goals to win the ${badgeName} Badge and your reward!`,
    `${getArtworkUrl(badgeId)}`,
    false,
    null,
    'badge-locked-again',
    "I'll win it back! 💪",
    'info'
  );
}

/* ============================================================
   New week is due (owner 2026-10-20 / 2026-12-07)
   A week is "due" once today is on/after the next week's start
   (or a pending start-day shift). Until 2026-12-07 this also
   opened "Start New Training Week?" by itself at profile load,
   every 60 s and on wake. Owner removed that automatic pop-up:
   the kids tapped Let's Go! before reading it, archiving an
   unfinished week that a parent then had to fix. A new week now
   starts only from a deliberate tap on the 🚀 Start New Week
   pill or Admin › Tonight's Check-in. maybePromptNewWeek() is
   kept as a no-op so the test seam and old call sites stay
   honest about that decision.
   ============================================================ */
function isNewWeekDue() {
  if (!state || !state.weekStartDate) return false;
  const todayStr = formatLocalDate(getLocalDate(state?.timezoneOffset));
  if (state.pendingWeekStartDate) return todayStr >= state.pendingWeekStartDate;
  const next = new Date(state.weekStartDate + 'T00:00:00');
  next.setDate(next.getDate() + 7);
  return todayStr >= formatLocalDate(next);
}

// Never opens a dialog any more (see the note above). Always false.
function maybePromptNewWeek() {
  return false;
}

// "Start New Training Week?" dialog: opened by the header 🚀 Start New Week
// pill (and a pill tap that was held for the wake-up check), and by Admin ›
// Tonight's Check-in › 🚀 Start New Week ({ fromAdmin: true }).
function openStartNewWeekConfirm({ fromAdmin = false } = {}) {
  const hold = fromAdmin ? holdAdminStartNewWeek : holdForCloudFreshness;
  // The 🚀 pill waits for the wake-up check like the automatic prompt does.
  if (isCloudFreshnessCheckPending) {
    hold();
    return false;
  }
  // A dialog left open across a sleep may predate another device's Start New
  // Week; the tap below only proceeds if this is still the same week.
  const openedForWeek = state.weekStartDate;
  const openedForProfile = activeProfileId;
  const claimed = !!state.weeklyClaimed;
  // Milestones hidden (§10): the Mega cycle still counts, but the child never sees it.
  const hideMega = milestonesHidden();
  const isMega = claimed && state.megaWeeks === 3 && !hideMega;
  const nextWeekNum = claimed ? (isMega ? 1 : state.megaWeeks + 2) : state.megaWeeks + 1;
  const label = isMega ? '👑 MEGA MILESTONE' : (claimed ? '🎉 NEW WEEK CYCLE' : '📅 NEW WEEK');
  const main = isMega
    ? 'Begin New Mega Cycle'
    : (claimed ? (hideMega ? 'Start a New Week' : `Start Week ${nextWeekNum}`) : 'A new week has started!');
  const sub = isMega
    ? 'Loop back to Week 1 and start working towards your NEXT Mega Milestone!'
    : (claimed
      ? (hideMega
        ? 'Last week is saved with its badge. Start a fresh grid of training.'
        : `Last week is saved with its badge. Start a fresh grid for Week ${nextWeekNum} of training.`)
      : (rewardsHidden()
        ? 'Missed a check last week? Tap Not Yet and finish it first. Your badge carries over to the new week.'
        : 'Missed a check last week? Tap Not Yet and finish it first. Your badge and reward carry over to the new week.'));
  showCustomConfirm(
    isMega ? "Start New Mega Cycle? 👑" : "Start New Training Week? 📅",
    `<div class="confirm-detail"><div class="schedule-hero-card ${isMega ? 'future' : ''}"><div class="schedule-hero-label">${label}</div><div class="schedule-hero-main">${main}</div><div class="schedule-hero-sub">${sub}</div></div></div>`,
    (carryOver) => {
      if (isCloudFreshnessCheckPending) {
        hold();
        return;
      }
      if (activeProfileId !== openedForProfile || state.weekStartDate !== openedForWeek) {
        showCustomNotification(
          "Week Already Started 🚀",
          "This new week was already started on another device. Nothing was changed.",
          null, false, null, '', "Got it", "pixel-btn info"
        );
        return;
      }
      resetWeekGrid(carryOver);
    },
    null,
    "Let's Go! 🚀",
    "Not Yet",
    "pixel-btn info",
    "pixel-btn",
    { showCheckbox: true, checkboxLabel: "Carry over exceptions", checkboxDefaultChecked: true }
  );
  return true;
}

// Overnight rollover (prd_week_over_start_new_week.md §4.6). A tablet left open
// keeps the day that was selected when the week ended (e.g. Saturday), so the
// first check after the week ends clears it: no day is highlighted until the
// child or parent picks one. Once per child + week per session, so a day picked
// afterwards (scenario 2) is never cleared. Writes only when something changes.
let weekOverActiveDayClearedFor = null;

function clearActiveDayIfWeekOver() {
  // This saves the whole state, so never from a possibly old copy.
  if (isCloudFreshnessCheckPending) return false;
  if (!isNewWeekDue()) return false;
  const key = `${activeProfileId || ''}:${state.weekStartDate}`;
  if (weekOverActiveDayClearedFor === key) return false;
  if (document.querySelector('.modal:not(.hidden)') || isExceptionMode || isLastWeekEditActive()) return false;
  weekOverActiveDayClearedFor = key;
  if (state.activeDay === -1) return false;
  state.activeDay = -1;
  saveState();
  renderState(false);
  return true;
}

if (!location.search.includes('runTests=true') && !location.search.includes('runMigrationTest=true')) {
  setInterval(() => {
    if (!activeProfileId) return;
    // Still held after an unreachable check: ask again.
    if (isCloudFreshnessCheckPending && !freshnessCheckInFlight) runCloudFreshnessCheck('retry');
    clearActiveDayIfWeekOver();
  }, 60 * 1000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') {
      if (documentHiddenAt === null) documentHiddenAt = Date.now();
      return;
    }
    const hiddenMs = documentHiddenAt === null ? 0 : Date.now() - documentHiddenAt;
    documentHiddenAt = null;
    handleVisibleAfterHidden(hiddenMs);
  });
  window.addEventListener('online', () => {
    if (activeProfileId) runCloudFreshnessCheck('online');
  });
}

// A tablet that wakes up shows the active day again, never a stale preview.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') clearBigButtonsPreview({ render: true });
});

// A reward is stored by its option value (built-in options use a short key such
// as "Dessert Outing"); show parents and kids the label they picked from the list.
// Reward names in the pop-up boxes (owner 2026-11-29: copy broke badly, e.g.
// "Neon/Glow-in-the-" / "Dark Laces!"). Hyphenated words never split, and a
// slash is a clean place to wrap. Applied only to display, never to saved values.
// "🎨 Craft Master: Get a Special Art/Drawing Project!" shows the name on one line
// and the description below it (UX Rule 10), instead of breaking mid-name.
function rewardBoxLabel(label) {
  const soften = t => t
    .replace(/[^\s/<>]+-[^\s/<>]+/g, w => `<span class="no-break">${w}</span>`)
    .replace(/\/(?![^<]*>)/g, '/<wbr>');
  const text = String(label || '');
  const cut = text.indexOf(': ');
  if (cut === -1) return soften(text);
  // The space keeps textContent (copy, screen readers, tests) reading as one phrase.
  return `<span class="reward-box-title">${soften(text.slice(0, cut + 1))}</span> ` +
    `<span class="reward-box-detail">${soften(text.slice(cut + 2))}</span>`;
}

function getRewardLabel(value, options) {
  if (!value) return '';
  const match = (options || []).find(opt => opt && opt.value === value);
  return match && match.text ? match.text : value;
}

// Rewards view (§10.7). An archived week records the view it ended in when
// rewards were hidden, so past weeks never show a blank picker for it (R7).
function archivedRewardsViewField() {
  return rewardsHidden() ? { rewardsView: getRewardsView() } : {};
}

// A rewards view chosen with "Start next week" starts when the week is archived
// (every archive path calls this after writing the history entry). A reward
// carried over from an unwon week is dropped when rewards become hidden (R6).
function applyPendingRewardsView() {
  if (state.pendingRewardsView === undefined) return;
  const next = state.pendingRewardsView;
  delete state.pendingRewardsView;
  setRewardsView(next);
  if (rewardsHidden()) {
    state.reward = '';
    state.megaReward = '';
  }
}

// Called after a pokeball tick, when Exception Mode ends (Done ✅), and after
// saving Activities. Any of them can award or take back the week's badge
// (owner 2026-10-21); saving Activities asks the parent first.
function checkAndTriggerWeeklySuccess(changedTaskId = null) {
  const weeklySuccess = checkWeeklySuccess();
  
  if (!weeklySuccess && state.weeklyClaimed) {
    revokeWeeklySuccess(changedTaskId);
    return;
  }
  
  if (weeklySuccess && !state.weeklyClaimed) {
    state.weeklyClaimed = true;
    awardCurrentWeeklyBadge();
    
    const instanceId = state.activePartnerInstanceId || '25';
    const stats = state.partnersData[instanceId];
    const family = stats ? stats.familyId : '25';
    const activePokemon = getStageInfo(family, stats.stageId).currentStage;
    
    if (!state.claimedRewardsHistory) state.claimedRewardsHistory = [];
    // Rewards hidden (§10 D2, §10.7 R3): no reward at all, so record no claims.
    // Badges & milestones still shows Week N and the Mega celebration.
    const hideRewards = rewardsHidden();
    const hideMega = milestonesHidden();
    
    if (!hideRewards) state.claimedRewardsHistory.unshift({
      date: new Date().toISOString(),
      reward: state.reward || 'A cool reward',
      type: 'weekly',
      weekNumber: state.megaWeeks + 1,
      partner: activePokemon.name,
      level: stats.level
    });
    
    if (state.megaWeeks === 3 && !hideRewards) {
      state.claimedRewardsHistory.unshift({
        date: new Date().toISOString(),
        reward: state.megaReward || 'A special reward',
        type: 'mega',
        weekNumber: 4,
        partner: activePokemon.name,
        level: stats.level
      });
    }
    
    saveState();
    renderProgress();
    
    const weekDisplayNum = state.megaWeeks + 1;
    const isMegaWeek = weekDisplayNum === 4 && !hideMega;
    
    CelebrationEngine.triggerCelebration(isMegaWeek);
    playSound(isMegaWeek ? 'megaSuccess' : 'badge');
    
    let successMessage = hideMega
      ? `<p class="notif-desc">${state.childName || 'Trainer'} has completed all training goals <strong>this week</strong>!</p>`
      : `<p class="notif-desc">${state.childName || 'Trainer'} has completed all training goals for <strong>Week ${weekDisplayNum}</strong>!</p>`;
    if (!hideRewards) {
    successMessage += `<div class="notif-rewards-container">`;
    if (isMegaWeek) {
      successMessage += `<div class="reward-box mega"><div class="reward-box-header">🏆 MEGA REWARD 🏆</div><div class="reward-box-name">${rewardBoxLabel(getRewardLabel(state.megaReward, state.megaRewardOptions) || 'Mega Reward')}</div></div>`;
    }
    successMessage += `<div class="reward-box"><div class="reward-box-header">🎁 WEEKLY REWARD 🎁</div><div class="reward-box-name">${rewardBoxLabel(getRewardLabel(state.reward, state.weeklyRewardOptions) || 'Weekly Reward')}</div></div>`;
    successMessage += `</div>`;
    }
    
    showCustomNotification(
      isMegaWeek ? "👑 MEGA MILESTONE COMPLETED! 👑" : "🎉 WEEKLY SUCCESS! 🎉",
      successMessage,
      isMegaWeek 
        ? null 
        : `${getArtworkUrl(state.activeWeeklyBadgeId)}`,
      isMegaWeek
      // No "Start New Training Week?" here: a child could tap Let's Go and freeze
      // the week early. The 🚀 Start New Week pill offers it once the next week begins.
    );
  }
}

// The four Mega Milestone slots (badge id + colour theme). Single source for the
// main-screen Mega card and the Mega Milestone pop-up, so the two always match.
function getMegaSlotBadges() {
  return [0, 1, 2, 3].map(index => {
    const isUnlocked = index < state.megaWeeks || (index === state.megaWeeks && state.weeklyClaimed);
    let id = null;
    let name = '';
    if (isUnlocked) {
      if (index < state.megaWeeks) {
        const isCurrentCollected = state.weeklyClaimed &&
          state.collectedBadges.length > 0 &&
          state.collectedBadges[state.collectedBadges.length - 1].id === state.activeWeeklyBadgeId;
        const historyIndex = state.collectedBadges.length - (isCurrentCollected ? 1 : 0) - state.megaWeeks + index;
        const badge = state.collectedBadges[historyIndex];
        id = badge ? badge.id : null;
        name = badge ? badge.name : '';
      } else {
        id = state.activeWeeklyBadgeId;
        name = getPokemonName(id);
      }
    }
    return { index, isUnlocked, id, name, themeClass: `badge-theme-${index + 1}` };
  });
}

// The Mega Milestone card for any week. The current week is live
// (getMegaSlotBadges). A past week shows the card as it stood when that week
// finished, rebuilt from weeklyHistory: each entry's `megaWeeks` is that week's
// slot index (archived before the increment), so its slot is filled if it was
// won and the earlier slots come from the cycle's earlier won weeks.
// See docs/prd_mega_milestone_past_weeks.md §4.
// Returns { count, slots, isLive }; count is null when the slot index is unknown.
function getMegaSlotsForWeek(weekStart) {
  const isPast = !!(state.weekStartDate && weekStart && weekStart < state.weekStartDate);
  if (!isPast) {
    return {
      count: state.weeklyClaimed ? Math.min(4, state.megaWeeks + 1) : state.megaWeeks,
      slots: getMegaSlotBadges(),
      isLive: true
    };
  }

  // Rule 1: slot index per history entry; entries without a valid megaWeeks
  // inherit from the previous entry ((m + 1) % 4 after a win, m otherwise).
  const history = state.weeklyHistory || {};
  const keys = Object.keys(history).filter(k => k <= weekStart).sort();
  const resolved = [];
  let carry = null;
  keys.forEach(k => {
    const entry = history[k] || {};
    const m = entry.megaWeeks;
    const slot = (Number.isInteger(m) && m >= 0 && m <= 3) ? m : carry;
    const won = !!entry.weeklyClaimed;
    resolved.push({ key: k, slot, won, badgeId: entry.badgeId || null });
    carry = slot === null ? null : (won ? (slot + 1) % 4 : slot);
  });

  const locked = index => ({ index, isUnlocked: false, id: null, name: '', themeClass: `badge-theme-${index + 1}` });
  const filled = (index, id) => ({ index, isUnlocked: true, id: id || null, name: id ? getPokemonName(id) : '', themeClass: `badge-theme-${index + 1}` });

  const current = resolved.length && resolved[resolved.length - 1].key === weekStart ? resolved[resolved.length - 1] : null;
  if (!current || current.slot === null) {
    // Rule 5: unknown slot index → all slots locked, counter hidden.
    return { count: null, slots: [0, 1, 2, 3].map(locked), isLive: false };
  }

  const s = current.slot;
  const slots = [0, 1, 2, 3].map(locked);
  // Rule 2: earlier slots from the cycle's earlier won weeks, newest first.
  for (let i = 0; i < s; i++) slots[i] = filled(i, null); // "?" unless found below
  let expected = s - 1;
  for (let j = resolved.length - 2; j >= 0 && expected >= 0; j--) {
    const prev = resolved[j];
    if (!prev.won) continue;
    if (prev.slot !== expected) break; // previous cycle
    slots[expected] = filled(expected, prev.badgeId);
    expected--;
  }
  // Rule 3: this week's own slot.
  if (current.won) slots[s] = filled(s, current.badgeId);

  return { count: current.won ? s + 1 : s, slots, isLive: false };
}

function renderProgress() {
  const tasks = (state.tasks || []).filter(task => isTaskActiveInWeek(task, currentViewingWeekStartDate));
  
  const isPastWeek = state.weekStartDate && (currentViewingWeekStartDate < state.weekStartDate);
  
  let isClaimed = state.weeklyClaimed;
  let badgeId = state.activeWeeklyBadgeId;
  
  if (isPastWeek) {
    const history = state.weeklyHistory[currentViewingWeekStartDate] || {};
    isClaimed = history.weeklyClaimed || false;
    badgeId = history.badgeId || null;

    // Fallback: cross-reference collectedBadges by earned date for legacy weeks
    if (!badgeId && state.collectedBadges && state.collectedBadges.length > 0) {
      const wStart = new Date(currentViewingWeekStartDate + 'T00:00:00').getTime();
      const wEnd = wStart + 7 * 24 * 60 * 60 * 1000;
      const match = state.collectedBadges.find(b => {
        const t = new Date(b.dateEarned).getTime();
        return t >= wStart && t < wEnd;
      });
      if (match) {
        badgeId = match.id;
        isClaimed = true;
      }
    }
  }

  const taskTotals = {};
  tasks.forEach(t => { taskTotals[t.id] = 0; });
  
  tasks.forEach(task => {
    DAYS.forEach(day => {
      const dateStr = getDateOfColumn(currentViewingWeekStartDate, day);
      if (countsTowardGoal(task, dateStr)) {
        taskTotals[task.id]++;
      }
    });

    const totalCell = domCache.taskTotals[task.id];
    if (totalCell) {
      const required = getTaskRequiredDays(task.id, currentViewingWeekStartDate);
      totalCell.textContent = `${taskTotals[task.id]} / ${required}`;
      
      if (taskTotals[task.id] >= required) {
        totalCell.classList.add('completed');
      } else {
        totalCell.classList.remove('completed');
      }
    }
  });

  const intervals = getHistoricalWeekIntervals(state, currentViewingWeekStartDate);
  const currentInterval = intervals.find(i => i.startDate === currentViewingWeekStartDate) || null;

  const todayStr = formatLocalDate(getLocalDate(state?.timezoneOffset));
  DAYS.forEach(day => {
    const dateStr = getDateOfColumn(currentViewingWeekStartDate, day);
    const isSuperseded = !!(currentInterval && currentInterval.supersededDates && currentInterval.supersededDates.includes(dateStr));
    const isComplete = isDayComplete(dateStr, state);
    const counts = getDayTaskCounts(dateStr, state);
    const isFutureOrToday = dateStr >= todayStr;
    const totalCell = domCache.dayTotals[day];
    if (totalCell) {
      totalCell.classList.remove('superseded-total', 'future-total');
      if (isSuperseded) {
        totalCell.innerHTML = '<div class="badge-indicator locked" title="These days moved to your new chart! 🚀">➖</div>';
        totalCell.classList.add('superseded-total');
        totalCell.classList.add('locked');
        totalCell.classList.remove('unlocked');
      } else if (isComplete) {
        const isSuperTrainer = counts.bonusCompleted > 0;
        totalCell.innerHTML = `
          <div class="badge-indicator unlocked ${isSuperTrainer ? 'super-trainer' : ''}" title="${counts.displayString}">${EARNED_STAR_HTML}</div>
        `;
        totalCell.title = counts.displayString;
        totalCell.classList.add('unlocked');
        totalCell.classList.remove('locked');
      } else if (isFutureOrToday) {
        totalCell.innerHTML = `
          <div class="badge-indicator locked future-star" title="${counts.displayString}">${GHOST_STAR_HTML}</div>
        `;
        totalCell.title = counts.displayString;
        totalCell.classList.add('future-total');
        totalCell.classList.add('locked');
        totalCell.classList.remove('unlocked');
      } else if (counts.isRestDay) {
        totalCell.innerHTML = REST_DAY_HTML;
        totalCell.title = counts.displayString;
        totalCell.classList.add('locked');
        totalCell.classList.remove('unlocked');
      } else {
        totalCell.innerHTML = `
          <div class="badge-indicator locked" title="${counts.displayString}">❌</div>
        `;
        totalCell.title = counts.displayString;
        totalCell.classList.add('locked');
        totalCell.classList.remove('unlocked');
      }
    }
  });

  for (let i = 1; i <= 4; i++) {
    weeklyBadgeSlot.classList.remove(`badge-theme-${i}`);
  }

  if (isPastWeek) {
    rewardSelectContainer.classList.remove('earned');
    const historyForTheme = state.weeklyHistory[currentViewingWeekStartDate];
    if (!isClaimed && archivedWeekMeetsEveryGoal(currentViewingWeekStartDate)) {
      // Not won at the time, but every goal is met now (e.g. via Fix last week):
      // a badge-style star on the week's colour instead of "The Pokémon Fled!"
      // (owner 2026-10-21). Its badge can still be given (PRD §9).
      weeklyBadgeSlot.innerHTML = `<div class="goal-completed-star" role="img" aria-label="Goal completed">${EARNED_STAR_HTML}</div>`;
      badgeStatusEl.textContent = '✅ Goal completed retroactively!';
      // Parents: say up front that it doesn't fill a Mega Milestone slot (owner 2026-10-22).
      badgeStatusEl.title = canAwardPastWeekBadge(currentViewingWeekStartDate)
        ? "Every goal was met after the week ended. It doesn't count toward the Mega Milestone until its badge is given: Fix last week › Done ✅, or Admin › Tonight's Check-in."
        : "Every goal was met after the week ended. No badge was awarded, and it doesn't count toward the Mega Milestone.";
      weeklyBadgeSlot.title = badgeStatusEl.title;
      weeklyBadgeSlot.classList.remove('locked');
      weeklyBadgeSlot.classList.add('unlocked');
      const goalThemeIndex = (historyForTheme && historyForTheme.megaWeeks !== undefined) ? historyForTheme.megaWeeks + 1 : (state.megaWeeks + 1);
      weeklyBadgeSlot.classList.add(`badge-theme-${Math.min(4, Math.max(1, goalThemeIndex))}`);
    } else if (isClaimed && badgeId) {
      const badgeName = getPokemonName(badgeId);
      weeklyBadgeSlot.innerHTML = `<img src="${getArtworkUrl(badgeId)}" alt="${badgeName}" class="mega-slot-img">`;
      badgeStatusEl.textContent = `🏆 ${badgeName} Badge Earned!`;
      weeklyBadgeSlot.classList.remove('locked');
      weeklyBadgeSlot.classList.add('unlocked');
      const historyEntry = state.weeklyHistory[currentViewingWeekStartDate];
      const themeIndex = (historyEntry && historyEntry.megaWeeks !== undefined) ? 
        historyEntry.megaWeeks + 1 : 
        (state.megaWeeks + 1);
      weeklyBadgeSlot.classList.add(`badge-theme-${themeIndex}`);
    } else if (badgeId) {
      const badgeName = getPokemonName(badgeId);
      if (currentInterval && currentInterval.isPartial) {
        weeklyBadgeSlot.innerHTML = `<img src="${getArtworkUrl(badgeId)}" alt="${badgeName}" class="mega-slot-img silhouette">`;
        badgeStatusEl.textContent = "➡️ Rolled Forward to New Chart!";
        weeklyBadgeSlot.classList.remove('unlocked');
        weeklyBadgeSlot.classList.add('locked');
      } else {
        weeklyBadgeSlot.innerHTML = `<img src="${getArtworkUrl(badgeId)}" alt="${badgeName}" class="mega-slot-img silhouette">`;
        badgeStatusEl.textContent = "🏃 The Pokémon Fled! (Goal Not Reached)";
        weeklyBadgeSlot.classList.remove('unlocked');
        weeklyBadgeSlot.classList.add('locked');
      }
    } else {
      weeklyBadgeSlot.innerHTML = `<img src="https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/poke-ball.png" alt="Archived" class="mega-slot-img locked">`;
      badgeStatusEl.textContent = "📅 Archived Training Week";
      weeklyBadgeSlot.classList.remove('unlocked');
      weeklyBadgeSlot.classList.add('locked');
    }
  } else {
    if (isClaimed) {
      const badgeName = getPokemonName(badgeId);
      if (badgeId) {
        weeklyBadgeSlot.innerHTML = `<img src="${getArtworkUrl(badgeId)}" alt="${badgeName}" class="mega-slot-img">`;
        badgeStatusEl.textContent = `${badgeName} Badge Earned!`;
      }
      weeklyBadgeSlot.classList.remove('locked');
      weeklyBadgeSlot.classList.add('unlocked');
      weeklyBadgeSlot.classList.add(`badge-theme-${state.megaWeeks + 1}`);
      rewardSelectContainer.classList.add('earned');
    } else {
      const badgeName = getPokemonName(badgeId);
      if (badgeId) {
        weeklyBadgeSlot.innerHTML = `<img src="${getArtworkUrl(badgeId)}" alt="Who's that Pokémon?" class="mega-slot-img silhouette">`;
      } else {
        weeklyBadgeSlot.innerHTML = `<div class="badge-placeholder">?</div>`;
      }
      weeklyBadgeSlot.classList.remove('unlocked');
      weeklyBadgeSlot.classList.add('locked');
      rewardSelectContainer.classList.remove('earned');

      // Dynamic requirements summary
      if (tasks.length === 0) {
        badgeStatusEl.textContent = "No activities configured. Add some in Admin Panel!";
        badgeStatusEl.title = "";
      } else {
        const groups = {};
        tasks.forEach(t => {
          const days = getTaskRequiredDays(t.id);
          if (!groups[days]) groups[days] = [];
          groups[days].push(t.name);
        });
        const summaryParts = Object.keys(groups)
          .map(Number)
          .sort((a, b) => b - a)
          .map(days => {
            const names = groups[days].join(', ');
            return `${names}: ${days} day${days > 1 ? 's' : ''}`;
          });
        badgeStatusEl.textContent = "Clear all goals to unlock!";
        badgeStatusEl.title = summaryParts.join('. ') + '.';
      }
    }
  }

  const megaView = getMegaSlotsForWeek(currentViewingWeekStartDate);
  const megaCounterLabel = megaWeeksCountEl ? megaWeeksCountEl.closest('.mega-counter-label') : null;
  if (megaView.count === null) {
    megaWeeksCountEl.textContent = '';
    if (megaCounterLabel) megaCounterLabel.classList.add('hidden');
  } else {
    megaWeeksCountEl.textContent = `${megaView.count}`;
    if (megaCounterLabel) megaCounterLabel.classList.remove('hidden');
  }
  megaView.slots.forEach(({ index, isUnlocked, id: bId, name: bName, themeClass }) => {
    const slot = megaSlots[index];
    if (!slot) return;
    for (let i = 1; i <= 4; i++) slot.classList.remove(`badge-theme-${i}`);
    
    if (isUnlocked) {
      if (bId) {
        const pop = megaView.isLive && index === state.megaWeeks && state.weeklyClaimed;
        slot.innerHTML = `<img src="${getArtworkUrl(bId)}" alt="${bName}" class="mega-slot-img ${pop ? 'animate-pop' : ''}">`;
      } else {
        slot.innerHTML = `<div class="badge-placeholder">?</div>`;
      }
      slot.classList.add('unlocked');
      slot.classList.add(themeClass);
    } else {
      slot.innerHTML = `<img src="https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/poke-ball.png" alt="Locked" class="mega-slot-img locked">`;
      slot.classList.remove('unlocked');
    }
  });

  renderSimplifiedView();
}

function triggerLevelUpAnimation() {
  const container = document.querySelector('.pokemon-display');
  if (!container) return;
  
  container.classList.remove('animate-level-up');
  void container.offsetWidth;
  container.classList.add('animate-level-up');
  
  setTimeout(() => {
    container.classList.remove('animate-level-up');
  }, 1000);
}

function showEeveeEvolutionDialog() {
  const instanceId = state.activePartnerInstanceId || '133';
  const stats = state.partnersData[instanceId];
  const family = stats ? (stats.familyId || '133') : '133';
  showBranchEvolutionDialog(family, instanceId);
}

function showBranchEvolutionDialog(familyId, instanceId) {
  if (!eeveeModal) return;
  const grid = eeveeModal.querySelector('.eevee-options-grid');
  if (!grid) return;
  grid.innerHTML = '';
  
  const evo = EVOLUTIONS[familyId];
  if (!evo || !evo.options) return;
  
  // Name the partner as it is now (Charizard, Raichu), not the family's first
  // Pokémon (Charmander, Pichu): those lines branch after linear stages.
  const branchStats = state.partnersData[instanceId || state.activePartnerInstanceId];
  const familyName = branchStats ? getStageInfo(familyId, branchStats.stageId).currentStage.name : getPokemonName(familyId);
  const titleEl = eeveeModal.querySelector('h2');
  if (titleEl) {
    titleEl.textContent = `Evolve ${familyName}! ✨`;
  }
  const subtitleEl = eeveeModal.querySelector('.eevee-subtitle');
  if (subtitleEl) {
    subtitleEl.textContent = `Choose your ${familyName}'s evolution form:`;
  }
  
  evo.options.forEach(opt => {
    const optDiv = document.createElement('div');
    const type = POKEMON_TYPES[opt.id] || 'Normal';
    optDiv.className = `eevee-option type-${type.toLowerCase()}`;
    optDiv.innerHTML = `
      <img src="${getArtworkUrl(opt.id)}" alt="${opt.name}">
      <span class="eevee-option-name">${opt.name}</span>
    `;
    
    optDiv.addEventListener('click', () => {
      selectBranchEvolution(familyId, instanceId, String(opt.id), opt.name);
    });
    
    grid.appendChild(optDiv);
  });
  
  eeveeModal.classList.remove('hidden');
}

function selectEeveeEvolution(evolvedId, evolvedName) {
  const instanceId = state.activePartnerInstanceId || '133';
  const stats = state.partnersData[instanceId];
  const family = stats ? (stats.familyId || '133') : '133';
  selectBranchEvolution(family, instanceId, evolvedId, evolvedName);
}

function selectBranchEvolution(familyId, instanceId, evolvedId, evolvedName) {
  if (eeveeModal) {
    eeveeModal.classList.add('hidden');
  }
  
  const targetInstanceId = instanceId || state.activePartnerInstanceId;
  const stats = state.partnersData[targetInstanceId];
  const familyName = stats ? getStageInfo(familyId, stats.stageId).currentStage.name : getPokemonName(familyId);
  if (stats) {
    // A partner already past a later stage of the chosen form (e.g. a Lv 12
    // Ralts picking Gardevoir) lands on that stage (Mega Gardevoir).
    stats.stageId = resolveStageId(familyId, stats.level, String(evolvedId), stats.minStageId);
    if (stats.stageId !== String(evolvedId)) {
      evolvedId = stats.stageId;
      evolvedName = getStageInfo(familyId, stats.stageId).currentStage.name;
    }
  }
  
  saveState();
  renderState(false);
  
  CelebrationEngine.triggerCelebration(true);
  playSound('badge');
  showCustomNotification(
    `✨ ${familyName.toUpperCase()} EVOLVED! ✨`,
    `Congratulations! ${state.childName || 'Trainer'}'s ${familyName} evolved into ${evolvedName}!`,
    `${getArtworkUrl(evolvedId)}`,
    false,
    null,
    'evolution-celebration'
  );
}

// Test Mode setup
if (location.search.includes('runTests=true') || location.search.includes('runMigrationTest=true') || location.search.includes('exposeState=true')) {
  Object.defineProperty(window, '__app_state__', {
    get: () => state,
    configurable: true
  });
  window.__test_helpers__ = {
    spawnBackgroundSparkles, pickSparkleSpot, canSparkle,
    resetState: () => {
      resetStateToDefault();
      currentViewingWeekStartDate = null;
      gridRebuildCount = 0;
      document.querySelectorAll('.notif-modal').forEach(el => el.remove());
      const confirmModal = document.getElementById('confirm-modal');
      if (confirmModal) confirmModal.classList.add('hidden');
      renderState(true);
    },
    renderState: (rebuildGrid) => renderState(rebuildGrid),
    addXp: (amount, opts) => addXp(amount, opts),
    setViewingWeekStartDate: (dateStr) => { currentViewingWeekStartDate = dateStr; },
  getBigButtonsPreviewCol: () => bigButtonsPreviewCol,
  clearBigButtonsPreview,
    ADMIN_PASSWORD: ADMIN_PASSWORD,
    // Current schema version (last migration); tests compare against this, never a literal.
    LATEST_SCHEMA_VERSION: LATEST_SCHEMA_VERSION,
    runMigrations: (st) => runMigrations(st),
    buildWipedChildState: (st) => buildWipedChildState(st),
    getDefaultStateTemplate: () => getDefaultStateTemplate(),
    resetWeekGrid: (carryOver) => resetWeekGrid(carryOver),
    checkAndTriggerWeeklySuccess: () => checkAndTriggerWeeklySuccess(),
    maybePromptNewWeek: () => maybePromptNewWeek(),
    clearActiveDayIfWeekOver: () => clearActiveDayIfWeekOver(),
    resetWeekOverRolloverKey: () => { weekOverActiveDayClearedFor = null; },
    isWeekAwaitingReset: () => isWeekAwaitingReset(),
  isNewWeekDue: () => isNewWeekDue(),
    isFutureEditsRemembered: () => isFutureEditsRemembered(),
    isLocalTestSite: () => !!useEmulator,
    archivedWeekMeetsEveryGoal: (weekStart) => archivedWeekMeetsEveryGoal(weekStart),
    resetNewWeekPrompt: () => {}, // no automatic prompt since 2026-12-07; kept for older tests
    // Retroactive last-week badge (TC150).
    canAwardPastWeekBadge: (w) => canAwardPastWeekBadge(w),
    awardPastWeekBadge: (w) => awardPastWeekBadge(w),
    revokePastWeekBadge: (w) => revokePastWeekBadge(w),
    refreshFixLastWeekButton: () => refreshFixLastWeekButton(),
    getLastArchivedInterval: () => getLastArchivedInterval(),
    showLastWeekCompleteNotice: (history) => showLastWeekCompleteNotice(history),
    // Revision-checked saves (TC149).
    setSaveIfUnchangedMock: (fn) => {
      saveProfileStateIfUnchangedFn = fn || ((profileId, localState, expectedUpdatedAt) => saveProfileStateIfUnchanged(profileId, localState, expectedUpdatedAt));
    },
    runCloudSave: (profileId) => runCloudSave(profileId),
    setCloudBaseState: (base) => { cloudBaseState = base ? JSON.parse(JSON.stringify(base)) : null; },
    getCloudBaseState: () => cloudBaseState,
    isCloudSavePending: () => isCloudSavePending,
    resetCloudSave: () => {
      clearTimeout(cloudSaveRetryTimer);
      cloudSaveRetryTimer = null;
      cloudSaveInFlight = false;
      cloudSaveQueued = false;
      cloudSaveRetryDelayMs = 10 * 1000;
      cloudBaseState = null;
      lastKnownCloudUpdatedAt = null;
    },
    // Connection banner (TC148).
    setOfflineMock: (value) => {
      isOfflineFn = (value === null || value === undefined) ? (() => navigator.onLine === false) : (() => !!value);
      updateConnectionBanner();
    },
    setCloudSavePendingMock: (pending, sinceMsAgo = 0) => {
      if (pending && sinceMsAgo) cloudSavePendingSince = Date.now() - sinceMsAgo;
      setCloudSavePending(!!pending);
    },
    setConnectionTimingMock: (timing) => {
      CONNECTION_STUCK_MS = (timing && timing.stuckMs) || 15 * 1000;
      CONNECTION_SAVED_MS = (timing && timing.savedMs) || 4000;
      CONNECTION_HIDE_TOUCH_GRACE_MS = (timing && timing.touchGraceMs) || 1500;
    },
    getConnectionBannerState: () => connectionBannerState,
    showSyncNote: (dropped) => showSyncNote(dropped),
    noteScreenTouch: () => { lastPointerDownAt = Date.now(); },
    shouldWarnBeforeLeaving: () => shouldWarnBeforeLeaving(),
    resetConnectionBanner: () => {
      clearTimeout(connectionStuckTimer);
      clearTimeout(connectionSavedTimer);
      connectionStuckTimer = null;
      connectionSavedTimer = null;
      isCloudSavePending = false;
      cloudSavePendingSince = null;
      connectionProblemShown = false;
      lastPointerDownAt = 0;
      isOfflineFn = () => navigator.onLine === false;
      renderConnectionBanner(null);
    },
    // Wake-up freshness check (TC147).
    setFetchProfileFromServerMock: (fn) => {
      fetchProfileFromServerFn = fn || ((profileId) => Promise.resolve(null));
    },
    setFreshnessTimeoutMock: (ms) => { FRESHNESS_TIMEOUT_MS = ms || 8000; },
    runCloudFreshnessCheck: (reason) => runCloudFreshnessCheck(reason),
    handleVisibleAfterHidden: (ms) => handleVisibleAfterHidden(ms),
    isCloudFreshnessCheckPending: () => isCloudFreshnessCheckPending,
    getLastKnownCloudUpdatedAt: () => lastKnownCloudUpdatedAt,
    setLastKnownCloudUpdatedAt: (v) => { lastKnownCloudUpdatedAt = v; },
    openStartNewWeekConfirm: () => openStartNewWeekConfirm(),
    resetCloudFreshness: () => {
      isCloudFreshnessCheckPending = false;
      freshnessWaitingForSave = false;
      freshnessFailCount = 0;
      freshnessCheckInFlight = false;
      startWeekRequestedDuringSync = false;
      hideCloudSyncIndicator();
    },
    renderBadgeCaseGrid: () => renderBadgeCaseGrid(),
    loadState: () => loadState(),
    saveState: () => saveState(),
    renderVault: () => renderVault(),
    syncVaultStarsWithGrid: () => syncVaultStarsWithGrid(),
    openGuide: () => openGuide(),
    renderGuide: () => renderGuide(),
    openPokemonShop: () => openPokemonShop(),
    // Simulates the repeated init that a Firestore snapshot storm triggers,
    // used to prove listeners are not stacking (see Test Case 86).
    reinitShop: () => initShop({ renderAppState: (rebuild) => renderState(rebuild) }),
    resetShopSession: () => resetShopSession(),
    setProfilesList: (list) => { profilesList = list; },
    getProfilesList: () => profilesList,
    renderAdminProfilesList: () => renderAdminProfilesList(),
    setCreateChildProfileMock: (fn) => { createChildProfileFn = fn || createChildProfile; },
    setDeleteChildProfileMock: (fn) => { deleteChildProfileFn = fn || deleteChildProfile; },
    setSaveProfileRewardsMock: (fn) => { saveProfileRewardsToCloudFn = fn || saveProfileRewardsToCloud; },
    setExportCloudDataMock: (fn) => { exportCloudDataFn = fn; },
    setImportCloudDataMock: (fn) => { importCloudDataFn = fn; },
    // Bypasses #admin-restore-dialog: fn() returns the pasted code (or null = cancel).
    setReadBackupCodeMock: (fn) => setReadBackupCodeMock(fn),
    setCloudRestoreSlowMsMock: (ms) => setCloudRestoreSlowMsMock(ms),
    setHoldDurationMock: (ms) => setHoldDurationMock(ms),
    setWipeDataMock: (fn) => { wipeCloudDataFn = fn || wipeActiveChildProgress; },
    setReloadMock: (fn) => { reloadFn = fn || (() => location.reload()); },
    setActiveProfileId: (id) => { activeProfileId = id; },
    getActiveProfileId: () => activeProfileId,
    triggerProfilesUpdate: (profiles, familyMeta) => handleProfilesUpdate(profiles, familyMeta),
    // Parent PIN source of truth (doc-level users/{uid}.adminPassword); null = none.
    setFamilyPasscode: (value) => setFamilyPasscode(value),
    getParentPasscode: () => getParentPasscode(),
    // Family sign-in: pass { email, sendReset, changePassword, reauth, signOut,
    // deleteAccount, clearLocal } or null to restore.
    setFamilyAuthMock: (mock) => {
      if (!mock) {
        sendFamilyPasswordResetFn = (email) => sendFamilyPasswordReset(email);
        changeFamilyPasswordFn = (currentPassword, newPassword) => changeFamilyPassword(currentPassword, newPassword);
        getFamilyEmailFn = () => getFamilyEmail();
        reauthenticateFamilyFn = (password) => reauthenticateFamily(password);
        logoutFamilyFn = () => logoutFamily();
        deleteFamilyAccountFn = (password) => deleteFamilyAccount(password);
        clearLocalDataFn = () => localStorage.clear();
        familyDeletionInProgress = false;
        return;
      }
      if (mock.signOut) logoutFamilyFn = mock.signOut;
      if (mock.deleteAccount) deleteFamilyAccountFn = mock.deleteAccount;
      if (mock.clearLocal) clearLocalDataFn = mock.clearLocal;
      if (mock.sendReset) sendFamilyPasswordResetFn = mock.sendReset;
      if (mock.changePassword) changeFamilyPasswordFn = mock.changePassword;
      if (mock.reauth) reauthenticateFamilyFn = mock.reauth;
      if ('email' in mock) getFamilyEmailFn = () => mock.email;
    },
    // Parent PIN backfill (§7 Phase 1): fn(value) -> Promise<boolean wrote>, or null to restore.
    setEnsureFamilyPasscodeMock: (fn) => {
      ensureFamilyPasscodeFn = fn || ((value) => location.search.includes('runTests=true')
        ? Promise.resolve(false)
        : ensureFamilyPasscodeInCloud(value));
    },
    resolveLegacyFamilyPasscode: (profiles) => resolveLegacyFamilyPasscode(profiles),
    // §7 Phase 2: the PIN save writes only the doc field.
    setSaveAdminPasswordMock: (fn) => { saveAdminPasswordFn = fn || ((newPassword) => saveAdminPasswordToCloud(newPassword)); },
    // Holiday Mode (docs/prd_holiday_mode.md, TC153).
    setSaveFamilyHolidayMock: (fn) => { saveFamilyHolidayFn = fn || defaultSaveFamilyHoliday; },
    setFamilyHoliday: (raw) => setFamilyHoliday(raw),
    normalizeHoliday: (raw) => normalizeHoliday(raw),
    buildHolidayToggle: (raw, on, today, pack) => buildHolidayToggle(raw, on, today, pack),
    getHolidaySoundSet: (theme) => getHolidaySoundSet(theme),
    getActiveHoliday: () => getActiveHoliday(),
    buildFamilyPasscodeUpdate: (pin) => buildFamilyPasscodeUpdate(pin),
    normalizeFamilyBackup: (parsed) => normalizeFamilyBackup(parsed),
    selectProfile: (id) => selectProfile(id),
    isParentGraceActive: () => isParentGraceActive(),
    requiresParentApproval: (dateStr) => requiresParentApproval(dateStr),
    clearParentGrace: (opts) => clearParentGrace(opts || { revertToToday: false }),
    settleLastWeekBadge: (w) => settleLastWeekBadge(w),
    expireParentGrace: () => {
      // Force the window to lapse so the interval tick performs the real
      // expiry path (auto-relock + revert to Today) without a 2s wait.
      parentGraceExpiresAt = Date.now() - 1;
    },
    renderRewardDropdowns: () => renderRewardDropdowns(),
    canStartNextWeek: (state, viewingDateStr, forceCheck) => canStartNextWeek(state, viewingDateStr, forceCheck),
    isTaskActiveInWeek: (task, weekStartStr) => isTaskActiveInWeek(task, weekStartStr),
    hasTaskActivityInWeek: (task, weekStartStr) => hasTaskActivityInWeek(task, weekStartStr),
    isDayComplete: (dateStr, state) => isDayComplete(dateStr, state),
    getDayTaskCounts: (dateStr, state) => getDayTaskCounts(dateStr, state),
    isRestDay: (dateStr, state) => isRestDay(dateStr, state),
    getStarsFromDates: (dates, isBridgeDay) => getStarsFromDates(dates, isBridgeDay),
    setZeroRequiredRuleStartMock: (dateStr) => setZeroRequiredRuleStartMock(dateStr),
    XP_BONUS_TASK: XP_BONUS_TASK,
    openPartnerShowcaseModal: () => openPartnerShowcaseModal(),
    closePartnerShowcaseModal: () => closePartnerShowcaseModal(),
    renderPartnerShowcaseContent: () => renderPartnerShowcaseContent(),
    triggerShowcaseCheer: () => triggerShowcaseCheer()
  };
  
  if (location.search.includes('runTests=true')) {
    const script = document.createElement('script');
    script.type = 'module';
    script.src = 'tests.js?v=' + Date.now();
    document.body.appendChild(script);
  } else if (location.search.includes('runMigrationTest=true')) {
    const script = document.createElement('script');
    script.type = 'module';
    script.src = 'migration_test.js?v=' + Date.now();
    document.body.appendChild(script);
  }
}

if ('serviceWorker' in navigator && !location.search.includes('headless=true')) {
  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!refreshing) {
      refreshing = true;
      console.log('Service Worker controller changed. Reloading page to apply latest version...');
      window.location.reload();
    }
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./service-worker.js')
      .then(reg => {
        console.log('Service Worker registered successfully.', reg.scope);
        
        // Auto reload on updates once the new worker has activated and claimed clients
        reg.addEventListener('updatefound', () => {
          const newWorker = reg.installing;
          newWorker.addEventListener('statechange', () => {
            if (newWorker.state === 'activated' && navigator.serviceWorker.controller) {
              if (!refreshing) {
                refreshing = true;
                console.log('New app version detected. Reloading to apply update...');
                window.location.reload();
              }
            }
          });
        });
      })
      .catch(err => console.log('Service Worker registration failed:', err));
  });
}

function debounceWithFlush(func, wait) {
  let timeout;
  let latestArgs;
  
  const debounced = function(...args) {
    latestArgs = args;
    clearTimeout(timeout);
    timeout = setTimeout(() => {
      timeout = null;
      func(...latestArgs);
    }, wait);
  };
  
  debounced.flush = function() {
    if (timeout) {
      clearTimeout(timeout);
      timeout = null;
      func(...latestArgs);
    }
  };
  
  return debounced;
}

function initInactivityDetector() {
  resetIdleTimer();
  
  const events = ['touchstart', 'click', 'mousemove', 'keypress'];
  events.forEach(evt => {
    document.addEventListener(evt, resetIdleTimer, { passive: true });
  });
}

function resetIdleTimer() {
  if (document.body.classList.contains('idle-mode')) {
    document.body.classList.remove('idle-mode');
    console.log("System active: Left idle mode.");
  }
  
  clearTimeout(idleTimer);
  
  const timeoutMs = getIdleTimeoutMs();
  if (timeoutMs > 0) {
    idleTimer = setTimeout(goIdle, timeoutMs);
  }
}

function goIdle() {
  document.body.classList.add('idle-mode');
  console.log("System idle: Entered idle mode (animations paused).");
}

/* --- Mobile UX Upgrades Helpers --- */

let activeXpFloats = [];

function spawnXpFloat(element, text) {
  if (!element) return;
  const rect = element.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top;
  createXpFloatAtCoords(x, y, text);
}

function createXpFloatAtCoords(x, y, text) {
  // Cap at 8 active elements
  if (activeXpFloats.length >= 8) {
    const oldest = activeXpFloats.shift();
    if (oldest && oldest.parentNode) {
      oldest.parentNode.removeChild(oldest);
    }
  }

  const floatDiv = document.createElement('div');
  floatDiv.className = 'xp-float';
  if (text.includes('Super Trainer')) {
    floatDiv.classList.add('super-trainer');
  } else if (text.includes('20 XP')) {
    floatDiv.classList.add('daily-bonus');
  }
  floatDiv.textContent = text;
  
  // Apply gentle randomized horizontal jitter (-10px to 10px) so rapid clicks don't perfectly overlap
  const offsetX = (Math.random() - 0.5) * 20;
  
  // Clamp horizontal position so floating text never clips outside viewport on edge columns or mobile
  const halfWidth = 110;
  const minX = Math.min(halfWidth, window.innerWidth / 2);
  const maxX = Math.max(minX, window.innerWidth - halfWidth);
  const clampedX = Math.max(minX, Math.min(maxX, x + offsetX));
  
  floatDiv.style.left = `${clampedX}px`;
  floatDiv.style.top = `${y}px`;
  
  document.body.appendChild(floatDiv);
  activeXpFloats.push(floatDiv);
  
  floatDiv.addEventListener('animationend', () => {
    if (floatDiv.parentNode) {
      floatDiv.parentNode.removeChild(floatDiv);
    }
    activeXpFloats = activeXpFloats.filter(item => item !== floatDiv);
  });
}

function showLevelUpModal(newLevel) {
  const modal = document.getElementById('level-up-modal');
  const levelNumSpan = document.getElementById('level-up-num');
  const spriteImg = document.getElementById('level-up-sprite');
  const okBtn = document.getElementById('level-up-ok-btn');
  
  if (!modal || !levelNumSpan || !spriteImg || !okBtn) return;
  
  const instanceId = state.activePartnerInstanceId || '25';
  const stats = state.partnersData[instanceId];
  if (!stats) return;
  
  const activePokemon = getStageInfo(stats.familyId, stats.stageId || stats.familyId).currentStage;
  
  levelNumSpan.textContent = newLevel;
  spriteImg.src = `${getArtworkUrl(activePokemon.id)}`;
  
  const messageEl = document.getElementById('level-up-message');
  if (messageEl) {
    messageEl.textContent = `${activePokemon.name} leveled up!`;
  }
  
  // Reset button state (Stage 1 Lockout)
  okBtn.classList.add('disabled');
  okBtn.disabled = true;
  
  // Show modal
  modal.classList.remove('hidden');
  
  // Trigger confetti
  if (window.CelebrationEngine && window.CelebrationEngine.triggerCelebration) {
    window.CelebrationEngine.triggerCelebration(false);
  }
  
  const spawnTime = Date.now();
  
  // Stage 2 (600ms): Enable button
  const enableTimeout = setTimeout(() => {
    okBtn.classList.remove('disabled');
    okBtn.disabled = false;
  }, 600);
  
  const handleOkClick = () => {
    cleanup();
  };
  
  const handleBackdropClick = (e) => {
    if (isBackdropClick(e, modal)) {
      const elapsed = Date.now() - spawnTime;
      if (elapsed >= 1500) { // Stage 3 (1500ms): Enable backdrop click
        cleanup();
      }
    }
  };
  
  const cleanup = () => {
    clearTimeout(enableTimeout);
    modal.classList.add('hidden');
    okBtn.removeEventListener('click', handleOkClick);
    modal.removeEventListener('click', handleBackdropClick);
  };
  
  okBtn.addEventListener('click', handleOkClick);
  modal.addEventListener('click', handleBackdropClick);
}
