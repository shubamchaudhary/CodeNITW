// The AI rating: the background part (the rules are in rate-lib.js).
//
// The job finder keeps the parser's top jobs per list and sends them to your site. Each one also
// waits here for a rating: an LLM on Groq reads its JD against your resume, rate-lib.js turns the
// answer into a 1–100 rating, and the job goes to your site again with it. It runs alongside a
// finder run (a few calls at a time, best-ranked job first) and keeps going for a few minutes after
// the run's sweep ends; "Rate waiting jobs now" in the settings runs it on its own.
//
// Keys: the same kind DeepLogLens uses (Groq, several, one per line in the settings). Each call
// starts at the next key in turn; a key that Groq says is at its limit rests until Groq says it may
// go again (retry-after, or its remaining tokens per minute), and one Groq rejects is left out.
// The keys stay in this browser (storage.local) and are only ever sent to api.groq.com. Your
// resumes come from resume.local.json next to this file (made from your PDFs by
// naukri-refresher-dev/make-job-profile.mjs, without your name and contact lines; git never sees it).

import { auditSave } from './audit.js';
import { payKey, confidentPay } from './pay-lib.js';
import { RATE, profileSummary, buildInput, requestBody, payRequestBody, firstJson, payFromAnswer, dbgOf, normText, outputText, usageOf, scoreRating, rateHash, keyHint, parseWait, scrub } from './rate-lib.js';
import { byParser, RULES_VERSION } from './jobs-lib.js';
import { withinFinderWeek } from './finder-window.js';
import { scoreRequest, parseScore, JD_CHARS, SCORE_MODELS } from './score-lib.js';

const ext = globalThis.browser ?? globalThis.chrome;
export const GROQ_MATCH = 'https://api.groq.com/*';
const QK = 'jobsRateQ';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/** Your two resumes for the rating, or null when resume.local.json isn't there (or the test knob's). */
export async function loadResumes(dev = {}) {
  let r = null;
  if (dev && dev.resume && typeof dev.resume === 'object') r = { ...dev.resume, from: 'test' };
  else {
    try {
      const res = await fetch(ext.runtime.getURL('resume.local.json'));
      if (res.ok) r = await res.json();
    } catch { r = null; }
  }
  if (!r || typeof r.sde !== 'string' || typeof r.genai !== 'string' || r.sde.length < 200 || r.genai.length < 200) return null;
  return { sde: r.sde, genai: r.genai, generated: r.generated || null, from: r.from || 'file', hash: { backend: rateHash(r.sde), ai: rateHash(r.genai), finder: rateHash(JSON.stringify([RULES_VERSION, r.sde, r.genai])) } };
}
export { payKey }; // a company's key in the pay cache and the pay database (pay-lib.js)

export async function hasGroqAccess() {
  return ext.permissions.contains({ origins: [GROQ_MATCH] }).catch(() => false);
}

/**
 * One rating request on one key. → { ok:true, answer, usage, limits } or { ok:false, kind, msg, wait?, limits? }
 * where kind is key (Groq rejected this key), rate (this key is at a limit: rest `wait` ms), model
 * (Groq doesn't serve the model), answer (not the JSON asked for), big (too large for the key's
 * per-minute budget), transient (network, timeout, 5xx) or bad (any other refusal).
 */
