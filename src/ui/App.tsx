// The page frame: top bar, sidebar, and the page for the current address.
import { type FormEvent, type MouseEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AddPage } from "./AddPage.js";
import { api } from "./api.js";
import { EntriesPage } from "./EntriesPage.js";
import { EntryPage } from "./EntryPage.js";
import { HomePage } from "./HomePage.js";
import { Icon, type IconName } from "./Icon.js";
import { useLiveStatus } from "./live.js";
import { type Nav, NavContext, Empty, ErrorBox } from "./parts.js";
import { ReviewPage } from "./ReviewPage.js";
import { type Location, type Route, type ScopeSel, formatPath, navKey, parseLocation } from "./route.js";
import { SearchPage } from "./SearchPage.js";
import { StalePage } from "./StalePage.js";
import { type ThemeChoice, applyTheme, loadTheme, nextTheme, themeLabel } from "./theme.js";
import { useResource } from "./useResource.js";

const SIDEBAR_KEY = "dejafix.sidebar-collapsed";
const isPhone = () => matchMedia("(max-width: 900px)").matches;

const readLocation = (): Location => parseLocation(window.location.pathname, window.location.search);

const SCOPES: { key: ScopeSel; label: string }[] = [
  { key: "project", label: "Project" },
  { key: "global", label: "Global" },
  { key: "all", label: "Both" },
];

const TITLES: Record<string, string> = { home: "Home", review: "Review queue", search: "Search", entries: "All fixes", add: "Add a fix", stale: "Stale", entry: "Fix" };

