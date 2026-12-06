// Firebase Web SDK integration (PWA browser compatible modules)
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js';
import { 
  getAuth, 
  signInWithEmailAndPassword, 
  signOut, 
  onAuthStateChanged,
  connectAuthEmulator,
  sendPasswordResetEmail,
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
  deleteUser
} from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js';
import { 
  getFirestore, 
  collection, 
  doc, 
  setDoc, 
  getDoc, 
  getDocFromServer,
  onSnapshot,
  query,
  connectFirestoreEmulator,
  deleteField,
  updateDoc,
  deleteDoc,
  runTransaction
} from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js';
import { buildHolidayToggle } from './holidays.js';

// --- PLACEHOLDER CONFIGURATION ---
// You will replace this object with your actual configuration keys from the Firebase Console.
const firebaseConfigProd = {
  apiKey: "AIzaSyA7qf6YhCUvUMjX9MgtZoTwpYCo-xKuFME",
  authDomain: "pokemon-chart-3154f.firebaseapp.com",
  projectId: "pokemon-chart-3154f",
  storageBucket: "pokemon-chart-3154f.firebasestorage.app",
  messagingSenderId: "942560435967",
  appId: "1:942560435967:web:c846c17e717c90b6b536ca"
};

// TODO: Create a separate personal Firebase project for staging, 
// register a web app, and paste its config keys here.
const firebaseConfigStaging = {
  apiKey: "AIzaSyDPEaSo8nZuVMcQ6dSGqbP8eqA6ZSo7fH4",
  authDomain: "kepler-pokemon-chart-staging.firebaseapp.com",
  projectId: "kepler-pokemon-chart-staging",
  storageBucket: "kepler-pokemon-chart-staging.firebasestorage.app",
  messagingSenderId: "737806184726",
  appId: "1:737806184726:web:6509a0284af6323e8e2037"
};

const params = new URLSearchParams(window.location.search);
const isLocal = window.location.hostname === 'localhost' || 
                window.location.hostname === '127.0.0.1' || 
                window.location.hostname === '0.0.0.0' || 
                window.location.hostname.endsWith('.googlers.com') || 
                window.location.hostname.endsWith('.corp.google.com') ||
                window.location.port === '8085';

export const useStaging = params.get('useStaging') === 'true' || window.location.hostname.includes('staging');
export const useProd = params.get('useProd') === 'true' || (!isLocal && !useStaging);
export const useEmulator = isLocal && !useProd && !useStaging;

let finalConfig;
if (useProd) {
  finalConfig = { ...firebaseConfigProd };
} else if (useStaging) {
  finalConfig = { ...firebaseConfigStaging };
} else {
  // Emulator Mode
  finalConfig = { ...firebaseConfigStaging }; // Use staging template for emulator
  finalConfig.projectId = "demo-pokemon-chart";
}

