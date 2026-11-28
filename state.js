import { TIER_1_IDS, TIER_2_IDS, getPokemonName, MEGA_POKEMON, STARTER_OPTIONS, STARTER_FAMILIES, EVOLUTIONS, POKEMON_MAP, EVOLVED_POKEMON_IDS, getPokemonCost, createStarterPikachu, getStageIndexForLevel, getBranchPath, resolveStageId } from './pokemon_data.js';
import { formatLocalDate, getWeekStart, getSunday, getDateOfColumn, getLocalDate } from './date_utils.js';
import { runMigrations, DEFAULT_WEEKLY_REWARDS, DEFAULT_MEGA_REWARDS, LATEST_SCHEMA_VERSION } from './migrations.js';

export const ADMIN_PASSWORD = "zxcv";
export const DAYS = [0, 1, 2, 3, 4, 5, 6];
export const XP_LEVEL_THRESHOLD = 100;
export const XP_DAILY_BONUS = 15;
export const XP_PER_TASK = 5;
export const XP_BONUS_TASK = 10;


export function getStageInfo(familyId, stageId) {
  const evo = EVOLUTIONS[familyId];
  if (!evo) {
    const name = getPokemonName(familyId);
    return { currentStage: { id: String(familyId), name: name }, nextStage: null, startLevel: 1, endLevel: null };
  }
  
  // Branching evolution families (Eevee, Mewtwo, Kyurem, Calyrex, Slowpoke, Scyther, Kubfu, etc.)
  if (evo.options) {
    // A chosen form, or a later stage on its path (e.g. Mega Gardevoir after Gardevoir).
    const branch = getBranchPath(evo, stageId);
    if (branch) {
      const current = branch.path[branch.index];
      const next = branch.path[branch.index + 1] || null;
      const startLevel = current.level || 5;
      return {
        currentStage: { level: startLevel, id: String(current.id), name: current.name },
        nextStage: next ? { level: next.level, id: String(next.id), name: next.name } : null,
        startLevel,
        endLevel: next ? next.level : null
      };
    }
    if (evo.stages) {
      const idx = evo.stages.findIndex(s => String(s.id) === String(stageId));
      if (idx !== -1) {
        const currentStage = evo.stages[idx];
        const nextStage = evo.stages[idx + 1] || { level: evo.options[0]?.level || 5, id: 'choice', name: 'Evolution Choice' };
        return {
          currentStage,
          nextStage,
          startLevel: currentStage.level,
          endLevel: nextStage ? nextStage.level : null
        };
      }
    }
    const name = getPokemonName(familyId);
    const branchLevel = (evo.options[0] && evo.options[0].level) || 5;
    return {
      currentStage: { level: 1, id: String(familyId), name: name },
      nextStage: { level: branchLevel, id: 'choice', name: 'Evolution Choice' },
      startLevel: 1,
      endLevel: branchLevel
    };
  }
  
  let currentStageIndex = 0;
  if (evo.stages) {
    const idx = evo.stages.findIndex(s => String(s.id) === String(stageId));
    if (idx !== -1) {
      currentStageIndex = idx;
    }
  }
  
  const currentStage = evo.stages[currentStageIndex];
  const nextStage = evo.stages[currentStageIndex + 1] || null;
  const startLevel = currentStage.level;
  const endLevel = nextStage ? nextStage.level : null;
  
  return {
    currentStage,
    nextStage,
    startLevel,
    endLevel
  };
}


// State V16 (Star Vault & Partner Unlock Shop)
export let state = {
  version: 19,
  activePartnerInstanceId: '172',
  partnerFamily: '172', // Pichu family; the starter begins at the Pikachu stage (V19)
  weekStartDay: 0, // Default Sunday (0) to Saturday (6)
  idleTimeout: 10, // Default 10 minutes
  adminPassword: 'zxcv', // Default parent admin passcode
  lockPastDays: false, // Require parent passcode to edit previous days (per-profile; see docs/prd_parent_past_day_approval.md)
  parentGraceMinutes: 2, // Parent edit window duration in minutes (1 | 2 | 5)
  chartStyle: 'standard', // Per-child chart layout: 'standard' | 'big-buttons' (see docs/prd_simplified_chart_style.md)
  theme: 'pokemon', // Per-child visual theme: 'pokemon' | 'unicorn' (see docs/prd_unicorn_princess_theme.md)
  timezoneOffset: 'default',
  weeklyRewardOptions: [...DEFAULT_WEEKLY_REWARDS],
  megaRewardOptions: [...DEFAULT_MEGA_REWARDS],
  excused: {}, // key format: "YYYY-MM-DD-task" -> 'bonus' | 'rest' | boolean (legacy true = 'rest')
  weeklyHistory: {}, // key format: "YYYY-MM-DD" -> { weekStartDay, reward, megaReward, weeklyClaimed, badgeId, xpEarned, megaWeeks }
  partnersData: {
    '172': createStarterPikachu(),
    '4': { familyId: '4', level: 1, xp: 0, stageId: '4' },
    '1': { familyId: '1', level: 1, xp: 0, stageId: '1' },
    '7': { familyId: '7', level: 1, xp: 0, stageId: '7' },
    '133': { familyId: '133', level: 1, xp: 0, stageId: '133' }
  },
  reward: '',
  megaReward: '',
  megaWeeks: 0,
  weeklyClaimed: false,
  debugSidebarEnabled: false,
  grid: {}, // key format: "YYYY-MM-DD-task" -> boolean
  tasks: [
    { id: 'piano', name: 'Piano Practice', emoji: '🎹', concept: 'Level up!', instructions: 'Play all pieces 3x and work on hard parts.', active: true, createdAt: '2026-07-01', deletedAt: null },
    { id: 'math', name: 'Math Practice', emoji: '🧮', concept: 'Intellect +1', instructions: "Complete today's worksheet or 15 mins on math app.", active: true, createdAt: '2026-07-01', deletedAt: null },
    { id: 'reading', name: 'Reading Time', emoji: '📚', concept: 'Explore new zones!', instructions: '15min reading out loud w/30s summary.', active: true, createdAt: '2026-07-01', deletedAt: null },
    { id: 'writing', name: 'Writing', emoji: '✏️', concept: 'Skill mastery', instructions: 'Write at least 3 clean sentences w/punctuation.', active: true, createdAt: '2026-07-01', deletedAt: null },
    { id: 'chinese', name: 'Chinese', emoji: '💮', concept: 'Character master!', instructions: 'Practice reading current vocabulary card set 2x.', active: true, createdAt: '2026-07-01', deletedAt: null }
  ],
  rewardHistory: [],
  megaRewardHistory: [],
  volume: 50,
  claimedRewardsHistory: [],
  activeDay: getLocalDate('default').getDay(),
  weekStartDate: formatLocalDate(getWeekStart(getLocalDate('default'), 0)),
  starVault: {
    earnedDates: [],
    totalTraded: 0
  },
  collectedBadges: [],
  badgePool: TIER_1_IDS.filter(id => id !== 172),
  activeWeeklyBadgeId: 172
};

// Storage Keys
const STATE_KEY = 'kepler_pokemon_training_v2';

