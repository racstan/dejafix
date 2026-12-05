// Stale: fixes that may be out of date. Keep one (open it, check it) or retire it.
import { useState } from "react";
import { api } from "./api.js";
import { ago } from "./format.js";
import { Confirm, Empty, ErrorBox, Link, Loading, Notice, PageHead, ScopeTag, asMessage, entryRoute, useNav } from "./parts.js";
import { useResource } from "./useResource.js";

export function StalePage() {
  const nav = useNav();
  const res = useResource(() => api.stale(nav.scope), `stale:${nav.scope}`);
  const [confirming, setConfirming] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function retire(scope: "project" | "global", id: string) {
    setBusy(true);
    setError(undefined);
    try {
      await api.setStatus(scope, id, "retired");
      setConfirming(undefined);
      res.reload();
      nav.refresh();
    } catch (e) {
      setError(asMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <PageHead title="Stale" sub="Fixes nobody has used for a long time, or that were found on a different version of a tool. They may no longer be right." />
      {error && <Notice kind="bad">{error}</Notice>}
      {res.error ? (
        <ErrorBox message={res.error} retry={res.reload} />
      ) : !res.data ? (
        <Loading />
      ) : res.data.entries.length === 0 ? (
        <Empty title="Nothing is stale">Every approved fix has been used lately and matches your tool versions.</Empty>
      ) : (
        <div className="scroll-box capped" tabIndex={0}>
        <ul className="list">
          {res.data.entries.map((e) => {
            const k = `${e.scope}:${e.id}`;
            return (
              <li key={k} className="stale-row">
                <div className="stale-main">
                  <Link to={entryRoute(e)} className="t">{e.title}</Link>
                  <ul className="reasons">{e.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
                  <div className="sub"><ScopeTag scope={e.scope} /> {e.use_count} {e.use_count === 1 ? "use" : "uses"} · last used {ago(e.last_used)}</div>
                </div>
                <div className="stale-actions">
                  <Link to={entryRoute(e)} className="btn ghost small">Keep</Link>
                  <button type="button" className="btn ghost small" disabled={busy} onClick={() => setConfirming(k)}>Retire</button>
                </div>
                {confirming === k && (
                  <Confirm text="Retire this fix? Agents will stop being shown it." yes="Retire" busy={busy} onYes={() => void retire(e.scope, e.id)} onNo={() => setConfirming(undefined)} />
                )}
              </li>
            );
          })}
        </ul>
        </div>
      )}
    </div>
  );
}
