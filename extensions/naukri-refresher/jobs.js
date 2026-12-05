// Each admitted search result goes straight to a durable upload queue.
import { NAUKRI_ORIGIN, NAUKRI_MATCH, MIN, DAY } from './lib.js';
import {
  RADAR_API_URL, RADAR_API_MATCH, FINDER_LIMITS, RULES, SEARCHES, SCOPES, LOW_PAY_COMPANIES,
  searchUrl, searchesFor, trackerDay, nextFinderRun, finderEligibility, finderSalary, normalizeJob,
} from './jobs-lib.js';
import { auditLoad, auditNote, auditSave, auditEntries, auditDocOf } from './audit.js';

const ext = globalThis.browser ?? globalThis.chrome;
const S = 'jobsSettings';
const K = 'jobs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (lo, hi) => Math.round(lo + Math.random() * (hi - lo));
// The token your site hands over (api/radar.mjs finderToken).
const PAIR_TOKEN = /^nrf1\.[A-Za-z0-9_-]{20,100}$/;

function cleanSettings(s = {}) {
  return {
    enabled: s.enabled === true,
    token: typeof s.token === 'string' ? s.token.trim().slice(0, 300) : '',
    scope: SCOPES.includes(s.scope) ? s.scope : 'both',
    pairedAt: typeof s.pairedAt === 'number' ? s.pairedAt : null,
    lowPay: Array.isArray(s.lowPay)
      ? [...new Set(s.lowPay.map((x) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)).filter(Boolean))].slice(0, 300)
      : null,
  };
}
/** Which browser this is, for the site's "last sent" line. */
function browserName() {
  const ua = String(globalThis.navigator && navigator.userAgent);
  if (/Edg\//.test(ua)) return 'Edge';
  if (/Firefox\//.test(ua)) return 'Firefox';
  return 'Chrome';
}
export async function loadSettings() { return cleanSettings((await ext.storage.local.get(S))[S]); }

function listingRecord(card) {
  const { job, years, post, pay } = card;
  return {
    id: job.id, title: job.title, company: job.company, location: job.location, url: job.url,
    exp: job.expText, minYoe: years?.min, maxYoe: years?.max,
    salary: finderSalary(job).salary || job.salaryText, payLo: pay?.lo, payHi: pay?.hi,
    postedTime: post, posted: job.footer, tags: job.tags, snippet: job.snippet, applied: job.applied,
    status: 'collected',
  };
}

// Carry forward accepted work from older versions, even if it waited longer than three days.
export function migratePending(st, waiting) {
  const jobs = new Map();
  function add(row) {
    const id = String(row?.id || row?.openingId || '');
    if (!/^[A-Za-z0-9_-]{4,40}$/.test(id) || !row.url) return;
    jobs.set(id, { ...jobs.get(id), id, title: row.title, company: row.company, url: row.url,
      location: row.location, exp: row.exp, minYoe: row.minYoe, maxYoe: row.maxYoe,
      salary: row.salary || row.pay?.text, payLo: row.payLo, payHi: row.payHi,
      postedTime: row.postedTime, apply: row.apply, applyUrl: row.applyUrl,
      tags: row.tags, snippet: row.snippet || row.jd?.slice?.(0, 400), status: 'collected' });
  }
  for (const m of Object.values(st.memo || {})) if (m?.keep) add(m.o);
  for (const c of st.queue || []) if (c?.job?.id) add(listingRecord(c));
  for (const item of waiting || []) {
    if (item?.o) add({ ...item.o, id: item.id, exp: item.job?.exp, salary: item.job?.salary, tags: item.skills });
  }
  for (const row of st.pending || []) add(row);
  st.pending = [...jobs.values()];
  st.seen = {};
  st.sweep = null;
  st.day = null;
  st.parserOnly = true;
  if (/groq|rating|model|api key/i.test(st.halted?.short || '')) st.halted = null;
  for (const key of ['queue', 'memo', 'rated', 'unsend', 'onSite', 'rateRetryAt', 'rateStop', 'rateQueued']) delete st[key];
}

async function loadState() {
  const st = (await ext.storage.local.get(K))[K] || {};
  if (!st.parserOnly) migratePending(st, (await ext.storage.local.get('jobsRateQ')).jobsRateQ?.items);
  st.runs ||= [];
  return rollDay(st, Date.now());
}

function rollDay(st, now) {
  const day = trackerDay(now);
  if (st.day !== day) {
    st.day = day;
    st.daily = { runs: 0, pages: 0, read: 0, accepted: 0, uploaded: 0 };
    st.reasons = {};
    st.seen = Object.fromEntries(Object.entries(st.seen).filter(([, t]) => t >= now - 3 * DAY));
  }
  return st;
}

/** Record how a run ended (shown in the popup and the settings page). */
function noteRun(st, run) {
  run.seconds = Math.round((Date.now() - run.t) / 1000);
  st.lastRun = run;
  st.runs = [run, ...st.runs].slice(0, 12);
}
const saveState = (st) => auditSave(true, Date.now(), { [K]: st });
function notify(id, title, message) {
  try {
    ext.notifications.create(id, { type: 'basic', iconUrl: ext.runtime.getURL('icons/icon128.png'), title, message });
  } catch { /* best-effort */ }
}

// ---------------------------------------------------------------- reading Naukri's pages

// Runs inside the Naukri page (MAIN world). Must be self-contained: it is serialized.
function readSearchPage() {
  const out = { href: location.href, jobs: null, via: null, status: null, total: null };
  try {
    const caps = Array.isArray(window.__nrJobs) ? window.__nrJobs : [];
    const good = caps.filter((c) => c && c.json && Array.isArray(c.json.jobDetails));
    if (good.length) {
      const c = good[good.length - 1];
      out.via = 'api';
      out.status = c.status;
      out.jobs = c.json.jobDetails;
      out.total = c.json.noOfJobs ?? null;
    } else {
      const bad = caps.find((c) => c && c.status >= 400 && /\/search\b/.test(c.url));
      if (bad) {
        out.via = 'api';
        out.status = bad.status;
        out.error = String((bad.json && (bad.json.message || bad.json.statusMessage)) || 'error').slice(0, 120);
      }
    }
    if (!out.jobs) {
      // A page that arrives with its results already in a global
      const seen = new Set();
      const find = (v, depth) => {
        if (!v || typeof v !== 'object' || depth > 6 || seen.has(v)) return null;
        seen.add(v);
        if (Array.isArray(v.jobDetails) && v.jobDetails.length && v.jobDetails[0] && (v.jobDetails[0].jobId || v.jobDetails[0].title)) return v.jobDetails;
        for (const k of Object.keys(v).slice(0, 80)) {
          const r = find(v[k], depth + 1);
          if (r) return r;
        }
        return null;
      };
      for (const name of ['_initialState', '__INITIAL_STATE__', 'initialState', '__NEXT_DATA__', '__APP_STATE__']) {
        let r = null;
        try { r = find(window[name], 0); } catch { r = null; }
        if (r) { out.via = 'state'; out.jobs = r; break; }
      }
    }
    if (!out.jobs) {
      // The result cards themselves
      const txt = (el) => (el && el.textContent ? el.textContent.replace(/\s+/g, ' ').trim() : '');
      const first = (root, sels) => { for (const s of sels) { const el = root.querySelector(s); if (el) return el; } return null; };
      const cards = [...document.querySelectorAll('[data-job-id]')];
      if (cards.length) {
        out.via = 'dom';
        out.jobs = cards.map((c) => {
          const a = first(c, ['a.title', 'a[href*="job-listings"]']);
          return {
            jobId: c.getAttribute('data-job-id'),
            title: txt(a || first(c, ['.title'])),
            jdURL: a ? a.getAttribute('href') : '',
            companyName: txt(first(c, ['.comp-name', 'a.subTitle', '.companyInfo a', '.comp-dtls-wrap a'])),
            placeholders: [
              { type: 'experience', label: txt(first(c, ['.expwdth', '.exp-wrap', '.exp'])) },
              { type: 'salary', label: txt(first(c, ['.sal-wrap span', '.sal-wrap', '.sal'])) },
              { type: 'location', label: txt(first(c, ['.locWdth', '.loc-wrap', '.loc'])) },
            ],
            tagsAndSkills: [...c.querySelectorAll('.tags-gt li, ul.tags li, li.tag-li')].map(txt).filter(Boolean).join(','),
            footerPlaceholderLabel: txt(first(c, ['.job-post-day', '.job-post-day span', '.postedDate'])),
            jobDescription: txt(first(c, ['.job-desc', '.job-description'])),
          };
        });
      }
    }
    const body = document.body ? document.body.innerText.slice(0, 4000) : '';
    const visible = (el) => !!el && el.offsetWidth > 20 && el.offsetHeight > 20 && getComputedStyle(el).visibility !== 'hidden';
    // An invisible reCAPTCHA sits on many pages; only a challenge you'd have to answer counts.
    const challenge = [...document.querySelectorAll('iframe[src*="recaptcha"][src*="bframe"], iframe[src*="hcaptcha"], #px-captcha, iframe[src*="challenge"]')].some(visible);
    out.captcha = challenge || /verify (?:that )?you are (?:a )?human|are you a robot|unusual traffic|access denied|request blocked/i.test(body);
    out.loginWall = /\/nlogin\//.test(location.pathname);
    out.empty = /no (?:matching )?(?:jobs|results) found|we couldn.t find any/i.test(body);
    out.ready = document.readyState;
  } catch (e) {
    out.error = String(e && e.message).slice(0, 120);
  }
  return out;
}

async function readIn(tabId, func) {
  try {
    const res = await ext.scripting.executeScript({ target: { tabId }, world: 'MAIN', func });
    return (res && res[0] && res[0].result) || null;
  } catch {
    return null;
  }
}

/** Navigate the finder's tab to a page; `ready(r, waited)` says when what it read is enough. */
async function loadPage(tabId, url, prevHref, func, ready) {
  const want = new URL(url);
  try { await ext.tabs.update(tabId, { url }); } catch { return { gone: true }; } // the tab was closed
  const t0 = Date.now();
  let last = null;
  while (Date.now() - t0 < FINDER_LIMITS.pageWaitMs + 30_000) {
    await sleep(700);
    let tab;
    try { tab = await ext.tabs.get(tabId); } catch { return { gone: true }; }
    if (tab.status !== 'complete' && Date.now() - t0 < 30_000) continue;
    if (!tab.url || tab.url.startsWith('about:')) continue; // the navigation hasn't started yet
    if (!tab.url.startsWith(`${NAUKRI_ORIGIN}/`)) return { offsite: tab.url };
    const r = await readIn(tabId, func);
    if (!r) continue;
    let here = false;
    try { here = new URL(r.href).pathname === want.pathname || (!!prevHref && r.href !== prevHref); } catch { here = false; }
    if (!here) {
      if (r.loginWall) return r;
      continue; // still the previous page
    }
    last = r;
    const waited = Date.now() - t0;
    if (ready(r, waited)) return r;
    if (waited > FINDER_LIMITS.pageWaitMs + 2_000) return r;
  }
  return last || { timeout: true };
}

/** One search page and its results. */
const loadSearch = (tabId, url, prevHref) => loadPage(tabId, url, prevHref, readSearchPage, (r, waited) => {
  if ((r.via === 'api' || r.via === 'state') && r.jobs) return true;
  if (r.captcha || r.loginWall || (r.status && r.status >= 400)) return true;
  if (r.jobs && r.jobs.length && waited > 5_000) return true; // cards, and the page made no capturable call
  return !!(r.empty && waited > 4_000);
});

let running = false;

export function keepAlive() {
  const id = setInterval(() => { ext.runtime.getPlatformInfo().catch(() => {}); }, 20_000);
  return () => clearInterval(id);
}

async function hasAccess() {
  const [naukri, site] = await Promise.all([
    ext.permissions.contains({ origins: [NAUKRI_MATCH] }).catch(() => false),
    ext.permissions.contains({ origins: [RADAR_API_MATCH] }).catch(() => false),
  ]);
  return { naukri, site };
}

/** Ask the site whether it knows the finder; writes nothing. */
async function siteCheck(token) {
  try {
    const res = await fetch(RADAR_API_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ finder: 'naukri', check: true }),
    });
    const j = await res.json().catch(() => null);
    if (res.status === 401) return { ok: false, short: 'site token rejected', msg: "your site rejected the token: open your site's Job tracker in this browser (signed in) and it reconnects by itself" };
    if (res.ok && j && j.finder === true) return { ok: true };
    if (res.status === 400 || res.ok) return { ok: false, short: 'site not updated', msg: "your site's /api/radar doesn't know the job finder yet: deploy the site changes, then Resume" };
    return { ok: false, transient: true, short: `site HTTP ${res.status}`, msg: `your site answered HTTP ${res.status}` };
  } catch (e) {
    return { ok: false, transient: true, short: 'site unreachable', msg: `could not reach your site (${e && e.message})` };
  }
}

