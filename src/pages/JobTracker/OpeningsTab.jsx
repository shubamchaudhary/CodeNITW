import React, { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { getAuth } from "firebase/auth";
import { toast } from "react-toastify";
import { HiOutlineExternalLink, HiCheck, HiX, HiChevronLeft, HiChevronRight } from "react-icons/hi";
import { GLASS, GLASS_TRACK, SEGMENT_ON, SEGMENT_OFF } from "../../components/glass";
import { normalizeUrl } from "./shared";
// The low-pay employers the radar and the job finder leave out (IT services and consulting firms).
import { lowPayMatch } from "../../../extensions/naukri-refresher/low-pay.js";
import { jobKeys, roleKey } from "./jobKeys";

// Owner-only feed from the job radar (scripts/radar/run.mjs). The radar runs on
// the owner's PC five times a day and POSTs to /api/radar, which keeps the openings
// of the last 15 days in Firestore; this tab reads them back, page by page.
// Each opening has already passed the radar's checks: backend title in India,
// a years range that includes 2, a skills match above 0, and no posted salary
// topping out under 22 LPA. The pay label says how likely it is to reach the
// 25 LPA minimum.
//
// The last load is kept on this device for CACHE_TTL (30 min), so the tab
// opens instantly; past that it's still shown while a fresh copy loads.
//
// It's a triage board: BATCH cards at a time, highest score first (or newest
// first), each with its title, pay, years and skills right above its three
// buttons (skip, open, To Apply), so deciding takes no travel across the
// screen. A decided card leaves and the next one fills its place; "Next 20"
// moves past a batch without deciding it. "Add top 50" puts the TOP_N highest
// scores in To Apply at once. Every decision can be undone from its toast.

const BATCH = 20;
const TOP_N = 50; // "Add top 50": how many go to To Apply in one click
const byScore = (a, b) => (b.matchScore || 0) - (a.matchScore || 0);
const NEW_HOURS = 30; // "new" = first stored by a run in roughly the last day
const API_PAGE = 200; // openings per /api/radar request
const MAX_API_PAGES = 10;

// The radar keeps only openings whose asked range includes 2 years ("fits") or
// that don't say ("unknown"), from employers off the low-pay list (low-pay.js).
// Anything else still stored from older rules, and any 0 skills match, is
// hidden here until the next run deletes it.
const EXP_LABEL = { fits: "2 yrs in range", unknown: "yrs ?" };
const EXP_CLS = {
  fits: "bg-success-subtle text-success-fg  ",
  unknown: "bg-surface-hover text-fg-subtle  ",
};
const relevant = (o) => (o.exp === "fits" || o.exp === "unknown" || !o.exp) && o.matchScore > 0 && !lowPayMatch(o.company);

// "1–3 yrs", "2+ yrs", or null when the posting doesn't say.
function yearsText(o) {
  if (o.minYoe == null) return null;
  return o.maxYoe != null ? `${o.minYoe}–${o.maxYoe} yrs` : `${o.minYoe}+ yrs`;
}
// Pay against the 25 LPA minimum (scripts/radar/pay.mjs). Nothing that could
// reach it is dropped by the radar, so every label is shown by default.
const PAY_LABEL = {
  meets: "Preferred · 25L+",
  target: "Meets target · 20L+",
  negotiable: "Negotiable · 18L+",
  close: "pay close",
  fifteen: "15L+ posted",
  hidden: "pay hidden",
  likely: "25L+ likely",
  maybe: "pay maybe",
  low: "pay low",
  unlikely: "pay unlikely",
  unknown: "pay ?",
};
const PAY_HINT = {
  meets: "The salary reaches the preferred 25 LPA",
  target: "The salary reaches 20 LPA",
  negotiable: "The salary reaches the negotiable floor of 18 LPA",
  close: "Posted salary tops out at 22–25L, or a figure from the description text",
  fifteen: "The posted salary reaches 15L but not 22L (Naukri job finder)",
  hidden: "The employer hid the salary on the listing; Naukri's own data has this range (Naukri job finder)",
  likely: "levels.fyi: a quarter of this company's India engineers earn 25L+ even at its 25th percentile",
  maybe: "levels.fyi: this company's India median is 25L+",
  low: "levels.fyi: median under 25L, but its top 10% earn 25L+",
  unlikely: "levels.fyi: even this company's top 10% in India earn under 25L",
  unknown: "No pay data",
};
const PAY_CLS = {
  meets: "bg-success-subtle text-success-fg  ",
  close: "bg-lime-100 text-lime-700 dark:bg-lime-900/40 dark:text-lime-300",
  target: "bg-success-subtle text-success-fg",
  negotiable: "bg-surface-hover text-fg",
  fifteen: "bg-lime-100 text-lime-700 dark:bg-lime-900/40 dark:text-lime-300",
  hidden: "bg-surface-hover text-fg  ",
  likely: "bg-success-subtle text-success-fg  ",
  maybe: "bg-warning-subtle text-warning-fg  ",
  low: "bg-surface-hover text-fg  ",
  unlikely: "bg-danger-subtle text-danger-fg  ",
  unknown: "bg-surface-hover text-fg-subtle  ",
};

// The LLM's score (1–100); 0 when there's none.
const aiScore = (o) => (o.ai && o.ai.s >= 1 ? o.ai.s : 0);
// Older decisions and lower scores are available through Review other candidates.
const MIN_SHOW = 70;
const lowRated = (o) => aiScore(o) > 0 && aiScore(o) < MIN_SHOW;
// What the AI rating rests on, for its tooltip.
const LEVEL_TEXT = { junior: "junior", mid: "mid-level", senior: "senior", lead: "lead" };
const PAY_FROM = { posted: "the salary it shows", web: "a web lookup of the company's pay at about 2 years", model: "what the LLM knows of the company", guess: "the LLM's guess (not counted)" };
function aiHint(ai) {
  if (ai.v >= 6) return [`LLM score ${ai.s}/100 for this list (Backend ${ai.b}, AI ${ai.i})${ai.m ? `, ${ai.m}` : ""}.`, ai.why, ai.have?.length && "Has: " + ai.have.join(", "), ai.miss?.length && "Missing: " + ai.miss.join(", ")].filter(Boolean).join("\n");
  if (ai.v >= 5) return [ai.why, ai.supporting?.[1] && `Supporting stack ${ai.supporting[0]}/${ai.supporting[1]}`, ai.have?.length && "Covered: " + ai.have.join(", "), ai.miss?.length && "Missing: " + ai.miss.join(", ")].filter(Boolean).join("\n");
  if (ai.v >= 4) return `Groq rated this job ${ai.s}/100 against both profiles. ${ai.why || ""}`;
  const lines = [
    ai.rel != null
      ? `AI rating ${ai.s}/100: 55% the LLM's relevance against your list's strict rules (${ai.rel}), 45% the requirements your resume provably meets (${ai.fit}).`
      : `AI rating ${ai.s}/100: an LLM read the JD against your resume; the rating is worked out from what it found, with fixed weights.`,
    ai.rej ? "On your never-wanted list: 15 at most." : null,
    ai.why ? `Rating explanation: ${ai.why}` : null,
    ai.pay?.from ? `Pay at about 2 years: ${ai.pay.lo}–${ai.pay.hi} LPA, from ${PAY_FROM[ai.pay.from] || ai.pay.from}${ai.pay.ok === "low" ? " (under 18: the rating is held at 35)" : ""}.` : null,
    `Must-haves your resume shows: ${ai.m[0]} of ${ai.m[1]}.`,
    ai.have?.length ? `✓ ${ai.have.join(", ")}` : null,
    ai.part?.length ? `½ ${ai.part.join(", ")}` : null,
    ai.miss?.length ? `✗ ${ai.miss.join(", ")}` : null,
    `Role: ${ai.role}, ${LEVEL_TEXT[ai.lvl] || ai.lvl}${ai.yrs != null ? `, asks ${ai.yrs}+ years` : ""}.`,
    ai.uv ? `${ai.uv} claim${ai.uv === 1 ? "" : "s"} without a quote from your resume counted as not met.` : null,
    ai.thin ? "The JD names fewer than 3 requirements, so the rating is held at 75 or less." : null,
  ];
  return lines.filter(Boolean).join("\n");
}
// "14:05", or "20 Nov, 14:05" when it wasn't today.
function sentAt(t) {
  const d = new Date(t);
  return Date.now() - t < 20 * 3600000
    ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}
const MODE_KEY = "openingsMode.v1";
function readMode() {
  try {
    const m = localStorage.getItem(MODE_KEY);
    return m === "naukri" || m === "all" ? m : null;
  } catch (_) {
    return null;
  }
}
function writeMode(m) {
  try {
    localStorage.setItem(MODE_KEY, m);
  } catch (_) {
    // not saved: the tab just opens on the default next time
  }
}

// "just now" / "3 h ago" / "2 days ago" from epoch ms.
function hoursAgo(t) {
  if (!t) return "";
  const m = Math.floor((Date.now() - t) / 60000);
  if (m < 60) return m < 2 ? "just now" : `${m} min ago`;
  if (m < 24 * 60) return `${Math.floor(m / 60)} h ago`;
  const d = Math.floor(m / (24 * 60));
  return d === 1 ? "1 day ago" : `${d} days ago`;
}
const SOURCE_LABEL = {
  board: "Company board",
  riley: "ATS dataset",
  careerops: "career-ops",
  naukri: "Naukri",
  indeed: "Indeed",
  glassdoor: "Glassdoor",
  linkedin: "LinkedIn",
};

// Same opaque card as the Pipeline tab's.
const CARD =
  "bg-canvas border border-line     ";
const ACTION = "inline-flex items-center justify-center gap-1 text-xs font-semibold py-2 rounded-lg transition-colors";

function scoreCls(s) {
  if (s >= 70) return "bg-success-subtle text-success-fg  ";
  if (s >= 45) return "bg-surface-hover text-fg  ";
  if (s >= 25) return "bg-warning-subtle text-warning-fg  ";
  return "bg-surface-hover text-fg-subtle  ";
}

// Snippets stored before the radar cleaned escaped HTML can still hold "<p>"
// or "&#43;"; show them as text.
function plainText(s) {
  return String(s)
    .replace(/<[^>]*>/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
}

// "today" / "3d ago" from epoch ms or a date string.
function ago(t) {
  const ms = typeof t === "number" ? t : Date.parse(t || "");
  if (!ms) return "";
  const h = Math.floor((Date.now() - ms) / 3600000);
  return h < 24 ? "today" : `${Math.floor(h / 24)}d ago`;
}

// Every stored opening (newest first): one request for the API's snapshot,
// following its page cursor only if there's no snapshot yet.
async function loadRadar() {
  const user = getAuth().currentUser;
  const token = user && (await user.getIdToken());
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const openings = [];
  let summary = null;
  let finderSummary = null;
  let finderRuns = null;
  let cursor = null;
  for (let page = 0; page < MAX_API_PAGES; page++) {
    const q = cursor ? `?limit=${API_PAGE}&cursor=${encodeURIComponent(cursor)}` : `?all=1&limit=${API_PAGE}`;
    const res = await fetch(`/api/radar${q}`, { headers });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) throw new Error(data?.error || `HTTP ${res.status}`);
    if (page === 0) {
      summary = data.summary;
      finderSummary = data.finderSummary || null;
      finderRuns = data.finderRuns || null;
    }
    openings.push(...data.openings);
    cursor = data.nextCursor;
    if (!cursor) break;
  }
  return { summary, finderSummary, finderRuns, openings };
}

async function loadFinderPage(cursor, day, signal) {
  const token = await getAuth().currentUser?.getIdToken();
  const params = new URLSearchParams({ naukri: "openings" });
  if (cursor) params.set("cursor", cursor);
  if (day) params.set("day", day);
  const res = await fetch("/api/radar?" + params, { signal, headers: token ? { Authorization: "Bearer " + token } : {} });
  const data = await res.json();
  if (!res.ok || !Array.isArray(data.jobs)) throw new Error(data.error || "Could not read saved openings");
  return data;
}

// The last load, kept on this device so the tab opens instantly. Older than
// CACHE_TTL it's still shown at once, and refreshed in the background (the
// radar only uploads five times a day, so it's rarely far behind).
const CACHE_KEY = "radarOpeningsCache.v1";
const CACHE_TTL = 30 * 60 * 1000;

function readCache() {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_KEY));
    return c?.data?.openings ? c : null;
  } catch (_) {
    return null;
  }
}

