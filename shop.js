import { state, saveState, XP_LEVEL_THRESHOLD } from './state.js';
import { POKEMON_MAP, EVOLUTIONS, getPokemonName, getPokemonShortName, EVOLVED_POKEMON_IDS, POKEMON_TYPES, LEGENDARY_POKEMON_IDS, RARE_POKEMON_IDS, getPokemonCost, isBuyablePokemonId, getArtworkUrl, getFirstStageId, resolveStageId } from './pokemon_data.js';

import { playSound } from './audio.js';
import { bindBackdropDismiss } from './modal_backdrop.js';

// DOM elements
let shopModal;
let closeShopBtn;
let browseScreen;
let confirmScreen;
let backToBrowseBtn;
let itemsGrid;
let availableStarsText;
let filterTypeSelect;
let filterCostSelect;
let shopSortSelect;

let confirmSprite;
let confirmName;
let confirmDesc;
let holdBtn;
let holdProgressCircle;
let holdBtnText;

// Animation Overlay DOM elements
let animOverlay;
let animStarSourceContainer;
let animStarSourceCount;
let animTitle;
let animStarSlotsCircle;
let animPokemonSprite;
let animLockContainer;
let animLockIcon;

let audioCtx = null;

let selectedPokemonId = null;
let holdTimer = null;
let holdProgressInterval = null;
let holdStartTime = null;
let HOLD_DURATION = (location.search.includes('runTests=true') || location.search.includes('headless=true')) ? 50 : 3000; // 3s, or 50ms for tests

// Bind DOM listeners exactly once. initShop() is re-invoked on every Firestore
// snapshot, so re-binding here would stack duplicate listeners on the shared
// hold button and multiply a single press into N adoptions.
let isShopInitialized = false;

// Serializes grants: only one adoption may be in flight at a time.
let isUnlockInFlight = false;


let renderAppStateCallback = null;

export function initShop(callbacks = {}) {
  renderAppStateCallback = callbacks.renderAppState || null;

  shopModal = document.getElementById('pokemon-shop-modal');
  if (!shopModal) return;

  closeShopBtn = document.getElementById('close-shop-modal-btn');
  browseScreen = document.getElementById('shop-screen-browse');
  confirmScreen = document.getElementById('shop-screen-confirm');
  backToBrowseBtn = document.getElementById('back-to-browse-btn');
  itemsGrid = document.getElementById('shop-items-grid');
  availableStarsText = document.getElementById('shop-available-stars');
  filterTypeSelect = document.getElementById('shop-filter-type');
  filterCostSelect = document.getElementById('shop-filter-cost');
  shopSortSelect = document.getElementById('shop-sort-by');

  confirmSprite = document.getElementById('shop-confirm-sprite');
  confirmName = document.getElementById('shop-confirm-name');
  confirmDesc = document.getElementById('shop-confirm-desc');
  holdBtn = document.getElementById('shop-hold-unlock-btn');
  holdProgressCircle = document.getElementById('hold-progress-circle');
  holdBtnText = document.getElementById('shop-hold-btn-text');

  animOverlay = document.getElementById('shop-unlock-animation-overlay');
  animStarSourceContainer = document.getElementById('anim-star-source-container');
  animStarSourceCount = document.getElementById('anim-star-source-count');
  animTitle = document.getElementById('anim-title');
  animStarSlotsCircle = document.getElementById('anim-star-slots-circle');
  animPokemonSprite = document.getElementById('anim-pokemon-sprite');
  animLockContainer = document.getElementById('anim-lock-container');
  animLockIcon = document.getElementById('anim-lock-icon');

  // DOM references above are refreshed on every call (elements may be replaced
  // by re-renders), but listeners must only ever be attached once.
  if (isShopInitialized) return;
  isShopInitialized = true;

  if (closeShopBtn) {
    closeShopBtn.addEventListener('click', closeShop);
  }
  // Read-only browse sheet: a backdrop click closes it (cancels any hold).
  bindBackdropDismiss(shopModal, closeShop);
  if (backToBrowseBtn) {
    backToBrowseBtn.addEventListener('click', showBrowse);
  }
  
  if (filterTypeSelect) {
    filterTypeSelect.addEventListener('change', showBrowse);
  }
  if (filterCostSelect) {
    filterCostSelect.addEventListener('change', showBrowse);
  }
  if (shopSortSelect) {
    shopSortSelect.addEventListener('change', showBrowse);
  }

  // Setup hold-to-unlock gesture events.
  // NOTE: every handler here must be a named, stable function reference. The DOM
  // only de-duplicates addEventListener when type + listener + capture all match,
  // so an inline arrow would register a brand new listener on each call.
  if (holdBtn) {
    holdBtn.addEventListener('mousedown', startHold);
    holdBtn.addEventListener('touchstart', handleTouchStart);

    holdBtn.addEventListener('mouseup', cancelHold);
    holdBtn.addEventListener('mouseleave', cancelHold);
    holdBtn.addEventListener('touchend', cancelHold);
    holdBtn.addEventListener('touchcancel', cancelHold);
  }
}

