// Shared persistence layer for Interview Prep, DSA Prep and the Planning page.
// localStorage is the single source of truth; the Planning page reads/writes the
// SAME completion + notes stores as the prep pages, so ticking a planned card or
// writing notes there stays in sync with the real page (and vice-versa).

import { getAuthState, requestSignIn, isSandbox } from "./authGate";

// The content catalogues and lookups by id live in ./catalog, so this store
// (loaded by the app shell) doesn't carry them.

export const KEYS = {
  IP_COMPLETED: "InterviewPrepCompleted",
  IP_NOTES: "InterviewPrepNotes",
  CS_COMPLETED: "CoreStackCompleted",
  CS_NOTES: "CoreStackNotes",
  CS_TIMESTAMPS: "CoreStackCheckedTimestamps",
  // Personal notes pinned to a passage of a topic's notes page, kept apart
  // from the note text so annotating never edits the markdown (or code).
  CS_ANNOTATIONS: "CoreStackAnnotations",
  // Which topics inside a note you've marked as learnt: { noteId: { key: at } }.
  CS_LEARNT: "CoreStackLearntSections",
  AI_COMPLETED: "AIStackCompleted",
  AI_NOTES: "AIStackNotes",
  AI_TIMESTAMPS: "AIStackCheckedTimestamps",
  AI_ANNOTATIONS: "AIStackAnnotations",
  AI_LEARNT: "AIStackLearntSections",
  // Projects (owner-only, like AI Stack): chapters on personal projects.
  PJ_COMPLETED: "ProjectsCompleted",
  PJ_NOTES: "ProjectsNotes",
  PJ_TIMESTAMPS: "ProjectsCheckedTimestamps",
  PJ_ANNOTATIONS: "ProjectsAnnotations",
  PJ_LEARNT: "ProjectsLearntSections",
  DSA_COMPLETED: "DSAPrepCompleted",
  DSA_NOTES: "DSAPrepNotes",
  DSA_TIMESTAMPS: "DSAPrepSolvedTimestamps",
  DSA_STARRED: "DSAPrepStarred",
  // HLD: the system design breakdowns, ticked as each one is done.
  HLD_COMPLETED: "HLDPrepCompleted",
  HLD_TIMESTAMPS: "HLDPrepDoneTimestamps",
  HLD_STARRED: "HLDPrepStarred",
  // JS · React · Node basics (owner-only): one map for all three question
  // banks, keyed by question id (js01, re01, nd01...).
  WB_COMPLETED: "WebBasicsCompleted",
  // Highlights on those answers: { questionId: [{ id, color, quote, prefix, suffix, ... }] }.
  WB_HIGHLIGHTS: "WebBasicsHighlights",
  // Your own notes under each answer: { questionId: { text, updatedAt } }.
  WB_NOTES: "WebBasicsNotes",
  // Your code for each Python exercise: { exerciseId: { code, updatedAt } }.
  WB_CODE: "WebBasicsCode",
  // Interview Kit checklists (behavioral, STAR, HR, design, Java, LogLens).
  IK_COMPLETED: "InterviewKitCompleted",
  IK_NOTES: "InterviewKitNotes",
  // When each finished topic or problem was last revised:
  // { "<source>:<id>": timestamp }. A revision counts for 30 days.
  REVISED: "RevisedTimestamps",
  PLAN_DAYS: "PlanningDays",
  // Time spent on plan cards, per day — see "Time log" below.
  TIME_LOG: "PlanningTimeLog",
  JOB_TRACKER: "JobTrackerState",
  POMO_STATE: "PlanningPomoState",
};

// A solve is permanent. DSA_TIMESTAMPS records *when* each problem was solved
// so the UI can show how long ago it was, but nothing ever un-solves it.

// ─── Per-account namespacing ──────────────────────────────────────────────────
// Every persisted value is stored under a key prefixed with the signed-in user's
// uid, so one account can never read another account's cached data on a shared
// browser. Set by the cloud-sync layer on sign-in; "anon" before login.
let activeUid = "anon";

export function getActiveUid() {
  return activeUid;
}

export function setActiveUid(uid) {
  const next = uid || "anon";
  if (next === activeUid) return;
  activeUid = next;
  // Pages were showing the previous account's (or a guest's empty) data: tell
  // every one of them to re-read from the new namespace.
  Object.values(KEYS).forEach((key) => emit(key, { account: true }));
}

