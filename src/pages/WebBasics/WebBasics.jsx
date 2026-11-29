import React, { Suspense, lazy, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { toast } from "react-toastify";
import MarkdownPreview from "@uiw/react-markdown-preview";
import "@uiw/react-markdown-preview/markdown.css";
import "../Notes/notes.css";
import "./webBasics.css";
import PageSkeleton from "../../components/PageSkeleton";
import ResizableSide from "../../components/ResizableSide";
import { MobileReadingBar, MobileSearch, MobileSheet, useMobileLayout } from "../../components/MobileNavigation";
import { FiBookOpen } from "react-icons/fi";
import ProgressStrip, { FullScreenButton } from "../../components/ProgressStrip";
import useIsDark from "../../hooks/useIsDark";
import { KEYS, loadJSON, saveJSON, setSourceComplete, subscribe } from "../../Data/planStore";
import { WEB_BASICS, ASKED_SOURCE, parseQuestionBank } from "../../Data/WebBasics";
import { buildTextIndex, anchorFromRange, locate, rangeFor, caretFromPoint, paintRanges, canPaintHighlights } from "../Notes/noteAnchors";

// The Python exercises' editor and runner, fetched with the first exercise.
const Exercise = lazy(() => import("./python/Exercise"));
// The tech's narrated lecture, as the same closed card the notes pages use.
import { LectureCard } from "../Notes/LectureCard";
import { hasLecture, lectureMinutes, TECH_LECTURES } from "../Notes/lectures";

// The question banks (JS · React · Node, Python · FastAPI), read like a Core
// Stack topic: the left column lists every module of every bank in the group,
// the rest is one module with every question and its answer open, under a
// thin reading-progress strip. Each question has its own
// tick, and any passage can be highlighted — highlights are stored as the
// passage plus a little context (the same anchors personal notes use) and
// painted over the rendered answer, so the read-only bank is never edited.
// Between the Python questions sit small coding exercises, run in the browser
// (./python): solving one ticks it like a question.

const GROUP_LABEL = { web: "JS · React · Node", python: "Python · FastAPI" };

const EXERCISE_KIND = {
  write: { label: "Write it", cls: "bg-brand-subtle text-brand-fg" },
  fix: { label: "Fix the bug", cls: "bg-danger-subtle text-danger-fg" },
  predict: { label: "Predict the output", cls: "bg-warning-subtle text-warning-fg" },
};

const COLORS = [
  { key: "yellow", swatch: "#facc15", label: "Yellow" },
  { key: "green", swatch: "#4ade80", label: "Green" },
  { key: "blue", swatch: "#60a5fa", label: "Blue" },
  { key: "pink", swatch: "#f472b6", label: "Pink" },
];

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// Parsed banks, kept for the life of the tab: switching banks never reloads.
const banks = {};
function loadBank(tech) {
  if (!banks[tech.key]) {
    banks[tech.key] = tech.load().then((m) =>
      parseQuestionBank(m.default).map((mod, i) => ({ ...mod, index: i + 1, slug: slug(mod.title), tech }))
    );
  }
  return banks[tech.key];
}

// Every bank of the group, loaded together the first time the page opens, so
// moving from JavaScript to React is instant.
function useGroup(group) {
  const techs = useMemo(() => WEB_BASICS.filter((t) => t.group === group), [group]);
  const [data, setData] = useState(null);
  useEffect(() => {
    let live = true;
    Promise.all(techs.map(loadBank)).then((lists) => {
      if (live) setData(techs.map((tech, i) => ({ tech, modules: lists[i] })));
    });
    // The other group too, quietly: it's small and it makes the next visit instant.
    WEB_BASICS.filter((t) => t.group !== group).forEach(loadBank);
    return () => {
      live = false;
    };
  }, [techs, group]);
  return data;
}

const LAST = (techKey) => `webBasicsLast:${techKey}`;

export default function WebBasics({ techKey }) {
  const { mod: modSlug } = useParams();
  const mobile = useMobileLayout();
  const mainRef = useRef(null);
  const [modulesOpen, setModulesOpen] = useState(false);
  useEffect(() => setModulesOpen(false), [techKey, modSlug, mobile]);
  const navigate = useNavigate();
  const tech = WEB_BASICS.find((t) => t.key === techKey) || WEB_BASICS[0];
  const group = useGroup(tech.group);
  const colorMode = useIsDark() ? "dark" : "light";

  const [done, setDone] = useState(() => loadJSON(KEYS.WB_COMPLETED, {}));
  const [highlights, setHighlights] = useState(() => loadJSON(KEYS.WB_HIGHLIGHTS, {}));
  const [notes, setNotes] = useState(() => loadJSON(KEYS.WB_NOTES, {}));
  const [code, setCode] = useState(() => loadJSON(KEYS.WB_CODE, {}));
  useEffect(
    () =>
      subscribe((key) => {
        if (key === KEYS.WB_COMPLETED) setDone(loadJSON(KEYS.WB_COMPLETED, {}));
        if (key === KEYS.WB_HIGHLIGHTS) setHighlights(loadJSON(KEYS.WB_HIGHLIGHTS, {}));
        if (key === KEYS.WB_NOTES) setNotes(loadJSON(KEYS.WB_NOTES, {}));
        if (key === KEYS.WB_CODE) setCode(loadJSON(KEYS.WB_CODE, {}));
      }),
    []
  );

  const modules = group?.find((g) => g.tech.key === tech.key)?.modules;
  const current = modules?.find((m) => m.slug === modSlug);

  // The footer sits below the columns; leaving its height out of the sticky
  // sidebar stops the sidebar jumping at the very bottom of the page.
  const [footerHeight, setFooterHeight] = useState(0);
  useEffect(() => {
    const footer = document.querySelector("#page-root + footer");
    if (!footer) return undefined;
    const update = () => setFooterHeight(Math.round(footer.getBoundingClientRect().height));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(footer);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (current) {
      try {
        localStorage.setItem(LAST(tech.key), current.slug);
      } catch (_) {}
      window.scrollTo({ top: 0 });
    }
  }, [current, tech.key]);

  const toggleDone = useCallback((id, value) => {
    setSourceComplete("webbasics", id, value);
    setDone((m) => ({ ...m, [id]: value }));
  }, []);

  // An empty note removes the entry, so the store only holds notes you wrote.
  const saveNote = useCallback((qid, text) => {
    const map = { ...loadJSON(KEYS.WB_NOTES, {}) };
    if (text.trim()) map[qid] = { text, updatedAt: Date.now() };
    else delete map[qid];
    saveJSON(KEYS.WB_NOTES, map);
    setNotes(loadJSON(KEYS.WB_NOTES, {}));
  }, []);

  // An exercise's code; empty (back to the starter) removes the entry.
  const saveCode = useCallback((qid, text) => {
    const map = { ...loadJSON(KEYS.WB_CODE, {}) };
    if (text) map[qid] = { code: text, updatedAt: Date.now() };
    else delete map[qid];
    saveJSON(KEYS.WB_CODE, map);
    setCode(loadJSON(KEYS.WB_CODE, {}));
  }, []);

  const saveHighlights = useCallback((qid, list) => {
    const map = { ...loadJSON(KEYS.WB_HIGHLIGHTS, {}) };
    if (list.length) map[qid] = list;
    else delete map[qid];
    saveJSON(KEYS.WB_HIGHLIGHTS, map);
    setHighlights(loadJSON(KEYS.WB_HIGHLIGHTS, {}));
  }, []);

  // Full screen, as on Core Stack: the site header, footer and the module list
  // go away (the "notes-immersive" class, see notes.css), and the browser goes
  // full screen where it can. Esc, or leaving browser full screen, ends it.
  const [immersive, setImmersive] = useState(false);
  const enterImmersive = useCallback(() => {
    setImmersive(true);
    document.documentElement.requestFullscreen?.().catch(() => {});
  }, []);
  const exitImmersive = useCallback(() => {
    setImmersive(false);
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle("notes-immersive", immersive);
    return () => document.documentElement.classList.remove("notes-immersive");
  }, [immersive]);
  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement) setImmersive(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape" && !document.fullscreenElement) setImmersive(false);
    };
    document.addEventListener("fullscreenchange", onChange);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      window.removeEventListener("keydown", onKey);
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    };
  }, []);

  if (!group || !modules) return <PageSkeleton />;

  // No module in the URL (or an old one): resume where you were, else the
  // first module with something left to do.
  if (!current) {
    let last = null;
    try {
      last = localStorage.getItem(LAST(tech.key));
    } catch (_) {}
    const target =
      modules.find((m) => m.slug === last) || modules.find((m) => m.questions.some((q) => !done[q.id])) || modules[0];
    return <Navigate to={`${tech.path}/${target.slug}`} replace />;
  }

  // The reading order runs across the whole group: the last JavaScript module
  // leads on to the first React one.
  const order = group.flatMap((g) => g.modules);
  const at = order.indexOf(current);
  const prev = order[at - 1];
  const next = order[at + 1];
  const go = (m) => navigate(`${m.tech.path}/${m.slug}`);

  const nav = <BankNav group={group} groupKey={tech.group} current={current} done={done} onPick={go} />;

  return (
    <div className="wb-page min-h-screen bg-canvas">
      <div className="flex">
        {!mobile && !immersive && (
          <ResizableSide footerHeight={footerHeight} prefKey="webBasicsSide" className="wb-side">
            {nav}
          </ResizableSide>
        )}

        <main ref={mainRef} className="flex-1 min-w-0">

          <ModuleReader
            key={`${current.tech.key}/${current.slug}`}
            module={current}
            askedSource={ASKED_SOURCE[tech.group]}
            done={done}
            highlights={highlights}
            notes={notes}
            onSaveNote={saveNote}
            code={code}
            onSaveCode={saveCode}
            colorMode={colorMode}
            onToggleDone={toggleDone}
            onSaveHighlights={saveHighlights}
            prev={prev}
            next={next}
            onGo={go}
            immersive={immersive}
            onToggleImmersive={immersive ? exitImmersive : enterImmersive}
          />
          {mobile && <MobileReadingBar key={current.slug} scope={mainRef} title={current.title}>
            {!immersive && <button type="button" aria-haspopup="dialog" aria-expanded={modulesOpen} onClick={() => setModulesOpen(true)}>
              <FiBookOpen aria-hidden="true" />Modules
            </button>}
          </MobileReadingBar>}
          {mobile && modulesOpen && <MobileSheet title="Modules" context={GROUP_LABEL[tech.group]} onClose={() => setModulesOpen(false)}>
            <BankNav mobile group={group} groupKey={tech.group} current={current} done={done}
              onPick={(m) => { setModulesOpen(false); if (m !== current) go(m); }} />
          </MobileSheet>}
        </main>
      </div>
    </div>
  );
}

