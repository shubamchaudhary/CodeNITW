// The focus timer (Pomodoro), shared by the Planning page and the small
// floating clock that follows you to the page a planned card points at.
// The timer is saved to the account (KEYS.POMO_STATE), so a refresh, another
// page, another tab or another device picks it up where it is.

import { useState, useEffect, useRef, useCallback } from "react";
import { KEYS, loadJSON, saveJSON, subscribe, getDay, dateKey, addTime } from "./planStore";
import { requireAuth } from "./authGate";

function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

export function fmtClock(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function buildSessions(totalMin) {
  if (!totalMin || totalMin <= 0) return [];
  const n = Math.max(1, Math.round(totalMin / 30));
  if (n === 1) return [{ type: "work", duration: totalMin * 60 }];
  const breakTime = (n - 1) * 5;
  const workPerSession = (totalMin - breakTime) / n;
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push({ type: "work", duration: Math.round(workPerSession * 60) });
    if (i < n - 1) out.push({ type: "break", duration: 300 });
  }
  return out;
}

// Total work seconds elapsed so far in a running/paused/complete pomo session.
export function pomoElapsedWorkSeconds(p) {
  if (!p) return 0;
  let sec = 0;
  for (let i = 0; i < p.currentIdx; i++) {
    if (p.sessions[i].type === "work") sec += p.sessions[i].duration;
  }
  const cur = p.sessions[p.currentIdx];
  if (cur?.type === "work") sec += cur.duration - p.remaining;
  return sec;
}

// Work seconds of a pomo not yet written to the time log.
export function unloggedSec(p) {
  if (!p) return 0;
  return Math.max(0, pomoElapsedWorkSeconds(p) - (p.flushedSec || 0));
}

// What the time log needs to know about a card.
export function cardRef(item) {
  return { source: item.source, refId: item.refId, uid: item.uid, title: item.title };
}

// The card a pomo is timing. A session started before the time log only
// names the card's uid, so look for it on its day.
export function pomoCard(p) {
  if (!p) return null;
  if (p.card) return p.card;
  const item = getDay(p.day || dateKey()).find((i) => i.uid === p.itemUid);
  return item ? cardRef(item) : null;
}

// Log a pomo's unlogged work time on the day it ran. Returns the pomo, marked
// as logged up to now.
function logPomoTime(p) {
  const sec = unloggedSec(p);
  if (!sec) return p;
  const card = pomoCard(p);
  if (card) addTime(p.day || dateKey(), card, sec, p.subItemUid || null);
  return { ...p, flushedSec: pomoElapsedWorkSeconds(p) };
}

// Same timer? Each start gets its own id (one saved before ids existed is
// told apart by its card and day).
export function sameTimer(a, b) {
  return !!a && !!b && a.id === b.id && a.itemUid === b.itemUid
    && (a.subItemUid || null) === (b.subItemUid || null) && a.day === b.day;
}

// Log a timer's unlogged seconds, brought up to this moment first so a pause
// or stop logs every second. Another tab or device may have logged some of
// them already, and its save says how many, so none is logged twice; if
// what's saved is another timer or none, this one was stopped elsewhere,
// which logged it. Returns the timer, marked as logged up to now.
export function flushPomo(p) {
  if (!p) return null;
  const now = advancePomo(p).pomo;
  const saved = loadJSON(KEYS.POMO_STATE, null);
  if (!sameTimer(saved, now)) return { ...now, flushedSec: pomoElapsedWorkSeconds(now) };
  return logPomoTime({ ...now, flushedSec: Math.max(now.flushedSec || 0, saved.flushedSec || 0) });
}

// The timer as saved (and synced to the account): while it runs, rewound to
// its first session, with `anchor` moved back by the time it has run. It
// counts down just the same, but holds still while it runs, so it's written
// only when something happens (start, pause, resume, extend, finish, stop),
// not every second.
function storedPomo(p) {
  if (!p) return null;
  const { updatedAt, ...rest } = p; // saves used to be stamped every second
  if (p.status !== "running") return rest;
  let ran = p.sessions[p.currentIdx].duration - p.remaining;
  for (let i = 0; i < p.currentIdx; i++) ran += p.sessions[i].duration;
  const anchor = p.anchor ?? updatedAt ?? Date.now();
  return { ...rest, currentIdx: 0, remaining: p.sessions[0].duration, anchor: anchor - ran * 1000 };
}

