// v2 of the job finder (2026-12-03): the only rules outside the LLM (experience, posted pay,
// excluded companies), the LLM's two 1–100 scores taken as given, the rater spread over every key
// and model, and the site's job database (api/_lib/naukri-jobs.mjs) on a fake Firestore.
// Nothing here calls Groq, Naukri or Firestore. Run: node --test extensions/naukri-refresher-dev/
import test from 'node:test';
import assert from 'node:assert/strict';
import { finderEligibility } from '../naukri-refresher/jobs-lib.js';
import { scoreRequest, parseScore, jdForPrompt, SCORE_MODELS, SCORE_RULES } from '../naukri-refresher/score-lib.js';
import { startRater } from '../naukri-refresher/rate.js';
import { RATE } from '../naukri-refresher/rate-lib.js';
import { listing, TEST_RESUME } from './mock-naukri.mjs';
import { upsertJobs, pendingJobs, readDays, jobFields, trimDay, trackerDay, DAY_TOP } from '../../api/_lib/naukri-jobs.mjs';

const now = Date.now();
const H = 3_600_000;
const card = (over = {}, opts) => finderEligibility(listing(1, over), now, opts);
const exp = (label) => ({ type: 'experience', label });
const sal = (label) => ({ type: 'salary', label });

test('admission: only experience, posted pay and excluded companies; title, stack and chips are the LLM\'s call', () => {
  for (const over of [
    { title: 'Frontend Engineer', tagsAndSkills: 'React,Redux' },
    { title: 'QA Engineer', tagsAndSkills: 'Selenium' },
    { title: 'Gardener', tagsAndSkills: '' },
    { placeholders: [exp('0-2 Yrs'), sal('Not disclosed')] },
    { placeholders: [exp('1-3 Yrs'), sal('15-18 Lacs PA')] },
    { placeholders: [exp('2-6 Yrs'), sal('12+ LPA')] }, // a floor only: no ceiling to judge
    { placeholders: [] }, // nothing said
    { createdDate: null, footerPlaceholderLabel: '' }, // no time: Naukri's 1-day filter chose it
  ]) assert.equal(card(over).keep, true, JSON.stringify(over));
  const why = (over, opts) => card(over, opts).why;
  assert.equal(why({ placeholders: [exp('3-6 Yrs')] }), 'asks 3+ years');
  assert.equal(why({ placeholders: [exp('0-1 Yrs')] }), 'experience range ends below 2 years');
  assert.equal(why({ placeholders: [exp('1-3 Yrs'), sal('6-10 Lacs PA')] }), 'posted pay tops out under 18 LPA');
  assert.equal(why({ companyName: 'Capgemini Technology Services India Limited' }), 'excluded company (capgemini)');
  assert.equal(why({ companyName: 'Infosys' }), 'excluded company (infosys)');
  assert.equal(card({ companyName: 'Infosys' }, { lowPay: [' acme '] }).keep, true, 'your own list replaces the default');
  assert.equal(why({ companyName: 'Acme Corp' }, { lowPay: [' acme '] }), 'excluded company (acme)');
  assert.equal(why({ isApplied: true }), 'you applied on Naukri');
  assert.equal(why({ footerPlaceholderLabel: '2 Days Ago', createdDate: now - 48 * H }), 'posted over a day ago');
  assert.equal(card({ footerPlaceholderLabel: '1 Day Ago', createdDate: now - 24 * H }).keep, true);
});

const summaries = { backend: 'Documented skills: Java, Spring Boot', ai: 'Documented skills: Python, LangGraph' };
const item = (id, over = {}) => ({ joint: true, id, t: now, post: now - H, text: 'Build Spring Boot services.', skills: ['Java'],
  o: { title: 'Java Developer ' + id, company: 'Acme', url: 'https://www.naukri.com/x-' + id, postedTime: now - H },
  job: { title: 'Java Developer ' + id, company: 'Acme', exp: '1-3 Yrs', salary: '' }, ...over });

test('the request: fixed rules and both summaries first (cached by Groq), then the job; strict JSON on known models', () => {
  const b = scoreRequest('openai/gpt-oss-20b', summaries, item('1'));
  const p = b.messages[0].content;
  assert.ok(p.startsWith(SCORE_RULES), 'the rules lead');
  assert.ok(p.indexOf(summaries.backend) < p.indexOf('JOB LISTING:') && p.indexOf(summaries.ai) < p.indexOf('JOB LISTING:'));
  assert.equal(b.response_format.type, 'json_schema');
  assert.equal(b.reasoning_effort, 'low');
  assert.equal(scoreRequest('qwen/qwen3.8-27b', summaries, item('1')).reasoning_effort, 'none', 'qwen: no reasoning tokens');
  assert.equal(jdForPrompt('x'.repeat(10_000)).length < 3_600, true, 'a long JD is cut');
  assert.deepEqual(SCORE_MODELS, ['openai/gpt-oss-20b', 'qwen/qwen3.8-27b'], 'gpt-oss-120b stays for DeepLogLens');
});