// ── Left column: every module of every bank in the group ──────────────────────

const NAV_PREF = (group) => `webBasicsNav:${group}`;

function BankNav({ group, groupKey, current, done, onPick, mobile = false }) {
  const [query, setQuery] = useState("");
  const search = query.trim().toLowerCase();
  const groups = search ? group.map((g) => ({ ...g, modules: g.modules.filter((m) =>
    `${g.tech.label} ${m.title}`.toLowerCase().includes(search)) })).filter((g) => g.modules.length) : group;
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(NAV_PREF(groupKey)) || "{}");
    } catch (_) {
      return {};
    }
  });
  const toggle = (key, open) => {
    const next = { ...collapsed, [key]: open };
    setCollapsed(next);
    try {
      localStorage.setItem(NAV_PREF(groupKey), JSON.stringify(next));
    } catch (_) {}
  };
  const listRef = useRef(null);

  const all = group.flatMap((g) => g.modules.flatMap((m) => m.questions));
  const total = all.length;
  const n = all.filter((q) => done[q.id]).length;

  // The open module stays in view inside the list (never the page).
  useEffect(() => {
    const list = listRef.current;
    const el = list?.querySelector(`[data-mod="${current.tech.key}/${current.slug}"]`);
    if (!list || !el) return;
    const top = el.offsetTop - list.offsetTop;
    if (top < list.scrollTop + 40 || top > list.scrollTop + list.clientHeight - 80) {
      list.scrollTo({ top: Math.max(0, top - list.clientHeight / 3) });
    }
  }, [current]);

  return (
    <div className={`h-full flex flex-col ${mobile ? "mobile-topic-picker" : ""}`}>
      {mobile && <MobileSearch label="Find a module" value={query} onChange={setQuery} />}
      <div className="px-5 pt-6 pb-4 border-b border-line">
        <div className="flex items-baseline justify-between">
          <p className="text-[17px] font-semibold tracking-tight text-fg">{GROUP_LABEL[groupKey]}</p>
          <span className="text-[12.5px] font-semibold tabular-nums text-fg-subtle">
            {n}/{total} done
          </span>
        </div>
        <div className="mt-2.5 h-1.5 rounded-full bg-surface-hover overflow-hidden">
          <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${total ? (n / total) * 100 : 0}%` }} />
        </div>
      </div>

      <nav ref={listRef} className="note-toc flex-1 overflow-y-auto px-3 py-3">
        {groups.map((g) => {
          const isCurrent = g.tech.key === current.tech.key;
          const open = !!search || isCurrent || !collapsed[g.tech.key];
          const qs = g.modules.flatMap((m) => m.questions);
          const gDone = qs.filter((q) => done[q.id]).length;
          return (
            <div key={g.tech.key} className="mb-1.5">
              <button
                onClick={() => toggle(g.tech.key, open)}
                className="w-full flex items-center gap-2 px-2 py-2 rounded-lg text-left hover:bg-surface-hover"
              >
                <span className="flex-1 text-[14.5px] font-semibold text-fg">{g.tech.label}</span>
                <span className="text-[11.5px] tabular-nums text-fg-subtle">
                  {gDone}/{qs.length}
                </span>
                <svg className={`w-4 h-4 text-fg-subtle transition-transform ${open ? "" : "-rotate-90"}`} viewBox="0 0 16 16" fill="none">
                  <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
              {open && (
                <ul className="mt-0.5 space-y-px">
                  {g.modules.map((m) => {
                    const active = isCurrent && m.slug === current.slug;
                    const mDone = m.questions.filter((q) => done[q.id]).length;
                    const complete = mDone === m.questions.length;
                    return (
                      <li key={m.slug}>
                        <button
                          data-mod={`${g.tech.key}/${m.slug}`}
                          aria-current={active ? "page" : undefined}
                          onClick={() => onPick(m)}
                          className={`w-full flex items-start gap-2.5 pl-3 pr-2 py-[7px] rounded-lg text-left transition-colors ${
                            active
                              ? "bg-surface-hover "
                              : "hover:bg-surface-hover "
                          }`}
                        >
                          <DoneCircle done={complete} className="w-[17px] h-[17px] mt-[1px]" />
                          <span
                            className={`flex-1 text-[14px] leading-snug ${
                              active ? "text-accent-fg font-medium " : "text-fg-muted "
                            }`}
                          >
                            {m.title}
                          </span>
                          <span className="mt-[2px] text-[10.5px] font-semibold tabular-nums shrink-0 text-fg-subtle">
                            {mDone}/{m.questions.length}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
        {!groups.length && <p className="mobile-empty">No matching modules.</p>}
      </nav>
    </div>
  );
}

// ── Middle: one module, every answer open ─────────────────────────────────────

function ModuleReader({ module, askedSource, done, highlights, notes, onSaveNote, code, onSaveCode, colorMode, onToggleDone, onSaveHighlights, prev, next, onGo, immersive, onToggleImmersive }) {
  const articleRef = useRef(null);
  const rangesRef = useRef(new Map()); // highlight id -> { range, qid }
  const [toolbar, setToolbar] = useState(null); // a fresh selection
  const [markMenu, setMarkMenu] = useState(null); // a clicked highlight

  const qs = module.questions;
  const nDone = qs.filter((q) => done[q.id]).length;
  const nExercises = qs.filter((q) => q.kind).length;

  // Paint every highlight of this module over the rendered answers.
  const moduleHighlights = useMemo(() => qs.flatMap((q) => (highlights[q.id] || []).map((h) => ({ ...h, qid: q.id }))), [qs, highlights]);
  useEffect(() => {
    const byColor = Object.fromEntries(COLORS.map((c) => [c.key, []]));
    const map = new Map();
    const indexes = {};
    for (const h of moduleHighlights) {
      const root = articleRef.current?.querySelector(`[data-answer="${h.qid}"]`);
      if (!root) continue;
      const index = (indexes[h.qid] ||= buildTextIndex(root));
      const pos = locate(index, h);
      if (!pos) continue;
      const range = rangeFor(index, pos[0], pos[1]);
      map.set(h.id, { range, qid: h.qid });
      (byColor[h.color] || byColor.yellow).push(range);
    }
    rangesRef.current = map;
    COLORS.forEach((c) => paintRanges(`wb-hl-${c.key}`, byColor[c.key]));
  }, [moduleHighlights, colorMode]);
  useEffect(() => () => COLORS.forEach((c) => paintRanges(`wb-hl-${c.key}`, [])), []);

  // A selection inside one answer offers the highlight colours.
  const onMouseUp = () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return setToolbar(null);
    const range = sel.getRangeAt(0);
    const answerOf = (node) => (node.nodeType === Node.TEXT_NODE ? node.parentElement : node)?.closest?.("[data-answer]");
    const a = answerOf(range.startContainer);
    const b = answerOf(range.endContainer);
    if (!a || a !== b) return setToolbar(null);
    const rect = range.getBoundingClientRect();
    setMarkMenu(null);
    setToolbar({ x: rect.left + rect.width / 2, y: rect.top, qid: a.dataset.answer, range: range.cloneRange() });
  };

  const applyHighlight = (color) => {
    if (!toolbar) return;
    if (!canPaintHighlights) {
      toast.info("This browser can't show highlights — try a recent Chrome, Edge or Safari.");
      return;
    }
    const root = articleRef.current?.querySelector(`[data-answer="${toolbar.qid}"]`);
    const anchor = root && anchorFromRange(buildTextIndex(root), toolbar.range);
    if (anchor) {
      const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      onSaveHighlights(toolbar.qid, [...(highlights[toolbar.qid] || []), { id, color, ...anchor, createdAt: Date.now() }]);
    }
    window.getSelection()?.removeAllRanges();
    setToolbar(null);
  };

  // A click on painted text opens that highlight's menu.
  const onClick = (e) => {
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;
    const p = caretFromPoint(e.clientX, e.clientY);
    if (!p) return setMarkMenu(null);
    for (const [id, { range, qid }] of rangesRef.current) {
      try {
        if (range.isPointInRange(p.node, p.offset)) {
          setMarkMenu({ id, qid, x: e.clientX, y: e.clientY });
          return;
        }
      } catch (_) {}
    }
    setMarkMenu(null);
  };

  const recolor = (color) => {
    const list = (highlights[markMenu.qid] || []).map((h) => (h.id === markMenu.id ? { ...h, color } : h));
    onSaveHighlights(markMenu.qid, list);
    setMarkMenu(null);
  };
  const remove = () => {
    onSaveHighlights(markMenu.qid, (highlights[markMenu.qid] || []).filter((h) => h.id !== markMenu.id));
    setMarkMenu(null);
  };

  useEffect(() => {
    if (!toolbar && !markMenu) return undefined;
    const close = () => {
      setToolbar(null);
      setMarkMenu(null);
    };
    window.addEventListener("scroll", close, { passive: true });
    return () => window.removeEventListener("scroll", close);
  }, [toolbar, markMenu]);

  return (
    <div>
      <ReadingProgress
        articleRef={articleRef}
        nDone={nDone}
        total={qs.length}
        title={`${module.tech.label} · ${module.title}`}
        immersive={immersive}
        onToggleImmersive={onToggleImmersive}
      />
      <article
        ref={articleRef}
        onMouseUp={onMouseUp}
        onMouseDown={() => setToolbar(null)}
        onClick={onClick}
        className="relative min-w-0 px-5 sm:px-10 lg:px-16 py-8 lg:py-12"
      >
        <header className="mb-8">
          <p className="text-[13px] font-semibold text-accent-fg">{module.tech.label}</p>
          <h1 data-reader-heading="Overview" className="mt-1.5 text-[30px] sm:text-[34px] leading-tight font-semibold tracking-tight text-fg">
            {module.title}
          </h1>
          <p className="mt-2.5 text-[14px] text-fg-subtle">
            {qs.length - nExercises} questions{nExercises ? ` · ${nExercises} coding exercise${nExercises === 1 ? "" : "s"}` : ""} · {nDone}/{qs.length} done
          </p>
          {askedSource && <p className="mt-1 text-[12.5px] text-fg-subtle">{askedSource}</p>}
          {hasLecture("webbasics", TECH_LECTURES[module.tech.key], true) && (
            <LectureCard
              id={TECH_LECTURES[module.tech.key]}
              minutes={lectureMinutes("webbasics", TECH_LECTURES[module.tech.key])}
              section={String(module.index)}
              sectionLabel={`Module ${module.index}`}
            />
          )}
        </header>

        {/* The idea the module hangs on, before its questions: the same
            pictures and words as the lecture's part for this module. */}
        {module.theory && (
          <section data-reader-heading="The idea" className="wb-theory mb-12 pb-10 border-b border-line" id="theory" style={{ scrollMarginTop: 24 }}>
            <p className="mb-3 text-[12.5px] font-semibold uppercase tracking-wide text-accent-fg">The idea</p>
            <Answer qid={`theory-${module.slug}`} source={module.theory} colorMode={colorMode} />
          </section>
        )}

        {qs.map((q, i) =>
          q.kind ? (
            <ExerciseBlock
              key={q.id}
              q={q}
              last={i === qs.length - 1}
              isDone={!!done[q.id]}
              colorMode={colorMode}
              onToggleDone={onToggleDone}
              savedCode={code[q.id]?.code}
              onSaveCode={onSaveCode}
              note={notes[q.id]?.text || ""}
              onSaveNote={onSaveNote}
            />
          ) : (
          <QuestionBlock
            key={q.id}
            q={q}
            last={i === qs.length - 1}
            isDone={!!done[q.id]}
            colorMode={colorMode}
            onToggleDone={onToggleDone}
            note={notes[q.id]?.text || ""}
            onSaveNote={onSaveNote}
          />
          )
        )}

        {/* The end of the module: a big card onto the next one (across techs
            too), and a quieter link back. */}
        <div className="mt-14 pt-8 border-t border-line">
          {next ? (
            <button
              onClick={() => onGo(next)}
              className="group w-full flex items-center gap-5 rounded-lg px-6 py-5 text-left border border-line bg-accent-subtle hover:border-line hover:opacity-90 transition-colors"
            >
              <div className="flex-1 min-w-0">
                <p className="text-[12px] font-semibold text-accent-fg">
                  Up next{next.tech.key !== module.tech.key ? ` · ${next.tech.label}` : ""}
                </p>
                <p className="mt-1 text-[20px] font-semibold tracking-tight text-fg truncate">{next.title}</p>
                <p className="mt-0.5 text-[13px] text-fg-subtle">{next.questions.length} questions</p>
              </div>
              <span className="shrink-0 w-11 h-11 rounded-full flex items-center justify-center bg-accent text-white group-hover:translate-x-0.5 transition-transform">
                <svg className="w-5 h-5" viewBox="0 0 20 20" fill="none">
                  <path d="M4 10h11m0 0l-4.5-4.5M15 10l-4.5 4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
            </button>
          ) : (
            <p className="text-center text-[15px] font-semibold text-accent-fg">That's the last module of this bank.</p>
          )}
          {prev && (
            <button
              onClick={() => onGo(prev)}
              className="mt-4 text-[13.5px] font-semibold text-fg-subtle hover:text-fg"
            >
              ← Previous: {prev.title}
            </button>
          )}
        </div>
      </article>

      {toolbar && (
        <Floating x={toolbar.x} y={toolbar.y}>
          {COLORS.map((c) => (
            <Swatch key={c.key} color={c} onPick={() => applyHighlight(c.key)} />
          ))}
        </Floating>
      )}
      {markMenu && (
        <Floating x={markMenu.x} y={markMenu.y - 8}>
          {COLORS.map((c) => (
            <Swatch key={c.key} color={c} onPick={() => recolor(c.key)} />
          ))}
          <span className="w-px h-5 bg-surface-hover mx-1" />
          <button
            onMouseDown={(e) => e.preventDefault()}
            onClick={remove}
            className="h-7 px-2 rounded-md text-[12.5px] font-semibold text-danger-fg hover:bg-surface-hover"
          >
            Remove
          </button>
        </Floating>
      )}
    </div>
  );
}

// One question: the question as a heading with its tick, then the answer.
// Memoised on what it shows, so ticking a question never re-renders the other
// answers (which would move the text the highlights are painted on).
const QuestionBlock = memo(function QuestionBlock({ q, last, isDone, colorMode, onToggleDone, note, onSaveNote }) {
  return (
    <section data-reader-heading={`Q${q.number} · ${q.question}`} className={`${last ? "" : "wb-line mb-10 pb-10 border-b border-line "}`} id={`q-${q.id}`} style={{ scrollMarginTop: 24 }}>
      <div className="flex items-start gap-3.5 mb-4">
        <span className="shrink-0 min-w-[2.5rem] h-10 px-2 rounded-lg bg-accent-subtle text-accent-fg text-[16px] font-semibold flex items-center justify-center tabular-nums">
          Q{q.number}
        </span>
        <h2 className="flex-1 min-w-0 pt-1 text-[21px] sm:text-[22px] leading-snug font-semibold tracking-tight text-fg">
          <InlineCode text={q.question} />
        </h2>
        <div className="shrink-0 flex items-center gap-2 mt-1">
          {q.asked > 0 && (
            <span
              title={`Asked in ${q.asked} interview write-up${q.asked === 1 ? "" : "s"}`}
              className="hidden sm:inline text-[11px] px-2 py-0.5 rounded-full bg-warning-subtle text-warning-fg font-semibold border border-line whitespace-nowrap"
            >
              asked {q.asked}×
            </span>
          )}
          <button
            onClick={() => onToggleDone(q.id, !isDone)}
            title={isDone ? "Done — click to mark not done" : "Mark this question done"}
            className={`h-8 pl-2 pr-3 rounded-full flex items-center gap-1.5 text-[12.5px] font-semibold border transition-colors ${
              isDone
                ? "bg-accent border-accent text-white"
                : "border-line-strong text-fg-muted hover:border-accent hover:text-accent-fg "
            }`}
          >
            <DoneCircle done={isDone} className="w-4 h-4" onColor="text-white" />
            {isDone ? "Done" : "Mark done"}
          </button>
        </div>
      </div>
      <Answer qid={q.id} source={q.answer} colorMode={colorMode} />
      <QuestionNote qid={q.id} note={note} colorMode={colorMode} onSave={onSaveNote} />
    </section>
  );
});

// A coding exercise: a tinted card between the questions, E1, E2… Running
// your code to all-green ticks it; the tick can still be undone by hand.
const ExerciseBlock = memo(function ExerciseBlock({ q, last, isDone, colorMode, onToggleDone, savedCode, onSaveCode, note, onSaveNote }) {
  const kind = EXERCISE_KIND[q.kind];
  const onSolved = useCallback((id) => {
    onToggleDone(id, true);
    toast.success("Solved — nice.");
  }, [onToggleDone]);
  return (
    <section data-reader-heading={`E${q.number} · ${q.question}`} className={`${last ? "" : "wb-line mb-10 pb-10 border-b border-line "}`} id={`q-${q.id}`} style={{ scrollMarginTop: 24 }}>
      <div className="rounded-xl border border-line bg-surface-subtle px-4 sm:px-6 py-5">
        <div className="flex items-start gap-3.5 mb-4">
          <span className="shrink-0 min-w-[2.5rem] h-10 px-2 rounded-lg bg-brand-subtle text-brand-fg text-[16px] font-semibold flex items-center justify-center tabular-nums">
            E{q.number}
          </span>
          <div className="flex-1 min-w-0 pt-1">
            <p className={`inline-block mb-1 text-[11px] px-2 py-0.5 rounded-full font-semibold ${kind.cls}`}>
              Code · {kind.label}
            </p>
            <h2 className="text-[21px] sm:text-[22px] leading-snug font-semibold tracking-tight text-fg">
              <InlineCode text={q.question} />
            </h2>
          </div>
          <button
            onClick={() => onToggleDone(q.id, !isDone)}
            title={isDone ? "Solved — click to mark not done" : "Mark this exercise done"}
            className={`shrink-0 mt-1 h-8 pl-2 pr-3 rounded-full flex items-center gap-1.5 text-[12.5px] font-semibold border transition-colors ${
              isDone
                ? "bg-accent border-accent text-white"
                : "border-line-strong text-fg-muted hover:border-accent hover:text-accent-fg "
            }`}
          >
            <DoneCircle done={isDone} className="w-4 h-4" onColor="text-white" />
            {isDone ? "Solved" : "Mark done"}
          </button>
        </div>
        <Suspense fallback={<p className="text-[14px] text-fg-subtle">Loading the editor…</p>}>
          <Exercise q={q} isDone={isDone} onSolved={onSolved} savedCode={savedCode} onSaveCode={onSaveCode} colorMode={colorMode} />
        </Suspense>
      </div>
      <QuestionNote qid={q.id} note={note} colorMode={colorMode} onSave={onSaveNote} />
    </section>
  );
});

// Your own note under an answer: your wording of the answer, a follow-up you
// were asked, a mistake you made. Markdown, saved to your account. Nothing
// shows until you add one but a quiet "Add a note" link.
function QuestionNote({ qid, note, colorMode, onSave }) {
  const [draft, setDraft] = useState(null); // null: not editing
  const areaRef = useRef(null);

  useEffect(() => {
    const el = areaRef.current;
    if (draft == null || !el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(120, el.scrollHeight + 2)}px`;
  }, [draft]);

  const save = () => {
    onSave(qid, draft);
    setDraft(null);
  };

  if (draft != null) {
    return (
      <div className="mt-5 rounded-lg border border-line bg-warning-subtle p-3">
        <p className="mb-2 text-[12px] font-semibold text-warning-fg">Your note</p>
        <textarea
          ref={areaRef}
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) save();
            if (e.key === "Escape") setDraft(null);
          }}
          placeholder="Write in your own words — markdown works (lists, **bold**, `code`, ```code blocks```)."
          className="w-full resize-none rounded-lg border border-line-strong bg-canvas px-3.5 py-3 text-[15px] leading-relaxed font-mono text-fg focus:outline-none focus:ring-2 focus:ring-amber-400/40"
        />
        <div className="mt-2 flex items-center justify-end gap-2">
          <span className="mr-auto text-[12px] text-fg-subtle">Ctrl+Enter to save · Esc to cancel</span>
          <button onClick={() => setDraft(null)} className="h-8 px-3 rounded-lg text-[13px] font-semibold text-fg-muted hover:bg-surface-hover">
            Cancel
          </button>
          <button onClick={save} className="h-8 px-3.5 rounded-lg text-[13px] font-semibold text-white bg-warning-fg hover:bg-surface-hover">
            Save note
          </button>
        </div>
      </div>
    );
  }

  if (!note) {
    return (
      <button
        onClick={() => setDraft("")}
        className="mt-4 inline-flex items-center gap-1.5 text-[13px] font-semibold text-fg-subtle hover:text-fg"
      >
        <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none">
          <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
        Add a note
      </button>
    );
  }

  return (
    <div className="mt-5 rounded-lg border border-line bg-warning-subtle px-4 pt-3 pb-2">
      <div className="flex items-center justify-between">
        <p className="text-[12px] font-semibold text-warning-fg">Your note</p>
        <div className="flex items-center gap-1">
          <button onClick={() => setDraft(note)} className="h-7 px-2.5 rounded-md text-[12.5px] font-semibold text-fg-muted hover:bg-surface-subtle">
            Edit
          </button>
          <button
            onClick={() => window.confirm("Delete this note?") && onSave(qid, "")}
            className="h-7 px-2.5 rounded-md text-[12.5px] font-semibold text-danger-fg hover:bg-surface-hover"
          >
            Delete
          </button>
        </div>
      </div>
      <div className="note-md" data-color-mode={colorMode} style={{ "--note-fs": "15.5px" }}>
        <MarkdownPreview source={note} style={{ background: "transparent" }} wrapperElement={{ "data-color-mode": colorMode }} />
      </div>
    </div>
  );
}