async function upload(token, jobs, summary) {
  try {
    const res = await fetch(RADAR_API_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ finder: 'naukri', summary, jobs }),
    });
    const j = await res.json().catch(() => null);
    if (res.ok && j && j.finder === true && j.ok === true) return { ok: true, saved: j.saved || 0, scored: j.scored || 0 };
    if (res.ok || res.status === 400) return { ok: false, short: "your site doesn't store finder jobs yet (deploy the site changes)" };
    if (res.status === 401) return { ok: false, short: 'site token rejected' };
    return { ok: false, transient: res.status >= 500 || res.status === 429, short: `site HTTP ${res.status}` };
  } catch (e) {
    return { ok: false, transient: true, short: 'site unreachable', msg: e && e.message };
  }
}

// Remove only acknowledged IDs. A crash between commit and checkpoint safely repeats the upsert.
async function sendPending(st, token, summary, run) {
  await auditLoad();
  while (st.pending.length) {
    const batch = st.pending.slice(0, FINDER_LIMITS.uploadMax);
    const result = await upload(token, batch, summary);
    if (!result.ok || result.saved !== batch.length) {
      st.retryAt = Date.now() + 2 * MIN;
      await saveState(st);
      return result.ok ? { ok: false, short: 'Incomplete upload. The batch is queued for retry.' } : result;
    }
    st.pending.splice(0, batch.length);
    for (const job of batch) auditNote(job.id, { sent: 1, pending: false, w: '', sentAt: Date.now() });
    if (run) run.uploaded += batch.length;
    st.daily.uploaded += batch.length;
    st.retryAt = null;
    await saveState(st);
  }
  return { ok: true };
}