function handleTouchStart(e) {
  e.preventDefault(); // prevent mouse emulation
  startHold();
}

export function openPokemonShop() {
  if (!shopModal) initShop();
  if (shopModal) {
    if (filterTypeSelect) filterTypeSelect.value = 'all';
    if (filterCostSelect) filterCostSelect.value = 'all';
    shopModal.classList.remove('hidden');
    showBrowse();
  }
}

function closeShop() {
  if (shopModal) {
    shopModal.classList.add('hidden');
  }
  cancelHold();
}

export function getOwnedPokemonCount(pokemonId) {
  if (!state.partnersData) return 0;
  const targetIdStr = String(pokemonId);
  let count = 0;
  Object.entries(state.partnersData).forEach(([key, pData]) => {
    if (!pData) return;
    const fid = String(pData.familyId || '');
    const sid = String(pData.stageId || '');
    if (fid === targetIdStr || sid === targetIdStr || key === targetIdStr) {
      count++;
    } else if (
      (targetIdStr === '172' && fid === '25') ||
      (targetIdStr === '446' && fid === '143') ||
      (targetIdStr === '174' && fid === '39')
    ) {
      count++;
    }
  });
  return count;
}

/* ---------------------------------------------------------------------------
 * Refund the last adoption (Admin › Settings › Partner Pokémon, owner 2026-12-07:
 * Lyra adopted Xerneas twice by accident).
 *
 * Shop purchases are keyed `${pokemonId}_${Date.now()}` (triggerUnlockFlow), so
 * the newest timestamp is the last purchase. Starters have plain keys ('172',
 * '4', …) and are never refundable. The refund puts the stars back into the
 * Vault (totalTraded goes down by the family's current price) and, when the
 * partner has XP, moves ALL of it to another partner the parent picks, so no
 * training is lost. The refunded partner is deleted outright: the Shop's
 * getOwnedPokemonCount then shows the duplicate as caught once only.
 * ------------------------------------------------------------------------- */
const PURCHASE_KEY_RE = /^(\d+)_(\d{10,})$/;

export function getPartnerTotalXp(pData) {
  if (!pData) return 0;
  const level = Math.max(1, Number(pData.level) || 1);
  const xp = Math.max(0, Number(pData.xp) || 0);
  return (level - 1) * XP_LEVEL_THRESHOLD + xp;
}

/** @returns {{instanceId:string, familyId:string, purchasedAt:number, cost:number, pData:object}|null} */
export function getLastPurchasedPartner() {
  if (!state.partnersData) return null;
  let best = null;
  Object.entries(state.partnersData).forEach(([key, pData]) => {
    if (!pData) return;
    const m = PURCHASE_KEY_RE.exec(key);
    if (!m) return;
    const familyId = String(pData.familyId || m[1]);
    if (!isBuyablePokemonId(familyId)) return;
    const purchasedAt = Number(m[2]);
    if (!best || purchasedAt > best.purchasedAt) {
      best = { instanceId: key, familyId, purchasedAt, cost: getPokemonCost(familyId), pData };
    }
  });
  return best;
}

/**
 * What a partner would look like after `amount` XP, without touching state:
 * level, XP within the level, and the stage it settles at (a level-up's
 * rules). Branch families (Eevee) stay at the pre-branch stage until the
 * child picks, exactly as after a normal level-up.
 */
