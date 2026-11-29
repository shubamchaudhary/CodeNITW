import React, { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { getAuth, onAuthStateChanged, signOut } from "firebase/auth";
import { FiChevronDown, FiLogOut, FiMoon, FiSidebar, FiSun } from "react-icons/fi";
import { toast } from "react-toastify";
import { requestSignIn } from "../Data/authGate";
import Brand, { SITE_NAME } from "./Brand";
import { useMobileLayout } from "./MobileNavigation";
import LibraryMenu from "./LibraryMenu";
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
  return (
    <header className="site-header library-header">
      <nav className="library-toolbar" aria-label="Site navigation">
        <Link to="/core-stack" className="library-brand" aria-label={SITE_NAME + " home"} onClick={onNavigate}><Brand /></Link>
        <button type="button" className="library-toggle" aria-label="Library" aria-describedby={mobile && current ? "library-current" : undefined}
          aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(value => !value)}>
          {mobile ? <CurrentIcon aria-hidden="true" /> : <FiSidebar aria-hidden="true" />}
          <span className="library-toggle-label"><span>Library</span>{mobile && current && <strong id="library-current">{current.label}</strong>}</span>
          <FiChevronDown aria-hidden="true" />
        </button>
        {!mobile && current && <span className="library-location">{current.label}</span>}
        <div className="library-account">
          {user && !mobile && <>
            <span className="library-email">{user.email}</span>
            <button type="button" onClick={logout} aria-label="Log out" title="Log out"><FiLogOut /></button>
          </>}
          {user === null && <button type="button" className="bg-primary text-on-primary" onClick={() => requestSignIn()}>Sign in</button>}
          <button type="button" data-tour="theme" aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
            onClick={() => setDarkMode(value => !value)}>{darkMode ? <FiSun /> : <FiMoon />}</button>
        </div>
      </nav>
      {!mobile && <nav className="library-rail" aria-label="Page shortcuts">
        {items.map(({ path, label, icon: PageIcon, allowed }, index) => (
          <Link key={path} to={path} title={label} aria-label={label}
            className={allowed && !items[index - 1]?.allowed ? "library-group-start" : undefined}
            aria-current={current?.path === path ? "page" : undefined} onClick={onNavigate}>
            <PageIcon aria-hidden="true" />
          </Link>
        ))}
      </nav>}
      {open && <LibraryMenu items={items} current={current} mobile={mobile} onClose={() => setOpen(false)}
        onNavigate={onNavigate} onLogout={mobile && user ? logout : undefined} />}
    </header>
  );
}