let saveListener = null;

export function registerOnSave(callback) {
  saveListener = callback;
}

export function saveState() {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
    if (saveListener) {
      saveListener(state);
    }
  } catch (e) {
    console.error('Error saving state to localStorage:', e);
  }
}

export function loadState() {
  try {
    const savedState = localStorage.getItem(STATE_KEY);
    if (savedState) {
      const parsed = JSON.parse(savedState);
      if (parsed && typeof parsed === 'object') {
        const migratedState = runMigrations(parsed);

        // Merge migrated state into template default to guarantee key structure
        Object.assign(state, migratedState);

        if (state.activeDay === undefined) {
          state.activeDay = getLocalDate(state.timezoneOffset).getDay();
        }
        
        const versionChanged = (migratedState.version !== parsed.version);
        
        // Auto-diagnostics and self-healing on load
        const { fixed } = runStateDiagnostics();
        if (fixed.length > 0 || versionChanged) {
          saveState();
          console.log(`Auto-saved migrated/healed state. Fixed issues: ${fixed.length}`);
        }
        
        if (!state.grid || typeof state.grid !== 'object') {
          state.grid = {};
        }
      }
    }
  } catch (e) {
    console.error('Error loading state from localStorage:', e);
  }
}

export function getDefaultStateTemplate() {
  const t = {
    // NOTE: Must remain 16. Migration v17 remaps the Pikachu family ('25') to the
    // Pichu family ('172') and is load-bearing for the default template below.
    version: 16,
    activePartnerInstanceId: '25',
    partnerFamily: '25',
    weekStartDay: 0,
    idleTimeout: 10,
    adminPassword: 'zxcv',
    lockPastDays: false,
    parentGraceMinutes: 2,
    chartStyle: 'standard',
    theme: 'pokemon',
    timezoneOffset: 'default',
    weeklyRewardOptions: [...DEFAULT_WEEKLY_REWARDS],
    megaRewardOptions: [...DEFAULT_MEGA_REWARDS],
    partnersData: {
      '25': { familyId: '25', level: 1, xp: 0, stageId: '25' },
      '4': { familyId: '4', level: 1, xp: 0, stageId: '4' },
      '1': { familyId: '1', level: 1, xp: 0, stageId: '1' },
      '7': { familyId: '7', level: 1, xp: 0, stageId: '7' },
      '133': { familyId: '133', level: 1, xp: 0, stageId: '133' }
    },
    reward: '',
    megaReward: '',
    megaWeeks: 0,
    weeklyClaimed: false,
    debugSidebarEnabled: false,
    grid: {},
    excused: {},
    weeklyHistory: {},
    tasks: [
      { id: 'piano', name: 'Piano Practice', emoji: '🎹', concept: 'Level up!', instructions: 'Play all pieces 3x and work on hard parts.', active: true, createdAt: '2026-07-01', deletedAt: null },
      { id: 'math', name: 'Math Practice', emoji: '🧮', concept: 'Intellect +1', instructions: "Complete today's worksheet or 15 mins on math app.", active: true, createdAt: '2026-07-01', deletedAt: null },
      { id: 'reading', name: 'Reading Time', emoji: '📚', concept: 'Explore new zones!', instructions: '15min reading out loud w/30s summary.', active: true, createdAt: '2026-07-01', deletedAt: null },
      { id: 'writing', name: 'Writing', emoji: '✏️', concept: 'Skill mastery', instructions: 'Write at least 3 clean sentences w/punctuation.', active: true, createdAt: '2026-07-01', deletedAt: null },
      { id: 'chinese', name: 'Chinese', emoji: '💮', concept: 'Character master!', instructions: 'Practice reading current vocabulary card set 2x.', active: true, createdAt: '2026-07-01', deletedAt: null }
    ],
    rewardHistory: [],
    megaRewardHistory: [],
    volume: 50,
    claimedRewardsHistory: [],
    activeDay: getLocalDate('default').getDay(),
    weekStartDate: formatLocalDate(getWeekStart(getLocalDate('default'), 0)),
    starVault: {
      earnedDates: [],
      totalTraded: 0
    },
    collectedBadges: [],
    badgePool: [...TIER_1_IDS],
    activeWeeklyBadgeId: null
  };
  
  const randomIndex = Math.floor(Math.random() * TIER_1_IDS.length);
  const pool = [...TIER_1_IDS];
  t.activeWeeklyBadgeId = pool.splice(randomIndex, 1)[0];
  t.badgePool = pool;
  return t;
}

/* Concurrent-save merge (option B, owner 2026-11-25; docs/prd_week_over_start_new_week.md §11).
   Cloud saves are revision-checked: a device may only save over the cloud copy it
   last saw. When another device saved first, this three-way merge combines
   base (the cloud copy this device last saw), local (this device's state) and
   cloud (the newer copy). Rules, per top-level key:
   - same in local and cloud, or changed on one side only: take that side;
   - grid / excused / weeklyHistory changed on both: merged entry by entry, so
     every Pokéball tap from both devices survives (same entry on both: cloud);
   - partnersData / starVault on both: cloud's; the caller re-adds this device's
     tap XP from the merged grid and re-syncs Vault stars;
   - activeDay: this device's (it's which day this screen shows);
   - anything else changed on both: cloud's, and the key is reported in dropped.
   Pure: returns { merged, dropped, reappliedGridKeys, partnersFromCloud }. */
const MERGE_ENTRY_KEYS = ['grid', 'excused', 'weeklyHistory'];
const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function mergeEntries(base = {}, local = {}, cloud = {}, reapplied) {
  const out = {};
  const keys = new Set([...Object.keys(local || {}), ...Object.keys(cloud || {})]);
  keys.forEach(k => {
    const b = base ? base[k] : undefined;
    const l = local ? local[k] : undefined;
    const c = cloud ? cloud[k] : undefined;
    let v;
    if (sameJson(l, c) || sameJson(l, b)) v = c;
    else if (sameJson(c, b)) { v = l; if (reapplied) reapplied.push(k); }
    else v = c;
    if (v !== undefined) out[k] = v;
  });
  return out;
}

// The week's identity: decided together, never key by key (review H7), so a new
// week can't inherit the old week's claimed badge, Mega count or reward.
const WEEK_BUNDLE_KEYS = ['weekStartDate', 'weekStartDay', 'pendingWeekStartDate', 'pendingWeekStartDay',
  'weeklyClaimed', 'activeWeeklyBadgeId', 'badgePool', 'megaWeeks', 'reward', 'megaReward',
  'collectedBadges', 'claimedRewardsHistory', 'pendingRewardsView'];
// Partner fields other than XP: a change here (e.g. a branch evolution) can't be
// re-derived from taps, so losing it is reported.
const PARTNER_XP_FIELDS = ['xp', 'level'];

function stripXp(entry) {
  const out = { ...(entry || {}) };
  PARTNER_XP_FIELDS.forEach(f => delete out[f]);
  return out;
}