export function previewXpGrant(instanceId, amount) {
  const stats = state.partnersData && state.partnersData[instanceId];
  if (!stats) return null;
  const total = getPartnerTotalXp(stats) + Math.max(0, Math.floor(amount) || 0);
  const level = Math.floor(total / XP_LEVEL_THRESHOLD) + 1;
  const xp = total % XP_LEVEL_THRESHOLD;
  const family = String(stats.familyId || instanceId);
  let stageId = String(stats.stageId || family);
  if (EVOLUTIONS[family]) stageId = String(resolveStageId(family, level, stats.stageId, stats.minStageId));
  return { level, xp, stageId, evolves: stageId !== String(stats.stageId || family) };
}

/**
 * Adds XP to any partner (not only the active one, unlike app.js addXp),
 * crossing as many levels as needed and settling the stage the way a level-up
 * would. Quiet: no notices or sounds.
 */
export function grantXpToPartner(instanceId, amount) {
  if (!(amount > 0)) return false;
  const after = previewXpGrant(instanceId, amount);
  if (!after) return false;
  const stats = state.partnersData[instanceId];
  stats.level = after.level;
  stats.xp = after.xp;
  if (String(stats.stageId) !== after.stageId) stats.stageId = after.stageId;
  return true;
}

/**
 * Refunds the last purchase. `xpTargetInstanceId` names the partner that
 * inherits its XP (ignored when there is none, or when it names the refunded
 * partner / an unknown one). Pure state change + save; the caller renders.
 * @returns {{name:string, cost:number, xpMoved:number, xpTargetInstanceId:string|null, instanceId:string}|null}
 */
export function refundLastPurchase(xpTargetInstanceId = null) {
  const last = getLastPurchasedPartner();
  if (!last) return null;
  const { instanceId, familyId, cost, pData } = last;
  const name = getPokemonName(pData.stageId || familyId);

  // Stars back to the Vault, clamped like the phantom-partner cleanup.
  const traded = state.starVault.totalTraded || 0;
  state.starVault.totalTraded = Math.max(0, traded - cost);

  // Training carries over to the chosen partner.
  const xp = getPartnerTotalXp(pData);
  let xpMoved = 0;
  let target = null;
  if (xp > 0 && xpTargetInstanceId && xpTargetInstanceId !== instanceId && state.partnersData[xpTargetInstanceId]) {
    if (grantXpToPartner(xpTargetInstanceId, xp)) {
      xpMoved = xp;
      target = xpTargetInstanceId;
    }
  }

  delete state.partnersData[instanceId];

  // Never leave the active partner pointing at nothing.
  if (!state.partnersData[state.activePartnerInstanceId]) {
    const next = target || Object.keys(state.partnersData)[0] || null;
    if (next) {
      state.activePartnerInstanceId = next;
      state.partnerFamily = String(state.partnersData[next].familyId || next);
    }
  }

  saveState();
  return { name, cost, xpMoved, xpTargetInstanceId: target, instanceId };
}

// The Shop sells a family's lowest stage, so it shows that stage's name
// (e.g. Zygarde 718 is sold as "Zygarde Core").
function getShopName(id) {
  return getPokemonName(getFirstStageId(id));
}

function getBuyablePokemonIds() {
  const allIds = Object.keys(POKEMON_MAP).map(Number);
  return allIds.filter(id => !EVOLVED_POKEMON_IDS.has(id));
}

