import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { FiChevronDown, FiFileText, FiLogOut, FiSearch, FiX } from "react-icons/fi";

function LibraryEntry({ page, query, expanded, onExpand, active, onNavigate }) {
  const location = useLocation();
  const [topics, setTopics] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const browse = Boolean(expanded || query);
  useEffect(() => {
    if (!browse || !page.topics || topics) return;
    let live = true;
    setFailed(false);
    page.topics().then(rows => { if (live) setTopics(rows); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [page, browse, topics, attempt]);

  const pageMatches = page.label.toLowerCase().includes(query);
  const shown = (topics || []).filter(t => pageMatches || [t.label, t.group, t.id].some(s => s?.toLowerCase().includes(query)));
  if (!pageMatches && !shown.length && (!page.topics || topics)) return null;
  const PageIcon = page.icon;
  return (
    <div className="library-entry">
      <div className="library-row">
        <Link to={page.path} onClick={onNavigate} className="library-page-link" aria-current={active ? "page" : undefined}>
          <PageIcon aria-hidden="true" /><span>{page.label}</span>
        </Link>
        {page.topics && !query && <button type="button" className="library-expand" aria-label={`${expanded ? "Hide" : "Browse"} ${page.label} topics`}
          aria-expanded={expanded} onClick={onExpand}><FiChevronDown aria-hidden="true" /></button>}
      </div>
      {browse && page.topics && <div className="library-topics">
        {failed && <button type="button" onClick={() => setAttempt(n => n + 1)}>Retry loading topics</button>}
        {!failed && !topics && <p role="status">Loading topics…</p>}
        {shown.map((topic, i) => (
          <React.Fragment key={topic.path}>
            {topic.group && topic.group !== shown[i - 1]?.group && <p className="library-topic-group">{topic.group}</p>}
            <Link to={topic.path} onClick={onNavigate} aria-current={topic.path === location.pathname + location.search ? "page" : undefined}>
              <FiFileText aria-hidden="true" /><span>{topic.label}</span>
            </Link>
          </React.Fragment>
        ))}
      </div>}
    </div>
  );
}

export default function LibraryMenu({ items, current, mobile, onClose, onNavigate, onLogout }) {
  const dialog = useRef(null);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(null);
  useLayoutEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog className="library-dialog" ref={dialog} aria-label="Library" onCancel={e => { e.preventDefault(); onClose(); }}
      onKeyDown={e => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); } }}
      onClick={e => {
        if (e.target !== dialog.current) return;
        const { top, bottom, left, right } = dialog.current.getBoundingClientRect();
        if (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom) onClose();
      }}>
      <div className="library-dialog-head"><h2>Library</h2><button type="button" className="library-close" aria-label="Close Library" autoFocus={mobile} onClick={onClose}><FiX /></button></div>
      <label className="library-search"><FiSearch aria-hidden="true" />
        <input type="search" autoFocus={!mobile} placeholder="Find a page or topic" aria-label="Find a page or topic" value={query} onChange={e => setQuery(e.target.value)} />
      </label>
      <nav className="library-results" aria-label="Library pages and topics">
        {items.map(page => <LibraryEntry key={page.path} page={page} query={query.trim().toLowerCase()}
          active={page === current} expanded={expanded === page.path} onNavigate={onNavigate}
          onExpand={() => setExpanded(expanded === page.path ? null : page.path)} />)}
        <p className="library-no-matches" role="status">No matching pages or topics.</p>
      </nav>
      {onLogout && <button className="library-logout" onClick={onLogout}><FiLogOut /> Log out</button>}
    </dialog>
  );
}