// partnersData changed on both: cloud's entries (this device's tap XP is re-added
// by the caller), plus partners that exist only here (a purchase, review H1).
function mergePartners(b = {}, l = {}, c = {}, dropped) {
  const out = JSON.parse(JSON.stringify(c || {}));
  Object.keys(l || {}).forEach(id => {
    if (!(id in out) && !(b && id in b)) out[id] = JSON.parse(JSON.stringify(l[id]));
    else if (id in out && b && id in b && !sameJson(stripXp(l[id]), stripXp(b[id])) && !sameJson(stripXp(l[id]), stripXp(out[id]))) {
      if (!dropped.includes('partnersData')) dropped.push('partnersData');
    }
  });
  return out;
}

// starVault changed on both (review H2): stars spent add up, and earned dates
// follow each side's own additions and removals.
function mergeStarVault(b = {}, l = {}, c = {}) {
  const out = { ...(c || {}) };
  const set = new Set((c && c.earnedDates) || []);
  const bSet = new Set((b && b.earnedDates) || []);
  const lSet = new Set((l && l.earnedDates) || []);
  lSet.forEach(d => { if (!bSet.has(d)) set.add(d); });
  bSet.forEach(d => { if (!lSet.has(d)) set.delete(d); });
  out.earnedDates = [...set].sort();
  out.totalTraded = ((c && c.totalTraded) || 0) + (((l && l.totalTraded) || 0) - ((b && b.totalTraded) || 0));
  return out;
}

export function mergeConcurrentStates(base, local, cloud) {
  const merged = {};
  const dropped = [];
  const reappliedGridKeys = [];
  let partnersFromCloud = false;

  // Week bundle: if the two copies are on different weeks, the newer week wins
  // whole. Same week: the keys below fall through to the normal per-key rules.
  const lWeek = local.weekStartDate || '';
  const cWeek = cloud.weekStartDate || '';
  let bundleFrom = null;
  if (lWeek !== cWeek) bundleFrom = lWeek > cWeek ? 'local' : 'cloud';

  const keys = new Set([...Object.keys(local || {}), ...Object.keys(cloud || {})]);
  if (bundleFrom) WEEK_BUNDLE_KEYS.forEach(k => keys.add(k));
  keys.forEach(key => {
    const b = base ? base[key] : undefined;
    const l = local[key];
    const c = cloud[key];
    let v;
    // XP and stars are counters: two devices each adding 5 XP can land on the
    // same number, so "both changed" is checked before "same value".
    const counterKey = key === 'partnersData' || key === 'starVault';
    if (bundleFrom && WEEK_BUNDLE_KEYS.includes(key)) {
      v = bundleFrom === 'local' ? l : c;
      if (bundleFrom === 'cloud' && base && !sameJson(l, b) && !sameJson(l, c) && !dropped.includes('week')) dropped.push('week');
    } else if (counterKey && base && !sameJson(l, b) && !sameJson(c, b)) {
      if (key === 'partnersData') {
        v = mergePartners(b, l, c, dropped);
        partnersFromCloud = true;
      } else {
        v = mergeStarVault(b, l, c);
      }
    } else if (sameJson(l, c)) v = c;
    else if (sameJson(l, b)) v = c;
    else if (sameJson(c, b)) {
      v = l;
      if (key === 'grid') reappliedGridKeys.push(...Object.keys(l || {}).filter(k => !sameJson((l || {})[k], (c || {})[k])));
      if (key === 'grid' && c) Object.keys(c).filter(k => !(k in (l || {}))).forEach(k => reappliedGridKeys.push(k));
    } else if (MERGE_ENTRY_KEYS.includes(key)) {
      v = mergeEntries(b, l, c, key === 'grid' ? reappliedGridKeys : null);
    } else if (key === 'partnersData' || key === 'starVault') {
      v = c;
      if (key === 'partnersData') partnersFromCloud = true;
    } else if (key === 'activeDay') {
      v = l;
    } else {
      v = c;
      dropped.push(key);
    }
    if (v !== undefined) merged[key] = JSON.parse(JSON.stringify(v));
  });

  // The active partner must exist (review H1): fall back to the cloud's.
  if (merged.partnersData && merged.activePartnerInstanceId && !(merged.activePartnerInstanceId in merged.partnersData)) {
    merged.activePartnerInstanceId = cloud.activePartnerInstanceId;
    merged.partnerFamily = cloud.partnerFamily;
    if (!dropped.includes('activePartnerInstanceId')) dropped.push('activePartnerInstanceId');
  }
  return { merged, dropped, reappliedGridKeys: [...new Set(reappliedGridKeys)], partnersFromCloud };
}

// A migrated deep copy, so a raw cloud copy compares like-for-like with state.
export function migrateStateCopy(raw) {
  return runMigrations(JSON.parse(JSON.stringify(raw)));
}

export function replaceState(newState) {
  let migrated = runMigrations(newState);

  // Mutate in-place to preserve object references in other files
  for (const key in state) {
    delete state[key];
  }
  Object.assign(state, migrated);
  
  runStateDiagnostics();
}

export function updateState(newState) {
  Object.assign(state, newState);
  saveState();
}

export function resetStateToDefault() {
  const defaults = getDefaultStateTemplate();
  replaceState(defaults);
  saveState();
}

// Fields that survive "Wipe All Progress": the child's identity and everything a
// parent configured. Everything else (partners, XP, levels, badges, stars, grid,
// exceptions, weekly history, reward picks/history) resets to defaults.
// See docs/prd_admin_panel_redesign.md (D7).
export const WIPE_PRESERVED_KEYS = [
  'childName',
  'tasks',
  'weeklyRewardOptions',
  'megaRewardOptions',
  'weekStartDay',
  'timezoneOffset',
  'idleTimeout',
  'parentGraceMinutes',
  'lockPastDays',
  'chartStyle',
  'hideMilestones',
  'rewardsView',
  'theme',
  'adminPassword',
  'volume',
  'debugSidebarEnabled'
];

// Pure: returns a fresh, fully-migrated state for ONE child with progress reset
// and WIPE_PRESERVED_KEYS deep-copied from `current`. Does not touch `state`.
export function buildWipedChildState(current) {
  const fresh = runMigrations(getDefaultStateTemplate());
  WIPE_PRESERVED_KEYS.forEach(key => {
    if (current && current[key] !== undefined) {
      fresh[key] = JSON.parse(JSON.stringify(current[key]));
    }
  });
  // Re-anchor the calendar to the preserved week-start day and timezone.
  const today = getLocalDate(fresh.timezoneOffset);
  fresh.activeDay = today.getDay();
  fresh.weekStartDate = formatLocalDate(getWeekStart(today, fresh.weekStartDay));
  return fresh;
}

// Backwards compatibility stubs for legacy cached clients during SW upgrades
export function saveAutoBackup() {}
export function getBackupHistory() { return []; }
export function applyBackup() { return false; }



function getColumnDateStr(weekStartDateStr, dayIndex) {
  const baseDate = new Date(weekStartDateStr + 'T00:00:00');
  baseDate.setDate(baseDate.getDate() + dayIndex);
  return formatLocalDate(baseDate);
}