const Answer = memo(function Answer({ qid, source, colorMode }) {
  return (
    <div data-answer={qid} className="note-md note-reader" data-color-mode={colorMode} style={{ "--note-fs": "17px" }}>
      <MarkdownPreview source={source} style={{ background: "transparent" }} wrapperElement={{ "data-color-mode": colorMode }} />
    </div>
  );
});

// ── Top strip: how far down this module you've read ───────────────────────────

function ReadingProgress({ articleRef, nDone, total, title, immersive, onToggleImmersive }) {
  const [pct, setPct] = useState(0);
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const el = articleRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const span = rect.height - window.innerHeight;
      setPct(span <= 0 ? 100 : Math.min(100, Math.max(0, (-rect.top / span) * 100)));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [articleRef]);

  // On small screens it stacks under the sticky module picker; in full screen
  // it's the only bar, so it carries the title.
  return (
    <ProgressStrip pct={pct} label={immersive ? title : null} className={immersive ? "top-0" : "top-[57px] lg:top-0"}>
      <span className="shrink-0 text-[12px] font-semibold tabular-nums text-fg-subtle">
        {nDone}/{total} done
      </span>
      <FullScreenButton immersive={immersive} onClick={onToggleImmersive} />
    </ProgressStrip>
  );
}

// ── Small pieces ──────────────────────────────────────────────────────────────