async function halt(st, short, msg, until = null) {
  st.halted = { short, msg, t: Date.now(), ...(until ? { until } : {}) };
  st.plan = null;
  await saveState(st);
  if (until) await ext.alarms.create('jobs', { when: until + 5000 });
  else await ext.alarms.clear('jobs');
  notify('nr-jobs', 'Job finder paused', `${msg}.`);
}
async function closeTab(st) {
  const t = st.tab;
  st.tab = null;
  if (!t) return;
  try {
    if (t.winId != null) await ext.windows.remove(t.winId);
    else await ext.tabs.remove(t.tabId);
  } catch { /* already closed */ }
}

async function openTab(url) {
  try {
    const tab = await ext.tabs.create({ url, active: false });
    try { await ext.tabs.update(tab.id, { muted: true }); } catch { /* not critical */ }
    return { tabId: tab.id, winId: null };
  } catch {
    const w = await ext.windows.create({ url, state: 'minimized' }); // no window open
    return { tabId: w.tabs[0].id, winId: w.id };
  }
}

const LOGIN = { short: 'Naukri sent it to a login page', msg: 'Naukri asked to log in. Log in to naukri.com in this browser, then press Resume in the job finder' };
const CHECK = (r) => ({
  short: 'Naukri asked for a check',
  msg: `Naukri ${r.captcha ? 'showed a "are you human?" check' : `answered ${r.status}`}. Open a Naukri job search in this browser, finish any check it shows, then press Resume in the job finder`,
});

