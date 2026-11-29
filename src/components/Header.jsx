import { getAuth, onAuthStateChanged, signOut } from "firebase/auth";
import React, { useEffect, useState } from "react";
import { useNavigate, useLocation } from "react-router";
import { toast } from "react-toastify";
import { isOwner, canSeeAiStack } from "./OwnerRoute";
import { requestSignIn } from "../Data/authGate";
import Brand, { SITE_NAME } from "./Brand";
import { FiBookOpen, FiBriefcase, FiCalendar, FiCheck, FiChevronDown, FiCode, FiCpu, FiFolder, FiGrid, FiLayers, FiTerminal, FiAward } from "react-icons/fi";
import { MobileSheet, useMobileLayout } from "./MobileNavigation";
import { WEB_BASICS_PATHS, PYTHON_BASICS_PATHS } from "../Data/WebBasics";

const NAV_ITEMS = [
  { path: "/core-stack", label: "Core Stack" },
  { path: "/dsa-prep", label: "DSA" },
  // Owner-only (see OWNER_NAV_ITEMS), but it sits beside DSA, its sibling.
  { path: "/hld-prep", label: "HLD", ownerOnly: true },
  { path: "/planning", label: "Planning" },
  { path: "/job-tracker", label: "Jobs" },
  { path: "/contests", label: "Contests" },
];

// Owner-only pages: rendered in the nav ONLY for the owner account, so other
// users never see any hint these pages exist.
const OWNER_NAV_ITEMS = [
  { path: "/ai-stack", label: "AI Stack" },
  // One entry per group of question banks; the page switches between them.
  { path: "/javascript", label: "JS · React · Node", also: WEB_BASICS_PATHS },
  { path: "/python", label: "Python · FastAPI", also: PYTHON_BASICS_PATHS },
  { path: "/projects", label: "Projects" },
];

