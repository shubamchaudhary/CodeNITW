// A small always-on-top focus clock, in the corner of every page but Planning
// (which shows the full timer). Like a desktop clock widget: while a timer
// runs it counts down here wherever you go, with pause and stop. Opening a
// planned card's page from Planning (or landing on the page of a card on
// today's plan) offers to start that card's timer right there.

import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { usePomo, fmtClock } from "../Data/pomo";
import { subscribe, getDay, dateKey, isSourceComplete } from "../Data/planStore";
import { GLASS } from "./glass";

// Pages that show no clock: Planning has its own; sign-in pages stay clean.
const HIDDEN = ["/planning", "/sign-in", "/sign-up", "/forgot-password"];

export default function FloatingTimer() {
  const { pathname } = useLocation();
  if (HIDDEN.some((p) => pathname.startsWith(p))) return null;
  // Mounted only here, so the timer (and its sounds) runs in one place.
  return <FloatingClock />;
}

function fmtMin(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? (m ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
}

// Today's plan, kept current with every change (the plan, a tick, a sync).
function useTodayPlan() {
  const [items, setItems] = useState(() => getDay(dateKey()));
  const [, setVersion] = useState(0);
  useEffect(
    () =>
      subscribe(() => {
        setItems(getDay(dateKey()));
        setVersion((v) => v + 1); // a card ticked off elsewhere
      }),
    []
  );
  return items;
}

// The card on today's plan this page is for, if any: the one Planning opened
// it for, else one whose page this is.
function usePageCard(items) {
  const location = useLocation();
  const planUid = location.state?.planUid;
  return useMemo(() => {
    if (planUid) {
      const it = items.find((i) => i.uid === planUid);
      if (it) return it;
    }
    const notes = location.pathname.match(/^\/notes\/([^/]+)\/([^/]+)/);
    if (notes) {
      const [source, refId] = [notes[1], decodeURIComponent(notes[2])];
      return items.find((i) => i.source === source && i.refId === refId) || null;
    }
    if (location.pathname.startsWith("/dsa-prep")) {
      const topic = new URLSearchParams(location.search).get("topic");
      if (!topic) return null;
      const here = items.filter((i) => i.source === "dsa" && i.meta === topic);
      return here.find((i) => !isSourceComplete("dsa", i.refId)) || null;
    }
    return null;
  }, [items, planUid, location.pathname, location.search]);
}

function Ring({ progress, tone, size = 40 }) {
  const r = size / 2 - 3.5;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90 shrink-0" aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" className="text-line-strong" strokeWidth="3" />
      <circle
        cx={size / 2} cy={size / 2} r={r} fill="none" stroke={tone} strokeWidth="3.5" strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c * (1 - progress)}
        style={{ transition: "stroke-dashoffset 0.4s linear" }}
      />
    </svg>
  );
}

const ICON_BTN = "w-7 h-7 rounded-full flex items-center justify-center transition-colors shrink-0";