/** The whole run. Returns a short outcome for the popup; state is saved as it goes. */
async function findJobs(trigger) {
  const settings = await loadSettings();
  const access = await hasAccess();
  let st = await loadState();
  if (!access.naukri || !access.site) return { kind: 'setup', short: 'needs access', msg: 'allow access to naukri.com and your site in the popup' };
  if (!settings.token) return { kind: 'setup', short: 'not connected to your site', msg: "open your site's Job tracker in this browser (signed in) and it connects by itself" };
  if (st.halted) return { kind: 'halted', short: st.halted.short };
  if (st.lock && st.lock.until > Date.now()) return { kind: 'busy' };
  st.lock = { until: Date.now() + FINDER_LIMITS.lockTtlMin * MIN };
  await saveState(st);

  const started = Date.now();
  // Test knob (the end-to-end tests only): shorter pauses and fewer searches.
  const dev = (await ext.storage.local.get('jobsDev')).jobsDev || {};
  const mine = searchesFor(settings.scope); // this browser's searches: both lists, or its account's
  const searches = Array.isArray(dev.searches) ? mine.filter((s) => dev.searches.includes(s.k)) : mine;
  const pause = () => sleep(Array.isArray(dev.pause) ? rand(dev.pause[0], dev.pause[1]) : rand(FINDER_LIMITS.pauseMin, FINDER_LIMITS.pauseMax));
  const run = { t: started, trigger, scope: settings.scope, pages: 0, jds: 0, read: 0, kept: 0, fresh: 0, uploaded: 0, rated: 0, outcome: 'ok', note: '' };

  let outcome = null;
  let prevHref = null;
  const budget = () => run.pages < FINDER_LIMITS.pagesPerRun
    && Date.now() - started < FINDER_LIMITS.runMinutes * MIN;
  let reopened = 0;
  // The finder's tab: opened when there's none, and again when the one it had is gone (closed by you,
  // or discarded by the browser), so a closed tab never ends a run.
  const tab = async () => {
    if (st.tab) {
      try { await ext.tabs.get(st.tab.tabId); } catch { st.tab = null; reopened += 1; run.note = `the finder tab was closed: opened a new one (${reopened})`; }
    }
    if (!st.tab) { st.tab = await openTab('about:blank'); prevHref = null; await saveState(st); }
    return st.tab.tabId;
  };
  // Loads a page, opening a new tab and trying again if the tab goes missing (3 times a run at most).
  const loadIn = async (load, url) => {
    for (;;) {
      const r = await load(await tab(), url, prevHref);
      if (!(r && r.gone) || reopened >= 3) return r;
      reopened += 1;
      st.tab = null;
      run.note = `the finder tab was closed: opened a new one (${reopened})`;
    }
  };

  await auditLoad();
  const queued = new Set(st.pending.map(j => j.id));
  let flushed = 0;
  async function flush() {
    flushed = Date.now();
    const summary = { trigger, day: st.day, scope: settings.scope, browser: browserName(),
      version: ext.runtime.getManifest().version, read: run.read, kept: run.kept, pages: run.pages };
    const result = await sendPending(st, settings.token, summary, run);
    if (!result.ok) run.note = 'Upload queued for retry. ' + result.short;
    if (result.short === 'site token rejected') outcome = result;
  }

  try {
    if (st.siteOkDay !== st.day) {
      const check = await siteCheck(settings.token);
      if (!check.ok && !check.transient) {
        outcome = check;
      } else if (check.ok) st.siteOkDay = st.day;
    }
    if (!outcome) await flush();
    // The sweep: every page of every search, a page of each in turn, so wherever a run stops every
    // search got its share. A run carries on where the last one stopped; once every search has run
    // out of pages the sweep is complete, and the next run starts a new one (for what's new since).
    const key = searches.map((s) => s.k).join('|');
    if (!st.sweep || st.sweep.key !== key || st.sweep.done) {
      st.sweep = { key, size: searches.length, n: ((st.sweep && st.sweep.n) || 0) + 1, started: Date.now(), pages: 0, next: {}, over: {}, sig: {} };
    }
    const sw = st.sweep;
    let unreadable = 0;

    outer: while (!outcome) {
      const open = searches.filter((s) => !sw.over[s.k]).sort((a, b) => (sw.next[a.k] || 1) - (sw.next[b.k] || 1));
      if (!open.length) { sw.done = true; sw.finished = Date.now(); break; } // every search read to the end
      for (const s of open) {

        if (!budget()) {
          run.capped = 'stretch';
          run.note ||= 'Continuing after a short rest';
          break outer;
        }
        if (run.pages > 0) await pause();
        const page = sw.next[s.k] || 1;
        const url = searchUrl(s.k, page);
        const r = await loadIn(loadSearch, url);
        if (r && r.href) prevHref = r.href;
        run.pages += 1;
        sw.pages += 1;
        st.daily.pages = (st.daily.pages || 0) + 1;
        if (r.gone) { st.tab = null; run.note = 'the finder tab was closed'; break outer; }
        if (r.offsite || r.loginWall) { outcome = LOGIN; break outer; }
        const jobs = Array.isArray(r.jobs) ? r.jobs : [];
        if (!jobs.length && (r.captcha || [403, 406, 429].includes(r.status))) { outcome = CHECK(r); break outer; }
        if (!jobs.length) {
          if (r.empty || (r.via === 'api' && r.status === 200)) { sw.over[s.k] = true; continue; } // no (more) results
          unreadable += 1;
          st.sample = { t: Date.now(), url, reader: { ...r, jobs: undefined } };
          if (unreadable >= 3) {
            outcome = { short: 'could not read Naukri results', msg: "Naukri's search page didn't show results the finder can read (3 pages in a row). It may have changed; see the finder settings' last-page details" };
            break outer;
          }
          continue; // retry an unreadable search page before advancing its cursor
        }
        unreadable = 0;
        if (!st.sample || st.sample.reader || Date.now() - st.sample.t > 6 * 3600_000) {
          st.sample = { t: Date.now(), url, via: r.via, total: r.total, first: jobs[0] };
        }

        // Some searches redirect past their final page. Compare every ID so overlapping pages
        // with different middle results are still collected.
        const sig = jobs.map(raw => normalizeJob(raw).id).join('|');
        if (page > 1 && sw.sig[s.k] === sig) { sw.over[s.k] = true; continue; }
        sw.sig[s.k] = sig;
        const now = Date.now();
        for (const raw of jobs) {
          const card = finderEligibility(raw, now);
          const job = card.job;
          const id = job.id;
          if (!id || st.seen[id] || queued.has(id)) continue;
          run.read++;
          st.daily.read++;
          const entry = { title: job.title, company: job.company, url: job.url, loc: job.location,
            exp: job.expText, sal: job.salaryText, posted: job.footer, postedTime: card.post,
            stage: 'card', k: Number(card.keep), sent: 0, pending: card.keep, ai: null, list: null,
            match: null, score: null, w: card.keep ? 'waiting for upload' : card.why };
          if (!card.keep) {
            st.reasons[card.why] = (st.reasons[card.why] || 0) + 1;
            auditNote(id, entry);
            continue;
          }
          st.seen[id] = now;
          queued.add(id);
          st.pending.push(listingRecord(card));
          auditNote(id, entry);
          st.daily.accepted++;
          run.kept++;
          run.fresh++;
        }
        sw.next[s.k] = page + 1;
        await saveState(st);
        if (!st.retryAt || Date.now() >= st.retryAt) {
          if (st.pending.length >= FINDER_LIMITS.uploadMax || Date.now() - flushed >= 30_000) await flush();
        }
        if (outcome) break outer;
      }
    }
  } finally {
    await closeTab(st);
  }
  await flush();
  st.daily.runs = (st.daily.runs || 0) + 1;
  if (outcome) { run.outcome = 'paused'; run.note = outcome.short; }
  noteRun(st, run);
  st.lock = null;
  if (outcome) {
    await halt(st, outcome.short, outcome.msg, outcome.until);
    return { kind: 'halted', ...outcome };
  }
  await saveState(st);
  return { kind: 'ok', ...run };
}

