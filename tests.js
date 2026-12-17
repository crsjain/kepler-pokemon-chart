import { getStarsFromDates } from './vault.js';
import * as StateModule from './state.js';
import { saveState, rollNewWeeklyBadge, getDefaultStateTemplate, DAYS, getTaskRequiredDays, runStateDiagnostics } from './state.js';
import { getSunday, formatLocalDate, getDateOfColumn, getWeekStart, getLocalDate, getHistoricalWeekIntervals, getFormattedDateRange, getWeekColumnStates, getColumnState } from './date_utils.js';
import { runMigrations } from './migrations.js';
import { POKEMON_TYPES, LEGENDARY_POKEMON_IDS, getPokemonName, POKEMON_MAP, EVOLUTIONS, EVOLVED_POKEMON_IDS, getPokemonCost } from './pokemon_data.js';
import { getLastPurchasedPartner, getPartnerTotalXp, grantXpToPartner, previewXpGrant, refundLastPurchase, getOwnedPokemonCount } from './shop.js';

function getGridKey(dayIndex, taskId) {
  return `${getDateOfColumn(window.__app_state__.weekStartDate, dayIndex)}-${taskId}`;
}

console.log("🚀 Starting Kepler Chart Regression Tests...");

// Passing asserts are counted, not logged, in headless runs: ~2,400 "✅ Passed"
// lines per run used to flood the harness output (and every agent's context).
// Add &verbose=true to the URL (or `node run_headless_tests.js --verbose`) to log
// them again. Browser runs (?runTests=true without headless) always log them.
const __params = new URLSearchParams(location.search);
const __LOG_PASSES = !__params.has('headless') || __params.get('verbose') === 'true';
let __assertCount = 0;

function assert(condition, message) {
  if (!condition) {
    console.error("❌ Assert Failed: " + message);
    throw new Error(message);
  } else {
    __assertCount++;
    if (__LOG_PASSES) console.log("✅ Passed: " + message);
  }
}

/**
 * Test selection: &only=128 or &only=120-125,128 runs just those test cases
 * (e.g. `node run_headless_tests.js 128`). Each numbered test case is wrapped
 * in `if (__shouldRun('N')) { ... }`; the setup prefix (Test Cases 1–10, which
 * have no numbered marker) and TC11/TC12 always run, because later tests rely
 * on the profile, rewards and modal references they set up.
 *
 * The wrappers are not re-indented, to keep git blame intact. A flat test case
 * therefore ends with a lone `}` at the same indent as its body.
 *
 * A filtered run is a fast iteration aid, not the gate: a test can still lean
 * on app state left behind by an earlier test, so always finish with the full
 * suite before reporting done. New test cases must follow the same pattern:
 * a bare block opened with `if (__shouldRun('N')) {`, and no top-level
 * `const`/`let` that a later test reads.
 */
const __onlyFilter = (() => {
  const raw = __params.get('only');
  if (!raw) return null;
  return raw.split(',').map(s => s.trim()).filter(Boolean).map(part => {
    const [a, b] = part.split('-').map(n => parseInt(n, 10));
    return [a, Number.isNaN(b) || b === undefined ? a : b];
  });
})();
const __ranTests = new Set();

function __shouldRun(id) {
  const n = parseInt(id, 10);
  const run = !__onlyFilter || __onlyFilter.some(([lo, hi]) => n >= lo && n <= hi);
  if (run) __ranTests.add(id);
  return run;
}

// Delete a child is pick-then-act (prd_parent_pin_and_family_signin.md §8 F4):
// choose the child in Admin › Data's select, then the one Delete child button.
function pickChildToDelete(profileId) {
  const select = document.getElementById('admin-delete-child-select');
  select.value = profileId;
  select.dispatchEvent(new Event('change', { bubbles: true }));
  return document.getElementById('admin-delete-child-btn');
}

// Computed flex alignment keywords differ between Chrome builds: Chrome 158 on the
// cloudtop serializes `justify-content: flex-start` as `flow-start` (CP96). Compare
// computed start alignment through this helper, never against one literal.
function isFlexStart(value) {
  return ['flex-start', 'flow-start', 'start'].includes(value);
}

function sleep(ms, force = false) {
  const isHeadless = location.search.includes('headless=true');
  const scale = (isHeadless && !force) ? 0.1 : 1.0;
  return new Promise(resolve => setTimeout(resolve, ms * scale));
}

/**
 * Polls a condition in REAL time (never scaled) and resolves as soon as it is
 * satisfied. Use this instead of a forced sleep whenever the app completes work
 * on its own unscaled timers (e.g. the shop unlock animation chain), so the
 * suite pays only for the time actually needed rather than a worst-case pad.
 * Resolves (rather than throwing) on timeout so the following assert produces
 * the meaningful failure message.
 */
function waitFor(conditionFn, timeoutMs = 3000, intervalMs = 25) {
  return new Promise(resolve => {
    const startedAt = Date.now();
    const tick = () => {
      let satisfied = false;
      try {
        satisfied = !!conditionFn();
      } catch (e) {
        satisfied = false; // Element not rendered yet; keep polling.
      }
      if (satisfied || Date.now() - startedAt >= timeoutMs) {
        resolve(satisfied);
        return;
      }
      setTimeout(tick, intervalMs);
    };
    tick();
  });
}

async function runSuite() {
  const originalConfirm = window.confirm;
  const originalAlert = window.alert;
  const originalPrompt = window.prompt;
  let mocksActive = false;

  function restoreMocks() {
    window.confirm = originalConfirm;
    window.alert = originalAlert;
    window.prompt = originalPrompt;
    if (window.__test_helpers__ && window.__test_helpers__.setReadBackupCodeMock) {
      window.__test_helpers__.setReadBackupCodeMock(null);
    }
    mocksActive = false;
  }

  try {
    // 1. Reset state to clean V9 default
    if (window.__test_helpers__ && window.__test_helpers__.resetState) {
      window.__test_helpers__.resetState();
    } else {
      throw new Error("Test helpers not available");
    }

    // {hold:0} test override (PRD v2.0 §11.6 #5): Delete child / Reset progress
    // confirm on click everywhere except TC102, which drives the real hold.
    if (window.__test_helpers__.setHoldDurationMock) {
      window.__test_helpers__.setHoldDurationMock(0);
    }

    let state = window.__app_state__;
    console.log("DEBUG: state before assert:", JSON.stringify(state));
    assert(state.version === window.__test_helpers__.LATEST_SCHEMA_VERSION, "State version should be the latest schema (actual: " + state.version + ")");
    assert(state.weeklyClaimed === false, "Weekly claimed should be false");
    assert(window.__grid_rebuild_count__ === 1, `Grid should have been built exactly once on reset (actual: ${window.__grid_rebuild_count__})`);

      // Verify initial UI state
      const xpText = document.getElementById('current-xp').textContent;
      assert(xpText === '0', "Initial XP should be 0");

      // Verify Version Indicator
      const versionLabel = document.getElementById('app-version-label');
      assert(versionLabel !== null, "App version indicator should exist");
      assert(versionLabel.textContent.includes('v1.8.0'), "App version label should display v1.8.0");
      
      // Select rewards (needed to check boxes)
      const rewardSelect = document.getElementById('reward-select');
      rewardSelect.value = "Bonus Tablet Time";
      rewardSelect.dispatchEvent(new Event('change'));
      
      const megaRewardSelect = document.getElementById('mega-reward-select');
      megaRewardSelect.value = "Booster Pack";
      megaRewardSelect.dispatchEvent(new Event('change'));

      assert(state.reward === "Bonus Tablet Time", "Weekly reward should be set in state");
      assert(state.megaReward === "Booster Pack", "Mega reward should be set in state");
      assert(window.__grid_rebuild_count__ === 1, "Grid should NOT have rebuilt after selecting rewards");

      // 2. Test Checkbox Toggle (Partial Update Test)
      state.activeDay = 0;
      window.__test_helpers__.renderState(false);
      const firstCheckbox = document.querySelector('input[data-day="0"][data-task="piano"]');
      assert(firstCheckbox !== null, "Piano checkbox should exist");
      assert(firstCheckbox.checked === false, "Checkbox should be unchecked initially");

      // Click it (Check)
      firstCheckbox.click();
      await sleep(100);

      assert(state.grid[getGridKey(0, 'piano')] === true, "State should record checked task");
      assert(document.getElementById('current-xp').textContent === '5', "XP should increase to 5");
      assert(window.__grid_rebuild_count__ === 1, "Grid should NOT have rebuilt after checking a box");

      // Click it again (Uncheck)
      firstCheckbox.click();
      await sleep(100);
      assert(state.grid[getGridKey(0, 'piano')] === false, "State should record unchecked task");
      assert(document.getElementById('current-xp').textContent === '0', "XP should decrease back to 0");
      assert(window.__grid_rebuild_count__ === 1, "Grid should NOT have rebuilt after unchecking a box");

      // 3. Test Eevee Evolution Flow
      console.log("Testing Eevee Evolution Dialog...");
      
      // Programmatically switch to Eevee
      state.activePartnerInstanceId = '133';
      // Set Eevee's level near milestone (Level 4, 95 XP)
      state.partnersData['133'].level = 4;
      state.partnersData['133'].xp = 95;
      state.partnersData['133'].stageId = '133';
      
      // Trigger render (does not rebuild grid because rebuildGrid=false)
      state.activeDay = 3;
      window.__test_helpers__.renderState(false);
      assert(document.getElementById('partner-name').textContent === 'Eevee', "Active partner should be Eevee");
      assert(window.__grid_rebuild_count__ === 1, "Switching partner should not rebuild the grid");

      // Ensure Day 3 Piano is unchecked
      const eeveeCb = document.querySelector('input[data-day="3"][data-task="piano"]');
      if (eeveeCb.checked) {
        eeveeCb.click();
        await sleep(50);
      }

      // Check the box -> gains 5 XP -> triggers Level 5 evolution!
      eeveeCb.click();
      await sleep(600); // Wait for modal trigger

      const eeveeModal = document.getElementById('eevee-modal');
      assert(eeveeModal && !eeveeModal.classList.contains('hidden'), "Eevee Evolution Modal should open at Level 5");

      // Find Vaporeon option
      const vaporeonOption = eeveeModal.querySelector('.eevee-option img[alt="Vaporeon"]');
      assert(vaporeonOption !== null, "Vaporeon choice should exist in modal");

      // Click option
      vaporeonOption.closest('.eevee-option').click();
      await sleep(200);

      // Verify Evolution
      assert(eeveeModal.classList.contains('hidden'), "Eevee Modal should close after selection");
      assert(state.partnersData['133'].stageId === '134', "Eevee stageId in state should be Vaporeon (134)");
      assert(document.getElementById('partner-name').textContent === 'Vaporeon', "Sprite label should update to Vaporeon");

      // Dismiss custom evolution notification modal programmatically
      const notifModal = document.querySelector('.notif-modal');
      if (notifModal) {
        const closeBtn = notifModal.querySelector('.notif-close-btn');
        if (closeBtn) {
          closeBtn.click();
        }
      }
      await sleep(300); // Wait for CSS transition

      // Restore back to Pichu for subsequent tests
      state.activePartnerInstanceId = '172';
      window.__test_helpers__.renderState(false);

      // 4. Test Dynamic Task Customization (Save, Edit, Delete)
      console.log("Testing Dynamic Task Customization...");
      
      // Mock window prompts/alerts/confirms to run headlessly
      let alertMsg = "";
      window.confirm = () => true; // Auto-confirm
      window.alert = (msg) => { alertMsg = msg; console.log("Mock Alert:", msg); };
      mocksActive = true;
      
      const adminModal = document.getElementById('admin-modal');
      const passwordModal = document.getElementById('password-modal');
      const passwordInput = document.getElementById('password-input');
      const passwordSubmitBtn = document.getElementById('password-submit-btn');
      const passwordError = document.getElementById('password-error');
      
      // Click Admin Button to open password modal
      const adminBtn = document.getElementById('admin-btn');
      adminBtn.click();
      
      assert(!passwordModal.classList.contains('hidden'), "Password Modal should be visible");
      
      // Try wrong password first to test validation
      passwordInput.value = "wrong_password";
      passwordSubmitBtn.click();
      
      assert(!passwordError.classList.contains('hidden'), "Error message should be visible on wrong password");
      assert(adminModal.classList.contains('hidden'), "Admin Modal should still be hidden");
      
      // Now enter correct password
      passwordInput.value = window.__test_helpers__.ADMIN_PASSWORD;
      passwordSubmitBtn.click();
      
      assert(passwordModal.classList.contains('hidden'), "Password Modal should be hidden after correct password");
      assert(!adminModal.classList.contains('hidden'), "Admin Modal should be visible");

      // Add task
      const adminAddTaskBtn = document.getElementById('admin-add-task-btn');
      adminAddTaskBtn.click();

      const taskList = document.getElementById('admin-tasks-list');
      const items = taskList.querySelectorAll('.admin-task-item');
      const newItem = items[items.length - 1]; // Newly added item
      
      const nameInput = newItem.querySelector('.task-name-input');
      const emojiSelect = newItem.querySelector('.task-emoji-select');
      
      nameInput.value = "Science Project";
      emojiSelect.value = "🧪";

      // Save activities
      const adminSaveTasksBtn = document.getElementById('admin-save-tasks-btn');
      adminSaveTasksBtn.click();
      await sleep(100);

      const notifModals = document.querySelectorAll('.notif-modal');
      const saveNotifModal = notifModals[notifModals.length - 1];
      assert(saveNotifModal !== undefined && saveNotifModal !== null, "Custom notification modal should appear after saving activities");
      assert(saveNotifModal.textContent.includes("Activities saved successfully"), "Should display save confirmation in modal");
      const notifCloseBtn = saveNotifModal.querySelector('.notif-close-btn');
      if (notifCloseBtn) notifCloseBtn.click();
      saveNotifModal.remove();
      await sleep(100);

      assert(window.__grid_rebuild_count__ === 2, "Grid should have rebuilt to show new task (count: 2)");

      // Check task in grid
      const gridTbody = document.getElementById('grid-tbody');
      const rows = gridTbody.querySelectorAll('.task-row');
      let newRow = null;
      rows.forEach(row => {
        if (row.querySelector('.task-name').textContent === "Science Project") {
          newRow = row;
        }
      });
      assert(newRow !== null, "New task row should render in the grid");
      const newTaskId = newRow.dataset.task;
      assert(newTaskId === "science-project", "Task ID should be slugified to science-project");

      // Check the new task box
      const todayDayIndex = (new Date().getDay() - state.weekStartDay + 7) % 7;
      const newCb = gridTbody.querySelector(`input[data-day="${todayDayIndex}"][data-task="${newTaskId}"]`);
      assert(newCb !== null, "New checkbox should exist for today");
      state.activeDay = new Date().getDay();
      window.__test_helpers__.renderState(false);
      newCb.click();
      await sleep(100);

      assert(state.grid[getGridKey(todayDayIndex, newTaskId)] === true, "State should record new task check");
      const actualGoalText = newRow.querySelector('.task-total-cell').textContent;
      const expectedReq = getTaskRequiredDays(newTaskId);
      assert(actualGoalText === `1 / ${expectedReq}`, `Goal column should show 1/${expectedReq} (actual: "${actualGoalText}")`);

      // Delete task in Admin (re-query after list re-renders to get new ID in DOM)
      const updatedItems = taskList.querySelectorAll('.admin-task-item');
      let updatedNewItem = null;
      updatedItems.forEach(item => {
        if (item.querySelector('.task-name-input').value === "Science Project") {
          updatedNewItem = item;
        }
      });
      assert(updatedNewItem !== null, "Science Project item should exist in admin list after save");
      assert(updatedNewItem.dataset.taskId === "science-project", "Admin list item should have updated task ID");

      const deleteBtn = updatedNewItem.querySelector('.remove-task-btn');
      deleteBtn.click();
      await sleep(100);
      {
        const confirmModalEl = document.getElementById('confirm-modal');
        const confirmYesBtnEl = document.getElementById('confirm-yes-btn');
        if (confirmModalEl && !confirmModalEl.classList.contains('hidden') && confirmYesBtnEl) {
          confirmYesBtnEl.click();
          await sleep(100);
        }
      }

      // Save deletion
      adminSaveTasksBtn.click();
      await sleep(100);

      assert(window.__grid_rebuild_count__ === 3, "Grid should rebuild after deletion (count: 3)");
      const deletedRow = gridTbody.querySelector(`.task-row[data-task="${newTaskId}"]`);
      assert(deletedRow !== null, "Row should STILL render in current week grid after soft-deletion");
      if (todayDayIndex < 6) {
        const nextCb = gridTbody.querySelector(`input[data-day="${todayDayIndex + 1}"][data-task="${newTaskId}"]`);
        assert(nextCb && nextCb.disabled === true, "Checkbox for days after deletion should be disabled");
        assert(nextCb.closest('.checkbox-cell').classList.contains('out-of-range-cell'), "Cell for days after deletion should be greyed out");
      }
      assert(state.grid[getGridKey(todayDayIndex, newTaskId)] === true, "Checked history for soft-deleted task should be preserved");

      // Verify that deleted task with 0 completions is completely removed from grid to reduce clutter
      {
        const emptyTask = {
          id: 'temp-unused-task',
          name: 'Temporary Task',
          emoji: '🧪',
          active: false,
          deletedAt: '2026-08-16',
          createdAt: '2026-08-10'
        };
        // History-accurate (owner 2026-10-22): a deleted activity stays in every week it existed in, ticked or not.
        assert(window.__test_helpers__.isTaskActiveInWeek(emptyTask, '2026-08-10') === true, "Deleted task stays in weeks before its deletion, even with 0 completions");
        assert(window.__test_helpers__.isTaskActiveInWeek(emptyTask, '2026-08-16') === false, "Deleted task is gone from a week that starts on its deletion day");
        assert(window.__test_helpers__.isTaskActiveInWeek(emptyTask, '2026-08-17') === false, "Deleted task is gone from weeks after its deletion");
      }

      // 5. Test State Diagnostics (Auto-Repair)
      console.log("Testing State Diagnostics...");
      
      // Corrupt state
      const expectedRecoveredStage = state.partnersData['172'].minStageId || '172';
      state.partnersData['172'].xp = 180; // Invalid XP
      state.partnersData['172'].stageId = 'invalid_id'; // Invalid evolution stage ID

      // Run Diagnostics via admin button
      const adminDiagnosticsBtn = document.getElementById('admin-diagnostics-btn');
      adminDiagnosticsBtn.click();
      await sleep(200);

      // Verify heals
      assert(state.partnersData['172'].xp === 99, "XP should clamp to 99");
      // V19: the default starter is a Pikachu with a minStageId floor, so an invalid
      // stage recovers to that floor rather than to the Pichu base form.
      assert(state.partnersData['172'].stageId === expectedRecoveredStage, `Stage ID should recover to '${expectedRecoveredStage}' (actual: ${state.partnersData['172'].stageId})`);

      // Test Force App Update Button (UI Flow only to avoid reload loop)
      {
        console.log("Testing Force App Update Button Flow...");
        const adminForceUpdateBtn = document.getElementById('admin-force-update-btn');
        assert(adminForceUpdateBtn !== null, "Force Update button should exist in admin panel");
        
        const confirmModal = document.getElementById('confirm-modal');
        const confirmNoBtn = document.getElementById('confirm-no-btn');
        assert(confirmModal !== null, "Confirm modal should exist");
        assert(confirmNoBtn !== null, "Confirm No button should exist");
        
        // Click Force Update
        adminForceUpdateBtn.click();
        await sleep(100);
        
        assert(!confirmModal.classList.contains('hidden'), "Confirm modal should be visible after clicking Force Update");
        
        // Click Cancel
        confirmNoBtn.click();
        await sleep(100);
        
        assert(confirmModal.classList.contains('hidden'), "Confirm modal should be hidden after clicking Cancel");
      }

      restoreMocks();

      // Close admin modal by clicking backdrop
      adminModal.click();
      await sleep(100);
      assert(adminModal.classList.contains('hidden'), "Admin Modal should be hidden after backdrop click");

      // 6. Test Reset Week Grid Button Multiple Times
      console.log("Testing Reset Week Grid Button Multiple Times...");
      const resetBtn = document.getElementById('reset-btn');
      const confirmModal = document.getElementById('confirm-modal');
      const confirmYesBtn = document.getElementById('confirm-yes-btn');
      assert(resetBtn !== null, "Reset button should exist");

      // Check a box first
      state.activeDay = 0;
      window.__test_helpers__.renderState(false);
      const pianoCb = document.querySelector('input[data-day="0"][data-task="piano"]');
      if (pianoCb && !pianoCb.checked) pianoCb.click();
      await sleep(50);
      assert(state.grid[getGridKey(0, 'piano')] === true, "Piano checkbox should be checked before reset");

      // 1st click on Reset button
      resetBtn.click();
      await sleep(100);
      assert(confirmModal && !confirmModal.classList.contains('hidden'), "Confirm Modal should open on 1st Reset click");
      confirmYesBtn.click();
      await sleep(100);
      assert(confirmModal.classList.contains('hidden'), "Confirm Modal should close after confirmation");
      assert(state.grid[getGridKey(0, 'piano')] === undefined, "Grid should be cleared after 1st reset");

      // Check a box again
      const todayCol = (state.activeDay - state.weekStartDay + 7) % 7;
      const pianoCb2 = document.querySelector(`input[data-day="${todayCol}"][data-task="piano"]`);
      if (pianoCb2 && !pianoCb2.checked) pianoCb2.click();
      await sleep(50);
      assert(state.grid[getGridKey(todayCol, 'piano')] === true, "Piano checkbox should be checked again");

      // 2nd click on Reset button (Subsequent click!)
      resetBtn.click();
      await sleep(100);
      assert(confirmModal && !confirmModal.classList.contains('hidden'), "Confirm Modal should open on 2nd (subsequent) Reset click");
      confirmYesBtn.click();
      await sleep(100);
      assert(confirmModal.classList.contains('hidden'), "Confirm Modal should close after 2nd confirmation");
      assert(state.grid[getGridKey(todayCol, 'piano')] === undefined, "Grid should be cleared after 2nd reset");

      // Verify canStartNextWeek lifecycle logic
      {
        const todayStr = formatLocalDate(getLocalDate('UTC'));
        const mockState = {
          weekStartDate: todayStr,
          weekStartDay: 1,
          weeklyClaimed: false,
          timezoneOffset: 'UTC'
        };
        // In the middle of the week without claim/rollover, canStartNextWeek should be false
        assert(window.__test_helpers__.canStartNextWeek(mockState, todayStr, true) === false, "canStartNextWeek should be false in middle of uncompleted week");
        
        // A weekly win does NOT unlock an early reset; the week stays open until it ends (owner 2026-10-20)
        mockState.weeklyClaimed = true;
        assert(window.__test_helpers__.canStartNextWeek(mockState, todayStr, true) === false, "canStartNextWeek stays false mid-week even after the weekly goal is claimed");
        
        // If pendingWeekStartDate has arrived, can reset
        mockState.weeklyClaimed = false;
        mockState.pendingWeekStartDate = todayStr;
        assert(window.__test_helpers__.canStartNextWeek(mockState, todayStr, true) === true, "canStartNextWeek should be true when pendingWeekStartDate is reached");
      }

      // 7. Test Focused Active Day Column Restrictions with Friction Warning
      {
        console.log("Testing Focused Active Day Column Restrictions with Friction Warning...");
        
        const today = new Date().getDay();
        const otherDay1 = (today + 3) % 7; // Pick day 1 (e.g. Wednesday relative to Sunday)
        const otherDay2 = (today + 4) % 7; // Pick day 2 (e.g. Thursday relative to Sunday)
        
        // Let's set active day to otherDay1
        state.activeDay = otherDay1;
        window.__test_helpers__.renderState(false);

        // Verify otherDay1 header is active
        const header1 = document.querySelector(`.day-header[data-day="${otherDay1}"]`);
        assert(header1 && header1.classList.contains('active-day'), "Active day header should have active-day class");

        // Verify otherDay2 header is NOT active
        const header2 = document.querySelector(`.day-header[data-day="${otherDay2}"]`);
        assert(header2 && !header2.classList.contains('active-day'), "Inactive day header should NOT have active-day class");

        // Verify cells on active day are highlighted
        const cell1 = document.querySelector(`.task-row[data-task="piano"] td.checkbox-cell:nth-child(${otherDay1 + 2})`);
        assert(cell1 && cell1.classList.contains('active-column'), "Active cell should have active-column class");
        
        const cell2 = document.querySelector(`.task-row[data-task="piano"] td.checkbox-cell:nth-child(${otherDay2 + 2})`);
        assert(cell2 && !cell2.classList.contains('active-column'), "Inactive cell should NOT have active-column class");

        // Try checking inactive checkbox (should be blocked)
        const cb2 = document.querySelector(`input[data-day="${otherDay2}"][data-task="piano"]`);
        assert(cb2 !== null, "Inactive checkbox should exist");
        cb2.click();
        await sleep(100);
        assert(cb2.checked === false, "Inactive checkbox click should be blocked");
        assert(state.grid[getGridKey(otherDay2, 'piano')] === undefined, "Inactive task should NOT be in state grid");

        // Try checking active checkbox (should be allowed)
        const cb1 = document.querySelector(`input[data-day="${otherDay1}"][data-task="piano"]`);
        assert(cb1 !== null, "Active checkbox should exist");
        cb1.click();
        await sleep(100);
        assert(cb1.checked === true, "Active checkbox click should be allowed");
        assert(state.grid[getGridKey(otherDay1, 'piano')] === true, "Active task should be saved to state grid");

        // Now click inactive header (switching to a non-today day should show friction pop-up)
        header2.click();
        await sleep(100);
        
        const confirmModal = document.getElementById('confirm-modal');
        const confirmYesBtn = document.getElementById('confirm-yes-btn');
        const confirmNoBtn = document.getElementById('confirm-no-btn');
        
        if (otherDay2 !== today) {
          assert(confirmModal && !confirmModal.classList.contains('hidden'), "Confirm Modal should open when switching to a non-today day");
          const daysOfWeek = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
          const targetDayName = daysOfWeek[otherDay2];
          const currentDayName = (otherDay1 === today) ? "Today" : daysOfWeek[otherDay1];
          const expectedNoLabel = (otherDay1 === today) ? "Stay on Today" : `Stay on ${currentDayName}`;

          assert(confirmYesBtn.textContent === `Switch to ${targetDayName}`, `Yes button label should be 'Switch to ${targetDayName}'`);
          assert(confirmNoBtn.textContent === expectedNoLabel, `No button label should be '${expectedNoLabel}'`);
          assert(confirmYesBtn.classList.contains('info'), "Yes button should have primary info class");
          assert(confirmNoBtn.classList.contains('greyed-out'), "No button should have greyed-out class");
          
          // Test click-outside to dismiss modal with default Keep Today callback
          confirmModal.click();
          await sleep(100);
          assert(confirmModal.classList.contains('hidden'), "Confirm Modal should close on clicking outside overlay");
          assert(state.activeDay === otherDay1, "Active day should NOT change on clicking outside confirm modal");

          // Re-trigger the modal to continue test
          header2.click();
          await sleep(100);

          // Confirm switch
          confirmYesBtn.click();
          await sleep(100);
        }
        
        assert(state.activeDay === otherDay2, "Active day should switch to otherDay2 after verification");
        assert(header2.classList.contains('active-day'), "Header2 should now be active");
        assert(cell2.classList.contains('active-column'), "Cell2 should now have active-column class");

        // Check cb2 (should now be allowed!)
        cb2.click();
        await sleep(100);
        assert(cb2.checked === true, "Checkbox click should now be allowed on new active day");

        // Switch back to today by clicking header (should NOT show confirmation pop-up)
        const todayHeader = document.querySelector(`.day-header[data-day="${today}"]`);
        todayHeader.click();
        await sleep(100);
        assert(confirmModal.classList.contains('hidden'), "Confirm Modal should NOT open when switching back to today");
        assert(state.activeDay === today, "Active day should immediately switch back to today");

        // Cleanup: revert checkbox clicks
        state.activeDay = otherDay2;
        window.__test_helpers__.renderState(false);
        cb2.click();
        await sleep(50);
        state.activeDay = otherDay1;
        window.__test_helpers__.renderState(false);
        cb1.click();
        await sleep(50);
        state.activeDay = today;
        window.__test_helpers__.renderState(false);
      }

      // 8. Test Star Vault Streak Logic (Unit Tests)
      {
        console.log("Testing Star Vault Streak Logic (Unit Tests)...");
        // Test empty
        let stars = getStarsFromDates([]);
        assert(stars.length === 0, "Empty dates should return empty stars");

        // Test single day
        stars = getStarsFromDates(['2026-07-01']);
        assert(stars.length === 1, "Single date should return 1 star");
        assert(stars[0].color === 'yellow' && stars[0].streakDay === 1, "Single star should be yellow, streak 1");

        // Test 2 days streak
        stars = getStarsFromDates(['2026-07-01', '2026-07-02']);
        assert(stars.length === 2, "2 consecutive dates should return 2 stars");
        assert(stars[0].color === 'yellow' && stars[0].streakDay === 1, "Day 1 should be yellow");
        assert(stars[1].color === 'yellow' && stars[1].streakDay === 2, "Day 2 should be yellow");

        // Test 3 days streak (Silver transition)
        stars = getStarsFromDates(['2026-07-01', '2026-07-02', '2026-07-03']);
        assert(stars.length === 3, "3 consecutive dates should return 3 stars");
        assert(stars[0].color === 'yellow' && stars[0].streakDay === 1, "Day 1 should be yellow");
        assert(stars[1].color === 'yellow' && stars[1].streakDay === 2, "Day 2 should be yellow");
        assert(stars[2].color === 'silver' && stars[2].streakDay === 3, "Day 3 should be silver");

        // Test 5 days streak (Blue transition)
        stars = getStarsFromDates(['2026-07-01', '2026-07-02', '2026-07-03', '2026-07-04', '2026-07-05']);
        assert(stars.length === 5, "5 consecutive dates should return 5 stars");
        assert(stars[2].color === 'silver' && stars[2].streakDay === 3, "Day 3 silver");
        assert(stars[3].color === 'silver' && stars[3].streakDay === 4, "Day 4 silver");
        assert(stars[4].color === 'blue' && stars[4].streakDay === 5, "Day 5 blue");

        // Test 10 days streak (Prism transition)
        const streak10 = [];
        for (let i = 1; i <= 10; i++) {
          const d = new Date('2026-07-01T00:00:00');
          d.setDate(d.getDate() + (i - 1));
          streak10.push(formatLocalDate(d));
        }
        stars = getStarsFromDates(streak10);
        assert(stars.length === 10, "10 consecutive dates should return 10 stars");
        assert(stars[8].color === 'blue' && stars[8].streakDay === 9, "Day 9 blue");
        assert(stars[9].color === 'prism' && stars[9].streakDay === 10, "Day 10 prism");

        // Test streak break
        stars = getStarsFromDates(['2026-07-01', '2026-07-02', '2026-07-04']);
        assert(stars.length === 3, "3 dates with gap should return 3 stars");
        assert(stars[0].color === 'yellow' && stars[0].streakDay === 1, "Day 1 yellow");
        assert(stars[1].color === 'yellow' && stars[1].streakDay === 2, "Day 2 yellow");
        assert(stars[2].color === 'yellow' && stars[2].streakDay === 1, "Day 4 should reset to yellow (streak 1)");
      }

      // 9. Test Logging Star to Vault on Day Completion
      {
        console.log("Testing Logging Star to Vault on Day Completion...");
        // Reset state
        window.__test_helpers__.resetState();
        state = window.__app_state__;
        
        // Setup rewards so we can check boxes
        const rewardSelect = document.getElementById('reward-select');
        rewardSelect.value = "Bonus Tablet Time";
        rewardSelect.dispatchEvent(new Event('change'));
        const megaRewardSelect = document.getElementById('mega-reward-select');
        megaRewardSelect.value = "Booster Pack";
        megaRewardSelect.dispatchEvent(new Event('change'));

        const today = new Date().getDay();
        state.activeDay = today;
        window.__test_helpers__.renderState(false);

        // Verify vault is empty initially
        assert(state.starVault.earnedDates.length === 0, "Star vault should be empty initially");

        // Check all tasks for today
        const tasks = state.tasks || [];
        for (const task of tasks) {
          const cb = document.querySelector(`input[data-day="${today}"][data-task="${task.id}"]`);
          if (cb && !cb.checked) {
            cb.click();
          }
        }
        await sleep(100);

        // Verify star is logged in vault
        const todayDateStr = formatLocalDate(new Date());
        assert(state.starVault.earnedDates.includes(todayDateStr), "Today's star should be logged in vault");
        assert(state.starVault.earnedDates.length === 1, "Vault should contain exactly 1 star");

        // Verify Daily Total UI indicator is a star
        const dailyTotalCell = document.querySelector(`.day-total-cell[data-day="${today}"]`);
        assert(dailyTotalCell.querySelector('.badge-indicator').classList.contains('unlocked'), "Daily indicator should be unlocked");

        // Uncheck one task
        const firstTaskCb = document.querySelector(`input[data-day="${today}"][data-task="${tasks[0].id}"]`);
        if (firstTaskCb && firstTaskCb.checked) {
          firstTaskCb.click();
        }
        await sleep(100);

        // Verify star is removed from vault
        assert(!state.starVault.earnedDates.includes(todayDateStr), "Today's star should be removed from vault");
        assert(state.starVault.earnedDates.length === 0, "Vault should be empty again");
        assert(dailyTotalCell.querySelector('.badge-indicator').textContent.trim() === '☆', "Daily indicator on today in-progress should show ghost star ☆");
      }

      // 10. Test Pokémon Partner Shop & Hold-to-Unlock
      {
        console.log("Testing Pokémon Partner Shop & Hold-to-Unlock...");
        window.__test_helpers__.resetState();
        state = window.__app_state__;
        
        // Inject 1 star (remaining is 1)
        state.starVault.earnedDates = ['2026-07-01'];
        state.starVault.totalTraded = 0;
        saveState();

        // Open Vault Modal
        const openVaultBtn = document.getElementById('open-vault-btn');
        assert(openVaultBtn !== null, "Vault button should exist");
        openVaultBtn.click();
        await sleep(100);

        const vaultTradeOpenBtn = document.getElementById('vault-trade-open-btn');
        assert(vaultTradeOpenBtn !== null, "Spend button should exist");
        
        // Click Spend -> should close vault and open shop
        vaultTradeOpenBtn.click();
        await sleep(100);

        const vaultModal = document.getElementById('vault-modal');
        const shopModal = document.getElementById('pokemon-shop-modal');
        assert(vaultModal.classList.contains('hidden'), "Vault modal should close when opening shop");
        assert(shopModal && !shopModal.classList.contains('hidden'), "Shop modal should open");

        // Verify Shop Browse Screen
        const browseScreen = document.getElementById('shop-screen-browse');
        const confirmScreen = document.getElementById('shop-screen-confirm');
        assert(browseScreen && !browseScreen.classList.contains('hidden'), "Browse screen should be visible");
        assert(confirmScreen && confirmScreen.classList.contains('hidden'), "Confirm screen should be hidden");

        const shopAvailableStars = document.getElementById('shop-available-stars');
        assert(shopAvailableStars.textContent === '1', "Shop should report 1 star");

        // Verify cards are locked
        const firstCard = document.querySelector('.shop-item-card');
        assert(firstCard && firstCard.classList.contains('locked'), "Cards should be locked when stars < 10");

        // Click a card (Mew - ID 151)
        const mewCard = document.querySelector('.shop-item-card[data-id="151"]');
        assert(mewCard !== null, "Mew card should exist in shop");
        mewCard.click();
        await sleep(100);

        assert(browseScreen.classList.contains('hidden'), "Browse screen should hide on card selection");
        assert(!confirmScreen.classList.contains('hidden'), "Confirm screen should show on card selection");

        const holdBtn = document.getElementById('shop-hold-unlock-btn');
        assert(holdBtn && holdBtn.disabled, "Hold button should be disabled when stars < 10");
        const holdBtnText = document.getElementById('shop-hold-btn-text');
        assert(holdBtnText && holdBtnText.textContent.includes("Earn 14 more stars"), "Hold button should show needed stars for Mew (15 Stars)");

        // Click Back
        const backBtn = document.getElementById('back-to-browse-btn');
        backBtn.click();
        await sleep(100);
        assert(!browseScreen.classList.contains('hidden'), "Should go back to browse screen");
        
        // Close Shop
        const closeShopBtn = document.getElementById('close-shop-modal-btn');
        closeShopBtn.click();
        await sleep(100);
        assert(shopModal.classList.contains('hidden'), "Shop modal should close");

        // Inject 15 stars (remaining is 15)
        state.starVault.earnedDates = Array.from({length: 15}, (_, i) => `2026-07-${10+i}`);
        state.starVault.totalTraded = 0;
        saveState();

        // Open Shop directly
        window.__test_helpers__.openPokemonShop();
        await sleep(100);
        assert(!shopModal.classList.contains('hidden'), "Shop modal should open");
        assert(shopAvailableStars.textContent === '15', "Shop should report 15 stars");

        // Verify cards are affordable
        const newFirstCard = document.getElementById('shop-items-grid').querySelector('.shop-item-card');
        assert(newFirstCard && newFirstCard.classList.contains('affordable'), "Cards should be affordable when stars >= 15");

        // Select Mew again
        const mewCardAffordable = document.querySelector('.shop-item-card[data-id="151"]');
        mewCardAffordable.click();
        await sleep(100);

        assert(!holdBtn.disabled, "Hold button should be enabled when stars >= 15");
        assert(holdBtnText.textContent === 'Hold Down to Unlock! 🔓', "Hold button text should be ready");

        // Test early release (hold for 100ms < 300ms)
        const initialPartnerCount = Object.keys(state.partnersData).length;
        
        holdBtn.dispatchEvent(new MouseEvent('mousedown'));
        await sleep(20, true); // Real 20ms < real HOLD_DURATION (50ms)
        holdBtn.dispatchEvent(new MouseEvent('mouseleave')); // cancel
        await sleep(100);

        assert(Object.keys(state.partnersData).length === initialPartnerCount, "Should not unlock if released early");

        // Test full hold (real 120ms > real HOLD_DURATION of 50ms)
        holdBtn.dispatchEvent(new MouseEvent('mousedown'));
        await sleep(120, true); // Wait for hold to complete

        // Verify that the animation overlay opened
        const animOverlay = document.getElementById('shop-unlock-animation-overlay');
        assert(animOverlay && !animOverlay.classList.contains('hidden'), "Unlock animation overlay should be visible");
        
        // Wait for animation to finish in test mode
        await waitFor(() => animOverlay.classList.contains('hidden'));
        
        // Overlay should now be hidden again
        assert(animOverlay.classList.contains('hidden'), "Animation overlay should close when done");
        
        // State should be committed
        assert(state.starVault.totalTraded === 15, "Should have spent 15 stars for Mew");
        
        const partnerKeys = Object.keys(state.partnersData);
        assert(partnerKeys.length === initialPartnerCount + 1, "Should have added 1 new partner instance");
        
        const newInstanceId = state.activePartnerInstanceId;
        assert(state.partnersData[newInstanceId].familyId === '151', "Active partner should be Mew (151)");
        assert(state.partnersData[newInstanceId].level === 1, "New partner level should be 1");

        assert(shopModal.classList.contains('hidden'), "Shop modal should close after successful unlock");

        // 11. Test Case 11: Badge Case & Collection
        console.log("Running Test Case 11: Badge Case & Collection...");
        
        // Verify state initial V10 fields
        assert(state.version === window.__test_helpers__.LATEST_SCHEMA_VERSION, "State version should be the latest schema");
        assert(Array.isArray(state.collectedBadges), "collectedBadges should be an array");
        assert(state.collectedBadges.length === 0, "Initially collected badges should be empty");
        assert(Array.isArray(state.badgePool), "badgePool should be an array");
        assert(state.activeWeeklyBadgeId !== null, "activeWeeklyBadgeId should be rolled");
        
        // Test UI Open
        const openBadgesBtn = document.getElementById('open-badges-btn');
        assert(openBadgesBtn !== null, "Open Badge Case button should exist");
        
        const badgesModal = document.getElementById('badges-modal');
        assert(badgesModal.classList.contains('hidden'), "Badges modal should be hidden initially");
        
        openBadgesBtn.click();
        await sleep(100);
        assert(!badgesModal.classList.contains('hidden'), "Badges modal should be open after click");
        
        // Verify empty grid message
        const badgesGrid = document.getElementById('badges-grid');
        assert(badgesGrid.querySelector('.no-badges') !== null, "Should show 'No badges collected yet' message");
        
        // Close modal
        const closeBadgesBtn = document.getElementById('close-badges-modal-btn');
        closeBadgesBtn.click();
        await sleep(100);
        assert(badgesModal.classList.contains('hidden'), "Badges modal should be hidden after close");
        
        // Test Earning Badge
        console.log("Testing earning weekly badge on reset...");
        
        // Setup state to simulate claimed weekly success
        state.weeklyClaimed = true;
        const initialActiveBadge = state.activeWeeklyBadgeId;
        const initialPoolSize = state.badgePool.length;
        
        // Trigger week reset
        window.__test_helpers__.resetWeekGrid();
        await sleep(100);
        
        // Verify badge was added
        assert(state.collectedBadges.length === 1, "Should have collected 1 badge");
        assert(state.collectedBadges[0].id === initialActiveBadge, "Collected badge should match the active weekly target");
        assert(state.weeklyClaimed === false, "weeklyClaimed should reset to false");
        
        // Verify next badge was rolled
        assert(state.activeWeeklyBadgeId !== initialActiveBadge, "New active weekly badge should be rolled");
        assert(state.badgePool.length === initialPoolSize - 1, "Badge pool size should decrease by 1");
        
        // Test Sorting in UI
        openBadgesBtn.click();
        await sleep(100);
        
        // Add one more badge programmatically to test sorting
        const secondBadgeId = state.badgePool[0];
        state.collectedBadges.push({
          id: secondBadgeId,
          name: "Test Pokemon",
          dateEarned: new Date(Date.now() + 10000).toISOString()
        });
        
        // Trigger render
        window.__test_helpers__.renderBadgeCaseGrid();
        
        const cards = badgesGrid.querySelectorAll('.badge-case-card');
        assert(cards.length === 2, "Should show 2 badge cards");
        
        // Sort by Dex
        const badgeSortSelect = document.getElementById('badges-sort-by');
        assert(badgeSortSelect !== null, "Badge sort select should exist");
        badgeSortSelect.value = 'dex';
        badgeSortSelect.dispatchEvent(new Event('change'));
        await sleep(50);
        
        const sortedIds = Array.from(badgesGrid.querySelectorAll('.badge-case-card')).map(card => {
          const dexText = card.querySelector('.badge-case-dex').textContent;
          return parseInt(dexText.replace('#', ''), 10);
        });
        
        assert(sortedIds[0] < sortedIds[1], "Badges should be sorted numerically by Dex #");
        
        // Sort by Date
        badgeSortSelect.value = 'date';
        badgeSortSelect.dispatchEvent(new Event('change'));
        await sleep(50);
        
        const sortedCards = badgesGrid.querySelectorAll('.badge-case-card');
        const firstCardName = sortedCards[0].querySelector('.badge-case-name').textContent;
        assert(firstCardName === "Test Pokemon", "Badges should be sorted by date (newest first)");
        
        // Test Auto-Expansion
        console.log("Testing Auto-Expansion trigger...");
        state.badgePool = state.badgePool.slice(0, 4);
        const preRollPoolSize = state.badgePool.length;
        
        rollNewWeeklyBadge();
        
        assert(state.badgePool.length > preRollPoolSize, "Badge pool should have expanded");
        
        // Clean up
        closeBadgesBtn.click();
        await sleep(100);

        // 12. Test Case 12: V9 to V10 Migration
        console.log("Running Test Case 12: V9 to V10 Migration (current cycle)...");
        
        const v9State = {
          version: 9,
          megaWeeks: 2,
          weeklyClaimed: false,
          activeDay: 0,
          weekStartDate: "2026-07-05",
          grid: {},
          partnersData: {
            '25': { level: 1, xp: 0 },
            '4': { level: 1, xp: 0 },
            '1': { level: 1, xp: 0 },
            '7': { level: 1, xp: 0 },
            '133': { level: 1, xp: 0 }
          },
          starVault: {
            earnedDates: [],
            totalTraded: 0
          },
          claimedRewardsHistory: []
        };
        
        localStorage.setItem('kepler_pokemon_training_v2', JSON.stringify(v9State));
        window.__test_helpers__.loadState();
        let migratedState = window.__app_state__;
        
        assert(migratedState.version === window.__test_helpers__.LATEST_SCHEMA_VERSION, "Migrated state version should be the latest schema");
        assert(migratedState.idleTimeout === 10, "Migrated state should have default idleTimeout 10");
        assert(Array.isArray(migratedState.weeklyRewardOptions), "weeklyRewardOptions should be initialized on migration");
        assert(Array.isArray(migratedState.megaRewardOptions), "megaRewardOptions should be initialized on migration");
        assert(Array.isArray(migratedState.collectedBadges), "collectedBadges should be created");
        assert(migratedState.collectedBadges.length === 2, "Should have retroactively awarded 2 badges based on megaWeeks=2");
        assert(migratedState.collectedBadges[0].id === 658, "1st migrated badge should be Greninja (658)");
        assert(migratedState.collectedBadges[1].id === 382, "2nd migrated badge should be Kyogre (382)");
        assert(!migratedState.badgePool.includes(382), "Kyogre should be filtered from pool");

        console.log("Running Test Case 12 part 2: V9 to V10 Migration (past history)...");
        window.__test_helpers__.resetState();
        await sleep(50);
        
        const v9StateWithHistory = {
          version: 9,
          megaWeeks: 0,
          weeklyClaimed: false,
          activeDay: 0,
          weekStartDate: "2026-07-05",
          grid: {},
          partnersData: {
            '25': { level: 1, xp: 0 },
            '4': { level: 1, xp: 0 },
            '1': { level: 1, xp: 0 },
            '7': { level: 1, xp: 0 },
            '133': { level: 1, xp: 0 }
          },
          starVault: {
            earnedDates: [],
            totalTraded: 0
          },
          claimedRewardsHistory: [
            { type: 'weekly', weekNumber: 1, partner: "Pikachu" },
            { type: 'weekly', weekNumber: 2, partner: "Eevee" }
          ]
        };
        
        localStorage.setItem('kepler_pokemon_training_v2', JSON.stringify(v9StateWithHistory));
        window.__test_helpers__.loadState();
        migratedState = window.__app_state__;
        
        assert(migratedState.version === window.__test_helpers__.LATEST_SCHEMA_VERSION, "Migrated state version should be the latest schema");
        assert(migratedState.idleTimeout === 10, "Migrated state should have default idleTimeout 10");
        assert(Array.isArray(migratedState.weeklyRewardOptions), "weeklyRewardOptions should be initialized on migration");
        assert(Array.isArray(migratedState.megaRewardOptions), "megaRewardOptions should be initialized on migration");
        assert(migratedState.collectedBadges.length === 2, "Should award 2 badges based on history");
        assert(migratedState.collectedBadges[0].id === 658, "1st badge is Greninja");
        assert(migratedState.collectedBadges[1].id === 382, "2nd badge is Kyogre");
        assert(!migratedState.badgePool.includes(382), "Kyogre filtered from pool");
        
        // Clean up: Reset state back to default V10
        window.__test_helpers__.resetState();
        await sleep(100);
      }

      if (__shouldRun('13')) {
      // 13. Test Vault Debug Syncing
      console.log("Running Test Case 13: Vault Debug Syncing...");
      {
        // Start with clean default state
        window.__test_helpers__.resetState();
        await sleep(100);
        state = window.__app_state__;

        // Click Milestone -1 Ball button (sets up grid and should sync stars!)
        const testMilestoneBtn = document.getElementById('test-milestone-minus-one');
        assert(testMilestoneBtn !== null, "Milestone -1 Ball debug button should exist");
        testMilestoneBtn.click();
        await sleep(100);

        // Verify grid has completed columns
        const tasks = state.tasks || [];
        // Day 0, 1, 2, 3, 4 should be completed
        for (let d = 0; d < 5; d++) {
          const allChecked = tasks.length > 0 && tasks.every(task => !!state.grid[getGridKey(d, task.id)]);
          assert(allChecked === true, `Day ${d} should be fully checked after Milestone -1 Ball`);
          
          // Total cell should show 🌟
          const totalCell = document.querySelector(`.day-total-cell[data-day="${d}"] .badge-indicator`);
          assert(totalCell && totalCell.classList.contains('unlocked'), `Day ${d} total cell should be unlocked`);
        }

        // Verify stars in vault matches!
        assert(state.starVault.earnedDates.length === 6, "Star Vault should have 6 earned dates after Milestone -1 click");

        // Verify UI stats in Vault Modal match
        window.__test_helpers__.renderVault();
        const statEarned = document.getElementById('vault-stat-earned');
        const statRemaining = document.getElementById('vault-stat-remaining');
        assert(statEarned && statEarned.textContent === '6', "Vault stats Earned should show 6");
        assert(statRemaining && statRemaining.textContent === '6', "Vault stats Remaining should show 6");

        // Now test Set Week W4 button (clears grid, should sync stars to 0 for current week)
        const testWeek4Btn = document.getElementById('test-week-4');
        assert(testWeek4Btn !== null, "W4 debug button should exist");
        testWeek4Btn.click();
        await sleep(100);

        // Verify grid is empty and no stars for current week are in vault
        assert(state.starVault.earnedDates.length === 0, "Star Vault should have 0 earned dates after clearing grid");
        
        window.__test_helpers__.renderVault();
        assert(statEarned && statEarned.textContent === '0', "Vault stats Earned should show 0");

        // Clean up
        window.__test_helpers__.resetState();
        await sleep(100);
      }
      }

      if (__shouldRun('14')) {
      // 14. Test Vault Self-Healing Diagnostics
      console.log("Running Test Case 14: Vault Self-Healing Diagnostics...");
      {
        // Setup a corrupted local storage state
        const todayStr = formatLocalDate(new Date());
        const sundayStr = formatLocalDate(getSunday(new Date()));
        
        const corruptedState = {
          version: 10,
          partnerFamily: '25',
          partnersData: {
            '25': { level: 1, xp: 0, stageId: '25' }
          },
          weekStartDate: sundayStr,
          grid: {
            // Day 0 is completed in grid, so it should be synced into the vault!
            '0-piano': true,
            '0-math': true,
            '0-reading': true,
            '0-writing': true,
            '0-chinese': true,
            // Day 1 is NOT completed (piano is missing)
            '1-math': true,
            '1-reading': true,
            '1-writing': true,
            '1-chinese': true
          },
          tasks: [
            { id: 'piano', name: 'Piano Practice' },
            { id: 'math', name: 'Math Practice' },
            { id: 'reading', name: 'Reading Time' },
            { id: 'writing', name: 'Writing' },
            { id: 'chinese', name: 'Chinese' }
          ],
          starVault: {
            earnedDates: [
              "invalid-date-format", // Should be removed
              sundayStr,             // Sunday (Day 0) - is completed in grid, so it should be kept
              sundayStr,             // Duplicate of Sunday - should be deduplicated!
              "2026-07-10",          // Historical date (outside current week) - should be kept
              // Day 1's date is NOT completed in grid, but let's assume it was present in vault.
              // Since it is inside the current week, it should be auto-removed!
              getDateOfColumn(sundayStr, 1) 
            ],
            totalTraded: -5 // Negative - should be reset to 0 (or clamped)
          }
        };

        localStorage.setItem('kepler_pokemon_training_v2', JSON.stringify(corruptedState));
        
        // Trigger loadState
        window.__test_helpers__.loadState();
        state = window.__app_state__; // Refresh reference

        // Assert on the healed state
        const expectedDates = ["2026-07-10", sundayStr].sort((a, b) => new Date(a) - new Date(b));
        assert(JSON.stringify(state.starVault.earnedDates) === JSON.stringify(expectedDates), 
          `Star Vault earned dates should be healed to ${JSON.stringify(expectedDates)} (actual: ${JSON.stringify(state.starVault.earnedDates)})`);

        assert(state.starVault.totalTraded === 0, `totalTraded should be healed to 0 (actual: ${state.starVault.totalTraded})`);

        // Clean up: Reset state back to default
        window.__test_helpers__.resetState();
        await sleep(100);
        state = window.__app_state__;
      }
      }

      if (__shouldRun('15')) {
      // 15. Test Week Rollover & Debug Milestone Syncing (vault count mismatch fix)
      console.log("Running Test Case 15: Week Rollover & Debug Milestone Syncing...");
      {
        window.__test_helpers__.resetState();
        await sleep(100);
        state = window.__app_state__;

        // Select rewards so tasks can be checked
        const rewardSelect = document.getElementById('reward-select');
        rewardSelect.value = "Bonus Tablet Time";
        rewardSelect.dispatchEvent(new Event('change'));
        const megaRewardSelect = document.getElementById('mega-reward-select');
        megaRewardSelect.value = "Booster Pack";
        megaRewardSelect.dispatchEvent(new Event('change'));

        // Complete 5 columns (Days 0 to 4) of the first week
        const tasks = state.tasks || [];
        for (let d = 0; d < 5; d++) {
          tasks.forEach(task => {
            state.grid[getGridKey(d, task.id)] = true;
          });
        }
        
        // Render and sync
        window.__test_helpers__.syncVaultStarsWithGrid();
        window.__test_helpers__.renderState(true);
        await sleep(100);

        // Verify we got 5 earned dates in vault
        const originalSunday = state.weekStartDate;
        assert(state.starVault.earnedDates.length === 5, `Initial week should have earned 5 stars (actual: ${state.starVault.earnedDates.length})`);

        // Set weekly claimed to true (simulating badge claim / week completion success)
        state.weeklyClaimed = true;
        saveState();

        // Call resetWeekGrid
        window.__test_helpers__.resetWeekGrid();
        await sleep(100);
        state = window.__app_state__;

        // Verify weekStartDate has advanced by 7 days
        const expectedNextSunday = new Date(originalSunday + 'T00:00:00');
        expectedNextSunday.setDate(expectedNextSunday.getDate() + 7);
        const expectedNextSundayStr = formatLocalDate(expectedNextSunday);
        
        assert(state.weekStartDate === expectedNextSundayStr, `weekStartDate should have advanced to ${expectedNextSundayStr} (actual: ${state.weekStartDate})`);
        
        // Grid should be empty for the new week
        const nextWeekDates = DAYS.map(day => getDateOfColumn(state.weekStartDate, day));
        const hasProgressInNewWeek = nextWeekDates.some(dateStr => {
          return state.tasks.some(task => !!state.grid[`${dateStr}-${task.id}`]);
        });
        assert(hasProgressInNewWeek === false, "New week's grid should be empty after week reset");
        
        // Old week keys should still exist in grid history
        const oldWeekDates = DAYS.map(day => getDateOfColumn(originalSunday, day));
        let oldKeysCount = 0;
        oldWeekDates.forEach(dateStr => {
          state.tasks.forEach(task => {
            if (state.grid[`${dateStr}-${task.id}`]) oldKeysCount++;
          });
        });
        assert(oldKeysCount === 25, "Old week completions should be preserved in grid history");
        
        // Vault should still have 5 historical stars from last week
        assert(state.starVault.earnedDates.length === 5, `Vault should retain 5 historical stars (actual: ${state.starVault.earnedDates.length})`);

        // Click Milestone -1 ball button (populates Days 0 to 4 in new week)
        const testMilestoneBtn = document.getElementById('test-milestone-minus-one');
        assert(testMilestoneBtn !== null, "Milestone -1 Ball button should exist");
        testMilestoneBtn.click();
        await sleep(100);
        state = window.__app_state__;

        // Verify vault has 11 stars! (5 from previous week, 6 from current week)
        assert(state.starVault.earnedDates.length === 11, `Vault should now contain exactly 11 stars (actual: ${state.starVault.earnedDates.length})`);

        // Open vault modal and check UI counters
        window.__test_helpers__.renderVault();
        const statEarned = document.getElementById('vault-stat-earned');
        const statRemaining = document.getElementById('vault-stat-remaining');
        assert(statEarned && statEarned.textContent === '11', "Vault UI Earned should display 11");
        assert(statRemaining && statRemaining.textContent === '11', "Vault UI Remaining should display 11");

        // Clean up
        window.__test_helpers__.resetState();
        await sleep(100);
        state = window.__app_state__;
      }
      }

      if (__shouldRun('16')) {
      // 16. Test Backup Import Overlay & Notifications
      console.log("Running Test Case 16: Backup Import Overlay & Notifications...");
      {
        window.__test_helpers__.resetState();
        await sleep(100);
        state = window.__app_state__;

        // Open Admin Panel
        const adminBtn = document.getElementById('admin-btn');
        assert(adminBtn !== null, "Admin button should exist");
        adminBtn.click();
        await sleep(100);

        // Verify password modal is open
        const passwordModal = document.getElementById('password-modal');
        assert(passwordModal && !passwordModal.classList.contains('hidden'), "Password modal should open");
        
        // Enter password to open admin panel
        const passwordInput = document.getElementById('password-input');
        const passwordSubmitBtn = document.getElementById('password-submit-btn');
        passwordInput.value = window.__test_helpers__.ADMIN_PASSWORD;
        passwordSubmitBtn.click();
        await sleep(100);

        const adminModal = document.getElementById('admin-modal');
        assert(adminModal && !adminModal.classList.contains('hidden'), "Admin Modal should be open");

        // 16.1 Test importing invalid JSON (fails parse)
        window.__test_helpers__.setReadBackupCodeMock(() => "invalid-json-backup"); // Return invalid json
        const adminImportBtn = document.getElementById('admin-import-btn');
        assert(adminImportBtn !== null, "Import button should exist in admin panel");
        adminImportBtn.click();
        await sleep(100);

        // Should show "IMPORT ERROR" custom notification
        const notifModal = document.querySelector('.notif-modal');
        assert(notifModal !== null, "Error notification modal should be displayed on invalid JSON parse");
        
        // Assert that notifModal z-index is greater than adminModal z-index
        const notifZ = parseInt(window.getComputedStyle(notifModal).zIndex);
        const adminZ = parseInt(window.getComputedStyle(adminModal).zIndex);
        assert(notifZ > adminZ, `Error notification z-index (${notifZ}) should be greater than admin panel z-index (${adminZ})`);

        // Close notification
        const notifCloseBtn = notifModal.querySelector('.notif-close-btn');
        if (notifCloseBtn) notifCloseBtn.click();
        await sleep(400); // Wait for transition and removal

        // 16.2 Test importing valid JSON but invalid schema
        window.__test_helpers__.setReadBackupCodeMock(() => JSON.stringify({ version: 9, invalidKey: "value" })); // Valid JSON, invalid backup schema
        adminImportBtn.click();
        await sleep(100);

        const allNotifs1 = document.querySelectorAll('.notif-modal');
        const notifModal2 = allNotifs1[allNotifs1.length - 1];
        assert(notifModal2 && notifModal2 !== undefined, "Error notification modal should be displayed on invalid backup schema");
        const notifZ2 = parseInt(window.getComputedStyle(notifModal2).zIndex);
        assert(notifZ2 > adminZ, `Error notification z-index (${notifZ2}) should be greater than admin panel z-index (${adminZ})`);
        
        const notifCloseBtn2 = notifModal2.querySelector('.notif-close-btn');
        if (notifCloseBtn2) notifCloseBtn2.click();
        await sleep(400);

        // 16.3 Test importing valid backup (triggers restore confirm dialog)
        const validBackup = {
          version: 10,
          partnerFamily: "4",
          partnersData: {
            "4": { level: 3, xp: 15, stageId: "4" }
          },
          grid: { "0-piano": true },
          starVault: {
            earnedDates: ["2026-07-13", "2026-07-17", "2026-07-18"],
            totalTraded: 0
          }
        };
        window.__test_helpers__.setReadBackupCodeMock(() => JSON.stringify(validBackup));
        adminImportBtn.click();
        await sleep(100);

        // Should open confirm modal
        const confirmModal = document.getElementById('confirm-modal');
        assert(confirmModal && !confirmModal.classList.contains('hidden'), "Confirm Modal should be open for restore confirmation");
        
        // Assert that confirmModal z-index is greater than adminModal z-index
        const confirmZ = parseInt(window.getComputedStyle(confirmModal).zIndex);
        assert(confirmZ > adminZ, `Confirm Modal z-index (${confirmZ}) should be greater than admin panel z-index (${adminZ})`);

        // Click cancel on confirm modal (should close confirm, keep admin open)
        const confirmNoBtn = document.getElementById('confirm-no-btn');
        if (confirmNoBtn) confirmNoBtn.click();
        await sleep(100);

        assert(confirmModal.classList.contains('hidden'), "Confirm modal should close on Cancel click");
        assert(!adminModal.classList.contains('hidden'), "Admin Modal should remain open after Cancel click");

        // 16.4 Test importing valid backup and confirming it
        adminImportBtn.click();
        await sleep(100);
        assert(confirmModal && !confirmModal.classList.contains('hidden'), "Confirm Modal should open again");

        const confirmYesBtn = document.getElementById('confirm-yes-btn');
        if (confirmYesBtn) confirmYesBtn.click();
        await sleep(100);

        // Should close admin modal, update state, and show RESTORE SUCCESS notification
        assert(adminModal.classList.contains('hidden'), "Admin Modal should close after successful restore confirmation");
        
        // Assert starVault is restored
        assert(state.starVault.earnedDates.length === 3, "Star Vault should contain 3 restored dates");
        assert(state.starVault.earnedDates.includes("2026-07-13"), "Star Vault should contain '2026-07-13'");
        
        const allNotifs2 = document.querySelectorAll('.notif-modal');
        const notifModal3 = allNotifs2[allNotifs2.length - 1];
        assert(notifModal3 && notifModal3 !== undefined, "Success notification modal should be displayed after restore success");
        assert(notifModal3.textContent.includes("RESTORE SUCCESS"), "Notification title should be RESTORE SUCCESS");

        const notifCloseBtn3 = notifModal3.querySelector('.notif-close-btn');
        if (notifCloseBtn3) notifCloseBtn3.click();
        await sleep(400);

        // Restore prompt mock
        restoreMocks();

        // Clean up
        window.__test_helpers__.resetState();
        await sleep(100);
        state = window.__app_state__;
      }
      }

      if (__shouldRun('17')) {
      // 17. Test Case 17: Exception Edit Mode & Carry Over
      console.log("Running Test Case 17: Exception Edit Mode & Carry Over...");
      {
        // Clean up any leftover notifications from previous tests
        document.querySelectorAll('.notif-modal').forEach(el => el.remove());
        
        window.__test_helpers__.resetState();
        await sleep(50);
        state = window.__app_state__;
        state.activeDay = 1; // Monday
        saveState();
        window.__test_helpers__.renderState(false);
        await sleep(50);
        
        const exceptionsBtn = document.getElementById('exceptions-btn');
        const exceptionsBanner = document.getElementById('exceptions-banner');
        const layoutContainer = document.querySelector('.layout-container');
        
        assert(exceptionsBtn !== null, "Exceptions button should exist");
        assert(exceptionsBanner !== null, "Exceptions banner should exist");
        assert(exceptionsBanner.classList.contains('hidden'), "Exceptions banner should be initially hidden");
        
        // 17.1 Test Toggle Mode (requires opening admin panel first)
        const adminBtn = document.getElementById('admin-btn');
        const adminModal = document.getElementById('admin-modal');
        assert(adminBtn !== null, "Admin button should exist");
        
        // Open admin modal (requires entering password in modal)
        adminBtn.click();
        await sleep(100);
        
        const passwordModal = document.getElementById('password-modal');
        assert(passwordModal && !passwordModal.classList.contains('hidden'), "Password modal should open");
        
        const passwordInput = document.getElementById('password-input');
        const passwordSubmitBtn = document.getElementById('password-submit-btn');
        passwordInput.value = window.__test_helpers__.ADMIN_PASSWORD;
        passwordSubmitBtn.click();
        await sleep(100);
        
        assert(adminModal && !adminModal.classList.contains('hidden'), "Admin Modal should be open");
        
        // Click exceptions button inside admin modal
        exceptionsBtn.click();
        await sleep(50);
        
        // Verify admin modal is now closed and exception mode is active
        assert(adminModal.classList.contains('hidden'), "Admin Modal should close when entering exception mode");
        assert(!exceptionsBanner.classList.contains('hidden'), "Banner should be visible");
        assert(layoutContainer.classList.contains('exception-mode'), "Layout should have exception-mode class");
        
        // 17.1b Header clicks in Exception Mode are inert (owner 2026-11-15: it edits the whole week).
        const dayBefore = state.activeDay;
        const tueHeader = document.querySelector('.day-header[data-day="2"]');
        assert(tueHeader !== null, "Tuesday header should exist");
        assert(getComputedStyle(tueHeader).pointerEvents === 'none', "Exception Mode: day headers take no taps");
        tueHeader.click();
        await sleep(50);
        assert(state.activeDay === dayBefore, "Exception Mode: clicking a day header doesn't change the active day");
        const exceptionConfirmModal = document.getElementById('confirm-modal');
        assert(exceptionConfirmModal.classList.contains('hidden'), "Confirm Modal should not open on header click in Exception Mode");
        assert(document.getElementById('back-to-today-btn').classList.contains('hidden'), "Exception Mode: no Back to Today");
        
        // 17.2 Test Excusing a cell (Wednesday Piano = day 3, task piano)
        const wedPianoInput = document.querySelector('input[data-day="3"][data-task="piano"]');
        assert(wedPianoInput !== null, "Wednesday Piano input should exist");
        const wedPianoTd = wedPianoInput.closest('.checkbox-cell');
        assert(wedPianoTd !== null, "Wednesday Piano cell should exist");
        
        // Click 1: Normal -> Bonus
        wedPianoTd.click();
        await sleep(50);
        
        assert(wedPianoTd.classList.contains('excused-cell'), "Cell should have excused-cell class on click 1");
        assert(wedPianoTd.classList.contains('bonus-cell'), "Cell should have bonus-cell class on click 1");
        assert(state.excused[getGridKey(3, 'piano')] === 'bonus', "State should have 3-piano as 'bonus'");
        assert(!state.grid[getGridKey(3, 'piano')], "State grid for 3-piano should remain incomplete");
        assert(wedPianoInput.checked === false, "Checkbox should be unchecked");
        assert(state.activeDay === 1, "Active day should remain Monday (1) after excusing Wednesday task");

        // Click 2: Bonus -> Rest
        wedPianoTd.click();
        await sleep(50);
        assert(wedPianoTd.classList.contains('excused-cell'), "Cell should retain excused-cell class on click 2");
        assert(wedPianoTd.classList.contains('rest-cell'), "Cell should have rest-cell class on click 2");
        assert(!wedPianoTd.classList.contains('bonus-cell'), "Cell should lose bonus-cell class on click 2");
        assert(state.excused[getGridKey(3, 'piano')] === 'rest', "State should have 3-piano as 'rest'");
        
        // Verify dynamic denominator calculation
        const pianoRow = document.querySelector('.task-row[data-task="piano"]');
        const pianoTotalCell = pianoRow.querySelector('.task-total-cell');
        assert(pianoTotalCell.textContent === "0 / 6", `Piano goal column should show 0/6 (actual: "${pianoTotalCell.textContent}")`);
        
        // 17.2b Test Excusing an already COMPLETED task retains its completed state
        const monMathInput = document.querySelector('input[data-day="1"][data-task="math"]');
        assert(monMathInput !== null, "Monday Math input should exist");
        // Mark task completed in state
        state.grid[getGridKey(1, 'math')] = true;
        monMathInput.checked = true;
        saveState();
        
        const monMathTd = monMathInput.closest('.checkbox-cell');
        // Click 1: Apply bonus exception
        monMathTd.click();
        await sleep(50);
        
        assert(monMathTd.classList.contains('excused-cell'), "Monday Math cell should have excused-cell class");
        assert(monMathTd.classList.contains('bonus-cell'), "Monday Math cell should have bonus-cell class");
        assert(state.excused[getGridKey(1, 'math')] === 'bonus', "Monday Math should be bonus in state");
        assert(state.grid[getGridKey(1, 'math')] === true, "Monday Math task state should be RETAINED as completed in state");
        assert(monMathInput.checked === true, "Monday Math checkbox should RETAIN checked state in UI");

        // Click 2: Cycle to Rest exception
        monMathTd.click();
        await sleep(50);
        assert(monMathTd.classList.contains('excused-cell'), "Monday Math cell should retain excused-cell class");
        assert(monMathTd.classList.contains('rest-cell'), "Monday Math cell should have rest-cell class");
        assert(state.excused[getGridKey(1, 'math')] === 'rest', "Monday Math should be rest in state");
        assert(state.grid[getGridKey(1, 'math')] === true, "Monday Math task state should be RETAINED as completed in state");
        assert(monMathInput.checked === true, "Monday Math checkbox should RETAIN checked state in UI");
        
        // Click 3: Untoggle exception on Monday Math (back to Normal)
        monMathTd.click();
        await sleep(50);
        assert(!monMathTd.classList.contains('excused-cell'), "Monday Math cell should lose excused-cell class");
        assert(!monMathTd.classList.contains('bonus-cell'), "Monday Math cell should lose bonus-cell class");
        assert(!monMathTd.classList.contains('rest-cell'), "Monday Math cell should lose rest-cell class");
        assert(!state.excused[getGridKey(1, 'math')], "Monday Math exception should be removed");
        assert(state.grid[getGridKey(1, 'math')] === true, "Monday Math should still remain completed after untoggling exception");
        assert(monMathInput.checked === true, "Monday Math checkbox should remain checked");
        
        // Clean up math grid state for remainder of test
        delete state.grid[getGridKey(1, 'math')];
        monMathInput.checked = false;
        saveState();
        
        // 17.2c Test Excusing future active day (e.g. Day 4 = Thursday or Day 2 = Tuesday)
        const tuePianoInput = document.querySelector('input[data-day="2"][data-task="piano"]');
        if (tuePianoInput) {
          const tuePianoTd = tuePianoInput.closest('.checkbox-cell');
          // Click 1: Normal -> Bonus
          tuePianoTd.click();
          await sleep(50);
          assert(tuePianoTd.classList.contains('excused-cell'), "Future active day (Tuesday) should be toggleable in Exception Mode");
          assert(tuePianoTd.classList.contains('bonus-cell'), "Tuesday should have bonus-cell class");
          assert(state.excused[getGridKey(2, 'piano')] === 'bonus', "State should have 2-piano bonus");

          // Click 2: Bonus -> Rest
          tuePianoTd.click();
          await sleep(50);
          assert(state.excused[getGridKey(2, 'piano')] === 'rest', "State should have 2-piano rest");
          assert(tuePianoTd.classList.contains('rest-cell'), "Tuesday should have rest-cell class");
          
          // Click 3: Rest -> Normal (toggle off)
          tuePianoTd.click();
          await sleep(50);
          assert(!tuePianoTd.classList.contains('excused-cell'), "Tuesday should untoggle cleanly");
          assert(!tuePianoTd.classList.contains('rest-cell'), "Tuesday should lose rest-cell class");
          assert(!state.excused[getGridKey(2, 'piano')], "Tuesday exception should be removed");
        }
        
        // Assert that NO attention notification modal is displayed (since rewards are not set yet)
        const notifModal = document.querySelector('.notif-modal');
        assert(notifModal === null, "No notification modal should be displayed when excusing a task without rewards set");
        
        // 17.3 Test Daily Completion with excused task
        // Exit Exception Mode via Done button in banner
        const exceptionsDoneBtn = document.getElementById('exceptions-done-btn');
        assert(exceptionsDoneBtn !== null, "Exceptions Done button should exist");
        exceptionsDoneBtn.click();
        await sleep(50);
        assert(exceptionsBanner.classList.contains('hidden'), "Banner should hide after exiting exception mode");
        assert(!layoutContainer.classList.contains('exception-mode'), "Layout should lose exception-mode class");
        
        // Select rewards (needed to check boxes)
        const rewardSelect = document.getElementById('reward-select');
        const megaRewardSelect = document.getElementById('mega-reward-select');
        rewardSelect.value = "Blanket Fort";
        rewardSelect.dispatchEvent(new Event('change'));
        megaRewardSelect.value = "Dessert Outing";
        megaRewardSelect.dispatchEvent(new Event('change'));
        await sleep(50);
        
        // Set active day to Wednesday (day 3) to allow checking
        state.activeDay = 3;
        saveState();
        window.__test_helpers__.renderState(false);
        await sleep(50);
        
        // Check the other 4 tasks
        const tasksToCheck = ['math', 'reading', 'writing', 'chinese'];
        for (const tid of tasksToCheck) {
          const input = document.querySelector(`input[data-day="3"][data-task="${tid}"]`);
          if (input && !input.checked) {
            input.click();
            await sleep(50);
          }
        }
        
        // Wednesday daily total cell should now show 🌟
        const wedTotalCell = document.querySelector('.day-total-cell[data-day="3"]');
        assert(wedTotalCell !== null, "Wednesday total cell should exist");
        const indicator = wedTotalCell.querySelector('.badge-indicator');
        assert(indicator && indicator.classList.contains('unlocked'), "Wednesday should show unlocked indicator");
        
        // Verify it is completed in Star Vault
        const wedDateStr = getDateOfColumn(state.weekStartDate, 3);
        assert(state.starVault.earnedDates.includes(wedDateStr), "Wednesday date should be in starVault.earnedDates");
        
        // 17.4 Test Carry Over Exceptions - Reset with carryOver = true
        const resetBtn = document.getElementById('reset-btn');
        assert(resetBtn !== null, "Reset button should exist");
        
        resetBtn.click();
        await sleep(100);
        
        const confirmModal = document.getElementById('confirm-modal');
        assert(confirmModal && !confirmModal.classList.contains('hidden'), "Confirm Modal should be open");
        
        const confirmCheckbox = document.getElementById('confirm-checkbox');
        assert(confirmCheckbox !== null, "Carry over checkbox should exist");
        assert(confirmCheckbox.checked === true, "Carry over should be checked by default");
        
        // Confirm reset
        const confirmYesBtn = document.getElementById('confirm-yes-btn');
        if (confirmYesBtn) confirmYesBtn.click();
        await sleep(100);
        
        // Grid should be cleared, but 3-piano should STILL be excused
        assert(Object.keys(state.grid).length === 0, "Grid should be empty");
        assert(state.excused[getGridKey(3, 'piano')] === 'rest', "3-piano should still be excused as rest after reset with carry over");
        
        // Verify UI has .excused-cell class on Wed Piano cell
        const wedPianoTdAfterReset = document.querySelector('input[data-day="3"][data-task="piano"]').closest('.checkbox-cell');
        assert(wedPianoTdAfterReset.classList.contains('excused-cell'), "Cell should retain excused-cell class in UI");
        
        // 17.5 Test Reset with carryOver = false
        resetBtn.click();
        await sleep(100);
        
        assert(confirmModal && !confirmModal.classList.contains('hidden'), "Confirm Modal should open again");
        const confirmCheckbox2 = document.getElementById('confirm-checkbox');
        
        // Uncheck it
        confirmCheckbox2.click();
        await sleep(50);
        assert(confirmCheckbox2.checked === false, "Carry over should be unchecked");
        
        if (confirmYesBtn) confirmYesBtn.click();
        await sleep(100);
        
        // Grid and excused should be empty
        assert(Object.keys(state.grid).length === 0, "Grid should be empty");
        assert(state.excused[getGridKey(3, 'piano')] === undefined, "3-piano should be cleared after reset without carry over");
        const wedPianoTdAfterSecondReset = document.querySelector('input[data-day="3"][data-task="piano"]').closest('.checkbox-cell');
        assert(!wedPianoTdAfterSecondReset.classList.contains('excused-cell'), "Cell should lose excused-cell class in UI");
        
        // Clean up
        window.__test_helpers__.resetState();
        await sleep(100);
        state = window.__app_state__;
      }
      }

      if (__shouldRun('18')) {
      // 18. Test Case 18: Normal Mode Cell Click Switch Day Prompt
      console.log("Running Test Case 18: Normal Mode Cell Click Switch Day Prompt...");
      {
        window.__test_helpers__.resetState();
        await sleep(50);
        state = window.__app_state__;
        
        // Select rewards (needed to check boxes)
        const rewardSelect = document.getElementById('reward-select');
        const megaRewardSelect = document.getElementById('mega-reward-select');
        rewardSelect.value = "Blanket Fort";
        rewardSelect.dispatchEvent(new Event('change'));
        megaRewardSelect.value = "Dessert Outing";
        megaRewardSelect.dispatchEvent(new Event('change'));
        await sleep(50);
        
        // Set active day to Monday (1)
        state.activeDay = 1;
        saveState();
        window.__test_helpers__.renderState(false);
        await sleep(50);
        
        // Target Wednesday Piano (day 3, not active)
        const wedPianoInput = document.querySelector('input[data-day="3"][data-task="piano"]');
        assert(wedPianoInput !== null, "Wednesday Piano input should exist");
        assert(wedPianoInput.checked === false, "Wednesday Piano should be unchecked initially");
        
        // Click Wednesday Piano (should trigger confirm dialog because it's not Monday)
        wedPianoInput.click();
        await sleep(100);
        
        const confirmModal = document.getElementById('confirm-modal');
        assert(confirmModal && !confirmModal.classList.contains('hidden'), "Confirm Modal should open on different day cell click");
        assert(confirmModal.textContent.includes("Switch Day?"), "Confirm modal title should be Switch Day");
        
        // Test Cancel
        const confirmNoBtn = document.getElementById('confirm-no-btn');
        const confirmYesBtn = document.getElementById('confirm-yes-btn');
        assert(confirmYesBtn.textContent === "Switch to Wednesday", "Yes button label should be 'Switch to Wednesday'");
        const daysOfWeek = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
        const todayDay = getLocalDate(state?.timezoneOffset).getDay();
        const expectedNoLabel = (state.activeDay === todayDay) ? "Stay on Today" : `Stay on ${daysOfWeek[state.activeDay]}`;
        assert(confirmNoBtn.textContent === expectedNoLabel, `No button label should be '${expectedNoLabel}'`);
        
        if (confirmNoBtn) confirmNoBtn.click();
        await sleep(100);
        
        assert(confirmModal.classList.contains('hidden'), "Confirm modal should close on Cancel click");
        assert(state.activeDay === 1, "Active day should remain Monday (1)");
        assert(wedPianoInput.checked === false, "Wednesday Piano should remain unchecked after cancel");
        assert(state.grid[getGridKey(3, 'piano')] !== true, "State grid should not be updated");
        
        // Click again to test Confirm (Switch to Wednesday)
        wedPianoInput.click();
        await sleep(100);
        
        assert(confirmModal && !confirmModal.classList.contains('hidden'), "Confirm Modal should open again");
        if (confirmYesBtn) confirmYesBtn.click();
        await sleep(100);
        
        assert(confirmModal.classList.contains('hidden'), "Confirm modal should close on Confirm click");
        assert(state.activeDay === 3, "Active day should have switched to Wednesday (3)");
        
        // Verify Wednesday is now the active column in UI
        const wedHeader = document.querySelector('.day-header[data-day="3"]');
        assert(wedHeader.classList.contains('active-day'), "Wednesday header should have active-day class");
        
        // Verify Wednesday Piano is checked in UI and State
        const wedPianoInputAfterSwitch = document.querySelector('input[data-day="3"][data-task="piano"]');
        assert(wedPianoInputAfterSwitch.checked === true, "Wednesday Piano should be checked in UI after switch");
        assert(state.grid[getGridKey(3, 'piano')] === true, "Wednesday Piano should be checked in State after switch");
        
        // Verify Back to Today quick pill functionality
        const backToTodayBtn = document.getElementById('back-to-today-btn');
        const todayRealDay = window.__app_state__.timezoneOffset !== undefined ? 
          new Date(new Date().toLocaleString("en-US", {timeZone: "UTC"})).getDay() : new Date().getDay();
        if (state.activeDay !== todayRealDay && backToTodayBtn) {
          assert(!backToTodayBtn.classList.contains('hidden'), "Back to Today pill should be visible when off today");
          backToTodayBtn.click();
          await sleep(100);
          assert(window.__app_state__.activeDay === todayRealDay, "Clicking Back to Today pill should restore activeDay to real today");
          assert(backToTodayBtn.classList.contains('hidden'), "Back to Today pill should hide once returned to today");
        }

        // Clean up
        window.__test_helpers__.resetState();
        await sleep(100);
        state = window.__app_state__;
      }
      }

      if (__shouldRun('19')) {
      // 19. Test Case 19: Star Vault Display Order
      console.log("Running Test Case 19: Star Vault Display Order...");
      {
        window.__test_helpers__.resetState();
        await sleep(50);
        state = window.__app_state__;

        // Manually inject 3 stars from a past week
        state.starVault.earnedDates = ["2026-07-06", "2026-07-07", "2026-07-08"];
        saveState();

        // Start a new week (weekStartDate = 2026-07-12)
        state.weekStartDate = "2026-07-12";
        saveState();

        // Earn stars out of order: Tuesday (day 2, 2026-07-14) first, then Monday (day 1, 2026-07-13)
        const tasks = state.tasks || [];
        
        // Complete Tuesday (day 2)
        tasks.forEach(task => {
          state.grid[getGridKey(2, task.id)] = true;
        });
        saveState();
        window.__test_helpers__.syncVaultStarsWithGrid();
        await sleep(50);

        // Complete Monday (day 1)
        tasks.forEach(task => {
          state.grid[getGridKey(1, task.id)] = true;
        });
        saveState();
        window.__test_helpers__.syncVaultStarsWithGrid();
        
        // Render
        window.__test_helpers__.renderVault();
        await sleep(100);

        // Verify state has 5 stars in correct chronological order
        assert(state.starVault.earnedDates.length === 5, "Vault should contain 5 stars");
        
        const stars = getStarsFromDates(state.starVault.earnedDates);
        assert(stars.length === 5, "getStarsFromDates should return 5 stars");
        assert(stars[0].date === "2026-07-06", "1st star should be 2026-07-06");
        assert(stars[1].date === "2026-07-07", "2nd star should be 2026-07-07");
        assert(stars[2].date === "2026-07-08", "3rd star should be 2026-07-08");
        assert(stars[3].date === "2026-07-13", "4th star should be 2026-07-13 (Monday)");
        assert(stars[4].date === "2026-07-14", "5th star should be 2026-07-14 (Tuesday)");

        // Verify DOM slots
        const slots = document.querySelectorAll('.vault-star-slot');
        assert(slots.length >= 5, "Should have at least 5 slots");
        
        assert(!slots[0].classList.contains('empty'), "Slot 0 should not be empty");
        assert(!slots[1].classList.contains('empty'), "Slot 1 should not be empty");
        assert(!slots[2].classList.contains('empty'), "Slot 2 should not be empty");
        assert(!slots[3].classList.contains('empty'), "Slot 3 should not be empty");
        assert(!slots[4].classList.contains('empty'), "Slot 4 should not be empty");
        assert(slots[5].classList.contains('empty'), "Slot 5 should be empty");

        // Clean up
        window.__test_helpers__.resetState();
        await sleep(100);
        state = window.__app_state__;
      }
      }

      if (__shouldRun('20')) {
      // 20. Test Case 20: Task Instructions Guide Modal
      console.log("Running Test Case 20: Task Instructions Guide Modal...");
      {
        window.__test_helpers__.resetState();
        await sleep(50);
        state = window.__app_state__;

        // 20.1 Verify Guide button exists
        const openGuideBtn = document.getElementById('open-guide-btn');
        assert(openGuideBtn !== null, "Guide button should exist in column header");

        // 20.2 Click Guide button and verify modal opens
        openGuideBtn.click();
        await sleep(100);
        const guideModal = document.getElementById('guide-modal');
        assert(guideModal && !guideModal.classList.contains('hidden'), "Guide modal should be visible after click");

        // 20.3 Verify default instructions are rendered in the DOM
        const items = document.querySelectorAll('.guide-item');
        assert(items.length === 5, "Should display exactly 5 task items in the guide");
        
        // Find Piano Practice in guide
        const pianoItem = Array.from(items).find(el => el.querySelector('.guide-item-name').textContent === 'Piano Practice');
        assert(pianoItem !== undefined, "Piano Practice should be in the guide list");
        assert(pianoItem.querySelector('.guide-item-instructions').textContent === 'Play all pieces 3x and work on hard parts.', 
          "Piano Practice instructions should match defaults");

        // Find Reading Time in guide
        const readingItem = Array.from(items).find(el => el.querySelector('.guide-item-name').textContent === 'Reading Time');
        assert(readingItem !== undefined, "Reading Time should be in the guide list");
        assert(readingItem.querySelector('.guide-item-instructions').textContent === '15min reading out loud w/30s summary.',
          "Reading Time instructions should match defaults");

        // 20.4 Close guide modal
        const closeGuideBtn = document.getElementById('close-guide-modal-btn');
        assert(closeGuideBtn !== null, "Close Guide button should exist");
        closeGuideBtn.click();
        await sleep(100);
        assert(guideModal.classList.contains('hidden'), "Guide modal should be hidden after closing");

        // 20.5 Test Admin Panel integration
        // Open Admin Panel
        const adminBtn = document.getElementById('admin-btn');
        adminBtn.click();
        await sleep(100);
        
        // Enter password
        const passwordInput = document.getElementById('password-input');
        const passwordSubmit = document.getElementById('password-submit-btn');
        passwordInput.value = window.__test_helpers__.ADMIN_PASSWORD;
        passwordSubmit.click();
        await sleep(100);

        const adminModal = document.getElementById('admin-modal');
        assert(adminModal && !adminModal.classList.contains('hidden'), "Admin modal should be open");

        // Locate Piano instructions input in Admin Panel
        const adminTaskItems = document.querySelectorAll('.admin-task-item');
        const pianoAdminItem = Array.from(adminTaskItems).find(el => el.querySelector('.task-name-input').value === 'Piano Practice');
        assert(pianoAdminItem !== undefined, "Piano Practice task item should exist in Admin Panel");
        
        const pianoInstInput = pianoAdminItem.querySelector('.task-instructions-input');
        assert(pianoInstInput !== null, "Piano Practice instructions input should exist in Admin Panel");
        assert(pianoInstInput.value === 'Play all pieces 3x and work on hard parts.', "Admin input value should match current instructions");

        // Change instructions
        pianoInstInput.value = "New custom piano instructions!";
        
        // Mock alert
        let alertMsg = "";
        const originalAlert = window.alert;
        window.alert = (msg) => { alertMsg = msg; };

        // Save tasks
        const saveBtn = document.getElementById('admin-save-tasks-btn');
        saveBtn.click();
        await sleep(100);

        const notifModals = document.querySelectorAll('.notif-modal');
        const saveNotifModal = notifModals[notifModals.length - 1];
        assert(saveNotifModal !== undefined && saveNotifModal !== null, "Custom notification modal should appear after saving activities");
        assert(saveNotifModal.textContent.includes("Activities saved successfully"), "Should display save confirmation in modal");
        const notifCloseBtn = saveNotifModal.querySelector('.notif-close-btn');
        if (notifCloseBtn) notifCloseBtn.click();
        saveNotifModal.remove();
        await sleep(100);

        // Close admin panel
        const closeAdminBtn = document.getElementById('close-admin-modal-btn');
        closeAdminBtn.click();
        await sleep(100);

        // Open Guide again and verify updated instructions are rendered
        openGuideBtn.click();
        await sleep(100);
        
        const itemsUpdated = document.querySelectorAll('.guide-item');
        const pianoItemUpdated = Array.from(itemsUpdated).find(el => el.querySelector('.guide-item-name').textContent === 'Piano Practice');
        assert(pianoItemUpdated !== undefined, "Piano Practice should exist in guide");
        assert(pianoItemUpdated.querySelector('.guide-item-instructions').textContent === 'New custom piano instructions!', 
          "Guide should display updated instructions");

        // Close guide
        closeGuideBtn.click();
        await sleep(100);

        // Clean up
        window.__test_helpers__.resetState();
        await sleep(100);
        state = window.__app_state__;
      }
      }

      if (__shouldRun('21')) {
      // 21. Test Week Start Day Setting & Dynamic Headers
      console.log("Running Test Case 21: Week Start Day Setting & Dynamic Headers...");
      {
        // Open Admin Panel
        const adminBtn = document.getElementById('admin-btn');
        adminBtn.click();
        await sleep(100);
        
        const passwordInput = document.getElementById('password-input');
        const passwordSubmit = document.getElementById('password-submit-btn');
        passwordInput.value = window.__test_helpers__.ADMIN_PASSWORD;
        passwordSubmit.click();
        await sleep(100);

        const adminModal = document.getElementById('admin-modal');
        assert(adminModal && !adminModal.classList.contains('hidden'), "Admin modal should be open");

        const select = document.getElementById('admin-week-start-select');
        assert(select !== null, "Week Start Day select should exist");
        assert(select.value === '0', "Default value should be 0 (Sunday)");

        // Change to Friday (5)
        select.value = '5';
        select.dispatchEvent(new Event('change'));
        await sleep(100);

        // Verify confirm modal opens
        const confirmModal = document.getElementById('confirm-modal');
        assert(confirmModal && !confirmModal.classList.contains('hidden'), "Confirm Modal should open on start day change");

        // Click Cancel first
        const confirmNoBtn = document.getElementById('confirm-no-btn');
        confirmNoBtn.click();
        await sleep(100);

        assert(select.value === '0', "Select value should revert to 0 after cancel");
        assert(state.weekStartDay === 0, "State weekStartDay should remain 0");

        // Change to Friday again and confirm
        select.value = '5';
        select.dispatchEvent(new Event('change'));
        await sleep(100);

        const confirmYesBtn = document.getElementById('confirm-yes-btn');
        confirmYesBtn.click();
        await sleep(100);

        const statusBadge = document.getElementById("admin-week-start-status");
        assert(statusBadge !== null, "admin-week-start-status badge should exist");
        assert(!statusBadge.classList.contains("hidden"), "admin-week-start-status should be visible after applying change");
        assert(statusBadge.textContent.includes("Schedule Updated!"), "Status badge should display Schedule Updated!");

        // Rollover to new Friday cycle via resetWeekGrid
        window.__test_helpers__.resetWeekGrid(false);
        await sleep(100);

        state = window.__app_state__; // Refresh reference after reset
        assert(state.weekStartDay === 5, "State weekStartDay should be updated to 5");

        // Verify UI Headers are updated
        const headers = document.querySelectorAll('.day-header');
        const expectedHeaders = ['FRI', 'SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU'];
        headers.forEach((th, index) => {
          assert(th.textContent === expectedHeaders[index], `Header ${index} should be ${expectedHeaders[index]}, got ${th.textContent}`);
          assert(parseInt(th.dataset.day) === index, `Header ${index} data-day should be ${index}`);
        });

        // Now test the warning path when there is weekly progress
        // Close admin first to test complete user flow
        const closeAdminBtn = document.getElementById('close-admin-modal-btn');
        closeAdminBtn.click();
        await sleep(100);
        
        // Select rewards (needed to check boxes)
        const rewardSelect = document.getElementById('reward-select');
        const megaRewardSelect = document.getElementById('mega-reward-select');
        rewardSelect.value = "Blanket Fort";
        rewardSelect.dispatchEvent(new Event('change'));
        megaRewardSelect.value = "Dessert Outing";
        megaRewardSelect.dispatchEvent(new Event('change'));
        await sleep(50);
        
        // Check a task to make progress (must match state.activeDay to avoid switch day confirm dialog)
        const targetDataDay = (state.activeDay - 5 + 7) % 7;
        const targetCheckbox = document.querySelector(`input[data-day="${targetDataDay}"][data-task="piano"]`);
        assert(targetCheckbox !== null, `Checkbox for day index ${targetDataDay} should exist`);
        targetCheckbox.click();
        await sleep(100);
        
        state = window.__app_state__;
        assert(Object.keys(state.grid).length > 0, "Grid should have progress");
        
        // Re-open Admin Panel
        adminBtn.click();
        await sleep(100);
        
        const passwordInput2 = document.getElementById('password-input');
        const passwordSubmit2 = document.getElementById('password-submit-btn');
        passwordInput2.value = window.__test_helpers__.ADMIN_PASSWORD;
        passwordSubmit2.click();
        await sleep(100);
        
        // Change back to Sunday (0)
        select.value = '0';
        select.dispatchEvent(new Event('change'));
        await sleep(100);
        
        // Verify detailed warning modal is shown
        assert(confirmModal && !confirmModal.classList.contains('hidden'), "Warning Confirm Modal should open");
        const confirmDetail = confirmModal.querySelector('.confirm-detail');
        assert(confirmDetail !== null, "Should render detailed HTML warning when progress exists");
        
        // Confirm change
        confirmYesBtn.click();
        await sleep(100);
        
        if (window.__app_state__.pendingWeekStartDate) {
          window.__test_helpers__.resetWeekGrid(false);
          await sleep(100);
        }

        state = window.__app_state__;
        assert(state.weekStartDay === 0, "State weekStartDay should be updated to 0");
        assert(Object.keys(state.grid).length > 0, "Grid should NOT be reset after mid-week start day change");
        
        // Close admin panel
        closeAdminBtn.click();
        await sleep(100);

        // Clean up (reset back to Sunday start)
        window.__test_helpers__.resetState();
        await sleep(100);
        state = window.__app_state__;
      }
      }

      if (__shouldRun('22')) {
      // 22. Test Streak Calculation with Friday Start
      console.log("Running Test Case 22: Streak Calculation with Friday Start...");
      {
        // Setup state with Friday start
        const template = window.__test_helpers__.loadState ? getDefaultStateTemplate() : {}; // getDefaultStateTemplate is imported
        template.weekStartDay = 5; // Friday
        template.weekStartDate = '2026-07-17'; // A Friday
        
        // Empty grid and vault
        template.grid = {};
        template.starVault = { earnedDates: [], totalTraded: 0 };
        
        // We need to use state.js replaceState but we don't have it direct?
        // Wait, tests.js doesn't import replaceState.
        // But app.js test helpers has resetState which loads default.
        // We can just modify the state in place and save it?
        // Yes, we have window.__app_state__ (which is state).
        // Let's modify it.
        state.weekStartDay = 5;
        state.weekStartDate = '2026-07-17';
        state.grid = {};
        state.starVault = { earnedDates: [], totalTraded: 0 };
        
        saveState(); // Imported from state.js
        window.__test_helpers__.renderState(true);
        await sleep(100);

        // Complete Day 0 (Column 0, which is Friday 2026-07-17)
        const tasks = state.tasks || [];
        tasks.forEach(task => {
          state.grid[getGridKey(0, task.id)] = true;
        });
        
        window.__test_helpers__.syncVaultStarsWithGrid();
        saveState();
        window.__test_helpers__.renderState(false);
        await sleep(100);

        // Verify Friday is in earnedDates
        assert(state.starVault.earnedDates.includes('2026-07-17'), "Friday 2026-07-17 should be in earnedDates");

        // Complete Day 1 (Column 1, which is Saturday 2026-07-18)
        tasks.forEach(task => {
          state.grid[getGridKey(1, task.id)] = true;
        });
        window.__test_helpers__.syncVaultStarsWithGrid();
        saveState();
        window.__test_helpers__.renderState(false);
        await sleep(100);

        // Verify Saturday is in earnedDates
        assert(state.starVault.earnedDates.includes('2026-07-18'), "Saturday 2026-07-18 should be in earnedDates");

        // Verify streak in Vault
        const stars = getStarsFromDates(state.starVault.earnedDates); // Imported from vault.js
        assert(stars.length === 2, "Should have 2 stars");
        assert(stars[0].date === '2026-07-17' && stars[0].streakDay === 1 && stars[0].color === 'yellow', "Day 1 should be yellow, streak 1");
        assert(stars[1].date === '2026-07-18' && stars[1].streakDay === 2 && stars[1].color === 'yellow', "Day 2 should be yellow, streak 2");

        // Clean up
        window.__test_helpers__.resetState();
        await sleep(100);
        state = window.__app_state__;
      }
      }

      if (__shouldRun('23')) {
      // 23. Test Admin Profiles List Rendering & Deletion Flow
      console.log("Running Test Case 23: Admin Profiles List Rendering & Deletion Flow...");
      {
        const helpers = window.__test_helpers__;
        
        // Mock profiles
        helpers.setProfilesList([
          { id: 'profile_1', name: 'Test Child 1', avatarId: '25' },
          { id: 'profile_2', name: 'Test Child 2', avatarId: '6' }
        ]);
        
        helpers.renderAdminProfilesList();
        
        const container = document.getElementById('admin-profiles-list');
        assert(container, "Profiles list container should exist in DOM");
        const items = container.querySelectorAll('.admin-profile-item');
        assert(items.length === 2, `Should render exactly 2 profile items, got ${items.length}`);
        
        assert(items[0].querySelector('.admin-profile-name').textContent.includes('Test Child 1'), "First profile name should match");
        assert(items[1].querySelector('.admin-profile-name').textContent.includes('Test Child 2'), "Second profile name should match");
        
        // Mock delete database call
        let deletedProfileId = null;
        helpers.setDeleteChildProfileMock((id) => {
          deletedProfileId = id;
          return Promise.resolve();
        });
        
        // Sim click delete for profile_1
        // Delete child lives in Admin › Data › "Delete or reset data" (§8 F4), not on the row.
        assert(!items[0].querySelector('.delete-profile-btn'), "Family rows no longer carry a Delete button");
        const deleteBtn = pickChildToDelete('profile_1');
        assert(deleteBtn.dataset.id === 'profile_1' && !deleteBtn.disabled, "Choosing a child arms the one Delete child button");
        assert(deleteBtn, "Delete button should exist for Test Child 1");
        deleteBtn.click();
        
        // Check confirmation modal layout
        const confirmModal = document.getElementById('confirm-modal');
        assert(confirmModal && !confirmModal.classList.contains('hidden'), "Confirm Modal should be open on delete click");
        
        const confirmYesBtn = document.getElementById('confirm-yes-btn');
        const confirmNoBtn = document.getElementById('confirm-no-btn');
        
        // Check UX updates: Delete/Cancel texts
        assert(confirmYesBtn.textContent === "Delete 🗑️", `Yes button text should be Delete, got ${confirmYesBtn.textContent}`);
        assert(confirmNoBtn.textContent === "Cancel", `No button text should be Cancel, got ${confirmNoBtn.textContent}`);
        assert(confirmYesBtn.classList.contains('danger'), "Yes button should have pixel-btn danger class (Red)");
        
        // Confirm deletion
        confirmYesBtn.click();
        await sleep(100);
        
        assert(deletedProfileId === 'profile_1', `Mock delete should have been called with profile_1, got ${deletedProfileId}`);
        
        // Clean up
        helpers.setProfilesList([]);
        helpers.setDeleteChildProfileMock(null); // Restore original
        helpers.renderAdminProfilesList();
      }
      }

      if (__shouldRun('24')) {
      // 24. Test Cloud Export & Import UI wiring
      console.log("Running Test Case 24: Cloud Export & Import UI wiring...");
      {
        const helpers = window.__test_helpers__;
        
        // Mock Clipboard
        let clipboardContent = null;
        const originalClipboard = navigator.clipboard;
        Object.defineProperty(navigator, 'clipboard', {
          value: {
            writeText: (text) => {
              clipboardContent = text;
              return Promise.resolve();
            }
          },
          configurable: true,
          writable: true
        });
        
        // Mock appCallbacks
        let exportCalled = false;
        let importCalledWith = null;
        
        const mockFamilyData = {
          profiles: {
            kepler_1234: { name: "Kepler", avatarId: "25", state: { version: 12 } }
          }
        };
        
        helpers.setExportCloudDataMock(() => {
          exportCalled = true;
          return Promise.resolve(mockFamilyData);
        });
        
        helpers.setImportCloudDataMock((data) => {
          importCalledWith = data;
          return Promise.resolve();
        });
        
        // Mock the restore dialog to return the export string
        helpers.setReadBackupCodeMock(() => JSON.stringify(mockFamilyData));
        
        // Sim click Cloud Export
        const cloudExportBtn = document.getElementById('admin-cloud-export-btn');
        assert(cloudExportBtn, "Cloud Export button should exist");
        
        cloudExportBtn.click();
        await sleep(100);
        
        assert(exportCalled, "exportCloudData callback should have been called");
        assert(clipboardContent === JSON.stringify(mockFamilyData), "Clipboard content should match mock family data");
        
        // Sim click Cloud Import
        const cloudImportBtn = document.getElementById('admin-cloud-import-btn');
        assert(cloudImportBtn, "Cloud Import button should exist");
        
        cloudImportBtn.click();
        await sleep(100);
        
        // Custom confirm modal should be open
        const confirmModal = document.getElementById('confirm-modal');
        assert(confirmModal && !confirmModal.classList.contains('hidden'), "Confirm Modal should be open on import click");
        
        const confirmYesBtn = document.getElementById('confirm-yes-btn');
        assert(confirmYesBtn, "Confirm Yes button should exist");
        confirmYesBtn.click();
        await sleep(100);
        
        assert(importCalledWith !== null, "importCloudData callback should have been called");
        assert(JSON.stringify(importCalledWith) === JSON.stringify(mockFamilyData), "Imported data should match mock family data");
        
        // Clean up
        Object.defineProperty(navigator, 'clipboard', {
          value: originalClipboard,
          configurable: true
        });
        helpers.setExportCloudDataMock(null);
        helpers.setImportCloudDataMock(null);
        restoreMocks();
      }
      }

      if (__shouldRun('25')) {
      console.log("Running Test Case 25: Profile Modal Click-Outside Cancellation...");
      {
        const helpers = window.__test_helpers__;
        const profileSelectModal = document.getElementById('profile-select-modal');
        const switchProfileBtn = document.getElementById('switch-profile-btn');
        const appContainer = document.querySelector('.app-container');

        // Reset UI to clean state
        profileSelectModal.classList.add('hidden');
        appContainer.style.filter = 'none';
        appContainer.style.pointerEvents = 'auto';

        // 1. Click outside when active profile IS set -> modal should close
        helpers.setActiveProfileId('kepler_1234');
        switchProfileBtn.click();
        await sleep(100);
        
        assert(profileSelectModal.classList.contains('hidden') === false, "Profile select modal should open on switch profile click");
        assert(appContainer.style.filter === 'blur(10px)', "App container should be blurred when modal is open");

        // Simulate click outside (clicking the backdrop element directly)
        profileSelectModal.click();
        await sleep(100);

        assert(profileSelectModal.classList.contains('hidden') === true, "Profile select modal should close on click outside if profile is active");
        assert(appContainer.style.filter === 'none', "App container should unblur after modal closes");

        // 2. Click outside when active profile is NOT set -> modal should NOT close
        helpers.setActiveProfileId(null);
        switchProfileBtn.click();
        await sleep(100);

        assert(profileSelectModal.classList.contains('hidden') === false, "Profile select modal should open");

        // Simulate click outside
        profileSelectModal.click();
        await sleep(100);

        assert(profileSelectModal.classList.contains('hidden') === false, "Profile select modal should remain open on click outside if no profile is active");
        assert(appContainer.style.filter === 'blur(10px)', "App container should remain blurred");

        // Clean up
        profileSelectModal.classList.add('hidden');
        appContainer.style.filter = 'none';
        appContainer.style.pointerEvents = 'auto';
        helpers.setActiveProfileId(null);
      }
      }

      if (__shouldRun('26')) {
      console.log("Running Test Case 26: Auto-Switch Profile on Restore/Delete...");
      {
        const helpers = window.__test_helpers__;
        const profileSelectModal = document.getElementById('profile-select-modal');
        const appContainer = document.querySelector('.app-container');

        // Set up initial condition: active profile is 'profile_1'
        helpers.setActiveProfileId('profile_1');
        profileSelectModal.classList.add('hidden');
        appContainer.style.filter = 'none';
        appContainer.style.pointerEvents = 'auto';

        // Trigger a profiles update where 'profile_1' STILL EXISTS (normal update)
        // Nothing should change (active profile remains 'profile_1', modal hidden)
        helpers.triggerProfilesUpdate([
          { id: 'profile_1', name: 'Test Child 1', avatarId: '25' },
          { id: 'profile_2', name: 'Test Child 2', avatarId: '6' }
        ]);
        assert(helpers.getActiveProfileId() === 'profile_1', "Active profile should remain profile_1");
        assert(profileSelectModal.classList.contains('hidden') === true, "Modal should remain hidden");

        // Trigger a profiles update where 'profile_1' is MISSING but other profiles exist (overwrite/delete scenario)
        // It should auto-switch to the first available profile ('profile_2')
        helpers.triggerProfilesUpdate([
          { id: 'profile_2', name: 'Test Child 2', avatarId: '6' },
          { id: 'profile_3', name: 'Test Child 3', avatarId: '25' }
        ]);
        await sleep(100);
        assert(helpers.getActiveProfileId() === 'profile_2', `Active profile should auto-switch to profile_2, got ${helpers.getActiveProfileId()}`);
        assert(profileSelectModal.classList.contains('hidden') === true, "Modal should remain hidden because a valid profile was auto-selected");

        // Trigger a profiles update where NO profiles exist (all deleted scenario)
        // It should clear active profile and force open the profile selection modal
        helpers.triggerProfilesUpdate([]);
        await sleep(100);
        assert(helpers.getActiveProfileId() === null, "Active profile should be cleared (null)");
        assert(profileSelectModal.classList.contains('hidden') === false, "Profile select modal should force open");
        assert(appContainer.style.filter === 'blur(10px)', "App container should be blurred");

        // Clean up
        profileSelectModal.classList.add('hidden');
        appContainer.style.filter = 'none';
        appContainer.style.pointerEvents = 'auto';
        helpers.setActiveProfileId(null);
      }
      }

      if (__shouldRun('27')) {
      console.log("Running Test Case 27: Wipe All Progress UI wiring...");
      {
        const helpers = window.__test_helpers__;
        
        // Open Admin Panel
        const adminBtn = document.getElementById('admin-btn');
        adminBtn.click();
        await sleep(100);
        
        const passwordInput = document.getElementById('password-input');
        const passwordSubmit = document.getElementById('password-submit-btn');
        passwordInput.value = helpers.ADMIN_PASSWORD;
        passwordSubmit.click();
        await sleep(100);

        const adminModal = document.getElementById('admin-modal');
        assert(adminModal && !adminModal.classList.contains('hidden'), "Admin modal should be open");

        // Mock wipeData and reload
        let wipeCalled = false;
        let reloadCalled = false;
        
        helpers.setWipeDataMock(async () => {
          wipeCalled = true;
        });
        helpers.setReloadMock(() => {
          reloadCalled = true;
        });

        // Sim click Wipe All Progress
        const wipeBtn = document.getElementById('admin-wipe-btn');
        assert(wipeBtn !== null, "Wipe button should exist");
        
        wipeBtn.click();
        await sleep(100);

        // Custom confirm modal should be open
        const confirmModal = document.getElementById('confirm-modal');
        assert(confirmModal && !confirmModal.classList.contains('hidden'), "Confirm Modal should be open on wipe click");
        assert(confirmModal.querySelector('#confirm-title').textContent.includes("Wipe All Progress"), "Confirm title should match");

        const confirmYesBtn = document.getElementById('confirm-yes-btn');
        assert(confirmYesBtn, "Confirm Yes button should exist");
        confirmYesBtn.click();
        await sleep(100);

        assert(wipeCalled === true, "wipeData callback should have been called");
        assert(reloadCalled === true, "reload callback should have been called");

        // Clean up
        helpers.setWipeDataMock(null);
        helpers.setReloadMock(null);
        
        // Close admin modal if still open (it should be since reload was mocked to no-op)
        const closeAdminBtn = document.getElementById('close-admin-modal-btn');
        if (closeAdminBtn) closeAdminBtn.click();
        await sleep(100);
      }
      }

      if (__shouldRun('89')) {
      console.log("Running Test Case 89: Wipe All Progress resets only the active child & Chart Style placeholder is inert...");
      {
        const helpers = window.__test_helpers__;
        const snapshot = JSON.parse(JSON.stringify(window.__app_state__));

        // --- A. Pure builder: progress resets, identity + parent config survive ---
        const current = JSON.parse(JSON.stringify(window.__app_state__));
        current.childName = 'Wipe Kid';
        current.tasks = [{ id: 'piano', name: 'Piano Only', emoji: '🎹', concept: 'x', instructions: 'y', active: true, createdAt: '2026-07-01', deletedAt: null }];
        current.weeklyRewardOptions = [{ value: 'Custom Weekly', text: 'Custom Weekly' }];
        current.megaRewardOptions = [{ value: 'Custom Mega', text: 'Custom Mega' }];
        current.weekStartDay = 3;
        current.timezoneOffset = 'America/New_York';
        current.idleTimeout = 5;
        current.parentGraceMinutes = 5;
        current.lockPastDays = true;
        current.volume = 20;
        current.grid = { '2026-01-01-piano': true };
        current.excused = { '2026-01-02-piano': 'rest' };
        current.weeklyHistory = { '2026-01-01': { weekStartDay: 0 } };
        current.collectedBadges = [25];
        current.starVault = { earnedDates: ['2026-01-01'], totalTraded: 2 };
        current.megaWeeks = 3;
        current.pendingWeekStartDay = 2;
        Object.values(current.partnersData).forEach(p => { p.level = 9; p.xp = 50; });

        const wiped = StateModule.buildWipedChildState(current);
        assert(wiped.version === window.__test_helpers__.LATEST_SCHEMA_VERSION, `Wiped state should be fully migrated (v${window.__test_helpers__.LATEST_SCHEMA_VERSION}), got v${wiped.version}`);
        assert(wiped.childName === 'Wipe Kid', "childName must survive the wipe");
        assert(wiped.tasks.length === 1 && wiped.tasks[0].name === 'Piano Only', "Custom activities must survive the wipe");
        assert(wiped.weeklyRewardOptions[0].text === 'Custom Weekly', "Weekly reward options must survive");
        assert(wiped.megaRewardOptions[0].text === 'Custom Mega', "Mega reward options must survive");
        assert(wiped.weekStartDay === 3 && wiped.timezoneOffset === 'America/New_York', "Schedule settings must survive");
        assert(wiped.idleTimeout === 5 && wiped.parentGraceMinutes === 5 && wiped.lockPastDays === true, "Parent settings must survive");
        assert(wiped.volume === 20, "Volume must survive");
        assert(Object.keys(wiped.grid).length === 0, "Grid progress must reset");
        assert(Object.keys(wiped.excused).length === 0, "Exceptions must reset");
        assert(Object.keys(wiped.weeklyHistory).length === 0, "Weekly history must reset");
        assert(wiped.collectedBadges.length === 0, "Badges must reset");
        assert(wiped.starVault.earnedDates.length === 0 && wiped.starVault.totalTraded === 0, "Star Vault must reset");
        assert(wiped.megaWeeks === 0, "Mega weeks must reset");
        assert(wiped.pendingWeekStartDay === undefined, "A pending schedule transition must not survive");
        assert(Object.values(wiped.partnersData).every(p => p.level === 1 && p.xp === 0), "All partners must return to level 1 / 0 XP");
        assert(new Date(wiped.weekStartDate + 'T00:00:00').getDay() === 3, `weekStartDate must re-anchor to the preserved start day, got ${wiped.weekStartDate}`);
        wiped.tasks[0].name = 'Mutated';
        assert(current.tasks[0].name === 'Piano Only', "Preserved fields must be deep copies, not shared references");

        // --- B. Real UI path (setWipeDataMock(null) must restore the real wipe) ---
        helpers.setWipeDataMock(null);
        let reloadCalled = false;
        helpers.setReloadMock(() => { reloadCalled = true; });

        const live = window.__app_state__;
        live.childName = 'Wipe Kid';
        live.grid = { '2026-01-01-piano': true };
        live.collectedBadges = [25];
        live.idleTimeout = 5;
        StateModule.saveState();

        document.getElementById('admin-btn').click();
        await sleep(100);
        document.getElementById('password-input').value = helpers.ADMIN_PASSWORD;
        document.getElementById('password-submit-btn').click();
        await sleep(100);

        const wipeBtnEl = document.getElementById('admin-wipe-btn');
        assert(wipeBtnEl.textContent.trim() === "Reset This Child's Progress", `Wipe button label should state its per-child scope, got "${wipeBtnEl.textContent.trim()}"`);
        wipeBtnEl.click();
        await sleep(100);
        const confirmModal = document.getElementById('confirm-modal');
        assert(!confirmModal.classList.contains('hidden'), "Wipe confirm should open");
        assert(confirmModal.querySelector('#confirm-title').textContent.includes("Wipe All Progress"), "Wipe confirm title unchanged");
        const confirmText = confirmModal.textContent;
        assert(confirmText.includes("Wipe Kid") && confirmText.includes("other children are not affected"), "Wipe confirm must name the child and say siblings are unaffected");
        const yesBtn = document.getElementById('confirm-yes-btn');
        assert(yesBtn.textContent.includes("Reset Wipe Kid"), `Wipe CTA should name the child, got "${yesBtn.textContent}"`);
        yesBtn.click();
        await sleep(150);

        const after = window.__app_state__;
        assert(reloadCalled === true, "Reload should follow a successful wipe");
        assert(Object.keys(after.grid).length === 0 && after.collectedBadges.length === 0, "Real wipe must reset the active child's progress");
        assert(after.childName === 'Wipe Kid' && after.idleTimeout === 5, "Real wipe must keep identity and settings");

        helpers.setReloadMock(null);
        const closeBtn = document.getElementById('close-admin-modal-btn');
        if (closeBtn) closeBtn.click();
        await sleep(80);

        // --- C. Chart Style control: live, enabled, defaults to 'standard' (see TC128 for full Big Buttons coverage) ---
        const placeholder = document.getElementById('admin-chart-style-placeholder');
        assert(placeholder !== null, "Chart Style card should exist in the admin panel");
        assert(!placeholder.hasAttribute('aria-disabled'), "Chart Style card should no longer be aria-disabled");
        assert(placeholder.querySelector('.coming-soon-tag') === null, "Coming soon tag should be removed");
        const radios = [...placeholder.querySelectorAll('input[name="admin-chart-style"]')];
        assert(radios.length === 2 && radios.every(r => !r.disabled), "Both chart style options must be enabled");
        const standard = radios.find(r => r.value === 'standard');
        const big = radios.find(r => r.value === 'big-buttons');
        assert(standard.checked && !big.checked, "Standard (5+) should be selected by default");
        assert((window.__app_state__.chartStyle || 'standard') === 'standard', "Default chartStyle must be 'standard'");
        assert(placeholder.querySelectorAll('[style]').length === 0, "Chart Style card must have zero inline styles (UX Rule 8)");

        // Restore the pre-test state
        StateModule.replaceState(snapshot);
        StateModule.saveState();
        helpers.renderState(true);
        await sleep(80);
      }
      }

      if (__shouldRun('28')) {
      console.log("Running Test Case 28: Keep exceptions on Week Start Day change (date-keyed)...");
      {
        const helpers = window.__test_helpers__;
        let state = window.__app_state__;

        // Reset state
        helpers.resetState();
        await sleep(100);

        // Ensure weekStartDay is 0 (Sunday)
        state.weekStartDay = 0;
        
        // Resolve dates for mock data
        const baseDateStr = state.weekStartDate;
        const sunDateStr = getDateOfColumn(baseDateStr, 0);
        const monDateStr = getDateOfColumn(baseDateStr, 1);
        const tueDateStr = getDateOfColumn(baseDateStr, 2);

        // Add some exceptions (excused tasks) using date keys
        state.excused = {
          [`${sunDateStr}-piano`]: true,
          [`${tueDateStr}-piano`]: true
        };
        // Add some progress using date keys
        state.grid = {
          [`${monDateStr}-math`]: true
        };
        helpers.renderState(true);
        await sleep(100);

        // Open Admin Panel
        const adminBtn = document.getElementById('admin-btn');
        adminBtn.click();
        await sleep(100);
        
        const passwordInput = document.getElementById('password-input');
        const passwordSubmit = document.getElementById('password-submit-btn');
        passwordInput.value = helpers.ADMIN_PASSWORD;
        passwordSubmit.click();
        await sleep(100);

        const select = document.getElementById('admin-week-start-select');
        assert(select !== null, "Week Start Day select should exist");
        
        // Change to Friday (5)
        select.value = '5';
        select.dispatchEvent(new Event('change'));
        await sleep(100);

        // Verify confirm modal opens (no checkbox verified here as it was removed)
        const confirmModal = document.getElementById('confirm-modal');
        assert(confirmModal && !confirmModal.classList.contains('hidden'), "Confirm Modal should open");

        // Confirm
        const confirmYesBtn = document.getElementById('confirm-yes-btn');
        confirmYesBtn.click();
        await sleep(100);

        window.__test_helpers__.resetWeekGrid(false);
        await sleep(100);
        state = window.__app_state__;

        // Verify state
        assert(state.weekStartDay === 5, "Week start day should be 5 (Friday)");
        
        // In current Sunday cycle, Friday is upcoming getDateOfColumn(baseDateStr, 5)
        assert(state.weekStartDate === getDateOfColumn(baseDateStr, 5) || state.weekStartDate === '2026-08-21', "weekStartDate should match new Friday cycle");

        // Verify exceptions and grid are NOT modified (preserved as-is)
        assert(state.excused[`${sunDateStr}-piano`] === true, "Sunday exception should remain intact");
        assert(state.excused[`${tueDateStr}-piano`] === true, "Tuesday exception should remain intact");
        assert(state.grid[`${monDateStr}-math`] === true, "Monday progress should remain intact");
        
        assert(Object.keys(state.grid).length === 1, "Grid should not be cleared");
        assert(Object.keys(state.excused).length === 2, "Exceptions should not be cleared");

        // Clean up
        helpers.resetState();
        await sleep(100);
        
        // Close admin modal if still open
        const closeAdminBtn = document.getElementById('close-admin-modal-btn');
        if (closeAdminBtn) closeAdminBtn.click();
        await sleep(100);
      }
      }

      if (__shouldRun('29')) {
      console.log("Running Test Case 29: Inactivity Detector / Idle Mode...");
      {
        const helpers = window.__test_helpers__;
        
        // Initially, we should be active (not idle) immediately after reset or interaction
        assert(document.body.classList.contains('idle-mode') === false, "Should not be in idle mode initially");

        // Wait for IDLE_TIMEOUT (200ms in test mode)
        await waitFor(() => document.body.classList.contains('idle-mode'));
        assert(document.body.classList.contains('idle-mode') === true, "Should enter idle mode after timeout");

        // Simulate interaction (click)
        document.dispatchEvent(new MouseEvent('click'));
        await sleep(50); // Small buffer for event handler to run
        assert(document.body.classList.contains('idle-mode') === false, "Should leave idle mode on interaction");

        // Wait again to verify it re-enters idle mode
        await waitFor(() => document.body.classList.contains('idle-mode'));
        assert(document.body.classList.contains('idle-mode') === true, "Should re-enter idle mode after timeout");

        // Clean up: return to active
        document.dispatchEvent(new MouseEvent('click'));
        await sleep(50);
      }
      }

      if (__shouldRun('30')) {
      console.log("Running Test Case 30: Screensaver Inactivity Timeout configuration in Admin Panel...");
      {
        const helpers = window.__test_helpers__;
        let state = window.__app_state__;

        // Reset state
        helpers.resetState();
        await sleep(100);

        // Verify default value is 10
        assert(state.idleTimeout === 10, "Default idleTimeout should be 10");

        // Open Admin Panel
        const adminBtn = document.getElementById('admin-btn');
        adminBtn.click();
        await sleep(100);
        
        const passwordInput = document.getElementById('password-input');
        const passwordSubmit = document.getElementById('password-submit-btn');
        passwordInput.value = helpers.ADMIN_PASSWORD;
        passwordSubmit.click();
        await sleep(100);

        const select = document.getElementById('admin-idle-timeout-select');
        assert(select !== null, "Screensaver idle-timeout select should exist");

        // Verify right-alignment of all 3 admin dropdowns
        const weekSelect = document.getElementById('admin-week-start-select');
        const tzSelect = document.getElementById('admin-timezone-select');
        // They live in the Settings pane (section "today"); hidden panes measure
        // as zero rects and would make the alignment asserts below pass vacuously.
        document.querySelector('.admin-nav-btn[data-admin-section="today"]').click();
        await sleep(50);
        if (weekSelect && tzSelect && select) {
          const rWeek = weekSelect.getBoundingClientRect();
          const rTz = tzSelect.getBoundingClientRect();
          const rIdle = select.getBoundingClientRect();
          assert(rWeek.width > 0, `Settings pane must be visible so the alignment check is real (Week Start width ${rWeek.width})`);
          assert(Math.abs(rWeek.right - rTz.right) < 2, `Week Start (${rWeek.right}) and Timezone (${rTz.right}) should be right-aligned`);
          assert(Math.abs(rTz.right - rIdle.right) < 2, `Timezone (${rTz.right}) and Screensaver (${rIdle.right}) should be right-aligned`);
          assert(Math.abs(rWeek.width - rIdle.width) < 2, "All admin dropdowns should have uniform width");
        }
        assert(select.value === '10', "Select value should be initialized to 10");

        // Change to 5 minutes
        select.value = '5';
        select.dispatchEvent(new Event('change'));
        await sleep(100);

        assert(state.idleTimeout === 5, "state.idleTimeout should update to 5");

        // Change to Never (0)
        select.value = '0';
        select.dispatchEvent(new Event('change'));
        await sleep(100);

        assert(state.idleTimeout === 0, "state.idleTimeout should update to 0");

        // Clean up
        helpers.resetState();
        await sleep(100);

        // Close admin modal if still open
        const closeAdminBtn = document.getElementById('close-admin-modal-btn');
        if (closeAdminBtn) closeAdminBtn.click();
        await sleep(100);
      }
      }

      if (__shouldRun('31')) {
      console.log("Running Test Case 31: Per-child Custom Rewards...");
      {
        const helpers = window.__test_helpers__;
        let state = window.__app_state__;

        // Reset state
        helpers.resetState();
        await sleep(100);

        // Verify state has default reward options
        assert(Array.isArray(state.weeklyRewardOptions), "weeklyRewardOptions should be an array");
        assert(state.weeklyRewardOptions.length > 0, "weeklyRewardOptions should not be empty");
        assert(Array.isArray(state.megaRewardOptions), "megaRewardOptions should be an array");
        assert(state.megaRewardOptions.length > 0, "megaRewardOptions should not be empty");

        // Verify main dropdowns are populated
        const rewardSelect = document.getElementById('reward-select');
        const megaRewardSelect = document.getElementById('mega-reward-select');
        
        const getSelectMainOptionsCount = (select) => {
          return Array.from(select.options).filter(opt => opt.value !== "" && !opt.parentElement.classList.contains('recent-rewards-group')).length;
        };

        assert(getSelectMainOptionsCount(rewardSelect) === state.weeklyRewardOptions.length, "Weekly select should have matching options count");
        assert(getSelectMainOptionsCount(megaRewardSelect) === state.megaRewardOptions.length, "Mega select should have matching options count");

        // Set up mock profile list in test helpers (profile_1 is active)
        const mockProfileId = 'profile_1';
        helpers.setActiveProfileId(mockProfileId);
        helpers.setProfilesList([
          {
            id: mockProfileId,
            name: 'Kepler',
            avatarId: '25',
            state: JSON.parse(JSON.stringify(state))
          }
        ]);

        // Open Admin Panel
        const adminBtn = document.getElementById('admin-btn');
        adminBtn.click();
        await sleep(100);
        
        const passwordInput = document.getElementById('password-input');
        const passwordSubmit = document.getElementById('password-submit-btn');
        passwordInput.value = helpers.ADMIN_PASSWORD;
        passwordSubmit.click();
        await sleep(100);

        // Verify "Rewards" button exists in profile item
        const editRewardsBtn = document.querySelector(`.edit-rewards-btn[data-id="${mockProfileId}"]`);
        assert(editRewardsBtn !== null, "Rewards button should exist for profile");

        // Click Rewards
        editRewardsBtn.click();
        await sleep(100);

        // Active child: the editor opens inline in Admin > Rewards (Phase 4), not the sheet
        const modal = document.getElementById('edit-rewards-modal');
        assert(modal && modal.classList.contains('hidden'), "Active child's Edit Rewards must not open the stacked sheet");
        assert(document.getElementById('rewards-editor').closest('#admin-pane-rewards') !== null, "Editor should be re-parented into the Rewards pane");
        assert(!document.getElementById('admin-pane-rewards').classList.contains('hidden'), "Rewards tab should be shown");

        // Verify lists are populated in modal
        const weeklyList = document.getElementById('weekly-rewards-list');
        const megaList = document.getElementById('mega-rewards-list');
        assert(weeklyList.children.length === state.weeklyRewardOptions.length, "Weekly rewards list in modal should match state count");

        // Add a new reward
        const newWeeklyInput = document.getElementById('new-weekly-reward-input');
        const addWeeklyBtn = document.getElementById('add-weekly-reward-btn');
        newWeeklyInput.value = "🎁 Custom Reward 1";
        addWeeklyBtn.click();
        await sleep(50);
        
        assert(weeklyList.children.length === state.weeklyRewardOptions.length + 1, "List count should increment in modal");

        // Delete first reward in modal list
        const firstDelBtn = weeklyList.querySelector('.delete-reward-btn');
        const originalFirstReward = state.weeklyRewardOptions[0];
        firstDelBtn.click();
        await sleep(50);

        assert(weeklyList.children.length === state.weeklyRewardOptions.length, "List count should return to original after deleting one");

        // Mock save function
        let savedProfileId = null;
        let savedWeekly = null;
        let savedMega = null;
        helpers.setSaveProfileRewardsMock((profileId, weekly, mega) => {
          savedProfileId = profileId;
          savedWeekly = weekly;
          savedMega = mega;
          
          const p = helpers.getProfilesList().find(p => p.id === profileId);
          if (p) {
            p.state.weeklyRewardOptions = weekly;
            p.state.megaRewardOptions = mega;
          }
          return Promise.resolve();
        });

        // Click Save Rewards
        const saveBtn = document.getElementById('edit-rewards-save-btn');
        saveBtn.click();
        await sleep(100);

        // Verify mock save was called
        assert(savedProfileId === mockProfileId, "Save should be called with correct profileId");
        assert(savedWeekly !== null && savedWeekly.some(r => r.text === "🎁 Custom Reward 1"), "Saved list should contain new reward");
        assert(!savedWeekly.some(r => r.value === originalFirstReward.value), "Saved list should NOT contain deleted reward");

        // Verify active state is updated
        assert(state.weeklyRewardOptions.some(r => r.text === "🎁 Custom Reward 1"), "Active state weekly rewards should contain new reward");
        assert(!state.weeklyRewardOptions.some(r => r.value === originalFirstReward.value), "Active state should not have deleted reward");
        assert(state.weeklyRewardOptions.length === savedWeekly.length, "Active state should match saved list length");

        // Verify main select updated its options
        assert(getSelectMainOptionsCount(rewardSelect) === state.weeklyRewardOptions.length, "Weekly select should update options count");

        // Clean up
        helpers.resetState();
        helpers.setSaveProfileRewardsMock(null);
        helpers.setProfilesList([]);
        helpers.setActiveProfileId(null);
        await sleep(100);

        // Close admin modal if still open
        const closeAdminBtn = document.getElementById('close-admin-modal-btn');
        if (closeAdminBtn) closeAdminBtn.click();
        await sleep(100);
      }
      }

      if (__shouldRun('32')) {
      // 32. Test Case 32: Grid Migration (V14 -> V15)
      console.log("Running Test Case 32: Grid Migration (V14 -> V15)...");
      {
        const v14State = {
          version: 14,
          childName: "Kepler",
          weekStartDate: "2026-07-26",
          weekStartDay: 0,
          reward: "Bonus Tablet Time",
          megaReward: "Booster Pack",
          megaWeeks: 1,
          weeklyClaimed: false,
          grid: {
            "0-piano": true,
            "1-math": true,
            "6-reading": true
          },
          excused: {
            "2-piano": true
          },
          tasks: [
            { id: 'piano', name: 'Piano Practice', emoji: '🎹', concept: 'Level up!' },
            { id: 'math', name: 'Math Practice', emoji: '🧮', concept: 'Intellect +1' },
            { id: 'reading', name: 'Reading Time', emoji: '📚', concept: 'Explore new zones!' }
          ]
        };

        const migrated = runMigrations(v14State);

        assert(migrated.version === window.__test_helpers__.LATEST_SCHEMA_VERSION, "Migrated state version should be the latest schema");
        assert(migrated.weeklyHistory !== undefined, "weeklyHistory should be initialized");
        
        assert(migrated.grid["2026-07-26-piano"] === true, "Day 0 piano should migrate to 2026-07-26-piano");
        assert(migrated.grid["2026-07-27-math"] === true, "Day 1 math should migrate to 2026-07-27-math");
        assert(migrated.grid["2026-08-01-reading"] === true, "Day 6 reading should migrate to 2026-08-01-reading");
        assert(migrated.grid["0-piano"] === undefined, "Old grid key 0-piano should be deleted");

        assert(migrated.excused["2026-07-28-piano"] === true, "Day 2 excused piano should migrate to 2026-07-28-piano");

        migrated.tasks.forEach(t => {
          assert(t.active === true, "Tasks should be active by default");
          assert(t.createdAt === "2026-07-01", "Existing tasks should have default createdAt");
          assert(t.deletedAt === null, "Existing tasks should have deletedAt = null");
        });
      }
      }

      if (__shouldRun('33')) {
      // 33. Test Case 33: Historical Paging (Read-Only)
      console.log("Running Test Case 33: Historical Paging (Read-Only)...");
      {
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(100);
        state = window.__app_state__;

        const currentWeekStart = state.weekStartDate;
        const currentWeekDate = new Date(currentWeekStart + 'T00:00:00');
        currentWeekDate.setDate(currentWeekDate.getDate() - 7);
        const pastWeekStart = formatLocalDate(currentWeekDate);
        
        state.weeklyHistory[pastWeekStart] = {
          weekStartDay: 0,
          reward: "Parent Playtime",
          megaReward: "Dessert Outing",
          weeklyClaimed: true,
          badgeId: 4,
          xpEarned: 50
        };
        state.grid[`${pastWeekStart}-piano`] = true;
        helpers.renderState(true);
        await sleep(100);

        const nextBtn = document.getElementById('next-week-btn');
        const prevBtn = document.getElementById('prev-week-btn');
        assert(nextBtn !== null, "Next week button should exist");
        assert(prevBtn !== null, "Prev week button should exist");
        assert(nextBtn.disabled === true, "Next button should be disabled on current week");

        prevBtn.click();
        await sleep(100);

        assert(nextBtn.disabled === false, "Next button should be enabled on historical week");
        
        const checkboxes = document.querySelectorAll('#grid-tbody input[type="checkbox"]');
        assert(checkboxes.length > 0, "Grid checkboxes should be rendered");
        checkboxes.forEach(cb => {
          assert(cb.disabled === true, "Checkboxes must be disabled in past weeks");
        });

        assert(rewardSelect.disabled === true, "Weekly Reward select should be disabled in history");
        assert(megaRewardSelect.disabled === true, "Mega Reward select should be disabled in history");

        const resetBtn = document.getElementById('reset-btn');
        assert(resetBtn !== null, "Reset button should exist");
        assert(resetBtn.disabled === true, "Reset button should be disabled in history");

        assert(rewardSelect.value === "Parent Playtime", "Historical reward should be selected");
        assert(megaRewardSelect.value === "Dessert Outing", "Historical mega reward should be selected");

        nextBtn.click();
        await sleep(100);

        assert(nextBtn.disabled === true, "Next button should be disabled again on current week");
        
        const currentCheckboxes = document.querySelectorAll('#grid-tbody input[type="checkbox"]');
        currentCheckboxes.forEach(cb => {
          assert(cb.disabled === false, "Checkboxes must be enabled on current week");
        });
        
        assert(rewardSelect.disabled === false, "Weekly Reward select should be enabled on current week");
        assert(megaRewardSelect.disabled === false, "Mega Reward select should be enabled on current week");
        assert(resetBtn.disabled === false, "Reset button should be enabled on current week");
        
        helpers.resetState();
        await sleep(100);
      }
      }

      if (__shouldRun('34')) {
      // 34. Test Case 34: Task Lifecycle Rendering (out of range cells)
      console.log("Running Test Case 34: Task Lifecycle Rendering (out of range cells)...");
      {
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(100);
        state = window.__app_state__;

        const currentWeekStart = state.weekStartDate;
        
        const pianoTask = state.tasks.find(t => t.id === 'piano');
        const wedDate = new Date(currentWeekStart + 'T00:00:00');
        wedDate.setDate(wedDate.getDate() + 3); // Wednesday (Index 3)
        pianoTask.createdAt = formatLocalDate(wedDate);

        const mathTask = state.tasks.find(t => t.id === 'math');
        mathTask.active = false;
        
        const thuDate = new Date(currentWeekStart + 'T00:00:00');
        thuDate.setDate(thuDate.getDate() + 4); // Thursday (Index 4)
        mathTask.deletedAt = formatLocalDate(thuDate);
        state.grid[`${currentWeekStart}-math`] = true;

        helpers.renderState(true);
        await sleep(100);

        const pianoRow = document.querySelector('tr[data-task="piano"]');
        assert(pianoRow !== null, "Piano row should exist");
        
        const pianoCells = pianoRow.querySelectorAll('.checkbox-cell');
        assert(pianoCells[0].classList.contains('out-of-range-cell'), "Piano Sunday cell should be out of range");
        assert(pianoCells[0].querySelector('input').disabled === true, "Piano Sunday input should be disabled");
        
        assert(pianoCells[1].classList.contains('out-of-range-cell'), "Piano Monday cell should be out of range");
        assert(pianoCells[1].querySelector('input').disabled === true, "Piano Monday input should be disabled");

        assert(!pianoCells[3].classList.contains('out-of-range-cell'), "Piano Wednesday cell should NOT be out of range");
        assert(pianoCells[3].querySelector('input').disabled === false, "Piano Wednesday input should be active");

        const mathRow = document.querySelector('tr[data-task="math"]');
        assert(mathRow !== null, "Math row should exist");
        
        const mathCells = mathRow.querySelectorAll('.checkbox-cell');
        assert(!mathCells[3].classList.contains('out-of-range-cell'), "Math Wednesday cell should NOT be out of range");
        assert(mathCells[3].querySelector('input').disabled === false, "Math Wednesday input should be active");

        assert(mathCells[4].classList.contains('out-of-range-cell'), "Math Thursday cell should be out of range");
        assert(mathCells[4].querySelector('input').disabled === true, "Math Thursday input should be disabled");

        assert(mathCells[5].classList.contains('out-of-range-cell'), "Math Friday cell should be out of range");
        assert(mathCells[5].querySelector('input').disabled === true, "Math Friday input should be disabled");

        helpers.resetState();
        await sleep(100);
      }
      }

      if (__shouldRun('35')) {
      // 35. Test Case 35: Future Day Locking
      console.log("Running Test Case 35: Future Day Locking...");
      {
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(100);
        state = window.__app_state__;

        const today = new Date();
        const todayColumnIndex = (today.getDay() - state.weekStartDay + 7) % 7;

        // --- PART 1: Locked Mode (Production Mock) ---
        window.__mock_allow_future_edits__ = false;
        helpers.renderState(true);
        await sleep(100);

        const pianoRow = document.querySelector('tr[data-task="piano"]');
        assert(pianoRow !== null, "Piano row should exist");
        const pianoCells = pianoRow.querySelectorAll('.checkbox-cell');
        const headers = document.querySelectorAll('.day-header');

        for (let d = 0; d < 7; d++) {
          const input = pianoCells[d].querySelector('input');
          if (d > todayColumnIndex) {
            // Future column
            assert(pianoCells[d].classList.contains('future-cell'), `Column ${d} should be styled as a future-cell`);
            assert(input.disabled === true, `Future checkbox at column ${d} should be disabled`);
            assert(headers[d].classList.contains('future-day-header'), `Future header at column ${d} should be styled as future-day-header`);
            
            // Try to click checkbox - should not check it
            const wasChecked = input.checked;
            input.click();
            await sleep(50);
            assert(input.checked === wasChecked, `Clicking disabled future checkbox at column ${d} should not change state`);
          } else {
            // Today or past column (should not be disabled by future lock)
            assert(!pianoCells[d].classList.contains('future-cell'), `Column ${d} should NOT be styled as a future-cell`);
            assert(input.disabled === false, `Today/Past checkbox at column ${d} should be enabled`);
            assert(!headers[d].classList.contains('future-day-header'), `Today/Past header at column ${d} should NOT be styled as future-day-header`);
          }
        }

        // Try to click a future header - active day should NOT change
        if (todayColumnIndex < 6) {
          const futureHeader = headers[todayColumnIndex + 1];
          const previousActiveDay = state.activeDay;
          futureHeader.click();
          await sleep(100);
          assert(state.activeDay === previousActiveDay, "Clicking future day header should not change activeDay");
        }

        // --- PART 2: Sandbox Mode (Allowed Future Edits) ---
        window.__mock_allow_future_edits__ = true;
        helpers.renderState(true);
        await sleep(100);

        const pianoRowSandbox = document.querySelector('tr[data-task="piano"]');
        const pianoCellsSandbox = pianoRowSandbox.querySelectorAll('.checkbox-cell');
        const headersSandbox = document.querySelectorAll('.day-header');

        for (let d = 0; d < 7; d++) {
          const input = pianoCellsSandbox[d].querySelector('input');
          assert(!pianoCellsSandbox[d].classList.contains('future-cell'), `Column ${d} should NOT be styled as a future-cell in sandbox`);
          assert(input.disabled === false, `Checkbox at column ${d} should be enabled in sandbox`);
          assert(!headersSandbox[d].classList.contains('future-day-header'), `Header at column ${d} should NOT be styled as future-day-header in sandbox`);
        }

        // Clean up mock
        delete window.__mock_allow_future_edits__;
        helpers.resetState();
        await sleep(100);
      }
      }

      if (__shouldRun('36')) {
      // 36. Test Case 36: Reward Selection Persistence
      console.log("Running Test Case 36: Reward Selection Persistence...");
      {
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(100);
        state = window.__app_state__;

        const rewardSelect = document.getElementById('reward-select');
        const megaRewardSelect = document.getElementById('mega-reward-select');

        // Select "Choose Meal"
        rewardSelect.value = "Choose Meal";
        rewardSelect.dispatchEvent(new Event('change'));
        await sleep(50);

        assert(state.reward === "Choose Meal", "State weekly reward should be 'Choose Meal'");
        assert(rewardSelect.value === "Choose Meal", `UI weekly reward should be 'Choose Meal' immediately after change (actual: '${rewardSelect.value}')`);

        // Select "Dessert Outing"
        megaRewardSelect.value = "Dessert Outing";
        megaRewardSelect.dispatchEvent(new Event('change'));
        await sleep(50);

        assert(state.megaReward === "Dessert Outing", "State mega reward should be 'Dessert Outing'");
        assert(megaRewardSelect.value === "Dessert Outing", `UI mega reward should be 'Dessert Outing' immediately after change (actual: '${megaRewardSelect.value}')`);

        // Trigger a re-render
        helpers.renderState(false);
        await sleep(50);

        assert(rewardSelect.value === "Choose Meal", `UI weekly reward should survive renderState (actual: '${rewardSelect.value}')`);
        assert(megaRewardSelect.value === "Dessert Outing", `UI mega reward should survive renderState (actual: '${megaRewardSelect.value}')`);
        
        helpers.resetState();
        await sleep(100);
      }
      }

      if (__shouldRun('37')) {
      // 37. Test Case 37: Partner Devolution
      console.log("Running Test Case 37: Partner Devolution...");
      {
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(100);
        state = window.__app_state__;

        // --- Part 1: Regular Pokemon (Pichu -> Pikachu -> Pichu) ---
        state.activePartnerInstanceId = '172';
        state.partnersData['172'] = { familyId: '172', level: 4, xp: 95, stageId: '172' };
        
        const rewardSelect = document.getElementById('reward-select');
        rewardSelect.value = "Bonus Tablet Time";
        rewardSelect.dispatchEvent(new Event('change'));
        const megaRewardSelect = document.getElementById('mega-reward-select');
        megaRewardSelect.value = "Booster Pack";
        megaRewardSelect.dispatchEvent(new Event('change'));
        
        state.activeDay = 0;
        helpers.renderState(true);
        await sleep(100);

        const firstCheckbox = document.querySelector('input[data-day="0"][data-task="piano"]');
        assert(firstCheckbox !== null, "Piano checkbox should exist");
        assert(firstCheckbox.checked === false, "Checkbox should be unchecked initially");

        // Click to check (Gain 5 XP -> Level 5, 0 XP -> Evolve to Pikachu '25')
        firstCheckbox.click();
        await sleep(100);

        assert(state.partnersData['172'].level === 5, `Pichu should level up to 5 (actual: ${state.partnersData['172'].level})`);
        assert(state.partnersData['172'].xp === 0, `Pichu XP should be 0 (actual: ${state.partnersData['172'].xp})`);
        assert(state.partnersData['172'].stageId === '25', `Pichu should evolve to Pikachu (stageId '25') (actual: ${state.partnersData['172'].stageId})`);

        // Click to uncheck (Lose 5 XP -> Level 4, 95 XP -> Devolve to Pichu '172')
        firstCheckbox.click();
        await sleep(100);

        assert(state.partnersData['172'].level === 4, `Pichu should level down to 4 (actual: ${state.partnersData['172'].level})`);
        assert(state.partnersData['172'].xp === 95, `Pichu XP should be 95 (actual: ${state.partnersData['172'].xp})`);
        assert(state.partnersData['172'].stageId === '172', `Pichu should devolve back to Pichu (stageId '172') (actual: ${state.partnersData['172'].stageId})`);

        // --- Part 2: Eevee Special Case (Vaporeon -> Eevee) ---
        state.activePartnerInstanceId = '133';
        state.partnersData['133'] = { familyId: '133', level: 5, xp: 0, stageId: '134' }; // Vaporeon
        
        // Programmatically check a box in grid to uncheck it
        const dateStr = getDateOfColumn(state.weekStartDate, 0);
        const gridKey = `${dateStr}-piano`;
        state.grid[gridKey] = true;
        
        helpers.renderState(true);
        await sleep(100);

        const checkboxToUncheck = document.querySelector('input[data-day="0"][data-task="piano"]');
        assert(checkboxToUncheck !== null, "Piano checkbox should exist");
        assert(checkboxToUncheck.checked === true, "Checkbox should be checked");

        // Click to uncheck (Lose 5 XP -> Level 4, 95 XP -> Devolve to Eevee '133')
        checkboxToUncheck.click();
        await sleep(100);

        assert(state.partnersData['133'].level === 4, `Eevee should level down to 4 (actual: ${state.partnersData['133'].level})`);
        assert(state.partnersData['133'].xp === 95, `Eevee XP should be 95 (actual: ${state.partnersData['133'].xp})`);
        assert(state.partnersData['133'].stageId === '133', `Eevee should devolve back to Eevee (stageId '133') (actual: ${state.partnersData['133'].stageId})`);

        helpers.resetState();
        await sleep(100);
      }
      }

      if (__shouldRun('38')) {
      // 38. Test Case 38: State Migration (V15 -> V16)
      console.log("Running Test Case 38: State Migration (V15 -> V16)...");
      {
        const v15State = {
          version: 15,
          partnerFamily: '4', // Charmander
          partnersData: {
            '25': { level: 2, xp: 10, stageId: '25' },
            '4': { level: 3, xp: 20, stageId: '4' }
          },
          starVault: {
            earnedDates: ['2026-07-01'],
            totalTraded: 1
          }
        };

        const migrated = runMigrations(v15State);

        assert(migrated.version === window.__test_helpers__.LATEST_SCHEMA_VERSION, "Migrated state version should be the latest schema");
        assert(migrated.activePartnerInstanceId === '4', "activePartnerInstanceId should be set to partnerFamily '4'");
        assert(migrated.partnersData['172'].familyId === '172', "Pikachu should be migrated to Pichu family '172'");
        // V17 devolves the Lv 2 starter to Pichu; V19 then restores it as the
        // floored starter Pikachu (see createStarterPikachu in pokemon_data.js).
        assert(migrated.partnersData['172'].stageId === '25', `Lv 2 starter should end as the V19 starter Pikachu (actual: ${migrated.partnersData['172'].stageId})`);
        assert(migrated.partnersData['172'].minStageId === '25', "V19 starter Pikachu should carry a minStageId floor of '25'");
        assert(migrated.partnersData['4'].familyId === '4', "Charmander should get familyId '4'");
        assert(migrated.partnersData['172'].level === 2, "Pichu level should be preserved");
        assert(migrated.partnersData['4'].level === 3, "Charmander level should be preserved");
        assert(migrated.starVault.totalTraded === 1, "totalTraded should be preserved");
        assert(migrated.starVault.earnedDates.length === 1, "earnedDates should be preserved");
      }
      }

      if (__shouldRun('39')) {
      // 39. Test Case 39: Grid Star Streak Colors
      console.log("Running Test Case 39: Grid Star Streak Colors...");
      {
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(50);

        // Setup rewards so we can check boxes
        const rewardSelect = document.getElementById('reward-select');
        rewardSelect.value = "Bonus Tablet Time";
        rewardSelect.dispatchEvent(new Event('change'));
        const megaRewardSelect = document.getElementById('mega-reward-select');
        megaRewardSelect.value = "Booster Pack";
        megaRewardSelect.dispatchEvent(new Event('change'));
        await sleep(50);

        const tasks = state.tasks || [];
        
        // Complete Sunday (Day 0)
        state.activeDay = 0; // Sunday
        for (const t of tasks) {
          const cb = document.querySelector(`input[data-day="0"][data-task="${t.id}"]`);
          if (cb && !cb.checked) { cb.click(); await sleep(20); }
        }
        await sleep(50);
        let cell = document.querySelector('.day-total-cell[data-day="0"] .badge-indicator');
        assert(cell && cell.textContent === '🌟', "Day 0 should show star emoji");

        // Complete Monday (Day 1)
        state.activeDay = 1; // Monday
        for (const t of tasks) {
          const cb = document.querySelector(`input[data-day="1"][data-task="${t.id}"]`);
          if (cb && !cb.checked) { cb.click(); await sleep(20); }
        }
        await sleep(50);
        cell = document.querySelector('.day-total-cell[data-day="1"] .badge-indicator');
        assert(cell && cell.textContent === '🌟', "Day 1 should show star emoji");

        // Complete Tuesday (Day 2)
        state.activeDay = 2; // Tuesday
        for (const t of tasks) {
          const cb = document.querySelector(`input[data-day="2"][data-task="${t.id}"]`);
          if (cb && !cb.checked) { cb.click(); await sleep(20); }
        }
        await sleep(50);
        cell = document.querySelector('.day-total-cell[data-day="2"] .badge-indicator');
        assert(cell && cell.textContent === '🌟', "Day 2 should show star emoji");

        // Complete Wednesday (Day 3)
        state.activeDay = 3; // Wednesday
        for (const t of tasks) {
          const cb = document.querySelector(`input[data-day="3"][data-task="${t.id}"]`);
          if (cb && !cb.checked) { cb.click(); await sleep(20); }
        }
        await sleep(50);
        cell = document.querySelector('.day-total-cell[data-day="3"] .badge-indicator');
        assert(cell && cell.textContent === '🌟', "Day 3 should show star emoji");

        // Complete Thursday (Day 4)
        state.activeDay = 4; // Thursday
        for (const t of tasks) {
          const cb = document.querySelector(`input[data-day="4"][data-task="${t.id}"]`);
          if (cb && !cb.checked) { cb.click(); await sleep(20); }
        }
        await sleep(50);
        cell = document.querySelector('.day-total-cell[data-day="4"] .badge-indicator');
        assert(cell && cell.textContent === '🌟', "Day 4 should show star emoji");

        // 2. Open Vault Modal and verify streak colors inside the cabinet
        const openVaultBtn = document.getElementById('open-vault-btn');
        assert(openVaultBtn, "Open Vault button should exist");
        openVaultBtn.click();
        await sleep(100);

        const vaultModal = document.getElementById('vault-modal');
        assert(vaultModal && !vaultModal.classList.contains('hidden'), "Vault Modal should be open");

        const vaultStars = document.querySelectorAll('#vault-grid .vault-star-wrapper');
        assert(vaultStars.length === 5, "Vault should contain 5 stars");

        assert(vaultStars[0].classList.contains('yellow'), "1st star should be yellow (Day 1)");
        assert(vaultStars[1].classList.contains('yellow'), "2nd star should be yellow (Day 2)");
        assert(vaultStars[2].classList.contains('silver'), "3rd star should be silver (Day 3)");
        assert(vaultStars[3].classList.contains('silver'), "4th star should be silver (Day 4)");
        assert(vaultStars[4].classList.contains('blue'), "5th star should be blue (Day 5)");

        // Close Vault Modal
        const closeVaultBtn = document.getElementById('close-vault-modal-btn');
        closeVaultBtn.click();
        await sleep(100);
        assert(vaultModal.classList.contains('hidden'), "Vault Modal should be closed");

        helpers.resetState();
        await sleep(50);
      }
      }



      if (__shouldRun('41')) {
      // 41. Test Case 41: Partner Shop Filtering (Type & Legendary)
      console.log("Running Test Case 41: Partner Shop Filtering...");
      {
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(50);

        // Open Shop Modal
        helpers.openPokemonShop();
        await sleep(100);

        const shopModal = document.getElementById('pokemon-shop-modal');
        assert(shopModal && !shopModal.classList.contains('hidden'), "Shop Modal should be open");

        // 1. Initial State: should show many cards
        let cards = document.querySelectorAll('#shop-items-grid .shop-item-card');
        assert(cards.length > 20, `Initially should show many cards (actual: ${cards.length})`);

        // 2. Filter by Fire type
        const typeSelect = document.getElementById('shop-filter-type');
        assert(typeSelect, "Type filter select should exist");
        typeSelect.value = "Fire";
        typeSelect.dispatchEvent(new Event('change'));
        await sleep(50);

        cards = document.querySelectorAll('#shop-items-grid .shop-item-card');
        assert(cards.length > 0, "Should have visible Fire cards");
        cards.forEach(card => {
          const id = Number(card.dataset.id);
          assert(POKEMON_TYPES[id] === "Fire", `Card ID ${id} should be Fire type, but got ${POKEMON_TYPES[id]}`);
        });

        // 3. Filter by Cost: 15 Stars (Legendary) (with Fire still selected)
        const costSelect = document.getElementById('shop-filter-cost');
        assert(costSelect, "Cost filter select should exist");
        costSelect.value = "15";
        costSelect.dispatchEvent(new Event('change'));
        await sleep(50);

        cards = document.querySelectorAll('#shop-items-grid .shop-item-card');
        assert(cards.length > 0, "Should have visible Fire 15-star Legendaries");
        cards.forEach(card => {
          const id = Number(card.dataset.id);
          assert(POKEMON_TYPES[id] === "Fire", `Card ID ${id} should be Fire type`);
          assert(LEGENDARY_POKEMON_IDS.has(id), `Card ID ${id} should be Legendary`);
          assert(card.dataset.cost === "15", `Card ID ${id} cost attribute should be 15`);
        });

        // 4. Change Type filter back to "all" (15 Stars still selected)
        typeSelect.value = "all";
        typeSelect.dispatchEvent(new Event('change'));
        await sleep(50);

        cards = document.querySelectorAll('#shop-items-grid .shop-item-card');
        assert(cards.length > 0, "Should have visible Legendaries");
        cards.forEach(card => {
          const id = Number(card.dataset.id);
          assert(LEGENDARY_POKEMON_IDS.has(id), `Card ID ${id} should be Legendary`);
        });

        // 5. Close Shop and verify filters reset when reopening
        const closeShopBtn = document.getElementById('close-shop-modal-btn');
        closeShopBtn.click();
        await sleep(100);
        assert(shopModal.classList.contains('hidden'), "Shop modal should be closed");

        helpers.openPokemonShop();
        await sleep(100);
        assert(!shopModal.classList.contains('hidden'), "Shop modal should reopen");

        // Verify filters are reset
        assert(typeSelect.value === 'all', "Type filter should be reset to 'all'");
        assert(costSelect.value === 'all', "Cost filter should be reset to 'all'");

        // Verify all cards are visible again
        cards = document.querySelectorAll('#shop-items-grid .shop-item-card');
        assert(cards.length > 20, `Reopened shop should show all cards (actual: ${cards.length})`);

        // Clean up
        closeShopBtn.click();
        await sleep(100);
        helpers.resetState();
        await sleep(50);
      }
      }

      if (__shouldRun('42')) {
      // 42. Test Case 42: New Partner Persistence on Reload
      console.log("Running Test Case 42: New Partner Persistence on Reload...");
      {
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(50);

        // 1. Force state to have 10 stars so we can unlock Eevee
        const stateObj = window.__app_state__;
        stateObj.starVault.earnedDates = [
          "2026-07-01", "2026-07-02", "2026-07-03", "2026-07-04", "2026-07-05",
          "2026-07-06", "2026-07-07", "2026-07-08", "2026-07-09", "2026-07-10"
        ];
        helpers.saveState();
        helpers.renderState(true);
        await sleep(50);

        // 2. Open Shop Modal
        helpers.openPokemonShop();
        await sleep(100);

        // 3. Find Eevee card (ID 133) and click it
        const eeveeCard = document.querySelector('#shop-items-grid .shop-item-card[data-id="133"]');
        assert(eeveeCard, "Eevee shop card should exist");
        eeveeCard.click();
        await sleep(100);

        // 4. Confirm screen should be open. Trigger hold unlock.
        const holdBtn = document.getElementById('shop-hold-unlock-btn');
        assert(holdBtn, "Hold unlock button should exist");
        
        // Dispatch mousedown (real HOLD_DURATION is 50ms in tests)
        holdBtn.dispatchEvent(new MouseEvent('mousedown'));
        await sleep(120, true);
        holdBtn.dispatchEvent(new MouseEvent('mouseup'));
        
        // Wait for celebration fade and modal close (real unscaled animation timers)
        await waitFor(() => {
          const id = window.__app_state__.activePartnerInstanceId;
          return id && id.startsWith('133_');
        });

        // 5. Assert Eevee is now the active partner
        const activeInstanceId = window.__app_state__.activePartnerInstanceId;
        assert(activeInstanceId && activeInstanceId.startsWith('133_'), `Active partner should be Eevee (got ${activeInstanceId})`);

        // 6. Simulate reload by loading state again
        helpers.loadState();
        
        // 7. Assert Eevee is STILL the active partner!
        const activeInstanceIdPostLoad = window.__app_state__.activePartnerInstanceId;
        assert(activeInstanceIdPostLoad && activeInstanceIdPostLoad.startsWith('133_'), `Active partner post-load should still be Eevee (got ${activeInstanceIdPostLoad})`);
        
        // Clean up
        helpers.resetState();
        await sleep(50);
      }
      }

      if (__shouldRun('45')) {
      // 45. Test Case 45: Old Week Alert on Startup
      console.log("Running Test Case 45: Old Week Alert on Startup...");
      {
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(50);

        // Mock Date to a date after the active week
        const OriginalDate = window.Date;
        class MockedDate extends OriginalDate {
          constructor(...args) {
            if (args.length === 0) {
              return new OriginalDate('2026-08-04T12:00:00'); // Tuesday (New Week started Aug 3)
            }
            return new OriginalDate(...args);
          }
          static now() {
            return new OriginalDate('2026-08-04T12:00:00').getTime();
          }
        }
        window.Date = MockedDate;

        // Set grid week to a past week: Jul 27 - Aug 2, and ensure it's not completed
        const stateObj = window.__app_state__;
        stateObj.weekStartDate = '2026-07-27';
        stateObj.weekStartDay = 1; // Monday start
        stateObj.grid = {}; // Clear checked tasks to prevent Weekly Milestone pop
        stateObj.weeklyClaimed = false;
        helpers.saveState();
        // Set up mock profile list for this test
        helpers.setProfilesList([
          {
            id: 'kepler_test',
            name: 'Kepler',
            avatarId: '25',
            state: JSON.parse(JSON.stringify(stateObj))
          }
        ]);

        // Trigger profile reload (reselects Kepler profile robustly)
        const profiles = helpers.getProfilesList();
        const keplerProfile = profiles.find(p => p.name.includes('Kepler'));
        const profileId = keplerProfile ? keplerProfile.id : (profiles[0] ? profiles[0].id : null);
        assert(profileId !== null, "Should have at least one profile available to test startup alert");
        // The prompt never stacks on another dialog; clear leftovers from earlier cases (e.g. Level Up).
        document.querySelectorAll('.modal:not(.hidden)').forEach(m => m.classList.add('hidden'));
        document.querySelectorAll('.notif-modal').forEach(m => m.remove());
        helpers.resetNewWeekPrompt();
        helpers.selectProfile(profileId);
        await sleep(800); // Increased wait for snapshot load

        // The week is over, but nothing pops up by itself (owner 2026-12-07: the
        // kids tapped Let's Go! before reading it). The 🚀 Start New Week pill
        // under the dates is the way to start the new week.
        const confirmModalEl = document.getElementById('confirm-modal');
        assert(confirmModalEl.classList.contains('hidden'), `No automatic new-week prompt when the active week is over (open: ${[...document.querySelectorAll('.modal:not(.hidden)')].map(m => m.id || m.className).join(', ')})`);
        assert(helpers.maybePromptNewWeek() === false && confirmModalEl.classList.contains('hidden'), "The periodic check never opens the prompt either");
        const startPill = document.getElementById('reset-btn');
        assert(startPill && !startPill.classList.contains('hidden') && startPill.textContent.includes('Start New Week'), "The 🚀 Start New Week pill is offered instead");

        // Tapping the pill opens the dialog; Not Yet keeps the old week (nothing reset).
        startPill.click();
        await sleep(100);
        assert(!confirmModalEl.classList.contains('hidden') && document.getElementById('confirm-title').textContent === "Start New Training Week? 📅", "The pill opens Start New Training Week?");
        assert(confirmModalEl.textContent.includes('A new week has started!') && confirmModalEl.textContent.includes('Not Yet'),
          "Unwon week: the dialog explains a new week started and offers Not Yet to finish last week first");
        document.getElementById('confirm-no-btn').click();
        await sleep(100);
        assert(confirmModalEl.classList.contains('hidden') && window.__app_state__.weekStartDate === '2026-07-27', "Not Yet closes the dialog without resetting");
        helpers.resetNewWeekPrompt();

        // Restore Date
        window.Date = OriginalDate;

        // Clean up
        helpers.resetState();
        await sleep(50);
      }
      }

      if (__shouldRun('46')) {
      // 46. Test Case 46: Customize Rewards UI propagation
      console.log("Running Test Case 46: Customize Rewards UI propagation...");
      {
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(50);

        const mockProfileId = 'kepler_test';
        helpers.setActiveProfileId(mockProfileId);
        const stateObj = window.__app_state__;
        helpers.setProfilesList([
          {
            id: mockProfileId,
            name: 'Kepler',
            avatarId: '25',
            state: JSON.parse(JSON.stringify(stateObj))
          }
        ]);

        // Mock save function
        helpers.setSaveProfileRewardsMock((profileId, weekly, mega) => {
          const p = helpers.getProfilesList().find(p => p.id === profileId);
          if (p) {
            p.state.weeklyRewardOptions = weekly;
            p.state.megaRewardOptions = mega;
          }
          return Promise.resolve();
        });

        // Open Admin Panel
        const adminBtn = document.getElementById('admin-btn');
        adminBtn.click();
        await sleep(100);
        
        const passwordInput = document.getElementById('password-input');
        const passwordSubmit = document.getElementById('password-submit-btn');
        passwordInput.value = helpers.ADMIN_PASSWORD;
        passwordSubmit.click();
        await sleep(100);

        // Click Rewards
        const editRewardsBtn = document.querySelector(`.edit-rewards-btn[data-id="${mockProfileId}"]`);
        assert(editRewardsBtn !== null, "Rewards button should exist for profile");
        editRewardsBtn.click();
        await sleep(100);

        // Add a new reward
        const newWeeklyInput = document.getElementById('new-weekly-reward-input');
        const addWeeklyBtn = document.getElementById('add-weekly-reward-btn');
        newWeeklyInput.value = "🎁 Test Custom Reward";
        addWeeklyBtn.click();
        await sleep(50);

        // Click Save Rewards
        const saveBtn = document.getElementById('edit-rewards-save-btn');
        saveBtn.click();
        await sleep(100);

        // Verify it is updated in state
        assert(stateObj.weeklyRewardOptions.some(r => r.text === "🎁 Test Custom Reward"), "Reward should be in state");

        // Verify it is updated in dropdown
        const rewardSelect = document.getElementById('reward-select');
        let options = Array.from(rewardSelect.options).map(opt => opt.text);
        assert(options.includes("🎁 Test Custom Reward"), "New reward should be in dropdown options");

        // Open Admin Panel again to delete it
        adminBtn.click();
        await sleep(100);
        passwordInput.value = helpers.ADMIN_PASSWORD;
        passwordSubmit.click();
        await sleep(100);
        
        editRewardsBtn.click();
        await sleep(100);

        // Find the "Test Custom Reward" in the modal list and delete it
        const weeklyList = document.getElementById('weekly-rewards-list');
        const items = weeklyList.querySelectorAll('.reward-list-item');
        let deleteBtn = null;
        items.forEach(item => {
          if (item.querySelector('.reward-item-text').textContent === "🎁 Test Custom Reward") {
            deleteBtn = item.querySelector('.delete-reward-btn');
          }
        });
        assert(deleteBtn !== null, "Delete button for custom reward should exist");
        deleteBtn.click();
        await sleep(50);

        // Save again
        saveBtn.click();
        await sleep(100);

        // Verify it is removed from state
        assert(!stateObj.weeklyRewardOptions.some(r => r.text === "🎁 Test Custom Reward"), "Reward should be removed from state");

        // Verify it is removed from dropdown
        const optionsPostDelete = Array.from(rewardSelect.options).map(opt => opt.text);
        assert(!optionsPostDelete.includes("🎁 Test Custom Reward"), "Deleted reward should not be in dropdown options");

        // Clean up
        helpers.resetState();
        helpers.setSaveProfileRewardsMock(null);
        helpers.setProfilesList([]);
        helpers.setActiveProfileId(null);
        
        // Close admin modal if still open
        const closeAdminBtn = document.getElementById('close-admin-modal-btn');
        if (closeAdminBtn) closeAdminBtn.click();
        await sleep(100);
      }
      }


      // ==========================================
      // Test Case 47: Legendary Mega & Branching Evolution Lifecycle
      // ==========================================
      if (__shouldRun('47')) {
        console.log("Running Test Case 47: Legendary Mega & Branching Evolution Lifecycle...");
        const helpers = window.__test_helpers__;
        const state = window.__app_state__;
        helpers.resetState();
        state.reward = "Bonus Tablet Time";
        state.megaReward = "Booster Pack";
        
        // 1. Non-Mega Legendary (Mew 151)
        state.activePartnerInstanceId = '151_test';
        state.partnersData['151_test'] = {
          familyId: '151',
          level: 1,
          xp: 0,
          stageId: '151'
        };
        helpers.renderState(false);
        
        const evoHelper = document.getElementById('evolution-helper');
        assert(evoHelper && evoHelper.textContent.includes('Fully Evolved form!'), 'Mew should be marked as Fully Evolved form');
        
        // Level up Mew to Level 10
        state.partnersData['151_test'].level = 10;
        helpers.renderState(false);
        assert(state.partnersData['151_test'].stageId === '151', 'Mew stageId should remain 151 at level 10');
        assert(evoHelper && evoHelper.textContent.includes('Fully Evolved form!'), 'Mew should still be marked Fully Evolved at level 10');
        
        // 2. Linear Canonical Mega Legendary (Rayquaza 384)
        state.activePartnerInstanceId = '384_test';
        state.partnersData['384_test'] = {
          familyId: '384',
          level: 9,
          xp: 95,
          stageId: '384'
        };
        state.activeDay = 2;
        helpers.renderState(false);
        
        const rayEvoText = evoHelper ? evoHelper.textContent.replace(/\u00a0/g, ' ') : '';
        assert(rayEvoText.includes('Mega Rayquaza'), 'Rayquaza evolution helper should show Mega Rayquaza');
        assert(rayEvoText.includes('LV 10'), 'Rayquaza evolution helper should indicate LV 10');
        
        // Ensure Day 2 Piano is unchecked
        const pianoCb = document.querySelector('input[data-day="2"][data-task="piano"]');
        if (pianoCb.checked) {
          pianoCb.click();
          await sleep(50);
        }
        
        // Gain 5 XP -> Level 10 -> Evolves to Mega Rayquaza (10079)
        pianoCb.click();
        await sleep(300);
        
        assert(state.partnersData['384_test'].level === 10, 'Rayquaza should level up to 10');
        assert(state.partnersData['384_test'].stageId === '10079', 'Rayquaza should evolve to Mega Rayquaza (10079)');
        assert(document.getElementById('partner-name').textContent === 'Mega Rayquaza', 'Partner name should be Mega Rayquaza');
        
        // Dismiss evolution notification
        const notifModal = document.querySelector('.notif-modal');
        if (notifModal && !notifModal.classList.contains('hidden')) {
          const closeBtn = notifModal.querySelector('.notif-close-btn');
          if (closeBtn) closeBtn.click();
          await sleep(100);
        }
        
        // Level up past 10 (Level 11) -> should maintain Mega Rayquaza
        state.partnersData['384_test'].level = 11;
        state.partnersData['384_test'].xp = 50;
        helpers.renderState(false);
        assert(state.partnersData['384_test'].stageId === '10079', 'Mega Rayquaza should remain Mega at Level 11');
        
        // Uncheck box -> Level 9, 95 XP -> Devolve to base Rayquaza (384)
        state.partnersData['384_test'].level = 10;
        state.partnersData['384_test'].xp = 0;
        pianoCb.click(); // Uncheck (lose 5 XP -> Level 9, 95 XP)
        await sleep(300);
        
        assert(state.partnersData['384_test'].level === 9, 'Rayquaza should level down to 9');
        assert(state.partnersData['384_test'].stageId === '384', 'Rayquaza should devolve to base Rayquaza (384)');
        assert(document.getElementById('partner-name').textContent === 'Rayquaza', 'Partner name should revert to Rayquaza');
        
        // Dismiss devolution notification
        const devModal = document.querySelector('.notif-modal');
        if (devModal && !devModal.classList.contains('hidden')) {
          const closeBtn = devModal.querySelector('.notif-close-btn');
          if (closeBtn) closeBtn.click();
          await sleep(100);
        }
        
        // 3. Branching Canonical Mega Legendary (Mewtwo 150 -> Mega Mewtwo X / Y)
        state.activePartnerInstanceId = '150_test';
        state.partnersData['150_test'] = {
          familyId: '150',
          level: 9,
          xp: 95,
          stageId: '150'
        };
        state.activeDay = 2;
        helpers.renderState(false);
        
        const m2EvoText = evoHelper ? evoHelper.textContent.replace(/\u00a0/g, ' ') : '';
        assert(m2EvoText.includes('Evolves at LV 10'), 'Mewtwo helper should indicate evolution choice at LV 10');
        
        // Check piano to reach Level 10
        pianoCb.click();
        await sleep(600); // Wait for modal to open
        
        const branchModal = document.getElementById('eevee-modal');
        assert(branchModal && !branchModal.classList.contains('hidden'), 'Branch evolution modal should open for Mewtwo');
        assert(branchModal.querySelector('h2').textContent.includes('Mewtwo'), 'Modal title should say Evolve Mewtwo');
        
        // Find Mega Mewtwo Y option (10044)
        const mewtwoYOption = branchModal.querySelector('.eevee-option img[alt="Mega Mewtwo Y"]');
        assert(mewtwoYOption !== null, 'Mega Mewtwo Y option should exist in modal');
        
        mewtwoYOption.closest('.eevee-option').click();
        await sleep(200);
        
        assert(branchModal.classList.contains('hidden'), 'Branch modal should close after selection');
        assert(state.partnersData['150_test'].stageId === '10044', 'Mewtwo stageId should be Mega Mewtwo Y (10044)');
        assert(document.getElementById('partner-name').textContent === 'Mega Mewtwo Y', 'Partner name should be Mega Mewtwo Y');
        
        // Dismiss evolution celebration notification
        const m2Notif = document.querySelector('.notif-modal');
        if (m2Notif && !m2Notif.classList.contains('hidden')) {
          const closeBtn = m2Notif.querySelector('.notif-close-btn');
          if (closeBtn) closeBtn.click();
          await sleep(100);
        }
        
        // Uncheck to devolve Mewtwo
        pianoCb.click();
        await sleep(300);
        
        assert(state.partnersData['150_test'].level === 9, 'Mewtwo should level down to 9');
        assert(state.partnersData['150_test'].stageId === '150', 'Mewtwo should devolve back to base Mewtwo (150)');
        
        // Dismiss devolution notification
        const m2Dev = document.querySelector('.notif-modal');
        if (m2Dev && !m2Dev.classList.contains('hidden')) {
          const closeBtn = m2Dev.querySelector('.notif-close-btn');
          if (closeBtn) closeBtn.click();
          await sleep(100);
        }
        
        // Clean up
        helpers.resetState();
      }

      // 48. Test Case 48: Active Day Highlighting on Sunday (Monday-Start)
      if (__shouldRun('48')) {
        console.log("Running Test Case 48: Active Day Highlighting on Sunday (Monday-Start)...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(50);

        const OriginalDate = window.Date;
        class MockedDate extends OriginalDate {
          constructor(...args) {
            if (args.length === 0) {
              return new OriginalDate('2026-08-09T12:00:00'); // Sunday Aug 9
            }
            return new OriginalDate(...args);
          }
          static now() {
            return new OriginalDate('2026-08-09T12:00:00').getTime();
          }
        }
        window.Date = MockedDate;

        const stateObj = window.__app_state__;
        stateObj.weekStartDate = '2026-08-03'; // Monday Aug 3
        stateObj.weekStartDay = 1; // Monday start
        stateObj.activeDay = 0; // Sunday (Aug 9)
        helpers.setViewingWeekStartDate(null);
        helpers.saveState();

        // Render with rebuild to apply weekStartDay changes to headers
        helpers.renderState(true);
        await sleep(100);

        // Verify column headers: first should be MON (day 0), last should be SUN (day 6)
        const headers = document.querySelectorAll('.day-header');
        assert(headers.length === 7, `Should have 7 day headers, got ${headers.length}`);
        
        assert(headers[0].textContent === 'MON', `First header should be MON, got ${headers[0].textContent}`);
        assert(parseInt(headers[0].dataset.day) === 0, `First header dataset.day should be 0, got ${headers[0].dataset.day}`);
        
        assert(headers[6].textContent === 'SUN', `Last header should be SUN, got ${headers[6].textContent}`);
        assert(parseInt(headers[6].dataset.day) === 6, `Last header dataset.day should be 6, got ${headers[6].dataset.day}`);

        // Verify active day highlight
        // Since activeDay is 0 (Sunday) and weekStartDay is 1 (Monday), activeColumn is 6 (Sunday).
        // Only Sunday header (index 6) should have 'active-day' class.
        // Monday header (index 0) should NOT have it.
        assert(headers[6].classList.contains('active-day'), "Sunday header (last column) should be highlighted active");
        assert(!headers[0].classList.contains('active-day'), "Monday header (first column) should NOT be highlighted active");

        // Restore Date
        window.Date = OriginalDate;

        // Clean up
        helpers.resetState();
        await sleep(50);
      }



      // ==========================================
      // Test Case 84: 3-Tier Star Pricing & Accelerando Swarm Validation
      // ==========================================
      if (__shouldRun('84')) {
        console.log("Running Test Case 84: 3-Tier Star Pricing & Accelerando Swarm Validation...");
        const helpers = window.__test_helpers__;
        const state = window.__app_state__;
        helpers.resetState();

        // 1. Verify Star Vault shortcut text threshold (5 stars)
        state.starVault.earnedDates = ["2026-07-01", "2026-07-02", "2026-07-03"]; // 3 stars
        state.starVault.totalTraded = 0;
        helpers.renderState(false);

        const tradeBtn = document.getElementById('vault-trade-open-btn');
        assert(tradeBtn && tradeBtn.textContent.includes('Earn 2 more stars'), 'Vault shortcut button should show 2 stars needed at 3 stars');

        state.starVault.earnedDates.push("2026-07-04", "2026-07-05"); // 5 stars
        helpers.renderState(false);
        assert(tradeBtn && tradeBtn.textContent.includes('(Ready for a Normal Pokémon!)'), 'Vault shortcut button should say Ready for a Normal Pokémon at 5 stars');

        // 2. Open Shop and verify pricing tiers on cards
        helpers.openPokemonShop();
        await sleep(100);

        // Verify visual evolution indicators (Sparkles in sprite corner)
        const pichuCard = document.querySelector('#shop-items-grid .shop-item-card[data-id="172"]');
        assert(pichuCard && pichuCard.querySelector('.shop-item-sprite-container .shop-item-sparkle') !== null, 'Pichu card should have sparkle badge on sprite container');

        const charmanderCardObj = document.querySelector('#shop-items-grid .shop-item-card[data-id="4"]');
        assert(charmanderCardObj && charmanderCardObj.querySelector('.shop-item-sprite-container .shop-item-sparkle') !== null, 'Charmander card should have sparkle badge on sprite container');

        const snorlaxCard = document.querySelector('#shop-items-grid .shop-item-card[data-id="143"]');
        assert(!snorlaxCard, 'Snorlax card should not be in shop (evolved form)');

        const munchlaxCard = document.querySelector('#shop-items-grid .shop-item-card[data-id="446"]');
        assert(munchlaxCard && munchlaxCard.querySelector('.shop-item-sprite-container .shop-item-sparkle') !== null, 'Munchlax card should have sparkle badge on sprite container');

        const mewCard = document.querySelector('#shop-items-grid .shop-item-card[data-id="151"]');
        assert(mewCard && mewCard.querySelector('.shop-item-sparkle') === null, 'Mew card should not have sparkle badge');

        const costSelect = document.getElementById('shop-filter-cost');
        assert(costSelect !== null, 'Cost filter select should exist in shop');

        // Filter 5 Stars (Normal)
        costSelect.value = "5";
        costSelect.dispatchEvent(new Event('change'));
        await sleep(50);

        let cards5 = document.querySelectorAll('#shop-items-grid .shop-item-card');
        assert(cards5.length > 0, 'Should display 5-star cards');
        cards5.forEach(card => {
          assert(card.dataset.cost === "5", `Card ${card.dataset.id} should cost 5 stars`);
        });

        // Filter 10 Stars (Rare)
        costSelect.value = "10";
        costSelect.dispatchEvent(new Event('change'));
        await sleep(50);

        let cards10 = document.querySelectorAll('#shop-items-grid .shop-item-card');
        assert(cards10.length > 0, 'Should display 10-star cards');
        cards10.forEach(card => {
          assert(card.dataset.cost === "10", `Card ${card.dataset.id} should cost 10 stars`);
        });

        // Filter 15 Stars (Legendary)
        costSelect.value = "15";
        costSelect.dispatchEvent(new Event('change'));
        await sleep(50);

        let cards15 = document.querySelectorAll('#shop-items-grid .shop-item-card');
        assert(cards15.length > 0, 'Should display 15-star cards');
        cards15.forEach(card => {
          assert(card.dataset.cost === "15", `Card ${card.dataset.id} should cost 15 stars`);
        });

        // 3. Test unlocking a 5-star Normal Pokemon (Charmander 4) with 5 stars
        costSelect.value = "all";
        costSelect.dispatchEvent(new Event('change'));
        await sleep(50);

        const charmanderCard = document.querySelector('#shop-items-grid .shop-item-card[data-id="4"]');
        assert(charmanderCard && charmanderCard.classList.contains('affordable'), 'Charmander should be affordable with 5 stars');
        charmanderCard.click();
        await sleep(100);

        const holdBtn = document.getElementById('shop-hold-unlock-btn');
        assert(!holdBtn.disabled, 'Hold button should be enabled for Charmander with 5 stars');

        holdBtn.dispatchEvent(new MouseEvent('mousedown'));
        await sleep(120, true); // Trigger complete hold

        const animOverlay = document.getElementById('shop-unlock-animation-overlay');
        assert(animOverlay && !animOverlay.classList.contains('hidden'), 'Unlock overlay should open');

        // Verify exactly 5 star slots generated
        const slots = animOverlay.querySelectorAll('.anim-star-slot');
        assert(slots.length === 5, `Expected 5 star slots for Charmander, got ${slots.length}`);

        await waitFor(() => state.starVault.totalTraded === 5); // Wait for animation

        assert(state.starVault.totalTraded === 5, `Expected 5 stars spent, got ${state.starVault.totalTraded}`);

        // Clean up
        helpers.resetState();
      }

      // ==========================================
      // Test Case 49: Historical Week Badge Display Logic (Option 1)
      // ==========================================
      if (__shouldRun('49')) {
        console.log("Running Test Case 49: Historical Week Badge Display Logic (Option 1)...");
        const helpers = window.__test_helpers__;
        const state = window.__app_state__;
        helpers.resetState();

        state.weekStartDate = '2026-07-27';
        state.weeklyHistory = {
          '2026-07-20': {
            weekStartDay: 0,
            weeklyClaimed: true,
            badgeId: 25, // Pikachu
            reward: 'Bonus Time'
          },
          '2026-07-13': {
            weekStartDay: 0,
            weeklyClaimed: false,
            badgeId: 4, // Charmander
            reward: ''
          }
        };
        helpers.saveState();

        // Set viewing week to match test state weekStartDate
        helpers.setViewingWeekStartDate('2026-07-27');
        helpers.renderState(true);
        await sleep(50);

        const prevBtn = document.getElementById('prev-week-btn');
        assert(prevBtn !== null, "Prev week button should exist");
        
        // 1. Click prevWeekBtn to step back to 2026-07-20 (Completed)
        prevBtn.click();
        await sleep(100);

        const badgeSlot = document.getElementById('weekly-badge-slot');
        const badgeStatus = document.getElementById('badge-status');

        assert(badgeSlot && badgeSlot.classList.contains('unlocked'), "Completed past week slot should have unlocked class");
        assert(badgeStatus && badgeStatus.textContent.includes('🏆 Pikachu Badge Earned!'), "Completed past week status should say Pikachu Badge Earned!");

        // 2. Click prevWeekBtn again for 2026-07-13 (Unearned)
        prevBtn.click();
        await sleep(100);

        assert(badgeSlot && badgeSlot.classList.contains('locked'), "Unearned past week slot should have locked class");
        assert(badgeStatus && badgeStatus.textContent.includes('The Pokémon Fled!'), "Unearned past week status should say The Pokémon Fled!");
        assert(badgeSlot.querySelector('img.silhouette') !== null, "Unearned past week should show silhouette image");

        // 3. Set viewing week to legacy archived week (before earliest history entry)
        helpers.setViewingWeekStartDate('2026-07-06');
        helpers.renderState(false);
        await sleep(100);

        assert(badgeSlot && badgeSlot.classList.contains('locked'), "Legacy past week slot should have locked class");
        assert(badgeStatus && badgeStatus.textContent.includes('Archived Training Week'), "Legacy past week status should say Archived Training Week");
        assert(badgeSlot.querySelector('img[alt="Archived"]') !== null, "Legacy past week should show Pokéball archived image");

        // Clean up
        helpers.resetState();
        await sleep(50);
      }

      // ==========================================
      // Test Case 50: Parent Admin Passcode Update Lifecycle
      // ==========================================
      if (__shouldRun('50')) {
        console.log("Running Test Case 50: Parent Admin Passcode Update Lifecycle...");
        const helpers = window.__test_helpers__;
        const state = window.__app_state__;
        helpers.resetState();

        const adminBtn = document.getElementById('admin-btn');
        const passwordModal = document.getElementById('password-modal');
        const passwordInput = document.getElementById('password-input');
        const passwordSubmit = document.getElementById('password-submit-btn');
        const adminModal = document.getElementById('admin-modal');

        assert(adminBtn !== null, "Admin button should exist");
        assert(passwordModal !== null, "Password modal should exist");

        // 1. Attempt wrong password
        adminBtn.click();
        await sleep(50);
        assert(!passwordModal.classList.contains('hidden'), "Password verification modal should open");
        
        passwordInput.value = "wrong_passcode";
        passwordSubmit.click();
        await sleep(50);
        assert(adminModal.classList.contains('hidden'), "Admin panel should remain hidden on wrong password");
        const passwordError = document.getElementById('password-error');
        assert(passwordError && !passwordError.classList.contains('hidden'), "Wrong password message should show");

        // 2. Open with default password
        passwordInput.value = "zxcv";
        passwordSubmit.click();
        await sleep(100);
        assert(!adminModal.classList.contains('hidden'), "Admin panel should open on correct password");

        // 3. Change passcode in Admin Panel
        const newPasscodeInput = document.getElementById('admin-new-passcode-input');
        const updatePasscodeBtn = document.getElementById('admin-change-passcode-btn');

        assert(newPasscodeInput !== null, "New passcode input should exist in admin panel");
        assert(updatePasscodeBtn !== null, "Update passcode button should exist in admin panel");

        newPasscodeInput.value = "4321";
        document.getElementById('admin-new-passcode-confirm').value = "4321";

        updatePasscodeBtn.click();
        await sleep(100);

        // Verify the family PIN updated, and (§7 Phase 2) the child's copy was not written
        assert(helpers.getParentPasscode() === "4321", `Family PIN should update to 4321, got ${helpers.getParentPasscode()}`);
        assert(state.adminPassword !== "4321", `The per-child copy must no longer be written (got ${state.adminPassword})`);

        // Close Admin Modal
        const closeAdminBtn = document.getElementById('close-admin-modal-btn');
        if (closeAdminBtn) closeAdminBtn.click();
        await sleep(50);

        // 4. Try opening again - verify old password fails
        adminBtn.click();
        await sleep(50);
        
        passwordInput.value = "zxcv";
        passwordSubmit.click();
        await sleep(50);
        assert(adminModal.classList.contains('hidden'), "Admin panel should remain hidden on old password zxcv");

        // 5. Verify new PIN 4321 successfully opens the admin panel
        passwordInput.value = "4321";
        passwordSubmit.click();
        await sleep(100);
        assert(!adminModal.classList.contains('hidden'), "Admin panel should open on new PIN 4321");

        // 6. Verify sticky header close button exists and closes the admin panel
        const closeAdminHeaderBtn = document.getElementById('close-admin-header-btn');
        assert(closeAdminHeaderBtn !== null, "Sticky admin header close button should exist");
        closeAdminHeaderBtn.click();
        await sleep(50);
        assert(adminModal.classList.contains('hidden'), "Admin panel should close on sticky header close button click");

        // Clean up and restore default passcode zxcv
        helpers.setFamilyPasscode(null);
        helpers.saveState();
        helpers.resetState();
        await sleep(50);
      }

      // ==========================================
      // Test Case 51: Pokémon Shop Sorting (Alphabetical vs Number)
      // ==========================================
      if (__shouldRun('51')) {
        console.log("Running Test Case 51: Pokémon Shop Sorting...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(50);

        // 1. Open Shop
        helpers.openPokemonShop();
        await sleep(100);

        const sortSelect = document.getElementById('shop-sort-by');
        assert(sortSelect !== null, "Sort select should exist in shop");

        // Helper to get current visible card IDs
        const getVisibleCardIds = () => {
          const cards = document.querySelectorAll('#shop-items-grid .shop-item-card');
          return Array.from(cards).map(card => parseInt(card.dataset.id, 10));
        };

        // 2. Default Sort (should be by Number)
        assert(sortSelect.value === 'number', "Default sort option should be 'number'");
        const defaultIds = getVisibleCardIds();
        
        // Verify default IDs are sorted numerically
        const sortedDefaultIds = [...defaultIds].sort((a, b) => a - b);
        assert(JSON.stringify(defaultIds) === JSON.stringify(sortedDefaultIds), "Default sort should be numerical");

        // 3. Switch to Alphabetical Sort
        sortSelect.value = 'name';
        sortSelect.dispatchEvent(new Event('change'));
        await sleep(100);

        const alphabeticalIds = getVisibleCardIds();
        
        // Verify alphabetical IDs are sorted by name
        const expectedAlphabeticalIds = [...alphabeticalIds].sort((a, b) => {
          const nameA = getPokemonName(a).toLowerCase();
          const nameB = getPokemonName(b).toLowerCase();
          if (nameA < nameB) return -1;
          if (nameA > nameB) return 1;
          return a - b;
        });
        
        assert(JSON.stringify(alphabeticalIds) === JSON.stringify(expectedAlphabeticalIds), "Shop cards should be sorted alphabetically");

        // 4. Switch back to Number Sort
        sortSelect.value = 'number';
        sortSelect.dispatchEvent(new Event('change'));
        await sleep(100);

        const refilteredIds = getVisibleCardIds();
        assert(JSON.stringify(refilteredIds) === JSON.stringify(defaultIds), "Switching back to number sort should restore default numerical order");

        // Clean up
        const closeShopBtn = document.getElementById('close-shop-modal-btn');
        if (closeShopBtn) closeShopBtn.click();
        await sleep(50);
      }

      // Test Case 52: Historical Week Badge Theme Alignment
      if (__shouldRun('52')) {
        console.log("Running Test Case 52: Historical Week Badge Theme Alignment...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        
        const state = window.__app_state__;
        state.weekStartDate = '2026-08-17'; // Current week
        state.megaWeeks = 1; // Current megaWeeks (Week 2 of cycle)
        state.weeklyHistory = {
          '2026-08-10': {
            weekStartDay: 0,
            weeklyClaimed: true,
            badgeId: 25, // Pikachu
            reward: 'Bonus Time',
            megaWeeks: 0 // Stored megaWeeks for this week was 0 (Week 1)
          }
        };
        helpers.saveState();
        
        // Set viewing week to past week (2026-08-10)
        helpers.setViewingWeekStartDate('2026-08-10');
        helpers.renderState(true);
        await sleep(100);
        
        const badgeSlot = document.getElementById('weekly-badge-slot');
        assert(badgeSlot !== null, "Badge slot should exist");
        assert(badgeSlot.classList.contains('unlocked'), "Past week slot should be unlocked");
        
        // Assert it has badge-theme-1 (Blue), and NOT badge-theme-2 (Cyan)
        assert(badgeSlot.classList.contains('badge-theme-1'), "Past week badge should have badge-theme-1 (Blue)");
        assert(!badgeSlot.classList.contains('badge-theme-2'), "Past week badge should NOT have badge-theme-2 (Cyan)");
        
        // Reset viewing week
        helpers.setViewingWeekStartDate(null);
        helpers.renderState(true);
        await sleep(50);
      }

      // Test Case 53: Edit Past Week Before Reset
      if (__shouldRun('53')) {
        console.log("Running Test Case 53: Edit Past Week Before Reset...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        
        const state = window.__app_state__;
        const realToday = getLocalDate(state?.timezoneOffset);
        // Set weekStartDate to 10 days ago, so today is definitely in the next week (or later)
        const tenDaysAgo = new Date(realToday.getTime() - 10 * 24 * 60 * 60 * 1000);
        const pastWeekStartStr = formatLocalDate(getWeekStart(tenDaysAgo, state.weekStartDay));
        
        state.weekStartDate = pastWeekStartStr;
        state.weeklyHistory = {}; // No history yet (haven't reset)
        
        // Find a day to click that is NOT today's day of week
        const todayDay = realToday.getDay();
        const targetRealDay = (todayDay + 1) % 7;
        const targetCol = (targetRealDay - state.weekStartDay + 7) % 7;
        
        state.activeDay = todayDay; // Set to today, so target is different
        helpers.saveState();
        
        // We are viewing the week of interest
        helpers.setViewingWeekStartDate(pastWeekStartStr);
        helpers.renderState(true);
        await sleep(100);
        
        // Try to switch active day to the target column
        const targetHeader = document.querySelector(`.day-header[data-day="${targetCol}"]`);
        assert(targetHeader !== null, `Target header (col ${targetCol}) should exist`);
        
        // Click it. It should prompt to switch day.
        targetHeader.click();
        await sleep(100);
        
        const confirmModal = document.getElementById('confirm-modal');
        const confirmBtn = document.getElementById('confirm-yes-btn');
        assert(confirmModal !== null && !confirmModal.classList.contains('hidden'), "Confirm modal should be visible");
        confirmBtn.click();
        await sleep(100);
        
        // Now check if target column is active and inputs are NOT disabled
        const targetCells = document.querySelectorAll(`td.checkbox-cell label input[data-day="${targetCol}"]`);
        assert(targetCells.length > 0, `Should find target cells (col ${targetCol})`);
        
        targetCells.forEach(input => {
          assert(!input.disabled, `Target cells (col ${targetCol}) should NOT be disabled`);
          const cell = input.closest('td');
          assert(cell.classList.contains('active-column'), `Target cell (col ${targetCol}) should have active-column class`);
        });
        
        // Reset viewing week
        helpers.setViewingWeekStartDate(null);
        helpers.renderState(true);
        await sleep(50);
      }

      // Test Case 54: No Default Yellow Header in Past Week & Reset Behavior
      if (__shouldRun('54')) {
        console.log("Running Test Case 54: No Default Yellow Header in Past Week & Reset Behavior...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        
        const state = window.__app_state__;
        const realToday = getLocalDate(state?.timezoneOffset);
        // Set weekStartDate to 10 days ago (past week)
        const tenDaysAgo = new Date(realToday.getTime() - 10 * 24 * 60 * 60 * 1000);
        const pastWeekStartStr = formatLocalDate(getWeekStart(tenDaysAgo, state.weekStartDay));
        
        state.weekStartDate = pastWeekStartStr;
        state.weeklyHistory = {};
        
        // Simulating profile load with past week.
        const currentRealWeekStart = formatLocalDate(getWeekStart(realToday, state.weekStartDay || 0));
        const isTodayInActiveWeek = state.weekStartDate && (currentRealWeekStart === state.weekStartDate);
        
        assert(!isTodayInActiveWeek, "Today should not be in active week for this test");
        
        // This is what selectProfile does on startup if today is not in active week
        state.activeDay = -1;
        helpers.saveState();
        
        helpers.setViewingWeekStartDate(pastWeekStartStr);
        helpers.renderState(true);
        await sleep(100);
        
        // Assert no header is yellow (active-day class)
        const yellowHeaders = document.querySelectorAll('.day-header.active-day');
        assert(yellowHeaders.length === 0, "No header should be yellow by default in past week");
        
        // Assert no cells have active-column class
        const activeColumns = document.querySelectorAll('td.active-column');
        assert(activeColumns.length === 0, "No cells should have active-column class");
        
        // Click Wednesday to activate it
        const wednesdayHeader = document.querySelector(`.day-header[data-day="3"]`);
        assert(wednesdayHeader !== null, "Wednesday header should exist");
        wednesdayHeader.click();
        await sleep(100);
        
        // Confirm Switch
        const confirmModal = document.getElementById('confirm-modal');
        const confirmBtn = document.getElementById('confirm-yes-btn');
        assert(confirmModal !== null && !confirmModal.classList.contains('hidden'), "Confirm modal should show");
        confirmBtn.click();
        await sleep(100);
        
        // Assert Wednesday header is NOT yellow (since it is a past week)
        assert(!wednesdayHeader.classList.contains('active-day'), "Wednesday header should NOT become yellow (since it is a past week)");
        
        // Assert Wednesday cells have active-column class
        const wednesdayCells = document.querySelectorAll(`td.checkbox-cell label input[data-day="3"]`);
        wednesdayCells.forEach(input => {
          const cell = input.closest('td');
          assert(cell.classList.contains('active-column'), "Wednesday cell should have active-column class");
        });
        
        // Now test Reset behavior: it should restore activeDay to today
        const resetBtn = document.getElementById('reset-btn');
        assert(resetBtn !== null, "Reset button should exist");
        
        resetBtn.click();
        await sleep(100);
        
        // Confirm reset
        const resetConfirmBtn = document.getElementById('confirm-yes-btn');
        assert(resetConfirmBtn !== null, "Reset confirm button should exist");
        resetConfirmBtn.click();
        await sleep(150); // Wait for reset to complete and render
        
        // Assert state.weekStartDate is now currentRealWeekStart
        assert(state.weekStartDate === currentRealWeekStart, "Week start date should be advanced to current week");
        
        // Assert activeDay is today
        const todayDay = realToday.getDay();
        assert(state.activeDay === todayDay, "activeDay should be reset to today");
        
        // Assert today's header is yellow
        const todayColumnIndex = (todayDay - state.weekStartDay + 7) % 7;
        const todayHeader = document.querySelector(`.day-header[data-day="${todayColumnIndex}"]`);
        assert(todayHeader.classList.contains('active-day'), "Today's header should be yellow after reset");
        
        // Reset viewing week
        helpers.setViewingWeekStartDate(null);
        helpers.renderState(true);
        await sleep(50);
      }

      // Test Case 55: Debug Panel Close Button Lifecycle
      if (__shouldRun('55')) {
        console.log("Running Test Case 55: Debug Panel Close Button Lifecycle...");
        const helpers = window.__test_helpers__;
        helpers.resetState();

        const state = window.__app_state__;
        const debugSidebar = document.getElementById('debug-sidebar');
        const toggleCheckbox = document.getElementById('toggle-debug-sidebar');
        const closeBtn = document.getElementById('close-debug-sidebar-btn');

        assert(closeBtn !== null, "Debug panel close button should exist");

        // 1. Enable Debug Sidebar
        state.debugSidebarEnabled = true;
        helpers.saveState();
        helpers.renderState(true);
        await sleep(50);

        assert(!debugSidebar.classList.contains('hidden'), "Debug sidebar should be visible when enabled");
        assert(toggleCheckbox.checked === true, "Admin toggle checkbox should be checked");
        assert(debugSidebar.querySelectorAll('[style]').length === 0, "Debug panel has zero inline styles (UX Rule 8)");
        const dbgCs = getComputedStyle(debugSidebar);
        assert(dbgCs.borderRadius === '26px' && dbgCs.borderTopStyle === 'none', `Debug panel uses the 26px borderless skin panel (got r=${dbgCs.borderRadius}, border=${dbgCs.borderTopStyle})`);
        const dbgBtnCs = getComputedStyle(document.getElementById('test-near-evolve'));
        assert(dbgBtnCs.color === 'rgb(29, 78, 216)' && dbgBtnCs.backgroundColor === 'rgb(255, 255, 255)', `Debug buttons use readable dark-blue on white (got ${dbgBtnCs.color} on ${dbgBtnCs.backgroundColor})`);
        assert(document.getElementById('debug-allow-future-edits').closest('.switch'), "Future Edits is a toggle switch");

        // 2. Click the Close button directly on the Debug Panel
        closeBtn.click();
        await sleep(50);

        // 3. Verify Debug Sidebar is hidden, state is false, and admin toggle is unchecked
        assert(state.debugSidebarEnabled === false, "state.debugSidebarEnabled should be false after closing");
        assert(debugSidebar.classList.contains('hidden'), "Debug sidebar should be hidden after clicking close");
        assert(toggleCheckbox.checked === false, "Admin toggle checkbox should be unchecked after closing debug sidebar");
      }

      // Test Case 56: Sticky Mini-HUD Layout Structure and Dynamic Sync
      if (__shouldRun('56')) {
        console.log("Running Test Case 56: Sticky Mini-HUD Layout Structure and Dynamic Sync...");
        const helpers = window.__test_helpers__;
        helpers.resetState();

        const miniHud = document.getElementById('mini-hud');
        const layoutContainer = document.querySelector('.layout-container');
        const miniHudSprite = document.getElementById('mini-hud-sprite');
        const miniHudName = document.getElementById('mini-hud-name');
        const miniHudLevel = document.getElementById('mini-hud-level');
        const miniHudXpBar = document.getElementById('mini-hud-xp-bar');

        assert(miniHud !== null, "Mini-HUD element should exist in DOM");
        assert(layoutContainer !== null, "Layout container should exist in DOM");
        
        // 1. Verify Mini-HUD is placed outside .layout-container and NOT before it as a flex column sibling
        assert(!layoutContainer.contains(miniHud), "Mini-HUD should not be inside .layout-container");
        assert(miniHud.previousElementSibling !== null, "Mini-HUD should not precede .layout-container as an in-flow flex sibling");

        // 2. Verify dynamic partner data sync
        helpers.renderState(true);
        await sleep(50);

        assert(miniHudName.textContent !== "", "Mini-HUD name should be dynamically populated");
        assert(miniHudLevel.textContent.startsWith("LV"), "Mini-HUD level should display LV prefix");
        assert(miniHudSprite.src !== "", "Mini-HUD sprite source should be set");

        // 3. Verify visibility class toggling
        miniHud.classList.add('visible');
        assert(miniHud.classList.contains('visible'), "Mini-HUD should support visible class");
        miniHud.classList.remove('visible');
        assert(!miniHud.classList.contains('visible'), "Mini-HUD should clear visible class");
      }

      // Test Case 57: Reward Inline Editing, Drag-and-Drop Reordering, and Dropdown Sync
      if (__shouldRun('57')) {
        console.log("Running Test Case 57: Reward Inline Editing, Drag-and-Drop Reordering, and Dropdown Sync...");
        const helpers = window.__test_helpers__;
        helpers.resetState();

        const state = window.__app_state__;
        const mockProfileId = "test_profile_edit_drag";
        const initialWeekly = [
          { value: "Reward Alpha", text: "Reward Alpha" },
          { value: "Reward Beta", text: "Reward Beta" },
          { value: "Reward Gamma", text: "Reward Gamma" }
        ];
        const initialMega = [
          { value: "Mega 1", text: "Mega 1" },
          { value: "Mega 2", text: "Mega 2" }
        ];

        state.weeklyRewardOptions = [...initialWeekly];
        state.megaRewardOptions = [...initialMega];
        state.reward = "Reward Beta"; // Select the middle item
        state.megaReward = "Mega 1";

        helpers.setProfilesList([
          {
            id: mockProfileId,
            name: "Kepler",
            state: {
              weeklyRewardOptions: [...initialWeekly],
              megaRewardOptions: [...initialMega]
            }
          }
        ]);
        helpers.setActiveProfileId(mockProfileId);
        helpers.renderAdminProfilesList();
        helpers.renderRewardDropdowns();
        await sleep(50);

        const rewardSelect = document.getElementById('reward-select');
        const megaRewardSelect = document.getElementById('mega-reward-select');
        assert(rewardSelect.value === "Reward Beta", "Initial reward select should be Reward Beta");

        // 1. Open Admin, then the active child's rewards (inline in the Rewards tab, Phase 4)
        document.getElementById('admin-btn').click();
        await sleep(50);
        document.getElementById('password-input').value = helpers.ADMIN_PASSWORD;
        document.getElementById('password-submit-btn').click();
        await sleep(50);
        const editRewardsBtn = document.querySelector(`.edit-rewards-btn[data-id="${mockProfileId}"]`);
        assert(editRewardsBtn !== null, "Customize rewards button should exist for profile");
        editRewardsBtn.click();
        await sleep(50);

        const modal = document.getElementById('edit-rewards-modal');
        const rewardsPane57 = document.getElementById('admin-pane-rewards');
        assert(modal.classList.contains('hidden'), "Active child's rewards must not open the stacked sheet");
        assert(!rewardsPane57.classList.contains('hidden') && rewardsPane57.contains(document.getElementById('weekly-rewards-list')), "Rewards editor should be inline in the Rewards pane");

        const weeklyList = document.getElementById('weekly-rewards-list');
        const weeklyItems = weeklyList.querySelectorAll('.reward-list-item');
        assert(weeklyItems.length === 3, "Modal should display 3 weekly rewards");

        // 2. Verify drag handle and edit buttons exist
        const firstItem = weeklyItems[0];
        const dragHandle = firstItem.querySelector('.reward-drag-handle');
        const editBtn = firstItem.querySelector('.edit-reward-btn');
        const delBtn = firstItem.querySelector('.delete-reward-btn');
        assert(dragHandle !== null, "Drag handle should exist on reward item");
        assert(editBtn !== null, "Edit button should exist on reward item");
        assert(delBtn !== null, "Delete button should exist on reward item");

        // 3. Test inline edit on first item ("Reward Alpha" -> "Reward Alpha Super")
        editBtn.click();
        await sleep(50);

        let activeInput = weeklyList.querySelector('.reward-edit-input');
        assert(activeInput !== null, "Inline edit input should appear when clicking edit");
        assert(activeInput.value === "Reward Alpha", "Inline edit input should have current text");

        activeInput.value = "Reward Alpha Super";
        const saveEditBtn = weeklyList.querySelector('.save-reward-edit-btn');
        assert(saveEditBtn !== null, "Save edit button should exist");
        saveEditBtn.click();
        await sleep(50);

        // Verify edited text in modal
        const updatedFirstItemText = weeklyList.querySelector('.reward-list-item .reward-item-text');
        assert(updatedFirstItemText.textContent === "Reward Alpha Super", "Reward text should be updated to Reward Alpha Super");

        // 4. Test inline edit on selected item ("Reward Beta" -> "Reward Beta Renamed")
        const secondItem = weeklyList.querySelectorAll('.reward-list-item')[1];
        const secondEditBtn = secondItem.querySelector('.edit-reward-btn');
        secondEditBtn.click();
        await sleep(50);

        activeInput = weeklyList.querySelector('.reward-edit-input');
        activeInput.value = "Reward Beta Renamed";
        const saveEditBtn2 = weeklyList.querySelector('.save-reward-edit-btn');
        saveEditBtn2.click();
        await sleep(50);

        // 5. Test drag and drop reordering simulation (move Gamma from index 2 to index 0)
        const lastRow = weeklyList.querySelectorAll('.reward-list-item')[2];
        const firstRow = weeklyList.querySelectorAll('.reward-list-item')[0];
        
        // Dispatch drag events
        const dataTransfer = new DataTransfer();
        lastRow.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer }));
        firstRow.dispatchEvent(new DragEvent('dragover', { bubbles: true, clientY: firstRow.getBoundingClientRect().top + 2, dataTransfer }));
        firstRow.dispatchEvent(new DragEvent('drop', { bubbles: true, clientY: firstRow.getBoundingClientRect().top + 2, dataTransfer }));
        lastRow.dispatchEvent(new DragEvent('dragend', { bubbles: true }));
        await sleep(50);

        // Verify reordered list in modal: Gamma should now be first
        const reorderedTexts = Array.from(weeklyList.querySelectorAll('.reward-item-text')).map(el => el.textContent);
        assert(reorderedTexts[0] === "Reward Gamma", "Reward Gamma should now be first after drag reordering");
        assert(reorderedTexts[1] === "Reward Alpha Super", "Reward Alpha Super should now be second");
        assert(reorderedTexts[2] === "Reward Beta Renamed", "Reward Beta Renamed should now be third");

        // 6. Save modal changes
        let savedProfileId = null;
        let savedWeekly = null;
        let savedMega = null;
        helpers.setSaveProfileRewardsMock((profileId, weekly, mega) => {
          savedProfileId = profileId;
          savedWeekly = weekly;
          savedMega = mega;
          const p = helpers.getProfilesList().find(p => p.id === profileId);
          if (p) {
            p.state.weeklyRewardOptions = weekly;
            p.state.megaRewardOptions = mega;
          }
          return Promise.resolve();
        });

        const saveModalBtn = document.getElementById('edit-rewards-save-btn');
        saveModalBtn.click();
        await sleep(100);

        assert(modal.classList.contains('hidden'), "Sheet stays closed on the inline path");
        assert(rewardsPane57.contains(document.getElementById('weekly-rewards-list')), "Inline editor stays open after saving");
        assert(document.getElementById('rewards-editor-actions').classList.contains('hidden'), "Save bar hides once the saved draft is clean");
        assert(savedProfileId === mockProfileId, "Save should be called with active profileId");
        assert(savedWeekly[0].text === "Reward Gamma", "Saved list should have Reward Gamma as first option");
        assert(savedWeekly[1].text === "Reward Alpha Super", "Saved list should have Reward Alpha Super as second option");
        assert(savedWeekly[2].text === "Reward Beta Renamed", "Saved list should have Reward Beta Renamed as third option");

        // 7. Verify main app dropdown options and active selection sync
        const selectOptions = Array.from(rewardSelect.options).filter(o => !o.disabled && !o.parentElement.classList.contains('recent-rewards-group')).map(o => o.text);
        assert(selectOptions[0] === "Reward Gamma", "Dropdown first option should be Reward Gamma");
        assert(selectOptions[1] === "Reward Alpha Super", "Dropdown second option should be Reward Alpha Super");
        assert(selectOptions[2] === "Reward Beta Renamed", "Dropdown third option should be Reward Beta Renamed");

        assert(state.reward === "Reward Beta Renamed", "Active reward state should automatically update to renamed text");
        assert(rewardSelect.value === "Reward Beta Renamed", "Dropdown selected value should be synced to renamed reward");
        document.getElementById('close-admin-modal-btn').click();
        await sleep(50);
        assert(document.getElementById('admin-modal').classList.contains('hidden'), "Clean inline rewards close Admin with no guard");
      }

      if (__shouldRun('58')) {
      // ----------------------------------------------------
      // TEST CASE 58: Parent Admin "Save Activities" Custom Modal Notification & Validation
      // ----------------------------------------------------
      console.log("Running Test Case 58: Parent Admin Save Activities Custom Modal Notification...");
      {
        const adminBtn = document.getElementById('admin-btn');
        const adminModal = document.getElementById('admin-modal');
        const passwordModal = document.getElementById('password-modal');
        const passwordInput = document.getElementById('password-input');
        const passwordSubmitBtn = document.getElementById('password-submit-btn');
        const saveTasksBtn = document.getElementById('admin-save-tasks-btn');
        const addTaskBtn = document.getElementById('admin-add-task-btn');
        const closeAdminBtn = document.getElementById('close-admin-modal-btn');

        // Open Admin Panel
        adminBtn.click();
        passwordInput.value = window.__test_helpers__.ADMIN_PASSWORD;
        passwordSubmitBtn.click();
        await sleep(50);
        assert(!adminModal.classList.contains('hidden'), "Admin Modal should be visible");

        // Clean up any lingering notif modals
        document.querySelectorAll('.notif-modal').forEach(el => el.remove());

        // Spy on native alert
        let nativeAlertCalled = false;
        const origAlert = window.alert;
        window.alert = () => { nativeAlertCalled = true; };

        // Click Save Activities
        saveTasksBtn.click();
        await sleep(100);

        assert(!nativeAlertCalled, "Native alert should NOT be triggered on Save Activities");
        const notifModals = document.querySelectorAll('.notif-modal');
        const successModal = notifModals[notifModals.length - 1];
        assert(successModal !== undefined && successModal !== null, "Custom notification modal should appear on Save Activities");
        assert(successModal.querySelector('h2').textContent.includes("Activities Saved"), "Notification title should say Activities Saved");
        assert(successModal.querySelector('.notif-body-text').textContent.includes("Activities saved successfully!"), "Notification body should confirm activities saved");
        
        // Dismiss success modal
        const closeSuccessBtn = successModal.querySelector('.notif-close-btn');
        assert(closeSuccessBtn !== null, "Notification close button should exist");
        closeSuccessBtn.click();
        successModal.remove();
        await sleep(100);

        // Test Validation Error: Add empty task and click Save Activities
        const tasksBeforeDraft = JSON.stringify(state.tasks);
        addTaskBtn.click();
        const taskList = document.getElementById('admin-tasks-list');
        const items = taskList.querySelectorAll('.admin-task-item');
        const emptyItem = items[items.length - 1];
        emptyItem.querySelector('.task-name-input').value = ""; // Clear name

        saveTasksBtn.click();
        await sleep(100);

        assert(!nativeAlertCalled, "Native alert should NOT be triggered on empty activity name error");
        const errorModals = document.querySelectorAll('.notif-modal');
        const errModal = errorModals[errorModals.length - 1];
        assert(errModal !== undefined && errModal !== null, "Custom notification modal should appear for empty activity error");
        assert(errModal.querySelector('h2').textContent.includes("Activity Error"), "Error notification title should indicate Activity Error");
        assert(errModal.querySelector('.notif-body-text').textContent.includes("Activity name cannot be empty!"), "Error notification body should warn empty name");

        // Dismiss error modal
        const closeErrBtn = errModal.querySelector('.notif-close-btn');
        if (closeErrBtn) closeErrBtn.click();
        errModal.remove();
        await sleep(100);

        // Phase 0a: the unsaved empty row is a DOM-only draft. The failed save must
        // not have written it to state.tasks. (The old `state.tasks.pop()` cleanup
        // would now delete a real task.)
        assert(JSON.stringify(state.tasks) === tasksBeforeDraft, "Failed save must not leak the draft row into state.tasks");

        // Phase 2: closing with a draft raises the unsaved-changes guard; Discard drops it.
        closeAdminBtn.click();
        await sleep(50);
        const guardModal = document.getElementById('confirm-modal');
        assert(!guardModal.classList.contains('hidden') && document.getElementById('confirm-title').textContent.includes('Unsaved'), "Dirty close should raise the unsaved-changes guard");
        assert(!adminModal.classList.contains('hidden'), "Admin stays open behind the guard");
        document.getElementById('confirm-third-btn').click();
        await sleep(100);
        assert(adminModal.classList.contains('hidden'), "Admin Modal should close after Discard");
        assert(!taskList.querySelector('.admin-task-item[data-new="1"]'), "Discard should drop the unsaved draft row");
        assert(JSON.stringify(state.tasks) === tasksBeforeDraft, "Discard must leave state.tasks unchanged");

        window.alert = origAlert;
      }
      }

      if (__shouldRun('85')) {
      // ----------------------------------------------------
      // TEST CASE 85: Week Start Change and Prev/Next Navigation Header Color Preservation
      // ----------------------------------------------------
      console.log("Running Test Case 85: Week Start Change and Prev/Next Navigation Header Color Preservation...");
      {
        const prevWeekBtn = document.getElementById('prev-week-btn');
        const nextWeekBtn = document.getElementById('next-week-btn');
        const adminWeekStartSelect = document.getElementById('admin-week-start-select');

        // Save original weekStartDay
        const originalStartDay = state.weekStartDay || 0;

        // Change Week Start Day to Friday (5)
        adminWeekStartSelect.value = "5";
        adminWeekStartSelect.dispatchEvent(new Event('change'));
        await sleep(100);

        // Auto-confirm the dialog if confirm modal appears
        const confirmYesBtn = document.getElementById('confirm-yes-btn');
        if (confirmYesBtn && !document.getElementById('confirm-modal').classList.contains('hidden')) {
          confirmYesBtn.click();
          await sleep(100);
        }

        window.__test_helpers__.resetWeekGrid(false);
        await sleep(100);

        state = window.__app_state__ || state;
        assert(state.weekStartDay === 5, "State weekStartDay should now be 5 (Friday)");

        // Populate a past week history entry to enable prev button
        state.weeklyHistory = state.weeklyHistory || {};
        state.weeklyHistory['2026-08-07'] = {
          weekStartDay: 5,
          weeklyClaimed: false,
          badgeId: null,
          reward: ''
        };
        window.__test_helpers__.saveState();
        window.__test_helpers__.renderState(true);
        await sleep(50);

        // 1. Check current week headers
        let headers = document.querySelectorAll('.day-header');
        assert(headers[0].textContent === 'FRI', "Column 0 header should be FRI");
        assert(headers[1].textContent === 'SAT', "Column 1 header should be SAT");
        assert(!headers[0].classList.contains('past-week-header'), "Current week FRI header should NOT have past-week-header class");
        assert(!headers[1].classList.contains('past-week-header'), "Current week SAT header should NOT have past-week-header class");

        // Verify computed background color is not the past-week grey (#cbd5e1 = rgb(203, 213, 225))
        // .day-header has a 0.2s background-color transition; finish it so we read the
        // settled colour, not a mid-transition (or not-yet-started) grey. Fixes a flake.
        headers[0].getAnimations().forEach(an => an.finish());
        const friBg = window.getComputedStyle(headers[0]).backgroundColor;
        assert(!friBg.includes('203, 213, 225'), "Current week FRI header should not be grey");

        // 2. Click "Prev" to navigate to historical week
        prevWeekBtn.click();
        await sleep(100);

        headers = document.querySelectorAll('.day-header');
        assert(headers[0].classList.contains('past-week-header'), "Past week FRI header should have past-week-header class");
        assert(headers[1].classList.contains('past-week-header'), "Past week SAT header should have past-week-header class");

        // 3. Click "Next" to navigate back to current week
        nextWeekBtn.click();
        await sleep(100);

        headers = document.querySelectorAll('.day-header');
        assert(!headers[0].classList.contains('past-week-header'), "Returned current week FRI header should NOT have past-week-header class");
        assert(!headers[1].classList.contains('past-week-header'), "Returned current week SAT header should NOT have past-week-header class");

        // Check computed colors for current week
        headers[0].getAnimations().forEach(an => an.finish()); // settle the 0.2s transition (see above)
        const returnedFriBg = window.getComputedStyle(headers[0]).backgroundColor;
        assert(!returnedFriBg.includes('203, 213, 225'), "Returned current week FRI header should NOT be grey");

        const todayCol = (state.activeDay - state.weekStartDay + 7) % 7;
        const activeHeader = headers[todayCol];
        assert(activeHeader.classList.contains('active-day'), "Active day header should have active-day class");

        // Restore original weekStartDay
        adminWeekStartSelect.value = String(originalStartDay);
        adminWeekStartSelect.dispatchEvent(new Event('change'));
        await sleep(100);
        if (confirmYesBtn && !document.getElementById('confirm-modal').classList.contains('hidden')) {
          confirmYesBtn.click();
          await sleep(100);
        }
        state = window.__app_state__ || state;
      }
      }

      // ==========================================
      // Test Case 59: Dynamic Week Interval Resolution & Boundary Calculations
      // ==========================================
      if (__shouldRun('59')) {
        console.log("Running Test Case 59: Dynamic Week Interval Resolution & Boundary Calculations...");
        const helpers = window.__test_helpers__;
        helpers.resetState();

        const mockState = {
          weekStartDate: '2026-07-24', // Friday
          weekStartDay: 5,
          weeklyHistory: {
            '2026-07-06': { // Full week: Mon Jul 06 - Sun Jul 12
              weekStartDay: 1,
              weeklyClaimed: true,
              badgeId: 1,
              reward: 'Prize 1'
            },
            '2026-07-20': { // Cut-short week: Mon Jul 20 - Thu Jul 23 (4 days)
              weekStartDay: 1,
              weeklyClaimed: false,
              badgeId: 4,
              reward: 'Prize 2'
            }
          }
        };

        const intervals = getHistoricalWeekIntervals(mockState);
        assert(intervals.length === 3, `Expected 3 intervals, got ${intervals.length}`);

        // Interval 0: Full week 2026-07-06
        const int0 = intervals[0];
        assert(int0.startDate === '2026-07-06', "Interval 0 startDate should be 2026-07-06");
        assert(int0.actualEndDate === '2026-07-12', `Interval 0 actualEndDate should be 2026-07-12, got ${int0.actualEndDate}`);
        assert(int0.isPartial === false, "Interval 0 should not be partial");
        assert(int0.activeDaysCount === 7, "Interval 0 activeDaysCount should be 7");
        assert(int0.weekStartDay === 1, "Interval 0 weekStartDay should be 1 (Monday)");
        assert(int0.supersededDates.length === 0, "Interval 0 should have 0 superseded dates");

        // Interval 1: Cut-short week 2026-07-20
        const int1 = intervals[1];
        assert(int1.startDate === '2026-07-20', "Interval 1 startDate should be 2026-07-20");
        assert(int1.actualEndDate === '2026-07-23', `Interval 1 actualEndDate should be 2026-07-23, got ${int1.actualEndDate}`);
        assert(int1.nominalEndDate === '2026-07-26', "Interval 1 nominalEndDate should be 2026-07-26");
        assert(int1.isPartial === true, "Interval 1 should be marked as partial");
        assert(int1.activeDaysCount === 4, `Interval 1 activeDaysCount should be 4, got ${int1.activeDaysCount}`);
        assert(int1.weekStartDay === 1, "Interval 1 weekStartDay should be 1 (Monday)");
        assert(int1.supersededDates.length === 3, `Interval 1 should have 3 superseded dates, got ${int1.supersededDates.length}`);
        assert(int1.supersededDates[0] === '2026-07-24', "Interval 1 superseded date 0 should be 2026-07-24");
        assert(int1.supersededDates[1] === '2026-07-25', "Interval 1 superseded date 1 should be 2026-07-25");
        assert(int1.supersededDates[2] === '2026-07-26', "Interval 1 superseded date 2 should be 2026-07-26");
        assert(int1.rangeDisplay.includes('4 Days'), "Interval 1 rangeDisplay should include '4 Days'");

        // Interval 2: Active week 2026-07-24
        const int2 = intervals[2];
        assert(int2.startDate === '2026-07-24', "Interval 2 startDate should be 2026-07-24");
        assert(int2.actualEndDate === '2026-07-30', `Interval 2 actualEndDate should be 2026-07-30, got ${int2.actualEndDate}`);
        assert(int2.isCurrentWeek === true, "Interval 2 should be marked as current week");
        assert(int2.weekStartDay === 5, "Interval 2 weekStartDay should be 5 (Friday)");

        helpers.resetState();
      }

      // ==========================================
      // Test Case 60: Partial Week 7-Column Grid Rendering & Superseded Styling
      // ==========================================
      if (__shouldRun('60')) {
        console.log("Running Test Case 60: Partial Week 7-Column Grid Rendering & Superseded Styling...");
        const helpers = window.__test_helpers__;
        const state = window.__app_state__;
        helpers.resetState();

        state.weekStartDate = '2026-07-24'; // Friday start active
        state.weekStartDay = 5;
        state.weeklyHistory = {
          '2026-07-20': { // Cut-short week: Mon Jul 20 - Thu Jul 23 (4 days)
            weekStartDay: 1,
            weeklyClaimed: false,
            badgeId: 25, // Pikachu
            reward: 'Special Game'
          }
        };
        // Add task check on Mon Jul 20
        state.grid['2026-07-20-piano'] = true;
        helpers.saveState();

        // View cut-short past week
        helpers.setViewingWeekStartDate('2026-07-20');
        helpers.renderState(true);
        await sleep(100);

        // 1. Verify day headers show Monday start for this viewing week
        const headers = document.querySelectorAll('.day-header');
        const expectedHeaders = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
        headers.forEach((th, index) => {
          assert(th.textContent === expectedHeaders[index], `Day header ${index} should be ${expectedHeaders[index]}, got ${th.textContent}`);
        });

        // 2. Verify active day cells (Mon-Thu: indices 0..3) vs superseded cells (Fri-Sun: indices 4..6)
        const pianoRow = document.querySelector('tr.task-row[data-task="piano"]');
        assert(pianoRow !== null, "Piano task row should exist");

        const checkCells = pianoRow.querySelectorAll('td.checkbox-cell');
        assert(checkCells.length === 7, `Expected 7 checkbox cells, got ${checkCells.length}`);

        // Days 0..3: Not superseded
        for (let d = 0; d <= 3; d++) {
          assert(!checkCells[d].classList.contains('superseded-cell'), `Column ${d} should not have superseded-cell class`);
        }

        // Days 4..6: Superseded with hatch pattern and title
        for (let d = 4; d <= 6; d++) {
          assert(checkCells[d].classList.contains('superseded-cell'), `Column ${d} should have superseded-cell class`);
          assert(checkCells[d].title.includes("These days moved to your new chart!"), `Column ${d} should have encouraging title`);
          const checkbox = checkCells[d].querySelector('input[type="checkbox"]');
          assert(checkbox && checkbox.disabled, `Column ${d} checkbox should be disabled`);
        }

        // Verify excused/bonus ball in superseded column inherits hatch styling
        state.excused['2026-07-24-piano'] = true;
        helpers.renderState(true);
        await sleep(50);
        const excusedSupersededCell = document.querySelector('tr[data-task="piano"] td.checkbox-cell.superseded-cell.excused-cell');
        assert(excusedSupersededCell !== null, "Excused bonus ball in superseded column should have both classes");
        const bonusPokeball = excusedSupersededCell.querySelector('.pokeball');
        const computedBgImage = window.getComputedStyle(bonusPokeball).backgroundImage;
        assert(computedBgImage.includes('gradient'), `Bonus ball in superseded cell should have diagonal hatch gradient background, got ${computedBgImage}`);

        // 3. Verify Daily Total cells for superseded days
        const totalCells = document.querySelectorAll('tr.total-row td.day-total-cell');
        for (let d = 4; d <= 6; d++) {
          assert(totalCells[d].classList.contains('superseded-total'), `Day total ${d} should have superseded-total class`);
          assert(totalCells[d].textContent.includes('➖'), `Day total ${d} should show dash/hatch icon`);
        }

        // 4. Verify weekly badge status chip for cut-short week
        const badgeStatus = document.getElementById('badge-status');
        assert(badgeStatus && badgeStatus.textContent.includes('Rolled Forward to New Chart'), "Badge status should show friendly rolled forward status");

        helpers.resetState();
      }

      // ==========================================
      // Test Case 61: Discrete Chronological Timeline Navigation
      // ==========================================
      if (__shouldRun('61')) {
        console.log("Running Test Case 61: Discrete Chronological Timeline Navigation...");
        const helpers = window.__test_helpers__;
        const state = window.__app_state__;
        helpers.resetState();

        state.weekStartDate = '2026-07-24'; // Active Friday start
        state.weekStartDay = 5;
        state.weeklyHistory = {
          '2026-07-06': { weekStartDay: 1, weeklyClaimed: true, badgeId: 1 },
          '2026-07-20': { weekStartDay: 1, weeklyClaimed: false, badgeId: 4 }
        };
        helpers.saveState();

        helpers.setViewingWeekStartDate('2026-07-24');
        helpers.renderState(true);
        await sleep(100);

        const prevBtn = document.getElementById('prev-week-btn');
        const nextBtn = document.getElementById('next-week-btn');

        assert(nextBtn.disabled === true, "Next button should be disabled at current week");
        assert(prevBtn.disabled === false, "Prev button should be enabled");

        // Step back: from 2026-07-24 -> 2026-07-20
        prevBtn.click();
        await sleep(100);

        assert(document.getElementById('week-range-display').textContent.includes('4 Days'), "Header should display 4 Days for cut-short week");
        assert(nextBtn.disabled === false, "Next button should be enabled on middle week");
        assert(prevBtn.disabled === false, "Prev button should be enabled on middle week");

        // Step back: from 2026-07-20 -> 2026-07-06
        prevBtn.click();
        await sleep(100);

        assert(prevBtn.disabled === true, "Prev button should be disabled at earliest interval");
        assert(nextBtn.disabled === false, "Next button should be enabled");

        // Step forward: from 2026-07-06 -> 2026-07-20
        nextBtn.click();
        await sleep(100);
        assert(document.getElementById('week-range-display').textContent.includes('4 Days'), "Header should show 2026-07-20 range");

        // Step forward: from 2026-07-20 -> 2026-07-24
        nextBtn.click();
        await sleep(100);
        assert(nextBtn.disabled === true, "Next button should be disabled at current active week");

        helpers.resetState();
      }

      // ==========================================
      // Test Case 62: Admin Smart Start-Day Transition & Mega Milestone Integrity
      // ==========================================
      if (__shouldRun('62')) {
        console.log("Running Test Case 62: Admin Smart Start-Day Transition & Mega Milestone Integrity...");
        const helpers = window.__test_helpers__;
        let state = window.__app_state__;
        helpers.resetState();

        state.weekStartDate = '2026-07-20'; // Monday start
        state.weekStartDay = 1;
        state.activeDay = 5; // Friday (simulate transition on or after Friday)
        state.megaWeeks = 2; // 2 badges collected toward Mega
        state.reward = 'Ice Cream';
        state.megaReward = 'Lego Set';
        helpers.saveState();
        helpers.renderState(true);
        await sleep(100);

        const adminBtn = document.getElementById('admin-btn');
        adminBtn.click();
        await sleep(100);

        const passwordInput = document.getElementById('password-input');
        const submitBtn = document.getElementById('password-submit-btn');
        passwordInput.value = 'zxcv';
        submitBtn.click();
        await sleep(100);

        const adminWeekStartSelect = document.getElementById('admin-week-start-select');
        assert(adminWeekStartSelect !== null, "Admin week start select should exist");

        // Change from Monday (1) to Friday (5)
        adminWeekStartSelect.value = '5';
        adminWeekStartSelect.dispatchEvent(new Event('change'));
        await sleep(100);

        const confirmModal = document.getElementById('confirm-modal');
        assert(!confirmModal.classList.contains('hidden'), "Smart transition confirmation modal should open");
        
        // Confirm change
        const confirmYesBtn = document.getElementById('confirm-yes-btn');
        confirmYesBtn.click();
        await sleep(100);

        state = window.__app_state__;
        assert(state.weekStartDay === 5, "State weekStartDay should be updated to 5 (Friday)");
        assert(state.megaWeeks === 2, `state.megaWeeks should remain 2 (preserved, not incremented or reset), got ${state.megaWeeks}`);

        // Verify partial week archived into weeklyHistory
        assert(state.weeklyHistory['2026-07-20'] !== undefined, "Prior week 2026-07-20 should be archived in weeklyHistory");
        assert(state.weeklyHistory['2026-07-20'].weekStartDay === 1, "Archived week should record historical start day 1 (Monday)");
        assert(state.weeklyHistory['2026-07-20'].megaWeeks === 2, "Archived entry should record megaWeeks = 2");

        // Clean up
        const closeAdminBtn = document.getElementById('close-admin-modal-btn');
        if (closeAdminBtn) closeAdminBtn.click();
        helpers.resetState();
      }

      // ==========================================
      // Test Case 63: Timeline Mutation JSON Schema & Data Invariant Integrity
      // ==========================================
      if (__shouldRun('63')) {
        console.log("Running Test Case 63: Timeline Mutation JSON Schema & Data Invariant Integrity...");
        const helpers = window.__test_helpers__;
        let state = window.__app_state__;
        helpers.resetState();

        // 1. Establish a rich, realistic profile state
        state.activePartnerInstanceId = '172';
        state.partnerFamily = '172';
        state.partnersData = {
          '172': { familyId: '172', level: 3, xp: 45, stageId: '25' }, // Raichu/Pikachu
          '4': { familyId: '4', level: 2, xp: 20, stageId: '5' }
        };
        state.starVault = {
          earnedDates: ['2026-07-06', '2026-07-07', '2026-07-13', '2026-07-14'],
          totalTraded: 30
        };
        state.collectedBadges = [
          { id: 25, name: 'Pikachu', dateEarned: '2026-07-12', megaWeeks: 0 },
          { id: 4, name: 'Charmander', dateEarned: '2026-07-19', megaWeeks: 1 }
        ];
        state.weeklyRewardOptions = [
          { value: 'Custom 1', text: 'Custom 1' },
          { value: 'Custom 2', text: 'Custom 2' }
        ];
        state.megaRewardOptions = [
          { value: 'Mega Lego', text: 'Mega Lego' }
        ];
        state.megaWeeks = 2;
        state.reward = 'Custom 1';
        state.megaReward = 'Mega Lego';
        state.weekStartDate = '2026-07-20'; // Monday start
        state.weekStartDay = 1;
        state.weeklyHistory = {
          '2026-07-06': {
            weekStartDay: 1,
            reward: 'Reward A',
            megaReward: 'Mega A',
            weeklyClaimed: true,
            badgeId: 25,
            xpEarned: 150,
            megaWeeks: 0
          },
          '2026-07-13': {
            weekStartDay: 1,
            reward: 'Reward B',
            megaReward: 'Mega A',
            weeklyClaimed: true,
            badgeId: 4,
            xpEarned: 180,
            megaWeeks: 1
          }
        };
        // Add historical and current grid keys
        state.grid['2026-07-06-piano'] = true;
        state.grid['2026-07-20-piano'] = true;
        state.grid['2026-07-21-math'] = true;
        state.excused['2026-07-20-chinese'] = true;

        helpers.saveState();
        helpers.renderState(true);
        await sleep(100);

        // 2. Perform sequence of timeline shifts and navigation operations
        // A. Open Admin and shift week start from Monday (1) to Friday (5)
        const adminBtn = document.getElementById('admin-btn');
        adminBtn.click();
        await sleep(100);

        const passwordInput = document.getElementById('password-input');
        const passwordSubmitBtn = document.getElementById('password-submit-btn');
        passwordInput.value = 'zxcv';
        passwordSubmitBtn.click();
        await sleep(100);

        const adminWeekStartSelect = document.getElementById('admin-week-start-select');
        adminWeekStartSelect.value = '5';
        adminWeekStartSelect.dispatchEvent(new Event('change'));
        await sleep(100);

        const confirmYesBtn = document.getElementById('confirm-yes-btn');
        assert(confirmYesBtn !== null, "Confirm yes button should exist for start day transition");
        confirmYesBtn.click();
        await sleep(100);

        // B. Step back through intervals to earliest week and back forward
        const prevBtn = document.getElementById('prev-week-btn');
        const nextBtn = document.getElementById('next-week-btn');
        prevBtn.click();
        await sleep(50);
        prevBtn.click();
        await sleep(50);
        nextBtn.click();
        await sleep(50);
        nextBtn.click();
        await sleep(50);

        // C. Perform another rapid shift (e.g. to Sunday)
        adminWeekStartSelect.value = '0';
        adminWeekStartSelect.dispatchEvent(new Event('change'));
        await sleep(100);
        if (!document.getElementById('confirm-modal').classList.contains('hidden')) {
          confirmYesBtn.click();
          await sleep(100);
        }

        const closeAdminBtn = document.getElementById('close-admin-modal-btn');
        if (closeAdminBtn) closeAdminBtn.click();

        state = window.__app_state__;

        // 3. Rigorous JSON Schema & Data Invariant Integrity Verifications
        // A. JSON Serialization & Round-Trip
        const serialized = JSON.stringify(state);
        assert(typeof serialized === 'string' && serialized.length > 500, "State must serialize to a non-empty JSON string");
        assert(!serialized.includes('NaN'), "Serialized JSON must not contain NaN");

        const deserialized = JSON.parse(serialized);
        assert(deserialized.version === window.__test_helpers__.LATEST_SCHEMA_VERSION, `JSON version must be the latest schema, got ${deserialized.version}`);
        assert(typeof deserialized.grid === 'object' && !Array.isArray(deserialized.grid), "Grid must remain a key-value map");
        assert(typeof deserialized.excused === 'object' && !Array.isArray(deserialized.excused), "Excused must remain a key-value map");
        assert(typeof deserialized.weeklyHistory === 'object' && !Array.isArray(deserialized.weeklyHistory), "weeklyHistory must remain an object map");

        // B. Partner Progress Invariant (Levels & XP untouched)
        assert(deserialized.partnersData['172'].level === 3, "Partner level must remain 3");
        assert(deserialized.partnersData['172'].xp === 45, "Partner XP must remain 45");
        assert(deserialized.partnersData['172'].stageId === '25', "Partner stageId must remain '25'");

        // C. Star Vault Invariant (Historical stars preserved)
        assert(deserialized.starVault.earnedDates.includes('2026-07-06'), "Historical earned date 2026-07-06 must be preserved in Star Vault");
        assert(deserialized.starVault.earnedDates.includes('2026-07-13'), "Historical earned date 2026-07-13 must be preserved in Star Vault");
        assert(deserialized.starVault.totalTraded === 30, `Star Vault totalTraded must remain 30, got ${deserialized.starVault.totalTraded}`);

        // D. Collected Badges Invariant
        assert(deserialized.collectedBadges.length === 2, `Collected badges count must remain 2, got ${deserialized.collectedBadges.length}`);
        assert(deserialized.collectedBadges.some(b => b.id === 25), "Pikachu badge must be present in collectedBadges");
        assert(deserialized.collectedBadges.some(b => b.id === 4), "Charmander badge must be present in collectedBadges");

        // E. Mega Milestone Invariant
        assert(deserialized.megaWeeks === 2, `state.megaWeeks must remain 2 across partial cutoffs, got ${deserialized.megaWeeks}`);

        // F. Weekly History Map Integrity
        assert(deserialized.weeklyHistory['2026-07-06'] !== undefined, "Original history 2026-07-06 must remain intact");
        assert(deserialized.weeklyHistory['2026-07-13'] !== undefined, "Original history 2026-07-13 must remain intact");
        Object.keys(deserialized.weeklyHistory).forEach(weekKey => {
          const entry = deserialized.weeklyHistory[weekKey];
          assert(/^\d{4}-\d{2}-\d{2}$/.test(weekKey), `weeklyHistory key must be YYYY-MM-DD, got ${weekKey}`);
          assert(typeof entry.weekStartDay === 'number' && entry.weekStartDay >= 0 && entry.weekStartDay <= 6, `Entry ${weekKey} weekStartDay must be 0-6`);
          assert(entry.megaWeeks !== undefined, `Entry ${weekKey} must preserve megaWeeks`);
        });

        // G. Diagnostics Validation (Zero Corruption Issues)
        const diagResult = runStateDiagnostics();
        assert(diagResult.issues.length === 0, `runStateDiagnostics must report 0 issues, got: ${JSON.stringify(diagResult.issues)}`);
        assert(diagResult.fixed.length === 0, `runStateDiagnostics must require 0 fixes, got: ${JSON.stringify(diagResult.fixed)}`);

        helpers.resetState();
      }

            // ==========================================
      // Test Case 64: Smart Micro-Week Consolidation & Circular Start-Day Shifts
      // ==========================================
      if (__shouldRun('64')) {
        console.log("Running Test Case 64: Smart Micro-Week Consolidation & Circular Start-Day Shifts...");
        const helpers = window.__test_helpers__;
        let state = window.__app_state__;
        helpers.resetState();

        // 1. Verify Singular vs Plural Date Range Grammar
        const singleDayRange = getFormattedDateRange("2026-08-10", "2026-08-10", true, 1);
        assert(singleDayRange.includes("1 Day"), "Single day range should use 1 Day, got: " + singleDayRange);
        assert(!singleDayRange.includes("1 Days"), "Single day range should NOT contain 1 Days, got: " + singleDayRange);

        const multiDayRange = getFormattedDateRange("2026-08-10", "2026-08-12", true, 3);
        assert(multiDayRange.includes("3 Days"), "Multi-day range should use 3 Days, got: " + multiDayRange);

        // 2. Test Multi-Shift Micro-Week Consolidation
        state.weekStartDate = "2026-08-10";
        state.weekStartDay = 1;
        state.activeDay = 3; // Wednesday (simulate transition occurring on or after target shift day)
        state.weeklyHistory = {};
        state.grid["2026-08-10-piano"] = true;
        helpers.saveState();
        helpers.renderState(true);
        await sleep(100);

        const adminBtn = document.getElementById("admin-btn");
        adminBtn.click();
        await sleep(100);

        const passwordInput = document.getElementById("password-input");
        const passwordSubmitBtn = document.getElementById("password-submit-btn");
        passwordInput.value = "zxcv";
        passwordSubmitBtn.click();
        await sleep(100);

        const adminWeekStartSelect = document.getElementById("admin-week-start-select");
        const confirmYesBtn = document.getElementById("confirm-yes-btn");

        // Shift 1: Shift to Tuesday (2) of current week (Aug 11)
        adminWeekStartSelect.value = "2";
        adminWeekStartSelect.dispatchEvent(new Event("change"));
        await sleep(100);
        assert(!document.getElementById("confirm-modal").classList.contains("hidden"), "Confirm modal should open");
        
        // Verify permanent warning callout exists in modal
        const warningCallout = document.querySelector(".transition-warning-callout");
        assert(warningCallout !== null, "Permanent schedule change warning callout should exist");
        assert(warningCallout.textContent.includes("Permanent Schedule Change"), "Warning callout should have header text");
        assert(warningCallout.textContent.includes("Fix last week") && !warningCallout.textContent.includes("cannot be edited"), "Warning callout points to Fix last week, not 'history cannot be edited'");

        confirmYesBtn.click();
        await sleep(100);

        state = window.__app_state__;
        assert(state.weeklyHistory["2026-08-10"] !== undefined, "Monday anchor should be created in weeklyHistory");
        assert(state.weekStartDate === "2026-08-11", "Active weekStartDate should be Tuesday 2026-08-11");

        // Shift 2: Shift to Wednesday (3) of current week (Aug 12)
        adminWeekStartSelect.value = "3";
        adminWeekStartSelect.dispatchEvent(new Event("change"));
        await sleep(100);
        confirmYesBtn.click();
        await sleep(100);

        state = window.__app_state__;
        // Verify Smart Consolidation: weeklyHistory must NOT have a separate entry for 2026-08-11!
        assert(state.weeklyHistory["2026-08-11"] === undefined, "Tuesday fragment should be consolidated into Monday anchor, not duplicated");
        assert(state.weeklyHistory["2026-08-10"] !== undefined, "Monday anchor must remain intact");
        assert(state.weeklyHistory["2026-08-10"].weekStartDay === 1, "Monday anchor must retain historical start day 1 (Earliest Anchor Rule)");

        // 3. Verify Historical Interval Resolution for Consolidated Span
        helpers.setViewingWeekStartDate("2026-08-10");
        helpers.renderState(true);
        await sleep(100);

        const intervals = getHistoricalWeekIntervals(state, "2026-08-10");
        const pastInterval = intervals.find(i => i.startDate === "2026-08-10");
        assert(pastInterval !== null, "Consolidated historical interval should exist");
        assert(pastInterval.actualEndDate === "2026-08-11", "Consolidated interval should span Mon-Tue (actualEndDate: 2026-08-11), got " + pastInterval.actualEndDate);
        assert(pastInterval.activeDaysCount === 2, "Active days count should be 2, got " + pastInterval.activeDaysCount);
        assert(pastInterval.rangeDisplay.includes("2 Days"), "Header range display should say 2 Days, got: " + pastInterval.rangeDisplay);

        const closeAdminBtn = document.getElementById("close-admin-modal-btn");
        if (closeAdminBtn) closeAdminBtn.click();
        helpers.resetState();
      }

            // ==========================================
      // Test Case 65: Active Week Forward-Hashing, Reversibility, and Shortened Rollover
      // ==========================================
      if (__shouldRun('65')) {
        console.log("Running Test Case 65: Active Week Forward-Hashing & Reversibility...");
        const helpers = window.__test_helpers__;
        let state = window.__app_state__;
        helpers.resetState();

        // 1. Setup active week starting Monday Aug 10
        helpers.resetState();
        state = window.__app_state__;
        state.weekStartDate = "2026-08-10";
        state.weekStartDay = 1;
        state.activeDay = 3; // Wednesday
        state.weeklyHistory = {};
        if (helpers.setViewingWeekStartDate) helpers.setViewingWeekStartDate("2026-08-10");
        helpers.saveState();
        helpers.renderState(true);
        await sleep(100);

        const adminBtn = document.getElementById("admin-btn");
        adminBtn.click();
        await sleep(100);

        const passwordInput = document.getElementById("password-input");
        const passwordSubmitBtn = document.getElementById("password-submit-btn");
        passwordInput.value = "zxcv";
        passwordSubmitBtn.click();
        await sleep(100);

        const adminWeekStartSelect = document.getElementById("admin-week-start-select");
        const confirmModal = document.getElementById("confirm-modal");
        const confirmYesBtn = document.getElementById("confirm-yes-btn");

        // 2. Select Friday (5) from Admin when today is Wednesday
        adminWeekStartSelect.value = "5";
        adminWeekStartSelect.dispatchEvent(new Event("change"));
        await sleep(100);

        assert(!confirmModal.classList.contains("hidden"), "Confirm modal should open for Friday future shift");
        const modalTitle = confirmModal.querySelector("#confirm-title");
        assert(modalTitle.textContent.includes("Starting Friday"), "Modal title should announce Starting Friday");

        const scheduleNotice = confirmModal.querySelector(".transition-info-callout");
        assert(scheduleNotice !== null, "Reversible schedule notice should exist");
        assert(scheduleNotice.textContent.includes("modify or revert"), "Notice should explain schedule is modifiable before Friday");

        // Apply change
        confirmYesBtn.click();
        await sleep(100);

        state = window.__app_state__;
        assert(state.pendingWeekStartDate === "2026-08-14", "pendingWeekStartDate should be 2026-08-14");
        assert(state.pendingWeekStartDay === 5, "pendingWeekStartDay should be 5");

        // 3. Verify Active Grid Hashing
        const headers = document.querySelectorAll(".day-header");
        assert(headers.length === 7, "Should render 7 day headers");
        // Mon-Thu (indices 0-3) active, Fri-Sun (indices 4-6) hashed
        assert(!headers[0].classList.contains("superseded-header"), "Monday header should be active");
        assert(!headers[3].classList.contains("superseded-header"), "Thursday header should be active");
        assert(headers[4].classList.contains("superseded-header"), "Friday header should be superseded/hashed");
        assert(headers[5].classList.contains("superseded-header"), "Saturday header should be superseded/hashed");
        assert(headers[6].classList.contains("superseded-header"), "Sunday header should be superseded/hashed");

        // Verify clicking hashed Friday header is completely blocked
        headers[4].click();
        await sleep(50);
        assert(confirmModal.classList.contains("hidden"), "Confirm modal should NOT open when clicking hashed Friday header");
        assert(state.activeDay === 3, "state.activeDay should remain Wednesday (3) when clicking hashed Friday header");

        const dateRangeEl = document.getElementById("week-range-display");
        assert(dateRangeEl.textContent.includes("4 Days"), "Date range should display 4 Days, got: " + dateRangeEl.textContent);

        // 4. Test Reversibility (switching back to Monday before Friday arrives)
        adminWeekStartSelect.value = "1";
        adminWeekStartSelect.dispatchEvent(new Event("change"));
        await sleep(100);

        state = window.__app_state__;
        assert(state.pendingWeekStartDate === undefined, "pendingWeekStartDate should be cleared on revert");
        const revertedHeaders = document.querySelectorAll(".day-header");
        assert(!revertedHeaders[4].classList.contains("superseded-header"), "Friday header should un-hash upon revert");
        assert(!revertedHeaders[6].classList.contains("superseded-header"), "Sunday header should un-hash upon revert");

        // 5. Re-apply Friday shift and test resetWeekGrid()
        adminWeekStartSelect.value = "5";
        adminWeekStartSelect.dispatchEvent(new Event("change"));
        await sleep(100);
        confirmYesBtn.click();
        await sleep(100);

        state = window.__app_state__;
        assert(state.pendingWeekStartDate === "2026-08-14", "pendingWeekStartDate should be set to 2026-08-14");

        // Trigger resetWeekGrid()
        window.__test_helpers__.resetWeekGrid(false);
        await sleep(100);

        state = window.__app_state__;
        assert(state.weeklyHistory["2026-08-10"] !== undefined, "Shortened week 2026-08-10 should be archived into weeklyHistory");
        assert(state.weeklyHistory["2026-08-10"].weekStartDay === 1, "Archived week should record weekStartDay 1");
        assert(state.weekStartDate === "2026-08-14", "Active weekStartDate should be 2026-08-14");
        assert(state.weekStartDay === 5, "Active weekStartDay should be 5 (Friday)");
        assert(state.pendingWeekStartDate === undefined, "pendingWeekStartDate should be cleared after rollover");

        const closeAdminBtn = document.getElementById("close-admin-modal-btn");
        if (closeAdminBtn) closeAdminBtn.click();
        helpers.resetState();
      }

      // ==========================================
      // Test Case 66: Centralized Column State Machine Unit & Integration Suite
      // ==========================================
      if (__shouldRun('66')) {
        console.log("Running Test Case 66: Centralized Column State Machine Unit & Integration Suite...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        let state = window.__app_state__;

        // 1. Test Active Week Column States dynamically based on today's real day
        const todayDate = getLocalDate(state?.timezoneOffset);
        const todayRealDay = todayDate.getDay();
        const currentWeekStartStr = formatLocalDate(getWeekStart(todayDate, 0));
        
        state.weekStartDate = currentWeekStartStr;
        state.weekStartDay = 0; // Sunday
        state.activeDay = todayRealDay; // Today
        
        // Pure resolution with allowFutureEdits = false
        let colStates = getWeekColumnStates(state, currentWeekStartStr, { allowFutureEdits: false });
        assert(colStates.length === 7, "getWeekColumnStates should return 7 columns");
        
        const todayColIdx = todayRealDay; // Sunday start means col index === day of week
        assert(colStates[todayColIdx].state === 'ACTIVE_TODAY', `Today column (${todayColIdx}) should be ACTIVE_TODAY`);
        assert(colStates[todayColIdx].headerClass === 'active-day', `Today headerClass should be active-day`);
        assert(colStates[todayColIdx].canCheckTaskNormal === true, `Today canCheckTaskNormal should be true`);
        assert(colStates[todayColIdx].canToggleException === true, `Today canToggleException should be true`);
        assert(colStates[todayColIdx].canSelectHeader === false, `Today canSelectHeader should be false (already selected)`);

        // Past columns before today (if any) should be SELECTABLE_PAST
        for (let d = 0; d < todayColIdx; d++) {
          assert(colStates[d].state === 'SELECTABLE_PAST', `Past Column ${d} should be SELECTABLE_PAST`);
          assert(colStates[d].canSelectHeader === true, `Past Column ${d} canSelectHeader should be true`);
          assert(colStates[d].requiresSwitchConfirmation === true, `Past Column ${d} requiresSwitchConfirmation should be true`);
        }

        // Future columns after today (if any) should be FUTURE_LOCKED
        for (let d = todayColIdx + 1; d < 7; d++) {
          assert(colStates[d].state === 'FUTURE_LOCKED', `Future Column ${d} should be FUTURE_LOCKED`);
          assert(colStates[d].headerClass === 'future-day-header', `Future Column ${d} headerClass should be future-day-header`);
          assert(colStates[d].canCheckTaskNormal === false, `Future Column ${d} canCheckTaskNormal should be false`);
          assert(colStates[d].canToggleException === true, `Future Column ${d} canToggleException should be true (Scenario 10)`);
          assert(colStates[d].isCellDisabled === true, `Future Column ${d} isCellDisabled should be true`);
        }

        // 2. Test Pending Shift Superseded Precedence
        state.weekStartDate = "2026-08-16";
        state.pendingWeekStartDate = "2026-08-21"; // Friday
        colStates = getWeekColumnStates(state, "2026-08-16", { allowFutureEdits: false });
        assert(colStates[5].state === 'SUPERSEDED', "Friday column should be SUPERSEDED");
        assert(colStates[5].headerClass === 'superseded-header', "Friday headerClass should be superseded-header");
        assert(colStates[5].tooltip.includes("These days moved to your new chart! 🚀"), "Friday tooltip should contain rocket message");
        assert(colStates[5].canToggleException === false, "Superseded column should NOT allow exception toggling");
        assert(colStates[5].canCheckTaskNormal === false, "Superseded column should NOT allow normal checks");
        assert(colStates[6].state === 'SUPERSEDED', "Saturday column should also be SUPERSEDED");

        // 3. Test Historical Week Evaluation
        state.weeklyHistory = {
          "2026-08-09": { weekStartDay: 0, reward: "test", weeklyClaimed: true }
        };
        const pastColStates = getWeekColumnStates(state, "2026-08-09", { allowFutureEdits: false });
        for (let d = 0; d < 7; d++) {
          assert(pastColStates[d].state === 'HISTORICAL', `Historical week column ${d} should be HISTORICAL`);
          assert(pastColStates[d].headerClass === 'past-week-header', `Historical column ${d} headerClass should be past-week-header`);
          assert(pastColStates[d].canSelectHeader === false, `Historical column ${d} canSelectHeader should be false`);
          assert(pastColStates[d].canCheckTaskNormal === false, `Historical column ${d} canCheckTaskNormal should be false`);
          assert(pastColStates[d].canToggleException === false, `Historical column ${d} canToggleException should be false`);
        }

        // 4. Test DOM Rendering and Data Attributes
        delete state.pendingWeekStartDate;
        state.activeDay = todayRealDay;
        helpers.renderState(true);
        await sleep(50);

        const headers = document.querySelectorAll('.day-header');
        assert(headers[todayRealDay].dataset.columnState !== undefined, "Headers should have data-column-state attribute");
        assert(headers[todayRealDay].classList.contains('active-day'), "Active header should have active-day class");

        const checkboxes = document.querySelectorAll('#grid-tbody tr.task-row td.checkbox-cell');
        if (checkboxes.length > 0) {
          assert(checkboxes[0].dataset.columnState !== undefined, "Checkbox cells should have data-column-state attribute");
        }

        helpers.resetState();
        await sleep(50);
      }

      // ==========================================
      // Test Case 67: Onix -> Steelix Evolution Line & Shop Sparkle
      // ==========================================
      if (__shouldRun('67')) {
        console.log("Running Test Case 67: Onix -> Steelix Evolution Line & Shop Sparkle...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        let state = window.__app_state__;

        // 1. Verify static data mappings
        assert(POKEMON_MAP[95] === "Onix", "Pokedex 95 should be Onix");
        assert(POKEMON_MAP[208] === "Steelix", "Pokedex 208 should be Steelix");
        assert(POKEMON_TYPES[95] === "Rock", "Onix type should be Rock");
        assert(POKEMON_TYPES[208] === "Steel", "Steelix type should be Steel");
        assert(EVOLUTIONS['95'] !== undefined, "Onix should have an evolution definition");
        assert(EVOLUTIONS['95'].stages.length === 3, "Onix evolution should have 3 stages (Mega Steelix added 2026-11-07, TC138)");
        assert(EVOLUTIONS['95'].stages[2].id === '10072' && EVOLUTIONS['95'].stages[2].level === 10, "Stage 3 should be Mega Steelix at level 10");
        assert(EVOLUTIONS['95'].stages[0].id === '95' && EVOLUTIONS['95'].stages[0].level === 1, "Stage 1 should be Onix at level 1");
        assert(EVOLUTIONS['95'].stages[1].id === '208' && EVOLUTIONS['95'].stages[1].level === 5, "Stage 2 should be Steelix at level 5");
        assert(EVOLVED_POKEMON_IDS.has(208), "Steelix (208) should be in EVOLVED_POKEMON_IDS");

        // 2. Verify Shop Behavior
        helpers.openPokemonShop();
        await sleep(50);

        const onixCard = document.querySelector('.shop-item-card[data-id="95"]');
        assert(onixCard !== null, "Onix card should exist in shop");
        const onixSparkle = onixCard.querySelector('.shop-item-sparkle');
        assert(onixSparkle !== null, "Onix card in shop should display evolution sparkle ✨");

        const steelixCard = document.querySelector('.shop-item-card[data-id="208"]');
        assert(steelixCard === null, "Steelix (evolved form) should NOT be listed directly as a purchasable card in the shop");

        const closeShopBtn = document.getElementById('close-shop-modal-btn');
        if (closeShopBtn) closeShopBtn.click();
        await sleep(50);

        // 3. Verify Active Partner Evolution & Devolution
        state.activePartnerInstanceId = '95';
        state.partnerFamily = '95';
        state.partnersData['95'] = { familyId: '95', level: 4, xp: 95, stageId: '95' };
        state.reward = "Test Reward";
        state.megaReward = "Test Mega";
        const todayRealDay = getLocalDate(state?.timezoneOffset).getDay();
        state.activeDay = todayRealDay;
        saveState();
        helpers.renderState(true);
        await sleep(50);

        const partnerNameEl = document.getElementById('partner-name');
        assert(partnerNameEl.textContent.includes("Onix"), "HUD should display Onix at Level 4");

        const targetCheckbox = document.querySelector(`input[data-day="${todayRealDay}"][data-task="piano"]`);
        assert(targetCheckbox !== null, "Target task checkbox should exist");

        // Click to check (Gain 5 XP -> Level 5, 0 XP -> Evolve to Steelix '208')
        targetCheckbox.click();
        await sleep(100);

        assert(state.partnersData['95'].level === 5, "Onix should level up to Level 5");
        assert(state.partnersData['95'].stageId === '208', "Onix partner stageId should evolve to Steelix (208)");
        assert(partnerNameEl.textContent.includes("Steelix"), "HUD should display Steelix at Level 5");

        // Dismiss evolution notification modal if present
        const notifModal = document.querySelector('.notif-modal');
        if (notifModal) {
          const closeBtn = notifModal.querySelector('.notif-close-btn');
          if (closeBtn) closeBtn.click();
          notifModal.remove();
          await sleep(50);
        }

        // Click to uncheck (Lose 5 XP -> Level 4, 95 XP -> Devolve to Onix '95')
        targetCheckbox.click();
        await sleep(100);

        assert(state.partnersData['95'].level === 4, "Partner level should drop to 4");
        assert(state.partnersData['95'].stageId === '95', "Partner should devolve back to Onix (95)");
        assert(partnerNameEl.textContent.includes("Onix"), "HUD should display Onix after devolution");

        // Dismiss devolution notification modal if present
        const devolveModal = document.querySelector('.notif-modal');
        if (devolveModal) {
          const closeBtn = devolveModal.querySelector('.notif-close-btn');
          if (closeBtn) closeBtn.click();
          devolveModal.remove();
          await sleep(50);
        }

        helpers.resetState();
        await sleep(50);
      }

      // 68. Test Phase 1: Rest Day Passes & Overachiever Bonus Tasks
      if (__shouldRun('68')) {
        console.log("Running Test Case 68: Rest Day Passes & Overachiever Bonus Tasks (Phase 1)...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(50);

        // Set rewards to allow task checking
        const rewardSelect = document.getElementById('reward-select');
        const megaRewardSelect = document.getElementById('mega-reward-select');
        rewardSelect.value = "Blanket Fort";
        rewardSelect.dispatchEvent(new Event('change'));
        megaRewardSelect.value = "Dessert Outing";
        megaRewardSelect.dispatchEvent(new Event('change'));
        await sleep(50);

        const wedColIndex = 3;
        const wedDateStr = getDateOfColumn(state.weekStartDate, wedColIndex);
        state.activeDay = (state.weekStartDay + wedColIndex) % 7;
        saveState();
        helpers.renderState(false);
        await sleep(50);

        // 1. Rest Day Pass Activation
        // Excuse piano on Wednesday as a Rest Day pass
        state.excused[`${wedDateStr}-piano`] = 'rest';
        saveState();
        helpers.renderState(true);
        await sleep(50);

        const wedPianoTd = document.querySelector(`input[data-day="${wedColIndex}"][data-task="piano"]`).closest('.checkbox-cell');
        assert(wedPianoTd.classList.contains('excused-cell'), "Excused task cell should have excused-cell class");
        assert(wedPianoTd.classList.contains('rest-cell'), "Excused task cell should have rest-cell class");
        assert(wedPianoTd.getAttribute('title')?.includes('Rest Day'), "Excused task cell should have Rest Day tooltip");

        // Verify Rest Day cell is strictly unclickable in child mode
        const pianoRestCb = document.querySelector(`input[data-day="${wedColIndex}"][data-task="piano"]`);
        assert(pianoRestCb.disabled, "Rest day checkbox input should be disabled");
        pianoRestCb.click();
        await sleep(50);
        assert(!pianoRestCb.checked, "Clicking rest day cell should NOT check it");
        assert(!state.grid[`${wedDateStr}-piano`], "State grid must NOT record a checked rest task");

        let counts = helpers.getDayTaskCounts(wedDateStr, state);
        assert(counts.requiredTotal === 4, `Required tasks should be 4 after excusing 1 task, got ${counts.requiredTotal}`);
        assert(counts.requiredCompleted === 0, "Required completed should be 0");
        assert(counts.bonusCompleted === 0, "Bonus completed should be 0");
        assert(counts.isComplete === false, "Day should not be complete");
        assert(counts.displayString === "0 / 4", `Display string should be '0 / 4', got '${counts.displayString}'`);

        // 2. Daily Star Trigger on Rest Day
        // Check the 4 required tasks on Wednesday
        const reqTasks = ['math', 'reading', 'writing', 'chinese'];
        for (const tid of reqTasks) {
          const input = document.querySelector(`input[data-day="${wedColIndex}"][data-task="${tid}"]`);
          if (input && !input.checked) {
            input.click();
            await sleep(50);
          }
        }

        assert(helpers.isDayComplete(wedDateStr, state) === true, "Day should be complete after checking all 4 required tasks");
        assert(state.starVault.earnedDates.includes(wedDateStr), "Daily Star must be awarded into starVault.earnedDates");
        
        const wedTotalCell = document.querySelector(`.day-total-cell[data-day="${wedColIndex}"]`);
        const indicator = wedTotalCell.querySelector('.badge-indicator');
        assert(indicator && indicator.classList.contains('unlocked'), "Wednesday indicator should be unlocked 🌟");
        
        counts = helpers.getDayTaskCounts(wedDateStr, state);
        assert(counts.isComplete === true, "Day should be complete");
        assert(counts.displayString === "4 / 4 ⭐", `Display string should be '4 / 4 ⭐', got '${counts.displayString}'`);

        // 3. Overachiever Bonus Completion (+10 XP & Super Trainer banner)
        // Now set Wednesday Piano as an elective 'bonus' task (which IS clickable for extra credit)
        state.excused[`${wedDateStr}-piano`] = 'bonus';
        saveState();
        helpers.renderState(true);
        await sleep(50);

        const partnerInstance = state.activePartnerInstanceId;
        const initialPartnerXp = state.partnersData[partnerInstance].xp;

        const pianoBonusCb = document.querySelector(`input[data-day="${wedColIndex}"][data-task="piano"]`);
        assert(pianoBonusCb !== null, "Piano bonus checkbox should exist");
        assert(!pianoBonusCb.disabled, "Bonus task checkbox should NOT be disabled");
        pianoBonusCb.click();
        await sleep(100);

        assert(state.grid[`${wedDateStr}-piano`] === true, "State grid should record bonus piano check");
        const afterBonusXp = state.partnersData[partnerInstance].xp;
        const expectedXp = (initialPartnerXp + helpers.XP_BONUS_TASK) % 100;
        assert(afterBonusXp === expectedXp, `Partner XP should increase by +${helpers.XP_BONUS_TASK} XP (from ${initialPartnerXp} to ${expectedXp}, actual: ${afterBonusXp})`);

        counts = helpers.getDayTaskCounts(wedDateStr, state);
        assert(counts.bonusCompleted === 1, "Bonus completed count should be 1");
        assert(counts.displayString.includes("Super Trainer! 🚀"), `Display string should include 'Super Trainer! 🚀', got '${counts.displayString}'`);
        assert(counts.displayString.includes("5 / 4 ⭐"), `Display string should show 5 / 4 ⭐, got '${counts.displayString}'`);

        const currentWedTotalCell = document.querySelector(`.day-total-cell[data-day="${wedColIndex}"]`);
        const indicatorEl = currentWedTotalCell ? currentWedTotalCell.querySelector('.badge-indicator') : null;
        assert(indicatorEl && indicatorEl.classList.contains('super-trainer'), "Badge indicator should have super-trainer class");
        assert(!currentWedTotalCell.querySelector('.day-total-count'), "Day total count text must NOT be present (clean X and stars only for 7yo)");

        // 4. Accidental Unchecking Revert
        // Uncheck the bonus task
        pianoBonusCb.click();
        await sleep(100);

        assert(!state.grid[`${wedDateStr}-piano`], "State grid should clear bonus piano check");
        assert(state.partnersData[partnerInstance].xp === initialPartnerXp, "Partner XP should decrement cleanly by 10 on bonus uncheck");
        assert(state.starVault.earnedDates.includes(wedDateStr), "Daily Star must NOT be revoked when unchecking an overachiever task");

        counts = helpers.getDayTaskCounts(wedDateStr, state);
        assert(counts.bonusCompleted === 0, "Bonus completed should revert to 0");
        assert(counts.displayString === "4 / 4 ⭐", `Display string should revert to '4 / 4 ⭐', got '${counts.displayString}'`);

        // 5. No Cheating Guard on Thursday (3 of 4 required + 1 bonus does NOT award Star)
        const thuColIndex = 4;
        const thuDateStr = getDateOfColumn(state.weekStartDate, thuColIndex);
        state.activeDay = (state.weekStartDay + thuColIndex) % 7;
        state.excused[`${thuDateStr}-chinese`] = 'bonus'; // Chinese bonus task
        saveState();
        helpers.renderState(true);
        await sleep(50);

        // Check 3 required tasks: piano, math, reading (leave writing unchecked)
        for (const tid of ['piano', 'math', 'reading']) {
          const input = document.querySelector(`input[data-day="${thuColIndex}"][data-task="${tid}"]`);
          if (input && !input.checked) {
            input.click();
            await sleep(50);
          }
        }

        // Check the excused bonus task: chinese
        const chineseBonusCb = document.querySelector(`input[data-day="${thuColIndex}"][data-task="chinese"]`);
        chineseBonusCb.click();
        await sleep(100);

        // Total 4 tasks checked, but only 3 required tasks checked
        assert(helpers.isDayComplete(thuDateStr, state) === false, "No-cheating invariant: Day must NOT be complete with incomplete required tasks");
        assert(!state.starVault.earnedDates.includes(thuDateStr), "No-cheating invariant: Daily Star must NOT be awarded");

        const thuTotalCell = document.querySelector(`.day-total-cell[data-day="${thuColIndex}"]`);
        const thuIndicator = thuTotalCell.querySelector('.badge-indicator');
        assert(thuIndicator && thuIndicator.classList.contains('locked'), "Thursday indicator should remain locked ❌");

        counts = helpers.getDayTaskCounts(thuDateStr, state);
        assert(counts.isComplete === false, "Counts isComplete should be false");
        assert(counts.displayString.includes("(+1)"), `Display string should show (+1) bonus, got '${counts.displayString}'`);

        // Now complete the 4th required task: writing
        const writingCb = document.querySelector(`input[data-day="${thuColIndex}"][data-task="writing"]`);
        writingCb.click();
        await sleep(100);

        assert(helpers.isDayComplete(thuDateStr, state) === true, "Day should be complete after checking all required tasks");
        assert(state.starVault.earnedDates.includes(thuDateStr), "Daily Star should now be awarded into starVault.earnedDates");
        const updatedThuIndicator = thuTotalCell.querySelector('.badge-indicator');
        assert(updatedThuIndicator && updatedThuIndicator.classList.contains('unlocked'), "Thursday indicator should now be unlocked 🌟");

        // 6. Diagnostics & State Integrity
        helpers.saveState();
        helpers.loadState();
        assert(state.starVault.earnedDates.includes(wedDateStr), "Wednesday star preserved across save/load");
        assert(state.starVault.earnedDates.includes(thuDateStr), "Thursday star preserved across save/load");

        helpers.resetState();
        await sleep(50);
      }

      // 69. Test PWA Backward-Compatibility Contract (Export Surface Stubs)
      if (__shouldRun('69')) {
        console.log("Running Test Case 69: PWA Backward-Compatibility Contract (Export Surface)...");
        
        // Assert that state.js exports required backward-compatibility stubs for cached clients
        assert(typeof StateModule.applyBackup === 'function', "state.js must export applyBackup stub for legacy cached clients");
        assert(typeof StateModule.saveAutoBackup === 'function', "state.js must export saveAutoBackup stub for legacy cached clients");
        assert(typeof StateModule.getBackupHistory === 'function', "state.js must export getBackupHistory stub for legacy cached clients");

        // Verify stubs execute safely without throwing or causing side effects
        assert(StateModule.applyBackup(0) === false, "applyBackup stub should safely return false");
        assert(StateModule.applyBackup() === false, "applyBackup stub with no args should safely return false");
        
        const history = StateModule.getBackupHistory();
        assert(Array.isArray(history), "getBackupHistory stub should safely return an array");
        assert(history.length === 0, "getBackupHistory stub should return an empty array");

        let threwError = false;
        try {
          StateModule.saveAutoBackup();
        } catch (err) {
          threwError = true;
        }
        assert(!threwError, "saveAutoBackup stub should safely execute as a no-op without throwing");
      }

      // 70. Test Add Child Profile Modal UI, Validation, and Button State Reset
      if (__shouldRun('70')) {
        console.log("Running Test Case 70: Add Child Profile Modal UI & State Reset...");
        const helpers = window.__test_helpers__;
        const addProfileModal = document.getElementById('add-profile-modal');
        const addProfileOpenBtn = document.getElementById('add-profile-open-btn');
        const addProfileSubmitBtn = document.getElementById('add-profile-submit-btn');
        const addProfileCancelBtn = document.getElementById('add-profile-cancel-btn');
        const newProfileNameInput = document.getElementById('new-profile-name');
        const addProfileError = document.getElementById('add-profile-error');

        assert(addProfileModal !== null, "addProfileModal should exist");
        assert(addProfileSubmitBtn !== null, "addProfileSubmitBtn should exist");
        assert(addProfileCancelBtn !== null, "addProfileCancelBtn should exist");
        assert(newProfileNameInput !== null, "newProfileNameInput should exist");

        // 1. Verify initial open resets button state and enables Create
        addProfileOpenBtn.click();
        await sleep(50);
        // Password prompt opens
        const pwInput = document.getElementById('password-input');
        const pwSubmit = document.getElementById('password-submit-btn');
        pwInput.value = helpers.ADMIN_PASSWORD;
        pwSubmit.click();
        await sleep(50);

        assert(!addProfileModal.classList.contains('hidden'), "addProfileModal should be open");
        assert(addProfileSubmitBtn.disabled === false, "addProfileSubmitBtn should be enabled on modal open");
        assert(addProfileSubmitBtn.textContent === 'Create', "addProfileSubmitBtn text should be 'Create'");

        // 2. Validate empty submission shows error without crashing or locking button
        newProfileNameInput.value = '   ';
        addProfileSubmitBtn.click();
        await sleep(50);

        assert(!addProfileError.classList.contains('hidden'), "addProfileError should be visible on empty name");
        assert(addProfileSubmitBtn.disabled === false, "addProfileSubmitBtn should remain enabled after empty validation");
        assert(addProfileSubmitBtn.textContent === 'Create', "addProfileSubmitBtn text should remain 'Create'");

        // 3. Verify Cancel button resets error and enables button
        addProfileCancelBtn.click();
        await sleep(50);
        assert(addProfileModal.classList.contains('hidden'), "addProfileModal should be hidden on cancel");
        assert(addProfileSubmitBtn.disabled === false, "addProfileSubmitBtn should be enabled after cancel");
        assert(addProfileError.classList.contains('hidden'), "addProfileError should be hidden after cancel");

        // 4. Reopen and verify successful child creation
        addProfileOpenBtn.click();
        await sleep(50);
        pwInput.value = helpers.ADMIN_PASSWORD;
        pwSubmit.click();
        await sleep(50);

        assert(!addProfileModal.classList.contains('hidden'), "addProfileModal should be open on second attempt");
        assert(addProfileSubmitBtn.disabled === false, "addProfileSubmitBtn MUST NOT be grayed out on second attempt");
        assert(addProfileSubmitBtn.textContent === 'Create', "addProfileSubmitBtn text must be 'Create'");

        const testChildName = "TestChild_" + Date.now().toString().slice(-4);
        newProfileNameInput.value = testChildName;
        addProfileSubmitBtn.click();
        await sleep(100);

        // Verify modal is dismissed
        assert(addProfileModal.classList.contains('hidden'), "addProfileModal should be dismissed after child creation");
        assert(addProfileSubmitBtn.disabled === false, "addProfileSubmitBtn should be re-enabled after child creation");
        assert(addProfileSubmitBtn.textContent === 'Create', "addProfileSubmitBtn text should be 'Create' after child creation");

        // Verify active profile switched to new child
        const currentProfiles = helpers.getProfilesList();
        assert(currentProfiles.some(p => p.name === testChildName), "New child profile should exist in profiles list");
        assert(helpers.getActiveProfileId() !== null, "Active profile should be set");

        // 5. Verify opening modal again for a third child is also enabled and never grayed out
        addProfileOpenBtn.click();
        await sleep(50);
        pwInput.value = helpers.ADMIN_PASSWORD;
        pwSubmit.click();
        await sleep(50);

        assert(addProfileSubmitBtn.disabled === false, "addProfileSubmitBtn MUST be enabled for subsequent child creation");
        assert(addProfileSubmitBtn.textContent === 'Create', "addProfileSubmitBtn text must be 'Create'");
        addProfileCancelBtn.click();
        await sleep(50);
      }

      // 71. Test Unearned Badge and Reward Carry Over on Week Rollover
      if (__shouldRun('71')) {
        console.log("Running Test Case 71: Unearned Badge & Reward Carry Over on Rollover...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(50);
        let stateObj = window.__app_state__;

        const rewardSelect = document.getElementById('reward-select');
        assert(rewardSelect !== null, "rewardSelect element should exist");

        // 1. Setup an unearned week with a specific reward and target badge
        rewardSelect.value = "Bonus Tablet Time";
        rewardSelect.dispatchEvent(new Event('change'));
        await sleep(50);

        const initialBadgeId = stateObj.activeWeeklyBadgeId;
        assert(initialBadgeId !== null && initialBadgeId !== undefined, "activeWeeklyBadgeId should be set");
        assert(stateObj.reward === "Bonus Tablet Time", "state.reward should be 'Bonus Tablet Time'");
        stateObj.weeklyClaimed = false;

        // 2. Simulate date passing: set weekStartDate to a past week
        const pastWeekStart = '2026-08-02';
        stateObj.weekStartDate = pastWeekStart;
        helpers.saveState();

        // Advance week via resetWeekGrid
        helpers.resetWeekGrid(false);
        await sleep(100);

        stateObj = window.__app_state__;

        // Verify unearned badge carried over
        assert(stateObj.activeWeeklyBadgeId === initialBadgeId, 
          `Unearned badge (${initialBadgeId}) should carry over to next week (actual: ${stateObj.activeWeeklyBadgeId})`);

        // Verify weekly reward carried over
        assert(stateObj.reward === "Bonus Tablet Time", 
          `Weekly reward should carry over to next week (actual: '${stateObj.reward}')`);
        assert(rewardSelect.value === "Bonus Tablet Time", 
          `Reward dropdown should display carried-over reward (actual: '${rewardSelect.value}')`);

        // Verify weeklyClaimed is false in the new week
        assert(stateObj.weeklyClaimed === false, "weeklyClaimed should be false in the new week");

        // Verify the past week was archived with weeklyClaimed: false, badgeId, and reward
        const archivedWeek = stateObj.weeklyHistory[pastWeekStart];
        assert(archivedWeek !== undefined, "Past week should be recorded in weeklyHistory");
        assert(archivedWeek.weeklyClaimed === false, "Archived week should have weeklyClaimed: false");
        assert(archivedWeek.badgeId === initialBadgeId, "Archived week should record the target badgeId");
        assert(archivedWeek.reward === "Bonus Tablet Time", "Archived week should record the reward");

        // Verify collectedBadges did not gain this badge
        assert(!stateObj.collectedBadges.some(b => b.id === initialBadgeId), 
          "Unearned badge should NOT be in collectedBadges");

        // 3. Test unearned rollover with pendingWeekStartDate (schedule shift)
        rewardSelect.value = "Choose Meal";
        rewardSelect.dispatchEvent(new Event('change'));
        await sleep(50);

        stateObj.pendingWeekStartDate = '2026-09-07';
        stateObj.pendingWeekStartDay = 1;
        stateObj.weeklyClaimed = false;

        helpers.resetWeekGrid(false);
        await sleep(100);
        stateObj = window.__app_state__;

        assert(stateObj.activeWeeklyBadgeId === initialBadgeId, 
          `Unearned badge (${initialBadgeId}) should still carry over after pendingWeekStartDate (actual: ${stateObj.activeWeeklyBadgeId})`);
        assert(stateObj.reward === "Choose Meal", 
          `Reward should still carry over after pendingWeekStartDate (actual: '${stateObj.reward}')`);
        assert(stateObj.weeklyClaimed === false, "weeklyClaimed should be false after pending week rollover");

        // 4. Test earned week rollover: when weeklyClaimed === true, badge awards and rolls new, reward resets
        stateObj.weeklyClaimed = true;

        helpers.resetWeekGrid(false);
        await sleep(100);
        stateObj = window.__app_state__;

        assert(stateObj.collectedBadges.some(b => b.id === initialBadgeId), 
          "Earned badge should now be in collectedBadges");
        assert(stateObj.activeWeeklyBadgeId !== initialBadgeId, 
          "New weekly badge should be rolled after earning");
        assert(stateObj.reward === '', 
          `Reward should reset to empty after earning (actual: '${stateObj.reward}')`);
        assert(stateObj.weeklyClaimed === false, "weeklyClaimed should reset to false");

        // Clean up
        helpers.resetState();
        await sleep(50);
      }

      // 72. Test Smart Hybrid Exception Mode (3-State Cycling & Smart Rollover)
      if (__shouldRun('72')) {
        console.log("Running Test Case 72: Smart Hybrid Exception Mode (3-State Cycling & Smart Rollover)...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(50);
        let stateObj = window.__app_state__;

        const dateStrMon = getDateOfColumn(stateObj.weekStartDate, 1);
        const dateStrWed = getDateOfColumn(stateObj.weekStartDate, 3);
        const dateStrFri = getDateOfColumn(stateObj.weekStartDate, 5);

        // 1. Enter Exception Mode
        const adminModal = document.getElementById('admin-modal');
        const adminBtn = document.getElementById('admin-btn');
        const passwordInput = document.getElementById('password-input');
        const passwordSubmitBtn = document.getElementById('password-submit-btn');
        const exceptionsBtn = document.getElementById('exceptions-btn');
        const exceptionsBanner = document.getElementById('exceptions-banner');

        adminBtn.click();
        await sleep(100);
        passwordInput.value = window.__test_helpers__.ADMIN_PASSWORD || "zxcv";
        passwordSubmitBtn.click();
        await sleep(100);
        exceptionsBtn.click();
        await sleep(50);

        assert(!exceptionsBanner.classList.contains('hidden'), "Exception banner should be visible");

        // 2. Test 3-State Cycling on Friday Writing (Day 5, task 'writing')
        const friWritingInput = document.querySelector('input[data-day="5"][data-task="writing"]');
        assert(friWritingInput !== null, "Friday writing input should exist");
        const friWritingCell = friWritingInput.closest('.checkbox-cell');
        assert(friWritingCell !== null, "Friday writing cell should exist");

        // State 0 -> State 1: Tap 1 -> 'bonus'
        friWritingCell.click();
        await sleep(50);
        assert(stateObj.excused[`${dateStrFri}-writing`] === 'bonus', "Click 1: should set state.excused to 'bonus'");
        assert(friWritingCell.classList.contains('excused-cell'), "Click 1: should have .excused-cell");
        assert(friWritingCell.classList.contains('bonus-cell'), "Click 1: should have .bonus-cell");
        assert(!friWritingCell.classList.contains('rest-cell'), "Click 1: should not have .rest-cell");
        assert(friWritingCell.getAttribute('data-excused-type') === 'bonus', "Click 1: data-excused-type should be 'bonus'");
        assert(friWritingCell.getAttribute('title')?.includes('Bonus Task'), "Click 1: title should mention Bonus Task");

        // State 1 -> State 2: Tap 2 -> 'rest'
        friWritingCell.click();
        await sleep(50);
        assert(stateObj.excused[`${dateStrFri}-writing`] === 'rest', "Click 2: should cycle state.excused to 'rest'");
        assert(friWritingCell.classList.contains('excused-cell'), "Click 2: should retain .excused-cell");
        assert(friWritingCell.classList.contains('rest-cell'), "Click 2: should have .rest-cell");
        assert(!friWritingCell.classList.contains('bonus-cell'), "Click 2: should lose .bonus-cell");
        assert(friWritingCell.getAttribute('data-excused-type') === 'rest', "Click 2: data-excused-type should be 'rest'");
        assert(friWritingCell.getAttribute('title')?.includes('Rest Day'), "Click 2: title should mention Rest Day");

        // State 2 -> State 0: Tap 3 -> Normal (unexcused)
        friWritingCell.click();
        await sleep(50);
        assert(stateObj.excused[`${dateStrFri}-writing`] === undefined, "Click 3: should remove state.excused");
        assert(!friWritingCell.classList.contains('excused-cell'), "Click 3: should lose .excused-cell");
        assert(!friWritingCell.classList.contains('bonus-cell'), "Click 3: should lose .bonus-cell");
        assert(!friWritingCell.classList.contains('rest-cell'), "Click 3: should lose .rest-cell");
        assert(!friWritingCell.hasAttribute('data-excused-type'), "Click 3: should remove data-excused-type");

        // Exit Exception Mode
        const exceptionsDoneBtn = document.getElementById('exceptions-done-btn');
        exceptionsDoneBtn.click();
        await sleep(50);

        // 3. Test Overachiever +10 XP on 'bonus' task
        const rewardSelect = document.getElementById('reward-select');
        const megaRewardSelect = document.getElementById('mega-reward-select');
        rewardSelect.value = "Bonus Tablet Time";
        rewardSelect.dispatchEvent(new Event('change'));
        megaRewardSelect.value = "Dessert Outing";
        megaRewardSelect.dispatchEvent(new Event('change'));
        await sleep(50);

        stateObj.excused[`${dateStrMon}-writing`] = 'bonus';
        stateObj.activeDay = 1; // Monday
        helpers.saveState();
        helpers.renderState(true);
        await sleep(50);

        const partnerInst = stateObj.activePartnerInstanceId;
        const initialPartnerXp = stateObj.partnersData[partnerInst].xp;

        // Check Monday Writing ('bonus' task)
        const monWritingInput = document.querySelector('input[data-day="1"][data-task="writing"]');
        monWritingInput.click();
        await sleep(100);

        assert(stateObj.grid[`${dateStrMon}-writing`] === true, "Grid should record bonus writing check");
        const afterBonusXp = stateObj.partnersData[partnerInst].xp;
        const expectedXp = (initialPartnerXp + helpers.XP_BONUS_TASK) % 100;
        assert(afterBonusXp === expectedXp, `Checking 'bonus' task should award +10 XP (got ${afterBonusXp}, expected ${expectedXp})`);

        // Accidental uncheck reverts XP
        monWritingInput.click();
        await sleep(100);
        assert(!stateObj.grid[`${dateStrMon}-writing`], "Grid should clear bonus writing check");
        assert(stateObj.partnersData[partnerInst].xp === initialPartnerXp, "Unchecking bonus task reverts XP cleanly");

        // 4. Test Smart Rollover:
        // Set up past week: Monday writing = 'bonus', Wednesday piano = 'rest'
        const pastWeekStart = '2026-08-02';
        stateObj.weekStartDate = pastWeekStart;
        const pastDateMon = getDateOfColumn(pastWeekStart, 1);
        const pastDateWed = getDateOfColumn(pastWeekStart, 3);
        stateObj.excused = {
          [`${pastDateMon}-writing`]: 'bonus',
          [`${pastDateWed}-piano`]: 'rest'
        };
        stateObj.weeklyClaimed = false;
        helpers.saveState();

        // Advance week via resetWeekGrid(false) (unearned rollover without manual carry-over)
        helpers.resetWeekGrid(false);
        await sleep(100);
        stateObj = window.__app_state__;

        const newWeekStart = stateObj.weekStartDate;
        const newDateMon = getDateOfColumn(newWeekStart, 1);
        const newDateWed = getDateOfColumn(newWeekStart, 3);

        // 'bonus' task MUST automatically carry over by day of week
        assert(stateObj.excused[`${newDateMon}-writing`] === 'bonus', 
          `Smart Rollover: 'bonus' task MUST auto-carry over to next week (actual: '${stateObj.excused[`${newDateMon}-writing`]}')`);

        // 'rest' task MUST automatically expire on rollover
        assert(stateObj.excused[`${newDateWed}-piano`] === undefined, 
          `Smart Rollover: 'rest' task MUST expire on rollover (actual: '${stateObj.excused[`${newDateWed}-piano`]}')`);

        // Verify UI rendered correctly in new week
        const newMonWritingCell = document.querySelector('input[data-day="1"][data-task="writing"]').closest('.checkbox-cell');
        assert(newMonWritingCell.classList.contains('bonus-cell'), "New week Mon Writing should have .bonus-cell in UI");
        assert(newMonWritingCell.classList.contains('excused-cell'), "New week Mon Writing should have .excused-cell in UI");
        const newWedPianoCell = document.querySelector('input[data-day="3"][data-task="piano"]').closest('.checkbox-cell');
        assert(!newWedPianoCell.classList.contains('excused-cell'), "New week Wed Piano should not have .excused-cell in UI");

        // 5. Test Manual Carry Over when carryOverExceptions === true:
        // Set past week again with both bonus and rest
        stateObj.weekStartDate = pastWeekStart;
        stateObj.excused = {
          [`${pastDateMon}-writing`]: 'bonus',
          [`${pastDateWed}-piano`]: 'rest'
        };
        stateObj.weeklyClaimed = false;
        helpers.saveState();

        helpers.resetWeekGrid(true); // reset with carryOverExceptions = true
        await sleep(100);
        stateObj = window.__app_state__;

        assert(stateObj.excused[`${newDateMon}-writing`] === 'bonus', "Bonus task carries over when carryOver=true");
        assert(stateObj.excused[`${newDateWed}-piano`] === 'rest', "Rest task carries over when carryOver=true");

        // Clean up
        helpers.resetState();
        await sleep(50);
      }

      // 73. Test Parent Command Dock (Floating Bottom Bar, Z-Index, Safe Clearance, and Escape Key Dismissal)
      if (__shouldRun('73')) {
        console.log("Running Test Case 73: Parent Command Dock Floating UI & Escape Dismissal...");
        const helpers = window.__test_helpers__;
        const exceptionsBtn = document.getElementById('exceptions-btn');
        const exceptionsBanner = document.getElementById('exceptions-banner');
        const layoutContainer = document.querySelector('.layout-container');
        const adminBtn = document.getElementById('admin-btn');
        const passwordInput = document.getElementById('password-input');
        const passwordSubmitBtn = document.getElementById('password-submit-btn');

        // 1. Enter Exception Mode
        adminBtn.click();
        await sleep(50);
        passwordInput.value = helpers.ADMIN_PASSWORD || "zxcv";
        passwordSubmitBtn.click();
        await sleep(50);
        exceptionsBtn.click();
        await sleep(50);

        assert(!exceptionsBanner.classList.contains('hidden'), "Exception banner should be visible");
        assert(layoutContainer.classList.contains('exception-mode'), "Layout should have exception-mode class");

        // 2. Validate Semantic Structure of Floating Command Dock
        const modeBadge = exceptionsBanner.querySelector('.exceptions-mode-badge');
        assert(modeBadge !== null, "Mode badge element should exist in command dock");
        assert(modeBadge.textContent.includes('EDIT MODE'), "Mode badge should display 'EDIT MODE'");

        const legend = exceptionsBanner.querySelector('.exceptions-legend');
        assert(legend !== null, "Legend element should exist in command dock");
        assert(legend.textContent.includes('Normal'), "Legend should mention Normal");
        assert(legend.textContent.includes('Bonus'), "Legend should mention Bonus");
        assert(legend.textContent.includes('Rest'), "Legend should mention Rest");

        const doneBtn = document.getElementById('exceptions-done-btn');
        assert(doneBtn !== null, "Done button should exist");
        assert(doneBtn.classList.contains('exceptions-done-btn'), "Done button should have exceptions-done-btn class");

        // 3. Validate Computed Styles (Floating Dock & Bottom Scroll Clearance)
        const bannerStyles = window.getComputedStyle(exceptionsBanner);
        assert(bannerStyles.position === 'fixed', `Command dock position should be 'fixed', got '${bannerStyles.position}'`);
        assert(bannerStyles.zIndex === '998', `Command dock zIndex should be '998', got '${bannerStyles.zIndex}'`);

        const containerStyles = window.getComputedStyle(layoutContainer);
        assert(containerStyles.paddingBottom === '96px', `Layout container in exception-mode must have 96px bottom clearance, got '${containerStyles.paddingBottom}'`);

        // 4. Test Escape Key Dismissal
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await sleep(50);

        assert(exceptionsBanner.classList.contains('hidden'), "Escape key should dismiss exception mode and hide banner");
        assert(!layoutContainer.classList.contains('exception-mode'), "Escape key should remove exception-mode class from layout container");

        // Clean up
        helpers.resetState();
        await sleep(50);
      }

      // 74. Test Responsive Viewport Policy: Zero Scroll (Desktop/Tablet >= 768px) vs. Horizontal Scroll (Mobile < 768px)
      if (__shouldRun('74')) {
        console.log("Running Test Case 74: Responsive Viewport Policy (Zero Scroll Tablet/Desktop vs. Horizontal Scroll Mobile)...");
        const helpers = window.__test_helpers__;
        const gridWrapper = document.querySelector('.grid-scroll-wrapper');
        const weeklyGrid = document.querySelector('.weekly-grid');
        assert(gridWrapper !== null, "Grid scroll wrapper should exist in DOM");
        assert(weeklyGrid !== null, "Weekly grid should exist in DOM");

        // 1. Verify Desktop/Tablet Viewport Policy: Zero Horizontal Scroll
        const wrapperStyle = window.getComputedStyle(gridWrapper);
        assert(wrapperStyle.overflowX === 'hidden', `Desktop/Tablet grid scroll wrapper must have overflowX === 'hidden', got '${wrapperStyle.overflowX}'`);

        const gridStyle = window.getComputedStyle(weeklyGrid);
        assert(gridStyle.tableLayout === 'fixed', `Desktop/Tablet weekly grid must have tableLayout === 'fixed', got '${gridStyle.tableLayout}'`);

        // 2. Verify Mobile Responsive Rules in Stylesheet (@media (max-width: 767px))
        let foundMobileMedia = false;
        let foundOverflowAuto = false;
        let foundMinWidth620 = false;
        let foundPaddingEnhanced = false;
        let foundCellIsolation = false;

        for (const sheet of document.styleSheets) {
          try {
            const rules = sheet.cssRules || [];
            for (const rule of rules) {
              if (rule.media && rule.media.mediaText && rule.media.mediaText.includes('767px')) {
                foundMobileMedia = true;
                const subRules = rule.cssRules || [];
                for (const subRule of subRules) {
                  const selector = subRule.selectorText || '';
                  const cssText = subRule.cssText || '';
                  if (selector.includes('.grid-scroll-wrapper') && cssText.includes('overflow-x: auto')) {
                    foundOverflowAuto = true;
                  }
                  if (selector.includes('.weekly-grid') && cssText.includes('min-width: 560px')) {
                    foundMinWidth620 = true;
                  }
                  if (selector.includes('checkbox-cell') && cssText.includes('padding: 8px 3px')) {
                    foundPaddingEnhanced = true;
                  }
                  if (selector.includes('td.checkbox-cell') && selector.includes('td.day-total-cell') && cssText.includes('isolation: isolate')) {
                    foundCellIsolation = true;
                  }
                }
              }
            }
          } catch (e) {
            // Ignore CORS stylesheet errors if any
          }
        }

        assert(foundMobileMedia, "Media query @media (max-width: 767px) should exist in stylesheets");
        assert(foundOverflowAuto, "Mobile media query must declare .grid-scroll-wrapper { overflow-x: auto }");
        assert(foundMinWidth620, "Mobile media query must declare .weekly-grid { min-width: 560px } (narrow frozen task column, day cells stay >= 50px)");
        assert(foundPaddingEnhanced, "Mobile media query must provide adequate padding (8px 3px) for touch cells");
        assert(foundCellIsolation, "Mobile day cells must isolate their stacking (isolation: isolate) so Pokéball centres and +XP badges stay under the frozen task column");

        // 3. Verify Container Containment
        const chartContainer = document.querySelector('.chart-container');
        assert(chartContainer !== null, "Chart container should exist");
        const chartContainerStyle = window.getComputedStyle(chartContainer);
        assert(chartContainerStyle.overflow === 'hidden', "Chart container must have overflow: hidden to contain scroll wrapper cleanly");

        // Clean up
        helpers.resetState();
        await sleep(50);
      }

      // 75. Test Partner Pokémon Showcase Modal & Enlarged View Inspection
      if (__shouldRun('75')) {
        console.log("Running Test Case 75: Partner Pokémon Showcase Modal & Enlarged View Inspection...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(50);

        const spriteWrapper = document.getElementById('pokemon-sprite-wrapper');
        const sprite = document.getElementById('pokemon-sprite');
        const showcaseModal = document.getElementById('partner-showcase-modal');
        const showcaseName = document.getElementById('showcase-pokemon-name');
        const showcaseSprite = document.getElementById('showcase-sprite');
        const showcaseBadge = document.getElementById('showcase-type-badge');
        const showcaseLevel = document.getElementById('showcase-level');
        const showcaseXp = document.getElementById('showcase-xp');
        const showcaseHelper = document.getElementById('showcase-evolution-helper');
        const okBtn = document.getElementById('showcase-ok-btn');
        const closeBtn = document.getElementById('close-partner-showcase-btn');

        assert(spriteWrapper !== null, "Pokemon sprite wrapper should exist in DOM");
        assert(sprite !== null, "Pokemon sprite should exist in DOM");
        assert(showcaseModal !== null, "Partner showcase modal should exist in DOM");
        assert(showcaseModal.classList.contains('hidden'), "Showcase modal should be hidden by default");

        // 1. Verify click affordance on sprite
        const spriteStyle = window.getComputedStyle(sprite);
        assert(spriteStyle.cursor === 'pointer', `Sprite must have cursor === 'pointer', got '${spriteStyle.cursor}'`);

        // 2. Open showcase modal by clicking sprite wrapper
        spriteWrapper.click();
        await sleep(30);

        assert(!showcaseModal.classList.contains('hidden'), "Clicking sprite should open showcase modal (remove .hidden)");
        assert(showcaseName.textContent.trim().length > 0, `Showcase name should not be empty, got '${showcaseName.textContent}'`);
        assert(showcaseSprite.src.includes('official-artwork/172.png') || showcaseSprite.src.includes('official-artwork/25.png'), `Showcase sprite src should point to official-artwork, got '${showcaseSprite.src}'`);
        assert(showcaseBadge.textContent.includes('Electric'), `Showcase badge should display 'Electric', got '${showcaseBadge.textContent}'`);
        assert(showcaseBadge.classList.contains('type-electric'), "Showcase badge should have class 'type-electric'");
        const showcaseDex = document.getElementById('showcase-dex-num');
        assert(showcaseDex !== null, "Showcase Dex element should exist in DOM");
        assert(showcaseDex.textContent === '#172' || showcaseDex.textContent === '#025', `Showcase Dex should display '#172' or '#025', got '${showcaseDex.textContent}'`);
        assert(showcaseLevel.textContent === '1', `Showcase level should be 1, got '${showcaseLevel.textContent}'`);
        assert(showcaseXp.textContent === '0', `Showcase XP should be 0, got '${showcaseXp.textContent}'`);
        assert(showcaseHelper.textContent.includes('Pikachu') || showcaseHelper.textContent.includes('Raichu') || showcaseHelper.textContent.includes('Evolution'), `Showcase evolution helper should be populated, got '${showcaseHelper.textContent}'`);

        // Verify showcase level badge styling matches main app screen (Nunito pill, 999px radius, no extra shadow)
        const showcaseLevelBadge = showcaseLevel.closest('.level-badge');
        assert(showcaseLevelBadge !== null, "Showcase level badge should exist");
        const levelBadgeStyle = window.getComputedStyle(showcaseLevelBadge);
        assert(levelBadgeStyle.fontFamily.includes('Nunito'), `Showcase level badge should use 'Nunito' font matching Trainer Card, got '${levelBadgeStyle.fontFamily}'`);
        assert(levelBadgeStyle.borderRadius === '999px', `Showcase level badge border-radius should be '999px', got '${levelBadgeStyle.borderRadius}'`);
        assert(levelBadgeStyle.boxShadow === 'none' || levelBadgeStyle.boxShadow === 'none, none', `Showcase level badge should have no box-shadow, got '${levelBadgeStyle.boxShadow}'`);

        // Verify enlarged partner sprite dimensions and tap highlight suppression
        const showcaseSpriteStyle = window.getComputedStyle(showcaseSprite);
        const spriteWidth = parseInt(showcaseSpriteStyle.width, 10);
        assert(spriteWidth >= 240, `Showcase partner sprite should be enlarged (>= 240px on desktop), got '${spriteWidth}px'`);
        assert(showcaseSpriteStyle.webkitTapHighlightColor === 'rgba(0, 0, 0, 0)' || showcaseSpriteStyle.webkitTapHighlightColor === 'transparent', `Showcase sprite should have transparent tap highlight, got '${showcaseSpriteStyle.webkitTapHighlightColor}'`);
        assert(showcaseSpriteStyle.userSelect === 'none' || showcaseSpriteStyle.webkitUserSelect === 'none', `Showcase sprite should have user-select none, got '${showcaseSpriteStyle.userSelect}'`);

        // 3. Test tap-to-cheer interaction on enlarged sprite
        showcaseSprite.click();
        await sleep(20);
        assert(showcaseSprite.classList.contains('cheer-bounce'), "Clicking showcase sprite should add .cheer-bounce class");

        // 4. Test dismissal via CTA button
        assert(okBtn.textContent.includes("Train"), `CTA button text should be actionable training copy, got '${okBtn.textContent}'`);
        okBtn.click();
        await sleep(30);
        assert(showcaseModal.classList.contains('hidden'), "Clicking CTA button should hide showcase modal");

        // 5. Reopen and test dismissal via Close button
        spriteWrapper.click();
        await sleep(30);
        assert(!showcaseModal.classList.contains('hidden'), "Modal should reopen on click");
        closeBtn.click();
        await sleep(30);
        assert(showcaseModal.classList.contains('hidden'), "Clicking Close button should hide showcase modal");

        // 6. Reopen and test dismissal via Escape key
        spriteWrapper.click();
        await sleep(30);
        assert(!showcaseModal.classList.contains('hidden'), "Modal should reopen for Escape test");
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await sleep(30);
        assert(showcaseModal.classList.contains('hidden'), "Pressing Escape should hide showcase modal");

        // 7. Reopen and test dismissal via Backdrop click
        spriteWrapper.click();
        await sleep(30);
        assert(!showcaseModal.classList.contains('hidden'), "Modal should reopen for Backdrop test");
        showcaseModal.click();
        await sleep(30);
        assert(showcaseModal.classList.contains('hidden'), "Clicking modal backdrop should hide showcase modal");

        // 8. Verify Z-Index isolation in CSS
        const modalComputedStyle = window.getComputedStyle(showcaseModal);
        assert(modalComputedStyle.zIndex === '100000', `Showcase modal must have zIndex === '100000', got '${modalComputedStyle.zIndex}'`);

        // Clean up
        helpers.resetState();
        await sleep(50);
      }

      if (__shouldRun('76')) {
      // 76. Test Case 76: Pokemon Shop Option A Caught Indicators & Repurchase Flow
      console.log("Running Test Case 76: Pokemon Shop Option A Caught Indicators & Repurchase Flow...");
      {
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(50);

        // 1. Open Shop Modal
        helpers.openPokemonShop();
        await sleep(100);

        const shopModal = document.getElementById('pokemon-shop-modal');
        assert(shopModal && !shopModal.classList.contains('hidden'), "Shop modal should be open");

        // 2. Verify Owned Starters have Option A caught styling (ribbon, data-caught='true')
        const shopGrid = document.getElementById('shop-items-grid');
        assert(shopGrid !== null, "Shop items grid should exist");
        const gridPaddingTop = parseInt(window.getComputedStyle(shopGrid).paddingTop, 10);
        assert(gridPaddingTop >= 16, `Shop grid padding-top must be at least 16px to prevent clipping caught ribbon on hover, got ${gridPaddingTop}px`);

        const pichuCard = document.querySelector('#shop-items-grid .shop-item-card[data-id="172"]');
        assert(pichuCard !== null, "Pichu (#172) card should exist in shop");
        assert(pichuCard.classList.contains('caught'), "Pichu card should have .caught class");
        assert(pichuCard.dataset.caught === 'true', "Pichu card should have data-caught='true'");
        const pichuRibbon = pichuCard.querySelector('.shop-item-caught-ribbon');
        assert(pichuRibbon !== null, "Pichu card should contain .shop-item-caught-ribbon");
        assert(pichuRibbon.textContent.includes('CAUGHT'), `Pichu ribbon should include 'CAUGHT', got '${pichuRibbon.textContent}'`);
        const pichuRibbonStyle = window.getComputedStyle(pichuRibbon);
        const ribbonTop = parseInt(pichuRibbonStyle.top, 10);
        assert(ribbonTop < 0, `Caught ribbon should extend upward past card boundary (negative top), got '${pichuRibbonStyle.top}'`);
        assert(pichuRibbonStyle.borderRadius === '4px', `Caught ribbon should have 4-corner border radius, got '${pichuRibbonStyle.borderRadius}'`);
        // Duplicate Poké Ball stamp was removed (Checkpoint 63): the CAUGHT ribbon is the sole caught signal.
        assert(pichuCard.querySelector('.shop-item-pokeball-badge') === null, "Caught Pichu card must NOT render the removed Poké Ball stamp");
        assert(pichuCard.querySelector('.shop-item-lock-badge') === null, "Caught Pichu card must NOT render a lock badge");

        const eeveeCard = document.querySelector('#shop-items-grid .shop-item-card[data-id="133"]');
        assert(eeveeCard !== null, "Eevee (#133) card should exist in shop");
        assert(eeveeCard.classList.contains('caught'), "Eevee card should have .caught class");
        assert(eeveeCard.dataset.caught === 'true', "Eevee card should have data-caught='true'");
        assert(eeveeCard.querySelector('.shop-item-caught-ribbon') !== null, "Eevee card should have caught ribbon");
        assert(eeveeCard.querySelector('.shop-item-pokeball-badge') === null, "Eevee card must NOT render the removed Poké Ball stamp");

        // 3. Verify Unowned Pokemon do NOT have caught styling
        const mewCard = document.querySelector('#shop-items-grid .shop-item-card[data-id="151"]');
        assert(mewCard !== null, "Mew (#151) card should exist in shop");
        assert(!mewCard.classList.contains('caught'), "Mew card should NOT have .caught class");
        assert(mewCard.dataset.caught === 'false', "Mew card should have data-caught='false'");
        assert(mewCard.querySelector('.shop-item-caught-ribbon') === null, "Mew card should NOT have caught ribbon");
        assert(mewCard.querySelector('.shop-item-pokeball-badge') === null, "Mew card should NOT have Poké Ball stamp");

        // 4. Verify Subtitle Cleanliness (no distracting caught counter)
        const caughtCountEl = document.getElementById('shop-caught-count');
        assert(caughtCountEl === null, "Shop subtitle should not display distracting caught counter");

        // 5. Test Repurchase Flow on an already caught Pokemon (Eevee #133)
        // Give state 15 stars to make Eevee affordable
        const stateObj = window.__app_state__;
        stateObj.starVault.earnedDates = Array.from({ length: 15 }, (_, i) => `2026-07-${10 + i}`);
        stateObj.starVault.totalTraded = 0;
        helpers.saveState();
        helpers.renderState(false);
        helpers.openPokemonShop();
        await sleep(50);

        const freshEeveeCard = document.querySelector('#shop-items-grid .shop-item-card[data-id="133"]');
        assert(freshEeveeCard && freshEeveeCard.classList.contains('affordable'), "Eevee card should be affordable with 15 stars");
        freshEeveeCard.click();
        await sleep(100);

        const confirmDesc = document.getElementById('shop-confirm-desc');
        assert(confirmDesc && confirmDesc.textContent.includes("already have Eevee"), `Confirm description should mention already having Eevee, got '${confirmDesc.textContent}'`);

        const holdBtn = document.getElementById('shop-hold-unlock-btn');
        assert(holdBtn && !holdBtn.disabled, "Hold unlock button should be enabled for repurchasing Eevee");

        // Dispatch hold unlock
        holdBtn.dispatchEvent(new MouseEvent('mousedown'));
        await sleep(120, true);
        holdBtn.dispatchEvent(new MouseEvent('mouseup'));

        // Wait for unlock completion (real timers: intro + star flights + rattle + celebration)
        await waitFor(() => Object.values(stateObj.partnersData || {})
          .filter(p => String(p.familyId) === '133').length >= 2);

        // 6. Verify second Eevee instance in state
        const eeveeInstances = Object.values(stateObj.partnersData || {}).filter(p => String(p.familyId) === '133');
        assert(eeveeInstances.length >= 2, `State should have at least 2 Eevee instances after repurchase, got ${eeveeInstances.length}`);

        // 7. Reopen Shop: verify Eevee now displays CAUGHT ×2
        helpers.openPokemonShop();
        await sleep(100);
        const multiEeveeCard = document.querySelector('#shop-items-grid .shop-item-card[data-id="133"]');
        assert(multiEeveeCard !== null, "Eevee card should exist after repurchase");
        const multiEeveeRibbon = multiEeveeCard.querySelector('.shop-item-caught-ribbon');
        assert(multiEeveeRibbon && multiEeveeRibbon.textContent.includes('CAUGHT ×2'), `Eevee ribbon should display 'CAUGHT ×2', got '${multiEeveeRibbon ? multiEeveeRibbon.textContent : 'null'}'`);

        // Close shop & clean up
        const closeShopBtn = document.getElementById('close-shop-modal-btn');
        if (closeShopBtn) closeShopBtn.click();
        await sleep(50);
        helpers.resetState();
        await sleep(50);
      }
      }

      if (__shouldRun('77')) {
      // ----------------------------------------------------------------------
      // TEST CASE 77: Galarian Moltres Standalone Shop Item & Adoption
      // ----------------------------------------------------------------------
      console.log("Running Test Case 77: Galarian Moltres Standalone Shop Item & Adoption...");
      {
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(50);

        // 1. Open Shop Modal
        helpers.openPokemonShop();
        await sleep(100);

        const shopModal = document.getElementById('pokemon-shop-modal');
        assert(shopModal && !shopModal.classList.contains('hidden'), "Shop modal should be open");

        // 2. Verify Galarian Moltres card exists in shop
        const gMoltresCard = document.querySelector('#shop-items-grid .shop-item-card[data-id="10171"]');
        assert(gMoltresCard !== null, "Galarian Moltres (#10171) card should exist in shop");
        assert(gMoltresCard.dataset.cost === '15', "Galarian Moltres should cost 15 stars (Legendary)");
        assert(POKEMON_TYPES[10171] === 'Dark', "Galarian Moltres should be Dark type");
        assert(LEGENDARY_POKEMON_IDS.has(10171), "Galarian Moltres should be in LEGENDARY_POKEMON_IDS");

        // Verify Option 1 abbreviated name to prevent card truncation
        const nameEl = gMoltresCard.querySelector('.shop-item-name');
        assert(nameEl !== null, "Galarian Moltres card should have .shop-item-name element");
        assert(nameEl.textContent.trim() === 'G. Moltres', `Card name should be abbreviated to 'G. Moltres' to prevent truncation, got '${nameEl.textContent.trim()}'`);
        assert(nameEl.getAttribute('title') === 'Galarian Moltres', `Card name title attribute should be full 'Galarian Moltres', got '${nameEl.getAttribute('title')}'`);

        // Kanto Moltres (#146) is sold too, as its own legendary (owner 2026-11-07).
        const moltresCard = document.querySelector('#shop-items-grid .shop-item-card[data-id="146"]');
        assert(moltresCard !== null && moltresCard.dataset.cost === '15', "Moltres (#146) is in the Shop at 15 stars (Legendary)");
        assert(moltresCard.querySelector('.shop-item-name').textContent.trim() === 'Moltres' && POKEMON_TYPES[146] === 'Fire', "Moltres card is named 'Moltres' and is Fire type");
        for (const [id, birdName, birdType] of [[144, 'Articuno', 'Ice'], [145, 'Zapdos', 'Electric']]) {
          const birdCard = document.querySelector(`#shop-items-grid .shop-item-card[data-id="${id}"]`);
          assert(birdCard !== null && birdCard.dataset.cost === '15', `${birdName} (#${id}) is in the Shop at 15 stars (Legendary)`);
          assert(birdCard.querySelector('.shop-item-name').textContent.trim() === birdName && POKEMON_TYPES[id] === birdType, `${birdName} card is named '${birdName}' and is ${birdType} type`);
        }

        // Verify it has NO sparkle icon (no evolution linkage)
        const sparkle = gMoltresCard.querySelector('.shop-item-sparkle');
        assert(sparkle === null, "Galarian Moltres should NOT have sparkle icon (no evolution linkage)");

        // 2b. Verify vertical alignment of progress bars between cards with and without evolution sparkle
        const fidoughCard = document.querySelector('#shop-items-grid .shop-item-card[data-id="926"]');
        assert(fidoughCard !== null, "Fidough (#926) card should exist in shop");
        const fSparkle = fidoughCard.querySelector('.shop-item-sparkle');
        assert(fSparkle !== null, "Fidough should have sparkle icon (can evolve)");

        const gNameH = gMoltresCard.querySelector('.shop-item-name').getBoundingClientRect().height;
        const fNameH = fidoughCard.querySelector('.shop-item-name').getBoundingClientRect().height;
        assert(Math.abs(gNameH - fNameH) <= 1, `Card name heights should be identical (got G. Moltres: ${gNameH}px, Fidough: ${fNameH}px)`);

        const gProgBg = gMoltresCard.querySelector('.shop-item-progress-bg');
        const fProgBg = fidoughCard.querySelector('.shop-item-progress-bg');
        assert(gProgBg !== null && fProgBg !== null, "Both cards should have progress bars");
        const gProgOffset = gProgBg.getBoundingClientRect().top - gMoltresCard.getBoundingClientRect().top;
        const fProgOffset = fProgBg.getBoundingClientRect().top - fidoughCard.getBoundingClientRect().top;
        assert(Math.abs(gProgOffset - fProgOffset) <= 1, `Progress bar vertical offset relative to card must be identical for evolving vs non-evolving Pokemon (got G. Moltres: ${gProgOffset}px, Fidough: ${fProgOffset}px)`);

        // 3. Filter by Dark type and verify Galarian Moltres is present
        const typeSelect = document.getElementById('shop-filter-type');
        typeSelect.value = "Dark";
        typeSelect.dispatchEvent(new Event('change'));
        await sleep(50);

        const darkCards = document.querySelectorAll('#shop-items-grid .shop-item-card');
        assert(Array.from(darkCards).some(c => c.dataset.id === '10171'), "Galarian Moltres should appear under Dark filter");

        // Reset type filter
        typeSelect.value = "all";
        typeSelect.dispatchEvent(new Event('change'));
        await sleep(50);

        // 4. Give user 15 stars to test adoption flow
        const stateObj = window.__app_state__;
        stateObj.starVault.earnedDates = Array.from({ length: 15 }, (_, i) => `2026-07-${10 + i}`);
        stateObj.starVault.totalTraded = 0;
        helpers.saveState();
        helpers.renderState(false);
        helpers.openPokemonShop();
        await sleep(50);

        const freshCard = document.querySelector('#shop-items-grid .shop-item-card[data-id="10171"]');
        assert(freshCard && freshCard.classList.contains('affordable'), "Galarian Moltres should be affordable with 15 stars");
        freshCard.click();
        await sleep(100);

        const confirmName = document.getElementById('shop-confirm-name');
        assert(confirmName && confirmName.textContent.includes("Galarian Moltres"), `Confirm title should be Galarian Moltres, got '${confirmName ? confirmName.textContent : ''}'`);

        const confirmSprite = document.getElementById('shop-confirm-sprite');
        assert(confirmSprite && confirmSprite.src.includes('10171.png'), `Confirm sprite should point to 10171.png, got '${confirmSprite ? confirmSprite.src : ''}'`);

        const holdBtn = document.getElementById('shop-hold-unlock-btn');
        assert(holdBtn && !holdBtn.disabled, "Hold unlock button should be enabled");

        // Unlock Galarian Moltres
        holdBtn.dispatchEvent(new MouseEvent('mousedown'));
        await sleep(120, true);
        holdBtn.dispatchEvent(new MouseEvent('mouseup'));
        await waitFor(() => stateObj.partnerFamily === '10171' ||
          (stateObj.partnersData && Object.values(stateObj.partnersData)
            .some(p => String(p.familyId) === '10171')));

        // 5. Verify partner is set to Galarian Moltres
        assert(stateObj.partnerFamily === '10171' || (stateObj.partnersData && Object.values(stateObj.partnersData).some(p => String(p.familyId) === '10171')), "Galarian Moltres should be in partnersData");

        // 6. Reopen shop and verify CAUGHT! ribbon
        helpers.openPokemonShop();
        await sleep(100);
        const caughtCard = document.querySelector('#shop-items-grid .shop-item-card[data-id="10171"]');
        assert(caughtCard && caughtCard.classList.contains('caught'), "Galarian Moltres should have .caught class after purchase");
        const caughtRibbon = caughtCard.querySelector('.shop-item-caught-ribbon');
        assert(caughtRibbon && caughtRibbon.textContent.includes('CAUGHT'), "Galarian Moltres card should show CAUGHT! ribbon");

        // Close shop & cleanup
        const closeBtn = document.getElementById('close-shop-modal-btn');
        if (closeBtn) closeBtn.click();
        await sleep(50);
        helpers.resetState();
        await sleep(50);
      }
      }

      // ==========================================
      // Test Case 78: Future Day Daily Total Ghost Star (☆)
      // ==========================================
      if (__shouldRun('78')) {
        console.log("Running Test Case 78: Future Day Daily Total Ghost Star (☆)...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        const state = window.__app_state__;

        // Set week to Monday-start week (matching user's chart Sep 7 - 13, 2026)
        // Today is Saturday (col 5), tomorrow Sunday (col 6) is in the future
        const localDateObj = getLocalDate(state?.timezoneOffset);
        const todayStr = formatLocalDate(localDateObj);
        const todayRealDay = localDateObj.getDay();
        state.weekStartDay = 1; // Monday start
        const weekStartObj = getWeekStart(localDateObj, 1);
        state.weekStartDate = formatLocalDate(weekStartObj);
        helpers.setViewingWeekStartDate(state.weekStartDate);
        state.activeDay = todayRealDay;
        helpers.saveState();
        helpers.renderState(true);
        await sleep(50);

        let futureColIndex = -1;
        let pastColIndex = -1;
        let todayColIndex = -1;

        for (let col = 0; col < 7; col++) {
          const dateStr = getDateOfColumn(state.weekStartDate, col);
          if (dateStr > todayStr && futureColIndex === -1) {
            futureColIndex = col;
          } else if (dateStr < todayStr && pastColIndex === -1) {
            pastColIndex = col;
          } else if (dateStr === todayStr) {
            todayColIndex = col;
          }
        }

        // Verify future day displays ghost star ☆ and NOT ❌
        if (futureColIndex !== -1) {
          const futureCell = document.querySelector(`.day-total-cell[data-day="${futureColIndex}"]`);
          assert(futureCell !== null, `Future day total cell (col ${futureColIndex}) should exist`);
          assert(futureCell.classList.contains('future-total'), "Future day total cell should have .future-total class");
          const futureIndicator = futureCell.querySelector('.badge-indicator');
          assert(futureIndicator !== null, "Future indicator element should exist");
          assert(futureIndicator.classList.contains('future-star'), "Future indicator should have .future-star class");
          assert(futureIndicator.textContent.trim() === '☆', `Future indicator should display ghost star '☆', got '${futureIndicator.textContent.trim()}'`);
          assert(!futureIndicator.textContent.includes('❌'), "Future indicator must NOT display ❌");
        }

        // Verify today in-progress displays ghost star ☆ until complete
        if (todayColIndex !== -1) {
          const todayCell = document.querySelector(`.day-total-cell[data-day="${todayColIndex}"]`);
          assert(todayCell !== null, `Today day total cell (col ${todayColIndex}) should exist`);
          assert(todayCell.classList.contains('future-total'), "Today in-progress total cell should have .future-total class");
          const todayIndicator = todayCell.querySelector('.badge-indicator');
          assert(todayIndicator !== null, "Today indicator element should exist");
          assert(todayIndicator.classList.contains('future-star'), "Today indicator should have .future-star class");
          assert(todayIndicator.textContent.trim() === '☆', `Today in-progress indicator should display ghost star '☆', got '${todayIndicator.textContent.trim()}'`);
          assert(!todayIndicator.textContent.includes('❌'), "Today indicator must NOT display ❌");
        }

        // Verify past incomplete day displays ❌
        if (pastColIndex !== -1) {
          const pastCell = document.querySelector(`.day-total-cell[data-day="${pastColIndex}"]`);
          assert(pastCell !== null, `Past day total cell (col ${pastColIndex}) should exist`);
          const pastIndicator = pastCell.querySelector('.badge-indicator');
          assert(pastIndicator !== null, "Past indicator element should exist");
          assert(pastIndicator.textContent.trim() === '❌', `Past incomplete indicator should display '❌', got '${pastIndicator.textContent.trim()}'`);
        }

        // Complete all tasks on the future day -> should unlock 🌟
        if (futureColIndex !== -1) {
          const futureDateStr = getDateOfColumn(state.weekStartDate, futureColIndex);
          const tasks = state.tasks || [];
          tasks.forEach(t => {
            state.grid[`${futureDateStr}-${t.id}`] = true;
          });
          helpers.saveState();
          helpers.renderState(false);
          await sleep(50);

          const completedFutureCell = document.querySelector(`.day-total-cell[data-day="${futureColIndex}"]`);
          const completedIndicator = completedFutureCell.querySelector('.badge-indicator');
          assert(completedIndicator.classList.contains('unlocked'), "Completed future day should unlock");
          assert(completedIndicator.textContent.trim() === '🌟', `Completed future day should display '🌟', got '${completedIndicator.textContent.trim()}'`);

          // Uncheck one task on the future day -> should revert to ghost star ☆ (not ❌!)
          delete state.grid[`${futureDateStr}-${tasks[0].id}`];
          helpers.saveState();
          helpers.renderState(false);
          await sleep(50);

          const revertedFutureCell = document.querySelector(`.day-total-cell[data-day="${futureColIndex}"]`);
          const revertedIndicator = revertedFutureCell.querySelector('.badge-indicator');
          assert(revertedIndicator.classList.contains('future-star'), "Reverted future day should regain .future-star class");
          assert(revertedIndicator.textContent.trim() === '☆', `Reverted future day must display '☆' (not '❌'), got '${revertedIndicator.textContent.trim()}'`);
        }

        helpers.resetState();
        await sleep(50);
      }

      // 79. Test Future/Today In-Progress Rest Days & Bonus Days (Must Display Ghost Star ☆, Not Premature 🌟)
      if (__shouldRun('79')) {
        console.log("Running Test Case 79: Future/Today In-Progress Rest Days & Bonus Days (Ghost Star Invariant)...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        let state = window.__app_state__;
        await sleep(50);

        const localDateObj = getLocalDate(state?.timezoneOffset);
        const todayStr = formatLocalDate(localDateObj);
        const todayDayOfWeek = localDateObj.getDay();
        const activeColIndex = (todayDayOfWeek - state.weekStartDay + 7) % 7;

        let futureColIndex = -1;
        let pastColIndex = -1;
        for (let col = 0; col < 7; col++) {
          const colDateStr = getDateOfColumn(state.weekStartDate, col);
          if (colDateStr > todayStr && futureColIndex === -1) {
            futureColIndex = col;
          }
          if (colDateStr < todayStr && pastColIndex === -1) {
            pastColIndex = col;
          }
        }

        const tasks = state.tasks || [];

        // 1. Future day with ALL rest tasks (like Thursday in user screenshot)
        if (futureColIndex !== -1) {
          const futureDateStr = getDateOfColumn(state.weekStartDate, futureColIndex);
          tasks.forEach(t => {
            state.excused[`${futureDateStr}-${t.id}`] = 'rest';
          });
          helpers.saveState();
          helpers.renderState(false);
          await sleep(50);

          // Invariant: isDayComplete must be false, must not be in vault, and daily total must be ghost star ☆
          assert(helpers.isDayComplete(futureDateStr, state) === false, "Future rest day must NOT be complete before the day arrives");
          assert(!state.starVault.earnedDates.includes(futureDateStr), "Future rest day must NOT award star into starVault.earnedDates");

          const futureTotalCell = document.querySelector(`.day-total-cell[data-day="${futureColIndex}"]`);
          assert(futureTotalCell !== null, `Future day total cell (col ${futureColIndex}) should exist`);
          assert(futureTotalCell.classList.contains('future-total'), "Future rest day should have .future-total class");
          assert(!futureTotalCell.classList.contains('unlocked'), "Future rest day must NOT have .unlocked class");
          const futureIndicator = futureTotalCell.querySelector('.badge-indicator');
          assert(futureIndicator !== null, "Future indicator element should exist");
          assert(futureIndicator.classList.contains('future-star'), "Future rest day indicator should have .future-star class");
          assert(futureIndicator.textContent.trim() === '☆', `Future rest day indicator should display ghost star '☆', got '${futureIndicator.textContent.trim()}'`);
          assert(!futureIndicator.textContent.includes('🌟'), "Future rest day must NOT display yellow star 🌟");
        }

        // 2. Future day with mix of bonus tasks + rest tasks with 0 required tasks (like Wednesday in user screenshot)
        let secondFutureCol = -1;
        for (let col = 0; col < 7; col++) {
          const colDateStr = getDateOfColumn(state.weekStartDate, col);
          if (colDateStr > todayStr && col !== futureColIndex) {
            secondFutureCol = col;
            break;
          }
        }
        if (secondFutureCol !== -1) {
          const secondFutureDateStr = getDateOfColumn(state.weekStartDate, secondFutureCol);
          // Set first 2 tasks as bonus, remaining as rest
          tasks.forEach((t, i) => {
            state.excused[`${secondFutureDateStr}-${t.id}`] = (i < 2) ? 'bonus' : 'rest';
          });
          helpers.saveState();
          helpers.renderState(false);
          await sleep(50);

          assert(helpers.isDayComplete(secondFutureDateStr, state) === false, "Future bonus/rest day with 0 required tasks must NOT be complete");
          assert(!state.starVault.earnedDates.includes(secondFutureDateStr), "Future bonus/rest day must NOT award star into starVault.earnedDates");

          const secondFutureCell = document.querySelector(`.day-total-cell[data-day="${secondFutureCol}"]`);
          assert(secondFutureCell !== null, "Second future cell should exist");
          assert(secondFutureCell.classList.contains('future-total'), "Should have .future-total class");
          const secondIndicator = secondFutureCell.querySelector('.badge-indicator');
          assert(secondIndicator.classList.contains('future-star'), "Should have .future-star class");
          assert(secondIndicator.textContent.trim() === '☆', "Should display ghost star '☆'");
          assert(!secondIndicator.textContent.includes('🌟'), "Must NOT display yellow star 🌟");
        }

        // 3. Today in-progress with ALL rest tasks (must display ghost star ☆ until midnight rollover)
        const todayDateStr = getDateOfColumn(state.weekStartDate, activeColIndex);
        tasks.forEach(t => {
          state.excused[`${todayDateStr}-${t.id}`] = 'rest';
        });
        helpers.saveState();
        helpers.renderState(false);
        await sleep(50);

        assert(helpers.isDayComplete(todayDateStr, state) === false, "Today in-progress rest day must NOT be complete until midnight rollover");
        assert(!state.starVault.earnedDates.includes(todayDateStr), "Today in-progress rest day must NOT award star into starVault");

        const todayCell = document.querySelector(`.day-total-cell[data-day="${activeColIndex}"]`);
        const todayIndicator = todayCell.querySelector('.badge-indicator');
        assert(todayIndicator.classList.contains('future-star'), "Today rest day indicator should have .future-star class");
        assert(todayIndicator.textContent.trim() === '☆', "Today rest day indicator should display ghost star '☆'");
        assert(!todayIndicator.textContent.includes('🌟'), "Today rest day must NOT display yellow star 🌟 before midnight rollover");

        // 4. Past day with ALL rest tasks: 💤 rest day — no star, streak paused (prd_star_vault.md §3.2.1).
        //    Dates before the rule start keep the legacy free rest star 🌟 (grandfathered).
        if (pastColIndex !== -1) {
          const pastDateStr = getDateOfColumn(state.weekStartDate, pastColIndex);
          tasks.forEach(t => {
            state.excused[`${pastDateStr}-${t.id}`] = 'rest';
          });

          // 4a. New rule (rule start on/before this date)
          helpers.setZeroRequiredRuleStartMock('2000-01-01');
          helpers.syncVaultStarsWithGrid();
          helpers.saveState();
          helpers.renderState(false);
          await sleep(50);

          assert(helpers.isDayComplete(pastDateStr, state) === false, "Past all-rest day must NOT be complete under the rest-day rule");
          assert(helpers.isRestDay(pastDateStr, state) === true, "Past all-rest day must be a rest day");
          assert(!state.starVault.earnedDates.includes(pastDateStr), "Past all-rest day must NOT award a star into starVault.earnedDates");

          const pastCell = document.querySelector(`.day-total-cell[data-day="${pastColIndex}"]`);
          let pastIndicator = pastCell.querySelector('.badge-indicator');
          assert(pastIndicator.classList.contains('rest-day'), "Past rest day indicator should have .rest-day class");
          assert(!pastIndicator.classList.contains('unlocked'), "Past rest day indicator must NOT be unlocked");
          assert(pastIndicator.textContent.trim() === '💤', `Past rest day indicator should display '💤', got '${pastIndicator.textContent.trim()}'`);
          assert(pastCell.title.includes('streak paused'), "Past rest day tooltip should explain the paused streak for parents");

          // 4b. Legacy (rule start after this date): grandfathered free rest star
          helpers.setZeroRequiredRuleStartMock('9999-12-31');
          helpers.syncVaultStarsWithGrid();
          helpers.renderState(false);
          await sleep(50);

          assert(helpers.isDayComplete(pastDateStr, state) === true, "Pre-rule past rest day keeps its legacy free star");
          assert(state.starVault.earnedDates.includes(pastDateStr), "Pre-rule past rest day stays in starVault.earnedDates");
          pastIndicator = pastCell.querySelector('.badge-indicator');
          assert(pastIndicator.classList.contains('unlocked'), "Pre-rule past rest day indicator should be unlocked");
          assert(pastIndicator.textContent.trim() === '🌟', `Pre-rule past rest day should display '🌟', got '${pastIndicator.textContent.trim()}'`);

          helpers.setZeroRequiredRuleStartMock(null);
        }

        helpers.resetState();
        await sleep(50);
      }

      // ==========================================
      // Test Case 80: Wooper ➔ Quagsire & Heracross ➔ Mega Heracross Evolutions & Shop Affordances
      // ==========================================
      if (__shouldRun('80')) {
        console.log("Running Test Case 80: Wooper ➔ Quagsire & Heracross ➔ Mega Heracross Evolutions & Shop...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        let state = window.__app_state__;
        await sleep(50);

        // 1. Static Data Integrity
        assert(POKEMON_MAP[194] === "Wooper", "Pokemon 194 should be Wooper");
        assert(POKEMON_MAP[195] === "Quagsire", "Pokemon 195 should be Quagsire");
        assert(POKEMON_MAP[214] === "Heracross", "Pokemon 214 should be Heracross");
        assert(POKEMON_MAP[10047] === "Mega Heracross", "Pokemon 10047 should be Mega Heracross");

        assert(EVOLVED_POKEMON_IDS.has(195), "Quagsire (195) must be in EVOLVED_POKEMON_IDS");
        assert(EVOLVED_POKEMON_IDS.has(10047), "Mega Heracross (10047) must be in EVOLVED_POKEMON_IDS");
        assert(!EVOLVED_POKEMON_IDS.has(194), "Wooper (194) must NOT be in EVOLVED_POKEMON_IDS");
        assert(!EVOLVED_POKEMON_IDS.has(214), "Heracross (214) must NOT be in EVOLVED_POKEMON_IDS");

        assert(POKEMON_TYPES[195] === "Water", "Quagsire type should be Water");
        assert(POKEMON_TYPES[10047] === "Bug", "Mega Heracross type should be Bug");

        // 2. Evolution Stage Configurations
        const wooperEvo = EVOLUTIONS['194'];
        assert(wooperEvo !== undefined, "EVOLUTIONS['194'] must be defined");
        assert(wooperEvo.stages.length === 2, "Wooper evolution must have 2 stages");
        assert(wooperEvo.stages[0].id === '194' && wooperEvo.stages[0].name === 'Wooper' && wooperEvo.stages[0].level === 1, "Wooper stage 1 should be level 1 Wooper");
        assert(wooperEvo.stages[1].id === '195' && wooperEvo.stages[1].name === 'Quagsire' && wooperEvo.stages[1].level === 5, "Wooper stage 2 should be level 5 Quagsire");

        const heracrossEvo = EVOLUTIONS['214'];
        assert(heracrossEvo !== undefined, "EVOLUTIONS['214'] must be defined");
        assert(heracrossEvo.stages.length === 2, "Heracross evolution must have 2 stages");
        assert(heracrossEvo.stages[0].id === '214' && heracrossEvo.stages[0].name === 'Heracross' && heracrossEvo.stages[0].level === 1, "Heracross stage 1 should be level 1 Heracross");
        assert(heracrossEvo.stages[1].id === '10047' && heracrossEvo.stages[1].name === 'Mega Heracross' && heracrossEvo.stages[1].level === 5, "Heracross stage 2 should be level 5 Mega Heracross");

        // 3. Shop UI Affordances: 'Can evolve! ✨' Sparkle on cards & modal, isolation of evolved forms
        helpers.openPokemonShop();
        await sleep(100);

        const shopModal = document.getElementById('pokemon-shop-modal');
        assert(shopModal && !shopModal.classList.contains('hidden'), "Shop modal should be open");

        const wooperCard = document.querySelector('#shop-items-grid .shop-item-card[data-id="194"]');
        assert(wooperCard !== null, "Wooper (#194) card should exist in shop");
        const wooperSparkle = wooperCard.querySelector('.shop-item-sparkle');
        assert(wooperSparkle !== null, "Wooper card MUST display 'Can evolve! ✨' sparkle");

        const heracrossCard = document.querySelector('#shop-items-grid .shop-item-card[data-id="214"]');
        assert(heracrossCard !== null, "Heracross (#214) card should exist in shop");
        const heracrossSparkle = heracrossCard.querySelector('.shop-item-sparkle');
        assert(heracrossSparkle !== null, "Heracross card MUST display 'Can evolve! ✨' sparkle");

        // Quagsire and Mega Heracross must NOT be sold in the shop
        const quagsireCard = document.querySelector('#shop-items-grid .shop-item-card[data-id="195"]');
        assert(quagsireCard === null, "Quagsire card must NOT be sold in the shop");
        const megaHeracrossCard = document.querySelector('#shop-items-grid .shop-item-card[data-id="10047"]');
        assert(megaHeracrossCard === null, "Mega Heracross card must NOT be sold in the shop");

        // Inspect confirmation modal for Wooper
        wooperCard.click();
        await sleep(50);
        const confirmName = document.getElementById('shop-confirm-name');
        assert(confirmName !== null, "Confirmation modal name should exist");
        assert(confirmName.textContent.includes("Wooper"), "Confirmation title should include Wooper");
        assert(confirmName.querySelector('.shop-item-sparkle') !== null, "Confirmation title for Wooper should include evolution sparkle ✨");

        // Return to browse and inspect confirmation modal for Heracross
        const cancelBtn = document.getElementById('shop-confirm-cancel');
        if (cancelBtn) cancelBtn.click();
        await sleep(50);

        heracrossCard.click();
        await sleep(50);
        assert(confirmName.textContent.includes("Heracross"), "Confirmation title should include Heracross");
        assert(confirmName.querySelector('.shop-item-sparkle') !== null, "Confirmation title for Heracross should include evolution sparkle ✨");

        // Close shop
        const closeShopBtn = document.getElementById('close-shop-modal-btn');
        if (closeShopBtn) closeShopBtn.click();
        await sleep(50);

        // 4. Partner Evolution Lifecycle: Wooper ➔ Quagsire at LV 5
        state.reward = "Bonus Tablet Time";
        state.megaReward = "Booster Pack";
        state.weekStartDay = 0;
        state.activeDay = 2;
        state.activePartnerInstanceId = '194_test';
        state.partnersData['194_test'] = {
          familyId: '194',
          level: 4,
          xp: 95,
          stageId: '194'
        };
        helpers.renderState(false);
        await sleep(50);

        const evoHelper = document.getElementById('evolution-helper');
        const wooperEvoText = evoHelper ? evoHelper.textContent.replace(/\u00a0/g, ' ') : '';
        assert(wooperEvoText.includes('Quagsire'), `Wooper evolution helper should mention Quagsire, got: '${wooperEvoText}'`);
        assert(wooperEvoText.includes('LV 5'), `Wooper evolution helper should indicate LV 5, got: '${wooperEvoText}'`);

        // Check task to gain 5 XP -> Level 5 -> Evolves to Quagsire (195)
        const pianoCb = document.querySelector('input[data-day="2"][data-task="piano"]');
        if (pianoCb.checked) {
          pianoCb.click();
          await sleep(50);
        }
        pianoCb.click();
        await sleep(300);

        assert(state.partnersData['194_test'].level === 5, "Wooper partner should level up to 5");
        assert(state.partnersData['194_test'].stageId === '195', "Wooper partner should evolve into Quagsire (195)");
        assert(document.getElementById('partner-name').textContent === 'Quagsire', "Partner name should update to Quagsire");

        // Dismiss evolution notification
        let notifModal = document.querySelector('.notif-modal');
        if (notifModal && !notifModal.classList.contains('hidden')) {
          const closeBtn = notifModal.querySelector('.notif-close-btn');
          if (closeBtn) closeBtn.click();
          await sleep(100);
        }

        // Uncheck task -> lose 5 XP -> Level 4, 95 XP -> Devolves back to Wooper (194)
        state.partnersData['194_test'].level = 5;
        state.partnersData['194_test'].xp = 0;
        pianoCb.click();
        await sleep(300);

        assert(state.partnersData['194_test'].level === 4, "Wooper partner should level down to 4");
        assert(state.partnersData['194_test'].stageId === '194', "Wooper partner should devolve back to Wooper (194)");
        assert(document.getElementById('partner-name').textContent === 'Wooper', "Partner name should revert to Wooper");

        notifModal = document.querySelector('.notif-modal');
        if (notifModal && !notifModal.classList.contains('hidden')) {
          const closeBtn = notifModal.querySelector('.notif-close-btn');
          if (closeBtn) closeBtn.click();
          await sleep(100);
        }

        // 5. Partner Evolution Lifecycle: Heracross ➔ Mega Heracross at LV 5
        state.activePartnerInstanceId = '214_test';
        state.partnersData['214_test'] = {
          familyId: '214',
          level: 4,
          xp: 95,
          stageId: '214'
        };
        helpers.renderState(false);
        await sleep(50);

        const heracrossEvoText = evoHelper ? evoHelper.textContent.replace(/\u00a0/g, ' ') : '';
        assert(heracrossEvoText.includes('Mega Heracross'), `Heracross evolution helper should mention Mega Heracross, got: '${heracrossEvoText}'`);
        assert(heracrossEvoText.includes('LV 5'), `Heracross evolution helper should indicate LV 5, got: '${heracrossEvoText}'`);

        // Check task to gain 5 XP -> Level 5 -> Evolves to Mega Heracross (10047)
        pianoCb.click();
        await sleep(300);

        assert(state.partnersData['214_test'].level === 5, "Heracross partner should level up to 5");
        assert(state.partnersData['214_test'].stageId === '10047', "Heracross partner should evolve into Mega Heracross (10047)");
        assert(document.getElementById('partner-name').textContent === 'Mega Heracross', "Partner name should update to Mega Heracross");

        notifModal = document.querySelector('.notif-modal');
        if (notifModal && !notifModal.classList.contains('hidden')) {
          const closeBtn = notifModal.querySelector('.notif-close-btn');
          if (closeBtn) closeBtn.click();
          await sleep(100);
        }

        // Uncheck task -> lose 5 XP -> Level 4, 95 XP -> Devolves back to Heracross (214)
        state.partnersData['214_test'].level = 5;
        state.partnersData['214_test'].xp = 0;
        pianoCb.click();
        await sleep(300);

        assert(state.partnersData['214_test'].level === 4, "Heracross partner should level down to 4");
        assert(state.partnersData['214_test'].stageId === '214', "Heracross partner should devolve back to Heracross (214)");
        assert(document.getElementById('partner-name').textContent === 'Heracross', "Partner name should revert to Heracross");

        notifModal = document.querySelector('.notif-modal');
        if (notifModal && !notifModal.classList.contains('hidden')) {
          const closeBtn = notifModal.querySelector('.notif-close-btn');
          if (closeBtn) closeBtn.click();
          await sleep(100);
        }

        helpers.resetState();
        await sleep(50);
      }

      // ==========================================
      // TEST CASE 81: Priorities 1-6 Pokémon Shop Evolutions & Branching Modal
      // ==========================================
      if (__shouldRun('81')) {
        console.log("Running Test Case 81: Priorities 1-6 Pokémon Shop Evolutions & Branching Modal...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        let state = window.__app_state__;
        await sleep(50);

        // 1. Static Data Integrity across Priorities 1-6
        // Priority 1: Clefable (36), Mega Mawile (10052), Mega Absol (10057)
        assert(POKEMON_MAP[36] === "Clefable", "Pokemon 36 should be Clefable");
        assert(POKEMON_MAP[10052] === "Mega Mawile", "Pokemon 10052 should be Mega Mawile");
        assert(POKEMON_MAP[10057] === "Mega Absol", "Pokemon 10057 should be Mega Absol");

        // Priority 2: Togekiss (468)
        assert(POKEMON_MAP[468] === "Togekiss", "Pokemon 468 should be Togekiss");

        // Priority 3: Kadabra (64), Machoke (67), Charjabug (737)
        assert(POKEMON_MAP[64] === "Kadabra", "Pokemon 64 should be Kadabra");
        assert(POKEMON_MAP[67] === "Machoke", "Pokemon 67 should be Machoke");
        assert(POKEMON_MAP[737] === "Charjabug", "Pokemon 737 should be Charjabug");

        // Priority 4: Slowking (199), Kleavor (900)
        assert(POKEMON_MAP[199] === "Slowking", "Pokemon 199 should be Slowking");
        assert(POKEMON_MAP[900] === "Kleavor", "Pokemon 900 should be Kleavor");

        // Priority 5: Kubfu (891), Single Strike Urshifu (892), Rapid Strike Urshifu (10191), Galarian Zigzagoon (10174), Galarian Linoone (10175)
        assert(POKEMON_MAP[891] === "Kubfu", "Pokemon 891 should be Kubfu");
        assert(POKEMON_MAP[892] === "Single Strike Urshifu", "Pokemon 892 should be Single Strike Urshifu");
        assert(POKEMON_MAP[10191] === "Rapid Strike Urshifu", "Pokemon 10191 should be Rapid Strike Urshifu");
        assert(POKEMON_MAP[10174] === "Galarian Zigzagoon", "Pokemon 10174 should be Galarian Zigzagoon");
        assert(POKEMON_MAP[10175] === "Galarian Linoone", "Pokemon 10175 should be Galarian Linoone");

        // Priority 6 & Types: Munchlax (446) bugfix and newly added types
        assert(POKEMON_TYPES[446] === "Normal", "Munchlax (446) type should be Normal");
        assert(POKEMON_TYPES[36] === "Fairy", "Clefable (36) type should be Fairy");
        assert(POKEMON_TYPES[64] === "Psychic", "Kadabra (64) type should be Psychic");
        assert(POKEMON_TYPES[67] === "Fighting", "Machoke (67) type should be Fighting");
        assert(POKEMON_TYPES[199] === "Water", "Slowking (199) type should be Water");
        assert(POKEMON_TYPES[468] === "Fairy", "Togekiss (468) type should be Fairy");
        assert(POKEMON_TYPES[737] === "Bug", "Charjabug (737) type should be Bug");
        assert(POKEMON_TYPES[891] === "Fighting", "Kubfu (891) type should be Fighting");
        assert(POKEMON_TYPES[892] === "Fighting", "Urshifu (892) type should be Fighting");
        assert(POKEMON_TYPES[10191] === "Fighting", "Rapid Strike Urshifu (10191) type should be Fighting");
        assert(POKEMON_TYPES[900] === "Rock", "Kleavor (900) type should be Rock");
        assert(POKEMON_TYPES[10052] === "Steel", "Mega Mawile (10052) type should be Steel");
        assert(POKEMON_TYPES[10057] === "Dark", "Mega Absol (10057) type should be Dark");
        assert(POKEMON_TYPES[10174] === "Dark", "Galarian Zigzagoon (10174) type should be Dark");
        assert(POKEMON_TYPES[10175] === "Dark", "Galarian Linoone (10175) type should be Dark");

        // Legendary Sets & Costs
        assert(LEGENDARY_POKEMON_IDS.has(891), "Kubfu (891) must be in LEGENDARY_POKEMON_IDS");
        assert(LEGENDARY_POKEMON_IDS.has(10191), "Rapid Strike Urshifu (10191) must be in LEGENDARY_POKEMON_IDS");
        assert(getPokemonCost(891) === 15, "Kubfu (891) cost should be 15 stars");

        // EVOLVED_POKEMON_IDS isolation
        const evolvedIdsToCheck = [36, 64, 67, 199, 468, 737, 863, 892, 900, 10052, 10057, 10175, 10191];
        evolvedIdsToCheck.forEach(id => {
          assert(EVOLVED_POKEMON_IDS.has(id), `ID ${id} must be in EVOLVED_POKEMON_IDS`);
        });

        const baseIdsToCheck = [35, 63, 66, 79, 123, 175, 303, 359, 736, 891, 10174];
        baseIdsToCheck.forEach(id => {
          assert(!EVOLVED_POKEMON_IDS.has(id), `Base ID ${id} must NOT be in EVOLVED_POKEMON_IDS`);
        });

        // 2. Shop Verification (Sparkles on base forms, absence of evolved forms)
        helpers.openPokemonShop();
        await sleep(100);

        const shopModal = document.getElementById('pokemon-shop-modal');
        assert(shopModal && !shopModal.classList.contains('hidden'), "Shop modal should be open");

        baseIdsToCheck.forEach(id => {
          const card = document.querySelector(`#shop-items-grid .shop-item-card[data-id="${id}"]`);
          assert(card !== null, `Base Pokemon card ${id} should exist in shop`);
          const sparkle = card.querySelector('.shop-item-sparkle');
          assert(sparkle !== null, `Base Pokemon card ${id} MUST have evolution sparkle ✨`);
        });

        evolvedIdsToCheck.forEach(id => {
          const card = document.querySelector(`#shop-items-grid .shop-item-card[data-id="${id}"]`);
          assert(card === null, `Evolved Pokemon ${id} must NOT be sold in the shop`);
        });

        const closeShopBtn = document.getElementById('close-shop-modal-btn');
        if (closeShopBtn) closeShopBtn.click();
        await sleep(50);

        // 3. Branching Evolution via Eevee Modal: Slowpoke (79) -> Slowking (199)
        state.reward = "Bonus Tablet Time";
        state.megaReward = "Booster Pack";
        state.weekStartDay = 0;
        state.activeDay = 2;
        state.activePartnerInstanceId = '79_test';
        state.partnersData['79_test'] = {
          familyId: '79',
          level: 4,
          xp: 95,
          stageId: '79'
        };
        helpers.renderState(false);
        await sleep(50);

        const pianoCb = document.querySelector('input[data-day="2"][data-task="piano"]');
        if (pianoCb.checked) {
          pianoCb.click();
          await sleep(50);
        }
        pianoCb.click(); // gain 5 XP -> Level 5 -> triggers branching evolution modal
        await sleep(300);

        const eeveeModal = document.getElementById('eevee-modal');
        assert(eeveeModal && !eeveeModal.classList.contains('hidden'), "Eevee modal should open for Slowpoke evolution");
        const titleEl = eeveeModal.querySelector('h2');
        assert(titleEl && titleEl.textContent.includes("Slowpoke"), "Modal title should reference Slowpoke");

        const slowpokeOptions = Array.from(eeveeModal.querySelectorAll('.eevee-option'));
        assert(slowpokeOptions.length === 2, "Slowpoke should offer exactly 2 branching options");
        const slowkingOpt = slowpokeOptions.find(opt => opt.textContent.includes("Slowking"));
        assert(slowkingOpt !== undefined, "Slowking branch option must exist");
        slowkingOpt.click();
        await sleep(300);

        assert(state.partnersData['79_test'].stageId === '199', "Slowpoke should have evolved to Slowking (199)");
        assert(document.getElementById('partner-name').textContent === 'Slowking', "Partner name should update to Slowking");
        assert(eeveeModal.classList.contains('hidden'), "Eevee modal should close after choosing branch");

        let notifModal = document.querySelector('.notif-modal');
        if (notifModal && !notifModal.classList.contains('hidden')) {
          const closeBtn = notifModal.querySelector('.notif-close-btn');
          if (closeBtn) closeBtn.click();
          await sleep(100);
        }

        // Devolve Slowpoke from Slowking back to Slowpoke on level decrease
        state.partnersData['79_test'].level = 5;
        state.partnersData['79_test'].xp = 0;
        pianoCb.click(); // uncheck -> level 4
        await sleep(300);
        assert(state.partnersData['79_test'].level === 4, "Slowpoke level should drop to 4");
        assert(state.partnersData['79_test'].stageId === '79', "Slowpoke should devolve back to Slowpoke (79)");
        assert(document.getElementById('partner-name').textContent === 'Slowpoke', "Partner name should revert to Slowpoke");

        notifModal = document.querySelector('.notif-modal');
        if (notifModal && !notifModal.classList.contains('hidden')) {
          const closeBtn = notifModal.querySelector('.notif-close-btn');
          if (closeBtn) closeBtn.click();
          await sleep(100);
        }

        // 4. Branching Evolution via Eevee Modal: Scyther (123) -> Kleavor (900)
        state.activePartnerInstanceId = '123_test';
        state.partnersData['123_test'] = {
          familyId: '123',
          level: 4,
          xp: 95,
          stageId: '123'
        };
        helpers.renderState(false);
        await sleep(50);

        pianoCb.click(); // check -> level 5
        await sleep(300);

        assert(eeveeModal && !eeveeModal.classList.contains('hidden'), "Eevee modal should open for Scyther evolution");
        const scytherTitle = eeveeModal.querySelector('h2');
        assert(scytherTitle && scytherTitle.textContent.includes("Scyther"), "Modal title should reference Scyther");

        const scytherOptions = Array.from(eeveeModal.querySelectorAll('.eevee-option'));
        assert(scytherOptions.length === 2, "Scyther should offer exactly 2 branching options (Scizor and Kleavor)");
        const kleavorOpt = scytherOptions.find(opt => opt.textContent.includes("Kleavor"));
        assert(kleavorOpt !== undefined, "Kleavor branch option must exist");
        kleavorOpt.click();
        await sleep(300);

        assert(state.partnersData['123_test'].stageId === '900', "Scyther should have evolved to Kleavor (900)");
        assert(document.getElementById('partner-name').textContent === 'Kleavor', "Partner name should update to Kleavor");
        assert(eeveeModal.classList.contains('hidden'), "Eevee modal should close after choosing Kleavor");

        notifModal = document.querySelector('.notif-modal');
        if (notifModal && !notifModal.classList.contains('hidden')) {
          const closeBtn = notifModal.querySelector('.notif-close-btn');
          if (closeBtn) closeBtn.click();
          await sleep(100);
        }

        // Devolve Scyther from Kleavor
        state.partnersData['123_test'].level = 5;
        state.partnersData['123_test'].xp = 0;
        pianoCb.click(); // uncheck -> level 4
        await sleep(300);
        assert(state.partnersData['123_test'].level === 4, "Scyther level should drop to 4");
        assert(state.partnersData['123_test'].stageId === '123', "Scyther should devolve back to Scyther (123)");
        assert(document.getElementById('partner-name').textContent === 'Scyther', "Partner name should revert to Scyther");

        notifModal = document.querySelector('.notif-modal');
        if (notifModal && !notifModal.classList.contains('hidden')) {
          const closeBtn = notifModal.querySelector('.notif-close-btn');
          if (closeBtn) closeBtn.click();
          await sleep(100);
        }

        // 5. Branching Evolution via Eevee Modal: Kubfu (891) -> Rapid Strike Urshifu (10191)
        state.activePartnerInstanceId = '891_test';
        state.partnersData['891_test'] = {
          familyId: '891',
          level: 9,
          xp: 95,
          stageId: '891'
        };
        helpers.renderState(false);
        await sleep(50);

        pianoCb.click(); // check -> level 10
        await sleep(300);

        assert(eeveeModal && !eeveeModal.classList.contains('hidden'), "Eevee modal should open for Kubfu evolution");
        const kubfuTitle = eeveeModal.querySelector('h2');
        assert(kubfuTitle && kubfuTitle.textContent.includes("Kubfu"), "Modal title should reference Kubfu");

        const kubfuOptions = Array.from(eeveeModal.querySelectorAll('.eevee-option'));
        assert(kubfuOptions.length === 2, "Kubfu should offer 2 Urshifu forms");
        const rapidOpt = kubfuOptions.find(opt => opt.textContent.includes("Rapid"));
        assert(rapidOpt !== undefined, "Rapid Strike Urshifu option must exist");
        rapidOpt.click();
        await sleep(300);

        assert(state.partnersData['891_test'].stageId === '10191', "Kubfu should have evolved to Rapid Strike Urshifu (10191)");
        assert(document.getElementById('partner-name').textContent.includes("Urshifu"), "Partner name should update to Urshifu");
        assert(eeveeModal.classList.contains('hidden'), "Eevee modal should close after choosing Urshifu form");

        notifModal = document.querySelector('.notif-modal');
        if (notifModal && !notifModal.classList.contains('hidden')) {
          const closeBtn = notifModal.querySelector('.notif-close-btn');
          if (closeBtn) closeBtn.click();
          await sleep(100);
        }

        // Devolve Kubfu from Urshifu
        state.partnersData['891_test'].level = 10;
        state.partnersData['891_test'].xp = 0;
        pianoCb.click(); // uncheck -> level 9
        await sleep(300);
        assert(state.partnersData['891_test'].level === 9, "Kubfu level should drop to 9");
        assert(state.partnersData['891_test'].stageId === '891', "Urshifu should devolve back to Kubfu (891)");
        assert(document.getElementById('partner-name').textContent === 'Kubfu', "Partner name should revert to Kubfu");

        notifModal = document.querySelector('.notif-modal');
        if (notifModal && !notifModal.classList.contains('hidden')) {
          const closeBtn = notifModal.querySelector('.notif-close-btn');
          if (closeBtn) closeBtn.click();
          await sleep(100);
        }

        // 6. Multi-stage Evolution: Togepi (175) -> Togetic (176) -> Togekiss (468)
        state.activePartnerInstanceId = '175_test';
        state.partnersData['175_test'] = {
          familyId: '175',
          level: 4,
          xp: 95,
          stageId: '175'
        };
        helpers.renderState(false);
        await sleep(50);

        pianoCb.click(); // check -> level 5
        await sleep(300);
        assert(state.partnersData['175_test'].level === 5, "Togepi should level to 5");
        assert(state.partnersData['175_test'].stageId === '176', "Togepi should evolve to Togetic (176)");
        assert(document.getElementById('partner-name').textContent === 'Togetic', "Partner name should be Togetic");

        notifModal = document.querySelector('.notif-modal');
        if (notifModal && !notifModal.classList.contains('hidden')) {
          const closeBtn = notifModal.querySelector('.notif-close-btn');
          if (closeBtn) closeBtn.click();
          await sleep(100);
        }

        // Advance Togetic to Level 10 -> Togekiss (468)
        if (pianoCb.checked) {
          pianoCb.click();
          await sleep(100);
        }
        state.partnersData['175_test'].level = 9;
        state.partnersData['175_test'].xp = 95;
        state.partnersData['175_test'].stageId = '176';
        helpers.renderState(false);
        await sleep(50);

        pianoCb.click(); // check -> level 10
        await sleep(300);
        assert(state.partnersData['175_test'].level === 10, "Togetic should level to 10");
        assert(state.partnersData['175_test'].stageId === '468', "Togetic should evolve to Togekiss (468)");
        assert(document.getElementById('partner-name').textContent === 'Togekiss', "Partner name should be Togekiss");

        notifModal = document.querySelector('.notif-modal');
        if (notifModal && !notifModal.classList.contains('hidden')) {
          const closeBtn = notifModal.querySelector('.notif-close-btn');
          if (closeBtn) closeBtn.click();
          await sleep(100);
        }

        // 7. Multi-stage Evolution: Galarian Zigzagoon (10174) -> Galarian Linoone (10175) -> Obstagoon (863)
        if (pianoCb.checked) {
          pianoCb.click();
          await sleep(100);
        }
        state.activePartnerInstanceId = '10174_test';
        state.partnersData['10174_test'] = {
          familyId: '10174',
          level: 4,
          xp: 95,
          stageId: '10174'
        };
        helpers.renderState(false);
        await sleep(50);

        pianoCb.click(); // check -> level 5
        await sleep(300);
        assert(state.partnersData['10174_test'].level === 5, "G-Zigzagoon should level to 5");
        assert(state.partnersData['10174_test'].stageId === '10175', "G-Zigzagoon should evolve to Galarian Linoone (10175)");
        assert(document.getElementById('partner-name').textContent === 'Galarian Linoone', "Partner name should be Galarian Linoone");

        notifModal = document.querySelector('.notif-modal');
        if (notifModal && !notifModal.classList.contains('hidden')) {
          const closeBtn = notifModal.querySelector('.notif-close-btn');
          if (closeBtn) closeBtn.click();
          await sleep(100);
        }

        // Advance to Level 10 -> Obstagoon (863)
        if (pianoCb.checked) {
          pianoCb.click();
          await sleep(100);
        }
        state.partnersData['10174_test'].level = 9;
        state.partnersData['10174_test'].xp = 95;
        state.partnersData['10174_test'].stageId = '10175';
        helpers.renderState(false);
        await sleep(50);

        pianoCb.click(); // check -> level 10
        await sleep(300);
        assert(state.partnersData['10174_test'].level === 10, "G-Linoone should level to 10");
        assert(state.partnersData['10174_test'].stageId === '863', "G-Linoone should evolve to Obstagoon (863)");
        assert(document.getElementById('partner-name').textContent === 'Obstagoon', "Partner name should be Obstagoon");

        notifModal = document.querySelector('.notif-modal');
        if (notifModal && !notifModal.classList.contains('hidden')) {
          const closeBtn = notifModal.querySelector('.notif-close-btn');
          if (closeBtn) closeBtn.click();
          await sleep(100);
        }

        helpers.resetState();
        await sleep(50);
      }

      // 83. Test Star Vault Static Star Color Legend
      if (__shouldRun('83')) {
        console.log("Running Test Case 83: Star Vault Static Star Color Legend...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(50);

        const closeVaultBtn = document.getElementById('close-vault-modal-btn');

        // The dynamic "Star Counts" trophy shelf was removed; ensure it stays removed.
        assert(document.querySelector('.vault-trophy-shelf-section') === null,
          "Star Counts trophy shelf should no longer exist in the DOM");
        assert(document.getElementById('vault-legend-count-yellow') === null,
          "Yellow rarity count element should be removed from the DOM");
        assert(document.getElementById('vault-legend-count-silver') === null,
          "Silver rarity count element should be removed from the DOM");
        assert(document.getElementById('vault-legend-count-blue') === null,
          "Blue rarity count element should be removed from the DOM");
        assert(document.getElementById('vault-legend-count-prism') === null,
          "Prism rarity count element should be removed from the DOM");

        // The static star color legend should be present inside the vault modal.
        const legend = document.querySelector('#vault-modal .vault-legend');
        assert(legend !== null, "Static star color legend should exist inside the vault modal");

        const legendItems = legend.querySelectorAll('.legend-item');
        assert(legendItems.length === 4, `Legend should have 4 color items, got ${legendItems.length}`);

        const expectedTiers = [
          { color: 'yellow', label: 'Day 1-2' },
          { color: 'silver', label: 'Day 3-4' },
          { color: 'blue', label: 'Day 5-9' },
          { color: 'prism', label: 'Day 10+' }
        ];

        expectedTiers.forEach((tier, i) => {
          const item = legendItems[i];
          const swatch = item.querySelector('.vault-star-wrapper');
          const label = item.querySelector('.legend-label');

          assert(swatch !== null, `Legend item ${i} should contain a star swatch`);
          assert(swatch.classList.contains(tier.color),
            `Legend item ${i} swatch should have '${tier.color}' class`);
          assert(swatch.classList.contains('mini'),
            `Legend item ${i} swatch should have 'mini' class`);
          assert(swatch.querySelector('svg.vault-star-svg') !== null,
            `Legend item ${i} should render the star SVG`);
          assert(label !== null && label.textContent.trim() === tier.label,
            `Legend item ${i} label should be '${tier.label}', got '${label ? label.textContent.trim() : 'null'}'`);
        });

        // The legend is purely static: it must not change when stars are earned.
        state.starVault.earnedDates = Array.from({ length: 12 }, (_, i) => {
          const day = String(i + 1).padStart(2, '0');
          return `2026-07-${day}`;
        });
        helpers.renderState(false);
        if (helpers.openVault) helpers.openVault();
        await sleep(30);

        const labelsAfterStars = Array.from(
          document.querySelectorAll('#vault-modal .vault-legend .legend-label')
        ).map(el => el.textContent.trim());

        assert(labelsAfterStars.join('|') === 'Day 1-2|Day 3-4|Day 5-9|Day 10+',
          `Legend labels should remain static after earning stars, got ${labelsAfterStars.join('|')}`);

        // The vault grid itself should still render the earned stars.
        const renderedStars = document.querySelectorAll('#vault-grid .vault-star-wrapper');
        assert(renderedStars.length === 12,
          `Vault grid should render 12 earned stars, got ${renderedStars.length}`);

        // Clean up
        if (closeVaultBtn) closeVaultBtn.click();
        helpers.resetState();
        await sleep(50);
      }

      if (__shouldRun('82')) {
      // ==========================================
      // Test Case 82: Parent Approval & Timed Grace Window for Past Day Editing
      // See docs/prd_parent_past_day_approval.md
      // ==========================================
      console.log("Running Test Case 82: Parent Approval for Past Day Editing...");
      {
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(50);
        state = window.__app_state__;

        const passwordModal = document.getElementById('password-modal');
        const passwordInput = document.getElementById('password-input');
        const passwordSubmit = document.getElementById('password-submit-btn');
        const confirmModal = document.getElementById('confirm-modal');
        const dock = document.getElementById('parent-grace-dock');

        // --- A. Schema defaults and self-repair ---
        assert(state.lockPastDays === false, `lockPastDays should default to false, got ${state.lockPastDays}`);
        assert(state.parentGraceMinutes === 2, `parentGraceMinutes should default to 2, got ${state.parentGraceMinutes}`);

        state.parentGraceMinutes = 7;   // Not an allowed value
        state.lockPastDays = "yes";     // Wrong type
        runStateDiagnostics();
        assert(state.parentGraceMinutes === 2, `Diagnostics should repair parentGraceMinutes to 2, got ${state.parentGraceMinutes}`);
        assert(state.lockPastDays === false, `Diagnostics should repair lockPastDays to false, got ${state.lockPastDays}`);

        // --- Deterministic setup: shift the week so today is the LAST column.
        // This guarantees 6 past columns no matter which weekday the suite runs on.
        const today = getLocalDate(state?.timezoneOffset);
        const todayDow = today.getDay();
        const todayStr = formatLocalDate(today);
        state.weekStartDay = (todayDow + 1) % 7;
        state.weekStartDate = formatLocalDate(getWeekStart(today, state.weekStartDay));
        state.activeDay = todayDow;
        state.reward = "Blanket Fort";
        state.megaReward = "Dessert Outing";
        saveState();
        // renderState() only back-fills currentViewingWeekStartDate when it is null,
        // so the shifted week must be pushed in explicitly. Without this the grid
        // handlers keep resolving column dates against the pre-shift week.
        helpers.setViewingWeekStartDate(state.weekStartDate);
        helpers.renderState(true);
        await sleep(80);

        const pastDateStr = getDateOfColumn(state.weekStartDate, 0);
        const pastRealDay = (state.weekStartDay + 0) % 7;
        assert(pastDateStr < todayStr, `Column 0 should be a past date (${pastDateStr} < ${todayStr})`);
        assert(getDateOfColumn(state.weekStartDate, 6) === todayStr, "Column 6 should be today");

        // --- B. Policy OFF (Kepler): standard Switch Day modal, zero passcode ---
        assert(helpers.requiresParentApproval(pastDateStr) === false, "No approval needed while lockPastDays is false");

        const pianoPast = document.querySelector('input[data-day="0"][data-task="piano"]');
        assert(pianoPast !== null, "Past-day piano checkbox should exist");
        pianoPast.click();
        await sleep(100);
        assert(confirmModal && !confirmModal.classList.contains('hidden'), "Policy OFF should open the standard Switch Day modal");
        assert(passwordModal.classList.contains('hidden'), "Policy OFF must not prompt for a passcode");
        document.getElementById('confirm-no-btn').click();
        await sleep(60);

        // --- C. Policy ON (Lyra): passcode gate ---
        state.lockPastDays = true;
        saveState();
        assert(helpers.requiresParentApproval(pastDateStr) === true, "Approval required when locked and no grace window");
        assert(helpers.requiresParentApproval(todayStr) === false, "Today must never require approval");

        const pianoPast2 = document.querySelector('input[data-day="0"][data-task="piano"]');
        pianoPast2.click();
        await sleep(100);
        assert(!passwordModal.classList.contains('hidden'), "Policy ON should prompt for the parent passcode");
        assert(confirmModal.classList.contains('hidden'), "Passcode prompt must not stack with the Switch Day modal");
        assert(pianoPast2.checked === false, "Checkbox should revert until approval is granted");

        // Wrong passcode -> stays locked, nothing written
        passwordInput.value = "not-the-code";
        passwordSubmit.click();
        await sleep(80);
        assert(!passwordModal.classList.contains('hidden'), "Password modal stays open on a wrong passcode");
        assert(helpers.isParentGraceActive() === false, "Wrong passcode must not open a grace window");
        assert(state.grid[`${pastDateStr}-piano`] !== true, "Wrong passcode must not check the past chore");

        // Correct passcode -> grace opens, day switches, chore applies
        passwordInput.value = "zxcv";
        passwordSubmit.click();
        await sleep(150);
        assert(passwordModal.classList.contains('hidden'), "Password modal closes on the correct passcode");
        assert(helpers.isParentGraceActive() === true, "Correct passcode should open the grace window");
        assert(state.activeDay === pastRealDay, `Active day should switch to the approved past day, got ${state.activeDay}`);
        assert(state.grid[`${pastDateStr}-piano`] === true, "Approved past chore should be checked");

        // --- D. Floating dock (UX Rule 17) ---
        assert(dock && !dock.classList.contains('hidden'), "Grace dock should be visible during an active session");
        const timerEl = document.getElementById('parent-grace-timer');
        assert(/^\d+:\d{2}$/.test(timerEl.textContent), `Dock timer should render m:ss, got '${timerEl.textContent}'`);
        assert(document.getElementById('parent-grace-lock-btn') !== null, "Dock must expose a Lock Now button");

        // --- E. No re-prompt while the window is open ---
        const mathPast = document.querySelector('input[data-day="0"][data-task="math"]');
        mathPast.click();
        await sleep(100);
        assert(passwordModal.classList.contains('hidden'), "No passcode re-prompt during an active grace window");
        assert(state.grid[`${pastDateStr}-math`] === true, "Second past chore should toggle directly during grace");

        // --- F. Lock Now -> immediate relock + return to Today ---
        document.getElementById('parent-grace-lock-btn').click();
        await sleep(100);
        assert(helpers.isParentGraceActive() === false, "Lock Now should end the grace session");
        assert(dock.classList.contains('hidden'), "Dock should unmount after Lock Now");
        assert(state.activeDay === todayDow, "Lock Now should return the child to Today");

        const readingPast = document.querySelector('input[data-day="0"][data-task="reading"]');
        readingPast.click();
        await sleep(100);
        assert(!passwordModal.classList.contains('hidden'), "Passcode should be required again after Lock Now");

        // --- G. Expiry -> auto-relock + auto-revert to Today ---
        passwordInput.value = "zxcv";
        passwordSubmit.click();
        await sleep(150);
        assert(helpers.isParentGraceActive() === true, "Grace window should reopen for the expiry check");
        assert(state.activeDay === pastRealDay, "Should be sitting on the past day before expiry");

        helpers.expireParentGrace();
        await waitFor(() => !helpers.isParentGraceActive() && state.activeDay === todayDow);
        assert(helpers.isParentGraceActive() === false, "Grace should lapse once expired");
        assert(state.activeDay === todayDow, "Expiry must auto-revert the child to Today");
        assert(dock.classList.contains('hidden'), "Dock should unmount on expiry");

        // Dismiss the "Edit Window Closed" notification raised by the expiry path
        const notificationOkBtn = document.getElementById('notification-ok-btn');
        if (notificationOkBtn) notificationOkBtn.click();
        await sleep(60);

        // --- H. Session teardown (the hook selectProfile() uses on profile switch) ---
        readingPast.click();
        await sleep(80);
        passwordInput.value = "zxcv";
        passwordSubmit.click();
        await sleep(150);
        assert(helpers.isParentGraceActive() === true, "Grace window should be open before teardown");
        helpers.clearParentGrace({ revertToToday: false });
        assert(helpers.isParentGraceActive() === false, "clearParentGrace must zero the session (profile-switch safety)");
        assert(dock.classList.contains('hidden'), "Dock should unmount on teardown");

        // --- I. Admin controls ---
        const graceSelect = document.getElementById('admin-parent-grace-select');
        const lockToggle = document.getElementById('admin-lock-past-days-toggle');
        assert(graceSelect !== null, "Admin should expose the Parent Edit Window select");
        assert(lockToggle !== null, "Admin should expose the Approve Past Days toggle");

        graceSelect.value = '5';
        graceSelect.dispatchEvent(new Event('change'));
        await sleep(60);
        assert(state.parentGraceMinutes === 5, `Admin select should persist 5, got ${state.parentGraceMinutes}`);

        lockToggle.checked = false;
        lockToggle.dispatchEvent(new Event('change'));
        await sleep(60);
        assert(state.lockPastDays === false, "Admin toggle should persist lockPastDays=false");
        assert(helpers.requiresParentApproval(pastDateStr) === false, "Disabling the policy removes the approval requirement");
        const notificationOkBtn2 = document.getElementById('notification-ok-btn');
        if (notificationOkBtn2) notificationOkBtn2.click();
        await sleep(60);

        // Clean up
        helpers.clearParentGrace({ revertToToday: false });
        helpers.resetState();
        await sleep(50);
        state = window.__app_state__;
      }
      }

      if (__shouldRun('86')) {
      // 86. Test Case 86: Shop Listener De-duplication (Phantom Pichu Regression)
      // Guards the root cause of the prod incident: initShop() runs on every
      // Firestore snapshot, and an anonymous touchstart listener meant one tap
      // spawned N hold-timers, N-1 of which survived cancelHold().
      console.log("Running Test Case 86: Shop Listener De-duplication (Phantom Pichu Regression)...");
      {
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(50);

        const stateObj = window.__app_state__;
        stateObj.starVault.earnedDates = [
          "2026-07-01", "2026-07-02", "2026-07-03", "2026-07-04", "2026-07-05",
          "2026-07-06", "2026-07-07", "2026-07-08", "2026-07-09", "2026-07-10",
          "2026-07-11", "2026-07-12", "2026-07-13", "2026-07-14", "2026-07-15"
        ];
        stateObj.starVault.totalTraded = 0;
        helpers.saveState();
        helpers.renderState(true);
        await sleep(50);

        const partnersBefore = Object.keys(stateObj.partnersData).length;
        const tradedBefore = stateObj.starVault.totalTraded || 0;

        // Simulate a snapshot storm: five extra init passes over the same DOM.
        for (let i = 0; i < 5; i++) {
          helpers.reinitShop();
        }
        await sleep(30);

        helpers.openPokemonShop();
        await sleep(100);

        const eeveeCard = document.querySelector('#shop-items-grid .shop-item-card[data-id="133"]');
        assert(eeveeCard, "Eevee shop card should exist for the de-dup test");
        eeveeCard.click();
        await sleep(80);

        const holdBtn = document.getElementById('shop-hold-unlock-btn');
        assert(holdBtn, "Hold unlock button should exist for the de-dup test");

        // ONE touch gesture. Pre-fix this produced six startHold() calls.
        holdBtn.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true }));
        await sleep(120, true);
        holdBtn.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true }));

        await waitFor(() => {
          const id = window.__app_state__.activePartnerInstanceId;
          return id && id.startsWith('133_');
        });
        // Let any zombie timers that the old code would have left behind fire.
        await sleep(400, true);

        const partnersAfter = Object.keys(window.__app_state__.partnersData).length;
        const tradedAfter = window.__app_state__.starVault.totalTraded || 0;
        const added = partnersAfter - partnersBefore;

        assert(added === 1, `One tap must adopt exactly 1 Pokémon after 6 init passes, got ${added}`);
        assert(
          tradedAfter - tradedBefore === getPokemonCost(133),
          `Exactly one Eevee's cost should be charged, got ${tradedAfter - tradedBefore}`
        );

        // No phantom instance keys may exist.
        const phantomKeys = Object.keys(window.__app_state__.partnersData)
          .filter(k => /^(?:null|undefined|NaN)_\d+$/.test(k));
        assert(phantomKeys.length === 0, `No phantom partner keys should be created, got ${phantomKeys.length}`);

        // And no partner should have been laundered into a Pichu.
        const pichuCount = Object.values(window.__app_state__.partnersData)
          .filter(p => String(p.familyId) === '172').length;
        assert(pichuCount <= 1, `At most the starter Pichu should exist, got ${pichuCount}`);

        helpers.resetState();
        await sleep(50);
      }
      }

      if (__shouldRun('87')) {
      // 87. Test Case 87: Phantom Partner Detection & Cleanup
      console.log("Running Test Case 87: Phantom Partner Detection & Cleanup...");
      {
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(50);

        const stateObj = window.__app_state__;
        stateObj.starVault.earnedDates = Array.from({ length: 30 }, (_, i) => {
          const d = new Date('2026-07-01T00:00:00');
          d.setDate(d.getDate() + i);
          return formatLocalDate(d);
        });
        stateObj.starVault.totalTraded = 20;

        // A legitimately purchased Eevee, plus a real Pichu purchase, plus three
        // phantoms — two already laundered by a prior Run Diagnostics into
        // familyId '172', one still raw.
        stateObj.partnersData = {
          '172': { familyId: '172', level: 3, xp: 40, stageId: '172' },
          '133_1790000000001': { familyId: '133', level: 2, xp: 60, stageId: '133' },
          '172_1790000000002': { familyId: '172', level: 1, xp: 0, stageId: '172' },
          'null_1790142184235': { familyId: '172', level: 1, xp: 0, stageId: '172' },
          'null_1790142184236': { familyId: '172', level: 1, xp: 0, stageId: '172' },
          'null_1790142184237': { familyId: 'null', level: 1, xp: 0, stageId: 'null' }
        };
        stateObj.activePartnerInstanceId = 'null_1790142184237';
        helpers.saveState();
        await sleep(30);

        const detected = StateModule.findPhantomPartners();
        assert(detected.length === 3, `Should detect exactly 3 phantoms, got ${detected.length}`);

        const launderedCount = detected.filter(p => p.wasLaundered).length;
        assert(launderedCount === 2, `Should flag 2 laundered phantoms, got ${launderedCount}`);

        // Critically: the genuinely purchased Pichu must NOT be detected.
        const detectedIds = detected.map(p => p.instanceId);
        assert(!detectedIds.includes('172_1790000000002'), "A legitimately bought Pichu must never be flagged");
        assert(!detectedIds.includes('172'), "The starter Pichu must never be flagged");
        assert(!detectedIds.includes('133_1790000000001'), "A legitimately bought Eevee must never be flagged");

        const summary = StateModule.cleanupPhantomPartners();
        assert(summary.removed === 3, `Cleanup should remove 3 phantoms, got ${summary.removed}`);
        assert(summary.refunded === 15, `Cleanup should refund 15 stars, got ${summary.refunded}`);
        assert(summary.reassignedActive === true, "Active partner pointed at a phantom, so it must be reassigned");

        const remaining = window.__app_state__.partnersData;
        assert(Object.keys(remaining).length === 3, `3 legitimate partners should survive, got ${Object.keys(remaining).length}`);
        assert(remaining['172'] && remaining['172'].level === 3, "Starter Pichu should survive untouched with its level");
        assert(remaining['133_1790000000001'], "Purchased Eevee should survive");
        assert(remaining['172_1790000000002'], "Purchased Pichu should survive");
        assert(window.__app_state__.starVault.totalTraded === 5, `totalTraded should drop 20 -> 5, got ${window.__app_state__.starVault.totalTraded}`);
        assert(
          remaining[window.__app_state__.activePartnerInstanceId],
          "Active partner must point at a surviving instance after cleanup"
        );

        // Running again on clean data must be a no-op.
        const secondPass = StateModule.cleanupPhantomPartners();
        assert(secondPass.removed === 0, "Cleanup must be idempotent");
        assert(window.__app_state__.starVault.totalTraded === 5, "Idempotent run must not refund twice");

        helpers.resetState();
        await sleep(50);
      }
      }

      if (__shouldRun('88')) {
      // 88. Test Case 88: Diagnostics Must Not Launder Corrupt Partners Into Pichus
      console.log("Running Test Case 88: Diagnostics Must Not Launder Corrupt Partners Into Pichus...");
      {
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(50);

        const stateObj = window.__app_state__;
        stateObj.partnersData = {
          '172': { familyId: '172', level: 1, xp: 0, stageId: '172' },
          'null_1790142184240': { familyId: 'null', level: 1, xp: 0, stageId: 'null' },
          'null_1790142184241': { familyId: 'null', level: 1, xp: 0, stageId: 'null' }
        };
        stateObj.activePartnerInstanceId = '172';
        stateObj.starVault.earnedDates = Array.from({ length: 20 }, (_, i) => {
          const d = new Date('2026-07-01T00:00:00');
          d.setDate(d.getDate() + i);
          return formatLocalDate(d);
        });
        stateObj.starVault.totalTraded = 10;
        helpers.saveState();
        await sleep(30);

        const { fixed } = runStateDiagnostics();

        const keys = Object.keys(window.__app_state__.partnersData);
        assert(keys.length === 1, `Diagnostics should quarantine both corrupt records, got ${keys.length} partners`);
        assert(keys[0] === '172', "Only the genuine starter Pichu should remain");

        const removalMessages = fixed.filter(f => f.includes('Removed corrupted partner instance'));
        assert(removalMessages.length === 2, `Diagnostics should report 2 removals, got ${removalMessages.length}`);

        const laundered = fixed.filter(f => f.includes("Reset familyId to '172'"));
        assert(laundered.length === 0, "Diagnostics must never relabel a phantom as Pichu");

        // Both repair paths must refund identically, so it never matters which
        // button the parent happens to press first.
        assert(
          window.__app_state__.starVault.totalTraded === 0,
          `Diagnostics should refund 10 stars (2 x 5), got totalTraded=${window.__app_state__.starVault.totalTraded}`
        );
        assert(
          fixed.some(f => f.includes('Refunded 10 stars')),
          "Diagnostics should report the star refund"
        );

        // Idempotency: a second pass must not refund again.
        const secondRun = runStateDiagnostics();
        assert(
          window.__app_state__.starVault.totalTraded === 0,
          "A second diagnostics run must not refund twice"
        );
        assert(
          !secondRun.fixed.some(f => f.includes('Refunded')),
          "A second diagnostics run should report no refund"
        );

        helpers.resetState();
        await sleep(50);
      }
      }

      if (__shouldRun('90')) {
      // 90. Test Case 90: Service worker never links a fresh app.js to a stale cached module
      console.log("Running Test Case 90: Service worker serves local modules network-first & stale-module self-heal...");
      {
        // The headless run never registers the SW, so exercise its real fetch
        // handler in a sandbox with fake caches/fetch. Regression for Checkpoint 63:
        // prod showed "'./state.js' does not provide an export named
        // 'buildWipedChildState'" because state.js was served cache-first.
        const swSource = await (await fetch('service-worker.js?t=' + Date.now(), { cache: 'no-store' })).text();
        const origin = window.location.origin;
        const makeSandbox = ({ online }) => {
          const log = { fetched: [], matched: [], put: [] };
          const handlers = {};
          const fakeSelf = {
            location: { origin },
            addEventListener: (type, fn) => { handlers[type] = fn; },
            skipWaiting: () => Promise.resolve(),
            clients: { claim: () => Promise.resolve() }
          };
          const fakeCaches = {
            open: async () => ({
              put: async (key) => { log.put.push(typeof key === 'string' ? key : key.url); },
              addAll: async () => {}
            }),
            match: async (req, opts) => {
              log.matched.push({ key: typeof req === 'string' ? req : req.url, opts });
              return new Response('STALE', { status: 200 });
            },
            keys: async () => []
          };
          const fakeFetch = async (req) => {
            log.fetched.push(req);
            if (!online) throw new TypeError('Failed to fetch');
            return new Response('FRESH', { status: 200 });
          };
          new Function('self', 'caches', 'fetch', 'Request', swSource)(fakeSelf, fakeCaches, fakeFetch, Request);
          const dispatch = async (request) => {
            let responded = null;
            handlers.fetch({ request, respondWith: (p) => { responded = p; } });
            return responded ? await (await responded).text() : null;
          };
          return { log, dispatch };
        };

        // (A) Online: a bare-path module import must come from the network, not the cache.
        {
          const sb = makeSandbox({ online: true });
          const body = await sb.dispatch(new Request(origin + '/kepler-pokemon-chart/state.js'));
          assert(body === 'FRESH', `state.js must be served from the network when online, got ${body}`);
          assert(sb.log.matched.length === 0, "Cache must not be consulted for local modules when the network succeeds");
          assert(sb.log.fetched.length === 1 && sb.log.fetched[0].cache === 'no-cache',
            "Local module fetches must use cache:'no-cache' so the 10-minute HTTP max-age can't serve stale code");
        }
        // (B) Every cached local module (and any newly added same-origin .js module) is network-first.
        {
          const sb = makeSandbox({ online: true });
          for (const f of ['admin.js', 'rewards_admin.js', 'pokemon_data.js', 'migrations.js', 'date_utils.js', 'future_new_module.js', 'app.js?v=1', 'style.css?v=1']) {
            const body = await sb.dispatch(new Request(origin + '/kepler-pokemon-chart/' + f));
            assert(body === 'FRESH', `${f} must be served network-first, got ${body}`);
          }
        }
        // (C) Offline: fall back to the cache.
        {
          const sb = makeSandbox({ online: false });
          const body = await sb.dispatch(new Request(origin + '/kepler-pokemon-chart/state.js'));
          assert(body === 'STALE', `Offline, state.js must fall back to the cache, got ${body}`);
          const nav = await sb.dispatch({ url: origin + '/kepler-pokemon-chart/', mode: 'navigate', method: 'GET' });
          assert(nav === 'STALE', "Offline navigation must fall back to the cached index.html");
          assert(sb.log.matched.some(m => m.key === './index.html'), "Navigation fallback must look up './index.html'");
        }
        // (D) Sprites stay cache-first (immutable, and the offline experience depends on it).
        {
          const sb = makeSandbox({ online: true });
          const body = await sb.dispatch(new Request('https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/25.png'));
          assert(body === 'STALE', "Sprites must be served from the cache when present");
          assert(sb.log.fetched.length === 0, "A cached sprite must not hit the network");
        }
        // (E) Non-GET and unrelated requests are left alone.
        {
          const sb = makeSandbox({ online: true });
          assert(await sb.dispatch(new Request(origin + '/kepler-pokemon-chart/state.js', { method: 'POST' })) === null,
            "Non-GET requests must not be intercepted");
          assert(await sb.dispatch(new Request('https://firestore.googleapis.com/v1/x')) === null,
            "Firestore requests must not be intercepted");
        }
        // (F) index.html importmap versions every ES module in ASSETS_TO_CACHE with the same ?v= tag as app.js,
        // so even a pre-Checkpoint-63 cache-first Service Worker or HTTP disk cache never serves a stale sub-module.
        {
          const indexHtml = await (await fetch('index.html?t=' + Date.now(), { cache: 'no-store' })).text();
          const importMapIdx = indexHtml.indexOf('<script type="importmap">');
          const moduleScriptIdx = indexHtml.indexOf('<script type="module"');
          assert(importMapIdx !== -1 && importMapIdx < moduleScriptIdx,
            "index.html must declare <script type=\"importmap\"> before any <script type=\"module\">");

          const appVerMatch = indexHtml.match(/<script\s+type="module"\s+src="app\.js\?v=([\d.]+)"/);
          assert(appVerMatch && appVerMatch[1], "index.html must load app.js with a ?v= version tag");
          const appVer = appVerMatch[1];

          const importMapEl = document.querySelector('script[type="importmap"]');
          assert(importMapEl !== null, "Live DOM must contain <script type=\"importmap\">");
          const importMap = JSON.parse(importMapEl.textContent);
          assert(importMap && typeof importMap.imports === 'object', "importmap must define an 'imports' map");

          const swAssetsMatch = swSource.match(/const ASSETS_TO_CACHE\s*=\s*\[([\s\S]*?)\];/);
          assert(swAssetsMatch !== null, "service-worker.js must declare ASSETS_TO_CACHE");
          const esModules = [...swAssetsMatch[1].matchAll(/'(\.\/[\w]+\.js)'/g)]
            .map(m => m[1])
            .filter(m => m !== './particles.js');
          assert(esModules.includes('./pokemon_data.js') && esModules.includes('./state.js') && esModules.includes('./rewards_admin.js'),
            "ES module list from ASSETS_TO_CACHE must include pokemon_data.js, state.js, and rewards_admin.js");

          for (const mod of esModules) {
            const expected = `${mod}?v=${appVer}`;
            assert(importMap.imports[mod] === expected,
              `importmap entry for ${mod} must be '${expected}' to match app.js?v=${appVer}, got '${importMap.imports[mod]}'`);
          }

          // Verify live browser resource fetches actually used the versioned URL from the importmap
          const resourceUrls = performance.getEntriesByType('resource').map(r => r.name);
          for (const mod of ['pokemon_data.js', 'state.js', 'migrations.js', 'admin.js', 'rewards_admin.js', 'shop.js']) {
            assert(resourceUrls.some(u => u.endsWith(`/${mod}?v=${appVer}`)),
              `Browser must fetch ${mod} with ?v=${appVer} via importmap, saw: ${resourceUrls.filter(u => u.includes(mod)).join(', ')}`);
          }
        }
        // (G) index.html self-heal recognises stale-module errors, unregisters SWs + deletes caches, and never reloads in headless.
        assert(typeof window.__isStaleModuleError === 'function', "index.html must define __isStaleModuleError");
        assert(window.__isStaleModuleError("Uncaught SyntaxError: The requested module './state.js' does not provide an export named 'buildWipedChildState'"),
          "Chrome's missing-export error for state.js must be recognised as a stale module");
        assert(window.__isStaleModuleError("Uncaught SyntaxError: The requested module './pokemon_data.js' does not provide an export named 'getStageIndexForLevel'"),
          "Chrome's missing-export error for pokemon_data.js must be recognised as a stale module");
        assert(window.__isStaleModuleError("TypeError: Importing a module script failed."), "Safari's module error must be recognised");
        assert(!window.__isStaleModuleError("TypeError: Cannot read properties of undefined"), "Ordinary errors must not trigger a reload");
        assert(window.__tryStaleModuleReload() === false, "Self-heal must never reload the page in headless mode");
        {
          assert(typeof window.__clearStaleModuleCaches === 'function', "index.html must define __clearStaleModuleCaches");
          const unregistered = [];
          const deletedCaches = [];
          const fakeSW = {
            getRegistrations: async () => [
              { unregister: async () => { unregistered.push('reg1'); return true; } },
              { unregister: async () => { unregistered.push('reg2'); return true; } }
            ]
          };
          const fakeCS = {
            keys: async () => ['poke-chart-cache-v165', 'poke-chart-cache-v174'],
            delete: async (k) => { deletedCaches.push(k); return true; }
          };
          await window.__clearStaleModuleCaches(fakeSW, fakeCS);
          assert(unregistered.length === 2, `__clearStaleModuleCaches must unregister all SW registrations before reload, got ${unregistered.length}`);
          assert(deletedCaches.join(',') === 'poke-chart-cache-v165,poke-chart-cache-v174',
            `__clearStaleModuleCaches must delete all CacheStorage caches before reload, got ${deletedCaches.join(',')}`);
        }
      }
      }

      if (__shouldRun('91')) {
      // 91. Test Case 91: Badge Case Shop-style Type filter & Date / Dex # / A–Z sorting
      console.log("Running Test Case 91: Badge Case Type filter & Date / Dex # / A-Z sorting...");
      {
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(50);

        const badgesModal = document.getElementById('badges-modal');
        const badgesGrid = document.getElementById('badges-grid');
        const openBadgesBtn = document.getElementById('open-badges-btn');
        const closeBadgesBtn = document.getElementById('close-badges-modal-btn');
        const filterSelect = document.getElementById('badges-filter-type');
        const sortSelect = document.getElementById('badges-sort-by');

        assert(filterSelect !== null && sortSelect !== null, "Badge Case must have Type filter and Sort dropdowns");
        assert(filterSelect.closest('.shop-filter-bar.badge-case-controls') !== null,
          "Badge Case controls must reuse .shop-filter-bar for responsive layout (UX Rule 7)");
        assert(badgesModal.querySelectorAll('[style]').length === 0 && !badgesModal.hasAttribute('style'),
          "Badge Case modal must have zero inline style attributes (UX Rule 8)");

        const stateObj = window.__app_state__;
        stateObj.collectedBadges = [
          { id: 8,   name: 'Wartortle', dateEarned: '2026-08-01T12:00:00.000Z' }, // Water
          { id: 94,  name: 'Gengar',    dateEarned: '2026-08-08T12:00:00.000Z' }, // Ghost
          { id: 135, name: 'Jolteon',   dateEarned: '2026-08-15T12:00:00.000Z' }, // Electric
          { id: 155, name: 'Cyndaquil', dateEarned: '2026-08-22T12:00:00.000Z' }, // Fire
          { id: 179, name: 'Mareep',    dateEarned: '2026-08-29T12:00:00.000Z' }  // Electric (tie-breaker test)
        ];
        helpers.saveState();

        openBadgesBtn.click();
        await sleep(50);

        const getRenderedBadgeIds = () =>
          Array.from(badgesGrid.querySelectorAll('.badge-case-card')).map(c => Number(c.dataset.id));

        // (A) Default on open: All Types + Date Earned (newest first)
        assert(filterSelect.value === 'all', "Filter should default to 'all' on open");
        assert(sortSelect.value === 'date', "Sort should default to 'date' on open");
        assert(JSON.stringify(getRenderedBadgeIds()) === JSON.stringify([179, 155, 135, 94, 8]),
          `Date sort should order newest first, got ${JSON.stringify(getRenderedBadgeIds())}`);

        // Badge card content stays sprite + name + #Dex only
        const firstCard = badgesGrid.querySelector('.badge-case-card');
        assert(firstCard.querySelector('.type-pill') === null, "Badge cards must remain sprite, name, and #Dex only");

        // (B) Sort: Dex #
        sortSelect.value = 'dex';
        sortSelect.dispatchEvent(new Event('change'));
        await sleep(30);
        assert(JSON.stringify(getRenderedBadgeIds()) === JSON.stringify([8, 94, 135, 155, 179]),
          `Dex sort should order ascending by ID, got ${JSON.stringify(getRenderedBadgeIds())}`);

        // (C) Sort: A–Z (Cyndaquil, Gengar, Jolteon, Mareep, Wartortle)
        sortSelect.value = 'name';
        sortSelect.dispatchEvent(new Event('change'));
        await sleep(30);
        assert(JSON.stringify(getRenderedBadgeIds()) === JSON.stringify([155, 94, 135, 179, 8]),
          `A-Z sort should order alphabetically, got ${JSON.stringify(getRenderedBadgeIds())}`);

        // (D) Sort by Type is absent in Badge Case (redundant with Type filter),
        // and Type filter options keep starter elements first followed by remaining 14 types A-Z
        assert(sortSelect.querySelector('option[value="type"]') === null,
          "Badge Case sort dropdown must not include redundant 'Sort: Type' option");
        const typeOptionValues = Array.from(filterSelect.options).map(o => o.value);
        const expectedTypeOrder = [
          'all',
          'Grass', 'Fire', 'Water', 'Electric',
          'Bug', 'Dark', 'Dragon', 'Fairy', 'Fighting', 'Flying', 'Ghost',
          'Ground', 'Ice', 'Normal', 'Poison', 'Psychic', 'Rock', 'Steel'
        ];
        assert(JSON.stringify(typeOptionValues) === JSON.stringify(expectedTypeOrder),
          `Badge Case type filter must list starter types first then remaining 14 types A-Z, got ${JSON.stringify(typeOptionValues)}`);
        const shopTypeSelect = document.getElementById('shop-filter-type');
        const shopTypeOptionValues = Array.from(shopTypeSelect.options).map(o => o.value);
        assert(JSON.stringify(shopTypeOptionValues) === JSON.stringify(expectedTypeOrder),
          `Partner Shop type filter must list starter types first then remaining 14 types A-Z, got ${JSON.stringify(shopTypeOptionValues)}`);

        // (E) Filter by Type: Electric -> only Jolteon & Mareep
        filterSelect.value = 'Electric';
        filterSelect.dispatchEvent(new Event('change'));
        await sleep(30);
        assert(JSON.stringify(getRenderedBadgeIds()) === JSON.stringify([135, 179]),
          `Electric filter should show only Electric badges, got ${JSON.stringify(getRenderedBadgeIds())}`);

        // Filter by Type with 0 matches -> specific encouraging message, zero inline styles
        filterSelect.value = 'Dragon';
        filterSelect.dispatchEvent(new Event('change'));
        await sleep(30);
        const noBadgesEl = badgesGrid.querySelector('.no-badges');
        assert(noBadgesEl !== null && noBadgesEl.textContent.includes('No Dragon badges'),
          "Empty type filter should explain no badges of that type are collected yet");
        assert(!noBadgesEl.hasAttribute('style'), ".no-badges must not use inline styles (UX Rule 8)");

        // (F) Re-opening the Badge Case resets filter to 'all' and sort to 'date'
        closeBadgesBtn.click();
        await sleep(30);
        openBadgesBtn.click();
        await sleep(30);
        assert(filterSelect.value === 'all' && sortSelect.value === 'date',
          "Reopening Badge Case must reset filter to 'all' and sort to 'date'");
        assert(getRenderedBadgeIds().length === 5, "Reopening Badge Case must show all 5 badges again");
        closeBadgesBtn.click();
        await sleep(30);

        // (G) Partner Shop also omits redundant Sort: Type option
        helpers.openPokemonShop();
        await sleep(50);
        const shopSortSelect = document.getElementById('shop-sort-by');
        assert(shopSortSelect.querySelector('option[value="type"]') === null,
          "Partner Shop sort dropdown must not include redundant 'Sort: Type' option");

        // (H) Zero name truncation across all buyable shop cards (Charmander, Sprigatito, G. Zigzagoon, etc.)
        const allShopCards = Array.from(document.querySelectorAll('#shop-items-grid .shop-item-card'));
        const charmanderShopCard = document.querySelector('#shop-items-grid .shop-item-card[data-id="4"]');
        assert(charmanderShopCard.querySelector('.shop-item-name').textContent === 'Charmander',
          "Charmander's .shop-item-name must contain only 'Charmander' (sparkle moved to sprite corner)");
        assert(charmanderShopCard.querySelector('.shop-item-sprite-container .shop-item-sparkle') !== null,
          "Charmander's evolution sparkle must be inside .shop-item-sprite-container");
        const truncatedNames = allShopCards
          .map(c => c.querySelector('.shop-item-name'))
          .filter(el => el && el.scrollWidth > el.clientWidth + 1)
          .map(el => `${el.textContent} (${el.scrollWidth}px > ${el.clientWidth}px)`);
        assert(truncatedNames.length === 0,
          `No Pokémon name in the Partner Shop should truncate with an ellipsis, got: ${truncatedNames.join(', ')}`);

        document.getElementById('close-shop-modal-btn').click();
        await sleep(30);

        helpers.resetState();
        await sleep(50);
      }
      }

      if (__shouldRun('92')) {
      // 92. Test Case 92: Boot skeleton hides placeholder data until the real profile renders
      console.log("Running Test Case 92: Boot skeleton & retry watchdog (no Pikachu/Kepler placeholder flash)...");
      {
        // (A) Static markup ships neutral: nothing to flash even before CSS/JS.
        const rawHtml = await (await fetch('index.html?t=' + Date.now(), { cache: 'no-store' })).text();
        assert(/<body class="app-booting">/.test(rawHtml), "index.html <body> must start with class 'app-booting'");
        assert(!/id="pokemon-sprite"[^>]*25\.png/.test(rawHtml), "#pokemon-sprite must not ship a hard-coded Pikachu (25.png) src");
        assert(!/id="partner-name"[^>]*>\s*Pikachu/.test(rawHtml), "#partner-name must not ship placeholder 'Pikachu' text");
        assert(!/trainer-name-label">Kepler/.test(rawHtml), "No .trainer-name-label may ship a hard-coded child name");
        assert(!/Loading Week\.\.\./.test(rawHtml), "Week label must not ship 'Loading Week...' placeholder text");

        // (B) Startup cleared the boot state and its watchdog.
        const body = document.body;
        assert(!body.classList.contains('app-booting') && !body.classList.contains('app-boot-failed'),
          "Test-mode startup must clear the boot state");
        assert(window.__bootWatchdog === null, "Boot watchdog must be cleared once the app is ready");

        // (C) Idempotent ready; failed-state is a no-op once ready.
        window.__markAppReady();
        window.__markAppReady();
        window.__showBootFailed();
        assert(!body.classList.contains('app-boot-failed'), "__showBootFailed must be a no-op after the app is ready");

        // (D) Skeleton: partner name hidden, calm loading copy shown, retry hidden.
        const bootStatus = document.getElementById('boot-status');
        const loadingEl = bootStatus.querySelector('.boot-status-loading');
        const failedEl = bootStatus.querySelector('.boot-status-failed');
        const retryBtn = document.getElementById('boot-retry-btn');
        assert(getComputedStyle(bootStatus).display === 'none', "Boot status must be hidden when not booting");

        body.classList.add('app-booting');
        assert(getComputedStyle(document.getElementById('partner-name')).display === 'none', "Partner name must be hidden during boot");
        assert(getComputedStyle(document.getElementById('pokemon-sprite')).visibility === 'hidden', "Partner sprite must be hidden during boot");
        assert(getComputedStyle(document.querySelector('.trainer-possessive')).visibility === 'hidden', "Header child name must be hidden during boot");
        assert(getComputedStyle(bootStatus).display !== 'none', "Boot status must show during boot");
        assert(getComputedStyle(loadingEl).display !== 'none' && loadingEl.textContent.includes('Finding your partner'),
          "Boot must show calm 'Finding your partner…' copy");
        assert(getComputedStyle(retryBtn).display === 'none', "Retry button must be hidden while still loading");

        // (E) Watchdog failure state: actionable retry with a >= 42px touch target.
        window.__showBootFailed();
        assert(body.classList.contains('app-boot-failed'), "__showBootFailed must add 'app-boot-failed' while booting");
        assert(getComputedStyle(loadingEl).display === 'none', "Loading copy must hide in the failed state");
        assert(getComputedStyle(failedEl).display !== 'none', "Failed copy must show in the failed state");
        assert(getComputedStyle(retryBtn).display !== 'none' && retryBtn.getBoundingClientRect().height >= 42,
          `Retry button must be visible with a >= 42px touch target, got ${retryBtn.getBoundingClientRect().height}px`);

        // (F) Ready clears both classes; zero inline styles in boot markup (Rule 8).
        window.__markAppReady();
        assert(!body.classList.contains('app-booting') && !body.classList.contains('app-boot-failed'),
          "__markAppReady must clear both boot classes");
        assert(bootStatus.querySelectorAll('[style]').length === 0 && !bootStatus.hasAttribute('style'),
          "Boot status markup must have zero inline styles");
        assert(getComputedStyle(document.getElementById('partner-name')).display !== 'none', "Partner name must be visible after ready");
      }
      }

      if (__shouldRun('93')) {
      // 93. Test Case 93: Admin left-nav shell (docs/prd_admin_panel_redesign.md §6.3)
      console.log("Running Test Case 93: Admin left-nav shell, pane home map, scope chip & zero inline styles...");
      {
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(50);
        const live = window.__app_state__;
        const kidId = 'tc93_nova';
        helpers.setProfilesList([{ id: kidId, name: 'Nova', avatarId: '25', state: JSON.parse(JSON.stringify(live)) }]);
        helpers.setActiveProfileId(kidId);

        const SECTIONS = ['today', 'tasks', 'rewards', 'children', 'data'];
        const adminModal = document.getElementById('admin-modal');
        const panes = () => SECTIONS.map(s => document.getElementById(`admin-pane-${s}`));
        const navBtns = () => [...document.querySelectorAll('#admin-nav .admin-nav-btn')];
        const visiblePanes = () => panes().filter(p => p && !p.classList.contains('hidden'));
        const openAdmin = async () => {
          document.getElementById('admin-btn').click();
          await sleep(100);
          document.getElementById('password-input').value = helpers.ADMIN_PASSWORD;
          document.getElementById('password-submit-btn').click();
          await sleep(100);
        };

        // 1. Opens on Settings (section "today"); the other four panes are hidden; exactly one tab selected.
        await openAdmin();
        assert(!adminModal.classList.contains('hidden'), "Admin modal should open");
        assert(panes().every(p => p !== null), "All 5 admin panes should exist");
        assert(!document.getElementById('admin-pane-passcode') && !document.getElementById('admin-tab-passcode'), "Passcode was folded into Family (Q11); its pane and tab must be gone");
        assert(!document.getElementById('admin-pane-schedule') && !document.getElementById('admin-tab-schedule'), "Schedule was merged into Settings; its pane and tab must be gone");
        assert(navBtns().length === 5, `Nav should have 5 tabs, got ${navBtns().length}`);
        assert(visiblePanes().length === 1 && visiblePanes()[0].id === 'admin-pane-today', "Admin must open on the Today pane only");
        const selected = navBtns().filter(b => b.getAttribute('aria-selected') === 'true');
        assert(selected.length === 1 && selected[0].dataset.adminSection === 'today', "Exactly one tab (Today) should be aria-selected");
        assert(document.getElementById('admin-tab-today').textContent.trim() === '🗓️ Settings', "Landing tab label should be '🗓️ Settings'");
        assert(document.getElementById('admin-tab-tasks').textContent.trim() === '✅ Activities', "Tasks tab label should be '✅ Activities'");

        // 2. Every tab shows exactly its own pane.
        for (const btn of navBtns()) {
          btn.click();
          const vis = visiblePanes();
          assert(vis.length === 1 && vis[0].dataset.adminSection === btn.dataset.adminSection,
            `Clicking ${btn.dataset.adminSection} should show exactly its pane, got ${vis.map(p => p.id).join(',')}`);
          assert(navBtns().filter(b => b.getAttribute('aria-selected') === 'true').length === 1, "Exactly one tab stays selected");
          assert(btn.getAttribute('aria-selected') === 'true', `${btn.dataset.adminSection} tab should be selected after click`);
        }

        // 3. Home map: each existing control lives in its PRD §3.1 section; shell IDs sit outside every pane.
        const HOME = {
          today: ['exceptions-btn', 'admin-parent-grace-select', 'admin-lock-past-days-toggle',
                  'admin-week-start-select', 'admin-week-start-status', 'admin-timezone-select', 'admin-idle-timeout-select',
                  'admin-theme-select', 'admin-chart-style-placeholder'],
          tasks: ['admin-tasks-list', 'admin-add-task-btn', 'admin-save-tasks-btn'],
          rewards: ['admin-rewards-editor-host', 'claimed-rewards-history-list'],
          children: ['admin-profiles-list', 'admin-add-child-btn', 'admin-new-passcode-input', 'admin-new-passcode-confirm', 'admin-change-passcode-btn'],
          data: ['admin-export-btn', 'admin-import-btn', 'admin-cloud-export-btn', 'admin-cloud-import-btn',
                 'admin-diagnostics-btn', 'admin-force-update-btn', 'toggle-debug-sidebar', 'admin-wipe-btn']
        };
        for (const [section, ids] of Object.entries(HOME)) {
          for (const id of ids) {
            const el = document.getElementById(id);
            assert(el !== null, `#${id} should exist`);
            const pane = el.closest('.admin-pane');
            assert(pane && pane.dataset.adminSection === section, `#${id} should live in the ${section} pane, got ${pane ? pane.id : 'none'}`);
          }
        }
        for (const id of ['close-admin-header-btn', 'close-admin-modal-btn', 'admin-scope-chip', 'admin-nav']) {
          const el = document.getElementById(id);
          assert(el && adminModal.contains(el) && !el.closest('.admin-pane'), `Shell element #${id} must be inside the modal but outside every pane`);
        }

        // 4. Unsaved task edits survive a tab switch (no re-render).
        document.querySelector('.admin-nav-btn[data-admin-section="tasks"]').click();
        const nameInput = document.querySelector('#admin-tasks-list .task-name-input');
        assert(nameInput !== null, "Tasks pane should render at least one task row");
        nameInput.value = 'TC93 Unsaved Edit';
        document.querySelector('.admin-nav-btn[data-admin-section="rewards"]').click();
        document.querySelector('.admin-nav-btn[data-admin-section="tasks"]').click();
        assert(document.querySelector('#admin-tasks-list .task-name-input') === nameInput, "Switching tabs must not re-render the task list");
        assert(nameInput.value === 'TC93 Unsaved Edit', "Unsaved task edit must survive a tab switch");

        // 5. D6: close on Data, reopen, lands on Today again. Step 4 left an unsaved
        // edit, so the close raises the Phase 2 guard first; Discard it.
        document.querySelector('.admin-nav-btn[data-admin-section="data"]').click();
        document.getElementById('close-admin-modal-btn').click();
        await sleep(50);
        assert(!document.getElementById('confirm-modal').classList.contains('hidden'), "Closing with the step 4 edit should raise the unsaved-changes guard");
        document.getElementById('confirm-third-btn').click();
        await sleep(50);
        assert(adminModal.classList.contains('hidden'), "Discard should close Admin");
        await openAdmin();
        assert(visiblePanes().length === 1 && visiblePanes()[0].id === 'admin-pane-today', "Reopening Admin must land on Today (D6)");

        // 6. Scope chip names the active child; hides with no active profile.
        const chip = document.getElementById('admin-scope-chip');
        assert(!chip.classList.contains('hidden') && chip.textContent.includes('Nova'), `Scope chip should read "Editing: Nova", got "${chip.textContent}"`);
        assert(document.querySelector('[data-admin-child-name]').textContent.includes('Nova'), "Data pane 'This child' label should name the active child");
        helpers.setActiveProfileId(null);
        helpers.renderAdminProfilesList();
        assert(chip.classList.contains('hidden'), "Scope chip must hide when there is no active profile");
        assert(!chip.textContent.includes('undefined'), "Scope chip must never render 'undefined'");
        helpers.setActiveProfileId(kidId);
        helpers.renderAdminProfilesList();
        assert(!chip.classList.contains('hidden') && chip.textContent.includes('Nova'), "Scope chip should refresh when the profile list re-renders");

        // 7. Rule 8: zero inline styles across the admin shell, delete/reset confirms, and the rewards editor.
        const confirmModal = document.getElementById('confirm-modal');
        let inline = adminModal.querySelectorAll('[style]').length;
        assert(inline === 0, `#admin-modal must have zero inline styles, found ${inline}`);

        // Phase 3: profile-row icon buttons meet the 42px touch-target minimum.
        document.querySelector('.admin-nav-btn[data-admin-section="children"]').click();
        adminModal.querySelector('.modal-content').getAnimations().forEach(a => a.finish());
        const tapTarget = (el, label) => {
          const r = el.getBoundingClientRect();
          assert(Math.round(r.width) >= 42 && Math.round(r.height) >= 42, `${label} must be at least 42x42, got ${r.width}x${r.height}`);
        };
        tapTarget(document.querySelector(`.edit-rewards-btn[data-id="${kidId}"]`), 'Edit Rewards');
        document.querySelector('.admin-nav-btn[data-admin-section="data"]').click();
        document.getElementById('admin-danger-details').open = true;
        const delChildBtn = pickChildToDelete(kidId);
        tapTarget(delChildBtn, 'Delete child');
        tapTarget(document.getElementById('admin-delete-child-select'), 'Child picker');
        delChildBtn.click();
        await sleep(50);
        assert(confirmModal.querySelector('.schedule-hero-card.danger') !== null, "Delete confirm should use the .danger hero card");
        inline = confirmModal.querySelectorAll('.confirm-detail [style]').length;
        assert(inline === 0, `Delete confirm body must have zero inline styles, found ${inline}`);
        document.getElementById('confirm-no-btn').click();
        await sleep(30);
        document.getElementById('admin-wipe-btn').click();
        await sleep(50);
        assert(confirmModal.querySelector('.schedule-hero-card.danger') !== null, "Reset confirm should use the .danger hero card");
        assert(confirmModal.querySelectorAll('.confirm-detail [style]').length === 0, "Reset confirm body must have zero inline styles");
        document.getElementById('confirm-no-btn').click();
        await sleep(30);

        // 8. Rewards tab edits the active child's rewards inline (Phase 4; was a stacked launcher).
        const editRewardsModal = document.getElementById('edit-rewards-modal');
        const rewardsPane = document.getElementById('admin-pane-rewards');
        document.querySelector('.admin-nav-btn[data-admin-section="rewards"]').click();
        await sleep(50);
        assert(editRewardsModal.classList.contains('hidden'), "The Rewards tab must not open the stacked sheet");
        assert(rewardsPane.contains(document.getElementById('rewards-editor')), "Editor should be re-parented into the Rewards pane");
        assert(document.querySelectorAll('#rewards-editor').length === 1 && document.querySelectorAll('#weekly-rewards-list').length === 1, "Re-parenting keeps editor IDs unique");
        assert(rewardsPane.querySelector('[data-admin-scope-eyebrow="child"]').textContent.includes('Nova'), "Rewards card should name the active child");
        assert(document.querySelectorAll('#weekly-rewards-list .reward-list-item').length > 0, "Populated editor should list rewards");
        assert(rewardsPane.querySelectorAll('[style]').length === 0, "Populated inline rewards editor must have zero inline styles");
        let guard = 50;
        while (guard-- > 0 && document.querySelector('#weekly-rewards-list .delete-reward-btn')) {
          document.querySelector('#weekly-rewards-list .delete-reward-btn').click();
        }
        assert(document.querySelector('#weekly-rewards-list .no-items') !== null, "Empty editor should show the .no-items line");
        assert(rewardsPane.querySelectorAll('[style]').length === 0, "Empty inline rewards editor must have zero inline styles");
        document.getElementById('edit-rewards-cancel-btn').click();
        await sleep(30);
        assert(document.querySelectorAll('#weekly-rewards-list .reward-list-item').length > 0, "Discard should restore the saved rewards inline");

        // 9. Chart Style lives in Settings › Look & Feel, right below Chart theme (owner, 2026-10-30; was bottom of Activities).
        const settingsPane = document.getElementById('admin-pane-today');
        const placeholder = document.getElementById('admin-chart-style-placeholder');
        const themeSel = document.getElementById('admin-theme-select');
        assert(placeholder.closest('.admin-pane') === settingsPane, "Chart Style should live in the Settings pane");
        assert(placeholder.closest('.adm-card') === themeSel.closest('.adm-card'), "Chart Style shares the Look & Feel card with Chart theme");
        assert(placeholder.compareDocumentPosition(themeSel) & Node.DOCUMENT_POSITION_PRECEDING, "Chart Style sits below Chart theme");
        assert(document.querySelector('#admin-pane-tasks input[name="admin-chart-style"]') === null, "Activities no longer has a Chart Style control");

        // Clean up
        document.getElementById('close-admin-modal-btn').click();
        helpers.setProfilesList([]);
        helpers.setActiveProfileId(null);
        helpers.resetState();
        await sleep(50);
      }
      }

      if (__shouldRun('94')) {
      // 94. Test Case 94: Shop card status rail (✨ / 🔒 never crowd the ribbon or sprite; no duplicate Poké Ball)
      console.log("Running Test Case 94: Shop card status rail keeps corner icons clear of the ribbon and sprite...");
      {
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(50);
        helpers.openPokemonShop();
        await sleep(100);
        // In headless mode sleep(100) is 10ms, so if body.idle-mode is not active the
        // 300ms modalPopIn entry animation (scale 0.85 -> 1) is still in flight and scales
        // getBoundingClientRect() to 54.4px (64 * 0.85). Advance it to its settled state.
        document.querySelector('#pokemon-shop-modal .modal-content')?.getAnimations().forEach(a => a.finish());

        const overlaps = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

        // Pichu (#172) is caught by default and can evolve: ribbon + ✨, and no duplicate Poké Ball stamp.
        const card = document.querySelector('#shop-items-grid .shop-item-card[data-id="172"]');
        assert(card !== null, "Pichu (#172) card should exist in shop");
        const sparkle = card.querySelector('.shop-item-sparkle');
        const ribbon = card.querySelector('.shop-item-caught-ribbon');
        const sprite = card.querySelector('.shop-item-sprite');
        assert(sparkle && ribbon && sprite, "Pichu card must render ✨, CAUGHT ribbon and sprite");
        assert(card.querySelector('.shop-item-pokeball-badge') === null, "Caught cards must not render the duplicate Poké Ball stamp");

        // (A) Corner icons anchor to the card, not the sprite box.
        assert(sparkle.offsetParent === card, "✨ must be positioned relative to .shop-item-card");

        // (B) Rail geometry: icons sit below the top border (with bounce headroom) and above the sprite.
        const cardRect = card.getBoundingClientRect();
        const innerTop = cardRect.top + parseFloat(getComputedStyle(card).borderTopWidth);
        const spriteRect = sprite.getBoundingClientRect();
        [['✨', sparkle]].forEach(([label, el]) => {
          const r = el.getBoundingClientRect();
          assert(r.top >= innerTop + 3, `${label} needs >= 3px headroom below the card border, got ${(r.top - innerTop).toFixed(1)}px`);
          assert(r.bottom <= spriteRect.top + 1, `${label} must sit in the rail above the sprite (bottom ${r.bottom.toFixed(1)} > sprite top ${spriteRect.top.toFixed(1)})`);
          assert(!overlaps(r, ribbon.getBoundingClientRect()), `${label} must not overlap the CAUGHT ribbon`);
        });

        // (C) Compact proportions: 64px sprite, and the card stays close to square (height <= 1.25 x width).
        const container = card.querySelector('.shop-item-sprite-container');
        assert(Math.round(container.getBoundingClientRect().height) === 64, `Sprite container must be 64px tall, got ${container.getBoundingClientRect().height}px`);
        assert(cardRect.height <= cardRect.width * 1.25, `Shop card should not be stretched vertically (h ${cardRect.height.toFixed(0)} > 1.25 x w ${cardRect.width.toFixed(0)})`);

        // (D) Lock badge (if any locked card is present) uses the same rail.
        const lockBadge = document.querySelector('#shop-items-grid .shop-item-lock-badge');
        if (lockBadge) {
          const lockCard = lockBadge.closest('.shop-item-card');
          assert(lockBadge.offsetParent === lockCard, "🔒 must be positioned relative to .shop-item-card");
          const lockSparkle = lockCard.querySelector('.shop-item-sparkle');
          if (lockSparkle) assert(!overlaps(lockSparkle.getBoundingClientRect(), lockBadge.getBoundingClientRect()), "✨ and 🔒 must not overlap");
          assert(lockBadge.getBoundingClientRect().bottom <= lockCard.querySelector('.shop-item-sprite').getBoundingClientRect().top + 1,
            "🔒 must sit in the rail above the sprite");
        }

        document.getElementById('close-shop-modal-btn').click();
        await sleep(30);
        helpers.resetState();
        await sleep(50);
      }
      }

      if (__shouldRun('95')) {
      // 95. Test Case 95: Starter Pikachu (V19) — new children start with a Pikachu that never devolves to Pichu
      console.log("Running Test Case 95: Starter Pikachu with minStageId floor (V19)...");
      {
        const helpers = window.__test_helpers__;

        // (A) New profile: the V16 template runs every migration and ends as a floored Lv 1 Pikachu.
        const fresh = runMigrations(getDefaultStateTemplate());
        assert(fresh.version === window.__test_helpers__.LATEST_SCHEMA_VERSION, `New profile should migrate to the latest schema, got v${fresh.version}`);
        assert(fresh.activePartnerInstanceId === '172', `New profile active partner should be the starter '172', got '${fresh.activePartnerInstanceId}'`);
        const starter = fresh.partnersData['172'];
        assert(starter && starter.familyId === '172' && starter.stageId === '25' && starter.minStageId === '25',
          `New profile starter must be a Pikachu (stage '25', floor '25') in the Pichu family, got ${JSON.stringify(starter)}`);
        assert(starter.level === 1 && starter.xp === 0, "New profile starter Pikachu should start at Lv 1 with 0 XP");
        ['4', '1', '7', '133'].forEach(fid => {
          const p = fresh.partnersData[fid];
          assert(p && p.stageId === fid && p.level === 1 && p.minStageId === undefined, `Starter ${fid} should be unchanged at its base form`);
        });

        // (B) Wipe All Progress rebuilds from the same template.
        const wiped = StateModule.buildWipedChildState(state);
        assert(wiped.partnersData['172'].stageId === '25' && wiped.partnersData['172'].minStageId === '25', "Wiped child should restart with the starter Pikachu");

        // (C) Existing children: only the bare-key starter below Lv 5 converts; purchased Pichus never do.
        const v18Young = runMigrations({
          version: 18,
          activePartnerInstanceId: '172',
          partnerFamily: '172',
          partnersData: {
            '172': { familyId: '172', level: 3, xp: 40, stageId: '172' },
            '172_1790000000001': { familyId: '172', level: 2, xp: 10, stageId: '172' }
          }
        });
        assert(v18Young.partnersData['172'].stageId === '25' && v18Young.partnersData['172'].minStageId === '25', "Existing Lv 3 starter Pichu should convert to the floored starter Pikachu");
        assert(v18Young.partnersData['172'].level === 3 && v18Young.partnersData['172'].xp === 40, "Converted starter keeps its level and XP");
        const bought = v18Young.partnersData['172_1790000000001'];
        assert(bought.stageId === '172' && bought.minStageId === undefined, "A shop-bought Pichu must stay a Pichu with no floor");

        const v18Grown = runMigrations({
          version: 18,
          partnersData: { '172': { familyId: '172', level: 7, xp: 5, stageId: '25' } }
        });
        assert(v18Grown.partnersData['172'].stageId === '25' && v18Grown.partnersData['172'].minStageId === undefined, "A starter already at Lv 5+ is left untouched");

        // (D) Floor behaviour through the real addXp path.
        helpers.resetState();
        await sleep(50);
        assert(state.activePartnerInstanceId === '172', "Reset state should activate the starter");
        assert(document.getElementById('partner-name').textContent === 'Pikachu', `Trainer card should show Pikachu after reset, got '${document.getElementById('partner-name').textContent}'`);

        const p = state.partnersData['172'];
        p.level = 1; p.xp = 95;
        helpers.addXp(5);
        assert(p.level === 2 && p.stageId === '25', `Lv 1→2 starter must stay Pikachu (stage '${p.stageId}')`);
        helpers.addXp(-5);
        assert(p.level === 1 && p.xp === 95 && p.stageId === '25', `Lv 2→1 starter must never devolve to Pichu (stage '${p.stageId}')`);

        p.level = 9; p.xp = 95; p.stageId = '25';
        helpers.addXp(5);
        assert(p.level === 10 && p.stageId === '26', `Starter Pikachu should evolve to Raichu at Lv 10 (stage '${p.stageId}')`);
        helpers.addXp(-5);
        assert(p.level === 9 && p.stageId === '25', `Raichu dropping to Lv 9 returns to Pikachu, not Pichu (stage '${p.stageId}')`);

        // A floorless (shop-bought) Pichu still follows the normal Lv 5 thresholds.
        state.partnersData['172_1790000000009'] = { familyId: '172', level: 4, xp: 95, stageId: '172' };
        state.activePartnerInstanceId = '172_1790000000009';
        helpers.addXp(5);
        assert(state.partnersData['172_1790000000009'].stageId === '25', "Bought Pichu should evolve into Pikachu at Lv 5");
        helpers.addXp(-5);
        assert(state.partnersData['172_1790000000009'].stageId === '172', "Bought Pichu should devolve back to Pichu below Lv 5");
        state.activePartnerInstanceId = '172';
        document.querySelectorAll('.notif-modal').forEach(el => el.remove());

        // (E) Diagnostics raise a stage below its floor and drop a floor from the wrong family.
        state.partnersData['172'] = { familyId: '172', level: 2, xp: 0, stageId: '172', minStageId: '25' };
        state.partnersData['4'] = { familyId: '4', level: 1, xp: 0, stageId: '4', minStageId: '25' };
        runStateDiagnostics();
        assert(state.partnersData['172'].stageId === '25', `Diagnostics must raise a below-floor stage to the floor (stage '${state.partnersData['172'].stageId}')`);
        assert(state.partnersData['4'].minStageId === undefined && state.partnersData['4'].stageId === '4', "Diagnostics must drop a minStageId that isn't a stage of the partner's family");

        // (F) Pichu stays buyable in the Partner Shop; Pikachu does not.
        assert(!EVOLVED_POKEMON_IDS.has(172), "Pichu must remain a buyable base form");
        assert(EVOLVED_POKEMON_IDS.has(25), "Pikachu must stay unbuyable (raise a Pichu to get more)");
        helpers.openPokemonShop();
        await sleep(100);
        assert(document.querySelector('#shop-items-grid .shop-item-card[data-id="172"]') !== null, "Pichu card must still be listed in the Partner Shop");
        assert(document.querySelector('#shop-items-grid .shop-item-card[data-id="25"]') === null, "Pikachu must not be listed in the Partner Shop");
        document.getElementById('close-shop-modal-btn').click();
        await sleep(30);

        helpers.resetState();
        await sleep(50);
      }
      }

      if (__shouldRun('96')) {
      // 96. Test Case 96: Admin draft-leak hotfix (Phase 0a) — nothing unsaved reaches state or the kid chart
      console.log("Running Test Case 96: Admin draft-leak hotfix (unsaved add/remove, reward rename cancel, snapshot merge)...");
      {
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(50);
        const live = window.__app_state__;
        const kidId = 'tc96_kepler';
        live.weeklyRewardOptions = [{ value: 'Park Trip', text: 'Park Trip' }, { value: 'Movie Night', text: 'Movie Night' }];
        live.megaRewardOptions = [{ value: 'Zoo Day', text: 'Zoo Day' }];
        live.reward = 'Movie Night';
        live.megaReward = 'Zoo Day';
        helpers.setProfilesList([{ id: kidId, name: 'Kepler', avatarId: '25', state: JSON.parse(JSON.stringify(live)) }]);
        helpers.setActiveProfileId(kidId);
        helpers.renderState(true);
        await sleep(50);

        const adminModal = document.getElementById('admin-modal');
        const taskList = document.getElementById('admin-tasks-list');
        const openAdmin = async () => {
          document.getElementById('admin-btn').click();
          await sleep(100);
          document.getElementById('password-input').value = helpers.ADMIN_PASSWORD;
          document.getElementById('password-submit-btn').click();
          await sleep(100);
          document.querySelector('.admin-nav-btn[data-admin-section="tasks"]').click();
        };
        const closeAdmin = async (expectGuard = false) => {
          document.getElementById('close-admin-modal-btn').click();
          await sleep(50);
          const guardShown = !document.getElementById('confirm-modal').classList.contains('hidden');
          assert(guardShown === expectGuard, expectGuard ? "Closing with a draft should raise the unsaved-changes guard" : "Closing a clean draft must not raise the guard");
          if (guardShown) {
            document.getElementById('confirm-third-btn').click(); // Discard
            await sleep(50);
          }
        };
        const gridTaskNames = () => [...document.querySelectorAll('#grid-tbody .task-row .task-name')].map(el => el.textContent.trim());
        const dismissNotifs = () => document.querySelectorAll('.notif-modal').forEach(el => el.remove());
        const confirmYes = async () => {
          const cm = document.getElementById('confirm-modal');
          assert(cm && !cm.classList.contains('hidden'), "Remove Activity confirm should open");
          document.getElementById('confirm-yes-btn').click();
          await sleep(50);
        };

        // (a) Unsaved Add Activity + Close → state.tasks and the kid chart are unaffected.
        const tasksSnapshotA = JSON.stringify(live.tasks);
        const gridBeforeA = gridTaskNames();
        await openAdmin();
        const rowsBefore = taskList.querySelectorAll('.admin-task-item').length;
        document.getElementById('admin-add-task-btn').click();
        const draftRow = taskList.querySelector('.admin-task-item[data-new="1"]');
        assert(draftRow !== null, "Add Activity should append a data-new draft row");
        assert(taskList.querySelectorAll('.admin-task-item').length === rowsBefore + 1, "Draft row should be visible in the Activities list");
        assert(JSON.stringify(live.tasks) === tasksSnapshotA, "Add Activity must not mutate state.tasks before Save");
        await closeAdmin(true);
        assert(adminModal.classList.contains('hidden'), "Admin should close");
        assert(!taskList.querySelector('.admin-task-item[data-new="1"]'), "Close must discard the draft row");
        helpers.renderState(true);
        await sleep(50);
        assert(JSON.stringify(live.tasks) === tasksSnapshotA, "state.tasks must be unchanged after Close without saving");
        assert(!gridTaskNames().includes('New Activity'), "Unsaved 'New Activity' must never reach the kid chart");
        assert(JSON.stringify(gridTaskNames()) === JSON.stringify(gridBeforeA), "Kid chart rows (and so star math) must be unchanged");

        // (a2) Unsaved Remove Activity + Close → the task stays active.
        const victim = live.tasks.find(t => t.active !== false);
        assert(victim, "Need at least one active task");
        await openAdmin();
        const victimRow = taskList.querySelector(`.admin-task-item[data-task-id="${victim.id}"]`);
        victimRow.querySelector('.remove-task-btn').click();
        await sleep(50);
        await confirmYes();
        assert(victimRow.dataset.removed === '1' && victimRow.classList.contains('hidden'), "Remove should hide the row as a draft (data-removed)");
        assert(victim.active !== false && !victim.deletedAt, "Remove must not soft-delete in state before Save");
        await closeAdmin(true);
        assert(live.tasks.find(t => t.id === victim.id).active !== false, "Task must still be active after Close without saving");
        await openAdmin();
        const reRow = taskList.querySelector(`.admin-task-item[data-task-id="${victim.id}"]`);
        assert(reRow && !reRow.classList.contains('hidden') && reRow.dataset.removed !== '1', "Reopening Admin must show the un-removed task again");
        await closeAdmin();

        // (b) Reward inline rename + Cancel → state.reward unchanged, no orphan value.
        await openAdmin();
        document.querySelector('.admin-nav-btn[data-admin-section="rewards"]').click();
        await sleep(50);
        assert(document.getElementById('admin-pane-rewards').contains(document.getElementById('weekly-rewards-list')), "Rewards editor should open inline");
        const weeklyRows = [...document.querySelectorAll('#weekly-rewards-list .reward-list-item')];
        const selIdx = weeklyRows.findIndex(r => r.textContent.includes('Movie Night'));
        assert(selIdx >= 0, "Selected reward should be listed");
        weeklyRows[selIdx].querySelector('.edit-reward-btn').click();
        await sleep(30);
        document.querySelector('#weekly-rewards-list .reward-edit-input').value = 'Renamed In Draft';
        document.querySelector('#weekly-rewards-list .save-reward-edit-btn').click();
        await sleep(30);
        assert(live.reward === 'Movie Night', `Inline rename must not write state.reward before Save (got '${live.reward}')`);
        document.getElementById('edit-rewards-cancel-btn').click();
        await sleep(30);
        assert(live.reward === 'Movie Night', `Cancel must leave state.reward unchanged (got '${live.reward}')`);
        assert(live.weeklyRewardOptions.some(o => o.value === live.reward), "state.reward must still be one of the saved options");
        // Leave and come back: the discarded rename is gone.
        document.querySelector('.admin-nav-btn[data-admin-section="tasks"]').click();
        document.querySelector('.admin-nav-btn[data-admin-section="rewards"]').click();
        await sleep(50);
        const reopenedTexts = [...document.querySelectorAll('#weekly-rewards-list .reward-item-text')].map(el => el.textContent);
        assert(!reopenedTexts.includes('Renamed In Draft') && reopenedTexts.includes('Movie Night'), "Reopened editor must not show the cancelled rename");
        await closeAdmin();

        // (c) Add + Remove, then a Firestore snapshot lands mid-edit, then Save → merged by id, nothing dropped.
        const actives = live.tasks.filter(t => t.active !== false);
        const keepEdit = actives[0];
        const toRemove = actives[1];
        assert(keepEdit && toRemove, "Need at least two active tasks");
        await openAdmin();
        document.getElementById('admin-add-task-btn').click();
        const newRow = taskList.querySelector('.admin-task-item[data-new="1"]');
        newRow.querySelector('.task-name-input').value = 'TC96 Draft Chore';
        newRow.querySelector('.task-emoji-select').value = '🧹';
        taskList.querySelector(`.admin-task-item[data-task-id="${keepEdit.id}"] .task-name-input`).value = 'TC96 Edited Name';
        taskList.querySelector(`.admin-task-item[data-task-id="${toRemove.id}"] .remove-task-btn`).click();
        await sleep(50);
        await confirmYes();

        const snapshot = JSON.parse(JSON.stringify(live));
        snapshot.tasks.push({ id: 'tc96-remote', name: 'TC96 Remote Chore', emoji: '🎨', concept: 'x', instructions: '', active: true, createdAt: '2026-01-01', deletedAt: null });
        snapshot.tasks.push({ id: 'tc96-retired', name: 'TC96 Retired', emoji: '📚', concept: 'x', instructions: '', active: false, createdAt: '2026-01-01', deletedAt: '2026-01-05' });
        StateModule.replaceState(snapshot);
        helpers.renderState(true);
        await sleep(30);
        assert(live.tasks.some(t => t.id === 'tc96-remote'), "Snapshot should have replaced state.tasks");
        assert(taskList.querySelector('.admin-task-item[data-new="1"]') === newRow, "Snapshot must not wipe the open draft");

        dismissNotifs();
        document.getElementById('admin-save-tasks-btn').click();
        await sleep(100);
        const savedNotif = [...document.querySelectorAll('.notif-modal')].pop();
        assert(savedNotif && savedNotif.textContent.includes('Activities saved successfully'), "Save should succeed after a benign snapshot");
        dismissNotifs();
        const saved = live.tasks.find(t => t.name === 'TC96 Draft Chore');
        assert(saved && saved.active === true && saved.emoji === '🧹' && saved.id === 'tc96-draft-chore', `New draft row must be saved with a slug id (got ${JSON.stringify(saved)})`);
        assert(live.tasks.find(t => t.id === keepEdit.id).name === 'TC96 Edited Name', "Edited row must merge onto the current task by id");
        const removedNow = live.tasks.find(t => t.id === toRemove.id);
        assert(removedNow && removedNow.active === false && !!removedNow.deletedAt, "Draft-removed row must be soft-deleted on Save (history kept)");
        assert(live.tasks.some(t => t.id === 'tc96-remote' && t.active === true), "Task added by the snapshot must be preserved by the merge");
        assert(live.tasks.some(t => t.id === 'tc96-retired' && t.active === false), "Soft-deleted tasks must be preserved by the merge");
        assert(gridTaskNames().includes('TC96 Draft Chore'), "Saved draft row should appear on the chart");

        // (c2) Reactivation: a new row named like a soft-deleted task revives it instead of duplicating.
        document.getElementById('admin-add-task-btn').click();
        taskList.querySelector('.admin-task-item[data-new="1"] .task-name-input').value = 'tc96 retired';
        document.getElementById('admin-save-tasks-btn').click();
        await sleep(100);
        dismissNotifs();
        const revived = live.tasks.filter(t => (t.name || '').toLowerCase() === 'tc96 retired');
        assert(revived.length === 1 && revived[0].id === 'tc96-retired' && revived[0].active === true && revived[0].deletedAt === null,
          "Adding a soft-deleted name must reactivate the original task (no duplicate)");

        // (c3) Conflict: the snapshot deletes a task the draft still edits → error, draft kept, nothing written.
        taskList.querySelector('.admin-task-item[data-task-id="tc96-remote"] .task-name-input').value = 'TC96 Local Edit';
        document.getElementById('admin-add-task-btn').click();
        taskList.querySelector('.admin-task-item[data-new="1"] .task-name-input').value = 'TC96 Pending New';
        const snap2 = JSON.parse(JSON.stringify(live));
        snap2.tasks = snap2.tasks.filter(t => t.id !== 'tc96-remote');
        StateModule.replaceState(snap2);
        const tasksBeforeConflictSave = JSON.stringify(live.tasks);
        dismissNotifs();
        document.getElementById('admin-save-tasks-btn').click();
        await sleep(100);
        const errNotif = [...document.querySelectorAll('.notif-modal')].pop();
        assert(errNotif && errNotif.textContent.includes('changed on another device'), "Conflict must show an error notification, never a silent drop");
        assert(!errNotif.textContent.includes('Activities saved successfully'), "Conflict must not claim success");
        dismissNotifs();
        const conflictRow = taskList.querySelector('.admin-task-item[data-task-id="tc96-remote"]');
        assert(conflictRow && conflictRow.querySelector('.admin-task-conflict'), "Conflicting row must carry the inline error");
        assert(conflictRow.querySelector('.task-name-input').value === 'TC96 Local Edit', "Draft edits must be kept after a conflict");
        assert(taskList.querySelector('.admin-task-item[data-new="1"] .task-name-input').value === 'TC96 Pending New', "Pending new row must be kept after a conflict");
        assert(JSON.stringify(live.tasks) === tasksBeforeConflictSave, "A conflicting Save must write nothing");
        // Resolve by removing the conflicting row, then Save succeeds and keeps the pending new row.
        conflictRow.querySelector('.remove-task-btn').click();
        await sleep(50);
        await confirmYes();
        document.getElementById('admin-save-tasks-btn').click();
        await sleep(100);
        const okNotif = [...document.querySelectorAll('.notif-modal')].pop();
        assert(okNotif && okNotif.textContent.includes('Activities saved successfully'), "Save should succeed once the conflict is resolved");
        dismissNotifs();
        assert(live.tasks.some(t => t.name === 'TC96 Pending New' && t.active === true), "Pending new row must survive the conflict and be saved");
        assert(!live.tasks.some(t => t.id === 'tc96-remote'), "Remotely deleted task must not be resurrected");

        await closeAdmin();
        helpers.resetState();
        await sleep(50);
      }
      }

      if (__shouldRun('97')) {
      console.log("Running Test Case 97: Admin surface isolation, Escape layering & passcode restyle...");
      {
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const live = window.__app_state__;
        const kidId = 'tc97_lyra';
        helpers.setProfilesList([{ id: kidId, name: 'Lyra', avatarId: '471', state: JSON.parse(JSON.stringify(live)) }]);
        helpers.setActiveProfileId(kidId);
        helpers.setWipeDataMock(async () => {});
        helpers.setReloadMock(() => {});

        const adminModal = document.getElementById('admin-modal');
        const passwordModal = document.getElementById('password-modal');
        const passwordInput = document.getElementById('password-input');
        const passwordError = document.getElementById('password-error');
        const submitBtn = document.getElementById('password-submit-btn');
        const cancelBtn = document.getElementById('password-cancel-btn');
        const confirmModal = document.getElementById('confirm-modal');
        const rgb = el => getComputedStyle(el).backgroundColor;
        const isOpen = el => !el.classList.contains('hidden');
        // admin.js listens on document; window-dispatched Escape (TC73) never reaches it.
        const escOnDocument = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        const dismissNotifs = () => document.querySelectorAll('.notif-modal').forEach(el => el.remove());
        const assertPasscodeRestyle = (path) => {
          assert(document.getElementById('password-title').textContent === 'Parent PIN 🔑', `${path}: title should be 'Parent PIN 🔑'`);
          assert(submitBtn.textContent === 'Unlock' && submitBtn.classList.contains('adm-primary'), `${path}: primary should be the blue 'Unlock'`);
          assert(cancelBtn.textContent === 'Cancel' && cancelBtn.classList.contains('adm-tertiary') && !cancelBtn.classList.contains('greyed-out'), `${path}: Cancel should be tertiary, never .greyed-out`);
          assert(rgb(submitBtn) === 'rgb(42, 113, 208)', `${path}: Unlock should be Poké Blue, got ${rgb(submitBtn)}`);
          assert(rgb(cancelBtn) === 'rgb(255, 255, 255)', `${path}: Cancel should be white, got ${rgb(cancelBtn)}`);
          assert(cancelBtn.offsetHeight >= 44, `${path}: Cancel must be a >=44px target`);
          assert(document.activeElement === passwordInput, `${path}: passcode input must be autofocused`);
        };

        // 1. Admin-entry passcode: restyle, Rule 8 z-index, calm inline error, Enter still submits.
        document.getElementById('admin-btn').click();
        await sleep(80);
        assert(isOpen(passwordModal), "⚙️ should open the passcode prompt");
        assert(!passwordModal.hasAttribute('style'), "#password-modal must carry no inline style (Rule 8)");
        assert(getComputedStyle(passwordModal).zIndex === '170000', `#password-modal z-index must stay 170000, got ${getComputedStyle(passwordModal).zIndex}`);
        for (let i = 0; i < 20 && document.activeElement !== passwordInput; i++) await sleep(25); // focus() is deferred 50ms
        assertPasscodeRestyle('Admin entry');
        passwordInput.value = 'nope';
        submitBtn.click();
        await sleep(30);
        assert(isOpen(passwordModal) && isOpen(passwordError), "Wrong code keeps the prompt open with the inline error");
        assert(passwordInput.value === '' && document.activeElement === passwordInput, "Wrong code clears and refocuses the field");
        assert(getComputedStyle(passwordError).animationName === 'none', "Wrong-code line must not animate");
        assert(getComputedStyle(passwordError).color === 'rgb(194, 65, 12)' && getComputedStyle(passwordError).backgroundColor === 'rgb(255, 247, 237)', `Wrong-code line must be burnt-orange warning on amber tint (never red); got ${getComputedStyle(passwordError).color} on ${getComputedStyle(passwordError).backgroundColor}`);
        passwordInput.value = helpers.ADMIN_PASSWORD;
        passwordInput.dispatchEvent(new KeyboardEvent('keypress', { key: 'Enter', bubbles: true }));
        await sleep(60);
        assert(!isOpen(passwordModal) && isOpen(adminModal), "Enter must still submit the passcode and open Admin");

        // 2. Dialog semantics + the explicit button mapping (every admin button has a variant).
        assert(adminModal.getAttribute('role') === 'dialog' && adminModal.getAttribute('aria-modal') === 'true', "#admin-modal needs role=dialog + aria-modal=true");
        const VARIANTS = ['adm-primary', 'adm-secondary', 'adm-tertiary', 'adm-danger', 'adm-quiet-danger'];
        const unmapped = [...adminModal.querySelectorAll('.pixel-btn')].filter(b => !VARIANTS.some(v => b.classList.contains(v)));
        assert(unmapped.length === 0, `Every admin .pixel-btn needs an admin variant; unmapped: ${unmapped.map(b => b.id || b.className).join(', ')}`);
        assert(adminModal.querySelectorAll('.pixel-btn.info, .pixel-btn.success, .pixel-btn.warning, .pixel-btn.greyed-out').length === 0, "No legacy rainbow / greyed-out buttons inside Admin");
        const settingsPrimaries = [...document.querySelectorAll('#admin-pane-today .adm-primary')];
        assert(settingsPrimaries.length === 1 && settingsPrimaries[0].id === 'exceptions-btn', "Set Exceptions must be the sole primary on Settings");
        assert(document.querySelector('#admin-pane-today button, #admin-pane-today select, #admin-pane-today input').id === 'exceptions-btn', "Set Exceptions must stay first in the Settings tab order");
        assert(adminModal.querySelectorAll('.adm-danger').length === 0, "No solid red buttons in Admin: solid red is saved for the final confirm / hold");
        const dangerBtns = [...adminModal.querySelectorAll('#admin-danger-details .pixel-btn')];
        assert(dangerBtns.length === 3 && dangerBtns.every(b => b.classList.contains('adm-quiet-danger')), "Delete or reset data uses three outlined destructive buttons");
        const lockToggle = document.getElementById('admin-lock-past-days-toggle');
        assert(lockToggle.type === 'checkbox' && lockToggle.closest('label.switch'), "Past-day control is the same checkbox inside a .switch");
        assert(getComputedStyle(document.querySelector('#admin-pane-tasks .admin-tasks-actions')).position === 'sticky', "Activities Save bar must be sticky");
        const closeXBtn = document.getElementById('close-admin-header-btn');
        assert(closeXBtn.offsetWidth >= 44 && closeXBtn.offsetHeight >= 44, "Header ✕ must be a 44px target");

        // 3. Admin confirm is flagged; Escape on document does NOT close Admin under it (X16).
        document.querySelector('.admin-nav-btn[data-admin-section="data"]').click();
        document.getElementById('admin-wipe-btn').click();
        await sleep(30);
        assert(isOpen(confirmModal) && confirmModal.getAttribute('data-surface') === 'admin', "Admin confirm must carry data-surface=admin");
        assert(rgb(document.getElementById('confirm-yes-btn')) === 'rgb(220, 38, 38)', "Admin destructive confirm uses --adm-danger");
        assert(rgb(document.getElementById('confirm-no-btn')) === 'rgb(255, 255, 255)', "Admin confirm Cancel is tertiary white, not disabled-grey");
        escOnDocument();
        await sleep(20);
        assert(isOpen(adminModal) && isOpen(confirmModal), "Escape must not close Admin underneath an open confirm");
        confirmModal.click(); // backdrop dismiss (skips the yes/no handlers)
        await sleep(20);
        assert(!isOpen(confirmModal) && isOpen(adminModal), "Backdrop closes only the confirm");

        // 4. Escape with nothing above Admin still closes it.
        escOnDocument();
        await sleep(20);
        assert(!isOpen(adminModal), "Escape closes Admin when no higher layer is open");

        // 5. An inline reward rename owns Escape (stopPropagation): it cancels the
        //    rename and Admin stays open (Phase 4; the sheet's Esc is in TC101).
        document.getElementById('admin-btn').click();
        await sleep(60);
        passwordInput.value = helpers.ADMIN_PASSWORD;
        submitBtn.click();
        await sleep(60);
        document.querySelector('.admin-nav-btn[data-admin-section="rewards"]').click();
        await sleep(30);
        const firstEdit = document.querySelector('#weekly-rewards-list .edit-reward-btn');
        assert(firstEdit, "Active child's rewards should be listed inline");
        firstEdit.click();
        await sleep(30);
        const renameInput = document.querySelector('#weekly-rewards-list .reward-edit-input');
        assert(renameInput, "Inline rename input should open");
        renameInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        await sleep(20);
        assert(isOpen(adminModal), "Escape in an inline reward rename must not close Admin");
        assert(!document.querySelector('#weekly-rewards-list .reward-edit-input'), "Escape should cancel the rename");
        assert(document.activeElement && document.activeElement.classList.contains('edit-reward-btn'), "Focus returns to the row's Edit button after the rename closes");

        // 6. Rule 11: an admin error gets a neutral "Got it" in the admin secondary style.
        // (Passcode errors are inline since Phase 3, so an empty activity name raises it.)
        document.querySelector('.admin-nav-btn[data-admin-section="tasks"]').click();
        document.querySelector('#admin-tasks-list .task-name-input').value = '';
        dismissNotifs();
        document.getElementById('admin-save-tasks-btn').click();
        await sleep(30);
        const errNotif = [...document.querySelectorAll('.notif-modal')].pop();
        const errBtn = errNotif && errNotif.querySelector('.notif-close-btn');
        assert(errNotif && errNotif.classList.contains('adm-surface'), "Admin error notification must carry .adm-surface");
        assert(errBtn.textContent === 'Got it' && errBtn.classList.contains('adm-secondary') && !errBtn.classList.contains('greyed-out'), "Admin error CTA: 'Got it', admin secondary, never .greyed-out");
        assert(rgb(errBtn) === 'rgb(227, 237, 251)', `'Got it' must be the tonal-blue secondary, got ${rgb(errBtn)}`);
        escOnDocument();
        await sleep(20);
        assert(isOpen(adminModal), "Escape must not close Admin underneath an open notification");
        dismissNotifs();
        document.getElementById('admin-discard-tasks-btn').click();
        document.getElementById('close-admin-modal-btn').click();
        await sleep(30);

        // Deterministic week: today is the LAST column, so column 0 is always a past day (as TC82).
        const today = getLocalDate(live?.timezoneOffset);
        const todayDow = today.getDay();
        live.weekStartDay = (todayDow + 1) % 7;
        live.weekStartDate = formatLocalDate(getWeekStart(today, live.weekStartDay));
        live.activeDay = todayDow;
        live.reward = 'Blanket Fort';
        live.megaReward = 'Dessert Outing';
        live.lockPastDays = false;
        helpers.setViewingWeekStartDate(live.weekStartDate);
        helpers.renderState(true);
        await sleep(50);

        // 7. Kid "Switch Day?" right after a backdrop-dismissed admin confirm: no surface leak.
        document.querySelector('.day-header[data-day="0"]').click();
        await sleep(40);
        assert(isOpen(confirmModal), "Kid Switch Day? confirm should open");
        assert(!confirmModal.hasAttribute('data-surface'), "Kid confirm must not inherit data-surface from the admin confirm");
        const kidNo = document.getElementById('confirm-no-btn');
        assert(kidNo.classList.contains('greyed-out'), "Kid confirm keeps the .greyed-out No button (tests.js:505 contract)");
        assert(rgb(kidNo) === 'rgb(203, 213, 225)', `Kid No button must render exactly as before (#cbd5e1), got ${rgb(kidNo)}`);
        assert(rgb(document.getElementById('confirm-yes-btn')) === 'rgb(37, 99, 235)', `Kid Yes button uses theme primary blue (#2563eb), got ${rgb(document.getElementById('confirm-yes-btn'))}`);
        confirmModal.click();
        await sleep(20);
        assert(live.activeDay === todayDow, "Backdrop on the kid confirm leaves the active day unchanged");

        // 8. Kid notification (reward not chosen) keeps its default label and no admin class.
        live.reward = '';
        helpers.renderState(true);
        await sleep(30);
        dismissNotifs();
        document.querySelector('input[data-day="6"][data-task="piano"]').click();
        await sleep(40);
        const kidNotif = [...document.querySelectorAll('.notif-modal')].pop();
        assert(kidNotif && !kidNotif.classList.contains('adm-surface'), "Kid notification must not carry .adm-surface");
        const kidBtn = kidNotif.querySelector('.notif-close-btn');
        assert(kidBtn.textContent === 'Awesome!' && !kidBtn.classList.contains('adm-secondary'), "Kid notification keeps its default 'Awesome!' CTA");
        assert(rgb(kidBtn) === 'rgb(255, 203, 5)', `Kid CTA keeps Pikachu yellow, got ${rgb(kidBtn)}`);
        dismissNotifs();
        live.reward = 'Blanket Fort';
        helpers.renderState(true);
        await sleep(30);

        // 9. Kid-side grace prompt (withParentApproval) shares the same restyle; Cancel has no side effects.
        live.lockPastDays = true;
        const gridBefore = JSON.stringify(live.grid);
        document.querySelector('input[data-day="0"][data-task="piano"]').click();
        await sleep(80);
        assert(isOpen(passwordModal), "Locked past day should prompt for the parent passcode");
        assert(document.getElementById('password-prompt-desc').textContent.includes('previous days'), "Grace prompt keeps its parent-directed copy");
        assert(isOpen(passwordModal) && !isOpen(passwordError), "Grace prompt opens without a stale error");
        for (let i = 0; i < 20 && document.activeElement !== passwordInput; i++) await sleep(25); // focus() is deferred 50ms
        assertPasscodeRestyle('Grace');
        const notifCount = document.querySelectorAll('.notif-modal').length;
        cancelBtn.click();
        await sleep(30);
        assert(!isOpen(passwordModal), "Cancel closes the grace prompt");
        assert(live.activeDay === todayDow && JSON.stringify(live.grid) === gridBefore, "Cancel leaves the active day and grid untouched");
        assert(document.querySelectorAll('.notif-modal').length === notifCount && !isOpen(confirmModal), "Cancel shows no toast or confirm");

        // Clean up
        dismissNotifs();
        helpers.setProfilesList([]);
        helpers.setActiveProfileId(null);
        helpers.setWipeDataMock(null);
        helpers.setReloadMock(null);
        helpers.resetState();
        await sleep(30);
      }
      }

      if (__shouldRun('98')) {
      console.log("Running Test Case 98: Admin Phase 1 — cards, restore dialog, toast, reload guard & focus...");
      {
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const live = window.__app_state__;
        const kidId = 'tc98_nova';
        helpers.setProfilesList([{ id: kidId, name: 'Nova', avatarId: '471', state: JSON.parse(JSON.stringify(live)) }]);
        helpers.setActiveProfileId(kidId);
        helpers.setReloadMock(() => {});
        const adminModal = document.getElementById('admin-modal');
        const confirmModal = document.getElementById('confirm-modal');
        const dialog = document.getElementById('admin-restore-dialog');
        const dialogInput = document.getElementById('admin-restore-input');
        const dialogError = document.getElementById('admin-restore-error');
        const isOpen = el => !el.classList.contains('hidden');
        const escOnDocument = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        const blockingNotifs = () => document.querySelectorAll('.notif-modal:not(.toast)').length;
        const dismissNotifs = () => document.querySelectorAll('.notif-modal').forEach(el => el.remove());
        const waitFocus = async (el) => { for (let i = 0; i < 30 && document.activeElement !== el; i++) await sleep(20); };
        const openAdmin = async () => {
          document.getElementById('admin-btn').click();
          await sleep(60);
          document.getElementById('password-input').value = helpers.ADMIN_PASSWORD;
          document.getElementById('password-submit-btn').click();
          await sleep(60);
          assert(isOpen(adminModal), "Admin should open");
        };
        const originalClipboard = navigator.clipboard;
        dismissNotifs();

        // 1. Focus moves into Admin (selected tab); scope eyebrows name the child per card.
        await openAdmin();
        assert(document.activeElement === document.getElementById('admin-tab-today'), `Opening Admin must focus the selected tab, got ${document.activeElement && document.activeElement.id}`);
        const childEyebrows = [...adminModal.querySelectorAll('[data-admin-scope-eyebrow="child"]')];
        assert(childEyebrows.length >= 3 && childEyebrows.every(el => el.textContent === 'This child · Nova'), "Per-child cards carry a 'This child · Nova' eyebrow");
        const eyebrowTexts = [...adminModal.querySelectorAll('#admin-pane-data .adm-eyebrow')].map(el => el.textContent);
        assert(eyebrowTexts.includes('Whole family') && eyebrowTexts.includes('This device'), `Data cards label their scope; got ${eyebrowTexts.join(' | ')}`);
        assert(document.querySelectorAll('#admin-pane-data .adm-card').length === 3 && document.getElementById('admin-wipe-btn').closest('#admin-danger-details .adm-danger-row'), "Data has 3 cards; Reset is a row inside Delete or reset data");
        assert(document.getElementById('admin-force-update-btn').textContent.includes('Reload latest version'), "Force App Update is relabelled 'Reload latest version'");
        assert(document.getElementById('toggle-debug-sidebar').closest('details.adm-advanced'), "Debug sidebar lives under Advanced");
        assert([...document.querySelectorAll('#admin-pane-data .admin-option-hint')].some(el => el.textContent.includes('Includes the Parent PIN')), "Family backup warns that it includes the PIN");

        // 2. Auto-saving Settings confirm inline ("Saved ✓"), not with a blocking modal.
        const idleSelect = document.getElementById('admin-idle-timeout-select');
        const before = blockingNotifs();
        idleSelect.value = '15';
        idleSelect.dispatchEvent(new Event('change'));
        await sleep(20);
        const idleStatus = idleSelect.closest('.adm-card').querySelector('[data-admin-saved-status]');
        assert(idleStatus.textContent === 'Saved ✓' && idleStatus.classList.contains('is-visible') && idleStatus.getAttribute('aria-live') === 'polite', "Changing a setting flashes an aria-live 'Saved ✓'");
        const tzSelect = document.getElementById('admin-timezone-select');
        tzSelect.value = 'America/Chicago';
        tzSelect.dispatchEvent(new Event('change'));
        await sleep(20);
        assert(blockingNotifs() === before, "Timezone / settings changes no longer open a blocking notification");
        assert(live.idleTimeout === 15 && live.timezoneOffset === 'America/Chicago', "Settings still save immediately");
        tzSelect.value = 'default';
        tzSelect.dispatchEvent(new Event('change'));
        await sleep(20);

        // 3. Restore dialog (no mock): inline validation, Esc and backdrop cancel, then one danger confirm.
        document.querySelector('.admin-nav-btn[data-admin-section="data"]').click();
        const importBtn = document.getElementById('admin-import-btn');
        importBtn.focus();
        importBtn.click();
        await sleep(20);
        assert(isOpen(dialog) && dialog.getAttribute('role') === 'dialog', "Restore from code… opens the in-app dialog (no window.prompt)");
        await waitFocus(dialogInput);
        assert(document.activeElement === dialogInput, "Restore dialog focuses the code field");
        dialogInput.value = 'not-a-backup';
        document.getElementById('admin-restore-submit-btn').click();
        await sleep(20);
        assert(isOpen(dialog) && isOpen(dialogError) && dialogError.textContent.length > 0, "Invalid code shows an inline error and keeps the dialog open");
        assert(blockingNotifs() === before, "Inline validation raises no notification");
        escOnDocument();
        await sleep(20);
        assert(!isOpen(dialog) && isOpen(adminModal), "Escape closes only the restore dialog");
        assert(document.activeElement === importBtn, "Focus returns to the Restore button");
        importBtn.click();
        await sleep(20);
        assert(dialogInput.value === '' && !isOpen(dialogError), "Dialog reopens clean");
        dialog.click();
        await sleep(20);
        assert(!isOpen(dialog) && isOpen(adminModal), "Backdrop closes only the restore dialog");
        const gridBefore = JSON.stringify(live.grid);
        importBtn.click();
        await sleep(20);
        dialogInput.value = JSON.stringify({ version: 10, partnersData: {}, grid: { tc98: true } });
        document.getElementById('admin-restore-submit-btn').click();
        await sleep(20);
        assert(!isOpen(dialog), "A valid code closes the dialog");
        assert(isOpen(confirmModal) && confirmModal.getAttribute('data-surface') === 'admin', "Then exactly one admin confirm (the single danger step)");
        assert(document.getElementById('confirm-yes-btn').textContent === 'Restore', "Confirm CTA reads 'Restore'");
        assert(document.activeElement === document.getElementById('confirm-no-btn'), "Admin confirm focuses the least destructive button");
        document.getElementById('confirm-no-btn').click();
        await sleep(20);
        assert(JSON.stringify(live.grid) === gridBefore && isOpen(adminModal), "Cancelling the confirm restores nothing");

        // 4. Clipboard failure → read-only copy dialog; success → toast (non-blocking, no backdrop).
        Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('denied')) }, configurable: true });
        document.getElementById('admin-export-btn').click();
        await sleep(30);
        assert(isOpen(dialog) && dialog.dataset.mode === 'copy' && dialogInput.readOnly && dialogInput.value.length > 20, "Copy failure shows the code read-only in the dialog");
        assert(!isOpen(document.getElementById('admin-restore-cancel-btn')) && document.getElementById('admin-restore-submit-btn').textContent === 'Done', "Copy mode offers just 'Done'");
        document.getElementById('admin-restore-submit-btn').click();
        await sleep(20);
        assert(!isOpen(dialog), "Done closes the copy dialog");
        Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.resolve() }, configurable: true });
        document.getElementById('admin-export-btn').click();
        await sleep(30);
        document.getElementById('admin-export-btn').click();
        await sleep(30);
        const toasts = document.querySelectorAll('.notif-modal.toast');
        assert(toasts.length === 1, `A new toast replaces the previous one (got ${toasts.length})`);
        const toast = toasts[0];
        assert(toast.getAttribute('role') === 'status' && toast.querySelector('h2') && toast.querySelector('.notif-body-text') && toast.querySelector('.notif-close-btn'), "Toast keeps the notification DOM contract with role=status");
        assert(getComputedStyle(toast).backgroundColor === 'rgba(0, 0, 0, 0)', "Toast has no backdrop");
        assert(blockingNotifs() === before, "Routine success is a toast, not a blocking modal");
        escOnDocument();
        await sleep(20);
        assert(!isOpen(adminModal), "A toast never blocks Escape from closing Admin");
        assert(document.activeElement === document.getElementById('admin-btn'), "Closing Admin returns focus to ⚙️");
        dismissNotifs();

        // 5. Reload latest version: offline guard + confirm copy.
        await openAdmin();
        const reloadBtn = document.getElementById('admin-force-update-btn');
        Object.defineProperty(navigator, 'onLine', { get: () => false, configurable: true });
        window.dispatchEvent(new Event('offline'));
        assert(reloadBtn.disabled && document.getElementById('admin-force-update-hint').textContent.includes("You're offline"), "Offline disables Reload with a 'You're offline' hint");
        delete navigator.onLine;
        window.dispatchEvent(new Event('online'));
        assert(!reloadBtn.disabled && navigator.onLine === true, "Back online re-enables Reload");
        reloadBtn.click();
        await sleep(20);
        assert(isOpen(confirmModal) && document.getElementById('confirm-title').textContent.includes('Reload the latest version'), "Reload asks for confirmation first");
        assert(document.getElementById('confirm-message').textContent.includes('Needs internet'), "Reload confirm says it needs internet");
        document.getElementById('confirm-no-btn').click();
        await sleep(20);

        // 6. Focus trap: Tab from the last control wraps to the first; Activities Save is a toast.
        const focusables = [...adminModal.querySelectorAll('button, [href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])')]
          .filter(el => !el.disabled && el.getClientRects().length > 0);
        focusables[focusables.length - 1].focus();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
        assert(document.activeElement === focusables[0], `Tab wraps to the first control in Admin, got ${document.activeElement && document.activeElement.id}`);
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
        assert(document.activeElement === focusables[focusables.length - 1], "Shift+Tab wraps back to the last control");
        document.getElementById('admin-save-tasks-btn').click();
        await sleep(30);
        const saveToast = [...document.querySelectorAll('.notif-modal')].pop();
        assert(saveToast && saveToast.classList.contains('toast') && saveToast.querySelector('h2').textContent.includes('Activities Saved'), "Activities Saved is a toast");

        // Clean up
        Object.defineProperty(navigator, 'clipboard', { value: originalClipboard, configurable: true });
        document.getElementById('close-admin-modal-btn').click();
        await sleep(20);
        dismissNotifs();
        helpers.setProfilesList([]);
        helpers.setActiveProfileId(null);
        helpers.setReloadMock(null);
        helpers.resetState();
        await sleep(30);
      }
      }

      if (__shouldRun('99')) {
      console.log("Running Test Case 99: Admin Phase 2 — nightly path, unsaved guard, save bar, dirty dot, reorder & Android back...");
      {
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const live = window.__app_state__;
        const kidId = 'tc99_nova';
        // A retired task sits between active ones: reorder must never move it.
        live.tasks.splice(1, 0, { id: 'tc99-retired', name: 'TC99 Retired', emoji: '📚', concept: 'x', instructions: '', active: false, createdAt: '2026-01-01', deletedAt: '2026-01-05' });
        assert(live.tasks.filter(t => t.active !== false).length >= 3, "TC99 needs at least three active tasks");
        helpers.setProfilesList([{ id: kidId, name: 'Nova', avatarId: '471', state: JSON.parse(JSON.stringify(live)) }]);
        helpers.setActiveProfileId(kidId);
        helpers.setReloadMock(() => {});
        helpers.renderState(true);
        await sleep(30);

        const adminModal = document.getElementById('admin-modal');
        const confirmModal = document.getElementById('confirm-modal');
        const savebar = document.getElementById('admin-activities-savebar');
        const dirtyStatus = document.getElementById('admin-activities-dirty-status');
        const tasksTab = document.getElementById('admin-tab-tasks');
        const taskList = document.getElementById('admin-tasks-list');
        const thirdBtn = document.getElementById('confirm-third-btn');
        const banner = document.getElementById('exceptions-banner');
        const layout = document.querySelector('.layout-container');
        const isOpen = el => !el.classList.contains('hidden');
        const escOnDocument = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        const dismissNotifs = () => document.querySelectorAll('.notif-modal').forEach(el => el.remove());
        const guardOpen = () => isOpen(confirmModal) && document.getElementById('confirm-title').textContent.includes('Unsaved');
        const rows = () => [...taskList.querySelectorAll('.admin-task-item:not([data-removed="1"])')];
        const firstName = () => rows()[0].querySelector('.task-name-input');
        const typeInto = (input, value) => { input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })); };
        const gridTaskNames = () => [...document.querySelectorAll('#grid-tbody .task-row .task-name')].map(el => el.textContent.trim());
        const openAdmin = async (section) => {
          document.getElementById('admin-btn').click();
          await sleep(60);
          document.getElementById('password-input').value = helpers.ADMIN_PASSWORD;
          document.getElementById('password-submit-btn').click();
          await sleep(60);
          assert(isOpen(adminModal), "Admin should open");
          if (section) document.querySelector(`.admin-nav-btn[data-admin-section="${section}"]`).click();
        };
        dismissNotifs();

        // 1. Nightly-path proof (§11.6 #1): visit Activities without editing → Set Exceptions → no guard, dock shows.
        await openAdmin('tasks');
        assert(history.state && typeof history.state.kpcAdmin === 'string', "Open Admin should own one history entry (Android back)");
        assert(!isOpen(savebar) && !tasksTab.hasAttribute('data-dirty'), "A clean draft shows no save bar and no dirty dot");
        document.querySelector('.admin-nav-btn[data-admin-section="today"]').click();
        document.getElementById('exceptions-btn').click();
        await sleep(30);
        assert(!isOpen(confirmModal), "The clean Set Exceptions path must never raise the guard");
        assert(!isOpen(adminModal) && isOpen(banner) && layout.classList.contains('exception-mode'), "Set Exceptions closes Admin and shows the dock");
        document.getElementById('exceptions-done-btn').click();
        await sleep(30);

        // 2. Dirty = differs from state (not "touched"): bar, count, dot; typing back is clean; Discard resets.
        await openAdmin('tasks');
        const original = firstName().value;
        typeInto(firstName(), 'TC99 Edit');
        assert(isOpen(savebar) && tasksTab.dataset.dirty === 'true', "An edit shows the save bar and marks the tab dirty");
        assert(dirtyStatus.textContent.includes('1 unsaved change') && dirtyStatus.getAttribute('aria-live') === 'polite', `Status should read '● 1 unsaved change', got '${dirtyStatus.textContent}'`);
        assert(getComputedStyle(tasksTab, '::after').content !== 'none', "Dirty tab shows the CSS dot");
        assert(tasksTab.textContent.trim() === '✅ Activities', "The tab label text never changes");
        assert(!savebar.contains(document.activeElement), "The save bar must never steal focus");
        assert(getComputedStyle(savebar).position === 'sticky', "Save bar is sticky");
        typeInto(firstName(), original);
        assert(!isOpen(savebar) && !tasksTab.hasAttribute('data-dirty'), "Typing the saved value back makes the draft clean");
        typeInto(firstName(), 'TC99 Edit');
        document.getElementById('admin-discard-tasks-btn').click();
        assert(firstName().value === original && !isOpen(savebar), "Discard rebuilds the draft from state");

        // 3. Guard on every close path (§11.6 #2). No input event here: the guard reads the DOM itself.
        firstName().value = 'TC99 Guarded';
        document.getElementById('exceptions-btn').click();
        await sleep(30);
        assert(guardOpen(), "Dirty Set Exceptions should raise the unsaved-changes guard");
        assert(document.getElementById('confirm-yes-btn').textContent === 'Save & close' &&
          document.getElementById('confirm-no-btn').textContent === 'Keep editing' &&
          thirdBtn.textContent === 'Discard' && isOpen(thirdBtn), "Guard offers Save & close / Keep editing / Discard");
        assert(confirmModal.getAttribute('data-surface') === 'admin', "Guard is an admin-surface confirm");
        assert(document.activeElement === document.getElementById('confirm-no-btn'), "Keep editing has default focus");
        assert(!layout.classList.contains('exception-mode'), "Exception Mode must wait for the guard");
        escOnDocument();
        await sleep(20);
        assert(!isOpen(confirmModal) && isOpen(adminModal) && firstName().value === 'TC99 Guarded', "Esc on the guard = Keep editing");
        document.getElementById('close-admin-header-btn').click();
        await sleep(20);
        assert(guardOpen(), "Header ✕ with a draft raises the guard");
        confirmModal.click();
        await sleep(20);
        assert(!isOpen(confirmModal) && isOpen(adminModal) && firstName().value === 'TC99 Guarded', "Guard backdrop = Keep editing");
        adminModal.click();
        await sleep(20);
        assert(guardOpen(), "Admin backdrop with a draft raises the guard");
        document.getElementById('confirm-no-btn').click();
        await sleep(20);
        assert(isOpen(adminModal) && firstName().value === 'TC99 Guarded', "Keep editing keeps the draft");
        const namesBefore = JSON.stringify(live.tasks.map(t => t.name));
        document.getElementById('exceptions-btn').click();
        await sleep(30);
        thirdBtn.click();
        await sleep(30);
        assert(!isOpen(adminModal) && layout.classList.contains('exception-mode'), "Discard on the Set Exceptions guard closes Admin and starts Exception Mode");
        assert(JSON.stringify(live.tasks.map(t => t.name)) === namesBefore, "Discard writes nothing");
        document.getElementById('exceptions-done-btn').click();
        await sleep(30);

        // 4. Save & close succeeds via Esc; a failing save keeps Admin open with the draft.
        await openAdmin('tasks');
        firstName().value = 'TC99 Saved';
        escOnDocument();
        await sleep(20);
        assert(guardOpen(), "Esc on Admin with a draft raises the guard");
        document.getElementById('confirm-yes-btn').click();
        await sleep(60);
        assert(!isOpen(adminModal), "Save & close closes Admin");
        assert(live.tasks.find(t => t.active !== false).name === 'TC99 Saved', "Save & close writes the draft");
        assert(gridTaskNames().includes('TC99 Saved'), "Saved name reaches the chart");
        dismissNotifs();
        await openAdmin('tasks');
        firstName().value = '';
        document.getElementById('close-admin-modal-btn').click();
        await sleep(20);
        assert(guardOpen(), "Footer Close with a draft raises the guard");
        document.getElementById('confirm-yes-btn').click();
        await sleep(60);
        const failNotice = [...document.querySelectorAll('.notif-modal:not(.toast)')].pop();
        assert(failNotice && failNotice.textContent.includes('Activity name cannot be empty'), "A failed Save & close shows the error");
        assert(isOpen(adminModal) && firstName().value === '', "A failed Save & close keeps Admin open with the draft");
        dismissNotifs();
        typeInto(firstName(), 'TC99 Saved');
        assert(!isOpen(savebar), "Restoring the saved value leaves nothing to save");

        // 5. The third button never leaks into other confirms.
        document.querySelector('.admin-nav-btn[data-admin-section="data"]').click();
        document.getElementById('admin-wipe-btn').click();
        await sleep(20);
        assert(isOpen(confirmModal) && !isOpen(thirdBtn), "Non-guard confirms keep the third button hidden");
        document.getElementById('confirm-no-btn').click();
        await sleep(20);

        // 6. ▲▼ reorder (§11.6 #8): active rows only; retired slot kept; order reaches the chart.
        document.querySelector('.admin-nav-btn[data-admin-section="tasks"]').click();
        const idsBefore = rows().map(r => r.dataset.taskId);
        assert(rows()[0].querySelector('.move-task-btn[data-dir="up"]').disabled, "First row's ▲ is disabled");
        assert(rows()[rows().length - 1].querySelector('.move-task-btn[data-dir="down"]').disabled, "Last row's ▼ is disabled");
        assert(!rows().some(r => r.dataset.taskId === 'tc99-retired'), "Retired tasks are not listed for reordering");
        const mover = rows()[rows().length - 1];
        const moverUp = mover.querySelector('.move-task-btn[data-dir="up"]');
        moverUp.click();
        moverUp.click();
        const expected = [...idsBefore];
        const movedId = expected.pop();
        expected.splice(expected.length - 2, 0, movedId);
        assert(JSON.stringify(rows().map(r => r.dataset.taskId)) === JSON.stringify(expected), `▲ twice should move the last row up two places: ${idsBefore.join(',')} → got ${rows().map(r => r.dataset.taskId).join(',')}`);
        assert(document.activeElement === moverUp, "Focus stays on the moved row's ▲");
        assert(dirtyStatus.textContent.includes('1 unsaved change'), `A reorder counts as one change, got '${dirtyStatus.textContent}'`);
        const retiredIdx = live.tasks.findIndex(t => t.id === 'tc99-retired');
        const inactiveSlots = JSON.stringify(live.tasks.map((t, i) => t.active === false ? `${i}:${t.id}` : null).filter(Boolean));
        const idSetBefore = JSON.stringify(live.tasks.map(t => t.id).sort());
        document.getElementById('admin-save-tasks-btn').click();
        await sleep(60);
        dismissNotifs();
        assert(JSON.stringify(live.tasks.filter(t => t.active !== false).map(t => t.id)) === JSON.stringify(expected), "Saved active order follows the draft");
        assert(live.tasks.findIndex(t => t.id === 'tc99-retired') === retiredIdx, "The retired task keeps its slot");
        assert(JSON.stringify(live.tasks.map((t, i) => t.active === false ? `${i}:${t.id}` : null).filter(Boolean)) === inactiveSlots, "Every inactive task keeps its index");
        assert(JSON.stringify(live.tasks.map(t => t.id).sort()) === idSetBefore, "Reorder adds or drops no task (row set unchanged)");
        const expectedNames = expected.map(id => live.tasks.find(t => t.id === id).name);
        const grid = gridTaskNames().filter(n => expectedNames.includes(n));
        assert(JSON.stringify(grid) === JSON.stringify(expectedNames), `Chart rows follow the saved order, got ${grid.join(',')}`);
        assert(!isOpen(savebar), "Saving clears the save bar");

        // 7. Android back (§11.6 #7): Back with a draft raises the guard; Back when clean closes Admin.
        typeInto(firstName(), 'TC99 Back');
        window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
        await sleep(20);
        assert(guardOpen() && isOpen(adminModal), "Back with a draft raises the guard and keeps Admin open");
        document.getElementById('confirm-no-btn').click();
        await sleep(20);
        document.getElementById('admin-discard-tasks-btn').click();
        window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
        await sleep(20);
        assert(!isOpen(adminModal) && !isOpen(confirmModal), "Back with a clean draft closes Admin");

        // Clean up
        dismissNotifs();
        helpers.setProfilesList([]);
        helpers.setActiveProfileId(null);
        helpers.setReloadMock(null);
        helpers.resetState();
        await sleep(30);
      }
      }

      if (__shouldRun('100')) {
      console.log("Running Test Case 100: Admin Phase 3 — 5 tabs, Family passcode, add child without switching, roving focus...");
      {
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const live = window.__app_state__;
        const kidA = 'tc100_kepler';
        const kidB = 'tc100_lyra';
        helpers.setProfilesList([
          { id: kidA, name: 'Kepler', avatarId: '25', state: JSON.parse(JSON.stringify(live)) },
          { id: kidB, name: 'Lyra', avatarId: '133', state: JSON.parse(JSON.stringify(live)) }
        ]);
        helpers.setActiveProfileId(kidA);
        const adminModal = document.getElementById('admin-modal');
        const passwordModal = document.getElementById('password-modal');
        const addProfileModal = document.getElementById('add-profile-modal');
        const isOpen = el => !el.classList.contains('hidden');
        const escOnDocument = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        const dismissNotifs = () => document.querySelectorAll('.notif-modal').forEach(el => el.remove());
        const navBtns = () => [...document.querySelectorAll('#admin-nav .admin-nav-btn')];
        const selectedSection = () => navBtns().find(b => b.getAttribute('aria-selected') === 'true').dataset.adminSection;
        const keyOn = (el, key) => el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        const openAdmin = async () => {
          document.getElementById('admin-btn').click();
          await sleep(60);
          document.getElementById('password-input').value = helpers.ADMIN_PASSWORD;
          document.getElementById('password-submit-btn').click();
          await sleep(60);
          assert(isOpen(adminModal), "Admin should open");
        };
        dismissNotifs();
        await openAdmin();

        // 1. IA: five tabs in two groups; Family carries the passcode findability cues (§11.6 #4).
        assert(JSON.stringify(navBtns().map(b => b.dataset.adminSection)) === JSON.stringify(['today', 'tasks', 'rewards', 'children', 'data']), "Tabs: Settings · Activities · Rewards | Family · Data");
        const familyTab = document.getElementById('admin-tab-children');
        assert(familyTab.querySelector('.admin-nav-label').textContent.trim() === '👥 Family', "Family tab label");
        assert(familyTab.title === 'Children, Parent PIN & sign-in', "Family tab title names the PIN and sign-in");
        assert(familyTab.querySelector('.admin-nav-sub').textContent.includes('PIN'), "Rail sub-label mentions PIN");
        const passcodeCard = document.getElementById('admin-passcode-card');
        assert(passcodeCard.closest('.admin-pane').id === 'admin-pane-children', "Passcode card lives in Family");
        assert(passcodeCard.querySelector('h4').textContent.trim() === 'Parent PIN 🔑', "Card heading 'Parent PIN 🔑'");

        // 2. Roving focus: one tab stop; arrows / Home / End move and activate.
        assert(navBtns().filter(b => b.tabIndex === 0).length === 1 && document.getElementById('admin-tab-today').tabIndex === 0, "Only the selected tab is in the Tab order");
        const todayTab = document.getElementById('admin-tab-today');
        todayTab.focus();
        keyOn(todayTab, 'ArrowRight');
        assert(selectedSection() === 'tasks' && document.activeElement === document.getElementById('admin-tab-tasks'), "ArrowRight selects and focuses the next tab");
        assert(document.getElementById('admin-tab-tasks').tabIndex === 0 && todayTab.tabIndex === -1, "tabindex follows the selection");
        keyOn(document.activeElement, 'ArrowDown');
        assert(selectedSection() === 'rewards', "ArrowDown also moves (vertical rail)");
        keyOn(document.activeElement, 'End');
        assert(selectedSection() === 'data', "End jumps to the last tab");
        keyOn(document.activeElement, 'ArrowRight');
        assert(selectedSection() === 'today', "ArrowRight wraps to the first tab");
        keyOn(document.activeElement, 'ArrowLeft');
        assert(selectedSection() === 'data', "ArrowLeft wraps to the last tab");
        keyOn(document.activeElement, 'Home');
        assert(selectedSection() === 'today' && document.activeElement === todayTab, "Home jumps to the first tab");

        // 3. Passcode: explicit submit, inline errors (no blocking modal), toast on success.
        familyTab.click();
        const pcInput = document.getElementById('admin-new-passcode-input');
        const pcConfirm = document.getElementById('admin-new-passcode-confirm');
        const pcError = document.getElementById('admin-passcode-error');
        const pcBtn = document.getElementById('admin-change-passcode-btn');
        const blocking = () => document.querySelectorAll('.notif-modal:not(.toast)').length;
        pcInput.value = ''; pcConfirm.value = '';
        pcBtn.click();
        assert(isOpen(pcError) && pcError.textContent.length > 0 && blocking() === 0, "Empty passcode shows an inline error, not a modal");
        pcInput.value = 'abc'; pcConfirm.value = 'abc';
        pcBtn.click();
        assert(isOpen(pcError) && pcError.textContent.includes('4'), "Short passcode explains the 4-digit minimum inline");
        pcInput.value = 'wxyz'; pcConfirm.value = 'wxyz';
        pcBtn.click();
        assert(isOpen(pcError) && pcError.textContent.includes('digits') && helpers.getParentPasscode() !== 'wxyz', "Letters are rejected: the PIN is 4–6 digits");
        pcInput.value = '5678'; pcConfirm.value = '5679';
        pcBtn.click();
        assert(isOpen(pcError) && pcError.textContent.includes("match") && document.activeElement === pcConfirm, "Mismatch errors inline and focuses the confirm field");
        assert(helpers.getParentPasscode() !== '5678', "A failed update writes nothing");
        const pinSaves = [];
        helpers.setSaveAdminPasswordMock((...args) => { pinSaves.push(args); return Promise.resolve(); });
        pcConfirm.value = '5678';
        pcConfirm.dispatchEvent(new Event('input', { bubbles: true }));
        assert(!isOpen(pcError), "Typing clears the inline error");
        pcBtn.click();
        await sleep(60);
        assert(helpers.getParentPasscode() === '5678' && pcInput.value === '' && pcConfirm.value === '', "Matching PINs update the family PIN and clear the fields");
        assert(!('adminPassword' in live), "§7 Phases 2–3: children carry no PIN copy");
        assert(pinSaves.length === 1 && pinSaves[0].length === 1 && pinSaves[0][0] === '5678', `The cloud save gets only the PIN, no profiles list (got ${JSON.stringify(pinSaves)})`);
        const pinUpdate = helpers.buildFamilyPasscodeUpdate('5678');
        assert(JSON.stringify(Object.keys(pinUpdate).sort()) === JSON.stringify(['adminPassword', 'updatedAt']) && pinUpdate.adminPassword === '5678',
          `The Firestore update writes only the doc-level field (keys: ${Object.keys(pinUpdate).join(', ')})`);
        helpers.setSaveAdminPasswordMock(null);
        const pcToast = [...document.querySelectorAll('.notif-modal')].pop();
        assert(pcToast && pcToast.classList.contains('toast') && pcToast.textContent.includes('PIN Updated'), "Success is a toast");
        dismissNotifs();
        helpers.setFamilyPasscode(null);
        helpers.saveState();

        // 4. + Add child: no second passcode, sheet above Admin, no profile switch, toast (Q9).
        const addChildBtn = document.getElementById('admin-add-child-btn');
        addChildBtn.click();
        await sleep(80);
        assert(isOpen(addProfileModal) && !isOpen(passwordModal), "+ Add child opens the sheet without re-prompting the passcode");
        assert(isOpen(adminModal), "Admin stays open under the add-child sheet");
        escOnDocument();
        await sleep(20);
        assert(isOpen(adminModal), "Escape must not close Admin under the add-child sheet");
        document.getElementById('add-profile-cancel-btn').click();
        await sleep(20);
        assert(!isOpen(addProfileModal) && isOpen(adminModal) && document.activeElement === addChildBtn, "Cancel returns to Family with focus on + Add child");
        addChildBtn.click();
        await sleep(80);
        document.getElementById('new-profile-name').value = 'Alden';
        document.getElementById('add-profile-submit-btn').click();
        await sleep(120);
        assert(!isOpen(addProfileModal) && isOpen(adminModal), "Create closes the sheet and keeps Admin open");
        assert(helpers.getActiveProfileId() === kidA, `The active child must not change (got ${helpers.getActiveProfileId()})`);
        assert(document.getElementById('admin-scope-chip').textContent.includes('Kepler'), "Scope chip still names the active child");
        assert([...document.querySelectorAll('#admin-profiles-list .admin-profile-name')].some(el => el.textContent === 'Alden'), "New child appears in the Family list");
        const addToast = [...document.querySelectorAll('.notif-modal')].pop();
        assert(addToast && addToast.classList.contains('toast') && addToast.textContent.includes('Alden added. Switch from the profile picker.'), "Create shows the Q9 toast");

        // Clean up
        dismissNotifs();
        document.getElementById('close-admin-modal-btn').click();
        await sleep(30);
        helpers.setProfilesList([]);
        helpers.setActiveProfileId(null);
        helpers.resetState();
        await sleep(30);
      }
      }

      if (__shouldRun('101')) {
      console.log("Running Test Case 101: Admin Phase 4 — inline rewards editor (active child) + sheet for another child...");
      {
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const live = window.__app_state__;
        const keplerId = 'tc101_kepler';
        const lyraId = 'tc101_lyra';
        live.weeklyRewardOptions = [{ value: 'Park Trip', text: 'Park Trip' }, { value: 'Movie Night', text: 'Movie Night' }];
        live.megaRewardOptions = [{ value: 'Zoo Day', text: 'Zoo Day' }];
        live.reward = 'Movie Night';
        live.megaReward = 'Zoo Day';
        helpers.saveState();
        helpers.setProfilesList([
          { id: keplerId, name: 'Kepler', avatarId: '25', state: JSON.parse(JSON.stringify(live)) },
          { id: lyraId, name: 'Lyra', avatarId: '471', state: { weeklyRewardOptions: [{ value: 'Lyra Treat', text: 'Lyra Treat' }], megaRewardOptions: [{ value: 'Lyra Mega', text: 'Lyra Mega' }] } }
        ]);
        helpers.setActiveProfileId(keplerId);
        const saveCalls = [];
        let failNext = false;
        helpers.setSaveProfileRewardsMock((id, weekly, mega) => {
          saveCalls.push({ id, weekly, mega });
          if (failNext) {
            failNext = false;
            return Promise.reject(new Error('offline'));
          }
          const p = helpers.getProfilesList().find(x => x.id === id);
          if (p) {
            p.state.weeklyRewardOptions = weekly;
            p.state.megaRewardOptions = mega;
          }
          return Promise.resolve();
        });

        const adminModal = document.getElementById('admin-modal');
        const sheet = document.getElementById('edit-rewards-modal');
        const editor = document.getElementById('rewards-editor');
        const pane = document.getElementById('admin-pane-rewards');
        const tab = document.getElementById('admin-tab-rewards');
        const bar = document.getElementById('rewards-editor-actions');
        const saveBtn = document.getElementById('edit-rewards-save-btn');
        const cancelBtn = document.getElementById('edit-rewards-cancel-btn');
        const errorEl = document.getElementById('rewards-editor-error');
        const confirmModal = document.getElementById('confirm-modal');
        const addInput = document.getElementById('new-weekly-reward-input');
        const isOpen = el => !el.classList.contains('hidden');
        const escOnDocument = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        const dismissNotifs = () => document.querySelectorAll('.notif-modal').forEach(el => el.remove());
        const weeklyTexts = () => [...document.querySelectorAll('#weekly-rewards-list .reward-item-text')].map(el => el.textContent);
        const rowBtn = id => document.querySelector(`.edit-rewards-btn[data-id="${id}"]`);
        const openAdmin = async () => {
          document.getElementById('admin-btn').click();
          await sleep(60);
          document.getElementById('password-input').value = helpers.ADMIN_PASSWORD;
          document.getElementById('password-submit-btn').click();
          await sleep(60);
          assert(isOpen(adminModal), "Admin should open");
        };
        dismissNotifs();
        await openAdmin();

        // 1. The Rewards tab IS the editor for the active child (no launcher, no sheet).
        assert(!document.getElementById('admin-customize-rewards-btn'), "The Customize Rewards launcher is retired");
        tab.click();
        await sleep(30);
        assert(pane.contains(editor) && !isOpen(sheet), "Rewards tab mounts the editor inline");
        assert(document.querySelectorAll('#rewards-editor, #weekly-rewards-list, #edit-rewards-save-btn').length === 3, "One editor subtree: IDs stay unique");
        assert(weeklyTexts().join('|') === 'Park Trip|Movie Night', `Inline editor lists the active child's rewards, got ${weeklyTexts().join('|')}`);
        assert(!isOpen(bar) && !tab.hasAttribute('data-dirty'), "Clean draft: no save bar, no dirty dot");
        assert(saveBtn.classList.contains('adm-primary') && saveBtn.textContent === 'Save' && cancelBtn.textContent === 'Discard', "Inline bar: primary Save + Discard");
        assert(pane.querySelectorAll('[style]').length === 0, "Inline rewards pane has zero inline styles");

        // 2. Adding (Enter in the field) makes the draft dirty: bar, status, tab dot.
        addInput.value = 'Ice Cream';
        addInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        await sleep(20);
        assert(weeklyTexts().includes('Ice Cream'), "Enter in the add field adds the reward");
        assert(isOpen(bar) && tab.dataset.dirty === 'true', "Dirty draft shows the save bar and the Rewards dot");
        assert(document.getElementById('rewards-editor-status').textContent.includes('Unsaved'), "Status line announces unsaved changes");
        assert(!live.weeklyRewardOptions.some(r => r.text === 'Ice Cream'), "Nothing is written before Save (Q2)");

        // 3. A tab switch keeps the draft.
        document.getElementById('admin-tab-tasks').click();
        tab.click();
        await sleep(20);
        assert(weeklyTexts().includes('Ice Cream'), "The rewards draft survives a tab switch");

        // 4. Close → the guard names Rewards; Keep editing keeps everything.
        document.getElementById('close-admin-modal-btn').click();
        await sleep(30);
        assert(isOpen(confirmModal) && confirmModal.textContent.includes('unsaved changes in Rewards'), "Closing with a rewards draft opens the guard naming Rewards");
        document.getElementById('confirm-no-btn').click();
        await sleep(20);
        assert(isOpen(adminModal) && weeklyTexts().includes('Ice Cream'), "Keep editing keeps Admin and the draft");

        // 5. A rejected save keeps the draft and shows an inline error (no modal).
        failNext = true;
        saveBtn.click();
        await sleep(60);
        assert(isOpen(errorEl) && errorEl.textContent.length > 0, "Failed save shows the inline error");
        assert(document.querySelectorAll('.notif-modal:not(.toast)').length === 0, "Failed save does not raise a blocking modal");
        assert(weeklyTexts().includes('Ice Cream') && isOpen(bar), "Failed save keeps the draft dirty");
        assert(!live.weeklyRewardOptions.some(r => r.text === 'Ice Cream'), "Failed save writes nothing");
        assert(saveBtn.textContent === 'Save' && !saveBtn.disabled, "Save button recovers after a failure");

        // 6. Guard Save & close commits the rewards draft, then closes.
        document.getElementById('close-admin-modal-btn').click();
        await sleep(30);
        document.getElementById('confirm-yes-btn').click();
        await sleep(100);
        assert(!isOpen(adminModal), "Save & close closes Admin once rewards are saved");
        assert(live.weeklyRewardOptions.some(r => r.text === 'Ice Cream') && saveCalls[saveCalls.length - 1].id === keplerId, "Save & close committed the active child's rewards");
        assert(live.reward === 'Movie Night', "The selected reward is kept");
        assert(!tab.hasAttribute('data-dirty') && !isOpen(errorEl), "Dot and error clear after the save");
        dismissNotifs();

        // 7. Esc with a dirty rewards draft → guard → Discard drops it.
        await openAdmin();
        tab.click();
        await sleep(20);
        document.querySelector('#weekly-rewards-list .delete-reward-btn').click();
        await sleep(10);
        escOnDocument();
        await sleep(30);
        assert(isOpen(confirmModal) && isOpen(adminModal), "Esc with a dirty rewards draft opens the guard");
        document.getElementById('confirm-third-btn').click();
        await sleep(30);
        assert(!isOpen(adminModal) && live.weeklyRewardOptions.some(r => r.text === 'Park Trip'), "Discard closes Admin and drops the rewards draft");

        // 8. A non-active child (Family row) gets the stacked sheet with the same, re-parented editor (Q3a).
        await openAdmin();
        document.getElementById('admin-tab-children').click();
        await sleep(20);
        rowBtn(lyraId).click();
        await sleep(30);
        assert(isOpen(sheet) && sheet.contains(editor) && !pane.contains(editor), "Non-active child opens the sheet holding the editor");
        assert(document.querySelectorAll('#weekly-rewards-list').length === 1, "Sheet path keeps IDs unique");
        assert(document.getElementById('edit-rewards-title').textContent.includes('Lyra'), "Sheet is titled for that child");
        assert(weeklyTexts().join('|') === 'Lyra Treat', "Sheet lists that child's rewards");
        assert(cancelBtn.textContent === 'Cancel' && saveBtn.textContent === 'Save Rewards' && !cancelBtn.classList.contains('adm-tertiary'), "Sheet keeps Cancel / Save Rewards");
        escOnDocument();
        await sleep(20);
        assert(isOpen(adminModal) && isOpen(sheet), "Escape must not close Admin under the sheet");
        addInput.value = 'Lyra Bonus';
        document.getElementById('add-weekly-reward-btn').click();
        saveBtn.click();
        await sleep(60);
        assert(!isOpen(sheet), "Sheet closes after Save Rewards");
        assert(saveCalls[saveCalls.length - 1].id === lyraId, "Sheet saves the non-active child");
        assert(!live.weeklyRewardOptions.some(r => r.text === 'Lyra Bonus'), "A non-active save never touches the active child's state");
        dismissNotifs();

        // 9. The active child's row opens the Rewards tab inline instead.
        rowBtn(keplerId).click();
        await sleep(30);
        assert(!isOpen(sheet) && isOpen(pane) && pane.contains(editor), "Active row opens the Rewards tab inline");
        assert(weeklyTexts().includes('Ice Cream'), "Inline editor is back on the active child's lists");

        // 10. Dirty inline draft + another child's sheet → ask first, never drop it silently.
        document.querySelector('#weekly-rewards-list .delete-reward-btn').click();
        await sleep(10);
        document.getElementById('admin-tab-children').click();
        rowBtn(lyraId).click();
        await sleep(30);
        assert(isOpen(confirmModal) && !isOpen(sheet), "Opening another child with a dirty inline draft asks first");
        document.getElementById('confirm-no-btn').click();
        await sleep(20);
        assert(!isOpen(sheet) && tab.dataset.dirty === 'true', "Keep editing keeps the inline draft");
        rowBtn(lyraId).click();
        await sleep(30);
        document.getElementById('confirm-yes-btn').click();
        await sleep(30);
        assert(isOpen(sheet) && !tab.hasAttribute('data-dirty'), "Discard & continue drops the draft and opens the sheet");
        cancelBtn.click();
        await sleep(20);
        assert(!isOpen(sheet) && isOpen(adminModal), "Cancel closes the sheet back to Admin");
        tab.click();
        await sleep(20);
        assert(pane.contains(editor) && weeklyTexts().includes('Park Trip') && cancelBtn.textContent === 'Discard', "Rewards tab re-mounts inline, reloaded from saved data");

        // 11. No active child: the pane shows the empty state instead of an editor.
        document.getElementById('close-admin-modal-btn').click();
        await sleep(30);
        assert(!isOpen(adminModal), "Clean close needs no guard");
        helpers.setActiveProfileId(null);
        await openAdmin();
        tab.click();
        await sleep(20);
        assert(isOpen(document.getElementById('admin-rewards-empty')) && !isOpen(document.getElementById('admin-rewards-editor-host')), "No child selected: empty state, no editor");
        document.getElementById('close-admin-modal-btn').click();
        await sleep(30);
        assert(!isOpen(adminModal), "Admin closes from the empty state");

        // Clean up
        dismissNotifs();
        helpers.setSaveProfileRewardsMock(null);
        helpers.setProfilesList([]);
        helpers.setActiveProfileId(null);
        helpers.resetState();
        await sleep(30);
      }
      }

      if (__shouldRun('102')) {
      console.log("Running Test Case 102: Admin Phase 5 — hold-to-confirm, dock has Done ✅ only (↩ Admin removed), Rule 8 z-index sweep...");
      {
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const live = window.__app_state__;
        const keplerId = 'tc102_kepler';
        const lyraId = 'tc102_lyra';
        helpers.setProfilesList([
          { id: keplerId, name: 'Kepler', avatarId: '25', state: JSON.parse(JSON.stringify(live)) },
          { id: lyraId, name: 'Lyra', avatarId: '471', state: JSON.parse(JSON.stringify(live)) }
        ]);
        helpers.setActiveProfileId(keplerId);
        let wipes = 0;
        let reloads = 0;
        const deleted = [];
        helpers.setWipeDataMock(async () => { wipes++; });
        helpers.setReloadMock(() => { reloads++; });
        helpers.setDeleteChildProfileMock(async (id) => {
          deleted.push(id);
          helpers.setProfilesList(helpers.getProfilesList().filter(p => p.id !== id));
        });
        // Real (unscaled) waits: the hold timer is a real setTimeout.
        const realSleep = ms => new Promise(r => setTimeout(r, ms));
        const HOLD = 150;
        helpers.setHoldDurationMock(HOLD);

        const adminModal = document.getElementById('admin-modal');
        const confirmModal = document.getElementById('confirm-modal');
        const yesBtn = document.getElementById('confirm-yes-btn');
        const hint = document.getElementById('confirm-hold-hint');
        const isOpen = el => !el.classList.contains('hidden');
        const dismissNotifs = () => document.querySelectorAll('.notif-modal').forEach(el => el.remove());
        const pointer = (type) => yesBtn.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerType: 'touch' }));
        const key = (type, k, repeat = false) => yesBtn.dispatchEvent(new KeyboardEvent(type, { key: k, bubbles: true, cancelable: true, repeat }));
        const openAdmin = async () => {
          document.getElementById('admin-btn').click();
          await sleep(60);
          document.getElementById('password-input').value = helpers.ADMIN_PASSWORD;
          document.getElementById('password-submit-btn').click();
          await sleep(60);
          assert(isOpen(adminModal), "Admin should open");
        };
        dismissNotifs();
        await openAdmin();

        // 1. Reset This Child's Progress arms a 2s hold (hint + aria-describedby).
        document.getElementById('admin-tab-data').click();
        document.getElementById('admin-wipe-btn').click();
        await sleep(30);
        assert(isOpen(confirmModal) && yesBtn.classList.contains('adm-hold-btn'), "Reset confirm arms hold-to-confirm");
        assert(yesBtn.classList.contains('danger'), "Reset stays the danger button");
        assert(isOpen(hint) && hint.textContent === 'Press and hold for 2 seconds', `Hold hint reads 'Press and hold for 2 seconds', got '${hint.textContent}'`);
        assert(yesBtn.getAttribute('aria-describedby') === 'confirm-hold-hint', "Yes button is described by the hold hint");
        assert(document.activeElement === document.getElementById('confirm-no-btn'), "Focus still starts on Cancel");

        // A plain click never confirms; it nudges.
        yesBtn.click();
        await realSleep(20);
        assert(isOpen(confirmModal) && wipes === 0, "A tap must not reset progress");
        assert(hint.classList.contains('is-nudged') && hint.textContent.includes('Keep holding'), "A tap nudges the hint");

        // The fill is visible from the first frame of the press.
        pointer('pointerdown');
        assert(yesBtn.classList.contains('is-holding'), "Pressing starts the hold at once");
        assert(getComputedStyle(yesBtn, '::before').animationName === 'adm-hold-fill', "The fill animation runs from frame 1");
        await realSleep(HOLD / 3);
        pointer('pointerup');
        assert(!yesBtn.classList.contains('is-holding'), "Releasing early snaps the fill back");
        await realSleep(HOLD + 40);
        assert(isOpen(confirmModal) && wipes === 0, "An early release never confirms");

        // Leaving the button cancels too.
        pointer('pointerdown');
        await realSleep(HOLD / 3);
        pointer('pointerleave');
        await realSleep(HOLD + 40);
        assert(isOpen(confirmModal) && wipes === 0, "Sliding off the button cancels the hold");

        // A full hold confirms.
        pointer('pointerdown');
        await realSleep(HOLD + 60);
        pointer('pointerup');
        await sleep(30);
        assert(!isOpen(confirmModal) && wipes === 1 && reloads === 1, "A full hold resets (wipe + reload)");
        assert(!yesBtn.classList.contains('adm-hold-btn') && !yesBtn.hasAttribute('aria-describedby') && !isOpen(hint), "The hold is detached after it fires");

        // 2. Keyboard hold: Space / Enter held, early keyup cancels, auto-repeat ignored.
        document.getElementById('admin-wipe-btn').click();
        await sleep(30);
        yesBtn.focus();
        key('keydown', ' ');
        assert(yesBtn.classList.contains('is-holding'), "Holding Space starts the fill");
        await realSleep(HOLD / 3);
        key('keyup', ' ');
        await realSleep(HOLD + 40);
        assert(isOpen(confirmModal) && wipes === 1, "Releasing Space early cancels");
        key('keydown', 'Enter');
        await realSleep(HOLD / 2);
        key('keydown', 'Enter', true);
        await realSleep(HOLD / 2 + 60);
        assert(!isOpen(confirmModal) && wipes === 2, "Holding Enter confirms (auto-repeat does not restart the timer)");

        // 3. The hold never leaks into other confirms (Reload latest version is click-to-confirm).
        document.getElementById('admin-force-update-btn').click();
        await sleep(30);
        assert(isOpen(confirmModal) && !yesBtn.classList.contains('adm-hold-btn') && !isOpen(hint) && !yesBtn.hasAttribute('aria-describedby'), "A non-destructive confirm has no hold");
        yesBtn.click();
        for (let i = 0; i < 40 && reloads < 3; i++) await realSleep(25); // reload clears caches first (async)
        assert(!isOpen(confirmModal) && reloads === 3, `A normal confirm still confirms on click (reloads=${reloads})`);
        dismissNotifs();

        // 4. Delete child: hold too; Cancel after arming leaves nothing armed.
        document.getElementById('admin-tab-children').click();
        await sleep(20);
        pickChildToDelete(lyraId).click();
        await sleep(30);
        assert(isOpen(confirmModal) && yesBtn.classList.contains('adm-hold-btn') && isOpen(hint), "Delete child arms the hold");
        yesBtn.click();
        await sleep(30);
        assert(deleted.length === 0, "A tap must not delete a child");
        document.getElementById('confirm-no-btn').click();
        await sleep(20);
        assert(!yesBtn.classList.contains('adm-hold-btn') && !isOpen(hint), "Cancel detaches the hold");
        pickChildToDelete(lyraId).click();
        await sleep(30);
        pointer('pointerdown');
        await realSleep(HOLD + 60);
        pointer('pointerup');
        await sleep(60);
        assert(deleted.length === 1 && deleted[0] === lyraId, "A full hold deletes the child");
        dismissNotifs();

        // 5. {hold:0}: the suite-wide override turns the hold back into a click.
        helpers.setHoldDurationMock(0);
        document.getElementById('admin-tab-data').click();
        document.getElementById('admin-wipe-btn').click();
        await sleep(30);
        assert(!yesBtn.classList.contains('adm-hold-btn') && !isOpen(hint), "{hold:0} disarms the hold");
        document.getElementById('confirm-no-btn').click();
        await sleep(20);
        helpers.setHoldDurationMock(HOLD);

        // 6. "↩ Admin" was removed from the Exceptions dock (owner request 2026-09-30):
        //    Done ✅ is the dock's single action and lands on the chart.
        document.getElementById('exceptions-btn').click();
        await sleep(60);
        const banner = document.getElementById('exceptions-banner');
        const doneBtn = document.getElementById('exceptions-done-btn');
        const passwordModal = document.getElementById('password-modal');
        assert(isOpen(banner) && !isOpen(adminModal), "Set Exceptions opens the dock");
        assert(document.getElementById('exceptions-admin-btn') === null, "↩ Admin button must be absent from the dock");
        assert(document.querySelector('.exceptions-admin-btn, .exceptions-actions') === null, "No ↩ Admin markup or wrapper remains");
        assert(!banner.textContent.includes('↩ Admin'), "Dock text must not mention ↩ Admin");
        const dockButtons = banner.querySelectorAll('button');
        assert(dockButtons.length === 1 && dockButtons[0] === doneBtn, `Done ✅ is the only dock button (found ${dockButtons.length})`);
        doneBtn.click();
        await sleep(30);
        assert(!isOpen(banner) && !isOpen(passwordModal) && !isOpen(adminModal), "Done ✅ still lands on the chart");

        // 7. Rule 8: stacking lives in style.css, values unchanged.
        const Z = { 'guide-modal': '100000', 'profile-select-modal': '150000', 'add-profile-modal': '180000', 'family-login-modal': '200000' };
        for (const [id, z] of Object.entries(Z)) {
          const el = document.getElementById(id);
          assert(!el.hasAttribute('style'), `#${id} must have no inline style`);
          assert(getComputedStyle(el).zIndex === z, `#${id} z-index must stay ${z}, got ${getComputedStyle(el).zIndex}`);
        }
        const cbox = document.getElementById('confirm-checkbox-container');
        assert(cbox.querySelectorAll('[style]').length === 0 && !cbox.hasAttribute('style'), "Confirm checkbox row has no inline styles");
        cbox.classList.remove('hidden');
        assert(getComputedStyle(cbox).marginTop === '15px' && getComputedStyle(cbox).textAlign === 'left', "Checkbox row keeps its spacing and alignment");
        assert(getComputedStyle(cbox.querySelector('label')).display === 'flex' && getComputedStyle(cbox.querySelector('label')).fontSize === '14px', "Checkbox label keeps its layout");
        assert(getComputedStyle(document.getElementById('confirm-checkbox')).width === '18px', "Checkbox keeps its 18px size");
        cbox.classList.add('hidden');

        // Clean up
        dismissNotifs();
        helpers.setHoldDurationMock(0);
        helpers.setDeleteChildProfileMock(null);
        helpers.setProfilesList([]);
        helpers.setActiveProfileId(null);
        helpers.resetState();
        await sleep(30);
      }
      }

      if (__shouldRun('103')) {
      console.log("Running Test Case 103: Backdrop dismiss policy — clean modals close, drafts are guarded, drags never dismiss...");
      {
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const live = window.__app_state__;
        const keplerId = 'tc103_kepler';
        const lyraId = 'tc103_lyra';
        helpers.setProfilesList([
          { id: keplerId, name: 'Kepler', avatarId: '25', state: JSON.parse(JSON.stringify(live)) },
          { id: lyraId, name: 'Lyra', avatarId: '471', state: { weeklyRewardOptions: [{ value: 'Lyra Treat', text: 'Lyra Treat' }], megaRewardOptions: [{ value: 'Lyra Mega', text: 'Lyra Mega' }] } }
        ]);
        helpers.setActiveProfileId(keplerId);
        const saveCalls = [];
        helpers.setSaveProfileRewardsMock((id, weekly, mega) => {
          saveCalls.push({ id, weekly, mega });
          return Promise.resolve();
        });

        const $ = id => document.getElementById(id);
        const isOpen = el => !el.classList.contains('hidden');
        const dismissNotifs = () => document.querySelectorAll('.notif-modal').forEach(el => el.remove());
        // A real backdrop click: pointer goes down AND up on the overlay itself.
        const backdropClick = (modal) => {
          modal.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }));
          modal.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
        };
        // A drag: pointer goes down inside the card, click lands on the overlay.
        const dragOut = (modal) => {
          const inner = modal.querySelector('.modal-content') || modal.firstElementChild;
          inner.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }));
          modal.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
        };
        const adminModal = $('admin-modal');
        const confirmModal = $('confirm-modal');
        const openAdmin = async () => {
          $('admin-btn').click();
          await sleep(60);
          $('password-input').value = helpers.ADMIN_PASSWORD;
          $('password-submit-btn').click();
          await sleep(60);
          assert(isOpen(adminModal), "Admin should open");
        };
        dismissNotifs();

        // 1. Read-only modals: a drag out of the card never closes; a backdrop click does.
        for (const id of ['guide-modal', 'vault-modal', 'badges-modal', 'partner-modal']) {
          const m = $(id);
          m.classList.remove('hidden');
          dragOut(m);
          await sleep(10);
          assert(isOpen(m), `#${id}: releasing a drag outside the card must not close it`);
          backdropClick(m);
          await sleep(10);
          assert(!isOpen(m), `#${id}: a backdrop click closes it`);
        }
        helpers.openPokemonShop();
        await sleep(30);
        const shop = $('pokemon-shop-modal');
        assert(isOpen(shop), "Shop opens");
        backdropClick(shop);
        await sleep(10);
        assert(!isOpen(shop), "Shop (new): a backdrop click closes it");

        // 2. The Eevee choice stays button-only (Level Up keeps its own staged 1.5s backdrop dwell).
        for (const id of ['eevee-modal']) {
          const m = $(id);
          m.classList.remove('hidden');
          backdropClick(m);
          await sleep(10);
          assert(isOpen(m), `#${id} must not close on a backdrop click`);
          m.classList.add('hidden');
        }

        // 3. Passcode prompt: the backdrop is Cancel.
        $('admin-btn').click();
        await sleep(60);
        const passwordModal = $('password-modal');
        assert(isOpen(passwordModal), "Passcode prompt opens");
        backdropClick(passwordModal);
        await sleep(10);
        assert(!isOpen(passwordModal) && !isOpen(adminModal), "Passcode backdrop cancels without opening Admin");

        // 4. Clean Admin closes on a backdrop click; a drag from a field does not.
        await openAdmin();
        dragOut(adminModal);
        await sleep(20);
        assert(isOpen(adminModal) && !isOpen(confirmModal), "Drag out of Admin must not close it");
        backdropClick(adminModal);
        await sleep(30);
        assert(!isOpen(adminModal), "Clean Admin closes on a backdrop click");

        // 5. Add child: empty closes; a typed name asks first (backdrop = Keep editing).
        await openAdmin();
        $('admin-tab-children').click();
        await sleep(20);
        const addProfileModal = $('add-profile-modal');
        $('admin-add-child-btn').click();
        await sleep(80);
        backdropClick(addProfileModal);
        await sleep(20);
        assert(!isOpen(addProfileModal) && !isOpen(confirmModal) && isOpen(adminModal), "Empty add-child sheet closes on a backdrop click, Admin stays");
        $('admin-add-child-btn').click();
        await sleep(80);
        $('new-profile-name').value = 'Alden';
        backdropClick(addProfileModal);
        await sleep(20);
        assert(isOpen(addProfileModal) && isOpen(confirmModal), "Typed name: backdrop asks before discarding");
        assert($('confirm-no-btn').textContent === 'Keep editing' && $('confirm-yes-btn').textContent === 'Discard', "Guard offers Discard / Keep editing");
        backdropClick(confirmModal);
        await sleep(20);
        assert(isOpen(addProfileModal) && !isOpen(confirmModal) && $('new-profile-name').value === 'Alden', "Guard backdrop = Keep editing; the name survives");
        backdropClick(addProfileModal);
        await sleep(20);
        $('confirm-yes-btn').click();
        await sleep(20);
        assert(!isOpen(addProfileModal) && isOpen(adminModal), "Discard closes the sheet and returns to Admin");
        assert(helpers.getProfilesList().length === 2, "No child was created");

        // 6. Rewards sheet (non-active child): clean closes; dirty shows Save / Discard / Keep editing.
        const sheet = $('edit-rewards-modal');
        const rowBtn = id => document.querySelector(`.edit-rewards-btn[data-id="${id}"]`);
        rowBtn(lyraId).click();
        await sleep(30);
        assert(isOpen(sheet), "Sheet opens for Lyra");
        backdropClick(sheet);
        await sleep(20);
        assert(!isOpen(sheet) && !isOpen(confirmModal) && isOpen(adminModal), "Clean sheet closes on a backdrop click");
        rowBtn(lyraId).click();
        await sleep(30);
        $('new-weekly-reward-input').value = 'Ice Cream';
        $('add-weekly-reward-btn').click();
        await sleep(20);
        backdropClick(sheet);
        await sleep(20);
        assert(isOpen(sheet) && isOpen(confirmModal), "Dirty sheet: backdrop opens the unsaved guard");
        assert($('confirm-yes-btn').textContent === 'Save' && $('confirm-no-btn').textContent === 'Keep editing' && $('confirm-third-btn').textContent === 'Discard', "Guard offers Save / Keep editing / Discard");
        backdropClick(confirmModal);
        await sleep(20);
        assert(isOpen(sheet) && !isOpen(confirmModal), "Guard backdrop = Keep editing");
        backdropClick(sheet);
        await sleep(20);
        $('confirm-third-btn').click();
        await sleep(20);
        assert(!isOpen(sheet) && saveCalls.length === 0, "Discard closes the sheet without saving");
        rowBtn(lyraId).click();
        await sleep(30);
        $('new-weekly-reward-input').value = 'Ice Cream';
        $('add-weekly-reward-btn').click();
        await sleep(20);
        backdropClick(sheet);
        await sleep(20);
        $('confirm-yes-btn').click();
        await sleep(60);
        assert(!isOpen(sheet) && saveCalls.length === 1 && saveCalls[0].id === lyraId &&
          saveCalls[0].weekly.some(r => r.text === 'Ice Cream'), "Save in the guard saves and closes the sheet");
        dismissNotifs();
        $('close-admin-modal-btn').click();
        await sleep(30);
        assert(!isOpen(adminModal), "Admin closes");

        // Clean up
        dismissNotifs();
        helpers.setSaveProfileRewardsMock(null);
        helpers.setProfilesList([]);
        helpers.setActiveProfileId(null);
        helpers.resetState();
        await sleep(30);
      }
      }

      if (__shouldRun('104')) {
      console.log("Running Test Case 104: Activities summary rows — read mode, one row edits at a time, draft unchanged...");
      {
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const live = window.__app_state__;
        const $ = id => document.getElementById(id);
        const isOpen = el => !el.classList.contains('hidden');
        const shown = el => el.getClientRects().length > 0;
        const dismissNotifs = () => document.querySelectorAll('.notif-modal').forEach(el => el.remove());
        dismissNotifs();
        $('admin-btn').click();
        await sleep(60);
        $('password-input').value = helpers.ADMIN_PASSWORD;
        $('password-submit-btn').click();
        await sleep(60);
        $('admin-tab-tasks').click();
        await sleep(30);
        const rows = () => [...document.querySelectorAll('#admin-tasks-list .admin-task-item')].filter(r => r.dataset.removed !== '1');
        const first = rows()[0];
        const second = rows()[1];
        const task0 = live.tasks.filter(t => t.active !== false)[0];

        // 1. Read mode: summary text, no fields, labelled ✏️.
        assert(rows().every(r => !r.classList.contains('is-editing')), "All rows start in read mode");
        assert(first.querySelector('.adm-task-name').textContent === task0.name, "Summary shows the activity name");
        assert(first.querySelector('.adm-task-emoji').textContent === task0.emoji, "Summary shows the emoji tile");
        assert(!shown(first.querySelector('.task-name-input')) && !shown(first.querySelector('.admin-task-instructions')), "Fields are hidden in read mode");
        assert(shown(first.querySelector('.adm-task-summary')), "Summary is visible in read mode");
        const edit0 = first.querySelector('.edit-task-btn');
        assert(edit0.getAttribute('aria-expanded') === 'false' && edit0.getAttribute('aria-label') === `Edit ${task0.name}`, "✏️ is labelled per activity");
        assert(edit0.offsetHeight >= 42, "✏️ is a real touch target");
        assert(first.querySelector('.move-task-btn[data-dir="up"]').offsetHeight >= 42, "Borderless ▲ keeps a 42px+ target");

        // 2. ✏️ opens one row, focuses the name; opening another closes the first.
        edit0.click();
        await sleep(20);
        assert(first.classList.contains('is-editing') && shown(first.querySelector('.task-name-input')) && !shown(first.querySelector('.adm-task-summary')), "✏️ swaps the row into its fields");
        assert(document.activeElement === first.querySelector('.task-name-input'), "Focus lands in the name field");
        assert(edit0.getAttribute('aria-expanded') === 'true' && edit0.title === 'Done', "The button becomes Done");
        const nameInput = first.querySelector('.task-name-input');
        nameInput.value = 'Piano Stars';
        nameInput.dispatchEvent(new Event('input', { bubbles: true }));
        second.querySelector('.edit-task-btn').click();
        await sleep(20);
        assert(!first.classList.contains('is-editing') && second.classList.contains('is-editing'), "Only one row edits at a time");
        assert(first.querySelector('.adm-task-name').textContent === 'Piano Stars', "The closed row's summary shows the draft name");
        assert(isOpen($('admin-activities-savebar')), "Closing a row keeps the edit in the draft (Save bar shown)");
        second.querySelector('.edit-task-btn').click();
        await sleep(20);
        assert(!second.classList.contains('is-editing') && document.activeElement === second.querySelector('.edit-task-btn'), "Done closes the row and returns focus to ✏️");

        // 3. Empty instructions read "No instructions".
        const instr = second.querySelector('.task-instructions-input');
        instr.value = '';
        instr.dispatchEvent(new Event('input', { bubbles: true }));
        assert(second.querySelector('.adm-task-instr').textContent === 'No instructions' && second.querySelector('.adm-task-instr').classList.contains('is-empty'), "Empty instructions show a quiet placeholder");

        // 4. + Add Activity opens the new row in edit mode.
        $('admin-add-task-btn').click();
        await sleep(20);
        const added = rows()[rows().length - 1];
        assert(added.dataset.new === '1' && added.classList.contains('is-editing'), "A new activity opens in edit mode");
        assert(rows().filter(r => r.classList.contains('is-editing')).length === 1, "Still only one open row");

        // 5. Save with an empty name reopens that row.
        added.querySelector('.task-name-input').value = '';
        first.querySelector('.edit-task-btn').click();
        await sleep(20);
        $('admin-save-tasks-btn').click();
        await sleep(30);
        assert(added.classList.contains('is-editing') && !first.classList.contains('is-editing'), "Empty-name error reopens the offending row");
        dismissNotifs();

        // 6. Discard re-renders in read mode.
        $('admin-discard-tasks-btn').click();
        await sleep(30);
        assert(rows().every(r => !r.classList.contains('is-editing')) && rows()[0].querySelector('.adm-task-name').textContent === task0.name, "Discard returns to saved rows, all in read mode");
        $('close-admin-modal-btn').click();
        await sleep(30);
        assert(!isOpen($('admin-modal')), "Admin closes clean");

        dismissNotifs();
        helpers.resetState();
        await sleep(30);
      }
      }

      if (__shouldRun('105')) {
      console.log("Running Test Case 105: Settings list rows — name + helper, aria-describedby, compact controls...");
      {
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const $ = id => document.getElementById(id);
        document.querySelectorAll('.notif-modal').forEach(el => el.remove());
        $('admin-btn').click();
        await sleep(60);
        $('password-input').value = helpers.ADMIN_PASSWORD;
        $('password-submit-btn').click();
        await sleep(60);
        $('admin-tab-today').click();
        await sleep(30);

        const controls = ['exceptions-btn', 'admin-parent-grace-select', 'admin-lock-past-days-toggle',
          'admin-week-start-select', 'admin-timezone-select', 'admin-idle-timeout-select'];
        for (const id of controls) {
          const el = $(id);
          const row = el.closest('.adm-setting-row');
          assert(row, `${id} sits in a settings list row`);
          const name = row.querySelector('.adm-setting-name');
          const help = row.querySelector('.adm-setting-help');
          assert(name && name.textContent.trim().length > 0 && !name.textContent.trim().endsWith(':'), `${id} has a sentence-case name with no colon`);
          assert(help && help.id && help.textContent.trim().length > 0, `${id} has helper text with an id`);
          assert((el.getAttribute('aria-describedby') || '').split(' ').includes(help.id), `${id} is described by its helper`);
          if (el.tagName === 'SELECT') {
            assert(document.querySelector(`label[for="${id}"]`) === name, `${id} name is a real <label for>`);
          }
        }
        assert(!document.querySelector('#admin-pane-today .adm-legend'), "The old legend line is gone (folded into the helper)");
        assert($('admin-timezone-select').options[0].textContent === 'Automatic (device)', "Shortened automatic time-zone label");
        assert(document.querySelector('#admin-pane-today .adm-setting-row').contains($('exceptions-btn')), "Set Exceptions is the first settings row");

        const card = document.querySelector('#admin-pane-today .adm-card');
        const btn = $('exceptions-btn').getBoundingClientRect();
        const cardW = card.getBoundingClientRect().width;
        if (window.innerWidth > 520) {
          assert(btn.width < cardW * 0.6, `Set Exceptions is content-width (${Math.round(btn.width)} of ${Math.round(cardW)})`);
          for (const id of controls) {
            const row = $(id).closest('.adm-setting-row');
            const l = row.querySelector('.adm-setting-label').getBoundingClientRect();
            const c = $(id).getBoundingClientRect();
            assert(c.left >= l.right - 1, `${id} sits to the right of its label on one line`);
            assert(c.right <= card.getBoundingClientRect().right, `${id} stays inside the card`);
          }
        }

        $('close-admin-modal-btn').click();
        await sleep(30);
        helpers.resetState();
        await sleep(30);
      }
      }

      // 106. Rest days pause the streak (no star) — prd_star_vault.md §3.2.1
      if (__shouldRun('106')) {
        console.log("Running Test Case 106: Rest days pause the streak without a star; completed bonus earns one...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        let state = window.__app_state__;
        await sleep(30);

        // A. Pure streak math: silver day 3, five rest days, first day back = silver day 4
        const earned = ['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-09'];
        const restRun = d => d >= '2026-10-04' && d <= '2026-10-08';
        let stars = helpers.getStarsFromDates(earned, restRun);
        assert(stars.length === 4, `Rest days add no stars (got ${stars.length})`);
        assert(stars[2].streakDay === 3 && stars[2].color === 'silver', "Day 3 is silver before the trip");
        assert(stars[3].streakDay === 4 && stars[3].color === 'silver', `First day back is silver day 4 (got day ${stars[3].streakDay} ${stars[3].color})`);

        stars = helpers.getStarsFromDates(earned);
        assert(stars[3].streakDay === 1 && stars[3].color === 'yellow', "Without the rest-day bridge the gap still resets to yellow day 1");

        // B. One missed (non-rest) day inside the run breaks the streak
        stars = helpers.getStarsFromDates(earned, d => restRun(d) && d !== '2026-10-06');
        assert(stars[3].streakDay === 1, "A missed day inside the rest run breaks the streak");

        // C. Bridge across a month/week boundary
        stars = helpers.getStarsFromDates(['2026-10-30', '2026-10-31', '2026-11-03'], d => d === '2026-11-01' || d === '2026-11-02');
        assert(stars[2].streakDay === 3 && stars[2].color === 'silver', "Bridge spans a month boundary");

        // D. Live vault uses real rest days (rule start mocked into the past)
        helpers.setZeroRequiredRuleStartMock('2000-01-01');
        const today = getLocalDate(state?.timezoneOffset);
        const dayOffset = n => formatLocalDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() - n));
        const tasks = state.tasks || [];
        for (let n = 5; n >= 2; n--) {
          tasks.forEach(t => { state.excused[`${dayOffset(n)}-${t.id}`] = 'rest'; });
          assert(helpers.isRestDay(dayOffset(n), state) === true, `${dayOffset(n)} is a rest day`);
          assert(helpers.isDayComplete(dayOffset(n), state) === false, `${dayOffset(n)} earns no star`);
        }
        state.starVault.earnedDates = [dayOffset(8), dayOffset(7), dayOffset(6), dayOffset(1)];
        document.getElementById('open-vault-btn').click();
        await sleep(100);
        const vaultStars = document.querySelectorAll('#vault-grid .vault-star-wrapper');
        assert(vaultStars.length === 4, `Vault shows 4 stars, none for rest days (got ${vaultStars.length})`);
        assert(vaultStars[3].classList.contains('silver'), "Live vault: first day back after rest days is silver (day 4)");
        document.getElementById('close-vault-modal-btn').click();
        await sleep(50);

        // E. Zero-required day with a completed bonus earns a star; unclaimed bonus + rest does not
        const mixDate = dayOffset(3);
        tasks.forEach((t, i) => { state.excused[`${mixDate}-${t.id}`] = i === 0 ? 'bonus' : 'rest'; });
        assert(helpers.isRestDay(mixDate, state) === true, "Unclaimed bonus + rest day is a rest day");
        assert(helpers.isDayComplete(mixDate, state) === false, "Unclaimed bonus + rest day earns no star");
        state.grid[`${mixDate}-${tasks[0].id}`] = true;
        assert(helpers.isRestDay(mixDate, state) === false, "Completed bonus: no longer a rest day");
        assert(helpers.isDayComplete(mixDate, state) === true, "Completed bonus on a zero-required day earns a star");
        assert(helpers.getDayTaskCounts(mixDate, state).isComplete === true, "getDayTaskCounts agrees with isDayComplete");

        // F. All-bonus day with nothing completed is a rest day too
        const bonusDate = dayOffset(4);
        tasks.forEach(t => { state.excused[`${bonusDate}-${t.id}`] = 'bonus'; });
        assert(helpers.isRestDay(bonusDate, state) === true, "All-bonus day with nothing done is a rest day");
        assert(helpers.isDayComplete(bonusDate, state) === false, "All-bonus day with nothing done earns no star");

        helpers.setZeroRequiredRuleStartMock(null);
        helpers.resetState();
        await sleep(30);
      }

      // 107. Multi-month week range text stays centered when wrapping on mobile
      if (__shouldRun('107')) {
        console.log("Running Test Case 107: Multi-month week range text is centered when wrapping on mobile...");
        const nav = document.querySelector('.week-navigation-container');
        const center = document.querySelector('.week-nav-center');
        const rangeEl = document.getElementById('week-range-display');
        assert(getComputedStyle(rangeEl).textAlign === 'center', "week-range-text has text-align: center");
        assert(getComputedStyle(center).textAlign === 'center', "week-nav-center has text-align: center");

        const origText = rangeEl.textContent;
        try {
          nav.style.width = '298px';
          rangeEl.textContent = 'Sep 27 - Oct 3, 2026';
          const navRect = nav.getBoundingClientRect();
          const navCenter = (navRect.left + navRect.right) / 2;
          const textRange = document.createRange();
          textRange.selectNodeContents(rangeEl);
          const lineRects = [...textRange.getClientRects()];
          assert(lineRects.length >= 2, `Two-month date range wraps onto multiple lines at mobile width (got ${lineRects.length})`);
          for (let i = 0; i < lineRects.length; i++) {
            const lineCenter = (lineRects[i].left + lineRects[i].right) / 2;
            assert(Math.abs(lineCenter - navCenter) <= 2, `Wrapped date line ${i + 1} is horizontally centered (lineCenter=${Math.round(lineCenter)}, navCenter=${Math.round(navCenter)})`);
          }
        } finally {
          nav.style.width = '';
          rangeEl.textContent = origText;
        }
      }

      // 108. Badge Case UX alignment: Sort: Newest, collection count subtitle, top-right X, and side-by-side mobile controls
      if (__shouldRun('108')) {
        console.log("Running Test Case 108: Badge Case mobile filter bar does not shrink or overlap cards...");
        const helpers = window.__test_helpers__;
        const stateObj = window.__app_state__;
        const origBadges = [...(stateObj.collectedBadges || [])];
        const modal = document.getElementById('badges-modal');
        const modalContent = document.querySelector('#badges-modal .badges-modal-content');
        const controls = document.querySelector('.shop-filter-bar.badge-case-controls');
        const filterSelect = document.getElementById('badges-filter-type');
        const sortSelect = document.getElementById('badges-sort-by');
        const gridContainer = document.querySelector('#badges-modal .badges-grid-container');
        const openBtn = document.getElementById('open-badges-btn');
        const closeBtn = document.getElementById('close-badges-modal-btn');
        const closeXBtn = document.getElementById('close-badges-x-btn');
        const countEl = document.getElementById('badges-collected-count');
        const wordEl = document.getElementById('badges-collected-word');

        try {
          stateObj.collectedBadges = [
            { id: 8,   name: 'Wartortle', dateEarned: '2026-08-01T12:00:00.000Z' },
            { id: 94,  name: 'Gengar',    dateEarned: '2026-08-08T12:00:00.000Z' },
            { id: 131, name: 'Lapras',    dateEarned: '2026-08-12T12:00:00.000Z' },
            { id: 135, name: 'Jolteon',   dateEarned: '2026-08-15T12:00:00.000Z' },
            { id: 155, name: 'Cyndaquil', dateEarned: '2026-08-22T12:00:00.000Z' },
            { id: 179, name: 'Mareep',    dateEarned: '2026-08-29T12:00:00.000Z' },
            { id: 25,  name: 'Pikachu',   dateEarned: '2026-09-05T12:00:00.000Z' },
            { id: 6,   name: 'Charizard', dateEarned: '2026-09-12T12:00:00.000Z' }
          ];
          openBtn.click();
          modalContent.getAnimations().forEach(a => a.finish());

          // (A) Sort: Newest label, live badge count subtitle, and top-right × button
          const dateOpt = sortSelect.querySelector('option[value="date"]');
          assert(dateOpt && dateOpt.textContent === 'Sort: Newest 📅',
            `Badge Case date sort option must read 'Sort: Newest 📅' (got '${dateOpt?.textContent}')`);
          assert(countEl && countEl.textContent === '8' && wordEl && wordEl.textContent === 'Gym Badges',
            `Badge Case subtitle must show '8 Gym Badges' (got '${countEl?.textContent} ${wordEl?.textContent}')`);
          assert(closeXBtn !== null, "Badge Case must have a top-right #close-badges-x-btn");

          // Singular grammar check (1 Gym Badge)
          stateObj.collectedBadges = [{ id: 25, name: 'Pikachu', dateEarned: '2026-09-05T12:00:00.000Z' }];
          helpers.renderBadgeCaseGrid();
          assert(countEl.textContent === '1' && wordEl.textContent === 'Gym Badge',
            `Badge Case subtitle must use singular '1 Gym Badge' (got '${countEl.textContent} ${wordEl.textContent}')`);

          // Restore 8 badges and verify top-right × closes modal
          closeXBtn.click();
          assert(modal.classList.contains('hidden'), "#close-badges-x-btn must close #badges-modal");
          stateObj.collectedBadges = [
            { id: 8,   name: 'Wartortle', dateEarned: '2026-08-01T12:00:00.000Z' },
            { id: 94,  name: 'Gengar',    dateEarned: '2026-08-08T12:00:00.000Z' },
            { id: 131, name: 'Lapras',    dateEarned: '2026-08-12T12:00:00.000Z' },
            { id: 135, name: 'Jolteon',   dateEarned: '2026-08-15T12:00:00.000Z' },
            { id: 155, name: 'Cyndaquil', dateEarned: '2026-08-22T12:00:00.000Z' },
            { id: 179, name: 'Mareep',    dateEarned: '2026-08-29T12:00:00.000Z' },
            { id: 25,  name: 'Pikachu',   dateEarned: '2026-09-05T12:00:00.000Z' },
            { id: 6,   name: 'Charizard', dateEarned: '2026-09-12T12:00:00.000Z' }
          ];
          openBtn.click();
          modalContent.getAnimations().forEach(a => a.finish());

          assert(getComputedStyle(controls).flexShrink === '0',
            "Badge Case filter bar must have flex-shrink: 0 so wrapped rows never compress");
          assert(getComputedStyle(gridContainer).minHeight === '0px',
            "Badge Case grid container must have min-height: 0 so only the grid scrolls");
          assert(getComputedStyle(modalContent).overflowY === 'hidden',
            "Badge Case modal content must have overflow: hidden so scroll is isolated to grid container");

          // Both selects must share the theme pill border color and 999px radius in resting state
          filterSelect.blur();
          sortSelect.blur();
          const filterBorder = getComputedStyle(filterSelect).borderColor;
          const sortBorder = getComputedStyle(sortSelect).borderColor;
          assert(filterBorder === sortBorder && getComputedStyle(filterSelect).borderRadius === '999px',
            `Badge Case dropdowns must share theme pill border and 999px radius, got filter=${filterBorder}, sort=${sortBorder}, radius=${getComputedStyle(filterSelect).borderRadius}`);

          // (B) Standard mobile width (350px modal): the 2 dropdowns sit side-by-side on 1 row
          modalContent.style.width = '350px';
          modalContent.style.maxHeight = '420px';
          const sideFilterRect = filterSelect.getBoundingClientRect();
          const sideSortRect = sortSelect.getBoundingClientRect();
          const sideGridRect = gridContainer.getBoundingClientRect();
          assert(Math.abs(sideFilterRect.top - sideSortRect.top) < 4,
            `Badge Case Type and Sort dropdowns must sit side-by-side on mobile (filterTop=${Math.round(sideFilterRect.top)}, sortTop=${Math.round(sideSortRect.top)})`);
          assert(sideGridRect.top >= sideSortRect.bottom,
            `Badge grid container must sit below side-by-side dropdowns (sortBottom=${Math.round(sideSortRect.bottom)}, gridTop=${Math.round(sideGridRect.top)})`);

          // (C) Ultra-narrow fallback (<340px, stacked rows): flex-shrink: 0 still prevents any card overlap
          modalContent.style.width = '310px';
          filterSelect.style.flex = '1 1 100%';
          sortSelect.style.flex = '1 1 100%';

          const controlsRect = controls.getBoundingClientRect();
          const filterRect = filterSelect.getBoundingClientRect();
          const sortRect = sortSelect.getBoundingClientRect();
          const gridRect = gridContainer.getBoundingClientRect();
          const firstCardRect = document.querySelector('#badges-grid .badge-case-card').getBoundingClientRect();

          assert(sortRect.top >= filterRect.bottom,
            `Stacked sort dropdown must sit below type dropdown (filterBottom=${Math.round(filterRect.bottom)}, sortTop=${Math.round(sortRect.top)})`);
          assert(controlsRect.height >= 76,
            `Wrapped filter bar must retain full two-row height >= 76px without shrinking (got ${Math.round(controlsRect.height)}px)`);
          assert(gridRect.top >= sortRect.bottom,
            `Badge grid container must not overlap stacked sort dropdown (sortBottom=${Math.round(sortRect.bottom)}, gridTop=${Math.round(gridRect.top)})`);
          assert(firstCardRect.top >= sortRect.bottom,
            `First badge card must not overlap stacked sort dropdown (sortBottom=${Math.round(sortRect.bottom)}, cardTop=${Math.round(firstCardRect.top)})`);
        } finally {
          modalContent.style.width = '';
          modalContent.style.maxHeight = '';
          filterSelect.style.flex = '';
          sortSelect.style.flex = '';
          closeBtn.click();
          stateObj.collectedBadges = origBadges;
          helpers.saveState();
        }
      }

      // 109. Multi-viewport UX sweep regressions: Guide modal, Partner Shop title, Showcase stage, and Admin timezone select
      if (__shouldRun('109')) {
        console.log("Running Test Case 109: Multi-viewport UX sweep regressions...");
        const helpers = window.__test_helpers__;

        // (A) Task Guide modal: zero inline styles, top-right × button, and no orphan emoji wrap on mobile
        const guideModal = document.getElementById('guide-modal');
        const guideContent = guideModal.querySelector('.guide-modal-content');
        const guideCloseBtn = document.getElementById('close-guide-modal-btn');
        const guideCloseXBtn = document.getElementById('close-guide-x-btn');
        assert(!guideCloseBtn.hasAttribute('style') && guideModal.querySelectorAll('[style]').length === 0,
          "Guide modal must have zero inline style attributes (UX Rule 8)");
        assert(guideCloseXBtn !== null, "Guide modal must have a top-right #close-guide-x-btn");

        helpers.openGuide();
        guideContent.getAnimations().forEach(a => a.finish());
        assert(!guideModal.classList.contains('hidden'), "openGuide() must open #guide-modal");
        guideCloseXBtn.click();
        assert(guideModal.classList.contains('hidden'), "#close-guide-x-btn must close #guide-modal");

        // (B) Partner Shop title: horizontal padding clears .shop-close-btn (×)
        helpers.openPokemonShop();
        const shopModal = document.getElementById('pokemon-shop-modal');
        const shopContent = shopModal.querySelector('.modal-content');
        shopContent.getAnimations().forEach(a => a.finish());
        const shopTitle = shopModal.querySelector('.shop-title');
        const shopCloseBtn = document.getElementById('close-shop-modal-btn');
        const shopTitleCS = getComputedStyle(shopTitle);
        assert(parseFloat(shopTitleCS.paddingLeft) >= 24 && parseFloat(shopTitleCS.paddingRight) >= 24,
          `Partner Shop title must have >= 24px horizontal padding to clear close button (got L=${shopTitleCS.paddingLeft}, R=${shopTitleCS.paddingRight})`);
        try {
          shopContent.style.width = '351px';
          const range = document.createRange();
          range.selectNodeContents(shopTitle);
          const titleTextRect = range.getBoundingClientRect();
          const closeRect = shopCloseBtn.getBoundingClientRect();
          assert(titleTextRect.right <= closeRect.left + 1,
            `Partner Shop title text must not overlap close (×) button at 390px mobile width (titleRight=${Math.round(titleTextRect.right)}, closeLeft=${Math.round(closeRect.left)})`);
        } finally {
          shopContent.style.width = '';
          shopCloseBtn.click();
        }

        // (C) Partner Showcase sprite stage: flex-shrink: 0 prevents compression in landscape
        helpers.openPartnerShowcaseModal();
        const showcaseStage = document.querySelector('#partner-showcase-modal .showcase-sprite-stage');
        assert(getComputedStyle(showcaseStage).flexShrink === '0',
          "Partner Showcase .showcase-sprite-stage must have flex-shrink: 0");
        helpers.closePartnerShowcaseModal();

        // (D) Admin Settings timezone select: 236px width on desktop fits 'Mountain (US & Canada)' without clipping
        const adminModal = document.getElementById('admin-modal');
        adminModal.classList.remove('hidden');
        adminModal.querySelector('.modal-content').getAnimations().forEach(a => a.finish());
        document.querySelector('#admin-nav .admin-nav-btn[data-section="today"]')?.click();
        const tzSelect = document.getElementById('admin-timezone-select');
        if (window.innerWidth > 520) {
          assert(Math.round(tzSelect.getBoundingClientRect().width) === 236,
            `Admin timezone select must be 236px wide on desktop to fit 'Mountain (US & Canada)' (got ${Math.round(tzSelect.getBoundingClientRect().width)}px)`);
        }
        adminModal.classList.add('hidden');
      }

      // 110. Parent PIN: one family source of truth, drift fixes, Sign Out gate
      //      (docs/prd_parent_pin_and_family_signin.md, Phases 0–1)
      if (__shouldRun('110')) {
        console.log("Running Test Case 110: Parent PIN source of truth, drift fixes & Sign Out gate...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const live = window.__app_state__;
        const isOpen = el => !el.classList.contains('hidden');
        const dismissNotifs = () => document.querySelectorAll('.notif-modal').forEach(el => el.remove());
        const passwordModal = document.getElementById('password-modal');
        const passwordInput = document.getElementById('password-input');
        const submitBtn = document.getElementById('password-submit-btn');
        const cancelBtn = document.getElementById('password-cancel-btn');
        const adminModal = document.getElementById('admin-modal');
        const confirmModal = document.getElementById('confirm-modal');
        const enter = (code) => { passwordInput.value = code; submitBtn.click(); };
        const kidId = 'tc110_kepler';
        helpers.setProfilesList([{ id: kidId, name: 'Kepler', avatarId: '25', state: JSON.parse(JSON.stringify(live)) }]);
        helpers.setActiveProfileId(kidId);
        try {
          // 1. Precedence: the family doc field beats the child's (drifted) copy.
          live.adminPassword = '1111';
          assert(helpers.getParentPasscode() === 'zxcv', "§7 Phase 3: a stale child copy is ignored; with no family PIN the legacy default applies");
          delete live.adminPassword;
          helpers.setFamilyPasscode('9876');
          assert(helpers.getParentPasscode() === '9876', "The family PIN is the passcode");
          document.getElementById('admin-btn').click();
          await sleep(30);
          enter('zxcv');
          assert(isOpen(passwordModal) && !isOpen(adminModal), "A child's stale 'zxcv' copy no longer opens Admin");
          enter('9876');
          assert(!isOpen(passwordModal) && isOpen(adminModal), "The family PIN opens Admin");
          document.getElementById('close-admin-modal-btn').click();
          await sleep(20);

          // 2. The profiles snapshot carries the doc-level PIN; null falls back.
          const profiles = helpers.getProfilesList();
          helpers.triggerProfilesUpdate(profiles, { adminPassword: '1357' });
          assert(helpers.getParentPasscode() === '1357', "Snapshot meta sets the family PIN");
          helpers.triggerProfilesUpdate(profiles, { adminPassword: null });
          assert(helpers.getParentPasscode() === 'zxcv', "No doc field: the legacy default applies");
          helpers.triggerProfilesUpdate(profiles);
          assert(helpers.getParentPasscode() === 'zxcv', "A snapshot without meta leaves the PIN untouched");
          helpers.setFamilyPasscode('9876');

          // 3. Picker "+ Add Child" checks the family PIN, not the default/previous child's copy (D2).
          const picker = document.getElementById('profile-select-modal');
          const addProfileModal = document.getElementById('add-profile-modal');
          picker.classList.remove('hidden');
          document.getElementById('add-profile-open-btn').click();
          await sleep(30);
          assert(isOpen(passwordModal) && document.getElementById('password-prompt-desc').textContent.includes('add a child'), "Picker + Add Child asks for the Parent PIN");
          enter('zxcv');
          assert(isOpen(passwordModal) && !isOpen(addProfileModal), "Default 'zxcv' is rejected at the picker");
          enter('9876');
          assert(!isOpen(passwordModal) && isOpen(addProfileModal), "Family PIN opens the add-child sheet");
          document.getElementById('add-profile-cancel-btn').click();
          await sleep(20);

          // 4. Sign out moved to Admin › Family (§8 F1): the kids' picker has no Sign Out.
          assert(!document.getElementById('logout-family-btn') && !picker.querySelector('.danger'), "The picker has no Sign Out Family button");
          picker.classList.add('hidden');

          // 5. A child added from Admin inherits the family PIN, not the template's 'zxcv' (D1).
          let createdState = null;
          helpers.setCreateChildProfileMock(async (name, targetState) => { createdState = targetState; return 'tc110_new_1234'; });
          document.getElementById('admin-btn').click();
          await sleep(30);
          enter('9876');
          document.getElementById('admin-tab-children').click();
          document.getElementById('admin-add-child-btn').click();
          await sleep(60);
          document.getElementById('new-profile-name').value = 'Juniper';
          document.getElementById('add-profile-submit-btn').click();
          await sleep(120);
          assert(createdState && !('adminPassword' in createdState), `§7 Phase 2: a new child carries no per-child PIN copy (got ${createdState && createdState.adminPassword})`);
          assert(helpers.getParentPasscode() === '9876', "The family PIN still applies after adding a child");
          dismissNotifs();

          // 6. A per-child restore keeps the family PIN instead of the backup's old one (D3).
          const backup = JSON.parse(JSON.stringify(live));
          backup.adminPassword = 'oldcode';
          helpers.setReadBackupCodeMock(() => JSON.stringify(backup));
          document.getElementById('admin-tab-data').click();
          document.getElementById('admin-import-btn').click();
          await sleep(60);
          assert(isOpen(confirmModal), "Restore asks for confirmation");
          document.getElementById('confirm-yes-btn').click();
          await sleep(60);
          assert(!('adminPassword' in live), `§7 Phase 2: the backup's old copy is dropped, not restored (got ${live.adminPassword})`);
          assert(helpers.getParentPasscode() === '9876', `Restore keeps the family PIN (got ${helpers.getParentPasscode()})`);
        } finally {
          dismissNotifs();
          helpers.setReadBackupCodeMock(null);
          helpers.setCreateChildProfileMock(null);
          helpers.setFamilyPasscode(null);
          [passwordModal, confirmModal, adminModal, document.getElementById('profile-select-modal'), document.getElementById('add-profile-modal')].forEach(el => el.classList.add('hidden'));
          helpers.setProfilesList([]);
          helpers.setActiveProfileId(null);
          helpers.resetState();
          await sleep(30);
        }
      }

      // 111. Parent PIN number keypad + legacy text mode
      if (__shouldRun('111')) {
        console.log("Running Test Case 111: Parent PIN number keypad & legacy passcode mode...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const isOpen = el => !el.classList.contains('hidden');
        const passwordModal = document.getElementById('password-modal');
        const passwordInput = document.getElementById('password-input');
        const passwordError = document.getElementById('password-error');
        const keypad = document.getElementById('password-keypad');
        const legacyHint = document.getElementById('password-legacy-hint');
        const adminModal = document.getElementById('admin-modal');
        const key = k => keypad.querySelector(`.pin-key[data-key="${k}"]`);
        const press = (...keys) => keys.forEach(k => key(k).click());
        try {
          // A. PIN mode: keypad shown, soft keyboard suppressed, legacy hint hidden.
          helpers.setFamilyPasscode('2468');
          document.getElementById('admin-btn').click();
          await sleep(30);
          passwordModal.querySelector('.modal-content').getAnimations().forEach(a => a.finish());
          assert(passwordModal.classList.contains('pin-mode') && isOpen(keypad) && !isOpen(legacyHint), "A 4–6 digit family PIN shows the keypad");
          assert(passwordInput.getAttribute('inputmode') === 'none' && passwordInput.getAttribute('maxlength') === '6', "PIN mode suppresses the soft keyboard and caps at 6");
          assert(document.getElementById('password-title').textContent === 'Parent PIN 🔑', "Prompt title is 'Parent PIN 🔑'");
          const keys = [...keypad.querySelectorAll('.pin-key')];
          assert(keys.length === 12 && keys.map(b => b.dataset.key).join(',') === '1,2,3,4,5,6,7,8,9,clear,0,back', "Keypad is 1–9, Clear, 0, ⌫");
          assert(keys.every(b => b.offsetHeight >= 48 && b.type === 'button'), "Every key is a >=48px type=button target");
          assert(!keypad.hasAttribute('style') && keys.every(b => !b.hasAttribute('style')), "Keypad carries no inline styles (Rule 8)");

          // B. Typing, backspace, clear.
          press('2', '4', '6');
          assert(passwordInput.value === '246' && isOpen(passwordModal), "Digits append; no submit before the PIN length");
          press('back');
          assert(passwordInput.value === '24', "⌫ deletes the last digit");
          press('clear');
          assert(passwordInput.value === '', "Clear empties the field");

          // C. Auto-submit at the PIN's length: wrong → calm error + cleared; right → Admin.
          press('1', '1', '1', '1');
          assert(isOpen(passwordModal) && isOpen(passwordError) && passwordInput.value === '', "Wrong 4-digit PIN auto-submits, shows the inline error and clears");
          press('2');
          assert(!isOpen(passwordError), "The next key press hides the error");
          press('4', '6', '8');
          assert(!isOpen(passwordModal) && isOpen(adminModal), "The right PIN opens Admin with no Unlock tap");
          document.getElementById('close-admin-modal-btn').click();
          await sleep(20);

          // D. Physical keyboard / paste: non-digits are stripped, then auto-submit.
          document.getElementById('admin-btn').click();
          await sleep(30);
          passwordInput.value = 'a2b4';
          passwordInput.dispatchEvent(new Event('input', { bubbles: true }));
          assert(passwordInput.value === '24', "Non-digits are stripped in PIN mode");
          passwordInput.value = '2468';
          passwordInput.dispatchEvent(new Event('input', { bubbles: true }));
          assert(!isOpen(passwordModal) && isOpen(adminModal), "Typed PIN auto-submits");

          // E. Family card status: hidden for a real PIN.
          document.getElementById('admin-tab-children').click();
          assert(!isOpen(document.getElementById('admin-pin-status')), "No legacy nudge once a PIN is set");
          document.getElementById('close-admin-modal-btn').click();
          await sleep(20);

          // F. Legacy mode: a non-numeric passcode keeps the text field plus a nudge.
          helpers.setFamilyPasscode(null);
          document.getElementById('admin-btn').click();
          await sleep(30);
          assert(!passwordModal.classList.contains('pin-mode') && !isOpen(keypad) && isOpen(legacyHint), "Legacy passcode: no keypad, hint shown");
          assert(passwordInput.getAttribute('inputmode') === 'text' && !passwordInput.hasAttribute('maxlength'), "Legacy passcode keeps the normal keyboard");
          passwordInput.value = 'zx';
          passwordInput.dispatchEvent(new Event('input', { bubbles: true }));
          assert(passwordInput.value === 'zx' && isOpen(passwordModal), "Legacy mode never strips letters or auto-submits");
          passwordInput.value = 'zxcv';
          document.getElementById('password-submit-btn').click();
          assert(isOpen(adminModal), "Legacy passcode still opens Admin");
          document.getElementById('admin-tab-children').click();
          assert(isOpen(document.getElementById('admin-pin-status')), "Family card nudges a legacy family to set a PIN");
          helpers.setFamilyPasscode('2468');
          assert(!isOpen(document.getElementById('admin-pin-status')), "Setting a PIN clears the nudge");
        } finally {
          helpers.setFamilyPasscode(null);
          [passwordModal, adminModal].forEach(el => el.classList.add('hidden'));
          helpers.resetState();
          await sleep(30);
        }
      }

      // 112. Family sign-in: Forgot password on login, Admin reset email & change password
      if (__shouldRun('112')) {
        console.log("Running Test Case 112: Family sign-in reset email & change password...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const isOpen = el => !el.classList.contains('hidden');
        const dismissNotifs = () => document.querySelectorAll('.notif-modal').forEach(el => el.remove());
        const loginModal = document.getElementById('family-login-modal');
        const loginEmail = document.getElementById('login-email');
        const loginError = document.getElementById('login-error');
        const loginInfo = document.getElementById('login-info');
        const forgotBtn = document.getElementById('login-forgot-btn');
        const adminModal = document.getElementById('admin-modal');
        const openAdmin = async () => {
          document.getElementById('admin-btn').click();
          await sleep(30);
          document.getElementById('password-input').value = helpers.ADMIN_PASSWORD;
          document.getElementById('password-submit-btn').click();
          document.getElementById('admin-tab-children').click();
        };
        const sent = [];
        const changes = [];
        try {
          // A. Login modal: Rule 8 clean, a 44px "Forgot password?" link, once-per-device copy.
          assert(loginModal.querySelectorAll('[style]').length === 0 && !loginModal.hasAttribute('style'), "#family-login-modal carries no inline styles (Rule 8)");
          assert(loginModal.querySelector('.login-subtitle').textContent.includes('Parent PIN'), "Login copy separates sign-in from the daily Parent PIN");
          loginModal.classList.remove('hidden');
          loginModal.querySelector('.modal-content').getAnimations().forEach(a => a.finish());
          assert(forgotBtn.offsetHeight >= 44, `Forgot password? must be a >=44px target (got ${forgotBtn.offsetHeight})`);

          // B. Forgot password: needs an email, sends once, then throttles; errors are calm copy.
          helpers.setFamilyAuthMock({ sendReset: async (email) => { sent.push(email); } });
          loginEmail.value = '';
          forgotBtn.click();
          await sleep(20);
          assert(isOpen(loginError) && loginError.textContent.includes('email') && sent.length === 0, "No email: inline hint, nothing sent");
          loginEmail.value = 'parent@example.com';
          forgotBtn.click();
          await sleep(30);
          assert(sent.length === 1 && sent[0] === 'parent@example.com', "Reset email requested for the typed address");
          assert(isOpen(loginInfo) && loginInfo.textContent.includes('parent@example.com') && !isOpen(loginError), "Success shows a calm info line");
          assert(forgotBtn.disabled, "Forgot password? throttles after a send");
          forgotBtn.disabled = false;
          helpers.setFamilyAuthMock({ sendReset: async () => { const e = new Error('x'); e.code = 'auth/too-many-requests'; throw e; } });
          forgotBtn.click();
          await sleep(30);
          assert(isOpen(loginError) && loginError.textContent.includes('Too many tries') && !isOpen(loginInfo), "Firebase errors map to calm copy");
          loginModal.classList.add('hidden');
          loginError.classList.add('hidden');
          loginEmail.value = '';

          // C. Admin › Family sign-in card: not signed in → buttons disabled.
          helpers.setFamilyAuthMock({ email: null, sendReset: async (email) => { sent.push(email); } });
          await openAdmin();
          const card = document.getElementById('admin-signin-card');
          const resetBtn = document.getElementById('admin-send-reset-btn');
          const changeBtn = document.getElementById('admin-change-signin-btn');
          const form = document.getElementById('admin-change-signin-form');
          const status = document.getElementById('admin-signin-status');
          const error = document.getElementById('admin-signin-error');
          assert(card.closest('.admin-pane').id === 'admin-pane-children', "Family sign-in card lives in Family");
          assert(document.getElementById('admin-family-email').textContent.includes('not signed in') && resetBtn.disabled && changeBtn.disabled, "Signed out: email says so and both actions are disabled");
          assert(card.querySelectorAll('.pixel-btn.adm-primary:not(.hidden *)').length <= 1, "At most one primary visible in the card");
          document.getElementById('close-admin-modal-btn').click();
          await sleep(20);

          // D. Signed in: send reset email to the account address.
          sent.length = 0;
          helpers.setFamilyAuthMock({
            email: 'parent@example.com',
            sendReset: async (email) => { sent.push(email); },
            changePassword: async (current, next) => { changes.push([current, next]); }
          });
          await openAdmin();
          assert(document.getElementById('admin-family-email').textContent === 'parent@example.com' && !resetBtn.disabled && !changeBtn.disabled, "Signed in: shows the email and enables both actions");
          resetBtn.click();
          await sleep(30);
          assert(sent.length === 1 && sent[0] === 'parent@example.com', "Reset email goes to the signed-in account");
          assert(isOpen(status) && status.textContent.includes('parent@example.com') && resetBtn.disabled, "Inline confirmation and a cooldown");

          // E. Change password: validation, wrong current password, success.
          changeBtn.click();
          assert(isOpen(form) && changeBtn.getAttribute('aria-expanded') === 'true' && document.activeElement === document.getElementById('admin-signin-current'), "Change password reveals the form and focuses Current");
          const cur = document.getElementById('admin-signin-current');
          const nxt = document.getElementById('admin-signin-new');
          const cnf = document.getElementById('admin-signin-confirm');
          const submit = document.getElementById('admin-change-signin-submit');
          submit.click();
          await sleep(10);
          assert(isOpen(error) && error.textContent.includes('current password') && changes.length === 0, "Current password is required");
          cur.value = 'oldpass'; nxt.value = '12345'; cnf.value = '12345';
          submit.click();
          await sleep(10);
          assert(isOpen(error) && error.textContent.includes('6 characters'), "New password needs 6+ characters");
          nxt.value = 'newpass1'; cnf.value = 'newpass2';
          submit.click();
          await sleep(10);
          assert(isOpen(error) && error.textContent.includes("don't match") && changes.length === 0, "Mismatched new passwords are caught inline");
          cnf.value = 'newpass1';
          helpers.setFamilyAuthMock({ changePassword: async () => { const e = new Error('x'); e.code = 'auth/invalid-credential'; throw e; } });
          submit.click();
          await sleep(30);
          assert(isOpen(error) && error.textContent.includes("current password isn't right") && isOpen(form), "Wrong current password: calm inline error, form stays open");
          helpers.setFamilyAuthMock({ changePassword: async (current, next) => { changes.push([current, next]); } });
          submit.click();
          await sleep(30);
          assert(changes.length === 1 && changes[0][0] === 'oldpass' && changes[0][1] === 'newpass1', "Change password passes current + new");
          assert(!isOpen(form) && isOpen(status) && status.textContent.includes('Password updated') && cur.value === '' && nxt.value === '', "Success closes and clears the form");
          const toast = [...document.querySelectorAll('.notif-modal')].pop();
          assert(toast && toast.classList.contains('toast') && toast.textContent.includes('Password Updated'), "Success is a toast");
        } finally {
          dismissNotifs();
          helpers.setFamilyAuthMock(null);
          loginModal.classList.add('hidden');
          [loginError, loginInfo].forEach(el => el.classList.add('hidden'));
          forgotBtn.disabled = false;
          [document.getElementById('password-modal'), adminModal].forEach(el => el.classList.add('hidden'));
          helpers.resetState();
          await sleep(30);
        }
      }

      // 113. Admin › Family "+ Add a child" is a quiet text link trailing the Children list.
      if (__shouldRun('113')) {
        console.log("Running Test Case 113: Family + Add a child is a quiet trailing text link...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const adminModal = document.getElementById('admin-modal');
        try {
          document.getElementById('admin-btn').click();
          await sleep(30);
          document.getElementById('password-input').value = helpers.ADMIN_PASSWORD;
          document.getElementById('password-submit-btn').click();
          document.getElementById('admin-tab-children').click();
          adminModal.querySelector('.modal-content').getAnimations().forEach(a => a.finish());
          const btn = document.getElementById('admin-add-child-btn');
          const list = document.getElementById('admin-profiles-list');
          assert(btn && !btn.classList.contains('pixel-btn') && btn.classList.contains('adm-link-btn'), "+ Add a child is a text link, not a pixel button");
          assert(btn.textContent.trim() === '+ Add a child', `Label is "+ Add a child" (got "${btn.textContent.trim()}")`);
          assert(list.nextElementSibling === btn && !list.contains(btn), "The link trails the Children list (sibling after it, outside the re-rendered list)");
          assert(!btn.closest('.adm-card-title-row'), "The link is no longer in the card header");
          const cs = getComputedStyle(btn);
          assert(cs.backgroundColor === 'rgba(0, 0, 0, 0)' && cs.borderTopStyle === 'none' && cs.boxShadow === 'none', "No fill, border or shadow");
          assert(btn.offsetHeight >= 44, `Still a >=44px tap target (got ${btn.offsetHeight})`);
          const listRect = list.getBoundingClientRect();
          const btnRect = btn.getBoundingClientRect();
          assert(btnRect.top >= listRect.bottom, "The link renders below the list");
          assert(!btn.hasAttribute('style'), "No inline styles (Rule 8)");
        } finally {
          [document.getElementById('password-modal'), adminModal].forEach(el => el.classList.add('hidden'));
          helpers.resetState();
          await sleep(30);
        }
      }

      // 114. Retiring per-child PIN copies, Phase 1: backfill the doc-level PIN from
      //      legacy child copies, and never let a family restore revert it
      //      (docs/prd_parent_pin_and_family_signin.md §7).
      if (__shouldRun('114')) {
        console.log("Running Test Case 114: Parent PIN backfill resolver, write-if-absent & family-restore normalisation...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const resolve = helpers.resolveLegacyFamilyPasscode;
        const kid = (id, pin, updatedAt) => ({ id, name: id, avatarId: '25', updatedAt, state: pin === undefined ? {} : { adminPassword: pin } });
        const savedProfiles = helpers.getProfilesList();
        const savedActive = helpers.getActiveProfileId();
        try {
          // 1. Resolver (pure).
          assert(resolve([]) === null && resolve(null) === null, "No profiles: nothing to backfill");
          assert(resolve([kid('a', 'zxcv'), kid('b', 'zxcv'), kid('c'), kid('d', ''), kid('e', 1234)]) === null,
            "Only default / empty / non-string copies: write nothing (family stays legacy zxcv)");
          assert(resolve([kid('a', 'zxcv'), kid('b', '1357')]) === '1357', "A custom copy beats template-drift zxcv");
          assert(resolve([kid('a', 'abcd'), kid('b', 'abcd'), kid('c', '1357')]) === '1357', "A 4–6 digit PIN beats a text passcode");
          assert(resolve([kid('a', 'abcd'), kid('b', 'abcd'), kid('c', 'efgh')]) === 'abcd', "Then the value most children share");
          assert(resolve([kid('a', '2468', '2026-10-01T00:00:00Z'), kid('b', '1357', '2026-10-10T00:00:00Z')]) === '1357',
            "Then the most recently updated profile");
          assert(resolve([kid('a', 'abcd')]) === 'abcd', "Legacy text passcodes are kept verbatim");

          // 2. Backfill through the profiles snapshot (write-if-absent mock).
          const calls = [];
          let reply = () => Promise.resolve(true);
          helpers.setEnsureFamilyPasscodeMock((value) => { calls.push(value); return reply(value); });
          const drifted = [kid('tc114_kepler', 'zxcv'), kid('tc114_lyra', '1357')];
          helpers.setActiveProfileId('tc114_kepler');
          helpers.setFamilyPasscode(null);
          helpers.triggerProfilesUpdate(drifted, { adminPassword: null });
          await sleep(20);
          assert(calls.length === 1 && calls[0] === '1357', `No doc field: backfills the resolved copy once (calls=${JSON.stringify(calls)})`);
          assert(helpers.getParentPasscode() === '1357', "After a successful write the family PIN is live on this device");

          calls.length = 0;
          helpers.triggerProfilesUpdate(drifted, { adminPassword: '9999' });
          await sleep(20);
          assert(calls.length === 0 && helpers.getParentPasscode() === '9999', "Doc field present: never backfills");
          helpers.triggerProfilesUpdate(drifted);
          await sleep(20);
          assert(calls.length === 0, "A snapshot without meta never backfills");
          helpers.triggerProfilesUpdate([kid('tc114_kepler', 'zxcv')], { adminPassword: null });
          await sleep(20);
          assert(calls.length === 0, "Only zxcv copies: no write");

          // Transaction found a PIN set meanwhile on another device: nothing applied locally.
          helpers.setFamilyPasscode(null);
          reply = () => Promise.resolve(false);
          helpers.triggerProfilesUpdate(drifted, { adminPassword: null });
          await sleep(20);
          assert(calls.length === 1 && helpers.getParentPasscode() !== '1357', "A skipped transaction leaves the local PIN alone (the echo brings the real one)");

          // A failed write is swallowed and retried on the next snapshot.
          calls.length = 0;
          reply = () => Promise.reject(new Error('offline'));
          helpers.triggerProfilesUpdate(drifted, { adminPassword: null });
          await sleep(20);
          reply = () => Promise.resolve(true);
          helpers.triggerProfilesUpdate(drifted, { adminPassword: null });
          await sleep(20);
          assert(calls.length === 2 && helpers.getParentPasscode() === '1357', "After a failure the next snapshot retries");

          // 3. Family restore normalisation (§7.1 R4).
          const norm = helpers.normalizeFamilyBackup;
          const withField = { adminPassword: '4444', profiles: { a: { state: { adminPassword: '1357' } } } };
          assert(norm(withField) === withField, "A code that carries the doc field restores it unchanged (D4)");
          const oldCode = { profiles: { a: { state: { adminPassword: 'zxcv' } }, b: { state: { adminPassword: '1357' } } } };
          const fixed = norm(oldCode);
          assert(fixed.adminPassword === '1357' && oldCode.adminPassword === undefined, "An old code without the field gets one from its own copies (input untouched)");
          helpers.setFamilyPasscode('9876');
          assert(norm({ profiles: { a: { state: { adminPassword: 'zxcv' } } } }).adminPassword === '9876', "No usable copies: keeps the current family PIN, never reverts to zxcv");
          helpers.setFamilyPasscode(null);
          assert(norm({ profiles: { a: { state: {} } } }).adminPassword === undefined, "Nothing to keep: the code restores as-is");

          // End to end: the restore button hands the normalised code to importCloudData.
          let imported = null;
          helpers.setFamilyPasscode('9876');
          helpers.setImportCloudDataMock((data) => { imported = data; return Promise.resolve(); });
          helpers.setReadBackupCodeMock(() => JSON.stringify({ profiles: { a: { name: 'A', state: { adminPassword: 'zxcv' } } } }));
          document.getElementById('admin-cloud-import-btn').click();
          await sleep(60);
          document.getElementById('confirm-yes-btn').click();
          await sleep(60);
          assert(imported && imported.adminPassword === '9876', `Restoring an old family code keeps the family PIN (got ${imported && imported.adminPassword})`);

          // Offline: the cloud write hangs until reconnect. The parent must see a
          // "still restoring" notice, then the success once it lands.
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          let finishRestore = null;
          helpers.setCloudRestoreSlowMsMock(0);
          helpers.setImportCloudDataMock(() => new Promise(resolve => { finishRestore = resolve; }));
          document.getElementById('admin-cloud-import-btn').click();
          await sleep(60);
          document.getElementById('confirm-yes-btn').click();
          await sleep(60);
          const pendingNotice = [...document.querySelectorAll('.notif-modal')].map(n => n.textContent).join(' ');
          assert(pendingNotice.includes('STILL RESTORING') && !pendingNotice.includes('RESTORE SUCCESS'), "A hanging cloud write shows 'STILL RESTORING', not silence");
          finishRestore();
          await sleep(60);
          assert([...document.querySelectorAll('.notif-modal')].some(n => n.textContent.includes('RESTORE SUCCESS')), "When the write lands, the success notice follows");
        } finally {
          helpers.setEnsureFamilyPasscodeMock(null);
          helpers.setImportCloudDataMock(null);
          helpers.setCloudRestoreSlowMsMock(null);
          helpers.setReadBackupCodeMock(null);
          helpers.setFamilyPasscode(null);
          helpers.setProfilesList(savedProfiles);
          helpers.setActiveProfileId(savedActive);
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          ['confirm-modal', 'admin-modal', 'password-modal'].forEach(id => document.getElementById(id).classList.add('hidden'));
          helpers.resetState();
          await sleep(30);
        }
      }

      // 115. "Forgot PIN?": the family sign-in password unlocks setting a new PIN
      //      (docs/prd_parent_pin_and_family_signin.md §7, Phase 1).
      if (__shouldRun('115')) {
        console.log("Running Test Case 115: Forgot PIN? re-authenticates with the family password (or hands off to sign-in)...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const isOpen = el => !el.classList.contains('hidden');
        const passwordModal = document.getElementById('password-modal');
        const adminModal = document.getElementById('admin-modal');
        const link = document.getElementById('password-forgot-btn');
        const panel = document.getElementById('password-forgot-panel');
        const forgotInput = document.getElementById('password-forgot-input');
        const forgotError = document.getElementById('password-forgot-error');
        const submitBtn = document.getElementById('password-submit-btn');
        const title = document.getElementById('password-title');
        const shown = el => el.offsetParent !== null;
        try {
          // 1. Not signed in: the link is still offered, explains, and hands off to Family sign-in.
          const loginModal = document.getElementById('family-login-modal');
          const signedOutHint = document.getElementById('password-forgot-signed-out');
          helpers.setFamilyAuthMock({ email: null, reauth: () => { throw new Error('must not re-auth while signed out'); } });
          document.getElementById('admin-btn').click();
          await sleep(30);
          assert(isOpen(passwordModal) && !link.classList.contains('hidden') && shown(link), "Signed out: Forgot PIN? is still offered");
          link.click();
          await sleep(30);
          assert(passwordModal.classList.contains('forgot-signed-out') && shown(signedOutHint), "Signed out: forgot mode explains the device isn't signed in");
          assert(!shown(forgotInput) && !shown(document.getElementById('password-forgot-help')), "Signed out: no family-password field (nothing to check it against)");
          assert(submitBtn.textContent === 'Sign in' && document.activeElement === submitBtn, "Signed out: the primary is a focused 'Sign in'");
          assert(!signedOutHint.hasAttribute('style'), "No inline styles on the hint (Rule 8)");
          submitBtn.click();
          await sleep(30);
          assert(!isOpen(passwordModal) && isOpen(loginModal), "Sign in hands off to the Family sign-in modal");
          assert(document.activeElement === document.getElementById('login-email'), "Family sign-in opens with the email field focused");
          loginModal.classList.add('hidden');

          // 2. Signed in, PIN mode: a quiet 44px text link under the keypad.
          const reauthCalls = [];
          helpers.setFamilyAuthMock({
            email: 'family@example.com',
            reauth: (pw) => { reauthCalls.push(pw); return pw === 'familypass' ? Promise.resolve() : Promise.reject({ code: 'auth/invalid-credential' }); }
          });
          helpers.setFamilyPasscode('2468');
          document.getElementById('admin-btn').click();
          await sleep(30);
          passwordModal.querySelector('.modal-content').getAnimations().forEach(a => a.finish());
          assert(!link.classList.contains('hidden') && shown(link), "Signed in: Forgot PIN? is shown");
          assert(link.textContent.trim() === 'Forgot PIN?' && link.offsetHeight >= 44, `44px text link labelled "Forgot PIN?" (h=${link.offsetHeight})`);
          assert(!link.classList.contains('pixel-btn'), "It is a text link, not a second primary button");
          [link, panel, forgotInput].forEach(el => assert(!el.hasAttribute('style'), `No inline styles on #${el.id} (Rule 8)`));

          // 3. Forgot mode swaps the keypad for the family-password field.
          link.click();
          await sleep(60);
          assert(passwordModal.classList.contains('forgot-mode') && !passwordModal.classList.contains('forgot-signed-out') && isOpen(panel) && !shown(signedOutHint),
            "Signed in: forgot mode shows the family-password panel, not the sign-in hint");
          assert(!shown(document.getElementById('password-input')) && !shown(document.getElementById('password-keypad')) && !shown(link),
            "PIN field, keypad and the link itself are hidden in forgot mode");
          assert(title.textContent === 'Forgot PIN? 🔑' && submitBtn.textContent === 'Reset PIN', "Title and primary button switch to the reset flow");
          assert(forgotInput.type === 'password' && forgotInput.getAttribute('inputmode') === 'text', "The family-password field opens the normal keyboard");
          assert(document.activeElement === forgotInput, "Focus moves to the family-password field");

          // 4. Validation and a wrong password (calm inline copy; Admin stays shut).
          submitBtn.click();
          await sleep(20);
          assert(isOpen(forgotError) && forgotError.textContent === 'Enter the family sign-in password.' && reauthCalls.length === 0, "Empty: inline prompt, no auth call");
          forgotInput.value = 'nope';
          submitBtn.click();
          await sleep(30);
          assert(reauthCalls[0] === 'nope' && forgotError.textContent === "That family password isn't right.", `Wrong password: mapped copy (got "${forgotError.textContent}")`);
          assert(isOpen(passwordModal) && !isOpen(adminModal) && forgotInput.value === '', "Wrong password: Admin stays closed and the field clears");

          // 5. Right password: lands on Admin › Family with the New PIN field focused.
          forgotInput.value = 'familypass';
          forgotInput.dispatchEvent(new KeyboardEvent('keypress', { key: 'Enter' }));
          await sleep(40);
          assert(!isOpen(passwordModal) && isOpen(adminModal), "Right password: the prompt closes and Admin opens");
          const familyPane = adminModal.querySelector('.admin-pane[data-admin-section="children"]');
          assert(familyPane && !familyPane.classList.contains('hidden'), "Admin opens on the Family tab");
          assert(document.activeElement === document.getElementById('admin-new-passcode-input'), "The New PIN field is focused");
          assert(helpers.getParentPasscode() === '2468', "Re-authenticating alone never changes the PIN");
          document.getElementById('close-admin-modal-btn').click();
          await sleep(20);

          // 6. The next prompt starts in normal PIN mode again.
          document.getElementById('admin-btn').click();
          await sleep(30);
          assert(!passwordModal.classList.contains('forgot-mode') && title.textContent === 'Parent PIN 🔑' && submitBtn.textContent === 'Unlock' && !isOpen(panel),
            "Reopening the prompt resets forgot mode");
          document.getElementById('password-cancel-btn').click();
        } finally {
          helpers.setFamilyAuthMock(null);
          helpers.setFamilyPasscode(null);
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          [passwordModal, adminModal, document.getElementById('family-login-modal')].forEach(el => el.classList.add('hidden'));
          helpers.resetState();
          await sleep(30);
        }
      }

      // 117. Unchecking a pokeball after the weekly badge was earned retracts it
      //      (the claim, the badge-case copy, and the claimed-reward log entry) with a
      //      calm "BADGE LOCKED AGAIN" notice; the devolve notice is calm too.
      if (__shouldRun('117')) {
        console.log("Running Test Case 117: Unchecking after a weekly success retracts the badge...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const state = window.__app_state__;
        try {
          state.reward = 'Ice cream';
          state.megaReward = 'Zoo trip';
          const badgeId = state.activeWeeklyBadgeId;
          // An older copy of the same id (pool refill) must survive the revoke.
          state.collectedBadges = [{ id: badgeId, name: 'Old copy', dateEarned: '2020-01-01T00:00:00.000Z' }];
          const weekKeys = [];
          for (let d = 0; d < 7; d++) {
            const dt = new Date(state.weekStartDate + 'T00:00:00');
            dt.setDate(dt.getDate() + d);
            const ds = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
            state.tasks.forEach(t => { const k = `${ds}-${t.id}`; state.grid[k] = true; weekKeys.push(k); });
          }
          // A fresh copy so the award actually adds this week's badge.
          state.collectedBadges = [];
          helpers.checkAndTriggerWeeklySuccess();
          await sleep(30);
          assert(state.weeklyClaimed === true, "All goals met: the week is claimed");
          assert(state.collectedBadges.filter(b => b.id === badgeId).length === 1, "All goals met: the badge is collected");
          assert(state.claimedRewardsHistory.some(e => e.type === 'weekly'), "All goals met: the weekly reward is logged");
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());

          state.grid[weekKeys[weekKeys.length - 1]] = false;
          helpers.checkAndTriggerWeeklySuccess();
          await sleep(30);
          assert(state.weeklyClaimed === false, "Unchecked below the goal: the claim is retracted");
          assert(!state.collectedBadges.some(b => b.id === badgeId), "Unchecked below the goal: this week's badge is removed");
          assert(!state.claimedRewardsHistory.some(e => e.type === 'weekly'), "Unchecked below the goal: the weekly reward log entry is removed");
          const lockedNotices = document.querySelectorAll('.notif-modal.badge-locked-again');
          assert(lockedNotices.length === 1 && document.querySelectorAll('.notif-modal').length === 1, "Retracting opens exactly one 'BADGE LOCKED AGAIN' notice");
          const notice = lockedNotices[0];
          assert(notice.textContent.includes('BADGE LOCKED AGAIN') && !notice.textContent.includes('😢'), "The notice is calm: locked-again title, no sad face");
          const lastTask = state.tasks.find(t => weekKeys[weekKeys.length - 1].endsWith(`-${t.id}`));
          assert(notice.textContent.includes(`${lastTask.name} still needs 1 more check`), "The notice names the activity that is now short, with the real count");
          assert(notice.textContent.includes("I'll win it back! 💪"), "The notice CTA is motivating, not celebratory");
          const noticeImg = notice.querySelector('.notif-img');
          assert(noticeImg && getComputedStyle(noticeImg).filter.includes('grayscale'), "The badge art is greyed out");
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());

          // A copy earned in an earlier cycle is never taken away.
          state.grid[weekKeys[weekKeys.length - 1]] = true;
          state.collectedBadges = [{ id: badgeId, name: 'Old copy', dateEarned: '2020-01-01T00:00:00.000Z' }];
          helpers.checkAndTriggerWeeklySuccess();
          await sleep(30);
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          state.grid[weekKeys[0]] = false;
          helpers.checkAndTriggerWeeklySuccess();
          await sleep(30);
          assert(state.weeklyClaimed === false && state.collectedBadges.length === 1 && state.collectedBadges[0].name === 'Old copy',
            "A badge collected in an earlier cycle survives the retraction");
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());

          // Devolve notice: calm framing, and quiet when the badge notice covers the same untick.
          state.activePartnerInstanceId = '133';
          state.partnersData['133'] = { familyId: '133', level: 5, xp: 0, stageId: '134' }; // Vaporeon
          helpers.addXp(-5, { quiet: true });
          await sleep(30);
          assert(state.partnersData['133'].stageId === '133', "Quiet XP loss still devolves");
          assert(document.querySelectorAll('.notif-modal').length === 0, "Quiet XP loss opens no devolve notice");
          state.partnersData['133'] = { familyId: '133', level: 5, xp: 0, stageId: '134' };
          helpers.addXp(-5);
          await sleep(30);
          const devolveNotice = document.querySelector('.notif-modal');
          assert(devolveNotice && devolveNotice.textContent.includes('TIME TO TRAIN') && !devolveNotice.textContent.includes('😢') && !devolveNotice.textContent.includes('Oh no'),
            "The devolve notice is calm: 'TIME TO TRAIN', no sad face or 'Oh no'");
          assert(devolveNotice.textContent.includes('Earn more XP to evolve again'), "The devolve notice points forward");
        } finally {
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          helpers.resetState();
          await sleep(30);
        }
      }

      // 118. Fix last week: a parent edits the most recent archived week from Admin.
      //      Stars, streak and XP update; badges, claims and Mega progress stay frozen
      //      (docs/prd_parent_edit_last_week.md).
      if (__shouldRun('118')) {
        console.log("Running Test Case 118: Fix last week edits the most recent archived week (stars/XP update, badge settles at Done)...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const state = window.__app_state__;
        const fmt = dt => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
        const addDays = (s, n) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return fmt(d); };
        const layout = document.querySelector('.layout-container');
        const dock = document.getElementById('parent-grace-dock');
        const sub = document.getElementById('parent-grace-sub');
        const doneBtn = document.getElementById('parent-grace-lock-btn');
        const prevBtn = document.getElementById('prev-week-btn');
        const nextBtn = document.getElementById('next-week-btn');
        try {
          state.reward = 'Ice cream';
          state.megaReward = 'Zoo trip';
          const curStart = state.weekStartDate;
          const lastStart = addDays(curStart, -7);
          const olderStart = addDays(curStart, -14);
          state.weeklyHistory = {
            [olderStart]: { weekStartDay: state.weekStartDay, weeklyClaimed: false, badgeId: 1, xpEarned: 0, megaWeeks: 0 },
            [lastStart]: { weekStartDay: state.weekStartDay, weeklyClaimed: false, badgeId: 7, xpEarned: 0, megaWeeks: 0, reward: 'Ice cream' }
          };
          const thu = addDays(lastStart, 4);
          state.tasks.forEach(t => { if (t.id !== 'math') state.grid[`${thu}-${t.id}`] = true; });
          state.starVault.earnedDates = state.starVault.earnedDates.filter(d => d !== thu);
          const partner = state.partnersData[state.activePartnerInstanceId];
          partner.level = 2;
          partner.xp = 10;
          const frozen = () => JSON.stringify([state.weeklyClaimed, state.collectedBadges, state.megaWeeks, state.activeWeeklyBadgeId,
            state.weeklyHistory[lastStart].weeklyClaimed, state.weeklyHistory[lastStart].badgeId, state.claimedRewardsHistory]);
          const frozenBefore = frozen();
          helpers.renderState(true);
          await sleep(30);

          // 1. Admin copy names the exact week and says only that week can be fixed.
          const fixBtn = document.getElementById('admin-fix-last-week-btn');
          assert(fixBtn && !fixBtn.disabled, "Fix last week is available when an archived week exists");
          assert(/^✏️ Fix \w{3} \d+/.test(fixBtn.textContent) && !fixBtn.textContent.includes(',') , `The button names last week's dates (got "${fixBtn.textContent}")`);
          assert(document.getElementById('admin-fix-last-week-help').textContent.includes('Only the most recent week can be fixed'),
            "The help text says only the most recent week can be fixed");

          // 2. Entering the mode.
          fixBtn.click();
          await sleep(30);
          assert(layout.classList.contains('last-week-edit'), "Edit mode marks the layout");
          assert(!dock.classList.contains('hidden') && dock.classList.contains('last-week-mode'), "The parent dock shows in last-week mode");
          assert(dock.textContent.toLowerCase().includes('editing last week') && sub.textContent.includes("meet every goal to earn the Squirtle badge") && !sub.classList.contains('week-complete'), `The dock names the mode and says how the badge is earned (got "${sub.textContent}")`);
          assert(doneBtn.textContent === 'Done ✅', "Done ✅ is the dock CTA");
          assert(prevBtn.disabled && nextBtn.disabled && prevBtn.title === 'Only last week can be fixed', "Week navigation is locked and says why");

          // 3. Ticking the missed activity completes the day: star + 20 XP, nothing frozen changes.
          let mathInput = document.querySelector('input[data-day="4"][data-task="math"]');
          assert(mathInput && !mathInput.disabled, "Last week's cells are editable in the mode");
          mathInput.click();
          await sleep(30);
          assert(state.grid[`${thu}-math`] === true, "The tick is saved to last week's grid");
          assert(state.starVault.earnedDates.includes(thu), "The completed day earns its star (streak repaired)");
          assert(partner.level === 2 && partner.xp === 30, `Task + day-complete XP is awarded (+20; got L${partner.level} ${partner.xp}xp)`);
          assert(state.weeklyHistory[lastStart].xpEarned > 0, "Last week's XP total is recomputed");
          assert(frozen() === frozenBefore, "Badges, claims, Mega progress and reward history are untouched");
          assert(!document.querySelector('.notif-modal'), "No weekly-success or badge notice opens");

          // 4. Unticking reverses it.
          mathInput = document.querySelector('input[data-day="4"][data-task="math"]');
          mathInput.click();
          await sleep(30);
          assert(state.grid[`${thu}-math`] === false && !state.starVault.earnedDates.includes(thu) && partner.xp === 10,
            "Unticking removes the star and the 20 XP");

          // 5. A fix that makes an unwon week meet every goal: the dock says Done ✅ will
          //    give the badge (owner 2026-11-29, PRD §9.1). No per-tap dialog, nothing given yet.
          for (let d = 0; d < 7; d++) state.tasks.forEach(t => { state.grid[`${addDays(lastStart, d)}-${t.id}`] = true; });
          state.grid[`${thu}-math`] = false;
          // Regression (2026-10-20): goals for last week must use LAST week's exceptions.
          // Excusing math all of the CURRENT week must not make last week look complete.
          for (let d = 0; d < 7; d++) state.excused[`${addDays(curStart, d)}-math`] = 'rest';
          assert(helpers.archivedWeekMeetsEveryGoal(lastStart) === false, "Current-week exceptions don't lower last week's goals");
          for (let d = 0; d < 7; d++) delete state.excused[`${addDays(curStart, d)}-math`];
          helpers.renderState(true);
          await sleep(30);
          mathInput = document.querySelector('input[data-day="4"][data-task="math"]');
          mathInput.click();
          await sleep(30);
          assert(sub.textContent.includes('Every goal met') && sub.textContent.includes('tap Done ✅ to give the Squirtle badge'), `The dock says Done gives the badge (got "${sub.textContent}")`);
          assert(sub.classList.contains('week-complete'), "The dock note switches to its highlighted style");
          const completeDialog = document.getElementById('confirm-modal');
          assert(completeDialog.classList.contains('hidden') && !document.querySelector('.notif-modal'), "No per-tap dialog: the badge settles at Done");
          // Un-completing then re-completing never gives anything per tap.
          const extra = document.querySelector('input[data-day="0"][data-task="math"]');
          extra.click(); await sleep(30);
          assert(sub.textContent.includes('meet every goal to earn') && !sub.classList.contains('week-complete'), "Un-completing switches the dock back");
          extra.click(); await sleep(30);
          assert(completeDialog.classList.contains('hidden'), "Re-completing opens no dialog either");
          assert(frozen() === frozenBefore, "Ticking alone gives no badge");

          // 6. Rest cells stay inert.
          state.excused[`${addDays(lastStart, 1)}-piano`] = 'rest';
          helpers.renderState(true);
          await sleep(30);
          assert(document.querySelector('input[data-day="1"][data-task="piano"]').disabled, "Rest cells cannot be edited");

          // 7. Done returns to the current week, read-only for kids, and gives the badge.
          doneBtn.click();
          await sleep(30);
          assert(!layout.classList.contains('last-week-edit') && dock.classList.contains('hidden'), "Done ends the mode and hides the dock");
          assert(state.weeklyHistory[lastStart].weeklyClaimed === true && state.collectedBadges.some(b => b.id === 7 && b.weekStart === lastStart),
            "Done gives last week's badge now that it meets every goal");
          const celebration = [...document.querySelectorAll('.notif-modal')].find(n => n.textContent.includes('SQUIRTLE BADGE EARNED'));
          assert(celebration && celebration.querySelector('.reward-box') && celebration.textContent.includes('WEEKLY REWARD') && celebration.querySelectorAll('.notif-desc').length >= 1,
            "The celebration names the badge and shows the weekly reward in its own box (Weekly Success layout)");
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          assert(prevBtn.title !== 'Only last week can be fixed', "Week navigation unlocks after Done");
          prevBtn.click();
          await sleep(30);
          assert(document.querySelector('input[data-day="4"][data-task="math"]').disabled, "Without the mode, last week stays read-only");
        } finally {
          helpers.clearParentGrace();
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          helpers.resetState();
          await sleep(30);
        }
      }

      // 119. Mega Milestone modal: badge circles use the same week themes as the
      //      main-screen Mega slots, and rewards show the label picked from the list.
      if (__shouldRun('119')) {
        console.log("Running Test Case 119: Mega Milestone modal themes badges and shows reward labels...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const state = window.__app_state__;
        try {
          state.megaRewardOptions = [{ value: 'Dessert Outing', text: '🍦 Sweet Victory: Special Dessert Outing!' }];
          state.weeklyRewardOptions = [{ value: 'Parent Playtime', text: '🎮 30-Min Playing Pokémon with a Parent!' }];
          state.megaReward = 'Dessert Outing';
          state.reward = 'Parent Playtime';
          state.megaWeeks = 3;
          state.collectedBadges = [25, 133, 197].map((id, i) => ({ id, name: 'B' + i, dateEarned: '2020-01-0' + (i + 1) + 'T00:00:00.000Z' }));
          for (let d = 0; d < 7; d++) {
            const dt = new Date(state.weekStartDate + 'T00:00:00');
            dt.setDate(dt.getDate() + d);
            const ds = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
            state.tasks.forEach(t => { state.grid[`${ds}-${t.id}`] = true; });
          }
          helpers.checkAndTriggerWeeklySuccess();
          await sleep(30);
          const modal = document.querySelector('.notif-modal.mega-celebration');
          assert(modal, "Week 4 opens the Mega Milestone modal");
          const wrappers = [...modal.querySelectorAll('.notif-badge-wrapper')];
          const mainSlots = [...document.querySelectorAll('.mega-slot')];
          const themeOf = el => [...el.classList].find(c => c.startsWith('badge-theme-')) || 'none';
          const idOf = el => { const img = el.querySelector('img'); const m = img && img.src.match(/\/(\d+)\.png$/); return m ? m[1] : null; };
          assert(wrappers.length === 4 && mainSlots.length === 4, "Four modal circles and four main-screen slots");
          wrappers.forEach((w, i) => {
            assert(themeOf(w) === themeOf(mainSlots[i]) && themeOf(w) !== 'none',
              `Modal circle ${i + 1} uses the same colour theme as the main-screen slot (${themeOf(w)} vs ${themeOf(mainSlots[i])})`);
            assert(idOf(w) === idOf(mainSlots[i]), `Modal circle ${i + 1} shows the same badge as the main-screen slot`);
          });
          const bg = getComputedStyle(wrappers[3]).backgroundImage;
          assert(bg.includes('radial-gradient'), `Week 4 circle is themed, not plain white (got ${bg.slice(0, 40)})`);
          const megaName = modal.querySelector('.reward-box.mega .reward-box-name').textContent;
          const weeklyName = modal.querySelector('.reward-box:not(.mega) .reward-box-name').textContent;
          assert(megaName === '🍦 Sweet Victory: Special Dessert Outing!', `Mega reward shows its list label (got "${megaName}")`);
          assert(weeklyName === '🎮 30-Min Playing Pokémon with a Parent!', `Weekly reward shows its list label (got "${weeklyName}")`);

          // A very long reward wraps inside its box: no horizontal overflow, nothing clipped.
          const box = modal.querySelector('.reward-box.mega');
          box.querySelector('.reward-box-name').textContent = '🏆 Grand Adventure Day: pick any museum, aquarium, or science center and we go together all afternoon with lunch!';
          const unbreakable = modal.querySelector('.reward-box:not(.mega) .reward-box-name');
          unbreakable.textContent = 'Supercalifragilisticexpialidocious-Unbreakable-Reward-Name-Test';
          await sleep(20);
          const content = modal.querySelector('.modal-content');
          assert(content.scrollWidth <= content.clientWidth + 1, `Long reward text never overflows the modal sideways (${content.scrollWidth} > ${content.clientWidth})`);
          [box, unbreakable.parentElement].forEach(b => {
            const r = b.getBoundingClientRect();
            [...b.querySelectorAll('.reward-box-name')].forEach(n => {
              const nr = n.getBoundingClientRect();
              assert(nr.left >= r.left - 1 && nr.right <= r.right + 1, "Reward name stays inside its box");
            });
          });
        } finally {
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          helpers.resetState();
          await sleep(30);
        }
      }

      // 120. Reward names are capped at 60 characters in the reward editor.
      if (__shouldRun('120')) {
        console.log("Running Test Case 120: Reward name entry boxes cap names at 60 characters...");
        const weeklyInput = document.getElementById('new-weekly-reward-input');
        const megaInput = document.getElementById('new-mega-reward-input');
        assert(weeklyInput.maxLength === 60 && megaInput.maxLength === 60, "Both new-reward boxes have maxlength 60");
      }

      // 121. "Start New Training Week?" never follows a weekly win, and since
      //      2026-12-07 never opens by itself at all; once the week is over the
      //      🚀 pill opens it (a won 4th week offers the new Mega cycle).
      if (__shouldRun('121')) {
        console.log("Running Test Case 121: New-week dialog never opens by itself; the pill opens it after the week ends...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const state = window.__app_state__;
        const confirmEl = document.getElementById('confirm-modal');
        try {
          helpers.resetNewWeekPrompt();
          state.reward = 'Ice cream';
          state.megaReward = 'Zoo trip';
          for (let d = 0; d < 7; d++) {
            const dt = new Date(state.weekStartDate + 'T00:00:00');
            dt.setDate(dt.getDate() + d);
            const ds = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
            state.tasks.forEach(t => { state.grid[`${ds}-${t.id}`] = true; });
          }
          helpers.checkAndTriggerWeeklySuccess();
          await sleep(30);
          const success = document.querySelector('.notif-modal');
          assert(success && success.textContent.includes('WEEKLY SUCCESS'), "A weekly win shows the success notice");
          success.querySelector('.notif-close-btn').click();
          await sleep(60);
          assert(confirmEl.classList.contains('hidden'), "Closing the success notice does NOT open 'Start New Training Week?'");
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          assert(helpers.maybePromptNewWeek() === false && confirmEl.classList.contains('hidden'), "Mid-week (even after a win) the new-week prompt stays away");

          // Once the next week has begun, still no automatic prompt (owner 2026-12-07);
          // the pill's dialog offers the new Mega cycle for a won 4th week.
          const back = new Date(state.weekStartDate + 'T00:00:00');
          back.setDate(back.getDate() - 7);
          state.weekStartDate = `${back.getFullYear()}-${String(back.getMonth() + 1).padStart(2, '0')}-${String(back.getDate()).padStart(2, '0')}`;
          state.weeklyClaimed = true;
          state.megaWeeks = 3;
          document.querySelectorAll('.modal:not(.hidden)').forEach(m => m.classList.add('hidden'));
          assert(helpers.isNewWeekDue() === true, "The week is over");
          assert(helpers.maybePromptNewWeek() === false && confirmEl.classList.contains('hidden'), "After the week ends nothing pops up by itself");
          assert(helpers.openStartNewWeekConfirm() === true && !confirmEl.classList.contains('hidden'), `The pill's dialog opens on request (week ${state.weekStartDate})`);
          assert(document.getElementById('confirm-title').textContent === 'Start New Mega Cycle? 👑', "A won 4th week offers the new Mega cycle");
          document.getElementById('confirm-no-btn').click();
          await sleep(30);
          assert(confirmEl.classList.contains('hidden') && state.megaWeeks === 3, "Not Yet changes nothing");
        } finally {
          helpers.resetNewWeekPrompt();
          confirmEl.classList.add('hidden');
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          helpers.resetState();
          await sleep(30);
        }
      }

      // 122. Exception Mode locks week navigation (exceptions are for the current week only).
      if (__shouldRun('122')) {
        console.log("Running Test Case 122: Exception Mode disables Prev/Next instead of silently exiting...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const state = window.__app_state__;
        const layout = document.querySelector('.layout-container');
        const prevBtn = document.getElementById('prev-week-btn');
        const nextBtn = document.getElementById('next-week-btn');
        try {
          // Give the child an archived week so Prev would normally be enabled.
          const back = new Date(state.weekStartDate + 'T00:00:00');
          back.setDate(back.getDate() - 7);
          const lastStart = `${back.getFullYear()}-${String(back.getMonth() + 1).padStart(2, '0')}-${String(back.getDate()).padStart(2, '0')}`;
          state.weeklyHistory = { [lastStart]: { weekStartDay: state.weekStartDay, weeklyClaimed: false, badgeId: 7, xpEarned: 0, megaWeeks: 0 } };
          helpers.renderState(true);
          await sleep(30);
          assert(!prevBtn.disabled, "Outside Exception Mode, Prev is available when a past week exists");

          document.getElementById('exceptions-btn').click();
          await sleep(30);
          assert(layout.classList.contains('exception-mode'), "Set Exceptions enters Exception Mode");
          assert(prevBtn.disabled && nextBtn.disabled, "Prev and Next are disabled in Exception Mode");
          assert(prevBtn.title.includes('this week only'), `Prev says why it is locked (got "${prevBtn.title}")`);
          prevBtn.click();
          await sleep(30);
          assert(layout.classList.contains('exception-mode'), "Clicking Prev does not exit Exception Mode");

          document.getElementById('exceptions-done-btn').click();
          await sleep(30);
          assert(!layout.classList.contains('exception-mode') && !prevBtn.disabled && prevBtn.title === '', "Done restores Prev");
        } finally {
          if (layout.classList.contains('exception-mode')) document.getElementById('exceptions-done-btn').click();
          helpers.resetState();
          await sleep(30);
        }
      }

      // 123. Future Edits is remembered per device on the local test site only.
      if (__shouldRun('123')) {
        console.log("Running Test Case 123: Future Edits switch survives reloads on the local test site only...");
        const helpers = window.__test_helpers__;
        const cb = document.getElementById('debug-allow-future-edits');
        const saved = window.__mock_allow_future_edits__;
        try {
          localStorage.removeItem('kpc_debug_future_edits');
          cb.checked = true;
          cb.dispatchEvent(new Event('change'));
          await sleep(20);
          const local = helpers.isLocalTestSite();
          assert(helpers.isFutureEditsRemembered() === local,
            `Turning it on is remembered only on the local test site (local=${local}, remembered=${helpers.isFutureEditsRemembered()})`);
          if (local) {
            const banner = document.getElementById('env-banner');
            assert(banner && banner.textContent.includes('Emulator'), "The local site shows its emulator banner");
          }
          cb.checked = false;
          cb.dispatchEvent(new Event('change'));
          await sleep(20);
          assert(helpers.isFutureEditsRemembered() === false && localStorage.getItem('kpc_debug_future_edits') === null, "Turning it off forgets it");
        } finally {
          localStorage.removeItem('kpc_debug_future_edits');
          window.__mock_allow_future_edits__ = saved;
          helpers.renderState(true);
          await sleep(20);
        }
      }

      // 124. Parent edits that complete a week award the badge (never revoke), and a
      //      past week whose goals are met after the fact shows "✅ Goal completed retroactively!"
      //      with a star badge — but never for an all-rest week (owner 2026-10-21).
      if (__shouldRun('124')) {
        console.log("Running Test Case 124: Exception Mode completion awards the badge; past 'Goal completed' star; all-rest weeks excluded...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const state = window.__app_state__;
        const fmt = dt => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
        const addDays = (s0, n) => { const d = new Date(s0 + 'T00:00:00'); d.setDate(d.getDate() + n); return fmt(d); };
        const layout = document.querySelector('.layout-container');
        try {
          state.reward = 'Ice cream';
          state.megaReward = 'Zoo trip';
          const cur = state.weekStartDate;
          for (let d = 0; d < 7; d++) state.tasks.forEach(t => { state.grid[`${addDays(cur, d)}-${t.id}`] = true; });
          const shortKey = `${addDays(cur, 0)}-piano`;
          state.grid[shortKey] = false;
          helpers.renderState(true);
          await sleep(30);
          assert(state.weeklyClaimed === false, "One activity short: the week is not won yet");

          // 1. Exception Mode: marking the missing day ✨ completes the week. Judged once at Done ✅ (D1).
          const shortCell = () => document.querySelector('input[data-day="0"][data-task="piano"]').closest('td.checkbox-cell');
          document.getElementById('exceptions-btn').click();
          await sleep(30);
          shortCell().click();
          await sleep(30);
          assert(state.excused[shortKey] === 'bonus', "The cell became a bonus task");
          assert(state.weeklyClaimed === false && !document.querySelector('.notif-modal'), "No award or pop-up mid-edit");
          document.getElementById('exceptions-done-btn').click();
          await sleep(40);
          assert(state.weeklyClaimed === true && state.collectedBadges.some(b => b.id === state.activeWeeklyBadgeId), "Done ✅ awards the badge when the exceptions completed the week");
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());

          // 2. Parent edits take badges back too (owner 2026-10-21): cycling to Required (unticked), then Done.
          document.getElementById('exceptions-btn').click();
          await sleep(30);
          shortCell().click(); // bonus -> rest
          await sleep(20);
          shortCell().click(); // rest -> required
          await sleep(20);
          assert(state.weeklyClaimed === true && !document.querySelector('.notif-modal'), "Still nothing mid-edit (no flip-flopping)");
          document.getElementById('exceptions-done-btn').click();
          await sleep(40);
          assert(state.excused[shortKey] === undefined && state.weeklyClaimed === false, "Done ✅ takes the badge back when the edits reopened the week");
          const locked = document.querySelector('.notif-modal.badge-locked-again');
          assert(locked && locked.textContent.includes('Piano Practice still needs 1 more check'), "The take-back notice names the activity and the real count");
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());

          // 2b. Saving Activities that would take the badge back asks first (D2).
          state.grid[shortKey] = true;
          helpers.checkAndTriggerWeeklySuccess();
          await sleep(30);
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          assert(state.weeklyClaimed === true, "Week won again");
          document.getElementById('admin-btn').click();
          await sleep(100);
          document.getElementById('password-input').value = helpers.ADMIN_PASSWORD;
          document.getElementById('password-submit-btn').click();
          await sleep(100);
          document.getElementById('admin-tab-tasks').click();
          await sleep(30);
          const tasksBefore = state.tasks.length;
          document.getElementById('admin-add-task-btn').click();
          const newRow = document.querySelector('#admin-tasks-list .admin-task-item[data-new="1"]');
          newRow.querySelector('.task-name-input').value = 'TC124 Swimming';
          document.getElementById('admin-save-tasks-btn').click();
          await sleep(60);
          const confirmEl = document.getElementById('confirm-modal');
          assert(!confirmEl.classList.contains('hidden') && document.getElementById('confirm-title').textContent.includes("Take back this week's badge"),
            "Saving an activity that would reopen a won week asks first");
          assert(confirmEl.textContent.includes('TC124 Swimming would still need'), "The warning says what the new activity would still need");
          assert(state.tasks.length === tasksBefore && state.weeklyClaimed === true, "Nothing is saved or taken back until the parent confirms");
          document.getElementById('confirm-no-btn').click();
          await sleep(30);
          assert(state.tasks.length === tasksBefore && state.weeklyClaimed === true, "Cancel keeps the activities and the badge");
          document.getElementById('admin-save-tasks-btn').click();
          await sleep(60);
          document.getElementById('confirm-yes-btn').click();
          await sleep(60);
          assert(state.tasks.some(t => t.name === 'TC124 Swimming') && state.weeklyClaimed === false, "Save anyway saves the activity and takes the badge back");
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          document.getElementById('admin-modal').classList.add('hidden');

          // 3. Past week: unwon but every goal met -> star badge + "✅ Goal completed retroactively!".
          const lastStart = addDays(cur, -7);
          state.weeklyHistory = { [lastStart]: { weekStartDay: state.weekStartDay, weeklyClaimed: false, badgeId: 7, xpEarned: 0, megaWeeks: 1 } };
          for (let d = 0; d < 7; d++) state.tasks.forEach(t => { state.grid[`${addDays(lastStart, d)}-${t.id}`] = true; });
          helpers.setViewingWeekStartDate(lastStart);
          helpers.renderState(true);
          await sleep(30);
          const slot = document.getElementById('weekly-badge-slot');
          assert(document.getElementById('badge-status').textContent === '✅ Goal completed retroactively!', `Badge status reads "✅ Goal completed retroactively!" (got "${document.getElementById('badge-status').textContent}")`);
          assert(slot.querySelector('.goal-completed-star svg') && slot.classList.contains('badge-theme-2') && !slot.querySelector('img'),
            "The slot shows a generic star on the week's colour theme, not a Pokémon");
          assert(document.getElementById('badge-status').title.includes("doesn't count toward the Mega Milestone") && slot.title.includes('Mega Milestone'),
            "Hovering the star or its text says it doesn't count toward the Mega Milestone");

          // 4. An all-rest past week never counts as completed.
          for (let d = 0; d < 7; d++) state.tasks.forEach(t => { const k = `${addDays(lastStart, d)}-${t.id}`; state.grid[k] = false; state.excused[k] = 'rest'; });
          assert(helpers.archivedWeekMeetsEveryGoal(lastStart) === false, "An all-rest week is never 'Goal completed'");
          helpers.renderState(true);
          await sleep(30);
          assert(document.getElementById('badge-status').textContent !== '✅ Goal completed retroactively!', "All-rest week keeps its normal badge text");
        } finally {
          if (layout.classList.contains('exception-mode')) document.getElementById('exceptions-done-btn').click();
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          helpers.resetState();
          await sleep(30);
        }
      }

      // 125. Deleting the only activity still short completes the week -> badge + visible
      //      celebration; the deleted activity stays on past weeks' charts (owner 2026-10-22).
      if (__shouldRun('125')) {
        console.log("Running Test Case 125: Deleting the short activity awards the badge; deleted activity stays in past weeks...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const state = window.__app_state__;
        const fmt = dt => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
        const addDays = (s0, n) => { const d = new Date(s0 + 'T00:00:00'); d.setDate(d.getDate() + n); return fmt(d); };
        try {
          state.reward = 'Ice cream';
          state.megaReward = 'Zoo trip';
          const cur = state.weekStartDate;
          const lastStart = addDays(cur, -7);
          state.weeklyHistory = { [lastStart]: { weekStartDay: state.weekStartDay, weeklyClaimed: false, badgeId: 7, xpEarned: 0, megaWeeks: 0 } };
          const target = state.tasks.find(t => t.id === 'reading') || state.tasks[state.tasks.length - 1];
          for (let d = 0; d < 7; d++) state.tasks.forEach(t => { state.grid[`${addDays(cur, d)}-${t.id}`] = true; });
          state.grid[`${addDays(cur, 6)}-${target.id}`] = false; // last day of the week, short
          helpers.renderState(true);
          await sleep(30);
          assert(state.weeklyClaimed === false, "One activity short: not won");

          document.getElementById('admin-btn').click();
          await sleep(100);
          document.getElementById('password-input').value = helpers.ADMIN_PASSWORD;
          document.getElementById('password-submit-btn').click();
          await sleep(100);
          document.getElementById('admin-tab-tasks').click();
          await sleep(30);
          document.querySelector(`#admin-tasks-list .admin-task-item[data-task-id="${target.id}"] .remove-task-btn`).click();
          await sleep(50);
          if (!document.getElementById('confirm-modal').classList.contains('hidden')) {
            document.getElementById('confirm-yes-btn').click();
            await sleep(50);
          }
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          document.getElementById('admin-save-tasks-btn').click();
          await sleep(120);
          const deleted = state.tasks.find(t => t.id === target.id);
          assert(deleted && deleted.active === false && !!deleted.deletedAt, "The activity was soft-deleted");
          const today = fmt(new Date());
          const lastDayShort = `${addDays(cur, 6)}`;
          if (lastDayShort >= today) {
            assert(state.weeklyClaimed === true, "Deleting the only short activity completes the week and awards the badge");
            const success = [...document.querySelectorAll('.notif-modal')].find(n => n.textContent.includes('WEEKLY SUCCESS'));
            assert(success, "The weekly-success celebration opens");
            const btn = success.querySelector('.notif-close-btn');
            const r = btn.getBoundingClientRect();
            const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            assert(top && success.contains(top), `The celebration is on top of Admin, not hidden behind it (top: ${top && (top.id || top.className)})`);
          }
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          document.getElementById('admin-modal').classList.add('hidden');

          // History-accurate: the deleted activity still shows on last week's chart, even with 0 ticks there.
          helpers.setViewingWeekStartDate(lastStart);
          helpers.renderState(true);
          await sleep(30);
          assert(document.querySelector(`#grid-tbody tr.task-row[data-task="${target.id}"]`), "The deleted activity stays on last week's chart");
        } finally {
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          document.getElementById('admin-modal').classList.add('hidden');
          helpers.resetState();
          await sleep(30);
        }
      }

      // 126. State 7 "Not on the plan": striped cell + dash (no Pokéball), parent tooltip,
      //      a ticked removal day still counts, Goal counts only on-plan days, inert in
      //      Exception Mode (owner 2026-10-22).
      if (__shouldRun('126')) {
        console.log("Running Test Case 126: 'Not on the plan' cells (State 7) look, tooltip, counting and inertness...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const state = window.__app_state__;
        const fmt = dt => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
        const addDays = (s0, n) => { const d = new Date(s0 + 'T00:00:00'); d.setDate(d.getDate() + n); return fmt(d); };
        const layout = document.querySelector('.layout-container');
        try {
          const cur = state.weekStartDate;
          const task = state.tasks[0];
          // Removed on column 3; columns 0..3 ticked (incl. the removal day), 4..6 ticked too (test data only).
          task.active = false;
          task.deletedAt = addDays(cur, 3);
          for (let d = 0; d < 7; d++) state.grid[`${addDays(cur, d)}-${task.id}`] = true;
          helpers.renderState(true);
          await sleep(30);
          const cellAt = d => document.querySelector(`input[data-day="${d}"][data-task="${task.id}"]`).closest('td.checkbox-cell');

          const off = cellAt(5);
          assert(off.classList.contains('out-of-range-cell'), "A day after removal is off the plan");
          assert(getComputedStyle(off.querySelector('.pokeball-checkbox')).display === 'none', "Off-plan cells show no Pokéball");
          const dash = getComputedStyle(off, '::after');
          assert(dash.width === '16px' && dash.height === '4px', `Off-plan cells show the muted dash (got ${dash.width}×${dash.height})`);
          assert(getComputedStyle(off).backgroundImage.includes('repeating-linear-gradient'), "Off-plan cells use the striped 'doesn't count' background");
          assert(off.title.includes('was removed on') && off.title.includes('not required from this day'), `Parent tooltip explains it (got "${off.title}")`);

          const removalDay = cellAt(3);
          assert(!removalDay.classList.contains('out-of-range-cell') && getComputedStyle(removalDay.querySelector('.pokeball-checkbox')).display !== 'none',
            "A removal day the child already ticked keeps its Pokéball");
          state.grid[`${addDays(cur, 3)}-${task.id}`] = false;
          helpers.renderState(true);
          await sleep(30);
          assert(cellAt(3).classList.contains('out-of-range-cell'), "An unticked removal day is off the plan");
          state.grid[`${addDays(cur, 3)}-${task.id}`] = true;
          helpers.renderState(true);
          await sleep(30);

          const goal = document.querySelector(`#grid-tbody td.task-total-cell[data-task="${task.id}"]`).textContent.trim();
          assert(goal.startsWith('4 / 4'), `Goal counts only on-plan days (expected 4 / 4, got "${goal}")`);

          // Inert in Exception Mode.
          document.getElementById('exceptions-btn').click();
          await sleep(30);
          cellAt(5).click();
          await sleep(20);
          assert(state.excused[`${addDays(cur, 5)}-${task.id}`] === undefined, "Exception Mode can't cycle an off-plan cell");
          document.getElementById('exceptions-done-btn').click();
          await sleep(30);
        } finally {
          if (layout.classList.contains('exception-mode')) document.getElementById('exceptions-done-btn').click();
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          helpers.resetState();
          await sleep(30);
        }
      }

      // 127. Unicorn & Princess Sparkle Theme (docs/prd_unicorn_princess_theme.md §6)
      if (__shouldRun('127')) {
        console.log("Running Test Case 127: Unicorn & Princess Sparkle Theme (state.theme, Heart/Crown checkboxes, copy reskin)...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const state = window.__app_state__;
        const fmt = dt => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
        const addDays = (s0, n) => { const d = new Date(s0 + 'T00:00:00'); d.setDate(d.getDate() + n); return fmt(d); };
        const ballBg = el => getComputedStyle(el).backgroundImage;
        try {
          state.reward = 'Sticker Pack'; // ticks are blocked until both rewards are chosen
          state.megaReward = 'Unicorn Plush';
          // 1. Default & diagnostics self-heal.
          assert(state.theme === 'pokemon', `Default theme should be 'pokemon' (got ${state.theme})`);
          assert(document.body.dataset.theme === 'pokemon', "body[data-theme] defaults to 'pokemon'");
          assert(document.querySelector('.game-header .title').textContent.includes('Pokémon Training'), "Pokémon title by default");
          state.theme = 'invalid';
          StateModule.runStateDiagnostics();
          assert(state.theme === 'pokemon', "runStateDiagnostics heals an invalid theme to 'pokemon'");

          // 2. Admin › Settings select auto-saves with inline 'Saved ✓'.
          document.getElementById('admin-btn').click();
          await sleep(80);
          document.getElementById('password-input').value = helpers.ADMIN_PASSWORD;
          document.getElementById('password-submit-btn').click();
          await sleep(80);
          const themeSelect = document.getElementById('admin-theme-select');
          assert(themeSelect && themeSelect.closest('#admin-pane-today'), "#admin-theme-select lives in Admin › Settings");
          assert(themeSelect.value === 'pokemon', "Theme select opens on Pokémon Training");
          themeSelect.value = 'unicorn';
          themeSelect.dispatchEvent(new Event('change', { bubbles: true }));
          await sleep(40);
          assert(state.theme === 'unicorn', "Selecting Unicorn & Princess updates state.theme");
          assert(document.body.dataset.theme === 'unicorn', "body[data-theme] switches to 'unicorn'");
          const savedBadge = themeSelect.closest('.adm-card').querySelector('[data-admin-saved-status]');
          assert(savedBadge && savedBadge.classList.contains('is-visible'), "Theme change flashes inline 'Saved ✓'");

          // 5b. Parent quarantine: Admin primary stays Poké Blue.
          const exceptionsBtn = document.getElementById('exceptions-btn');
          const adminPrimaryBg = getComputedStyle(exceptionsBtn).backgroundColor;
          assert(adminPrimaryBg === 'rgb(42, 113, 208)', `Admin primary keeps Poké Blue in the unicorn theme (got ${adminPrimaryBg})`);
          const adminContent = document.querySelector('#admin-modal .modal-content');
          assert(adminContent && getComputedStyle(adminContent).borderRadius !== '26px', "Admin modal is not reskinned by the kid panel tokens");
          document.getElementById('close-admin-modal-btn').click();
          await sleep(40);

          // 3. Copy reskin keeps the child's name.
          const title = document.querySelector('.game-header .title');
          assert(title.textContent.includes('Royal Unicorn Chart'), `Title reskinned (got "${title.textContent}")`);
          assert(title.querySelector('.trainer-name-label') && title.querySelector('.trainer-name-label').textContent.length > 0, "Title keeps .trainer-name-label");
          assert(document.querySelector('.trainer-title').textContent.includes('PRINCESS'), "Trainer eyebrow reads PRINCESS");
          assert(document.querySelector('.trainer-title .trainer-name-label').textContent.length > 0, "Trainer eyebrow keeps the child's name");
          assert(document.querySelector('.badge-title').textContent === "THIS WEEK'S BADGE", "Badge card title reskinned to THIS WEEK'S BADGE");
          assert(document.querySelector('.mega-title').textContent.includes('MEGA MILESTONE PROGRESS'), "Mega title keeps MEGA MILESTONE PROGRESS");
          assert(document.getElementById('task-col-header-label').textContent === 'ROYAL QUEST', "Task column header reskinned");
          assert(document.getElementById('change-partner-btn').textContent === 'Change Partner', "Change Partner keeps the app-wide 'Partner' wording in every theme");
          assert(document.querySelector('.shop-title').textContent.includes('Magical Partner Shop'), "Shop title reskinned to Magical Partner Shop");
          assert(document.getElementById('guide-subtitle-tail').textContent.includes('sparkle heart'), "Guide subtitle reskinned");
          assert(document.getElementById('open-badges-btn').textContent === 'Badge Case', "Badge case button reads Badge Case");

          // 3b. Shared token skin (PRD §10): Pastel Castle sky, borderless 26px panels, plum title, amethyst kid buttons.
          assert(getComputedStyle(document.body).backgroundImage.includes('rgb(249, 168, 212)'), "Unicorn sky gradient starts at blush #f9a8d4");
          const panel = getComputedStyle(document.querySelector('.chart-container'));
          assert(panel.borderTopWidth === '0px' && panel.borderTopLeftRadius === '26px' && panel.backgroundColor === 'rgb(255, 255, 255)',
            `Chart sits in a borderless white 26px panel (border=${panel.borderTopWidth}, radius=${panel.borderTopLeftRadius})`);
          assert(getComputedStyle(document.querySelector('.app-container')).borderTopWidth === '0px', "No outer charcoal frame");
          assert(getComputedStyle(document.querySelector('.game-header .title')).color === 'rgb(74, 29, 102)', "Unicorn title is plum #4a1d66");
          assert(getComputedStyle(document.getElementById('switch-profile-btn')).color === 'rgb(107, 33, 168)' && getComputedStyle(document.getElementById('switch-profile-btn')).backgroundColor === 'rgb(243, 232, 255)', "Footer buttons are quiet lavender pills with amethyst ink");
          const uniDue = getComputedStyle(document.getElementById('reset-btn'));
          assert(uniDue.color === 'rgb(255, 255, 255)' && uniDue.backgroundColor === 'rgb(219, 39, 119)', `Unicorn Reset Week uses white on raspberry (got ${uniDue.color} on ${uniDue.backgroundColor})`);

          // 4. Heart & Royal Crown checkboxes keep the 36×36 footprint.
          const normalInput = document.querySelector('#grid-tbody td.checkbox-cell.active-column:not(.excused-cell) input[data-day][data-task]:not(:disabled)');
          assert(normalInput, "Found an enabled normal cell in the active column");
          const day = parseInt(normalInput.dataset.day, 10);
          const dateStr = getDateOfColumn(state.weekStartDate, day);
          const ball = () => document.querySelector(`#grid-tbody input[data-day="${day}"][data-task="${normalInput.dataset.task}"] + .pokeball`);
          const uncheckedBg = ballBg(ball());
          assert(uncheckedBg.includes('svg'), "Unchecked cell shows the dormant heart SVG");
          const r1 = ball().getBoundingClientRect();
          assert(Math.round(r1.width) === 36 && Math.round(r1.height) === 36, `Heart keeps the 36×36 footprint (got ${r1.width}×${r1.height})`);
          assert(getComputedStyle(ball(), '::before').display === 'none', "Pokéball hemispheres are hidden in the unicorn theme");
          const inst = state.activePartnerInstanceId;
          const xpBefore = state.partnersData[inst].xp;
          normalInput.click();
          await sleep(100);
          assert(state.grid[`${dateStr}-${normalInput.dataset.task}`] === true, `Ticking a heart records the check (${dateStr}-${normalInput.dataset.task})`);
          const checkedBg = ballBg(ball());
          assert(checkedBg.includes('svg') && checkedBg !== uncheckedBg, "Checked cell swaps to the glowing royal heart SVG");
          const xpAfter = state.partnersData[inst].xp;
          assert(xpAfter === (xpBefore + helpers.XP_PER_TASK) % 100 || xpAfter > xpBefore, `Shared XP math: +${helpers.XP_PER_TASK} XP (from ${xpBefore} to ${xpAfter})`);

          const otherTask = state.tasks.find(t => t.id !== normalInput.dataset.task && document.querySelector(`#grid-tbody input[data-day="${day}"][data-task="${t.id}"]`));
          assert(otherTask, "Found a second task to mark as bonus");
          state.excused[`${dateStr}-${otherTask.id}`] = 'bonus';
          saveState();
          helpers.renderState(true);
          await sleep(50);
          const bonusInput = document.querySelector(`#grid-tbody input[data-day="${day}"][data-task="${otherTask.id}"]`);
          const bonusBall = () => document.querySelector(`#grid-tbody input[data-day="${day}"][data-task="${otherTask.id}"] + .pokeball`);
          assert(getComputedStyle(bonusBall()).borderTopColor === 'rgb(147, 51, 234)', `Unchecked bonus uses the Royal Purple dashed ring (got ${getComputedStyle(bonusBall()).borderTopColor})`);
          bonusInput.click();
          await sleep(100);
          const crownBg = ballBg(bonusBall());
          assert(crownBg.includes('svg') && crownBg.includes('facc15'), "Checked bonus renders the Royal Crown medallion, not the Great Ball");
          assert(!crownBg.includes('ef4444'), "Great Ball artwork (scarlet capsules) is not shown in the unicorn theme");
          const r2 = bonusBall().getBoundingClientRect();
          assert(Math.round(r2.width) === 36 && Math.round(r2.height) === 36, `Crown keeps the 36×36 footprint (got ${r2.width}×${r2.height})`);

          // 5. Contrast: active day header keeps dark text (Rule 13B).
          const activeHeader = document.querySelector('.day-header[data-column-state^="active_"]');
          assert(activeHeader, "An active day header exists");
          activeHeader.getAnimations().forEach(an => an.finish()); // .day-header has a 0.2s color transition
          assert(getComputedStyle(activeHeader).color === 'rgb(30, 41, 59)', `Active header text stays Dark Charcoal (got ${getComputedStyle(activeHeader).color})`);

          // 6. Theme survives a progress reset; switching back is lossless.
          const wiped = StateModule.buildWipedChildState(state);
          assert(wiped.theme === 'unicorn', "buildWipedChildState preserves theme");
          assert(StateModule.WIPE_PRESERVED_KEYS.includes('theme'), "WIPE_PRESERVED_KEYS includes theme");

          // 6b. Modal Theme Alignment (Q1–Q4): kid modals use 26px borderless panels & theme copy;
          //     Star Vault keeps Cosmic Nebula; Profile Switcher & Add Profile carry zero inline styles.
          const kidModalShells = [
            '#partner-modal .modal-content',
            '#partner-showcase-modal .partner-showcase-content',
            '#vault-modal .vault-modal-content',
            '#pokemon-shop-modal .modal-content',
            '#badges-modal .badges-modal-content',
            '#guide-modal .guide-modal-content',
            '#level-up-modal .modal-content'
          ];
          kidModalShells.forEach(sel => {
            const el = document.querySelector(sel);
            const cs = getComputedStyle(el);
            // Scrolling shells carry a 12px *transparent* top/bottom border that keeps the
            // scrollbar out of the corners (TC141); it is invisible, so it still counts as borderless.
            const invisibleTop = cs.borderTopWidth === '0px' || cs.borderTopColor === 'transparent' || /rgba\(\d+, \d+, \d+, 0\)/.test(cs.borderTopColor);
            assert(cs.borderTopLeftRadius === '26px' && invisibleTop && cs.borderLeftWidth === '0px',
              `${sel} must use 26px borderless panel in Unicorn theme (got radius=${cs.borderTopLeftRadius}, border=${cs.borderTopWidth} ${cs.borderTopColor}, left=${cs.borderLeftWidth})`);
          });
          assert(document.getElementById('showcase-role-label').textContent === 'PRINCESS', "Showcase eyebrow switches to PRINCESS in Unicorn theme");
          assert(document.getElementById('showcase-ok-btn').textContent === "Let's Go Sparkle! ✨", "Showcase CTA switches to Let's Go Sparkle! ✨ in Unicorn theme");
          assert(document.getElementById('badges-title-suffix').textContent === "'s Royal Badge Case", "Badge Case title suffix switches to 's Royal Badge Case in Unicorn theme");
          assert(document.getElementById('badges-collected-word').textContent === 'Badge' || document.getElementById('badges-collected-word').textContent === 'Badges', "Badge Case count word switches to Badge(s) in Unicorn theme");
          const vaultCabUni = getComputedStyle(document.querySelector('#vault-modal .vault-grid-container')).backgroundImage;
          assert(vaultCabUni.includes('rgb(30, 27, 75)') && vaultCabUni.includes('rgb(15, 23, 42)'), "Star Vault inner cabinet keeps Cosmic Nebula in Unicorn theme (Q2)");

          // Shop dropdowns: custom chevron (appearance: none), 16px left / 38px right padding, equal horizontal distribution
          const shopModalEl = document.getElementById('pokemon-shop-modal');
          shopModalEl.classList.remove('hidden');
          const sType = document.getElementById('shop-filter-type');
          const sCost = document.getElementById('shop-filter-cost');
          const sSort = document.getElementById('shop-sort-by');
          const csType = getComputedStyle(sType);
          assert(csType.appearance === 'none' && csType.paddingLeft === '16px' && csType.paddingRight === '38px',
            `Shop dropdowns use custom chevron with 16px left and 38px right padding (got appearance=${csType.appearance}, pl=${csType.paddingLeft}, pr=${csType.paddingRight})`);
          const rType = sType.getBoundingClientRect();
          const rCost = sCost.getBoundingClientRect();
          const rSort = sSort.getBoundingClientRect();
          assert(Math.abs(rType.width - rCost.width) <= 2 && Math.abs(rCost.width - rSort.width) <= 2,
            `Shop dropdowns distribute equally across the horizontal bar (widths: ${Math.round(rType.width)}, ${Math.round(rCost.width)}, ${Math.round(rSort.width)})`);
          shopModalEl.classList.add('hidden');

          const profileSelectModalEl = document.getElementById('profile-select-modal');
          const addProfileModalEl = document.getElementById('add-profile-modal');
          assert(profileSelectModalEl.querySelectorAll('[style]').length === 0 && !profileSelectModalEl.hasAttribute('style'),
            "#profile-select-modal must have zero inline styles (UX Rule 8)");
          assert(addProfileModalEl.querySelectorAll('[style]').length === 0 && !addProfileModalEl.hasAttribute('style'),
            "#add-profile-modal must have zero inline styles (UX Rule 8)");
          const addProfileContentCs = getComputedStyle(addProfileModalEl.querySelector('.add-profile-content'));
          // The partner picker is only filled once the Add Child sheet has opened (behind
          // the Parent PIN). If no earlier test opened it, measure a stand-in icon so this
          // CSS check also passes on its own (`node run_headless_tests.js 127`).
          let stubPickerImg = null;
          if (!addProfileModalEl.querySelector('.icon-picker-img')) {
            stubPickerImg = document.createElement('img');
            stubPickerImg.className = 'icon-picker-img';
            document.getElementById('new-profile-icon-picker').appendChild(stubPickerImg);
          }
          const iconPickerImgEl = addProfileModalEl.querySelector('.icon-picker-img');
          const iconPickerImgCs = iconPickerImgEl ? getComputedStyle(iconPickerImgEl) : null;
          assert(addProfileContentCs.maxWidth === '680px',
            `Add Child modal widens to 680px for easier partner browsing (got ${addProfileContentCs.maxWidth})`);
          assert(iconPickerImgCs && parseFloat(iconPickerImgCs.width) >= 64,
            `Add Child partner icons are enlarged for easy browsing (got ${iconPickerImgCs && iconPickerImgCs.width})`);
          if (stubPickerImg) stubPickerImg.remove();

          const gridSnapshot = JSON.stringify(state.grid);
          const xpSnapshot = state.partnersData[inst].xp;
          state.theme = 'pokemon';
          helpers.renderState(true);
          await sleep(30);
          assert(document.body.dataset.theme === 'pokemon' && document.querySelector('.game-header .title').textContent.includes('Pokémon Training'), "Switching back restores Pokémon copy");
          assert(document.querySelector('.trainer-title').textContent.includes('TRAINER'), "Trainer eyebrow restored");
          assert(document.getElementById('showcase-role-label').textContent === 'TRAINER', "Showcase eyebrow restored to TRAINER");
          assert(document.getElementById('showcase-ok-btn').textContent === "Let's Go Train! 🚀", "Showcase CTA restored to Let's Go Train! 🚀");
          assert(document.getElementById('badges-collected-word').textContent.includes('Gym Badge'), "Badge Case count word restored to Gym Badge(s)");
          // Pokémon Center skin (both kids' default): sky-blue backdrop, white title, readable kid buttons.
          assert(getComputedStyle(document.body).backgroundImage.includes('rgb(79, 179, 255)'), "Pokémon sky gradient starts at #4fb3ff");
          assert(getComputedStyle(document.querySelector('.game-header .title')).color === 'rgb(255, 255, 255)', "Pokémon title is white on the sky");
          const switchCs = getComputedStyle(document.getElementById('switch-profile-btn'));
          assert(switchCs.color === 'rgb(29, 78, 216)' && switchCs.backgroundColor === 'rgb(238, 245, 255)', `Footer buttons are quiet tinted pills with #1d4ed8 ink (got ${switchCs.color} on ${switchCs.backgroundColor})`);
          const resetBtn = getComputedStyle(document.getElementById('reset-btn'));
          assert(resetBtn.color === 'rgb(67, 20, 7)' && resetBtn.backgroundColor === 'rgb(251, 146, 60)', `Reset Week uses dark text on bold orange (got ${resetBtn.color} on ${resetBtn.backgroundColor})`);
          assert(JSON.stringify(state.grid) === gridSnapshot && state.partnersData[inst].xp === xpSnapshot, "Theme switch never alters grid or XP");
        } finally {
          state.theme = 'pokemon';
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          helpers.resetState();
          await sleep(30);
        }
      }

      // 128. Simplified "Today Focus" Chart Style (Big Buttons — Under 5)
      //      (docs/prd_simplified_chart_style.md; TC127 reserved for Unicorn Theme).
      if (__shouldRun('128')) {
        console.log("Running Test Case 128: Simplified 'Today Focus' Chart Style (Big Buttons)...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const state = window.__app_state__;
        const fmt = dt => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
        const addDays = (s0, n) => { const d = new Date(s0 + 'T00:00:00'); d.setDate(d.getDate() + n); return fmt(d); };
        const layout = document.querySelector('.layout-container');
        const chartContainer = document.querySelector('.chart-container');
        const gridWrapper = chartContainer.querySelector('.grid-scroll-wrapper');
        const simplifiedView = document.getElementById('simplified-today-view');
        const stripEl = document.getElementById('simplified-day-strip');
        const cardsListEl = document.getElementById('simplified-cards-list');
        try {
          state.reward = 'Sticker Pack';
          state.megaReward = 'Unicorn Plush';

          // 1. Default state & diagnostics fallback + WIPE_PRESERVED_KEYS.
          assert(state.chartStyle === 'standard', `Default chartStyle should be 'standard' (got ${state.chartStyle})`);
          assert(chartContainer.dataset.chartStyle === 'standard', "chart-container dataset.chartStyle defaults to 'standard'");
          assert(getComputedStyle(gridWrapper).display !== 'none', "Standard mode displays .grid-scroll-wrapper");
          assert(getComputedStyle(simplifiedView).display === 'none', "Standard mode hides #simplified-today-view");

          state.chartStyle = 'invalid-style';
          StateModule.runStateDiagnostics();
          assert(state.chartStyle === 'standard', "runStateDiagnostics normalizes invalid chartStyle to 'standard'");
          assert(StateModule.WIPE_PRESERVED_KEYS.includes('chartStyle'), "WIPE_PRESERVED_KEYS preserves chartStyle across progress resets");

          // 2. Admin Panel -> Activities tab: live segmented radio control auto-saves with 'Saved ✓'.
          document.getElementById('admin-btn').click();
          await sleep(80);
          document.getElementById('password-input').value = helpers.ADMIN_PASSWORD;
          document.getElementById('password-submit-btn').click();
          await sleep(80);
          document.getElementById('admin-tab-today').click();
          await sleep(30);

          const styleCard = document.getElementById('admin-chart-style-placeholder');
          const standardRadio = styleCard.querySelector('input[value="standard"]');
          const bigRadio = styleCard.querySelector('input[value="big-buttons"]');
          assert(standardRadio.checked && !bigRadio.checked, "Admin opens with Standard selected");
          bigRadio.click();
          await sleep(40);
          assert(state.chartStyle === 'big-buttons' && bigRadio.checked, "Selecting Big Buttons updates state.chartStyle immediately");
          const savedBadge = styleCard.closest('.adm-card').querySelector('[data-admin-saved-status]');
          assert(savedBadge && savedBadge.classList.contains('is-visible'), "Selecting a chart style flashes inline 'Saved ✓'");
          document.getElementById('close-admin-modal-btn').click();
          await sleep(40);

          // 3. View switching & zero inline styles (UX Rule 8).
          assert(chartContainer.dataset.chartStyle === 'big-buttons', "chart-container reflects data-chart-style='big-buttons'");
          assert(getComputedStyle(gridWrapper).display === 'none', "Big Buttons mode hides .grid-scroll-wrapper in normal child view");
          assert(getComputedStyle(simplifiedView).display === 'flex', "Big Buttons mode displays #simplified-today-view");
          assert(simplifiedView.querySelectorAll('[style]').length === 0, "#simplified-today-view must have zero inline styles (UX Rule 8)");

          // 4. 7-Day Star Strip & Chromatic Archetypes (UX Rules 13B & 15).
          const pills = [...stripEl.querySelectorAll('.simplified-day-pill')];
          assert(pills.length === 7, `7-day star strip renders 7 day pills (got ${pills.length})`);
          const activePill = pills.find(p => (p.dataset.columnState || '').startsWith('active_'));
          assert(activePill !== undefined, "Exactly one day pill has an active_* column state");
          const activeStyles = getComputedStyle(activePill);
          assert(activeStyles.color === 'rgb(30, 41, 59)', `Active day pill text must be Dark Charcoal #1e293b (UX Rule 13B, got ${activeStyles.color})`);
          pills.forEach(p => {
            const visibleText = p.querySelector('.simplified-pill-star').textContent.replace(/[🌟☆❌💤➖]/gu, '').trim();
            assert(visibleText === '', `Day pill star slot must contain only clean icons, no fractional text (UX Rule 15, got "${visibleText}")`);
          });

          // 5. Floating Stadium Pill Task Cards (Zero Black Borders & Zero Task-Specific Week Counters).
          assert(document.getElementById('simplified-day-subtitle') === null && !/\d+\s+of\s+\d+\s+done/i.test(simplifiedView.querySelector('.simplified-day-banner').textContent),
            "Big Buttons header omits 'X of Y done' counter next to day title");
          // 4b. Vault treasure tile at the end of the star ribbon (Option B); no Guide button, no star count.
          const vaultTile = document.getElementById('open-vault-simplified-btn');
          assert(vaultTile && vaultTile.classList.contains('simplified-vault-tile') && vaultTile.parentElement.classList.contains('simplified-week-row'),
            "Vault tile sits in .simplified-week-row next to the star strip");
          assert(vaultTile.previousElementSibling === stripEl && !stripEl.contains(vaultTile), "Vault tile follows the strip, outside the day tablist");
          assert(!/\d/.test(vaultTile.textContent), `Vault tile shows no star count (got "${vaultTile.textContent.trim()}")`);
          const vaultStyles = getComputedStyle(vaultTile);
          assert(vaultTile.querySelector('.simplified-vault-icon svg') && !vaultTile.textContent.includes('⭐') && !vaultTile.textContent.includes('💰'),
            "Vault tile uses an SVG icon (no emoji)");
          // Pokémon Center skin (PRD §10.7): deep-blue gem tile with a blue lip, never a charcoal edge.
          assert(vaultStyles.borderTopWidth === '0px' && vaultStyles.backgroundImage.includes('rgb(29, 78, 216)'),
            `Vault tile is a borderless deep-blue gem (border=${vaultStyles.borderTopWidth}, bg=${vaultStyles.backgroundImage.slice(0, 120)})`);
          assert(/rgb\(30, 58, 138\) 0px 3px 0px/.test(vaultStyles.boxShadow) && !vaultStyles.boxShadow.includes('rgb(45, 55, 72)'),
            `Vault lip is navy, not a charcoal edge (shadow=${vaultStyles.boxShadow})`);
          assert(getComputedStyle(vaultTile.querySelector('.simplified-vault-icon')).backgroundImage.includes('svg'), "Vault icon is the theme's gem SVG");
          assert(vaultTile.querySelector('.simplified-vault-label').textContent === 'Vault', "Pokémon Vault label");
          assert(vaultTile.getBoundingClientRect().height >= 52, `Vault tile is a kid-sized target (h=${vaultTile.getBoundingClientRect().height})`);
          assert(document.getElementById('open-guide-simplified-btn') === null && simplifiedView.querySelector('.simplified-header-chip') === null,
            "Big Buttons view has no Guide button or header chips");
          const activeTasks = state.tasks.filter(t => helpers.isTaskActiveInWeek(t, state.weekStartDate));
          const cards = [...cardsListEl.querySelectorAll('.simplified-task-card')];
          assert(cards.length === activeTasks.length && cards.length > 0, `Renders one stadium pill card per active task (${cards.length})`);
          const firstCard = cards[0];
          const firstTask = activeTasks[0];
          const cardStyles = getComputedStyle(firstCard);
          assert(parseFloat(cardStyles.borderTopLeftRadius) >= 500 && cardStyles.borderTopWidth === '0px',
            `Floating Stadium Pill must be borderless with stadium radius (got radius=${cardStyles.borderTopLeftRadius}, border=${cardStyles.borderTopWidth})`);
          assert(cardStyles.backgroundColor === 'rgb(255, 255, 255)' && /rgb\(156, 194, 242\) 0px 5px 0px/.test(cardStyles.boxShadow),
            `To-do card is white with the blue candy lip (bg=${cardStyles.backgroundColor}, shadow=${cardStyles.boxShadow})`);
          const jumboLabel = firstCard.querySelector('.simplified-jumbo-checkbox');
          const jumboRect = jumboLabel.getBoundingClientRect();
          assert(Math.round(jumboRect.width) >= 56 && Math.round(jumboRect.height) >= 56,
            `Catch Pokéball touch zone must be at least 56x56px (got ${jumboRect.width}x${jumboRect.height})`);
          const catchBall = firstCard.querySelector('input[type="checkbox"] + .pokeball.simplified-catch-ball');
          assert(catchBall && catchBall.getBoundingClientRect().width >= 56, "Unchecked card shows a jumbo catch Pokéball (Rule 14 matrix) instead of a text pill");
          const actionPill = firstCard.querySelector('.simplified-action-pill');
          assert(actionPill && actionPill.classList.contains('sr-only') && actionPill.textContent.trim() === 'Catch', `Action text is screen-reader only (got "${actionPill && actionPill.textContent}")`);
          assert(firstCard.querySelector('.simplified-card-concept') === null && !firstCard.querySelector('.simplified-card-info').textContent.includes(firstTask.concept || '@@none@@'),
            "Subtitle concept text is hidden from the card");
          assert(firstCard.getAttribute('title') === (firstTask.instructions || null), `Card hover shows the Task Guide instructions (got "${firstCard.getAttribute('title')}")`);
          const emojiBadge = firstCard.querySelector('.simplified-card-emoji');
          assert(emojiBadge.getBoundingClientRect().width >= 52 && emojiBadge.dataset.ring !== undefined, "Emoji badge is the hero cue with a type-colour ring");
          assert(document.getElementById('simplified-partner') === null, "Big Buttons banner has no partner sprite (redundant with the trainer card)");
          assert(firstCard.querySelector('.simplified-goal-dots') === null && !/\d+\s*(?:of|\/)\s*\d+\s*days/i.test(firstCard.textContent),
            "Big Buttons card omits task-specific weekly goal counters/dots so younger children focus on today's tasks");

          // 6. Ticking a stadium pill card updates state.grid, awards XP, updates action pill to '⭐ Done!', and syncs hidden table.
          const activeColIdx = parseInt(activePill.dataset.day, 10);
          const activeDateStr = addDays(state.weekStartDate, activeColIdx);
          const partner = state.partnersData[state.activePartnerInstanceId];
          const xpBefore = partner.level * 100 + partner.xp;
          const showerCalls = [];
          const origDailyCelebration = window.CelebrationEngine.triggerDailyCelebration;
          window.CelebrationEngine.triggerDailyCelebration = (...args) => { showerCalls.push(args); };
          const cardInput = firstCard.querySelector('input[type="checkbox"]');
          cardInput.click();
          await sleep(40);
          const xpAfter = partner.level * 100 + partner.xp;
          assert(state.grid[`${activeDateStr}-${firstTask.id}`] === true, "Ticking stadium pill card sets state.grid[date-task] = true");
          assert(xpAfter > xpBefore, "Ticking stadium pill card awards partner XP");
          const updatedCard = cardsListEl.querySelector(`.simplified-task-card[data-task="${firstTask.id}"]`);
          assert(updatedCard.classList.contains('is-checked') && updatedCard.querySelector('.simplified-action-pill').textContent.trim() === 'Caught!',
            "Checked stadium pill card is 'Caught!'");
          assert(updatedCard.querySelector('.simplified-catch-ball.just-caught'), "Freshly caught ball gets the wobble-wobble-click animation class");
          const caughtBallTop = getComputedStyle(updatedCard.querySelector('.simplified-catch-ball'), '::before').backgroundColor;
          assert(caughtBallTop === 'rgb(255, 60, 60)', `Caught ball top turns Pokémon red (Rule 14, got ${caughtBallTop})`);
          const doneBg = getComputedStyle(updatedCard).backgroundColor;
          assert(doneBg === 'rgb(254, 243, 199)', `Done card uses the warm #fef3c7 tile, not green (got ${doneBg})`);
          await sleep(520, true); // lastJustCheckedKey expires after 500ms (forced: not headless-scaled)
          helpers.renderState(false);
          await sleep(20);
          const settledCard = cardsListEl.querySelector(`.simplified-task-card[data-task="${firstTask.id}"]`);
          assert(settledCard.classList.contains('is-checked') && settledCard.querySelector('.simplified-catch-star') === null,
            "Caught cards carry no persistent star sticker (the catch uses a canvas star shower instead)");
          await sleep(450, true); // star shower fires once the 0.9s wobble lands
          window.CelebrationEngine.triggerDailyCelebration = origDailyCelebration;
          assert(showerCalls.some(args => args[0] === activeColIdx && args[1] > 0 && args[2] > 0),
            `A catch fires the canvas star shower from the ball (calls: ${JSON.stringify(showerCalls)})`);
          const tableInput = document.querySelector(`#grid-tbody input[data-day="${activeColIdx}"][data-task="${firstTask.id}"]`);
          assert(tableInput && tableInput.checked === true, "Hidden 7-day table checkbox stays synchronized");

          // 7. Bonus ✨ (+10 XP) & Rest Day 💤 states on stadium pill cards.
          const secondTask = activeTasks[1];
          state.excused[`${activeDateStr}-${secondTask.id}`] = 'bonus';
          const thirdTask = activeTasks[2];
          state.excused[`${activeDateStr}-${thirdTask.id}`] = 'rest';
          helpers.renderState(false);
          await sleep(30);
          const bonusCard = cardsListEl.querySelector(`.simplified-task-card[data-task="${secondTask.id}"]`);
          const restCard = cardsListEl.querySelector(`.simplified-task-card[data-task="${thirdTask.id}"]`);
          assert(bonusCard.classList.contains('is-bonus') && bonusCard.querySelector('.bonus-cell') && bonusCard.querySelector('.simplified-action-pill').textContent.trim() === 'Bonus',
            "Bonus task card has .is-bonus, .bonus-cell, and 'Bonus' action label");
          assert(restCard.classList.contains('is-rest') && restCard.querySelector('input[type="checkbox"]').disabled && restCard.querySelector('.simplified-action-pill').textContent.trim() === 'Rest day',
            "Rest Pass card is disabled in child mode with 'Rest day' action label");
          // Card tints never match the tray (PRD §10.7): bonus to-do stays white, rest is striped.
          assert(getComputedStyle(bonusCard).backgroundColor === 'rgb(255, 255, 255)', `Bonus to-do card is white, not sky blue (got ${getComputedStyle(bonusCard).backgroundColor})`);
          assert(getComputedStyle(restCard).backgroundImage.includes('repeating-linear-gradient'), "Rest card uses diagonal stripes");

          // 7b. Pastel Castle (U1) swaps only tokens: Jewel Box Vault, blush done tile, gold→blush today pill, ✨ day title.
          assert(document.getElementById('simplified-day-title').textContent.startsWith('⚡ '), "Pokémon Big Buttons day title starts with ⚡");
          state.theme = 'unicorn';
          helpers.renderState(false);
          await sleep(30);
          assert(document.getElementById('simplified-day-title').textContent.startsWith('✨ '), `Unicorn Big Buttons day title starts with ✨ (got "${document.getElementById('simplified-day-title').textContent}")`);
          const u1Vault = getComputedStyle(vaultTile);
          assert(u1Vault.backgroundImage.includes('rgb(168, 85, 247)') && /rgb\(88, 28, 135\) 0px 3px 0px/.test(u1Vault.boxShadow),
            `Unicorn Vault is the rose→amethyst gem tile (bg=${u1Vault.backgroundImage.slice(0, 120)})`);
          const u1VaultIcon = getComputedStyle(vaultTile.querySelector('.simplified-vault-icon')).backgroundImage;
          assert(u1VaultIcon.includes('M9%205.5h14') || u1VaultIcon.includes('M9 5.5h14'),
            "Unicorn Vault icon is the Faceted Crystal Diamond + Gold Sparkle (Option 1)");
          assert(vaultTile.querySelector('.simplified-vault-label').textContent === 'Vault', "Unicorn Vault label stays 'Vault' (matches the Star Vault modal)");
          const u1Done = cardsListEl.querySelector(`.simplified-task-card[data-task="${firstTask.id}"]`);
          assert(getComputedStyle(u1Done).backgroundColor === 'rgb(253, 242, 248)', `Unicorn done card is soft blush (got ${getComputedStyle(u1Done).backgroundColor})`);
          const u1Active = stripEl.querySelector('.simplified-day-pill[data-column-state^="active_"]');
          assert(getComputedStyle(u1Active).color === 'rgb(30, 41, 59)', "Unicorn today pill keeps #1e293b text (Rule 13B)");
          state.theme = 'pokemon';
          helpers.renderState(false);
          await sleep(30);

          // 8. Day switching via 7-day star strip & Past-Day PIN lock (state.lockPastDays).
          // Anchor weekStartDate 2 days before today so column 0 is always a past day and column 2 is today.
          const origWeekStart = state.weekStartDate;
          const origWeekStartDay = state.weekStartDay;
          const twoDaysAgoStr = addDays(fmt(new Date()), -2);
          state.weekStartDate = twoDaysAgoStr;
          state.weekStartDay = new Date(twoDaysAgoStr + 'T00:00:00').getDay();
          state.activeDay = (state.weekStartDay + 2) % 7;
          state.lockPastDays = false;
          helpers.setViewingWeekStartDate(twoDaysAgoStr);
          helpers.renderState(true);
          await sleep(30);

          const pill0 = stripEl.querySelector('.simplified-day-pill[data-day="0"]');
          assert(pill0 && pill0.dataset.columnState === 'selectable_past', `Column 0 pill should be selectable_past (got ${pill0 && pill0.dataset.columnState})`);
          pill0.click();
          await sleep(40);
          const confirmModal = document.getElementById('confirm-modal');
          // Since 2026-11-15 a pill tap only previews the day (TC142); the ball tap asks.
          assert(confirmModal.classList.contains('hidden'), "Tapping a selectable_past day pill previews it without 'Switch Day?'");
          cardsListEl.querySelector('input[data-day="0"]').click();
          await sleep(40);
          assert(!confirmModal.classList.contains('hidden'), "Tapping a ball on the previewed past day opens 'Switch Day?' confirm");
          document.getElementById('confirm-yes-btn').click();
          await sleep(40);
          assert(state.activeDay === state.weekStartDay % 7, "Confirming switches activeDay to the tapped pill's day");
          helpers.clearBigButtonsPreview();

          // Now switch back to column 2 (today) and enable state.lockPastDays = true.
          state.activeDay = (state.weekStartDay + 2) % 7;
          state.lockPastDays = true;
          helpers.clearParentGrace();
          helpers.renderState(false);
          await sleep(30);
          stripEl.querySelector('.simplified-day-pill[data-day="0"]').click();
          await sleep(40);
          const pwModal = document.getElementById('password-modal');
          assert(pwModal.classList.contains('hidden'), "With lockPastDays=true, tapping a past day pill previews it without the PIN");
          cardsListEl.querySelector('input[data-day="0"]').click();
          await sleep(40);
          assert(!pwModal.classList.contains('hidden'), "With lockPastDays=true, tapping a ball on that past day prompts for Parent PIN");
          document.getElementById('password-cancel-btn').click();
          await sleep(30);
          helpers.clearBigButtonsPreview();

          // Restore original weekStartDate before step 9.
          state.lockPastDays = false;
          state.weekStartDate = origWeekStart;
          state.weekStartDay = origWeekStartDay;
          helpers.setViewingWeekStartDate(origWeekStart);
          helpers.renderState(true);
          await sleep(30);

          // 9. Parent Exception Mode & Fix Last Week auto-reveal the full 7-day grid.
          document.getElementById('exceptions-btn').click();
          await sleep(40);
          assert(layout.classList.contains('exception-mode'), "Entered Exception Mode");
          assert(getComputedStyle(gridWrapper).display !== 'none', "Exception Mode automatically reveals full 7-day .grid-scroll-wrapper");
          assert(getComputedStyle(simplifiedView).display === 'none', "Exception Mode hides #simplified-today-view");
          document.getElementById('exceptions-done-btn').click();
          await sleep(40);
          assert(getComputedStyle(gridWrapper).display === 'none' && getComputedStyle(simplifiedView).display === 'flex',
            "Exiting Exception Mode returns to Simplified 'Today Focus' view");

          // Fix Last Week auto-reveals full 7-day grid too.
          const lastStart = addDays(state.weekStartDate, -7);
          state.weeklyHistory = { [lastStart]: { weekStartDay: state.weekStartDay, weeklyClaimed: false, badgeId: 7, xpEarned: 0, megaWeeks: 0 } };
          helpers.renderState(true);
          await sleep(30);
          document.getElementById('admin-fix-last-week-btn').click();
          await sleep(40);
          assert(layout.classList.contains('last-week-edit'), "Entered Fix Last Week mode");
          assert(getComputedStyle(gridWrapper).display !== 'none' && getComputedStyle(simplifiedView).display === 'none',
            "Fix Last Week automatically reveals full 7-day .grid-scroll-wrapper");
          document.getElementById('parent-grace-lock-btn').click();
          await sleep(40);
          assert(!layout.classList.contains('last-week-edit') && getComputedStyle(simplifiedView).display === 'flex',
            "Exiting Fix Last Week returns to Simplified 'Today Focus' view");
        } finally {
          if (layout.classList.contains('exception-mode')) document.getElementById('exceptions-done-btn').click();
          helpers.clearParentGrace();
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          ['confirm-modal', 'admin-modal', 'password-modal'].forEach(id => document.getElementById(id).classList.add('hidden'));
          helpers.resetState();
          await sleep(30);
        }
      }

      if (__shouldRun('129')) {
      // 129. Past weeks in Big Buttons look read-only like the Standard grid (owner pick "B3").
      console.log("Running Test Case 129: Big Buttons past week — faded balls, padlock, no candy lip, no today-yellow...");
      {
        const helpers = window.__test_helpers__;
        const state = window.__app_state__;
        const chart = document.querySelector('.chart-container');
        const cardsListEl = document.getElementById('simplified-cards-list');
        const stripEl = document.getElementById('simplified-day-strip');
        const fmt = dt => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
        const addDays = (s0, n) => { const d = new Date(s0 + 'T00:00:00'); d.setDate(d.getDate() + n); return fmt(d); };
        try {
          state.chartStyle = 'big-buttons';
          state.reward = 'Sticker Pack';
          state.megaReward = 'Unicorn Plush';
          const lastStart = addDays(state.weekStartDate, -7);
          state.weeklyHistory = { [lastStart]: { weekStartDay: state.weekStartDay, weeklyClaimed: false, badgeId: 7, xpEarned: 0, megaWeeks: 0 } };
          const tasks = state.tasks.filter(t => helpers.isTaskActiveInWeek(t, lastStart));
          assert(tasks.length >= 2, `Need two activities in last week (got ${tasks.length})`);
          state.grid[`${lastStart}-${tasks[0].id}`] = true; // one caught, one missed on the first day
          helpers.renderState(true);
          await sleep(30);

          // Current week: candy lip present, no past-week class.
          assert(!chart.classList.contains('is-past-week'), "Current week is not marked .is-past-week");
          const liveCard = cardsListEl.querySelector('.simplified-task-card:not(.is-rest):not(.is-out-of-range)');
          assert(liveCard && getComputedStyle(liveCard).boxShadow !== 'none', "Current-week cards keep the candy lip");

          // Past week.
          helpers.setViewingWeekStartDate(lastStart);
          helpers.renderState(true);
          await sleep(30);
          assert(chart.classList.contains('is-past-week'), "Viewing last week adds .is-past-week to .chart-container");
          const caughtCard = cardsListEl.querySelector(`.simplified-task-card[data-task="${tasks[0].id}"]`);
          const missedCard = cardsListEl.querySelector(`.simplified-task-card[data-task="${tasks[1].id}"]`);
          assert(caughtCard && missedCard, "Past-week cards rendered");
          [caughtCard, missedCard].forEach(card => {
            const cs = getComputedStyle(card);
            assert(cs.backgroundColor === 'rgb(255, 255, 255)' && cs.boxShadow === 'none', `Past card is flat white with no lip (bg=${cs.backgroundColor}, shadow=${cs.boxShadow})`);
            assert(cs.opacity === '1', "Past card itself is not dimmed (names stay readable)");
            const ball = card.querySelector('.simplified-catch-ball');
            assert(getComputedStyle(ball).opacity === '0.45', `Past ball fades to 45% like the grid (got ${getComputedStyle(ball).opacity})`);
            const lock = getComputedStyle(card.querySelector('.simplified-card-cell'), '::before');
            assert(lock.backgroundImage.includes('svg') && lock.width === '28px', "Past card shows the padlock badge");
            assert(card.querySelector('input[type="checkbox"]').disabled, "Past card checkbox is disabled");
          });
          assert(getComputedStyle(caughtCard.querySelector('.simplified-catch-ball'), '::before').backgroundColor === 'rgb(255, 60, 60)', "Caught ball keeps its red top (successes stay visible)");
          const focusedPill = stripEl.querySelector('.simplified-day-pill.is-focused');
          assert(focusedPill && !getComputedStyle(focusedPill).backgroundImage.includes('gradient'), `Focused past day is not today-yellow (bg=${getComputedStyle(focusedPill).backgroundImage})`);
          assert(/rgb\(148, 163, 184\)/.test(getComputedStyle(focusedPill).boxShadow), "Focused past day uses the grey ring");
          assert(document.getElementById('past-week-banner') === null, "No Back-to-Today banner (owner decision)");

          // Rest cards keep stripes and get no padlock.
          state.excused[`${lastStart}-${tasks[1].id}`] = 'rest';
          helpers.renderState(true);
          await sleep(30);
          const restCard = cardsListEl.querySelector(`.simplified-task-card[data-task="${tasks[1].id}"]`);
          assert(restCard.classList.contains('is-rest') && getComputedStyle(restCard).backgroundImage.includes('repeating-linear-gradient'), "Past rest card keeps its stripes");
          assert(getComputedStyle(restCard.querySelector('.simplified-card-cell'), '::before').content === 'none', "Past rest card has no padlock");

          // Same treatment in the unicorn theme.
          state.theme = 'unicorn';
          helpers.renderState(true);
          await sleep(30);
          const u1Card = cardsListEl.querySelector(`.simplified-task-card[data-task="${tasks[0].id}"]`);
          assert(getComputedStyle(u1Card).backgroundColor === 'rgb(255, 255, 255)' && getComputedStyle(u1Card.querySelector('.simplified-catch-ball')).opacity === '0.45', "Unicorn past week uses the same white card + 45% heart");

          // Back to the current week removes it.
          state.theme = 'pokemon';
          helpers.setViewingWeekStartDate(state.weekStartDate);
          helpers.renderState(true);
          await sleep(30);
          assert(!chart.classList.contains('is-past-week'), "Returning to the current week clears .is-past-week");
        } finally {
          state.theme = 'pokemon';
          helpers.setViewingWeekStartDate(state.weekStartDate);
          helpers.resetState();
          await sleep(30);
        }
      }
      }

      // 130. Footer toolbar (owner 2026-10-31, option D): version left, Switch Trainer +
      //      Parent Admin right; Reset Week shows on the main screen only once the week has
      //      ended and the grid hasn't been reset, and otherwise lives in Admin › Tonight's Check-in.
      if (__shouldRun('130')) {
        console.log("Running Test Case 130: Footer toolbar — Start New Week only when due (in the header), Admin Reset Week...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        let state = window.__app_state__;
        const savedStart = state.weekStartDate;
        const resetBtnEl = document.getElementById('reset-btn');
        const actionsEl = document.querySelector('.bottom-section .actions');
        try {
          helpers.setViewingWeekStartDate(state.weekStartDate);
          helpers.renderState(true);
          await sleep(30);
          assert(actionsEl.firstElementChild.classList.contains('app-version-container'), "Version sits first (left) in the footer toolbar");
          const btnIds = [...actionsEl.querySelectorAll('.actions-buttons > button')].map(b => b.id);
          assert(JSON.stringify(btnIds) === JSON.stringify(['switch-profile-btn', 'admin-btn']), `Footer holds only Switch Trainer and Parent Admin; Start New Week moved under the week dates (got ${btnIds})`);
          assert(resetBtnEl.closest('.week-nav-center'), "Start New Week lives under the week dates (prd_week_over_start_new_week.md)");
          assert(resetBtnEl.classList.contains('hidden'), "Mid-week: Start New Week is hidden from the main screen");
          assert(actionsEl.querySelectorAll('[style]').length === 0, "Footer toolbar has zero inline styles (UX Rule 8)");

          // The week ended 7+ days ago and wasn't reset: the button appears, bold.
          const old = new Date(savedStart + 'T00:00:00');
          old.setDate(old.getDate() - 7);
          state.weekStartDate = `${old.getFullYear()}-${String(old.getMonth() + 1).padStart(2, '0')}-${String(old.getDate()).padStart(2, '0')}`;
          helpers.setViewingWeekStartDate(state.weekStartDate);
          helpers.renderState(true);
          await sleep(30);
          assert(!resetBtnEl.classList.contains('hidden') && !resetBtnEl.disabled, "New week started: Start New Week appears on the main screen");
          const ver = document.querySelector('.app-version-container').getBoundingClientRect();
          const overlaps = ['switch-profile-btn', 'admin-btn'].some(id => {
            const r = document.getElementById(id).getBoundingClientRect();
            return !(ver.right <= r.left || ver.left >= r.right || ver.bottom <= r.top || ver.top >= r.bottom);
          });
          assert(!overlaps, "No footer button covers the version label");

          // Admin › Tonight's Check-in › Start a new week opens the same confirm.
          const adminResetBtn = document.getElementById('admin-reset-week-btn');
          assert(adminResetBtn && adminResetBtn.closest('.adm-card') && adminResetBtn.closest('.adm-card').querySelector('#exceptions-btn'), "Reset Week lives in the Tonight's Check-in card");
          assert(adminResetBtn.compareDocumentPosition(document.getElementById('admin-fix-last-week-btn')) & Node.DOCUMENT_POSITION_FOLLOWING, "Fix last week stays last in the card");
          assert(!adminResetBtn.disabled, "Admin Reset Week is enabled once the week has ended");
          assert(adminResetBtn.textContent.includes('Start New Week') && !adminResetBtn.textContent.includes('Reset'), `Admin button is labelled like the header pill (got "${adminResetBtn.textContent}")`);
          document.getElementById('admin-modal').classList.remove('hidden');
          adminResetBtn.click();
          await sleep(60);
          const confirmModalEl = document.getElementById('confirm-modal');
          assert(!confirmModalEl.classList.contains('hidden') && /Start New (Training Week|Mega Cycle)/.test(document.getElementById('confirm-title').textContent), "Admin 🚀 Start New Week opens the same Start New Week dialog as the header pill");
          assert(document.getElementById('admin-modal').classList.contains('hidden'), "Admin closes behind the reset confirm");
          document.getElementById('confirm-no-btn').click();
          await sleep(30);
        } finally {
          state = window.__app_state__;
          state.weekStartDate = savedStart;
          helpers.setViewingWeekStartDate(savedStart);
          helpers.resetState();
          await sleep(30);
        }
      }

      // 131. "Week over" state (docs/prd_week_over_start_new_week.md): the week has ended
      //      and the grid hasn't been reset. 🚀 Start New Week sits under the week dates,
      //      no day is active until one is picked, Back to Today never shows, the overnight
      //      rollover clears a stale day once, and Big Buttons shows the week-over card.
      if (__shouldRun('131')) {
        console.log("Running Test Case 131: Week over — Start New Week under the dates, no stuck Back to Today...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        let state = window.__app_state__;
        const savedStart = state.weekStartDate;
        const pill = document.getElementById('reset-btn');
        const backBtn = document.getElementById('back-to-today-btn');
        const layout = document.querySelector('.layout-container');
        const confirmModalEl = document.getElementById('confirm-modal');
        const ymd = dt => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
        const shift = (base, days) => { const dt = new Date(base + 'T00:00:00'); dt.setDate(dt.getDate() + days); return ymd(dt); };
        const activeHeaders = () => [...document.querySelectorAll('.day-header')].filter(th => (th.dataset.columnState || '').startsWith('active'));
        const isShown = el => !el.classList.contains('hidden') && el.getBoundingClientRect().height > 0;
        try {
          state.chartStyle = 'standard';
          // The live week ended last week and was never reset.
          state.weekStartDate = shift(savedStart, -7);
          state.activeDay = -1;
          helpers.setViewingWeekStartDate(state.weekStartDate);
          helpers.renderState(true);
          await sleep(30);

          // Scenario 1: chart loads with the week over.
          assert(helpers.isWeekAwaitingReset() === true, "The week is awaiting reset");
          assert(isShown(pill) && pill.closest('.week-nav-center') && !pill.disabled, "Start New Week shows under the week dates");
          assert(pill.textContent.includes('Start New Week') && !pill.textContent.includes('Reset'), `Pill says Start, not Reset (got "${pill.textContent}")`);
          assert(!document.querySelector('.actions-buttons #reset-btn'), "No Start/Reset button in the footer");
          assert(activeHeaders().length === 0, "No day is highlighted while no day is picked");
          assert(!isShown(backBtn), "Back to Today is hidden");
          assert(pill.getBoundingClientRect().height >= 44, `Pill is a full-size touch target (got ${pill.getBoundingClientRect().height}px)`);
          const pillCs = getComputedStyle(pill);
          assert(pillCs.backgroundColor === 'rgb(251, 146, 60)' && pillCs.color === 'rgb(67, 20, 7)', `Pill uses the due colour, never today-yellow (got ${pillCs.backgroundColor} / ${pillCs.color})`);
          assert(pill.getAttribute('style') === null, "Pill has no inline style");

          // Scenario 2: pick Wednesday of the ended week.
          const wedDay = ((state.weekStartDay || 0) + 3) % 7;
          state.activeDay = wedDay;
          helpers.renderState(true);
          await sleep(30);
          const wedHeader = document.querySelector('.day-header[data-day="3"]');
          assert(wedHeader && wedHeader.dataset.columnState === 'active_past', `Picked day is active_past (got ${wedHeader && wedHeader.dataset.columnState})`);
          assert(isShown(pill), "Pill stays while a day of the ended week is picked");
          assert(!isShown(backBtn), "Back to Today never shows when today isn't in the grid");
          // The old bug: tapping Back to Today jumped to the same weekday of the ended week.
          backBtn.click();
          await sleep(30);
          assert(state.activeDay === wedDay, "Back to Today does nothing when today isn't in the grid");

          // Scenario 3: switch to Friday, the pill stays.
          state.activeDay = ((state.weekStartDay || 0) + 5) % 7;
          helpers.renderState(true);
          await sleep(30);
          assert(activeHeaders().length === 1 && activeHeaders()[0].dataset.day === '5' && isShown(pill), "Switching days keeps the pill");

          // Overnight rollover: a stale day is cleared once, later picks are kept.
          helpers.resetWeekOverRolloverKey();
          state.activeDay = ((state.weekStartDay || 0) + 6) % 7;
          // The rollover waits while any dialog is open; earlier cases can leave a
          // stale #level-up-modal behind, so clear the screen first.
          document.querySelectorAll('.modal:not(.hidden)').forEach(m => m.classList.add('hidden'));
          assert(helpers.clearActiveDayIfWeekOver() === true && state.activeDay === -1, "Rollover clears the day left over from when the week was live");
          state.activeDay = wedDay;
          assert(helpers.clearActiveDayIfWeekOver() === false && state.activeDay === wedDay, "Rollover never clears a day picked after the week ended");
          state.activeDay = -1;
          helpers.renderState(true);
          await sleep(30);

          // Exception Mode and older weeks hide the pill.
          document.getElementById('exceptions-btn').click();
          await sleep(30);
          assert(layout.classList.contains('exception-mode') && !isShown(pill), "Exception Mode hides the pill");
          document.getElementById('exceptions-done-btn').click();
          await sleep(30);
          assert(isShown(pill), "Done ✅ brings the pill back");
          helpers.setViewingWeekStartDate(shift(state.weekStartDate, -7));
          helpers.renderState(true);
          await sleep(30);
          assert(!isShown(pill), "An older archived week shows no pill");
          helpers.setViewingWeekStartDate(state.weekStartDate);

          // Big Buttons: no focused pill, one calm card; picking a day shows its cards.
          state.chartStyle = 'big-buttons';
          state.activeDay = -1;
          helpers.renderState(true);
          await sleep(30);
          assert(document.querySelectorAll('.simplified-day-pill').length === 7 && !document.querySelector('.simplified-day-pill.is-focused'), "Big Buttons: no day pill is focused");
          const card = document.querySelector('#simplified-cards-list .simplified-week-over-card');
          assert(card && card.textContent.includes('Pick a day to look back'), "Big Buttons: the week-over card shows");
          assert(!document.querySelector('#simplified-cards-list .simplified-task-card'), "Big Buttons: no task cards before a day is picked");
          assert(document.getElementById('simplified-day-title').textContent.includes('Last week is done!'), "Big Buttons title says last week is done");
          assert(getComputedStyle(card).cursor !== 'pointer', "The week-over card isn't a button");
          state.activeDay = wedDay;
          helpers.renderState(true);
          await sleep(30);
          assert(document.querySelector('.simplified-day-pill[data-day="3"].is-focused') && document.querySelector('#simplified-cards-list .simplified-task-card'), "Big Buttons: picking a day shows that day's cards");
          state.chartStyle = 'standard';
          state.activeDay = -1;
          helpers.renderState(true);
          await sleep(30);

          // Tap the pill: the Start New Training Week dialog, then a fresh week.
          pill.click();
          await sleep(60);
          const title = document.getElementById('confirm-title').textContent;
          assert(!confirmModalEl.classList.contains('hidden') && /Start New (Training Week|Mega Cycle)/.test(title), `Pill opens the Start New Training Week dialog (got "${title}")`);
          assert(document.getElementById('confirm-checkbox'), "Dialog keeps Carry over exceptions");
          document.getElementById('confirm-yes-btn').click();
          await sleep(100);
          state = window.__app_state__;
          assert(state.weekStartDate === savedStart, `New week starts on the current week (got ${state.weekStartDate})`);
          assert(!isShown(pill) && helpers.isWeekAwaitingReset() === false, "Pill hides once the new week starts");

          // Mid-week regression: Back to Today still returns to today's column.
          const todayDay = state.activeDay;
          state.activeDay = (todayDay + 1) % 7;
          helpers.renderState(true);
          await sleep(30);
          assert(isShown(backBtn), "Mid-week: Back to Today shows when another day is active");
          backBtn.click();
          await sleep(30);
          assert(state.activeDay === todayDay && confirmModalEl.classList.contains('hidden'), "Back to Today returns to today with no dialog");
        } finally {
          if (layout.classList.contains('exception-mode')) document.getElementById('exceptions-done-btn').click();
          if (!confirmModalEl.classList.contains('hidden')) document.getElementById('confirm-no-btn').click();
          state = window.__app_state__;
          state.chartStyle = 'standard';
          state.weekStartDate = savedStart;
          helpers.setViewingWeekStartDate(savedStart);
          helpers.resetWeekOverRolloverKey();
          helpers.resetState();
          await sleep(30);
        }
      }

      // 132. Mega Milestone card shows each past week as it was when that week finished,
      //      rebuilt from weeklyHistory (docs/prd_mega_milestone_past_weeks.md, Phase 1).
      if (__shouldRun('132')) {
        console.log("Running Test Case 132: Mega Milestone card shows each past week as it was...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        let state = window.__app_state__;
        const savedStart = state.weekStartDate;
        const shift = (base, days) => {
          const dt = new Date(base + 'T00:00:00');
          dt.setDate(dt.getDate() + days);
          return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
        };
        const wk = n => shift(savedStart, -7 * n); // n weeks before the current week
        const slotView = () => [...document.querySelectorAll('.mega-slot')].map(el => {
          if (!el.classList.contains('unlocked')) return 'L';
          if (el.querySelector('.badge-placeholder')) return '?';
          const m = el.querySelector('img').src.match(/\/(\d+)\.png$/);
          return m ? m[1] : 'bad';
        }).join(',');
        const counterEl = document.getElementById('mega-weeks-count');
        const counterHidden = () => counterEl.closest('.mega-counter-label').classList.contains('hidden');
        const show = async weekStart => {
          helpers.setViewingWeekStartDate(weekStart);
          helpers.renderState(true);
          await sleep(30);
        };
        try {
          state.tasks.forEach(t => { t.createdAt = '2020-01-01'; t.deletedAt = null; });
          state.weeklyHistory = {
            // Unknown: no megaWeeks and nothing earlier to infer from.
            [wk(9)]: { weekStartDay: state.weekStartDay, weeklyClaimed: false, badgeId: 10, xpEarned: 0 },
            // Five wins in a row: slots 0, 1, 2, 3, then a new cycle.
            [wk(8)]: { weekStartDay: state.weekStartDay, weeklyClaimed: true, badgeId: 1, megaWeeks: 0, xpEarned: 0 },
            [wk(7)]: { weekStartDay: state.weekStartDay, weeklyClaimed: true, badgeId: 4, megaWeeks: 1, xpEarned: 0 },
            [wk(6)]: { weekStartDay: state.weekStartDay, weeklyClaimed: true, badgeId: 7, megaWeeks: 2, xpEarned: 0 },
            [wk(5)]: { weekStartDay: state.weekStartDay, weeklyClaimed: true, badgeId: 25, megaWeeks: 3, xpEarned: 0 },
            [wk(4)]: { weekStartDay: state.weekStartDay, weeklyClaimed: true, badgeId: 133, megaWeeks: 0, xpEarned: 0 },
            // Unwon, but completed afterwards ("Goal completed retroactively"): still no slot.
            [wk(3)]: { weekStartDay: state.weekStartDay, weeklyClaimed: false, badgeId: 150, megaWeeks: 1, xpEarned: 0 },
            // Legacy won week: no megaWeeks (inferred = 1) and no badgeId ("?").
            [wk(2)]: { weekStartDay: state.weekStartDay, weeklyClaimed: true, xpEarned: 0 },
            // Won week whose slot index is valid again.
            [wk(1)]: { weekStartDay: state.weekStartDay, weeklyClaimed: true, badgeId: 197, megaWeeks: 2, xpEarned: 0 }
          };
          for (let d = 0; d < 7; d++) {
            state.tasks.forEach(t => { state.grid[`${shift(wk(3), d)}-${t.id}`] = true; });
          }
          // Live cycle for the current week: 3 won, this week not yet.
          state.megaWeeks = 3;
          state.weeklyClaimed = false;
          state.collectedBadges = [1, 4, 7, 25, 133, 197].map((id, i) => ({ id, name: 'B' + i, dateEarned: `2020-01-0${i + 1}T00:00:00.000Z` }));

          const combos = [['pokemon', 'standard'], ['unicorn', 'big-buttons']];
          for (const [theme, chartStyle] of combos) {
            state.theme = theme;
            state.chartStyle = chartStyle;
            const tag = `[${theme}/${chartStyle}]`;

            await show(wk(8));
            assert(counterEl.textContent === '1' && slotView() === '1,L,L,L', `${tag} Win 1 of the cycle: 1/4 (got ${counterEl.textContent}: ${slotView()})`);
            await show(wk(7));
            assert(counterEl.textContent === '2' && slotView() === '1,4,L,L', `${tag} Win 2: 2/4 (got ${counterEl.textContent}: ${slotView()})`);
            await show(wk(6));
            assert(counterEl.textContent === '3' && slotView() === '1,4,7,L', `${tag} Win 3: 3/4 (got ${counterEl.textContent}: ${slotView()})`);
            await show(wk(5));
            assert(counterEl.textContent === '4' && slotView() === '1,4,7,25', `${tag} Win 4 completes the Mega: 4/4 (got ${counterEl.textContent}: ${slotView()})`);
            const themes = [...document.querySelectorAll('.mega-slot')].map(el => [...el.classList].find(c => c.startsWith('badge-theme-')));
            assert(JSON.stringify(themes) === JSON.stringify(['badge-theme-1', 'badge-theme-2', 'badge-theme-3', 'badge-theme-4']), `${tag} Slot colours stay positional (got ${themes})`);
            assert(!document.querySelector('.mega-slot .animate-pop'), `${tag} Past weeks never pop the slot animation`);
            await show(wk(4));
            assert(counterEl.textContent === '1' && slotView() === '133,L,L,L', `${tag} Win 5 starts a new cycle: 1/4 (got ${counterEl.textContent}: ${slotView()})`);

            await show(wk(3));
            assert(helpers.archivedWeekMeetsEveryGoal(wk(3)), `${tag} Setup: the unwon week meets every goal now`);
            assert(counterEl.textContent === '1' && slotView() === '133,L,L,L', `${tag} Unwon (retro-completed) week: earlier badge kept, own slot locked (got ${counterEl.textContent}: ${slotView()})`);

            await show(wk(2));
            assert(counterEl.textContent === '2' && slotView() === '133,?,L,L', `${tag} Legacy won week: slot inferred, missing badge shows ? (got ${counterEl.textContent}: ${slotView()})`);
            await show(wk(1));
            assert(counterEl.textContent === '3' && slotView() === '133,?,197,L', `${tag} Next win walks back through the legacy week (got ${counterEl.textContent}: ${slotView()})`);

            await show(wk(9));
            assert(counterHidden() && slotView() === 'L,L,L,L', `${tag} Unknown slot index: counter hidden, all slots locked (got ${slotView()})`);

            // The current week stays live (state.megaWeeks + collectedBadges).
            await show(savedStart);
            assert(!counterHidden() && counterEl.textContent === '3' && slotView() === '25,133,197,L',
              `${tag} Current week stays live: 3/4 from the live cycle (got ${counterEl.textContent}: ${slotView()})`);
            assert(document.body.dataset.theme === theme, `${tag} Theme applied`);
          }
        } finally {
          state = window.__app_state__;
          state.weekStartDate = savedStart;
          helpers.setViewingWeekStartDate(savedStart);
          helpers.resetState();
          await sleep(30);
        }
      }

      // 133. Change Week Start Day (immediate) on a week that was already won: the win
      //      counts once and the new chart starts unwon (prd_mega_milestone_past_weeks.md Phase 2).
      //      The unwon case (megaWeeks preserved) is Test Case 62.
      if (__shouldRun('133')) {
        console.log("Running Test Case 133: Change Week Start Day on a won week counts the win once...");
        const helpers = window.__test_helpers__;
        let state = window.__app_state__;
        const runChange = async ({ megaWeeks }) => {
          helpers.resetState();
          await sleep(30);
          state = window.__app_state__;
          state.weekStartDate = '2026-07-20'; // Monday start, as in Test Case 62
          state.weekStartDay = 1;
          state.activeDay = 5;
          state.weeklyHistory = {};
          state.megaWeeks = megaWeeks;
          state.weeklyClaimed = true;
          state.activeWeeklyBadgeId = 25;
          state.collectedBadges = [];
          state.reward = 'Ice Cream';
          state.megaReward = 'Lego Set';
          helpers.saveState();
          helpers.renderState(true);
          await sleep(60);
          document.getElementById('admin-btn').click();
          await sleep(80);
          document.getElementById('password-input').value = 'zxcv';
          document.getElementById('password-submit-btn').click();
          await sleep(80);
          const sel = document.getElementById('admin-week-start-select');
          sel.value = '5';
          sel.dispatchEvent(new Event('change'));
          await sleep(80);
          assert(!document.getElementById('confirm-modal').classList.contains('hidden'), "Start-day change confirm opens");
          document.getElementById('confirm-yes-btn').click();
          await sleep(80);
          const closeAdminBtn = document.getElementById('close-admin-modal-btn');
          if (closeAdminBtn) closeAdminBtn.click();
          await sleep(30);
          return window.__app_state__;
        };
        try {
          // Week 3 of the cycle was won before the change.
          state = await runChange({ megaWeeks: 2 });
          const archived = state.weeklyHistory['2026-07-20'];
          assert(archived && archived.weeklyClaimed === true && archived.badgeId === 25 && archived.megaWeeks === 2,
            `The won week is archived once as won with its badge and slot (got ${JSON.stringify(archived)})`);
          assert(state.collectedBadges.filter(b => b.id === 25).length === 1, "The badge is in the Badge Case exactly once");
          assert(state.weeklyClaimed === false, "The new chart starts unwon");
          assert(state.activeWeeklyBadgeId !== 25, `The new chart has a fresh badge (got ${state.activeWeeklyBadgeId})`);
          assert(state.megaWeeks === 3, `Mega progress moves to the next slot (got ${state.megaWeeks})`);
          assert(state.reward === '' && state.megaReward === 'Lego Set', "Weekly reward cleared, Mega reward kept mid-cycle");
          helpers.setViewingWeekStartDate('2026-07-20');
          helpers.renderState(true);
          await sleep(30);
          assert(document.getElementById('mega-weeks-count').textContent === '3', "The cut-short won week's Mega card reads 3 / 4");

          // Week 4 won: the change completes the Mega cycle and starts a new one.
          state = await runChange({ megaWeeks: 3 });
          assert(state.megaWeeks === 0 && state.megaReward === '', `Winning week 4 resets the cycle (got megaWeeks ${state.megaWeeks}, megaReward "${state.megaReward}")`);
          assert(state.weeklyHistory['2026-07-20'].megaWeeks === 3, "The archived week keeps slot 4");
        } finally {
          helpers.resetState();
          await sleep(30);
        }
      }

      // 134. "Show milestones & rewards" switch for children under 5
      //      (docs/prd_simplified_chart_style.md §10): Big Buttons only; hides the Mega
      //      card, reward pickers and quote; no tick gate; no reward on a win; the Mega
      //      cycle keeps counting in the background.
      if (__shouldRun('134')) {
        console.log("Running Test Case 134: Show milestones & rewards switch (Big Buttons, under 5)...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        let state = window.__app_state__;
        const hiddenEls = () => ({
          mega: document.querySelector('.mega-milestone-card'),
          weekly: document.getElementById('weekly-reward-container'),
          megaPick: document.getElementById('mega-reward-container'),
          quote: document.querySelector('.motivational-quote')
        });
        const shown = el => getComputedStyle(el).display !== 'none';
        const adminModal = document.getElementById('admin-modal');
        try {
          // 1. Default: field absent, milestones shown, Admin row hidden under Standard.
          assert(state.hideMilestones === undefined, "hideMilestones is absent by default (no migration)");
          assert(StateModule.WIPE_PRESERVED_KEYS.includes('hideMilestones'), "WIPE_PRESERVED_KEYS keeps hideMilestones");
          assert(document.body.dataset.milestones === 'shown', `body[data-milestones] defaults to 'shown' (got ${document.body.dataset.milestones})`);
          Object.entries(hiddenEls()).forEach(([k, el]) => assert(el && shown(el), `${k} is visible by default`));

          document.getElementById('admin-btn').click();
          await sleep(80);
          document.getElementById('password-input').value = helpers.ADMIN_PASSWORD;
          document.getElementById('password-submit-btn').click();
          await sleep(80);
          document.getElementById('admin-tab-today').click();
          await sleep(30);
          const row = document.getElementById('admin-milestones-row');
          const toggle = document.getElementById('admin-rewards-view-select');
          assert(row && !shown(row), "The rewards view row is hidden under Standard (never just greyed out)");
          document.querySelector('#admin-chart-style-placeholder input[value="big-buttons"]').click();
          await sleep(40);
          assert(shown(row), "The milestones switch row appears once Big Buttons is selected");
          assert(row.previousElementSibling && row.previousElementSibling.id === 'admin-chart-style-placeholder', "The switch sits right under Chart style");
          assert(toggle.value === 'full', "The rewards view starts on Badges & rewards");
          assert(row.querySelectorAll('[style]').length === 0, "The switch row has zero inline styles (UX Rule 8)");

          // 2. "Weekly badge & stars" (§10.7) writes the field (mirrored to hideMilestones), flashes Saved, and hides the four elements.
          toggle.value = 'simple';
          toggle.dispatchEvent(new Event('change', { bubbles: true }));
          await sleep(40);
          assert(state.hideMilestones === true && state.rewardsView === 'simple', "Weekly badge & stars sets rewardsView 'simple' and hideMilestones = true");
          const savedBadge = row.closest('.adm-card').querySelector('[data-admin-saved-status]');
          assert(savedBadge && savedBadge.classList.contains('is-visible'), "Switching flashes inline 'Saved ✓'");
          document.getElementById('close-admin-modal-btn').click();
          await sleep(40);
          assert(StateModule.milestonesHidden(state) === true, "milestonesHidden() is true for Big Buttons + hideMilestones");
          assert(document.body.dataset.milestones === 'hidden', "body[data-milestones] is 'hidden'");
          Object.entries(hiddenEls()).forEach(([k, el]) => assert(!shown(el), `${k} is hidden (display: none)`));
          StateModule.runStateDiagnostics();
          assert(state.chartStyle === 'big-buttons' && state.hideMilestones === true, "Diagnostics keep Big Buttons and the switch");

          // 3. No tick gate: a card tick sticks with no rewards picked, and no ATTENTION pop-up.
          state.reward = '';
          state.megaReward = '';
          helpers.renderState(true);
          await sleep(40);
          const card = document.querySelector('#simplified-cards-list .simplified-task-card');
          const taskId = card.dataset.task;
          const partner = state.partnersData[state.activePartnerInstanceId];
          const xpBefore = partner.level * 100 + partner.xp;
          card.querySelector('input[type="checkbox"]').click();
          await sleep(40);
          assert(Object.keys(state.grid).some(k => k.endsWith(`-${taskId}`) && state.grid[k] === true), "The tick sticks with no rewards picked");
          assert(partner.level * 100 + partner.xp > xpBefore, "The tick awards XP");
          const attention = [...document.querySelectorAll('.notif-modal')].some(m => m.textContent.includes('ATTENTION, TRAINER'));
          assert(!attention, "No 'ATTENTION, TRAINER' reward pop-up");
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());

          // 4. Winning week 4: weekly pop-up, no reward boxes, no claims; the cycle still wraps.
          state.megaWeeks = 3;
          state.claimedRewardsHistory = [];
          state.collectedBadges = [];
          const badgeId = state.activeWeeklyBadgeId;
          for (let d = 0; d < 7; d++) {
            const dt = new Date(state.weekStartDate + 'T00:00:00');
            dt.setDate(dt.getDate() + d);
            const ds = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
            state.tasks.forEach(t => { state.grid[`${ds}-${t.id}`] = true; });
          }
          helpers.checkAndTriggerWeeklySuccess();
          await sleep(40);
          assert(state.weeklyClaimed === true, "All goals met: the week is won");
          assert(state.collectedBadges.some(b => b.id === badgeId), "The weekly badge is still collected");
          assert(state.claimedRewardsHistory.length === 0, `No reward claims are recorded (got ${state.claimedRewardsHistory.length})`);
          const notif = [...document.querySelectorAll('.notif-modal')].pop();
          assert(notif && notif.textContent.includes('WEEKLY SUCCESS') && !notif.textContent.includes('MEGA'), "Week 4 shows the weekly pop-up, never Mega");
          assert(notif.querySelectorAll('.reward-box').length === 0, "The win pop-up has no reward boxes");
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          helpers.resetWeekGrid(true);
          await sleep(40);
          state = window.__app_state__;
          assert(state.megaWeeks === 0, `The hidden Mega cycle still wraps 3 → 0 (got ${state.megaWeeks})`);

          // 5. Standard ignores the field: everything is back, and the tick gate returns.
          state.chartStyle = 'standard';
          helpers.saveState();
          helpers.renderState(true);
          await sleep(40);
          assert(state.hideMilestones === true && StateModule.milestonesHidden(state) === false, "Standard ignores hideMilestones");
          assert(document.body.dataset.milestones === 'shown', "Standard: body[data-milestones] is 'shown'");
          Object.entries(hiddenEls()).forEach(([k, el]) => assert(shown(el), `Standard: ${k} is visible again`));
          state.reward = '';
          state.megaReward = '';
          state.activeDay = 0;
          helpers.renderState(true);
          await sleep(40);
          const gridCb = document.querySelector('#grid-tbody td[data-column-state^="active_"] input[type="checkbox"]:not(:disabled)');
          assert(gridCb, "Standard: an active-column checkbox exists");
          gridCb.click();
          await sleep(40);
          assert(gridCb.checked === false, "Standard: the tick is reverted with no rewards picked");
          assert([...document.querySelectorAll('.notif-modal')].some(m => m.textContent.includes('ATTENTION, TRAINER')), "Standard: the reward tick gate is back");
        } finally {
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          adminModal.classList.add('hidden');
          helpers.resetState();
          await sleep(30);
        }
      }

      // 135. Escape dismisses the "Who is training today?" picker (same as its
      //      backdrop: only when a child is active) and cancels the Parent PIN prompt.
      //      A layer opened from the picker owns Escape first.
      if (__shouldRun('135')) {
        console.log("Running Test Case 135: Escape closes the profile picker and the Parent PIN prompt...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const picker = document.getElementById('profile-select-modal');
        const passwordModal = document.getElementById('password-modal');
        const addProfileModal = document.getElementById('add-profile-modal');
        const adminModal = document.getElementById('admin-modal');
        const app = document.querySelector('.app-container');
        const isOpen = el => !el.classList.contains('hidden');
        const esc = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        const escDoc = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        const prevActive = helpers.getActiveProfileId();
        try {
          // 1. Switch Trainer → picker → Escape closes it and keeps the child.
          helpers.setActiveProfileId('tc135_child');
          document.getElementById('switch-profile-btn').click();
          await sleep(20);
          assert(isOpen(picker), "Switch Trainer opens the picker");
          esc();
          await sleep(20);
          assert(!isOpen(picker), "Escape closes the picker");
          assert(app.style.filter === 'none' && app.style.pointerEvents === 'auto', "Escape removes the blur and re-enables the chart");
          assert(helpers.getActiveProfileId() === 'tc135_child', "The current child stays active");

          // 2. No active child (boot): Escape does nothing, like the backdrop.
          helpers.setActiveProfileId(null);
          picker.classList.remove('hidden');
          esc();
          await sleep(20);
          assert(isOpen(picker), "With no active child the picker can't be dismissed");
          picker.classList.add('hidden');

          // 3. Picker → + Add Child → Parent PIN: Escape cancels the PIN only.
          helpers.setActiveProfileId('tc135_child');
          document.getElementById('switch-profile-btn').click();
          await sleep(20);
          document.getElementById('add-profile-open-btn').click();
          await sleep(30);
          assert(isOpen(passwordModal), "+ Add Child asks for the Parent PIN");
          escDoc();
          await sleep(20);
          assert(!isOpen(passwordModal), "Escape cancels the Parent PIN prompt");
          assert(isOpen(picker), "The picker underneath stays open");
          assert(!isOpen(addProfileModal), "Cancelling the PIN never opens Add Child");

          // 4. Add Child sheet open above the picker: Escape leaves the picker alone.
          addProfileModal.classList.remove('hidden');
          esc();
          await sleep(20);
          assert(isOpen(picker), "Escape doesn't close the picker under the Add Child sheet");
          addProfileModal.classList.add('hidden');
          esc();
          await sleep(20);
          assert(!isOpen(picker), "Once Add Child is gone, Escape closes the picker");

          // 5. Parent PIN for Admin: Escape cancels it and Admin never opens.
          document.getElementById('admin-btn').click();
          await sleep(30);
          assert(isOpen(passwordModal), "Parent Admin asks for the Parent PIN");
          escDoc();
          await sleep(20);
          assert(!isOpen(passwordModal) && !isOpen(adminModal), "Escape cancels the Admin PIN prompt");
        } finally {
          [picker, passwordModal, addProfileModal, adminModal].forEach(el => el.classList.add('hidden'));
          app.style.filter = 'none';
          app.style.pointerEvents = 'auto';
          helpers.setActiveProfileId(prevActive);
          helpers.resetState();
          await sleep(30);
        }
      }

      // 136. A 💤 rest day that still holds an old tick (ticked, then marked rest) never
      //      counts toward the Goal column numerator or the weekly win (owner bug 2026-11-04:
      //      "7 / 6" with Friday on rest).
      if (__shouldRun('136')) {
        console.log("Running Test Case 136: Ticked rest days don't count toward the Goal column...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const state = window.__app_state__;
        const ds = d => { const dt = new Date(state.weekStartDate + 'T00:00:00'); dt.setDate(dt.getDate() + d); return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`; };
        try {
          state.reward = 'Ice cream';
          state.megaReward = 'Zoo trip';
          const [task, ...others] = state.tasks;
          // Every other activity is complete, so only `task` decides the week.
          for (let d = 0; d < 7; d++) others.forEach(t => { state.grid[`${ds(d)}-${t.id}`] = true; });
          // `task`: all 7 days ticked, then Friday (day 5) marked rest → 7 ticks, 6 required.
          for (let d = 0; d < 7; d++) state.grid[`${ds(d)}-${task.id}`] = true;
          state.excused[`${ds(5)}-${task.id}`] = 'rest';
          assert(StateModule.countsTowardGoal(task, ds(5), state) === false, "A ticked rest day doesn't count toward the goal");
          assert(StateModule.countsTowardGoal(task, ds(4), state) === true, "A ticked required day counts");
          helpers.saveState();
          helpers.renderState(true);
          await sleep(40);
          const cell = document.querySelector(`.task-total-cell[data-task="${task.id}"]`);
          assert(cell.textContent.trim() === '6 / 6', `Goal reads 6 / 6, not 7 / 6 (got "${cell.textContent.trim()}")`);

          // Miss Thursday: the rest-day tick must not make up for it.
          state.grid[`${ds(4)}-${task.id}`] = false;
          helpers.renderState(false);
          await sleep(30);
          assert(cell.textContent.trim() === '5 / 6' && !cell.classList.contains('completed'), `Goal reads 5 / 6 and isn't complete (got "${cell.textContent.trim()}")`);
          helpers.checkAndTriggerWeeklySuccess();
          await sleep(30);
          assert(state.weeklyClaimed !== true, "A ticked rest day can't win the week while a required day is missing");

          // Before the 2026-11-15 cutoff (owner decision 2026-11-04): a completed ✨ bonus
          // still makes up a missed day.
          StateModule.setBonusNoMakeupStartMock('9999-12-31');
          state.excused[`${ds(6)}-${task.id}`] = 'bonus'; // Saturday stays ticked, now as a bonus
          assert(StateModule.countsTowardGoal(task, ds(6), state) === true, "Before the cutoff a completed bonus counts toward the goal");
          helpers.renderState(false);
          await sleep(30);
          assert(cell.textContent.trim() === '5 / 5' && cell.classList.contains('completed'), `Before the cutoff the bonus tick makes up the missed day: 5 / 5 (got "${cell.textContent.trim()}")`);
        } finally {
          StateModule.setBonusNoMakeupStartMock(null);
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          helpers.resetState();
          await sleep(30);
        }
      }

      // 145. ✨ Bonus ticks no longer make up a missed required day (owner 2026-11-16,
      //      reversing 2026-11-04): the Nov 8–14 screenshot read "4 / 1 ✅" for Writing with
      //      Saturday missed, so the week was won with 6 stars.
      if (__shouldRun('145')) {
        console.log("Running Test Case 145: Bonus balls don't count toward the Goal column or the weekly win...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const state = window.__app_state__;
        const ds = d => { const dt = new Date(state.weekStartDate + 'T00:00:00'); dt.setDate(dt.getDate() + d); return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`; };
        try {
          StateModule.setBonusNoMakeupStartMock('2000-01-01');
          state.reward = 'Ice cream';
          state.megaReward = 'Zoo trip';
          const [task, ...others] = state.tasks;
          for (let d = 0; d < 7; d++) others.forEach(t => { state.grid[`${ds(d)}-${t.id}`] = true; });
          // `task` mirrors the screenshot: Sun–Fri bonus (4 done, 2 not), Saturday required and missed.
          for (let d = 0; d < 6; d++) state.excused[`${ds(d)}-${task.id}`] = 'bonus';
          [0, 1, 4, 5].forEach(d => { state.grid[`${ds(d)}-${task.id}`] = true; });
          assert(StateModule.countsTowardGoal(task, ds(0), state) === false, "A completed bonus doesn't count toward the goal");
          helpers.saveState();
          helpers.renderState(true);
          await sleep(40);
          const cell = document.querySelector(`.task-total-cell[data-task="${task.id}"]`);
          assert(cell.textContent.trim() === '0 / 1' && !cell.classList.contains('completed'), `Goal reads 0 / 1, not 4 / 1 ✅ (got "${cell.textContent.trim()}")`);
          helpers.checkAndTriggerWeeklySuccess();
          await sleep(30);
          assert(state.weeklyClaimed !== true, "Bonus balls can't win the week while a required day is missing");

          // Ticking the required Saturday wins it: bonus balls are extra, not required.
          state.grid[`${ds(6)}-${task.id}`] = true;
          helpers.renderState(false);
          await sleep(30);
          assert(cell.textContent.trim() === '1 / 1' && cell.classList.contains('completed'), `Goal reads 1 / 1 ✅ (got "${cell.textContent.trim()}")`);

          // A 💤 rest day still lowers the goal.
          state.grid[`${ds(6)}-${task.id}`] = false;
          state.excused[`${ds(6)}-${task.id}`] = 'rest';
          helpers.renderState(false);
          await sleep(30);
          assert(cell.textContent.trim() === '0 / 0' && cell.classList.contains('completed'), `A rest day still excuses Saturday: 0 / 0 ✅ (got "${cell.textContent.trim()}")`);
        } finally {
          StateModule.setBonusNoMakeupStartMock(null);
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          helpers.resetState();
          await sleep(30);
        }
      }

      // 137. Zygarde evolves every 5 levels (owner 2026-11-06):
      //      Core (Lv 1) → 10% (5) → 50% (10) → 100% (15) → Mega (20). The Shop sells
      //      family 718 but shows and adopts the Core, whose art ships locally.
      if (__shouldRun('137')) {
        console.log("Running Test Case 137: Zygarde evolves every 5 levels, starting as Zygarde Core...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const state = window.__app_state__;
        const PD = await import('./pokemon_data.js');
        try {
          const chain = PD.EVOLUTIONS['718'].stages.map(s => `${s.level}:${s.id}:${s.name}`);
          assert(JSON.stringify(chain) === JSON.stringify([
            '1:90718:Zygarde Core', '5:10181:Zygarde 10% Forme', '10:718:Zygarde 50% Forme',
            '15:10120:Zygarde 100% Forme', '20:10301:Mega Zygarde'
          ]), `Zygarde chain is Core → 10% → 50% → 100% → Mega every 5 levels (got ${chain.join(', ')})`);
          for (const [lvl, id] of [[1, '90718'], [4, '90718'], [5, '10181'], [9, '10181'], [10, '718'], [15, '10120'], [19, '10120'], [20, '10301'], [30, '10301']]) {
            const evo = PD.EVOLUTIONS['718'];
            assert(String(evo.stages[PD.getStageIndexForLevel(evo, lvl)].id) === id, `Zygarde at Lv ${lvl} is ${id}`);
          }
          // Shop: still one buyable Zygarde (718), shown and adopted as the Core.
          assert(PD.isBuyablePokemonId(718), 'Zygarde (718) is still in the Shop');
          for (const id of [90718, 10181, 10120, 10301]) assert(!PD.isBuyablePokemonId(id), `Form ${id} is not sold separately`);
          helpers.openPokemonShop();
          await sleep(50);
          const zCard = document.querySelector('#shop-items-grid .shop-item-card[data-id="718"]');
          assert(zCard, 'The Shop has a Zygarde card');
          assert(zCard.querySelector('.shop-item-name').textContent.trim() === 'Zygarde Core', `The Shop sells it as 'Zygarde Core' (got '${zCard.querySelector('.shop-item-name').textContent.trim()}')`);
          assert(zCard.querySelector('.shop-item-sprite').getAttribute('src') === 'images/zygarde-core.png', 'The Shop card shows the Core art');
          zCard.click();
          await sleep(50);
          assert((document.getElementById('shop-confirm-name')?.textContent || 'Zygarde Core').includes('Zygarde Core'), 'The confirm screen names Zygarde Core');
          document.getElementById('close-shop-modal-btn')?.click();
          document.getElementById('pokemon-shop-modal')?.classList.add('hidden');
          await sleep(30);
          assert(PD.getFirstStageId('718') === '90718' && PD.getFirstStageId('384') === '384', 'Adoption starts Zygarde as the Core; other families at their own id');
          assert(PD.getArtworkUrl('90718') === 'images/zygarde-core.png', 'Zygarde Core art is local');
          assert(PD.getArtworkUrl('10120').endsWith('/official-artwork/10120.png'), 'Other forms use PokeAPI artwork');
          assert(PD.getSpriteUrl('10301').endsWith('/official-artwork/10301.png'), 'Mega Zygarde has no small sprite, so the mini HUD uses the artwork');
          const coreImg = await fetch('images/zygarde-core.png', { cache: 'no-store' });
          assert(coreImg.ok && (coreImg.headers.get('content-type') || '').includes('image/png'), 'images/zygarde-core.png is served');

          // Live: a Lv 4 Core shows the next evolution, then evolves at Lv 5.
          state.activePartnerInstanceId = '718_test';
          state.partnersData['718_test'] = { familyId: '718', level: 4, xp: 95, stageId: '90718' };
          helpers.renderState(false);
          await sleep(30);
          const evoText = () => (document.getElementById('evolution-helper')?.textContent || '').replace(/\u00a0/g, ' ');
          assert(document.getElementById('partner-name').textContent === 'Zygarde Core', 'Partner card shows Zygarde Core');
          assert(document.getElementById('pokemon-sprite').src.endsWith('images/zygarde-core.png'), 'Partner sprite is the local Core art');
          assert(evoText().includes('Zygarde 10% Forme') && evoText().includes('LV 5'), `Helper names the next form at LV 5 (got "${evoText()}")`);

          helpers.addXp(5);
          await sleep(100);
          assert(state.partnersData['718_test'].level === 5, `Zygarde reaches Lv 5 (got ${JSON.stringify(state.partnersData['718_test'])})`);
          assert(state.partnersData['718_test'].stageId === '10181', 'Zygarde Core evolves into Zygarde 10% Forme at Lv 5');
          helpers.renderState(false);
          await sleep(30);
          assert(document.getElementById('partner-name').textContent === 'Zygarde 10% Forme', 'Partner card shows Zygarde 10% Forme');
          assert(evoText().includes('Zygarde 50% Forme') && evoText().includes('LV 10'), `Next: 50% Forme at LV 10 (got "${evoText()}")`);

          // Mega Zygarde is the last form.
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          state.partnersData['718_test'] = { familyId: '718', level: 20, xp: 0, stageId: '10301' };
          helpers.renderState(false);
          await sleep(30);
          assert(document.getElementById('partner-name').textContent === 'Mega Zygarde', 'Lv 20 shows Mega Zygarde');
          assert(evoText().includes('Fully Evolved'), 'Mega Zygarde is fully evolved');
        } finally {
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          helpers.resetState();
          await sleep(30);
        }
      }

      // 138. New Mega Evolutions and forms in evolution paths (owner 2026-11-07).
      //      Normal/rare evolve every 5 levels, legendaries every 10, legendaries
      //      with a series of forms every 5. A chosen form can keep evolving
      //      (option.next), e.g. Gardevoir → Mega Gardevoir.
      if (__shouldRun('138')) {
        console.log("Running Test Case 138: New Megas & forms — linear, choice, and post-choice evolutions...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const state = window.__app_state__;
        const PD = await import('./pokemon_data.js');
        const modal = document.getElementById('eevee-modal');
        const name = () => document.getElementById('partner-name').textContent;
        const evoText = () => (document.getElementById('evolution-helper')?.textContent || '').replace(/\u00a0/g, ' ');
        const setPartner = (fid, level, stageId, xp = 0) => {
          state.activePartnerInstanceId = `${fid}_t138`;
          state.partnersData[`${fid}_t138`] = { familyId: fid, level, xp, stageId };
        };
        const closeNotifs = () => document.querySelectorAll('.notif-modal').forEach(el => el.remove());
        try {
          // (A) Data: every form is named, typed and never sold on its own; levels follow the rule.
          for (const [fid, evo] of Object.entries(PD.EVOLUTIONS)) {
            const ids = [...(evo.stages || []).map(s => s.id), ...(evo.options || []).flatMap(o => [o.id, ...(o.next || []).map(n => n.id)])];
            for (const id of ids) {
              if (id === fid) continue;
              assert(PD.POKEMON_MAP[id] && PD.POKEMON_TYPES[id], `Form ${id} (family ${fid}) has a name and a type`);
              assert(!PD.isBuyablePokemonId(id), `Form ${id} (family ${fid}) is not sold in the Shop`);
            }
          }
          const lastLevel = fid => { const e = PD.EVOLUTIONS[fid]; return e.options ? e.options[0].level : e.stages[e.stages.length - 1].level; };
          for (const fid of ['1', '4', '7', '63', '92', '129', '147', '152', '158', '172', '179', '246', '252', '255', '258', '374', '443', '498', '653', '656']) {
            assert(lastLevel(fid) === 15, `Family ${fid}: Mega at Lv 15 (5 after its Lv 10 form)`);
          }
          for (const fid of ['35', '95', '228', '447']) assert(lastLevel(fid) === 10, `Family ${fid}: Mega at Lv 10 (5 after its Lv 5 form)`);
          for (const fid of ['807', '386', '1017']) assert(lastLevel(fid) === 10, `Legendary ${fid}: evolves at Lv 10`);
          for (const fid of ['214', '303', '359']) assert(lastLevel(fid) === 5, `Family ${fid}: single-stage Mega at Lv 5 (owner 2026-11-07)`);
          const necro = PD.EVOLUTIONS['800'];
          assert(necro.options.every(o => o.level === 5 && o.next[0].id === '10157' && o.next[0].level === 10), 'Necrozma: Dusk Mane / Dawn Wings at Lv 5, Ultra at Lv 10');
          assert(JSON.stringify(PD.EVOLUTIONS['4'].options.map(o => o.name)) === '["Mega Charizard X","Mega Charizard Y"]', 'Charizard chooses Mega X or Y');

          // (B) Linear Mega: Venusaur evolves into Mega Venusaur at Lv 15.
          setPartner('1', 14, '3', 95);
          helpers.renderState(false);
          await sleep(30);
          assert(evoText().includes('Mega Venusaur') && evoText().includes('LV 15'), `Venusaur's helper names Mega Venusaur at LV 15 (got "${evoText()}")`);
          helpers.addXp(5);
          helpers.renderState(false);
          await sleep(100);
          assert(state.partnersData['1_t138'].stageId === '10033' && name() === 'Mega Venusaur', `Venusaur evolves into Mega Venusaur at Lv 15 (got ${JSON.stringify(state.partnersData['1_t138'])}, name "${name()}", active ${state.activePartnerInstanceId})`);
          closeNotifs();

          // (C) Choice after a linear line: a Lv 15 Charizard is offered Mega X or Y.
          modal.classList.add('hidden');
          setPartner('4', 15, '6');
          helpers.renderState(false);
          await sleep(50);
          assert(!modal.classList.contains('hidden'), 'Lv 15 Charizard opens the evolution choice');
          assert(modal.querySelector('h2').textContent.includes('Charizard') && !modal.querySelector('h2').textContent.includes('Charmander'), `Dialog names Charizard, not Charmander (got "${modal.querySelector('h2').textContent}")`);
          const opts = [...modal.querySelectorAll('.eevee-option-name')].map(e => e.textContent);
          assert(JSON.stringify(opts) === '["Mega Charizard X","Mega Charizard Y"]', `Choices are Mega Charizard X / Y (got ${JSON.stringify(opts)})`);
          modal.querySelectorAll('.eevee-option')[0].click();
          await sleep(100);
          assert(state.partnersData['4_t138'].stageId === '10034' && name() === 'Mega Charizard X', 'Picking X makes Mega Charizard X');
          closeNotifs();

          // (D) Ralts → Kirlia at Lv 5 (added 2026-11-15); a chosen form keeps evolving:
          //     Gardevoir → Mega Gardevoir at Lv 15, and back at Lv 14.
          const ralts = PD.EVOLUTIONS['280'];
          assert(JSON.stringify(ralts.stages.map(s => [s.level, s.id])) === '[[1,"280"],[5,"281"]]', 'Ralts line: Ralts Lv 1 → Kirlia Lv 5');
          assert(ralts.options.every(o => o.level === 10 && o.next[0].level === 15), 'Gardevoir / Gallade chosen at Lv 10, their Megas at Lv 15');
          assert(PD.getPokemonName(281) === 'Kirlia' && !PD.isBuyablePokemonId(281) && PD.isBuyablePokemonId(280), 'Kirlia is named and not sold; Ralts still is');
          modal.classList.add('hidden');
          setPartner('280', 4, '280', 95);
          helpers.renderState(false);
          await sleep(30);
          helpers.addXp(5);
          helpers.renderState(false);
          await sleep(100);
          assert(state.partnersData['280_t138'].level === 5 && state.partnersData['280_t138'].stageId === '281' && name() === 'Kirlia', 'Ralts evolves into Kirlia at Lv 5');
          assert(modal.classList.contains('hidden'), 'No Gardevoir/Gallade choice yet at Lv 5');
          closeNotifs();
          setPartner('280', 9, '281', 95);
          helpers.renderState(false);
          await sleep(30);
          helpers.addXp(5);
          helpers.renderState(false);
          await sleep(100);
          assert(!modal.classList.contains('hidden'), 'Kirlia reaching Lv 10 opens the Gardevoir / Gallade choice');
          assert(JSON.stringify([...modal.querySelectorAll('.eevee-option-name')].map(e => e.textContent)) === '["Gardevoir","Gallade"]', 'Choices are Gardevoir / Gallade');
          modal.classList.add('hidden');
          closeNotifs();
          setPartner('280', 14, '282', 95);
          helpers.renderState(false);
          await sleep(30);
          assert(evoText().includes('Mega Gardevoir') && evoText().includes('LV 15'), `Gardevoir's helper names Mega Gardevoir at LV 15 (got "${evoText()}")`);
          helpers.addXp(5);
          helpers.renderState(false);
          await sleep(100);
          assert(state.partnersData['280_t138'].stageId === '10051' && name() === 'Mega Gardevoir', 'Gardevoir evolves into Mega Gardevoir at Lv 15');
          closeNotifs();
          helpers.addXp(-5, { quiet: true });
          helpers.renderState(false);
          await sleep(50);
          assert(state.partnersData['280_t138'].level === 14 && state.partnersData['280_t138'].stageId === '282', 'Dropping to Lv 14 goes back to Gardevoir, not Kirlia');

          // (E) An old Lv 17 Ralts that never chose (saved as '280') is moved to Kirlia by
          //     diagnostics on load, then picking Gallade lands straight on Mega Gallade.
          modal.classList.add('hidden');
          setPartner('280', 17, '280');
          runStateDiagnostics();
          assert(state.partnersData['280_t138'].stageId === '281', `Diagnostics move an unchosen Lv 17 Ralts to Kirlia (got ${state.partnersData['280_t138'].stageId})`);
          helpers.renderState(false);
          await sleep(50);
          assert(!modal.classList.contains('hidden'), 'Lv 17 Kirlia opens the choice');
          [...modal.querySelectorAll('.eevee-option')].find(o => o.textContent.includes('Gallade')).click();
          await sleep(100);
          assert(state.partnersData['280_t138'].stageId === '10068' && name() === 'Mega Gallade', 'A Lv 17 Ralts that picks Gallade becomes Mega Gallade');
          closeNotifs();

          // (F) Necrozma: choose Dawn Wings at Lv 5, Ultra Necrozma at Lv 10.
          modal.classList.add('hidden');
          setPartner('800', 9, '10156', 95);
          helpers.renderState(false);
          await sleep(30);
          assert(evoText().includes('Ultra Necrozma') && evoText().includes('LV 10'), `Dawn Wings helper names Ultra Necrozma at LV 10 (got "${evoText()}")`);
          helpers.addXp(5);
          helpers.renderState(false);
          await sleep(100);
          assert(state.partnersData['800_t138'].stageId === '10157' && name() === 'Ultra Necrozma', 'Dawn Wings Necrozma becomes Ultra Necrozma at Lv 10');
          closeNotifs();

          // (G) Partners saved before this change stay valid: a Lv 12 Ultra Necrozma, a Lv 7
          //     Lycanroc (now "Midday"), a Lv 6 Toxtricity (now "Amped"), a Lv 11 Mega Absol.
          state.partnersData['n_old'] = { familyId: '800', level: 12, xp: 0, stageId: '10157' };
          state.partnersData['l_old'] = { familyId: '744', level: 7, xp: 0, stageId: '745' };
          state.partnersData['t_old'] = { familyId: '847', level: 6, xp: 0, stageId: '849' };
          state.partnersData['a_old'] = { familyId: '359', level: 11, xp: 0, stageId: '10057' };
          const diag = StateModule.runStateDiagnostics();
          const ours = diag.issues.filter(i => /n_old|l_old|t_old|a_old|family (800|744|847|359)\b/.test(i));
          assert(ours.length === 0, `Saved partners on the new paths need no fixing (got ${JSON.stringify(ours)})`);
          assert(state.partnersData['l_old'].stageId === '745' && state.partnersData['n_old'].stageId === '10157', 'Saved Lycanroc and Ultra Necrozma keep their forms');

          // (H) Legendaries that never changed: Zeraora gets Mega Zeraora at Lv 10; Deoxys chooses a Forme.
          assert(PD.resolveStageId('807', 10, '807') === '10319' && PD.resolveStageId('807', 9, '807') === '807', 'Zeraora becomes Mega Zeraora at Lv 10');
          setPartner('386', 10, '386');
          modal.classList.add('hidden');
          helpers.renderState(false);
          await sleep(50);
          const dOpts = [...modal.querySelectorAll('.eevee-option-name')].map(e => e.textContent);
          assert(dOpts.length === 3 && dOpts.every(n => n.includes('Forme Deoxys')), `Lv 10 Deoxys chooses a Forme (got ${JSON.stringify(dOpts)})`);
          modal.classList.add('hidden');
        } finally {
          closeNotifs();
          modal.classList.add('hidden');
          helpers.resetState();
          await sleep(30);
        }
      }

      // ==========================================
      // Test Case 139: Stars to Spend card — calm below 5, pastel prism at 5+
      // ==========================================
      if (__shouldRun('139')) {
        console.log("Running Test Case 139: Stars to Spend card — calm below 5, pastel prism at 5+...");
        const helpers = window.__test_helpers__;
        const state = window.__app_state__;
        helpers.resetState();
        try {
          const card = document.querySelector('#vault-modal .vault-stat-card.stat-spendable');
          const need = document.getElementById('vault-stat-need');
          assert(card && need, 'Stars to Spend card and its "more" hint exist');
          assert(!document.querySelector('#vault-modal .stat-spendable .ribbon'), 'No READY badge on the card (owner decision)');

          const setStars = (earned, traded) => {
            state.starVault.earnedDates = Array.from({ length: earned }, (_, i) => `2026-06-${String(i + 1).padStart(2, '0')}`);
            state.starVault.totalTraded = traded;
            helpers.renderVault();
          };

          // Below 5: calm slate + hint
          setStars(3, 0);
          assert(!card.classList.contains('can-afford'), '3 stars: card stays calm');
          assert(!need.classList.contains('hidden') && need.textContent === '2 more ⭐', `3 stars: hint reads "2 more ⭐" (got "${need.textContent}")`);
          assert(getComputedStyle(card).backgroundImage === 'none', '3 stars: calm card has no gradient');
          const calmBtn = document.getElementById('vault-trade-open-btn');
          assert(calmBtn.classList.contains('locked-shop') && !calmBtn.disabled, '3 stars: shop button is locked-shop but still tappable');
          assert(getComputedStyle(calmBtn).backgroundColor === 'rgb(226, 232, 240)', `3 stars: shop button is calm slate, not yellow (got ${getComputedStyle(calmBtn).backgroundColor})`);

          setStars(0, 0);
          assert(need.textContent === '5 more ⭐', '0 stars: hint reads "5 more ⭐"');

          // Exactly 5 (after trading): prism
          setStars(90, 85);
          assert(card.classList.contains('can-afford'), '5 to spend: card turns prism');
          assert(!need.classList.contains('hidden') && need.textContent === '5 more ⭐ for Rare', `5 to spend: next-goal line reads "5 more ⭐ for Rare" (got "${need.textContent}")`);
          assert(getComputedStyle(card).backgroundImage.includes('linear-gradient'), '5 to spend: pastel prism gradient applied');

          // The shop button pops ONCE when ready (no infinite pulse)
          const shopBtn = document.getElementById('vault-trade-open-btn');
          const shopCs = getComputedStyle(shopBtn);
          assert(shopBtn.classList.contains('ready-to-unlock'), '5 to spend: shop button is ready-to-unlock');
          assert(shopBtn.textContent.includes('(Ready for a Normal Pokémon!)'), `5 to spend: button names the Normal tier (got "${shopBtn.textContent}")`);
          assert(getComputedStyle(shopBtn).backgroundColor !== 'rgb(226, 232, 240)', '5 to spend: shop button leaves the calm slate');
          assert(shopCs.animationName === 'shop-ready-pop' && shopCs.animationIterationCount === '1', `Ready shop button plays a single pop (got ${shopCs.animationName} × ${shopCs.animationIterationCount})`);

          // Option 3 (owner, 2026-11-15): next-goal line + best tier on the button, at each tier edge.
          const tierCases = [
            [9, '1 more ⭐ for Rare', 'Ready for a Normal Pokémon!'],
            [10, '5 more ⭐ for Legendary', 'Ready for a Rare Pokémon!'],
            [12, '3 more ⭐ for Legendary', 'Ready for a Rare Pokémon!'],
            [15, 'Legendary ready!', 'Ready for any Pokémon, even a Legendary!'],
            [40, 'Legendary ready!', 'Ready for any Pokémon, even a Legendary!'],
          ];
          for (const [n, hint, cta] of tierCases) {
            setStars(n, 0);
            assert(need.textContent === hint, `${n} to spend: hint reads "${hint}" (got "${need.textContent}")`);
            assert(shopBtn.textContent.includes(`(${cta})`), `${n} to spend: button reads "${cta}" (got "${shopBtn.textContent}")`);
          }
          assert(getComputedStyle(need).color === getComputedStyle(document.getElementById('vault-stat-remaining')).color, 'Next-goal line uses the prism card ink, same as the number');

          // 15 (Kepler's real numbers), then spending back below 5 returns to calm
          setStars(100, 85);
          assert(card.classList.contains('can-afford') && document.getElementById('vault-stat-remaining').textContent === '15', '15 to spend: prism with count 15');
          setStars(100, 96);
          assert(!card.classList.contains('can-afford') && need.textContent === '1 more ⭐', 'Spending down to 4 returns to calm with "1 more ⭐"');

          // Feature review panel fixes (2026-11-14): hint contrast, ring not lip, single price source, copy.
          const ringOnly = (cs) => /^rgb\(\d+, \d+, \d+\) 0px 0px 0px 2px$/.test(cs.boxShadow);
          assert(getComputedStyle(need).color === 'rgb(71, 85, 105)', `Hint ink is #475569, ~7:1 on the calm card (got ${getComputedStyle(need).color})`);
          assert(calmBtn.textContent.includes('unlock Pokémon!'), 'Calm button subtext spells "Pokémon"');
          setStars(0, 0);
          assert(need.textContent === `${getPokemonCost(25)} more ⭐`, `Vault threshold matches the Shop's Common price, getPokemonCost(25) (got "${need.textContent}")`);
          setStars(10, 0);
          let cs = getComputedStyle(card);
          assert(cs.transform === 'none', `Prism card has no lift: not tappable (got ${cs.transform})`);
          assert(ringOnly(cs) && cs.boxShadow.startsWith('rgb(196, 181, 253)'), `Prism card has an even lavender ring, no lip (got ${cs.boxShadow})`);
          document.body.dataset.theme = 'unicorn';
          cs = getComputedStyle(card);
          assert(cs.transform === 'none' && ringOnly(cs) && cs.boxShadow.startsWith('rgb(215, 163, 239)'), `Unicorn: prism card has an orchid ring, no lip (got ${cs.boxShadow})`);
          setStars(3, 0);
          assert(getComputedStyle(calmBtn).backgroundColor === 'rgb(226, 232, 240)', 'Unicorn: shop button is calm slate below 5');
          assert(getComputedStyle(need).color === 'rgb(71, 85, 105)', 'Unicorn: hint ink is #475569');
          document.body.dataset.theme = 'pokemon';
          setStars(4, 0);
          assert(!card.classList.contains('can-afford') && need.textContent === '1 more ⭐', 'Threshold is one star below the cheapest Shop price');
        } finally {
          document.body.dataset.theme = 'pokemon';
          helpers.resetState();
          await sleep(30);
        }
      }

      if (__shouldRun('141')) {
        console.log("Running Test Case 141: Scrolling kid modals keep the scrollbar inside the rounded corners...");
        // Owner, 2026-11-15 (Android tablet screenshot): the partner picker's scrollbar ran past the
        // modal's rounded top and bottom. border-radius doesn't clip a scroller's own scrollbar, so the
        // scrolling shells get a 12px transparent top/bottom border (padding drops 12px to compensate).
        const shells = [
          ['#partner-modal .modal-content', 13],
          ['#pokemon-shop-modal .modal-content', 13],
          ['#vault-modal .vault-modal-content', 13],
          ['#partner-showcase-modal .partner-showcase-content', 12],
        ];
        for (const theme of ['pokemon', 'unicorn']) {
          document.body.dataset.theme = theme;
          for (const [sel, padTop] of shells) {
            const el = document.querySelector(sel);
            assert(el, `${sel} exists`);
            const cs = getComputedStyle(el);
            const clear = (c) => c === 'transparent' || /rgba\(\d+, \d+, \d+, 0\)/.test(c);
            assert(cs.borderTopWidth === '12px' && cs.borderBottomWidth === '12px', `${theme}: ${sel} has 12px top/bottom borders (got ${cs.borderTopWidth} / ${cs.borderBottomWidth})`);
            assert(clear(cs.borderTopColor) && clear(cs.borderBottomColor) && cs.borderLeftWidth === '0px', `${theme}: ${sel} borders are transparent, sides stay borderless`);
            assert(cs.backgroundOrigin === 'border-box', `${theme}: ${sel} background starts at the outer edge`);
            assert(cs.paddingTop === `${padTop}px`, `${theme}: ${sel} padding-top drops by 12px to ${padTop}px (got ${cs.paddingTop})`);
            assert(['auto', 'scroll'].includes(cs.overflowY), `${theme}: ${sel} is the scroller (overflow-y ${cs.overflowY})`);
          }
          // One place to change: the inset is a token, and paddings/pills derive from it.
          const vaultShell = document.querySelector('#vault-modal .vault-modal-content');
          assert(getComputedStyle(vaultShell).getPropertyValue('--shell-scroll-inset').trim() === '12px', `${theme}: --shell-scroll-inset is 12px`);
          vaultShell.style.setProperty('--shell-scroll-inset', '16px');
          const tuned = getComputedStyle(vaultShell);
          const tunedPill = getComputedStyle(document.getElementById('close-vault-modal-btn'));
          assert(tuned.borderTopWidth === '16px' && tuned.paddingTop === '9px' && tunedPill.top === '-1px', `${theme}: changing only the token moves border, padding and × pill together (got ${tuned.borderTopWidth} / ${tuned.paddingTop} / ${tunedPill.top})`);
          vaultShell.style.removeProperty('--shell-scroll-inset');
          const pill = getComputedStyle(document.getElementById('close-vault-modal-btn'));
          assert(pill.top === '3px', `${theme}: Vault × pill moves up 12px to stay put (got ${pill.top})`);
        }
        document.body.dataset.theme = 'pokemon';
      }

      if (__shouldRun('142')) {
        console.log("Running Test Case 142: Big Buttons day preview — look at any day without the PIN, PIN only to edit a past day...");
        // Owner, 2026-11-15 (prd_simplified_chart_style.md §3.3): a pill tap in the current week
        // only changes which day the cards show. Nothing is saved; a past-day ball still needs the PIN.
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const state = window.__app_state__;
        const fmt = dt => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
        const addDays = (s0, n) => { const d = new Date(s0 + 'T00:00:00'); d.setDate(d.getDate() + n); return fmt(d); };
        const chart = document.querySelector('.chart-container');
        const strip = document.getElementById('simplified-day-strip');
        const cards = document.getElementById('simplified-cards-list');
        const title = document.getElementById('simplified-day-title');
        const pwModal = document.getElementById('password-modal');
        const confirmModal = document.getElementById('confirm-modal');
        const pill = (d) => strip.querySelector(`.simplified-day-pill[data-day="${d}"]`);
        const prevFuture = window.__mock_allow_future_edits__;
        try {
          window.__mock_allow_future_edits__ = false;
          state.reward = 'Sticker Pack';
          state.megaReward = 'Unicorn Plush';
          state.chartStyle = 'big-buttons';
          // Column 0 = two days ago, 1 = yesterday, 2 = today, 4 = two days ahead.
          const weekStart = addDays(fmt(new Date()), -2);
          state.weekStartDate = weekStart;
          state.weekStartDay = new Date(weekStart + 'T00:00:00').getDay();
          const todayDay = (state.weekStartDay + 2) % 7;
          state.activeDay = todayDay;
          state.lockPastDays = true;
          helpers.clearParentGrace();
          helpers.setViewingWeekStartDate(weekStart);
          helpers.renderState(true);
          await sleep(30);
          const task = state.tasks.find(t => !t.deletedAt && t.active !== false);

          // (a) Past pill: preview, no PIN, nothing saved.
          pill(0).click();
          await sleep(30);
          assert(pwModal.classList.contains('hidden') && confirmModal.classList.contains('hidden'), "Past pill: no PIN and no 'Switch Day?'");
          assert(state.activeDay === todayDay, "Past pill: activeDay is unchanged (preview is runtime-only)");
          assert(helpers.getBigButtonsPreviewCol() === 0, "Past pill: column 0 is previewed");
          assert(chart.classList.contains('is-preview-day') && chart.dataset.preview === 'past' && chart.classList.contains('preview-needs-pin'), "Past preview: container flags past + needs PIN");
          assert(pill(0).classList.contains('is-focused') && pill(0).getAttribute('aria-pressed') === 'true', "Past preview: the tapped pill is focused");
          assert(pill(2).dataset.columnState === 'active_today', "Past preview: today's pill keeps its active column state");
          // Owner 2026-11-15: yellow follows the day the cards show; today's pill goes plain while previewing.
          const settle = (el) => { getComputedStyle(el).backgroundImage; el.getAnimations().forEach(an => an.finish()); };
          settle(pill(0)); settle(pill(2));
          assert(getComputedStyle(pill(0)).backgroundImage.includes('rgb(255, 216, 74)'), `Past preview: previewed pill takes the active-day yellow (got ${getComputedStyle(pill(0)).backgroundImage})`);
          assert(getComputedStyle(pill(0).querySelector('.simplified-pill-day')).color === 'rgb(30, 41, 59)', "Past preview: previewed pill label is #1e293b (Rule 13B)");
          assert(getComputedStyle(pill(2)).backgroundImage === 'none' && getComputedStyle(pill(2)).backgroundColor === 'rgb(255, 255, 255)', "Past preview: today's pill is plain white while previewing");
          assert(getComputedStyle(pill(0).querySelector('.simplified-pill-star')).backgroundColor !== 'rgb(255, 255, 255)', "Past preview: no white icon disc any more");
          document.body.dataset.theme = 'unicorn';
          settle(pill(0));
          assert(getComputedStyle(pill(0)).backgroundImage.includes('rgb(254, 240, 138)'), `Unicorn: previewed pill takes the gold→blush today gradient (got ${getComputedStyle(pill(0)).backgroundImage})`);
          document.body.dataset.theme = 'pokemon';
          assert(cards.querySelector('input[data-day="0"]') && !cards.querySelector('input[data-day="2"]'), "Past preview: cards show column 0");
          assert(title.textContent.includes("'s Quests"), `Past preview title (got ${title.textContent})`);
          const pastCard = cards.querySelector('.simplified-task-card:not(.is-rest):not(.is-out-of-range)');
          assert(getComputedStyle(pastCard).boxShadow === 'none', "Past preview: cards drop the candy lip");
          const pastCell = pastCard.querySelector('.simplified-card-cell');
          assert(getComputedStyle(pastCell, '::before').content !== 'none', "Past preview with the lock on: padlock badge on the ball");

          // (b) Future pill: preview, "coming soon", disabled balls, no padlock, never a PIN.
          pill(4).click();
          await sleep(30);
          assert(pwModal.classList.contains('hidden'), "Future pill: no PIN");
          assert(helpers.getBigButtonsPreviewCol() === 4 && chart.dataset.preview === 'future' && !chart.classList.contains('preview-needs-pin'), "Future preview: container flags future, no PIN");
          assert(title.textContent.includes('coming soon'), `Future preview title says coming soon (got ${title.textContent})`);
          const futInputs = [...cards.querySelectorAll('input[data-day="4"]')];
          assert(futInputs.length > 0 && futInputs.every(i => i.disabled), "Future preview: balls are disabled");
          assert(futInputs.some(i => i.getAttribute('aria-label').includes('Coming soon')), "Future preview: aria-label explains 'Coming soon'");
          const futCell = cards.querySelector('.simplified-task-card:not(.is-rest):not(.is-out-of-range) .simplified-card-cell');
          assert(getComputedStyle(futCell, '::before').content === 'none', "Future preview: no padlock");

          // (c) Today's pill returns to the active day.
          const backBtn = document.getElementById('simplified-back-to-today-btn');
          const banner = document.querySelector('.simplified-day-banner');
          assert(!backBtn.classList.contains('hidden') && backBtn.textContent.includes('Back to Today'), "Future preview: ⚡ Back to Today shows in the day title row");
          assert(document.getElementById('back-to-today-btn').classList.contains('hidden'), "Big Buttons: the copy under the dates stays hidden (dates row never grows)");
          const bannerWithBtn = banner.getBoundingClientRect().height;
          const btnRect = backBtn.getBoundingClientRect();
          const titleRect = document.getElementById('simplified-day-title').getBoundingClientRect();
          assert(btnRect.left > titleRect.right && Math.abs(btnRect.top + btnRect.height / 2 - (titleRect.top + titleRect.height / 2)) < 6, "Back to Today sits on the title's row, to its right");
          const bcs = getComputedStyle(backBtn);
          assert(bcs.borderTopWidth === '0px' && bcs.borderTopLeftRadius === '999px' && bcs.fontFamily.includes('Fredoka'), `Back to Today uses the app's pill skin (border ${bcs.borderTopWidth}, radius ${bcs.borderTopLeftRadius}, font ${bcs.fontFamily})`);
          assert(backBtn.querySelector('.btt-bolt') && getComputedStyle(backBtn.querySelector('.btt-bolt')).filter.includes('drop-shadow'), "The ⚡ gets a dark outline so it shows on yellow");
          pill(2).click();
          await sleep(30);
          assert(helpers.getBigButtonsPreviewCol() === null && !chart.classList.contains('is-preview-day'), "Today pill clears the preview");
          assert(cards.querySelector('input[data-day="2"]'), "Cards are back on today");
          assert(backBtn.classList.contains('hidden'), "On today, Back to Today is hidden");
          assert(Math.abs(banner.getBoundingClientRect().height - bannerWithBtn) < 1, `The title row keeps its height without the button (${bannerWithBtn} vs ${banner.getBoundingClientRect().height})`);

          // (c2) ⚡ Back to Today ends a past-day preview (owner 2026-11-15).
          pill(0).click();
          await sleep(30);
          assert(!backBtn.classList.contains('hidden'), "Past preview: ⚡ Back to Today shows");
          backBtn.click();
          await sleep(30);
          assert(helpers.getBigButtonsPreviewCol() === null && state.activeDay === todayDay && cards.querySelector('input[data-day="2"]'), "Back to Today returns the cards to today");
          assert(backBtn.classList.contains('hidden'), "Back to Today hides itself once on today");

          // (d) Past ball → PIN → unlocks that day; a second tap catches it (owner 2026-11-15).
          pill(0).click();
          await sleep(30);
          cards.querySelector(`input[data-day="0"][data-task="${task.id}"]`).click();
          await sleep(40);
          assert(!pwModal.classList.contains('hidden'), "Past-day ball asks for the PIN");
          document.getElementById('password-input').value = helpers.ADMIN_PASSWORD;
          document.getElementById('password-submit-btn').click();
          await sleep(60);
          assert(state.activeDay === state.weekStartDay % 7, "After the PIN, activeDay is the previewed past day");
          assert(!state.grid[`${weekStart}-${task.id}`], "After the PIN, the ball is NOT ticked yet (unlock only)");
          assert(helpers.getBigButtonsPreviewCol() === null && !chart.classList.contains('is-preview-day'), "After the PIN, the day shows unlocked (no preview, no padlock)");
          const unlockedInput = cards.querySelector(`input[data-day="0"][data-task="${task.id}"]`);
          assert(unlockedInput && !unlockedInput.checked && !unlockedInput.disabled, "The unlocked ball is tappable and still empty");
          unlockedInput.click();
          await sleep(40);
          assert(pwModal.classList.contains('hidden') && confirmModal.classList.contains('hidden'), "Second tap: no PIN or confirm");
          assert(state.grid[`${weekStart}-${task.id}`] === true, "Second tap catches the ball");

          // (e) During the grace window another past day ticks with no 'Switch Day?'.
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          pill(1).click();
          await sleep(30);
          // Owner 2026-12-17: in the edit window a past pill switches to that day
          // unlocked, so its cards look active before the first tap (no preview fade).
          assert(confirmModal.classList.contains('hidden') && pwModal.classList.contains('hidden'), "Grace window: a past pill asks for no PIN or 'Switch Day?'");
          assert(state.activeDay === (state.weekStartDay + 1) % 7 && helpers.getBigButtonsPreviewCol() === null, "Grace window: a past pill makes that day active (not a preview)");
          assert(!chart.classList.contains('is-preview-day') && !chart.classList.contains('preview-needs-pin'), "Grace window: no preview flags on the container");
          const graceCard = cards.querySelector('.simplified-task-card:not(.is-rest):not(.is-out-of-range)');
          assert(graceCard && getComputedStyle(graceCard).boxShadow !== 'none', "Grace window: the day's cards keep their candy lip (look active)");
          const graceInput = cards.querySelector(`input[data-day="1"][data-task="${task.id}"]`);
          assert(graceInput && !graceInput.disabled, "Grace window: the day's balls are tappable");
          // Future days stay a 'coming soon' preview even in the edit window.
          pill(4).click();
          await sleep(30);
          assert(helpers.getBigButtonsPreviewCol() === 4 && chart.dataset.preview === 'future' && state.activeDay === (state.weekStartDay + 1) % 7, "Grace window: a future pill is still only a preview");
          pill(1).click();
          await sleep(30);
          assert(state.activeDay === (state.weekStartDay + 1) % 7 && helpers.getBigButtonsPreviewCol() === null, "Grace window: the active past pill clears the future preview");
          cards.querySelector(`input[data-day="1"][data-task="${task.id}"]`).click();
          await sleep(40);
          assert(confirmModal.classList.contains('hidden') && pwModal.classList.contains('hidden'), "Grace window: no 'Switch Day?' and no PIN");
          assert(state.activeDay === (state.weekStartDay + 1) % 7 && state.grid[`${addDays(weekStart, 1)}-${task.id}`] === true, "Grace window: switched to yesterday and ticked it");
          helpers.clearParentGrace({ revertToToday: true });
          await sleep(30);
          assert(state.activeDay === todayDay, "Ending the grace window returns activeDay to today");
          // Owner 2026-11-15: but the screen stays on the day being edited, locked again.
          assert(helpers.getBigButtonsPreviewCol() === 1 && chart.classList.contains('preview-needs-pin'), "Locking again keeps showing yesterday as a locked preview");
          assert(cards.querySelector('input[data-day="1"]') && !cards.querySelector('input[data-day="2"]'), "Locking again: the cards still show yesterday");
          assert(cards.querySelector(`input[data-day="1"][data-task="${task.id}"]`).checked, "Locking again: yesterday's catch is still shown");

          // (f) Auto-return after the idle window (1.5 s in test mode, 60 s live).
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          pill(4).click();
          await sleep(30);
          assert(helpers.getBigButtonsPreviewCol() === 4, "Previewing a future day again");
          await sleep(1700, true);
          assert(helpers.getBigButtonsPreviewCol() === null && !chart.classList.contains('is-preview-day') && cards.querySelector('input[data-day="2"]'), "After a quiet minute the cards return to today");

          // (g) Parent modes and the Standard grid ignore previews.
          pill(0).click();
          await sleep(30);
          document.getElementById('exceptions-btn').click();
          await sleep(40);
          // Owner 2026-11-15: Exception Mode edits the whole week; day headers are inert and there's no Back to Today.
          state.activeDay = state.weekStartDay % 7; // e.g. left on a past day from an earlier edit window
          helpers.renderState(false);
          await sleep(30);
          assert(document.getElementById('back-to-today-btn').classList.contains('hidden'), "Exception Mode: no Back to Today, even off today");
          document.querySelector('.day-header[data-day="1"]').click();
          await sleep(30);
          assert(state.activeDay === state.weekStartDay % 7, "Exception Mode: a day-header tap doesn't change the active day");
          document.getElementById('exceptions-done-btn').click();
          await sleep(40);
          assert(helpers.getBigButtonsPreviewCol() === null, "Exception Mode drops the preview");
          assert(state.activeDay === todayDay && cards.querySelector('input[data-day="2"]'), "Done ✅ in Big Buttons lands back on today");
          assert(document.getElementById('back-to-today-btn').classList.contains('hidden'), "Done ✅: no Back to Today needed");
        } finally {
          window.__mock_allow_future_edits__ = prevFuture;
          helpers.clearBigButtonsPreview();
          helpers.clearParentGrace();
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          ['confirm-modal', 'password-modal'].forEach(id => document.getElementById(id).classList.add('hidden'));
          helpers.resetState();
          await sleep(30);
        }
      }

      if (__shouldRun('143')) {
        console.log("Running Test Case 143: Left cards stay top-aligned when stretched (partner hugs, badge takes the extra)...");
        // Owner, 2026-11-15 (option C): next to a taller chart the partner card showed dead space and
        // the badge card's header floated mid-card. Header pinned top; badge grows 60→88px and centres.
        for (const theme of ['pokemon', 'unicorn']) {
          document.body.dataset.theme = theme;
          const card = document.querySelector('.weekly-badge-card');
          const slot = document.getElementById('weekly-badge-slot');
          const status = document.getElementById('badge-status');
          assert(isFlexStart(getComputedStyle(card).justifyContent), `${theme}: badge card header sits at the top (justify-content ${getComputedStyle(card).justifyContent})`);
          const prevH = card.style.height;
          card.style.height = '420px';
          const cr = card.getBoundingClientRect(), hr = card.querySelector('.weekly-badge-header').getBoundingClientRect();
          const sr = slot.getBoundingClientRect(), tr = status.getBoundingClientRect();
          assert(hr.top - cr.top < 24, `${theme}: header stays within the top padding when the card is tall (gap ${Math.round(hr.top - cr.top)}px)`);
          assert(Math.abs(sr.height - 88) < 1 && Math.abs(sr.width - sr.height) < 1, `${theme}: badge grows to an 88px circle when there is room (got ${sr.width}×${sr.height})`);
          const above = sr.top - hr.bottom, below = cr.bottom - tr.bottom;
          assert(above > 40 && below > 40, `${theme}: badge + status centre in the leftover space (above ${Math.round(above)}, below ${Math.round(below)})`);
          card.style.height = prevH;
          assert(slot.getBoundingClientRect().height >= 59.5, `${theme}: badge never shrinks below 60px`);
          const xp = document.getElementById('current-xp');
          assert(parseFloat(getComputedStyle(xp).marginLeft) > 0 || xp.getBoundingClientRect().left > document.querySelector('.trainer-card .xp-label').getBoundingClientRect().left + 40, `${theme}: "85 / 100" is grouped on the right of the XP row`);
        }
        document.body.dataset.theme = 'pokemon';
      }

      if (__shouldRun('144')) {
        console.log("Running Test Case 144: Princess background sparkles — only in the open pink sky, only when nothing else is going on...");
        // Owner, 2026-11-15: decorative easter egg, every 5–15 s (2026-11-18), Unicorn theme only, never over panels.
        const prevTheme = document.body.dataset.theme;
        const helpers = window.__test_helpers__;
        const openModals = [...document.querySelectorAll('.modal:not(.hidden)')]; // e.g. a leftover level-up popup
        openModals.forEach(m => m.classList.add('hidden'));
        try {
          document.body.dataset.theme = 'pokemon';
          assert(!helpers.canSparkle() && helpers.spawnBackgroundSparkles(3).length === 0, "Pokémon theme: no sparkles");
          document.body.dataset.theme = 'unicorn';
          const sp = await import('./sparkles.js');
          assert(sp.SPARKLE_MIN_MS === 5000 && sp.SPARKLE_MAX_MS === 15000, `sparkles every 5–15 s (got ${sp.SPARKLE_MIN_MS}–${sp.SPARKLE_MAX_MS} ms)`);
          assert(helpers.canSparkle(), `Unicorn theme with nothing open: sparkles allowed (hidden=${document.hidden}, booting=${document.body.classList.contains('app-booting')}, open modals=${[...document.querySelectorAll('.modal:not(.hidden)')].map(m => m.id || m.className).join('|')}, busy=${!!document.querySelector('.layout-container.exception-mode, .layout-container.last-week-edit')})`);
          // The headless viewport is small (≈780×437) with little open sky, and spots are random: retry.
          let made = [];
          for (let i = 0; i < 25 && made.length === 0; i++) made = helpers.spawnBackgroundSparkles(3);
          assert(made.length >= 1, `at least one free spot in the pink sky (made ${made.length}; vp ${innerWidth}x${innerHeight}; samples ${[[5,5],[innerWidth/2,8],[8,innerHeight/2],[innerWidth-8,innerHeight-8]].map(([x,y])=>{const e=document.elementFromPoint(x,y);return e?(e.tagName+'.'+e.className+'#'+e.id):'null'}).join(' | ')})`);
          const layer = document.querySelector('.bg-sparkle-layer');
          assert(layer && getComputedStyle(layer).pointerEvents === 'none' && layer.getAttribute('aria-hidden') === 'true', "sparkle layer is untappable and hidden from screen readers");
          for (const s of made) {
            const x = parseFloat(s.style.getPropertyValue('--x')), y = parseFloat(s.style.getPropertyValue('--y'));
            const under = document.elementFromPoint(x, y);
            assert(under && (['HTML', 'BODY'].includes(under.tagName) || ['app-container', 'layout-container', 'game-header'].some(c => under.classList.contains(c))), `sparkle at ${x},${y} sits on the sky, not on ${under && (under.id || under.className)}`);
            assert(!s.closest('.chart-container, .trainer-card, .mega-milestone-card, .bottom-section'), "sparkle is not inside a panel");
            assert(getComputedStyle(s).animationName === 'bg-sparkle-twinkle', "sparkle twinkles");
          }
          document.body.dataset.theme = 'pokemon';
          assert(getComputedStyle(layer).display === 'none', "switching to Pokémon hides any sparkle in flight");
          document.body.dataset.theme = 'unicorn';
          // Busy moments: no sparkles.
          const modal = document.getElementById('confirm-modal');
          modal.classList.remove('hidden');
          assert(!helpers.canSparkle(), "an open modal pauses sparkles");
          modal.classList.add('hidden');
          const lc = document.querySelector('.layout-container');
          lc.classList.add('exception-mode');
          assert(!helpers.canSparkle(), "Exception Mode pauses sparkles");
          lc.classList.remove('exception-mode');
          document.body.classList.add('idle-mode');
          assert(!helpers.canSparkle(), "idle mode (tablet may sleep): no sparkles");
          document.body.classList.remove('idle-mode');
          document.body.classList.add('app-booting');
          assert(!helpers.canSparkle(), "boot skeleton: no sparkles");
          document.body.classList.remove('app-booting');
          // Sparkles clean themselves up.
          await sleep(2800, true); // real time: twinkle 1.6s + 260ms stagger each + 400ms fallback timer
          assert(layer.children.length === 0, `sparkles remove themselves after twinkling (left ${layer.children.length})`);
        } finally {
          document.querySelector('.bg-sparkle-layer')?.replaceChildren();
          openModals.forEach(m => m.classList.remove('hidden'));
          document.body.dataset.theme = prevTheme || 'pokemon';
        }
      }

      // ==========================================
      // Test Case 140: Activity icon picker (docs/prd_activity_icon_picker.md §10)
      // ==========================================
      if (__shouldRun('140')) {
        console.log("Running Test Case 140: Activity icon picker — stacked dialog, curated groups, emoji search, off-list kept...");
        const helpers = window.__test_helpers__;
        const live = window.__app_state__;
        helpers.resetState();
        await sleep(30);
        const $ = id => document.getElementById(id);
        const shown = el => !!el && el.getClientRects().length > 0;
        const dialog = $('admin-emoji-dialog');
        const body = $('admin-emoji-body');
        const search = $('admin-emoji-search');
        const isOpen = () => !dialog.classList.contains('hidden');
        const rows = () => [...document.querySelectorAll('#admin-tasks-list .admin-task-item')].filter(r => r.dataset.removed !== '1');
        const cell = (e) => body.querySelector(`.adm-emoji-cell[data-emoji="${e}"]`);
        const cellsShown = () => [...body.querySelectorAll('.adm-emoji-cell')].map(c => c.dataset.emoji);
        const groupLabels = () => [...body.querySelectorAll('.adm-emoji-group-label')].map(l => l.textContent);
        const pressed = () => [...body.querySelectorAll('.adm-emoji-cell[aria-pressed="true"]')].map(c => c.dataset.emoji);
        const escape = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        const finishAnims = () => document.querySelectorAll('#admin-modal .modal-content, #admin-emoji-dialog .modal-content').forEach(el => el.getAnimations().forEach(a => a.finish()));
        // Search waits for emoji_data.js (lazy import) before results settle.
        const typeSearch = async (text) => {
          search.value = text;
          search.dispatchEvent(new Event('input', { bubbles: true }));
          for (let i = 0; i < 100 && body.dataset.view === 'empty' && text.trim() && !/^(福|zzqx|shaking)$/.test(text); i++) {
            await new Promise(r => setTimeout(r, 20));
            search.dispatchEvent(new Event('input', { bubbles: true }));
          }
        };
        const prevTheme = document.body.dataset.theme;
        document.querySelectorAll('.notif-modal').forEach(el => el.remove());
        try {
          const active = live.tasks.filter(t => t.active !== false);
          assert(active.length >= 3, 'Default state has at least 3 activities');
          active[1].emoji = '🦄'; // off-list
          active[2].emoji = '✏';  // pencil without U+FE0F
          $('admin-btn').click();
          await sleep(60);
          $('password-input').value = helpers.ADMIN_PASSWORD;
          $('password-submit-btn').click();
          await sleep(60);
          $('admin-tab-tasks').click();
          await sleep(30);
          finishAnims();
          const [first, second, third] = rows();
          const sel = (row) => row.querySelector('.task-emoji-select');
          const tile = (row) => row.querySelector('.adm-emoji-tile-btn');

          // 1. Edit mode shows the tile button; the select stays hidden as the value store.
          assert(!shown(tile(first)), 'Tile button is hidden in read mode');
          first.querySelector('.edit-task-btn').click();
          await sleep(20);
          assert(shown(tile(first)) && !shown(sel(first)), 'Edit mode shows the tile button, not the select');
          assert(tile(first).textContent === active[0].emoji && tile(first).getAttribute('aria-haspopup') === 'dialog', 'Tile shows the icon and announces a dialog');

          // 2. Open: stacked dialog over Admin, fully on screen, 7 groups, big cells, current pressed.
          tile(first).click();
          await sleep(20);
          finishAnims();
          assert(isOpen() && dialog.getAttribute('aria-modal') === 'true' && tile(first).getAttribute('aria-expanded') === 'true', 'Tile opens the icon dialog');
          assert(!$('admin-modal').contains(dialog) && +getComputedStyle(dialog).zIndex > +getComputedStyle($('admin-modal')).zIndex, 'Dialog is stacked above Admin');
          const card = dialog.querySelector('.adm-emoji-dialog').getBoundingClientRect();
          assert(card.top >= 0 && card.bottom <= window.innerHeight && card.left >= 0 && card.right <= window.innerWidth, `Whole dialog fits the viewport (${Math.round(card.top)}–${Math.round(card.bottom)} of ${window.innerHeight})`);
          assert(body.scrollHeight > body.clientHeight || card.height < window.innerHeight, 'Only the grid scrolls when space is short');
          assert($('admin-emoji-current').textContent === active[0].emoji && $('admin-emoji-activity').textContent === active[0].name, 'Header shows the current icon and the activity name');
          assert(groupLabels().join('|') === 'School|Languages|Music & Art|Sports|Chores|Healthy habits|Kindness', `7 curated groups in order (got ${groupLabels().join('|')})`);
          assert(cellsShown().length === 57 && cell('🉐'), `57 curated icons incl. 🉐 (got ${cellsShown().length})`);
          assert([...body.querySelectorAll('.adm-emoji-cell')].every(c => { const r = c.getBoundingClientRect(); return r.width >= 44 && r.height >= 44; }), 'Every icon is a 44px+ target');
          assert(pressed().length === 1 && pressed()[0] === active[0].emoji, `Current icon is highlighted (got ${pressed()})`);
          assert(document.activeElement && document.activeElement.classList.contains('adm-emoji-cell'), 'Focus lands on an icon, not the search box');
          assert(!dialog.querySelector('.pixel-btn:not([class*="adm-"])') && !dialog.querySelector('[style]'), 'Dialog uses the adm-* dialect and no inline styles');
          assert(!document.querySelector('.adm-emoji-foot, .adm-emoji-input'), 'The old Any emoji field is gone');

          // 3. Pick from a group: closes, updates tile/summary/select, marks draft unsaved.
          cell('⚽').click();
          await sleep(20);
          assert(!isOpen() && tile(first).getAttribute('aria-expanded') === 'false', 'Picking closes the dialog');
          assert(sel(first).value === '⚽' && tile(first).textContent === '⚽' && first.querySelector('.adm-task-emoji').textContent === '⚽', 'Pick updates select, tile and summary');
          assert(!$('admin-activities-savebar').classList.contains('hidden'), 'Pick marks the Activities draft unsaved');
          assert(document.activeElement === tile(first), 'Focus returns to the tile');

          // 4. Search.
          tile(first).click();
          await sleep(20);
          await typeSearch('violin');
          assert(groupLabels().join() === 'Results' && cellsShown().includes('🎻'), `"violin" finds 🎻 (got ${cellsShown().join('')})`);
          await typeSearch('vio');
          assert(cellsShown().includes('🎻'), 'Word prefixes match ("vio" → 🎻)');
          await typeSearch('red heart');
          assert(cellsShown().some(e => e.replace(/\uFE0F/g, '') === '❤'), 'Several words must all match ("red heart" → ❤️)');
          await typeSearch('chinese');
          assert(cellsShown().includes('🀄'), 'Kid keyword list: "chinese" finds 🀄 (curated spelling)');
          assert(cellsShown().includes('🉐') && cellsShown().indexOf('🉐') < cellsShown().indexOf('👲'), 'Curated matches come first');
          await typeSearch('🐉');
          assert(cellsShown().join() === '🐉', 'A pasted emoji is its own single result');
          for (const none of ['福', 'zzqx', 'shaking']) {
            await typeSearch(none);
            const empty = body.querySelector('.adm-emoji-empty');
            assert(body.dataset.view === 'empty' && empty && empty.textContent === 'No matches' && !body.querySelector('.adm-emoji-cell'), `"${none}" shows a quiet "No matches"`);
          }
          await typeSearch('');
          assert(groupLabels().length === 7, 'Clearing the search restores the curated groups');
          await typeSearch('dragon');
          cell('🐉').click();
          await sleep(20);
          assert(!isOpen() && sel(first).value === '🐉', 'Tapping a search result sets the icon');
          tile(first).click();
          await sleep(20);
          assert(search.value === '' && groupLabels()[0] === 'This activity' && pressed().join() === '🐉', 'Reopening starts clean; the off-list pick shows under "This activity"');
          await typeSearch('soccer');
          search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
          await sleep(20);
          assert(!isOpen() && sel(first).value === '⚽', 'Enter picks the first result');

          // 5. Escape, ✕ and the scrim close only the picker; Admin stays open with no guard.
          tile(first).click();
          await sleep(20);
          escape();
          await sleep(20);
          assert(!isOpen() && !$('admin-modal').classList.contains('hidden') && $('confirm-modal').classList.contains('hidden'), 'Escape closes the picker, not Admin');
          assert(document.activeElement === tile(first), 'Escape returns focus to the tile');
          tile(first).click();
          await sleep(20);
          dialog.click(); // backdrop (programmatic clicks count as backdrop clicks)
          await sleep(20);
          assert(!isOpen() && !$('admin-modal').classList.contains('hidden') && $('confirm-modal').classList.contains('hidden'), 'Scrim closes the picker, not Admin, and no unsaved guard');
          tile(first).click();
          await sleep(20);
          $('admin-emoji-close-btn').click();
          await sleep(20);
          assert(!isOpen() && document.activeElement === tile(first), '✕ closes and returns focus');
          tile(first).click();
          await sleep(20);
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
          assert(dialog.contains(document.activeElement), 'Tab stays inside the picker (top admin layer)');
          escape();
          await sleep(20);

          // 6. Off-list emoji preserved; FE0F-insensitive highlight.
          assert(second.querySelector('.adm-task-emoji').textContent === '🦄', 'Off-list icon shows in the summary');
          second.querySelector('.edit-task-btn').click();
          await sleep(20);
          tile(second).click();
          await sleep(20);
          assert(groupLabels()[0] === 'This activity' && pressed().join() === '🦄', 'Off-list icon is offered and highlighted');
          escape();
          await sleep(20);
          third.querySelector('.edit-task-btn').click();
          await sleep(20);
          tile(third).click();
          await sleep(20);
          assert(groupLabels()[0] === 'School' && pressed().join() === '✏️', 'A bare ✏ highlights the curated ✏️ with no duplicate group');
          cell('✏️').click(); // same icon: no change
          await sleep(20);
          assert(sel(third).value === '✏', 'Tapping the current icon changes nothing');

          $('admin-save-tasks-btn').click();
          await sleep(80);
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          const saved = live.tasks.filter(t => t.active !== false);
          assert(saved[0].emoji === '⚽' && saved[1].emoji === '🦄' && saved[2].emoji === '✏', `Save keeps picked, off-list and bare icons (got ${saved.slice(0, 3).map(t => t.emoji).join(' ')})`);

          // 7. New draft row + Unicorn theme.
          document.body.dataset.theme = 'unicorn';
          $('admin-add-task-btn').click();
          await sleep(20);
          const newRow = rows()[rows().length - 1];
          assert(newRow.dataset.new === '1' && shown(tile(newRow)), 'New draft row shows the tile button');
          tile(newRow).click();
          await sleep(20);
          finishAnims();
          assert(getComputedStyle(dialog.querySelector('.adm-emoji-dialog')).backgroundColor === 'rgb(255, 255, 255)', 'Picker renders on the white admin surface in the Unicorn theme');
          assert([...body.querySelectorAll('.adm-emoji-cell')].every(c => c.getBoundingClientRect().width >= 44), 'Unicorn theme keeps 44px+ icons');
          cell('🧹').click();
          await sleep(20);
          assert(sel(newRow).value === '🧹', 'Picker sets a new row icon before Save');

          // 8. A list re-render (Discard) while open closes the picker; next Escape closes Admin.
          tile(newRow).click();
          await sleep(20);
          $('admin-discard-tasks-btn').click();
          await sleep(20);
          assert(!isOpen() && !rows().some(r => r.dataset.new === '1'), 'Discard closes the picker and removes the draft row');
          escape();
          await sleep(30);
          assert($('admin-modal').classList.contains('hidden'), 'With no picker open, Escape closes Admin again');
        } finally {
          document.body.dataset.theme = prevTheme || 'pokemon';
          dialog.classList.add('hidden');
          if (!$('admin-modal').classList.contains('hidden')) {
            $('admin-discard-tasks-btn').click();
            document.getElementById('close-admin-modal-btn').click();
          }
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          helpers.resetState();
          await sleep(30);
        }
      }

      // 146. Rewards view: three choices (docs/prd_simplified_chart_style.md §10.7).
      //      "Badges, no rewards" keeps badges + Mega but drops pickers, tick gate,
      //      reward boxes and the quote; a picked reward is never dropped silently;
      //      a pending change starts at the archive; past no-reward weeks show a note.
      if (__shouldRun('146')) {
        console.log("Running Test Case 146: Rewards view (Badges & Mega Milestones / Badges only)...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        let state = window.__app_state__;
        const shown = el => !!el && getComputedStyle(el).display !== 'none';
        const $ = id => document.getElementById(id);
        const adminModal = $('admin-modal');
        const confirmModal = $('confirm-modal');
        const ds = d => { const dt = new Date(state.weekStartDate + 'T00:00:00'); dt.setDate(dt.getDate() + d); return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`; };
        const openAdmin = async () => {
          $('admin-btn').click();
          await sleep(80);
          $('password-input').value = helpers.ADMIN_PASSWORD;
          $('password-submit-btn').click();
          await sleep(80);
          $('admin-tab-today').click();
          await sleep(30);
        };
        const pick = async (val) => {
          const sel = $('admin-rewards-view-select');
          sel.value = val;
          sel.dispatchEvent(new Event('change', { bubbles: true }));
          await sleep(40);
        };
        try {
          // 1. Legacy hideMilestones reads as 'simple'; the dropdown has three choices.
          assert(StateModule.getRewardsView({ hideMilestones: true }) === 'simple', "Legacy hideMilestones: true reads as 'simple'");
          assert(StateModule.getRewardsView({}) === 'full', "No field reads as 'full'");
          assert(StateModule.WIPE_PRESERVED_KEYS.includes('rewardsView'), "WIPE_PRESERVED_KEYS keeps rewardsView");
          state.chartStyle = 'big-buttons';
          state.reward = '';
          state.megaReward = '';
          helpers.saveState();
          helpers.renderState(true);
          await sleep(40);
          await openAdmin();
          const sel = $('admin-rewards-view-select');
          assert(sel && sel.options.length === 3, "The rewards view dropdown has three choices");
          assert($('admin-milestones-row').querySelectorAll('[style]').length === 0, "The row has zero inline styles (UX Rule 8)");

          // 2. No reward picked: Badges, no rewards applies at once, no confirm.
          await pick('badges');
          assert(confirmModal.classList.contains('hidden'), "No confirm when no reward is picked");
          assert(state.rewardsView === 'badges' && state.hideMilestones === undefined, "Badges, no rewards sets rewardsView 'badges' (hideMilestones off)");
          $('close-admin-modal-btn').click();
          await sleep(40);
          assert(document.body.dataset.rewards === 'hidden' && document.body.dataset.milestones === 'shown', "body: rewards hidden, milestones shown");
          assert(shown(document.querySelector('.mega-milestone-card')), "The Mega Milestone card stays");
          ['weekly-reward-container', 'mega-reward-container'].forEach(id => assert(!shown($(id)), `${id} is hidden`));
          assert(!shown(document.querySelector('.motivational-quote')), "The motivational quote is hidden");

          // No tick gate.
          const card = document.querySelector('#simplified-cards-list .simplified-task-card');
          card.querySelector('input[type="checkbox"]').click();
          await sleep(40);
          assert(Object.keys(state.grid).some(k => k.endsWith(`-${card.dataset.task}`) && state.grid[k] === true), "A tick sticks with no rewards picked");
          assert(![...document.querySelectorAll('.notif-modal')].some(m => m.textContent.includes('ATTENTION, TRAINER')), "No 'ATTENTION, TRAINER' pop-up");
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());

          // Week 4 win: the Mega pop-up, no reward boxes, no claims.
          state.megaWeeks = 3;
          state.claimedRewardsHistory = [];
          for (let d = 0; d < 7; d++) state.tasks.forEach(t => { state.grid[`${ds(d)}-${t.id}`] = true; });
          helpers.checkAndTriggerWeeklySuccess();
          await sleep(40);
          const notif = [...document.querySelectorAll('.notif-modal')].pop();
          assert(state.weeklyClaimed === true, "The week is won");
          assert(notif && notif.textContent.includes('MEGA'), "Week 4 shows the Mega celebration");
          assert(notif.querySelectorAll('.reward-box').length === 0, "No reward boxes");
          assert(state.claimedRewardsHistory.length === 0, "No reward claims");
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());

          // Archive: the week records the view; rewards back on → past week shows the note.
          const archivedWeek = state.weekStartDate;
          helpers.resetWeekGrid(true);
          await sleep(40);
          state = window.__app_state__;
          assert(state.weeklyHistory[archivedWeek] && state.weeklyHistory[archivedWeek].rewardsView === 'badges', "The archived week records rewardsView 'badges'");
          StateModule.setRewardsView('full', state);
          helpers.setViewingWeekStartDate(archivedWeek);
          helpers.renderState(true);
          await sleep(40);
          const footer = document.querySelector('.bottom-section');
          assert(footer.dataset.pastRewards === 'none', "Past no-reward week: footer data-past-rewards='none'");
          assert(!shown($('weekly-reward-container')) && !shown($('mega-reward-container')), "Past no-reward week: no blank pickers");
          assert(shown($('past-week-rewards-note')) && $('past-week-rewards-note').textContent.includes('Badges & Mega Milestones week'), "Past no-reward week shows the note");
          // The note belongs to the full view only: in a reduced view the past week shows no reward area at all.
          ['badges', 'simple'].forEach(v => {
            StateModule.setRewardsView(v, state);
            helpers.renderState(true);
            assert(footer.dataset.pastRewards === 'shown' && !shown($('past-week-rewards-note')), `Past week in '${v}' view: no 'no rewards' note`);
            assert(!shown($('weekly-reward-container')) && !shown($('mega-reward-container')), `Past week in '${v}' view: no pickers`);
          });
          StateModule.setRewardsView('full', state);
          helpers.setViewingWeekStartDate(state.weekStartDate);
          helpers.renderState(true);
          await sleep(40);
          assert(footer.dataset.pastRewards === 'shown' && shown($('weekly-reward-container')), "The current week shows the pickers again");

          // 3. Reward picked → confirm. Cancel keeps everything.
          state.reward = 'Blanket Fort';
          state.megaReward = 'New Book';
          helpers.saveState();
          await openAdmin();
          await pick('badges');
          assert(!confirmModal.classList.contains('hidden'), "Picked rewards: the confirm opens");
          assert($('confirm-message').textContent.includes('Blanket Fort') || $('confirm-message').textContent.includes('Master Builder'), "The confirm names the picked reward");
          $('confirm-no-btn').click();
          await sleep(30);
          assert(StateModule.getRewardsView(state) === 'full' && state.pendingRewardsView === undefined && $('admin-rewards-view-select').value === 'full', "Cancel changes nothing and resets the dropdown");

          // Start next week: pending, reward kept, status line shows.
          await pick('badges');
          $('confirm-yes-btn').click();
          await sleep(40);
          assert(state.pendingRewardsView === 'badges' && StateModule.getRewardsView(state) === 'full', "Start next week sets a pending view");
          assert(state.reward === 'Blanket Fort' && state.megaReward === 'New Book', "The picked rewards are kept");
          assert(shown($('admin-rewards-view-status')) && $('admin-rewards-view-status').textContent.startsWith('Starts '), "The status line shows when it starts");
          assert($('admin-rewards-view-select').value === 'badges', "The dropdown shows the pending choice");
          $('close-admin-modal-btn').click();
          await sleep(40);
          assert(document.body.dataset.rewards === 'shown', "Until then the child still sees the pickers");

          // Unwon week archives → pending applies and the carried-over reward is dropped (R6).
          // Make the active week last week (ended, unwon) so the reset archives it.
          state.grid = {};
          state.weeklyClaimed = false;
          const now = new Date();
          const realStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() - (state.weekStartDay || 0) + 7) % 7));
          realStart.setDate(realStart.getDate() - 7);
          const pendingWeek = `${realStart.getFullYear()}-${String(realStart.getMonth() + 1).padStart(2, '0')}-${String(realStart.getDate()).padStart(2, '0')}`;
          delete state.weeklyHistory[pendingWeek];
          state.weekStartDate = pendingWeek;
          helpers.saveState();
          helpers.resetWeekGrid(true);
          await sleep(40);
          state = window.__app_state__;
          assert(state.weekStartDate > pendingWeek, `The ended week was archived (now ${state.weekStartDate})`);
          assert(StateModule.getRewardsView(state) === 'badges' && state.pendingRewardsView === undefined, "The pending view starts at the archive");
          assert(state.reward === '' && state.megaReward === '', "A carried-over reward is dropped when rewards become hidden");
          assert(state.weeklyHistory[pendingWeek] && state.weeklyHistory[pendingWeek].reward === 'Blanket Fort' && !state.weeklyHistory[pendingWeek].rewardsView, "The archived week keeps its reward and no rewardsView");

          // Switch now: applies at once and clears the picks.
          StateModule.setRewardsView('full', state);
          delete state.pendingRewardsView;
          state.reward = 'Blanket Fort';
          state.megaReward = '';
          helpers.saveState();
          await openAdmin();
          await pick('simple');
          assert(!confirmModal.classList.contains('hidden'), "Switch now path: the confirm opens");
          $('confirm-third-btn').click();
          await sleep(40);
          assert(state.rewardsView === 'simple' && state.hideMilestones === true && state.reward === '' && state.pendingRewardsView === undefined, "Switch now applies Weekly badge & stars and clears the pick");
          // Picking the current view again cancels nothing harmful.
          await pick('simple');
          assert(confirmModal.classList.contains('hidden') && state.rewardsView === 'simple', "Re-picking the current view is a no-op");
          $('close-admin-modal-btn').click();
          await sleep(40);
          assert(document.body.dataset.milestones === 'hidden' && !shown(document.querySelector('.mega-milestone-card')), "Weekly badge & stars hides the Mega card");
        } finally {
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          confirmModal.classList.add('hidden');
          adminModal.classList.add('hidden');
          helpers.resetState();
          await sleep(30);
        }
      }

      // 147. Wake-up freshness check (owner 2026-11-25). A tablet that slept through
      //      phone check-offs must not offer Start New Week (or save) from its old
      //      copy. Only a long absence or a reconnect triggers the check; awake
      //      devices never wait.
      if (__shouldRun('147')) {
        console.log("Running Test Case 147: Wake-up freshness check before Start New Week...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        let state = window.__app_state__;
        const savedStart = state.weekStartDate;
        const confirmModalEl = document.getElementById('confirm-modal');
        const indicator = document.getElementById('cloud-sync-indicator');
        const pill = document.getElementById('reset-btn');
        const ymd = dt => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
        const shift = (base, days) => { const dt = new Date(base + 'T00:00:00'); dt.setDate(dt.getDate() + days); return ymd(dt); };
        const endedWeek = shift(savedStart, -7);
        const lastDayKey = `${shift(endedWeek, 6)}-${state.tasks[0].id}`;
        const clearScreen = () => {
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          document.querySelectorAll('.modal:not(.hidden)').forEach(m => m.classList.add('hidden'));
        };
        // The tablet's copy: last week ended and was never started, last day unchecked.
        const makeStaleTablet = (knownAt) => {
          helpers.resetCloudFreshness();
          helpers.resetNewWeekPrompt();
          helpers.resetWeekOverRolloverKey();
          state = window.__app_state__;
          state.weekStartDate = endedWeek;
          state.activeDay = -1;
          delete state.grid[lastDayKey];
          helpers.setLastKnownCloudUpdatedAt(knownAt);
          helpers.setViewingWeekStartDate(endedWeek);
          helpers.renderState(true);
          clearScreen();
        };
        let fetchCalls = 0;
        try {
          helpers.setActiveProfileId('kepler_test');
          assert(!!indicator && indicator.classList.contains('hidden') && indicator.getAttribute('role') === 'status', "Sync pill exists, hidden, announced politely");

          // 1. A short glance away never asks the cloud and never waits. Nothing pops
          //    up by itself (owner 2026-12-07); a pill tap opens the dialog at once.
          makeStaleTablet('T1');
          helpers.setFetchProfileFromServerMock(() => { fetchCalls++; return Promise.resolve(null); });
          helpers.handleVisibleAfterHidden(5000);
          assert(fetchCalls === 0 && helpers.isCloudFreshnessCheckPending() === false, "Hidden 5 s: no freshness check");
          assert(confirmModalEl.classList.contains('hidden'), "Hidden 5 s: no automatic Start New Week prompt");
          pill.click();
          await sleep(20);
          assert(!confirmModalEl.classList.contains('hidden'), "Hidden 5 s: a pill tap opens Start New Week at once");
          clearScreen();

          // 2. Slept through the phone starting the week: the newer cloud copy loads
          //    first and the prompt never appears.
          makeStaleTablet('T1');
          const phoneCopy = JSON.parse(JSON.stringify(state));
          phoneCopy.weekStartDate = savedStart;
          phoneCopy.grid[lastDayKey] = true;
          let release;
          helpers.setFetchProfileFromServerMock(() => {
            fetchCalls++;
            return new Promise(resolve => { release = () => resolve({ state: JSON.parse(JSON.stringify(phoneCopy)), updatedAt: 'T2' }); });
          });
          fetchCalls = 0;
          helpers.handleVisibleAfterHidden(60 * 1000);
          assert(fetchCalls === 1 && helpers.isCloudFreshnessCheckPending() === true, "Hidden 60 s: asks the cloud once and holds");
          assert(confirmModalEl.classList.contains('hidden'), "Prompt is held while the check runs");
          assert(helpers.clearActiveDayIfWeekOver() === false, "Week-over day clearing (a save) is held");
          assert(helpers.maybePromptNewWeek() === false && confirmModalEl.classList.contains('hidden'), "Periodic prompt is held");
          pill.click();
          await sleep(20);
          assert(confirmModalEl.classList.contains('hidden'), "🚀 pill tap is held too");
          assert(!indicator.classList.contains('hidden') && indicator.textContent.includes('Syncing'), "A held tap shows Syncing… at once");
          assert(state.weekStartDate === endedWeek, "Nothing was reset from the old copy");
          release();
          await sleep(60);
          state = window.__app_state__;
          assert(helpers.isCloudFreshnessCheckPending() === false, "Check finished");
          assert(state.weekStartDate === savedStart, `Phone's new week loaded (got ${state.weekStartDate})`);
          assert(state.grid[lastDayKey] === true, "Phone's last-day check survived");
          assert(helpers.getLastKnownCloudUpdatedAt() === 'T2', "Remembers the cloud save it now matches");
          assert(confirmModalEl.classList.contains('hidden'), "No Start New Week prompt: the week was already started");
          assert(indicator.classList.contains('hidden'), "Sync pill hides afterwards");

          // 3. Same cloud copy: nothing reloads; still no automatic prompt, and a pill
          //    tap opens it. A quick answer never flashes the sync pill.
          makeStaleTablet('T3');
          const sameCopy = JSON.parse(JSON.stringify(state));
          helpers.setFetchProfileFromServerMock(() => Promise.resolve({ state: sameCopy, updatedAt: 'T3' }));
          helpers.handleVisibleAfterHidden(60 * 1000);
          await sleep(40);
          assert(helpers.isCloudFreshnessCheckPending() === false && state.weekStartDate === endedWeek, "Same copy: state kept");
          assert(confirmModalEl.classList.contains('hidden'), "Same copy: no automatic Start New Week prompt after the check");
          assert(indicator.classList.contains('hidden'), "Quick check: sync pill never shown");
          pill.click();
          await sleep(20);
          assert(!confirmModalEl.classList.contains('hidden'), "Same copy: a pill tap opens Start New Week");

          // 4. A prompt left open across a sleep: the phone started the week meanwhile.
          //    Let's Go! changes nothing and says so.
          helpers.setFetchProfileFromServerMock(() => Promise.resolve({ state: JSON.parse(JSON.stringify(phoneCopy)), updatedAt: 'T4' }));
          await helpers.runCloudFreshnessCheck('test');
          state = window.__app_state__;
          const historyBefore = JSON.stringify(state.weeklyHistory);
          assert(!confirmModalEl.classList.contains('hidden') && state.weekStartDate === savedStart, "Old prompt still open over the fresh copy");
          document.getElementById('confirm-yes-btn').click();
          await sleep(40);
          state = window.__app_state__;
          assert(state.weekStartDate === savedStart && JSON.stringify(state.weeklyHistory) === historyBefore, "Old prompt's Let's Go! does not reset again");
          const notice = [...document.querySelectorAll('.notif-modal')].find(m => m.textContent.includes('Already Started'));
          assert(!!notice, "Tells the family the week was already started");
          clearScreen();

          // 5. Can't reach the cloud: stays held; a reconnect releases it.
          makeStaleTablet('T5');
          helpers.setFreshnessTimeoutMock(100);
          helpers.setFetchProfileFromServerMock(() => Promise.reject(new Error('offline')));
          helpers.handleVisibleAfterHidden(60 * 1000);
          await sleep(40);
          assert(helpers.isCloudFreshnessCheckPending() === true && confirmModalEl.classList.contains('hidden'), "Offline: still held, no prompt");
          // One failed check: a tap just says it can't sync yet.
          helpers.setFetchProfileFromServerMock(() => new Promise(() => {})); // stays in flight
          pill.click();
          await sleep(20);
          assert(confirmModalEl.classList.contains('hidden') && indicator.textContent.includes('Syncing'), "Offline tap while checking: Syncing…");
          helpers.resetCloudFreshness();
          // Back to failing: two failed checks in a row offer a parent "Start anyway" (review H6).
          helpers.setFetchProfileFromServerMock(() => Promise.reject(new Error('offline')));
          helpers.handleVisibleAfterHidden(60 * 1000);
          await sleep(40);
          pill.click();
          await sleep(60);
          assert(!confirmModalEl.classList.contains('hidden') && confirmModalEl.textContent.includes("Can't check your other device") && document.getElementById('confirm-yes-btn').textContent.includes('Start anyway'),
            "After two failed checks: a 'Start anyway' choice explains the risk");
          document.getElementById('confirm-no-btn').click();
          await sleep(20);
          assert(helpers.isCloudFreshnessCheckPending() === true && state.weekStartDate === endedWeek, "Wait: nothing started, still held");
          pill.click();
          await sleep(30);
          document.getElementById('confirm-yes-btn').click();
          await sleep(30);
          const pwModal = document.getElementById('password-modal');
          assert(!pwModal.classList.contains('hidden'), "Start anyway asks for the Parent PIN");
          document.getElementById('password-input').value = helpers.getParentPasscode() || helpers.ADMIN_PASSWORD;
          document.getElementById('password-input').dispatchEvent(new Event('input', { bubbles: true }));
          await sleep(30);
          if (!pwModal.classList.contains('hidden')) { document.getElementById('password-submit-btn').click(); await sleep(30); }
          assert(helpers.isCloudFreshnessCheckPending() === false, "PIN accepted: the hold lifts for this start");
          assert(!confirmModalEl.classList.contains('hidden') && confirmModalEl.textContent.includes('Start New Training Week'), "The normal Start New Week dialog opens");
          clearScreen();
          // Back online later: a fresh check runs as usual; still nothing pops up by
          // itself, but a pill tap held during the check opens the dialog afterwards.
          // The "stays in flight" mock above never resolves; its 100 ms timeout fires
          // later and would consume a held tap, so let it settle first (real time:
          // sleep() is scaled in headless runs).
          await new Promise(r => setTimeout(r, 160));
          makeStaleTablet('T5');
          const sameCopy5 = JSON.parse(JSON.stringify(state));
          helpers.setFetchProfileFromServerMock(() => Promise.resolve({ state: sameCopy5, updatedAt: 'T5' }));
          await helpers.runCloudFreshnessCheck('online');
          assert(helpers.isCloudFreshnessCheckPending() === false && confirmModalEl.classList.contains('hidden'), "Back online: no automatic prompt");
          makeStaleTablet('T5');
          let release5;
          helpers.setFetchProfileFromServerMock(() => new Promise(resolve => { release5 = () => resolve({ state: JSON.parse(JSON.stringify(sameCopy5)), updatedAt: 'T5' }); }));
          helpers.handleVisibleAfterHidden(60 * 1000);
          pill.click();
          await sleep(20);
          assert(confirmModalEl.classList.contains('hidden'), "Pill tap during the check is held");
          release5();
          await sleep(60);
          assert(helpers.isCloudFreshnessCheckPending() === false && !confirmModalEl.classList.contains('hidden'), "Held pill tap opens Start New Week once the check finishes");
        } finally {
          helpers.setFetchProfileFromServerMock(null);
          helpers.setFreshnessTimeoutMock(null);
          helpers.resetCloudFreshness();
          helpers.setActiveProfileId(null);
          clearScreen();
          helpers.resetState();
          await sleep(30);
        }
      }

      // 148. Connection banner (owner 2026-11-25): offline with taps waiting, offline
      //      with none, saving after reconnect, stuck while "online", "All saved!",
      //      warn-on-close, and never a banner on an awake, online device.
      if (__shouldRun('148')) {
        console.log("Running Test Case 148: Connection banner (offline / unsaved / saving / all saved)...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const banner = document.getElementById('connection-banner');
        const pillEl = document.getElementById('cloud-sync-indicator');
        const isShown = el => !el.classList.contains('hidden') && el.getBoundingClientRect().height > 0;
        const textRole = () => { const t = banner.querySelector('.connection-banner-text'); return t ? t.getAttribute('role') : null; };
        const bodyPad = () => parseFloat(getComputedStyle(document.body).paddingTop);
        try {
          helpers.resetConnectionBanner();
          helpers.setConnectionTimingMock({ stuckMs: 5000, savedMs: 150 });
          const basePad = bodyPad();
          assert(!!banner && !isShown(banner) && helpers.getConnectionBannerState() === null, "Online, nothing waiting: no banner");
          assert(banner.getAttribute('style') === null, "Banner has no inline style");

          // A normal save on an awake, online device never shows anything.
          helpers.setCloudSavePendingMock(true);
          assert(!isShown(banner) && helpers.shouldWarnBeforeLeaving() === false, "Online save in flight: no banner, no close warning");
          helpers.setCloudSavePendingMock(false);
          assert(!isShown(banner), "Online save confirmed: still no banner (no 'All saved!' for routine saves)");

          // Offline, nothing waiting.
          helpers.setOfflineMock(true);
          await sleep(20);
          assert(helpers.getConnectionBannerState() === 'offline' && isShown(banner), "Offline: banner shows");
          assert(banner.textContent.includes('No internet right now') && banner.textContent.includes("won't show until it's back"), `Offline copy (got "${banner.textContent}")`);
          assert(textRole() === 'status', "Offline, nothing waiting: polite");
          assert(banner.querySelector('.connection-banner-icon').getAttribute('aria-hidden') === 'true', "Icon is decorative");
          assert(document.body.classList.contains('has-connection-banner') && bodyPad() > basePad, `Page moves down for the banner (${basePad}px -> ${bodyPad()}px)`);
          const r = banner.getBoundingClientRect();
          assert(r.top >= 0 && r.width >= document.documentElement.clientWidth - 1, "Banner spans the top of the screen");
          assert(helpers.shouldWarnBeforeLeaving() === false, "Offline with nothing waiting: no close warning");

          // Offline with a tap waiting.
          helpers.setCloudSavePendingMock(true);
          await sleep(20);
          assert(helpers.getConnectionBannerState() === 'offline-unsaved', "Offline + unsaved tap: warning state");
          assert(banner.textContent.includes('No internet. Keep this app open.') && banner.textContent.includes("New taps will save when you're back online."), `Approved copy A (got "${banner.textContent}")`);
          assert(textRole() === 'alert', "Unsaved taps: announced assertively");
          assert(getComputedStyle(banner).backgroundColor === 'rgb(253, 230, 138)' && getComputedStyle(banner).color === 'rgb(30, 41, 59)', "Amber with dark text");
          assert(helpers.shouldWarnBeforeLeaving() === true, "Closing now asks first");

          // Wake-up sync pill never stacks on the offline banner.
          helpers.setActiveProfileId('kepler_test');
          helpers.setFetchProfileFromServerMock(() => new Promise(() => {}));
          helpers.runCloudFreshnessCheck('test');
          await sleep(650, true); // real time: the pill would show after 0.5 s
          assert(!isShown(pillEl), "Offline: the Syncing… pill stays hidden under the banner");
          helpers.setFetchProfileFromServerMock(null);
          helpers.resetCloudFreshness();
          helpers.setActiveProfileId(null);

          // Back online, still uploading.
          helpers.setOfflineMock(false);
          await sleep(20);
          assert(helpers.getConnectionBannerState() === 'saving' && banner.textContent.includes('Saving your taps'), "Reconnected: Saving your taps…");
          assert(textRole() === 'status' && helpers.shouldWarnBeforeLeaving() === false, "Saving: polite, no close warning");

          // The scrolled mini-HUD sits under the banner, never behind it (review H9).
          const hud = document.getElementById('mini-hud');
          hud.classList.add('visible');
          const hudY = new DOMMatrix(getComputedStyle(hud).transform).m42;
          assert(Math.abs(hudY - (banner.getBoundingClientRect().bottom)) <= 1 || Math.abs(hudY - banner.getBoundingClientRect().height) <= 1, `Mini-HUD moves below the banner (translateY ${hudY}px)`);
          hud.classList.remove('visible');

          // Server confirms: All saved!, then hides, but never under a finger (review H9).
          helpers.setConnectionTimingMock({ stuckMs: 5000, savedMs: 150, touchGraceMs: 300 });
          helpers.setCloudSavePendingMock(false);
          await sleep(20);
          assert(helpers.getConnectionBannerState() === 'saved' && banner.textContent.includes('All saved!'), "All saved! confirmation");
          assert(getComputedStyle(banner).backgroundColor === 'rgb(220, 252, 231)', "Saved is green");
          await sleep(100, true);
          helpers.noteScreenTouch();
          await sleep(120, true);
          assert(helpers.getConnectionBannerState() === 'saved', "A recent tap keeps All saved! (and the page) in place");
          await sleep(400, true);
          assert(helpers.getConnectionBannerState() === null && !isShown(banner) && !document.body.classList.contains('has-connection-banner'), "All saved! hides by itself");

          // Online but a save is stuck (e.g. Wi-Fi with no internet).
          helpers.setConnectionTimingMock({ stuckMs: 120, savedMs: 150 });
          helpers.setCloudSavePendingMock(true);
          assert(!isShown(banner), "Not stuck yet: no banner");
          await sleep(220, true);
          assert(helpers.getConnectionBannerState() === 'stuck' && banner.textContent.includes('Still trying to save') && banner.textContent.includes('Check that your Wi-Fi works'), "Stuck save: Still trying to save");
          assert(textRole() === 'alert' && helpers.shouldWarnBeforeLeaving() === true, "Stuck: assertive and warns on close");
          helpers.setCloudSavePendingMock(false);
          await sleep(20);
          assert(helpers.getConnectionBannerState() === 'saved', "Stuck save lands: All saved!");
        } finally {
          helpers.setFetchProfileFromServerMock(null);
          helpers.resetCloudFreshness();
          helpers.setActiveProfileId(null);
          helpers.setConnectionTimingMock(null);
          helpers.resetConnectionBanner();
          helpers.resetState();
          await sleep(30);
        }
      }

      // 149. Revision-checked saves (option B, owner 2026-11-25): a device never saves
      //      over a newer cloud copy. A conflict merges both devices' taps, adds back
      //      this device's tap XP, keeps the newer week structure, and retries.
      //      Offline saves stay pending and retry.
      if (__shouldRun('149')) {
        console.log("Running Test Case 149: Revision-checked saves merge instead of overwriting...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const copy = o => JSON.parse(JSON.stringify(o));
        const setAppState = (obj) => {
          const st = window.__app_state__;
          Object.keys(st).forEach(k => delete st[k]);
          Object.assign(st, copy(obj));
        };
        const ymd = dt => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
        const shift = (base, days) => { const dt = new Date(base + 'T00:00:00'); dt.setDate(dt.getDate() + days); return ymd(dt); };
        try {
          // A. The merge rules (pure).
          const m = StateModule.mergeConcurrentStates(
            { grid: { a: true }, excused: {}, weeklyHistory: { w1: { x: 1 } }, reward: 'Pizza', megaReward: 'Zoo', activeDay: 1, partnersData: { p: { xp: 10 } } },
            { grid: { a: true, b: true }, excused: {}, weeklyHistory: { w1: { x: 1 }, w2: { x: 2 } }, reward: 'Tablet', megaReward: 'Park', activeDay: 3, partnersData: { p: { xp: 15 } } },
            { grid: { a: true, c: true }, excused: {}, weeklyHistory: { w1: { x: 9 }, w3: { x: 3 } }, reward: 'Movie', megaReward: 'Zoo', activeDay: 2, partnersData: { p: { xp: 20 } } }
          );
          assert(m.merged.grid.a && m.merged.grid.b && m.merged.grid.c, "Taps from both devices survive");
          assert(m.reappliedGridKeys.length === 1 && m.reappliedGridKeys[0] === 'b', `Only this device's tap is re-applied (got ${m.reappliedGridKeys})`);
          assert(m.merged.weeklyHistory.w2 && m.merged.weeklyHistory.w3 && m.merged.weeklyHistory.w1.x === 9, "Archived weeks merge entry by entry; the cloud's edit of a shared week wins");
          assert(m.merged.reward === 'Movie' && m.dropped.includes('reward'), "Both changed the reward: cloud's, reported");
          assert(m.merged.megaReward === 'Park' && !m.dropped.includes('megaReward'), "Only this device changed the Mega reward: kept");
          assert(m.merged.activeDay === 3, "This screen keeps its own day");
          assert(m.partnersFromCloud === true, "Partner XP comes from the cloud copy (caller re-adds tap XP)");
          const un = StateModule.mergeConcurrentStates({ grid: { a: true } }, { grid: { a: false } }, { grid: { a: true, c: true } });
          assert(un.merged.grid.a === false && un.merged.grid.c === true, "An untick on this device survives too");

          // Review H7: the week's fields move together.
          const wkBase = { weekStartDate: '2026-11-15', weeklyClaimed: false, megaWeeks: 1, activeWeeklyBadgeId: 'b1', reward: 'Pizza', collectedBadges: ['b0'], grid: {} };
          const wk1 = StateModule.mergeConcurrentStates(wkBase,
            { ...wkBase, weeklyClaimed: true, grid: { 'sat-x': true } },
            { ...wkBase, weekStartDate: '2026-11-22', megaWeeks: 1, activeWeeklyBadgeId: 'b1', reward: 'Pizza', weeklyClaimed: false });
          assert(wk1.merged.weekStartDate === '2026-11-22' && wk1.merged.weeklyClaimed === false, "Newer week from the other device: its badge-claimed flag comes with it (never claimed on day one)");
          assert(wk1.merged.grid['sat-x'] === true && wk1.dropped.includes('week'), "This device's tick is kept; its week change is reported");
          const wk2 = StateModule.mergeConcurrentStates(wkBase,
            { ...wkBase, weekStartDate: '2026-11-22', weeklyClaimed: false, megaWeeks: 2, activeWeeklyBadgeId: 'b2', collectedBadges: ['b0', 'b1'], reward: '' },
            { ...wkBase, reward: 'Movie' });
          assert(wk2.merged.weekStartDate === '2026-11-22' && wk2.merged.megaWeeks === 2 && wk2.merged.activeWeeklyBadgeId === 'b2' && wk2.merged.reward === '' && wk2.merged.collectedBadges.length === 2, "This device started the newer week: its whole week wins");

          // Review H1: a partner bought here survives a merge with the other device's taps.
          const pBase = { activePartnerInstanceId: 'p1', partnerFamily: '25', partnersData: { p1: { familyId: '25', xp: 10, level: 1, stageId: '25' } }, starVault: { earnedDates: ['d1'], totalTraded: 10 } };
          const p1 = StateModule.mergeConcurrentStates(pBase,
            { activePartnerInstanceId: 'n1', partnerFamily: '4', partnersData: { ...pBase.partnersData, n1: { familyId: '4', xp: 0, level: 1, stageId: '4' } }, starVault: { earnedDates: ['d1', 'd2'], totalTraded: 15 } },
            { activePartnerInstanceId: 'p1', partnerFamily: '25', partnersData: { p1: { familyId: '25', xp: 15, level: 1, stageId: '25' } }, starVault: { earnedDates: ['d1', 'd3'], totalTraded: 10 } });
          assert(p1.merged.partnersData.n1 && p1.merged.partnersData.p1.xp === 15, "New partner kept; existing partner takes the other device's XP");
          assert(p1.merged.activePartnerInstanceId === 'n1' && p1.merged.partnerFamily === '4', "The new partner stays active");
          assert(p1.dropped.length === 0, "Nothing reported as replaced");
          // Review H2: stars spent here still count, and both sides' stars are kept.
          assert(p1.merged.starVault.totalTraded === 15, `Stars spent on this device still count (got ${p1.merged.starVault.totalTraded})`);
          assert(JSON.stringify(p1.merged.starVault.earnedDates) === JSON.stringify(['d1', 'd2', 'd3']), "Stars earned on both devices are kept");
          const sv = StateModule.mergeConcurrentStates(pBase,
            { ...pBase, starVault: { earnedDates: [], totalTraded: 13 } },
            { ...pBase, starVault: { earnedDates: ['d1', 'd3'], totalTraded: 12 } });
          assert(sv.merged.starVault.totalTraded === 15 && JSON.stringify(sv.merged.starVault.earnedDates) === '["d3"]', "Both devices' spending adds up; a star removed here stays removed");
          const ghost = StateModule.mergeConcurrentStates(pBase,
            { ...pBase, activePartnerInstanceId: 'gone', partnersData: { p1: { familyId: '25', xp: 12, level: 1, stageId: '25' } } },
            { ...pBase, partnersData: { p1: { familyId: '25', xp: 14, level: 1, stageId: '25' } } });
          assert(ghost.merged.activePartnerInstanceId === 'p1' && ghost.dropped.includes('activePartnerInstanceId'), "An active partner missing after the merge falls back to the other device's, reported");

          // B. Conflict on save: merge, add back tap XP, retry against the new copy.
          helpers.setActiveProfileId('kepler_test');
          let state = window.__app_state__;
          state.weeklyClaimed = false;
          const base = copy(state);
          helpers.setCloudBaseState(base);
          helpers.setLastKnownCloudUpdatedAt('T1');
          const dayStr = state.weekStartDate;
          const myKey = `${dayStr}-${state.tasks[0].id}`;
          const phoneKey = `${shift(dayStr, 1)}-${state.tasks[1].id}`;
          delete state.excused[myKey];
          delete state.excused[phoneKey];
          const cloudCopy = copy(base);
          cloudCopy.grid[phoneKey] = true;
          const pid = state.activePartnerInstanceId || '25';
          cloudCopy.partnersData[pid].xp = (base.partnersData[pid].xp || 0) + 5;
          state.grid[myKey] = true; // this device's tap
          state.partnersData[pid].xp = (base.partnersData[pid].xp || 0) + 5;
          const calls = [];
          helpers.setSaveIfUnchangedMock(async (profileId, sent, expected) => {
            calls.push({ expected, sent: copy(sent) });
            if (calls.length === 1) return { ok: false, state: copy(cloudCopy), updatedAt: 'T2' };
            return { ok: true, updatedAt: 'T3' };
          });
          helpers.setCloudSavePendingMock(true);
          await helpers.runCloudSave('kepler_test');
          state = window.__app_state__;
          assert(calls.length === 2 && calls[0].expected === 'T1' && calls[1].expected === 'T2', `Saves against T1, then against the newer T2 (got ${calls.map(c => c.expected)})`);
          assert(calls[1].sent.grid[myKey] === true && calls[1].sent.grid[phoneKey] === true, "The retried save carries both devices' taps");
          assert(state.grid[myKey] === true && state.grid[phoneKey] === true, "Screen shows both taps");
          const expectXp = (base.partnersData[pid].xp || 0) + 10;
          const gotXp = state.partnersData[pid].xp + (state.partnersData[pid].level - base.partnersData[pid].level) * 100;
          assert(gotXp === expectXp, `Partner XP counts both taps (want ${expectXp}, got ${gotXp})`);
          assert(helpers.getLastKnownCloudUpdatedAt() === 'T3' && helpers.isCloudSavePending() === false, "Saved; nothing pending");
          assert(![...document.querySelectorAll('.notif-modal')].some(n => n.textContent.includes('Another Device')), "Nothing replaced, so no notice");

          // C. Last week's bug: the phone started the week (with Saturday's checks);
          //    a stale tablet starts it again from its old copy.
          helpers.resetState();
          await sleep(30);
          helpers.setActiveProfileId('kepler_test');
          state = window.__app_state__;
          const liveStart = state.weekStartDate;
          const endedWeek = shift(liveStart, -7);
          const satKey = `${shift(endedWeek, 6)}-${state.tasks[0].id}`;
          state.weekStartDate = endedWeek;
          state.activeDay = -1;
          state.weeklyClaimed = true;
          delete state.grid[satKey];
          delete state.weeklyHistory[endedWeek];
          const staleBase = copy(state);
          // Phone: ticks Saturday, then starts the new week.
          state.grid[satKey] = true;
          helpers.resetWeekGrid(true);
          await sleep(20);
          const phone = copy(window.__app_state__);
          // Tablet: never saw either, starts the week from its old copy.
          setAppState(staleBase);
          helpers.resetWeekGrid(true);
          await sleep(20);
          helpers.setCloudBaseState(staleBase);
          helpers.setLastKnownCloudUpdatedAt('T1');
          calls.length = 0;
          helpers.setSaveIfUnchangedMock(async (profileId, sent, expected) => {
            calls.push({ expected, sent: copy(sent) });
            if (calls.length === 1) return { ok: false, state: copy(phone), updatedAt: 'T2' };
            return { ok: true, updatedAt: 'T3' };
          });
          helpers.setCloudSavePendingMock(true);
          await helpers.runCloudSave('kepler_test');
          state = window.__app_state__;
          assert(state.grid[satKey] === true && calls[1].sent.grid[satKey] === true, "Saturday's checks survive the stale tablet");
          assert(state.weekStartDate === phone.weekStartDate, "Week matches the phone's");
          assert(state.collectedBadges.length === phone.collectedBadges.length && state.megaWeeks === phone.megaWeeks, "No duplicate badge or extra Mega week");
          assert(JSON.stringify(state.weeklyHistory[endedWeek]) === JSON.stringify(phone.weeklyHistory[endedWeek]), "Last week's archive is the phone's (with Saturday's XP)");
          const syncNote = document.getElementById('sync-note');
          assert(!syncNote.classList.contains('hidden') && syncNote.textContent.includes('Every Pokéball tap was kept'), "A quiet parent note at the bottom says what was replaced");
          assert(![...document.querySelectorAll('.notif-modal')].some(n => n.textContent.includes('Another Device')), "No kids'-screen pop-up for it");
          const noteRect = syncNote.getBoundingClientRect();
          assert(noteRect.bottom > window.innerHeight - 120, "The note sits at the bottom (parent domain)");
          document.getElementById('sync-note-ok-btn').click();
          await sleep(20);
          assert(syncNote.classList.contains('hidden'), "Got it dismisses the note");
          helpers.showSyncNote(['week', 'reward', 'tasks']);
          assert(syncNote.textContent.includes("the week and badge, the reward pick and activities"), `Note names what was replaced (got "${syncNote.textContent}")`);
          document.getElementById('sync-note-ok-btn').click();
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());

          // Review H3: the phone saved last week as unwon; the offline tablet's late
          // Saturday tick completes it. The archive's XP refreshes and the parent
          // gets the "last week now meets every goal" notice.
          helpers.resetState();
          await sleep(30);
          helpers.setActiveProfileId('kepler_test');
          state = window.__app_state__;
          const live3 = state.weekStartDate;
          const ended3 = shift(live3, -7);
          const sat3 = `${shift(ended3, 6)}-${state.tasks[0].id}`;
          state.weekStartDate = ended3;
          state.activeDay = -1;
          state.weeklyClaimed = false;
          state.excused = {};
          for (let d = 0; d < 7; d++) state.tasks.forEach(t => { state.grid[`${shift(ended3, d)}-${t.id}`] = true; });
          delete state.grid[sat3];
          delete state.weeklyHistory[ended3];
          const base3 = copy(state);
          helpers.resetWeekGrid(true); // phone: starts the week without Saturday's tick
          await sleep(20);
          const phone3 = copy(window.__app_state__);
          assert(phone3.weeklyHistory[ended3] && phone3.weeklyHistory[ended3].weeklyClaimed === false, "Phone saved last week as unwon");
          setAppState(base3);
          window.__app_state__.grid[sat3] = true; // tablet: the late Saturday tick
          helpers.setCloudBaseState(base3);
          helpers.setLastKnownCloudUpdatedAt('T1');
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          document.querySelectorAll('.modal:not(.hidden)').forEach(m => m.classList.add('hidden'));
          calls.length = 0;
          helpers.setSaveIfUnchangedMock(async (profileId, sent, expected) => {
            calls.push({ expected });
            if (calls.length === 1) return { ok: false, state: copy(phone3), updatedAt: 'T2' };
            return { ok: true, updatedAt: 'T3' };
          });
          helpers.setCloudSavePendingMock(true);
          await helpers.runCloudSave('kepler_test');
          state = window.__app_state__;
          assert(state.weekStartDate === phone3.weekStartDate && state.grid[sat3] === true, "New week kept; Saturday's tick kept");
          assert(state.weeklyHistory[ended3].xpEarned > phone3.weeklyHistory[ended3].xpEarned, `Last week's XP refreshed (${phone3.weeklyHistory[ended3].xpEarned} -> ${state.weeklyHistory[ended3].xpEarned})`);
          assert(state.weeklyHistory[ended3].weeklyClaimed === false, "Past weeks never gain a badge afterwards (owner rule)");
          const cm3 = document.getElementById('confirm-modal');
          assert(!cm3.classList.contains('hidden') && cm3.textContent.includes('LAST WEEK NOW MEETS EVERY GOAL') && cm3.textContent.includes('Give'), "Parent is told last week now meets every goal, and offered its badge (TC150)");
          document.getElementById('confirm-no-btn').click();
          await sleep(20);
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());

          // Review N1: the wake-up check finds a newer copy while a save is waiting;
          // the hold stays until that save lands.
          helpers.resetCloudFreshness();
          helpers.setLastKnownCloudUpdatedAt('T3');
          helpers.setFetchProfileFromServerMock(() => Promise.resolve({ state: copy(window.__app_state__), updatedAt: 'T9' }));
          helpers.setCloudSavePendingMock(true);
          await helpers.runCloudFreshnessCheck('test');
          assert(helpers.isCloudFreshnessCheckPending() === true, "Newer cloud copy + waiting save: still holding Start New Week");
          helpers.setCloudSavePendingMock(false);
          await sleep(20, true);
          assert(helpers.isCloudFreshnessCheckPending() === false, "The save landed: hold released");
          helpers.setFetchProfileFromServerMock(null);
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          document.querySelectorAll('.modal:not(.hidden)').forEach(m => m.classList.add('hidden'));

          // Review H8: switching child mid-save never sends one child's state as another's.
          calls.length = 0;
          helpers.setSaveIfUnchangedMock(async (profileId, sent, expected) => { calls.push({ profileId, sent: copy(sent) }); return { ok: true, updatedAt: 'TX' }; });
          helpers.setCloudSavePendingMock(true);
          helpers.selectProfile('lyra_test');
          assert(helpers.isCloudSavePending() === false && helpers.getCloudBaseState() === null, "Switching child clears the waiting save and the last-seen copy");
          await helpers.runCloudSave('lyra_test');
          assert(calls.length === 0, "No save is sent before the new child's first cloud copy arrives");
          await sleep(40, true);
          assert(helpers.getCloudBaseState() !== null, "The new child's first copy loads even though nothing is waiting");
          helpers.setActiveProfileId('kepler_test');

          // D. Offline: stays pending, nothing lost; a later attempt saves.
          helpers.setSaveIfUnchangedMock(async () => { const e = new Error('offline'); e.code = 'unavailable'; throw e; });
          helpers.setCloudSavePendingMock(true);
          await helpers.runCloudSave('kepler_test');
          assert(helpers.isCloudSavePending() === true, "Offline: the save stays pending");
          helpers.setSaveIfUnchangedMock(async () => ({ ok: true, updatedAt: 'T4' }));
          await helpers.runCloudSave('kepler_test');
          assert(helpers.isCloudSavePending() === false && helpers.getLastKnownCloudUpdatedAt() === 'T4', "Back online: saved");

          // Review N2: the child was deleted on another device; never write it back.
          calls.length = 0;
          helpers.setSaveIfUnchangedMock(async (profileId, sent, expected) => { calls.push(expected); return calls.length === 1 ? { ok: false, deleted: true } : { ok: true, updatedAt: 'TZ' }; });
          helpers.setCloudSavePendingMock(true);
          await helpers.runCloudSave('kepler_test');
          assert(calls.length === 1 && helpers.isCloudSavePending() === false, "Deleted elsewhere: one attempt, nothing written back, nothing left pending");

          // E. A permanent error (e.g. signed out) stops retrying.
          helpers.setSaveIfUnchangedMock(async () => { const e = new Error('nope'); e.code = 'permission-denied'; throw e; });
          helpers.setCloudSavePendingMock(true);
          await helpers.runCloudSave('kepler_test');
          assert(helpers.isCloudSavePending() === false, "Permission error: not retried forever");
        } finally {
          helpers.setSaveIfUnchangedMock(null);
          helpers.resetCloudSave();
          helpers.resetConnectionBanner();
          helpers.setActiveProfileId(null);
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          helpers.resetState();
          await sleep(30);
        }
      }

      // 150. Retroactive badge for last week (owner 2026-11-28): once the most recent
      //      past week meets every goal, a parent can give its badge. It counts toward
      //      Mega, this week's carried-over badge becomes a new Pokémon, the reward pick
      //      stays, and unticking it again in Fix last week takes the badge back.
      if (__shouldRun('150')) {
        console.log("Running Test Case 150: Give last week's badge retroactively...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const ymd = dt => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
        const shift = (base, days) => { const dt = new Date(base + 'T00:00:00'); dt.setDate(dt.getDate() + days); return ymd(dt); };
        const clear = () => {
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          document.querySelectorAll('.modal:not(.hidden)').forEach(m => m.classList.add('hidden'));
        };
        try {
          let state = window.__app_state__;
          const live = state.weekStartDate;
          const ended = shift(live, -7);
          const caterpie = 10;
          // Last week: archived unwon with Caterpie; every goal is met now.
          state.excused = {};
          for (let d = 0; d < 7; d++) state.tasks.forEach(t => { state.grid[`${shift(ended, d)}-${t.id}`] = true; });
          state.weeklyHistory[ended] = { weekStartDay: state.weekStartDay || 0, reward: 'Pizza', megaReward: 'Zoo', weeklyClaimed: false, badgeId: caterpie, xpEarned: 0, megaWeeks: 2 };
          state.collectedBadges = [{ id: 59, name: 'Arcanine', dateEarned: '2026-11-01T00:00:00Z' }, { id: 448, name: 'Lucario', dateEarned: '2026-11-08T00:00:00Z' }];
          state.megaWeeks = 2;
          state.weeklyClaimed = false;
          state.activeWeeklyBadgeId = caterpie; // carried over
          state.reward = 'Tablet';
          state.badgePool = [1, 4, 7, 152, 155, 158];
          helpers.saveState();
          clear();
          helpers.renderState(true);
          await sleep(30);
          const interval = helpers.getLastArchivedInterval();
          assert(interval && interval.startDate === ended, `Last archived week is ${ended} (got ${interval && interval.startDate})`);
          assert(helpers.canAwardPastWeekBadge(ended) === true, "Last week meets every goal without its badge: can give it");

          // Admin › Tonight's Check-in shows the button, naming the badge.
          helpers.refreshFixLastWeekButton();
          const row = document.getElementById('admin-award-last-week-row');
          const btn = document.getElementById('admin-award-last-week-btn');
          assert(!row.classList.contains('hidden') && btn.textContent.includes('Caterpie'), `Admin offers "Give Caterpie" (got "${btn.textContent}")`);

          // The "now meets every goal" notice offers the badge; outside Admin it asks for the PIN.
          helpers.showLastWeekCompleteNotice(state.weeklyHistory[ended]);
          await sleep(20);
          const yes = document.getElementById('confirm-yes-btn');
          assert(!document.getElementById('confirm-modal').classList.contains('hidden') && yes.textContent.includes('Give Caterpie Badge'), "Notice offers Give Caterpie Badge");
          yes.click();
          await sleep(30);
          assert(!document.getElementById('password-modal').classList.contains('hidden'), "Outside Admin, giving the badge asks for the Parent PIN");
          assert(state.weeklyHistory[ended].weeklyClaimed === false, "Nothing given before the PIN");
          clear();

          // Give it (as Admin's button does).
          btn.click();
          await sleep(30);
          state = window.__app_state__;
          const h = state.weeklyHistory[ended];
          assert(h.weeklyClaimed === true && state.collectedBadges.some(b => b.id === caterpie && b.weekStart === ended), "Caterpie is in the Badge Case and last week counts as won");
          assert(state.megaWeeks === 3, `Counts toward the Mega Milestone (megaWeeks ${state.megaWeeks})`);
          assert(state.activeWeeklyBadgeId !== caterpie && state.activeWeeklyBadgeId, `This week gets a new Pokémon (now #${state.activeWeeklyBadgeId})`);
          assert(state.reward === 'Tablet', "This week's reward pick is kept");
          assert([...document.querySelectorAll('.notif-modal')].some(n => n.textContent.includes('CATERPIE BADGE EARNED')), "Celebration names the badge");
          assert(helpers.canAwardPastWeekBadge(ended) === false && row.classList.contains('hidden'), "Can't give it twice; the Admin row hides");
          clear();
          helpers.setViewingWeekStartDate(ended);
          helpers.renderState(true);
          await sleep(30);
          assert(document.getElementById('badge-status').textContent.includes('Caterpie Badge Earned'), "Last week now shows the badge as earned");
          helpers.setViewingWeekStartDate(live);
          helpers.renderState(true);
          await sleep(20);

          // Unticking it again in Fix last week takes it back and restores this week's badge.
          const rolledId = state.activeWeeklyBadgeId;
          delete state.grid[`${shift(ended, 6)}-${state.tasks[0].id}`];
          assert(helpers.revokePastWeekBadge(ended) === true, "Badge taken back");
          state = window.__app_state__;
          assert(state.weeklyHistory[ended].weeklyClaimed === false && !state.collectedBadges.some(b => b.id === caterpie), "Caterpie removed; week unwon again");
          assert(state.megaWeeks === 2 && state.activeWeeklyBadgeId === caterpie && state.badgePool.includes(rolledId), "Mega count and this week's Caterpie come back; the new Pokémon returns to the pool");
          clear();

          // Not offered when the week isn't complete.
          assert(helpers.canAwardPastWeekBadge(ended) === false, "Incomplete week: not offered");

          // Fix last week settles the badge at Done ✅ (owner 2026-11-29, PRD §9.1).
          const fixBtn = document.getElementById('admin-fix-last-week-btn');
          const dockSub = document.getElementById('parent-grace-sub');
          const missingKey = `${shift(ended, 6)}-${state.tasks[0].id}`;
          helpers.refreshFixLastWeekButton();
          // a) Child switch (or Admin open) ends the edit without settling; Admin still offers it.
          fixBtn.click(); await sleep(30);
          state.grid[missingKey] = true;
          helpers.clearParentGrace({ revertToToday: false });
          await sleep(30);
          assert(state.weeklyHistory[ended].weeklyClaimed === false && helpers.canAwardPastWeekBadge(ended), "Leaving Fix last week another way gives nothing; Admin can still give it");
          clear();
          // b) Done gives it.
          fixBtn.click(); await sleep(30);
          assert(dockSub.textContent.includes('tap Done ✅ to give the Caterpie badge'), `Dock says Done gives Caterpie (got "${dockSub.textContent}")`);
          document.getElementById('parent-grace-lock-btn').click();
          await sleep(30);
          state = window.__app_state__;
          assert(state.weeklyHistory[ended].weeklyClaimed === true && state.megaWeeks === 3 && state.weeklyHistory[ended].retroAward, "Done ✅ gives the badge and the Mega step");
          assert([...document.querySelectorAll('.notif-modal')].some(n => n.textContent.includes('CATERPIE BADGE EARNED') && n.textContent.includes('Pizza')), "Celebration names the badge and last week's reward to give in person");
          clear();
          // c) Untick, then the timer runs out: it takes the badge back, with no "Edit Window Closed" on top.
          fixBtn.click(); await sleep(30);
          assert(dockSub.textContent.includes('Caterpie badge earned'), `Dock shows the badge as earned (got "${dockSub.textContent}")`);
          const cell = document.querySelector(`input[data-day="6"][data-task="${state.tasks[0].id}"]`);
          cell.click(); await sleep(30);
          assert(state.weeklyHistory[ended].weeklyClaimed === true, "Unticking alone doesn't take it back");
          assert(dockSub.textContent.includes('Done ✅ takes back the Caterpie badge'), `Dock warns Done takes it back (got "${dockSub.textContent}")`);
          helpers.clearParentGrace({ revertToToday: true, notify: true, settle: true });
          await sleep(30);
          state = window.__app_state__;
          assert(state.weeklyHistory[ended].weeklyClaimed === false && state.megaWeeks === 2 && state.activeWeeklyBadgeId === caterpie, "Timer expiry takes the badge back and restores this week's Caterpie");
          const notes = [...document.querySelectorAll('.notif-modal')].map(n => n.textContent).join(' ');
          assert(notes.includes('BADGE TAKEN BACK') && !notes.includes('Edit Window Closed'), "One notice: the take-back replaces Edit Window Closed");
          clear();

          // A 4th week completes the Mega Milestone.
          state.grid[`${shift(ended, 6)}-${state.tasks[0].id}`] = true;
          state.megaWeeks = 3;
          state.collectedBadges.push({ id: 25, name: 'Pikachu', dateEarned: '2026-11-10T00:00:00Z' });
          helpers.awardPastWeekBadge(ended);
          state = window.__app_state__;
          assert(state.megaWeeks === 0 && state.megaReward === '', "Fourth week: Mega Milestone completes and resets");
          const megaNotif = document.querySelector('.notif-modal.mega-celebration');
          assert(megaNotif && megaNotif.querySelectorAll('.notif-badge-img').length === 4 && !megaNotif.querySelector('.notif-badge-wrapper.placeholder'),
            "The Mega celebration shows the four badges of the finished cycle, not empty slots");
          assert(megaNotif.querySelectorAll('.reward-box').length === 2 && megaNotif.textContent.includes('Pick the next Mega reward'), "Mega and weekly reward boxes, then the pick-next line");
          clear();
        } finally {
          clear();
          helpers.resetState();
          await sleep(30);
        }
      }

      // 151. Sign out of this device lives in Admin › Family (prd_parent_pin_and_family_signin.md §8 F1).
      if (__shouldRun('151')) {
        console.log("Running Test Case 151: Sign out of this device in Admin › Family...");
        const helpers = window.__test_helpers__;
        const isOpen = el => !el.classList.contains('hidden');
        const adminModal = document.getElementById('admin-modal');
        const confirmModal = document.getElementById('confirm-modal');
        const passwordModal = document.getElementById('password-modal');
        const signOutBtn = document.getElementById('admin-signout-btn');
        const openFamily = async () => {
          document.getElementById('admin-btn').click();
          await sleep(30);
          document.getElementById('password-input').value = 'zxcv';
          document.getElementById('password-submit-btn').click();
          await sleep(30);
          document.getElementById('admin-tab-children').click();
        };
        const signOuts = [];
        try {
          helpers.setFamilyPasscode(null);
          // 1. The kids' picker no longer has a Sign Out button.
          assert(!document.getElementById('logout-family-btn'), "Sign Out Family is gone from the profile picker");
          // 2. Not signed in: the button is there but disabled.
          helpers.setFamilyAuthMock({ email: null, signOut: async () => { signOuts.push('x'); } });
          await openFamily();
          assert(isOpen(adminModal) && signOutBtn.closest('#admin-signin-card'), "Sign out sits in the Family sign-in card");
          assert(signOutBtn.classList.contains('adm-secondary') && signOutBtn.textContent === 'Sign out of this device', "Tonal-blue secondary labelled 'Sign out of this device'");
          assert(signOutBtn.disabled, "Disabled when this device isn't signed in");
          document.getElementById('close-admin-modal-btn').click();
          await sleep(30);
          // 3. Signed in: Stay signed in does nothing; Sign out closes Admin and signs out once.
          helpers.setFamilyAuthMock({ email: 'family@example.com', signOut: async () => { signOuts.push('x'); } });
          await openFamily();
          assert(!signOutBtn.disabled, "Enabled when signed in");
          signOutBtn.click();
          await sleep(30);
          assert(isOpen(confirmModal) && confirmModal.getAttribute('data-surface') === 'admin', "A neutral admin confirm opens (no PIN: Admin already asked)");
          assert(!isOpen(passwordModal), "No second PIN prompt");
          assert(document.getElementById('confirm-title').textContent.includes('Sign out of this device'), "Confirm names the action");
          document.getElementById('confirm-no-btn').click();
          await sleep(30);
          assert(signOuts.length === 0 && isOpen(adminModal), "Stay signed in keeps Admin open and signs nothing out");
          signOutBtn.click();
          await sleep(30);
          document.getElementById('confirm-yes-btn').click();
          await sleep(60);
          assert(signOuts.length === 1, `Sign out runs exactly once (got ${signOuts.length})`);
          assert(!isOpen(adminModal), "Admin closes on sign out");
        } finally {
          helpers.setFamilyAuthMock(null);
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          [confirmModal, adminModal, passwordModal].forEach(el => el.classList.add('hidden'));
          helpers.resetState();
          await sleep(30);
        }
      }

      // 152. Delete or reset data: one collapsed section in Admin › Data with Reset
      //      progress, Delete a child and Delete family account (§8 F2–F4).
      if (__shouldRun('152')) {
        console.log("Running Test Case 152: Delete or reset data section and Delete family account...");
        const helpers = window.__test_helpers__;
        const isOpen = el => !el.classList.contains('hidden');
        const adminModal = document.getElementById('admin-modal');
        const confirmModal = document.getElementById('confirm-modal');
        const passwordModal = document.getElementById('password-modal');
        const dialog = document.getElementById('admin-delete-family-dialog');
        const details = document.getElementById('admin-danger-details');
        const pw = document.getElementById('admin-delete-family-password');
        const holdBtn = document.getElementById('admin-delete-family-confirm-btn');
        const errEl = document.getElementById('admin-delete-family-error');
        const savedProfiles = helpers.getProfilesList();
        const savedActive = helpers.getActiveProfileId();
        const typePw = (v) => { pw.value = v; pw.dispatchEvent(new Event('input', { bubbles: true })); };
        const press = () => {
          holdBtn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
        };
        const openData = async () => {
          document.getElementById('admin-btn').click();
          await sleep(30);
          document.getElementById('password-input').value = 'zxcv';
          document.getElementById('password-submit-btn').click();
          await sleep(30);
          document.getElementById('admin-tab-data').click();
        };
        const calls = { del: [], clear: 0, reload: 0, export: 0 };
        let deleteImpl = async (p) => { calls.del.push(p); };
        try {
          helpers.setFamilyPasscode(null);
          helpers.setProfilesList([
            { id: 'k_kepler', name: 'Kepler', avatarId: '25' },
            { id: 'k_lyra', name: 'Lyra', avatarId: '25' }
          ]);
          helpers.setActiveProfileId('k_kepler');
          helpers.setFamilyAuthMock({
            email: 'family@example.com',
            deleteAccount: (p) => deleteImpl(p),
            clearLocal: () => { calls.clear++; }
          });
          helpers.setReloadMock(() => { calls.reload++; });
          helpers.setExportCloudDataMock(async () => { calls.export++; return { profiles: {} }; });
          await openData();

          // 1. The section starts closed, says it holds deletes, and holds all three actions.
          assert(details && details.tagName === 'DETAILS' && !details.open, "Delete or reset data starts collapsed");
          const summary = details.querySelector('summary');
          assert(summary.textContent.includes('Delete or reset data') && summary.textContent.includes('delete the family account'), `Summary says what's inside (got "${summary.textContent.trim()}")`);
          assert(getComputedStyle(details).backgroundColor === 'rgb(254, 242, 242)', `Closed section wears the danger tint (got ${getComputedStyle(details).backgroundColor})`);
          const r = summary.getBoundingClientRect();
          assert(r.height >= 48, `Summary is a big tap target (got ${r.height})`);
          assert(details.contains(document.getElementById('admin-wipe-btn')), "Reset This Child's Progress is inside");
          assert(details.contains(document.getElementById('admin-delete-family-btn')), "Delete family account is inside");
          details.open = true;
          adminModal.querySelector('.modal-content').getAnimations().forEach(a => a.finish());
          // Senior UX pass: flat rows, no nested cards, content-width outlined buttons.
          const rows = details.querySelectorAll('.adm-danger-row');
          assert(rows.length === 3 && !details.querySelector('.adm-card'), "Three flat rows, no cards nested inside the panel");
          for (const b of details.querySelectorAll('.pixel-btn')) {
            assert(b.classList.contains('adm-quiet-danger') && b.getBoundingClientRect().width < rows[0].getBoundingClientRect().width * 0.6, `${b.id} is an outlined, content-width button`);
          }
          const sel = document.getElementById('admin-delete-child-select');
          const delChild = document.getElementById('admin-delete-child-btn');
          assert(details.querySelectorAll('.delete-profile-btn').length === 1, "One Delete child button, not one per child");
          assert([...sel.options].map(o => o.textContent).join('|') === 'Choose a child|Kepler|Lyra', `The picker lists every child by full name (got ${[...sel.options].map(o => o.textContent).join('|')})`);
          assert(delChild.disabled, "Delete child is disabled until a child is chosen");
          pickChildToDelete('k_lyra');
          assert(!delChild.disabled && delChild.dataset.name === 'Lyra' && delChild.getAttribute('aria-label') === 'Delete Lyra', "Choosing Lyra arms Delete child for Lyra");
          details.open = false;
          assert(!document.querySelector('#admin-profiles-list .delete-profile-btn'), "Family rows no longer carry Delete");
          details.open = true;
          document.getElementById('close-admin-modal-btn').click();
          await sleep(30);
          await openData();
          assert(!details.open, "The section closes again every time Admin opens");
          details.open = true;
          assert(!adminModal.querySelectorAll('[style]').length, "Zero inline styles in Admin (Rule 8)");

          // 2. Delete family dialog: what goes, backup first, password gate.
          document.getElementById('admin-delete-family-btn').click();
          await sleep(20);
          assert(isOpen(dialog), "Delete family account opens its dialog");
          const desc = document.getElementById('admin-delete-family-desc').textContent + ' ' + document.getElementById('admin-delete-family-list').textContent;
          assert(desc.includes('family@example.com') && desc.includes('2 charts: Kepler and Lyra') && desc.includes('Parent PIN'), `Dialog names the account, the children and the PIN (got "${desc}")`);
          assert(document.querySelectorAll('#admin-delete-family-list li').length === 3, "What goes is a 3-item list, not one long sentence");
          assert(document.activeElement === pw, "Focus goes to the password field");
          assert(holdBtn.disabled, "Hold button is disabled until a password is typed");
          const ctaSub = holdBtn.querySelector('.adm-hold-cta-sub');
          assert(ctaSub && ctaSub.textContent === 'Type the password first' && holdBtn.getAttribute('aria-describedby') === ctaSub.id,
            "The instruction lives inside the button and says what's missing");
          assert(!document.querySelector('#admin-delete-family-dialog .adm-delete-family-hint'), "No floating hint under the password field");
          assert(document.getElementById('admin-delete-family-desc').textContent.includes("can't be undone"), "'Can't be undone' sits with the consequences");
          typePw('secret1');
          assert(!holdBtn.disabled && holdBtn.classList.contains('adm-hold-btn'), "Typing a password arms the hold");
          assert(ctaSub.textContent === 'Press and hold for 5 seconds' && holdBtn.querySelector('.adm-hold-cta-label').textContent === 'Hold to delete everything', "Ready: the button says how to use it");
          document.getElementById('admin-delete-family-backup-btn').click();
          await sleep(30);
          assert(calls.export === 1, "Copy family backup code first runs the family export");
          // Headless has no clipboard, so the code may open in the copy dialog
          // stacked above this one; Done returns to the delete dialog.
          if (isOpen(document.getElementById('admin-restore-dialog'))) document.getElementById('admin-restore-submit-btn').click();
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          assert(isOpen(dialog), "The delete dialog is still open after the backup copy");

          // 3. The hold is 5 s (CSS fill matches) and a tap never deletes.
          holdBtn.classList.add('is-holding');
          assert(getComputedStyle(holdBtn, '::before').animationDuration === '5s', `Fill runs 5 s (got ${getComputedStyle(holdBtn, '::before').animationDuration})`);
          holdBtn.classList.remove('is-holding');
          holdBtn.click();
          await sleep(20);
          assert(calls.del.length === 0 && isOpen(errEl) && errEl.textContent.includes('hold'), "A tap shows the hold hint and deletes nothing");

          // 4. Escape closes only the dialog; nothing deleted.
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          await sleep(20);
          assert(!isOpen(dialog) && isOpen(adminModal) && calls.del.length === 0, "Escape closes the dialog, Admin stays, nothing deleted");

          // 5. Offline: refused, nothing deleted.
          document.getElementById('admin-delete-family-btn').click();
          typePw('secret1');
          helpers.setOfflineMock(true);
          press();
          await sleep(40);
          assert(calls.del.length === 0 && errEl.textContent.includes('No internet'), `Offline is refused (got "${errEl.textContent}")`);
          helpers.setOfflineMock(null);

          // 6. Wrong password: error, field cleared, nothing cleared or reloaded.
          deleteImpl = async () => { const e = new Error('x'); e.code = 'auth/invalid-credential'; e.stage = 'reauth'; throw e; };
          typePw('wrong');
          press();
          await sleep(40);
          assert(errEl.textContent === "That family password isn't right." && pw.value === '' && holdBtn.disabled, "Wrong password: friendly error, field cleared, hold disarmed until retyped");
          assert(calls.clear === 0 && calls.reload === 0 && isOpen(dialog), "Wrong password changes nothing");

          // 7. Data deleted but the sign-in account wasn't: tell the parent to hold again.
          deleteImpl = async () => { const e = new Error('x'); e.code = 'auth/internal-error'; e.stage = 'account'; throw e; };
          typePw('secret1');
          press();
          await sleep(40);
          assert(errEl.textContent.includes('Hold again to finish') && pw.value === 'secret1', "Partial delete keeps the password and asks to hold again");

          // 8. Success: deleted once with the password; snapshots of the vanishing
          //    doc are ignored; local data cleared; page reloads to sign-in.
          deleteImpl = async (p) => {
            calls.del.push(p);
            helpers.triggerProfilesUpdate([], { adminPassword: null });
          };
          press();
          await sleep(60);
          assert(calls.del.length === 1 && calls.del[0] === 'secret1', `Deleted once with the typed password (got ${JSON.stringify(calls.del)})`);
          assert(helpers.getProfilesList().length === 2, "The empty snapshot during deletion is ignored (no empty picker)");
          assert(calls.clear === 1 && calls.reload === 1, `Local data cleared and page reloaded once (clear=${calls.clear}, reload=${calls.reload})`);
        } finally {
          helpers.setFamilyAuthMock(null);
          helpers.setOfflineMock(null);
          helpers.setReloadMock(null);
          helpers.setExportCloudDataMock(null);
          helpers.setProfilesList(savedProfiles);
          helpers.setActiveProfileId(savedActive);
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          [confirmModal, adminModal, passwordModal, dialog, document.getElementById('admin-restore-dialog')].forEach(el => el.classList.add('hidden'));
          helpers.resetState();
          await sleep(30);
        }
      }

      // 153. Holiday Mode (docs/prd_holiday_mode.md): one family-wide switch in
      //      Admin › Settings › Look & Feel; Snowy Night sky in both themes, a decorative snow
      //      layer behind the panels, a Santa hat, and per-theme holiday sounds.
      if (__shouldRun('153')) {
        console.log("Running Test Case 153: Holiday Mode (family switch, Snowy Night, snow layer, Santa hat, holiday sounds)...");
        const helpers = window.__test_helpers__;
        const isOpen = el => !el.classList.contains('hidden');
        const adminModal = document.getElementById('admin-modal');
        const toggle = document.getElementById('admin-holiday-toggle');
        const errorEl = document.getElementById('admin-holiday-error');
        const bodyBg = () => getComputedStyle(document.body).backgroundImage;
        const titleColor = () => getComputedStyle(document.querySelector('.game-header .title')).color;
        const hatBg = () => getComputedStyle(document.querySelector('.game-header .title .trainer-name-label'), '::before').backgroundImage;
        const partnerHatBg = () => getComputedStyle(document.getElementById('pokemon-sprite-wrapper'), '::before').backgroundImage;
        const openSettings = async () => {
          document.getElementById('admin-btn').click();
          await sleep(30);
          document.getElementById('password-input').value = 'zxcv';
          document.getElementById('password-submit-btn').click();
          await sleep(30);
          document.getElementById('admin-tab-today').click();
          await sleep(20);
        };
        const closeAdmin = async () => {
          document.getElementById('close-admin-modal-btn').click();
          await sleep(30);
        };
        const savedTheme = state.theme;
        const saves = [];
        try {
          helpers.setFamilyPasscode(null);
          helpers.setFamilyHoliday(null);

          // 0. Pure helpers: windows open on, close off, reopen as a new window; junk is dropped.
          const on = helpers.buildHolidayToggle(null, true, '2026-12-06');
          assert(on.pack === 'christmas' && on.windows.length === 1 && on.windows[0].from === '2026-12-06' && on.windows[0].to === null,
            `Turning on opens a window (got ${JSON.stringify(on)})`);
          const off = helpers.buildHolidayToggle(on, false, '2026-12-07');
          assert(off.pack === null && off.windows.length === 1 && off.windows[0].to === '2026-12-07', `Turning off closes it (got ${JSON.stringify(off)})`);
          const again = helpers.buildHolidayToggle(off, true, '2026-12-08');
          assert(again.windows.length === 2 && again.windows[1].from === '2026-12-08' && again.windows[1].to === null, "Turning on again appends a new window");
          const junk = helpers.normalizeHoliday({ pack: 'easter', windows: [{ pack: 'nope', from: 'x' }, null] });
          assert(junk.pack === null && junk.windows.length === 0, "Unknown packs and malformed windows are ignored");

          // 1. Off by default; the card lives in Admin › Family.
          assert(!document.body.dataset.holiday && !document.querySelector('.holiday-layer'), "Holiday Mode starts off (no data-holiday, no layer)");
          assert(helpers.getHolidaySoundSet('pokemon') === null, "No holiday sounds while off");
          await openSettings();
          const lookCard = toggle && toggle.closest('.adm-card');
          assert(isOpen(adminModal) && toggle.closest('#admin-pane-today') && lookCard && lookCard.querySelector('h4').textContent.includes('Look'),
            "The Holiday Mode switch is in Admin › Settings › Look & Feel");
          assert(document.getElementById('admin-holiday-scope').textContent.includes('whole family'), "The row notes it applies to the whole family");
          assert(!document.getElementById('admin-holiday-card'), "No separate Holiday card in Admin › Family");
          assert(!toggle.checked, "The switch is off");

          // 2. Turning it on saves once for the family and applies at once.
          helpers.setSaveFamilyHolidayMock(async (turnOn) => { saves.push(turnOn); return helpers.buildHolidayToggle(null, turnOn, '2026-12-06'); });
          toggle.click();
          await sleep(30);
          assert(saves.length === 1 && saves[0] === true, `Saved once with turnOn=true (got ${JSON.stringify(saves)})`);
          assert(document.body.dataset.holiday === 'christmas', "body[data-holiday] is 'christmas'");
          assert(toggle.checked && !toggle.disabled && errorEl.classList.contains('hidden'), "The switch stays on, enabled, with no error");
          assert(localStorage.getItem('kpc_holiday_pack') === 'christmas', "The pack is mirrored to localStorage for the next boot");
          const layer = document.querySelector('.holiday-layer');
          assert(layer && layer.getAttribute('aria-hidden') === 'true', "A decorative, aria-hidden holiday layer is added");
          assert(layer.querySelectorAll('.holiday-flake').length >= 30 && layer.querySelector('.holiday-decor-left') && layer.querySelector('.holiday-decor-right') && layer.querySelector('.holiday-snowbank'),
            "The layer has snowflakes, the flat-lay corner decorations and a snowbank");
          assert([...layer.querySelectorAll('.holiday-flake')].every(f => f.style.getPropertyValue('--y')), "Every flake has a resting spot for idle / reduced motion");
          assert(layer.querySelectorAll('.holiday-decor use[href="#h-ginger"]').length >= 2 && layer.querySelector('.holiday-decor use[href="#h-cane"]') && layer.querySelector('.holiday-decor use[href="#h-gift"]'),
            "The flat-lay has gingerbread, candy canes and gifts");
          assert(!layer.querySelector('.holiday-garland'), "The string of lights is gone (owner picked the flat-lay, 2026-12-07)");
          const deco = layer.querySelector('.holiday-decor-left').getBoundingClientRect();
          assert(deco.top <= 0.5 && deco.left <= 0.5, `The flat-lay starts at the very top-left corner (top=${deco.top}, left=${deco.left})`);
          const stopColor = getComputedStyle(document.querySelector('#h-b0 stop:nth-child(2)')).stopColor;
          assert(stopColor === 'rgb(220, 38, 38)', `Pokémon baubles are red (got ${stopColor})`);
          const layerStyle = getComputedStyle(layer);
          assert(layerStyle.position === 'fixed' && layerStyle.zIndex === '-1' && layerStyle.pointerEvents === 'none',
            `The layer sits behind the panels and is never tappable (position=${layerStyle.position}, z=${layerStyle.zIndex})`);
          await closeAdmin();

          // 3. Pokémon: night sky, white title, white grid cells, Santa hat, sleigh bells.
          assert(bodyBg().includes('rgb(11, 29, 74)'), `Pokémon night sky starts at #0b1d4a (got ${bodyBg().slice(-120)})`);
          assert(titleColor() === 'rgb(255, 255, 255)', `Title stays white on the night sky (got ${titleColor()})`);
          const cell = document.querySelector('.weekly-grid td.checkbox-cell[data-column-state^="active_"]');
          if (cell) assert(getComputedStyle(cell).backgroundColor === 'rgb(255, 255, 255)', "Active grid cells stay solid white (UX Rule 13.6)");
          assert(hatBg().includes('svg'), "The first letter of the child's name in the title wears a Santa hat");
          assert(!partnerHatBg().includes('svg'), "The partner no longer wears the hat");
          assert(!bodyBg().includes('rgb(254, 249, 195)'), "No moon in the night sky (owner, 2026-12-07)");
          assert(helpers.getHolidaySoundSet('pokemon') === 'sleigh', "Pokémon children get the Sleigh Bells sounds");

          // 4. Princess: deep purple night sky, white title, wind chimes.
          state.theme = 'unicorn';
          helpers.renderState(false);
          await sleep(30);
          assert(bodyBg().includes('rgb(46, 16, 101)'), `Princess night sky starts at #2e1065 (got ${bodyBg().slice(-120)})`);
          assert(titleColor() === 'rgb(255, 255, 255)', `Princess title is white on the night sky (got ${titleColor()})`);
          assert(helpers.getHolidaySoundSet('unicorn') === 'chimes', "Princess children get the Starlight Wind Chimes");
          const uStop = getComputedStyle(document.querySelector('#h-b0 stop:nth-child(2)')).stopColor;
          assert(uStop === 'rgb(244, 114, 182)', `Princess baubles are pink (got ${uStop})`);
          state.theme = 'pokemon';
          helpers.renderState(false);
          await sleep(30);

          // 5. A failed save flips the switch back and explains inline.
          helpers.setSaveFamilyHolidayMock(async () => { throw new Error('offline'); });
          await openSettings();
          assert(toggle.checked, "Admin shows the switch on");
          toggle.click();
          await sleep(30);
          assert(document.body.dataset.holiday === 'christmas' && toggle.checked, "A failed save turns Holiday Mode back on");
          assert(!errorEl.classList.contains('hidden') && errorEl.textContent.includes("Couldn't save"), "An inline error explains the failed save");
          await closeAdmin();

          // 6. Another device turns it off: the family snapshot removes everything here.
          helpers.setFamilyHoliday(off);
          await sleep(20);
          assert(!document.body.dataset.holiday && !document.querySelector('.holiday-layer'), "A family value with pack null removes the sky and the layer");
          assert(localStorage.getItem('kpc_holiday_pack') === null, "The localStorage mirror is cleared");
          assert(!hatBg().includes('svg'), "The Santa hat is gone");
          assert(bodyBg().includes('rgb(79, 179, 255)'), "The regular Pokémon sky is back");
          assert(helpers.getHolidaySoundSet('pokemon') === null, "Sounds go back to normal");

          // 7. ...and turning it on elsewhere applies it here.
          helpers.setFamilyHoliday(again);
          await sleep(20);
          assert(document.body.dataset.holiday === 'christmas' && document.querySelector('.holiday-layer'), "A family value with pack 'christmas' applies it");
        } finally {
          helpers.setSaveFamilyHolidayMock(null);
          helpers.setFamilyHoliday(null);
          state.theme = savedTheme;
          [adminModal, document.getElementById('password-modal')].forEach(el => el.classList.add('hidden'));
          if (errorEl) errorEl.classList.add('hidden');
          helpers.resetState();
          await sleep(30);
        }
      }

      // 154. Refund the last Shop adoption from Admin › Settings › Partner Pokémon
      //      (owner 2026-12-07: Lyra adopted Xerneas twice). Stars return to the
      //      Vault; the parent picks which partner inherits the XP.
      if (__shouldRun('154')) {
        console.log("Running Test Case 154: Refund the last adopted Pokémon (stars back, XP moved to a chosen partner)...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const state = window.__app_state__;
        const isOpen = el => !el.classList.contains('hidden');
        const adminModal = document.getElementById('admin-modal');
        const confirmModal = document.getElementById('confirm-modal');
        const btn = document.getElementById('admin-refund-partner-btn');
        const help = document.getElementById('admin-refund-partner-help');
        const openSettings = async () => {
          document.getElementById('admin-btn').click();
          await sleep(30);
          document.getElementById('password-input').value = 'zxcv';
          document.getElementById('password-submit-btn').click();
          await sleep(30);
          document.getElementById('admin-tab-today').click();
          await sleep(20);
        };
        const closeAdmin = async () => {
          document.getElementById('close-admin-modal-btn').click();
          await sleep(30);
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
        };
        const XERNEAS_A = '716_1764979200000'; // older
        const XERNEAS_B = '716_1765065600000'; // newer: the accidental duplicate
        try {
          helpers.setFamilyPasscode(null);
          // 1. Only starters: nothing to refund, the button is disabled and says why.
          assert(getLastPurchasedPartner() === null, "Starters (plain keys) are never a purchase");
          await openSettings();
          assert(btn && btn.closest('#admin-partner-card') && btn.closest('#admin-pane-today'), "The Refund button lives in Settings › Partner Pokémon");
          assert(btn.classList.contains('adm-secondary') && btn.disabled, "Disabled tonal-blue button when there is nothing to refund");
          assert(/Nothing to refund/.test(help.textContent), "Help explains that only Shop adoptions can be refunded");
          await closeAdmin();

          // 2. Two Xerneas adoptions; the newer one has been trained to Lv 2 + 30 XP.
          state.partnersData[XERNEAS_A] = { familyId: '716', level: 1, xp: 0, stageId: '716' };
          state.partnersData[XERNEAS_B] = { familyId: '716', level: 2, xp: 30, stageId: '716' };
          state.activePartnerInstanceId = XERNEAS_B;
          state.partnerFamily = '716';
          state.starVault.totalTraded = 30;
          helpers.saveState();
          const last = getLastPurchasedPartner();
          assert(last && last.instanceId === XERNEAS_B && last.cost === 15 && last.familyId === '716', "The newest timestamp is the last purchase (a 15 ⭐ legendary)");
          assert(getPartnerTotalXp(last.pData) === 130, "Lv 2 + 30 XP is 130 XP in total");
          assert(getOwnedPokemonCount('716') === 2, "The Shop counts Xerneas as caught twice");

          // 3. Admin shows it; the confirm names it and offers the other partners for the XP.
          await openSettings();
          assert(!btn.disabled && btn.textContent === '↩️ Refund Xerneas', `Button names the last adoption (got '${btn.textContent}')`);
          assert(/Xerneas on .* for 15 ⭐/.test(help.textContent) && /130 XP/.test(help.textContent), `Help names the price, date and XP (got '${help.textContent}')`);
          btn.click();
          await sleep(30);
          assert(isOpen(confirmModal) && confirmModal.getAttribute('data-surface') === 'admin', "An Admin-styled confirm opens");
          assert(document.getElementById('confirm-title').textContent === 'Refund Xerneas? ↩️', "Confirm title names the Pokémon");
          assert(confirmModal.querySelector('.refund-hero-art'), "The hero card shows its artwork");
          let select = document.getElementById('refund-xp-target');
          assert(!!select, "With XP to move, a partner select is offered");
          const values = [...select.options].map(o => o.value);
          assert(!values.includes(XERNEAS_B) && values.includes(XERNEAS_A) && values.includes('172') && values[values.length - 1] === '', "Options: every other partner, plus 'Nobody — let the XP go' last");
          assert(!confirmModal.querySelector('[style]'), "No inline styles in the confirm (Rule 8)");
          // Recipient preview: picture + before → after, live as the pick changes (owner 2026-12-07).
          let preview = document.getElementById('refund-xp-preview');
          assert(!!preview && preview.querySelector('.refund-xp-art'), "A preview row with the recipient's picture sits under the select");
          select.value = '172';
          select.dispatchEvent(new Event('change', { bubbles: true }));
          assert(preview.textContent.includes('Pikachu') && preview.querySelector('.refund-xp-before').textContent === 'LV 1 · 0 XP' && preview.querySelector('.refund-xp-after').textContent === 'LV 2 · 30 XP',
            `Preview shows Pikachu LV 1 · 0 XP → LV 2 · 30 XP (got '${preview.textContent.trim()}')`);
          assert(!preview.querySelector('.refund-xp-evolve'), "No evolution hint when the stage doesn't change");
          select.value = '';
          select.dispatchEvent(new Event('change', { bubbles: true }));
          assert(preview.querySelector('.refund-xp-none') && /let go/.test(preview.textContent), "'Nobody' previews the XP being let go");
          select.value = '172';
          select.dispatchEvent(new Event('change', { bubbles: true }));
          assert(document.getElementById('confirm-yes-btn').textContent === '↩️ Refund 15 ⭐' && document.getElementById('confirm-no-btn').textContent === 'Keep it', "Buttons: '↩️ Refund 15 ⭐' / 'Keep it'");
          document.getElementById('confirm-no-btn').click();
          await sleep(20);
          assert(state.partnersData[XERNEAS_B] && state.starVault.totalTraded === 30, "Keep it changes nothing");

          // 4. Refund, moving the 130 XP to the starter Pikachu (Lv 1, 0 XP).
          btn.click();
          await sleep(30);
          select = document.getElementById('refund-xp-target');
          select.value = '172';
          document.getElementById('confirm-yes-btn').click();
          await sleep(60);
          assert(!state.partnersData[XERNEAS_B] && state.partnersData[XERNEAS_A], "The newer Xerneas is gone; the older one stays");
          assert(state.starVault.totalTraded === 15, `15 ⭐ returned to the Vault (totalTraded ${state.starVault.totalTraded})`);
          assert(state.partnersData['172'].level === 2 && state.partnersData['172'].xp === 30, `Pikachu inherited the 130 XP → Lv 2 + 30 (got Lv ${state.partnersData['172'].level} + ${state.partnersData['172'].xp})`);
          assert(state.activePartnerInstanceId === '172' && state.partnerFamily === '172', "The active partner moved to the XP target");
          assert(getOwnedPokemonCount('716') === 1, "The Shop now counts Xerneas once");
          const notice = [...document.querySelectorAll('.notif-modal')].find(m => m.textContent.includes('Refunded'));
          assert(notice && notice.textContent.includes('130 XP') && notice.textContent.includes('Pikachu'), "A notice confirms the stars and where the XP went");
          assert(notice.querySelector('.notif-img') && notice.querySelector('.refund-xp-before').textContent === 'LV 1 · 0 XP' && /LV 2 · 30 XP/.test(notice.textContent), "The notice shows the recipient's picture and LV 1 · 0 XP → LV 2 · 30 XP");
          notice.querySelector('.notif-close-btn').click();
          await sleep(20);
          assert(isOpen(adminModal) && !btn.disabled && btn.textContent === '↩️ Refund Xerneas', "Admin stays open and the button moves on to the older Xerneas");

          // 5. The older Xerneas has no XP: no select, and the sub-line says so.
          btn.click();
          await sleep(30);
          assert(!document.getElementById('refund-xp-target') && /no XP yet/.test(confirmModal.textContent), "Without XP there is no partner select");
          document.getElementById('confirm-yes-btn').click();
          await sleep(60);
          assert(!state.partnersData[XERNEAS_A] && state.starVault.totalTraded === 0 && getOwnedPokemonCount('716') === 0, "Second refund: no Xerneas left, all 30 ⭐ back");
          assert(btn.disabled, "Nothing left to refund: the button disables again");
          await closeAdmin();

          // 6. Pure helpers: XP crosses levels and settles the stage; 'Nobody' drops it;
          //    a refund can never push totalTraded below zero.
          state.partnersData['4'] = { familyId: '4', level: 1, xp: 0, stageId: '4' };
          const peek = previewXpGrant('4', 650);
          assert(peek && peek.level === 7 && peek.xp === 50 && peek.stageId === '5' && peek.evolves === true && state.partnersData['4'].level === 1, "previewXpGrant predicts Lv 7 + 50 and the Charmeleon evolution without touching state");
          assert(grantXpToPartner('4', 650) === true, "grantXpToPartner accepts a partner");
          assert(state.partnersData['4'].level === 7 && state.partnersData['4'].xp === 50 && state.partnersData['4'].stageId === '5', `650 XP: Charmander → Lv 7 + 50, evolved to Charmeleon (got Lv ${state.partnersData['4'].level}, stage ${state.partnersData['4'].stageId})`);
          assert(grantXpToPartner('nope', 10) === false && grantXpToPartner('4', 0) === false, "Unknown partner or zero XP: no-op");
          state.partnersData['1_1765152000000'] = { familyId: '1', level: 3, xp: 0, stageId: '1' };
          state.starVault.totalTraded = 2;
          const result = refundLastPurchase('');
          assert(result && result.xpMoved === 0 && result.xpTargetInstanceId === null && !state.partnersData['1_1765152000000'], "'Nobody' refunds without moving XP");
          assert(state.starVault.totalTraded === 0, "totalTraded is clamped at zero");
          assert(refundLastPurchase('172') === null, "No purchase left: refund returns null");
        } finally {
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          [confirmModal, adminModal, document.getElementById('password-modal')].forEach(el => el.classList.add('hidden'));
          helpers.resetState();
          await sleep(30);
        }
      }

      // 155. Follow-up polish (2026-12-14): canvas bursts honour reduced motion,
      //      viewport-fit=cover with safe-area padding, no static kid-side inline
      //      styles, and the Vault debug panel uses the debug sidebar's buttons.
      if (__shouldRun('155')) {
        console.log("Running Test Case 155: Follow-up polish — reduced-motion bursts, viewport-fit, inline-style audit, Vault debug buttons...");
        const realMatchMedia = window.matchMedia;
        const realRaf = window.requestAnimationFrame;
        const fakeMatchMedia = (reduce) => (q) => ({
          matches: reduce && /prefers-reduced-motion:\s*reduce/.test(q), media: q,
          addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}
        });
        let rafCalls = 0;
        try {
          // 1. Reduced motion: neither burst starts an animation frame.
          window.requestAnimationFrame = () => { rafCalls++; return 0; };
          window.matchMedia = fakeMatchMedia(true);
          assert(window.CelebrationEngine.prefersReducedMotion() === true, "CelebrationEngine reads the reduced-motion setting");
          window.CelebrationEngine.triggerDailyCelebration(0, 100, 100);
          window.CelebrationEngine.triggerCelebration(false);
          window.CelebrationEngine.triggerCelebration(true);
          assert(rafCalls === 0, `Reduced motion: no star shower, day burst or confetti frames (got ${rafCalls} frame requests)`);
          // triggerCelebration always requests a frame (it restarts any running burst),
          // so it is the reliable positive check; the day burst reuses a running loop.
          window.matchMedia = fakeMatchMedia(false);
          window.CelebrationEngine.triggerCelebration(false);
          assert(rafCalls >= 1, "Without reduced motion the confetti still animates");
        } finally {
          window.matchMedia = realMatchMedia;
          window.requestAnimationFrame = realRaf;
        }

        // 2. viewport-fit=cover, with the page padding kept inside the safe area.
        const vp = document.querySelector('meta[name="viewport"]');
        assert(vp && vp.content.includes('viewport-fit=cover'), `Viewport meta opts into viewport-fit=cover (got "${vp && vp.content}")`);
        const bodyCs = getComputedStyle(document.body);
        assert(parseFloat(bodyCs.paddingLeft) >= 10 && parseFloat(bodyCs.paddingRight) >= 10, `Body keeps at least 10px side padding (got ${bodyCs.paddingLeft} / ${bodyCs.paddingRight})`);

        // 3. Rule 8: the shipped index.html has no inline styles except the two
        //    JS-driven XP bar widths.
        const html = await (await fetch('index.html', { cache: 'no-store' })).text();
        const parsed = new DOMParser().parseFromString(html, 'text/html');
        const inline = [...parsed.querySelectorAll('[style]')].map(el => el.id || el.tagName.toLowerCase());
        const allowed = ['xp-bar-fill', 'showcase-xp-fill'];
        const stray = inline.filter(id => !allowed.includes(id));
        assert(stray.length === 0, `index.html has no stray inline styles (found: ${stray.join(', ') || 'none'})`);
        const guideBtn = document.getElementById('open-guide-btn');
        const guideCs = getComputedStyle(guideBtn);
        assert(!guideBtn.hasAttribute('style') && guideCs.whiteSpace === 'nowrap' && guideCs.fontFamily.includes('Fredoka One'), `Guide pill is styled from style.css (white-space ${guideCs.whiteSpace}, font ${guideCs.fontFamily})`);

        // 4. Vault debug panel: same buttons as the debug sidebar.
        const vaultDebugBtns = [...document.querySelectorAll('#vault-debug-panel button')];
        assert(vaultDebugBtns.length === 4 && vaultDebugBtns.every(b => b.classList.contains('debug-btn')), "Vault debug panel uses .debug-btn buttons");
        assert(getComputedStyle(vaultDebugBtns[0]).borderRadius === '999px', `Vault debug buttons are pills like the sidebar's (border-radius ${getComputedStyle(vaultDebugBtns[0]).borderRadius})`);
        assert(document.getElementById('debug-vault-clear').classList.contains('debug-btn--danger'), "Clear Stars keeps a danger style");
      }

      if (__onlyFilter && __ranTests.size === 0) {
        throw new Error(`&only=${__params.get('only')} matched no test case`);
      }
      const __filterNote = __onlyFilter ? `, filtered run (only=${__params.get('only')}) — run the full suite before reporting done` : '';
      console.log(`📊 ${__assertCount} asserts passed across ${__ranTests.size} numbered test cases${__filterNote}`);
      // 116. Retiring per-child PIN copies, Phase 3: V20 removes state.adminPassword,
      //      no family loses its passcode, and Admin › Family says where the PIN
      //      is saved (docs/prd_parent_pin_and_family_signin.md §7).
      {
        console.log("Running Test Case 116: V20 removes per-child PIN copies, no passcode lost, PIN saved line...");
        const helpers = window.__test_helpers__;
        helpers.resetState();
        await sleep(30);
        const live = window.__app_state__;
        const isOpen = el => !el.classList.contains('hidden');
        const adminModal = document.getElementById('admin-modal');
        const passwordModal = document.getElementById('password-modal');
        const confirmModal = document.getElementById('confirm-modal');
        const savedProfiles = helpers.getProfilesList();
        const savedActive = helpers.getActiveProfileId();
        try {
          // 1. Schema: V20 strips the copy on every way state comes in.
          assert(helpers.LATEST_SCHEMA_VERSION === 20, `Latest schema is V20 (got ${helpers.LATEST_SCHEMA_VERSION})`);
          const v19 = Object.assign(JSON.parse(JSON.stringify(live)), { version: 19, adminPassword: '2468' });
          const migrated = helpers.runMigrations(v19);
          assert(migrated.version === 20 && !('adminPassword' in migrated), "V19 → V20 deletes state.adminPassword");
          assert(!('adminPassword' in helpers.runMigrations(migrated)), "V20 is idempotent");
          assert(!('adminPassword' in live) && live.version === 20, "A fresh/reset child state has no PIN copy and is V20");
          const tmpl = helpers.getDefaultStateTemplate();
          assert(tmpl.version === 16 && !('adminPassword' in tmpl), "The template stays V16 and has no PIN copy");
          const wiped = helpers.buildWipedChildState(Object.assign(JSON.parse(JSON.stringify(live)), { adminPassword: '2468' }));
          assert(!('adminPassword' in wiped), "Reset This Child's Progress no longer carries a PIN copy");

          // 2. No passcode lost: for each kind of family, the effective passcode after
          //    Phase 3 is the value the parent knew (backfill first, then V20).
          const kid = (id, pin) => ({ id, name: id, avatarId: '25', updatedAt: '2026-11-01T00:00:00Z',
            state: Object.assign({ version: 19 }, pin === undefined ? {} : { adminPassword: pin }) });
          const fixtures = [
            { name: 'doc field present', meta: '4242', kids: [kid('k1', 'zxcv'), kid('k2', '1357')], expect: '4242', writes: 0 },
            { name: 'no field + one custom copy', meta: null, kids: [kid('k1', 'zxcv'), kid('k2', '1357')], expect: '1357', writes: 1 },
            { name: 'no field + drift {zxcv, 1357, abcd}', meta: null, kids: [kid('k1', 'zxcv'), kid('k2', '1357'), kid('k3', 'abcd')], expect: '1357', writes: 1 },
            { name: 'legacy text only', meta: null, kids: [kid('k1', 'abcd'), kid('k2', 'abcd')], expect: 'abcd', writes: 1 },
            { name: 'never changed (all zxcv)', meta: null, kids: [kid('k1', 'zxcv'), kid('k2')], expect: 'zxcv', writes: 0 }
          ];
          for (const f of fixtures) {
            const writes = [];
            helpers.setEnsureFamilyPasscodeMock((value) => { writes.push(value); return Promise.resolve(true); });
            helpers.setFamilyPasscode(null);
            helpers.setActiveProfileId('k1');
            helpers.triggerProfilesUpdate(f.kids, { adminPassword: f.meta });
            await sleep(20);
            assert(writes.length === f.writes, `${f.name}: ${f.writes} backfill write(s) (got ${JSON.stringify(writes)})`);
            const states = f.kids.map(k => helpers.runMigrations(JSON.parse(JSON.stringify(k.state))));
            assert(states.every(st => !('adminPassword' in st)), `${f.name}: V20 strips every child copy`);
            assert(helpers.getParentPasscode() === f.expect, `${f.name}: the passcode is still ${f.expect} (got ${helpers.getParentPasscode()})`);
          }
          helpers.setEnsureFamilyPasscodeMock(null);

          // 3. Restoring an old (V19) child backup that carries a PIN copy: the copy
          //    is dropped and the family PIN is unchanged.
          helpers.setFamilyPasscode('9876');
          const oldBackup = Object.assign(JSON.parse(JSON.stringify(live)), { version: 19, adminPassword: 'oldcode' });
          helpers.setReadBackupCodeMock(() => JSON.stringify(oldBackup));
          document.getElementById('admin-import-btn').click();
          await sleep(60);
          assert(isOpen(confirmModal), "Restore asks for confirmation");
          document.getElementById('confirm-yes-btn').click();
          await sleep(60);
          assert(!('adminPassword' in live) && live.version === 20, `Restored child has no PIN copy and is V20 (got ${live.adminPassword}, v${live.version})`);
          assert(helpers.getParentPasscode() === '9876', "Restoring an old child backup keeps the family PIN");
          helpers.setReadBackupCodeMock(null);
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());

          // 4. Admin › Family: "✓ PIN saved for the whole family".
          const scope = document.getElementById('admin-pin-scope');
          const openFamily = async (pin) => {
            document.getElementById('admin-btn').click();
            await sleep(30);
            document.getElementById('password-input').value = pin;
            document.getElementById('password-submit-btn').click();
            document.getElementById('admin-tab-children').click();
            adminModal.querySelector('.modal-content').getAnimations().forEach(a => a.finish());
          };
          helpers.setFamilyAuthMock({ email: 'family@example.com' });
          await openFamily('9876');
          assert(isOpen(adminModal) && isOpen(scope) && scope.classList.contains('is-saved'), "Family PIN saved: the line shows");
          assert(scope.textContent === '✓ PIN saved for the whole family', `Saved copy (got "${scope.textContent}")`);
          assert(getComputedStyle(scope).color === 'rgb(22, 101, 52)', `Saved line is green #166534 (got ${getComputedStyle(scope).color})`);
          assert(!scope.hasAttribute('style'), "No inline styles (Rule 8)");
          helpers.setFamilyPasscode(null);
          assert(isOpen(scope) && scope.classList.contains('is-not-saved') && scope.textContent.startsWith('Not saved for the whole family yet'),
            "Signed in with no family PIN: the warning line shows");
          assert(getComputedStyle(scope).color === 'rgb(194, 65, 12)', `Not-saved line uses the warning orange (got ${getComputedStyle(scope).color})`);
          helpers.setFamilyAuthMock({ email: null });
          helpers.setFamilyPasscode(null);
          assert(!isOpen(scope), "Not signed in: no family account, so the line is hidden");
          helpers.setFamilyPasscode('5555');
          assert(isOpen(scope) && scope.classList.contains('is-saved'), "The line follows the family PIN as it arrives");
        } finally {
          helpers.setEnsureFamilyPasscodeMock(null);
          helpers.setReadBackupCodeMock(null);
          helpers.setFamilyAuthMock(null);
          helpers.setFamilyPasscode(null);
          helpers.setProfilesList(savedProfiles);
          helpers.setActiveProfileId(savedActive);
          document.querySelectorAll('.notif-modal').forEach(el => el.remove());
          [confirmModal, adminModal, passwordModal].forEach(el => el.classList.add('hidden'));
          helpers.resetState();
          await sleep(30);
        }
      }

      console.log("🎉 All regression tests passed successfully! Grid performance is optimized.");
      alert("🎉 All regression tests passed successfully!\nGrid rebuild count remained at 1 during checks.");
    } catch (e) {
      restoreMocks(); // Ensure mocks are restored on failure so alert works
      console.error("❌ Test Suite Failed:", e);
      alert("❌ Test Suite Failed: " + e.message);
    }
  }

  async function startTests() {
    console.log("Waiting for profiles to load from Firestore emulator...");
    for (let i = 0; i < 50; i++) {
      const profiles = window.__test_helpers__ ? window.__test_helpers__.getProfilesList() : [];
      if (profiles && profiles.length > 0) {
        console.log(`Profiles loaded! Count: ${profiles.length}. Starting suite...`);
        await runSuite();
        return;
      }
      await sleep(100);
    }
    console.error("❌ Timeout waiting for profiles to load from Firestore emulator.");
    alert("❌ Timeout waiting for profiles to load from Firestore emulator.");
  }
  
  startTests();