/**
 * Instance keys minted by the duplicate-listener adoption bug.
 *
 * The buggy grant built its key as `${pokemonId}_${Date.now()}` with a null id,
 * producing "null_1790142184235". Crucially, runStateDiagnostics() only ever
 * rewrote the *familyId* of these records (to '172', i.e. Pichu) — it never
 * renamed the key. So the key remains a reliable forensic marker even after
 * diagnostics has made the record look like a legitimate Pichu.
 *
 * Genuine purchases are keyed `<dexId>_<timestamp>` and legacy starters use a
 * bare dex id, so neither can match this pattern.
 */
export const PHANTOM_INSTANCE_KEY_RE = /^(?:null|undefined|NaN)_\d+$/;

const PHANTOM_FAMILY_IDS = ['null', 'undefined', 'NaN', ''];

/**
 * Returns the list of partner instances that were created by the adoption bug.
 * Read-only — safe to call for a preview before asking the parent to confirm.
 */
export function findPhantomPartners() {
  const found = [];
  if (!state.partnersData) return found;

  Object.keys(state.partnersData).forEach(instanceId => {
    const pData = state.partnersData[instanceId];
    const keyIsPhantom = PHANTOM_INSTANCE_KEY_RE.test(instanceId);
    const familyIsPhantom = !!pData && PHANTOM_FAMILY_IDS.includes(String(pData.familyId));
    if (keyIsPhantom || familyIsPhantom) {
      found.push({
        instanceId,
        familyId: pData ? pData.familyId : null,
        // Diagnostics may have already laundered familyId to '172'; record that
        // so the confirmation dialog can be honest about what it is removing.
        wasLaundered: keyIsPhantom && !familyIsPhantom
      });
    }
  });

  return found;
}

/**
 * Removes phantom partners and refunds the stars the glitch spent on them.
 *
 * Every phantom was charged getPokemonCost(null), which falls through the
 * legendary/rare tiers to the base price. Derived from the pricing table rather
 * than hardcoded so it stays correct if prices change.
 *
 * @returns {{removed:number, refunded:number, reassignedActive:boolean, instanceIds:string[]}}
 */
export function cleanupPhantomPartners() {
  const summary = { removed: 0, refunded: 0, reassignedActive: false, instanceIds: [] };
  const phantoms = findPhantomPartners();
  if (phantoms.length === 0) return summary;

  const refundPerPhantom = getPokemonCost(null);

  phantoms.forEach(({ instanceId }) => {
    delete state.partnersData[instanceId];
    summary.instanceIds.push(instanceId);
  });
  summary.removed = phantoms.length;

  // Refund, clamped so totalTraded can never go negative.
  if (state.starVault && typeof state.starVault === 'object') {
    const traded = state.starVault.totalTraded || 0;
    const refund = Math.min(traded, refundPerPhantom * summary.removed);
    state.starVault.totalTraded = traded - refund;
    summary.refunded = refund;
  }

  // The last phantom to land also hijacked activePartnerInstanceId, so repoint
  // it at a surviving partner (or restore the default starter if none remain).
  if (!state.partnersData[state.activePartnerInstanceId]) {
    const fallbackId = Object.keys(state.partnersData)[0];
    if (fallbackId) {
      state.activePartnerInstanceId = fallbackId;
      state.partnerFamily = String(state.partnersData[fallbackId].familyId || fallbackId);
    } else {
      state.activePartnerInstanceId = '172';
      state.partnersData['172'] = createStarterPikachu();
      state.partnerFamily = '172';
    }
    summary.reassignedActive = true;
  }

  saveState();
  return summary;
}

