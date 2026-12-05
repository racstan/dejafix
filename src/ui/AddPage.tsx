// Add a fix by hand. Secrets are replaced before saving, look-alikes are shown first.
import { type FormEvent, useEffect, useRef, useState } from "react";
import type { Scope } from "../types.js";
import { type SimilarEntry, api } from "./api.js";
import { Field } from "./entryParts.js";
import { commaList, lines } from "./format.js";
import { Link, Notice, PageHead, Pill, Redactions, asMessage, entryRoute, useNav } from "./parts.js";

export function AddPage({ symptom }: { symptom: string }) {
  const nav = useNav();
  const [title, setTitle] = useState("");
  const [symptoms, setSymptoms] = useState(symptom);
  const [cause, setCause] = useState("");
  const [fix, setFix] = useState("");
  const [notes, setNotes] = useState("");
  const [tags, setTags] = useState("");
  const [scope, setScope] = useState<Scope>(nav.scope === "global" ? "global" : "project");
  const [approve, setApprove] = useState(true);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string>();
  const [duplicates, setDuplicates] = useState<SimilarEntry[]>();
  const [error, setError] = useState<string>();
  const [redactions, setRedactions] = useState<string[]>([]);
  // The save button is at the bottom and the answer shows at the top: scroll up to it.
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (refused || duplicates || error) top.current?.scrollIntoView?.({ block: "start", behavior: "smooth" });
  }, [refused, duplicates, error]);

  const roots = nav.info?.roots;
  const missing = (s: Scope) => roots !== undefined && !roots[s].exists;

  // the project may not be set up (or the global folder): start on one that exists
  useEffect(() => {
    if (!roots) return;
    const other: Scope = scope === "project" ? "global" : "project";
    if (!roots[scope].exists && roots[other].exists) setScope(other);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roots]);

  async function save(force: boolean) {
    setBusy(true);
    setError(undefined);
    setRefused(undefined);
    if (!force) setDuplicates(undefined);
    try {
      const r = await api.add({
        title: title.trim(),
        symptoms: lines(symptoms),
        cause,
        fix,
        ...(notes.trim() ? { notes } : {}),
        tags: commaList(tags),
        scope,
        status: approve ? "approved" : "proposed",
        ...(force ? { force: true } : {}),
      });
      setRedactions(r.data.redactions ?? []);
      if (r.status === 422) setRefused(r.data.refused ?? "That could not be saved.");
      else if (r.status === 409) setDuplicates(r.data.duplicates ?? []);
      else if (r.data.entry) {
        nav.refresh();
        nav.go(entryRoute(r.data.entry));
      }
    } catch (e) {
      setError(asMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save(false);
  };

  return (
    <div className="page">
      <PageHead title="Add a fix" sub="Write down a problem you solved, so the next person (or agent) does not have to work it out again." />
      <div ref={top} />
      <form className="form" onSubmit={submit}>
        {refused && (
          <div className="notice bad prominent" role="alert">
            <div>
              <b>Not saved: this looks like it contains a secret.</b>
              <p>{refused}</p>
              <p>Take the secret out, then save again.</p>
            </div>
          </div>
        )}
        {error && <Notice kind="bad">{error}</Notice>}
        {duplicates && (
          <div className="callout warn" role="alert">
            <b>{duplicates.length === 1 ? "A fix like this already exists." : "Fixes like this already exist."}</b>
            <ul className="dups">
              {duplicates.map((d) => (
                <li key={`${d.scope}:${d.id}`}>
                  <Link to={entryRoute(d)}>{d.title}</Link> <Pill status={d.status} /> <span className="quiet">{Math.round(d.score * 100)}% alike</span>
                </li>
              ))}
            </ul>
            <div className="form-actions">
              <button type="button" className="btn small" disabled={busy} onClick={() => void save(true)}>Save anyway</button>
              <button type="button" className="btn ghost small" onClick={() => setDuplicates(undefined)}>Keep editing</button>
            </div>
          </div>
        )}
        <Redactions kinds={redactions} />

        <Field label="Title" hint="A short name, like “Port already in use”.">
          <input value={title} onChange={(e) => setTitle(e.target.value)} required />
        </Field>
        <Field label="Symptoms" hint="The error text as it appears, one per line. This is what lookups are matched against.">
          <textarea className="mono" rows={3} value={symptoms} onChange={(e) => setSymptoms(e.target.value)} required placeholder="Error: listen EADDRINUSE: address already in use" />
        </Field>
        <Field label="Cause" hint="Why it happens.">
          <textarea rows={3} value={cause} onChange={(e) => setCause(e.target.value)} required />
        </Field>
        <Field label="Fix" hint="Exact steps or commands. Markdown works.">
          <textarea rows={6} value={fix} onChange={(e) => setFix(e.target.value)} required />
        </Field>
        <Field label="Notes" hint="Optional: gotchas, versions, links.">
          <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <Field label="Tags" hint="Optional, separated by commas, like os:windows, tool:npm">
          <input value={tags} onChange={(e) => setTags(e.target.value)} />
        </Field>

        <fieldset className="field radios">
          <legend className="field-label">Where does it live?</legend>
          {(["project", "global"] as const).map((s) => (
            <label key={s} className="check" title={missing(s) ? (s === "project" ? "Run `dejafix init` in this project first." : "Run `dejafix init --global` first.") : undefined}>
              <input type="radio" name="scope" value={s} checked={scope === s} onChange={() => setScope(s)} disabled={missing(s)} />
              {s === "project" ? "Project (this repository)" : "Global (every project on this computer)"}
            </label>
          ))}
        </fieldset>

        <label className="check">
          <input type="checkbox" checked={approve} onChange={(e) => setApprove(e.target.checked)} />
          Approve right away <span className="quiet">(untick to send it to the review queue)</span>
        </label>

        <div className="form-actions">
          <button type="submit" className="btn" disabled={busy}>{busy ? "Saving…" : "Save fix"}</button>
        </div>
      </form>
    </div>
  );
}
