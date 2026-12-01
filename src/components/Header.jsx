import React, { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { getAuth, onAuthStateChanged, signOut } from "firebase/auth";
import { FiChevronDown, FiChevronsLeft, FiChevronsRight, FiMoon, FiSidebar, FiSun } from "react-icons/fi";
import { toast } from "react-toastify";
import { requestSignIn } from "../Data/authGate";
import Brand, { SITE_NAME } from "./Brand";
import { useMobileLayout } from "./MobileNavigation";
import LibraryMenu from "./LibraryMenu";
import PanelAccount from "./PanelAccount";
import { currentLibraryPage, libraryPagesFor } from "./libraryPages";
import "../styles/library.css";

export default function Header() {
  const [user, setUser] = useState(undefined);
  const navigate = useNavigate();
  useEffect(() => onAuthStateChanged(getAuth(), setUser), []);
  const logout = async () => {
    try {
      await signOut(getAuth());
      navigate("/core-stack");
    } catch {
      toast.error("Error logging out");
    }
  };
  return <LibraryNavigation user={user} onLogout={logout} />;
}

export function LibraryNavigation({ user, onLogout }) {
  const location = useLocation();
  const mobile = useMobileLayout();
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(() => {
    try { return localStorage.getItem("navigationPanelExpanded") === "true"; } catch { return false; }
  });
  const items = useMemo(() => libraryPagesFor(user), [user]);
  const current = currentLibraryPage(items, location);
  const CurrentIcon = current?.icon || FiSidebar;
  const [darkMode, setDarkMode] = useState(() => {
    try {
      return (sessionStorage.getItem("darkMode") ?? localStorage.getItem("darkMode")) === "true";
    } catch { return false; }
  });
  useEffect(() => {
    try {
      sessionStorage.setItem("darkMode", JSON.stringify(darkMode));
      localStorage.setItem("darkMode", JSON.stringify(darkMode));
    } catch {}
    document.documentElement.classList.toggle("dark", darkMode);
  }, [darkMode]);
  useEffect(() => setOpen(false), [location.key, mobile]);
  if (["/sign-in", "/sign-up", "/forgot-password"].includes(location.pathname)) return null;

  const onNavigate = (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.button !== 0) return;
    setOpen(false);
    window.scrollTo({ top: 0, behavior: "instant" });
  };
  const logout = () => { setOpen(false); onLogout(); };
  const togglePanel = () => {
    setExpanded(!expanded);
    try { localStorage.setItem("navigationPanelExpanded", String(!expanded)); } catch {}
  };
  const themeLabel = darkMode ? "Switch to light mode" : "Switch to dark mode";
  const theme = <button type="button" className="library-theme" data-tour="theme" aria-label={themeLabel} title={themeLabel}
    onClick={() => setDarkMode(value => !value)}>{darkMode ? <FiSun aria-hidden="true" /> : <FiMoon aria-hidden="true" />}</button>;
  const brand = <Link to="/core-stack" className="library-brand" aria-label={SITE_NAME + " home"} onClick={onNavigate}><Brand /></Link>;

  if (!mobile) {
    const toggleLabel = expanded ? "Collapse panel" : "Expand panel";
    return (
      <header className="site-header library-header desktop-navigation" data-expanded={expanded}>
        <aside className="library-rail" aria-label="Navigation panel">
          {brand}
          <button type="button" className="panel-action panel-toggle" aria-label={toggleLabel} title={toggleLabel}
            aria-expanded={expanded} aria-controls="panel-pages" onClick={togglePanel}>
            {expanded ? <FiChevronsLeft aria-hidden="true" /> : <FiChevronsRight aria-hidden="true" />}
            <span className="panel-caption">{toggleLabel}</span>
          </button>
          <nav id="panel-pages" className="panel-pages" aria-label="Page shortcuts">
            {items.map(({ path, label, icon: PageIcon, allowed }, index) => (
              <Link key={path} to={path} title={label} aria-label={label}
                className={`panel-action${allowed && !items[index - 1]?.allowed ? " library-group-start" : ""}`}
                aria-current={current?.path === path ? "page" : undefined} onClick={onNavigate}>
                <PageIcon aria-hidden="true" /><span className="panel-caption">{label}</span>
              </Link>
            ))}
          </nav>
          <PanelAccount key={location.key + (user?.email || "")} user={user} onLogout={logout} />
        </aside>
        {theme}
      </header>
    );
  }
  return (
    <header className="site-header library-header">
      <nav className="library-toolbar" aria-label="Site navigation">
        {brand}
        <button type="button" className="library-toggle" aria-label="Library" aria-describedby={current ? "library-current" : undefined}
          aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(value => !value)}>
          <CurrentIcon aria-hidden="true" />
          <span className="library-toggle-label"><span>Library</span>{current && <strong id="library-current">{current.label}</strong>}</span>
          <FiChevronDown aria-hidden="true" />
        </button>
        <div className="library-account">
          {user === null && <button type="button" className="bg-primary text-on-primary" onClick={() => requestSignIn()}>Sign in</button>}
          {theme}
        </div>
      </nav>
      {open && <LibraryMenu key={user?.email || "guest"} items={items} current={current} user={user} onClose={() => setOpen(false)}
        onNavigate={onNavigate} onLogout={logout} />}
    </header>
  );
}