async function runGuarded(trigger) {
  if (running) return { kind: 'busy' };
  running = true;
  const stop = keepAlive();
  try {
    let r = null;
    for (let stretch = 1; ; stretch++) {
      r = await findJobs(stretch === 1 ? trigger : `${trigger}, part ${stretch}`);
      if (r.kind !== 'ok' || r.capped !== 'stretch') break;
      const st = await loadState();
      st.resting = { until: Date.now() + FINDER_LIMITS.restMin * MIN, part: stretch + 1 };
      await saveState(st);
      await sleep(FINDER_LIMITS.restMin * MIN);
      const after = await loadState();
      after.resting = null;
      await saveState(after);
      if (after.halted || !(await loadSettings()).token) break;
    }
    return r;
  } catch (e) {
    const st = await loadState();
    await closeTab(st);
    st.lock = null;
    st.lastRun = { t: Date.now(), trigger, outcome: 'error', note: `internal error: ${e && e.message}` };
    st.runs = [st.lastRun, ...st.runs].slice(0, 12);
    await saveState(st);
    return { kind: 'error', short: 'internal error', msg: String(e && e.message) };
  } finally {
    stop();
    const st = await loadState();
    if (st.lock || st.resting) { st.lock = null; st.resting = null; await saveState(st); }
    running = false;
  }
}
export async function jobsTick() {
  const settings = await loadSettings();
  let st = await loadState();
  const now = Date.now();
  if (running || st.lock?.until > now) return;
  // A worker stopped mid-run can leave the finder's tab open: close it once the run's lock is gone.
  if (st.tab && !running && !(st.lock && st.lock.until > now)) { await closeTab(st); await saveState(st); }

  if (settings.token && st.pending.length && (!st.retryAt || now >= st.retryAt)) {
    running = true;
    try {
      await sendPending(st, settings.token, { trigger: 'retry', day: st.day, browser: browserName(), scope: settings.scope });
    } finally {
      running = false;
    }
  }
  if (!settings.enabled || st.halted || !settings.token) {
    if (st.plan) { st.plan = null; await saveState(st); }
    await ext.alarms.clear('jobs');
    return;
  }

  if (!st.plan) {
    st.plan = nextFinderRun(now, st.lastSlot);
    await saveState(st);
  }
  if (!st.plan) return;
  if (now < st.plan.at) {
    const a = await ext.alarms.get('jobs');
    if (!a || Math.abs(a.scheduledTime - st.plan.at) > 1000) await ext.alarms.create('jobs', { when: st.plan.at });
    return;
  }
  if (running || (st.lock && st.lock.until > now)) return;
  const plan = st.plan;
  // A run you started yourself in the last 45 minutes already covered this slot.
  const recent = st.lastRun && st.lastRun.outcome === 'ok' && now - st.lastRun.t < 45 * MIN;
  const r = recent ? { kind: 'skipped' } : await runGuarded('scheduled');
  if (r.kind === 'busy') return;
  st = await loadState();
  st.lastSlot = plan.slot;
  st.plan = st.halted ? null : nextFinderRun(Date.now(), st.lastSlot);
  await saveState(st);
  if (st.plan) await ext.alarms.create('jobs', { when: st.plan.at });
}

