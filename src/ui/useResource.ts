// Loads something from the API, and loads it again quietly when a runbook changes (see live.ts).
import { useCallback, useEffect, useRef, useState } from "react";
import { useOnChange } from "./live.js";

export interface Resource<T> {
  data: T | undefined;
  error: string | undefined;
  loading: boolean;
  reload: () => void;
}

/** `load` is run again whenever `key` changes. Only the newest answer is kept. */
export function useResource<T>(load: () => Promise<T>, key: string, live = true): Resource<T> {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const newest = useRef(0);
  const loadRef = useRef(load);
  loadRef.current = load;

  const run = useCallback((quiet: boolean) => {
    const mine = ++newest.current;
    if (!quiet) setLoading(true);
    loadRef.current().then(
      (d) => {
        if (mine !== newest.current) return;
        setData(d);
        setError(undefined);
        setLoading(false);
      },
      (e: unknown) => {
        if (mine !== newest.current) return;
        setError(e instanceof Error ? e.message : String(e));
        setLoading(false);
      },
    );
  }, []);

  useEffect(() => {
    setData(undefined);
    run(false);
    return () => void ++newest.current;
  }, [key, run]);

  useOnChange(() => {
    if (live) run(true);
  });

  return { data, error, loading, reload: useCallback(() => run(true), [run]) };
}