function writeCache(data) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), data }));
  } catch (_) {
    // full or unavailable: the tab just loads from the API next time
  }
}

function minutesAgo(t) {
  const m = Math.floor((Date.now() - t) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ago`;
}

function Chip({ on, onClick, children, title }) {
  return (
    <button
      onClick={onClick}
      title={title}
      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
        on ? SEGMENT_ON : `text-fg-muted  hover:bg-surface-hover  ${SEGMENT_OFF}`
      }`}
    >
      {children}
    </button>
  );
}

const Tag = ({ cls, title, children }) => (
  <span title={title} className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${cls}`}>
    {children}
  </span>
);

// One opening. Everything needed to decide sits above its three buttons.
const PAY_MATCH_CLS = { ok: "bg-success-subtle text-success-fg", close: "bg-surface-hover text-fg", low: "bg-danger-subtle text-danger-fg", unknown: "bg-surface-hover text-fg-subtle" };
const prettyJson = (t) => {
  try {
    return JSON.stringify(JSON.parse(t), null, 2);
  } catch (_) {
    return t;
  }
};

// The AI rating's one-line reason, its pay match, and the prompt it was sent with the LLM's raw
// answer (read from the API on demand: GET /api/radar?debug=<id>), for checking a rating.
function AiExtra({ o }) {
  const [open, setOpen] = useState(false);
  const [dbg, setDbg] = useState(null); // { loading } | { error } | { dbg }
  const ai = o.ai;
  if (!ai) return null;
  const p = ai.pay;
  const toggle = async () => {
    setOpen((v) => !v);
    if (open || (dbg && !dbg.error)) return;
    setDbg({ loading: true });
    try {
      const user = getAuth().currentUser;
      const token = user && (await user.getIdToken());
      const res = await fetch(`/api/radar?debug=${encodeURIComponent(o.id)}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) throw new Error(data?.error || `HTTP ${res.status}`);
      setDbg({ dbg: data.dbg });
    } catch (e) {
      setDbg({ error: e.message });
    }
  };
  const d = dbg?.dbg;
  return (
    <div className="flex flex-col gap-1">
      {ai.why && (
        <p className={`text-[11px] leading-snug ${ai.rej ? "text-danger-fg" : "text-fg-muted"}`} title="The reason for the final rating">
          {ai.rej ? "✗ " : ""}
          {ai.why}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-1">
        {ai.rel != null && ai.v < 4 && (
          <Tag cls="bg-surface-hover text-fg" title="The LLM's relevance (1–100) against your list's strict prompt · the requirements score worked out in code">
            relevance {ai.rel} · fit {ai.fit}
          </Tag>
        )}
        {p?.from && (
          <Tag cls={PAY_MATCH_CLS[p.ok] || PAY_MATCH_CLS.unknown} title={`The company's pay at about 2 years, from ${PAY_FROM[p.from] || p.from}`}>
            {p.lo === p.hi ? `≈${p.hi}` : `${p.lo}–${p.hi}`} LPA{p.from === "guess" ? "?" : ""}{p.from === "web" ? " est." : ""}{({ok: " · Preferred", close: " · Meets target", flex: " · Negotiable"})[p.ok]}
          </Tag>
        )}
        {ai.v < 6 && (
          <button onClick={toggle} className="text-[10px] font-semibold text-accent-fg hover:underline">
            {open ? "Hide prompt and answer" : "Prompt and answer"}
          </button>
        )}
      </div>
      {open && (
        <div className="rounded border border-line bg-canvas p-2 text-[10px] max-h-96 overflow-auto">
          {dbg?.loading ? (
            "Loading…"
          ) : dbg?.error ? (
            `Couldn't load it (${dbg.error}).`
          ) : !d ? (
            "Not kept for this rating: it was rated before prompts were kept. Start over in the job finder rates everything again."
          ) : (
            <>
              <div className="font-semibold text-fg-muted">
                Prompt sent to {d.m} {d.t ? `on ${new Date(d.t).toLocaleString()}` : ""}
              </div>
              <pre className="whitespace-pre-wrap break-words text-fg-subtle font-mono">{d.p}</pre>
              <div className="mt-2 font-semibold text-fg-muted">The LLM&apos;s answer</div>
              <pre className="whitespace-pre-wrap break-words text-fg-subtle font-mono">{prettyJson(d.o)}</pre>
              {d.pay && (
                <>
                  <div className="mt-2 font-semibold text-fg-muted">Pay lookup</div>
                  <pre className="whitespace-pre-wrap break-words text-fg-subtle font-mono">{d.pay}</pre>
                </>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function OpeningCard({ o, isNew, onSkip, onApply }) {
  const years = yearsText(o);
  return (
    <div className={`${CARD} rounded-lg p-3.5 h-full flex flex-col gap-2`}>
      <div className="flex items-center gap-1.5 min-w-0">
        <span
          className={`shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded ${scoreCls(o.matchScore)}`}
          title="How much of the tech this job asks for is on your resume"
        >
          {o.matchScore}% match
        </span>
        {o.ai && (
          <span className={`shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded ${scoreCls(o.ai.s)}`} title={aiHint(o.ai)}>
            {o.ai.v >= 6 ? "Score" : "AI"} {o.ai.s}
          </span>
        )}
        {isNew && <Tag cls="bg-success-subtle text-success-fg ">NEW</Tag>}
        <span className="text-xs font-semibold text-fg-muted truncate">{o.company}</span>
        <span className="ml-auto shrink-0 text-[10px] text-fg-subtle">{ago(o.openedAt)}</span>
      </div>

      <a
        href={o.url}
        target="_blank"
        rel="noreferrer"
        className="text-sm font-semibold leading-snug text-accent-fg hover:underline line-clamp-2"
        title={o.title}
      >
        {o.title}
      </a>
      <div className="text-[11px] text-fg-subtle truncate" title={o.location}>
        {o.location || "India"} · {(o.sources || [o.source]).map((k) => SOURCE_LABEL[k] || k).join(" + ")}
      </div>

      <div className="flex flex-wrap gap-1">
        <Tag cls={EXP_CLS[o.exp] || EXP_CLS.unknown} title={years ? `Asks for ${years}` : "The posting doesn't say how many years"}>
          {years || EXP_LABEL.unknown}
        </Tag>
        <Tag
          cls={PAY_CLS[o.pay?.verdict] || PAY_CLS.unknown}
          title={[PAY_HINT[o.pay?.verdict], o.pay?.text].filter(Boolean).join("\n") || PAY_HINT.unknown}
        >
          {PAY_LABEL[o.pay?.verdict] || PAY_LABEL.unknown}
        </Tag>
      </div>

      {(o.matched?.length > 0 || o.missing?.length > 0) && (
        <div className="flex flex-wrap gap-1">
          {(o.matched || []).slice(0, 6).map((m) => (
            <Tag
              key={m.skill}
              cls={
                m.type === "want"
                  ? "bg-surface-hover text-fg  "
                  : "bg-success-subtle text-success-fg  "
              }
              title={m.type === "want" ? "A skill you want to grow into" : "On your resume"}
            >
              {m.type === "want" ? "↗" : "✓"} {m.skill}
            </Tag>
          ))}
          {(o.missing || []).slice(0, 3).map((s) => (
            <Tag key={s} cls="bg-danger-subtle text-danger-fg  " title="Asked for, not on your resume">
              ✗ {s}
            </Tag>
          ))}
        </div>
      )}

      <AiExtra o={o} />

      {o.snippet && <p className="text-[11px] leading-relaxed text-fg-subtle line-clamp-2">{plainText(o.snippet)}</p>}

      <div className="mt-auto pt-1 grid grid-cols-3 gap-1.5">
        <button
          onClick={onSkip}
          title="Not for me"
          className={`${ACTION} border border-line text-danger-fg hover:bg-surface-hover `}
        >
          <HiX className="w-3.5 h-3.5" /> Skip
        </button>
        <a
          href={o.url}
          target="_blank"
          rel="noreferrer"
          title="Open the posting in a new tab"
          className={`${ACTION} border border-line-strong text-fg-muted hover:bg-surface-hover `}
        >
          <HiOutlineExternalLink className="w-3.5 h-3.5" /> Open
        </a>
        <button onClick={onApply} title="Save in To Apply" className={`${ACTION} bg-success hover:opacity-90 text-white`}>
          <HiCheck className="w-3.5 h-3.5" /> To Apply
        </button>
      </div>
    </div>
  );
}

function FinderCard({ o, onSkip, onApply, onApplied, handled }) {
  const posted = o.postedTime;
  return (
    <div className={CARD + " rounded-lg p-4 flex flex-col gap-2"}>
      <div className="flex justify-between gap-2 text-xs text-fg-subtle">
        <span>{o.company}</span>
        <span className="shrink-0">{posted ? hoursAgo(posted) : "Date unknown"}</span>
      </div>
      <a href={o.url} target="_blank" rel="noreferrer" className="font-semibold text-brand-fg hover:underline">{o.title || "Open listing"}</a>
      <p className="text-xs text-fg-subtle">{o.location}</p>
      <div className="flex flex-wrap gap-1">
        <Tag cls="bg-surface-hover text-fg">{o.experience || yearsText(o) || "Experience unspecified"}</Tag>
        <Tag cls="bg-surface-hover text-fg">{o.salary || o.pay?.text || "Pay undisclosed"}</Tag>
      </div>
      {Array.isArray(o.tags) && o.tags.length > 0 && <p className="text-xs">{o.tags.join(", ")}</p>}
      {o.snippet && <p className="text-xs text-fg-subtle line-clamp-3">{plainText(o.snippet)}</p>}
      {handled ? <span className="text-xs text-fg-muted">{handled}</span> : (
        <div className="mt-auto pt-2 grid grid-cols-3 gap-2">
          <button onClick={onSkip} className={ACTION + " border border-line text-danger-fg"}>Skip</button>
          <button onClick={onApply} className={ACTION + " border border-line"}>To Apply</button>
          <button onClick={onApplied} className={ACTION + " bg-success text-white"}>Applied</button>
        </div>
      )}
    </div>
  );
}

function Pager({ page, pages, from, to, total, onPage }) {
  const btn =
    "inline-flex items-center gap-0.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-line-strong text-fg-muted hover:bg-surface-hover disabled:opacity-40 disabled:pointer-events-none";
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-fg-subtle">
        {from}–{to} of {total}
      </span>
      <button className={btn} disabled={page === 0} onClick={() => onPage(page - 1)}>
        <HiChevronLeft className="w-3.5 h-3.5" /> Previous {BATCH}
      </button>
      <button className={btn} disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>
        Next {BATCH} <HiChevronRight className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

export default function OpeningsTab({ finderExt, queuedUrls, takenRoles, dismissedUrls, hidden, onHide, onUnhide, onUnhideAll, addJob, removeJob, addJobs, removeJobs }) {
  const [cached] = useState(readCache);
  const [radar, setRadar] = useState(cached?.data || null);
  const [loadedAt, setLoadedAt] = useState(cached?.at || null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [exp, setExp] = useState({ fits: true, unknown: true });
  const [pay, setPay] = useState(() => Object.fromEntries(Object.keys(PAY_LABEL).map((k) => [k, true])));
  const [source, setSource] = useState("all");
  const [newOnly, setNewOnly] = useState(false);
  const [listedOnly, setListedOnly] = useState(true);
  const [showLow, setShowLow] = useState(false); // AI ratings under MIN_SHOW: hidden unless asked for
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState("score"); // "score" | "recent"
  const [modePref, setModePref] = useState(readMode); // "naukri" | "all", remembered on this device

  const [finderPage, setFinderPage] = useState({ rows: [], nextCursor: null });
  const [request, setRequest] = useState({ day: "", cursor: null });
  const [finderLoading, setFinderLoading] = useState(true);
  const [finderError, setFinderError] = useState("");
  const [finderQuery, setFinderQuery] = useState("");
  const [includeHandled, setIncludeHandled] = useState(false);
  const [finderIndex, setFinderIndex] = useState(0);
  // Fetch when there's no copy on this device or it's older than CACHE_TTL;
  // a copy that's there is shown meanwhile. `refresh` forces it.
  const [reloads, setReloads] = useState(0);
  const refresh = () => setReloads((n) => n + 1);
  useEffect(() => {
    if (reloads === 0 && cached && Date.now() - cached.at < CACHE_TTL) return undefined;
    let alive = true;
    setLoading(true);
    loadRadar()
      .then((d) => {
        if (!alive) return;
        setRadar(d);
        setLoadedAt(Date.now());
        setError(null);
        writeCache(d);
      })
      .catch((e) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [reloads, cached]);


  useEffect(() => {
    const controller = new AbortController();
    setFinderLoading(true);
    setFinderError("");
    loadFinderPage(request.cursor, request.day, controller.signal)
      .then(({ jobs, nextCursor }) => {
        if (controller.signal.aborted) return;
        const rows = jobs.map(j => ({ ...j, id: "nk:" + j.id, openingId: j.id, finder: "naukri", experience: j.exp }));
        setFinderPage(prev => ({ rows: request.cursor ? [...prev.rows, ...rows] : rows, nextCursor }));
      })
      .catch(e => { if (!controller.signal.aborted) setFinderError(e.message); })
      .finally(() => { if (!controller.signal.aborted) setFinderLoading(false); });
    return () => controller.abort();
  }, [request]);


  // A filter change starts again from the first page.
  useEffect(() => setPage(0), [exp, pay, source, newOnly, listedOnly, query, sort, showLow]);

  const openings = radar?.openings || [];
  const isNew = (o) => Date.now() - (o.firstSeen || 0) < NEW_HOURS * 3600000;
  const urlOf = (o) => normalizeUrl(o.url) || o.url;


  const naukri = useMemo(() => {
    const byId = new Map();
    const legacy = openings.filter(o => o.finder === "naukri");
    for (const o of [...legacy, ...finderPage.rows]) {
      const id = String(o.openingId || o.id);
      const previous = byId.get(id);
      byId.set(id, { ...previous, ...o, id: "nk:" + id, skipped: previous?.skipped || hidden[o.id] || hidden["nk:" + id] });
    }
    const all = [...byId.values()].sort((a,b) => (b.firstSeen || b.openedAt || 0) - (a.firstSeen || a.openedAt || 0));
    return { all, ids: new Set(legacy.map(o => o.id)), keys: new Set(all.flatMap(jobKeys)) };
  }, [openings, finderPage, hidden]);
  const taken = (o) => queuedUrls.has(urlOf(o)) || (!!takenRoles && takenRoles.has(roleKey(o.company, o.title)));

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = openings.filter(
      (o) =>
        !naukri.ids.has(o.id) &&
        !(o.finder === "naukri" && !(o.sources || []).some((src) => src !== "naukri")) &&
        !jobKeys(o).some((k) => naukri.keys.has(k)) &&
        relevant(o) &&
        !hidden[o.id] &&
        !taken(o) &&
        !dismissedUrls.has(urlOf(o)) &&
        (!listedOnly || o.active) &&
        exp[o.exp || "unknown"] !== false &&
        pay[o.pay?.verdict || "unknown"] !== false &&
        (source === "all" || o.source === source || o.sources?.includes(source)) &&
        (!newOnly || isNew(o)) &&
        (!q || `${o.company} ${o.title} ${o.location}`.toLowerCase().includes(q))
    );
    // Array sort is stable, so equal scores keep the newest-first order. Highest score: the AI
    // rating first (rated ones before the rest), then the skills match.
    if (sort === "score") list.sort((a, b) => aiScore(b) - aiScore(a) || byScore(a, b));
    const low = list.filter(lowRated).length;
    const out = showLow ? list : list.filter((o) => !lowRated(o));
    out.low = low;
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openings, naukri, hidden, queuedUrls, takenRoles, dismissedUrls, listedOnly, exp, pay, source, newOnly, query, sort, showLow]);

  const sources = useMemo(() => [...new Set(openings.flatMap((o) => o.sources || [o.source]))], [openings]);
  const hiddenCount = openings.filter((o) => hidden[o.id]).length;


  const mode = modePref || "naukri";
  const setMode = (m) => {
    setModePref(m);
    writeMode(m);
  };

  // An error only blocks the tab when there's nothing to show; otherwise the
  // header says the refresh failed and the copy stays up.
  if (mode !== "naukri" && error && !radar) {
    return (
      <div className={`${GLASS} rounded-lg p-8 text-center text-sm text-fg-subtle `}>
        {error === "not-found"
          ? "Openings are only available on the owner account."
          : "No radar data yet. It appears after the radar on your PC uploads its first run (scripts/radar/README.md)."}
        <div className="mt-1 text-xs text-fg-subtle">({error})</div>
      </div>
    );
  }
  if (mode !== "naukri" && !radar) return <div className={`${GLASS} rounded-lg p-8 text-center text-sm text-fg-subtle`}>Loading openings…</div>;

  const s = radar?.summary || {};
  const toggle = (setter) => (k) => setter((prev) => ({ ...prev, [k]: !prev[k] }));

  // Deciding a card removes it from `shown`, so the batch refills from the next one.
  const pages = Math.max(1, Math.ceil(shown.length / BATCH));
  const current = Math.min(page, pages - 1);
  const batch = shown.slice(current * BATCH, current * BATCH + BATCH);
  const pager = (
    <Pager
      page={current}
      pages={pages}
      from={shown.length ? current * BATCH + 1 : 0}
      to={current * BATCH + batch.length}
      total={shown.length}
      onPage={(p) => {
        setPage(p);
        window.scrollTo({ top: 0, behavior: "smooth" });
      }}
    />
  );

  const undoToast = (text, undo) =>
    toast.info(
      ({ closeToast }) => (
        <span className="text-sm">
          {text}{" "}
          <button
            onClick={() => {
              undo();
              closeToast();
            }}
            className="underline font-semibold"
          >
            Undo
          </button>
        </span>
      ),
      { autoClose: 5000 }
    );

  const skip = (o) => {
    onHide(o.id);
    undoToast(
      <>
        Skipped <span className="font-semibold">{o.company}</span>
      </>,
      () => onUnhide(o.id)
    );
  };
  // An opening as a pipeline job. One from the Naukri job finder keeps its list, so the
  // Pipeline says which Naukri account to apply from.
  const jobOf = (o, stage) => ({
    companyName: o.company,
    url: urlOf(o),
    role: o.title,
    stage,
    ...(o.finder === "naukri" && o.profile ? { naukriAccount: o.profile } : {}),
  });

  const apply = (o) => {
    const url = urlOf(o);
    if (!addJob(jobOf(o, "toApply"))) return;
    undoToast(
      <>
        <span className="font-semibold">{o.company}</span> added to To Apply
      </>,
      () => removeJob({ companyName: o.company, url })
    );
  };

  // Many openings into To Apply in one write, undone together from the toast.
  const addToApply = (list, what) => {
    const items = list.map((o) => jobOf(o, "toApply"));
    if (!items.length || !addJobs(items)) return;
    undoToast(
      <>
        <span className="font-semibold">
          {items.length} {what}
        </span>{" "}
        added to To Apply
      </>,
      () => removeJobs(items)
    );
  };
  // Every opening through the current filters (all pages), in one go.
  const applyAll = () => addToApply(shown, "openings");
  // The TOP_N highest scores through the current filters, whichever order the cards are in.
  // The sort is stable, so among equal scores the newest go first, as on the cards.
  const topScored = sort === "score" ? shown.slice(0, TOP_N) : [...shown].sort(byScore).slice(0, TOP_N);
  const applyTop = () => addToApply(topScored, "top-scored openings");

  const markApplied = (o) => {
    const url = urlOf(o);
    if (!addJob(jobOf(o, "applied"))) return;
    undoToast(
      <>
        <span className="font-semibold">{o.company}</span> marked applied
      </>,
      () => removeJob({ companyName: o.company, url })
    );
  };


  const handled = o => {
    if (o.skipped || dismissedUrls.has(urlOf(o))) return "Skipped";
    if (queuedUrls.has(urlOf(o))) return "In pipeline";
    if (o.applied) return "Already applied on Naukri";
    return "";
  };
  const saved = naukri.all.filter(o => {
    if (!request.day) return true;
    const day = o.day || new Date((o.firstSeen || 0) + 90 * 60_000).toISOString().slice(0, 10);
    return day === request.day;
  });
  const modeSwitch = (
    <div className={GLASS_TRACK + " rounded-lg p-1 inline-flex gap-1 mb-3"}>
      <Chip on={mode === "naukri"} onClick={() => setMode("naukri")}>
        Naukri ({saved.length}{finderPage.nextCursor ? "+" : ""})
      </Chip>
      <Chip on={mode === "all"} onClick={() => setMode("all")} title="Every opening the radar keeps (15 days)">
        📡 All openings ({shown.length})
      </Chip>
    </div>
  );

  if (mode === "naukri") {
    const term = finderQuery.trim().toLowerCase();
    const list = saved.filter(o => (includeHandled || !handled(o)) &&
      [o.title, o.company, o.location, o.tags?.join?.(" "), o.snippet].join(" ").toLowerCase().includes(term));
    const pages = Math.max(1, Math.ceil(list.length / BATCH));
    const index = Math.min(finderIndex, pages - 1);
    const visible = list.slice(index * BATCH, (index + 1) * BATCH);
    const available = visible.filter(o => !handled(o));
    const restart = day => {
      setFinderIndex(0);
      setRequest({ day, cursor: null });
    };
    return (
      <div>
        {modeSwitch}
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-lg font-semibold text-brand-fg">Saved Naukri openings</h2>
          <button className="text-xs text-accent-fg hover:underline" onClick={() => { refresh(); restart(request.day); }}>Refresh</button>
        </div>
        <p className="my-2 text-xs text-fg-subtle">
          Each search covers three days. Saved listings stay here. {finderExt?.connected && "Finder connected. "}
          {radar?.finderSummary?.receivedAt && "Last upload " + sentAt(radar.finderSummary.receivedAt) + "."}
        </p>
        <div className="flex flex-wrap items-center gap-3 my-3 text-sm">
          <input type="search" aria-label="Search loaded openings" placeholder="Search loaded openings" value={finderQuery}
            className="rounded-lg border border-line bg-surface px-3 py-2"
            onChange={e => { setFinderQuery(e.target.value); setFinderIndex(0); }} />
          <label title="The tracker day starts at 4 am IST">First found <input type="date" className="bg-surface rounded border border-line p-1"
            value={request.day} onChange={e => { setFinderPage({ rows: [], nextCursor: null }); restart(e.target.value); }} /></label>
          {request.day && <button className="text-accent-fg" onClick={() => restart("")}>All dates</button>}
          <label><input type="checkbox" checked={includeHandled} onChange={e => { setIncludeHandled(e.target.checked); setFinderIndex(0); }} /> Include skipped, tracked and applied jobs</label>
          {available.length > 0 && <button className="text-accent-fg" onClick={() => addToApply(available, "openings")}>Add {available.length} on this page to To Apply</button>}
          {naukri.all.some(o => o.skipped) && <button className="text-accent-fg" onClick={onUnhideAll}>Bring back skipped jobs</button>}
        </div>
        {finderError && <p role="alert" className="text-danger-fg">Could not load openings. {finderError} <button onClick={() => setRequest({ ...request })}>Retry</button></p>}
        {finderLoading && <p>Loading saved openings…</p>}
        {!finderLoading && !finderError && !visible.length && <p>No openings match the current view among the loaded listings.</p>}
        {visible.length > 0 && <Pager page={index} pages={pages} from={index * BATCH + 1} to={index * BATCH + visible.length}
          total={list.length} onPage={setFinderIndex} />}
        <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {visible.map(o => <FinderCard key={o.id} o={o} handled={handled(o)} onSkip={() => skip(o)} onApply={() => apply(o)} onApplied={() => markApplied(o)} />)}
        </div>
        {finderPage.nextCursor && <button disabled={finderLoading} className="my-4 font-semibold text-accent-fg"
          onClick={() => { setFinderIndex(Math.floor(list.length / BATCH)); setRequest({ ...request, cursor: finderPage.nextCursor }); }}>
          Load older openings
        </button>}
      </div>
    );
  }

  return (
    <div>
      {modeSwitch}
      <div className="flex items-end justify-between flex-wrap gap-2 mb-3">
        <div>
          <h2 className="text-lg font-semibold text-brand-fg">
            📡 Openings to decide ({shown.length})
          </h2>
          <div className="text-xs text-fg-subtle">
            <span className="mr-2">
              {loading ? "Refreshing…" : error ? `Refresh failed (${error})` : loadedAt ? `Loaded ${minutesAgo(loadedAt)}` : ""}
              {!loading && (
                <button onClick={refresh} className="ml-1.5 font-semibold text-accent-fg hover:underline">
                  Refresh
                </button>
              )}
            </span>
            {s.created > 0 && <span className="font-semibold text-success-fg mr-2">{s.created} new in last run</span>}
            {s.receivedAt ? `scanned ${new Date(s.receivedAt).toLocaleString()}` : "never scanned"}
            {s.sources &&
              " · " +
                Object.entries(s.sources)
                  .map(([k, v]) => `${SOURCE_LABEL[k] || k} ${v.error ? "failed" : v.skipped ? "skipped" : v.fetched}`)
                  .join(", ")}
          </div>
          {s.resume && (
            <div className="text-xs text-fg-subtle" title={`Searched for: ${s.resume.searchTerms.join(" · ")}`}>
              Matched against your resume ({s.resume.skills} skills) · searched for “{s.resume.searchTerms.join("”, “")}”
            </div>
          )}
        </div>
        <div className="flex items-center gap-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search company, role, city"
            className="text-sm px-2.5 py-1.5 rounded-lg border border-line-strong bg-canvas w-56"
          />
          {shown.length > TOP_N && (
            <button
              onClick={applyTop}
              title={`Put the ${TOP_N} highest-scored openings shown by these filters in To Apply`}
              className="inline-flex items-center gap-1 text-sm font-semibold px-3 py-1.5 rounded-lg bg-success hover:opacity-90 text-white"
            >
              <HiCheck className="w-4 h-4" /> Add top {TOP_N} to To Apply
            </button>
          )}
          {shown.length > 0 && (
            <button
              onClick={applyAll}
              title="Put every opening shown by these filters (all pages) in To Apply"
              className="inline-flex items-center gap-1 text-sm font-semibold px-3 py-1.5 rounded-lg bg-success hover:opacity-90 text-white"
            >
              <HiCheck className="w-4 h-4" /> Add all {shown.length} to To Apply
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-3">
        <div className={`${GLASS_TRACK} rounded-lg p-1 inline-flex gap-1`}>
          {Object.keys(EXP_LABEL).map((k) => (
            <Chip
              key={k}
              on={exp[k]}
              onClick={() => toggle(setExp)(k)}
              title={k === "fits" ? "The years it asks for include 2 (0–2, 1–3, 2–5, 1+…)" : "The posting doesn't say how many years"}
            >
              {EXP_LABEL[k]}
            </Chip>
          ))}
        </div>
        <div className={`${GLASS_TRACK} rounded-lg p-1 inline-flex gap-1`}>
          {Object.keys(PAY_LABEL).map((k) => (
            <Chip key={k} on={pay[k]} onClick={() => toggle(setPay)(k)} title={PAY_HINT[k]}>
              {PAY_LABEL[k]}
            </Chip>
          ))}
        </div>
        <div className={`${GLASS_TRACK} rounded-lg p-1 inline-flex gap-1`}>
          <Chip on={sort === "recent"} onClick={() => setSort("recent")} title="Newest opening first">
            Most recent
          </Chip>
          <Chip on={sort === "score"} onClick={() => setSort("score")} title="Highest AI rating first, then the highest skills match">
            Highest score
          </Chip>
        </div>
        <div className={`${GLASS_TRACK} rounded-lg p-1 inline-flex gap-1`}>
          <Chip on={newOnly} onClick={() => setNewOnly((v) => !v)}>
            New only
          </Chip>
          <Chip
            on={!showLow}
            onClick={() => setShowLow((v) => !v)}
            title={`Hide openings the AI rated under ${MIN_SHOW}${shown.low ? ` (${shown.low} now)` : ""}; off shows them too. Ones not rated yet always show.`}
          >
            AI {MIN_SHOW}+{!showLow && shown.low ? ` · ${shown.low} hidden` : ""}
          </Chip>
          <Chip
            on={listedOnly}
            onClick={() => setListedOnly((v) => !v)}
            title="Only openings a source still listed in the last week; off shows all 15 days kept"
          >
            Still listed
          </Chip>
        </div>
        <select
          value={source}
          onChange={(e) => setSource(e.target.value)}
          className="text-xs font-semibold px-2 py-1.5 rounded-lg border border-line-strong bg-canvas"
        >
          <option value="all">All sources</option>
          {sources.map((k) => (
            <option key={k} value={k}>
              {SOURCE_LABEL[k] || k}
            </option>
          ))}
        </select>
        {hiddenCount > 0 && (
          <button onClick={onUnhideAll} className="text-xs font-semibold text-accent-fg hover:underline">
            Bring back {hiddenCount} skipped
          </button>
        )}
        {shown.length > BATCH && <div className="ml-auto">{pager}</div>}
      </div>

      {shown.length === 0 ? (
        <div className={`${GLASS} rounded-lg p-8 text-center text-sm text-fg-subtle `}>
          {openings.length ? "All decided. New openings arrive with the next radar run." : "Nothing matches these filters."}
        </div>
      ) : (
        <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          <AnimatePresence initial={false} mode="popLayout">
            {batch.map((o) => (
              <motion.div
                key={o.id}
                layout
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1, transition: { duration: 0.2 } }}
                exit={{ opacity: 0, scale: 0.94, transition: { duration: 0.15 } }}
              >
                <OpeningCard o={o} isNew={isNew(o)} onSkip={() => skip(o)} onApply={() => apply(o)} />
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      )}

      {shown.length > BATCH && <div className="mt-4 flex justify-center">{pager}</div>}
    </div>
  );
}