export async function jobsOnStartup() {
  const st = await loadState();
  st.tab = null; // tab ids from the last browser session mean nothing now
  st.lock = null;
  st.resting = null;
  await saveState(st);
}

// ---------------------------------------------------------------- popup and settings page

async function jobsStatus() {
  const settings = await loadSettings();
  const st = await loadState();
  const access = await hasAccess();
  const top = (o, n) => Object.entries(o || {}).sort((a, b) => b[1] - a[1]).slice(0, n);
  const sw = st.sweep;
  // How far the sweep through every search's pages has got.
  const sweep = sw ? {
    n: sw.n, started: sw.started, finished: sw.finished || null, done: !!sw.done, pages: sw.pages,
    searches: sw.size || Object.keys(sw.next || {}).length, over: Object.keys(sw.over || {}).length,
    at: Object.fromEntries(Object.entries(sw.next || {}).filter(([k]) => !(sw.over || {})[k])),
  } : null;
  return {
    settings: {
      enabled: settings.enabled, hasToken: !!settings.token, extraSkills: settings.extraSkills, scope: settings.scope,
      pairedAt: settings.pairedAt, viaSite: PAIR_TOKEN.test(settings.token), minScore: settings.minScore,
    },
    access, running: running || !!(st.lock && st.lock.until > Date.now()),
    day: st.day, daily: st.daily, plan: st.plan || null, halted: st.halted || null,
    lastRun: st.lastRun || null, runs: st.runs, pending: st.pending.length, queued: 0, sweep,
    resting: st.resting && st.resting.until > Date.now() ? st.resting : null, startedOver: st.startedOver || null, removing: 0,
    judged: Object.keys(st.seen).length,
    reasons: top(st.reasons, 24), sample: st.sample || null,
    searches: searchesFor(settings.scope).map((s) => s.k), allSearches: SEARCHES.map((s) => ({ k: s.k, profile: s.profile })),
    rules: RULES, limits: FINDER_LIMITS,
    lowPay: { names: settings.lowPay || [...LOW_PAY_COMPANIES], custom: !!settings.lowPay },
  };
}