function nsKey(base) {
  return `u:${activeUid}:${base}`;
}

// ─── Guests can read everything but change nothing ────────────────────────────
// Everything a person would expect to keep is refused for a guest; they're asked
// to sign in instead. That includes the Pomodoro timer: it belongs to the
// account, and follows it to every tab and device.
const USER_DATA = new Set(Object.values(KEYS));

// Writes made by the app itself (one-off migrations and backfills on page
// load) are refused silently for a guest — only a person's action should pop
// the sign-in prompt.
let quietDepth = 0;
export function quietly(fn) {
  quietDepth++;
  try {
    return fn();
  } finally {
    quietDepth--;
  }
}

function refuseGuestWrite(key) {
  if (!USER_DATA.has(key) || getAuthState() === "user" || isSandbox()) return false;
  if (quietDepth === 0 && getAuthState() === "guest") requestSignIn();
  // Pages update their own state right after calling the store; once that
  // handler has finished, have them re-read storage so the change visibly
  // doesn't stick (a ticked box un-ticks).
  setTimeout(() => emit(key, { blocked: true }), 0);
  return true;
}

// ─── Low-level JSON storage with a change event for live cross-page sync ──────
// Listeners get (key, info). info says where the change came from:
//   { ids, prev } a local save — ids are the entries that changed (null = all);
//                prev is the stored value before it
//   { remote }   the cloud-sync layer applied data from Firestore
//   { external } another tab of this browser wrote it (same localStorage)
//   { account }  the signed-in account changed — re-read everything
//   { blocked }  a guest's write was refused — re-read to undo it on screen
const listeners = new Set();

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit(key, info = {}) {
  listeners.forEach((fn) => {
    try {
      fn(key, info);
    } catch (_) {}
  });
}

const isMap = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// Which entries of a stored map differ between two versions. null means the
// value isn't a map, so treat the whole thing as changed.
export function changedIds(prev, next) {
  if (!isMap(prev) || !isMap(next)) return null;
  const ids = [];
  for (const id of new Set([...Object.keys(prev), ...Object.keys(next)])) {
    if (JSON.stringify(prev[id]) !== JSON.stringify(next[id])) ids.push(id);
  }
  return ids;
}

// Another tab wrote to the same localStorage: tell this tab's pages, so no
// tab keeps showing (and later saving back) an outdated copy.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    const prefix = `u:${activeUid}:`;
    if (e.key && e.key.startsWith(prefix)) emit(e.key.slice(prefix.length), { external: true });
  });
}

export function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(nsKey(key));
    return raw ? JSON.parse(raw) : fallback;
  } catch (_) {
    return fallback;
  }
}

export function saveJSON(key, value) {
  if (refuseGuestWrite(key)) return false;
  const prev = loadJSON(key, undefined);
  // A first save of a map counts as adding its entries, not replacing the
  // whole key — so it can't wipe entries another device already synced.
  const ids = changedIds(prev === undefined && isMap(value) ? {} : prev, value);
  if (ids && !ids.length) return; // nothing changed — don't wake sync or the UI
  localStorage.setItem(nsKey(key), JSON.stringify(value));
  // prev lets version history keep what an entry was before this save.
  emit(key, { ids, prev });
}

// Write a batch of remote (cloud) values into local storage and notify the UI.
// Used by the Firestore sync layer. Keys whose value is unchanged are skipped,
// so a snapshot that only confirms what we have doesn't re-render every page.
export function applyRemote(data) {
  if (!data) return;
  Object.entries(data).forEach(([key, value]) => {
    if (value === undefined) return;
    const next = JSON.stringify(value);
    try {
      if (localStorage.getItem(nsKey(key)) === next) return;
      localStorage.setItem(nsKey(key), next);
    } catch (_) {
      return;
    }
    emit(key, { remote: true });
  });
}

// (The retired Topics page's cards live in ./interviewCards; lookups by id
// for DSA, Core Stack and AI Stack are in ./catalog.)

