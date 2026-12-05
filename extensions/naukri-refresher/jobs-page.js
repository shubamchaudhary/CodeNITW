import { fmtWhen, istHM } from './lib.js';
import { SITE_JOBS_URL } from './jobs-lib.js';

const ext = globalThis.browser ?? globalThis.chrome;
const $ = (id) => document.getElementById(id);
const send = (type, extra = {}) => ext.runtime.sendMessage({ type, ...extra });
const el = (tag, text, cls) => {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  if (cls) n.className = cls;
  return n;
};

let lowPayLoaded = false;
function renderLowPay(s) {
  if (lowPayLoaded) return;
  $('lowPay').value = s.lowPay.names.join('\n');
  $('lowPayOut').textContent = `${s.lowPay.names.length} companies${s.lowPay.custom ? ' (your list)' : ' (the default list)'}.`;
  lowPayLoaded = true;
}

function chips(root, pairs, empty) {
  root.replaceChildren();
  if (!pairs.length) { root.append(el('span', empty, 'muted small')); return; }
  for (const [k, n] of pairs) root.append(el('span', `${k} · ${n}`, 'chip'));
}

function siteLine(s, now) {
  const line = $('siteLine');
  const rejected = !!(s.halted && s.halted.short === 'site token rejected');
  if (!s.access.site) { line.className = 'small warn'; line.textContent = 'No access to your site yet: press Allow access in the popup.'; return; }
  if (!s.settings.hasToken) { line.className = 'small warn'; line.textContent = 'Not connected yet.'; return; }
  if (rejected) { line.className = 'small err'; line.textContent = 'Your site turned the token down. Open its Job tracker here to connect again.'; return; }
  line.className = 'small ok';
  line.textContent = s.settings.viaSite
    ? `Connected by your site${s.settings.pairedAt ? ` (${fmtWhen(s.settings.pairedAt, now)} IST)` : ''}.`
    : 'Connected with a pasted token.';
}

function render(s) {
  const now = Date.now();
  $('halted').hidden = !s.halted;
  if (s.halted) $('haltedMsg').textContent = s.halted.msg || s.halted.short;
  $('sAccepted').textContent = s.daily.accepted || 0;
  $('sPending').textContent = s.pending;
  siteLine(s, now);
  $('sRead').textContent = s.daily.read || 0;
  $('sPages').textContent = (s.daily && s.daily.pages) || 0;
  $('sSent').textContent = (s.daily && s.daily.uploaded) || 0;
  if (document.activeElement !== $('scope')) $('scope').value = s.settings.scope;
  $('scopeSearches').textContent = `This browser searches: ${s.searches.join(' · ')}.`;
  let next = s.settings.enabled ? (s.plan ? `Next run ${fmtWhen(s.plan.at, now)} IST.` : '') : 'The finder is off (switch it on in the popup); "Find jobs now" still works.';
  if (s.running) next = s.resting ? `Resting until ${fmtWhen(s.resting.until, now)} IST, then part ${s.resting.part} of this run.` : 'Running now…';
  if (s.pending) next += ` ${s.pending} kept jobs wait to be sent.`;
  $('nextLine').textContent = next;
  const w = s.sweep;
  $('sweepLine').textContent = !w ? 'The first run starts the sweep through every page of every search.'
    : w.done ? `Sweep ${w.n} read every page of all ${w.searches} searches (${w.pages} pages, ${fmtWhen(w.started, now)} to ${fmtWhen(w.finished, now)} IST). The next run starts a new one.`
      : `Sweep ${w.n}, started ${fmtWhen(w.started, now)} IST: ${w.over} of ${w.searches} searches read to the end, ${w.pages} pages so far. The next run carries on.`;
  $('rescan').disabled = s.running;
  $('now').disabled = s.running || !s.settings.hasToken || !!s.halted;
  // A run that died keeps the page on "Running now…" for up to 90 minutes: Unlock clears it.
  $('unlock').hidden = !s.running;
  $('token').placeholder = s.settings.hasToken ? 'Saved (paste a new one to replace it)' : 'Paste the token';

  renderLowPay(s);
  chips($('reasons'), s.reasons, 'Nothing yet.');

  const tb = $('runs');
  tb.replaceChildren();
  if (!s.runs.length) {
    const tr = el('tr');
    const td = el('td', 'No runs yet.', 'muted');
    td.colSpan = 8;
    tr.append(td);
    tb.append(tr);
  }
  const scopeLabel = { both: '', backend: ' · Backend', ai: ' · AI' };
  for (const r of s.runs) {
    const tr = el('tr');
    tr.append(el('td', fmtWhen(r.t, now)), el('td', `${r.trigger || ''}${scopeLabel[r.scope] || ''}`), el('td', String(r.pages || 0), 'n'),
      el('td', String(r.jds || 0), 'n'), el('td', String(r.read || 0), 'n'), el('td', String(r.kept || 0), 'n'), el('td', String(r.uploaded || 0), 'n'),
      el('td', r.outcome === 'ok' ? r.note || '' : `${r.outcome}: ${r.note || ''}`, r.outcome === 'ok' ? '' : 'warn'));
    tb.append(tr);
  }

  const R = s.rules;
  $('rules').replaceChildren(
    el('li', 'Each sweep searches the last three days. Saved openings stay in your tracker.'),
    el('li', 'Experience must start below ' + R.maxMinYears + ' years and reach 2 years. A stated salary ceiling must reach ' + R.minPayL + ' LPA. Missing experience or pay is accepted.')
  );
  $('sample').textContent = s.sample ? JSON.stringify(s.sample, null, 2) : 'Nothing read yet.';
}