// Initialize Firebase
const app = initializeApp(finalConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

if (useEmulator) {
  console.log("🔌 Connecting to local Firebase Emulators (demo-pokemon-chart)...");
  connectAuthEmulator(auth, "http://127.0.0.1:9099");
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
}

let currentFamilyUid = null;
let profileUnsubscribe = null;
let stateUnsubscribe = null;

// Authenticate Parent Shared Account
export function loginFamily(email, password) {
  return signInWithEmailAndPassword(auth, email, password);
}

// Email a Firebase password-reset link for the family account. Uses Firebase's
// hosted action page, so no custom domain setup is needed. In emulator mode the
// link is printed to the emulator log / UI instead of being emailed.
export function sendFamilyPasswordReset(email) {
  return sendPasswordResetEmail(auth, email);
}

// The signed-in family account's email, or null.
export function getFamilyEmail() {
  return auth.currentUser ? auth.currentUser.email : null;
}

// Change the family password in place: re-authenticate with the current
// password, then update. Firebase revokes the refresh tokens of every other
// device, so tablets will ask for the new password.
export async function changeFamilyPassword(currentPassword, newPassword) {
  const user = auth.currentUser;
  if (!user || !user.email) {
    const err = new Error('Not signed in');
    err.code = 'auth/no-current-user';
    throw err;
  }
  const credential = EmailAuthProvider.credential(user.email, currentPassword);
  await reauthenticateWithCredential(user, credential);
  await updatePassword(user, newPassword);
}

// Re-authenticate with the family sign-in password without changing it. Used by
// "Forgot PIN?" (prd_parent_pin_and_family_signin.md §7): proving the family
// password lets a parent set a new Parent PIN.
export async function reauthenticateFamily(password) {
  const user = auth.currentUser;
  if (!user || !user.email) {
    const err = new Error('Not signed in');
    err.code = 'auth/no-current-user';
    throw err;
  }
  const credential = EmailAuthProvider.credential(user.email, password);
  await reauthenticateWithCredential(user, credential);
}

// Delete the family account and all its data (prd_parent_pin_and_family_signin.md
// §8). Re-authenticate (Firebase requires a recent sign-in), then delete the
// family doc, then the sign-in account. The doc goes first: once the account is
// gone, the security rules no longer let anyone delete the doc. Deleting a
// missing doc succeeds, so a retry after a failed deleteUser finishes the job.
// Errors carry err.stage: 'reauth' (nothing changed), 'data' (nothing deleted)
// or 'account' (the data is gone, the sign-in account is not).
export async function deleteFamilyAccount(password) {
  const user = auth.currentUser;
  if (!user || !user.email) {
    const err = new Error('Not signed in');
    err.code = 'auth/no-current-user';
    err.stage = 'reauth';
    throw err;
  }
  const tag = (stage) => (err) => { err.stage = stage; throw err; };
  const credential = EmailAuthProvider.credential(user.email, password);
  await reauthenticateWithCredential(user, credential).catch(tag('reauth'));
  await deleteDoc(doc(db, 'users', user.uid)).catch(tag('data'));
  if (profileUnsubscribe) profileUnsubscribe();
  if (stateUnsubscribe) stateUnsubscribe();
  profileUnsubscribe = null;
  stateUnsubscribe = null;
  await deleteUser(user).catch(tag('account'));
  currentFamilyUid = null;
}

// Log out family session
export function logoutFamily() {
  if (profileUnsubscribe) profileUnsubscribe();
  if (stateUnsubscribe) stateUnsubscribe();
  currentFamilyUid = null;
  return signOut(auth);
}

// Subscribe to Auth State Changes
export function subscribeToAuth(callback) {
  return onAuthStateChanged(auth, (user) => {
    if (user) {
      currentFamilyUid = user.uid;
      callback(user);
    } else {
      currentFamilyUid = null;
      callback(null);
    }
  });
}

// Get all child profiles (realtime listener)
export function subscribeToProfiles(callback, errorCallback) {
  if (!currentFamilyUid) return null;
  
  const userDocRef = doc(db, 'users', currentFamilyUid);
  
  if (profileUnsubscribe) profileUnsubscribe();
  
  profileUnsubscribe = onSnapshot(userDocRef, (docSnap) => {
    const profiles = [];
    // Family-wide fields that live on the doc itself, not in any child's state.
    // adminPassword is the Parent PIN's source of truth
    // (docs/prd_parent_pin_and_family_signin.md).
    const familyMeta = { adminPassword: null, holiday: null };
    if (docSnap.exists()) {
      const data = docSnap.data();
      if (typeof data.adminPassword === 'string' && data.adminPassword) {
        familyMeta.adminPassword = data.adminPassword;
      }
      // Holiday Mode (docs/prd_holiday_mode.md): family-wide, not per child.
      if (data.holiday && typeof data.holiday === 'object') familyMeta.holiday = data.holiday;
      if (data.profiles) {
        Object.keys(data.profiles).forEach((profileId) => {
          profiles.push({
            id: profileId,
            ...data.profiles[profileId]
          });
        });
      }
    }
    callback(profiles, familyMeta);
  }, (error) => {
    console.error("Error fetching profiles:", error);
    if (errorCallback) errorCallback(error);
  });
  
  return profileUnsubscribe;
}

// Create a new child profile with default state template
export async function createChildProfile(name, defaultStateTemplate, avatarId = '25') {
  if (!currentFamilyUid) throw new Error("Not authenticated");
  
  // Format profile ID from name
  const profileId = name.toLowerCase().replace(/[^a-z0-9]/g, '_') + '_' + Date.now().toString().slice(-4);
  
  const userDocRef = doc(db, 'users', currentFamilyUid);
  
  const initialProfileState = {
    ...defaultStateTemplate,
    activeDay: defaultStateTemplate.activeDay !== undefined ? defaultStateTemplate.activeDay : new Date().getDay(),
    starVault: defaultStateTemplate.starVault || { earnedDates: [], totalTraded: 0 },
    collectedBadges: defaultStateTemplate.collectedBadges || [],
    grid: defaultStateTemplate.grid || {}
  };
  
  const profileData = {
    name: name,
    avatarId: avatarId,
    partnerFamily: initialProfileState.partnerFamily || '25',
    state: initialProfileState,
    updatedAt: new Date().toISOString()
  };
  
  const updateData = {
    profiles: {
      [profileId]: profileData
    },
    updatedAt: new Date().toISOString()
  };
  
  const writePromise = setDoc(userDocRef, updateData, { merge: true });
  writePromise.catch((err) => {
    console.error("Cloud profile creation sync error:", err);
  });
  
  // Wait up to 1500ms for server ACK; if network or emulator is slow/offline,
  // resolve optimistically since local cache already has the profile
  await Promise.race([
    writePromise,
    new Promise((resolve) => setTimeout(resolve, 1500))
  ]);
  
  return profileId;
}

// Delete child profile
export async function deleteChildProfile(profileId) {
  if (!currentFamilyUid) throw new Error("Not authenticated");
  
  const userDocRef = doc(db, 'users', currentFamilyUid);
  
  const updateData = {
    profiles: {
      [profileId]: deleteField()
    },
    updatedAt: new Date().toISOString()
  };
  
  const writePromise = setDoc(userDocRef, updateData, { merge: true });
  writePromise.catch((err) => {
    console.error("Cloud profile deletion sync error:", err);
  });
  
  await Promise.race([
    writePromise,
    new Promise((resolve) => setTimeout(resolve, 1500))
  ]);
}

// Subscribe to Active Profile State Sync (Firestore -> Local memory)
export function subscribeToProfileState(profileId, callback, errorCallback) {
  if (!currentFamilyUid) return null;
  
  const userDocRef = doc(db, 'users', currentFamilyUid);
  
  if (stateUnsubscribe) stateUnsubscribe();
  
  let lastStateStr = null;
  
  stateUnsubscribe = onSnapshot(userDocRef, (docSnap) => {
    if (docSnap.exists()) {
      const data = docSnap.data();
      const profile = data.profiles ? data.profiles[profileId] : null;
      if (profile && profile.state) {
        const stateStr = JSON.stringify(profile.state);
        if (stateStr !== lastStateStr) {
          lastStateStr = stateStr;
          // updatedAt marks which cloud save this copy came from (see
          // fetchProfileFromServer and the wake-up check in app.js).
          callback(profile.state, profile.updatedAt || null);
        }
      }
    }
  }, (error) => {
    console.error("Error syncing profile state:", error);
    if (errorCallback) errorCallback(error);
  });
  
  return stateUnsubscribe;
}

// Save Local Memory State -> Firestore
export async function saveProfileStateToCloud(profileId, localState) {
  if (!currentFamilyUid) return;
  
  const userDocRef = doc(db, 'users', currentFamilyUid);
  const updatedAt = new Date().toISOString();
  
  await updateDoc(userDocRef, {
    [`profiles.${profileId}.state`]: localState,
    [`profiles.${profileId}.name`]: localState.childName || profileId.split('_')[0],
    [`profiles.${profileId}.partnerFamily`]: localState.partnerFamily || '25',
    [`profiles.${profileId}.updatedAt`]: updatedAt,
    updatedAt: updatedAt
  });
  // The caller records this as the cloud copy it now matches.
  return updatedAt;
}

// Revision-checked save (option B, owner 2026-11-25). Saves only if the cloud
// still holds the save this device last saw (profiles.<id>.updatedAt ===
// expectedUpdatedAt). Otherwise nothing is written and the newer cloud copy comes
// back for the caller to merge. Transactions need the server, so this rejects
// while offline; the caller keeps the save pending and retries.
// Returns { ok: true, updatedAt }, { ok: false, state, updatedAt }, or
// { ok: false, deleted: true } when the child no longer exists.
export async function saveProfileStateIfUnchanged(profileId, localState, expectedUpdatedAt) {
  if (!currentFamilyUid) return { ok: true, updatedAt: null };
  const userDocRef = doc(db, 'users', currentFamilyUid);
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(userDocRef);
    const profile = snap.exists() ? ((snap.data().profiles || {})[profileId] || null) : null;
    // Deleted on another device: never write it back (review N2).
    if (!profile) return { ok: false, deleted: true };
    const cloudUpdatedAt = profile.updatedAt || null;
    if (profile.state && cloudUpdatedAt !== (expectedUpdatedAt || null)) {
      return { ok: false, state: profile.state, updatedAt: cloudUpdatedAt };
    }
    const updatedAt = new Date().toISOString();
    tx.update(userDocRef, {
      [`profiles.${profileId}.state`]: localState,
      [`profiles.${profileId}.name`]: localState.childName || profileId.split('_')[0],
      [`profiles.${profileId}.partnerFamily`]: localState.partnerFamily || '25',
      [`profiles.${profileId}.updatedAt`]: updatedAt,
      updatedAt: updatedAt
    });
    return { ok: true, updatedAt };
  });
}

