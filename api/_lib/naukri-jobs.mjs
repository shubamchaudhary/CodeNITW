// The Naukri job finder's database (v2, 2026-12-03): every job the finder admits is a Firestore
// document, from the moment its JD is read, whatever happens to the browser that read it.
//
//   naukriJobs/{naukriId}   one job: the listing, its JD text, status ("pending" until the LLM
//                           scored it, then "scored"), the two scores, the list it went to, the
//                           model's reason and skills, the model, when it was first seen.
//   naukriDays/{YYYY-MM-DD} one tracker day (4am to 4am IST, by when the job was first seen): the
//                           day's scored jobs in short form, highest score first, at most DAY_TOP
//                           per list, plus each browser's latest run summary. The site reads this
//                           one document per day (one Firestore read), never the whole collection.
//
// Writes: a job is written when its JD is read (pending) and again when it's scored, in batches,
// and each batch updates its day document in a transaction. Docs are kept KEEP_DAYS days.
export const JOBS = "naukriJobs";
export const DAYS = "naukriDays";
export const KEEP_DAYS = 30;
export const DAY_TOP = 400; // per list, in the day document (the site shows the top 200)
export const MAX_BATCH = 100;
const DAY = 86_400_000;
const IST = 330 * 60_000;
const DAY_SHIFT = IST - 4 * 3_600_000;
export const trackerDay = (ms) => new Date(ms + DAY_SHIFT).toISOString().slice(0, 10);
export const isDay = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

const str = (v, max) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const score = (v) => (Number.isInteger(v) && v >= 1 && v <= 100 ? v : undefined);
const words = (a) => (Array.isArray(a) ? a.map((x) => str(x, 60)).filter(Boolean).slice(0, 8) : undefined);
const webUrl = (v) => (typeof v === "string" && /^https:\/\/[^\s]+$/.test(v) ? v.slice(0, 600) : undefined);
const cleanId = (v) => (typeof v === "string" && /^[A-Za-z0-9_-]{4,40}$/.test(v) ? v : null);
const drop = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

/** One job from the finder → the fields stored (each a sane size), or null when it isn't one. */
export function jobFields(j) {
  const id = cleanId(j?.id);
  if (!id) return null;
  const scored = j.status === "scored";
  const s = scored && j.score && typeof j.score === "object" ? j.score : null;
  const backend = score(s?.backend);
  const ai = score(s?.ai);
  if (scored && (backend == null || ai == null)) return null;
  const list = s?.list === "ai" || s?.list === "backend" ? s.list : ai > backend ? "ai" : "backend";
  return drop({
    id,
    title: str(j.title, 200),
    company: str(j.company, 120),
    location: str(j.location, 160),
    url: webUrl(j.url),
    apply: j.apply === "company" || j.apply === "naukri" ? j.apply : undefined,
    applyUrl: webUrl(j.applyUrl),
    exp: str(j.exp, 40),
    minYoe: num(j.minYoe),
    maxYoe: num(j.maxYoe),
    salary: str(j.salary, 80),
    payLo: num(j.payLo),
    payHi: num(j.payHi),
    postedTime: num(j.postedTime),
    posted: str(j.posted, 40),
    rating: num(j.rating),
    tags: words(j.tags),
    jd: str(j.jd, 12_000),
    status: scored ? "scored" : j.status === "failed" ? "failed" : "pending",
    error: str(j.error, 200),
    browser: str(j.browser, 20),
    scope: str(j.scope, 10),
    ...(scored && {
      backend,
      ai,
      list,
      score: list === "ai" ? ai : backend,
      reason: str(s.reason, 300),
      matched: words(s.matched) || [],
      missing: words(s.missing) || [],
      model: str(s.model, 60),
      scoredAt: num(s.t) || Date.now(),
    }),
  });
}

/** A scored job in its day document: short keys, no JD. */
export function dayEntry(d) {
  return drop({
    t: d.title, c: d.company, l: d.location, u: d.url, a: d.apply, au: d.applyUrl, e: d.exp, y0: d.minYoe, y1: d.maxYoe,
    s: d.salary, p: d.postedTime, r: d.rating, b: d.backend, i: d.ai, L: d.list, sc: d.score, why: d.reason,
    m: d.matched, x: d.missing, md: d.model, f: d.firstSeen,
  });
}

/** Only the DAY_TOP best of each list stay in a day document. */
export function trimDay(jobs) {
  const out = {};
  for (const list of ["backend", "ai"]) {
    Object.entries(jobs)
      .filter(([, e]) => e.L === list)
      .sort(([, a], [, b]) => (b.sc || 0) - (a.sc || 0) || (b.p || 0) - (a.p || 0))
      .slice(0, DAY_TOP)
      .forEach(([id, e]) => { out[id] = e; });
  }
  return out;
}

/**
 * The finder's batch: each job created or updated, then the day documents. A scored job is never
 * turned back into a pending one (two browsers may send the same job), and an empty JD never
 * replaces a stored one. → { saved, scored, skipped, days }
 */
