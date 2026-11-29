import React, { useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { FiCheck, FiChevronDown, FiList, FiSearch, FiX } from "react-icons/fi";

const narrow = window.matchMedia("(max-width: 1023px)");
const subscribe = (notify) => {
  narrow.addEventListener("change", notify);
  return () => narrow.removeEventListener("change", notify);
};
export const useMobileLayout = () => useSyncExternalStore(subscribe, () => narrow.matches);

export function MobileDisclosure({ label, children }) {
  const mobile = useMobileLayout();
  if (!mobile) return children;
  return (
    <details className="mobile-disclosure">
      <summary>{label}<FiChevronDown aria-hidden="true" /></summary>
      {children}
    </details>
  );
}

// A native modal keeps the background out of the tab order and restores focus
// to the opener. The list scrolls independently, including with a keyboard up.
export function MobileSheet({ title, context, onClose, children }) {
  const ref = useRef(null);
  const heading = useId();
  useLayoutEffect(() => {
    const sheet = ref.current;
    sheet.showModal();
    return () => sheet.close();
  }, []);
  return (
    <dialog ref={ref} className="mobile-sheet" aria-labelledby={heading}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => {
        if (e.target !== ref.current) return;
        const box = ref.current.getBoundingClientRect();
        if (e.clientY < box.top || e.clientX < box.left || e.clientX > box.right) onClose();
      }}>
      <div className="mobile-sheet-head">
        <div className="min-w-0">
          {context && <p className="mobile-kicker">{context}</p>}
          <h2 id={heading}>{title}</h2>
        </div>
        <button type="button" className="mobile-close" aria-label={`Close ${title}`} onClick={onClose} autoFocus><FiX /></button>
      </div>
      {children}
    </dialog>
  );
}

export function MobileSearch({ value, onChange, label }) {
  return (
    <label className="mobile-search">
      <FiSearch aria-hidden="true" />
      <input type="search" aria-label={label} placeholder={label} value={value}
        onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

// Snapshot the rendered outline when opened. This includes user-written notes,
// asynchronously loaded questions and exercises, in their actual reading order.
function PageOutline({ scope, context, label, onJump, onClose }) {
  const [query, setQuery] = useState("");
  const [entries] = useState(() => Array.from(scope.current?.querySelectorAll("[data-reader-heading]") || [])
    .filter((el) => el.getClientRects().length)
    .map((el, index) => ({ el, index, title: el.dataset.readerHeading || el.textContent.trim(), level: Number(el.dataset.level || 1) })));
  const [current] = useState(() => {
    const boundary = document.querySelector(".site-header")?.getBoundingClientRect().height || 0;
    return entries.filter(({ el }) => el.getBoundingClientRect().top <= boundary + 80).at(-1) || entries[0];
  });
  const list = useRef(null);
  useLayoutEffect(() => {
    const active = list.current?.querySelector('[aria-current="location"]');
    if (active) list.current.scrollTop = Math.max(0, active.offsetTop - list.current.clientHeight / 3);
  }, []);
  const visible = entries.filter(({ title }) => title.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <MobileSheet title={label} context={context} onClose={onClose}>
      {entries.length > 6 && <MobileSearch label={label.startsWith("Find ") ? label : "Find a section"} value={query} onChange={setQuery} />}
      <nav className="mobile-sheet-list" aria-label="Document outline" ref={list}>
        {visible.map((entry) => (
          <button key={entry.index} type="button" className="mobile-list-row"
            style={{ paddingInlineStart: `${12 + Math.min(2, Math.max(0, entry.level - 1)) * 10}px` }}
            aria-current={entry === current ? "location" : undefined}
            onClick={() => {
              onClose();
              onJump?.(entry.el);
              requestAnimationFrame(() => {
                if (!entry.el.hasAttribute("tabindex") && entry.el.tabIndex < 0) entry.el.tabIndex = -1;
                entry.el.focus({ preventScroll: true });
                entry.el.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
              });
            }}>
            <span>{entry.title}</span>
            {entry === current && <FiCheck aria-hidden="true" />}
          </button>
        ))}
        {!visible.length && <p className="mobile-empty">No matching sections.</p>}
      </nav>
    </MobileSheet>
  );
}

export function MobileReadingBar({ scope, title, children, outline = true, outlineLabel = "On this page", onJump }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <nav className="mobile-reading-bar" aria-label="Reading navigation">
        {children}
        {outline && <button type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
          <FiList aria-hidden="true" /> {outlineLabel}
        </button>}
      </nav>
      {open && <PageOutline scope={scope} context={title} label={outlineLabel} onJump={onJump} onClose={() => setOpen(false)} />}
    </>
  );
}