// The saved timer, brought up to now.
export function loadPomo() {
  return advancePomo(loadJSON(KEYS.POMO_STATE, null)).pomo;
}

// Bring a running timer up to `now` by the time that has really passed — the
// clock, not a count of ticks. Browsers slow timers down in background tabs
// (to about once a minute after a few minutes hidden), so counting ticks lost
// all that time; this works out how far the timer really got, walking through
// any focus/break sessions that finished meanwhile. The same catch-up runs
// when the page is reopened.
//   `anchor` is when `remaining` was last exact (a timer saved before anchors
//   existed falls back to its last save). The leftover fraction of a second
//   stays in the new anchor, so the count never drifts.
// → { pomo, entered }: the sessions started along the way, ending with
//   "complete" if the whole timer finished.
export function advancePomo(p, now = Date.now()) {
  if (!p || p.status !== "running") return { pomo: p, entered: [] };
  const anchor = p.anchor ?? p.updatedAt ?? now;
  let whole = Math.floor((now - anchor) / 1000);
  if (whole < 1) return { pomo: p, entered: [] };
  const nextAnchor = anchor + whole * 1000;
  let idx = p.currentIdx;
  let remaining = p.remaining;
  const entered = [];
  while (whole > 0) {
    if (whole < remaining) {
      remaining -= whole;
      whole = 0;
    } else {
      whole -= remaining;
      if (idx + 1 >= p.sessions.length) {
        return { pomo: { ...p, currentIdx: idx, remaining: 0, status: "complete", anchor: undefined }, entered: [...entered, "complete"] };
      }
      idx += 1;
      remaining = p.sessions[idx].duration;
      entered.push(idx);
    }
  }
  return { pomo: { ...p, currentIdx: idx, remaining, anchor: nextAnchor }, entered };
}

export function playSound(type) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const now = ctx.currentTime;
    const configs = {
      focusStart: { tones: [440, 660], gap: 0.12, gain: 0.18, decay: 0.35, wave: "triangle" },
      breakStart: { tones: [660, 440], gap: 0.15, gain: 0.15, decay: 0.4, wave: "sine" },
      transition: { tones: [680, 880], gap: 0.15, gain: 0.2, decay: 0.4, wave: "triangle" },
      timerDone: { tones: [523, 659, 784], gap: 0.2, gain: 0.22, decay: 0.5, wave: "triangle" },
      taskDone: { tones: [800, 1200], gap: 0.08, gain: 0.12, decay: 0.2, wave: "sine" },
    };
    const c = configs[type] || configs.transition;
    c.tones.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.connect(g);
      g.connect(ctx.destination);
      osc.frequency.value = freq;
      osc.type = c.wave;
      g.gain.value = 0;
      g.gain.linearRampToValueAtTime(c.gain, now + i * c.gap + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * c.gap + c.decay);
      osc.start(now + i * c.gap);
      osc.stop(now + i * c.gap + c.decay);
    });
  } catch (_) {}
}