export function runStateDiagnostics() {
  let issues = [];
  let fixed = [];
  
  if (!state.partnersData) {
    state.partnersData = {};
    issues.push("Missing partnersData container.");
    fixed.push("Initialized empty partnersData.");
  }
  
  // Validate activePartnerInstanceId
  if (!state.activePartnerInstanceId) {
    state.activePartnerInstanceId = state.partnerFamily || '172';
    issues.push("Missing activePartnerInstanceId.");
    fixed.push(`Initialized activePartnerInstanceId to '${state.activePartnerInstanceId}'.`);
  }

  const families = ['172', '4', '1', '7', '133'];
  
  // Phantoms removed below were paid for with real stars, so the refund must
  // happen here too. Otherwise whichever repair button the parent happens to
  // press first would decide whether the child gets their stars back.
  let phantomsRemoved = 0;

  if (state.partnersData) {
    Object.keys(state.partnersData).forEach(instanceId => {
      const pData = state.partnersData[instanceId];
      if (!pData) {
        delete state.partnersData[instanceId];
        issues.push(`Null partner data for instance ${instanceId}.`);
        fixed.push(`Removed null partner instance ${instanceId}.`);
        return;
      }

      // A phantom-keyed record can never be recovered into a meaningful
      // Pokémon: there is no dex id to fall back on. Silently rewriting these
      // to '172' is what turned the adoption glitch into a wall of
      // indistinguishable "real" Pichus, so remove them instead.
      if (PHANTOM_INSTANCE_KEY_RE.test(instanceId)) {
        delete state.partnersData[instanceId];
        phantomsRemoved++;
        issues.push(`Corrupted partner instance '${instanceId}' (no recoverable Pokémon id).`);
        fixed.push(`Removed corrupted partner instance '${instanceId}'.`);
        return;
      }

      if (!pData.familyId) {
        if (families.includes(instanceId)) {
          pData.familyId = instanceId;
        } else {
          const baseId = instanceId.split('_')[0];
          if (POKEMON_MAP[baseId] && !EVOLVED_POKEMON_IDS.has(Number(baseId))) {
            pData.familyId = baseId;
          } else {
            pData.familyId = '172';
          }
        }
        issues.push(`Missing familyId for instance ${instanceId}.`);
        fixed.push(`Set familyId to '${pData.familyId}' for instance ${instanceId}.`);
      }

      const fid = pData.familyId;
      const isValid = POKEMON_MAP[fid] && !EVOLVED_POKEMON_IDS.has(Number(fid));
      if (!isValid) {
        issues.push(`Invalid familyId '${fid}' for instance ${instanceId}.`);
        pData.familyId = '172';
        fixed.push(`Reset familyId to '172' for instance ${instanceId}.`);
      }

      if (typeof pData.level !== 'number' || pData.level < 1) {
        issues.push(`Invalid level for instance ${instanceId}: ${pData.level}`);
        pData.level = 1;
        fixed.push(`Reset level to 1 for instance ${instanceId}.`);
      }
      if (typeof pData.xp !== 'number' || pData.xp < 0 || pData.xp >= 100) {
        issues.push(`Invalid XP for instance ${instanceId}: ${pData.xp}`);
        pData.xp = Math.max(0, Math.min(99, pData.xp));
        fixed.push(`Clamped XP for instance ${instanceId} between 0 and 99.`);
      }
      
      // V19 stage floor (starter Pikachu). A floor that isn't a stage of this
      // family is meaningless, so drop it rather than let it pin a wrong form.
      if (pData.minStageId !== undefined) {
        const floorEvo = EVOLUTIONS[fid];
        const floorIsValid = pData.minStageId !== null && !!floorEvo && !!floorEvo.stages &&
          floorEvo.stages.some(s => String(s.id) === String(pData.minStageId));
        if (!floorIsValid) {
          issues.push(`Invalid minStageId '${pData.minStageId}' for instance ${instanceId}.`);
          delete pData.minStageId;
          fixed.push(`Removed invalid minStageId for instance ${instanceId}.`);
        }
      }

      if (!pData.stageId) {
        const evo = EVOLUTIONS[fid];
        if (evo && evo.stages) {
          const index = getStageIndexForLevel(evo, pData.level, pData.minStageId);
          pData.stageId = String(evo.stages[index].id);
        } else {
          pData.stageId = fid;
        }
        issues.push(`Missing stageId for instance ${instanceId}.`);
        fixed.push(`Set stageId to ${pData.stageId} based on level.`);
      } else {
        const evo = EVOLUTIONS[fid];
        if (evo && evo.options) {
          const threshold = evo.options[0]?.level || 5;
          if (pData.level < threshold) {
            if (evo.stages) {
              const expectedIndex = getStageIndexForLevel(evo, pData.level, pData.minStageId);
              const expectedStageId = String(evo.stages[expectedIndex].id);
              // Like linear families, a pre-branch stage is left alone (Charizard and
              // Raichu gained a Mega X/Y choice on 2026-11-07 and must not start
              // re-staging old partners); only a chosen form below its level steps back.
              const isPreBranchStage = evo.stages.some(s => String(s.id) === String(pData.stageId));
              const currentIndex = evo.stages.findIndex(s => String(s.id) === String(pData.stageId));
              const floorIndex = pData.minStageId !== undefined
                ? evo.stages.findIndex(s => String(s.id) === String(pData.minStageId)) : -1;
              if (isPreBranchStage && floorIndex !== -1 && currentIndex < floorIndex) {
                // Starter Pikachu floor (family 172 also branches into Mega Raichu X/Y).
                issues.push(`Stage ${pData.stageId} is below the minStageId floor for instance ${instanceId}.`);
                pData.stageId = String(pData.minStageId);
                fixed.push(`Raised stageId to floor '${pData.stageId}' for instance ${instanceId}.`);
              } else if (!isPreBranchStage && String(pData.stageId) !== expectedStageId) {
                issues.push(`Stage ${pData.stageId} invalid for level ${pData.level} (expected ${expectedStageId}) in mixed family ${fid}.`);
                pData.stageId = expectedStageId;
                fixed.push(`Corrected stageId to '${expectedStageId}' for instance ${instanceId}.`);
              }
            } else {
              if (String(pData.stageId) !== String(fid)) {
                issues.push(`Stage ${pData.stageId} invalid for level ${pData.level} in branching family ${fid}.`);
                pData.stageId = fid;
                fixed.push(`Devolved stageId to '${fid}' for instance ${instanceId}.`);
              }
            }
          } else {
            const preBranchStageId = evo.stages ? String(evo.stages[evo.stages.length - 1].id) : String(fid);
            const isValidBranchStage = String(pData.stageId) === preBranchStageId || !!getBranchPath(evo, pData.stageId);
            if (!isValidBranchStage) {
              issues.push(`Invalid stageId for branching instance ${instanceId}: ${pData.stageId}`);
              pData.stageId = preBranchStageId;
              fixed.push(`Reset stageId to '${preBranchStageId}'.`);
            } else {
              // On a chosen path, a stage above the partner's level (e.g. Mega
              // Gardevoir at Lv 7) steps back to the stage that level allows.
              const branch = getBranchPath(evo, pData.stageId);
              if (branch && branch.index > 0 && pData.level < branch.path[branch.index].level) {
                const expected = resolveStageId(fid, pData.level, pData.stageId, pData.minStageId);
                issues.push(`Stage ${pData.stageId} is above level ${pData.level} for instance ${instanceId}.`);
                pData.stageId = expected;
                fixed.push(`Corrected stageId to '${expected}' for instance ${instanceId}.`);
              }
            }
          }
        } else if (evo && evo.stages) {
          const isValidStage = evo.stages.some(s => String(s.id) === String(pData.stageId));
          if (!isValidStage) {
            issues.push(`Invalid stageId for instance ${instanceId} (family ${fid}): ${pData.stageId}`);
            pData.stageId = pData.minStageId !== undefined ? String(pData.minStageId) : fid;
            fixed.push(`Reset stageId to ${pData.stageId}.`);
          } else if (pData.minStageId !== undefined) {
            const currentIndex = evo.stages.findIndex(s => String(s.id) === String(pData.stageId));
            const floorIndex = evo.stages.findIndex(s => String(s.id) === String(pData.minStageId));
            if (currentIndex < floorIndex) {
              issues.push(`Stage ${pData.stageId} is below the minStageId floor for instance ${instanceId}.`);
              pData.stageId = String(pData.minStageId);
              fixed.push(`Raised stageId to floor '${pData.stageId}' for instance ${instanceId}.`);
            }
          }
        }
      }
    });
  }

  // Ensure activePartnerInstanceId exists in partnersData
  if (state.partnersData && !state.partnersData[state.activePartnerInstanceId]) {
    issues.push(`activePartnerInstanceId '${state.activePartnerInstanceId}' not found in partnersData.`);
    state.activePartnerInstanceId = Object.keys(state.partnersData)[0] || '172';
    if (!state.partnersData[state.activePartnerInstanceId]) {
      // Only reachable when partnersData is empty, so the key is always '172'.
      state.partnersData[state.activePartnerInstanceId] = createStarterPikachu();
    }
    fixed.push(`Reset active partner to '${state.activePartnerInstanceId}'.`);
  }
  
  if (!state.grid || typeof state.grid !== 'object') {
    state.grid = {};
    issues.push("Grid was missing or invalid.");
    fixed.push("Reset grid to empty.");
  }

  if (!state.excused || typeof state.excused !== 'object') {
    state.excused = {};
    issues.push("Excused exceptions was missing or invalid.");
    fixed.push("Reset excused to empty.");
  }

  if (!state.tasks || !Array.isArray(state.tasks) || state.tasks.length === 0) {
    state.tasks = [
      { id: 'piano', name: 'Piano Practice', emoji: '🎹', concept: 'Level up!', instructions: 'Play all pieces 3x and work on hard parts.' },
      { id: 'math', name: 'Math Practice', emoji: '🧮', concept: 'Intellect +1', instructions: "Complete today's worksheet or 15 mins on math app." },
      { id: 'reading', name: 'Reading Time', emoji: '📚', concept: 'Explore new zones!', instructions: '15min reading out loud w/30s summary.' },
      { id: 'writing', name: 'Writing', emoji: '✏️', concept: 'Skill mastery', instructions: 'Write at least 3 clean sentences w/punctuation.' },
      { id: 'chinese', name: 'Chinese', emoji: '💮', concept: 'Character master!', instructions: 'Practice reading current vocabulary card set 2x.' }
    ];
    issues.push("Tasks list was missing or invalid.");
    fixed.push("Reset to default tasks.");
  } else {
    let tasksHealed = false;
    state.tasks.forEach(task => {
      if (task.instructions === undefined) {
        const defaults = {
          piano: 'Play all pieces 3x and work on hard parts.',
          math: "Complete today's worksheet or 15 mins on math app.",
          reading: '15min reading out loud w/30s summary.',
          writing: 'Write at least 3 clean sentences w/punctuation.',
          chinese: 'Practice reading current vocabulary card set 2x.'
        };
        task.instructions = defaults[task.id] || '';
        tasksHealed = true;
      }
    });
    if (tasksHealed) {
      issues.push("Some tasks were missing the instructions field.");
      fixed.push("Populated default instructions for missing fields.");
    }
  }
  
  if (!state.claimedRewardsHistory || !Array.isArray(state.claimedRewardsHistory)) {
    state.claimedRewardsHistory = [];
    issues.push("Claimed rewards history was missing or invalid.");
    fixed.push("Initialized empty claimed rewards history.");
  }

  if (!state.weeklyHistory || typeof state.weeklyHistory !== 'object' || Array.isArray(state.weeklyHistory)) {
    state.weeklyHistory = {};
    issues.push("Missing or invalid weeklyHistory container.");
    fixed.push("Initialized empty weeklyHistory.");
  } else {
    Object.keys(state.weeklyHistory).forEach(dateStr => {
      const entry = state.weeklyHistory[dateStr];
      if (!entry || typeof entry !== 'object') {
        delete state.weeklyHistory[dateStr];
        issues.push(`Invalid weeklyHistory entry at ${dateStr}.`);
        fixed.push(`Removed corrupted weeklyHistory entry at ${dateStr}.`);
        return;
      }
      if (typeof entry.weekStartDay !== 'number' || entry.weekStartDay < 0 || entry.weekStartDay > 6) {
        entry.weekStartDay = 0;
        issues.push(`Invalid weekStartDay in weeklyHistory entry at ${dateStr}.`);
        fixed.push(`Set weekStartDay to 0 for weeklyHistory entry at ${dateStr}.`);
      }
      if (entry.weeklyClaimed === undefined) {
        entry.weeklyClaimed = false;
      }
    });
  }

  if (!state.weekStartDate) {
    state.weekStartDate = formatLocalDate(getWeekStart(getLocalDate(state.timezoneOffset), state.weekStartDay));
    issues.push("Missing weekStartDate.");
    fixed.push(`Initialized weekStartDate to ${state.weekStartDate}.`);
  }

  if (!state.starVault || typeof state.starVault !== 'object') {
    state.starVault = { earnedDates: [], totalTraded: 0 };
    issues.push("Missing or invalid starVault structure.");
    fixed.push("Initialized default starVault.");
  } else {
    if (!Array.isArray(state.starVault.earnedDates)) {
      state.starVault.earnedDates = [];
      issues.push("Invalid starVault.earnedDates (not an array).");
      fixed.push("Reset starVault.earnedDates to empty array.");
    } else {
      // Deduplicate and filter invalid formats
      const seen = new Set();
      const validDates = [];
      let hadDuplicatesOrInvalid = false;
      
      state.starVault.earnedDates.forEach(dStr => {
        if (typeof dStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dStr)) {
          hadDuplicatesOrInvalid = true;
          issues.push(`Invalid date format in starVault.earnedDates: ${dStr}`);
        } else if (seen.has(dStr)) {
          hadDuplicatesOrInvalid = true;
          issues.push(`Duplicate date in starVault.earnedDates: ${dStr}`);
        } else {
          seen.add(dStr);
          validDates.push(dStr);
        }
      });
      
      if (hadDuplicatesOrInvalid) {
        state.starVault.earnedDates = validDates;
        fixed.push("Cleaned up duplicates and invalid dates in starVault.earnedDates.");
      }
    }
    
    if (typeof state.starVault.totalTraded !== 'number') {
      state.starVault.totalTraded = 0;
      issues.push("Invalid starVault.totalTraded (not a number).");
      fixed.push("Reset starVault.totalTraded to 0.");
    } else if (state.starVault.totalTraded < 0) {
      state.starVault.totalTraded = 0;
      issues.push("Negative starVault.totalTraded.");
      fixed.push("Reset starVault.totalTraded to 0.");
    }

    // Refund the stars spent on any phantom partners removed above. Runs here,
    // after totalTraded is known to be a valid non-negative number.
    if (phantomsRemoved > 0) {
      const traded = state.starVault.totalTraded || 0;
      const refund = Math.min(traded, getPokemonCost(null) * phantomsRemoved);
      if (refund > 0) {
        state.starVault.totalTraded = traded - refund;
        fixed.push(`Refunded ${refund} stars for ${phantomsRemoved} corrupted partner(s).`);
      }
    }
  }

  // Sync current week's completed days from grid to starVault.earnedDates
  if (state.weekStartDate && state.grid && state.tasks && state.tasks.length > 0) {
    let syncedAny = false;
    const currentWeekDates = DAYS.map(day => getColumnDateStr(state.weekStartDate, day));
    
    DAYS.forEach(day => {
      const dateStr = currentWeekDates[day];
      const allChecked = isDayComplete(dateStr, state);
      const index = state.starVault.earnedDates.indexOf(dateStr);
      
      if (allChecked && index === -1) {
        state.starVault.earnedDates.push(dateStr);
        issues.push(`Completed day ${day} (${dateStr}) was missing from starVault.earnedDates.`);
        fixed.push(`Added ${dateStr} to starVault.earnedDates.`);
        syncedAny = true;
      } else if (!allChecked && index !== -1) {
        state.starVault.earnedDates.splice(index, 1);
        issues.push(`Uncompleted day ${day} (${dateStr}) was present in starVault.earnedDates.`);
        fixed.push(`Removed ${dateStr} from starVault.earnedDates.`);
        syncedAny = true;
      }
    });
    
    if (syncedAny) {
      state.starVault.earnedDates.sort();
    }
  }

  // V10 Badge Validation
  if (!state.collectedBadges || !Array.isArray(state.collectedBadges)) {
    state.collectedBadges = [];
    issues.push("Missing or invalid collectedBadges.");
    fixed.push("Initialized empty collectedBadges.");
  }
  if (!state.badgePool || !Array.isArray(state.badgePool)) {
    state.badgePool = [...TIER_1_IDS];
    issues.push("Missing or invalid badgePool.");
    fixed.push("Reset badgePool to Tier 1 IDs.");
  }
  if (state.activeWeeklyBadgeId === undefined || state.activeWeeklyBadgeId === null) {
    state.activeWeeklyBadgeId = 172; // Default Pichu
    issues.push("Missing activeWeeklyBadgeId.");
    fixed.push("Set activeWeeklyBadgeId to default 172.");
  }

  if (state.idleTimeout === undefined || typeof state.idleTimeout !== 'number' || ![0, 1, 5, 10, 15, 30].includes(state.idleTimeout)) {
    state.idleTimeout = 10;
    issues.push("Missing or invalid idleTimeout.");
    fixed.push("Set idleTimeout to default 10.");
  }

  if (typeof state.lockPastDays !== 'boolean') {
    state.lockPastDays = false;
    issues.push("Missing or invalid lockPastDays.");
    fixed.push("Set lockPastDays to default false.");
  }

  if (typeof state.parentGraceMinutes !== 'number' || ![1, 2, 5].includes(state.parentGraceMinutes)) {
    state.parentGraceMinutes = 2;
    issues.push("Missing or invalid parentGraceMinutes.");
    fixed.push("Set parentGraceMinutes to default 2.");
  }

  if (!['standard', 'big-buttons'].includes(state.chartStyle)) {
    state.chartStyle = 'standard';
    issues.push("Missing or invalid chartStyle.");
    fixed.push("Set chartStyle to default 'standard'.");
  }

  if (!['pokemon', 'unicorn'].includes(state.theme)) {
    state.theme = 'pokemon';
    issues.push("Missing or invalid theme.");
    fixed.push("Set theme to default 'pokemon'.");
  }

  const isValidOption = (opt) => opt && typeof opt === 'object' && opt.value !== undefined && opt.text !== undefined;

  if (!state.weeklyRewardOptions || !Array.isArray(state.weeklyRewardOptions) || !state.weeklyRewardOptions.every(isValidOption)) {
    state.weeklyRewardOptions = [...DEFAULT_WEEKLY_REWARDS];
    issues.push("Missing or invalid weeklyRewardOptions.");
    fixed.push("Reset weeklyRewardOptions to defaults.");
  }

  if (!state.megaRewardOptions || !Array.isArray(state.megaRewardOptions) || !state.megaRewardOptions.every(isValidOption)) {
    state.megaRewardOptions = [...DEFAULT_MEGA_REWARDS];
    issues.push("Missing or invalid megaRewardOptions.");
    fixed.push("Reset megaRewardOptions to defaults.");
  }

  if (state.version !== LATEST_SCHEMA_VERSION) {
    issues.push(`State version mismatch. Current: ${state.version}, Expected: ${LATEST_SCHEMA_VERSION}`);
    state.version = LATEST_SCHEMA_VERSION;
    fixed.push(`Forced state version to ${LATEST_SCHEMA_VERSION}.`);
  }

  if (fixed.length > 0) {
    saveState();
  }

  return { issues, fixed };
}

