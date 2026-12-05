// One live connection (EventSource on /api/events) shared by the whole page. A `change` event means
// something in a runbook folder changed: pages then fetch their view again. The connection is
// dropped while the tab is hidden and re-opened (with a refetch to catch up) when it is shown.
import { useEffect, useRef, useState } from "react";

export type LiveStatus = "connecting" | "on" | "off";

const changeListeners = new Set<() => void>();
const statusListeners = new Set<(s: LiveStatus) => void>();
let source: EventSource | undefined;
let status: LiveStatus = "connecting";
let started = false;

function setStatus(s: LiveStatus) {
  if (s === status) return;
  status = s;
  for (const f of statusListeners) f(s);
}
const fireChange = () => {
  for (const f of changeListeners) f();
};

function connect() {
  if (source) return;
  source = new EventSource("/api/events");
  source.addEventListener("hello", () => {
    setStatus("on");
    fireChange(); // catch up on anything missed while not connected
  });
  source.addEventListener("change", fireChange);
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

/** Calls `fn` whenever a runbook changes (always the newest `fn`). */
export function useOnChange(fn: () => void): void {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    start();
    const f = () => ref.current();
    changeListeners.add(f);
    return () => void changeListeners.delete(f);
  }, []);
}