function showBrowse() {
  if (browseScreen) browseScreen.classList.remove('hidden');
  if (confirmScreen) confirmScreen.classList.add('hidden');
  selectedPokemonId = null;
  cancelHold();

  const earnedCount = state.starVault.earnedDates.length;
  const tradedCount = state.starVault.totalTraded || 0;
  const remainingStars = Math.max(0, earnedCount - tradedCount);

  if (availableStarsText) availableStarsText.textContent = remainingStars;

  const buyableIds = getBuyablePokemonIds();

  if (!itemsGrid) return;
  itemsGrid.innerHTML = '';

  const selectedType = filterTypeSelect ? filterTypeSelect.value : 'all';
  const selectedCost = filterCostSelect ? filterCostSelect.value : 'all';

  let filteredIds = buyableIds;
  if (selectedType !== 'all') {
    filteredIds = filteredIds.filter(id => POKEMON_TYPES[id] === selectedType);
  }
  if (selectedCost !== 'all') {
    const targetCost = parseInt(selectedCost, 10);
    filteredIds = filteredIds.filter(id => getPokemonCost(id) === targetCost);
  }

  // Sort logic
  const sortBy = shopSortSelect ? shopSortSelect.value : 'number';
  if (sortBy === 'name') {
    filteredIds.sort((a, b) => {
      const nameA = getShopName(a).toLowerCase();
      const nameB = getShopName(b).toLowerCase();
      if (nameA < nameB) return -1;
      if (nameA > nameB) return 1;
      return a - b; // Secondary sort by ID (number)
    });
  } else {
    // Default sort by number (ID)
    filteredIds.sort((a, b) => a - b);
  }

  filteredIds.forEach(id => {
    const name = getShopName(id);
    const shortName = getPokemonShortName(getFirstStageId(id));
    const cost = getPokemonCost(id);
    const isLocked = remainingStars < cost;
    const progressPct = Math.min(100, Math.round((remainingStars / cost) * 100));
    const ownedCount = getOwnedPokemonCount(id);
    const isCaught = ownedCount > 0;

    const card = document.createElement('div');
    card.className = `shop-item-card ${isLocked ? 'locked' : 'affordable'}${isCaught ? ' caught' : ''}`;
    card.dataset.id = id;
    card.dataset.cost = cost;
    card.dataset.caught = isCaught ? 'true' : 'false';

    const canEvolve = !!EVOLUTIONS[String(id)] || !!EVOLUTIONS[id];
    const sparkleHtml = canEvolve ? '<span class="shop-item-sparkle animate-bounce-subtle" title="Can evolve! ✨">✨</span>' : '';

    const ribbonHtml = isCaught
      ? `<div class="shop-item-caught-ribbon" title="Already caught! On your team">${ownedCount > 1 ? `CAUGHT ×${ownedCount}` : 'CAUGHT!'}</div>`
      : '';

    // Caught cards rely on the CAUGHT ribbon alone (duplicate Poké Ball stamp removed).
    const badgeHtml = (!isCaught && isLocked) ? '<div class="shop-item-lock-badge">🔒</div>' : '';

    card.innerHTML = `
      ${ribbonHtml}
      <div class="shop-item-sprite-container">
        <img src="${getArtworkUrl(getFirstStageId(id))}" class="shop-item-sprite" alt="${name}" loading="lazy">
        ${sparkleHtml}
        ${badgeHtml}
      </div>
      <span class="shop-item-name" title="${name}">${shortName}</span>
      <div class="shop-item-price-container">
        ${isLocked ? `
          <div class="shop-item-progress-bg">
            <div class="shop-item-progress-fill" style="width: ${progressPct}%;"></div>
          </div>
          <span class="shop-item-progress-text">${Math.min(remainingStars, cost)}/${cost} Stars</span>
        ` : `
          <span class="shop-item-price-tag">⭐ ${cost}</span>
        `}
      </div>
    `;

    card.addEventListener('click', () => {
      selectPokemon(id);
    });

    itemsGrid.appendChild(card);
  });
}

function selectPokemon(id) {
  selectedPokemonId = id;
  const name = getShopName(id);
  const cost = getPokemonCost(id);
  const ownedCount = getOwnedPokemonCount(id);
  const isCaught = ownedCount > 0;

  if (confirmSprite) {
    confirmSprite.src = getArtworkUrl(getFirstStageId(id));
  }
  if (confirmName) {
    const canEvolve = !!EVOLUTIONS[String(id)] || !!EVOLUTIONS[id];
    confirmName.innerHTML = `${name}${canEvolve ? ' <span class="shop-item-sparkle animate-bounce-subtle">✨</span>' : ''}`;
  }
  if (confirmDesc) {
    if (isCaught) {
      const countMsg = ownedCount > 1 ? ` (${ownedCount} already on your team)` : ` (already on your team)`;
      confirmDesc.textContent = `You already have ${name}${countMsg}! Ready to welcome another to your team for ${cost} Stars? 🌟`;
    } else {
      confirmDesc.textContent = `Ready to welcome ${name} to your team for ${cost} Stars? 🌟`;
    }
  }

  const earnedCount = state.starVault.earnedDates.length;
  const tradedCount = state.starVault.totalTraded || 0;
  const remainingStars = Math.max(0, earnedCount - tradedCount);

  if (holdBtn) {
    if (remainingStars < cost) {
      holdBtn.disabled = true;
      holdBtn.classList.add('disabled');
      if (holdBtnText) holdBtnText.textContent = `Earn ${cost - remainingStars} more stars!`;
      const svg = holdBtn.querySelector('svg');
      if (svg) svg.style.display = 'none';
    } else {
      holdBtn.disabled = false;
      holdBtn.classList.remove('disabled');
      if (holdBtnText) {
        holdBtnText.textContent = isCaught ? 'Hold Down to Adopt Another! 🔓' : 'Hold Down to Unlock! 🔓';
      }
      const svg = holdBtn.querySelector('svg');
      if (svg) svg.style.display = 'block';
      resetHoldProgress();
    }
  }

  if (browseScreen) browseScreen.classList.add('hidden');
  if (confirmScreen) confirmScreen.classList.remove('hidden');
}

