// The review queue: fixes agents proposed, waiting for a person to approve, edit or reject them.
// This is the page people spend their time on, so it works from the keyboard too (a, e, r).
import { useEffect, useState } from "react";
import { type SimilarEntry, type Summary, api } from "./api.js";
import { EditForm, EntryText } from "./entryParts.js";
import { ago, fullDate } from "./format.js";
import { Icon } from "./Icon.js";
import { Chips, Confirm, Empty, ErrorBox, Link, Loading, Notice, PageHead, Pill, Redactions, ScopeTag, asMessage, entryRoute, useNav } from "./parts.js";
import { useResource } from "./useResource.js";

const keyOf = (e: { scope: string; id: string }) => `${e.scope}:${e.id}`;
const LEAVE_MS = 260;

interface CardProps {
  item: Summary;
  current: boolean;
  leaving: boolean;
  editing: boolean;
  rejecting: boolean;
  busy: boolean;
  onFocus: () => void;
  onApprove: () => void;
  onEdit: (on: boolean) => void;
  onReject: (on: boolean) => void;
  onRejectConfirmed: () => void;
  onMerge: (into: SimilarEntry) => void;
}

function ReviewCard(p: CardProps) {
  const { item } = p;
  const detail = useResource(() => api.entry(item.scope, item.id), keyOf(item));
  const [savedRedactions, setSavedRedactions] = useState<string[]>([]);
  const [merging, setMerging] = useState<string>();
  const e = detail.data?.entry;
  const similar = detail.data?.similar ?? [];

  return (
    <article
      className={`review-card ${p.current ? "current" : ""} ${p.leaving ? "leaving" : ""}`}
      data-card={keyOf(item)}
      tabIndex={-1}
      aria-label={`Proposed fix: ${item.title}`}
      onFocusCapture={p.onFocus}
      onClick={p.onFocus}
    >
      <header className="review-head">
        <div>
          <h2 className="review-title"><Link to={entryRoute(item)}>{item.title}</Link></h2>
          <div className="meta">
            <Pill status="proposed" />
            <span>found by <b>{item.found_by}</b></span>
            <span title={fullDate(item.created)}>{ago(item.created)}</span>
            <ScopeTag scope={item.scope} />
          </div>
        </div>
      </header>

      <div className="review-block">
        <h3>Symptoms</h3>
        <Chips items={item.symptoms} mono />
      </div>

      {detail.error && <ErrorBox message={detail.error} retry={detail.reload} />}
      {!e && !detail.error && <p className="quiet">Loading…</p>}
      <Redactions kinds={savedRedactions} />

      {e && !p.editing && (
        <>
          <EntryText entry={e} />
          {item.tags.length > 0 && <div className="review-block"><h3>Tags</h3><Chips items={item.tags} /></div>}
        </>
      )}
      {e && p.editing && (
        <EditForm
          entry={e}
          onCancel={() => p.onEdit(false)}
          onSaved={(r) => {
            setSavedRedactions(r);
            p.onEdit(false);
            detail.reload();
          }}
        />
      )}

      {similar.length > 0 && (
        <div className="review-block similar">
          <h3>Similar entries</h3>
          <ul className="list">
            {similar.map((s) => (
              <li key={keyOf(s)} className="similar-row">
                <div className="similar-main">
                  <Link to={entryRoute(s)} className="t">{s.title}</Link>
                  <div className="sub"><Pill status={s.status} /> {Math.round(s.score * 100)}% alike</div>
                </div>
                {s.status !== "retired" && (
                  <button type="button" className="btn ghost small" onClick={() => setMerging(keyOf(s))} disabled={p.busy}>
                    <Icon name="merge" size={14} /> Merge into that one
                  </button>
                )}
                {merging === keyOf(s) && (
                  <Confirm
                    text={`Add this fix's symptoms to "${s.title}" and retire this one?`}
                    yes="Merge"
                    busy={p.busy}
                    onYes={() => p.onMerge(s)}
                    onNo={() => setMerging(undefined)}
                  />
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {!p.editing && (
        <footer className="review-actions">
          <button type="button" className="btn" onClick={p.onApprove} disabled={p.busy}><Icon name="check" size={14} /> Approve<kbd>a</kbd></button>
          <button type="button" className="btn ghost" onClick={() => p.onEdit(true)} disabled={p.busy || !e}><Icon name="edit" size={14} /> Edit<kbd>e</kbd></button>
          <button type="button" className="btn ghost" onClick={() => p.onReject(true)} disabled={p.busy}><Icon name="close" size={14} /> Reject<kbd>r</kbd></button>
          {p.rejecting && (
            <Confirm
              text="Reject this fix? It is kept as retired and never shown to agents."
              yes="Yes, reject"
              busy={p.busy}
              onYes={p.onRejectConfirmed}
              onNo={() => p.onReject(false)}
            />
          )}
        </footer>
      )}
    </article>
  );
}

export function ReviewPage() {
  const nav = useNav();
  const list = useResource(() => api.entries(nav.scope, "proposed"), `review:${nav.scope}`);
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [leaving, setLeaving] = useState<string>();
  const [current, setCurrent] = useState<string>();
  const [editing, setEditing] = useState<string>();
  const [rejecting, setRejecting] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [focusKey, setFocusKey] = useState<string>();

  const items = (list.data?.entries ?? []).filter((e) => !gone.has(keyOf(e)));
  const active = items.find((e) => keyOf(e) === current) ?? items[0];
  const activeKey = active ? keyOf(active) : undefined;

  // forget hidden cards once the server's list no longer has them (so one that comes back is shown)
  useEffect(() => {
    if (!list.data) return;
    const present = new Set(list.data.entries.map(keyOf));
    setGone((g) => (g.size === 0 || [...g].every((k) => present.has(k)) ? g : new Set([...g].filter((k) => present.has(k)))));
  }, [list.data]);

  // after a card leaves, move the focus to the next one
  useEffect(() => {
    if (!focusKey) return;
    const el = document.querySelector<HTMLElement>(`[data-card="${CSS.escape(focusKey)}"]`);
    el?.focus({ preventScroll: false });
    el?.scrollIntoView?.({ block: "nearest" });
    setFocusKey(undefined);
  }, [focusKey, items.length]);

  async function run(item: Summary, change: () => Promise<unknown>) {
    setBusy(true);
    setError(undefined);
    try {
      await change();
      const k = keyOf(item);
      const i = items.findIndex((x) => keyOf(x) === k);
      const next = items[i + 1] ?? items[i - 1];
      setLeaving(k);
      setEditing(undefined);
      setRejecting(undefined);
      await new Promise((r) => setTimeout(r, LEAVE_MS));
      setGone((g) => new Set(g).add(k));
      setLeaving(undefined);
      if (next) {
        setCurrent(keyOf(next));
        setFocusKey(keyOf(next));
      }
      nav.refresh();
      list.reload();
    } catch (e) {
      setError(asMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const approve = (i: Summary) => run(i, () => api.setStatus(i.scope, i.id, "approved"));
  const reject = (i: Summary) => run(i, () => api.setStatus(i.scope, i.id, "retired"));
  const merge = (i: Summary, into: SimilarEntry) => run(i, () => api.merge(into.scope, into.id, { scope: i.scope, id: i.id }));

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const t = ev.target as HTMLElement | null;
      if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
      if (t && (["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) || t.isContentEditable)) return;
      if (ev.key === "Escape") {
        setEditing(undefined);
        setRejecting(undefined);
        return;
      }
      if (!active || busy || leaving || editing) return;
      if (ev.key === "a") void approve(active);
      else if (ev.key === "e") {
        ev.preventDefault();
        setEditing(keyOf(active));
      } else if (ev.key === "r") {
        if (rejecting === keyOf(active)) void reject(active);
        else setRejecting(keyOf(active));
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  if (list.error) return <div className="page"><ErrorBox message={list.error} retry={list.reload} /></div>;
  if (!list.data) return <div className="page"><Loading what="Loading the review queue" /></div>;

  return (
    <div className="page">
      <PageHead
        title="Review queue"
        sub="Fixes agents found, waiting for you to check them. Approved fixes are given to agents next time they hit the same error."
      />
      {error && <Notice kind="bad">{error}</Notice>}
      {items.length === 0 ? (
        <Empty title="Nothing waiting for review">
          When an agent solves a problem that is not in the runbook yet, it sends the fix here with <code>propose_fix</code>.
        </Empty>
      ) : (
        <>
          <p className="hint">Keys on the highlighted card: <kbd>a</kbd> approve, <kbd>e</kbd> edit, <kbd>r</kbd> reject (press again to confirm), <kbd>Esc</kbd> cancel.</p>
          <div className="scroll-box capped" tabIndex={0}>
          <div className="review-list">
            {items.map((item) => {
              const k = keyOf(item);
              return (
                <ReviewCard
                  key={k}
                  item={item}
                  current={k === activeKey}
                  leaving={leaving === k}
                  editing={editing === k}
                  rejecting={rejecting === k}
                  busy={busy}
                  onFocus={() => setCurrent(k)}
                  onApprove={() => void approve(item)}
                  onEdit={(on) => setEditing(on ? k : undefined)}
                  onReject={(on) => setRejecting(on ? k : undefined)}
                  onRejectConfirmed={() => void reject(item)}
                  onMerge={(into) => void merge(item, into)}
                />
              );
            })}
          </div>
          </div>
        </>
      )}
    </div>
  );
}