export async function callGroq({ key, model, input, profile = 'backend', body = null, json = true, timeoutMs = RATE.timeoutMs }) {
  let res;
  try {
    res = await fetch(`${RATE.api}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify(body || requestBody({ model, input, profile })),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    return { ok: false, kind: 'transient', msg: `couldn't reach Groq (${e && e.name === 'TimeoutError' ? 'no answer in time' : scrub(e && e.message)})` };
  }
  const h = (n) => res.headers.get(n);
  // x-ratelimit-*-requests are per day, x-ratelimit-*-tokens per minute (console.groq.com/docs/rate-limits).
  const limits = {
    requestsLeft: num(h('x-ratelimit-remaining-requests')), requestsReset: parseWait(h('x-ratelimit-reset-requests')),
    tokensLeft: num(h('x-ratelimit-remaining-tokens')), tokensReset: parseWait(h('x-ratelimit-reset-tokens')),
  };
  const j = await res.json().catch(() => null);
  const e = (j && j.error) || {};
  const said = scrub(typeof e === 'string' ? e : e.message || (j && j.message) || '');
  const code = String(e.code || e.type || '');
  const tail = said ? `: ${said}` : '';
  if (res.status === 401 || res.status === 403) return { ok: false, kind: 'key', msg: `Groq rejected a key (${res.status}${tail})` };
  if (res.status === 429) {
    const day = /per day|\(RPD\)|\(TPD\)/i.test(said);
    const m = said.match(/try again in ([0-9hms.]+)/i);
    const wait = parseWait(h('retry-after')) ?? (m && parseWait(m[1].replace(/\.$/, ''))) ?? (day ? 3_600_000 : 60_000);
    return { ok: false, kind: 'rate', wait, day, limits, msg: `a key is at Groq's ${day ? 'daily' : 'per-minute'} limit` };
  }
  if (res.status === 413) return { ok: false, kind: 'big', msg: 'the request is larger than a key may send in a minute' };
  if (res.status === 404 || /model_not_found|model_decommissioned|does not exist|decommissioned/i.test(`${code} ${said}`)) {
    return { ok: false, kind: 'model', msg: `Groq doesn't serve the model "${model}" (${res.status}${tail})` };
  }
  if (res.status === 400 && /json_validate_failed|schema|json/i.test(`${code} ${said}`)) return { ok: false, kind: 'answer', msg: `the model's JSON didn't hold up (${said || code})`, raw: typeof e.failed_generation === 'string' ? e.failed_generation : '' };
  if (res.status >= 500) return { ok: false, kind: 'transient', msg: `Groq answered ${res.status}` };
  if (!res.ok) return { ok: false, kind: 'bad', msg: `Groq refused the request (${res.status}${tail})` };
  const usage = usageOf(j);
  const raw = outputText(j);
  if (!json) return { ok: true, raw, usage, limits };
  let answer = null;
  try { answer = JSON.parse(raw); } catch { answer = null; }
  if (!answer || typeof answer !== 'object') return { ok: false, kind: 'answer', msg: "the model's answer wasn't the JSON asked for", usage, limits, raw };
  return { ok: true, answer, raw, usage, limits };
}

/**
 * The keys, taken in turn, each kept under 70% of Groq's free limits (RATE.keyLimits, keyShare):
 *   - a minute's requests and tokens, by its own count (the last 60 s) and by Groq's headers, which
 *     cover every browser using the key: under 30% left, it rests until Groq's reset;
 *   - a day's requests and tokens, by its own count (`ledger`, the day's tally per key) and by
 *     Groq's daily request count: past 70%, it's done for the day.
 * A key that hasn't answered yet gets one call at a time, so a bad key costs one call. A key Groq
 * rejects is left out (the worker sets that).
 */
export function keyPool(keys, start = Math.floor(Math.random() * Math.max(1, keys.length)), ledger = {}, models = null) {
  const L = RATE.keyLimits;
  const share = RATE.keyShare;
  const cap = { rpm: Math.floor(L.rpm * share), tpm: Math.floor(L.tpm * share), rpd: Math.floor(L.rpd * share), tpd: Math.floor(L.tpd * share) };
  // One slot per key and model: Groq's limits are per model, so each model on a key has its own
  // quota. With no models given, one slot per key (the caller's model).
  const pairs = Array.isArray(models) && models.length
    ? models.flatMap((model) => keys.map((key) => ({ key, model })))
    : keys.map((key) => ({ key, model: null }));
  const slots = pairs.map(({ key, model }) => {
    const hint = model ? `${keyHint(key)} ${String(model).split('/').pop()}` : keyHint(key);
    const day = ledger[hint] || (ledger[hint] = { calls: 0, ok: 0, last: '' });
    day.req = day.req || 0;
    const retired = (day.retiredUntil || 0) > Date.now();
    if (!retired) day.retiredUntil = 0; // its hour is over
    day.tok = day.tok || 0;
    return {
      key, model, hint, day, recent: [], until: 0, busy: 0, proven: false, strikes: 0, limitedSince: 0,
      dead: retired ? 'retired for an hour (Groq kept answering 429)' : null, deadKind: retired ? 'retired' : null,
    };
  });
  let est = RATE.callTokensGuess; // tokens a call counts against the limits, learned as it goes
  let turn = start % Math.max(1, slots.length);
  const minute = (s, now) => {
    s.recent = s.recent.filter((r) => r.t > now - 60_000);
    return { req: s.recent.length + s.busy, tok: s.recent.reduce((t, r) => t + r.tok, 0) + s.busy * est };
  };
  return {
    slots,
    cap,
    get est() { return est; },
    take(now = Date.now()) {
      for (let i = 0; i < slots.length; i++) {
        const s = slots[(turn + i) % slots.length];
        if (s.deadKind === 'retired' && (s.day.retiredUntil || 0) <= now) { s.dead = null; s.deadKind = null; s.limitedSince = 0; s.strikes = 0; s.day.retiredUntil = 0; }
        if (s.dead || s.until > now || (!s.proven && s.busy > 0)) continue;
        if (s.day.req >= cap.rpd || s.day.tok + est > cap.tpd) {
          s.dead = "used 70% of Groq's daily quota";
          s.deadKind = 'budget';
          continue;
        }
        const m = minute(s, now);
        if (m.req >= cap.rpm || m.tok + est > cap.tpm) {
          s.until = s.recent.length ? s.recent[0].t + 60_000 : now + 5_000; // when its oldest call leaves the minute
          continue;
        }
        turn = (turn + i + 1) % slots.length;
        return s;
      }
      return null;
    },
    /** When the first retired key is back (null: none is retired). */
    retiredUntil() {
      const t = slots.filter((s) => s.deadKind === 'retired').map((s) => s.day.retiredUntil || 0);
      return t.length ? Math.min(...t) : null;
    },
    /** How long until a key is free again (Infinity: none left). */
    wait(now = Date.now()) {
      const live = slots.filter((s) => !s.dead);
      return live.length ? Math.max(0, Math.min(...live.map((s) => s.until)) - now) : Infinity;
    },
    /** A call's tokens (cached ones don't count against Groq's limits), into the key's minute and day. */
    used(slot, usage, now = Date.now()) {
      slot.day.req += 1;
      if (!usage) return;
      const tok = Math.max(0, (usage.input || 0) - (usage.cached || 0)) + (usage.output || 0);
      if (!tok) return;
      slot.recent.push({ t: now, tok });
      slot.day.tok += tok;
      est = Math.round(est * 0.8 + tok * 0.2);
    },
    /** What Groq's headers say (the whole account, every browser): under 30% left, rest or stop for the day. */
    note(slot, limits, now = Date.now()) {
      if (!limits) return;
      if (limits.tokensLeft != null && limits.tokensLeft < L.tpm * (1 - share)) slot.until = Math.max(slot.until, now + (limits.tokensReset ?? 60_000));
      if (limits.requestsLeft != null && limits.requestsLeft < L.rpd * (1 - share)) {
        slot.dead = "used 70% of Groq's daily requests";
        slot.deadKind = 'budget';
      }
    },
  };
}

/** "Check the keys": what Groq says about each one (never a key itself), and whether it serves the model. */
export async function checkKeys(keys, model, models = null) {
  const want = Array.isArray(models) && models.length ? models : [model];
  if (!keys.length) return { ok: false, short: 'no Groq key saved', keys: [] };
  if (!(await hasGroqAccess())) return { ok: false, short: 'no access to api.groq.com yet (press Save keys here to allow it)', keys: [] };
  const out = [];
  for (const key of keys) {
    let status = 0;
    let ids = [];
    try {
      const res = await fetch(`${RATE.api}/models`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20_000) });
      status = res.status;
      const j = await res.json().catch(() => null);
      ids = j && Array.isArray(j.data) ? j.data.map((m) => m && m.id).filter(Boolean) : [];
    } catch { status = 0; }
    out.push({
      hint: keyHint(key),
      ok: status === 200 && want.some((m) => ids.includes(m)),
      status,
      msg: status === 200
        ? (want.every((m) => ids.includes(m)) ? `works (${want.map((m) => m.split('/').pop()).join(', ')})` : want.some((m) => ids.includes(m)) ? `works, but Groq doesn't list ${want.filter((m) => !ids.includes(m)).join(', ')} for it` : `works, but Groq lists none of ${want.join(', ')}`)
        : status === 0 ? "couldn't reach Groq" : status === 401 || status === 403 ? 'rejected' : `answered ${status}`,
    });
  }
  const good = out.filter((k) => k.ok).length;
  return { ok: good > 0, keys: out, model: want.join(', '), short: `${good} of ${out.length} key${out.length === 1 ? '' : 's'} work with ${want.join(', ')}` };
}