// ─── Completion + notes accessors keyed by source ─────────────────────────────
// "interview" is the legacy Topics page: its store stays readable so days that
// already reference an interview card keep working, but nothing writes new ones.
function keysFor(source) {
  if (source === "dsa") return { completed: KEYS.DSA_COMPLETED, notes: KEYS.DSA_NOTES };
  if (source === "corestack") return { completed: KEYS.CS_COMPLETED, notes: KEYS.CS_NOTES };
  if (source === "aistack") return { completed: KEYS.AI_COMPLETED, notes: KEYS.AI_NOTES };
  if (source === "projects") return { completed: KEYS.PJ_COMPLETED, notes: KEYS.PJ_NOTES };
  // HLD keeps no notes: the breakdowns themselves live on HelloInterview.
  if (source === "hld") return { completed: KEYS.HLD_COMPLETED, notes: null };
  if (source === "webbasics") return { completed: KEYS.WB_COMPLETED, notes: null };
  if (source === "interviewkit") return { completed: KEYS.IK_COMPLETED, notes: KEYS.IK_NOTES };
  return { completed: KEYS.IP_COMPLETED, notes: KEYS.IP_NOTES };
}

export function isSourceComplete(source, id) {
  return !!loadJSON(keysFor(source).completed, {})[id];
}

export function getSourceNote(source, id) {
  return loadJSON(keysFor(source).notes, {})[id] || "";
}

// Annotations exist only on the full notes pages (Core Stack, AI Stack, Projects).
export function annotationsKey(source) {
  if (source === "corestack") return KEYS.CS_ANNOTATIONS;
  if (source === "aistack") return KEYS.AI_ANNOTATIONS;
  if (source === "projects") return KEYS.PJ_ANNOTATIONS;
  return null;
}

export function getAnnotations(source, id) {
  const key = annotationsKey(source);
  return (key && loadJSON(key, {})[id]) || [];
}

// "Learnt" marks for the topics inside a note, keyed by each topic heading.
export function learntKey(source) {
  if (source === "corestack") return KEYS.CS_LEARNT;
  if (source === "aistack") return KEYS.AI_LEARNT;
  if (source === "projects") return KEYS.PJ_LEARNT;
  return null;
}

export function getLearnt(source, id) {
  const key = learntKey(source);
  return (key && loadJSON(key, {})[id]) || {};
}

export function setLearnt(source, id, marks) {
  const key = learntKey(source);
  if (!key) return;
  const map = loadJSON(key, {});
  if (Object.keys(marks).length) map[id] = marks;
  else delete map[id];
  saveJSON(key, map);
}

export function setAnnotations(source, id, list) {
  const key = annotationsKey(source);
  if (!key) return;
  const map = loadJSON(key, {});
  if (list.length) map[id] = list;
  else delete map[id];
  saveJSON(key, map);
}

export function setSourceComplete(source, id, value) {
  const key = keysFor(source).completed;
  const map = loadJSON(key, {});
  map[id] = value;
  saveJSON(key, map);
  // Solving a DSA problem starts (or clears) its 45-day revisit timer.
  if (source === "dsa") {
    const ts = loadJSON(KEYS.DSA_TIMESTAMPS, {});
    if (value) ts[id] = Date.now();
    else delete ts[id];
    saveJSON(KEYS.DSA_TIMESTAMPS, ts);
  }
  // Core Stack records when a topic was ticked so the card can show its age.
  if (source === "corestack") {
    const ts = loadJSON(KEYS.CS_TIMESTAMPS, {});
    if (value) ts[id] = Date.now();
    else delete ts[id];
    saveJSON(KEYS.CS_TIMESTAMPS, ts);
  }
  // AI Stack, Projects and HLD, same idea, each its own store.
  const stampsKey =
    source === "aistack" ? KEYS.AI_TIMESTAMPS
    : source === "projects" ? KEYS.PJ_TIMESTAMPS
    : source === "hld" ? KEYS.HLD_TIMESTAMPS
    : null;
  if (stampsKey) {
    const ts = loadJSON(stampsKey, {});
    if (value) ts[id] = Date.now();
    else delete ts[id];
    saveJSON(stampsKey, ts);
  }
}

// ─── Revision ─────────────────────────────────────────────────────────────────
// Finishing a topic (or solving a problem) is permanent; revising it is not. A
// revision lasts REVISE_DAYS, then the item needs revising again. Something
// finished but never revised needs revising too — except on the day it was
// finished, when it's fresh.
export const REVISE_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const revisionId = (source, id) => `${source}:${id}`;