function startHold() {
  // Re-entrancy guard: if a hold is somehow already armed (duplicate listener,
  // multi-touch, or a synthesized mouse event following a touch), tear it down
  // first. Overwriting holdTimer without clearing it would orphan the previous
  // timeout, which then fires unattended and grants a phantom Pokémon.
  clearHoldTimers();

  if (isUnlockInFlight) return;
  if (!selectedPokemonId) return;
  const cost = getPokemonCost(selectedPokemonId);
  const earnedCount = state.starVault.earnedDates.length;
  const tradedCount = state.starVault.totalTraded || 0;
  const remainingStars = Math.max(0, earnedCount - tradedCount);
  if (remainingStars < cost) return;

  playSound('hold_start');
  
  holdStartTime = Date.now();
  resetHoldProgress();

  holdProgressInterval = setInterval(updateHoldProgress, 50);
  holdTimer = setTimeout(completeUnlock, HOLD_DURATION);
}

function clearHoldTimers() {
  if (holdTimer) {
    clearTimeout(holdTimer);
    holdTimer = null;
  }
  if (holdProgressInterval) {
    clearInterval(holdProgressInterval);
    holdProgressInterval = null;
  }
}

function cancelHold() {
  clearHoldTimers();
  if (holdStartTime) {
    playSound('uncheck');
  }
  holdStartTime = null;
  resetHoldProgress();
}

function resetHoldProgress() {
  if (holdProgressCircle) {
    holdProgressCircle.style.strokeDashoffset = '100.53';
  }
}

function updateHoldProgress() {
  if (!holdStartTime || !holdProgressCircle) return;
  const elapsed = Date.now() - holdStartTime;
  const pct = Math.min(100, (elapsed / HOLD_DURATION) * 100);
  
  const circumference = 100.53;
  const offset = circumference - (pct / 100) * circumference;
  holdProgressCircle.style.strokeDashoffset = offset;
}

function completeUnlock() {
  clearHoldTimers();
  holdStartTime = null;

  const id = selectedPokemonId;
  selectedPokemonId = null;

  // A duplicate or stray timer can reach this point after the first unlock has
  // already consumed selectedPokemonId. Granting on a null id used to mint a
  // partner with familyId "null" (broken sprite) that diagnostics then rewrote
  // to Pichu. Refuse anything that isn't a real, adoptable Pokémon.
  if (!isBuyablePokemonId(id)) {
    console.warn(`Shop: ignoring unlock for invalid Pokémon id '${id}'.`);
    return;
  }

  if (isUnlockInFlight) {
    console.warn('Shop: ignoring unlock, another adoption is already in flight.');
    return;
  }
  isUnlockInFlight = true;

  triggerUnlockFlow(id);
}

