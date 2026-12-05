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
import { upsertJobs, readOpenings } from '../../api/_lib/naukri-jobs.mjs';

const now = Date.now();
const H = 3_600_000;
const card = (over = {}, opts) => finderEligibility(listing(1, over), now, opts);
const exp = (label) => ({ type: 'experience', label });
const sal = (label) => ({ type: 'salary', label });

test('only age, stated years and a known salary ceiling filter cards', () => {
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
  assert.ok(card({ companyName: 'Infosys', isApplied: true }).keep);
  assert.ok(card({ createdDate: now - 71 * H, footerPlaceholderLabel: '2 Days Ago' }).keep);
  assert.equal(card({ createdDate: now - 72 * H, footerPlaceholderLabel: '3 Days Ago' }).keep, false);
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

test('10,050 distinct IDs survive identical titles, retries, time and tied page boundaries', async () => {
  const rows = new Map();
  const store = {
    runTransaction: fn => fn({
      getAll: (...refs) => refs.map(id => ({ ref:id, id, exists:rows.has(id), data:()=>rows.get(id) })),
      set: (id, data) => rows.set(id, {...rows.get(id), ...data}),
    }),
    collection: () => ({
      doc: id => id, select(){return this}, orderBy(){return this},
      startAfter(t,id){this.after=id;return this},
      limit(n){this.n=n;return this},
      get(){
        const docs = [...rows.keys()].sort().reverse().filter(id=>!this.after || id<this.after)
          .slice(0,this.n).map(id=>({id,data:()=>rows.get(id)}));
        return {docs,size:docs.length};
      },
    }),
  };
  const all = Array.from({length:10050}, (_,i)=>({id:String(100000+i),title:'Same title',status:'collected'}));
  for(let i=0;i<all.length;i+=60) await upsertJobs(store,all.slice(i,i+60),{now});
  await upsertJobs(store,[all[0],all[0]],{now:now+9000*H});
  assert.equal(rows.size,all.length);
  assert.equal(rows.get(all[0].id).firstSeen,now);
  const ids = new Set();
  let cursor;
  do {
    const page = await readOpenings(store,'id',cursor);
    for(const j of page.jobs) ids.add(j.id);
    cursor = page.nextCursor && {time:now,id:page.nextCursor.split(':')[1]};
  } while(cursor);
  assert.equal(ids.size, all.length);
});