test("the answer is taken as given: two scores, the higher one's list; anything else is no answer", () => {
  const a = parseScore({ backend: 88, ai: 40, reason: 'Spring Boot microservices.', matched: ['Java', 'Spring Boot'], missing: ['Kotlin'] }, item('1'));
  assert.deepEqual([a.list, a.score, a.backend, a.ai], ['backend', 88, 88, 40]);
  assert.equal(parseScore({ backend: 30, ai: 91, reason: '', matched: [], missing: [] }).list, 'ai');
  assert.equal(parseScore({ backend: 70, ai: 70, reason: '', matched: [], missing: [] }, { job: { title: 'GenAI Engineer' } }).list, 'ai', 'a tie: the title decides');
  assert.equal(parseScore({ backend: 70, ai: 70, reason: '', matched: [], missing: [] }, { job: { title: 'Software Engineer' } }).list, 'backend');
  assert.equal(parseScore({ backend: 0, ai: 50 }), null);
  assert.equal(parseScore({ backend: 101, ai: 50 }), null);
  assert.equal(parseScore('not json'), null);
  assert.equal(parseScore(JSON.stringify({ backend: 12, ai: 5, reason: 'QA role', matched: [], missing: [] })).score, 12, 'a low score is still a score');
});

test('the rater: every key and model take turns, every scored job is kept, a bad answer is retried on another slot', async (t) => {
  const requests = [];
  let bad = 2; // the first two answers are broken
  t.mock.method(globalThis, 'fetch', async (_url, opts) => {
    const body = JSON.parse(opts.body);
    requests.push({ model: body.model, key: opts.headers.authorization });
    await new Promise((r) => setTimeout(r, 3));
    const content = bad-- > 0 ? '{"backend": "high"}' : JSON.stringify({ backend: 80, ai: 20, reason: 'Java.', matched: ['Java'], missing: [] });
    return new Response(JSON.stringify({ choices: [{ message: { content } }], usage: { prompt_tokens: 900, completion_tokens: 60, prompt_tokens_details: { cached_tokens: 700 } } }));
  });
  const jobs = Array.from({ length: 8 }, (_, i) => item(String(i)));
  const rated = [];
  const counts = { calls: 0, rated: {}, tokens: { input: 0, cached: 0, output: 0 }, fails: 0 };
  const rater = startRater(jobs, { keys: ['gsk_' + 'a'.repeat(52), 'gsk_' + 'b'.repeat(52)], model: RATE.model, models: SCORE_MODELS,
    resumes: TEST_RESUME, callsPerDay: 100, counts, onRated: (it, ai) => rated.push({ id: it.id, ai }) });
  await rater.drain(3000);
  assert.equal(rated.length, 8, 'all eight scored (two after a retry)');
  assert.equal(jobs.length, 0);
  assert.ok(rated.every((r) => r.ai.list === 'backend' && r.ai.score === 80 && SCORE_MODELS.includes(r.ai.m)));
  assert.equal(new Set(requests.map((r) => r.model)).size, 2, 'both models used');
  assert.equal(new Set(requests.map((r) => r.key)).size, 2, 'both keys used');
  assert.equal(requests.length, 10);
});

test("a model Groq doesn't serve drops out; the other model carries on", async (t) => {
  t.mock.method(globalThis, 'fetch', async (_url, opts) => {
    const body = JSON.parse(opts.body);
    if (body.model.startsWith('qwen')) return new Response(JSON.stringify({ error: { message: 'The model does not exist', code: 'model_not_found' } }), { status: 404 });
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ backend: 60, ai: 75, reason: 'RAG.', matched: [], missing: [] }) } }] }));
  });
  const jobs = Array.from({ length: 5 }, (_, i) => item(String(i)));
  const rated = [];
  const counts = { calls: 0, rated: {}, tokens: { input: 0, cached: 0, output: 0 }, fails: 0 };
  const rater = startRater(jobs, { keys: ['gsk_' + 'c'.repeat(52)], model: RATE.model, models: SCORE_MODELS, resumes: TEST_RESUME, callsPerDay: 100, counts, onRated: (it, ai) => rated.push(ai) });
  await rater.drain(3000);
  assert.equal(rated.length, 5);
  assert.equal(rater.problem, null);
  assert.ok(rated.every((a) => a.list === 'ai' && a.m === 'openai/gpt-oss-20b'));
});

// ---------------------------------------------------------------- the database, on a fake Firestore

