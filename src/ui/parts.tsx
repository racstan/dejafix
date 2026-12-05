// Small pieces every page uses: the navigation context, links, status pills, empty and error states.
import { type MouseEvent, type ReactNode, createContext, useContext, useEffect, useRef } from "react";
import type { EntryStatus, Scope } from "../types.js";
import type { Info, ProjectInfo, ProjectsData, SummaryData } from "./api.js";
import { Icon } from "./Icon.js";
import { type Route, type ScopeSel, formatPath } from "./route.js";

/** `project` / `scope` override the current ones for this move ("" project = the default project). */
export interface GoOptions {
  replace?: boolean;
  project?: string;
  scope?: ScopeSel;
}

export interface Nav {
  scope: ScopeSel;
  /** From `?project=`; undefined = the default project. */
  project: string | undefined;
  /** The project the page shows (undefined while the list loads, or when nothing is registered). */
  selected: ProjectInfo | undefined;
  projects: ProjectsData | undefined;
  refreshProjects: () => void;
  go: (route: Route, opts?: GoOptions) => void;
  setScope: (s: ScopeSel) => void;
  info: Info | undefined;
  summary: SummaryData | undefined;
  /** Fetch the counts again after a change. */
  refresh: () => void;
}

export const NavContext = createContext<Nav | undefined>(undefined);
export const useNav = (): Nav => {
  const n = useContext(NavContext);
  if (!n) throw new Error("NavContext is missing");
  return n;
};

/** A real link (so it can be opened in a new tab) that moves around without reloading the page. */
export function Link({ to, className, children, title }: { to: Route; className?: string; children: ReactNode; title?: string }) {
  const nav = useNav();
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    nav.go(to);
  };
  return <a href={formatPath(to, nav.scope, nav.project)} onClick={onClick} className={className} title={title}>{children}</a>;
}

export const entryRoute = (e: { scope: Scope; id: string }): Route => ({ name: "entry", scope: e.scope, id: e.id });

const STATUS_WORDS: Record<EntryStatus, string> = { approved: "Approved", proposed: "Waiting for review", retired: "Retired" };
export const statusWord = (s: EntryStatus): string => STATUS_WORDS[s];

export function Pill({ status }: { status: EntryStatus }) {
  return <span className={`pill ${status}`}>{STATUS_WORDS[status]}</span>;
}

export function ScopeTag({ scope }: { scope: Scope }) {
  return <span className="scope-tag">{scope === "project" ? "Project" : "Global"}</span>;
}

export function Chips({ items, mono = false }: { items: string[]; mono?: boolean }) {
  if (items.length === 0) return null;
  return (
    <ul className={`chips ${mono ? "mono" : ""}`}>
      {items.map((s, i) => <li key={`${s}-${i}`}>{s}</li>)}
    </ul>
  );
}

export function Loading({ what = "Loading" }: { what?: string }) {
  return <div className="placeholder" role="status" aria-live="polite"><p>{what}…</p></div>;
}

export function ErrorBox({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div className="placeholder error" role="alert">
      <h2>That did not work</h2>
      <p>{message}</p>
      {retry && <button type="button" className="btn ghost" onClick={retry}>Try again</button>}
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="placeholder">
      <h2>{title}</h2>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function PageHead({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="page-head">
      <div>
        <h1 className="page-title">{title}</h1>
        {sub && <p className="page-sub">{sub}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}

export function Notice({ kind = "info", children }: { kind?: "info" | "warn" | "bad"; children: ReactNode }) {
  return (
    <div className={`notice ${kind}`} role={kind === "info" ? "status" : "alert"}>
      <Icon name={kind === "info" ? "check" : "warning"} />
      <div>{children}</div>
    </div>
  );
}

/** "We hid 2 secrets: email, github-token" after a save. */
export function Redactions({ kinds }: { kinds: string[] | undefined }) {
  if (!kinds || kinds.length === 0) return null;
  return <Notice kind="warn">Secrets were found and replaced before saving: <b>{kinds.join(", ")}</b>. Check the text reads right.</Notice>;
}

/** Inline "Are you sure?" row, Progressor style. */
export function Confirm({ text, yes, onYes, onNo, busy }: { text: string; yes: string; onYes: () => void; onNo: () => void; busy?: boolean }) {
  // it may open below the fold (a key press on a long card): bring it into view
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" }); // braces: newer browsers return a Promise, which React would take for a cleanup
  }, []);
  return (
    <div ref={ref} className="inline-confirm" role="group" aria-label="Please confirm">
      <span>{text}</span>
      <button type="button" className="btn small" onClick={onYes} disabled={busy}>{yes}</button>
      <button type="button" className="btn ghost small" onClick={onNo} disabled={busy}>Cancel</button>
    </div>
  );
}

/** The page padding under the box, so filling the window never makes the page scroll. */
const bottomPad = (el: HTMLElement): number => {
  const page = el.closest<HTMLElement>(".page");
  return (page ? parseFloat(getComputedStyle(page).paddingBottom) : 0) + 2;
};

/**
 * A list box that fills the window from where it starts down to the bottom of the main area and
 * scrolls inside, so the page itself does not scroll. On phones (one column) it keeps a plain cap.
 */
export function FillBox({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    const main = el?.closest<HTMLElement>(".main");
    if (!el || !main) return;
    const fit = () => {
      if (matchMedia("(max-width: 640px)").matches) { el.style.maxHeight = ""; return; }
      const top = el.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop;
      el.style.maxHeight = `${Math.max(240, main.clientHeight - top - bottomPad(el))}px`;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(main);
    if (el.parentElement) ro.observe(el.parentElement);
    return () => ro.disconnect();
  }, []);
  return <div ref={ref} className="scroll-box capped" tabIndex={0}>{children}</div>;
}

export const asMessage =(e: unknown): string => (e instanceof Error ? e.message : String(e));