// One child's state straight from the server, never the local cache. Used after
// a device wakes up or reconnects, to find out whether another device saved
// while it was away. Returns { state, updatedAt }, or null if the child is gone.
export async function fetchProfileFromServer(profileId) {
  if (!currentFamilyUid) return null;
  const docSnap = await getDocFromServer(doc(db, 'users', currentFamilyUid));
  if (!docSnap.exists()) return null;
  const profile = (docSnap.data().profiles || {})[profileId];
  if (!profile || !profile.state) return null;
  return { state: profile.state, updatedAt: profile.updatedAt || null };
}

// The Parent PIN update: the doc-level field only. Per-child copies
// (profiles.*.state.adminPassword) stopped in §7 Phase 2 and were removed by
// the V20 migration in Phase 3. Pure, so tests can pin it.
export function buildFamilyPasscodeUpdate(newPassword) {
  return {
    adminPassword: newPassword,
    updatedAt: new Date().toISOString()
  };
}

// Save the family Parent PIN (doc-level users/{uid}.adminPassword).
export async function saveAdminPasswordToCloud(newPassword) {
  if (!currentFamilyUid) return;
  const userDocRef = doc(db, 'users', currentFamilyUid);
  await updateDoc(userDocRef, buildFamilyPasscodeUpdate(newPassword));
}