function completedStampsKey(source) {
  if (source === "dsa") return KEYS.DSA_TIMESTAMPS;
  if (source === "corestack") return KEYS.CS_TIMESTAMPS;
  if (source === "aistack") return KEYS.AI_TIMESTAMPS;
  if (source === "projects") return KEYS.PJ_TIMESTAMPS;
  if (source === "hld") return KEYS.HLD_TIMESTAMPS;
  return null;
}

// Was it finished today (the planning day, which starts at 5 AM IST)?
export function completedToday(source, id) {
  const key = completedStampsKey(source);
  const ts = key && loadJSON(key, {})[id];
  return !!ts && dateKey(new Date(ts)) === dateKey();
}

export function getRevisedAt(source, id) {
  return loadJSON(KEYS.REVISED, {})[revisionId(source, id)] || null;
}

// Days since the last revision (0 = today), or null if never revised.
export function revisedDaysAgo(source, id) {
  const ts = getRevisedAt(source, id);
  return ts ? Math.floor((Date.now() - ts) / DAY_MS) : null;
}

// Revised within the last REVISE_DAYS?
export function isRevisionFresh(source, id) {
  const ts = getRevisedAt(source, id);
  return !!ts && Date.now() - ts < REVISE_DAYS * DAY_MS;
}

// Mark it revised now, or take that back.
export function setRevised(source, id, value) {
  const map = loadJSON(KEYS.REVISED, {});
  const k = revisionId(source, id);
  if (value) map[k] = Date.now();
  else delete map[k];
  saveJSON(KEYS.REVISED, map);
}

// Where a finished-or-not item stands:
//   null       not finished yet
//   "learnt"   finished today
//   "revised"  finished before, revised within REVISE_DAYS
//   "revise"   finished before, not revised within REVISE_DAYS — due
export function revisionState(source, id) {
  if (!isSourceComplete(source, id)) return null;
  if (completedToday(source, id)) return "learnt";
  return isRevisionFresh(source, id) ? "revised" : "revise";
}

// How many days ago this Core Stack topic was ticked (0 = today), or null if it
// isn't ticked. Informational only — nothing ever expires a tick.
export function coreStackDaysSinceChecked(id) {
  return daysSinceStamp(KEYS.CS_TIMESTAMPS, id);
}

export function aiStackDaysSinceChecked(id) {
  return daysSinceStamp(KEYS.AI_TIMESTAMPS, id);
}

export function projectDaysSinceChecked(id) {
  return daysSinceStamp(KEYS.PJ_TIMESTAMPS, id);
}

export function hldDaysSinceDone(id) {
  return daysSinceStamp(KEYS.HLD_TIMESTAMPS, id);
}

export function setHldStarred(id, value) {
  const map = loadJSON(KEYS.HLD_STARRED, {});
  map[id] = value;
  saveJSON(KEYS.HLD_STARRED, map);
}

function daysSinceStamp(key, id) {
  const ts = loadJSON(key, {})[id];
  if (!ts) return null;
  return Math.floor((Date.now() - ts) / (24 * 60 * 60 * 1000));
}

// ─── DSA solve history + starring ─────────────────────────────────────────────
export function getDsaTimestamps() {
  return loadJSON(KEYS.DSA_TIMESTAMPS, {});
}

// How many days ago this problem was solved (0 = today), or null if it isn't
// solved / predates timestamp tracking. Purely informational — a solve never
// expires, this just tells you how stale your last attempt is.
export function dsaDaysSinceSolved(id) {
  const ts = loadJSON(KEYS.DSA_TIMESTAMPS, {})[id];
  if (!ts) return null;
  return Math.floor((Date.now() - ts) / (24 * 60 * 60 * 1000));
}

export function isDsaStarred(id) {
  return !!loadJSON(KEYS.DSA_STARRED, {})[id];
}

export function setDsaStarred(id, value) {
  const map = loadJSON(KEYS.DSA_STARRED, {});
  map[id] = value;
  saveJSON(KEYS.DSA_STARRED, map);
}