/** Your site's page asks, through site-bridge.js: is there a finder here, and does it need a token? */
async function jobsBridgeHello() {
  const s = await loadSettings();
  const st = await loadState();
  const rejected = !!(st.halted && st.halted.short === 'site token rejected');
  return { version: ext.runtime.getManifest().version, scope: s.scope, enabled: s.enabled, needsToken: !s.token || rejected };
}

/**
 * Your site's page, signed in as you, hands over the finder's token (through site-bridge.js).
 * Kept only if your site accepts it; a token it rejects leaves the current one in place.
 */
async function jobsPair({ token }) {
  const t = typeof token === 'string' ? token.trim() : '';
  if (!PAIR_TOKEN.test(t)) return { ok: false, short: 'not a finder token' };
  const access = await hasAccess();
  if (!access.site) return { ok: false, short: 'no access to your site yet (press Allow access in the popup)' };
  const c = await siteCheck(t);
  if (!c.ok && !c.transient) return { ok: false, short: c.short };
  const cur = await loadSettings();
  await ext.storage.local.set({ [S]: cleanSettings({ ...cur, token: t, pairedAt: Date.now() }) });
  if (running) return { ok: true, checked: c.ok, scope: cur.scope };
  const st = await loadState();
  st.siteOkDay = c.ok ? trackerDay(Date.now()) : null;
  if (st.halted && /token|site/.test(st.halted.short)) st.halted = null;
  await saveState(st);
  await jobsTick();
  return { ok: true, checked: c.ok, scope: cur.scope };
}