// The timer as a hook: its state, the tick that counts it down (with the
// sounds between sessions), and every action on it. Mount it in ONE place per
// page — the Planning page while it's open, the floating clock elsewhere —
// or the sounds would play twice.
export function usePomo() {
  const [pomo, setPomo] = useState(loadPomo);
  const pomoRef = useRef(pomo);
  useEffect(() => { pomoRef.current = pomo; }, [pomo]);
  const showPomo = useCallback((next) => {
    pomoRef.current = next;
    setPomo(next);
  }, []);
  // A change made here: shown, and saved. Only these are saved — never a
  // timer this page merely loaded, which may be the signed-out one (see the
  // subscription below) and would overwrite the account's running timer.
  const commitPomo = useCallback((next) => {
    showPomo(next);
    saveJSON(KEYS.POMO_STATE, storedPomo(next));
  }, [showPomo]);

  // The timer changed in another tab or on another device — or the account
  // changed: on a refresh the page opens before sign-in is restored, so at
  // first it read the signed-out timer (none).
  useEffect(
    () =>
      subscribe((key, info = {}) => {
        if (key === KEYS.POMO_STATE && (info.remote || info.external || info.account || info.blocked)) {
          showPomo(loadPomo());
        }
      }),
    [showPomo]
  );

  const isRunning = pomo?.status === "running";
  useEffect(() => {
    if (!isRunning) return undefined;
    const tick = () => {
      const p = pomoRef.current;
      if (!p || p.status !== "running") return;
      const { pomo: advanced, entered } = advancePomo(p);
      if (advanced === p) return;
      // One sound for however many sessions went by while the tab was hidden.
      const last = entered[entered.length - 1];
      if (last === "complete") playSound("timerDone");
      else if (last !== undefined) playSound(advanced.sessions[last].type === "work" ? "focusStart" : "breakStart");
      if (advanced.status !== "complete") {
        showPomo(advanced);
        return;
      }
      // Finished: log its time and save it as done — going by the saved
      // timer, which another tab or device may have paused, extended, stopped
      // or finished already (that change may not have reached this page yet).
      const saved = loadPomo();
      if (sameTimer(saved, advanced) && saved.status === "complete") commitPomo(flushPomo(saved));
      else showPomo(saved);
    };
    // Twice a second, so the display never skips a second through timer
    // jitter; each tick advances by the clock, however late it runs.
    const id = setInterval(tick, 500);
    // Coming back to the tab: catch up at once, not on the next (throttled) tick.
    const onVisible = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [isRunning, showPomo, commitPomo]);

  const start = useCallback((item, subItem) => {
    if (!requireAuth("Sign in to time your focus sessions — the time is saved to your account.")) return;
    const target = subItem || item;
    const sessions = buildSessions(target.estimatedMinutes || 25);
    if (!sessions.length) return;
    playSound("focusStart");
    commitPomo({
      id: newId(),
      itemUid: item.uid,
      subItemUid: subItem?.uid || null,
      // Its time is logged against this card, on the day it started.
      card: cardRef(item),
      day: dateKey(),
      itemTitle: subItem ? `${item.title} → ${subItem.title}` : item.title,
      sessions,
      currentIdx: 0,
      remaining: sessions[0].duration,
      status: "running",
      anchor: Date.now(),
      flushedSec: 0,
    });
  }, [commitPomo]);

  const extend = useCallback((addMinutes) => {
    const p = pomoRef.current;
    const extra = buildSessions(addMinutes);
    if (!p || !extra.length) return;
    const sessions = [...p.sessions, ...extra];
    commitPomo({ ...p, sessions, currentIdx: p.sessions.length, remaining: extra[0].duration, status: "running", anchor: Date.now() });
    playSound("focusStart");
  }, [commitPomo]);

  const pause = useCallback(() => {
    const np = flushPomo(pomoRef.current);
    commitPomo(np ? { ...np, status: "paused", anchor: undefined } : null);
  }, [commitPomo]);

  const resume = useCallback(() => {
    const p = pomoRef.current;
    if (p) commitPomo({ ...p, status: "running", anchor: Date.now() });
  }, [commitPomo]);

  // Stop (or, once finished, dismiss): its time is logged first.
  const stop = useCallback(() => {
    flushPomo(pomoRef.current);
    commitPomo(null);
  }, [commitPomo]);

  // Log the timer's time and stop it, if it's timing this card — or, given a
  // subUid, that sub-task (null: the card itself, not one of its sub-tasks).
  const stopOn = useCallback((itemUid, subUid) => {
    const p = pomoRef.current;
    if (!p || p.itemUid !== itemUid) return;
    if (subUid !== undefined && (p.subItemUid || null) !== subUid) return;
    flushPomo(p);
    commitPomo(null);
  }, [commitPomo]);

  return { pomo, start, extend, pause, resume, stop, stopOn };
}

// ─── Where a planned card lives ───────────────────────────────────────────────
// The page a plan card opens: a topic's notes page, or the DSA list opened at
// the problem's topic and scrolled to the problem. Custom cards (and the retired Topics page's) have none.
export function planItemPath(item, dsaTopic) {
  if (!item || !item.refId) return null;
  if (item.source === "corestack" || item.source === "aistack" || item.source === "projects") {
    return `/notes/${item.source}/${encodeURIComponent(item.refId)}`;
  }
  if (item.source === "dsa") {
    // Opened at its topic, scrolled to the problem itself.
    const topic = dsaTopic || item.meta;
    const problem = `problem=${encodeURIComponent(item.refId)}`;
    return topic ? `/dsa-prep?topic=${encodeURIComponent(topic)}&${problem}` : `/dsa-prep?${problem}`;
  }
  return null;
}