async function refresh() {
  try { render(await send('jobsStatus')); } catch (e) { $('nextLine').textContent = `Not responding: ${e.message}`; }
}

function showToken(cls, text) {
  const o = $('tokenOut');
  o.hidden = false;
  o.className = `out ${cls}`;
  o.textContent = text;
}

$('connect').addEventListener('click', () => ext.tabs.create({ url: SITE_JOBS_URL, active: true }));
$('saveToken').addEventListener('click', async () => {
  const token = $('token').value.trim();
  if (!token) return showToken('warn', 'Paste the token first.');
  await send('jobsSave', { patch: { token } });
  $('token').value = '';
  const r = await send('jobsTest');
  showToken(r.ok ? 'ok' : 'err', r.ok ? 'Saved. Your site accepts it and knows the job finder.' : `Saved, but: ${r.msg || r.short}.`);
  refresh();
});
$('test').addEventListener('click', async () => {
  const r = await send('jobsTest');
  showToken(r.ok ? 'ok' : 'err', r.ok ? 'Your site accepts the token and knows the job finder.' : `${r.msg || r.short}.`);
});
$('scope').addEventListener('change', async (e) => { await send('jobsSave', { patch: { scope: e.target.value } }); refresh(); });
$('saveLowPay').addEventListener('click', async () => {
  const names = $('lowPay').value.split(/\n|,/).map((x) => x.trim()).filter(Boolean);
  const s = await send('jobsSave', { patch: { lowPay: names } });
  $('lowPayOut').textContent = `Saved ${s.lowPay.names.length} companies ${istHM(Date.now())}. Used for Instahyre’s optional skip rules.`;
});
$('resetLowPay').addEventListener('click', async () => {
  const s = await send('jobsSave', { patch: { lowPay: null } });
  $('lowPay').value = s.lowPay.names.join('\n');
  $('lowPayOut').textContent = `Back to the default list: ${s.lowPay.names.length} companies.`;
});
$('now').addEventListener('click', async () => { $('now').disabled = true; await send('jobsNow'); refresh(); });
$('unlock').addEventListener('click', async () => {
  const r = await send('jobsUnlock');
  if (r.result && r.result.kind === 'busy') window.alert('A run is going in this browser right now: wait for it to end.');
  refresh();
});
$('rescan').addEventListener('click', async () => { await send('jobsRescan'); await send('jobsNow'); refresh(); });
$('resume').addEventListener('click', async () => { await send('jobsResume'); refresh(); });

refresh();
setInterval(refresh, 2000);