function FloatingClock() {
  const { pomo, start, extend, pause, resume, stop } = usePomo();
  const items = useTodayPlan();
  const card = usePageCard(items);
  const location = useLocation();
  const [small, setSmall] = useState(() => sessionStorage.getItem("floatingClockSmall") === "1");
  const [dismissed, setDismissed] = useState(null);
  useEffect(() => { sessionStorage.setItem("floatingClockSmall", small ? "1" : "0"); }, [small]);
  useEffect(() => setDismissed(null), [location.key]);

  const offer = !pomo && card && dismissed !== card.uid && !(card.source === "custom" ? card.completed : isSourceComplete(card.source, card.refId));

  let body = null;
  if (pomo) {
    const { sessions, currentIdx, remaining, status } = pomo;
    const session = sessions[currentIdx];
    const isWork = session?.type === "work";
    const isComplete = status === "complete";
    const isPaused = status === "paused";
    const progress = isComplete ? 1 : session ? (session.duration - remaining) / session.duration : 0;
    const tone = isComplete ? "var(--success, #22c55e)" : isPaused ? "#94a3b8" : isWork ? "var(--accent)" : "#34d399";
    const workIdx = sessions.slice(0, currentIdx + 1).filter((s) => s.type === "work").length;
    const totalWork = sessions.filter((s) => s.type === "work").length;
    const label = isComplete ? "Done" : isPaused ? "Paused" : isWork ? "Focus" : "Break";

    body = small ? (
      <button
        key="small"
        type="button"
        onClick={() => setSmall(false)}
        title={`${label}: ${pomo.itemTitle}`}
        className={`flex items-center gap-2 pl-1.5 pr-3 py-1.5 rounded-full ${GLASS} shadow-md`}
      >
        <Ring progress={progress} tone={tone} size={26} />
        <span className="font-mono text-sm font-semibold tabular-nums text-fg">{isComplete ? "Done" : fmtClock(remaining)}</span>
      </button>
    ) : (
      <div key="big" className={`w-[260px] rounded-xl ${GLASS} shadow-lg p-3`}>
        <div className="flex items-center gap-2.5">
          <div className="relative">
            <Ring progress={progress} tone={tone} />
            {isComplete && (
              <svg className="absolute inset-0 m-auto w-4 h-4 text-success-fg" fill="none" viewBox="0 0 24 24"><path d="M5 13l4 4L19 7" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
            )}
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-mono text-xl leading-6 font-semibold tabular-nums text-fg">{isComplete ? "Done" : fmtClock(remaining)}</p>
            <p className={`text-[10.5px] font-semibold ${isComplete ? "text-success-fg" : isWork && !isPaused ? "text-accent-fg" : "text-fg-subtle"}`}>
              {label}{!isComplete && totalWork > 1 ? ` · ${workIdx} of ${totalWork}` : ""}
            </p>
          </div>
          {!isComplete && (
            <>
              <button
                type="button"
                onClick={isPaused ? resume : pause}
                title={isPaused ? "Resume" : "Pause"}
                aria-label={isPaused ? "Resume" : "Pause"}
                className={`${ICON_BTN} bg-primary text-on-primary hover:bg-primary-hover`}
              >
                {isPaused ? (
                  <svg className="w-3 h-3 ml-px" fill="currentColor" viewBox="0 0 16 16"><path d="M5 3l9 5-9 5z" /></svg>
                ) : (
                  <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 16 16"><path d="M4 2h3v12H4zM9 2h3v12H9z" /></svg>
                )}
              </button>
              <button
                type="button"
                onClick={stop}
                title="Stop (the time is logged)"
                aria-label="Stop"
                className={`${ICON_BTN} border border-line text-fg-subtle hover:text-fg hover:border-line-strong`}
              >
                <svg className="w-2.5 h-2.5" fill="currentColor" viewBox="0 0 16 16"><rect x="3" y="3" width="10" height="10" rx="1.5" /></svg>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setSmall(true)}
            title="Make smaller"
            aria-label="Make smaller"
            className="self-start -mt-1 -mr-1 w-5 h-5 flex items-center justify-center text-fg-subtle hover:text-fg"
          >
            <svg className="w-3 h-3" fill="none" viewBox="0 0 16 16"><path d="M3 8h10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          </button>
        </div>

        <div className="mt-2 flex items-center gap-1.5 text-[11px] text-fg-subtle min-w-0">
          <span className="truncate flex-1" title={pomo.itemTitle}>{pomo.itemTitle}</span>
          <Link to="/planning" className="shrink-0 font-semibold text-accent-fg hover:underline">Plan</Link>
        </div>

        {isComplete && (
          <div className="mt-2.5 flex items-center gap-1.5">
            {[5, 15, 30].map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => extend(m)}
                title={`Keep going for ${m} more minutes`}
                className="px-2 py-1 rounded-md border border-line text-[11px] font-semibold text-fg-muted hover:border-line-strong hover:text-fg"
              >
                +{m}m
              </button>
            ))}
            <button
              type="button"
              onClick={stop}
              className="ml-auto px-3 py-1 rounded-md bg-accent text-white text-[11px] font-semibold hover:opacity-90"
            >
              Done
            </button>
          </div>
        )}
      </div>
    );
  } else if (offer) {
    const mins = card.estimatedMinutes || 25;
    body = (
      <div key="offer" className={`flex items-center gap-2 max-w-[300px] pl-1.5 pr-2 py-1.5 rounded-full ${GLASS} shadow-md`}>
        <button
          type="button"
          onClick={() => start(card)}
          title={`Start a ${fmtMin(mins)} focus session on “${card.title}”`}
          className="flex items-center gap-2 min-w-0 group"
        >
          <span className={`${ICON_BTN} bg-accent-subtle text-accent-fg group-hover:bg-primary group-hover:text-on-primary`}>
            <svg className="w-3 h-3 ml-px" fill="currentColor" viewBox="0 0 16 16"><path d="M5 3l9 5-9 5z" /></svg>
          </span>
          <span className="min-w-0 text-left leading-tight">
            <span className="block text-[11.5px] font-semibold text-fg">Start focus · {fmtMin(mins)}</span>
            <span className="block text-[10.5px] text-fg-subtle truncate">{card.title}</span>
          </span>
        </button>
        <button
          type="button"
          onClick={() => setDismissed(card.uid)}
          title="Hide"
          aria-label="Hide"
          className="w-5 h-5 shrink-0 flex items-center justify-center text-fg-subtle hover:text-fg"
        >
          <svg className="w-3 h-3" fill="none" viewBox="0 0 16 16"><path d="M5 5l6 6M11 5l-6 6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
        </button>
      </div>
    );
  }

  if (!body) return null;
  // Keyed by what it shows, so each change fades in (App.css: .floating-clock).
  return (
    <div className="floating-clock fixed top-[68px] right-3 sm:right-4 z-[60] flex justify-end" key={body.key}>
      {body}
    </div>
  );
}
