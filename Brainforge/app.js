'use strict';

/* ==================================================================
   Brainforge — a small offline flashcard app with spaced repetition.
   No frameworks, no build step, no accounts. Data lives in localStorage.
   ================================================================== */

const STORAGE_KEY = 'brainforge.v1';
const ACCOUNTS_KEY = 'brainforge.accounts.v1';
const CURRENT_USER_KEY = 'brainforge.currentUser';
const CLOUD_CFG = (window.BRAINFORGE_CLOUD && typeof window.BRAINFORGE_CLOUD === 'object') ? window.BRAINFORGE_CLOUD : {};
const CLOUD_CONFIG_OK = Boolean(CLOUD_CFG.supabaseUrl && CLOUD_CFG.supabaseAnonKey);
const CLOUD_LIB_OK = Boolean(window.supabase && typeof window.supabase.createClient === 'function');
const CLOUD_ENABLED = CLOUD_CONFIG_OK && CLOUD_LIB_OK;
const cloud = CLOUD_ENABLED ? window.supabase.createClient(CLOUD_CFG.supabaseUrl, CLOUD_CFG.supabaseAnonKey) : null;
const DAY = 86400000;
const MASTERED_INTERVAL = 21; // days until a card counts as "mastered"
const QUIZ_SIZE = 10;
const MATCH_PAIRS = 6;
const DEFAULT_SETTINGS = {
  newPerDay: 20,
  reviewsPerDay: 200,
  dailyGoal: 30,
  autoSpeak: false,
  reverse: false,
};

const PREMADE_DECK_NAME = 'Latin and Greek Roots';
const PREMADE_VERSION = 2;
const PREMADE_ROOTS = [
  ['caput, capitis', 'head'],
  ['digitus', 'finger'],
  ['jungo/junctum', 'connect'],
  ['figo-fixum', 'attach'],
  ['cum', 'together'],
  ['pono, positum', 'to place'],
  ['jacio, jactum', 'to throw'],
  ['ad', 'toward'],
  ['Prae', 'before'],
  ['pro', 'forward'],
  ['Nomen-nominis', 'Name'],
  ['Verbum', 'Word'],
  ['Logos', 'word, reason, study'],
  ['Video-Visum', 'To see'],
  ['skopeo', 'Observe'],
  ['Sonus', 'Sound'],
  ['Phone', 'Sound'],
  ['Kinesis', 'movement'],
  ['Thesis', 'Position'],
  ['Syn', 'together'],
  ['Phobos', 'Fear'],
  ['Tropos', 'Style'],
  ['Philia', 'Love'],
  ['Metron', 'Measure'],
  ['Tele', 'far, at a distance'],
  ['Graph', 'write, draw'],
  ['Photos', 'Light'],
];

const $ = (selector, root = document) => root.querySelector(selector);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

let state = {
  decks: [],
  stats: { reviews: {}, newCards: {}, grades: {} },
  settings: { ...DEFAULT_SETTINGS },
  activeDeckId: null,
  theme: 'dark',
};

let currentUser = null; // { id, email, name }
let cloudAccessToken = null;
let cloudRefreshToken = null;
let authMode = 'signup';
let searchTerm = '';
let activeTag = '';
let starredOnly = false;
let showStats = false;
let session = null;
let undoState = null;
let lastStudyMode = 'learn';
let lastSessionInfo = null;
let toastTimer = 0;
let matchTimer = 0;
let firstRun = false;
let needsSave = false;
let storageWarned = false;
let installPromptEvent = null;
let paletteItems = [];
let paletteIndex = 0;
let saveTimer = 0;
let showCommunity = false;
let communityDecks = [];
let communityLoaded = false;
let communityLoading = false;
let communityQuery = '';

/* ------------------------------------------------------------------
   Small helpers
   ------------------------------------------------------------------ */

function uid() {
  return Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
}

function normalizeUsername(name) {
  return String(name || '').trim().toLowerCase();
}

function displayUsername(name) {
  return String(name || '').trim();
}

function cloudErrorMessage(err) {
  if (!err) return 'Something went wrong.';
  const msg = String(err.message || err.error_description || err || '');
  if (/invalid login credentials/i.test(msg)) return 'Wrong email or password.';
  if (/already registered|already been registered|user already exists/i.test(msg)) return 'An account with that email already exists. Try signing in.';
  if (/password/i.test(msg) && /at least|short|weak/i.test(msg)) return 'Password must be at least 6 characters.';
  if (/valid email|invalid email/i.test(msg)) return 'Enter a valid email address.';
  if (/confirm/i.test(msg) && /email/i.test(msg)) return 'Please confirm your email, then sign in.';
  if (/network|fetch|failed to fetch|load failed/i.test(msg)) return 'Network error. Check your connection and try again.';
  return msg || 'Something went wrong.';
}