// Badge Roller and Pool Expansion Logic
export function rollNewWeeklyBadge() {
  if (!state.badgePool || state.badgePool.length < 5) {
    expandBadgePool();
  }
  if (state.badgePool.length === 0) {
    // Fallback if somehow still empty
    state.activeWeeklyBadgeId = 25; // Default back to Pikachu
    saveState();
    return;
  }
  const randomIndex = Math.floor(Math.random() * state.badgePool.length);
  state.activeWeeklyBadgeId = state.badgePool.splice(randomIndex, 1)[0];
  saveState();
}

function expandBadgePool() {
  const collectedIds = new Set((state.collectedBadges || []).map(b => b.id));
  
  // Try Tier 2 first
  const tier2Available = TIER_2_IDS.filter(id => !collectedIds.has(id));
  
  if (tier2Available.length > 0) {
    state.badgePool = [...(state.badgePool || []), ...tier2Available];
    console.log(`Expanded badge pool with ${tier2Available.length} Tier 2 Pokémon.`);
  } else {
    // Fallback to random Gen 1-8 (1 to 898)
    const newBatch = [];
    while (newBatch.length < 50) {
      const randomId = Math.floor(Math.random() * 898) + 1;
      if (!collectedIds.has(randomId) && !newBatch.includes(randomId)) {
        newBatch.push(randomId);
      }
      // Infinite loop guard (if they collected almost all 898)
      if (collectedIds.size + newBatch.length >= 898) {
        break;
      }
    }
    state.badgePool = [...(state.badgePool || []), ...newBatch];
    console.log(`Expanded badge pool with ${newBatch.length} random Pokémon.`);
  }
  saveState();
}

