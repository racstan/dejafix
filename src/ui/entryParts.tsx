// Pieces shared by the Review queue and the Entry page: the entry's text, and the edit form.
import { type FormEvent, type ReactNode, useState } from "react";
import { type FullEntry, api } from "./api.js";
import { commaList, lines } from "./format.js";
import { Markdown } from "./markdown.js";
import { Notice, asMessage } from "./parts.js";

/** Cause, Fix and Notes as read-only Markdown. */
export function EntryText({ entry, hideEmptyNotes = true }: { entry: Pick<FullEntry, "cause" | "fix" | "notes">; hideEmptyNotes?: boolean }) {
  return (
    <div className="entry-text">
      <section>
        <h3>Fix</h3>
        {entry.fix.trim() ? <Markdown text={entry.fix} /> : <p className="quiet">No fix written.</p>}
      </section>
      <section>
        <h3>Cause</h3>
        {entry.cause.trim() ? <Markdown text={entry.cause} /> : <p className="quiet">No cause written.</p>}
      </section>
      {(entry.notes.trim() || !hideEmptyNotes) && (
        <section>
          <h3>Notes</h3>
          <Markdown text={entry.notes} />
        </section>
      )}
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {hint && <span className="field-hint">{hint}</span>}
      {children}
    </label>
  );
}

/** The full edit form. Saves through the API (secrets are replaced, or the save is refused) and says what happened. */
export function EditForm({ entry, onSaved, onCancel }: { entry: FullEntry; onSaved: (redactions: string[]) => void; onCancel: () => void }) {
  const [title, setTitle] = useState(entry.title);
  const [symptoms, setSymptoms] = useState(entry.symptoms.join("\n"));
  const [tags, setTags] = useState(entry.tags.join(", "));
  const [cause, setCause] = useState(entry.cause);
  const [fix, setFix] = useState(entry.fix);
  const [notes, setNotes] = useState(entry.notes);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setProblem(undefined);
    try {
      const r = await api.edit(entry.scope, entry.id, { title, symptoms: lines(symptoms), tags: commaList(tags), cause, fix, notes });
      if (r.status === 422) setProblem(r.data.refused ?? "That could not be saved.");
      else onSaved(r.data.redactions ?? []);
    } catch (err) {
      setProblem(asMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form edit-form" onSubmit={submit}>
      {problem && <Notice kind="bad">{problem}</Notice>}
      <Field label="Title"><input value={title} onChange={(e) => setTitle(e.target.value)} required /></Field>
      <Field label="Symptoms" hint="The error text people see, one per line. A /regex/i line also works.">
        <textarea className="mono" rows={3} value={symptoms} onChange={(e) => setSymptoms(e.target.value)} required />
      </Field>
      <Field label="Cause"><textarea rows={3} value={cause} onChange={(e) => setCause(e.target.value)} /></Field>
      <Field label="Fix" hint="Exact steps or commands. Markdown works."><textarea rows={5} value={fix} onChange={(e) => setFix(e.target.value)} /></Field>
      <Field label="Notes"><textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      <Field label="Tags" hint="Separated by commas, like os:windows, tool:npm"><input value={tags} onChange={(e) => setTags(e.target.value)} /></Field>
      <div className="form-actions">
        <button type="submit" className="btn" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
        <button type="button" className="btn ghost" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  );
}
