import React, { useState, useEffect, useRef, useCallback, useMemo, lazy, Suspense } from "react";
import PageSkeleton from "../../components/PageSkeleton";
import { motion, AnimatePresence } from "framer-motion";
import { getAuth, onAuthStateChanged } from "firebase/auth";
import { isOwner } from "../../components/OwnerRoute";
import { DSA_DIFFICULTY_CONFIG } from "../../Data/DSAPrep";
import { CORE_STACK_PRIORITY_CONFIG } from "../../Data/CoreStack";
import { AI_STACK_TOPICS } from "../../Data/AIStack";
import { useNavigate } from "react-router-dom";
import { GLASS, GLASS_ROW, LIGHT_BUTTON } from "../../components/glass";
import PageShell from "../../components/PageShell";
import {
  KEYS,
  loadJSON,
  saveJSON,
  setSourceComplete,
  setSourceNote,
  coreStackPlanItem,
  aiStackPlanItem,
  getDay,
  setDay,
  getAllDayKeys,
  backfillDsaTimestamps,
  dateKey,
  addDays,
  prettyDate,
  relativeLabel,
  subscribe,
  timeTarget,
  getTimeLog,
  addTime,
  setDayTime,
  migrateCardTime,
  revisionState,
  revisedDaysAgo,
  setRevised,
  REVISE_DAYS,
} from "../../Data/planStore";
import { fmtClock, playSound, unloggedSec, pomoCard, usePomo, planItemPath, buildSessions } from "../../Data/pomo";
import { CORE_STACK_TOPICS, DSA_PROBLEMS, getDsaProblem } from "../../Data/catalog";
const LegacyInterviewDetail = lazy(() => import("./LegacyInterviewDetail"));
import { demoPlan } from "../../Data/planDemo";
import { requestSignIn } from "../../Data/authGate";
import { startTour } from "../../components/tourControl";
import OfferHero from "./OfferHero";
import useTourSandbox from "../../hooks/useTourSandbox";

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function fmt(min) {
  if (!min) return "";
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

function itemTotalMinutes(item) {
  const subs = item.subItems || [];
  if (subs.length > 0) return subs.reduce((s, sub) => s + (sub.estimatedMinutes || 0), 0);
  return item.estimatedMinutes || 0;
}

// "tomorrow", "yesterday", "Oct 2"…
function dayName(key, today) {
  if (key === today) return "today";
  if (key === addDays(today, 1)) return "tomorrow";
  if (key === addDays(today, -1)) return "yesterday";
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function fmtSpent(sec) {
  if (!sec || sec < 1) return "";
  if (sec < 60) return "<1m";
  return fmt(Math.round(sec / 60));
}

// Where a card came from. The chip is neutral: colour on this page means
// state (done, running), never category.
const CHIP = "border border-line bg-surface-subtle text-fg-muted";
const SOURCE_META = {
  corestack: { label: "Core", badge: CHIP },
  aistack: { label: "AI", badge: CHIP },
  projects: { label: "Project", badge: CHIP },
  // Retired Topics page. Kept so days planned before Core Stack still render.
  interview: { label: "Topic", badge: CHIP },
  dsa: { label: "DSA", badge: CHIP },
  custom: { label: "Custom", badge: CHIP },
};

const WEEK = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

// ─── Calendar Picker ─────────────────────────────────────────────────────────
function CalendarPicker({ current, today, planDays, onSelect, onClose }) {
  const ref = useRef(null);
  const [view, setView] = useState(() => {
    const [y, m] = current.split("-").map(Number);
    return { year: y, month: m - 1 };
  });

  useEffect(() => {
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) onClose(); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [onClose]);

  const { year, month } = view;
  const first = new Date(year, month, 1).getDay();
  const days = new Date(year, month + 1, 0).getDate();
  const cells = Array.from({ length: first }, () => null).concat(Array.from({ length: days }, (_, i) => i + 1));
  const label = new Date(year, month).toLocaleDateString(undefined, { month: "long", year: "numeric" });

  const prev = () => setView((v) => v.month === 0 ? { year: v.year - 1, month: 11 } : { ...v, month: v.month - 1 });
  const next = () => setView((v) => v.month === 11 ? { year: v.year + 1, month: 0 } : { ...v, month: v.month + 1 });

  return (
    <motion.div
      ref={ref}
      initial={{ opacity: 0, y: -8, scale: 0.95 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -8, scale: 0.95 }}
      transition={{ duration: 0.2 }}
      className="absolute top-full mt-2 left-1/2 -translate-x-1/2 z-50 w-72 rounded-lg border border-line bg-canvas shadow-overlay p-4"
    >
      <div className="flex items-center justify-between mb-3">
        <button onClick={prev} className="w-8 h-8 rounded-lg hover:bg-surface-hover flex items-center justify-center text-fg-subtle font-semibold">‹</button>
        <span className="text-sm font-semibold text-fg">{label}</span>
        <button onClick={next} className="w-8 h-8 rounded-lg hover:bg-surface-hover flex items-center justify-center text-fg-subtle font-semibold">›</button>
      </div>
      <div className="grid grid-cols-7 gap-0.5 text-center">
        {WEEK.map((d) => (
          <span key={d} className="text-[10px] font-semibold text-fg-subtle py-1">{d}</span>
        ))}
        {cells.map((d, i) => {
          if (!d) return <span key={`e${i}`} />;
          const key = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
          const isT = key === today;
          const isSel = key === current;
          const has = planDays.has(key);
          return (
            <button
              key={i}
              onClick={() => { onSelect(key); onClose(); }}
              className={`relative w-9 h-9 mx-auto rounded-lg text-xs font-semibold transition-all ${
                isSel
                  ? "bg-primary text-on-primary "
                  : isT
                  ? "ring-2 ring-focus text-accent-fg "
                  : "text-fg-muted hover:bg-surface-hover "
              }`}
            >
              {d}
              {has && !isSel && <span className="absolute bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-accent" />}
            </button>
          );
        })}
      </div>
    </motion.div>
  );
}

// ─── Pomodoro Timer ──────────────────────────────────────────────────────────
const R = 80;
const CIRC = 2 * Math.PI * R;
const TICK_COUNT = 60;
const TICK_R_OUTER = 92;
const TICK_R_INNER_MAJOR = 85;
const TICK_R_INNER_MINOR = 88;

function PomodoroTimer({ pomo, onPause, onResume, onStop, onDismiss, onExtend }) {
  const [extendVal, setExtendVal] = useState("");
  if (!pomo) return null;
  const { sessions, currentIdx, remaining, status } = pomo;
  const session = sessions[currentIdx];
  const progress = session ? (session.duration - remaining) / session.duration : 1;
  const isWork = session?.type === "work";
  const isComplete = status === "complete";
  const isPaused = status === "paused";

  const workIdx = sessions.slice(0, currentIdx + 1).filter((s) => s.type === "work").length;
  const totalWork = sessions.filter((s) => s.type === "work").length;

  const ringColor = isComplete
    ? "#22c55e"
    : isPaused
    ? "#64748b"
    : isWork
    ? "url(#pomoFocus)"
    : "url(#pomoBreak)";

  const glowColor = isComplete ? "rgba(34,197,94,0.15)" : isWork ? "rgba(139,92,246,0.12)" : "rgba(52,211,153,0.12)";

  const ticks = useMemo(() => {
    const out = [];
    for (let i = 0; i < TICK_COUNT; i++) {
      const angle = (i / TICK_COUNT) * 360 - 90;
      const rad = (angle * Math.PI) / 180;
      const major = i % 5 === 0;
      const rInner = major ? TICK_R_INNER_MAJOR : TICK_R_INNER_MINOR;
      out.push({
        x1: 100 + Math.cos(rad) * rInner,
        y1: 100 + Math.sin(rad) * rInner,
        x2: 100 + Math.cos(rad) * TICK_R_OUTER,
        y2: 100 + Math.sin(rad) * TICK_R_OUTER,
        major,
      });
    }
    return out;
  }, []);

  return (
    <motion.div
      initial={{ opacity: 0, y: -16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -16 }}
      className={`rounded-lg ${GLASS} p-6 mb-4 relative overflow-hidden`}
    >
      <div className="absolute inset-0 rounded-lg pointer-events-none" style={{ boxShadow: `inset 0 0 80px ${glowColor}` }} />
      <div className="flex flex-col items-center relative z-10">
        <div className="relative">
          <svg viewBox="0 0 200 200" className="w-48 h-48 sm:w-56 sm:h-56">
            <defs>
              <linearGradient id="pomoFocus" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#8b5cf6" />
                <stop offset="50%" stopColor="#a78bfa" />
                <stop offset="100%" stopColor="#6366f1" />
              </linearGradient>
              <linearGradient id="pomoBreak" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#34d399" />
                <stop offset="50%" stopColor="#6ee7b7" />
                <stop offset="100%" stopColor="#22d3ee" />
              </linearGradient>
              <filter id="pomoGlow">
                <feGaussianBlur stdDeviation="3" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>
            {ticks.map((t, i) => (
              <line
                key={i}
                x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2}
                stroke="currentColor"
                className={t.major ? "text-line-strong " : "text-line-strong "}
                strokeWidth={t.major ? 1.5 : 0.7}
                strokeLinecap="round"
              />
            ))}
            <circle cx="100" cy="100" r={R} fill="none" stroke="currentColor" className="text-line-strong" strokeWidth="6" />
            <motion.circle
              cx="100" cy="100" r={R} fill="none" stroke={ringColor} strokeWidth="7" strokeLinecap="round"
              strokeDasharray={CIRC}
              initial={false}
              animate={{ strokeDashoffset: CIRC * (1 - progress) }}
              transition={{ duration: 0.4, ease: "linear" }}
              style={{ transformOrigin: "100px 100px", transform: "rotate(-90deg)" }}
              filter={isPaused ? undefined : "url(#pomoGlow)"}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            {isComplete ? (
              <>
                <svg className="w-10 h-10 text-accent-fg mb-1" fill="none" viewBox="0 0 24 24"><path d="M5 13l4 4L19 7" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
                <span className="text-sm font-semibold text-accent-fg">Complete!</span>
              </>
            ) : (
              <>
                <span className="text-3xl sm:text-4xl font-mono font-semibold text-fg tabular-nums">{fmtClock(remaining)}</span>
                <span className={`text-xs font-semibold mt-1 ${isWork ? "text-accent-fg" : "text-success-fg"}`}>
                  {isPaused ? "Paused" : isWork ? "Focus" : "Break"}
                </span>
                <span className="text-[10px] text-fg-subtle mt-0.5">
                  Session {workIdx} of {totalWork}
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 mt-3">
          {sessions.filter((s) => s.type === "work").map((_, i) => {
            const done = i < workIdx - (isWork || isComplete ? 0 : 1);
            const active = !isComplete && i === workIdx - 1 && isWork;
            return (
              <span
                key={i}
                className={`w-2 h-2 rounded-full transition-colors ${
                  done ? "bg-accent" : active ? "bg-accent animate-pulse" : "bg-line-strong"
                }`}
              />
            );
          })}
        </div>

        <div className="flex flex-col items-center gap-3 mt-4">
          {isComplete ? (
            <>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  value={extendVal}
                  onChange={(e) => setExtendVal(e.target.value.replace(/\D/g, ""))}
                  onKeyDown={(e) => { if (e.key === "Enter" && parseInt(extendVal) > 0) { onExtend(parseInt(extendVal)); setExtendVal(""); } }}
                  placeholder="+min"
                  className="w-16 px-2 py-1.5 text-sm text-center rounded-lg border border-line bg-canvas text-fg-muted focus:outline-none focus:ring-2 focus:ring-focus"
                />
                <button
                  onClick={() => { if (parseInt(extendVal) > 0) { onExtend(parseInt(extendVal)); setExtendVal(""); } }}
                  disabled={!parseInt(extendVal)}
                  className="px-4 py-1.5 rounded-lg bg-primary text-on-primary text-sm font-semibold hover:bg-primary-hover disabled:opacity-40 transition-colors"
                >
                  Continue
                </button>
              </div>
              <button
                onClick={onDismiss}
                className="px-5 py-2 rounded-lg bg-accent text-white text-sm font-semibold hover:opacity-90 transition-colors"
              >
                Done
              </button>
            </>
          ) : (
            <>
              <button
                data-tour="pomo-stop"
                onClick={onStop}
                className="w-10 h-10 rounded-full border border-line flex items-center justify-center text-fg-subtle hover:text-fg hover:border-line-strong transition-colors"
                title="Stop"
              >
                <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 16 16"><rect x="3" y="3" width="10" height="10" rx="1.5" /></svg>
              </button>
              <button
                onClick={isPaused ? onResume : onPause}
                className={`w-14 h-14 rounded-full flex items-center justify-center text-on-primary transition-all ${
                  isWork
                    ? " "
                    : " "
                } bg-primary hover:bg-primary-hover`}
              >
                {isPaused ? (
                  <svg className="w-6 h-6 ml-0.5" fill="currentColor" viewBox="0 0 16 16"><path d="M5 3l9 5-9 5z" /></svg>
                ) : (
                  <svg className="w-6 h-6" fill="currentColor" viewBox="0 0 16 16"><path d="M4 2h3v12H4zM9 2h3v12H9z" /></svg>
                )}
              </button>
            </>
          )}
        </div>

        <p className="mt-3 text-xs text-fg-subtle truncate max-w-full text-center">
          Working on: <span className="font-semibold text-fg-muted">{pomo.itemTitle}</span>
        </p>
      </div>
    </motion.div>
  );
}

// ─── Day Card ────────────────────────────────────────────────────────────────
function DayCard({
  item, index, complete, note, isOpen, canComplete, isToday: dayIsToday, revision, revisedDays,
  onToggleOpen, onToggleComplete, onNoteChange, onRemove, onMove, moveLabel, onOpenPage,
  onTimeChange, onToggleSubItem, onAddSubItem, onRemoveSubItem, onSubItemTimeChange,
  pomoActive, pomoItemUid, onStartPomo,
  daySec, totalSec, subSec, dayLabel, canLog, onLogTime,
  onDragStart, onDragOver, onDrop, onDragEnd, isDragging, isOver,
}) {
  const meta = SOURCE_META[item.source];
  const debounceRef = useRef(null);
  const [localNote, setLocalNote] = useState(note);
  const [editingTime, setEditingTime] = useState(false);
  const [timeVal, setTimeVal] = useState(String(item.estimatedMinutes || ""));
  const [subInput, setSubInput] = useState("");
  const [subTimeInput, setSubTimeInput] = useState("25");
  const [editingSubTime, setEditingSubTime] = useState(null);
  const [subTimeVal, setSubTimeVal] = useState("");
  const [logVal, setLogVal] = useState("");

  const logTime = (e) => {
    e.preventDefault();
    const m = parseInt(logVal) || 0;
    if (m > 0) onLogTime(m);
    setLogVal("");
  };

  useEffect(() => { setLocalNote(note); }, [note]);
  useEffect(() => () => { if (debounceRef.current) clearTimeout(debounceRef.current); }, []);

  const handleNoteInput = useCallback(
    (e) => {
      const val = e.target.value;
      setLocalNote(val);
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => onNoteChange(val), 400);
    },
    [onNoteChange]
  );

  const saveTime = () => {
    const v = parseInt(timeVal) || 0;
    if (v > 0) onTimeChange(item.uid, v);
    setEditingTime(false);
  };

  const saveSubTime = (subUid) => {
    const v = parseInt(subTimeVal) || 0;
    if (v > 0) onSubItemTimeChange(item.uid, subUid, v);
    setEditingSubTime(null);
  };

  // A card from a page (a topic's notes, a DSA problem) opens that page on
  // click; its timer is on there too, in the floating clock. The chevron
  // still opens the card's time.
  const dsaProblem = item.source === "dsa" ? getDsaProblem(item.refId) : null;
  const pagePath = planItemPath(item, dsaProblem?.topic);
  // A problem card (DSA, HLD) also links straight to the problem itself.
  const problemLink = item.source === "dsa" || item.source === "hld" ? dsaProblem?.link || item.link : null;
  const problemSite = !problemLink ? null
    : /leetcode\.com/.test(problemLink) ? "LeetCode"
    : /hellointerview\.com/.test(problemLink) ? "HelloInterview"
    : "Problem";
  const subs = item.subItems || [];
  const subDone = subs.filter((s) => s.completed).length;
  const hasSubs = subs.length > 0;
  const parentAutoComplete = hasSubs;
  const totalMin = itemTotalMinutes(item);
  // Its time across every day, shown once some came from another day.
  const overallSec = totalSec > daySec ? totalSec : 0;

  const isThisPomo = pomoItemUid === item.uid;

  return (
    <div
      draggable
      onDragStart={(e) => onDragStart(e, index)}
      onDragOver={(e) => onDragOver(e, index)}
      onDrop={(e) => onDrop(e, index)}
      onDragEnd={onDragEnd}
      className={`transition-opacity ${isDragging ? "opacity-30" : ""}`}
    >
      {isOver && !isDragging && <div className="h-0.5 bg-accent rounded-full mb-1 -mt-0.5" />}
      <div className={`rounded-lg ${GLASS_ROW} overflow-hidden ${complete ? "opacity-75" : ""}`}>
        <div
          className="planner-task group/task flex items-center gap-2 sm:gap-3 px-3 sm:px-4 py-2.5 cursor-pointer select-none"
          onClick={pagePath ? () => onOpenPage(pagePath) : onToggleOpen}
          title={pagePath ? "Open its page" : undefined}
        >
          <span className="hidden sm:flex text-line-strong cursor-grab active:cursor-grabbing shrink-0" onMouseDown={(e) => e.stopPropagation()}>
            <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 16 16"><circle cx="5" cy="3" r="1.2" /><circle cx="11" cy="3" r="1.2" /><circle cx="5" cy="8" r="1.2" /><circle cx="11" cy="8" r="1.2" /><circle cx="5" cy="13" r="1.2" /><circle cx="11" cy="13" r="1.2" /></svg>
          </span>

          <button
            data-tour-check={item.refId || item.uid}
            onClick={(e) => { e.stopPropagation(); if (canComplete && !parentAutoComplete) onToggleComplete(); }}
            disabled={!canComplete || parentAutoComplete}
            className={`w-5 h-5 rounded border-2 flex items-center justify-center transition-all shrink-0 ${
              complete ? "bg-accent border-accent " : "border-line-strong hover:border-accent "
            } ${(!canComplete || parentAutoComplete) ? "opacity-50 cursor-not-allowed" : ""}`}
            title={
              parentAutoComplete ? "Complete all sub-tasks to finish"
              : revision === "revise" ? "Tick when you've revised it"
              : revision === "revised" ? "Revised — click to take the revision back"
              : undefined
            }
          >
            {complete && <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 12 12"><path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>}
          </button>

          <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md shrink-0 ${meta.badge}`}>{meta.label}</span>
          {/* Finished before: due for revision, or revised and good for a while. */}
          {revision === "revise" && (
            <span
              className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md shrink-0 border border-accent text-accent-fg bg-accent-subtle"
              title={`Finished before, not revised in the last ${REVISE_DAYS} days`}
            >
              Revise
            </span>
          )}
          {revision === "revised" && (
            <span
              className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md shrink-0 border border-line text-success-fg"
              title={`Counts as revised for ${REVISE_DAYS} days`}
            >
              Revised {revisedDays === 0 ? "today" : `${revisedDays}d ago`}
            </span>
          )}

          <div className="flex-1 min-w-0">
            <h3 className={`text-sm font-semibold truncate flex items-center gap-1.5 ${complete ? "line-through text-fg-subtle " : "text-fg "}`}>
              <span className={`truncate ${pagePath ? "group-hover/task:underline underline-offset-2" : ""}`}>{item.title}</span>
              {pagePath && (
                <svg className="w-3 h-3 shrink-0 text-fg-subtle group-hover/task:text-accent-fg transition-colors" fill="none" viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M6 3h7v7M13 3L5 11" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </h3>
            {hasSubs && (
              <p className="text-[10px] text-fg-subtle">
                {subDone}/{subs.length} sub-tasks{totalMin > 0 ? ` · ${fmt(totalMin)}` : ""}
                {daySec > 0 && <span className="text-accent-fg font-semibold"> · {fmtSpent(daySec)} spent</span>}
                {overallSec > 0 && <span> · {fmtSpent(overallSec)} total</span>}
              </p>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
            {!hasSubs && daySec > 0 && (
              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-accent-subtle text-accent-fg" title={`Time spent ${dayLabel}`}>
                {fmtSpent(daySec)}
              </span>
            )}
            {!hasSubs && overallSec > 0 && (
              <span className="hidden sm:inline text-[10px] font-semibold text-fg-subtle" title="Time on this card across all days">
                {fmtSpent(overallSec)} total
              </span>
            )}
            {!hasSubs && (
              <>
                {editingTime ? (
                  <input
                    autoFocus
                    type="text"
                    inputMode="numeric"
                    value={timeVal}
                    onChange={(e) => setTimeVal(e.target.value.replace(/\D/g, ""))}
                    onBlur={saveTime}
                    onKeyDown={(e) => { if (e.key === "Enter") saveTime(); if (e.key === "Escape") setEditingTime(false); }}
                    className="w-14 px-1.5 py-0.5 text-[10px] rounded-md border border-line-strong bg-canvas text-fg-muted focus:outline-none text-center"
                  />
                ) : (
                  <button
                    onClick={() => { setTimeVal(String(item.estimatedMinutes || 25)); setEditingTime(true); }}
                    className="flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded-md whitespace-nowrap text-fg-subtle hover:text-fg transition-colors"
                    title="Set time estimate"
                  >
                    <svg className="w-3 h-3" fill="none" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.5" /><path d="M8 5v3.5l2.5 1.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
                    {item.estimatedMinutes ? fmt(item.estimatedMinutes) : "set"}
                  </button>
                )}

                {dayIsToday && item.estimatedMinutes > 0 && !complete && (
                  <button
                    data-tour-pomo={item.refId || item.uid}
                    onClick={() => { if (!pomoActive || isThisPomo) onStartPomo(item); }}
                    disabled={pomoActive && !isThisPomo}
                    className={`w-6 h-6 rounded-full flex items-center justify-center transition-all ${
                      isThisPomo
                        ? "bg-primary text-on-primary animate-pulse"
                        : pomoActive
                        ? "bg-surface-hover text-fg-subtle cursor-not-allowed"
                        : "bg-accent-subtle text-accent-fg hover:bg-surface-hover "
                    }`}
                    title={pomoActive && !isThisPomo ? "Stop current session first" : "Start focus"}
                  >
                    <svg className="w-3 h-3 ml-px" fill="currentColor" viewBox="0 0 16 16"><path d="M5 3l9 5-9 5z" /></svg>
                  </button>
                )}
              </>
            )}

            {problemLink && (
              <a
                href={problemLink}
                target="_blank"
                rel="noopener noreferrer"
                title={`Open on ${problemSite === "Problem" ? "its site" : problemSite}`}
                className={`flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded-md border border-line text-fg-subtle hover:text-fg hover:border-line-strong ${LIGHT_BUTTON} transition-colors`}
              >
                <span className="hidden sm:inline">{problemSite}</span>
                <svg className="w-3 h-3" fill="none" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3h7v7M13 3L5 11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </a>
            )}

            {onMove && (
              <button
                onClick={onMove}
                title={`Push to ${moveLabel}`}
                className={`flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded-md border border-line text-fg-subtle hover:text-fg hover:border-line-strong ${LIGHT_BUTTON} transition-colors`}
              >
                <svg className="w-3 h-3" fill="none" viewBox="0 0 16 16"><path d="M3 8h9M9 4l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
                <span className="hidden sm:inline">{moveLabel}</span>
              </button>
            )}

            <button onClick={onRemove} className="text-line-strong hover:text-fg transition-colors" title="Remove">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 16 16"><path d="M5 5l6 6M11 5l-6 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
            </button>
          </div>

          <motion.button
            type="button"
            aria-label={isOpen ? "Hide details" : "Show details"}
            title={isOpen ? "Hide details" : "Time spent"}
            onClick={(e) => { e.stopPropagation(); onToggleOpen(); }}
            animate={{ rotate: isOpen ? 180 : 0 }}
            transition={{ duration: 0.2 }}
            className="text-fg-subtle hover:text-fg shrink-0"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 16 16"><path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </motion.button>
        </div>

        <AnimatePresence>
          {isOpen && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.25 }} className="overflow-hidden">
              <div className={`border-t border-line px-4 pt-3 ${pagePath ? "pb-3" : "pb-4"}`} onClick={(e) => e.stopPropagation()}>
                <div className={`flex flex-wrap items-center gap-x-3 gap-y-2 text-xs ${pagePath ? "" : "mb-3"}`}>
                  <span className="flex items-center gap-1.5 text-fg-subtle">
                    <svg className="w-3.5 h-3.5 shrink-0" fill="none" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.5" /><path d="M8 5v3.5l2.5 1.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
                    {daySec > 0 ? (
                      <span><b className="font-semibold text-accent-fg">{fmtSpent(daySec)}</b> spent {dayLabel}</span>
                    ) : (
                      <span>No time spent {dayLabel}</span>
                    )}
                    {overallSec > 0 && <span>· {fmtSpent(overallSec)} on this card in total</span>}
                  </span>
                  {canLog && (
                    <form onSubmit={logTime} className="ml-auto flex items-center gap-1.5">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={logVal}
                        onChange={(e) => setLogVal(e.target.value.replace(/\D/g, "").slice(0, 3))}
                        placeholder="min"
                        aria-label="Minutes spent"
                        className="w-14 px-2 py-1 text-xs rounded-lg border border-line bg-canvas text-fg-muted placeholder:text-fg-subtle focus:outline-none focus:ring-2 focus:ring-focus text-center"
                      />
                      <button
                        type="submit"
                        disabled={!(parseInt(logVal) > 0)}
                        className="px-2.5 py-1 rounded-lg bg-accent-subtle text-accent-fg text-xs font-semibold disabled:opacity-40 hover:bg-surface-hover transition-colors"
                        title={`Add time you spent on this card ${dayLabel} without the timer`}
                      >
                        Log time
                      </button>
                    </form>
                  )}
                </div>

                {item.source === "custom" && hasSubs && (
                  <div className="mb-3">
                    <h4 className="text-[10px] font-semibold text-fg-subtle mb-2">Sub-tasks</h4>
                    <div className="space-y-1.5">
                      {subs.map((s) => (
                        <div key={s.uid} className={`flex items-center gap-2 px-3 py-2 rounded-lg ${GLASS_ROW} ${s.completed ? "opacity-60" : ""}`}>
                          <button
                            onClick={() => onToggleSubItem(item.uid, s.uid)}
                            disabled={!canComplete}
                            className={`w-4 h-4 rounded border-2 flex items-center justify-center transition-all shrink-0 ${
                              s.completed ? "bg-accent border-accent" : "border-line-strong "
                            } ${!canComplete ? "opacity-50" : ""}`}
                          >
                            {s.completed && <svg className="w-2.5 h-2.5 text-white" fill="none" viewBox="0 0 12 12"><path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>}
                          </button>
                          <span className={`flex-1 text-xs ${s.completed ? "line-through text-fg-subtle" : "text-fg-muted "}`}>{s.title}</span>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {subSec(s.uid) > 0 && (
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-accent-subtle text-accent-fg" title={`Time spent ${dayLabel}`}>
                                {fmtSpent(subSec(s.uid))}
                              </span>
                            )}
                            {editingSubTime === s.uid ? (
                              <input
                                autoFocus
                                type="text"
                                inputMode="numeric"
                                value={subTimeVal}
                                onChange={(e) => setSubTimeVal(e.target.value.replace(/\D/g, ""))}
                                onBlur={() => saveSubTime(s.uid)}
                                onKeyDown={(e) => { if (e.key === "Enter") saveSubTime(s.uid); if (e.key === "Escape") setEditingSubTime(null); }}
                                className="w-12 px-1 py-0.5 text-[10px] rounded-md border border-line-strong bg-canvas text-fg-muted focus:outline-none text-center"
                              />
                            ) : (
                              <button
                                onClick={() => { setSubTimeVal(String(s.estimatedMinutes || 25)); setEditingSubTime(s.uid); }}
                                className="text-[10px] font-semibold px-1 py-0.5 rounded whitespace-nowrap text-fg-subtle hover:text-fg transition-colors flex items-center gap-0.5"
                              >
                                <svg className="w-2.5 h-2.5" fill="none" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.5" /><path d="M8 5v3.5l2.5 1.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
                                {s.estimatedMinutes ? fmt(s.estimatedMinutes) : "set"}
                              </button>
                            )}

                            {dayIsToday && (s.estimatedMinutes || 0) > 0 && !s.completed && (
                              <button
                                onClick={() => { if (!pomoActive) onStartPomo(item, s); }}
                                disabled={pomoActive}
                                className={`w-5 h-5 rounded-full flex items-center justify-center transition-all ${
                                  pomoActive
                                    ? "bg-surface-hover text-fg-subtle cursor-not-allowed"
                                    : "bg-accent-subtle text-accent-fg hover:bg-surface-hover "
                                }`}
                                title={pomoActive ? "Stop current session first" : "Start focus"}
                              >
                                <svg className="w-2.5 h-2.5 ml-px" fill="currentColor" viewBox="0 0 16 16"><path d="M5 3l9 5-9 5z" /></svg>
                              </button>
                            )}

                            <button onClick={() => onRemoveSubItem(item.uid, s.uid)} className="text-line-strong hover:text-fg transition-colors">
                              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 16 16"><path d="M5 5l6 6M11 5l-6 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {item.source === "custom" && canComplete && (
                  <div className="flex gap-2 mb-3">
                    <input
                      value={subInput}
                      onChange={(e) => setSubInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && subInput.trim()) {
                          onAddSubItem(item.uid, subInput.trim(), parseInt(subTimeInput) || 25);
                          setSubInput("");
                        }
                      }}
                      placeholder="Add sub-task..."
                      className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-line bg-canvas text-fg-muted placeholder:text-fg-subtle focus:outline-none focus:ring-2 focus:ring-focus"
                    />
                    <input
                      type="text"
                      inputMode="numeric"
                      value={subTimeInput}
                      onChange={(e) => setSubTimeInput(e.target.value.replace(/\D/g, ""))}
                      className="w-16 px-2 py-1.5 text-xs rounded-lg border border-line bg-canvas text-fg-muted focus:outline-none focus:ring-2 focus:ring-focus text-center"
                      placeholder="min"
                      title="Time estimate (minutes)"
                    />
                    <button
                      onClick={() => { if (subInput.trim()) { onAddSubItem(item.uid, subInput.trim(), parseInt(subTimeInput) || 25); setSubInput(""); } }}
                      disabled={!subInput.trim()}
                      className="px-3 py-1.5 rounded-lg bg-accent-subtle text-accent-fg text-xs font-semibold disabled:opacity-40 hover:bg-surface-hover transition-colors"
                    >
                      +
                    </button>
                  </div>
                )}

                {item.source === "interview" && (
                  <Suspense fallback={null}>
                    <LegacyInterviewDetail refId={item.refId} note={note} onNoteChange={onNoteChange} />
                  </Suspense>
                )}
                {item.source === "custom" && (
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <h4 className="text-xs font-semibold text-fg-muted flex items-center gap-1.5">
                        Notes
                      </h4>
                    </div>
                    <textarea
                      value={localNote}
                      onChange={handleNoteInput}
                      placeholder="What did you work on, key takeaways, blockers..."
                      rows={4}
                      className="w-full p-3 text-sm rounded-lg border border-line-strong bg-canvas text-fg-muted placeholder:text-fg-subtle focus:outline-none focus:ring-2 focus:ring-focus resize-y min-h-[80px] transition-all leading-relaxed"
                    />
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

// ─── Time Spent ──────────────────────────────────────────────────────────────
// Everything the day's time went to — including cards since moved to another
// day or removed, whose time stays here. A row's time can be corrected.
function TimeSpent({ rows, dayLabel, canEdit, onSetTime }) {
  const [editing, setEditing] = useState(null);
  const [val, setVal] = useState("");
  const total = rows.reduce((a, r) => a + r.sec, 0);

  const save = (row) => {
    const m = parseInt(val);
    if (!Number.isNaN(m) && m !== Math.round(row.sec / 60)) onSetTime(row.target, m * 60);
    setEditing(null);
  };

  return (
    <div className={`rounded-lg ${GLASS} p-3 sm:p-4`}>
      <div className="flex items-center justify-between mb-1 px-1">
        <h3 className="text-[14px] font-semibold text-fg">Time spent {dayLabel}</h3>
        <span className="text-xs font-semibold text-fg-muted">{fmtSpent(total)}</span>
      </div>
      <div className="divide-y divide-line  ">
        {rows.map((r) => (
          <div key={r.target} className="flex items-center gap-2 sm:gap-3 px-1 py-2">
            <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md shrink-0 ${(SOURCE_META[r.source] || SOURCE_META.custom).badge}`}>
              {(SOURCE_META[r.source] || SOURCE_META.custom).label}
            </span>
            <span className="flex-1 min-w-0 truncate text-sm text-fg-muted">{r.title}</span>
            {r.where && <span className="text-[10px] text-fg-subtle shrink-0">{r.where}</span>}
            {editing === r.target ? (
              <input
                autoFocus
                type="text"
                inputMode="numeric"
                value={val}
                onChange={(e) => setVal(e.target.value.replace(/\D/g, "").slice(0, 4))}
                onBlur={() => save(r)}
                onKeyDown={(e) => { if (e.key === "Enter") save(r); if (e.key === "Escape") setEditing(null); }}
                aria-label="Minutes spent"
                className="w-14 px-1.5 py-0.5 text-xs rounded-md border border-line-strong bg-canvas text-fg-muted focus:outline-none text-center"
              />
            ) : (
              <button
                onClick={() => { setVal(String(Math.round(r.sec / 60))); setEditing(r.target); }}
                disabled={!canEdit || r.live}
                title={r.live ? "Timer running" : canEdit ? "Correct the time (minutes, 0 removes it)" : undefined}
                className="flex items-center gap-1 text-xs font-semibold tabular-nums text-accent-fg enabled:hover:text-fg transition-colors shrink-0"
              >
                {r.live && <span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse" />}
                {fmtSpent(r.sec)}
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Card Picker ─────────────────────────────────────────────────────────────
function CardPicker({ dayItems, onClose, onAdd, showAI, showPriority }) {
  const [tab, setTab] = useState("custom");
  const [query, setQuery] = useState("");
  const [customTitle, setCustomTitle] = useState("");
  const [customNote, setCustomNote] = useState("");
  const [customTime, setCustomTime] = useState("30");
  const [subItems, setSubItems] = useState([]);
  const [subInput, setSubInput] = useState("");
  const [subTimeInput, setSubTimeInput] = useState("25");

  const addedKey = useMemo(() => {
    const s = new Set();
    dayItems.forEach((i) => { if (i.source !== "custom") s.add(`${i.source}:${i.refId}`); });
    return s;
  }, [dayItems]);

  const q = query.trim().toLowerCase();

  const coreStackResults = useMemo(() => {
    if (tab !== "corestack") return [];
    return CORE_STACK_TOPICS.filter(
      (t) => !q || t.title.toLowerCase().includes(q) || (showPriority && t.priority.toLowerCase() === q)
    );
  }, [tab, q, showPriority]);

  const aiStackResults = useMemo(() => {
    if (tab !== "aistack" || !showAI) return [];
    return AI_STACK_TOPICS.filter(
      (t) =>
        !q ||
        t.title.toLowerCase().includes(q) ||
        t.id.toLowerCase() === q ||
        t.priority.toLowerCase() === q ||
        t.sectionLabel.toLowerCase().includes(q)
    );
  }, [tab, q, showAI]);

  const dsaResults = useMemo(() => {
    if (tab !== "dsa") return [];
    return DSA_PROBLEMS.filter((p) => !q || p.title.toLowerCase().includes(q) || p.topic.toLowerCase().includes(q));
  }, [tab, q]);

  const hasSubs = subItems.length > 0;

  const addCustom = () => {
    const title = customTitle.trim();
    if (!title) return;
    onAdd({
      uid: uid(), source: "custom", title, completed: false,
      notes: customNote.trim(),
      estimatedMinutes: hasSubs ? 0 : (parseInt(customTime) || 30),
      subItems: hasSubs ? subItems : undefined,
    });
    setCustomTitle("");
    setCustomNote("");
    setCustomTime("30");
    setSubItems([]);
  };

  const addSub = () => {
    const t = subInput.trim();
    if (!t) return;
    setSubItems([...subItems, { uid: uid(), title: t, completed: false, estimatedMinutes: parseInt(subTimeInput) || 25 }]);
    setSubInput("");
  };

  return (
    <motion.div
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-4"
      onClick={onClose}
    >
      <motion.div
        initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }}
        transition={{ type: "spring", damping: 28, stiffness: 300 }}
        className="w-full sm:max-w-lg bg-canvas rounded-t-lg sm:rounded-2xl border border-line shadow-overlay max-h-[85vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-line">
          <h3 className="text-base font-semibold text-fg">Add to plan</h3>
          <button data-tour="picker-close" onClick={onClose} className="text-fg-subtle hover:text-fg-muted">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 20 20"><path d="M6 6l8 8M14 6l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          </button>
        </div>

        <div className="flex gap-1 px-4 pt-3">
          {[
            { key: "custom", label: "Custom" },
            { key: "corestack", label: "Core" },
            ...(showAI ? [{ key: "aistack", label: "AI" }] : []),
            { key: "dsa", label: "DSA" },
          ].map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`flex-1 py-1.5 text-xs font-semibold rounded-lg border transition-all ${
                tab === t.key ? "bg-primary text-on-primary border-line-strong " : "bg-canvas text-fg-muted border-line hover:border-line-strong "
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab !== "custom" && (
          <div className="px-4 pt-3">
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={tab === "dsa" ? "Search problems or patterns..." : "Search topics..."}
              className="w-full px-3 py-2 text-sm rounded-lg border border-line bg-canvas text-fg-muted placeholder:text-fg-subtle focus:outline-none focus:ring-2 focus:ring-focus"
            />
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-4 py-3">
          {tab === "corestack" && (
            <ul className="space-y-1.5">
              {coreStackResults.map((t) => {
                const added = addedKey.has(`corestack:${t.id}`);
                return (
                  <li key={t.id}>
                    <button
                      disabled={added}
                      onClick={() => onAdd(coreStackPlanItem(t))}
                      className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg border text-left transition-all ${added ? "border-line bg-accent-subtle cursor-default" : "border-line hover:border-success hover:opacity-90 "}`}
                    >
                      {showPriority && <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md shrink-0 border ${CORE_STACK_PRIORITY_CONFIG[t.priority].cls}`}>{t.priority}</span>}
                      <span className="flex-1 text-sm text-fg-muted truncate">{t.title}</span>
                      <span className="text-[10px] text-fg-subtle shrink-0">{added ? "Added" : "Add +"}</span>
                    </button>
                  </li>
                );
              })}
              {coreStackResults.length === 0 && <p className="text-center text-xs text-fg-subtle py-6">No matches.</p>}
            </ul>
          )}

          {tab === "aistack" && showAI && (
            <ul className="space-y-1.5">
              {aiStackResults.map((t) => {
                const added = addedKey.has(`aistack:${t.id}`);
                return (
                  <li key={t.id}>
                    <button
                      disabled={added}
                      onClick={() => onAdd(aiStackPlanItem(t))}
                      className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg border text-left transition-all ${added ? "border-line bg-accent-subtle cursor-default" : "border-line hover:border-line-strong hover:bg-surface-hover "}`}
                    >
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md shrink-0 border bg-brand-subtle text-brand-fg border-line">{t.id}</span>
                      <span className="flex-1 text-sm text-fg-muted truncate">{t.title}</span>
                      <span className="text-[10px] text-fg-subtle shrink-0">{added ? "Added" : "Add +"}</span>
                    </button>
                  </li>
                );
              })}
              {aiStackResults.length === 0 && <p className="text-center text-xs text-fg-subtle py-6">No matches.</p>}
            </ul>
          )}

          {tab === "dsa" && (
            <ul className="space-y-1.5">
              {dsaResults.map((p) => {
                const added = addedKey.has(`dsa:${p.id}`);
                return (
                  <li key={p.id}>
                    <button
                      disabled={added}
                      onClick={() => onAdd({ uid: uid(), source: "dsa", refId: p.id, title: p.title, meta: p.topic, link: p.link, estimatedMinutes: 25 })}
                      className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg border text-left transition-all ${added ? "border-line bg-accent-subtle cursor-default" : "border-line hover:border-line-strong hover:bg-surface-hover "}`}
                    >
                      <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md shrink-0 ${DSA_DIFFICULTY_CONFIG[p.difficulty]}`}>{p.difficulty}</span>
                      <span className="flex-1 text-sm text-fg-muted truncate">{p.title}</span>
                      <span className="text-[10px] text-fg-subtle shrink-0">{added ? "Added" : "Add +"}</span>
                    </button>
                  </li>
                );
              })}
              {dsaResults.length === 0 && <p className="text-center text-xs text-fg-subtle py-6">No matches.</p>}
            </ul>
          )}

          {tab === "custom" && (
            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-fg-subtle">Title</label>
                <input
                  data-tour="custom-title"
                  autoFocus
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && customTitle.trim()) addCustom(); }}
                  placeholder="e.g. Pair session, Sharding deep-dive, System Design..."
                  className="mt-1 w-full px-3 py-2 text-sm rounded-lg border border-line bg-canvas text-fg-muted placeholder:text-fg-subtle focus:outline-none focus:ring-2 focus:ring-focus"
                />
              </div>

              {!hasSubs && (
                <div>
                  <label className="text-xs font-semibold text-fg-subtle">Time estimate (minutes)</label>
                  <input
                    data-tour="custom-time"
                    type="text"
                    inputMode="numeric"
                    value={customTime}
                    onChange={(e) => setCustomTime(e.target.value.replace(/\D/g, ""))}
                    className="mt-1 w-full px-3 py-2 text-sm rounded-lg border border-line bg-canvas text-fg-muted focus:outline-none focus:ring-2 focus:ring-focus"
                  />
                  <p className="text-[10px] text-fg-subtle mt-1">{fmt(parseInt(customTime) || 0)} &rarr; {buildSessions(parseInt(customTime) || 0).filter((s) => s.type === "work").length} focus sessions</p>
                </div>
              )}

              <div>
                <label className="text-xs font-semibold text-fg-subtle">Sub-tasks (optional){hasSubs ? ` — ${fmt(subItems.reduce((s, i) => s + (i.estimatedMinutes || 0), 0))} total` : ""}</label>
                {hasSubs && (
                  <div className="space-y-1 mt-1.5">
                    {subItems.map((s) => (
                      <div key={s.uid} className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-surface-subtle text-sm">
                        <span className="flex-1 text-fg-muted">{s.title}</span>
                        <span className="text-[10px] text-fg-subtle shrink-0">{fmt(s.estimatedMinutes || 0)}</span>
                        <button onClick={() => setSubItems(subItems.filter((x) => x.uid !== s.uid))} className="text-fg-subtle hover:text-fg">&times;</button>
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex gap-2 mt-1.5">
                  <input
                    value={subInput}
                    onChange={(e) => setSubInput(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") addSub(); }}
                    placeholder="Add a sub-task..."
                    className="flex-1 px-3 py-1.5 text-sm rounded-lg border border-line bg-canvas text-fg-muted placeholder:text-fg-subtle focus:outline-none focus:ring-2 focus:ring-focus"
                  />
                  <input
                    type="text"
                    inputMode="numeric"
                    value={subTimeInput}
                    onChange={(e) => setSubTimeInput(e.target.value.replace(/\D/g, ""))}
                    onKeyDown={(e) => { if (e.key === "Enter") addSub(); }}
                    className="w-16 px-2 py-1.5 text-sm rounded-lg border border-line bg-canvas text-fg-muted focus:outline-none focus:ring-2 focus:ring-focus text-center"
                    placeholder="min"
                    title="Minutes"
                  />
                  <button onClick={addSub} disabled={!subInput.trim()} className="px-3 py-1.5 rounded-lg bg-accent-subtle text-accent-fg text-sm font-semibold disabled:opacity-40">+</button>
                </div>
                {hasSubs && (
                  <p className="text-[10px] text-fg-subtle mt-1">Time is set per sub-task. Timer runs on each sub-task individually.</p>
                )}
              </div>

              <div>
                <label className="text-xs font-semibold text-fg-subtle">Notes (optional)</label>
                <textarea
                  value={customNote}
                  onChange={(e) => setCustomNote(e.target.value)}
                  rows={2}
                  placeholder="Any details..."
                  className="mt-1 w-full px-3 py-2 text-sm rounded-lg border border-line bg-canvas text-fg-muted placeholder:text-fg-subtle focus:outline-none focus:ring-2 focus:ring-focus resize-y"
                />
              </div>
              <button
                data-tour="custom-add"
                onClick={addCustom}
                disabled={!customTitle.trim()}
                className="w-full py-2.5 rounded-lg bg-primary text-on-primary text-sm font-semibold hover:bg-primary-hover disabled:opacity-40 disabled:cursor-not-allowed transition-all"
              >
                Add to plan
              </button>
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}

// ─── Planning Page ───────────────────────────────────────────────────────────
const Planning = () => {
  const [authReady, setAuthReady] = useState(false);
  // AI Stack is owner-only, so its topics stay out of the picker for anyone
  // else, and so are Core Stack priorities.
  const [canSeeAI, setCanSeeAI] = useState(false);
  const [isGuest, setIsGuest] = useState(false);
  useEffect(() => {
    const unsub = onAuthStateChanged(getAuth(), (user) => {
      setCanSeeAI(isOwner(user));
      setIsGuest(!user);
      setAuthReady(true);
    });
    return unsub;
  }, []);
  useEffect(() => { backfillDsaTimestamps(); }, []);
  // Once the account is known, so the moved time lands in (and syncs to) it.
  useEffect(() => { if (authReady) migrateCardTime(); }, [authReady]);

  const today = dateKey();
  const [current, setCurrent] = useState(today);
  const [storedItems, setItems] = useState(() => getDay(today));
  // A signed-out visitor sees a sample day (Data/planDemo) instead of an empty
  // page. It's display-only: every change asks them to sign in, and once they
  // do, they see their own plan.
  // The site tour plans a real (throwaway) day, so it sees the signed-in view.
  const sandbox = useTourSandbox();
  const demo = useMemo(() => (isGuest && !sandbox && current === today ? demoPlan(today) : null), [isGuest, sandbox, current, today]);
  const items = demo ? demo.items : storedItems;
  const [ipCompleted, setIpCompleted] = useState(() => loadJSON(KEYS.IP_COMPLETED, {}));
  const [dsaCompleted, setDsaCompleted] = useState(() => loadJSON(KEYS.DSA_COMPLETED, {}));
  const [ipNotes, setIpNotes] = useState(() => loadJSON(KEYS.IP_NOTES, {}));
  const [csCompleted, setCsCompleted] = useState(() => loadJSON(KEYS.CS_COMPLETED, {}));
  const [csNotes, setCsNotes] = useState(() => loadJSON(KEYS.CS_NOTES, {}));
  const [aiCompleted, setAiCompleted] = useState(() => loadJSON(KEYS.AI_COMPLETED, {}));
  const [aiNotes, setAiNotes] = useState(() => loadJSON(KEYS.AI_NOTES, {}));
  const [pjCompleted, setPjCompleted] = useState(() => loadJSON(KEYS.PJ_COMPLETED, {}));
  const [pjNotes, setPjNotes] = useState(() => loadJSON(KEYS.PJ_NOTES, {}));
  const [dsaNotes, setDsaNotes] = useState(() => loadJSON(KEYS.DSA_NOTES, {}));
  const [timeLog, setTimeLog] = useState(() => getTimeLog());
  // When each finished card was last revised (re-read on change, so a card
  // revised on its page or another device updates here).
  const [revisedMap, setRevisedMap] = useState(() => loadJSON(KEYS.REVISED, {}));
  const [pickerOpen, setPickerOpen] = useState(false);
  const [openItem, setOpenItem] = useState(null);
  const [calOpen, setCalOpen] = useState(false);

  // The timer is saved to the account, so a refresh, another page, another
  // tab or another device picks it up where it is (Data/pomo). While this
  // page is open it runs the timer; elsewhere the floating clock does.
  const { pomo, start: startPomo, extend: extendPomo, pause: pausePomo, resume: resumePomo, stop: stopPomo, stopOn: stopPomoOn } = usePomo();
  const navigate = useNavigate();

  const [dragIdx, setDragIdx] = useState(null);
  const [overIdx, setOverIdx] = useState(null);

  const currentRef = useRef(current);
  useEffect(() => { currentRef.current = current; }, [current]);
  useEffect(() => setItems(getDay(current)), [current]);

  useEffect(
    () =>
      subscribe((key, info = {}) => {
        if (key === KEYS.IP_COMPLETED) setIpCompleted(loadJSON(KEYS.IP_COMPLETED, {}));
        if (key === KEYS.DSA_COMPLETED) setDsaCompleted(loadJSON(KEYS.DSA_COMPLETED, {}));
        if (key === KEYS.IP_NOTES) setIpNotes(loadJSON(KEYS.IP_NOTES, {}));
        if (key === KEYS.CS_COMPLETED) setCsCompleted(loadJSON(KEYS.CS_COMPLETED, {}));
        if (key === KEYS.CS_NOTES) setCsNotes(loadJSON(KEYS.CS_NOTES, {}));
        if (key === KEYS.AI_COMPLETED) setAiCompleted(loadJSON(KEYS.AI_COMPLETED, {}));
        if (key === KEYS.AI_NOTES) setAiNotes(loadJSON(KEYS.AI_NOTES, {}));
        if (key === KEYS.PJ_COMPLETED) setPjCompleted(loadJSON(KEYS.PJ_COMPLETED, {}));
        if (key === KEYS.PJ_NOTES) setPjNotes(loadJSON(KEYS.PJ_NOTES, {}));
        if (key === KEYS.DSA_NOTES) setDsaNotes(loadJSON(KEYS.DSA_NOTES, {}));
        if (key === KEYS.TIME_LOG) setTimeLog(getTimeLog());
        if (key === KEYS.REVISED) setRevisedMap(loadJSON(KEYS.REVISED, {}));
        if (key === KEYS.PLAN_DAYS) {
          setItems(getDay(currentRef.current));
          // Cards synced from a device that hasn't moved their time out yet.
          // Deferred: not a write from inside the sync layer's own update.
          if (info.remote || info.account) setTimeout(migrateCardTime, 0);
        }
      }),
    []
  );

  const persist = useCallback((next) => {
    setItems(next);
    setDay(current, next);
  }, [current]);

  // A card's state on the plan. A card for something finished on an earlier
  // day is done only while its last revision is under REVISE_DAYS old;
  // otherwise it's due for revision, and its box stays open until revised.
  //   revision: null | "learnt" | "revised" | "revise" (Data/planStore)
  const resolve = useCallback((item) => {
    if (demo) return { complete: demo.complete.has(item.uid), note: "", revision: null };
    if (item.source === "custom") return { complete: !!item.completed, note: item.notes || "", revision: null };
    const { done, note } =
      item.source === "dsa" ? { done: !!dsaCompleted[item.refId], note: dsaNotes[item.refId] }
      : item.source === "corestack" ? { done: !!csCompleted[item.refId], note: csNotes[item.refId] }
      : item.source === "aistack" ? { done: !!aiCompleted[item.refId], note: aiNotes[item.refId] }
      : item.source === "projects" ? { done: !!pjCompleted[item.refId], note: pjNotes[item.refId] }
      : { done: !!ipCompleted[item.refId], note: ipNotes[item.refId] };
    // The retired Topics page kept no finish dates, so its cards don't revise.
    const revision = done && item.source !== "interview" ? revisionState(item.source, item.refId) : null;
    return {
      complete: done && revision !== "revise",
      note: note || "",
      revision,
      revisedDays: revision === "revised" ? revisedDaysAgo(item.source, item.refId) : null,
    };
    // revisedMap: revisionState reads it from storage; listed so a change re-resolves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo, ipCompleted, dsaCompleted, csCompleted, aiCompleted, pjCompleted, ipNotes, dsaNotes, csNotes, aiNotes, pjNotes, revisedMap]);

  const addItem = useCallback((item) => {
    if (item.source !== "custom" && items.some((i) => i.source === item.source && i.refId === item.refId)) return;
    persist([...items, item]);
  }, [items, persist]);

  // The card's time stays in the log, on the days it was spent.
  const removeItem = useCallback((id) => {
    stopPomoOn(id);
    persist(items.filter((i) => i.uid !== id));
  }, [items, persist, stopPomoOn]);

  const moveItem = useCallback((item, targetKey) => {
    if (targetKey === current) return;
    stopPomoOn(item.uid);
    persist(items.filter((i) => i.uid !== item.uid));
    const targetItems = getDay(targetKey);
    const dup = item.source !== "custom" && targetItems.some((i) => i.source === item.source && i.refId === item.refId);
    if (!dup) setDay(targetKey, [...targetItems, item]);
  }, [items, current, persist, stopPomoOn]);

  const toggleComplete = useCallback((item) => {
    if (current !== today) return;
    const hasSubs = (item.subItems || []).length > 0;
    if (item.source === "custom" && hasSubs) return; // parent auto-completes with sub-tasks

    // If a timer is running for this exact task, log its time and stop it.
    stopPomoOn(item.uid, null);

    if (item.source === "custom") {
      const next = !item.completed;
      persist(items.map((i) => (i.uid === item.uid ? { ...i, completed: next } : i)));
      if (next) playSound("taskDone");
      return;
    }

    // Finished on an earlier day: the box is for revising it, not for
    // un-finishing it (that's on its page).
    const { revision } = resolve(item);
    if (revision === "revise" || revision === "revised") {
      const revised = revision === "revise";
      setRevised(item.source, item.refId, revised);
      setRevisedMap(loadJSON(KEYS.REVISED, {}));
      if (revised) playSound("taskDone");
      return;
    }

    const next = !resolve(item).complete;
    setSourceComplete(item.source, item.refId, next);
    if (item.source === "dsa") setDsaCompleted((m) => ({ ...m, [item.refId]: next }));
    else if (item.source === "corestack") setCsCompleted((m) => ({ ...m, [item.refId]: next }));
    else if (item.source === "aistack") setAiCompleted((m) => ({ ...m, [item.refId]: next }));
    else if (item.source === "projects") setPjCompleted((m) => ({ ...m, [item.refId]: next }));
    else setIpCompleted((m) => ({ ...m, [item.refId]: next }));
    if (next) playSound("taskDone");
  }, [items, current, today, persist, resolve, stopPomoOn]);

  const changeNote = useCallback((item, val) => {
    if (item.source === "custom") { persist(items.map((i) => (i.uid === item.uid ? { ...i, notes: val } : i))); return; }
    setSourceNote(item.source, item.refId, val);
    if (item.source === "dsa") setDsaNotes((m) => ({ ...m, [item.refId]: val }));
    else if (item.source === "corestack") setCsNotes((m) => ({ ...m, [item.refId]: val }));
    else if (item.source === "aistack") setAiNotes((m) => ({ ...m, [item.refId]: val }));
    else if (item.source === "projects") setPjNotes((m) => ({ ...m, [item.refId]: val }));
    else setIpNotes((m) => ({ ...m, [item.refId]: val }));
  }, [items, persist]);

  const updateItemTime = useCallback((itemUid, minutes) => {
    persist(items.map((i) => (i.uid === itemUid ? { ...i, estimatedMinutes: minutes } : i)));
  }, [items, persist]);

  const updateSubItemTime = useCallback((itemUid, subUid, minutes) => {
    persist(items.map((i) => {
      if (i.uid !== itemUid) return i;
      return { ...i, subItems: (i.subItems || []).map((s) => (s.uid === subUid ? { ...s, estimatedMinutes: minutes } : s)) };
    }));
  }, [items, persist]);

  const toggleSubItem = useCallback((itemUid, subUid) => {
    if (current !== today) return;
    // If a timer is running for this exact sub-task, log its time and stop it.
    stopPomoOn(itemUid, subUid);
    persist(items.map((i) => {
      if (i.uid !== itemUid) return i;
      const subs = (i.subItems || []).map((s) => (s.uid === subUid ? { ...s, completed: !s.completed } : s));
      const toggled = subs.find((s) => s.uid === subUid);
      if (toggled?.completed) playSound("taskDone");
      const allDone = subs.length > 0 && subs.every((s) => s.completed);
      if (allDone && !i.completed) playSound("timerDone");
      return { ...i, subItems: subs, completed: allDone };
    }));
  }, [items, persist, current, today, stopPomoOn]);

  const addSubItem = useCallback((itemUid, title, estimatedMinutes = 25) => {
    persist(items.map((i) => (i.uid !== itemUid ? i : {
      ...i,
      subItems: [...(i.subItems || []), { uid: uid(), title, completed: false, estimatedMinutes }],
      completed: false,
    })));
  }, [items, persist]);

  const removeSubItem = useCallback((itemUid, subUid) => {
    stopPomoOn(itemUid, subUid);
    persist(items.map((i) => {
      if (i.uid !== itemUid) return i;
      const subs = (i.subItems || []).filter((s) => s.uid !== subUid);
      const allDone = subs.length > 0 && subs.every((s) => s.completed);
      return { ...i, subItems: subs, completed: subs.length > 0 ? allDone : i.completed };
    }));
  }, [items, persist, stopPomoOn]);

  const handleDragStart = useCallback((e, idx) => {
    setDragIdx(idx);
    e.dataTransfer.effectAllowed = "move";
  }, []);
  const handleDragOver = useCallback((e, idx) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setOverIdx(idx);
  }, []);
  const handleDrop = useCallback((e, idx) => {
    e.preventDefault();
    if (dragIdx !== null && dragIdx !== idx) {
      const next = [...items];
      const [moved] = next.splice(dragIdx, 1);
      next.splice(idx, 0, moved);
      persist(next);
    }
    setDragIdx(null);
    setOverIdx(null);
  }, [dragIdx, items, persist]);
  const handleDragEnd = useCallback(() => { setDragIdx(null); setOverIdx(null); }, []);

  const planDays = useMemo(() => new Set(getAllDayKeys()), [items]);
  const doneCount = items.filter((i) => resolve(i).complete).length;
  const pct = items.length ? Math.round((doneCount / items.length) * 100) : 0;
  const isToday = current === today;

  // Logged time: this day's, per card, and each card's total over every day.
  const { dayLog, totals } = useMemo(() => {
    const dayLog = {};
    const totals = {};
    for (const e of Object.values(demo ? demo.timeLog : timeLog)) {
      totals[e.target] = (totals[e.target] || 0) + e.sec;
      if (e.day === current) dayLog[e.target] = e;
    }
    return { dayLog, totals };
  }, [demo, timeLog, current]);

  // Cards with time this day that are no longer on its plan: where they went.
  const whereNow = useMemo(() => {
    const onPlan = new Set(items.map(timeTarget));
    const days = loadJSON(KEYS.PLAN_DAYS, {});
    const out = {};
    for (const target of Object.keys(dayLog)) {
      if (onPlan.has(target)) continue;
      const on = Object.keys(days).filter((d) => d !== current && (days[d] || []).some((i) => timeTarget(i) === target)).sort();
      const to = on.find((d) => d > current) || on[on.length - 1];
      out[target] = to ? `Moved to ${dayName(to, today)}` : "Removed";
    }
    return out;
  }, [dayLog, items, current, today]);

  // The running timer's seconds not logged yet count too.
  const liveCard = pomoCard(pomo);
  const liveTarget = liveCard && timeTarget(liveCard);
  const liveSec = liveCard ? unloggedSec(pomo) : 0;
  const liveToday = liveSec > 0 && (pomo.day || today) === current;

  const timeOn = (item) => {
    const target = timeTarget(item);
    const entry = dayLog[target];
    const live = target === liveTarget ? liveSec : 0;
    return {
      daySec: (entry?.sec || 0) + (liveToday ? live : 0),
      totalSec: (totals[target] || 0) + live,
      subSec: (subUid) => ((entry?.subs || {})[subUid] || 0) + (liveToday && live && pomo.subItemUid === subUid ? live : 0),
    };
  };

  const timeRows = Object.values(dayLog).map((e) => ({ ...e, where: whereNow[e.target] }));
  if (liveToday) {
    const row = timeRows.find((r) => r.target === liveTarget);
    if (row) Object.assign(row, { sec: row.sec + liveSec, live: true });
    else timeRows.push({ target: liveTarget, source: liveCard.source, title: liveCard.title, sec: liveSec, live: true });
  }
  const planOrder = new Map(items.map((i, n) => [timeTarget(i), n]));
  timeRows.sort((a, b) => (planOrder.get(a.target) ?? 1e9) - (planOrder.get(b.target) ?? 1e9) || a.title.localeCompare(b.title));

  const canLog = current <= today; // no time spent on a day that hasn't come
  const dayLabel = isToday ? "today" : current === addDays(today, -1) ? "yesterday" : "this day";
  const totalPlanned = items.reduce((s, i) => s + itemTotalMinutes(i), 0);
  const totalDone = Math.round(timeRows.reduce((s, r) => s + r.sec, 0) / 60);

  if (!authReady) return <PageSkeleton />;

  return (
    <PageShell>
      <div className="min-h-screen flex justify-center px-2">
        <div className="w-full max-w-5xl lg:[zoom:1.2]">

          {isGuest && !sandbox && (
            <div className="mt-6 px-2">
              <OfferHero onTour={() => startTour()} onSignIn={() => requestSignIn()} />
            </div>
          )}

          <div className="mt-8 mb-4 px-2">
            <div className="planner-overview flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
              <h1 className="text-[32px] leading-10 font-semibold tracking-[-0.02em] text-fg">Planning</h1>
              <div className="flex items-center gap-3">
                <div className="text-right">
                  <p className="text-xs text-fg-subtle">{relativeLabel(current)}</p>
                  <p className="text-sm font-semibold text-fg">{doneCount}/{items.length} done</p>
                </div>
                <div className="relative w-12 h-12">
                  <svg className="w-12 h-12 -rotate-90" viewBox="0 0 48 48">
                    <circle cx="24" cy="24" r="19" fill="none" stroke="currentColor" className="text-line-strong" strokeWidth="4" />
                    <circle cx="24" cy="24" r="19" fill="none" stroke="var(--accent)" strokeWidth="4" strokeLinecap="round"
                      strokeDasharray={`${2 * Math.PI * 19}`}
                      strokeDashoffset={`${2 * Math.PI * 19 * (1 - pct / 100)}`}
                      style={{ transition: "stroke-dashoffset 0.5s ease" }} />
                  </svg>
                  <span className="absolute inset-0 flex items-center justify-center font-mono text-[10px] font-medium text-fg">{pct}%</span>
                </div>
              </div>
            </div>
          </div>

          <div className="planner-day flex items-center justify-between gap-2 mb-3 px-2 relative">
            <button aria-label="Previous day" onClick={() => setCurrent(addDays(current, -1))} className={`px-3 py-1.5 rounded-lg border border-line bg-canvas ${LIGHT_BUTTON} text-fg-muted hover:border-line-strong hover:text-fg text-sm font-semibold transition-all`}>&lsaquo;</button>

            <div className="relative text-center">
              <button onClick={() => setCalOpen(!calOpen)} className="group">
                <p className="text-sm font-semibold text-fg group-hover:text-fg transition-colors">{relativeLabel(current)}</p>
                <p className="text-[11px] text-fg-subtle flex items-center justify-center gap-1">
                  {prettyDate(current)}
                  <svg className="w-3 h-3 text-fg-subtle" fill="none" viewBox="0 0 16 16"><rect x="2" y="3" width="12" height="11" rx="2" stroke="currentColor" strokeWidth="1.3" /><path d="M2 7h12M5 1v4M11 1v4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></svg>
                </p>
              </button>
              <AnimatePresence>
                {calOpen && <CalendarPicker current={current} today={today} planDays={planDays} onSelect={setCurrent} onClose={() => setCalOpen(false)} />}
              </AnimatePresence>
            </div>

            <div className="flex items-center gap-2">
              {!isToday && (
                <button onClick={() => setCurrent(today)} className={`px-3 py-1.5 rounded-lg border ${LIGHT_BUTTON} text-sm font-medium`}>Today</button>
              )}
              <button aria-label="Next day" onClick={() => setCurrent(addDays(current, 1))} className={`px-3 py-1.5 rounded-lg border border-line bg-canvas ${LIGHT_BUTTON} text-fg-muted hover:border-line-strong hover:text-fg text-sm font-semibold transition-all`}>&rsaquo;</button>
            </div>
          </div>

          {(totalPlanned > 0 || totalDone > 0) && (
            <div className="px-2 mb-3">
              <div className={`rounded-lg ${GLASS} px-4 py-2.5 flex items-center gap-3`}>
                <svg className="w-4 h-4 text-accent-fg shrink-0" fill="none" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.5" /><path d="M8 5v3.5l2.5 1.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-semibold text-fg-muted">{totalPlanned > 0 ? `${fmt(totalPlanned)} planned` : "Nothing planned"}</span>
                    <span className="text-fg-subtle">{fmt(totalDone) || "0m"} done</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-surface-hover overflow-hidden">
                    <motion.div
                      className="h-full rounded-full bg-accent"
                      initial={{ width: 0 }}
                      animate={{ width: `${totalPlanned ? Math.min(100, (totalDone / totalPlanned) * 100) : 0}%` }}
                      transition={{ duration: 0.5 }}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="px-2">
            <AnimatePresence>
              {pomo && (
                <PomodoroTimer
                  pomo={pomo}
                  onPause={pausePomo}
                  onResume={resumePomo}
                  onStop={stopPomo}
                  onDismiss={stopPomo}
                  onExtend={extendPomo}
                />
              )}
            </AnimatePresence>
          </div>

          <div className="px-2 mb-4">
            <motion.div layout className="rounded-lg border border-line bg-surface-subtle p-3 sm:p-4">
              <div className="flex items-center justify-between mb-3 px-1">
                <h3 className="text-[14px] font-semibold text-fg">
                  Tasks for {relativeLabel(current).toLowerCase()}
                </h3>
                <span className="font-mono text-[12px] text-fg-subtle">{doneCount}/{items.length} done</span>
              </div>

              {items.length === 0 ? (
                <p className="text-center text-xs text-fg-subtle py-6">
                  Nothing planned yet — add cards from Topics, DSA, or create a custom one.
                </p>
              ) : (
                <div className="space-y-2">
                  {items.map((item, idx) => {
                    const { complete, note, revision, revisedDays } = resolve(item);
                    return (
                      <DayCard
                        key={item.uid}
                        item={item}
                        index={idx}
                        complete={complete}
                        revision={revision}
                        revisedDays={revisedDays}
                        note={note}
                        isOpen={openItem === item.uid}
                        canComplete={isToday}
                        isToday={isToday}
                        onToggleOpen={() => setOpenItem((p) => (p === item.uid ? null : item.uid))}
                        onToggleComplete={() => toggleComplete(item)}
                        onNoteChange={(val) => changeNote(item, val)}
                        onRemove={() => removeItem(item.uid)}
                        onOpenPage={(path) => navigate(path, { state: { planUid: item.uid } })}
                        moveLabel={isToday ? "Tomorrow" : "Today"}
                        onMove={() => moveItem(item, isToday ? addDays(current, 1) : today)}
                        onTimeChange={updateItemTime}
                        onSubItemTimeChange={updateSubItemTime}
                        onToggleSubItem={toggleSubItem}
                        onAddSubItem={addSubItem}
                        onRemoveSubItem={removeSubItem}
                        pomoActive={!!pomo && pomo.status !== "complete"}
                        pomoItemUid={pomo?.itemUid}
                        onStartPomo={startPomo}
                        {...timeOn(item)}
                        dayLabel={dayLabel}
                        canLog={canLog}
                        onLogTime={(minutes) => addTime(current, item, minutes * 60)}
                        onDragStart={handleDragStart}
                        onDragOver={handleDragOver}
                        onDrop={handleDrop}
                        onDragEnd={handleDragEnd}
                        isDragging={dragIdx === idx}
                        isOver={overIdx === idx && dragIdx !== idx}
                      />
                    );
                  })}
                </div>
              )}

              <button
                data-tour="open-picker"
                onClick={() => setPickerOpen(true)}
                className="mt-3 w-full flex items-center justify-center gap-2 py-2.5 rounded-lg border border-dashed border-line-strong text-accent-fg font-semibold text-sm bg-canvas hover:bg-surface-hover transition-all"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 16 16"><path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
                Add to {isToday ? "today's" : "this day's"} plan
              </button>
            </motion.div>
          </div>

          {timeRows.length > 0 && (
            <div className="px-2 mb-6">
              <TimeSpent
                rows={timeRows}
                dayLabel={dayLabel}
                canEdit={canLog}
                onSetTime={(target, sec) => setDayTime(current, target, sec)}
              />
            </div>
          )}
        </div>
      </div>

      <AnimatePresence>
        {pickerOpen && (
          <CardPicker dayItems={items} onClose={() => setPickerOpen(false)} onAdd={addItem} showAI={canSeeAI} showPriority={canSeeAI} />
        )}
      </AnimatePresence>
    </PageShell>
  );
};

export default Planning;