// Backfill a solve timestamp for anything ticked before timestamps existed (or
// whose timestamp the old 45-day expiry deleted), so those rows can still show
// a "solved N days ago" age instead of nothing. Runs once per load; cheap.
export function backfillDsaTimestamps() {
  const completed = loadJSON(KEYS.DSA_COMPLETED, {});
  const ts = loadJSON(KEYS.DSA_TIMESTAMPS, {});
  let changed = false;
  for (const [id, done] of Object.entries(completed)) {
    if (done && !ts[id]) {
      ts[id] = Date.now();
      changed = true;
    }
  }
  // Runs by itself on page load, so for a guest it's refused without a prompt.
  if (changed) quietly(() => saveJSON(KEYS.DSA_TIMESTAMPS, ts));
  return changed;
}

// A problem re-keyed to its correct LeetCode slug keeps its solve: a solve
// (and its date) on the old id is copied to the new one. The old entry is
// left as it was, so nothing is ever deleted. Runs once per load; cheap.
export function migrateDsaAliases(aliases) {
  const completed = loadJSON(KEYS.DSA_COMPLETED, {});
  const ts = loadJSON(KEYS.DSA_TIMESTAMPS, {});
  let changed = false;
  for (const [from, to] of Object.entries(aliases || {})) {
    if (completed[from] && !completed[to]) {
      completed[to] = true;
      if (ts[from] && !ts[to]) ts[to] = ts[from];
      changed = true;
    }
  }
  if (changed) {
    quietly(() => {
      saveJSON(KEYS.DSA_COMPLETED, completed);
      saveJSON(KEYS.DSA_TIMESTAMPS, ts);
    });
  }
  return changed;
}

export function setSourceNote(source, id, value) {
  const key = keysFor(source).notes;
  const map = loadJSON(key, {});
  map[id] = value;
  saveJSON(key, map);
}

// ─── One-time migration from the old Personal Plan progress ───────────────────
// The DSA set was curated from the Personal Plan, so titles match exactly. We
// map the old (device-local, name-keyed) solved/starred maps onto the new DSA
// slug ids and merge them into the signed-in account (so they then cloud-sync).
const LEGACY_SOLVED_KEY = "PersonalDSASolvedQuestions";
const LEGACY_STARRED_KEY = "PersonalDSAStarredQuestions";
const MIGRATED_FLAG = "PersonalPlanMigrated";