function triggerUnlockFlow(pokemonId) {
  const cost = getPokemonCost(pokemonId);
  
  playUnlockAnimation(pokemonId, cost, () => {
    try {
      // Re-validate affordability at GRANT time. The balance was last checked
      // when the hold began, several seconds of animation ago, and the active
      // profile may even have changed since. Never let the vault go into debt.
      const earnedCount = state.starVault.earnedDates.length;
      const tradedCount = state.starVault.totalTraded || 0;
      const remainingStars = Math.max(0, earnedCount - tradedCount);
      if (remainingStars < cost) {
        console.warn(`Shop: aborting adoption, only ${remainingStars} of ${cost} stars available at grant time.`);
        return;
      }

      // Spend stars
      state.starVault.totalTraded = (state.starVault.totalTraded || 0) + cost;
      
      const instanceId = `${pokemonId}_${Date.now()}`;
      
      if (!state.partnersData) state.partnersData = {};
      state.partnersData[instanceId] = {
        familyId: String(pokemonId),
        level: 1,
        xp: 0,
        // Most families start at their dex number; Zygarde (718) starts as Zygarde Core.
        stageId: getFirstStageId(pokemonId)
      };
      
      state.activePartnerInstanceId = instanceId;
      state.partnerFamily = String(pokemonId);
      
      saveState();
      
      if (renderAppStateCallback) {
        renderAppStateCallback(true);
      }

      // Trigger visual feedback glow on main screen active partner sprite
      const mainPokemonSprite = document.getElementById('pokemon-sprite');
      if (mainPokemonSprite) {
        mainPokemonSprite.classList.add('new-unlock-glow');
        setTimeout(() => {
          mainPokemonSprite.classList.remove('new-unlock-glow');
        }, 3000); // 3 seconds total (2 bounce loop cycles)
      }
    } finally {
      isUnlockInFlight = false;
      closeShop();
    }
  });
}

/**
 * Tears down any in-progress adoption. Called when switching child profiles so
 * a hold or animation started by one child can never resolve into another
 * child's save file.
 */
export function resetShopSession() {
  clearHoldTimers();
  holdStartTime = null;
  selectedPokemonId = null;
  isUnlockInFlight = false;
  resetHoldProgress();
  if (animOverlay) animOverlay.classList.add('hidden');
  if (shopModal) shopModal.classList.add('hidden');
}

function getAnimDuration(baseMs) {
  const isTest = location.search.includes('runTests=true') || location.search.includes('headless=true');
  if (isTest) {
    return Math.min(40, baseMs / 25); // Fast execution in test mode
  }
  return baseMs;
}

function playDing(index, totalCount) {
  try {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
    
    // Scale pitches for totalCount dings: C5 (523.25) to C6 (1046.50) or higher
    const startFreq = 523.25; // C5
    const endFreq = 1046.50; // C6
    const step = totalCount > 1 ? (endFreq - startFreq) / (totalCount - 1) : 0;
    const freq = startFreq + step * index;
    
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    
    const now = audioCtx.currentTime;
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    
    const volumeMultiplier = 0.5;
    gain.gain.setValueAtTime(0.04 * volumeMultiplier, now);
    gain.gain.exponentialRampToValueAtTime(0.001 * volumeMultiplier, now + 0.25);
    
    osc.start(now);
    osc.stop(now + 0.25);
  } catch (e) {
    console.warn("Ding sound failed:", e);
  }
}