export async function upsertJobs(store, jobs, { summary = null, now = Date.now() } = {}) {
  const byId = new Map();
  let skipped = 0;
  for (const j of (Array.isArray(jobs) ? jobs : []).slice(0, MAX_BATCH)) {
    const f = jobFields(j);
    if (f) byId.set(f.id, f);
    else skipped += 1;
  }
  const col = store.collection(JOBS);
  const refs = [...byId.keys()].map((id) => col.doc(id));
  const old = refs.length ? await store.getAll(...refs) : [];
  const batch = store.batch();
  const toDays = new Map(); // day → { id: entry }
  let scored = 0;
  old.forEach((snap, i) => {
    const f = byId.get(refs[i].id);
    const prev = snap.exists ? snap.data() : null;
    const firstSeen = prev?.firstSeen || now;
    const day = prev?.day || trackerDay(firstSeen);
    // pendingDay: set while it waits for a score, so pendingJobs() finds it with one plain query.
    let data = { ...f, day, firstSeen, updatedAt: now, pendingDay: f.status === "pending" ? day : null };
    if (prev?.status === "scored" && f.status !== "scored") {
      // Already scored (by this browser or the other one): keep the score, refresh the listing.
      const { status, error, pendingDay, ...listing } = data;
      data = listing;
    }
    if (!f.jd && prev?.jd) delete data.jd;
    batch.set(refs[i], data, { merge: true });
    if (f.status === "scored") {
      scored += 1;
      if (!toDays.has(day)) toDays.set(day, {});
      toDays.get(day)[f.id] = dayEntry({ ...prev, ...data });
    }
  });
  if (refs.length) await batch.commit();

  const today = trackerDay(now);
  if (summary && !toDays.has(today)) toDays.set(today, {});
  for (const [day, entries] of toDays) {
    const ref = store.collection(DAYS).doc(day);
    await store.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const cur = snap.exists ? snap.data() : {};
      const merged = trimDay({ ...(cur.jobs || {}), ...entries });
      const counts = { backend: 0, ai: 0 };
      for (const e of Object.values(merged)) counts[e.L] += 1;
      const runs = { ...(cur.runs || {}) };
      if (summary && day === today) runs[`${str(summary.browser, 20) || "browser"}-${str(summary.scope, 10) || "both"}`] = { ...cleanSummary(summary), receivedAt: now };
      tx.set(ref, { day, updatedAt: now, counts, jobs: merged, runs });
    });
  }
  return { saved: byId.size, scored, skipped, days: [...toDays.keys()] };
}

/** What a run summary may hold (numbers and short strings only). */
function cleanSummary(s) {
  const out = {};
  for (const [k, v] of Object.entries(s || {}).slice(0, 40)) {
    if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
    else if (typeof v === "string") out[k] = v.slice(0, 200);
    else if (v && typeof v === "object" && !Array.isArray(v)) {
      out[k] = Object.fromEntries(Object.entries(v).slice(0, 30).filter(([, x]) => typeof x === "number" || typeof x === "string").map(([a, x]) => [a.slice(0, 80), typeof x === "string" ? x.slice(0, 200) : x]));
    }
  }
  return out;
}

/** Jobs whose JD is stored but that have no score yet (a browser lost its queue, or ran out of quota). */
export async function pendingJobs(store, { now = Date.now(), limit = 400, days = 3 } = {}) {
  const recent = Array.from({ length: Math.min(10, Math.max(1, days)) }, (_, i) => trackerDay(now - i * DAY));
  const snap = await store.collection(JOBS).where("pendingDay", "in", recent).limit(Math.min(800, limit)).get();
  return snap.docs.map((d) => d.data()).filter((d) => d.status === "pending" && d.jd);
}

/** The last `n` tracker days' documents, newest first (n reads). */
export async function readDays(store, { now = Date.now(), n = 3, day = null } = {}) {
  const list = isDay(day) ? [day] : Array.from({ length: Math.min(7, Math.max(1, n)) }, (_, i) => trackerDay(now - i * DAY));
  const snaps = await store.getAll(...list.map((d) => store.collection(DAYS).doc(d)));
  return snaps.map((s, i) => (s.exists ? s.data() : { day: list[i], jobs: {}, counts: { backend: 0, ai: 0 }, runs: {} }));
}

/** Docs older than KEEP_DAYS go (at most 400 a call; called once a day by the first upload). */
export async function pruneJobs(store, now = Date.now()) {
  const cut = now - KEEP_DAYS * DAY;
  const snap = await store.collection(JOBS).where("firstSeen", "<", cut).limit(400).get();
  if (!snap.size) return 0;
  const batch = store.batch();
  snap.docs.forEach((d) => batch.delete(d.ref));
  await batch.commit();
  const days = await store.collection(DAYS).where("day", "<", trackerDay(cut)).limit(50).get();
  if (days.size) {
    const b = store.batch();
    days.docs.forEach((d) => b.delete(d.ref));
    await b.commit();
  }
  return snap.size;
}