// Is dateStr off the plan for this activity: before it was added, or from the day
// it was removed? A removal day the child already ticked stays on the plan and
// counts (owner 2026-10-22). Off-plan cells render as State 7 "Not on the plan".
export function isTaskOffPlan(task, dateStr, currentState = state) {
  if (!task) return false;
  if (task.createdAt && dateStr < task.createdAt) return true;
  if (task.deletedAt) {
    if (dateStr > task.deletedAt) return true;
    if (dateStr === task.deletedAt) return !(currentState && currentState.grid && currentState.grid[`${dateStr}-${task.id}`]);
  }
  return false;
}

// Required days for a task in a given week (default: the current week). Rest/bonus
// exceptions and out-of-range days come from THAT week, so past weeks are judged
// by their own exceptions, not the current week's.
// "Show milestones & rewards" switch for children under 5
// (docs/prd_simplified_chart_style.md §10). Optional `hideMilestones` field,
// absent = shown, so no migration. It only applies to Big Buttons: the Standard
// grid always shows the Mega card and reward pickers. Single source for the
// CSS hook, the tick gate, the win pop-up and the new-week copy.
export function milestonesHidden(s = state) {
  return !!s && s.chartStyle === 'big-buttons' && getRewardsView(s) === 'simple';
}

// Rewards view (§10.7, owner 2026-11-23): 'full' (default), 'badges' (badges &
// milestones, no rewards) or 'simple' (weekly badge & stars only, the §10 view).
// Stored as optional `rewardsView`; a legacy `hideMilestones: true` reads as
// 'simple', so no migration. This is the setting; rewardsHidden() and
// milestonesHidden() apply it (Big Buttons only).
export const REWARDS_VIEWS = ['full', 'badges', 'simple'];

export function getRewardsView(s = state) {
  if (!s) return 'full';
  if (s.rewardsView === 'badges' || s.rewardsView === 'simple') return s.rewardsView;
  if (s.rewardsView === undefined && s.hideMilestones === true) return 'simple';
  return 'full';
}

// Write the setting. Mirrors `hideMilestones` so a tablet on an older build
// keeps the 'simple' view.
export function setRewardsView(view, s = state) {
  if (view === 'badges' || view === 'simple') s.rewardsView = view;
  else delete s.rewardsView;
  if (view === 'simple') s.hideMilestones = true;
  else delete s.hideMilestones;
}

// No reward pickers, tick gate, reward boxes, claims or quote.
export function rewardsHidden(s = state) {
  return !!s && s.chartStyle === 'big-buttons' && getRewardsView(s) !== 'full';
}

// Does this tick count toward the Goal column and the weekly win? Only on-plan
// days that are not 💤 rest days. A rest day can still hold an old tick (the
// cell was ticked before a parent marked it rest), but the denominator
// (getTaskRequiredDays) already leaves rest days out, so counting the tick showed
// e.g. "7 / 6" (owner bug report 2026-11-04).
//
// ✨ Bonus ticks: from BONUS_NO_MAKEUP_START on they never count either, so a
// bonus can't make up a missed required day and the week is won only when every
// required day is ticked (owner 2026-11-16, reversing the 2026-11-04 "make up a
// day" decision). Bonus days are already left out of the denominator. Earlier
// dates keep the old rule so past weeks' Goal columns still match the badges
// they won.
const DEFAULT_BONUS_NO_MAKEUP_START = '2026-11-15';
let bonusNoMakeupStart = DEFAULT_BONUS_NO_MAKEUP_START;