function accountsLoad() {
  try {
    const raw = localStorage.getItem(ACCOUNTS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (err) {
    return {};
  }
}

function accountsSave(accounts) {
  localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
}

function storageKeyFor(username) {
  return 'brainforge.user.' + encodeURIComponent(normalizeUsername(username));
}

async function hashPassword(password) {
  const text = String(password || '');
  try {
    if (window.crypto && window.crypto.subtle && window.TextEncoder) {
      const bytes = new TextEncoder().encode(text);
      const digest = await window.crypto.subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
    }
  } catch (err) {
    /* fall through */
  }
  // Fallback (local-only app): simple non-plain hash.
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return 'fnv1a:' + (h >>> 0).toString(16);
}

function setAuthError(message) {
  const node = $('#auth-error');
  if (node) node.textContent = message || '';
}

function showAuth(mode) {
  authMode = mode === 'signin' ? 'signin' : 'signup';
  const screen = $('#auth-screen');
  const app = $('#app');
  if (screen) screen.classList.remove('hidden');
  if (app) app.classList.add('hidden');
  $$('#auth-screen [data-auth-tab]').forEach((btn) => {
    const active = btn.dataset.authTab === authMode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  const submit = $('#auth-submit');
  const pass = $('#auth-password');
  const user = $('#auth-username');
  const userLabel = $('#auth-username-label');
  const lede = $('#auth-lede');
  const note = $('#auth-note');
  const note2 = $('#auth-note-setup');
  if (CLOUD_ENABLED) {
    if (userLabel) userLabel.textContent = 'Email';
    if (user) { user.type = 'email'; user.autocomplete = 'email'; user.placeholder = 'you@example.com'; user.maxLength = 120; user.disabled = false; }
    if (pass) { pass.minLength = 6; pass.disabled = false; }
    if (submit) submit.disabled = false;
    if (lede) lede.textContent = 'Create an account to save your decks and progress online, on any device.';
    if (note) note.textContent = 'Your account and cards are saved securely online. Use Export for a backup.';
    if (note2) note2.classList.add('hidden');
  } else {
    // Cloud is configured but the Supabase library didn't load (blocked/offline/stale cache).
    // Keep the form usable: we can still attempt a direct REST sign-in.
    if (userLabel) userLabel.textContent = 'Email';
    if (user) { user.type = 'email'; user.autocomplete = 'email'; user.placeholder = 'you@example.com'; user.maxLength = 120; user.disabled = false; }
    if (pass) { pass.minLength = 6; pass.disabled = false; }
    if (submit) submit.disabled = false;
    if (CLOUD_CONFIG_OK && !CLOUD_LIB_OK) {
      if (lede) lede.textContent = 'Sign in to your account.';
      if (note) note.textContent = 'A connection component didn\'t load. You can still try to sign in — if it fails, refresh the page (Ctrl+F5) or disable ad/script blockers for this site.';
      if (note2) note2.classList.add('hidden');
    } else {
      // No cloud configured: don't fall back to device-local accounts.
      if (user) user.disabled = true;
      if (pass) pass.disabled = true;
      if (submit) submit.disabled = true;
      if (lede) lede.textContent = 'Online accounts aren\'t connected yet.';
      if (note) note.textContent = 'This site needs a free Supabase project to store accounts and cards online. The owner can connect it in a couple of minutes (see README -> Cloud accounts (online)).';
      if (note2) note2.classList.remove('hidden');
    }
  }
  if (submit) submit.textContent = authMode === 'signup' ? 'Create account' : 'Sign in';
  if (pass) pass.autocomplete = authMode === 'signup' ? 'new-password' : 'current-password';
  if ((CLOUD_ENABLED || CLOUD_CONFIG_OK) && user && !user.value) user.focus({ preventScroll: true });
  setAuthError('');
}
function hideAuth() {
  const screen = $('#auth-screen');
  const app = $('#app');
  if (screen) screen.classList.add('hidden');
  if (app) app.classList.remove('hidden');
  setAuthError('');
}

function setCurrentUser(user) {
  if (!user) {
    currentUser = null;
    return;
  }
  if (typeof user === 'string') {
    const name = displayUsername(user);
    currentUser = { id: normalizeUsername(name), email: '', name, local: true };
  } else {
    currentUser = {
      id: user.id || '',
      email: user.email || '',
      name: user.name || displayUsername((user.email || '').split('@')[0] || 'Account'),
      local: false,
    };
  }
  try { localStorage.setItem(CURRENT_USER_KEY, currentUser.id || currentUser.name); } catch (err) { /* ignore */ }
  const label = $('#account-name');
  if (label) label.textContent = currentUser.name || currentUser.email || 'Account';
}

function clearCurrentUser() {
  currentUser = null;
  try { localStorage.removeItem(CURRENT_USER_KEY); } catch (err) { /* ignore */ }
}

function getStoredCurrentUser() {
  try {
    return normalizeUsername(localStorage.getItem(CURRENT_USER_KEY) || '');
  } catch (err) {
    return '';
  }
}

async function handleAuthSubmit(event) {
  event.preventDefault();
  const submit = $('#auth-submit');
  if (submit) submit.disabled = true;
  try {
    if (CLOUD_ENABLED) {
      await handleAuthSubmitCloud();
    } else if (CLOUD_CONFIG_OK && !CLOUD_LIB_OK) {
      await handleAuthSubmitCloudRest();
    } else {
      await handleAuthSubmitLocal();
    }
  } catch (err) {
    console.warn('Auth submit failed.', err);
    setAuthError(cloudErrorMessage(err));
  } finally {
    if (submit) submit.disabled = false;
  }
}


function supabaseHeaders(accessToken) {
  const headers = {
    'apikey': CLOUD_CFG.supabaseAnonKey,
    'Content-Type': 'application/json'
  };
  if (accessToken) headers['Authorization'] = 'Bearer ' + accessToken;
  return headers;
}

async function supabaseRestJson(path, options) {
  options = options || {};
  const res = await fetch(String(CLOUD_CFG.supabaseUrl).replace(/\/$/, '') + path, {
    method: options.method || 'GET',
    headers: Object.assign(supabaseHeaders(options.accessToken), options.headers || {}),
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
  if (!res.ok) {
    const msg = (data && (data.msg || data.error_description || data.message || data.error)) || ('Request failed (' + res.status + ')');
    const err = new Error(msg);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

async function handleAuthSubmitCloudRest() {
  const email = String((document.getElementById('auth-username')||{}).value || '').trim();
  const password = String((document.getElementById('auth-password')||{}).value || '');
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    setAuthError('Enter a valid email address.');
    return;
  }
  if (password.length < 6) {
    setAuthError('Password must be at least 6 characters.');
    return;
  }

  try {
    if (authMode === 'signup') {
      const data = await supabaseRestJson('/auth/v1/signup', {
        method: 'POST',
        body: { email: email, password: password }
      });
      const user = data && (data.user || (data.id ? data : null));
      const session = data && data.access_token ? data : (data && data.session);
      if (!user) { setAuthError('Could not create the account.'); return; }
      if (!session || !session.access_token) {
        setAuthError('');
        toast('Account created. Check your email to confirm, then sign in.');
        showAuth('signin');
        return;
      }
      // Signed up and got a session (email confirm disabled)
      completeCloudRestSignIn(session, email);
      return;
    }

    const data = await supabaseRestJson('/auth/v1/token?grant_type=password', {
      method: 'POST',
      body: { email: email, password: password }
    });
    if (!data || !data.access_token || !data.user) {
      setAuthError('Could not sign in.');
      return;
    }
    await completeCloudRestSignIn(data, email);
  } catch (err) {
    console.warn('REST auth failed.', err);
    setAuthError(cloudErrorMessage(err));
  }
}

async function completeCloudRestSignIn(sessionData, emailFallback) {
  const user = sessionData.user || {};
  const accessToken = sessionData.access_token;
  const refreshToken = sessionData.refresh_token || '';
  const expiresAt = sessionData.expires_at ? sessionData.expires_at * 1000 : (Date.now() + ((sessionData.expires_in || 3600) * 1000));
  const sessionObj = {
    access_token: accessToken,
    refresh_token: refreshToken,
    expires_at: Math.floor(expiresAt / 1000),
    expires_in: sessionData.expires_in || 3600,
    token_type: sessionData.token_type || 'bearer',
    user: user
  };
  try {
    localStorage.setItem('brainforge.cloud.session', JSON.stringify(sessionObj));
  } catch (e) { /* ignore */ }

  cloudAccessToken = accessToken;
  cloudRefreshToken = refreshToken;
  setCurrentUser({ id: user.id, email: user.email || emailFallback, name: displayUsername(((user.email || emailFallback || '').split('@')[0])) });
  try {
    await Promise.race([load(), new Promise((resolve) => setTimeout(resolve, 7000))]);
  } catch (e) { console.warn('Load after sign-in failed.', e); }
  applyTheme();
  render();
  hideAuth();
  if (firstRun || needsSave) save();
  toast(authMode === 'signup' ? 'Account created' : 'Welcome back');
}

async function cloudRestLoadState(userId, accessToken) {
  const url = '/rest/v1/brainforge_state?select=data&user_id=eq.' + encodeURIComponent(userId) + '&limit=1';
  const data = await supabaseRestJson(url, { method: 'GET', accessToken: accessToken });
  if (Array.isArray(data) && data[0] && data[0].data && typeof data[0].data === 'object') return data[0].data;
  return null;
}

async function cloudRestSaveState(userId, accessToken, stateObj) {
  // upsert via PostgREST
  const url = '/rest/v1/brainforge_state?on_conflict=user_id';
  const res = await fetch(String(CLOUD_CFG.supabaseUrl).replace(/\/$/, '') + url, {
    method: 'POST',
    headers: Object.assign(supabaseHeaders(accessToken), { 'Prefer': 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify({ user_id: userId, data: stateObj, updated_at: new Date().toISOString() })
  });
  if (!res.ok) {
    const text = await res.text();
    let data = null; try { data = JSON.parse(text); } catch (e) { data = text; }
    const msg = (data && (data.message || data.error_description || data.msg)) || ('Save failed (' + res.status + ')');
    throw new Error(msg);
  }
}async function handleAuthSubmitCloud() {
  const email = String($('#auth-username').value || '').trim();
  const password = String($('#auth-password').value || '');
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    setAuthError('Enter a valid email address.');
    return;
  }
  if (password.length < 6) {
    setAuthError('Password must be at least 6 characters.');
    return;
  }

  if (authMode === 'signup') {
    const { data, error } = await cloud.auth.signUp({ email, password });
    if (error) { setAuthError(cloudErrorMessage(error)); return; }
    const user = data && data.user;
    const session = data && data.session;
    if (!user) { setAuthError('Could not create the account.'); return; }
    // If email confirmation is enabled, there may be no session yet.
    if (!session) {
      setAuthError('');
      toast('Account created. Check your email to confirm, then sign in.');
      showAuth('signin');
      return;
    }
    setCurrentUser({ id: user.id, email: user.email, name: displayUsername(email.split('@')[0]) });
    try { await Promise.race([load(), new Promise((resolve) => setTimeout(resolve, 7000))]); } catch (e) { console.warn('Load after sign-in failed.', e); }
    applyTheme();
    render();
    hideAuth();
    if (firstRun || needsSave) save();
    toast('Account created');
    return;
  }

  const { data, error } = await cloud.auth.signInWithPassword({ email, password });
  if (error) { setAuthError(cloudErrorMessage(error)); return; }
  const user = data && data.user;
  if (!user) { setAuthError('Could not sign in.'); return; }
  setCurrentUser({ id: user.id, email: user.email, name: displayUsername((user.email || email).split('@')[0]) });
  try { await Promise.race([load(), new Promise((resolve) => setTimeout(resolve, 7000))]); } catch (e) { console.warn('Load after sign-in failed.', e); }
  applyTheme();
  render();
  hideAuth();
  if (firstRun || needsSave) save();
  toast('Welcome back');
}

async function handleAuthSubmitLocal() {
  const usernameRaw = $('#auth-username').value;
  const password = $('#auth-password').value;
  const username = displayUsername(usernameRaw);
  const key = normalizeUsername(usernameRaw);

  if (key.length < 2) {
    setAuthError('Pick a username with at least 2 characters.');
    return;
  }
  if (!/^[a-z0-9._-]+$/i.test(username)) {
    setAuthError('Use letters, numbers, dots, underscores, or dashes.');
    return;
  }
  if (String(password).length < 4) {
    setAuthError('Password must be at least 4 characters.');
    return;
  }

  const accounts = accountsLoad();
  const passHash = await hashPassword(password);

  if (authMode === 'signup') {
    if (accounts[key]) {
      setAuthError('That username is taken. Try signing in.');
      return;
    }
    accounts[key] = { username, passHash, createdAt: Date.now() };
    try {
      accountsSave(accounts);
    } catch (err) {
      setAuthError('Could not save the account on this device.');
      return;
    }
    setCurrentUser(username);
    migrateLegacyIntoCurrentUser();
    await load();
    applyTheme();
    render();
    hideAuth();
    if (firstRun || needsSave) save();
    toast('Account created');
    return;
  }

  const record = accounts[key];
  if (!record || record.passHash !== passHash) {
    setAuthError('Wrong username or password.');
    return;
  }
  setCurrentUser(record.username || username);
  migrateLegacyIntoCurrentUser();
  await load();
  applyTheme();
  render();
  hideAuth();
  if (firstRun || needsSave) save();
  toast('Welcome back');
}

async function signOut() {
  if (session) closeStudy();
  if (currentUser) await saveNow();
  if (CLOUD_ENABLED && cloud) {
    try { await cloud.auth.signOut(); } catch (err) { /* ignore */ }
  }
  cloudAccessToken = null;
  cloudRefreshToken = null;
  try { localStorage.removeItem('brainforge.cloud.session'); } catch (e) { /* ignore */ }
  clearCurrentUser();
  freshState();
  applyTheme();
  render();
  showAuth('signin');
}

function todayKey(date) {
  const d = date || new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}

function startOfDay(value) {
  const d = value ? new Date(value) : new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function clampInt(value, min, max, fallback) {
  const number = parseInt(value, 10);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

function normalizeTags(input) {
  const list = Array.isArray(input) ? input : String(input || '').split(',');
  const seen = new Set();
  const tags = [];
  list.forEach((raw) => {
    const tag = String(raw).trim().replace(/^#/, '').replace(/\s+/g, ' ').slice(0, 24);
    if (!tag) return;
    const key = tag.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    tags.push(tag);
  });
  return tags.slice(0, 8);
}

function cardTags(card) {
  return Array.isArray(card.tags) ? card.tags : [];
}

function isStarred(card) {
  return Boolean(card && card.starred);
}

function deckTags(deck) {
  const seen = new Map();
  deck.cards.forEach((card) => {
    cardTags(card).forEach((tag) => {
      const key = tag.toLowerCase();
      if (!seen.has(key)) seen.set(key, tag);
    });
  });
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
}

function cardMatchesTag(card, tag) {
  if (!tag) return true;
  const key = tag.toLowerCase();
  return cardTags(card).some((item) => item.toLowerCase() === key);
}

function filteredCards(deck) {
  const term = searchTerm.trim().toLowerCase();
  return deck.cards.filter((card) => {
    if (starredOnly && !isStarred(card)) return false;
    if (!cardMatchesTag(card, activeTag)) return false;
    if (!term) return true;
    return (
      card.front.toLowerCase().includes(term) ||
      card.back.toLowerCase().includes(term) ||
      cardTags(card).some((tag) => tag.toLowerCase().includes(term))
    );
  });
}

function studyBase(deck) {
  return deck.cards.filter((card) => {
    if (starredOnly && !isStarred(card)) return false;
    return cardMatchesTag(card, activeTag);
  });
}

function dayCountsToday() {
  return state.stats.reviews[todayKey()] || 0;
}

function newCountToday() {
  return state.stats.newCards[todayKey()] || 0;
}

function dayGrades(date) {
  const key = typeof date === 'string' ? date : todayKey(date);
  if (!state.stats.grades[key]) state.stats.grades[key] = { again: 0, hard: 0, good: 0, easy: 0 };
  return state.stats.grades[key];
}

function lastNDays(count) {
  const keys = [];
  const base = new Date();
  base.setHours(0, 0, 0, 0);
  for (let i = count - 1; i >= 0; i -= 1) {
    const d = new Date(base);
    d.setDate(base.getDate() - i);
    keys.push(todayKey(d));
  }
  return keys;
}

function isDue(card) {
  return !card.due || card.due <= Date.now();
}

function shuffle(items) {
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function promptFor(card, reverse) {
  return reverse ? card.back : card.front;
}

function answerFor(card, reverse) {
  return reverse ? card.front : card.back;
}

function formatTime(totalSeconds) {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return mins + ':' + String(secs).padStart(2, '0');
}

function speakText(text) {
  const value = String(text || '').replace(/\s+/g, ' ').trim();
  if (!value) return;
  if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
    toast('Read aloud is not available in this browser.');
    return;
  }
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(value);
    utterance.rate = 0.95;
    utterance.pitch = 1;
    window.speechSynthesis.speak(utterance);
  } catch (err) {
    console.warn('Speech failed.', err);
  }
}

function getDeck(id) {
  return state.decks.find((deck) => deck.id === id) || null;
}

function getCard(deckId, cardId) {
  const deck = getDeck(deckId);
  if (!deck) return null;
  return deck.cards.find((card) => card.id === cardId) || null;
}

function makeDeck(name) {
  return { id: uid(), name: name, createdAt: Date.now(), cards: [], matchBest: 0 };
}

function makeCard(front, back) {
  return {
    id: uid(),
    front: front,
    back: back,
    tags: [],
    starred: false,
    ease: 2.5,
    interval: 0,
    due: 0,
    reps: 0,
    lapses: 0,
    createdAt: Date.now(),
  };
}

function openPremadeDeck() {
  let deck = state.decks.find((item) => item.name === PREMADE_DECK_NAME);
  if (!deck) {
    deck = makeDeck(PREMADE_DECK_NAME);
    deck.cards = PREMADE_ROOTS.map(([front, back]) => makeCard(front, back));
    state.decks.push(deck);
  }
  state.activeDeckId = deck.id;
  showStats = false;
  showCommunity = false;
  activeTag = '';
  starredOnly = false;
  searchTerm = '';
  $('#search').value = '';
  save();
  render();
  closeSidebar();
  toast('Roots deck ready');
}

function ensurePremadeDeck() {
  const hasPremade = state.decks.some((deck) => deck.name === PREMADE_DECK_NAME);
  if (hasPremade) {
    if (state.premadeSeeded) return false;
    state.premadeSeeded = true;
    return true;
  }
  if (state.premadeSeeded) return false; // the user removed or renamed it on purpose

  // Adopt a deck that already holds these roots (e.g. an imported "Roots")
  // so existing progress is kept instead of adding a duplicate deck.
  const fronts = new Set(PREMADE_ROOTS.map(([front]) => front.toLowerCase().trim()));
  let bestDeck = null;
  let bestHits = 0;
  state.decks.forEach((deck) => {
    const hits = deck.cards.filter((card) => fronts.has(String(card.front).toLowerCase().trim())).length;
    if (hits > bestHits) {
      bestHits = hits;
      bestDeck = deck;
    }
  });

  if (bestDeck && bestHits >= 10) {
    bestDeck.name = PREMADE_DECK_NAME;
    state.premadeSeeded = true;
    return true;
  }

  const deck = makeDeck(PREMADE_DECK_NAME);
  deck.cards = PREMADE_ROOTS.map(([front, back]) => makeCard(front, back));
  state.decks.push(deck);
  state.premadeSeeded = true;
  return true;
}

function applyPremadeFixes() {
  if (state.premadeVersion === PREMADE_VERSION) return false;
  const deck = state.decks.find((item) => item.name === PREMADE_DECK_NAME);
  if (deck) {
    const definitions = new Map(PREMADE_ROOTS.map(([front, back]) => [front.toLowerCase().trim(), back]));
    deck.cards.forEach((card) => {
      const definition = definitions.get(String(card.front).toLowerCase().trim());
      if (definition && card.back !== definition) card.back = definition;
    });
  }
  state.premadeVersion = PREMADE_VERSION;
  return true;
}

function totalDue() {
  return state.decks.reduce((sum, deck) => sum + deck.cards.filter(isDue).length, 0);
}

function streakDays() {
  const reviews = state.stats.reviews;
  const cursor = new Date();
  if (!reviews[todayKey(cursor)]) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (reviews[todayKey(cursor)]) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

function emptyState(title, text) {
  const wrap = el('div', 'empty-state');
  wrap.append(el('h3', null, title), el('p', null, text));
  return wrap;
}

/* ------------------------------------------------------------------
   Storage
   ------------------------------------------------------------------ */

function freshState() {
  state = {
    decks: [],
    stats: { reviews: {}, newCards: {}, grades: {} },
    settings: { ...DEFAULT_SETTINGS },
    activeDeckId: null,
    theme: 'dark',
  };
  searchTerm = '';
  activeTag = '';
  starredOnly = false;
  showStats = false;
  session = null;
  undoState = null;
  lastStudyMode = 'learn';
  lastSessionInfo = null;
  firstRun = false;
  needsSave = false;
}

function loadLegacyState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (err) {
    return null;
  }
}

function migrateLegacyIntoCurrentUser() {
  if (!currentUser) return false;
  const key = storageKeyFor(currentUser.id || currentUser.name || '');
  try {
    if (localStorage.getItem(key)) return false;
  } catch (err) {
    return false;
  }
  const legacy = loadLegacyState();
  if (!legacy) return false;
  try {
    localStorage.setItem(key, JSON.stringify(legacy));
    localStorage.removeItem(STORAGE_KEY);
    return true;
  } catch (err) {
    return false;
  }
}

function normalizeLoadedState(source) {
  state.decks = Array.isArray(source.decks) ? source.decks : [];
  state.stats = source.stats && typeof source.stats === 'object' ? source.stats : { reviews: {} };
  state.settings = source.settings && typeof source.settings === 'object' ? source.settings : {};
  state.activeDeckId = typeof source.activeDeckId === 'string' ? source.activeDeckId : null;
  state.theme = source.theme === 'light' ? 'light' : 'dark';
  state.premadeSeeded = source.premadeSeeded === true;
  state.premadeVersion = typeof source.premadeVersion === 'number' ? source.premadeVersion : 0;

  state.decks = Array.isArray(state.decks) ? state.decks : [];
  state.stats = state.stats && typeof state.stats === 'object' ? state.stats : { reviews: {} };
  state.stats.reviews = state.stats.reviews && typeof state.stats.reviews === 'object' ? state.stats.reviews : {};
  state.stats.newCards = state.stats.newCards && typeof state.stats.newCards === 'object' ? state.stats.newCards : {};
  state.stats.grades = state.stats.grades && typeof state.stats.grades === 'object' ? state.stats.grades : {};
  state.settings = {
    newPerDay: clampInt(state.settings && state.settings.newPerDay, 0, 9999, DEFAULT_SETTINGS.newPerDay),
    reviewsPerDay: clampInt(
      state.settings && state.settings.reviewsPerDay,
      0,
      9999,
      DEFAULT_SETTINGS.reviewsPerDay
    ),
    dailyGoal: clampInt(state.settings && state.settings.dailyGoal, 0, 9999, DEFAULT_SETTINGS.dailyGoal),
    autoSpeak: Boolean(state.settings && state.settings.autoSpeak),
    reverse: Boolean(state.settings && state.settings.reverse),
  };

  state.decks.forEach((deck) => {
    deck.cards = Array.isArray(deck.cards) ? deck.cards : [];
    deck.matchBest = Number.isFinite(deck.matchBest) ? Math.max(0, Math.round(deck.matchBest)) : 0;
    deck.cards.forEach((card) => {
      if (typeof card.front !== 'string') card.front = '';
      if (typeof card.back !== 'string') card.back = '';
      if (typeof card.ease !== 'number') card.ease = 2.5;
      if (typeof card.interval !== 'number') card.interval = 0;
      if (typeof card.due !== 'number') card.due = 0;
      if (typeof card.reps !== 'number') card.reps = 0;
      if (typeof card.lapses !== 'number') card.lapses = 0;
      card.starred = card.starred === true;
      card.tags = normalizeTags(card.tags);
    });
  });

  if (firstRun) {
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
      state.theme = 'light';
    }
    const demo = makeDeck('Welcome to Brainforge');
    demo.cards = [
      makeCard(
        'What is spaced repetition?',
        'Reviewing material at increasing intervals — right before you would forget it.'
      ),
      makeCard(
        'Why does active recall beat re-reading?',
        'Retrieving an answer from memory strengthens it far more than passively reading it again.'
      ),
      makeCard(
        'What do the four grading buttons mean?',
        'Again = I forgot. Hard = I struggled. Good = I recalled it. Easy = instant. Answer honestly and the schedule adapts.'
      ),
      makeCard(
        'Keyboard shortcuts',
        'Space or Enter flips the card. Then 1 = Again, 2 = Hard, 3 = Good, 4 = Easy. Esc exits the study session.'
      ),
    ];
    state.decks.push(demo);
  }

  const seeded = ensurePremadeDeck();
  const patched = applyPremadeFixes();
  if (seeded || patched) needsSave = true;

  if (!state.activeDeckId || !getDeck(state.activeDeckId)) {
    state.activeDeckId = state.decks.length ? state.decks[0].id : null;
  }
}

async function load() {
  if (!currentUser) {
    freshState();
    return;
  }

  let parsed = null;
  const canCloud = (CLOUD_ENABLED && cloud && currentUser.id && !currentUser.local) || (CLOUD_CONFIG_OK && cloudAccessToken && currentUser.id && !currentUser.local);
  if (canCloud) {
    try {
      let dataRow = null;
      if (CLOUD_ENABLED && cloud) {
        const { data, error } = await cloud
          .from('brainforge_state')
          .select('data')
          .eq('user_id', currentUser.id)
          .maybeSingle();
        if (error) throw error;
        dataRow = data;
      } else {
        const restData = await cloudRestLoadState(currentUser.id, cloudAccessToken);
        dataRow = restData ? { data: restData } : null;
      }
      if (dataRow && dataRow.data && typeof dataRow.data === 'object') {
        parsed = dataRow.data;
      } else {
        // First cloud login: migrate this device's local data if it exists.
        const legacy = loadLegacyState();
        const local = (() => { try { const r = localStorage.getItem(storageKeyFor(currentUser.email || currentUser.name || '')); return r ? JSON.parse(r) : null; } catch (e) { return null; } })();
        parsed = (legacy && typeof legacy === 'object') ? legacy : ((local && typeof local === 'object') ? local : null);
        if (!parsed) firstRun = true;
      }
    } catch (err) {
      console.warn('Cloud load failed; falling back to local cache.', err);
      try {
        const raw = localStorage.getItem('brainforge.cloudcache.' + encodeURIComponent(currentUser.id));
        if (raw) parsed = JSON.parse(raw);
      } catch (e) { /* ignore */ }
      if (!parsed) firstRun = true;
      toast('Could not reach the cloud. Showing local cache.');
    }
  } else {
    let raw = null;
    try {
      raw = localStorage.getItem(storageKeyFor(currentUser.id || currentUser.name || ''));
    } catch (err) {
      console.warn('Storage is unavailable; progress will not be saved.', err);
    }
    if (raw) {
      try { parsed = JSON.parse(raw); } catch (err) { console.warn('Saved progress could not be read; starting fresh.', err); }
    } else {
      firstRun = true;
    }
  }

  const source = parsed && typeof parsed === 'object' ? parsed : {};
  if (!parsed) firstRun = true;
  normalizeLoadedState(source);
}

function save() {
  if (!currentUser) return;
  const canCloud = (CLOUD_ENABLED && cloud && currentUser.id && !currentUser.local) || (CLOUD_CONFIG_OK && cloudAccessToken && currentUser.id && !currentUser.local);
  if (canCloud) {
    // Debounce cloud writes.
    try { localStorage.setItem('brainforge.cloudcache.' + encodeURIComponent(currentUser.id), JSON.stringify(state)); } catch (err) { /* ignore */ }
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { saveNow(); }, 600);
    return;
  }
  try {
    localStorage.setItem(storageKeyFor(currentUser.id || currentUser.name || ''), JSON.stringify(state));
  } catch (err) {
    console.warn('Could not save progress.', err);
    if (!storageWarned) {
      storageWarned = true;
      try { toast('Progress could not be saved - export a backup.'); } catch (ignored) { /* booting */ }
    }
  }
}

async function saveNow() {
  if (!currentUser) return;
  const canCloud = (CLOUD_ENABLED && cloud && currentUser.id && !currentUser.local) || (CLOUD_CONFIG_OK && cloudAccessToken && currentUser.id && !currentUser.local);
  if (canCloud) {
    clearTimeout(saveTimer);
    try {
      localStorage.setItem('brainforge.cloudcache.' + encodeURIComponent(currentUser.id), JSON.stringify(state));
    } catch (err) { /* ignore */ }
    try {
      if (CLOUD_ENABLED && cloud) {
        const { error } = await cloud
          .from('brainforge_state')
          .upsert({ user_id: currentUser.id, data: state, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
        if (error) throw error;
      } else {
        await cloudRestSaveState(currentUser.id, cloudAccessToken, state);
      }
    } catch (err) {
      console.warn('Cloud save failed.', err);
      if (!storageWarned) {
        storageWarned = true;
        try { toast('Could not sync to cloud - changes are cached on this device.'); } catch (ignored) { /* booting */ }
      }
    }
    return;
  }
  try {
    localStorage.setItem(storageKeyFor(currentUser.id || currentUser.name || ''), JSON.stringify(state));
  } catch (err) {
    console.warn('Could not save progress.', err);
  }
}
function applyTheme() {
  document.documentElement.setAttribute('data-theme', state.theme);
  const meta = $('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', state.theme === 'light' ? '#f8f5f0' : '#0b0908');
}

function toggleTheme() {
  state.theme = state.theme === 'light' ? 'dark' : 'light';
  applyTheme();
  save();
}

/* ------------------------------------------------------------------
   Spaced repetition (a simplified SM-2)
   ------------------------------------------------------------------ */

function schedule(card, grade) {
  const now = Date.now();
  card.reps += 1;

  if (grade === 'again') {
    card.lapses += 1;
    card.ease = Math.max(1.3, card.ease - 0.2);
    card.interval = 0;
    card.due = now + 10 * 60 * 1000; // see it again in 10 minutes
    return;
  }

  if (grade === 'hard') card.ease = Math.max(1.3, card.ease - 0.15);
  if (grade === 'easy') card.ease = Math.min(3, card.ease + 0.15);

  let interval = card.interval;
  if (interval <= 0) {
    interval = grade === 'easy' ? 4 : 1;
  } else if (grade === 'hard') {
    interval = interval * 1.2;
  } else if (grade === 'good') {
    interval = interval * card.ease;
  } else {
    interval = interval * card.ease * 1.3;
  }

  card.interval = Math.max(1, Math.round(interval));
  card.due = now + card.interval * DAY;
  card.lastGrade = grade;
}

/* ------------------------------------------------------------------
   Rendering
   ------------------------------------------------------------------ */

function render() {
  const deck = getDeck(state.activeDeckId);
  renderSidebar();

  const statsVisible = showStats;
  const communityVisible = showCommunity;
  const showDeck = !statsVisible && !communityVisible && Boolean(deck);
  const showEmpty = !statsVisible && !communityVisible && !deck;

  $('#empty-main').classList.toggle('hidden', !showEmpty);
  $('#deck-view').classList.toggle('hidden', !showDeck);
  $('#stats-view').classList.toggle('hidden', !statsVisible);
  $('#community-view').classList.toggle('hidden', !communityVisible);
  $('#stats-btn').classList.toggle('active', statsVisible);
  const communityBtn = $('#community-btn');
  if (communityBtn) communityBtn.classList.toggle('active', communityVisible);

  $('#topbar-title').textContent = statsVisible ? 'Progress' : (communityVisible ? 'Community' : (deck ? deck.name : 'Decks'));
  $('#topbar-due').textContent = totalDue() + ' due';
  $('#topbar-streak').textContent = '🔥 ' + streakDays();

  if (statsVisible) {
    document.title = 'Progress · Brainforge';
    renderStats();
  } else if (communityVisible) {
    document.title = 'Community · Brainforge';
    if (!communityLoaded && !communityLoading) loadCommunity(false);
    renderCommunity();
  } else if (deck) {
    document.title = deck.name + ' · Brainforge';
    renderDeck(deck);
  } else {
    document.title = 'Brainforge — flashcards that stick';
  }
}

function renderSidebar() {
  const list = $('#deck-list');
  list.replaceChildren();

  if (!state.decks.length) {
    list.append(el('p', 'sidebar-empty', 'No decks yet'));
  }

  state.decks.forEach((deck) => {
    const due = deck.cards.filter(isDue).length;
    const item = el('button', 'deck-item');
    item.type = 'button';
    item.title = deck.name;
    item.classList.toggle('active', !showStats && deck.id === state.activeDeckId);
    item.append(el('span', 'deck-name', deck.name));
    if (due > 0) item.append(el('span', 'deck-badge', String(due)));
    item.addEventListener('click', () => {
      state.activeDeckId = deck.id;
      showStats = false;
      showCommunity = false;
      activeTag = '';
      starredOnly = false;
      searchTerm = '';
      $('#search').value = '';
      closeSidebar();
      save();
      render();
    });
    list.append(item);
  });

  $('#due-total').textContent = String(totalDue());
  $('#streak').textContent = String(streakDays());
}

function renderDeck(deck) {
  const total = deck.cards.length;
  const due = deck.cards.filter(isDue).length;
  const mastered = deck.cards.filter((card) => card.interval >= MASTERED_INTERVAL).length;
  const starred = deck.cards.filter(isStarred).length;

  $('#deck-title').textContent = deck.name;
  $('#deck-meta').textContent =
    total + ' card' + (total === 1 ? '' : 's') + ' · ' + due + ' due · ' + mastered + ' mastered' +
    (starred ? ' · ★ ' + starred : '') +
    (activeTag ? ' · #' + activeTag : '') +
    (starredOnly ? ' · starred only' : '');

  const pool = studyBase(deck);
  const poolDue = pool.filter(isDue).length;
  if (!total) {
    $('#launcher-sub').textContent = 'Add a card to unlock the study modes.';
  } else if (poolDue > 0) {
    $('#launcher-sub').textContent =
      poolDue + ' card' + (poolDue === 1 ? '' : 's') + ' due now' +
      (activeTag || starredOnly ? ' in this filter' : '') +
      ' · ' + limitLabel(state.settings.newPerDay) + ' new / ' +
      limitLabel(state.settings.reviewsPerDay) + ' reviews per day';
  } else {
    $('#launcher-sub').textContent = 'Nothing due — any mode will use the whole deck.';
  }

  $$('.mode-card').forEach((button) => {
    const mode = button.dataset.mode;
    const needs = mode === 'match' ? 3 : mode === 'quiz' ? 2 : 0;
    button.disabled = total === 0 || pool.length < needs;
    button.title = pool.length < needs ? (mode === 'match' ? 'Match needs at least 3 cards.' : 'Quiz needs at least 2 cards.') : '';
  });

  $('#reverse-toggle').checked = state.settings.reverse;
  renderTagFilter(deck);
  renderStarFilter();
  renderCards(deck);
}

function renderStarFilter() {
  const button = $('#star-filter');
  if (!button) return;
  button.classList.toggle('on', starredOnly);
  button.setAttribute('aria-pressed', starredOnly ? 'true' : 'false');
}

function renderTagFilter(deck) {
  const select = $('#tag-filter');
  const tags = deckTags(deck);

  if (activeTag && !tags.some((tag) => tag.toLowerCase() === activeTag.toLowerCase())) {
    activeTag = '';
  }

  select.replaceChildren();
  const all = document.createElement('option');
  all.value = '';
  all.textContent = 'All tags';
  select.append(all);
  tags.forEach((tag) => {
    const option = document.createElement('option');
    option.value = tag;
    option.textContent = '#' + tag;
    select.append(option);
  });
  select.value = activeTag;
  select.classList.toggle('hidden', tags.length === 0);
}

function renderCards(deck) {
  const list = $('#card-list');
  list.replaceChildren();

  if (!deck.cards.length) {
    list.append(
      emptyState('No cards yet', 'Add your first card, or paste a whole list at once with Bulk add.')
    );
    return;
  }

  const cards = filteredCards(deck);

  if (!cards.length) {
    list.append(
      emptyState(
        'No matches',
        starredOnly && !activeTag && !searchTerm.trim()
          ? 'No starred cards yet. Tap the ☆ on any card to add one.'
          : activeTag
            ? 'No cards are tagged #' + activeTag + (starredOnly ? ' with a star.' : '.')
            : 'Nothing in this deck matches “' + searchTerm.trim() + '”.'
      )
    );
    return;
  }

  cards.forEach((card) => {
    list.append(cardRow(deck, card));
  });
}

function cardStatus(card) {
  if (!card.reps) return { label: 'New', cls: 'new' };
  if (isDue(card)) return { label: 'Due', cls: 'due' };
  const days = Math.max(1, Math.round((card.due - Date.now()) / DAY));
  return { label: 'in ' + days + 'd', cls: 'later' };
}

function cardRow(deck, card) {
  const row = el('div', 'card-row');
  row.dataset.cardId = card.id;

  const starred = isStarred(card);
  const star = el('button', 'star-btn' + (starred ? ' on' : ''), starred ? '★' : '☆');
  star.type = 'button';
  star.title = starred ? 'Remove star' : 'Star this card';
  star.setAttribute('aria-label', star.title);
  star.setAttribute('aria-pressed', starred ? 'true' : 'false');
  star.addEventListener('click', () => toggleStar(card));

  const main = el('div', 'card-main');
  main.append(el('div', 'card-front', card.front));
  main.append(el('div', 'card-back', card.back));

  const tags = cardTags(card);
  if (tags.length) {
    const chips = el('div', 'tag-chips');
    tags.forEach((tag) => {
      const chip = el('button', 'tag-chip', '#' + tag);
      chip.type = 'button';
      chip.title = 'Show only #' + tag;
      chip.addEventListener('click', () => {
        activeTag = tag;
        renderDeck(deck);
      });
      chips.append(chip);
    });
    main.append(chips);
  }

  const side = el('div', 'card-side');
  const status = cardStatus(card);
  side.append(el('span', 'pill ' + status.cls, status.label));

  const speak = el('button', 'icon-btn', '🔊');
  speak.type = 'button';
  speak.title = 'Read the card aloud';
  speak.setAttribute('aria-label', 'Read card aloud');
  speak.addEventListener('click', () => speakText(card.front + '. ' + card.back));

  const edit = el('button', 'icon-btn', 'Edit');
  edit.type = 'button';
  edit.setAttribute('aria-label', 'Edit card');
  edit.addEventListener('click', () => editCard(deck, card));

  const remove = el('button', 'icon-btn danger', '✕');
  remove.type = 'button';
  remove.setAttribute('aria-label', 'Delete card');
  remove.addEventListener('click', () => deleteCard(deck, card));

  side.append(speak, edit, remove);
  row.append(star, main, side);
  return row;
}

function toggleStar(card) {
  card.starred = !card.starred;
  save();
  const deck = getDeck(state.activeDeckId);
  if (deck) renderDeck(deck);
  renderSidebar();
  if (session && currentCard() === card) updateStudyStar();
  toast(card.starred ? 'Card starred' : 'Star removed');
}

/* ------------------------------------------------------------------
   Deck + card actions
   ------------------------------------------------------------------ */

function createDeck() {
  openModal({
    title: 'New deck',
    fields: [
      {
        name: 'name',
        label: 'Deck name',
        placeholder: 'e.g. Biology — Cell Structure',
        required: true,
      },
    ],
    submitText: 'Create deck',
    onSubmit: (values) => {
      const name = values.name.trim();
      if (!name) return false;
      const deck = makeDeck(name);
      state.decks.push(deck);
      state.activeDeckId = deck.id;
      showStats = false;
      activeTag = '';
      starredOnly = false;
      searchTerm = '';
      $('#search').value = '';
      save();
      render();
      toast('Deck created');
      return true;
    },
  });
}

function renameDeck() {
  const deck = getDeck(state.activeDeckId);
  if (!deck) return;

  openModal({
    title: 'Rename deck',
    fields: [{ name: 'name', label: 'Deck name', value: deck.name, required: true }],
    submitText: 'Save name',
    onSubmit: (values) => {
      const name = values.name.trim();
      if (!name) return false;
      deck.name = name;
      save();
      render();
      toast('Deck renamed');
      return true;
    },
  });
}

function deleteDeck() {
  const deck = getDeck(state.activeDeckId);
  if (!deck) return;

  openModal({
    title: 'Delete deck?',
    description:
      '“' + deck.name + '” and its ' + deck.cards.length + ' card' + (deck.cards.length === 1 ? '' : 's') + ' will be permanently deleted.',
    submitText: 'Delete deck',
    danger: true,
    onSubmit: () => {
      state.decks = state.decks.filter((item) => item.id !== deck.id);
      state.activeDeckId = state.decks.length ? state.decks[0].id : null;
      showStats = false;
      activeTag = '';
      starredOnly = false;
      searchTerm = '';
      $('#search').value = '';
      save();
      render();
      toast('Deck deleted');
      return true;
    },
  });
}

function addCard() {
  const deck = getDeck(state.activeDeckId);
  if (!deck) return;

  openModal({
    title: 'Add card',
    fields: [
      {
        name: 'front',
        label: 'Front (question)',
        type: 'textarea',
        rows: 3,
        placeholder: 'What do you want to remember?',
        required: true,
      },
      {
        name: 'back',
        label: 'Back (answer)',
        type: 'textarea',
        rows: 3,
        placeholder: 'The answer, in your own words',
        required: true,
      },
      {
        name: 'tags',
        label: 'Tags (optional)',
        placeholder: 'e.g. biology, exam 1',
        hint: 'Comma-separated. Filter or study just these cards by tag.',
      },
    ],
    submitText: 'Add card',
    onSubmit: (values) => {
      const front = values.front.trim();
      const back = values.back.trim();
      if (!front || !back) return false;
      const card = makeCard(front, back);
      card.tags = normalizeTags(values.tags);
      deck.cards.unshift(card);
      save();
      render();
      toast('Card added');
      return true;
    },
  });
}

function editCard(deck, card) {
  openModal({
    title: 'Edit card',
    fields: [
      { name: 'front', label: 'Front (question)', type: 'textarea', rows: 3, value: card.front, required: true },
      { name: 'back', label: 'Back (answer)', type: 'textarea', rows: 3, value: card.back, required: true },
      {
        name: 'tags',
        label: 'Tags (optional)',
        value: cardTags(card).join(', '),
        placeholder: 'e.g. biology, exam 1',
        hint: 'Comma-separated. Filter or study just these cards by tag.',
      },
    ],
    submitText: 'Save card',
    onSubmit: (values) => {
      const front = values.front.trim();
      const back = values.back.trim();
      if (!front || !back) return false;
      card.front = front;
      card.back = back;
      card.tags = normalizeTags(values.tags);
      save();
      render();
      toast('Card updated');
      return true;
    },
  });
}

function deleteCard(deck, card) {
  openModal({
    title: 'Delete card?',
    description: card.front.length > 140 ? card.front.slice(0, 137) + '…' : card.front,
    submitText: 'Delete card',
    danger: true,
    onSubmit: () => {
      deck.cards = deck.cards.filter((item) => item.id !== card.id);
      save();
      render();
      toast('Card deleted');
      return true;
    },
  });
}

function parseBulk(text) {
  const parsed = [];
  text.split(/\r?\n/).forEach((rawLine) => {
    const line = rawLine.trim();
    if (!line) return;

    let parts = null;
    if (line.indexOf('\t') !== -1) parts = line.split('\t');
    else if (line.indexOf(' | ') !== -1) parts = line.split(' | ');
    else if (line.indexOf('|') !== -1) parts = line.split('|');
    if (!parts) return;

    const front = parts[0].trim();
    const back = parts.slice(1).join(' ').trim();
    if (front && back) parsed.push({ front: front, back: back });
  });
  return parsed;
}

function bulkAdd() {
  const deck = getDeck(state.activeDeckId);
  if (!deck) return;

  openModal({
    title: 'Bulk add cards',
    description: 'Paste one card per line. Separate the question and answer with a pipe (|) or a tab.',
    fields: [
      {
        name: 'text',
        label: 'Cards',
        type: 'textarea',
        rows: 9,
        placeholder: 'What is photosynthesis? | The process plants use to turn light into chemical energy\nMitochondria | The powerhouse of the cell',
      },
    ],
    submitText: 'Add cards',
    onSubmit: (values) => {
      const parsed = parseBulk(values.text);
      if (!parsed.length) {
        toast('No valid lines found — use Question | Answer on each line.');
        return false;
      }
      parsed.forEach((item) => deck.cards.unshift(makeCard(item.front, item.back)));
      save();
      render();
      toast('Added ' + parsed.length + ' card' + (parsed.length === 1 ? '' : 's'));
      return true;
    },
  });
}

/* ------------------------------------------------------------------
   Study mode
   ------------------------------------------------------------------ */

function currentCard() {
  if (!session || !session.queue.length) return null;
  return getCard(session.deckId, session.queue[0]);
}

function buildStudyPool(deck, options) {
  options = options || {};
  const base = studyBase(deck);
  const due = base.filter(isDue);

  if (options.all || !due.length) {
    const all = shuffle(base);
    return {
      cards: options.maxCards ? all.slice(0, options.maxCards) : all,
      limited: false,
      blocked: false,
      all: true,
      dueCount: due.length,
    };
  }

  const newRemaining =
    state.settings.newPerDay <= 0 ? Infinity : Math.max(0, state.settings.newPerDay - newCountToday());
  const reviewRemaining =
    state.settings.reviewsPerDay <= 0
      ? Infinity
      : Math.max(0, state.settings.reviewsPerDay - dayCountsToday());

  const newCards = shuffle(due.filter((card) => !card.reps));
  const reviewCards = shuffle(due.filter((card) => card.reps));
  let cards = reviewCards.slice(0, reviewRemaining).concat(newCards.slice(0, newRemaining));
  if (options.maxCards) cards = cards.slice(0, options.maxCards);

  return {
    cards: cards,
    limited: cards.length < due.length,
    blocked: cards.length === 0,
    all: false,
    dueCount: due.length,
  };
}

function modeLabel(mode) {
  return { learn: 'Learn', flashcards: 'Flashcards', quiz: 'Quiz', match: 'Match' }[mode] || 'Learn';
}

function showStudyShell(mode) {
  $('#study').classList.remove('hidden');
  $('#study-done').classList.add('hidden');
  $('#study-stage').classList.toggle('hidden', mode === 'quiz' || mode === 'match');
  $('#quiz-stage').classList.toggle('hidden', mode !== 'quiz');
  $('#match-stage').classList.toggle('hidden', mode !== 'match');
  $('#study-actions').classList.toggle('hidden', mode === 'quiz' || mode === 'match');
  $('#study-mode').textContent = modeLabel(mode);
  $('#study-speak').classList.toggle('hidden', mode === 'quiz' || mode === 'match');
  $('#study-star').classList.toggle('hidden', mode === 'quiz' || mode === 'match');
  updateStudyTop();
}

function startStudy(mode, explicitCards) {
  const deck = getDeck(state.activeDeckId);
  if (!deck) return;
  if (!deck.cards.length) {
    toast('Add a card first.');
    return;
  }

  mode = ['learn', 'flashcards', 'quiz', 'match'].indexOf(mode) !== -1 ? mode : 'learn';
  lastStudyMode = mode;
  const reverse = Boolean(state.settings.reverse);
  const practice = mode === 'quiz' || mode === 'match';

  let cards;
  let pool = null;
  if (Array.isArray(explicitCards) && explicitCards.length) {
    cards = explicitCards.slice();
  } else {
    pool = buildStudyPool(deck, {
      all: practice,
      maxCards: mode === 'quiz' ? QUIZ_SIZE : mode === 'match' ? MATCH_PAIRS : 0,
    });
    cards = pool.cards;
    if (pool.blocked) {
      toast('Daily limit reached — adjust it in Settings or come back tomorrow.');
      return;
    }
  }

  if (!cards.length) {
    toast(activeTag || starredOnly ? 'No cards match this filter.' : 'Add a card first.');
    return;
  }
  if (mode === 'match' && cards.length < 3) {
    toast('Match needs at least 3 cards.');
    return;
  }
  if (mode === 'quiz' && cards.length < 2) {
    toast('Quiz needs at least 2 cards.');
    return;
  }

  if (matchTimer) {
    clearInterval(matchTimer);
    matchTimer = 0;
  }
  undoState = null;

  const ids = shuffle(cards.map((card) => card.id));
  session = {
    deckId: deck.id,
    mode: mode,
    reverse: reverse,
    queue: ids,
    total: ids.length,
    done: 0,
    reviews: 0,
    showBack: false,
    typed: '',
    result: null,
    suggested: null,
    startedAt: Date.now(),
    missed: [],
    grades: { again: 0, hard: 0, good: 0, easy: 0 },
    quizScore: 0,
    quiz: null,
    match: null,
  };

  if (mode === 'match') {
    session.match = {
      pairs: ids.map((id) => getCard(deck.id, id)).filter(Boolean),
      tiles: [],
      selected: null,
      locked: false,
      matched: 0,
      startedAt: Date.now(),
    };
  }

  showStudyShell(mode);
  updateUndoUI();

  if (mode === 'quiz') {
    renderQuizQuestion();
  } else if (mode === 'match') {
    renderMatch();
  } else {
    renderStudy();
  }

  if (pool && !practice) {
    if (pool.all) {
      toast(activeTag || starredOnly ? 'Nothing due in this filter — reviewing all of it.' : 'Nothing due — reviewing all cards.');
    } else if (pool.limited) {
      toast('Daily limit reached — studying ' + cards.length + ' of ' + pool.dueCount + ' due.');
    }
  }
}

function updateStudyTop() {
  if (!session) return;
  let done = session.done;
  let total = session.total;
  if (session.mode === 'match' && session.match) {
    done = session.match.matched;
    total = session.match.pairs.length;
  }
  $('#study-count').textContent = done + ' / ' + total;
  $('#study-bar').style.width = (total ? (done / total) * 100 : 0) + '%';
}

function updateStudyStar() {
  const button = $('#study-star');
  if (!button) return;
  const card = currentCard();
  const starred = isStarred(card);
  button.textContent = starred ? '★' : '☆';
  button.classList.toggle('on', starred);
  button.title = starred ? 'Remove star' : 'Star this card';
  button.setAttribute('aria-label', button.title);
}

function renderStudy() {
  const card = currentCard();
  if (!card) {
    finishSession();
    return;
  }

  session.showBack = false;
  session.typed = '';
  session.result = null;
  session.suggested = null;

  $('#flash-front').textContent = promptFor(card, session.reverse);
  $('#flash-back').textContent = answerFor(card, session.reverse);
  $('#front-label').textContent = 'Prompt';
  $('#back-label').textContent = 'Answer';
  $('#flashcard').classList.remove('flipped');
  $('#flashcard').setAttribute('aria-label', 'Show answer');
  $('#study-mode').textContent = modeLabel(session.mode);

  const answerForm = $('#answer-form');
  const answerInput = $('#answer-input');
  const feedback = $('#feedback');

  feedback.classList.add('hidden');
  feedback.classList.remove('correct', 'wrong');
  answerInput.value = '';
  answerInput.disabled = false;

  updateStudyTop();
  updateStudyStar();
  setGradeEnabled(false);
  markSuggested(null);
  $('#study-hint').classList.remove('hidden');

  if (session.mode === 'learn') {
    answerForm.classList.remove('hidden');
    $('#study-hint').textContent = 'Type the answer, then press Enter';
    answerInput.focus({ preventScroll: true });
  } else {
    answerForm.classList.add('hidden');
    $('#study-hint').textContent = 'Click the card or press Space to flip';
    $('#flashcard').focus({ preventScroll: true });
  }

  $$('.side-text').forEach((node) => {
    node.scrollTop = 0;
  });

  if (state.settings.autoSpeak) {
    speakText(promptFor(card, session.reverse));
  }
}

function flipCard() {
  if (!session || session.mode !== 'flashcards' || session.showBack) return;
  session.showBack = true;
  $('#flashcard').classList.add('flipped');
  $('#flashcard').setAttribute('aria-label', 'Answer shown');
  $('#study-hint').classList.add('hidden');
  setGradeEnabled(true);
  $('#flashcard').focus({ preventScroll: true });
}

function checkAnswer() {
  if (!session || session.mode !== 'learn' || session.showBack) return;
  const card = currentCard();
  if (!card) return;

  const input = $('#answer-input');
  const typed = input.value.trim();
  if (!typed) {
    toast('Type an answer, or tap “Don’t know”.');
    input.focus({ preventScroll: true });
    return;
  }

  revealLearnAnswer(typed, answersMatch(typed, answerFor(card, session.reverse)));
}

function dontKnow() {
  if (!session || session.mode !== 'learn' || session.showBack) return;
  if (!currentCard()) return;
  revealLearnAnswer('', false);
}

function revealLearnAnswer(typed, correct) {
  session.showBack = true;
  session.typed = typed;
  session.result = correct ? 'correct' : 'wrong';
  session.suggested = correct ? 'good' : 'again';

  $('#flashcard').classList.add('flipped');
  $('#flashcard').setAttribute('aria-label', 'Answer shown');
  $('#answer-form').classList.add('hidden');

  const feedback = $('#feedback');
  feedback.classList.remove('hidden', 'correct', 'wrong');
  feedback.classList.add(correct ? 'correct' : 'wrong');
  $('#feedback-icon').textContent = correct ? '✓' : '✕';
  $('#feedback-title').textContent = correct ? 'Correct!' : 'Not quite';
  $('#feedback-text').textContent = typed
    ? 'You wrote: “' + typed + '”'
    : 'No answer given — read the card, then grade yourself.';

  setGradeEnabled(true);
  markSuggested(session.suggested);

  const hint = $('#study-hint');
  hint.textContent = 'Grade: 1 Again · 2 Hard · 3 Good · 4 Easy — or press Enter';
  hint.classList.remove('hidden');
}

function markSuggested(kind) {
  $$('#study-actions .grade').forEach((button) => {
    button.classList.toggle('suggested', Boolean(kind) && button.dataset.grade === kind);
  });
}

function normalizeAnswer(value) {
  return String(value)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(the|a|an)\s+/, '');
}

function levenshtein(a, b) {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;

  let previous = new Array(n + 1);
  let current = new Array(n + 1);
  for (let j = 0; j <= n; j += 1) previous[j] = j;

  for (let i = 1; i <= m; i += 1) {
    current[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
    }
    const swap = previous;
    previous = current;
    current = swap;
  }

  return previous[n];
}

function answersMatch(typed, correct) {
  const guess = normalizeAnswer(typed);
  if (!guess) return false;

  const cleaned = String(correct).replace(/\([^)]*\)/g, ' ');
  const parts = cleaned
    .split(/[;|/,]|\s+or\s+/i)
    .map((part) => normalizeAnswer(part))
    .filter(Boolean);
  const targets = parts.length ? parts : [normalizeAnswer(cleaned)];

  return targets.some((target) => {
    if (!target) return false;
    if (guess === target) return true;
    const distance = levenshtein(guess, target);
    const tolerance = target.length >= 10 ? 2 : target.length >= 5 ? 1 : 0;
    return distance <= tolerance;
  });
}

function recordUndo(card) {
  if (!session) return;
  const key = todayKey();
  undoState = {
    deckId: session.deckId,
    cardId: card.id,
    card: {
      ease: card.ease,
      interval: card.interval,
      due: card.due,
      reps: card.reps,
      lapses: card.lapses,
      lastGrade: card.lastGrade,
    },
    sessionRef: session,
    session: {
      queue: session.queue.slice(),
      done: session.done,
      reviews: session.reviews,
      missed: session.missed.slice(),
      grades: { ...session.grades },
    },
    day: key,
    reviews: state.stats.reviews[key] || 0,
    newCards: state.stats.newCards[key] || 0,
    grades: { ...dayGrades(key) },
  };
  updateUndoUI();
}

function undoGrade() {
  if (!undoState) {
    toast('Nothing to undo.');
    return;
  }

  const snapshot = undoState;
  undoState = null;

  const deck = getDeck(snapshot.deckId);
  const card = deck && deck.cards.find((item) => item.id === snapshot.cardId);
  if (!card) {
    updateUndoUI();
    toast('That card is no longer here.');
    return;
  }

  card.ease = snapshot.card.ease;
  card.interval = snapshot.card.interval;
  card.due = snapshot.card.due;
  card.reps = snapshot.card.reps;
  card.lapses = snapshot.card.lapses;
  if (snapshot.card.lastGrade === undefined) delete card.lastGrade;
  else card.lastGrade = snapshot.card.lastGrade;

  state.stats.reviews[snapshot.day] = snapshot.reviews;
  state.stats.newCards[snapshot.day] = snapshot.newCards;
  state.stats.grades[snapshot.day] = { ...snapshot.grades };

  session = snapshot.sessionRef;
  session.queue = snapshot.session.queue.slice();
  session.done = snapshot.session.done;
  session.reviews = snapshot.session.reviews;
  session.missed = snapshot.session.missed ? snapshot.session.missed.slice() : [];
  session.grades = snapshot.session.grades ? { ...snapshot.session.grades } : session.grades;

  save();
  showStudyShell(session.mode);
  renderStudy();
  renderSidebar();
  updateUndoUI();
  toast('Grade undone');
}

function updateUndoUI() {
  const hasUndo = Boolean(undoState);
  const top = $('#undo-grade');
  const done = $('#undo-done-btn');
  if (top) top.classList.toggle('hidden', !hasUndo);
  if (done) done.classList.toggle('hidden', !hasUndo);
}

function logGrade(card, kind, wasNew) {
  const key = todayKey();
  state.stats.reviews[key] = (state.stats.reviews[key] || 0) + 1;
  if (wasNew) state.stats.newCards[key] = (state.stats.newCards[key] || 0) + 1;
  const grades = dayGrades(key);
  grades[kind] = (grades[kind] || 0) + 1;
}

function gradeCard(kind) {
  if (!session || !session.showBack) return;
  const card = currentCard();
  if (!card) return;

  const wasNew = !card.reps;
  recordUndo(card);
  schedule(card, kind);
  logGrade(card, kind, wasNew);
  session.reviews += 1;
  session.grades[kind] = (session.grades[kind] || 0) + 1;
  const wasMissed = session.result === 'wrong' || kind === 'again';
  if (wasMissed && session.missed.indexOf(card.id) === -1) {
    session.missed.push(card.id);
  }

  session.queue.shift();
  if (kind === 'again') {
    session.queue.push(card.id); // repeat later in this session
  } else {
    session.done += 1;
  }

  save();
  renderSidebar();

  if (session.queue.length) {
    renderStudy();
  } else {
    finishSession();
  }
}

function sessionMinutes() {
  return Math.max(1, Math.round((Date.now() - session.startedAt) / 60000));
}

function renderSummary(items) {
  const grid = $('#summary-grid');
  grid.replaceChildren();
  items.forEach(([value, label]) => {
    const item = el('div', 'summary-item');
    item.append(el('strong', null, String(value)), el('span', null, label));
    grid.append(item);
  });
}

function showDone(title, summary, items, missed) {
  if (!session) return;
  const finished = session;
  lastStudyMode = finished.mode;
  lastSessionInfo = {
    mode: finished.mode,
    reverse: finished.reverse,
    missed: (missed || finished.missed || []).slice(),
  };

  $('#done-badge').textContent = finished.mode === 'match' ? '⚡' : finished.mode === 'quiz' ? '✓' : '🔥';
  $('#study-done-title').textContent = title;
  $('#study-summary').textContent = summary;
  renderSummary(items);
  $('#study-stage').classList.add('hidden');
  $('#quiz-stage').classList.add('hidden');
  $('#match-stage').classList.add('hidden');
  $('#study-actions').classList.add('hidden');
  $('#study-done').classList.remove('hidden');
  $('#study-missed-btn').classList.toggle('hidden', !lastSessionInfo.missed.length);
  session = null;
  updateUndoUI();
  render();
}

function finishSession() {
  if (!session) return;
  const mode = session.mode;
  const reviews = session.reviews;
  const minutes = sessionMinutes();
  const graded =
    session.grades.again + session.grades.hard + session.grades.good + session.grades.easy;
  const correct = session.grades.hard + session.grades.good + session.grades.easy;
  const accuracy = graded ? Math.round((correct / graded) * 100) + '%' : '—';

  if (mode === 'quiz') {
    const score = session.quizScore;
    const total = session.total;
    const percent = total ? Math.round((score / total) * 100) : 0;
    showDone(
      'Quiz complete',
      'You answered ' + score + ' of ' + total + ' correctly. ' +
        (percent >= 80
          ? 'That is exam-ready.'
          : percent >= 50
            ? 'Solid start — review the misses and run it again.'
            : 'A little more practice will make this stick.'),
      [
        [score + '/' + total, 'score'],
        [percent + '%', 'accuracy'],
        [minutes + 'm', 'time'],
      ]
    );
    return;
  }

  showDone(
    'Session complete',
    'You went through ' + reviews + ' card' + (reviews === 1 ? '' : 's') + ' in about ' +
      minutes + ' min. Next reviews are scheduled automatically.',
    [
      [reviews, 'reviews'],
      [graded ? accuracy : '—', 'accuracy'],
      [minutes + 'm', 'time'],
    ]
  );
}

function renderQuizQuestion() {
  if (!session || session.mode !== 'quiz') return;
  const card = currentCard();
  if (!card) {
    finishSession();
    return;
  }

  const deck = getDeck(session.deckId);
  const correctText = answerFor(card, session.reverse);
  const prompt = promptFor(card, session.reverse);
  const options = [correctText];
  const seen = new Set([correctText.toLowerCase()]);

  const addDistractors = (cards) => {
    shuffle(cards).forEach((item) => {
      if (options.length >= 4) return;
      if (item.id === card.id && item.front === card.front) return;
      const text = answerFor(item, session.reverse);
      if (!text || seen.has(text.toLowerCase())) return;
      seen.add(text.toLowerCase());
      options.push(text);
    });
  };

  addDistractors(deck.cards.filter((item) => item.id !== card.id));
  if (options.length < 4) {
    state.decks.forEach((other) => {
      if (options.length >= 4 || other.id === deck.id) return;
      addDistractors(other.cards);
    });
  }

  const shuffled = shuffle(options);
  const correctIndex = shuffled.indexOf(correctText);
  session.quiz = { answered: false, correctIndex: correctIndex, choice: -1 };

  $('#quiz-prompt').textContent = prompt;
  $('#quiz-progress').textContent = session.done + 1 + ' / ' + session.total;
  $('#quiz-score').textContent = session.quizScore + ' correct';

  const list = $('#quiz-options');
  list.replaceChildren();
  shuffled.forEach((text, index) => {
    const button = el('button', 'quiz-option', text);
    button.type = 'button';
    button.addEventListener('click', () => answerQuiz(index));
    list.append(button);
  });

  const feedback = $('#quiz-feedback');
  feedback.classList.add('hidden');
  feedback.classList.remove('good', 'bad');
  feedback.textContent = '';
  $('#quiz-next').disabled = true;
  $('#quiz-next').textContent = 'Next';
  updateStudyTop();
  updateStudyStar();

  if (state.settings.autoSpeak) speakText(prompt);
}

function answerQuiz(index) {
  if (!session || session.mode !== 'quiz' || !session.quiz || session.quiz.answered) return;
  const card = currentCard();
  if (!card) return;

  const correct = index === session.quiz.correctIndex;
  session.quiz.answered = true;
  session.quiz.choice = index;

  $$('#quiz-options .quiz-option').forEach((button, i) => {
    button.disabled = true;
    if (i === session.quiz.correctIndex) button.classList.add('correct');
    if (i === index && !correct) button.classList.add('wrong');
  });

  const kind = correct ? 'good' : 'again';
  const wasNew = !card.reps;
  schedule(card, kind);
  logGrade(card, kind, wasNew);
  session.reviews += 1;
  session.grades[kind] += 1;
  session.done += 1;

  if (correct) {
    session.quizScore += 1;
  } else if (session.missed.indexOf(card.id) === -1) {
    session.missed.push(card.id);
  }

  const feedback = $('#quiz-feedback');
  feedback.classList.remove('hidden', 'good', 'bad');
  feedback.classList.add(correct ? 'good' : 'bad');
  if (correct) {
    feedback.textContent = 'Correct.';
  } else {
    const right = answerFor(card, session.reverse);
    feedback.textContent = 'Not quite — the answer is “' + right + '”.';
    speakText(right);
  }

  $('#quiz-score').textContent = session.quizScore + ' correct';
  $('#quiz-next').disabled = false;
  $('#quiz-next').textContent = session.done >= session.total ? 'See results' : 'Next';
  updateStudyTop();
  save();
  renderSidebar();
}

function nextQuiz() {
  if (!session || session.mode !== 'quiz' || !session.quiz || !session.quiz.answered) return;
  session.queue.shift();
  if (!session.queue.length) {
    finishSession();
    return;
  }
  renderQuizQuestion();
}

function renderMatch() {
  if (!session || session.mode !== 'match' || !session.match) return;
  const match = session.match;
  const grid = $('#match-grid');
  grid.replaceChildren();

  const tiles = [];
  match.pairs.forEach((card, pair) => {
    tiles.push({ pair: pair, side: 0, text: promptFor(card, session.reverse), matched: false });
    tiles.push({ pair: pair, side: 1, text: answerFor(card, session.reverse), matched: false });
  });

  match.tiles = shuffle(tiles);
  match.selected = null;
  match.locked = false;
  match.matched = 0;

  match.tiles.forEach((tile, index) => {
    const button = el('button', 'match-tile', tile.text);
    button.type = 'button';
    button.addEventListener('click', () => pickMatchTile(index));
    grid.append(button);
  });

  $('#match-pairs').textContent = String(match.pairs.length);
  $('#match-time').textContent = '0:00';
  match.startedAt = Date.now();
  updateStudyTop();
  updateStudyStar();

  if (matchTimer) clearInterval(matchTimer);
  matchTimer = window.setInterval(() => {
    if (!session || session.mode !== 'match' || !session.match) {
      clearInterval(matchTimer);
      matchTimer = 0;
      return;
    }
    $('#match-time').textContent = formatTime((Date.now() - session.match.startedAt) / 1000);
  }, 250);
}

function pickMatchTile(index) {
  if (!session || session.mode !== 'match' || !session.match) return;
  const match = session.match;
  if (match.locked) return;
  const tile = match.tiles[index];
  if (!tile || tile.matched) return;
  const buttons = $$('#match-grid .match-tile');

  if (match.selected === null) {
    match.selected = index;
    buttons[index].classList.add('selected');
    return;
  }
  if (match.selected === index) {
    buttons[index].classList.remove('selected');
    match.selected = null;
    return;
  }

  const first = match.tiles[match.selected];
  if (first.pair === tile.pair && first.side !== tile.side) {
    first.matched = true;
    tile.matched = true;
    buttons[match.selected].classList.remove('selected');
    buttons[match.selected].classList.add('matched');
    buttons[index].classList.add('matched');
    match.matched += 1;
    match.selected = null;
    $('#match-pairs').textContent = String(match.pairs.length - match.matched);
    updateStudyTop();
    if (match.matched === match.pairs.length) {
      finishMatch();
    }
    return;
  }

  const firstIndex = match.selected;
  match.locked = true;
  buttons[firstIndex].classList.remove('selected');
  buttons[firstIndex].classList.add('wrong');
  buttons[index].classList.add('wrong');
  window.setTimeout(() => {
    if (!session || session.mode !== 'match' || !session.match) return;
    const current = $$('#match-grid .match-tile');
    if (current[firstIndex]) current[firstIndex].classList.remove('wrong');
    if (current[index]) current[index].classList.remove('wrong');
    match.selected = null;
    match.locked = false;
  }, 420);
}

function finishMatch() {
  if (!session || !session.match) return;
  if (matchTimer) {
    clearInterval(matchTimer);
    matchTimer = 0;
  }
  const match = session.match;
  const seconds = Math.max(1, Math.round((Date.now() - match.startedAt) / 1000));
  const deck = getDeck(session.deckId);
  const best = deck ? Number(deck.matchBest) || 0 : 0;
  const isBest = !best || seconds < best;
  if (deck && isBest) {
    deck.matchBest = seconds;
    save();
  }

  showDone(
    'All matched',
    'You paired ' + match.pairs.length + ' cards in ' + formatTime(seconds) + '. ' +
      (isBest ? 'That is a new best for this deck.' : 'Best: ' + formatTime(best) + '.'),
    [
      [formatTime(seconds), 'time'],
      [match.pairs.length, 'pairs'],
      [isBest ? 'New' : formatTime(best), 'best'],
    ],
    []
  );
}

function startMissed() {
  if (!lastSessionInfo || !lastSessionInfo.missed.length) return;
  const deck = getDeck(state.activeDeckId);
  if (!deck) return;
  const cards = lastSessionInfo.missed.map((id) => getCard(deck.id, id)).filter(Boolean);
  if (!cards.length) {
    toast('Those cards are no longer here.');
    return;
  }
  const mode = lastSessionInfo.mode === 'match' ? 'learn' : lastSessionInfo.mode;
  const previous = state.settings.reverse;
  state.settings.reverse = lastSessionInfo.reverse;
  $('#study-done').classList.add('hidden');
  startStudy(mode, cards);
  state.settings.reverse = previous;
}

function closeStudy() {
  if (matchTimer) {
    clearInterval(matchTimer);
    matchTimer = 0;
  }
  if ('speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch (err) {
      /* speech may be unavailable */
    }
  }
  session = null;
  undoState = null;
  updateUndoUI();
  $('#study').classList.add('hidden');
  $('#study-done').classList.add('hidden');
  $('#quiz-stage').classList.add('hidden');
  $('#match-stage').classList.add('hidden');
  render();
}

function setGradeEnabled(enabled) {
  $$('#study-actions .grade').forEach((button) => {
    button.disabled = !enabled;
  });
}

/* ------------------------------------------------------------------
   Import / export
   ------------------------------------------------------------------ */

function exportDecks() {
  if (!state.decks.length) {
    toast('Nothing to export yet.');
    return;
  }

  const payload = {
    app: 'Brainforge',
    version: 3,
    exportedAt: new Date().toISOString(),
    decks: state.decks,
    stats: state.stats,
    settings: state.settings,
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'brainforge-' + todayKey() + '.json';
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('Backup downloaded');
}

function applyImportSchedule(card, source) {
  if (!source) return;
  if (Number.isFinite(source.ease)) card.ease = Math.min(5, Math.max(1.3, source.ease));
  if (Number.isFinite(source.interval)) card.interval = Math.max(0, Math.round(source.interval));
  if (Number.isFinite(source.due)) card.due = Math.max(0, source.due);
  if (Number.isFinite(source.reps)) card.reps = Math.max(0, Math.round(source.reps));
  if (Number.isFinite(source.lapses)) card.lapses = Math.max(0, Math.round(source.lapses));
  if (typeof source.lastGrade === 'string') card.lastGrade = source.lastGrade;
}

function importDecks(data) {
  const decks = Array.isArray(data) ? data : data && Array.isArray(data.decks) ? data.decks : null;
  if (!decks) throw new Error('No decks found in this file.');

  let newDecks = 0;
  let mergedDecks = 0;
  let cardsAdded = 0;
  let cardsUpdated = 0;
  let lastDeck = null;

  decks.forEach((source) => {
    if (!source || typeof source.name !== 'string') return;
    const name = source.name.trim().slice(0, 80) || 'Imported deck';
    const sourceCards = Array.isArray(source.cards) ? source.cards : [];

    // Merge decks with the same name so restoring a backup does not create
    // a second copy of the premade deck (or any other deck).
    let deck = state.decks.find((item) => item.name.toLowerCase() === name.toLowerCase());
    if (deck) {
      mergedDecks += 1;
    } else {
      deck = makeDeck(name);
      state.decks.push(deck);
      newDecks += 1;
    }
    lastDeck = deck;

    sourceCards.forEach((sourceCard) => {
      if (!sourceCard) return;
      if (typeof sourceCard.front !== 'string' || typeof sourceCard.back !== 'string') return;
      const front = sourceCard.front.trim();
      const back = sourceCard.back.trim();
      if (!front || !back) return;

      const key = front.toLowerCase().replace(/\s+/g, ' ');
      const existing = deck.cards.find(
        (card) => card.front.toLowerCase().replace(/\s+/g, ' ') === key
      );

      if (existing) {
        // Keep the local wording (it may have been corrected) but restore progress.
        applyImportSchedule(existing, sourceCard);
        const mergedTags = normalizeTags(cardTags(existing).concat(Array.isArray(sourceCard.tags) ? sourceCard.tags : []));
        if (mergedTags.length) existing.tags = mergedTags;
        if (sourceCard.starred === true) existing.starred = true;
        cardsUpdated += 1;
      } else {
        const card = makeCard(front, back);
        if (Array.isArray(sourceCard.tags)) card.tags = normalizeTags(sourceCard.tags);
        card.starred = sourceCard.starred === true;
        applyImportSchedule(card, sourceCard);
        deck.cards.push(card);
        cardsAdded += 1;
      }
    });
  });

  if (!newDecks && !mergedDecks) throw new Error('Nothing to import.');

  // Merge review history so streaks survive a restore without double-counting.
  const importedStats = data && data.stats && typeof data.stats === 'object' ? data.stats : null;
  const importedReviews = importedStats && importedStats.reviews;
  if (importedReviews && typeof importedReviews === 'object') {
    Object.keys(importedReviews).forEach((day) => {
      const count = Number(importedReviews[day]);
      if (Number.isFinite(count) && count > 0) {
        state.stats.reviews[day] = Math.max(state.stats.reviews[day] || 0, Math.round(count));
      }
    });
  }

  const importedNew = importedStats && importedStats.newCards;
  if (importedNew && typeof importedNew === 'object') {
    Object.keys(importedNew).forEach((day) => {
      const count = Number(importedNew[day]);
      if (Number.isFinite(count) && count > 0) {
        state.stats.newCards[day] = Math.max(state.stats.newCards[day] || 0, Math.round(count));
      }
    });
  }

  const importedGrades = importedStats && importedStats.grades;
  if (importedGrades && typeof importedGrades === 'object') {
    Object.keys(importedGrades).forEach((day) => {
      const source = importedGrades[day];
      if (!source || typeof source !== 'object') return;
      const target = dayGrades(day);
      ['again', 'hard', 'good', 'easy'].forEach((kind) => {
        const count = Number(source[kind]);
        if (Number.isFinite(count) && count > 0) {
          target[kind] = Math.max(target[kind] || 0, Math.round(count));
        }
      });
    });
  }

  if (data && data.settings && typeof data.settings === 'object') {
    state.settings.newPerDay = clampInt(
      data.settings.newPerDay,
      0,
      9999,
      state.settings.newPerDay
    );
    state.settings.reviewsPerDay = clampInt(
      data.settings.reviewsPerDay,
      0,
      9999,
      state.settings.reviewsPerDay
    );
    state.settings.dailyGoal = clampInt(
      data.settings.dailyGoal,
      0,
      9999,
      state.settings.dailyGoal
    );
    if (typeof data.settings.reverse === 'boolean') state.settings.reverse = data.settings.reverse;
    if (typeof data.settings.autoSpeak === 'boolean') {
      state.settings.autoSpeak = data.settings.autoSpeak;
    }
  }

  state.activeDeckId = lastDeck.id;
  showStats = false;
  activeTag = '';
  starredOnly = false;
  searchTerm = '';
  $('#search').value = '';
  save();
  render();

  const parts = [];
  if (newDecks) parts.push(newDecks + ' new deck' + (newDecks === 1 ? '' : 's'));
  if (mergedDecks) parts.push(mergedDecks + ' merged');
  if (cardsAdded) parts.push(cardsAdded + ' card' + (cardsAdded === 1 ? '' : 's') + ' added');
  if (cardsUpdated) parts.push(cardsUpdated + ' progress update' + (cardsUpdated === 1 ? '' : 's'));
  return parts.join(' · ') || 'Nothing to import.';
}

function onImportFile(event) {
  const file = event.target.files && event.target.files[0];
  event.target.value = '';
  if (!file) return;

  const reader = new FileReader();
  reader.onload = () => {
    try {
      const summary = importDecks(JSON.parse(String(reader.result)));
      toast('Imported · ' + summary);
    } catch (err) {
      toast('Import failed: ' + err.message);
    }
  };
  reader.readAsText(file);
}

/* ------------------------------------------------------------------
   Settings
   ------------------------------------------------------------------ */

function openSettings() {
  openModal({
    title: 'Settings',
    description: 'Tune the daily workload and how cards behave. Set a limit to 0 for no limit.',
    fields: [
      {
        name: 'newPerDay',
        label: 'New cards per day',
        type: 'number',
        min: 0,
        value: String(state.settings.newPerDay),
        hint: 'How many brand-new cards you can meet each day.',
      },
      {
        name: 'reviewsPerDay',
        label: 'Reviews per day',
        type: 'number',
        min: 0,
        value: String(state.settings.reviewsPerDay),
        hint: 'How many due cards you can review in a day.',
      },
      {
        name: 'dailyGoal',
        label: 'Daily review goal',
        type: 'number',
        min: 0,
        value: String(state.settings.dailyGoal),
        hint: 'Shown on the progress dashboard. 0 hides the goal ring.',
      },
      {
        name: 'reverse',
        label: 'Reverse cards by default',
        type: 'checkbox',
        value: state.settings.reverse,
        hint: 'Use the answer side as the prompt in Learn and Flashcards.',
      },
      {
        name: 'autoSpeak',
        label: 'Read prompts aloud',
        type: 'checkbox',
        value: state.settings.autoSpeak,
        hint: 'Uses your browser voice. Works best in Chrome and Edge.',
      },
    ],
    submitText: 'Save settings',
    onSubmit: (values) => {
      state.settings.newPerDay = clampInt(values.newPerDay, 0, 9999, state.settings.newPerDay);
      state.settings.reviewsPerDay = clampInt(
        values.reviewsPerDay,
        0,
        9999,
        state.settings.reviewsPerDay
      );
      state.settings.dailyGoal = clampInt(values.dailyGoal, 0, 9999, state.settings.dailyGoal);
      state.settings.reverse = Boolean(values.reverse);
      state.settings.autoSpeak = Boolean(values.autoSpeak);
      save();
      render();
      toast('Settings saved');
      return true;
    },
  });
}

/* ------------------------------------------------------------------
   Community (shared decks)
   ------------------------------------------------------------------ */

function communityConfigured() {
  return CLOUD_ENABLED && cloud;
}

function communityCardCount(payload) {
  if (!payload) return 0;
  if (Array.isArray(payload.cards)) return payload.cards.length;
  if (Array.isArray(payload.decks) && payload.decks[0] && Array.isArray(payload.decks[0].cards)) return payload.decks[0].cards.length;
  return 0;
}

function communitySafeDeck(raw) {
  const deck = raw && typeof raw === 'object' ? raw : {};
  const name = String(deck.name || 'Untitled deck').trim().slice(0, 80) || 'Untitled deck';
  const cards = Array.isArray(deck.cards) ? deck.cards : [];
  const cleanCards = [];
  cards.forEach((c) => {
    const front = String(c && c.front || '').trim().slice(0, 500);
    const back = String(c && c.back || '').trim().slice(0, 1000);
    if (!front && !back) return;
    cleanCards.push({ front, back, tags: Array.isArray(c && c.tags) ? c.tags.slice(0, 8).map((t) => String(t).trim().slice(0, 30)).filter(Boolean) : [] });
    if (cleanCards.length >= 400) return;
  });
  return { name, cards: cleanCards };
}

async function loadCommunity(force) {
  if (!communityConfigured()) {
    communityLoaded = true;
    renderCommunity();
    return;
  }
  if (communityLoading) return;
  if (communityLoaded && !force) {
    renderCommunity();
    return;
  }
  communityLoading = true;
  renderCommunity();
  try {
    const { data, error } = await cloud
      .from('brainforge_shared_decks')
      .select('id,name,author,cards_count,deck,created_at')
      .order('created_at', { ascending: false })
      .limit(60);
    if (error) throw error;
    communityDecks = Array.isArray(data) ? data : [];
    communityLoaded = true;
  } catch (err) {
    console.warn('Community load failed.', err);
    communityLoaded = true;
    if (!communityDecks.length) communityDecks = [];
    toast('Could not load community decks. Make sure the shared-decks table exists in Supabase.');
  } finally {
    communityLoading = false;
    if (showCommunity) renderCommunity();
  }
}

function renderCommunity() {
  const list = $('#community-list');
  const subtitle = $('#community-subtitle');
  if (!list) return;
  list.replaceChildren();

  if (!communityConfigured()) {
    subtitle.textContent = 'Cloud is not configured, so shared decks are unavailable on this site.';
    list.append(emptyState('Community unavailable', 'The site owner needs to set up Supabase (cloud-config.js) and create the brainforge_shared_decks table. See README.md.'));
    return;
  }

  if (communityLoading) {
    subtitle.textContent = 'Loading shared decks…';
    list.append(emptyState('Loading…', 'Fetching decks people have published.'));
    return;
  }

  const q = communityQuery.trim().toLowerCase();
  const filtered = communityDecks.filter((d) => {
    if (!q) return true;
    const hay = (String(d.name || '') + ' ' + String(d.author || '')).toLowerCase();
    return hay.indexOf(q) !== -1;
  });

  subtitle.textContent = filtered.length + ' shared deck' + (filtered.length === 1 ? '' : 's') + '. Copy one to study it yourself.';

  if (!filtered.length) {
    list.append(emptyState(q ? 'No matches' : 'No shared decks yet', q ? 'Try a different search.' : 'Be the first — open a deck and click Publish to share it.'));
    return;
  }

  filtered.forEach((entry) => {
    const card = el('div', 'community-card');
    const top = el('div', 'community-card-top');
    const name = el('h3', 'community-name', String(entry.name || 'Untitled deck'));
    const meta = el('p', 'community-meta');
    const count = Number.isFinite(entry.cards_count) ? entry.cards_count : communityCardCount(entry.deck);
    const author = String(entry.author || 'Anonymous').trim() || 'Anonymous';
    const date = entry.created_at ? new Date(entry.created_at).toLocaleDateString() : '';
    meta.textContent = count + ' card' + (count === 1 ? '' : 's') + ' · by ' + author + (date ? ' · ' + date : '');
    top.append(name, meta);

    const actions = el('div', 'community-actions');
    const copyBtn = el('button', 'btn primary small', 'Copy to my decks');
    copyBtn.type = 'button';
    copyBtn.addEventListener('click', () => copySharedDeck(entry));
    const previewBtn = el('button', 'btn ghost small', 'Preview');
    previewBtn.type = 'button';
    previewBtn.addEventListener('click', () => previewSharedDeck(entry));
    actions.append(copyBtn, previewBtn);

    card.append(top, actions);
    list.append(card);
  });
}

function copySharedDeck(entry) {
  const clean = communitySafeDeck(entry.deck || { name: entry.name, cards: (entry.deck && entry.deck.cards) || [] });
  if (!clean.cards.length) {
    toast('This shared deck has no cards to copy.');
    return;
  }
  const deck = makeDeck(clean.name);
  clean.cards.forEach((c) => {
    const card = makeCard(c.front, c.back);
    card.tags = Array.isArray(c.tags) ? c.tags : [];
    deck.cards.push(card);
  });
  state.decks.unshift(deck);
  state.activeDeckId = deck.id;
  showCommunity = false;
  showStats = false;
  searchTerm = '';
  activeTag = '';
  starredOnly = false;
  const search = $('#search');
  if (search) search.value = '';
  save();
  render();
  toast('Deck copied to your account.');
}

function previewSharedDeck(entry) {
  const clean = communitySafeDeck(entry.deck || { name: entry.name, cards: [] });
  const sample = clean.cards.slice(0, 8).map((c) => '• ' + c.front + ' — ' + c.back).join('\n') || 'No cards.';
  openModal({
    title: String(entry.name || 'Shared deck'),
    description: 'By ' + (String(entry.author || 'Anonymous').trim() || 'Anonymous') + ' · ' + clean.cards.length + ' cards\n\n' + sample + (clean.cards.length > 8 ? '\n…' : ''),
    fields: [],
    submitText: 'Copy to my decks',
    cancelText: 'Close',
    onSubmit: () => { copySharedDeck(entry); return true; },
  });
}

async function publishCurrentDeck() {
  const deck = getDeck(state.activeDeckId);
  if (!deck) { toast('Open a deck first.'); return; }
  if (!deck.cards.length) { toast('Add some cards before publishing.'); return; }
  if (!communityConfigured() || !currentUser || !currentUser.id || currentUser.local) {
    toast('Sign in with an online account to publish decks.');
    return;
  }

  const authorDefault = (currentUser.email || '').split('@')[0] || 'Anonymous';
  openModal({
    title: 'Publish deck to Community',
    description: 'Share "' + deck.name + '" so other people can copy it. Only the card fronts/backs/tags are shared (your study progress stays private).',
    fields: [
      { name: 'name', label: 'Deck name', type: 'text', value: deck.name, maxlength: 80, required: true },
      { name: 'author', label: 'Display name', type: 'text', value: authorDefault, maxlength: 40, placeholder: 'How your name appears' },
    ],
    submitText: 'Publish',
    onSubmit: async (values) => {
      const payload = communitySafeDeck({ name: values.name, cards: deck.cards });
      if (!payload.cards.length) { toast('This deck has no cards to publish.'); return false; }
      try {
        const row = {
          user_id: currentUser.id,
          author: String(values.author || 'Anonymous').trim().slice(0, 40) || 'Anonymous',
          name: payload.name,
          cards_count: payload.cards.length,
          deck: payload,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        const { error } = await cloud.from('brainforge_shared_decks').insert(row);
        if (error) throw error;
        toast('Deck published to Community.');
        communityLoaded = false;
        if (showCommunity) loadCommunity(true);
        return true;
      } catch (err) {
        console.error('Publish failed.', err);
        toast('Could not publish. Add the brainforge_shared_decks table in Supabase (see README).');
        return false;
      }
    },
  });
}

/* ------------------------------------------------------------------
   Stats
   ------------------------------------------------------------------ */

function renderStats() {
  const decks = state.decks;
  const allCards = decks.reduce((cards, deck) => cards.concat(deck.cards), []);
  const dueNow = allCards.filter(isDue).length;
  const learned = allCards.filter((card) => card.reps > 0).length;
  const mastered = allCards.filter((card) => card.interval >= MASTERED_INTERVAL).length;

  $('#stats-subtitle').textContent =
    allCards.length + ' card' + (allCards.length === 1 ? '' : 's') +
    ' across ' + decks.length + ' deck' + (decks.length === 1 ? '' : 's') +
    ' · limits: ' + limitLabel(state.settings.newPerDay) + ' new / ' +
    limitLabel(state.settings.reviewsPerDay) + ' reviews per day';

  const weekKeys = lastNDays(7);
  let correct = 0;
  let graded = 0;
  weekKeys.forEach((key) => {
    const counts = state.stats.grades[key];
    if (!counts) return;
    graded += (counts.again || 0) + (counts.hard || 0) + (counts.good || 0) + (counts.easy || 0);
    correct += (counts.hard || 0) + (counts.good || 0) + (counts.easy || 0);
  });
  const accuracy = graded ? Math.round((correct / graded) * 100) + '%' : '—';

  const grid = $('#stat-grid');
  grid.replaceChildren();
  [
    ['🔥', String(streakDays()), 'day streak'],
    ['📚', String(learned), 'cards learned'],
    ['🎯', accuracy, 'accuracy · 7d'],
    ['⏰', String(dueNow), 'due now'],
    ['✅', String(mastered), 'mastered'],
    ['📈', String(dayCountsToday()), 'reviews today'],
  ].forEach(([icon, value, label]) => {
    const card = el('div', 'stat-card');
    card.append(el('span', 'stat-icon', icon), el('strong', 'stat-value', value), el('span', 'stat-label', label));
    grid.append(card);
  });

  renderHeatmap();
  renderForecast(allCards);
  renderDeckStats(decks);
  renderGoal();
}

function renderGoal() {
  const goal = state.settings.dailyGoal;
  const today = dayCountsToday();
  const ring = $('#goal-ring');
  const value = $('#goal-value');
  const copy = $('#goal-copy');
  const note = $('#goal-note');

  if (!goal) {
    ring.style.setProperty('--p', '0%');
    value.textContent = '∞';
    copy.textContent = today + ' review' + (today === 1 ? '' : 's') + ' today. Set a daily goal in Settings to track progress.';
    note.textContent = 'No goal';
    return;
  }

  const percent = Math.min(100, Math.round((today / goal) * 100));
  const left = Math.max(0, goal - today);
  ring.style.setProperty('--p', percent + '%');
  value.textContent = percent + '%';
  copy.textContent =
    today + ' of ' + goal + ' reviews today' +
    (left ? ' — ' + left + ' to go.' : ' — goal reached.');
  note.textContent = left ? left + ' left' : 'Done';
}

function limitLabel(value) {
  return value > 0 ? String(value) : '∞';
}

function heatLevel(count, max) {
  if (!count) return 0;
  const ratio = count / Math.max(1, max);
  if (ratio > 0.75) return 4;
  if (ratio > 0.5) return 3;
  if (ratio > 0.25) return 2;
  return 1;
}

function renderHeatmap() {
  const wrap = $('#heatmap');
  wrap.replaceChildren();

  const end = new Date();
  end.setHours(0, 0, 0, 0);
  const endSunday = new Date(end);
  endSunday.setDate(end.getDate() - end.getDay());
  const start = new Date(endSunday);
  start.setDate(start.getDate() - 7 * 11);

  const cells = [];
  let max = 1;
  for (let week = 0; week < 12; week += 1) {
    for (let day = 0; day < 7; day += 1) {
      const date = new Date(start);
      date.setDate(start.getDate() + week * 7 + day);
      if (date > end) {
        cells.push({ future: true });
        continue;
      }
      const key = todayKey(date);
      const count = state.stats.reviews[key] || 0;
      if (count > max) max = count;
      cells.push({ key: key, count: count });
    }
  }

  for (let week = 0; week < 12; week += 1) {
    const column = el('div', 'heat-week');
    for (let day = 0; day < 7; day += 1) {
      const info = cells[week * 7 + day];
      const cell = el('span', 'heat-cell');
      if (info.future) {
        cell.classList.add('empty');
      } else {
        cell.dataset.level = String(heatLevel(info.count, max));
        cell.title = info.key + ' · ' + info.count + ' review' + (info.count === 1 ? '' : 's');
      }
      column.append(cell);
    }
    wrap.append(column);
  }
}

function renderForecast(cards) {
  const wrap = $('#forecast');
  wrap.replaceChildren();

  const today = startOfDay();
  const buckets = new Array(7).fill(0);
  cards.forEach((card) => {
    if (!card.reps || !card.due) return;
    let offset = Math.floor((card.due - today) / DAY);
    if (offset < 0) offset = 0;
    if (offset < buckets.length) buckets[offset] += 1;
  });

  const max = Math.max(1, ...buckets);
  buckets.forEach((count, index) => {
    const date = new Date(today);
    date.setDate(date.getDate() + index);
    const label = index === 0 ? 'Today' : date.toLocaleDateString(undefined, { weekday: 'short' });

    const item = el('div', 'forecast-day');
    item.title = count + ' card' + (count === 1 ? '' : 's') + ' due';
    const track = el('div', 'forecast-track');
    const fill = el('div', 'forecast-fill');
    fill.style.height = Math.round((count / max) * 100) + '%';
    track.append(fill);
    item.append(el('span', 'forecast-count', String(count)), track, el('span', 'forecast-label', label));
    wrap.append(item);
  });
}

function renderDeckStats(decks) {
  const list = $('#deck-stats');
  list.replaceChildren();

  if (!decks.length) {
    list.append(el('p', 'sidebar-empty', 'No decks yet.'));
    return;
  }

  decks.forEach((deck) => {
    const total = deck.cards.length;
    const due = deck.cards.filter(isDue).length;
    const mastered = deck.cards.filter((card) => card.interval >= MASTERED_INTERVAL).length;

    const row = el('div', 'deck-stat-row');
    const bar = el('div', 'deck-stat-bar');
    const fill = el('div', 'deck-stat-fill');
    fill.style.width = (total ? Math.round((mastered / total) * 100) : 0) + '%';
    bar.append(fill);
    row.append(
      el('span', 'deck-stat-name', deck.name),
      bar,
      el('span', 'deck-stat-meta', mastered + '/' + total + ' mastered · ' + due + ' due')
    );
    list.append(row);
  });
}

/* ------------------------------------------------------------------
   Installable PWA
   ------------------------------------------------------------------ */

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('service-worker.js').catch((err) => {
      console.warn('Offline mode is unavailable.', err);
    });
  });
}

function setupInstallPrompt() {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPromptEvent = event;
    $('#install-chip').classList.remove('hidden');
  });

  window.addEventListener('appinstalled', () => {
    installPromptEvent = null;
    $('#install-chip').classList.add('hidden');
    toast('Brainforge installed');
  });
}

async function installApp() {
  if (!installPromptEvent) {
    toast('Use your browser menu → Install app.');
    return;
  }
  const prompt = installPromptEvent;
  installPromptEvent = null;
  $('#install-chip').classList.add('hidden');
  prompt.prompt();
  try {
    await prompt.userChoice;
  } catch (err) {
    /* the prompt may be dismissed */
  }
}

/* ------------------------------------------------------------------
   Modal + toast
   ------------------------------------------------------------------ */

function openModal(options) {
  const backdrop = $('#modal-backdrop');
  const form = $('#modal-form');

  $('#modal-title').textContent = options.title || '';
  form.replaceChildren();

  if (options.description) {
    form.append(el('p', 'modal-desc', options.description));
  }

  if (options.bodyHTML) {
    const body = el('div', 'modal-body');
    body.innerHTML = options.bodyHTML;
    form.append(body);
  }

  const inputs = {};
  (options.fields || []).forEach((field) => {
    if (field.type === 'checkbox') {
      const wrap = el('label', 'field checkbox-field');
      const input = el('input');
      input.type = 'checkbox';
      input.name = field.name;
      input.checked = Boolean(field.value);
      const copy = el('span', 'field-copy');
      copy.append(el('span', null, field.label));
      if (field.hint) copy.append(el('small', null, field.hint));
      wrap.append(input, copy);
      form.append(wrap);
      inputs[field.name] = input;
      return;
    }

    if (field.type === 'select') {
      const wrap = el('label', 'field');
      wrap.append(el('span', 'field-label', field.label));
      const select = el('select', 'input select');
      (field.options || []).forEach((option) => {
        const node = document.createElement('option');
        node.value = option.value;
        node.textContent = option.label;
        select.append(node);
      });
      select.name = field.name;
      select.value = field.value !== undefined ? field.value : '';
      wrap.append(select);
      if (field.hint) wrap.append(el('span', 'field-hint', field.hint));
      form.append(wrap);
      inputs[field.name] = select;
      return;
    }

    const wrap = el('label', 'field');
    wrap.append(el('span', 'field-label', field.label));

    const input = field.type === 'textarea' ? el('textarea', 'input') : el('input', 'input');
    if (field.type === 'textarea') {
      input.rows = field.rows || 4;
    } else {
      input.type = field.type || 'text';
    }
    input.name = field.name;
    if (field.value !== undefined) input.value = field.value;
    if (field.placeholder) input.placeholder = field.placeholder;
    if (field.required) input.required = true;
    if (field.min !== undefined) input.min = field.min;
    if (field.max !== undefined) input.max = field.max;
    if (field.step !== undefined) input.step = field.step;

    wrap.append(input);
    if (field.hint) wrap.append(el('span', 'field-hint', field.hint));
    form.append(wrap);
    inputs[field.name] = input;
  });

  const submit = $('#modal-submit');
  submit.textContent = options.submitText || 'Save';
  submit.classList.toggle('danger', Boolean(options.danger));
  submit.classList.toggle('hidden', Boolean(options.hideSubmit));
  $('#modal-cancel').classList.toggle('hidden', Boolean(options.hideCancel));

  form.onsubmit = async (event) => {
    event.preventDefault();
    const values = {};
    Object.keys(inputs).forEach((key) => {
      const input = inputs[key];
      values[key] = input.type === 'checkbox' ? input.checked : input.value;
    });
    submit.disabled = true;
    try {
      const result = options.onSubmit ? await options.onSubmit(values) : true;
      if (result !== false) closeModal();
    } catch (err) {
      console.error(err);
      toast('Something went wrong. Please try again.');
    } finally {
      submit.disabled = false;
    }
  };

  backdrop.classList.remove('hidden');

  window.setTimeout(() => {
    const field = form.querySelector('input:not([type="checkbox"]), textarea, select');
    if (field) {
      field.focus();
      if (field.select) field.select();
    } else {
      submit.focus();
    }
  }, 40);
}

function closeModal() {
  $('#modal-backdrop').classList.add('hidden');
  const form = $('#modal-form');
  form.onsubmit = null;
  const submit = $('#modal-submit');
  if (submit) submit.disabled = false;
  const active = document.activeElement;
  if (active && active !== document.body && typeof active.blur === 'function') active.blur();
}

function toast(message) {
  const node = $('#toast');
  node.textContent = message;
  node.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => node.classList.remove('show'), 2600);
}

/* ------------------------------------------------------------------
   Command palette
   ------------------------------------------------------------------ */

function openSidebar() {
  $('#app').classList.add('sidebar-open');
}

function closeSidebar() {
  $('#app').classList.remove('sidebar-open');
}

function openPalette() {
  $('#palette-backdrop').classList.remove('hidden');
  $('#palette-input').value = '';
  paletteIndex = 0;
  renderPalette('');
  window.setTimeout(() => $('#palette-input').focus({ preventScroll: true }), 30);
}

function closePalette() {
  $('#palette-backdrop').classList.add('hidden');
  $('#palette-results').replaceChildren();
  paletteItems = [];
  paletteIndex = 0;
  const active = document.activeElement;
  if (active && active !== document.body && typeof active.blur === 'function') active.blur();
}

function paletteActions() {
  const deck = getDeck(state.activeDeckId);
  const actions = [];

  if (deck) {
    [
      ['learn', '⌨', 'Start Learn'],
      ['flashcards', '▤', 'Start Flashcards'],
      ['quiz', '✓', 'Start Quiz'],
      ['match', '⇄', 'Start Match'],
    ].forEach(([mode, icon, label]) => {
      actions.push({
        icon: icon,
        label: label,
        hint: deck.name,
        run: () => startStudy(mode),
      });
    });
    actions.push({
      icon: '＋',
      label: 'Add card',
      hint: deck.name,
      run: addCard,
    });
  }

  actions.push(
    { icon: '+', label: 'New deck', hint: 'Create', run: createDeck },
    {
      icon: '▥',
      label: 'Progress dashboard',
      hint: 'Open',
      run: () => {
        showStats = true;
        showCommunity = false;
        render();
        const mainEl = document.getElementById('main'); if (mainEl) mainEl.scrollTop = 0;
      },
    },
    {
      icon: '◈',
      label: 'Community decks',
      hint: 'Browse shared decks',
      run: () => {
        showCommunity = true;
        showStats = false;
        render();
        loadCommunity(false);
        const mainEl = document.getElementById('main'); if (mainEl) mainEl.scrollTop = 0;
      },
    },
    { icon: '⚙', label: 'Settings', hint: 'Open', run: openSettings },
    { icon: '⌨', label: 'Keyboard shortcuts', hint: 'View', run: openShortcuts },
    { icon: '↧', label: 'Export backup', hint: 'JSON', run: exportDecks },
    { icon: '↥', label: 'Import backup', hint: 'JSON', run: () => { const f = document.getElementById('import-file'); if (f) f.click(); } },
    { icon: '◐', label: 'Toggle theme', hint: 'Light / dark', run: toggleTheme }
  );

  return actions;
}

function renderPalette(query) {
  const term = query.trim().toLowerCase();
  const results = [];

  paletteActions().forEach((action) => {
    const haystack = (action.label + ' ' + action.hint).toLowerCase();
    if (!term || haystack.indexOf(term) !== -1) {
      results.push({ type: 'action', icon: action.icon, label: action.label, hint: action.hint, run: action.run });
    }
  });

  state.decks.forEach((deck) => {
    if (results.length >= 24) return;
    const haystack = deck.name.toLowerCase();
    if (term && haystack.indexOf(term) === -1) return;
    results.push({
      type: 'deck',
      icon: '▤',
      label: deck.name,
      hint: deck.cards.length + ' card' + (deck.cards.length === 1 ? '' : 's') + ' · ' + deck.cards.filter(isDue).length + ' due',
      run: () => {
        state.activeDeckId = deck.id;
        showStats = false;
        activeTag = '';
        starredOnly = false;
        searchTerm = '';
        $('#search').value = '';
        save();
        render();
      },
    });
  });

  if (term) {
    let cardHits = 0;
    state.decks.forEach((deck) => {
      deck.cards.forEach((card) => {
        if (cardHits >= 8) return;
        const tags = cardTags(card).join(' ');
        const haystack = (card.front + ' ' + card.back + ' ' + tags).toLowerCase();
        if (haystack.indexOf(term) === -1) return;
        cardHits += 1;
        results.push({
          type: 'card',
          icon: '⌕',
          label: card.front,
          hint: deck.name + ' · ' + card.back,
          run: () => openCardFromPalette(deck, card),
        });
      });
    });
  }

  paletteItems = results;
  if (paletteIndex >= results.length) paletteIndex = Math.max(0, results.length - 1);

  const list = $('#palette-results');
  list.replaceChildren();

  if (!results.length) {
    list.append(el('p', 'palette-empty', 'No decks, cards or commands match “' + query.trim() + '”.'));
    return;
  }

  results.forEach((item, index) => {
    const button = el('button', 'palette-item' + (index === paletteIndex ? ' active' : ''));
    button.type = 'button';
    const icon = el('span', 'palette-item-icon', item.icon);
    const text = el('span', 'palette-item-text');
    text.append(el('strong', null, item.label), el('small', null, item.hint));
    button.append(icon, text, el('span', 'palette-item-hint', item.type === 'action' ? 'Run' : item.type === 'deck' ? 'Open' : 'Find'));
    button.addEventListener('click', () => runPaletteItem(index));
    list.append(button);
  });
}

function movePalette(delta) {
  if (!paletteItems.length) return;
  paletteIndex = (paletteIndex + delta + paletteItems.length) % paletteItems.length;
  const buttons = $$('#palette-results .palette-item');
  buttons.forEach((button, index) => button.classList.toggle('active', index === paletteIndex));
  const active = buttons[paletteIndex];
  if (active) active.scrollIntoView({ block: 'nearest' });
}

function runPaletteItem(index) {
  const item = paletteItems[index];
  if (!item) return;
  closePalette();
  window.setTimeout(() => {
    if (typeof item.run === 'function') item.run();
  }, 0);
}

function openCardFromPalette(deck, card) {
  state.activeDeckId = deck.id;
  showStats = false;
  showCommunity = false;
  activeTag = '';
  starredOnly = false;
  searchTerm = card.front;
  $('#search').value = searchTerm;
  save();
  render();
  window.setTimeout(() => {
    const row = document.querySelector('.card-row[data-card-id="' + card.id + '"]');
    if (row) {
      row.classList.add('flash');
      row.scrollIntoView({ block: 'center', behavior: 'smooth' });
      window.setTimeout(() => row.classList.remove('flash'), 1400);
    }
  }, 70);
}

function openShortcuts() {
  const rows = [
    ['Search or jump to anything', ['Ctrl', 'K']],
    ['Flip the card', ['Space', 'Enter']],
    ['Check your typed answer', ['Enter']],
    ['Grade a card', ['1', '2', '3', '4']],
    ['Undo the last grade', ['Ctrl', 'Z']],
    ['Star the current card', ['S']],
    ['Read the prompt aloud', ['R']],
    ['Exit a session', ['Esc']],
    ['Open this help', ['?']],
  ];
  const html =
    '<div class="shortcut-list">' +
    rows
      .map(
        ([label, keys]) =>
          '<div class="shortcut-row"><span>' +
          label +
          '</span><span class="shortcut-keys">' +
          keys.map((key) => '<kbd>' + key + '</kbd>').join('') +
          '</span></div>'
      )
      .join('') +
    '</div>';
  openModal({
    title: 'Keyboard shortcuts',
    bodyHTML: html,
    submitText: 'Got it',
    hideCancel: true,
    onSubmit: () => true,
  });
}

function speakCurrent() {
  if (!session) return;
  const card = currentCard();
  if (card) speakText(promptFor(card, session.reverse));
}

/* ------------------------------------------------------------------
   Events
   ------------------------------------------------------------------ */

function onKeyDown(event) {
  const paletteOpen = !$('#palette-backdrop').classList.contains('hidden');
  if (paletteOpen) {
    if (event.key === 'Escape') {
      event.preventDefault();
      closePalette();
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      movePalette(1);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      movePalette(-1);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      runPaletteItem(paletteIndex);
    }
    return;
  }

  const modalOpen = !$('#modal-backdrop').classList.contains('hidden');
  if (!modalOpen && (event.ctrlKey || event.metaKey) && String(event.key).toLowerCase() === 'k') {
    event.preventDefault();
    openPalette();
    return;
  }

  if (modalOpen) {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeModal();
    }
    return;
  }

  const active = document.activeElement;
  const typing = Boolean(
    active &&
      (active.tagName === 'INPUT' ||
        active.tagName === 'TEXTAREA' ||
        active.tagName === 'SELECT' ||
        active.isContentEditable)
  );

  if (!typing && event.key === '?') {
    event.preventDefault();
    openShortcuts();
    return;
  }

  if (event.key === 'Escape' && $('#app').classList.contains('sidebar-open')) {
    event.preventDefault();
    closeSidebar();
    return;
  }

  const statsOpen = !$('#stats-view').classList.contains('hidden');
  if (statsOpen && event.key === 'Escape') {
    event.preventDefault();
    showStats = false;
    render();
    return;
  }

  const studying = !$('#study').classList.contains('hidden');
  if (!studying) return;

  if (event.key === 'Escape') {
    event.preventDefault();
    closeStudy();
    return;
  }

  if ((event.ctrlKey || event.metaKey) && String(event.key).toLowerCase() === 'z') {
    const undoMode = undoState && undoState.sessionRef && undoState.sessionRef.mode;
    if (undoMode === 'learn' || undoMode === 'flashcards') {
      event.preventDefault();
      undoGrade();
    }
    return;
  }

  if (!session) return;

  if (session.mode === 'quiz') {
    if (!session.quiz || !session.quiz.answered) {
      const optionKeys = { '1': 0, '2': 1, '3': 2, '4': 3 };
      if (optionKeys[event.key] !== undefined) {
        event.preventDefault();
        answerQuiz(optionKeys[event.key]);
      }
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      nextQuiz();
    }
    return;
  }

  if (session.mode === 'match') return;

  if (!typing && String(event.key).toLowerCase() === 's') {
    const card = currentCard();
    if (card) {
      event.preventDefault();
      toggleStar(card);
    }
    return;
  }

  if (!typing && String(event.key).toLowerCase() === 'r') {
    event.preventDefault();
    speakCurrent();
    return;
  }

  if (!session.showBack) {
    if (session.mode === 'learn') return; // the answer form handles Enter
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      flipCard();
    }
    return;
  }

  const gradeFocused = Boolean(active && active.classList && active.classList.contains('grade'));

  if (session.mode === 'learn' && event.key === 'Enter' && !gradeFocused) {
    event.preventDefault();
    gradeCard(session.suggested || 'good');
    return;
  }

  const grades = { '1': 'again', '2': 'hard', '3': 'good', '4': 'easy' };
  if (grades[event.key]) {
    event.preventDefault();
    gradeCard(grades[event.key]);
  }
}

function wireEvents() {
  window.__bfAppWired = true;
  try { window.dispatchEvent(new Event('brainforge:ready')); } catch (e) { /* ignore */ }
  $('#new-deck-btn').addEventListener('click', createDeck);
  $('#empty-new-deck').addEventListener('click', createDeck);
  $('#empty-premade-btn').addEventListener('click', openPremadeDeck);
  $('#edit-deck-btn').addEventListener('click', renameDeck);
  $('#delete-deck-btn').addEventListener('click', deleteDeck);
  $('#add-card-btn').addEventListener('click', addCard);
  $('#bulk-btn').addEventListener('click', bulkAdd);
  $('#export-btn').addEventListener('click', exportDecks);
  $('#import-btn').addEventListener('click', () => $('#import-file').click());
  $('#import-file').addEventListener('change', onImportFile);
  $('#theme-btn').addEventListener('click', toggleTheme);
  $('#theme-btn-2').addEventListener('click', toggleTheme);
  $('#shortcuts-btn').addEventListener('click', openShortcuts);

  $('#sidebar-open').addEventListener('click', openSidebar);
  $('#sidebar-close').addEventListener('click', closeSidebar);
  $('#sidebar-scrim').addEventListener('click', closeSidebar);

  $('#palette-open').addEventListener('click', openPalette);
  $('#palette-open-2').addEventListener('click', openPalette);
  $('#palette-backdrop').addEventListener('click', (event) => {
    if (event.target === $('#palette-backdrop')) closePalette();
  });
  $('#palette-input').addEventListener('input', (event) => {
    paletteIndex = 0;
    renderPalette(event.target.value);
  });

  $$('.mode-card').forEach((button) => {
    button.addEventListener('click', () => startStudy(button.dataset.mode));
  });

  $('#reverse-toggle').addEventListener('change', (event) => {
    state.settings.reverse = event.target.checked;
    save();
    const deck = getDeck(state.activeDeckId);
    if (deck) renderDeck(deck);
    toast(state.settings.reverse ? 'Cards reversed' : 'Cards back to normal');
  });

  $('#star-filter').addEventListener('click', () => {
    starredOnly = !starredOnly;
    const deck = getDeck(state.activeDeckId);
    if (deck) renderDeck(deck);
  });

  $('#search').addEventListener('input', (event) => {
    searchTerm = event.target.value;
    const deck = getDeck(state.activeDeckId);
    if (deck) renderCards(deck);
  });

  $('#tag-filter').addEventListener('change', (event) => {
    activeTag = event.target.value;
    const deck = getDeck(state.activeDeckId);
    if (deck) renderDeck(deck);
  });

  $('#settings-btn').addEventListener('click', openSettings);
  $('#stats-btn').addEventListener('click', () => {
    showStats = !showStats;
    showCommunity = false;
    closeSidebar();
    render();
    if (showStats) $('#main').scrollTop = 0;
  });
  $('#stats-close').addEventListener('click', () => {
    showStats = false;
    render();
  });

  $('#community-btn').addEventListener('click', () => {
    showCommunity = !showCommunity;
    showStats = false;
    closeSidebar();
    render();
    if (showCommunity) {
      $('#main').scrollTop = 0;
      loadCommunity(false);
    }
  });
  $('#community-close').addEventListener('click', () => {
    showCommunity = false;
    render();
  });
  $('#community-refresh').addEventListener('click', () => { loadCommunity(true); });
  $('#community-search').addEventListener('input', (event) => {
    communityQuery = event.target.value || '';
    renderCommunity();
  });
  $('#publish-deck-btn').addEventListener('click', publishCurrentDeck);

  $('#study-close').addEventListener('click', closeStudy);
  $('#study-done-close').addEventListener('click', closeStudy);
  $('#study-again-btn').addEventListener('click', () => startStudy(lastStudyMode));
  $('#study-missed-btn').addEventListener('click', startMissed);
  $('#undo-grade').addEventListener('click', undoGrade);
  $('#undo-done-btn').addEventListener('click', undoGrade);
  $('#study-speak').addEventListener('click', speakCurrent);
  $('#study-star').addEventListener('click', () => {
    const card = currentCard();
    if (card) toggleStar(card);
  });
  $('#quiz-speak').addEventListener('click', speakCurrent);
  $('#quiz-next').addEventListener('click', nextQuiz);
  $('#answer-form').addEventListener('submit', (event) => {
    event.preventDefault();
    checkAnswer();
  });
  $('#dont-know-btn').addEventListener('click', dontKnow);
  $('#flashcard').addEventListener('click', () => {
    if (!session) return;
    if (session.mode === 'learn' && !session.showBack) {
      $('#answer-input').focus({ preventScroll: true });
      return;
    }
    flipCard();
  });

  $$('#study-actions .grade').forEach((button) => {
    button.addEventListener('click', () => gradeCard(button.dataset.grade));
  });

  $('#modal-cancel').addEventListener('click', closeModal);
  $('#modal-close').addEventListener('click', closeModal);
  $('#modal-backdrop').addEventListener('click', (event) => {
    if (event.target === $('#modal-backdrop')) closeModal();
  });

  $('#install-chip').addEventListener('click', installApp);

  // Account
  $$('#auth-screen [data-auth-tab]').forEach((btn) => {
    btn.addEventListener('click', () => showAuth(btn.dataset.authTab));
  });
  $('#auth-form').addEventListener('submit', handleAuthSubmit);
  $('#signout-btn').addEventListener('click', signOut);

  document.addEventListener('keydown', onKeyDown);
  window.addEventListener('beforeunload', () => {
    if (currentUser) save();
  });
}

/* ------------------------------------------------------------------
   Boot
   ------------------------------------------------------------------ */

async function init() {
  wireEvents();
  setupInstallPrompt();
  registerServiceWorker();

  // Always show something immediately (never a black screen).
  freshState();
  applyTheme();
  render();
  showAuth('signup');

  if (CLOUD_ENABLED && cloud) {
    try {
      const sessionResult = await Promise.race([
        cloud.auth.getSession(),
        new Promise((resolve) => setTimeout(() => resolve({ data: { session: null }, timedOut: true }), 5000)),
      ]);
      if (!(sessionResult && sessionResult.timedOut)) {
        const sessionUser = sessionResult && sessionResult.data && sessionResult.data.session ? sessionResult.data.session.user : null;
        if (sessionUser) {
          setCurrentUser({ id: sessionUser.id, email: sessionUser.email, name: displayUsername((sessionUser.email || '').split('@')[0]) });
          try { await Promise.race([load(), new Promise((resolve) => setTimeout(resolve, 7000))]); } catch (e) { console.warn('Load after restore failed.', e); }
          applyTheme();
          if (new URLSearchParams(location.search).get('view') === 'stats') showStats = true;
          render();
          hideAuth();
          if (firstRun || needsSave) save();
          return;
        }
      } else {
        console.warn('Session restore timed out.');
      }
    } catch (err) {
      console.warn('Could not restore cloud session.', err);
    }
    // No Supabase-client session found. Fall through to REST session restore
    // (covers the standalone sign-in handler and stale-cache cases).
  }

  // Restore a saved REST session (works with or without the Supabase JS library).
  if (CLOUD_CONFIG_OK) {
    try {
      const raw = localStorage.getItem('brainforge.cloud.session');
      const saved = raw ? JSON.parse(raw) : null;
      const user = saved && saved.user;
      const token = saved && saved.access_token;
      if (user && token && user.id) {
        // Quick token check (best effort). If network fails, still restore locally.
        let tokenOk = false;
        let tokenRejected = false;
        try {
          const res = await Promise.race([
            fetch(String(CLOUD_CFG.supabaseUrl).replace(/\/$/, '') + '/auth/v1/user', {
              headers: { 'apikey': CLOUD_CFG.supabaseAnonKey, 'Authorization': 'Bearer ' + token }
            }),
            new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 5000))
          ]);
          tokenOk = res.ok;
          tokenRejected = (res.status === 401 || res.status === 403);
        } catch (e) {
          tokenOk = true; // network/CORS hiccup or timeout: trust saved session
        }
        if (tokenOk) {
          cloudAccessToken = token;
          cloudRefreshToken = saved.refresh_token || null;
          setCurrentUser({ id: user.id, email: user.email || '', name: displayUsername(((user.email || '').split('@')[0]) || 'Account') });
          try { await Promise.race([load(), new Promise((resolve) => setTimeout(resolve, 7000))]); } catch (e) { console.warn('Load after restore failed.', e); }
          applyTheme();
          if (new URLSearchParams(location.search).get('view') === 'stats') showStats = true;
          render();
          hideAuth();
          if (firstRun || needsSave) save();
          return;
        } else if (tokenRejected) {
          localStorage.removeItem('brainforge.cloud.session');
        }
      }
    } catch (err) {
      console.warn('Could not restore REST session.', err);
    }
  }

  // Last-resort: if a session exists but restore above didn't complete, don't trap the user.
  try {
    const raw = localStorage.getItem('brainforge.cloud.session');
    const saved = raw ? JSON.parse(raw) : null;
    const user = saved && saved.user;
    const token = saved && saved.access_token;
    if (CLOUD_CONFIG_OK && user && token && user.id && !currentUser) {
      cloudAccessToken = token;
      cloudRefreshToken = saved.refresh_token || null;
      setCurrentUser({ id: user.id, email: user.email || '', name: displayUsername(((user.email || '').split('@')[0]) || 'Account') });
      try { await Promise.race([load(), new Promise((resolve) => setTimeout(resolve, 7000))]); } catch (e) { console.warn('Last-resort load failed.', e); }
      applyTheme();
      render();
      hideAuth();
      if (firstRun || needsSave) save();
      return;
    }
  } catch (e) { /* ignore */ }
}
init();