const ICON = "w-4 h-4";
const PAGE_ICONS = {
  "/core-stack": FiBookOpen, "/dsa-prep": FiLayers, "/hld-prep": FiGrid,
  "/planning": FiCalendar, "/job-tracker": FiBriefcase, "/contests": FiAward,
  "/ai-stack": FiCpu, "/javascript": FiCode, "/python": FiTerminal, "/projects": FiFolder,
};
const SunIcon = () => (
  <svg className={ICON} viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <circle cx="8" cy="8" r="3" stroke="currentColor" strokeWidth="1.5" />
    <path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1.06 1.06M11.54 11.54l1.06 1.06M3.4 12.6l1.06-1.06M11.54 4.46l1.06-1.06" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);
const MoonIcon = () => (
  <svg className={ICON} viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M13.5 9.5A5.5 5.5 0 0 1 6.5 2.5a5.5 5.5 0 1 0 7 7z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
  </svg>
);
const LogoutIcon = () => (
  <svg className={ICON} viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M6 2.5H3.5v11H6M10.5 5l3 3-3 3M13.5 8H6.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

// A ghost square icon button: the theme toggle and the menu button.
const ICON_BUTTON =
  "w-8 h-8 rounded-md flex items-center justify-center text-fg-muted hover:text-fg hover:bg-surface-hover transition-colors";

export default function Header() {
  const [user, setUser] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const mobile = useMobileLayout();
  // Theme is per tab: each tab remembers its own choice (sessionStorage, which
  // survives a refresh of that tab only). A new tab starts from the most
  // recent choice made in any tab (localStorage).
  const [darkMode, setDarkMode] = useState(() => {
    try {
      const own = sessionStorage.getItem("darkMode");
      const saved = own ?? localStorage.getItem("darkMode");
      // Light until someone picks a theme.
      return saved === null ? false : JSON.parse(saved) === true;
    } catch (_) {
      return false;
    }
  });

  const auth = getAuth();
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    try {
      sessionStorage.setItem("darkMode", JSON.stringify(darkMode));
      localStorage.setItem("darkMode", JSON.stringify(darkMode));
    } catch (_) {}
    if (darkMode) {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
  }, [darkMode]);

  // authChecked keeps the Sign in button from flashing for a signed-in user
  // while Firebase restores the session.
  const [authChecked, setAuthChecked] = useState(false);
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setUser(user);
      setAuthChecked(true);
    });
    return unsubscribe;
  }, [auth]);

  useEffect(() => setMenuOpen(false), [location.pathname, mobile]);
  // A stack's topic pages live under /notes/<stack>/…, so its nav item stays
  // lit while you read.
  const NOTES_OF = { "/core-stack": "/notes/corestack/", "/ai-stack": "/notes/aistack/", "/projects": "/notes/projects/" };
  const isActive = (path, also) =>
    location.pathname === path ||
    (also && also.some((p) => location.pathname === p || location.pathname.startsWith(`${p}/`))) ||
    (NOTES_OF[path] && location.pathname.startsWith(NOTES_OF[path]));

  const handleLogout = () => {
    if (user) {
      signOut(auth)
        .then(() => {
          // Pages stay readable signed out; owner-only pages send you home.
          navigate("/core-stack");
        })
        .catch((error) => {
          console.error("Logout error:", error);
          toast.error("Error logging out");
        });
    }
  };

  const handlePageSelect = (path) => {
    navigate(path);
    setMenuOpen(false);
  };

  const navItemClass = (active) =>
    `relative flex items-center whitespace-nowrap text-[13px] xl:text-[14px] font-medium transition-colors
     h-14 px-2 xl:px-3
     ${
       active
         ? "text-fg after:absolute after:inset-x-2 xl:after:inset-x-3 after:bottom-0 after:h-0.5 after:bg-accent"
         : "text-fg-muted hover:text-fg"
     }`;

  // The auth screens are full-bleed and immersive — no app chrome there.
  if (["/sign-in", "/sign-up", "/forgot-password"].includes(location.pathname)) {
    return null;
  }

  // Owner-only items for the owner; a guest the owner let into the AI Stack sees just that one.
  const items = [
    ...NAV_ITEMS.filter((i) => !i.ownerOnly || isOwner(user)),
    ...(isOwner(user) ? OWNER_NAV_ITEMS : canSeeAiStack(user) ? OWNER_NAV_ITEMS.filter((i) => i.path === "/ai-stack") : []),
  ];

  return (
    <header className="site-header">
      {/* A flat bar on the page colour with one hairline under it. */}
      <nav className="sticky top-0 z-50 bg-canvas border-b border-line px-4 lg:px-5">
        {/* Full width, like the pages under it: the logo sits flush left over
            the topic list, the page links sit in the centre, account controls
            go far right. The two outer columns are equal, so the middle one is
            centred on the page whatever the logo and controls measure. */}
        <div className="h-14 flex items-center gap-x-4 xl:gap-x-8 lg:grid lg:grid-cols-[1fr_auto_1fr]">
          {mobile ? <button type="button" className="mobile-pages-trigger" onClick={() => setMenuOpen(true)}
            aria-label="Switch pages" aria-haspopup="dialog" aria-expanded={menuOpen}>
            <span className="mobile-brand-mark"><Brand /></span>
            <span className="min-w-0 text-left">
              <span className="mobile-kicker">Pages</span>
              <span className="mobile-current-page">{items.find((item) => isActive(item.path, item.also))?.label || SITE_NAME}<FiChevronDown /></span>
            </span>
          </button> : <button
            onClick={() => handlePageSelect("/core-stack")}
            className="flex items-center shrink-0 rounded-md lg:justify-self-start"
            aria-label={`${SITE_NAME} home`}
          >
            <Brand />
          </button>}

          {/* Right side controls */}
          <div className="flex items-center gap-1.5 ml-auto lg:ml-0 lg:order-2 lg:justify-self-end">
            {user ? (
              <>
                <span className={`hidden ${isOwner(user) ? "2xl:block" : "xl:block"} max-w-[180px] truncate px-1 text-[12px] text-fg-subtle`}>
                  {user.email}
                </span>
                {/* On wide screens log out lives with the account, not among the pages */}
                <button
                  onClick={handleLogout}
                  title="Log out"
                  aria-label="Log out"
                  className="hidden lg:flex items-center gap-2 h-8 px-2.5 rounded-md text-[13px] font-medium whitespace-nowrap text-fg-muted hover:text-fg hover:bg-surface-hover transition-colors"
                >
                  <LogoutIcon />
                  {/* Icon only until there's room: the owner's menu is long. */}
                  <span className="hidden xl:inline">Log out</span>
                </button>
              </>
            ) : (
              authChecked && (
                <button
                  onClick={() => requestSignIn()}
                  className="h-8 px-3 rounded-md text-[13px] font-medium bg-primary text-on-primary hover:bg-primary-hover transition-colors"
                >
                  Sign in
                </button>
              )
            )}

            <button
              className={ICON_BUTTON}
              data-tour="theme"
              title={darkMode ? "Switch to light mode" : "Switch to dark mode"}
              aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
              onClick={() => setDarkMode(!darkMode)}
            >
              {darkMode ? <SunIcon /> : <MoonIcon />}
            </button>

          </div>

          {!mobile && (
            <div className="relative flex order-1 justify-self-center">
              <ul className="flex items-center xl:gap-1">
                {items.map((item) => (
                  <li key={item.path}>
                    <button onClick={() => handlePageSelect(item.path)} aria-current={isActive(item.path, item.also) ? "page" : undefined} className={navItemClass(isActive(item.path, item.also))}>
                      {item.label}
                    </button>
                  </li>
                ))}

              </ul>
            </div>
          )}
        </div>
      </nav>
      {mobile && menuOpen && (
        <MobileSheet title="Pages" context={SITE_NAME} onClose={() => setMenuOpen(false)}>
          <nav className="mobile-sheet-list" aria-label="Site pages">
            {items.map((item) => {
              const PageIcon = PAGE_ICONS[item.path];
              const active = isActive(item.path, item.also);
              return <button key={item.path} className="mobile-list-row" aria-current={active ? "page" : undefined}
                onClick={() => { handlePageSelect(item.path); window.scrollTo({ top: 0 }); }}>
                <span className="mobile-page-icon"><PageIcon aria-hidden="true" /></span>
                <span>{item.label}</span>{active && <FiCheck aria-hidden="true" />}
              </button>;
            })}
            {user && <button className="mobile-list-row mobile-logout" onClick={() => { setMenuOpen(false); handleLogout(); }}>
              <LogoutIcon /> Log out
            </button>}
          </nav>
        </MobileSheet>
      )}
    </header>
  );
}
