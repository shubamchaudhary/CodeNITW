// One permanent document per Naukri job ID. firstSeen stays fixed across retries and browsers.
export const JOBS = "naukriJobs";
export const DAYS = "naukriDays";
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
    snippet: str(j.snippet, 400),
    applied: j.applied === true ? true : undefined,
    jd: str(j.jd, 12_000),
    status: scored ? "scored" : j.status === "collected" ? "collected" : j.status === "failed" ? "failed" : "pending",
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

// Validate before committing. A rejected or interrupted batch remains queued in the browser.
export async function upsertJobs(store, jobs, { summary = null, now = Date.now() } = {}) {
  const byId = new Map();
  let skipped = 0;
  for (const job of jobs) {
    const fields = jobFields(job);
    if (fields) byId.set(fields.id, fields);
    else skipped++;
  }
  const col = store.collection(JOBS);
  const refs = [...byId.keys()].map(id => col.doc(id));
  const day = trackerDay(now);
  await store.runTransaction(async tx => {
    const old = refs.length ? await tx.getAll(...refs) : [];
    for (const snap of old) {
      const job = byId.get(snap.id);
      const prev = snap.exists ? snap.data() : {};
      const firstSeen = prev.firstSeen || now;
      const data = { ...job, firstSeen, day: prev.day || trackerDay(firstSeen), updatedAt: now };
      if (prev.status === "scored" && job.status !== "scored") delete data.status;
      data.pendingDay = data.status === "pending" ? data.day : null;
      tx.set(snap.ref, data, { merge: true });
    }
    if (summary) {
      const run = { ...cleanSummary(summary), receivedAt: now, saved: refs.length };
      tx.set(store.collection("appCache").doc("radar"), { latestFinderRun: run }, { merge: true });
    }
  });
  return { saved: refs.length, scored: [...byId.values()].filter(j => j.status === "scored").length,
    skipped };
}

// Read compact cards directly, including older pending, failed and scored records.
// The document ID breaks ties when an entire batch has the same firstSeen.
export async function readOpenings(store, documentId, cursor, day = null, limit = 200) {
  let query = store.collection(JOBS)
    .select("title", "company", "location", "url", "apply", "applyUrl", "exp", "minYoe", "maxYoe",
      "salary", "payLo", "payHi", "postedTime", "firstSeen", "day", "tags", "snippet", "applied")
    .orderBy("firstSeen", "desc").orderBy(documentId, "desc");
  if (day) {
    const start = Date.parse(day + "T04:00:00+05:30");
    query = query.where("firstSeen", ">=", start).where("firstSeen", "<", start + DAY);
  }
  if (cursor) query = query.startAfter(cursor.time, cursor.id);
  const snap = await query.limit(limit + 1).get();
  const jobs = snap.docs.slice(0, limit).map(doc => ({ ...doc.data(), id: doc.id }));
  const last = jobs.at(-1);
  return { jobs, nextCursor: snap.size > limit ? last.firstSeen + ":" + last.id : null };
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