// A question title with its `code` spans shown as code.
function InlineCode({ text }) {
  return text.split(/(`[^`]+`)/g).map((part, i) =>
    part.startsWith("`") && part.endsWith("`") && part.length > 2 ? (
      <code
        key={i}
        className="px-1.5 py-0.5 rounded-md text-[0.85em] font-mono font-semibold bg-brand-subtle text-brand-fg"
      >
        {part.slice(1, -1)}
      </code>
    ) : (
      part
    )
  );
}

function Floating({ x, y, children }) {
  return (
    <div
      className="fixed z-50 -translate-x-1/2 -translate-y-full flex items-center gap-1 p-1.5 rounded-lg bg-canvas border border-line"
      style={{ left: Math.max(90, Math.min(x, window.innerWidth - 90)), top: Math.max(56, y - 8) }}
      onMouseDown={(e) => e.preventDefault()}
    >
      {children}
    </div>
  );
}

function Swatch({ color, onPick }) {
  return (
    <button
      title={`Highlight ${color.label.toLowerCase()}`}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onPick}
      className="w-7 h-7 rounded-md flex items-center justify-center hover:bg-surface-hover"
    >
      <span className="w-4 h-4 rounded-full border border-black/10" style={{ background: color.swatch }} />
    </button>
  );
}

function DoneCircle({ done, className = "w-4 h-4", onColor = "text-accent-fg" }) {
  return done ? (
    <svg className={`${className} ${onColor} shrink-0`} viewBox="0 0 20 20" fill="none">
      <circle cx="10" cy="10" r="9" fill="currentColor" className={onColor === "text-white" ? "opacity-25" : ""} />
      <path d="M6 10.2l2.6 2.6L14 7.4" stroke={onColor === "text-white" ? "currentColor" : "white"} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ) : (
    <svg className={`${className} text-line-strong  shrink-0`} viewBox="0 0 20 20" fill="none">
      <circle cx="10" cy="10" r="8.5" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}