// ---------------------------------------------------------------- the queue between runs

/** Jobs waiting for a rating (with their JD text), as the last run left them. */
export async function loadQueue() {
  const q = (await ext.storage.local.get(QK))[QK];
  if (!Array.isArray(q?.items)) return [];
  const items = q.items.filter((i) => i?.id && i.text && i.job && i.o);
  if (q.rulesVersion === RULES_VERSION) return items;
  // Retry the original JD under the new prompt, including text clipped on a previous attempt.
  return items.map(({ promptChars, lastError, tries, ...item }) => ({ ...item, joint: true }));
}

/** Keep each eligible finder listing until it has a verdict for the current summaries. */
export function pruneQueue(items, { now, rated = {}, hash = null, maxAgeH = 48 }) {
  const since = now - maxAgeH * 3_600_000;
  const seen = new Set();
  return items
    .filter((i) => {
      if (!i || !i.id || seen.has(i.id) || (!i.joint && (i.post || 0) < since)) return false;
      seen.add(i.id);
      const c = rated[i.id];
      return !(c && hash && c.h === hash[i.joint ? 'finder' : i.profile]);
    })
    .sort((a, b) => a.joint && b.joint ? a.t - b.t : byParser(a.p || {}, b.p || {}));
}

const PK = 'jobsPay';
/** Each company's pay at about 2 years, as the web lookups found it (kept RATE.payKeepDays). */
export async function loadPayCache(now = Date.now()) {
  const c = (await ext.storage.local.get(PK))[PK];
  const cut = now - RATE.payKeepDays * 86_400_000;
  return Object.fromEntries(Object.entries(c && typeof c === 'object' ? c : {}).filter(([, v]) => v && (v.t || 0) > cut));
}
export async function savePayCache(cache) {
  await ext.storage.local.set({ [PK]: cache });
}