function rawGet(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

export function hasLegacyPersonalPlanData() {
  const solved = rawGet(LEGACY_SOLVED_KEY) || {};
  const starred = rawGet(LEGACY_STARRED_KEY) || {};
  return Object.values(solved).some(Boolean) || Object.values(starred).some(Boolean);
}

export function isPersonalPlanMigrated() {
  return !!loadJSON(MIGRATED_FLAG, false);
}

export function dismissPersonalPlanImport() {
  saveJSON(MIGRATED_FLAG, true);
}

// `problems`: the DSA problem list, passed in by the DSA page so this store
// doesn't load it.
export function migratePersonalPlanProgress(problems) {
  const oldSolved = rawGet(LEGACY_SOLVED_KEY) || {};
  const oldStarred = rawGet(LEGACY_STARRED_KEY) || {};
  const byTitle = {};
  problems.forEach((p) => {
    byTitle[p.title] = p.id;
  });

  const completed = loadJSON(KEYS.DSA_COMPLETED, {});
  const timestamps = loadJSON(KEYS.DSA_TIMESTAMPS, {});
  const starred = loadJSON(KEYS.DSA_STARRED, {});
  const now = Date.now();
  let count = 0;

  Object.entries(oldSolved).forEach(([title, val]) => {
    const id = byTitle[title];
    if (val && id && !completed[id]) {
      completed[id] = true;
      timestamps[id] = now;
      count += 1;
    }
  });
  Object.entries(oldStarred).forEach(([title, val]) => {
    const id = byTitle[title];
    if (val && id) starred[id] = true;
  });

  saveJSON(KEYS.DSA_COMPLETED, completed);
  saveJSON(KEYS.DSA_TIMESTAMPS, timestamps);
  saveJSON(KEYS.DSA_STARRED, starred);
  saveJSON(MIGRATED_FLAG, true);
  return count;
}

// ─── Date helpers for the planning timeline ───────────────────────────────────
// Day boundary is 5:00 AM IST (UTC+5:30), not midnight. If the current IST time
// is before 5 AM, the active "planning day" is still the previous calendar date.
export function dateKey(d = new Date()) {
  const utc = d.getTime() + d.getTimezoneOffset() * 60000;
  const ist = new Date(utc + 5.5 * 3600000);
  if (ist.getHours() < 5) ist.setDate(ist.getDate() - 1);
  const y = ist.getFullYear();
  const m = String(ist.getMonth() + 1).padStart(2, "0");
  const day = String(ist.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

// Pure calendar arithmetic on a "YYYY-MM-DD" key. The 5 AM boundary above is
// only for turning *the current time* into a planning day; it must not run
// here — a key's local midnight is before 5 AM in IST, so it used to be pushed
// back a day: +1 returned the same day ("Tomorrow" moved nothing) and -1 went
// back two. UTC keeps the arithmetic free of timezones and DST.
export function addDays(key, delta) {
  const [y, m, d] = key.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${dt.getUTCFullYear()}-${mm}-${dd}`;
}

export function prettyDate(key) {
  const [y, m, d] = key.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function relativeLabel(key) {
  const today = dateKey();
  if (key === today) return "Today";
  if (key === addDays(today, -1)) return "Yesterday";
  if (key === addDays(today, 1)) return "Tomorrow";
  const diff = Math.round(
    (new Date(key) - new Date(today)) / (1000 * 60 * 60 * 24)
  );
  return diff < 0 ? `${-diff} days ago` : `In ${diff} days`;
}

// ─── Planning days CRUD ───────────────────────────────────────────────────────
// PLAN_DAYS shape: { "YYYY-MM-DD": [ planItem, ... ] }
// planItem: { uid, source: "interview"|"dsa"|"custom", refId?, title, meta?,
//             completed?(custom only), notes?(custom only) }
export function getDay(key) {
  return loadJSON(KEYS.PLAN_DAYS, {})[key] || [];
}

export function setDay(key, items) {
  const all = loadJSON(KEYS.PLAN_DAYS, {});
  all[key] = items;
  saveJSON(KEYS.PLAN_DAYS, all);
}

export function getAllDayKeys() {
  return Object.keys(loadJSON(KEYS.PLAN_DAYS, {})).sort().reverse();
}

// ─── Add-to-a-day helpers ─────────────────────────────────────────────────────
// Used by the prep pages so a problem can be pushed straight onto a plan day
// without going to the Planning page and searching for it. Writes through
// setDay, so the Planning page's PLAN_DAYS subscription picks it up live.
export function planItemUid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// Is this interview/dsa item already on that day? (custom items have no refId)
export function isPlanned(key, source, refId) {
  return getDay(key).some((i) => i.source === source && i.refId === refId);
}

// Adds unless the same source+refId is already there. Returns whether it added.
export function addToPlanDay(key, item) {
  const items = getDay(key);
  if (item.source !== "custom" && items.some((i) => i.source === item.source && i.refId === item.refId)) {
    return false;
  }
  setDay(key, [...items, item]);
  return true;
}

// Change a planned card's time estimate (the focus clock's minutes editor).
export function setPlanItemMinutes(key, uid, minutes) {
  const items = getDay(key);
  if (!items.some((i) => i.uid === uid)) return;
  setDay(key, items.map((i) => (i.uid === uid ? { ...i, estimatedMinutes: minutes } : i)));
}

export function removeFromPlanDay(key, source, refId) {
  const items = getDay(key);
  const next = items.filter((i) => !(i.source === source && i.refId === refId));
  if (next.length === items.length) return false;
  setDay(key, next);
  return true;
}

// ─── Time log ─────────────────────────────────────────────────────────────────
// Time spent is kept per day, apart from the plan cards. So moving a card to
// tomorrow leaves today's time on today, removing a card keeps the time it
// got, and a card planned again later still knows its total.
// TIME_LOG shape: { "YYYY-MM-DD|<target>": { day, target, source, title, sec, subs? } }
//   target — the card across days: a catalog item by its refId, a custom card
//            by its uid (which it keeps when moved)
//   subs   — how much of sec went to each of a custom card's sub-tasks
export function timeTarget(item) {
  return `${item.source}:${item.source === "custom" ? item.uid : item.refId}`;
}

export function getTimeLog() {
  return loadJSON(KEYS.TIME_LOG, {});
}

function newTimeEntry(day, item) {
  return { day, target: timeTarget(item), source: item.source, title: item.title, sec: 0 };
}

// Add time spent on a card (or one of its sub-tasks) on a day.
export function addTime(day, item, sec, subUid = null) {
  sec = Math.round(sec);
  if (!(sec > 0)) return;
  const log = getTimeLog();
  const id = `${day}|${timeTarget(item)}`;
  const entry = log[id] || newTimeEntry(day, item);
  const next = { ...entry, title: item.title, sec: entry.sec + sec };
  if (subUid) next.subs = { ...entry.subs, [subUid]: ((entry.subs || {})[subUid] || 0) + sec };
  saveJSON(KEYS.TIME_LOG, { ...log, [id]: next });
}

// Correct a day's time on one card. 0 removes it.
export function setDayTime(day, target, sec) {
  const log = getTimeLog();
  const id = `${day}|${target}`;
  const entry = log[id];
  if (!entry) return;
  const next = { ...log };
  if (sec > 0) {
    next[id] = { ...entry, sec };
    // The sub-task split can't add up to more than the card's time.
    const split = Object.values(entry.subs || {}).reduce((a, b) => a + b, 0);
    if (split > sec) {
      next[id].subs = Object.fromEntries(Object.entries(entry.subs).map(([k, v]) => [k, Math.floor((v * sec) / split)]));
    }
  } else {
    delete next[id];
  }
  saveJSON(KEYS.TIME_LOG, next);
}

// Plan cards used to carry their own spentSeconds (so the time moved and was
// deleted with them). Move any such time into the log, on the day the card is
// on now, and strip it from the cards. Taking the larger of the card's and the
// log's time makes a second run (another device's stale copy) harmless.
export function migrateCardTime() {
  const days = loadJSON(KEYS.PLAN_DAYS, {});
  const log = getTimeLog();
  let found = false;
  const nextDays = {};
  for (const [day, items] of Object.entries(days)) {
    nextDays[day] = (items || []).map((item) => {
      const subs = item.subItems || [];
      if (!item.spentSeconds && !subs.some((s) => s.spentSeconds)) return item;
      found = true;
      const id = `${day}|${timeTarget(item)}`;
      const entry = log[id] || newTimeEntry(day, item);
      const split = { ...entry.subs };
      for (const s of subs) if (s.spentSeconds) split[s.uid] = Math.max(split[s.uid] || 0, s.spentSeconds);
      const sec = (item.spentSeconds || 0) + subs.reduce((a, s) => a + (s.spentSeconds || 0), 0);
      log[id] = { ...entry, sec: Math.max(entry.sec, sec), ...(Object.keys(split).length && { subs: split }) };
      const { spentSeconds, ...rest } = item;
      return subs.length ? { ...rest, subItems: subs.map(({ spentSeconds: _, ...s }) => s) } : rest;
    });
  }
  if (!found) return;
  quietly(() => {
    if (saveJSON(KEYS.TIME_LOG, log) !== false) saveJSON(KEYS.PLAN_DAYS, nextDays);
  });
}

// Build the plan item for a Core Stack topic — the estimate is the topic's own
// watch time, so a planned day adds up to something real.
export function coreStackPlanItem(topic) {
  return {
    uid: planItemUid(),
    source: "corestack",
    refId: topic.id,
    title: topic.title,
    meta: topic.priority,
    estimatedMinutes: topic.minutes || 30,
  };
}

// Build the plan item for an AI Stack topic — like a Core Stack topic, the
// estimate is its own watch time, and the link is its first linked resource.
export function aiStackPlanItem(topic) {
  return {
    uid: planItemUid(),
    source: "aistack",
    refId: topic.id,
    title: topic.title,
    meta: topic.priority,
    link: (topic.resources || []).find((r) => r.url)?.url,
    estimatedMinutes: topic.minutes || 30,
  };
}

// Build the plan item for a Projects chapter.
export function projectPlanItem(topic) {
  return {
    uid: planItemUid(),
    source: "projects",
    refId: topic.id,
    title: topic.title,
    meta: topic.sectionLabel,
    estimatedMinutes: 45,
  };
}

// Build the plan item for a DSA problem — one shape, shared by every caller.
export function dsaPlanItem(problem, topic) {
  return {
    uid: planItemUid(),
    source: "dsa",
    refId: problem.id,
    title: problem.title,
    meta: problem.topic || topic || "",
    link: problem.link,
    estimatedMinutes: 25,
  };
}