function fakeStore() {
  const data = new Map(); // "col/id" → doc
  const snap = (path) => ({ exists: data.has(path), id: path.split('/')[1], data: () => structuredClone(data.get(path)), get: (k) => data.get(path)?.[k], ref: { path } });
  const store = {
    data,
    collection: (name) => ({
      doc: (id) => ({ id, path: `${name}/${id}` }),
      where: (field, op, value) => ({
        limit: (n) => ({
          get: async () => {
            const docs = [...data.entries()].filter(([k, v]) => k.startsWith(name + '/') && (op === 'in' ? value.includes(v[field]) : op === '==' ? v[field] === value : op === '<' ? v[field] < value : false))
              .slice(0, n).map(([k]) => snap(k));
            return { size: docs.length, docs };
          },
        }),
      }),
    }),
    getAll: async (...refs) => refs.map((r) => snap(r.path)),
    batch: () => {
      const ops = [];
      return {
        set: (ref, d, o) => ops.push(() => data.set(ref.path, o?.merge ? { ...(data.get(ref.path) || {}), ...d } : d)),
        delete: (ref) => ops.push(() => data.delete(ref.path)),
        commit: async () => ops.forEach((f) => f()),
      };
    },
    runTransaction: async (fn) => fn({ get: async (ref) => snap(ref.path), set: (ref, d) => data.set(ref.path, d) }),
  };
  return store;
}

const dbJob = (id, status, score = null, over = {}) => ({
  id, title: 'Java Developer', company: 'Acme', url: `https://www.naukri.com/job-listings-x-${id}`, exp: '1-3 Yrs', postedTime: now - H,
  jd: 'Build Spring Boot services.', status, ...(score && { score }), ...over,
});

test('the database: a job is stored when its JD is read, scored later, and listed on its day', async () => {
  const store = fakeStore();
  const day = trackerDay(now);
  let r = await upsertJobs(store, [dbJob('111111', 'pending'), dbJob('222222', 'pending'), { id: 'bad id!' }], { now });
  assert.deepEqual([r.saved, r.scored, r.skipped], [2, 0, 1]);
  assert.equal(store.data.get('naukriJobs/111111').pendingDay, day);
  assert.equal((await pendingJobs(store, { now })).length, 2, 'waiting for a score, with their JD');

  r = await upsertJobs(store, [dbJob('111111', 'scored', { backend: 91, ai: 30, list: 'backend', reason: 'Java.', matched: ['Java'], missing: [], model: 'openai/gpt-oss-20b' }, { jd: '' })],
    { now: now + 1000, summary: { browser: 'Chrome', scope: 'both', pages: 10 } });
  const doc = store.data.get('naukriJobs/111111');
  assert.equal(doc.status, 'scored');
  assert.equal(doc.score, 91);
  assert.equal(doc.pendingDay, null);
  assert.equal(doc.jd, 'Build Spring Boot services.', 'an empty JD never replaces the stored one');
  assert.equal(doc.firstSeen, now, 'first seen stays');
  assert.deepEqual((await pendingJobs(store, { now })).map((d) => d.id), ['222222']);

  // The other browser sends the same job again, still pending: the score stays.
  await upsertJobs(store, [dbJob('111111', 'pending')], { now: now + 2000 });
  assert.equal(store.data.get('naukriJobs/111111').status, 'scored');
  assert.equal(store.data.get('naukriJobs/111111').score, 91);

  const [today] = await readDays(store, { now, n: 1 });
  assert.equal(today.day, day);
  assert.deepEqual(today.counts, { backend: 1, ai: 0 });
  assert.equal(today.jobs['111111'].sc, 91);
  assert.equal(today.jobs['111111'].jd, undefined, 'no JD in the day list');
  assert.equal(today.runs['Chrome-both'].pages, 10);
});

test('the day list keeps the best of each list; a score out of 1–100 is not stored', () => {
  const jobs = {};
  for (let i = 0; i < DAY_TOP + 50; i++) jobs[`b${i}`] = { L: 'backend', sc: (i % 100) + 1 };
  jobs.a1 = { L: 'ai', sc: 5 };
  const out = trimDay(jobs);
  assert.equal(Object.values(out).filter((e) => e.L === 'backend').length, DAY_TOP);
  assert.ok(out.a1, 'the other list keeps its own');
  assert.ok(Object.values(out).filter((e) => e.L === 'backend').every((e) => e.sc >= 5));
  assert.equal(jobFields(dbJob('333333', 'scored', { backend: 0, ai: 50 })), null);
  assert.equal(jobFields(dbJob('333333', 'scored', { backend: 50, ai: 50.5 })), null);
  assert.equal(jobFields({ ...dbJob('333333', 'pending'), url: 'javascript:alert(1)' }).url, undefined);
});