export function App() {
  const [loc, setLoc] = useState<Location>(readLocation);
  const [menuOpen, setMenuOpen] = useState(false);
  // On a wide window the sidebar can be folded away (remembered); on a narrow one it is a drawer instead.
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try { return localStorage.getItem(SIDEBAR_KEY) === "1"; } catch { return false; }
  });
  const toggleSidebar = useCallback(() => {
    if (isPhone()) { setMenuOpen((o) => !o); return; }
    setCollapsed((c) => {
      try { if (c) localStorage.removeItem(SIDEBAR_KEY); else localStorage.setItem(SIDEBAR_KEY, "1"); } catch { /* not remembered */ }
      return !c;
    });
  }, []);
  const [theme, setTheme] = useState<ThemeChoice>(loadTheme);
  const live = useLiveStatus();
  const main = useRef<HTMLElement>(null);

  const info = useResource(() => api.info(), "info");
  const summary = useResource(() => api.summary(loc.scope), loc.scope);

  // "[" folds the sidebar (not while typing); Escape closes the drawer.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setMenuOpen(false); return; }
      if (e.key !== "[" || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      toggleSidebar();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleSidebar]);

  useEffect(() => {
    const onPop = () => setLoc(readLocation());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // keep "follow the system" in step when the computer switches between light and dark
  useEffect(() => {
    if (theme !== "system") return;
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const f = () => applyTheme("system");
    mq.addEventListener("change", f);
    return () => mq.removeEventListener("change", f);
  }, [theme]);

  const go = useCallback((route: Route, opts?: { replace?: boolean }) => {
    const path = formatPath(route, loc.scope);
    if (opts?.replace) history.replaceState(null, "", path);
    else if (path !== window.location.pathname + window.location.search) history.pushState(null, "", path);
    setLoc({ route, scope: loc.scope });
    setMenuOpen(false);
    main.current?.scrollTo?.(0, 0);
  }, [loc.scope]);

  const setScope = useCallback((scope: ScopeSel) => {
    history.replaceState(null, "", formatPath(loc.route, scope));
    setLoc({ route: loc.route, scope });
  }, [loc.route]);

  useEffect(() => {
    document.title = `${TITLES[loc.route.name] ?? "Not found"} · dejafix`;
  }, [loc.route.name]);

  const nav: Nav = useMemo(
    () => ({ scope: loc.scope, go, setScope, info: info.data, summary: summary.data, refresh: summary.reload }),
    [loc.scope, go, setScope, info.data, summary.data, summary.reload],
  );
  const counts = summary.data?.counts;
  const roots = info.data?.roots;

  const [query, setQuery] = useState("");
  const onSearch = (e: FormEvent) => {
    e.preventDefault();
    if (query.trim()) go({ name: "search", text: query.trim() });
  };

  const items: { route: Route; label: string; icon: IconName; count?: number; hot?: boolean }[] = [
    { route: { name: "home" }, label: "Home", icon: "home" },
    { route: { name: "review" }, label: "Review queue", icon: "inbox", ...(counts ? { count: counts.proposed, hot: counts.proposed > 0 } : {}) },
    { route: { name: "search", text: "" }, label: "Search", icon: "search" },
    { route: { name: "entries" }, label: "All fixes", icon: "list", ...(counts ? { count: counts.approved + counts.proposed + counts.retired } : {}) },
    { route: { name: "add", symptom: "" }, label: "Add a fix", icon: "plus" },
    { route: { name: "stale" }, label: "Stale", icon: "clock", ...(counts ? { count: counts.stale } : {}) },
  ];
  const here = navKey(loc.route);
  const link = (route: Route) => (e: MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    go(route);
  };

  const r = loc.route;
  let page;
  switch (r.name) {
    case "home": page = <HomePage />; break;
    case "review": page = <ReviewPage />; break;
    case "search": page = <SearchPage key={r.text} text={r.text} />; break;
    case "entries": page = <EntriesPage />; break;
    case "add": page = <AddPage key={r.symptom} symptom={r.symptom} />; break;
    case "stale": page = <StalePage />; break;
    case "entry": page = <EntryPage key={`${r.scope}:${r.id}`} scope={r.scope} id={r.id} />; break;
    default:
      page = (
        <div className="page">
          <Empty title="That page does not exist" action={<button type="button" className="btn" onClick={() => go({ name: "home" })}>Go home</button>} />
        </div>
      );
  }

  return (
    <NavContext.Provider value={nav}>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="topbar">
        <button type="button" className="iconbtn menu-btn-phone" aria-label="Open the menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)}>
          <Icon name={menuOpen ? "close" : "menu"} size={18} />
        </button>
        <button type="button" className="iconbtn side-toggle" aria-label={collapsed ? "Show the sidebar" : "Hide the sidebar"} aria-expanded={!collapsed}
          title={`${collapsed ? "Show" : "Hide"} the sidebar (shortcut: [ )`} onClick={toggleSidebar}>
          <Icon name="menu" size={18} />
        </button>
        <a className="brand" href={formatPath({ name: "home" }, loc.scope)} onClick={link({ name: "home" })}>
          <img className="mark" src="/favicon.svg" alt="" width={26} height={26} />
          <span className="word">dejafix</span>
        </a>

        <div className="choice scope-switch" role="radiogroup" aria-label="Which runbook">
          {SCOPES.map((s) => {
            const missing = s.key !== "all" && roots !== undefined && !roots[s.key].exists;
            return (
              <button
                key={s.key}
                type="button"
                role="radio"
                aria-checked={loc.scope === s.key}
                disabled={missing}
                title={missing ? (s.key === "project" ? "There is no runbook in this project yet. Run `dejafix init` to create one." : "There is no global runbook yet. Run `dejafix init --global` to create one.") : s.key === "all" ? "Project and global fixes together" : `Only the ${s.label.toLowerCase()} runbook`}
                onClick={() => setScope(s.key)}
              >
                {s.label}
              </button>
            );
          })}
        </div>

        <span className="sp" />
        <form className="search" role="search" onSubmit={onSearch}>
          <label className="visually-hidden" htmlFor="top-search">Search for an error</label>
          <input id="top-search" type="search" placeholder="Paste an error…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </form>
        <span
          className={`live ${live === "on" ? "" : live === "off" ? "off" : "connecting"}`}
          role="status"
          aria-label={live === "on" ? "Live: this page updates by itself" : live === "off" ? "Lost touch with dejafix" : "Connecting"}
          title={live === "on" ? "Live: this page updates by itself" : live === "off" ? "Lost touch with dejafix. Is the dashboard still running?" : "Connecting…"}
        />
        <button
          type="button"
          className="iconbtn"
          onClick={() => {
            const next = nextTheme(theme);
            setTheme(next);
            applyTheme(next);
          }}
          title={`Theme: ${themeLabel(theme)}. Click to change.`}
          aria-label={`Theme: ${themeLabel(theme)}. Click to change.`}
        >
          <Icon name={theme === "system" ? "computer" : theme === "light" ? "sun" : "moon"} size={18} />
          <span className="theme-word">{themeLabel(theme)}</span>
        </button>
      </header>

      <div className={`shell ${menuOpen ? "side-open" : ""} ${collapsed ? "collapsed" : ""}`}>
        <nav className="sidebar" aria-label="Main">
          <ul className="side-nav">
            {items.map((it) => (
              <li key={it.label}>
                <a
                  className={`side-link ${it.hot ? "hot" : ""}`}
                  href={formatPath(it.route, loc.scope)}
                  aria-current={here === it.route.name ? "page" : undefined}
                  onClick={link(it.route)}
                >
                  <Icon name={it.icon} />
                  <span className="side-label">{it.label}</span>
                  {it.count !== undefined && <span className="n" aria-label={`${it.count}`}>{it.count}</span>}
                </a>
              </li>
            ))}
          </ul>
          <div className="sp" />
          <div className="side-foot">
            <div>
              <div className="side-foot-label">Project runbook</div>
              <div className="path">{roots ? roots.project.dir : "…"}</div>
              {roots && !roots.project.exists && <div className="path">not created yet</div>}
            </div>
            <div>
              <div className="side-foot-label">Global runbook</div>
              <div className="path">{roots ? roots.global.dir : "…"}</div>
              {roots && !roots.global.exists && <div className="path">not created yet</div>}
            </div>
            <div className="path">dejafix {info.data?.version ?? ""}</div>
          </div>
        </nav>
        <button type="button" className="scrim" aria-label="Close the menu" onClick={() => setMenuOpen(false)} />
        <main className="main" id="main" ref={main} tabIndex={-1}>
          {info.error && summary.error ? <div className="page"><ErrorBox message={info.error} retry={() => { info.reload(); summary.reload(); }} /></div> : page}
        </main>
      </div>
    </NavContext.Provider>
  );
}