// Test hook: pass a date string to move the cutoff, or null to restore the default.
export function setBonusNoMakeupStartMock(dateStr) {
  bonusNoMakeupStart = dateStr || DEFAULT_BONUS_NO_MAKEUP_START;
}

export function countsTowardGoal(task, dateStr, currentState = state) {
  const key = `${dateStr}-${task.id}`;
  if (!(currentState.grid && currentState.grid[key])) return false;
  const excusedVal = currentState.excused && currentState.excused[key];
  if (excusedVal === 'rest' || excusedVal === true) return false;
  if (excusedVal === 'bonus' && dateStr >= bonusNoMakeupStart) return false;
  return !isTaskOffPlan(task, dateStr);
}

export function getTaskRequiredDays(taskId, weekStartDate = state.weekStartDate) {
  if (!weekStartDate) return 7;
  const task = state.tasks.find(t => t.id === taskId);
  if (!task) return 7;
  
  const excusedCount = DAYS.filter(day => {
    const dateStr = getDateOfColumn(weekStartDate, day);
    const isExcused = !!state.excused[`${dateStr}-${taskId}`];
    return isExcused || isTaskOffPlan(task, dateStr);
  }).length;
  return Math.max(0, DAYS.length - excusedCount);
}

export function getEarliestDataWeekStartDate() {
  if (!state.weekStartDate) return null;
  
  let earliest = state.weekStartDate;
  
  // 1. Check weeklyHistory keys
  if (state.weeklyHistory) {
    Object.keys(state.weeklyHistory).forEach(dateStr => {
      if (dateStr < earliest) {
        earliest = dateStr;
      }
    });
  }
  
  // 2. Check starVault.earnedDates
  if (state.starVault && state.starVault.earnedDates) {
    state.starVault.earnedDates.forEach(dateStr => {
      const weekStart = formatLocalDate(getWeekStart(new Date(dateStr + 'T00:00:00'), state.weekStartDay || 0));
      if (weekStart < earliest) {
        earliest = weekStart;
      }
    });
  }
  
  // 3. Check claimedRewardsHistory
  if (state.claimedRewardsHistory) {
    state.claimedRewardsHistory.forEach(entry => {
      if (entry.date) {
        const dateStr = entry.date.split('T')[0];
        const weekStart = formatLocalDate(getWeekStart(new Date(dateStr + 'T00:00:00'), state.weekStartDay || 0));
        if (weekStart < earliest) {
          earliest = weekStart;
        }
      }
    });
  }
  
  return earliest;
}

// Zero-required-day rule (see docs/prd_star_vault.md §3.2.1): from this date on, a
// day with no required chores (all 💤 rest and/or ✨ bonus) earns a star only if
// at least one bonus is completed. Otherwise it is a 💤 rest day: no star, and it
// does not break the streak. Earlier dates keep the legacy free rest star so no
// already-earned star is ever taken away.
const DEFAULT_ZERO_REQUIRED_RULE_START = '2026-09-30';
let zeroRequiredRuleStart = DEFAULT_ZERO_REQUIRED_RULE_START;

// Test hook: pass a date string to move the cutoff, or null to restore the default.
export function setZeroRequiredRuleStartMock(dateStr) {
  zeroRequiredRuleStart = dateStr || DEFAULT_ZERO_REQUIRED_RULE_START;
}

function getActiveTasksForDate(dateStr, currentState) {
  return (currentState.tasks || []).filter(task => {
    if (isTaskOffPlan(task, dateStr, currentState)) return false;
    if (task.active === false && !task.deletedAt) return false;
    return true;
  });
}

// Active tasks exist, none is required, and no bonus was completed. Date-agnostic
// apart from the rule start: callers decide how past/today/future is shown.
export function isRestDay(dateStr, currentState = state) {
  if (dateStr < zeroRequiredRuleStart) return false;
  const activeTasks = getActiveTasksForDate(dateStr, currentState);
  if (activeTasks.length === 0) return false;
  const excused = currentState.excused || {};
  const grid = currentState.grid || {};
  return activeTasks.every(task => !!excused[`${dateStr}-${task.id}`]) &&
    !activeTasks.some(task => excused[`${dateStr}-${task.id}`] === 'bonus' && grid[`${dateStr}-${task.id}`]);
}

export function isDayComplete(dateStr, currentState = state) {
  const activeTasks = getActiveTasksForDate(dateStr, currentState);
  if (activeTasks.length === 0) return false;

  const excused = currentState.excused || {};
  const grid = currentState.grid || {};
  const requiredTasks = activeTasks.filter(task => !excused[`${dateStr}-${task.id}`]);
  if (requiredTasks.length === 0) {
    // No required chores: a completed bonus earns the star straight away.
    const bonusDone = activeTasks.some(task => excused[`${dateStr}-${task.id}`] === 'bonus' && grid[`${dateStr}-${task.id}`]);
    if (bonusDone) return true;
    if (dateStr >= zeroRequiredRuleStart) return false; // 💤 rest day: no star, streak paused
    // Legacy (before the rule start): free rest star, awarded only once the day has concluded.
    const todayStr = formatLocalDate(getLocalDate(currentState?.timezoneOffset));
    return dateStr < todayStr;
  }

  return requiredTasks.every(task => !!grid[`${dateStr}-${task.id}`]);
}

export function getDayTaskCounts(dateStr, currentState = state) {
  const activeTasks = getActiveTasksForDate(dateStr, currentState);

  let requiredTotal = 0;
  let requiredCompleted = 0;
  let bonusCompleted = 0;

  activeTasks.forEach(task => {
    const key = `${dateStr}-${task.id}`;
    const excusedVal = currentState.excused && currentState.excused[key];
    const isBonus = excusedVal === 'bonus';
    const isRest = excusedVal === 'rest' || excusedVal === true;
    const isExcused = isBonus || isRest;
    const isChecked = !!(currentState.grid && currentState.grid[key]);

    if (!isExcused) {
      requiredTotal++;
      if (isChecked) requiredCompleted++;
    } else {
      if (isChecked && isBonus) bonusCompleted++;
    }
  });

  const isComplete = isDayComplete(dateStr, currentState);
  const restDay = !isComplete && isRestDay(dateStr, currentState);
  let displayString = '';

  if (isComplete && bonusCompleted > 0) {
    displayString = `${requiredCompleted + bonusCompleted} / ${requiredTotal} ⭐ (Super Trainer! 🚀)`;
  } else if (isComplete) {
    displayString = `${requiredCompleted} / ${requiredTotal} ⭐`;
  } else if (restDay) {
    displayString = 'Rest day — streak paused 💤';
  } else if (bonusCompleted > 0) {
    displayString = `${requiredCompleted} / ${requiredTotal} (+${bonusCompleted})`;
  } else {
    displayString = `${requiredCompleted} / ${requiredTotal}`;
  }

  return {
    requiredTotal,
    requiredCompleted,
    bonusCompleted,
    isComplete,
    isRestDay: restDay,
    displayString
  };
}
