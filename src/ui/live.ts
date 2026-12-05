// One live connection (EventSource on /api/events) shared by the whole page. A `change` event means
// something in a runbook folder changed (`{ project: "<id>"|"global" }`): pages of the selected project
// (or of the global runbook) then fetch their view again; the projects list refreshes on any change. The connection is
// dropped while the tab is hidden and re-opened (with a refetch to catch up) when it is shown.
import { useEffect, useRef, useState } from "react";
import { getSelectedProject } from "./api.js";

export type LiveStatus = "connecting" | "on" | "off";

/** `project` is the id the change belongs to, "global", or undefined when unknown (catch-up after a reconnect). */
type Listener = (project: string | undefined) => void;
const changeListeners = new Set<Listener>();
const statusListeners = new Set<(s: LiveStatus) => void>();
let source: EventSource | undefined;
let status: LiveStatus = "connecting";
let started = false;

function setStatus(s: LiveStatus) {
  if (s === status) return;
  status = s;
  for (const f of statusListeners) f(s);
}
const fireChange = (project?: string) => {
  for (const f of changeListeners) f(project);
};
const onChangeEvent = (e: Event) => {
  let project: string | undefined;
  try {
    project = (JSON.parse((e as MessageEvent<string>).data) as { project?: string }).project;
  } catch {
    /* no details: everyone refreshes */
  }
  fireChange(project);
};

function connect() {
  if (source) return;
  source = new EventSource("/api/events");
  source.addEventListener("hello", () => {
    setStatus("on");
    fireChange(); // catch up on anything missed while not connected
  });
  source.addEventListener("change", onChangeEvent);
  source.onopen = () => setStatus("on");
  source.onerror = () => setStatus("off");
}

function start() {
  if (started || typeof document === "undefined") return;
  started = true;
  connect();
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      source?.close();
      source = undefined;
    } else {
      setStatus("connecting");
      connect();
    }
  });
}

/** The live dot's state: green while connected, red when lost. */
export function useLiveStatus(): LiveStatus {
  const [s, setS] = useState<LiveStatus>(status);
  useEffect(() => {
    start();
    statusListeners.add(setS);
    setS(status);
    return () => void statusListeners.delete(setS);
  }, []);
  return s;
}

function useListener(fn: () => void, wants: (project: string | undefined) => boolean): void {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    start();
    const f: Listener = (project) => {
      if (wants(project)) ref.current();
    };
    changeListeners.add(f);
    return () => void changeListeners.delete(f);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/** The id of the dashboard's default project, for pages whose address has no `?project=`. */
let defaultProjectId = "";
export const setDefaultProject = (id: string | undefined): void => void (defaultProjectId = id ?? "");

/** Calls `fn` when the selected project's runbook or the global one changed (always the newest `fn`). */
export function useOnChange(fn: () => void): void {
  useListener(fn, (project) => {
    const mine = getSelectedProject() || defaultProjectId;
    return project === undefined || project === "global" || !mine || project === mine;
  });
}

/** Calls `fn` on any change in any project (for the projects list's counts). */
export function useOnAnyChange(fn: () => void): void {
  useListener(fn, () => true);
}