// What a content script (your site's page, through site-bridge.js) may ask; nothing else.
export const BRIDGE_TYPES = Object.freeze(['jobsBridgeHello', 'jobsPair']);

export const jobsHandlers = {
  jobsStatus,
  jobsBridgeHello,
  jobsPair,
  async jobsSave({ patch = {} }) {
    const cur = await loadSettings();

    const { pairedAt, ...allowed } = patch;
    const next = cleanSettings({ ...cur, ...allowed, ...('token' in allowed ? { pairedAt: null } : {}) });
    await ext.storage.local.set({ [S]: next });
    if (running) return jobsStatus();
    if ('token' in patch) {
      const st = await loadState();
      st.siteOkDay = null; // re-check the site with the new token
      if (st.halted && /token|site/.test(st.halted.short)) st.halted = null;
      await saveState(st);
    }
    if ('enabled' in patch && next.enabled) {
      const st = await loadState();
      st.halted = null;
      await saveState(st);
    }
    await jobsTick();
    return jobsStatus();
  },
  async jobsNow() {
    if (running) return { result: { kind: 'busy' }, status: await jobsStatus() };
    const st = await loadState();
    if (st.halted) return { result: { kind: 'halted', short: st.halted.short }, status: await jobsStatus() };
    runGuarded('manual'); // takes minutes: the popup follows it through jobsStatus
    await sleep(300);
    return { result: { kind: 'started' }, status: await jobsStatus() };
  },
  // The report page: every listing judged (3 days) and, for one kept job, its JD and its rating's prompt and answer.
  async jobsAudit() {
    const list = await auditEntries();
    const st = await loadState();
    return { entries: list, day: st.day, sweep: st.sweep || null, daily: st.daily || {} };
  },
  async jobsAuditDoc(msg) {
    return { doc: await auditDocOf(String(msg && msg.id)) };
  },
  // Wakes the finder as its alarm would (a timed pause is over); returns at once.
  async jobsTickNow() {
    jobsTick().catch(() => {});
    await sleep(300);
    return jobsStatus();
  },
  /**
   * "Unlock": a run that died (the worker was stopped, the extension reloaded) leaves its lock for up
   * to 90 minutes, and the page says "Running now…" with every button off. This clears the lock and
   * closes the finder's tab. Refused while this worker really is in a run.
   */
  async jobsUnlock() {
    if (running) return { result: { kind: 'busy' }, status: await jobsStatus() };
    const st = await loadState();
    await closeTab(st);
    st.lock = null;
    st.resting = null;
    await saveState(st);
    return { result: { kind: 'unlocked' }, status: await jobsStatus() };
  },
  // Test only (needs the jobsDev switch): closes the finder's tab, as you might mid-run.
  async jobsDevCloseTab() {
    const dev = (await ext.storage.local.get('jobsDev')).jobsDev;
    const st = await loadState();
    if (!dev || !st.tab) return { closed: false };
    try { await ext.tabs.remove(st.tab.tabId); } catch { return { closed: false }; }
    return { closed: true };
  },
  async jobsResume() {
    const st = await loadState();
    st.halted = null;

    st.siteOkDay = null;
    st.plan = null;
    await saveState(st);
    await jobsTick();
    return jobsStatus();
  },
  async jobsTest() {
    const s = await loadSettings();
    if (!s.token) return { ok: false, short: 'no token yet' };
    const access = await hasAccess();
    if (!access.site) return { ok: false, short: 'no access to your site yet' };
    return siteCheck(s.token);
  },

  async jobsRescan() {
    const st = await loadState();
    if (running || st.lock?.until > Date.now()) return jobsStatus();
    st.sweep = null;
    st.seen = {};
    st.reasons = {};
    await saveState(st);
    return jobsStatus();
  },
};
