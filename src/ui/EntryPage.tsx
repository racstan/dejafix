// One entry: read it, edit it, change its status, see how it was used, and merge look-alikes into it.
import { useState } from "react";
import type { EntryStatus, Scope } from "../types.js";
import { type SimilarEntry, api } from "./api.js";
import { EditForm, EntryText } from "./entryParts.js";
import { ago, fullDate } from "./format.js";
import { Icon } from "./Icon.js";
import { Chips, Confirm, ErrorBox, Link, Loading, Notice, PageHead, Pill, Redactions, ScopeTag, asMessage, entryRoute, useNav } from "./parts.js";
import { useResource } from "./useResource.js";

export function EntryPage({ scope, id }: { scope: Scope; id: string }) {
  const nav = useNav();
  const res = useResource(() => api.entry(scope, id), `${scope}:${id}`);
  const [editing, setEditing] = useState(false);
  const [retiring, setRetiring] = useState(false);
  const [merging, setMerging] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [redactions, setRedactions] = useState<string[]>([]);

  if (res.error) {
    return (
      <div className="page">
        <ErrorBox message={res.error} retry={res.reload} />
        <p className="center"><Link to={{ name: "entries" }} className="linkbtn">Back to all fixes</Link></p>
      </div>
    );
  }
  if (!res.data) return <div className="page"><Loading what="Loading the fix" /></div>;
  const { entry: e, uses, similar, stale } = res.data;

  async function act(change: () => Promise<unknown>, then?: () => void) {
    setBusy(true);
    setError(undefined);
    try {
      await change();
      then?.();
      res.reload();
      nav.refresh();
    } catch (err) {
      setError(asMessage(err));
    } finally {
      setBusy(false);
    }
  }
  const setStatus = (s: EntryStatus) => act(() => api.setStatus(scope, id, s), () => setRetiring(false));
  const mergeIn = (o: SimilarEntry) => act(() => api.merge(scope, id, { scope: o.scope, id: o.id }), () => setMerging(undefined));

  return (
    <div className="page">
      <PageHead
        title={e.title}
        sub={
          <span className="meta">
            <Pill status={e.status} />
            <ScopeTag scope={e.scope} />
            <span>used {e.use_count} {e.use_count === 1 ? "time" : "times"}</span>
            <span title={fullDate(e.last_used)}>last used {ago(e.last_used)}</span>
          </span>
        }
        actions={
          !editing && (
            <>
              {e.status === "proposed" && <button type="button" className="btn" disabled={busy} onClick={() => void setStatus("approved")}><Icon name="check" size={14} /> Approve</button>}
              {e.status === "approved" && <button type="button" className="btn ghost" disabled={busy} onClick={() => void setStatus("proposed")}>Send back to review</button>}
              {e.status === "retired" && <button type="button" className="btn ghost" disabled={busy} onClick={() => void setStatus("approved")}>Approve again</button>}
              <button type="button" className="btn ghost" disabled={busy} onClick={() => setEditing(true)}><Icon name="edit" size={14} /> Edit</button>
              {e.status !== "retired" && <button type="button" className="btn ghost" disabled={busy} onClick={() => setRetiring(true)}>Retire</button>}
            </>
          )
        }
      />

      {retiring && (
        <Confirm text="Retire this fix? Agents will stop being shown it. It stays here for history." yes="Retire" busy={busy} onYes={() => void setStatus("retired")} onNo={() => setRetiring(false)} />
      )}
      {error && <Notice kind="bad">{error}</Notice>}
      <Redactions kinds={redactions} />

      {e.status === "retired" && e.merged_into && (
        <div className="callout">
          <b>Merged.</b> This fix was merged into{" "}
          <Link to={{ name: "entry", scope: e.scope, id: e.merged_into }}>{e.merged_into}</Link>.
        </div>
      )}
      {stale.stale && (
        <div className="callout warn" role="note">
          <b>This fix may be out of date.</b>
          <ul>{stale.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
          <div className="k">Check it still works, then edit it or retire it.</div>
        </div>
      )}

      <div className="review-block">
        <h3>Symptoms</h3>
        <Chips items={e.symptoms} mono />
      </div>

      {editing ? (
        <EditForm
          entry={e}
          onCancel={() => setEditing(false)}
          onSaved={(r) => {
            setRedactions(r);
            setEditing(false);
            res.reload();
            nav.refresh();
          }}
        />
      ) : (
        <EntryText entry={e} />
      )}

      <dl className="facts">
        {e.tags.length > 0 && (<><dt>Tags</dt><dd><Chips items={e.tags} /></dd></>)}
        <dt>Found by</dt><dd>{e.found_by} <span className="quiet">· {ago(e.created)}</span></dd>
        {e.versions && Object.keys(e.versions).length > 0 && (
          <><dt>Versions</dt><dd><Chips mono items={Object.entries(e.versions).map(([k, v]) => `${k} ${v}`)} /></dd></>
        )}
        <dt>File</dt><dd><span className="path">{e.file}</span></dd>
      </dl>

      <section className="section">
        <h2>Use history</h2>
        {uses.length === 0 ? (
          <p className="quiet">Nobody has recorded using this fix yet.</p>
        ) : (
          <ul className="list">
            {uses.map((u, i) => (
              <li key={`${u.at}-${i}`} className="use-row">
                <span className={`use-mark ${u.worked ? "ok" : "bad"}`} title={u.worked ? "It worked" : "It did not work"} aria-label={u.worked ? "Worked" : "Did not work"}>
                  {u.worked ? "✓" : "✗"}
                </span>
                <div>
                  <div><span title={fullDate(u.at)}>{ago(u.at)}</span>{u.by ? <> · {u.by}</> : null}</div>
                  {u.note && <div className="sub">{u.note}</div>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {similar.length > 0 && (
        <section className="section">
          <h2>Similar entries</h2>
          <ul className="list">
            {similar.map((s) => (
              <li key={`${s.scope}:${s.id}`} className="similar-row">
                <div className="similar-main">
                  <Link to={entryRoute(s)} className="t">{s.title}</Link>
                  <div className="sub"><Pill status={s.status} /> {Math.round(s.score * 100)}% alike</div>
                </div>
                {s.status !== "retired" && (
                  <button type="button" className="btn ghost small" disabled={busy} onClick={() => setMerging(`${s.scope}:${s.id}`)}>
                    <Icon name="merge" size={14} /> Merge into this one
                  </button>
                )}
                {merging === `${s.scope}:${s.id}` && (
                  <Confirm
                    text={`Merge "${s.title}" into this fix? Its symptoms and uses are added here, and it becomes retired.`}
                    yes="Merge"
                    busy={busy}
                    onYes={() => void mergeIn(s)}
                    onNo={() => setMerging(undefined)}
                  />
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
