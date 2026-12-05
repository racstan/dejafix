// Debounced watcher for one runbook root and its log/ folder. Each folder is watched on its own
// (not recursive: recursive watchers lose files replaced by rename on Linux). A root that does not
// exist yet is polled for.
import { type FSWatcher, existsSync, watch } from "node:fs";
import { join } from "node:path";

/** Calls `onChange` shortly after anything in `dir` or `dir/log` changes. Returns a function that stops. */
export function watchRoot(dir: string, onChange: () => void, debounceMs = 100, pollMs = 2000): () => void {
  const watchers = new Map<string, FSWatcher>();
  let poll: NodeJS.Timeout | undefined;
  let flush: NodeJS.Timeout | undefined;
  let stopped = false;

  const notify = (file: string) => {
    if (file.endsWith(".tmp")) return; // the write half of write-then-rename
    clearTimeout(flush);
    flush = setTimeout(onChange, debounceMs);
  };
  const closeAll = () => {
    for (const w of watchers.values()) w.close();
    watchers.clear();
  };
  function restart() {
    closeAll();
    if (!stopped) poll = setTimeout(start, pollMs);
  }
  const add = (path: string) => {
    if (watchers.has(path) || !existsSync(path)) return;
    const w = watch(path, (_e, name) => {
      if (!existsSync(dir)) return restart();
      const file = name ? String(name) : "";
      if (file === "log") {
        try {
          add(join(dir, "log"));
        } catch {
          return restart();
        }
      }
      notify(file);
    });
    w.on("error", restart);
    watchers.set(path, w);
  };
  function start() {
    if (stopped) return;
    if (!existsSync(dir)) {
      poll = setTimeout(start, pollMs);
      return;
    }
    try {
      add(dir);
      add(join(dir, "log"));
      notify(""); // the root may have just appeared
    } catch {
      restart();
    }
  }
  start();
  return () => {
    stopped = true;
    closeAll();
    clearTimeout(poll);
    clearTimeout(flush);
  };
}