// Backfill the doc-level Parent PIN once (prd_parent_pin_and_family_signin.md
// §7, Phase 1). Write-if-absent inside a transaction, so a PIN changed at the
// same moment on another device is never overwritten. Resolves true only if
// this call wrote the field.
export async function ensureFamilyPasscodeInCloud(value) {
  if (!currentFamilyUid || typeof value !== 'string' || !value) return false;
  const userDocRef = doc(db, 'users', currentFamilyUid);
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(userDocRef);
    if (!snap.exists()) return false;
    const current = snap.data().adminPassword;
    if (typeof current === 'string' && current) return false;
    tx.update(userDocRef, { adminPassword: value, updatedAt: new Date().toISOString() });
    return true;
  });
}

// Holiday Mode switch (docs/prd_holiday_mode.md §4): doc-level
// users/{uid}.holiday, updated in a transaction so two devices flipping it at
// once can't drop each other's on/off window. Resolves the new value, or null
// when this device isn't signed in (the switch then only applies locally).
export async function saveFamilyHolidayToCloud(turnOn, today, pack = 'christmas') {
  if (!currentFamilyUid) return null;
  const userDocRef = doc(db, 'users', currentFamilyUid);
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(userDocRef);
    if (!snap.exists()) throw new Error('Family data not found');
    const next = buildHolidayToggle(snap.data().holiday, turnOn, today, pack);
    tx.update(userDocRef, { holiday: next, updatedAt: new Date().toISOString() });
    return next;
  });
}

// Export the entire family JSON blob (all profiles)
export async function exportFamilyData() {
  if (!currentFamilyUid) throw new Error("Not authenticated");
  const userDocRef = doc(db, 'users', currentFamilyUid);
  const docSnap = await getDoc(userDocRef);
  if (docSnap.exists()) {
    return docSnap.data();
  }
  return null;
}

// Overwrite/Restore the entire family JSON blob (all profiles)
export async function importFamilyData(data) {
  if (!currentFamilyUid) throw new Error("Not authenticated");
  const userDocRef = doc(db, 'users', currentFamilyUid);
  await setDoc(userDocRef, data);
}

// Save Custom Rewards to Firestore
export async function saveProfileRewardsToCloud(profileId, weeklyOptions, megaOptions) {
  if (!currentFamilyUid) return;
  const userDocRef = doc(db, 'users', currentFamilyUid);
  await updateDoc(userDocRef, {
    [`profiles.${profileId}.state.weeklyRewardOptions`]: weeklyOptions,
    [`profiles.${profileId}.state.megaRewardOptions`]: megaOptions,
    [`profiles.${profileId}.updatedAt`]: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });
}