function playUnlockAnimation(pokemonId, starCount, onComplete) {
  if (!animOverlay) return onComplete(); // Safety
  
  animOverlay.classList.remove('hidden');
  
  animPokemonSprite.src = getArtworkUrl(getFirstStageId(pokemonId));
  animPokemonSprite.classList.remove('revealed');
  animLockContainer.classList.remove('shattered', 'rattling');
  animLockIcon.classList.remove('shattered');
  animTitle.classList.add('hidden');
  
  // Calculate source stars count
  const earnedCount = state.starVault.earnedDates.length;
  const tradedCount = state.starVault.totalTraded || 0;
  const remainingStars = Math.max(0, earnedCount - tradedCount);
  
  animStarSourceCount.textContent = remainingStars;
  animStarSourceContainer.classList.remove('hidden');
  
  // Clear and generate starCount slots
  animStarSlotsCircle.innerHTML = '';
  const wrapper = document.querySelector('.anim-lock-wrapper');
  const R = wrapper ? (wrapper.offsetWidth * 0.45) : 115;
  const slots = [];
  
  for (let i = 0; i < starCount; i++) {
    const angle = (2 * Math.PI * i) / starCount - Math.PI / 2;
    const x = R * Math.cos(angle);
    const y = R * Math.sin(angle);
    
    const slot = document.createElement('div');
    slot.className = 'anim-star-slot';
    slot.innerHTML = '⭐';
    slot.style.left = `calc(50% + ${x}px)`;
    slot.style.top = `calc(50% + ${y}px)`;
    
    // Scale slot size slightly for 15 stars to fit comfortably
    if (starCount >= 15) {
      slot.style.fontSize = '1.35rem';
    }
    
    animStarSlotsCircle.appendChild(slot);
    slots.push(slot);
  }
  
  // Generate distinct rhythmic timings based on Star Pricing Tier
  const starParams = [];
  for (let i = 0; i < starCount; i++) {
    if (starCount <= 5) {
      // 5 Stars: Steady energy, no acceleration, taking ~1.2s total
      starParams.push({ launchDelay: 240, flightDuration: 400 });
    } else if (starCount <= 10) {
      // 10 Stars: Starts steady, then accelerates rapidly into lock
      let delay = 200;
      let duration = 380;
      if (i >= 3) {
        delay = Math.max(50, Math.round(200 * Math.pow(0.78, i - 2)));
        duration = Math.max(220, Math.round(380 - (i - 2) * 20));
      }
      starParams.push({ launchDelay: delay, flightDuration: duration });
    } else {
      // 15 Stars: Starts with 3 distinct stars, then cascades into an exponential Star Swarm torrent over ~2.0s
      let delay = 260;
      let duration = 420;
      if (i >= 3) {
        delay = Math.max(35, Math.round(260 * Math.pow(0.70, i - 2)));
        duration = Math.max(180, Math.round(420 - (i - 2) * 22));
      }
      starParams.push({ launchDelay: delay, flightDuration: duration });
    }
  }

  const introDelay = getAnimDuration(400);
  setTimeout(async () => {
    for (let i = 0; i < starCount; i++) {
      const params = starParams[i];
      const flightDuration = getAnimDuration(params.flightDuration);
      const launchDelay = getAnimDuration(params.launchDelay);
      
      await flyStar(i, slots[i], starCount, flightDuration);
      animStarSourceCount.textContent = Math.max(0, remainingStars - 1 - i);
      await new Promise(resolve => setTimeout(resolve, launchDelay));
    }
    
    animStarSourceContainer.classList.add('hidden');
    
    // Lock rattle tension
    animLockContainer.classList.add('rattling');
    const rattleDelay = getAnimDuration(350);
    
    setTimeout(() => {
      animLockContainer.classList.remove('rattling');
      animLockContainer.classList.add('shattered');
      animLockIcon.classList.add('shattered');
      animPokemonSprite.classList.add('revealed');
      
      if (window.CelebrationEngine && window.CelebrationEngine.triggerCelebration) {
        window.CelebrationEngine.triggerCelebration(true);
      }
      
      playSound('unlock');
      
      animTitle.textContent = `${getShopName(pokemonId)} Unlocked! 🎉`;
      animTitle.classList.remove('hidden');
      
      const celebrationDelay = getAnimDuration(3000);
      setTimeout(() => {
        animOverlay.classList.add('hidden');
        onComplete();
      }, celebrationDelay);
      
    }, rattleDelay);
    
  }, introDelay);
}

function flyStar(index, slotElement, totalCount, duration) {
  return new Promise((resolve) => {
    const sourceRect = animStarSourceContainer.getBoundingClientRect();
    const sourceX = sourceRect.left + sourceRect.width / 2;
    const sourceY = sourceRect.top + sourceRect.height / 2;
    
    const slotRect = slotElement.getBoundingClientRect();
    const targetX = slotRect.left + slotRect.width / 2;
    const targetY = slotRect.top + slotRect.height / 2;
    
    const star = document.createElement('div');
    star.className = 'flying-star';
    star.innerHTML = '⭐';
    star.style.left = `${sourceX}px`;
    star.style.top = `${sourceY}px`;
    
    document.body.appendChild(star);
    
    star.offsetWidth; // Reflow
    
    star.style.transition = `all ${duration}ms cubic-bezier(0.175, 0.885, 0.32, 1.275)`;
    star.style.left = `${targetX}px`;
    star.style.top = `${targetY}px`;
    star.style.transform = 'translate(-50%, -50%) scale(1.4) rotate(360deg)';
    
    let resolved = false;
    const onEnd = () => {
      if (resolved) return;
      resolved = true;
      if (star.parentNode) star.remove();
      slotElement.classList.add('filled');
      playDing(index, totalCount);
      resolve();
    };
    
    star.addEventListener('transitionend', onEnd, { once: true });
    setTimeout(onEnd, duration + 40);
  });
}