export async function saveQueue(items, state) {
  const now = Date.now();
  await auditSave(true, now, { ...(state && { jobs: state }), [QK]: { rulesVersion: RULES_VERSION, t: now, items } });
}

// ---------------------------------------------------------------- the worker

/**
 * Rates `queue` (shared with a finder run, which adds jobs as it keeps them), best-ranked first, a
 * few at a time over the keys, until it's empty, a list reaches its daily cap, or every key is at
 * its limit.
 *   ctx: { keys, model, resumes, callsPerDay, counts (the day's tally, mutated), onRated(item, ai, dbg),
 *          payCache (company → its pay at about 2 years, mutated), payDb { get(key) → record|null,
 *          put(entries) } (the shared pay database: a company not in payCache is looked up there
 *          first, then on the web when payPerDay > 0, and a web figure with enough evidence is saved
 *          there), payFor(item) (the radar's own pay figure instead) }
 * → { stop(): Promise, drain(ms): Promise, problem: why it gave up, if it did }
 */
export function startRater(queue, ctx) {
  const { model, resumes, callsPerDay, counts, onRated } = ctx;
  const summaries = { backend: profileSummary(resumes.sde, 'backend'), ai: profileSummary(resumes.genai, 'ai') };
  const limitBaseMs = ctx.limitBaseMs ?? RATE.limitBaseMs;
  const limitStopMs = ctx.limitStopMs ?? RATE.limitStopMs;
  const retireMs = ctx.retireMs ?? RATE.retireMs;
  counts.keys = counts.keys || {};
  // The models the scores are spread over (each has its own quota on every key).
  const models = Array.isArray(ctx.models) && ctx.models.length ? ctx.models : model ? [model] : SCORE_MODELS;
  const pool = ctx.pool || keyPool(ctx.keys, undefined, counts.keys, ctx.models ? models : null);
  const modelBad = {}; // a model Groq keeps refusing (not served, a parameter it won't take): its slots go
  const killModel = (m, msg) => {
    for (const s of pool.slots) if ((s.model || model) === m && !s.dead) { s.dead = msg; s.deadKind = 'model'; }
  };
  const inflight = new Set();
  const deferred = new Set(); // malformed or failed requests wait for the next run
  let going = 0; // calls on their way: they count toward the day's cap
  let stopping = false;
  let deadline = Infinity;
  let problem = null;
  let failsInRow = 0;
  const capped = () => counts.calls + going >= callsPerDay;
  const perKey = (slot) => slot.day;
  // The company pay lookup: before a job's rating, its company's pay on the web, once per company.
  const payCache = ctx.payCache || null;
  const payPerDay = ctx.payFor ? 0 : ctx.payPerDay ?? RATE.payPerDay;
  counts.pay = counts.pay || { calls: 0, found: 0 };
  const payBusy = new Set();
  let payOff = null; // why web lookups stopped this run (the tool refused, say): jobs are rated without them
  const payKeepMs = RATE.payKeepDays * 86_400_000;
  const payMissMs = 7 * 86_400_000; // a company with no usable figure is looked up again after a week
  const payFreshIn = (k) => {
    const c = payCache && payCache[k];
    return !!c && Date.now() - (c.t || 0) < (c.hi ? payKeepMs : payMissMs);
  };
  const payDb = ctx.payDb || null;
  counts.pay.db = counts.pay.db || { hits: 0, misses: 0, saved: 0, notSure: 0, errors: 0 };
  const dbChecked = new Set();
  let dbOff = false; // the database didn't answer 3 times: this run goes to the web without it
  let rateHits = 0; // web lookups refused with 429 in a row
  const payWanted = (item) => {
    if (!payCache || payOff || !payPerDay || counts.pay.calls >= payPerDay) return false;
    const k = payKey(item.job && item.job.company);
    return !!k && !payFreshIn(k);
  };
  // Step one of a company's pay: the pay database. A hit goes into payCache and the web isn't asked.
  async function payFromDb(item) {
    const k = payKey(item.job && item.job.company);
    if (!payDb || dbOff || !payCache || !k || payFreshIn(k) || dbChecked.has(k)) return;
    dbChecked.add(k);
    try {
      const rec = await payDb.get(k);
      if (rec && Number.isFinite(Number(rec.lo)) && Number.isFinite(Number(rec.hi))) {
        counts.pay.db.hits += 1;
        payCache[k] = { lo: Number(rec.lo), hi: Number(rec.hi), n: rec.n ?? null, sources: rec.sources || [], src: 'db', t: Date.now(), raw: `from the pay database: ${rec.lo}-${rec.hi} LPA (${(rec.sources || []).join(' + ') || rec.src}, saved ${rec.at ? new Date(rec.at).toISOString().slice(0, 10) : '?'})` };
      } else counts.pay.db.misses += 1;
    } catch {
      counts.pay.db.errors += 1;
      if (counts.pay.db.errors >= 3) dbOff = true;
    }
  }

  const pick = () => {
    if (capped()) return null; // the day's calls are used: the rest wait for tomorrow
    let best = -1;
    let expired = null;
    const now = Date.now();
    for (let i = 0; i < queue.length; i++) {
      const it = queue[i];
      if (inflight.has(it.id) || deferred.has(it.id) || (payBusy.size && payBusy.has(payKey(it.job && it.job.company)))) continue;
      if (it.joint) {
        if (withinFinderWeek({ postedTime: it.post }, now)) return it;
        expired ??= it;
        continue;
      }
      if (best < 0 || byParser(it.p || {}, queue[best].p || {}) < 0) best = i;
    }
    return best < 0 ? expired : queue[best];
  };
  const drop = (item) => {
    const i = queue.indexOf(item);
    if (i >= 0) queue.splice(i, 1);
  };

  async function rateOne(item, slot) {
    const resume = summaries[item.profile === 'ai' ? 'ai' : 'backend'];
    const input = item.joint ? null : buildInput({ resume, job: item.job, text: item.text, skills: item.skills || [] });
    slot.busy += 1;
    const slotModel = slot.model || model;
    const body = item.joint ? scoreRequest(slotModel, summaries, item, item.promptChars || JD_CHARS) : null;
    const r = await callGroq({ key: slot.key, model: slotModel, input, profile: item.profile, body }).finally(() => { slot.busy -= 1; });
    if (r.ok || r.kind === 'answer') {
      slot.proven = true;
      slot.strikes = 0;
      slot.limitedSince = 0;
    }
    const k = perKey(slot);
    k.calls += 1;
    counts.calls += 1;
    pool.used(slot, r.usage);
    pool.note(slot, r.limits);
    if (r.usage) {
      counts.tokens.input += r.usage.input;
      counts.tokens.cached += r.usage.cached;
      counts.tokens.output += r.usage.output;
    }
    if (r.ok) {
      const jd = `${item.job.title}\n${(item.skills || []).join(', ')}\n${item.text}`;
      const pc = ctx.payFor ? null : payCache && payCache[payKey(item.job.company)];
      const web = ctx.payFor ? ctx.payFor(item) : pc && pc.hi ? pc : null;
      const ai = item.joint ? parseScore(r.answer, item) : scoreRating(r.answer, { resume, jd, duties: item.text, experience: item.job.exp, profile: item.profile, posted: item.job.pay || null, web });
      if (ai) {
        failsInRow = 0;
        k.ok += 1;
        k.last = 'ok';
        const profile = ai.profile || item.profile;
        counts.rated[profile] = (counts.rated[profile] || 0) + 1;
        if (item.joint) {
          modelBad[slotModel] = 0;
          const p = body.messages[0].content;
          const dbg = { p: scoreRequest(slotModel, { backend: '[Backend profile summary]', ai: '[AI profile summary]' }, item, item.promptChars || JD_CHARS).messages[0].content, o: r.raw, m: slotModel, t: Date.now() };
          onRated(item, { ...ai, m: slotModel, t: Date.now() }, dbg, { p, o: r.raw });
          drop(item);
          return;
        }
        const payNote = pc ? `Pay lookup for ${item.job.company} (${new Date(pc.t).toISOString().slice(0, 10)}): ${pc.raw || 'nothing found'}` : null;
        const dbg = dbgOf({ profile: item.profile, input, resume, raw: r.raw, model, pay: payNote });
        const localTrace = { p: requestBody({ model, input, profile: item.profile }).messages[0].content, o: r.raw };
        onRated(item, { ...ai, t: Date.now() }, dbg, localTrace);
        drop(item);
        return;
      }
      r.ok = false;
      r.kind = 'answer';
      r.msg = item.joint ? "the model's answer had no scores from 1 to 100" : "the model's answer had no requirements list";
    }
    k.last = r.msg;
    counts.last = { t: Date.now(), kind: r.kind, msg: r.msg };
    if (keyTrouble(slot, r)) return;
    // A model Groq doesn't serve, or keeps refusing (a request it won't take): that model's slots
    // go, and the other models carry on. Only when no model is left does the run stop.
    if (r.kind === 'model' || (item.joint && r.kind === 'bad' && !slot.proven && (modelBad[slotModel] = (modelBad[slotModel] || 0) + 1) >= 3)) {
      killModel(slotModel, r.msg);
      if (pool.slots.every((s) => s.dead)) problem = { ...r, kind: 'model' };
      return;
    }
    counts.fails += 1;
    if (r.kind === 'transient') slot.until = Math.max(slot.until, Date.now() + 5_000);
    item.tries = (item.tries || 0) + 1;
    if (item.joint) {
      if (r.kind === 'big') item.promptChars = Math.max(1200, Math.floor((item.promptChars || JD_CHARS) / 2));
      item.lastError = r.msg;
      ctx.onRatingError?.(item, body.messages[0].content, r.raw || '', r.msg);
      // A bad answer is tried again on another key or model; after 3 tries it waits for the next run.
      if (item.tries >= 3 || !['answer', 'big', 'transient'].includes(r.kind)) deferred.add(item.id);
    } else if (item.tries >= 2 || r.kind === 'big') drop(item);
    if (item.joint && (r.kind === 'answer' || r.kind === 'big')) return;
    failsInRow += 1;
    if (failsInRow >= 4) problem = { kind: 'transient', msg: `${r.msg} (4 in a row; the next run tries again)` };
  }

  /** A key's own trouble: that key rests or goes (true), and the job is tried again on another one. */
  function keyTrouble(slot, r) {
    if (r.kind === 'key') { slot.dead = r.msg; slot.deadKind = 'rejected'; return true; }
    if (r.kind !== 'rate') return false;
    // At its limit: rest it, a little longer each time (or as long as Groq says). At its daily
    // limit, or still limited a minute after the first 429: not used again this run.
    const now = Date.now();
    if (!slot.limitedSince) slot.limitedSince = now;
    if (r.day) {
      slot.dead = "at Groq's daily limit";
      slot.deadKind = 'limit';
      return true;
    }
    if (now - slot.limitedSince >= limitStopMs) {
      // 429 for 5 minutes running: this key is retired for an hour, in this run and the next ones.
      slot.day.retiredUntil = now + retireMs;
      slot.dead = 'retired for an hour (Groq kept answering 429)';
      slot.deadKind = 'retired';
      return true;
    }
    slot.strikes += 1;
    slot.until = Math.max(slot.until, now + Math.max(r.wait || 0, limitBaseMs * 2 ** (slot.strikes - 1)));
    return true;
  }

  /** The company's pay at about 2 years, from the web (Groq's browser_search), into payCache. */
  async function payOne(item, slot) {
    const company = item.job.company;
    const pk = payKey(company);
    slot.busy += 1;
    const r = await callGroq({ key: slot.key, model, body: payRequestBody({ model, company }), json: false })
      .finally(() => { slot.busy -= 1; });
    if (r.ok) { slot.proven = true; slot.strikes = 0; slot.limitedSince = 0; }
    const k = perKey(slot);
    k.calls += 1;
    counts.calls += 1;
    counts.pay.calls += 1;
    pool.used(slot, r.usage);
    pool.note(slot, r.limits);
    if (r.usage) {
      counts.tokens.input += r.usage.input;
      counts.tokens.cached += r.usage.cached;
      counts.tokens.output += r.usage.output;
    }
    if (r.ok) {
      rateHits = 0;
      const p = payFromAnswer(firstJson(r.raw));
      const raw = String(r.raw || '').slice(0, 1200);
      const sure = p ? confidentPay(p) : { ok: false, why: 'nothing found' };
      if (p && sure.ok) {
        // Enough evidence: used now, and saved so no one looks this company up again.
        counts.pay.found += 1;
        payCache[pk] = { ...p, t: Date.now(), raw: `${raw} [sure: ${sure.why}]` };
        if (payDb && !dbOff) {
          try {
            const out = await payDb.put([{ company, ...p }]);
            counts.pay.db.saved += (out && out.saved) || 0;
          } catch { counts.pay.db.errors += 1; }
        }
      } else {
        // Not sure (or nothing): no figure is used or saved; the company is asked about again in a week.
        counts.pay.db.notSure += 1;
        payCache[pk] = { lo: null, hi: null, t: Date.now(), raw: `${raw} [not saved: ${sure.why}]`, weak: sure.why };
      }
      k.last = 'ok';
      return;
    }
    k.last = r.msg;
    // A rejected key is out as ever, but the web lookup is optional: a 429 on it (a web search costs
    // far more tokens than a rating) only switches lookups off for this run and rests the key a
    // little. It never counts toward retiring the key, so it can't pause the sweep.
    if (r.kind === 'key') { keyTrouble(slot, r); return; }
    if (r.kind === 'rate') {
      // This key rests; the company is tried again on another key. Three refusals in a row (every
      // key is feeling it): no more web lookups this run, the jobs are rated without them.
      slot.until = Math.max(slot.until, Date.now() + Math.min(r.day ? 60_000 : r.wait || 5_000, 60_000));
      rateHits += 1;
      if (rateHits >= 3) {
        payOff = `web lookups hit Groq's limit (${r.msg})`;
        counts.pay.off = { t: Date.now(), msg: payOff };
      }
      return;
    }
    if (r.kind === 'model') { problem = r; return; }
    if (r.kind === 'transient') { slot.until = Math.max(slot.until, Date.now() + 5_000); return; }
    // The tool refused, or it's too large for a key's minute: this run rates without web lookups.
    payOff = r.msg;
    counts.pay.off = { t: Date.now(), msg: r.msg };
  }

  async function loop() {
    while (!problem && Date.now() < deadline) {
      const item = pick();
      if (!item) {
        if (stopping) return;
        await sleep(1000);
        continue;
      }
      const slot = pool.take();
      if (!slot) {
        const w = pool.wait();
        if (w === Infinity) {
          const back = pool.retiredUntil();
          if (back) {
            // Every key is out and at least one is only resting: the run pauses until the first is back.
            problem = { kind: 'retired', until: back, msg: `every Groq key is out (retired for an hour after 5 minutes of 429s, or at its daily budget); the run pauses until ${new Date(back).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` };
            return;
          }
          problem = pool.slots.every((s) => s.deadKind === 'rejected' || s.deadKind === 'model')
            ? { kind: 'key', msg: 'Groq rejected every key' }
            : pool.slots.some((s) => s.deadKind === 'budget')
              ? { kind: 'quota', msg: "every Groq key has used 70% of today's quota; the rest wait for tomorrow" }
              : { kind: 'quota', msg: `every Groq key is at its limit for ${model}; the next run carries on` };
          return;
        }
        if (w > RATE.maxWaitMs) { problem = { kind: 'quota', until: Date.now() + w, msg: `every Groq key is at its limit for ${model}; the next run carries on` }; return; }
        await sleep(Math.min(w + 250, Math.max(0, deadline - Date.now())));
        continue;
      }
      inflight.add(item.id);
      going += 1;
      // A company whose pay isn't known yet is looked up by one loop at a time: the others take other
      // jobs until it's known (held from the moment the job is picked, before anything is awaited).
      const ck = payKey(item.job && item.job.company);
      const hold = !item.joint && !!payCache && !!ck && !payFreshIn(ck);
      if (hold) payBusy.add(ck);
      try {
        if (!item.joint) await payFromDb(item);
        if (!item.joint && payWanted(item)) await payOne(item, slot);
        else await rateOne(item, slot);
      } catch (e) {
        problem = { kind: 'transient', msg: `rating error: ${scrub(e && e.message)}` };
      } finally {
        if (hold) payBusy.delete(ck);
        inflight.delete(item.id);
        going -= 1;
      }
    }
  }
  const loops = Array.from({ length: Math.max(1, Math.min(RATE.concurrency, pool.slots.length)) }, () => loop());
  const end = (ms) => { stopping = true; deadline = Date.now() + ms; return Promise.all(loops); };
  return {
    get problem() { return problem; },
    pool,
    stop: () => end(0),
    drain: (ms = RATE.drainMs) => end(ms),
  };
}
